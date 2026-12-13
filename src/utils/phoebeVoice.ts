import { resolveAsset } from './assets';

const INTRO_CLIP = 'audio/phoebe/wa-feibijiubi.mp3';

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
  'audio/phoebe/feiba-01.mp3',
  'audio/phoebe/feiba-02.mp3',
  'audio/phoebe/feiba-03.mp3',
  'audio/phoebe/feiba-04.mp3',
  'audio/phoebe/feiba-05.mp3',
];

const ALL_CLIPS: readonly string[] = [
  INTRO_CLIP,
  ...RANDOM_CLIPS.filter((clip) => clip !== INTRO_CLIP),
];

const VOICE_CACHE_NAME = 'phoebe-voice-v1';
const PRELOAD_CONCURRENCY = 4;
const WEB_AUDIO_GAIN = 1;

export interface PlayVoiceOptions {
  cooldownMs?: number;
  onSpeakingChange?: (speaking: boolean) => void;
}

function decodeAudioBuffer(ctx: AudioContext, data: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise((resolve, reject) => {
    const maybePromise = ctx.decodeAudioData(data, resolve, reject);
    if (maybePromise && typeof maybePromise.then === 'function') {
      maybePromise.then(resolve, reject);
    }
  });
}

function shuffleIndices(length: number, avoidFirst: number): number[] {
  const arr = Array.from({ length }, (_, i) => i);
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  if (arr.length > 1 && arr[0] === avoidFirst) {
    const swapIdx = 1 + Math.floor(Math.random() * (arr.length - 1));
    [arr[0], arr[swapIdx]] = [arr[swapIdx], arr[0]];
  }
  return arr;
}

class PhoebeVoicePlayer {
  private randomQueue: number[] = [];
  private lastRandomIndex = -1;
  private ctx: AudioContext | null = null;
  private gainNode: GainNode | null = null;
  private rawBufferCache = new Map<string, ArrayBuffer>();
  private byteLoadingPromises = new Map<string, Promise<ArrayBuffer | null>>();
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
  private idleSuspendTimer: number | null = null;

  private clearIdleSuspend() {
    if (this.idleSuspendTimer !== null) {
      window.clearTimeout(this.idleSuspendTimer);
      this.idleSuspendTimer = null;
    }
  }

  private scheduleIdleSuspend() {
    this.clearIdleSuspend();
    if (!this.ctx || typeof window === 'undefined') return;
    this.idleSuspendTimer = window.setTimeout(() => {
      this.idleSuspendTimer = null;
      if (!this.activeSource && this.ctx && this.ctx.state === 'running') {
        void this.ctx.suspend().catch(() => {});
      }
    }, 12000);
  }

  private ensureAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (this.ctx) {
      const state = String(this.ctx.state);
      if (state === 'closed') {
        this.ctx = null;
        this.gainNode = null;
        this.bufferCache.clear();
        this.loadingPromises.clear();
      } else {
        if (state === 'suspended' || state === 'interrupted') {
          void this.ctx.resume().catch(() => {});
        }
        return this.ctx;
      }
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    try {
      const ctx = new AudioCtx();
      const gain = ctx.createGain();
      gain.gain.value = WEB_AUDIO_GAIN;
      gain.connect(ctx.destination);

      this.ctx = ctx;
      this.gainNode = gain;
      this.decodePreloadedBytes(ctx);
      return ctx;
    } catch {
      return null;
    }
  }

  private async openVoiceCache(): Promise<Cache | null> {
    if (typeof window === 'undefined' || !('caches' in window)) return null;
    try {
      return await window.caches.open(VOICE_CACHE_NAME);
    } catch {
      return null;
    }
  }

  private isValidAudioResponse(resp: Response): boolean {
    if (!resp.ok) return false;
    const contentType = resp.headers.get('content-type')?.toLowerCase() ?? '';
    return !contentType.includes('text/html');
  }

  private canPlayNow(options?: PlayVoiceOptions): boolean {
    if (typeof window === 'undefined' || this.isSpeaking) return false;
    const now = performance.now();
    const cooldownMs = options?.cooldownMs ?? 240;
    return now - this.lastPlayedAt >= cooldownMs;
  }

  private fetchBytes(url: string): Promise<ArrayBuffer | null> {
    const raw = this.rawBufferCache.get(url);
    if (raw) return Promise.resolve(raw);

    const pending = this.byteLoadingPromises.get(url);
    if (pending) return pending;

    const promise = (async () => {
      try {
        const cache = await this.openVoiceCache();
        const cachedResp = await cache?.match(url);
        if (cachedResp) {
          if (this.isValidAudioResponse(cachedResp)) {
            const buf = await cachedResp.arrayBuffer();
            this.rawBufferCache.set(url, buf);
            return buf;
          }
          void cache?.delete(url).catch(() => {});
        }

        const resp = await fetch(url);
        if (!this.isValidAudioResponse(resp)) return null;
        if (cache) {
          void cache.put(url, resp.clone()).catch(() => {});
        }
        const buf = await resp.arrayBuffer();
        this.rawBufferCache.set(url, buf);
        return buf;
      } catch {
        return null;
      } finally {
        this.byteLoadingPromises.delete(url);
      }
    })();

    this.byteLoadingPromises.set(url, promise);
    return promise;
  }

  private loadBuffer(ctx: AudioContext, url: string): Promise<AudioBuffer | null> {
    const cached = this.bufferCache.get(url);
    if (cached) return Promise.resolve(cached);

    const pending = this.loadingPromises.get(url);
    if (pending) return pending;

    const promise = this.fetchBytes(url)
      .then((buf) => (buf ? decodeAudioBuffer(ctx, buf.slice(0)) : null))
      .then((decoded) => {
        if (decoded) {
          this.bufferCache.set(url, decoded);
          this.rawBufferCache.delete(url);
        }
        this.loadingPromises.delete(url);
        return decoded;
      })
      .catch(() => {
        this.rawBufferCache.delete(url);
        this.loadingPromises.delete(url);
        void this.openVoiceCache().then((cache) => cache?.delete(url)).catch(() => {});
        return null;
      });

    this.loadingPromises.set(url, promise);
    return promise;
  }

  private decodePreloadedBytes(ctx: AudioContext) {
    for (const path of ALL_CLIPS) {
      const url = resolveAsset(path);
      if (!this.bufferCache.has(url) && this.rawBufferCache.has(url)) {
        void this.loadBuffer(ctx, url);
      }
    }
  }

  public preloadAll() {
    if (typeof window === 'undefined' || this.preloadingStarted) return;
    this.preloadingStarted = true;

    const urls = ALL_CLIPS.map((path) => resolveAsset(path));
    let cursor = 0;

    const worker = async () => {
      while (cursor < urls.length) {
        const url = urls[cursor];
        cursor += 1;
        if (this.bufferCache.has(url)) continue;
        if (this.ctx) {
          await this.loadBuffer(this.ctx, url);
        } else {
          await this.fetchBytes(url);
        }
      }
    };

    const workerCount = Math.min(PRELOAD_CONCURRENCY, urls.length);
    for (let i = 0; i < workerCount; i += 1) {
      void worker();
    }
  }

  private stopActiveNodes() {
    if (this.activeSource) {
      this.activeSource.onended = null;
      try {
        this.activeSource.stop();
      } catch {
        // 已自然结束的节点无需处理
      }
      this.activeSource.disconnect();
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

  private finishFallbackAudio(audio: HTMLAudioElement, token: number) {
    if (this.playToken !== token) return;
    audio.onended = null;
    audio.onerror = null;
    if (this.activeFallbackAudio === audio) {
      this.activeFallbackAudio = null;
    }
    this.isSpeaking = false;
    this.speakingCb?.(false);
  }

  private playWithFallback(url: string, token: number) {
    let audio = this.fallbackAudioCache.get(url);
    if (!audio) {
      audio = new Audio(url);
      audio.preload = 'auto';
      this.fallbackAudioCache.set(url, audio);
    }

    audio.volume = 1;
    audio.currentTime = 0;
    audio.onended = () => this.finishFallbackAudio(audio, token);
    audio.onerror = () => this.finishFallbackAudio(audio, token);
    this.activeFallbackAudio = audio;
    this.speakingCb?.(true);
    audio.play().catch(() => {
      this.finishFallbackAudio(audio, token);
    });
  }

  private playPath(path: string, options?: PlayVoiceOptions) {
    if (!this.canPlayNow(options)) return;
    this.lastPlayedAt = performance.now();
    this.isSpeaking = true;

    this.clearIdleSuspend();
    const token = ++this.playToken;
    const url = resolveAsset(path);
    this.speakingCb = options?.onSpeakingChange ?? this.speakingCb;
    this.stopActiveNodes();

    const ctx = this.ensureAudioContext();
    if (!ctx || !this.gainNode) {
      this.playWithFallback(url, token);
      return;
    }

    const startBuffer = async (buffer: AudioBuffer) => {
      if (this.playToken !== token) return;
      if (!this.ctx || !this.gainNode) {
        this.isSpeaking = false;
        this.speakingCb?.(false);
        return;
      }
      const audioCtx = this.ctx;
      // AudioContext 休眠或被 iOS 后台中断后必须确认恢复为 running 再启动节点，防止挂起态下 onended 永不触发导致背景音一直被压低
      const ctxState = String(audioCtx.state);
      if (ctxState === 'suspended' || ctxState === 'interrupted') {
        try {
          await audioCtx.resume();
        } catch {
          // 策略拦截交由下方状态判断回退
        }
        if (this.playToken !== token) return;
        if (this.ctx !== audioCtx || !this.gainNode) {
          this.isSpeaking = false;
          this.speakingCb?.(false);
          return;
        }
      }
      if (audioCtx.state !== 'running') {
        this.playWithFallback(url, token);
        return;
      }

      const source = audioCtx.createBufferSource();
      source.buffer = buffer;
      source.connect(this.gainNode);
      source.onended = () => {
        if (this.playToken === token) {
          this.activeSource = null;
          this.isSpeaking = false;
          this.speakingCb?.(false);
          this.scheduleIdleSuspend();
        }
      };
      this.activeSource = source;
      this.speakingCb?.(true);
      try {
        source.start(0);
      } catch {
        if (this.playToken === token) {
          source.onended = null;
          this.activeSource = null;
          this.isSpeaking = false;
          this.speakingCb?.(false);
          this.scheduleIdleSuspend();
        }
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

  public playIntro(options?: Omit<PlayVoiceOptions, 'cooldownMs'>) {
    const playOpts: PlayVoiceOptions = { ...options, cooldownMs: 0 };
    if (!this.canPlayNow(playOpts)) return;
    // 同步记为最近播放项，避免刚播完出场句后下一次随机立刻连续重复
    this.lastRandomIndex = 0;
    this.randomQueue = this.randomQueue.filter((idx) => idx !== 0);
    this.playPath(INTRO_CLIP, playOpts);
  }

  public playRandom(options?: PlayVoiceOptions) {
    if (!this.canPlayNow(options)) return;
    if (this.randomQueue.length === 0) {
      this.randomQueue = shuffleIndices(RANDOM_CLIPS.length, this.lastRandomIndex);
    }
    const nextIdx = this.randomQueue.shift() ?? 0;
    this.lastRandomIndex = nextIdx;
    this.playPath(RANDOM_CLIPS[nextIdx], options);
  }

  public stop() {
    this.playToken += 1;
    this.stopActiveNodes();
    this.isSpeaking = false;
    this.speakingCb?.(false);
    this.scheduleIdleSuspend();
  }
}

export const phoebeVoice = new PhoebeVoicePlayer();
