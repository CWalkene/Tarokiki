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

const WEB_AUDIO_GAIN = 1;

export interface PlayVoiceOptions {
  muted?: boolean;
  cooldownMs?: number;
  onSpeakingChange?: (speaking: boolean) => void;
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
  private bufferCache = new Map<string, AudioBuffer>();
  private loadingPromises = new Map<string, Promise<AudioBuffer | null>>();
  private activeSource: AudioBufferSourceNode | null = null;
  private fallbackAudioCache = new Map<string, HTMLAudioElement>();
  private activeFallbackAudio: HTMLAudioElement | null = null;
  private speakingCb: ((speaking: boolean) => void) | null = null;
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
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      return this.ctx;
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
      return ctx;
    } catch {
      return null;
    }
  }

  private loadBuffer(ctx: AudioContext, url: string): Promise<AudioBuffer | null> {
    const cached = this.bufferCache.get(url);
    if (cached) return Promise.resolve(cached);

    const pending = this.loadingPromises.get(url);
    if (pending) return pending;

    const promise = fetch(url)
      .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error('load failed'))))
      .then((buf) => ctx.decodeAudioData(buf))
      .then((decoded) => {
        this.bufferCache.set(url, decoded);
        this.loadingPromises.delete(url);
        return decoded;
      })
      .catch(() => {
        this.loadingPromises.delete(url);
        return null;
      });

    this.loadingPromises.set(url, promise);
    return promise;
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
      this.activeFallbackAudio.pause();
      this.activeFallbackAudio.currentTime = 0;
      this.activeFallbackAudio = null;
    }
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
    audio.onended = () => {
      if (this.playToken === token) {
        this.activeFallbackAudio = null;
        this.speakingCb?.(false);
      }
    };
    this.activeFallbackAudio = audio;
    audio.play().catch(() => {
      if (this.playToken === token) {
        this.speakingCb?.(false);
      }
    });
  }

  private playPath(path: string, options?: PlayVoiceOptions) {
    if (typeof window === 'undefined' || options?.muted) return;

    const now = performance.now();
    const cooldownMs = options?.cooldownMs ?? 240;
    if (now - this.lastPlayedAt < cooldownMs) return;
    this.lastPlayedAt = now;

    this.clearIdleSuspend();
    const token = ++this.playToken;
    const url = resolveAsset(path);
    this.speakingCb = options?.onSpeakingChange ?? this.speakingCb;
    this.stopActiveNodes();
    this.speakingCb?.(true);

    const ctx = this.ensureAudioContext();
    if (!ctx || !this.gainNode) {
      this.playWithFallback(url, token);
      return;
    }

    const startBuffer = (buffer: AudioBuffer) => {
      if (this.playToken !== token || !this.ctx || !this.gainNode) return;
      const source = this.ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(this.gainNode);
      source.onended = () => {
        if (this.playToken === token) {
          this.activeSource = null;
          this.speakingCb?.(false);
          this.scheduleIdleSuspend();
        }
      };
      this.activeSource = source;
      source.start(0);
    };

    const cached = this.bufferCache.get(url);
    if (cached) {
      startBuffer(cached);
      return;
    }

    void this.loadBuffer(ctx, url).then((decoded) => {
      if (this.playToken !== token) return;
      if (decoded) {
        startBuffer(decoded);
      } else {
        this.playWithFallback(url, token);
      }
    });
  }

  public playIntro(options?: Omit<PlayVoiceOptions, 'cooldownMs'>) {
    // 同步记为最近播放项，避免刚播完出场句后下一次随机立刻连续重复
    this.lastRandomIndex = 0;
    this.randomQueue = this.randomQueue.filter((idx) => idx !== 0);
    this.playPath(INTRO_CLIP, { ...options, cooldownMs: 0 });
  }

  public playRandom(options?: PlayVoiceOptions) {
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
    this.speakingCb?.(false);
    this.scheduleIdleSuspend();
  }
}

export const phoebeVoice = new PhoebeVoicePlayer();
