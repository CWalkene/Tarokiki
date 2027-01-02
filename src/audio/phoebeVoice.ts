import { resolveAsset } from '../lib/assets';
import { releasePlaybackAudioSession } from './audioCompat';
import { shuffleWithoutRepeat } from '../lib/random';
import { safeStopAndDisconnect, sharedAudio } from './sharedAudio';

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

const ALL_CLIPS: readonly string[] = [...new Set([INTRO_CLIP, ...RANDOM_CLIPS])];

interface ClipQueue {
  clips: readonly string[];
  queue: number[];
  lastIndex: number;
}

const VOICE_CACHE_NAME = 'phoebe-voice-v3';
const VOICE_SESSION_OWNER = 'phoebe-voice';
const PRELOAD_CONCURRENCY = 4;
const MAX_PARALLEL_VOICES = 8;

export interface PlayVoiceOptions {
  cooldownMs?: number;
  force?: boolean;
  fromUserGesture?: boolean;
  onSpeakingChange?: (speaking: boolean) => void;
}

class PhoebeVoicePlayer {
  private randomBag: ClipQueue = { clips: RANDOM_CLIPS, queue: [], lastIndex: -1 };
  private feibaBag: ClipQueue = { clips: FEIBA_CLIPS, queue: [], lastIndex: -1 };
  private boundCtx: AudioContext | null = null;
  private gainNode: GainNode | null = null;
  private bufferCache = new Map<string, AudioBuffer>();
  private loadingPromises = new Map<string, Promise<AudioBuffer | null>>();
  private preloadingStarted = false;
  private activeSource: AudioBufferSourceNode | null = null;
  private fallbackAudioCache = new Map<string, HTMLAudioElement>();
  private activeFallbackAudio: HTMLAudioElement | null = null;
  private parallelSources = new Set<AudioBufferSourceNode>();
  private parallelFallbackAudios = new Set<HTMLAudioElement>();
  private parallelGainNode: GainNode | null = null;
  private parallelCompressor: DynamicsCompressorNode | null = null;
  private parallelStopToken = 0;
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
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        this.releaseSessionIfIdleInBackground();
      });
    }
  }

  private hasActivePlayback(): boolean {
    return (
      this.isSpeaking || this.parallelSources.size > 0 || this.parallelFallbackAudios.size > 0
    );
  }

  private releaseSessionIfIdleInBackground(): void {
    if (
      typeof document !== 'undefined' &&
      document.visibilityState !== 'visible' &&
      !this.hasActivePlayback()
    ) {
      releasePlaybackAudioSession(VOICE_SESSION_OWNER);
    }
  }

  private stopActiveSource(): void {
    if (!this.activeSource) return;
    this.activeSource.onended = null;
    safeStopAndDisconnect(this.activeSource);
    this.activeSource = null;
  }

  private detachGraph(): void {
    this.parallelStopToken += 1;
    this.stopActiveSource();
    this.stopParallelSources();
    if (this.isSpeaking && !this.activeFallbackAudio && this.parallelFallbackAudios.size === 0) {
      this.playToken += 1;
      this.isSpeaking = false;
      this.speakingCb?.(false);
    }
    this.releaseSessionIfIdleInBackground();
    safeStopAndDisconnect(this.gainNode);
    safeStopAndDisconnect(this.parallelGainNode);
    safeStopAndDisconnect(this.parallelCompressor);
    this.boundCtx = null;
    this.gainNode = null;
    this.parallelGainNode = null;
    this.parallelCompressor = null;
    this.bufferCache.clear();
    this.loadingPromises.clear();
  }

  private stopParallelSources(): void {
    for (const src of this.parallelSources) {
      src.onended = null;
      safeStopAndDisconnect(src);
    }
    this.parallelSources.clear();
  }

  private stopParallelFallbackAudios(): void {
    for (const audio of this.parallelFallbackAudios) {
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      audio.currentTime = 0;
    }
    this.parallelFallbackAudios.clear();
  }

  private notifySpeakingState(cb?: ((speaking: boolean) => void) | null): void {
    const active = this.hasActivePlayback();
    if (!active) {
      this.releaseSessionIfIdleInBackground();
    }
    const callback = cb ?? this.speakingCb;
    if (!callback) return;
    callback(active);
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
      const parallelCompressor = ctx.createDynamicsCompressor();
      parallelCompressor.threshold.value = -14;
      parallelCompressor.knee.value = 18;
      parallelCompressor.ratio.value = 4;
      parallelCompressor.attack.value = 0.004;
      parallelCompressor.release.value = 0.12;
      parallelCompressor.connect(ctx.destination);
      const parallelGain = ctx.createGain();
      parallelGain.gain.value = 0.8;
      parallelGain.connect(parallelCompressor);
      this.boundCtx = ctx;
      this.gainNode = gain;
      this.parallelGainNode = parallelGain;
      this.parallelCompressor = parallelCompressor;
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
    this.stopActiveSource();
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
    this.notifySpeakingState();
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
      ? sharedAudio.ensureContext({ fromUserGesture: true, sessionOwner: VOICE_SESSION_OWNER })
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
        safeStopAndDisconnect(source);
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

  private pickNextClip(bag: ClipQueue): string {
    if (bag.queue.length === 0) {
      const indices = Array.from({ length: bag.clips.length }, (_, i) => i);
      bag.queue = shuffleWithoutRepeat(indices, bag.lastIndex >= 0 ? bag.lastIndex : undefined);
    }
    const nextIdx = bag.queue.shift() ?? 0;
    bag.lastIndex = nextIdx;
    return bag.clips[nextIdx];
  }

  public playIntro(options?: Omit<PlayVoiceOptions, 'cooldownMs'>): void {
    const playOpts: PlayVoiceOptions = { ...options, cooldownMs: 0 };
    if (!this.canPlayNow(playOpts)) return;
    // 同步记为最近播放项，避免刚播完出场句后下一次随机立刻连续重复
    this.randomBag.lastIndex = 0;
    this.randomBag.queue = this.randomBag.queue.filter((idx) => idx !== 0);
    this.playPath(INTRO_CLIP, playOpts);
  }

  public playRandom(options?: PlayVoiceOptions): void {
    if (!this.canPlayNow(options)) return;
    this.playPath(this.pickNextClip(this.randomBag), options);
  }

  public playRandomParallel(options?: Pick<PlayVoiceOptions, 'fromUserGesture' | 'onSpeakingChange'>): void {
    if (typeof window === 'undefined') return;
    if (this.parallelSources.size + this.parallelFallbackAudios.size >= MAX_PARALLEL_VOICES) {
      return;
    }

    const token = this.parallelStopToken;
    const cb = options?.onSpeakingChange ?? this.speakingCb;
    this.speakingCb = cb;
    const url = resolveAsset(this.pickNextClip(this.randomBag));
    const fromUserGesture = options?.fromUserGesture ?? false;
    const ctx = fromUserGesture
      ? sharedAudio.ensureContext({ fromUserGesture: true, sessionOwner: VOICE_SESSION_OWNER })
      : sharedAudio.getContext();
    if (ctx) this.bindContext(ctx);

    const playFallback = () => {
      if (this.parallelStopToken !== token) return;
      const audio = new Audio(url);
      audio.volume = 0.85;
      const done = () => {
        audio.onended = null;
        audio.onerror = null;
        this.parallelFallbackAudios.delete(audio);
        this.notifySpeakingState(cb);
      };
      audio.onended = done;
      audio.onerror = done;
      this.parallelFallbackAudios.add(audio);
      this.notifySpeakingState(cb);
      try {
        const p = audio.play();
        if (p && typeof p.catch === 'function') p.catch(done);
      } catch {
        done();
      }
    };

    if (!ctx || !this.parallelGainNode) {
      playFallback();
      return;
    }

    const startBuffer = async (buffer: AudioBuffer) => {
      if (this.parallelStopToken !== token) return;
      const running = await sharedAudio.resume(ctx);
      if (this.parallelStopToken !== token) return;
      if (!running || this.boundCtx !== ctx || !this.parallelGainNode) {
        playFallback();
        return;
      }
      if (this.parallelSources.size + this.parallelFallbackAudios.size >= MAX_PARALLEL_VOICES) {
        return;
      }
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(this.parallelGainNode);
      source.onended = () => {
        try {
          source.disconnect();
        } catch {
          // 忽略已断开节点
        }
        this.parallelSources.delete(source);
        this.notifySpeakingState(cb);
      };
      this.parallelSources.add(source);
      this.notifySpeakingState(cb);
      try {
        source.start(0);
      } catch {
        source.onended = null;
        safeStopAndDisconnect(source);
        this.parallelSources.delete(source);
        this.notifySpeakingState(cb);
      }
    };

    const cached = this.bufferCache.get(url);
    if (cached) {
      void startBuffer(cached);
      return;
    }
    void this.loadBuffer(ctx, url).then((decoded) => {
      if (this.parallelStopToken !== token) return;
      if (decoded) {
        void startBuffer(decoded);
      } else {
        playFallback();
      }
    });
  }

  public preloadIntro(): void {
    if (typeof window === 'undefined') return;
    const url = resolveAsset(INTRO_CLIP);
    if (this.bufferCache.has(url)) return;
    const ctx = sharedAudio.getContext();
    if (ctx && this.boundCtx === ctx) {
      void this.loadBuffer(ctx, url);
    } else {
      void sharedAudio.fetchRawBytes(url, { cacheName: VOICE_CACHE_NAME });
    }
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
    const ctx = sharedAudio.ensureContext({
      fromUserGesture: true,
      sessionOwner: VOICE_SESSION_OWNER,
    });
    if (ctx) {
      this.bindContext(ctx);
    }
    this.preloadFeiba();
  }

  public playFeiba(options?: PlayVoiceOptions): void {
    if (!this.canPlayNow(options)) return;
    this.playPath(this.pickNextClip(this.feibaBag), options);
  }

  public stop(): void {
    this.playToken += 1;
    this.parallelStopToken += 1;
    this.stopActiveNodes();
    this.stopParallelSources();
    this.stopParallelFallbackAudios();
    this.isSpeaking = false;
    this.speakingCb?.(false);
    this.releaseSessionIfIdleInBackground();
  }
}

export const phoebeVoice = new PhoebeVoicePlayer();
