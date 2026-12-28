export const SILENT_WAV_DATA_URL =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

type NavigatorWithAudioSession = Navigator & {
  audioSession?: {
    type: string;
  };
};

type WindowWithWebkitAudio = Window & {
  webkitAudioContext?: typeof AudioContext;
};

const playbackSessionOwners = new Set<string>();
const idleSessionListeners = new Set<() => void>();
let savedAudioSessionType: string | null = null;
let legacyIOSAudioUnlocked = false;

export function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  return window.AudioContext || (window as WindowWithWebkitAudio).webkitAudioContext || null;
}

// 旧版无 navigator.audioSession 的 iOS Safari 需借由极短静音 HTMLAudio 唤醒媒体通道
export function unlockLegacyIOSMediaChannel(): void {
  if (legacyIOSAudioUnlocked || !isIOSLikeDevice() || getAudioSession()) return;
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

// iOS/iPadOS Safari 虽可能允许 JS 读写 audio.volume，但系统硬件管线始终忽略该属性，必须显式识别
export function isIOSLikeDevice(): boolean {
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

export function hasActivePlaybackSession(): boolean {
  return playbackSessionOwners.size > 0;
}

export function onPlaybackSessionIdle(listener: () => void): () => void {
  idleSessionListeners.add(listener);
  return () => {
    idleSessionListeners.delete(listener);
  };
}

// 跨模块引用计数管理全局 playback 会话，避免烟花引擎卸载时将正在播歌的背景电台误切回 ambient
export function acquirePlaybackAudioSession(owner: string): void {
  const audioSession = getAudioSession();
  if (savedAudioSessionType === null && audioSession) {
    savedAudioSessionType = audioSession.type;
  }
  playbackSessionOwners.add(owner);
  if (audioSession && audioSession.type !== 'playback') {
    try {
      audioSession.type = 'playback';
    } catch {
      // 忽略浏览器不支持的音频会话类型
    }
  }
}

export function releasePlaybackAudioSession(owner: string): void {
  if (!playbackSessionOwners.delete(owner)) return;
  if (playbackSessionOwners.size > 0) return;
  const audioSession = getAudioSession();
  const prevType = savedAudioSessionType;
  savedAudioSessionType = null;
  if (audioSession && prevType !== null) {
    try {
      audioSession.type = prevType;
    } catch {
      // 忽略浏览器拒绝恢复音频会话类型
    }
  }
  idleSessionListeners.forEach((fn) => fn());
}

// 在用户手势同步栈内播放 1 帧静音缓冲，唤醒 iOS Safari / WebKit 音频硬件管线
export function playSilentUnlockBuffer(ctx: AudioContext): void {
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

// 兼容旧版 Safari / WebKit 仅支持回调形式 decodeAudioData 的实现
export function decodeAudioBuffer(ctx: AudioContext, data: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise((resolve, reject) => {
    const maybePromise = ctx.decodeAudioData(data, resolve, reject);
    if (maybePromise && typeof maybePromise.then === 'function') {
      maybePromise.then(resolve, reject);
    }
  });
}
