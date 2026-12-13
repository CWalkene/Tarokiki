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
const ERROR_SKIP_DELAY_MS = 2500;
const MAX_PLAY_HISTORY = 50;

interface RadioActionsValue {
  setDrawerOpen: (open: boolean) => void;
  startPlayback: () => void;
  togglePlay: () => void;
  playTrackById: (trackId: string) => void;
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
  const fadeResolveRef = useRef<(() => void) | null>(null);
  const fadeTargetRef = useRef<number | null>(null);
  const skipTimerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const handleTrackFailureRef = useRef<(failedTrack: Track) => void>(() => {});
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
  const onceTriggerKeysRef = useRef<Set<string>>(new Set());
  const queuedNextTrackIdRef = useRef<string | null>(null);
  const switchTokenRef = useRef<number>(0);
  // iOS Safari 等环境禁止脚本修改 audio.volume，运行时检测以避免空等淡出动画导致暂停延迟
  const volumeWritableRef = useRef<boolean>(true);
  const isSwitchingRef = useRef<boolean>(false);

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

  const cancelFade = useCallback(() => {
    if (fadeRafRef.current !== null) {
      window.cancelAnimationFrame(fadeRafRef.current);
      fadeRafRef.current = null;
    }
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
        const start = performance.now();
        audio.volume = safeFrom;

        const step = (now: number) => {
          const progress = Math.min(1, (now - start) / durationMs);
          const eased =
            progress < 0.5
              ? 2 * progress * progress
              : 1 - Math.pow(-2 * progress + 2, 2) / 2;
          audio.volume = Math.max(0, Math.min(1, safeFrom + (safeTo - safeFrom) * eased));

          if (progress < 1) {
            fadeRafRef.current = window.requestAnimationFrame(step);
          } else {
            fadeRafRef.current = null;
            fadeResolveRef.current = null;
            fadeTargetRef.current = null;
            resolve();
          }
        };

        fadeRafRef.current = window.requestAnimationFrame(step);
      });
    },
    [cancelFade],
  );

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

  const loadAudioSource = useCallback((track: Track) => {
    const audio = audioRef.current;
    if (!audio) return;

    const nextSrc = resolveAsset(track.audio);
    if (audio.getAttribute('data-track-id') !== track.id || !audio.src) {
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
    async (token: number) => {
      const audio = audioRef.current;
      if (!audio || userPausedRef.current || !shouldBePlayingRef.current) return;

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
        setIsPlaying(true);
        setIsBuffering(false);
        isBufferingRef.current = false;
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
            handleTrackFailureRef.current(failedTrack);
          }
          return;
        }

        shouldBePlayingRef.current = false;
        userPausedRef.current = true;
        setIsPlaying(false);
        setIsBuffering(false);
        isBufferingRef.current = false;
        if (name === 'NotAllowedError') {
          flashNotice('浏览器拦截了本次播放，请再次点击播放按钮');
        }
      }
    },
    [cancelFade, fadeVolume, flashNotice, getTargetVolume],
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
      options?: { skipFadeOut?: boolean; recordHistory?: boolean; restart?: boolean },
    ) => {
      const audio = audioRef.current;
      const list = tracksRef.current;
      if (!audio || index < 0 || index >= list.length) return;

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
        if (!options?.skipFadeOut && volumeWritableRef.current && !audio.paused && audio.volume > 0.01) {
          await fadeVolume(audio.volume, 0, SWITCH_FADE_OUT_MS);
          if (switchTokenRef.current !== token || userPausedRef.current) return;
          audio.pause();
        } else if (!audio.paused) {
          audio.pause();
        }

        if (options?.restart && audio.getAttribute('data-track-id') === track.id) {
          audio.currentTime = 0;
          setCurrentTime(0);
        }
        loadAudioSource(track);
        await attemptPlayWithFadeIn(token);
      } finally {
        if (switchTokenRef.current === token) {
          isSwitchingRef.current = false;
        }
      }
    },
    [
      attemptPlayWithFadeIn,
      clearSkipTimer,
      fadeVolume,
      loadAudioSource,
      pushHistory,
      syncSelectedTrackState,
    ],
  );

  const handleTrackFailure = useCallback(
    (failedTrack: Track) => {
      if (failedIdsRef.current.has(failedTrack.id) && skipTimerRef.current !== null) {
        return;
      }

      const nextSet = new Set(failedIdsRef.current);
      nextSet.add(failedTrack.id);
      failedIdsRef.current = nextSet;
      setFailedTrackIds(nextSet);
      setIsPlaying(false);
      setIsBuffering(false);

      // 若用户本就处于暂停状态，绝不借错误恢复擅自开播
      if (userPausedRef.current || !shouldBePlayingRef.current) {
        return;
      }

      const allFailed = tracksRef.current.length > 0 && nextSet.size >= tracksRef.current.length;
      if (allFailed) {
        shouldBePlayingRef.current = false;
        userPausedRef.current = true;
        flashNotice('当前曲库音频均无法加载，请检查本地音频文件', 4200);
        return;
      }

      flashNotice(`《${failedTrack.title}》加载失败，2.5 秒后自动切换下一首`, ERROR_SKIP_DELAY_MS);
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
    audio.volume = 0.5;
    volumeWritableRef.current = Math.abs(audio.volume - 0.5) < 0.01;
    setIsVolumeControllable(volumeWritableRef.current);
    if (volumeWritableRef.current) {
      audio.volume = 0;
    }
    audioRef.current = audio;

    const onTimeUpdate = () => {
      // 仅在歌单抽屉打开展示进度条时推送时间状态，避免全站每秒多次无效重渲染
      if (isDrawerOpenRef.current) {
        setCurrentTime(audio.currentTime || 0);
      }
    };

    const onLoadedMetadata = () => {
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
      if (shouldBePlayingRef.current && !userPausedRef.current) {
        setIsBuffering(true);
        isBufferingRef.current = true;
      }
    };
    const onCanPlay = () => {
      setIsBuffering(false);
      isBufferingRef.current = false;
    };

    const onEnded = () => {
      // 用户已暂停（含淡出期间触发 ended）时绝不自动续播下一首
      if (userPausedRef.current || !shouldBePlayingRef.current) {
        setIsPlaying(false);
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
      const failedTrackId = audio.getAttribute('data-track-id');
      const track =
        (failedTrackId ? tracksRef.current.find((t) => t.id === failedTrackId) : undefined) ??
        tracksRef.current[currentIndexRef.current];
      if (!track) return;
      if (targetTrackIdRef.current && track.id !== targetTrackIdRef.current) {
        return;
      }
      handleTrackFailure(track);
    };

    // 同步系统级外部暂停/恢复（如手机来电、耳机拔出、锁屏控制中心或音频焦点被抢占）
    const onNativePause = () => {
      if (
        audio.ended ||
        isSwitchingRef.current ||
        isBufferingRef.current ||
        userPausedRef.current ||
        !shouldBePlayingRef.current
      ) {
        return;
      }
      cancelFade();
      shouldBePlayingRef.current = false;
      userPausedRef.current = true;
      setIsPlaying(false);
      setIsBuffering(false);
      isBufferingRef.current = false;
    };

    const onNativePlay = () => {
      if (isSwitchingRef.current) return;
      if (userPausedRef.current || !shouldBePlayingRef.current) {
        shouldBePlayingRef.current = true;
        userPausedRef.current = false;
        if (volumeWritableRef.current) {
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
    audio.addEventListener('pause', onNativePause);
    audio.addEventListener('play', onNativePlay);

    return () => {
      cancelFade();
      clearSkipTimer();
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
      audio.removeEventListener('pause', onNativePause);
      audio.removeEventListener('play', onNativePlay);
      audio.src = '';
    };
  }, [attemptPlayWithFadeIn, cancelFade, clearSkipTimer, getTargetVolume, handleTrackFailure, loadAndPlayIndex, pickNextIndex]);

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
            void attemptPlayWithFadeIn(token);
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

      if (shouldBePlayingRef.current && !userPausedRef.current && audio.paused) {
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
        if (fadeTarget !== null && fadeRafRef.current !== null) {
          window.cancelAnimationFrame(fadeRafRef.current);
          fadeRafRef.current = null;
          audio.volume = fadeTarget;
          fadeTargetRef.current = null;
          const resolve = fadeResolveRef.current;
          fadeResolveRef.current = null;
          resolve?.();
        }
        return;
      }
      if (shouldBePlayingRef.current && !userPausedRef.current && audio.paused) {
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
  }, [attemptPlayWithFadeIn, flashNotice]);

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

    clearSkipTimer();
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
      if (curTrack && audio.getAttribute('data-track-id') !== curTrack.id) {
        loadAudioSource(curTrack);
      }
    }

    const token = ++switchTokenRef.current;
    setIsBuffering(true);
    isBufferingRef.current = true;
    void attemptPlayWithFadeIn(token);
  }, [attemptPlayWithFadeIn, clearSkipTimer, loadAudioSource, prepareTrackSource]);

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || tracksRef.current.length === 0) return;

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
      void loadAndPlayIndex(0, { skipFadeOut: true });
      return;
    }

    const curTrack = tracksRef.current[currentIndexRef.current];
    if (curTrack && audio.getAttribute('data-track-id') !== curTrack.id) {
      loadAudioSource(curTrack);
    }

    userPausedRef.current = false;
    shouldBePlayingRef.current = true;
    setIsBuffering(true);
    isBufferingRef.current = true;
    void attemptPlayWithFadeIn(token);
  }, [
    attemptPlayWithFadeIn,
    cancelFade,
    clearSkipTimer,
    fadeVolume,
    loadAndPlayIndex,
    loadAudioSource,
  ]);

  const playTrackById = useCallback(
    (trackId: string) => {
      const idx = tracksRef.current.findIndex((t) => t.id === trackId);
      if (idx < 0) return;

      queuedNextTrackIdRef.current = null;

      if (idx === currentIndexRef.current && targetTrackIdRef.current === trackId) {
        togglePlay();
        return;
      }

      if (failedIdsRef.current.has(trackId)) {
        const nextSet = new Set(failedIdsRef.current);
        nextSet.delete(trackId);
        failedIdsRef.current = nextSet;
        setFailedTrackIds(nextSet);
      }

      void loadAndPlayIndex(idx);
    },
    [loadAndPlayIndex, togglePlay],
  );

  const fadeOutForDuration = useCallback(
    (durationMs: number) => {
      const audio = audioRef.current;
      if (!audio || audio.paused || !volumeWritableRef.current) return;
      void fadeVolume(audio.volume, 0, durationMs);
    },
    [fadeVolume],
  );

  const restoreVolume = useCallback(() => {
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
  }, [fadeVolume, getTargetVolume]);

  const playTrackSequence = useCallback(
    (trackId: string, nextTrackId: string) => {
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
      void loadAndPlayIndex(firstIdx, { restart });
    },
    [loadAndPlayIndex],
  );

  const ensureTrackPlaying = useCallback(
    (trackId: string, options?: { onceKey?: string }) => {
      const audio = audioRef.current;
      if (!audio) return;

      const onceKey = options?.onceKey;
      if (onceKey && onceTriggerKeysRef.current.has(onceKey)) {
        return;
      }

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
        userPausedRef.current = false;
        shouldBePlayingRef.current = true;
        const token = ++switchTokenRef.current;
        setIsBuffering(true);
        isBufferingRef.current = true;
        void attemptPlayWithFadeIn(token);
        return;
      }

      if (failedIdsRef.current.has(trackId)) {
        const nextSet = new Set(failedIdsRef.current);
        nextSet.delete(trackId);
        failedIdsRef.current = nextSet;
        setFailedTrackIds(nextSet);
      }

      queuedNextTrackIdRef.current = null;
      void loadAndPlayIndex(idx);
    },
    [attemptPlayWithFadeIn, clearSkipTimer, loadAndPlayIndex],
  );

  const nextTrack = useCallback(() => {
    const nextIdx = pickNextIndex(currentIndexRef.current, 1, true);
    if (nextIdx < 0) return;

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
    void loadAndPlayIndex(nextIdx);
  }, [cancelFade, loadAndPlayIndex, pickNextIndex, prepareTrackSource, pushHistory]);

  const prevTrack = useCallback(() => {
    const audio = audioRef.current;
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
    void loadAndPlayIndex(prevIdx, { recordHistory: false });
  }, [cancelFade, loadAndPlayIndex, pickNextIndex, prepareTrackSource]);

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
        audio.muted = clamped <= 0.001;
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
    [cancelFade],
  );

  const toggleMute = useCallback(() => {
    const isEffectivelyMuted = isMutedRef.current || volumeRef.current <= 0.001;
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
      audio.muted = nextMuted;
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
  }, [cancelFade]);

  // 桌宠语音播放期间临时压低背景音乐，播完后平滑恢复
  const setDucking = useCallback(
    (active: boolean) => {
      if (duckActiveRef.current === active) return;
      duckActiveRef.current = active;
      duckFactorRef.current = active ? 0.35 : 1;

      if (!volumeWritableRef.current) return;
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
