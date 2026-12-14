import burstSmall1 from '../assets/fireworks/burst-sm-1.mp3';
import burstSmall2 from '../assets/fireworks/burst-sm-2.mp3';
import burst1 from '../assets/fireworks/burst1.mp3';
import burst2 from '../assets/fireworks/burst2.mp3';
import lift1 from '../assets/fireworks/lift1.mp3';
import lift2 from '../assets/fireworks/lift2.mp3';
import lift3 from '../assets/fireworks/lift3.mp3';
import { acquirePlaybackAudioSession, releasePlaybackAudioSession } from './audioCompat';
import { pick, rand } from './random';
import { sharedAudio } from './sharedAudio';

type SoundGroup = 'lift' | 'burst' | 'burstSmall';
type PlayBufferOptions = {
  volume: number;
  playbackRate: number;
  panX?: number;
  delaySec?: number;
};

export interface UnlockGestureOptions {
  force?: boolean;
  recreateIfSuspended?: boolean;
}

const SOUND_FILES: Record<SoundGroup, readonly string[]> = {
  lift: [lift1, lift2, lift3],
  burst: [burst1, burst2],
  burstSmall: [burstSmall1, burstSmall2],
};

const PENDING_SOUND_TTL_MS = 450;
const MAX_PENDING_SOUNDS = 12;
const PREWARM_TTL_MS = 15_000;
const PREWARM_SESSION_OWNER = 'fireworks-prewarm';

let prewarmCleanupTimer: number | null = null;
let engineInstanceSeq = 0;

function preloadAllRawAudio(): void {
  const groups = Object.keys(SOUND_FILES) as SoundGroup[];
  for (const group of groups) {
    for (const url of SOUND_FILES[group]) {
      void sharedAudio.fetchRawBytes(url);
    }
  }
}

function clearPrewarmSession(): void {
  if (prewarmCleanupTimer !== null) {
    window.clearTimeout(prewarmCleanupTimer);
    prewarmCleanupTimer = null;
  }
  releasePlaybackAudioSession(PREWARM_SESSION_OWNER);
}

// 在进入倒计时页前的真实点击手势中提前解锁共享 AudioContext，避免等待零点期间无二次点击导致 iOS 静音
export function warmUpFireworkAudioFromUserGesture(): void {
  if (typeof window === 'undefined') return;
  preloadAllRawAudio();
  sharedAudio.ensureContext({
    fromUserGesture: true,
    sessionOwner: PREWARM_SESSION_OWNER,
  });

  if (prewarmCleanupTimer !== null) {
    window.clearTimeout(prewarmCleanupTimer);
  }
  prewarmCleanupTimer = window.setTimeout(() => {
    prewarmCleanupTimer = null;
    releasePlaybackAudioSession(PREWARM_SESSION_OWNER);
  }, PREWARM_TTL_MS);
}

// 基于真实实录采样的 Web Audio 烟花音效引擎（复用共享 AudioContext）
export class FireworkSoundEngine {
  private boundCtx: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private buffers: Partial<Record<SoundGroup, AudioBuffer[]>> = {};
  private decodedUrls = new Set<string>();
  private decodingUrls = new Set<string>();
  private enabled = false;
  private lastLiftAt = 0;
  private lastSubBurstAt = 0;
  private activeSources = new Set<AudioBufferSourceNode>();
  private pendingSounds: { group: SoundGroup; options: PlayBufferOptions; queuedAt: number }[] = [];
  private readonly sessionOwner = `fireworks-${++engineInstanceSeq}`;
  private unsubContextChange: () => void;
  private unsubRunning: () => void;

  constructor() {
    this.unsubContextChange = sharedAudio.onContextChange((nextCtx) => {
      if (this.boundCtx === nextCtx) return;
      this.detachGraph();
      if (nextCtx && this.enabled) {
        this.attachGraph(nextCtx);
      }
    });
    this.unsubRunning = sharedAudio.onRunning((ctx) => {
      if (!this.enabled) return;
      if (this.boundCtx !== ctx) {
        this.attachGraph(ctx);
      }
      this.flushPendingSounds();
    });
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (enabled) {
      preloadAllRawAudio();
      const ctx = sharedAudio.getContext() ?? sharedAudio.probeRunningContext();
      if (ctx) {
        acquirePlaybackAudioSession(this.sessionOwner);
        clearPrewarmSession();
        this.attachGraph(ctx);
        if (ctx.state !== 'running') {
          void sharedAudio.resume(ctx);
        } else {
          this.flushPendingSounds();
        }
      }
    } else {
      this.pendingSounds = [];
      releasePlaybackAudioSession(this.sessionOwner);
    }
  }

  public unlockFromUserGesture(options: boolean | UnlockGestureOptions = false): void {
    const normalized: UnlockGestureOptions =
      typeof options === 'boolean' ? { force: options } : options;
    const force = normalized.force === true;
    const recreateIfSuspended = normalized.recreateIfSuspended === true;

    if (!this.enabled && !force) return;
    if (force) this.enabled = true;

    preloadAllRawAudio();
    const ctx = sharedAudio.ensureContext({
      fromUserGesture: true,
      recreateIfSuspended,
      sessionOwner: this.sessionOwner,
    });
    clearPrewarmSession();
    if (!ctx) return;

    this.attachGraph(ctx);
    if (ctx.state === 'running') {
      this.flushPendingSounds();
    }
  }

  private detachGraph(): void {
    this.activeSources.forEach((source) => {
      source.onended = null;
      try {
        source.stop();
      } catch {
        // 忽略已停止节点
      }
      try {
        source.disconnect();
      } catch {
        // 忽略断开异常
      }
    });
    this.activeSources.clear();

    try {
      this.compressor?.disconnect();
    } catch {
      // 忽略断开异常
    }
    try {
      this.masterGain?.disconnect();
    } catch {
      // 忽略断开异常
    }

    this.boundCtx = null;
    this.compressor = null;
    this.masterGain = null;
    this.buffers = {};
    this.decodedUrls.clear();
    this.decodingUrls.clear();
  }

  private attachGraph(ctx: AudioContext): void {
    if (this.boundCtx === ctx && this.compressor && this.masterGain) {
      this.ensureBuffersDecoded(ctx);
      return;
    }
    this.detachGraph();

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-10, ctx.currentTime);
    compressor.knee.setValueAtTime(14, ctx.currentTime);
    compressor.ratio.setValueAtTime(5, ctx.currentTime);
    compressor.attack.setValueAtTime(0.003, ctx.currentTime);
    compressor.release.setValueAtTime(0.2, ctx.currentTime);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(1.05, ctx.currentTime);

    compressor.connect(masterGain);
    masterGain.connect(ctx.destination);

    this.boundCtx = ctx;
    this.compressor = compressor;
    this.masterGain = masterGain;
    this.ensureBuffersDecoded(ctx);
  }

  private ensureBuffersDecoded(ctx: AudioContext): void {
    const groups = Object.keys(SOUND_FILES) as SoundGroup[];
    for (const group of groups) {
      for (const url of SOUND_FILES[group]) {
        if (this.decodedUrls.has(url) || this.decodingUrls.has(url)) continue;
        this.decodingUrls.add(url);
        void sharedAudio
          .decodeUrl(ctx, url, { keepRawBytes: true })
          .then((audioBuf) => {
            if (!audioBuf || this.boundCtx !== ctx) return;
            this.decodedUrls.add(url);
            const pool = this.buffers[group] ?? [];
            pool.push(audioBuf);
            this.buffers[group] = pool;
            if (ctx.state === 'running' && this.pendingSounds.length > 0) {
              this.flushPendingSounds();
            }
          })
          .finally(() => {
            if (this.boundCtx === ctx) {
              this.decodingUrls.delete(url);
            }
          });
      }
    }
  }

  private enqueuePendingSound(group: SoundGroup, options: PlayBufferOptions): void {
    const now = performance.now();
    this.pendingSounds = this.pendingSounds.filter(
      (item) => now - item.queuedAt <= PENDING_SOUND_TTL_MS,
    );
    if (this.pendingSounds.length >= MAX_PENDING_SOUNDS) {
      this.pendingSounds.shift();
    }
    this.pendingSounds.push({ group, options, queuedAt: now });
  }

  private flushPendingSounds(): void {
    const ctx = this.boundCtx;
    if (!this.enabled || !ctx || ctx.state !== 'running' || this.pendingSounds.length === 0) {
      return;
    }
    const now = performance.now();
    const remaining: typeof this.pendingSounds = [];
    const queue = this.pendingSounds.splice(0);
    for (const item of queue) {
      if (now - item.queuedAt > PENDING_SOUND_TTL_MS) continue;
      if (this.buffers[item.group]?.length) {
        this.playBuffer(item.group, item.options);
      } else {
        remaining.push(item);
      }
    }
    if (remaining.length > 0) {
      this.pendingSounds.unshift(...remaining);
    }
  }

  private playBuffer(group: SoundGroup, options: PlayBufferOptions): void {
    if (!this.enabled) return;

    const ctx = this.boundCtx;
    if (!ctx || ctx.state !== 'running') {
      this.enqueuePendingSound(group, options);
      return;
    }

    const pool = this.buffers[group];
    if (!pool || pool.length === 0) {
      this.ensureBuffersDecoded(ctx);
      this.enqueuePendingSound(group, options);
      return;
    }

    const buffer = pick(pool);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.setValueAtTime(
      Math.max(0.55, Math.min(1.65, options.playbackRate)),
      ctx.currentTime,
    );

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0, Math.min(1.6, options.volume)), ctx.currentTime);

    const dest = this.compressor ?? ctx.destination;
    let panner: StereoPannerNode | null = null;
    if (typeof ctx.createStereoPanner === 'function') {
      panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(
        Math.max(-0.85, Math.min(0.85, options.panX ?? 0)),
        ctx.currentTime,
      );
      source.connect(gain);
      gain.connect(panner);
      panner.connect(dest);
    } else {
      source.connect(gain);
      gain.connect(dest);
    }

    this.activeSources.add(source);
    source.onended = () => {
      this.activeSources.delete(source);
      try {
        source.disconnect();
        gain.disconnect();
        panner?.disconnect();
      } catch {
        // 忽略已断开节点
      }
    };

    const delaySec = options.delaySec ?? 0;
    try {
      source.start(delaySec > 0 ? ctx.currentTime + delaySec : 0);
    } catch {
      this.activeSources.delete(source);
      source.onended = null;
    }
  }

  public playLaunch(panX = 0): void {
    if (!this.enabled) return;
    const now = performance.now();
    if (now - this.lastLiftAt >= 90) {
      this.lastLiftAt = now;
      this.playBuffer('lift', {
        volume: rand(0.75, 0.95),
        playbackRate: rand(0.86, 1.02),
        panX,
      });
    }
  }

  public playBurst(panX = 0, scale = 1): void {
    if (!this.enabled) return;
    const clampedScale = Math.max(0.65, Math.min(1.65, scale));
    const isLarge = clampedScale >= 0.95;

    const rate = isLarge
      ? rand(0.78, 0.92) * (1.15 - (clampedScale - 1) * 0.16)
      : rand(0.92, 1.1);

    this.playBuffer(isLarge ? 'burst' : 'burstSmall', {
      volume: isLarge ? Math.min(1.25, 0.88 * clampedScale) : 0.62,
      playbackRate: rate,
      panX,
    });
  }

  public playSubBurst(panX = 0): void {
    if (!this.enabled) return;
    const now = performance.now();
    if (now - this.lastSubBurstAt < 55) return;
    this.lastSubBurstAt = now;
    this.playBuffer('burstSmall', {
      volume: rand(0.32, 0.48),
      playbackRate: rand(1.05, 1.28),
      panX,
    });
  }

  public dispose(): void {
    this.unsubContextChange();
    this.unsubRunning();
    this.detachGraph();
    releasePlaybackAudioSession(this.sessionOwner);
    this.pendingSounds = [];
  }
}
