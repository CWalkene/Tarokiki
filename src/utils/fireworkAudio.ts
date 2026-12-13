import burstSmall1 from '../assets/fireworks/burst-sm-1.mp3';
import burstSmall2 from '../assets/fireworks/burst-sm-2.mp3';
import burst1 from '../assets/fireworks/burst1.mp3';
import burst2 from '../assets/fireworks/burst2.mp3';
import crackleSmall from '../assets/fireworks/crackle-sm-1.mp3';
import crackle from '../assets/fireworks/crackle1.mp3';
import lift1 from '../assets/fireworks/lift1.mp3';
import lift2 from '../assets/fireworks/lift2.mp3';
import lift3 from '../assets/fireworks/lift3.mp3';

type SoundGroup = 'lift' | 'burst' | 'burstSmall' | 'crackle' | 'crackleSmall';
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

type NavigatorWithAudioSession = Navigator & {
  audioSession?: {
    type: string;
  };
};

type WindowWithWebkitAudio = Window & {
  webkitAudioContext?: typeof AudioContext;
};

const SOUND_FILES: Record<SoundGroup, readonly string[]> = {
  lift: [lift1, lift2, lift3],
  burst: [burst1, burst2],
  burstSmall: [burstSmall1, burstSmall2],
  crackle: [crackle],
  crackleSmall: [crackleSmall],
};

const PENDING_SOUND_TTL_MS = 450;
const MAX_PENDING_SOUNDS = 12;
const PREWARM_TTL_MS = 15_000;
// 极短静音 WAV，仅用于在不支持 navigator.audioSession 的旧版 iOS Safari 中唤醒媒体播放通道
const SILENT_WAV_DATA_URL =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

const rand = (min: number, max: number) => min + Math.random() * (max - min);
const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)];

const rawAudioCache = new Map<string, ArrayBuffer>();
const rawFetchPromises = new Map<string, Promise<ArrayBuffer | null>>();

let prewarmedContext: AudioContext | null = null;
let prewarmedOriginalSessionType: string | null = null;
let prewarmCleanupTimer: number | null = null;
let legacyIOSAudioUnlocked = false;

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  return window.AudioContext || (window as WindowWithWebkitAudio).webkitAudioContext || null;
}

function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

function getAudioSession(): NavigatorWithAudioSession['audioSession'] | null {
  if (typeof navigator === 'undefined') return null;
  return (navigator as NavigatorWithAudioSession).audioSession ?? null;
}

function applyPlaybackAudioSession(savedType: string | null): string | null {
  const audioSession = getAudioSession();
  if (!audioSession) return savedType;

  const original = savedType ?? audioSession.type;
  if (audioSession.type !== 'playback') {
    try {
      audioSession.type = 'playback';
    } catch {
      // 忽略浏览器不支持的音频会话类型
    }
  }
  return original;
}

function restoreSavedAudioSession(savedType: string | null): void {
  if (savedType === null) return;
  const audioSession = getAudioSession();
  if (!audioSession) return;
  try {
    audioSession.type = savedType;
  } catch {
    // 忽略浏览器拒绝恢复音频会话类型
  }
}

// 在用户手势同步栈内播放 1 帧静音缓冲，唤醒 iOS Safari / WebKit 音频硬件管线
function playSilentUnlockBuffer(ctx: AudioContext): void {
  try {
    const buffer = ctx.createBuffer(1, 1, 22050);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.onended = () => {
      try {
        source.disconnect();
      } catch {
        // 忽略重复断开
      }
    };
    source.start(0);
  } catch {
    // 忽略管线预热失败
  }
}

function unlockLegacyIOSMediaChannel(): void {
  if (legacyIOSAudioUnlocked || !isIOSDevice() || getAudioSession()) return;
  legacyIOSAudioUnlocked = true;
  try {
    const audio = new Audio(SILENT_WAV_DATA_URL);
    audio.setAttribute('playsinline', '');
    audio.setAttribute('webkit-playsinline', '');
    audio.volume = 0.01;
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          audio.pause();
          audio.src = '';
        })
        .catch(() => {
          legacyIOSAudioUnlocked = false;
        });
    }
  } catch {
    legacyIOSAudioUnlocked = false;
  }
}

// 兼容旧版 Safari / WebKit 仅支持回调形式 decodeAudioData 的实现
function decodeAudioBuffer(ctx: AudioContext, data: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise((resolve, reject) => {
    const maybePromise = ctx.decodeAudioData(data, resolve, reject);
    if (maybePromise && typeof maybePromise.then === 'function') {
      maybePromise.then(resolve, reject);
    }
  });
}

function fetchRawAudio(url: string): Promise<ArrayBuffer | null> {
  const cached = rawAudioCache.get(url);
  if (cached) return Promise.resolve(cached);

  const existing = rawFetchPromises.get(url);
  if (existing) return existing;

  const promise = fetch(url)
    .then(async (res) => {
      if (!res.ok) return null;
      const buf = await res.arrayBuffer();
      if (buf.byteLength > 0) {
        rawAudioCache.set(url, buf);
        return buf;
      }
      return null;
    })
    .catch(() => null)
    .finally(() => {
      rawFetchPromises.delete(url);
    });

  rawFetchPromises.set(url, promise);
  return promise;
}

function preloadAllRawAudio(): void {
  const groups = Object.keys(SOUND_FILES) as SoundGroup[];
  for (const group of groups) {
    for (const url of SOUND_FILES[group]) {
      void fetchRawAudio(url);
    }
  }
}

function clearPrewarmTimer(): void {
  if (prewarmCleanupTimer !== null) {
    window.clearTimeout(prewarmCleanupTimer);
    prewarmCleanupTimer = null;
  }
}

function discardPrewarmedContext(): void {
  clearPrewarmTimer();
  const ctx = prewarmedContext;
  const savedType = prewarmedOriginalSessionType;
  prewarmedContext = null;
  prewarmedOriginalSessionType = null;
  if (ctx) {
    void ctx.close().catch(() => {});
  }
  restoreSavedAudioSession(savedType);
}

// 在进入倒计时页前的真实点击手势中提前创建并解锁 AudioContext，避免等待零点期间无二次点击导致 iOS 静音
export function warmUpFireworkAudioFromUserGesture(): void {
  if (typeof window === 'undefined') return;
  preloadAllRawAudio();

  const AudioCtx = getAudioContextCtor();
  if (!AudioCtx) return;

  prewarmedOriginalSessionType = applyPlaybackAudioSession(prewarmedOriginalSessionType);
  unlockLegacyIOSMediaChannel();

  if (prewarmedContext) {
    const state = String(prewarmedContext.state);
    if (state === 'closed' || state === 'interrupted') {
      void prewarmedContext.close().catch(() => {});
      prewarmedContext = null;
    }
  }

  if (!prewarmedContext) {
    try {
      prewarmedContext = new AudioCtx();
    } catch {
      return;
    }
  }

  const ctx = prewarmedContext;
  if (ctx.state !== 'running') {
    void ctx.resume().catch(() => {});
  }
  playSilentUnlockBuffer(ctx);

  clearPrewarmTimer();
  prewarmCleanupTimer = window.setTimeout(() => {
    discardPrewarmedContext();
  }, PREWARM_TTL_MS);
}

function consumePrewarmedContext(): {
  ctx: AudioContext;
  originalSessionType: string | null;
} | null {
  if (!prewarmedContext) return null;
  clearPrewarmTimer();
  const ctx = prewarmedContext;
  const originalSessionType = prewarmedOriginalSessionType;
  prewarmedContext = null;
  prewarmedOriginalSessionType = null;
  if (String(ctx.state) === 'closed') {
    restoreSavedAudioSession(originalSessionType);
    return null;
  }
  return { ctx, originalSessionType };
}

// 基于真实实录采样的 Web Audio 烟花音效引擎（含发射炮声、巨型爆裂与噼啪火花雨）
export class FireworkSoundEngine {
  private ctx: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private buffers: Partial<Record<SoundGroup, AudioBuffer[]>> = {};
  private decodedUrls = new Set<string>();
  private decodingUrls = new Set<string>();
  private enabled = false;
  private lastLiftAt = 0;
  private lastSubBurstAt = 0;
  private lastCrackleAt = 0;
  private crackleTimers = new Set<number>();
  private activeSources = new Set<AudioBufferSourceNode>();
  private pendingSounds: { group: SoundGroup; options: PlayBufferOptions; queuedAt: number }[] = [];
  private hasUserUnlocked = false;
  private originalAudioSessionType: string | null = null;
  private primedCtx: AudioContext | null = null;
  private ctxCreatedAt = 0;
  private contextFrozen = false;
  private resumeAttemptId = 0;
  private freezeCheckTimer: number | null = null;
  private stateChangeListener: (() => void) | null = null;

  constructor() {
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
  }

  private clearFreezeCheckTimer(): void {
    if (this.freezeCheckTimer !== null) {
      window.clearTimeout(this.freezeCheckTimer);
      this.freezeCheckTimer = null;
    }
  }

  private scheduleFreezeCheck(ctx: AudioContext): void {
    this.clearFreezeCheckTimer();
    if (ctx.state !== 'running') return;
    const baseline = ctx.currentTime;
    this.freezeCheckTimer = window.setTimeout(() => {
      this.freezeCheckTimer = null;
      if (this.ctx !== ctx || document.visibilityState !== 'visible') return;
      if (ctx.state === 'running' && ctx.currentTime <= baseline) {
        // 命中 iOS WebKit 后台返回后 state 仍为 running 但时钟停滞的问题，标记以便下次手势重建
        this.contextFrozen = true;
      }
    }, 320);
  }

  private handleVisibilityChange = () => {
    const ctx = this.ctx;
    if (document.visibilityState !== 'visible') {
      this.clearFreezeCheckTimer();
      return;
    }
    if (!this.enabled || !this.hasUserUnlocked || !ctx) {
      return;
    }

    this.originalAudioSessionType = applyPlaybackAudioSession(this.originalAudioSessionType);
    const state = String(ctx.state);
    if (state === 'suspended' || state === 'interrupted') {
      this.resumeContext(ctx);
      return;
    }
    if (state === 'running') {
      this.scheduleFreezeCheck(ctx);
    }
  };

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (enabled) {
      preloadAllRawAudio();
      if (!this.ctx) {
        const prewarmed = consumePrewarmedContext();
        if (prewarmed) {
          this.hasUserUnlocked = true;
          this.originalAudioSessionType =
            this.originalAudioSessionType ?? prewarmed.originalSessionType;
          this.attachContext(prewarmed.ctx);
          this.primedCtx = prewarmed.ctx;
          if (prewarmed.ctx.state !== 'running') {
            this.resumeContext(prewarmed.ctx);
          }
          return;
        }

        // 非 iOS 环境试探创建上下文以支持已有站点激活时的自动播放；若初始仍受限则立即释放，等待真实用户手势再创建
        if (!isIOSDevice()) {
          const AudioCtx = getAudioContextCtor();
          if (AudioCtx) {
            try {
              const probeCtx = new AudioCtx();
              if (probeCtx.state === 'running') {
                this.attachContext(probeCtx);
              } else {
                void probeCtx.close().catch(() => {});
              }
            } catch {
              // 忽略无手势阶段试探失败
            }
          }
        }
      } else {
        this.ensureBuffersDecoded(this.ctx);
      }
    } else {
      this.clearCrackleTimers();
      this.clearFreezeCheckTimer();
      this.pendingSounds = [];
      this.restoreAudioSession();
    }
  }

  public unlockFromUserGesture(options: boolean | UnlockGestureOptions = false): void {
    const normalized: UnlockGestureOptions =
      typeof options === 'boolean' ? { force: options } : options;
    const force = normalized.force === true;
    const recreateIfSuspended = normalized.recreateIfSuspended === true;

    if (!this.enabled && !force) return;
    if (force) this.enabled = true;
    this.hasUserUnlocked = true;

    // 必须在创建或恢复 AudioContext 之前声明 playback 会话，绕过 iPhone 硬件静音开关
    this.originalAudioSessionType = applyPlaybackAudioSession(this.originalAudioSessionType);
    unlockLegacyIOSMediaChannel();
    preloadAllRawAudio();

    if (!this.ctx) {
      const prewarmed = consumePrewarmedContext();
      if (prewarmed) {
        this.originalAudioSessionType =
          this.originalAudioSessionType ?? prewarmed.originalSessionType;
        this.attachContext(prewarmed.ctx);
      }
    }

    let ctx = this.ctx;
    if (ctx) {
      const state = String(ctx.state);
      const staleSuspended =
        state === 'suspended' &&
        (recreateIfSuspended || performance.now() - this.ctxCreatedAt > 140);
      if (state === 'closed' || state === 'interrupted' || this.contextFrozen || staleSuspended) {
        ctx = this.recreateContext();
      }
    } else {
      ctx = this.createContext();
    }

    if (!ctx) return;

    this.ensureBuffersDecoded(ctx);

    if (ctx.state !== 'running') {
      this.resumeContext(ctx);
      playSilentUnlockBuffer(ctx);
      return;
    }

    if (this.primedCtx !== ctx) {
      playSilentUnlockBuffer(ctx);
      this.primedCtx = ctx;
    }
    this.flushPendingSounds();
  }

  private detachContext(closeExisting: boolean): void {
    this.clearFreezeCheckTimer();
    const prev = this.ctx;
    if (prev && this.stateChangeListener) {
      prev.removeEventListener('statechange', this.stateChangeListener);
    }
    this.stateChangeListener = null;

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

    this.ctx = null;
    this.compressor = null;
    this.masterGain = null;
    this.buffers = {};
    this.decodedUrls.clear();
    this.decodingUrls.clear();
    this.primedCtx = null;
    this.contextFrozen = false;

    if (prev && closeExisting) {
      void prev.close().catch(() => {});
    }
  }

  private attachContext(ctx: AudioContext): AudioContext {
    this.detachContext(true);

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

    this.ctx = ctx;
    this.compressor = compressor;
    this.masterGain = masterGain;
    this.ctxCreatedAt = performance.now();
    this.contextFrozen = false;

    const onStateChange = () => {
      if (this.ctx !== ctx) return;
      if (ctx.state === 'running') {
        this.contextFrozen = false;
        this.flushPendingSounds();
      }
    };
    this.stateChangeListener = onStateChange;
    ctx.addEventListener('statechange', onStateChange);

    this.ensureBuffersDecoded(ctx);
    return ctx;
  }

  private createContext(): AudioContext | null {
    const AudioCtx = getAudioContextCtor();
    if (!AudioCtx) return null;
    try {
      const ctx = new AudioCtx();
      return this.attachContext(ctx);
    } catch {
      return null;
    }
  }

  private recreateContext(): AudioContext | null {
    this.detachContext(true);
    this.originalAudioSessionType = applyPlaybackAudioSession(this.originalAudioSessionType);
    return this.createContext();
  }

  private restoreAudioSession(): void {
    restoreSavedAudioSession(this.originalAudioSessionType);
    this.originalAudioSessionType = null;
  }

  private resumeContext(ctx: AudioContext): void {
    const attemptId = ++this.resumeAttemptId;
    void ctx
      .resume()
      .then(() => {
        if (this.ctx !== ctx || this.resumeAttemptId !== attemptId) return;
        if (ctx.state !== 'running' || !this.enabled) return;
        this.contextFrozen = false;
        if (this.primedCtx !== ctx) {
          playSilentUnlockBuffer(ctx);
          this.primedCtx = ctx;
        }
        this.flushPendingSounds();
      })
      .catch(() => {
        // iOS Safari 拒绝非手势恢复时保持静默，等待下一次用户手势继续解锁
      });
  }

  private clearCrackleTimers(): void {
    this.crackleTimers.forEach((id) => window.clearTimeout(id));
    this.crackleTimers.clear();
  }

  private ensureBuffersDecoded(ctx: AudioContext): void {
    const groups = Object.keys(SOUND_FILES) as SoundGroup[];
    for (const group of groups) {
      for (const url of SOUND_FILES[group]) {
        if (this.decodedUrls.has(url) || this.decodingUrls.has(url)) continue;
        this.decodingUrls.add(url);
        void fetchRawAudio(url)
          .then(async (rawBuf) => {
            if (!rawBuf || this.ctx !== ctx) return;
            try {
              const audioBuf = await decodeAudioBuffer(ctx, rawBuf.slice(0));
              if (this.ctx !== ctx) return;
              this.decodedUrls.add(url);
              const pool = this.buffers[group] ?? [];
              pool.push(audioBuf);
              this.buffers[group] = pool;
              if (ctx.state === 'running' && this.pendingSounds.length > 0) {
                this.flushPendingSounds();
              }
            } catch {
              // 忽略单条采样解码失败，不影响其余采样播放
            }
          })
          .finally(() => {
            if (this.ctx === ctx) {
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
    const ctx = this.ctx;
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

    const ctx = this.ctx;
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

  // 礼花弹发射：实录炮筒发射声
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

  // 高空巨型礼花弹实录爆响 + 延迟噼啪火花雨
  public playBurst(panX = 0, scale = 1, withCrackle = false): void {
    if (!this.enabled) return;
    const clampedScale = Math.max(0.65, Math.min(1.65, scale));
    const isLarge = clampedScale >= 0.95;

    // 体型越大的礼花音高越低沉浑厚、响度更震撼
    const rate = isLarge
      ? rand(0.78, 0.92) * (1.15 - (clampedScale - 1) * 0.16)
      : rand(0.92, 1.1);

    this.playBuffer(isLarge ? 'burst' : 'burstSmall', {
      volume: isLarge ? Math.min(1.25, 0.88 * clampedScale) : 0.62,
      playbackRate: rate,
      panX,
    });

    if (withCrackle) {
      const now = performance.now();
      if (now - this.lastCrackleAt >= 320) {
        this.lastCrackleAt = now;
        const delayMs = Math.round(rand(220, 360));
        const timerId = window.setTimeout(() => {
          this.crackleTimers.delete(timerId);
          this.playBuffer(isLarge ? 'crackle' : 'crackleSmall', {
            volume: isLarge ? 0.58 : 0.45,
            playbackRate: rand(0.94, 1.08),
            panX: panX + rand(-0.2, 0.2),
          });
        }, delayMs);
        this.crackleTimers.add(timerId);
      }
    }
  }

  // 千轮菊等二次裂变子母弹的清脆连环小爆响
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
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.clearCrackleTimers();
    this.detachContext(true);
    this.restoreAudioSession();
    this.pendingSounds = [];
  }
}
