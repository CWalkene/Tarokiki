import { resolveAsset } from './assets';
import { shuffleWithoutRepeat } from './random';
import { sharedAudio } from './sharedAudio';

const INTRO_CLIP = 'audio/phoebe/wa-feibijiubi.mp3';

const FEIBA_CLIPS: readonly string[] = [
  'audio/phoebe/feiba-01.mp3',
  'audio/phoebe/feiba-02.mp3',
  'audio/phoebe/feiba-03.mp3',
  'audio/phoebe/feiba-04.mp3',
  'audio/phoebe/feiba-05.mp3',
];

const RANDOM_CLIPS: readonly string[] = [
  'audio/phoebe/wa-feibijiubi.mp3',
  'audio/phoebe/feibibi-01.mp3',
  'audio/phoebe/feibibi-02.mp3',
  'audio/phoebe/feibibi-03.mp3',
  'audio/phoebe/feibibi-04.mp3',
  'audio/phoebe/feibibi-05.mp3',
  'audio/phoebe/feibibi-06.mp3',
  'audio/phoebe/feibibi-07.mp3',
  'audio/phoebe/feibibi-08.mp3',
  ...FEIBA_CLIPS,
];

const ALL_CLIPS: readonly string[] = [
  INTRO_CLIP,
  ...RANDOM_CLIPS.filter((clip) => clip !== INTRO_CLIP),
];

const VOICE_CACHE_NAME = 'phoebe-voice-v1';
const PRELOAD_CONCURRENCY = 4;

export interface PlayVoiceOptions {
  cooldownMs?: number;
  force?: boolean;
  fromUserGesture?: boolean;
  onSpeakingChange?: (speaking: boolean) => void;
}

class PhoebeVoicePlayer {
  private randomQueue: number[] = [];
  private lastRandomIndex = -1;
  private feibaQueue: number[] = [];
  private lastFeibaIndex = -1;
  private boundCtx: AudioContext | null = null;
  private gainNode: GainNode | null = null;
  private bufferCache = new Map<string, AudioBuffer>();
  private loadingPromises = new Map<string, Promise<AudioBuffer | null>>();
  private preloadingStarted = false;
  private activeSource: AudioBufferSourceNode | null = null;
  private fallbackAudioCache = new Map<string, HTMLAudioElement>();
  private activeFallbackAudio: HTMLAudioElement | null = null;
  private speakingCb: ((speaking: boolean) => void) | null = null;
  private isSpeaking = false;
  private playToken = 0;
  private lastPlayedAt = 0;

  constructor() {
    sharedAudio.onContextChange((nextCtx) => {
      if (this.boundCtx === nextCtx) return;
      this.detachGraph();
      if (nextCtx) {
        this.bindContext(nextCtx);
      }
    });
  }

  private detachGraph(): void {
    if (this.activeSource) {
      this.activeSource.onended = null;
      try {
        this.activeSource.stop();
      } catch {
        // 已自然结束的节点无需处理
      }
      try {
        this.activeSource.disconnect();
      } catch {
        // 忽略已断开的节点
      }
      this.activeSource = null;
    }
    if (this.isSpeaking && !this.activeFallbackAudio) {
      this.playToken += 1;
      this.isSpeaking = false;
      this.speakingCb?.(false);
    }
    try {
      this.gainNode?.disconnect();
    } catch {
      // 忽略已断开的节点
    }
    this.boundCtx = null;
    this.gainNode = null;
    this.bufferCache.clear();
    this.loadingPromises.clear();
  }

  private bindContext(ctx: AudioContext): GainNode | null {
    if (this.boundCtx === ctx && this.gainNode) {
      return this.gainNode;
    }
    this.detachGraph();
    try {
      const gain = ctx.createGain();
      gain.gain.value = 1;
      gain.connect(ctx.destination);
      this.boundCtx = ctx;
      this.gainNode = gain;
      this.decodePreloadedBytes(ctx);
      return gain;
    } catch {
      return null;
    }
  }

  private canPlayNow(options?: PlayVoiceOptions): boolean {
    if (typeof window === 'undefined') return false;
    if (options?.force) return true;
    if (this.isSpeaking) return false;
    const now = performance.now();
    const cooldownMs = options?.cooldownMs ?? 240;
    return now - this.lastPlayedAt >= cooldownMs;
  }

  private loadBuffer(ctx: AudioContext, url: string): Promise<AudioBuffer | null> {
    const cached = this.bufferCache.get(url);
    if (cached) return Promise.resolve(cached);

    const pending = this.loadingPromises.get(url);
    if (pending) return pending;

    const promise = sharedAudio
      .decodeUrl(ctx, url, { cacheName: VOICE_CACHE_NAME, keepRawBytes: false })
      .then((decoded) => {
        if (decoded && this.boundCtx === ctx) {
          this.bufferCache.set(url, decoded);
        }
        return decoded;
      })
      .finally(() => {
        if (this.loadingPromises.get(url) === promise) {
          this.loadingPromises.delete(url);
        }
      });

    this.loadingPromises.set(url, promise);
    return promise;
  }

  private decodePreloadedBytes(ctx: AudioContext): void {
    for (const path of ALL_CLIPS) {
      const url = resolveAsset(path);
      if (!this.bufferCache.has(url) && sharedAudio.getCachedRawBytes(url)) {
        void this.loadBuffer(ctx, url);
      }
    }
  }

  public preloadAll(): void {
    if (typeof window === 'undefined' || this.preloadingStarted) return;
    this.preloadingStarted = true;

    const urls = ALL_CLIPS.map((path) => resolveAsset(path));
    let cursor = 0;

    const worker = async () => {
      while (cursor < urls.length) {
        const url = urls[cursor++];
        if (this.bufferCache.has(url)) continue;
        const ctx = sharedAudio.getContext();
        if (ctx && this.boundCtx === ctx) {
          await this.loadBuffer(ctx, url);
        } else {
          await sharedAudio.fetchRawBytes(url, { cacheName: VOICE_CACHE_NAME });
        }
      }
    };

    const workerCount = Math.min(PRELOAD_CONCURRENCY, urls.length);
    for (let i = 0; i < workerCount; i += 1) {
      void worker();
    }
  }

  private stopActiveNodes(): void {
    if (this.activeSource) {
      this.activeSource.onended = null;
      try {
        this.activeSource.stop();
      } catch {
        // 已自然结束的节点无需处理
      }
      try {
        this.activeSource.disconnect();
      } catch {
        // 忽略已断开的节点
      }
      this.activeSource = null;
    }
    if (this.activeFallbackAudio) {
      this.activeFallbackAudio.onended = null;
      this.activeFallbackAudio.onerror = null;
      this.activeFallbackAudio.pause();
      this.activeFallbackAudio.currentTime = 0;
      this.activeFallbackAudio = null;
    }
  }

  private finishPlayback(token: number): void {
    if (this.playToken !== token) return;
    this.isSpeaking = false;
    this.speakingCb?.(false);
  }

  private playWithFallback(url: string, token: number): void {
    let audio = this.fallbackAudioCache.get(url);
    if (!audio) {
      audio = new Audio(url);
      audio.preload = 'auto';
      this.fallbackAudioCache.set(url, audio);
    }

    const done = () => {
      if (this.playToken !== token) return;
      audio.onended = null;
      audio.onerror = null;
      if (this.activeFallbackAudio === audio) {
        this.activeFallbackAudio = null;
      }
      this.finishPlayback(token);
    };

    audio.volume = 1;
    if (audio.readyState > 0) {
      try {
        audio.currentTime = 0;
      } catch {
        // 忽略未就绪媒体元素重置播放进度异常
      }
    }
    audio.onended = done;
    audio.onerror = done;
    this.activeFallbackAudio = audio;
    this.speakingCb?.(true);
    try {
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(done);
      }
    } catch {
      done();
    }
  }

  private playPath(path: string, options?: PlayVoiceOptions): void {
    if (!this.canPlayNow(options)) return;
    this.lastPlayedAt = performance.now();
    this.speakingCb = options?.onSpeakingChange ?? this.speakingCb;
    this.stopActiveNodes();

    // 先确保共享上下文就绪，避免同步触发 onContextChange -> detachGraph 误清理本次播放状态
    const fromUserGesture = options?.fromUserGesture ?? true;
    const ctx = fromUserGesture
      ? sharedAudio.ensureContext({ fromUserGesture: true })
      : sharedAudio.getContext();
    const gain = ctx ? this.bindContext(ctx) : null;

    this.isSpeaking = true;
    const token = ++this.playToken;
    const url = resolveAsset(path);
    if (!ctx || !gain) {
      this.playWithFallback(url, token);
      return;
    }

    const startBuffer = async (buffer: AudioBuffer) => {
      if (this.playToken !== token) return;
      // AudioContext 休眠或被 iOS 后台中断后必须确认恢复为 running 再启动节点，防止 onended 永不触发导致背景音一直被压低
      const running = await sharedAudio.resume(ctx);
      if (this.playToken !== token) return;
      if (!running || this.boundCtx !== ctx || !this.gainNode) {
        this.playWithFallback(url, token);
        return;
      }

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(this.gainNode);
      source.onended = () => {
        try {
          source.disconnect();
        } catch {
          // 忽略已断开的节点
        }
        if (this.playToken === token) {
          this.activeSource = null;
          this.finishPlayback(token);
        }
      };
      this.activeSource = source;
      this.speakingCb?.(true);
      try {
        source.start(0);
      } catch {
        source.onended = null;
        try {
          source.disconnect();
        } catch {
          // 忽略已断开的节点
        }
        this.activeSource = null;
        this.finishPlayback(token);
      }
    };

    const cached = this.bufferCache.get(url);
    if (cached) {
      void startBuffer(cached);
      return;
    }

    void this.loadBuffer(ctx, url).then((decoded) => {
      if (this.playToken !== token) return;
      if (decoded) {
        void startBuffer(decoded);
      } else {
        this.playWithFallback(url, token);
      }
    });
  }

  public playIntro(options?: Omit<PlayVoiceOptions, 'cooldownMs'>): void {
    const playOpts: PlayVoiceOptions = { ...options, cooldownMs: 0 };
    if (!this.canPlayNow(playOpts)) return;
    // 同步记为最近播放项，避免刚播完出场句后下一次随机立刻连续重复
    this.lastRandomIndex = 0;
    this.randomQueue = this.randomQueue.filter((idx) => idx !== 0);
    this.playPath(INTRO_CLIP, playOpts);
  }

  public playRandom(options?: PlayVoiceOptions): void {
    if (!this.canPlayNow(options)) return;
    if (this.randomQueue.length === 0) {
      const indices = Array.from({ length: RANDOM_CLIPS.length }, (_, i) => i);
      this.randomQueue = shuffleWithoutRepeat(
        indices,
        this.lastRandomIndex >= 0 ? this.lastRandomIndex : undefined,
      );
    }
    const nextIdx = this.randomQueue.shift() ?? 0;
    this.lastRandomIndex = nextIdx;
    this.playPath(RANDOM_CLIPS[nextIdx], options);
  }

  public preloadFeiba(): void {
    if (typeof window === 'undefined') return;
    const ctx = sharedAudio.getContext();
    for (const path of FEIBA_CLIPS) {
      const url = resolveAsset(path);
      if (this.bufferCache.has(url)) continue;
      if (ctx && this.boundCtx === ctx) {
        void this.loadBuffer(ctx, url);
      } else {
        void sharedAudio.fetchRawBytes(url, { cacheName: VOICE_CACHE_NAME });
      }
    }
  }

  public warmUpFromUserGesture(): void {
    if (typeof window === 'undefined') return;
    const ctx = sharedAudio.ensureContext({ fromUserGesture: true });
    if (ctx) {
      this.bindContext(ctx);
    }
    this.preloadFeiba();
  }

  public playFeiba(options?: PlayVoiceOptions): void {
    if (!this.canPlayNow(options)) return;
    if (this.feibaQueue.length === 0) {
      const indices = Array.from({ length: FEIBA_CLIPS.length }, (_, i) => i);
      this.feibaQueue = shuffleWithoutRepeat(
        indices,
        this.lastFeibaIndex >= 0 ? this.lastFeibaIndex : undefined,
      );
    }
    const nextIdx = this.feibaQueue.shift() ?? 0;
    this.lastFeibaIndex = nextIdx;
    this.playPath(FEIBA_CLIPS[nextIdx], options);
  }

  public stop(): void {
    this.playToken += 1;
    this.stopActiveNodes();
    this.isSpeaking = false;
    this.speakingCb?.(false);
  }
}

export const phoebeVoice = new PhoebeVoicePlayer();
