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

type NavigatorWithAudioSession = Navigator & {
  audioSession?: {
    type: string;
  };
};

const SOUND_FILES: Record<SoundGroup, readonly string[]> = {
  lift: [lift1, lift2, lift3],
  burst: [burst1, burst2],
  burstSmall: [burstSmall1, burstSmall2],
  crackle: [crackle],
  crackleSmall: [crackleSmall],
};

const rand = (min: number, max: number) => min + Math.random() * (max - min);
const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)];

// 兼容旧版 Safari / WebKit 仅支持回调形式 decodeAudioData 的实现
function decodeAudioBuffer(ctx: AudioContext, data: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise((resolve, reject) => {
    const maybePromise = ctx.decodeAudioData(data, resolve, reject);
    if (maybePromise && typeof maybePromise.then === 'function') {
      maybePromise.then(resolve, reject);
    }
  });
}

// 基于真实实录采样的 Web Audio 烟花音效引擎（含发射炮声、巨型爆裂与噼啪火花雨）
export class FireworkSoundEngine {
  private ctx: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private buffers: Partial<Record<SoundGroup, AudioBuffer[]>> = {};
  private loadPromise: Promise<void> | null = null;
  private enabled = false;
  private lastLiftAt = 0;
  private lastSubBurstAt = 0;
  private lastCrackleAt = 0;
  private crackleTimers = new Set<number>();
  private resumePromise: Promise<void> | null = null;
  private pendingSounds: { group: SoundGroup; options: PlayBufferOptions }[] = [];
  private hasUserUnlocked = false;
  private originalAudioSessionType: string | null = null;

  constructor() {
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
  }

  private handleVisibilityChange = () => {
    const ctx = this.ctx;
    if (
      !this.enabled ||
      document.visibilityState !== 'visible' ||
      !this.hasUserUnlocked ||
      !ctx ||
      this.resumePromise
    ) {
      return;
    }

    const state = String(ctx.state);
    if (state === 'interrupted' || state === 'closed') {
      const freshContext = this.recreateContext(ctx);
      this.setPlaybackAudioSession(true);
      if (freshContext) this.resumeContext(freshContext);
      return;
    }

    this.setPlaybackAudioSession(true);
    this.resumeContext(ctx, state === 'running');
  };

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (enabled) {
      this.ensureReady();
    } else {
      this.clearCrackleTimers();
      this.pendingSounds = [];
      this.restoreAudioSession();
    }
  }

  public unlockFromUserGesture(force = false): void {
    if (!this.enabled && !force) return;
    if (force) this.enabled = true;
    this.hasUserUnlocked = true;
    this.setPlaybackAudioSession();
    let ctx = this.ensureReady();
    if (!ctx) return;
    if (this.resumePromise) return;
    const state = String(ctx.state);
    if (state === 'interrupted' || state === 'closed') {
      ctx = this.recreateContext(ctx);
    }
    if (!ctx || ctx.state !== 'suspended') return;

    this.resumeContext(ctx);
  }

  private recreateContext(ctx: AudioContext): AudioContext | null {
    this.resumePromise = null;
    this.ctx = null;
    this.compressor = null;
    this.buffers = {};
    this.loadPromise = null;
    this.pendingSounds = [];
    void ctx.close().catch(() => {});
    return this.ensureReady();
  }

  private setPlaybackAudioSession(reassert = false): void {
    if (typeof navigator === 'undefined') return;
    const audioSession = (navigator as NavigatorWithAudioSession).audioSession;
    if (!audioSession) return;

    if (this.originalAudioSessionType === null) {
      this.originalAudioSessionType = audioSession.type;
    }
    if (reassert && audioSession.type === 'playback') {
      try {
        audioSession.type = 'ambient';
      } catch {
        return;
      }
      window.setTimeout(() => {
        if (!this.enabled || !this.hasUserUnlocked) return;
        try {
          audioSession.type = 'playback';
        } catch {
          // 忽略浏览器拒绝更新音频会话类型
        }
      }, 0);
      return;
    }
    try {
      audioSession.type = 'playback';
    } catch {
      // 忽略浏览器不支持的音频会话类型
    }
  }

  private restoreAudioSession(): void {
    if (this.originalAudioSessionType === null || typeof navigator === 'undefined') return;
    const audioSession = (navigator as NavigatorWithAudioSession).audioSession;
    if (audioSession) {
      try {
        audioSession.type = this.originalAudioSessionType;
      } catch {
        // 忽略浏览器拒绝恢复音频会话类型
      }
    }
    this.originalAudioSessionType = null;
  }

  private resumeContext(ctx: AudioContext, restart = false): void {
    if (this.resumePromise) return;
    const resumePromise = (restart ? ctx.suspend().then(() => ctx.resume()) : ctx.resume())
      .then(() => {
        if (this.ctx !== ctx || ctx.state !== 'running' || !this.enabled) {
          this.pendingSounds = [];
          return;
        }
        const queued = this.pendingSounds.splice(0);
        queued.forEach(({ group, options }) => this.playBuffer(group, options));
      })
      .catch(() => {
        this.pendingSounds = [];
      });
    this.resumePromise = resumePromise;
    void resumePromise.finally(() => {
      if (this.resumePromise === resumePromise) this.resumePromise = null;
    });
  }

  private clearCrackleTimers(): void {
    this.crackleTimers.forEach((id) => window.clearTimeout(id));
    this.crackleTimers.clear();
  }

  private ensureReady(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      try {
        const ctx = new AudioCtx();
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
      } catch {
        return null;
      }
    }

    if (!this.loadPromise && this.ctx) {
      this.loadPromise = this.preloadAll(this.ctx);
    }

    return this.ctx;
  }

  private async preloadAll(ctx: AudioContext): Promise<void> {
    const groups = Object.keys(SOUND_FILES) as SoundGroup[];
    await Promise.all(
      groups.map(async (group) => {
        const decoded: AudioBuffer[] = [];
        await Promise.all(
          SOUND_FILES[group].map(async (dataUrl) => {
            try {
              const res = await fetch(dataUrl);
              if (!res.ok) return;
              const arrBuf = await res.arrayBuffer();
              const audioBuf = await decodeAudioBuffer(ctx, arrBuf.slice(0));
              decoded.push(audioBuf);
            } catch {
              // 忽略单条音频加载失败，不影响其余采样播放
            }
          }),
        );
        if (decoded.length > 0) {
          this.buffers[group] = decoded;
        }
      }),
    );
  }

  private playBuffer(
    group: SoundGroup,
    options: PlayBufferOptions,
  ): void {
    if (!this.enabled) return;
    const ctx = this.ensureReady();
    if (!ctx) return;
    if (ctx.state === 'suspended' && this.resumePromise) {
      if (this.pendingSounds.length < 16) this.pendingSounds.push({ group, options });
      return;
    }
    if (ctx.state !== 'running') return;
    const pool = this.buffers[group];
    if (!pool || pool.length === 0) {
      const loading = this.loadPromise;
      if (loading) {
        void loading.then(() => {
          if (this.enabled && this.buffers[group]?.length) this.playBuffer(group, options);
        });
      }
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
    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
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

    const startAt = ctx.currentTime + (options.delaySec ?? 0);
    source.start(startAt);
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
    this.restoreAudioSession();
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.compressor = null;
    this.buffers = {};
    this.loadPromise = null;
    this.resumePromise = null;
    this.pendingSounds = [];
  }
}
