import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { PlayMode, Track } from '../types/music';
import { resolveAsset } from '../utils/assets';

const DEFAULT_VOLUME = 0.45;
const FADE_IN_MS = 480;
const FADE_OUT_MS = 320;
const SWITCH_FADE_OUT_MS = 140;
const SHORT_FADE_COMMIT_THRESHOLD_MS = 600;
const ERROR_SKIP_DELAY_MS = 2500;
const MAX_CONSECUTIVE_FAILURES = 3;
const CIRCUIT_BREAK_NOTICE_MS = 5600;
const MAX_PLAY_HISTORY = 50;
// 极短 1 帧静音 WAV，用于在真实用户手势中预解锁移动端主 Audio 元素，避免倒计时归零非手势起播触发 NotAllowedError
const SILENT_WAV_DATA_URL =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

type NavigatorWithAudioSession = Navigator & {
  audioSession?: {
    type: string;
  };
};

type WindowWithWebkitAudio = Window & {
  webkitAudioContext?: typeof AudioContext;
};

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  return window.AudioContext || (window as WindowWithWebkitAudio).webkitAudioContext || null;
}

// iOS/iPadOS Safari 虽可能允许 JS 读写 audio.volume，但系统硬件管线始终忽略该属性，必须显式识别
function isIOSLikeDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

function ensurePlaybackAudioSession(): void {
  if (typeof navigator === 'undefined') return;
  const audioSession = (navigator as NavigatorWithAudioSession).audioSession;
  if (!audioSession || audioSession.type === 'playback') return;
  try {
    audioSession.type = 'playback';
  } catch {
    // 忽略浏览器不支持的音频会话类型
  }
}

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

function decodeAudioBuffer(ctx: AudioContext, data: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise((resolve, reject) => {
    const maybePromise = ctx.decodeAudioData(data, resolve, reject);
    if (maybePromise && typeof maybePromise.then === 'function') {
      maybePromise.then(resolve, reject);
    }
  });
}

function describeAudioError(audio: HTMLAudioElement | null, err?: unknown): string {
  const mediaError = audio?.error;
  if (mediaError) {
    switch (mediaError.code) {
      case 1:
        return '加载中断 (E1)';
      case 2:
        return '网络错误 (E2)';
      case 3:
        return '音频解码失败 (E3)';
      case 4:
        return '媒体源不可用或不受支持 (E4)';
      default:
        return `媒体错误 (E${mediaError.code})`;
    }
  }
  if (err instanceof DOMException) {
    if (err.name === 'NotSupportedError') {
      return '浏览器不支持当前音频源 (NotSupported)';
    }
    return `播放异常 (${err.name})`;
  }
  if (err instanceof Error && err.name) {
    return `播放异常 (${err.name})`;
  }
  return '未知加载错误';
}

interface RadioActionsValue {
  setDrawerOpen: (open: boolean) => void;
  startPlayback: () => void;
  togglePlay: () => void;
  playTrackById: (trackId: string) => void;
  prepareFadeOut: (fromUserGesture?: boolean) => void;
  preloadTrackById: (trackId: string) => void;
  releaseFadeOutResources: () => void;
  fadeOutForDuration: (durationMs: number) => void;
  restoreVolume: () => void;
  playTrackSequence: (trackId: string, nextTrackId: string) => void;
  ensureTrackPlaying: (trackId: string, options?: { onceKey?: string }) => void;
  nextTrack: () => void;
  prevTrack: () => void;
  seekTo: (time: number) => void;
  setVolume: (vol: number) => void;
  toggleMute: () => void;
  setDucking: (active: boolean) => void;
  cyclePlayMode: () => void;
}

interface RadioPlaybackValue {
  tracks: Track[];
  isLoadingList: boolean;
  currentTrack: Track | null;
  currentIndex: number;
  isPlaying: boolean;
}

interface RadioContextValue extends RadioActionsValue, RadioPlaybackValue {
  isBuffering: boolean;
  volume: number;
  isMuted: boolean;
  isVolumeControllable: boolean;
  playMode: PlayMode;
  failedTrackIds: Set<string>;
  statusNotice: string | null;
  isDrawerOpen: boolean;
}

interface RadioProgressValue {
  currentTime: number;
  duration: number;
}

const RadioContext = createContext<RadioContextValue | null>(null);
const RadioPlaybackContext = createContext<RadioPlaybackValue | null>(null);
const RadioActionsContext = createContext<RadioActionsValue | null>(null);
const RadioProgressContext = createContext<RadioProgressValue>({ currentTime: 0, duration: 0 });

export const RadioProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [tracks, setTracks] = useState<Track[]>([]);
  const [isLoadingList, setIsLoadingList] = useState(true);
  const [currentIndex, setCurrentIndex] = useState<number>(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(DEFAULT_VOLUME);
  const [isMuted, setIsMuted] = useState(false);
  const [isVolumeControllable, setIsVolumeControllable] = useState(true);
  const [playMode, setPlayMode] = useState<PlayMode>('shuffle');
  const [failedTrackIds, setFailedTrackIds] = useState<Set<string>>(() => new Set());
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [isDrawerOpen, setDrawerOpen] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fadeRafRef = useRef<number | null>(null);
  const fadeIntervalRef = useRef<number | null>(null);
  const fadeResolveRef = useRef<(() => void) | null>(null);
  const fadeTargetRef = useRef<number | null>(null);
  const fadeDurationRef = useRef<number>(0);
  const skipTimerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const handleTrackFailureRef = useRef<(failedTrack: Track, reason?: string) => void>(() => {});
  const tracksRef = useRef<Track[]>([]);
  const currentIndexRef = useRef<number>(-1);
  const playModeRef = useRef<PlayMode>('shuffle');
  const volumeRef = useRef<number>(DEFAULT_VOLUME);
  const lastNonZeroVolumeRef = useRef<number>(DEFAULT_VOLUME);
  const isMutedRef = useRef<boolean>(false);
  const duckFactorRef = useRef<number>(1);
  const duckActiveRef = useRef<boolean>(false);
  // 严格记录用户播放意图：默认静默待命，用户点击暂停后绝不自动恢复播放
  const shouldBePlayingRef = useRef<boolean>(false);
  const userPausedRef = useRef<boolean>(true);
  const isBufferingRef = useRef<boolean>(false);
  const pendingStartOnLoadRef = useRef<boolean>(false);
  const pendingTrackIdRef = useRef<string | null>(null);
  const pendingSeekRef = useRef<number | null>(null);
  const targetTrackIdRef = useRef<string | null>(null);
  const historyRef = useRef<number[]>([]);
  const isDrawerOpenRef = useRef<boolean>(false);
  const durationRef = useRef<number>(0);
  const failedIdsRef = useRef<Set<string>>(new Set());
  const consecutiveFailuresRef = useRef<number>(0);
  const lastFailedAttemptRef = useRef<{ token: number; trackId: string } | null>(null);
  const onceTriggerKeysRef = useRef<Set<string>>(new Set());
  const queuedNextTrackIdRef = useRef<string | null>(null);
  const switchTokenRef = useRef<number>(0);
  // iOS Safari 等环境禁止脚本修改 audio.volume，运行时检测以避免空等淡出动画导致暂停延迟
  const volumeWritableRef = useRef<boolean>(true);
  const isSwitchingRef = useRef<boolean>(false);
  // 移动端（Android Chrome / WebView / iOS Safari）主 Audio 元素手势解锁与拦截补播状态
  const audioUnlockedRef = useRef<boolean>(false);
  const isUnlockingAudioRef = useRef<boolean>(false);
  const pendingAutoplayRecoveryRef = useRef<boolean>(false);
  const cleanupAutoplayRecoveryRef = useRef<(() => void) | null>(null);
  const preloadedTrackIdsRef = useRef<Set<string>>(new Set());
  // 外部长淡出（如倒计时）期间锁定静默态，防止自然切歌/桌宠语音恢复/切回前台打断
  const countdownFadeActiveRef = useRef<boolean>(false);
  const countdownFadeEndAtRef = useRef<number | null>(null);
  const countdownMutedRef = useRef<boolean>(false);
  const countdownFallbackTimerRef = useRef<number | null>(null);
  // 仅在 audio.volume 只读平台（iOS/iPadOS）按需使用 Web Audio Buffer 无缝接管淡出，避免污染主 Audio 实例
  const fadeAudioCtxRef = useRef<AudioContext | null>(null);
  const fadeAudioCtxPrimedRef = useRef<AudioContext | null>(null);
  const fadeBufferCacheRef = useRef<{ trackId: string; buffer: AudioBuffer } | null>(null);
  const fadeBufferLoadingTrackIdRef = useRef<string | null>(null);
  const fadeBufferAbortRef = useRef<AbortController | null>(null);
  const activeBufferFadeRef = useRef<{
    source: AudioBufferSourceNode;
    gain: GainNode;
    timerId: number | null;
  } | null>(null);

  tracksRef.current = tracks;
  currentIndexRef.current = currentIndex;
  playModeRef.current = playMode;
  volumeRef.current = volume;
  isMutedRef.current = isMuted;
  isDrawerOpenRef.current = isDrawerOpen;
  durationRef.current = duration;
  isBufferingRef.current = isBuffering;

  const getTargetVolume = useCallback(
    () => (isMutedRef.current ? 0 : volumeRef.current * duckFactorRef.current),
    [],
  );

  const flashNotice = useCallback((msg: string, ms = 2600) => {
    setStatusNotice(msg);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setStatusNotice(null);
      noticeTimerRef.current = null;
    }, ms);
  }, []);

  const syncAudioMuted = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const userMuted =
      isMutedRef.current || (volumeWritableRef.current && volumeRef.current <= 0.001);
    audio.muted = userMuted || countdownMutedRef.current;
  }, []);

  const clearCountdownFallbackTimer = useCallback(() => {
    if (countdownFallbackTimerRef.current !== null) {
      window.clearTimeout(countdownFallbackTimerRef.current);
      countdownFallbackTimerRef.current = null;
    }
  }, []);

  const stopBufferFade = useCallback(() => {
    const active = activeBufferFadeRef.current;
    if (!active) return;
    activeBufferFadeRef.current = null;
    if (active.timerId !== null) {
      window.clearTimeout(active.timerId);
    }
    active.source.onended = null;
    try {
      active.source.stop();
    } catch {
      // 忽略已停止节点
    }
    try {
      active.source.disconnect();
      active.gain.disconnect();
    } catch {
      // 忽略断开异常
    }
  }, []);

  const clearCountdownFadeState = useCallback(() => {
    countdownFadeActiveRef.current = false;
    countdownFadeEndAtRef.current = null;
    clearCountdownFallbackTimer();
    stopBufferFade();
    if (countdownMutedRef.current) {
      countdownMutedRef.current = false;
      syncAudioMuted();
    }
  }, [clearCountdownFallbackTimer, stopBufferFade, syncAudioMuted]);

  const cancelFade = useCallback(() => {
    if (fadeRafRef.current !== null) {
      window.cancelAnimationFrame(fadeRafRef.current);
      fadeRafRef.current = null;
    }
    if (fadeIntervalRef.current !== null) {
      window.clearInterval(fadeIntervalRef.current);
      fadeIntervalRef.current = null;
    }
    fadeDurationRef.current = 0;
    if (fadeResolveRef.current) {
      const resolve = fadeResolveRef.current;
      fadeResolveRef.current = null;
      fadeTargetRef.current = null;
      resolve();
    }
  }, []);

  const clearSkipTimer = useCallback(() => {
    if (skipTimerRef.current !== null) {
      window.clearTimeout(skipTimerRef.current);
      skipTimerRef.current = null;
    }
  }, []);

  const fadeVolume = useCallback(
    (from: number, to: number, durationMs: number): Promise<void> => {
      cancelFade();
      const audio = audioRef.current;
      if (!audio || !volumeWritableRef.current) return Promise.resolve();

      const safeFrom = Math.max(0, Math.min(1, from));
      const safeTo = Math.max(0, Math.min(1, to));
      if (durationMs <= 0 || Math.abs(safeFrom - safeTo) < 0.002) {
        audio.volume = safeTo;
        return Promise.resolve();
      }

      return new Promise((resolve) => {
        fadeResolveRef.current = resolve;
        fadeTargetRef.current = safeTo;
        fadeDurationRef.current = durationMs;
        const start = performance.now();
        audio.volume = safeFrom;

        const finish = () => {
          if (fadeRafRef.current !== null) {
            window.cancelAnimationFrame(fadeRafRef.current);
            fadeRafRef.current = null;
          }
          if (fadeIntervalRef.current !== null) {
            window.clearInterval(fadeIntervalRef.current);
            fadeIntervalRef.current = null;
          }
          fadeDurationRef.current = 0;
          fadeTargetRef.current = null;
          const done = fadeResolveRef.current;
          fadeResolveRef.current = null;
          done?.();
        };

        const tick = () => {
          const progress = Math.min(1, (performance.now() - start) / durationMs);
          const eased =
            progress < 0.5
              ? 2 * progress * progress
              : 1 - Math.pow(-2 * progress + 2, 2) / 2;
          audio.volume = Math.max(0, Math.min(1, safeFrom + (safeTo - safeFrom) * eased));
          if (progress >= 1) {
            finish();
            return true;
          }
          return false;
        };

        const step = () => {
          if (!tick()) {
            fadeRafRef.current = window.requestAnimationFrame(step);
          }
        };

        fadeRafRef.current = window.requestAnimationFrame(step);
        // 后台标签页或 macOS 窗口遮挡时 rAF 会暂停，用定时采样兜底推进同一时间轴
        fadeIntervalRef.current = window.setInterval(() => {
          tick();
        }, 100);
      });
    },
    [cancelFade],
  );

  const startWebAudioBufferFade = useCallback(
    (trackId: string, durationMs: number): boolean => {
      const audio = audioRef.current;
      const ctx = fadeAudioCtxRef.current;
      const cached = fadeBufferCacheRef.current;
      if (!audio || !ctx || !cached || cached.trackId !== trackId) {
        return false;
      }

      ensurePlaybackAudioSession();
      if (ctx.state !== 'running') {
        void ctx
          .resume()
          .then(() => {
            if (
              fadeAudioCtxRef.current !== ctx ||
              ctx.state !== 'running' ||
              !countdownFadeActiveRef.current ||
              activeBufferFadeRef.current ||
              countdownMutedRef.current
            ) {
              return;
            }
            const remainingMs = (countdownFadeEndAtRef.current ?? 0) - performance.now();
            if (remainingMs >= 200 && startWebAudioBufferFade(trackId, remainingMs)) {
              clearCountdownFallbackTimer();
            }
          })
          .catch(() => {});
        return false;
      }

      const offset = Math.max(0, audio.currentTime || 0);
      const remainingTrackSec = cached.buffer.duration - offset;
      if (remainingTrackSec <= 0.08) {
        countdownMutedRef.current = true;
        syncAudioMuted();
        return true;
      }

      stopBufferFade();

      try {
        const source = ctx.createBufferSource();
        source.buffer = cached.buffer;
        const gain = ctx.createGain();
        source.connect(gain);
        gain.connect(ctx.destination);

        const now = ctx.currentTime;
        const fadeSec = Math.max(0.05, Math.min(durationMs / 1000, remainingTrackSec));
        const attackSec = Math.min(0.025, fadeSec * 0.15);

        gain.gain.setValueAtTime(0, now);
        gain.gain.linearRampToValueAtTime(1, now + attackSec);

        // 分段线性斜坡近似二次感知衰减，进入 10 秒立刻可听出渐弱且规避 Safari 的 exponentialRamp(0) 抛错
        const segments = 12;
        const rampSpan = Math.max(0.02, fadeSec - attackSec);
        for (let i = 1; i <= segments; i += 1) {
          const p = i / segments;
          const targetGain = i === segments ? 0 : Math.pow(1 - p, 2);
          gain.gain.linearRampToValueAtTime(targetGain, now + attackSec + rampSpan * p);
        }

        countdownMutedRef.current = true;
        syncAudioMuted();
        source.start(now, offset);

        const timerId = window.setTimeout(() => {
          stopBufferFade();
        }, Math.ceil(fadeSec * 1000) + 120);

        const entry = { source, gain, timerId };
        activeBufferFadeRef.current = entry;
        source.onended = () => {
          if (activeBufferFadeRef.current === entry) {
            stopBufferFade();
          }
        };
        return true;
      } catch {
        stopBufferFade();
        return false;
      }
    },
    [clearCountdownFallbackTimer, stopBufferFade, syncAudioMuted],
  );

  const clearAutoplayRecovery = useCallback(() => {
    pendingAutoplayRecoveryRef.current = false;
    cleanupAutoplayRecoveryRef.current?.();
    cleanupAutoplayRecoveryRef.current = null;
  }, []);

  const unlockPlaybackElement = useCallback(() => {
    const audio = audioRef.current;
    if (
      !audio ||
      audioUnlockedRef.current ||
      isUnlockingAudioRef.current ||
      !audio.paused ||
      shouldBePlayingRef.current ||
      !userPausedRef.current
    ) {
      return;
    }

    isUnlockingAudioRef.current = true;
    const prevMuted = audio.muted;
    const prevTrackId = audio.getAttribute('data-track-id');
    const prevSrc = audio.getAttribute('src');

    audio.muted = true;
    audio.removeAttribute('data-track-id');
    audio.src = SILENT_WAV_DATA_URL;

    const finishUnlock = (unlocked: boolean) => {
      if (unlocked) {
        audioUnlockedRef.current = true;
      }
      if (!isUnlockingAudioRef.current) return;
      isUnlockingAudioRef.current = false;

      // 若在静音预解锁期间用户已触发真实播放，绝不覆盖或暂停正在起播的曲目
      if (shouldBePlayingRef.current || !userPausedRef.current) {
        syncAudioMuted();
        return;
      }

      audio.pause();
      if (prevTrackId && prevSrc) {
        audio.setAttribute('data-track-id', prevTrackId);
        audio.src = prevSrc;
      } else {
        audio.removeAttribute('data-track-id');
        audio.removeAttribute('src');
      }
      audio.muted = prevMuted;
      syncAudioMuted();
    };

    try {
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise.then(
          () => finishUnlock(true),
          () => finishUnlock(false),
        );
      } else {
        finishUnlock(true);
      }
    } catch {
      finishUnlock(false);
    }
  }, [syncAudioMuted]);

  const preloadTrackById = useCallback((trackId: string) => {
    if (preloadedTrackIdsRef.current.has(trackId)) return;
    const track = tracksRef.current.find((item) => item.id === trackId);
    if (!track) return;

    preloadedTrackIdsRef.current.add(trackId);
    void fetch(resolveAsset(track.audio))
      .then((res) => (res.ok ? res.blob() : null))
      .catch(() => {
        preloadedTrackIdsRef.current.delete(trackId);
      });
  }, []);

  const prepareFadeOut = useCallback(
    (fromUserGesture = false) => {
      if (fromUserGesture) {
        unlockPlaybackElement();
      }
      if (volumeWritableRef.current) return;

      const AudioCtx = getAudioContextCtor();
      if (!AudioCtx) return;

      let ctx = fadeAudioCtxRef.current;
      if (ctx && String(ctx.state) === 'closed') {
        fadeAudioCtxRef.current = null;
        fadeBufferCacheRef.current = null;
        ctx = null;
      }

      if (fromUserGesture) {
        ensurePlaybackAudioSession();
        if (!ctx) {
          try {
            ctx = new AudioCtx();
            fadeAudioCtxRef.current = ctx;
          } catch {
            return;
          }
        }
        const needPrime = fadeAudioCtxPrimedRef.current !== ctx || ctx.state !== 'running';
        if (ctx.state !== 'running') {
          void ctx.resume().catch(() => {});
        }
        if (needPrime) {
          playSilentUnlockBuffer(ctx);
          fadeAudioCtxPrimedRef.current = ctx;
        }
      }

      if (!ctx) return;

      const audio = audioRef.current;
      const trackId =
        audio?.getAttribute('data-track-id') ?? tracksRef.current[currentIndexRef.current]?.id ?? '';
      if (!trackId) return;
      if (
        fadeBufferCacheRef.current?.trackId === trackId ||
        fadeBufferLoadingTrackIdRef.current === trackId
      ) {
        return;
      }

      const track = tracksRef.current.find((item) => item.id === trackId);
      if (!track) return;

      fadeBufferAbortRef.current?.abort();
      const controller = new AbortController();
      fadeBufferAbortRef.current = controller;
      fadeBufferLoadingTrackIdRef.current = track.id;

      const targetCtx = ctx;
      void fetch(resolveAsset(track.audio), { signal: controller.signal })
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .then((rawBuf) => {
          if (!rawBuf || controller.signal.aborted || fadeAudioCtxRef.current !== targetCtx) {
            return null;
          }
          return decodeAudioBuffer(targetCtx, rawBuf.slice(0));
        })
        .then((decoded) => {
          if (!decoded || controller.signal.aborted || fadeAudioCtxRef.current !== targetCtx) {
            return;
          }
          fadeBufferCacheRef.current = { trackId: track.id, buffer: decoded };

          // 若解码完成瞬间已进入淡出窗口且尚未被兜底静音，立即接管剩余时间平滑淡出
          if (
            countdownFadeActiveRef.current &&
            !activeBufferFadeRef.current &&
            !countdownMutedRef.current &&
            audioRef.current &&
            !audioRef.current.paused &&
            shouldBePlayingRef.current &&
            !userPausedRef.current &&
            !isMutedRef.current
          ) {
            const remainingMs = (countdownFadeEndAtRef.current ?? 0) - performance.now();
            if (remainingMs >= 250 && startWebAudioBufferFade(track.id, remainingMs)) {
              clearCountdownFallbackTimer();
            }
          }
        })
        .catch(() => {
          // 忽略取消或解码失败，淡出阶段会自动走静音兜底
        })
        .finally(() => {
          if (fadeBufferLoadingTrackIdRef.current === track.id) {
            fadeBufferLoadingTrackIdRef.current = null;
          }
          if (fadeBufferAbortRef.current === controller) {
            fadeBufferAbortRef.current = null;
          }
        });
    },
    [clearCountdownFallbackTimer, startWebAudioBufferFade, unlockPlaybackElement],
  );

  const releaseFadeOutResources = useCallback(() => {
    fadeBufferAbortRef.current?.abort();
    fadeBufferAbortRef.current = null;
    fadeBufferLoadingTrackIdRef.current = null;
    fadeBufferCacheRef.current = null;
    stopBufferFade();
    const ctx = fadeAudioCtxRef.current;
    fadeAudioCtxRef.current = null;
    fadeAudioCtxPrimedRef.current = null;
    if (ctx && String(ctx.state) !== 'closed') {
      void ctx.close().catch(() => {});
    }
  }, [stopBufferFade]);

  const pickNextIndex = useCallback((fromIdx: number, direction: 1 | -1, manual: boolean): number => {
    const list = tracksRef.current;
    if (list.length === 0) return -1;
    if (list.length === 1) return 0;

    if (!manual && playModeRef.current === 'repeat-one' && fromIdx >= 0) {
      return fromIdx;
    }

    const healthyIndices = list
      .map((t, idx) => ({ idx, failed: failedIdsRef.current.has(t.id) }))
      .filter((item) => !item.failed)
      .map((item) => item.idx);

    const pool = healthyIndices.length > 0 ? healthyIndices : list.map((_, idx) => idx);

    if (playModeRef.current === 'shuffle') {
      const candidates = pool.filter((idx) => idx !== fromIdx);
      if (candidates.length === 0) return pool[0];
      return candidates[Math.floor(Math.random() * candidates.length)];
    }

    const start = fromIdx < 0 ? 0 : fromIdx;
    for (let step = 1; step <= list.length; step++) {
      const candidate = (start + direction * step + list.length) % list.length;
      if (pool.includes(candidate)) return candidate;
    }
    return (start + direction + list.length) % list.length;
  }, []);

  const syncSelectedTrackState = useCallback((index: number) => {
    const list = tracksRef.current;
    if (index < 0 || index >= list.length) return null;

    const track = list[index];
    setCurrentIndex(index);
    currentIndexRef.current = index;
    targetTrackIdRef.current = track.id;
    pendingSeekRef.current = null;
    setCurrentTime(0);
    setDuration(track.duration || 0);
    durationRef.current = track.duration || 0;
    return track;
  }, []);

  const clearTrackFailedState = useCallback((trackId: string) => {
    if (!failedIdsRef.current.has(trackId)) return;
    const nextSet = new Set(failedIdsRef.current);
    nextSet.delete(trackId);
    failedIdsRef.current = nextSet;
    setFailedTrackIds(nextSet);
  }, []);

  const resetFailureCircuit = useCallback(() => {
    consecutiveFailuresRef.current = 0;
    lastFailedAttemptRef.current = null;
  }, []);

  const loadAudioSource = useCallback((track: Track, forceReload = false) => {
    const audio = audioRef.current;
    if (!audio) return;

    const nextSrc = resolveAsset(track.audio);
    if (forceReload || audio.getAttribute('data-track-id') !== track.id || !audio.src || audio.error) {
      audio.setAttribute('data-track-id', track.id);
      audio.preload = 'metadata';
      audio.src = nextSrc;
      audio.load();
    }
  }, []);

  const prepareTrackSource = useCallback(
    (index: number) => {
      const track = syncSelectedTrackState(index);
      if (!track) return null;
      loadAudioSource(track);
      return track;
    },
    [loadAudioSource, syncSelectedTrackState],
  );

  const attemptPlayWithFadeIn = useCallback(
    async (token: number, options?: { retryOnAutoplayBlock?: boolean }) => {
      const audio = audioRef.current;
      if (!audio || userPausedRef.current || !shouldBePlayingRef.current) return;

      if (isUnlockingAudioRef.current) {
        isUnlockingAudioRef.current = false;
        syncAudioMuted();
      }

      cancelFade();
      const startVol = audio.paused ? 0 : audio.volume;
      if (audio.paused) {
        audio.volume = 0;
      }

      try {
        await audio.play();
        if (switchTokenRef.current !== token || userPausedRef.current || !shouldBePlayingRef.current) {
          audio.pause();
          return;
        }
        audioUnlockedRef.current = true;
        resetFailureCircuit();
        const activeTrackId =
          audio.getAttribute('data-track-id') ?? tracksRef.current[currentIndexRef.current]?.id;
        if (activeTrackId) {
          clearTrackFailedState(activeTrackId);
        }
        clearAutoplayRecovery();
        setIsPlaying(true);
        setIsBuffering(false);
        isBufferingRef.current = false;

        if (countdownFadeActiveRef.current) {
          const remainingMs = Math.max(0, (countdownFadeEndAtRef.current ?? 0) - performance.now());
          if (volumeWritableRef.current) {
            if (remainingMs <= 0) {
              audio.volume = 0;
              if (audio.volume > 0.05) {
                countdownMutedRef.current = true;
                syncAudioMuted();
              }
            } else {
              const fromVol = startVol > 0.01 ? startVol : getTargetVolume();
              await fadeVolume(fromVol, 0, remainingMs);
              if (countdownFadeActiveRef.current && audio.volume > 0.05) {
                countdownMutedRef.current = true;
                syncAudioMuted();
              }
            }
          } else if (remainingMs <= 0) {
            countdownMutedRef.current = true;
            syncAudioMuted();
          } else {
            const trackId =
              audio.getAttribute('data-track-id') ?? tracksRef.current[currentIndexRef.current]?.id ?? '';
            const started = trackId ? startWebAudioBufferFade(trackId, remainingMs) : false;
            if (!started) {
              clearCountdownFallbackTimer();
              countdownFallbackTimerRef.current = window.setTimeout(() => {
                countdownFallbackTimerRef.current = null;
                if (!countdownFadeActiveRef.current || activeBufferFadeRef.current) return;
                countdownMutedRef.current = true;
                syncAudioMuted();
              }, remainingMs);
            }
          }
          return;
        }

        await fadeVolume(startVol, getTargetVolume(), FADE_IN_MS);
      } catch (err) {
        if (switchTokenRef.current !== token) return;
        const name = err instanceof DOMException ? err.name : '';
        if (name === 'AbortError') return;

        // 媒体加载或解码失败时保留播放意图，交由 handleTrackFailure 统一提示并自动跳下一首
        if (name === 'NotSupportedError' || audio.error) {
          const failedTrackId = audio.getAttribute('data-track-id');
          const failedTrack =
            (failedTrackId ? tracksRef.current.find((t) => t.id === failedTrackId) : undefined) ??
            tracksRef.current[currentIndexRef.current];
          if (failedTrack && (!targetTrackIdRef.current || failedTrack.id === targetTrackIdRef.current)) {
            handleTrackFailureRef.current(failedTrack, describeAudioError(audio, err));
          }
          return;
        }

        shouldBePlayingRef.current = false;
        userPausedRef.current = true;
        setIsPlaying(false);
        setIsBuffering(false);
        isBufferingRef.current = false;
        if (name === 'NotAllowedError') {
          if (options?.retryOnAutoplayBlock) {
            clearAutoplayRecovery();
            pendingAutoplayRecoveryRef.current = true;

            const recoverPlayback = (event: Event) => {
              if (!pendingAutoplayRecoveryRef.current) return;
              const target = event.target;
              if (target instanceof Element && target.closest('[data-radio-dock="true"]')) {
                clearAutoplayRecovery();
                return;
              }
              clearAutoplayRecovery();
              const curAudio = audioRef.current;
              const curTrack = tracksRef.current[currentIndexRef.current];
              if (!curAudio || !curTrack) return;
              resetFailureCircuit();
              clearTrackFailedState(curTrack.id);
              if (curAudio.getAttribute('data-track-id') !== curTrack.id || curAudio.error) {
                loadAudioSource(curTrack, true);
              }
              userPausedRef.current = false;
              shouldBePlayingRef.current = true;
              const retryToken = ++switchTokenRef.current;
              setIsBuffering(true);
              isBufferingRef.current = true;
              void attemptPlayWithFadeIn(retryToken);
            };

            window.addEventListener('pointerdown', recoverPlayback, { capture: true });
            window.addEventListener('touchstart', recoverPlayback, { capture: true });
            window.addEventListener('click', recoverPlayback, { capture: true });
            window.addEventListener('keydown', recoverPlayback, { capture: true });
            cleanupAutoplayRecoveryRef.current = () => {
              window.removeEventListener('pointerdown', recoverPlayback, true);
              window.removeEventListener('touchstart', recoverPlayback, true);
              window.removeEventListener('click', recoverPlayback, true);
              window.removeEventListener('keydown', recoverPlayback, true);
            };
          } else {
            flashNotice('浏览器拦截了本次播放，请再次点击播放按钮');
          }
        } else {
          flashNotice(`音频播放失败（${describeAudioError(audio, err)}），请重试`, CIRCUIT_BREAK_NOTICE_MS);
        }
      }
    },
    [
      cancelFade,
      clearAutoplayRecovery,
      clearCountdownFallbackTimer,
      clearTrackFailedState,
      fadeVolume,
      flashNotice,
      getTargetVolume,
      loadAudioSource,
      resetFailureCircuit,
      startWebAudioBufferFade,
      syncAudioMuted,
    ],
  );

  const pushHistory = useCallback((index: number) => {
    if (index < 0) return;
    const history = historyRef.current;
    if (history[history.length - 1] === index) return;
    history.push(index);
    if (history.length > MAX_PLAY_HISTORY) {
      history.shift();
    }
  }, []);

  const loadAndPlayIndex = useCallback(
    async (
      index: number,
      options?: {
        skipFadeOut?: boolean;
        recordHistory?: boolean;
        restart?: boolean;
        retryOnAutoplayBlock?: boolean;
      },
    ) => {
      const audio = audioRef.current;
      const list = tracksRef.current;
      if (!audio || index < 0 || index >= list.length) return;

      if (isUnlockingAudioRef.current) {
        isUnlockingAudioRef.current = false;
        syncAudioMuted();
      }
      clearAutoplayRecovery();

      const prevIdx = currentIndexRef.current;
      if (options?.recordHistory !== false && prevIdx >= 0 && prevIdx !== index) {
        pushHistory(prevIdx);
      }

      clearSkipTimer();
      const token = ++switchTokenRef.current;
      shouldBePlayingRef.current = true;
      userPausedRef.current = false;

      // 立即更新选中曲目与缓冲态，保证切歌界面零延迟响应且连续点击基于最新索引
      const track = syncSelectedTrackState(index);
      if (!track) return;
      isSwitchingRef.current = true;
      setIsBuffering(true);
      isBufferingRef.current = true;

      try {
        const isSameLoadedTrack = audio.getAttribute('data-track-id') === track.id;
        if (!options?.skipFadeOut && volumeWritableRef.current && !audio.paused && audio.volume > 0.01) {
          await fadeVolume(audio.volume, 0, SWITCH_FADE_OUT_MS);
          if (switchTokenRef.current !== token || userPausedRef.current) return;
          audio.pause();
        } else if (!audio.paused && (!options?.skipFadeOut || isSameLoadedTrack)) {
          audio.pause();
        }

        if (options?.restart && isSameLoadedTrack) {
          audio.currentTime = 0;
          setCurrentTime(0);
        }
        loadAudioSource(track);
        await attemptPlayWithFadeIn(token, {
          retryOnAutoplayBlock: options?.retryOnAutoplayBlock,
        });
      } finally {
        if (switchTokenRef.current === token) {
          isSwitchingRef.current = false;
        }
      }
    },
    [
      attemptPlayWithFadeIn,
      clearAutoplayRecovery,
      clearSkipTimer,
      fadeVolume,
      loadAudioSource,
      pushHistory,
      syncAudioMuted,
      syncSelectedTrackState,
    ],
  );

  const handleTrackFailure = useCallback(
    (failedTrack: Track, reason?: string) => {
      const currentToken = switchTokenRef.current;
      // 同一轮切歌中 onError 与 play().catch 可能先后触发，避免重复计数或覆盖提示
      if (
        lastFailedAttemptRef.current &&
        lastFailedAttemptRef.current.token === currentToken &&
        lastFailedAttemptRef.current.trackId === failedTrack.id
      ) {
        return;
      }
      lastFailedAttemptRef.current = { token: currentToken, trackId: failedTrack.id };

      const nextSet = new Set(failedIdsRef.current);
      nextSet.add(failedTrack.id);
      failedIdsRef.current = nextSet;
      setFailedTrackIds(nextSet);
      setIsPlaying(false);
      setIsBuffering(false);
      isBufferingRef.current = false;

      // 若用户本就处于暂停状态（如静默预加载失败），绝不借错误恢复擅自开播或计入连续失败
      if (userPausedRef.current || !shouldBePlayingRef.current) {
        return;
      }

      const detail = reason || describeAudioError(audioRef.current);
      consecutiveFailuresRef.current += 1;

      const allFailed = tracksRef.current.length > 0 && nextSet.size >= tracksRef.current.length;
      const circuitBroken = consecutiveFailuresRef.current >= MAX_CONSECUTIVE_FAILURES;

      if (allFailed || circuitBroken) {
        clearSkipTimer();
        shouldBePlayingRef.current = false;
        userPausedRef.current = true;
        if (allFailed) {
          flashNotice(
            `当前曲库音频均无法加载（${detail}），请检查网络或刷新重试`,
            CIRCUIT_BREAK_NOTICE_MS,
          );
        } else {
          flashNotice(
            `连续 ${consecutiveFailuresRef.current} 首加载失败（${detail}），已停止切歌，请检查网络或点击重试`,
            CIRCUIT_BREAK_NOTICE_MS,
          );
        }
        return;
      }

      flashNotice(
        `《${failedTrack.title}》加载失败（${detail}），2.5 秒后自动切下一首`,
        ERROR_SKIP_DELAY_MS,
      );
      clearSkipTimer();
      skipTimerRef.current = window.setTimeout(() => {
        skipTimerRef.current = null;
        if (userPausedRef.current || !shouldBePlayingRef.current) return;
        const nextIdx = pickNextIndex(currentIndexRef.current, 1, true);
        if (nextIdx >= 0) {
          void loadAndPlayIndex(nextIdx, { skipFadeOut: true });
        }
      }, ERROR_SKIP_DELAY_MS);
    },
    [clearSkipTimer, flashNotice, loadAndPlayIndex, pickNextIndex],
  );
  handleTrackFailureRef.current = handleTrackFailure;

  // 初始化顶层唯一原生 Audio 实例与事件监听
  useEffect(() => {
    const audio = new Audio();
    audio.preload = 'metadata';
    audio.setAttribute('playsinline', '');
    audio.setAttribute('webkit-playsinline', '');
    audio.volume = 0.5;
    const runtimeWritable = Math.abs(audio.volume - 0.5) < 0.01;
    volumeWritableRef.current = !isIOSLikeDevice() && runtimeWritable;
    setIsVolumeControllable(volumeWritableRef.current);
    audio.volume = volumeWritableRef.current ? 0 : 1;
    audioRef.current = audio;

    const onTimeUpdate = () => {
      // 仅在歌单抽屉打开展示进度条时推送时间状态，避免全站每秒多次无效重渲染
      if (isDrawerOpenRef.current) {
        setCurrentTime(audio.currentTime || 0);
      }
    };

    const onLoadedMetadata = () => {
      if (isUnlockingAudioRef.current) return;
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        durationRef.current = audio.duration;
        setDuration(audio.duration);
      }
      if (pendingSeekRef.current !== null) {
        const maxDur =
          Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : durationRef.current;
        const clamped = Math.max(0, Math.min(maxDur || 0, pendingSeekRef.current));
        pendingSeekRef.current = null;
        audio.currentTime = clamped;
        setCurrentTime(clamped);
      }
      setIsBuffering(false);
      isBufferingRef.current = false;
    };

    const onWaiting = () => {
      if (isUnlockingAudioRef.current) return;
      if (shouldBePlayingRef.current && !userPausedRef.current) {
        setIsBuffering(true);
        isBufferingRef.current = true;
      }
    };
    const onCanPlay = () => {
      if (isUnlockingAudioRef.current) return;
      setIsBuffering(false);
      isBufferingRef.current = false;
    };

    const onEnded = () => {
      if (isUnlockingAudioRef.current) return;
      // 用户已暂停（含淡出期间触发 ended）或处于外部倒计时静默期时绝不自动续播下一首
      if (userPausedRef.current || !shouldBePlayingRef.current) {
        setIsPlaying(false);
        return;
      }
      if (countdownFadeActiveRef.current) {
        stopBufferFade();
        return;
      }
      const mode = playModeRef.current;
      const queuedTrackId = queuedNextTrackIdRef.current;
      if (queuedTrackId) {
        queuedNextTrackIdRef.current = null;
        const queuedIdx = tracksRef.current.findIndex((track) => track.id === queuedTrackId);
        if (queuedIdx >= 0) {
          void loadAndPlayIndex(queuedIdx, { skipFadeOut: true });
          return;
        }
      }
      if (mode === 'repeat-one') {
        audio.currentTime = 0;
        const token = ++switchTokenRef.current;
        void attemptPlayWithFadeIn(token);
        return;
      }
      const nextIdx = pickNextIndex(currentIndexRef.current, 1, false);
      if (nextIdx >= 0) {
        void loadAndPlayIndex(nextIdx, { skipFadeOut: true });
      }
    };

    const onError = () => {
      if (isUnlockingAudioRef.current) return;
      const failedTrackId = audio.getAttribute('data-track-id');
      const track =
        (failedTrackId ? tracksRef.current.find((t) => t.id === failedTrackId) : undefined) ??
        tracksRef.current[currentIndexRef.current];
      if (!track) return;
      if (targetTrackIdRef.current && track.id !== targetTrackIdRef.current) {
        return;
      }
      handleTrackFailure(track, describeAudioError(audio));
    };

    const onPlaying = () => {
      if (isUnlockingAudioRef.current) return;
      resetFailureCircuit();
      const activeTrackId =
        audio.getAttribute('data-track-id') ?? tracksRef.current[currentIndexRef.current]?.id;
      if (activeTrackId) {
        clearTrackFailedState(activeTrackId);
      }
    };

    // 同步系统级外部暂停/恢复（如手机来电、耳机拔出、锁屏控制中心或音频焦点被抢占）
    const onNativePause = () => {
      if (
        isUnlockingAudioRef.current ||
        audio.ended ||
        isSwitchingRef.current ||
        isBufferingRef.current ||
        userPausedRef.current ||
        !shouldBePlayingRef.current
      ) {
        return;
      }
      cancelFade();
      stopBufferFade();
      clearCountdownFallbackTimer();
      shouldBePlayingRef.current = false;
      userPausedRef.current = true;
      setIsPlaying(false);
      setIsBuffering(false);
      isBufferingRef.current = false;
    };

    const onNativePlay = () => {
      if (isUnlockingAudioRef.current) return;
      audioUnlockedRef.current = true;
      if (isSwitchingRef.current) return;
      if (userPausedRef.current || !shouldBePlayingRef.current) {
        shouldBePlayingRef.current = true;
        userPausedRef.current = false;
        if (volumeWritableRef.current && !countdownFadeActiveRef.current) {
          audio.volume = getTargetVolume();
        }
      }
      setIsPlaying(true);
      setIsBuffering(false);
      isBufferingRef.current = false;
    };

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('loadedmetadata', onLoadedMetadata);
    audio.addEventListener('waiting', onWaiting);
    audio.addEventListener('canplay', onCanPlay);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);
    audio.addEventListener('playing', onPlaying);
    audio.addEventListener('pause', onNativePause);
    audio.addEventListener('play', onNativePlay);

    return () => {
      cancelFade();
      clearSkipTimer();
      clearAutoplayRecovery();
      clearCountdownFadeState();
      releaseFadeOutResources();
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
      audio.pause();
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('loadedmetadata', onLoadedMetadata);
      audio.removeEventListener('waiting', onWaiting);
      audio.removeEventListener('canplay', onCanPlay);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
      audio.removeEventListener('playing', onPlaying);
      audio.removeEventListener('pause', onNativePause);
      audio.removeEventListener('play', onNativePlay);
      audio.src = '';
    };
  }, [
    attemptPlayWithFadeIn,
    cancelFade,
    clearAutoplayRecovery,
    clearCountdownFadeState,
    clearCountdownFallbackTimer,
    clearSkipTimer,
    clearTrackFailedState,
    getTargetVolume,
    handleTrackFailure,
    loadAndPlayIndex,
    pickNextIndex,
    releaseFadeOutResources,
    resetFailureCircuit,
    stopBufferFade,
  ]);

  // 加载 public/playlist.json 并随机预选首曲静默待命（绝不擅自出声）
  useEffect(() => {
    let cancelled = false;

    async function fetchPlaylist() {
      try {
        const res = await fetch(resolveAsset('playlist.json'));
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as Track[];
        if (cancelled) return;

        setTracks(data);
        tracksRef.current = data;
        setIsLoadingList(false);

        if (data.length > 0 && currentIndexRef.current < 0) {
          const pendingId = pendingTrackIdRef.current;
          pendingTrackIdRef.current = null;
          const pendingIdx = pendingId ? data.findIndex((t) => t.id === pendingId) : -1;
          const initialIndex = pendingIdx >= 0 ? pendingIdx : Math.floor(Math.random() * data.length);
          prepareTrackSource(initialIndex);
          if (pendingStartOnLoadRef.current && !userPausedRef.current) {
            pendingStartOnLoadRef.current = false;
            const token = ++switchTokenRef.current;
            void attemptPlayWithFadeIn(token, { retryOnAutoplayBlock: true });
          }
        }
      } catch {
        if (!cancelled) {
          setIsLoadingList(false);
          flashNotice('歌单配置加载失败，请稍后刷新页面重试', 4000);
        }
      }
    }

    void fetchPlaylist();
    return () => {
      cancelled = true;
    };
  }, [attemptPlayWithFadeIn, flashNotice, prepareTrackSource]);

  // 断网恢复 (online) 与切回标签页 (visibilitychange)：仅在用户确实正在播放且未暂停时续播
  useEffect(() => {
    const handleOnline = () => {
      const audio = audioRef.current;
      if (!audio) return;

      if (failedIdsRef.current.size > 0) {
        failedIdsRef.current = new Set();
        setFailedTrackIds(new Set());
      }
      resetFailureCircuit();

      if (
        !countdownFadeActiveRef.current &&
        shouldBePlayingRef.current &&
        !userPausedRef.current &&
        audio.paused
      ) {
        const resumePos = audio.currentTime || 0;
        const currentTrack = tracksRef.current[currentIndexRef.current];
        if (currentTrack) {
          flashNotice('网络已恢复，正在续播…', 2000);
          audio.setAttribute('data-track-id', currentTrack.id);
          pendingSeekRef.current = resumePos > 0 ? resumePos : null;
          audio.src = resolveAsset(currentTrack.audio);
          audio.load();
          const token = ++switchTokenRef.current;
          void attemptPlayWithFadeIn(token);
        }
      }
    };

    const handleVisibility = () => {
      const audio = audioRef.current;
      if (!audio) return;
      if (document.visibilityState === 'hidden') {
        const fadeTarget = fadeTargetRef.current;
        // 仅短淡入/暂停淡出在退后台时立即收敛；长淡出交由定时采样继续在后台平滑推进
        if (
          fadeTarget !== null &&
          fadeDurationRef.current <= SHORT_FADE_COMMIT_THRESHOLD_MS &&
          (fadeRafRef.current !== null || fadeIntervalRef.current !== null)
        ) {
          if (fadeRafRef.current !== null) {
            window.cancelAnimationFrame(fadeRafRef.current);
            fadeRafRef.current = null;
          }
          if (fadeIntervalRef.current !== null) {
            window.clearInterval(fadeIntervalRef.current);
            fadeIntervalRef.current = null;
          }
          fadeDurationRef.current = 0;
          audio.volume = fadeTarget;
          fadeTargetRef.current = null;
          const resolve = fadeResolveRef.current;
          fadeResolveRef.current = null;
          resolve?.();
        }
        return;
      }
      if (activeBufferFadeRef.current && fadeAudioCtxRef.current) {
        const ctxState = String(fadeAudioCtxRef.current.state);
        if (ctxState === 'suspended' || ctxState === 'interrupted') {
          void fadeAudioCtxRef.current.resume().catch(() => {});
        }
      }
      if (
        !countdownFadeActiveRef.current &&
        shouldBePlayingRef.current &&
        !userPausedRef.current &&
        audio.paused
      ) {
        const token = ++switchTokenRef.current;
        void attemptPlayWithFadeIn(token);
      }
    };

    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [attemptPlayWithFadeIn, flashNotice, resetFailureCircuit]);

  // 歌单抽屉打开时同步一次当前播放进度与时长
  useEffect(() => {
    if (isDrawerOpen && audioRef.current) {
      setCurrentTime(audioRef.current.currentTime || 0);
      if (Number.isFinite(audioRef.current.duration) && audioRef.current.duration > 0) {
        durationRef.current = audioRef.current.duration;
        setDuration(audioRef.current.duration);
      }
    }
  }, [isDrawerOpen]);

  const startPlayback = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (shouldBePlayingRef.current && !userPausedRef.current && !audio.paused) return;

    clearAutoplayRecovery();
    clearCountdownFadeState();
    clearSkipTimer();
    resetFailureCircuit();
    userPausedRef.current = false;
    shouldBePlayingRef.current = true;

    if (tracksRef.current.length === 0) {
      pendingStartOnLoadRef.current = true;
      return;
    }

    if (currentIndexRef.current < 0) {
      const randomIndex = Math.floor(Math.random() * tracksRef.current.length);
      prepareTrackSource(randomIndex);
    } else {
      const curTrack = tracksRef.current[currentIndexRef.current];
      if (curTrack) {
        const hadFailed = failedIdsRef.current.has(curTrack.id);
        if (hadFailed) {
          clearTrackFailedState(curTrack.id);
        }
        if (audio.getAttribute('data-track-id') !== curTrack.id || audio.error || hadFailed) {
          loadAudioSource(curTrack, true);
        }
      }
    }

    const token = ++switchTokenRef.current;
    setIsBuffering(true);
    isBufferingRef.current = true;
    void attemptPlayWithFadeIn(token);
  }, [
    attemptPlayWithFadeIn,
    clearAutoplayRecovery,
    clearCountdownFadeState,
    clearSkipTimer,
    clearTrackFailedState,
    loadAudioSource,
    prepareTrackSource,
    resetFailureCircuit,
  ]);

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || tracksRef.current.length === 0) return;

    clearAutoplayRecovery();
    clearCountdownFadeState();
    clearSkipTimer();
    const token = ++switchTokenRef.current;

    if (shouldBePlayingRef.current) {
      // 用户主动暂停：立即锁定暂停态并平滑淡出
      userPausedRef.current = true;
      shouldBePlayingRef.current = false;
      setIsPlaying(false);
      setIsBuffering(false);
      isBufferingRef.current = false;

      if (volumeWritableRef.current && !audio.paused && audio.volume > 0.01) {
        void fadeVolume(audio.volume, 0, FADE_OUT_MS).then(() => {
          if (switchTokenRef.current === token) {
            audio.pause();
          }
        });
      } else {
        cancelFade();
        audio.pause();
      }
      return;
    }

    if (currentIndexRef.current < 0) {
      resetFailureCircuit();
      void loadAndPlayIndex(0, { skipFadeOut: true });
      return;
    }

    resetFailureCircuit();
    const curTrack = tracksRef.current[currentIndexRef.current];
    if (curTrack) {
      const hadFailed = failedIdsRef.current.has(curTrack.id);
      if (hadFailed) {
        clearTrackFailedState(curTrack.id);
      }
      if (audio.getAttribute('data-track-id') !== curTrack.id || audio.error || hadFailed) {
        loadAudioSource(curTrack, true);
      }
    }

    userPausedRef.current = false;
    shouldBePlayingRef.current = true;
    setIsBuffering(true);
    isBufferingRef.current = true;
    void attemptPlayWithFadeIn(token);
  }, [
    attemptPlayWithFadeIn,
    cancelFade,
    clearAutoplayRecovery,
    clearCountdownFadeState,
    clearSkipTimer,
    clearTrackFailedState,
    fadeVolume,
    loadAndPlayIndex,
    loadAudioSource,
    resetFailureCircuit,
  ]);

  const playTrackById = useCallback(
    (trackId: string) => {
      const idx = tracksRef.current.findIndex((t) => t.id === trackId);
      if (idx < 0) return;

      clearAutoplayRecovery();
      clearCountdownFadeState();
      queuedNextTrackIdRef.current = null;

      if (idx === currentIndexRef.current && targetTrackIdRef.current === trackId) {
        togglePlay();
        return;
      }

      if (failedIdsRef.current.has(trackId)) {
        clearTrackFailedState(trackId);
      }

      resetFailureCircuit();
      void loadAndPlayIndex(idx);
    },
    [
      clearAutoplayRecovery,
      clearCountdownFadeState,
      clearTrackFailedState,
      loadAndPlayIndex,
      resetFailureCircuit,
      togglePlay,
    ],
  );

  const fadeOutForDuration = useCallback(
    (durationMs: number) => {
      const audio = audioRef.current;
      if (!audio) return;

      const safeDurationMs = Math.max(0, durationMs);
      countdownFadeActiveRef.current = true;
      countdownFadeEndAtRef.current = performance.now() + safeDurationMs;
      clearCountdownFallbackTimer();
      stopBufferFade();

      if (userPausedRef.current || !shouldBePlayingRef.current || isMutedRef.current) {
        return;
      }

      if (audio.paused) {
        return;
      }

      if (volumeWritableRef.current) {
        if (safeDurationMs <= 0) {
          cancelFade();
          audio.volume = 0;
          if (audio.volume > 0.05) {
            countdownMutedRef.current = true;
            syncAudioMuted();
          }
          return;
        }
        void fadeVolume(audio.volume, 0, safeDurationMs).then(() => {
          // 兼容 macOS AirPlay 等运行时 audio.volume 突变为只读的场景
          if (countdownFadeActiveRef.current && audio.volume > 0.05) {
            countdownMutedRef.current = true;
            syncAudioMuted();
          }
        });
        return;
      }

      if (safeDurationMs <= 0) {
        countdownMutedRef.current = true;
        syncAudioMuted();
        return;
      }

      const currentTrackId =
        audio.getAttribute('data-track-id') ?? tracksRef.current[currentIndexRef.current]?.id ?? '';
      const startedWebAudio = currentTrackId
        ? startWebAudioBufferFade(currentTrackId, safeDurationMs)
        : false;

      if (!startedWebAudio) {
        countdownFallbackTimerRef.current = window.setTimeout(() => {
          countdownFallbackTimerRef.current = null;
          if (!countdownFadeActiveRef.current || activeBufferFadeRef.current) return;
          countdownMutedRef.current = true;
          syncAudioMuted();
        }, safeDurationMs);
      }
    },
    [
      cancelFade,
      clearCountdownFallbackTimer,
      fadeVolume,
      startWebAudioBufferFade,
      stopBufferFade,
      syncAudioMuted,
    ],
  );

  const restoreVolume = useCallback(() => {
    clearAutoplayRecovery();
    clearCountdownFadeState();
    const audio = audioRef.current;
    if (
      !audio ||
      audio.paused ||
      !volumeWritableRef.current ||
      !shouldBePlayingRef.current ||
      userPausedRef.current
    ) {
      return;
    }
    void fadeVolume(audio.volume, getTargetVolume(), FADE_IN_MS);
  }, [clearAutoplayRecovery, clearCountdownFadeState, fadeVolume, getTargetVolume]);

  const playTrackSequence = useCallback(
    (trackId: string, nextTrackId: string) => {
      clearAutoplayRecovery();
      clearCountdownFadeState();
      resetFailureCircuit();
      if (failedIdsRef.current.has(trackId) || failedIdsRef.current.has(nextTrackId)) {
        const nextSet = new Set(failedIdsRef.current);
        nextSet.delete(trackId);
        nextSet.delete(nextTrackId);
        failedIdsRef.current = nextSet;
        setFailedTrackIds(nextSet);
      }
      if (tracksRef.current.length === 0) {
        queuedNextTrackIdRef.current = nextTrackId;
        pendingTrackIdRef.current = trackId;
        pendingStartOnLoadRef.current = true;
        userPausedRef.current = false;
        shouldBePlayingRef.current = true;
        return;
      }
      const firstIdx = tracksRef.current.findIndex((track) => track.id === trackId);
      if (firstIdx < 0) return;
      queuedNextTrackIdRef.current = nextTrackId;
      const restart = audioRef.current?.getAttribute('data-track-id') === trackId;
      void loadAndPlayIndex(firstIdx, {
        restart,
        skipFadeOut: true,
        retryOnAutoplayBlock: true,
      });
    },
    [clearAutoplayRecovery, clearCountdownFadeState, loadAndPlayIndex, resetFailureCircuit],
  );

  const ensureTrackPlaying = useCallback(
    (trackId: string, options?: { onceKey?: string }) => {
      const audio = audioRef.current;
      if (!audio) return;

      const onceKey = options?.onceKey;
      if (onceKey && onceTriggerKeysRef.current.has(onceKey)) {
        return;
      }

      clearCountdownFadeState();

      if (tracksRef.current.length === 0) {
        if (onceKey) {
          onceTriggerKeysRef.current.add(onceKey);
        }
        pendingTrackIdRef.current = trackId;
        pendingStartOnLoadRef.current = true;
        userPausedRef.current = false;
        shouldBePlayingRef.current = true;
        return;
      }

      const idx = tracksRef.current.findIndex((t) => t.id === trackId);
      if (idx < 0) return;

      if (onceKey) {
        onceTriggerKeysRef.current.add(onceKey);
      }

      // 已经在播放或正在缓冲切往目标曲目时保持现状，不中断也不重复触发
      if (
        shouldBePlayingRef.current &&
        !userPausedRef.current &&
        targetTrackIdRef.current === trackId &&
        (!audio.paused || isBufferingRef.current)
      ) {
        return;
      }

      const isSameTrackLoaded =
        idx === currentIndexRef.current && audio.getAttribute('data-track-id') === trackId;

      if (isSameTrackLoaded) {
        clearSkipTimer();
        resetFailureCircuit();
        const hadFailed = failedIdsRef.current.has(trackId);
        if (hadFailed) {
          clearTrackFailedState(trackId);
        }
        if (audio.error || hadFailed) {
          loadAudioSource(tracksRef.current[idx], true);
        }
        userPausedRef.current = false;
        shouldBePlayingRef.current = true;
        const token = ++switchTokenRef.current;
        setIsBuffering(true);
        isBufferingRef.current = true;
        void attemptPlayWithFadeIn(token);
        return;
      }

      if (failedIdsRef.current.has(trackId)) {
        clearTrackFailedState(trackId);
      }

      resetFailureCircuit();
      queuedNextTrackIdRef.current = null;
      void loadAndPlayIndex(idx);
    },
    [
      attemptPlayWithFadeIn,
      clearCountdownFadeState,
      clearSkipTimer,
      clearTrackFailedState,
      loadAndPlayIndex,
      loadAudioSource,
      resetFailureCircuit,
    ],
  );

  const nextTrack = useCallback(() => {
    const nextIdx = pickNextIndex(currentIndexRef.current, 1, true);
    if (nextIdx < 0) return;

    clearCountdownFadeState();
    queuedNextTrackIdRef.current = null;

    // 若用户已暂停，切歌仅切换曲目，保持暂停不强行发声
    if (userPausedRef.current || !shouldBePlayingRef.current) {
      if (currentIndexRef.current >= 0 && currentIndexRef.current !== nextIdx) {
        pushHistory(currentIndexRef.current);
      }
      cancelFade();
      audioRef.current?.pause();
      prepareTrackSource(nextIdx);
      return;
    }
    resetFailureCircuit();
    void loadAndPlayIndex(nextIdx);
  }, [
    cancelFade,
    clearCountdownFadeState,
    loadAndPlayIndex,
    pickNextIndex,
    prepareTrackSource,
    pushHistory,
    resetFailureCircuit,
  ]);

  const prevTrack = useCallback(() => {
    const audio = audioRef.current;
    clearCountdownFadeState();
    if (audio && audio.currentTime > 3) {
      audio.currentTime = 0;
      setCurrentTime(0);
      return;
    }

    queuedNextTrackIdRef.current = null;

    let prevIdx = -1;
    if (playModeRef.current === 'shuffle') {
      while (historyRef.current.length > 0) {
        const candidate = historyRef.current.pop();
        if (
          candidate !== undefined &&
          candidate >= 0 &&
          candidate < tracksRef.current.length &&
          candidate !== currentIndexRef.current
        ) {
          prevIdx = candidate;
          break;
        }
      }
    }
    if (prevIdx < 0) {
      prevIdx = pickNextIndex(currentIndexRef.current, -1, true);
    }
    if (prevIdx < 0) return;

    if (userPausedRef.current || !shouldBePlayingRef.current) {
      cancelFade();
      audioRef.current?.pause();
      prepareTrackSource(prevIdx);
      return;
    }
    resetFailureCircuit();
    void loadAndPlayIndex(prevIdx, { recordHistory: false });
  }, [
    cancelFade,
    clearCountdownFadeState,
    loadAndPlayIndex,
    pickNextIndex,
    prepareTrackSource,
    resetFailureCircuit,
  ]);

  const seekTo = useCallback(
    (time: number) => {
      const audio = audioRef.current;
      if (!audio) return;
      const curTrack = tracksRef.current[currentIndexRef.current];
      if (curTrack && audio.getAttribute('data-track-id') !== curTrack.id) {
        loadAudioSource(curTrack);
      }
      const maxDur =
        Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : durationRef.current;
      const clamped = Math.max(0, Math.min(maxDur || 0, time));
      setCurrentTime(clamped);
      if (audio.readyState >= 1) {
        pendingSeekRef.current = null;
        audio.currentTime = clamped;
      } else {
        pendingSeekRef.current = clamped;
      }
    },
    [loadAudioSource],
  );

  const setVolume = useCallback(
    (vol: number) => {
      clearCountdownFadeState();
      const clamped = Math.max(0, Math.min(1, vol));
      setVolumeState(clamped);
      volumeRef.current = clamped;
      if (clamped > 0.01) {
        lastNonZeroVolumeRef.current = clamped;
      }
      if (clamped > 0 && isMutedRef.current) {
        setIsMuted(false);
        isMutedRef.current = false;
      }
      const audio = audioRef.current;
      if (audio) {
        syncAudioMuted();
        if (
          volumeWritableRef.current &&
          !audio.paused &&
          shouldBePlayingRef.current &&
          !userPausedRef.current
        ) {
          cancelFade();
          audio.volume = clamped * duckFactorRef.current;
        }
      }
    },
    [cancelFade, clearCountdownFadeState, syncAudioMuted],
  );

  const toggleMute = useCallback(() => {
    clearCountdownFadeState();
    const isEffectivelyMuted =
      isMutedRef.current || (volumeWritableRef.current && volumeRef.current <= 0.001);
    const nextMuted = !isEffectivelyMuted;
    let nextVol = volumeRef.current;

    if (!nextMuted && nextVol <= 0.001) {
      nextVol = lastNonZeroVolumeRef.current > 0.01 ? lastNonZeroVolumeRef.current : DEFAULT_VOLUME;
      setVolumeState(nextVol);
      volumeRef.current = nextVol;
    }

    setIsMuted(nextMuted);
    isMutedRef.current = nextMuted;
    const audio = audioRef.current;
    if (audio) {
      syncAudioMuted();
      if (
        volumeWritableRef.current &&
        !audio.paused &&
        shouldBePlayingRef.current &&
        !userPausedRef.current
      ) {
        cancelFade();
        audio.volume = nextMuted ? 0 : nextVol * duckFactorRef.current;
      }
    }
  }, [cancelFade, clearCountdownFadeState, syncAudioMuted]);

  // 桌宠语音播放期间临时压低背景音乐，播完后平滑恢复
  const setDucking = useCallback(
    (active: boolean) => {
      if (duckActiveRef.current === active) return;
      duckActiveRef.current = active;
      duckFactorRef.current = active ? 0.35 : 1;

      if (!volumeWritableRef.current || countdownFadeActiveRef.current) return;
      const audio = audioRef.current;
      if (
        !audio ||
        audio.paused ||
        isMutedRef.current ||
        !shouldBePlayingRef.current ||
        userPausedRef.current
      ) {
        return;
      }
      const target = volumeRef.current * duckFactorRef.current;
      void fadeVolume(audio.volume, target, active ? 80 : 320);
    },
    [fadeVolume],
  );

  const cyclePlayMode = useCallback(() => {
    const order: PlayMode[] = ['list', 'shuffle', 'repeat-one'];
    const labels: Record<PlayMode, string> = {
      list: '列表循环',
      shuffle: '随机漫游',
      'repeat-one': '单曲循环',
    };
    setPlayMode((prev) => {
      const next = order[(order.indexOf(prev) + 1) % order.length];
      flashNotice(`播放模式：${labels[next]}`, 1800);
      return next;
    });
  }, [flashNotice]);

  const currentTrack = currentIndex >= 0 && currentIndex < tracks.length ? tracks[currentIndex] : null;

  // 同步系统媒体控件元数据与硬件媒体键
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    if (currentTrack && typeof MediaMetadata !== 'undefined') {
      ms.metadata = new MediaMetadata({
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: currentTrack.album,
        artwork: [{ src: resolveAsset(currentTrack.cover) }],
      });
    }
    ms.playbackState = isPlaying ? 'playing' : 'paused';
  }, [currentTrack, isPlaying]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const safeSet = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // 忽略个别浏览器不支持的 action
      }
    };

    safeSet('play', () => {
      if (!shouldBePlayingRef.current) togglePlay();
    });
    safeSet('pause', () => {
      if (shouldBePlayingRef.current) togglePlay();
    });
    safeSet('previoustrack', prevTrack);
    safeSet('nexttrack', nextTrack);

    return () => {
      safeSet('play', null);
      safeSet('pause', null);
      safeSet('previoustrack', null);
      safeSet('nexttrack', null);
    };
  }, [nextTrack, prevTrack, togglePlay]);

  const actionsValue = useMemo<RadioActionsValue>(
    () => ({
      setDrawerOpen,
      startPlayback,
      togglePlay,
      playTrackById,
      prepareFadeOut,
      preloadTrackById,
      releaseFadeOutResources,
      fadeOutForDuration,
      restoreVolume,
      playTrackSequence,
      ensureTrackPlaying,
      nextTrack,
      prevTrack,
      seekTo,
      setVolume,
      toggleMute,
      setDucking,
      cyclePlayMode,
    }),
    [
      startPlayback,
      togglePlay,
      playTrackById,
      prepareFadeOut,
      preloadTrackById,
      releaseFadeOutResources,
      fadeOutForDuration,
      restoreVolume,
      playTrackSequence,
      ensureTrackPlaying,
      nextTrack,
      prevTrack,
      seekTo,
      setVolume,
      toggleMute,
      setDucking,
      cyclePlayMode,
    ],
  );

  const playbackValue = useMemo<RadioPlaybackValue>(
    () => ({
      tracks,
      isLoadingList,
      currentTrack,
      currentIndex,
      isPlaying,
    }),
    [tracks, isLoadingList, currentTrack, currentIndex, isPlaying],
  );

  const value = useMemo<RadioContextValue>(
    () => ({
      ...playbackValue,
      isBuffering,
      volume,
      isMuted,
      isVolumeControllable,
      playMode,
      failedTrackIds,
      statusNotice,
      isDrawerOpen,
      ...actionsValue,
    }),
    [
      playbackValue,
      isBuffering,
      volume,
      isMuted,
      isVolumeControllable,
      playMode,
      failedTrackIds,
      statusNotice,
      isDrawerOpen,
      actionsValue,
    ],
  );

  const progressValue = useMemo<RadioProgressValue>(
    () => ({ currentTime, duration }),
    [currentTime, duration],
  );

  return (
    <RadioActionsContext.Provider value={actionsValue}>
      <RadioPlaybackContext.Provider value={playbackValue}>
        <RadioContext.Provider value={value}>
          <RadioProgressContext.Provider value={progressValue}>
            {children}
          </RadioProgressContext.Provider>
        </RadioContext.Provider>
      </RadioPlaybackContext.Provider>
    </RadioActionsContext.Provider>
  );
};

export function useRadio(): RadioContextValue {
  const ctx = useContext(RadioContext);
  if (!ctx) {
    throw new Error('useRadio must be used within RadioProvider');
  }
  return ctx;
}

export function useRadioPlayback(): RadioPlaybackValue {
  const ctx = useContext(RadioPlaybackContext);
  if (!ctx) {
    throw new Error('useRadioPlayback must be used within RadioProvider');
  }
  return ctx;
}

export function useRadioActions(): RadioActionsValue {
  const ctx = useContext(RadioActionsContext);
  if (!ctx) {
    throw new Error('useRadioActions must be used within RadioProvider');
  }
  return ctx;
}

export function useRadioProgress(): RadioProgressValue {
  return useContext(RadioProgressContext);
}
