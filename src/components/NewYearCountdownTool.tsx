import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  Volume2,
  VolumeX,
  Wand2,
} from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { FireworksCanvas, type FireworksCanvasHandle } from './FireworksCanvas';
import {
  fetchBestNetworkClockSample,
  shouldAdoptClockSample,
  type NetworkClockSample,
} from '../utils/networkClock';
import { useLocale } from '../context/LocaleContext';
import { useRadioActions, useRadioPlayback } from '../context/RadioContext';
import { useNewYearPresence } from '../hooks/useNewYearPresence';
import { clamp } from '../utils/random';

// 按访客设备所在本地时区的 2027-01-01 00:00:00 触发跨年
const TARGET_2027_MS = new Date(2027, 0, 1, 0, 0, 0, 0).getTime();
const LATE_JOIN_WINDOW_MS = 5 * 60 * 1000;
const PREVIEW_LEAD_MS = 15_000;
const FINAL_SYNC_WINDOW_SEC = 120;
const FINAL_SYNC_LOCK_SEC = 21;
const FINAL_URGENT_ENTRY_SEC = 12;
const FINAL_WINDOW_REFRESH_BASE_MS = 25_000;
const FINAL_WINDOW_REFRESH_JITTER_MS = 6_000;
const FINAL_WINDOW_FRESH_SKIP_MS = 20_000;
const RESUME_SYNC_MIN_INTERVAL_MS = 60_000;
const SLEEP_DRIFT_THRESHOLD_MS = 1_500;
const COLD_RTT_RETRY_THRESHOLD_MS = 100;
const INITIAL_SYNC_RETRY_MS = 10_000;
const RECOVERY_SYNC_RETRY_MS = 2_500;
const COUNTDOWN_START_TRACK_ID = 'a-small-miracle';
const COUNTDOWN_NEXT_TRACK_ID = 'unwavering-startorch-cn';

type FireworkShowMode = 'none' | 'live' | 'replay';

const pad2 = (n: number) => String(Math.max(0, Math.floor(n))).padStart(2, '0');

interface RollingDigitProps {
  digit: string;
  direction: 'down' | 'up';
  textClassName: string;
}

const RollingDigit: React.FC<RollingDigitProps> = ({ digit, direction, textClassName }) => {
  const [rollState, setRollState] = useState<{
    current: string;
    previous: string | null;
    animKey: number;
  }>({
    current: digit,
    previous: null,
    animKey: 0,
  });

  if (digit !== rollState.current) {
    setRollState({
      current: digit,
      previous: rollState.current,
      animKey: rollState.animKey + 1,
    });
  }

  const outClass = direction === 'down' ? 'ny-roll-out-down' : 'ny-roll-out-up';
  const inClass = direction === 'down' ? 'ny-roll-in-down' : 'ny-roll-in-up';

  return (
    <span className="ny-digit-viewport relative inline-block h-[1.24em] w-[0.66em] align-top select-none">
      {rollState.previous !== null && (
        <span
          key={`out-${rollState.animKey}`}
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 flex items-center justify-center will-change-transform ${outClass} ${textClassName}`}
        >
          {rollState.previous}
        </span>
      )}
      <span
        key={`in-${rollState.animKey}`}
        className={`absolute inset-0 flex items-center justify-center will-change-transform ${
          rollState.previous !== null ? inClass : ''
        } ${textClassName}`}
      >
        {rollState.current}
      </span>
    </span>
  );
};

interface RollingSegmentProps {
  value: string;
  ariaUnit: string;
  direction: 'down' | 'up';
  sizeClass: string;
  digitColorClass: string;
}

const RollingSegment: React.FC<RollingSegmentProps> = ({
  value,
  ariaUnit,
  direction,
  sizeClass,
  digitColorClass,
}) => {
  const chars = value.split('');

  return (
    <div
      aria-label={`${value}${ariaUnit}`}
      className={`font-countdown-num flex items-center justify-center font-semibold leading-none tracking-[-0.02em] ${sizeClass}`}
    >
      {chars.map((char, idx) => (
        <RollingDigit
          key={`place-${chars.length - 1 - idx}`}
          digit={char}
          direction={direction}
          textClassName={digitColorClass}
        />
      ))}
    </div>
  );
};

const ColonSeparator: React.FC<{ sizeClass: string }> = ({ sizeClass }) => (
  <span
    aria-hidden="true"
    className={`font-countdown-num -translate-y-[0.06em] font-medium leading-none text-[var(--color-rose)]/75 select-none ${sizeClass}`}
  >
    :
  </span>
);

const PresenceRollingCount: React.FC<{ value: number }> = ({ value }) => {
  const [state, setState] = useState<{ current: number; direction: 'up' | 'down' }>({
    current: value,
    direction: 'up',
  });

  if (value !== state.current) {
    setState({
      current: value,
      direction: value >= state.current ? 'up' : 'down',
    });
  }

  const chars = String(value).split('');

  return (
    <span
      aria-label={String(value)}
      className="font-countdown-num inline-flex items-center leading-none tracking-[-0.01em] text-[#fff3f8]"
    >
      {chars.map((char, idx) => (
        <RollingDigit
          key={`place-${chars.length - 1 - idx}`}
          digit={char}
          direction={state.direction}
          textClassName="text-[#fff3f8]"
        />
      ))}
    </span>
  );
};

export const NewYearCountdownTool: React.FC = () => {
  const { isEn, t } = useLocale();
  const fireworksRef = useRef<FireworksCanvasHandle | null>(null);
  const stageShellRef = useRef<HTMLDivElement | null>(null);
  const stageHeaderRef = useRef<HTMLDivElement | null>(null);
  const clockOffsetRef = useRef<number | null>(null);
  const previewOffsetRef = useRef<number | null>(null);
  const finalTenTriggeredRef = useRef(false);
  const celebrationTriggeredRef = useRef(false);
  const initialPhaseResolvedRef = useRef(false);
  const enteredAfterNewYearRef = useRef(false);
  const chromeRevealTimerRef = useRef<number | null>(null);
  const rescheduleTickRef = useRef<(() => void) | null>(null);
  const manualSyncRef = useRef<(() => void) | null>(null);
  const [searchParams] = useSearchParams();
  const {
    prepareFadeOut,
    preloadTrackById,
    releaseFadeOutResources,
    fadeOutForDuration,
    restoreVolume,
    playTrackSequence,
  } = useRadioActions();
  const { currentTrack } = useRadioPlayback();
  const diffMsRef = useRef<number>(0);
  const [previewOffsetMs, setPreviewOffsetMs] = useState<number | null>(null);
  const [previewPresenceBase, setPreviewPresenceBase] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [fireworkShowMode, setFireworkShowMode] = useState<FireworkShowMode>('none');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [chromeRevealed, setChromeRevealed] = useState(false);
  const [clockUnavailable, setClockUnavailable] = useState(false);
  const debugMode = searchParams.get('debug') === '1';

  // 全时段热连接 Min-RTT 校时：零点前 2 分钟内抗噪复核，最后 21 秒锁定防跳秒，休眠唤醒自动补救
  useEffect(() => {
    let disposed = false;
    let syncing = false;
    let activeSyncMode: SyncMode | null = null;
    let syncLocked = false;
    let pendingRecovery = false;
    let nextRecoveryRetryAt = 0;
    let currentSample: NetworkClockSample | null = null;
    let nextWindowSyncAt = 0;
    let lastInitialAttemptAt = 0;
    let anchorPerf = performance.now();
    let anchorWall = Date.now();
    let activeAbortController: AbortController | null = null;
    let tickTimerId: number | null = null;

    type SyncMode = 'initial' | 'window' | 'resume' | 'manual' | 'recovery';

    const getRealNow = () =>
      clockOffsetRef.current !== null ? performance.now() + clockOffsetRef.current : null;

    const scheduleNextWindowSync = (fromPerfNow: number) => {
      nextWindowSyncAt =
        fromPerfNow +
        FINAL_WINDOW_REFRESH_BASE_MS +
        Math.random() * FINAL_WINDOW_REFRESH_JITTER_MS;
    };

    const detectSleepDrift = () => {
      const nowPerf = performance.now();
      const nowWall = Date.now();
      const driftMs = Math.abs(nowWall - anchorWall - (nowPerf - anchorPerf));
      anchorPerf = nowPerf;
      anchorWall = nowWall;
      return driftMs > SLEEP_DRIFT_THRESHOLD_MS;
    };

    const updateClock = () => {
      const realNow = getRealNow();
      if (realNow === null) return;

      const internetNow = realNow + (previewOffsetRef.current ?? 0);
      const currentSecond = Math.floor(internetNow / 1000);
      setNowMs((previous) =>
        previous !== null && Math.floor(previous / 1000) === currentSecond
          ? previous
          : internetNow,
      );
    };

    const scheduleNextTick = () => {
      if (disposed) return;
      if (tickTimerId !== null) {
        window.clearTimeout(tickTimerId);
        tickTimerId = null;
      }

      const realNow = getRealNow();
      let delayMs = 500;
      if (realNow !== null) {
        const internetNow = realNow + (previewOffsetRef.current ?? 0);
        const msIntoSecond = ((internetNow % 1000) + 1000) % 1000;
        const remainingMs = TARGET_2027_MS - internetNow;
        if (remainingMs <= 15_000 && remainingMs > -2_000) {
          delayMs = clamp(Math.ceil(1000 - msIntoSecond) + 1, 1, 120);
        } else {
          delayMs = clamp(1000 - msIntoSecond + 4, 16, 250);
        }
      }

      tickTimerId = window.setTimeout(runTick, delayMs);
    };

    const applySample = (
      sample: NetworkClockSample,
      options?: { clearUnavailable?: boolean; clearRecovery?: boolean; lockIfClose?: boolean },
    ) => {
      currentSample = sample;
      clockOffsetRef.current = sample.offsetMs;
      anchorPerf = performance.now();
      anchorWall = Date.now();

      if (options?.clearUnavailable) {
        setClockUnavailable(false);
      }

      if (options?.clearRecovery) {
        pendingRecovery = false;
        nextRecoveryRetryAt = 0;
      }

      if (options?.lockIfClose) {
        const remainingSec = Math.ceil(
          Math.max(0, TARGET_2027_MS - (sample.syncedAt + sample.offsetMs)) / 1000,
        );
        if (remainingSec <= FINAL_SYNC_LOCK_SEC) {
          syncLocked = true;
        }
      }

      updateClock();
      scheduleNextTick();
    };

    const requestRecovery = (immediate = false) => {
      pendingRecovery = true;
      syncLocked = false;
      if (immediate) {
        nextRecoveryRetryAt = 0;
      }
      if (disposed || previewOffsetRef.current !== null || clockOffsetRef.current === null) {
        return;
      }
      if (syncing) {
        // 中断休眠前挂起的非补救请求，让其 finally 立即接力发起 recovery
        if (activeSyncMode !== 'recovery') {
          activeAbortController?.abort();
        }
        return;
      }
      if (immediate || performance.now() >= nextRecoveryRetryAt) {
        void syncClock('recovery');
      }
    };

    const syncClock = async (mode: SyncMode) => {
      if (syncing || disposed) return;
      if ((mode === 'window' || mode === 'resume' || mode === 'manual') && syncLocked) return;
      if (mode !== 'initial' && previewOffsetRef.current !== null) return;

      syncing = true;
      activeSyncMode = mode;
      if (mode === 'initial') {
        lastInitialAttemptAt = performance.now();
      }

      const controller = new AbortController();
      activeAbortController = controller;
      let preliminaryApplied = false;

      try {
        const isLongIdleWindowEntry =
          mode === 'window' &&
          (!currentSample || performance.now() - currentSample.syncedAt >= 45_000);
        const maxProbes =
          mode === 'initial'
            ? 4
            : mode === 'window'
              ? isLongIdleWindowEntry
                ? 3
                : 2
              : 3;
        const probeGapMs = mode === 'recovery' ? 140 : mode === 'window' ? 150 : 180;

        const best = await fetchBestNetworkClockSample(controller.signal, {
          maxProbes,
          probeGapMs,
          onFirstSample: (first) => {
            if (disposed) return { remainingProbes: 0 };
            const remainingMs = TARGET_2027_MS - (first.syncedAt + first.offsetMs);

            if (mode === 'initial') {
              if (remainingMs < -500) {
                return { remainingProbes: 0 };
              }
              if (remainingMs <= FINAL_URGENT_ENTRY_SEC * 1000) {
                // 压哨进入最后 12 秒时避免先亮屏再二次修正导致翻牌回跳或重复触发音乐淡出
                if (
                  first.rttMs < COLD_RTT_RETRY_THRESHOLD_MS ||
                  (remainingMs > 0 && remainingMs <= 2_000)
                ) {
                  return { remainingProbes: 0 };
                }
                return { remainingProbes: 1, probeGapMs: 0, followUpTimeoutMs: 450 };
              }

              preliminaryApplied = true;
              applySample(first, { clearUnavailable: true });

              if (remainingMs <= FINAL_SYNC_LOCK_SEC * 1000) {
                return { remainingProbes: 2, probeGapMs: 140, followUpTimeoutMs: 500 };
              }
              return { remainingProbes: 3, probeGapMs: 180 };
            }

            if (mode === 'recovery' && remainingMs <= FINAL_URGENT_ENTRY_SEC * 1000) {
              if (
                remainingMs < -500 ||
                first.rttMs < COLD_RTT_RETRY_THRESHOLD_MS ||
                (remainingMs > 0 && remainingMs <= 2_000)
              ) {
                return { remainingProbes: 0 };
              }
              return { remainingProbes: 1, probeGapMs: 0, followUpTimeoutMs: 450 };
            }

            return undefined;
          },
          onBetterSample: (better) => {
            if (disposed || !preliminaryApplied || previewOffsetRef.current !== null) return;
            applySample(better);
          },
        });

        if (disposed) return;

        if (mode === 'initial') {
          if (previewOffsetRef.current !== null && currentSample !== null) return;
          applySample(best, { clearUnavailable: true, clearRecovery: true, lockIfClose: true });
          return;
        }

        if (previewOffsetRef.current !== null) return;
        if (mode !== 'recovery' && syncLocked) return;

        const forceAdopt = mode === 'manual' || mode === 'recovery';
        if (shouldAdoptClockSample(currentSample, best, forceAdopt)) {
          applySample(best, { clearRecovery: forceAdopt, lockIfClose: true });
        }
        if (mode === 'window') {
          scheduleNextWindowSync(performance.now());
        }
      } catch {
        if (!disposed && mode === 'initial' && clockOffsetRef.current === null) {
          setClockUnavailable(true);
        } else if (!disposed && mode === 'window') {
          scheduleNextWindowSync(performance.now());
        } else if (!disposed && mode === 'recovery') {
          pendingRecovery = true;
          nextRecoveryRetryAt = performance.now() + RECOVERY_SYNC_RETRY_MS;
        }
      } finally {
        if (activeAbortController === controller) {
          activeAbortController = null;
        }
        activeSyncMode = null;
        syncing = false;
        if (
          !disposed &&
          pendingRecovery &&
          previewOffsetRef.current === null &&
          clockOffsetRef.current !== null &&
          performance.now() >= nextRecoveryRetryAt
        ) {
          void syncClock('recovery');
        }
      }
    };

    const reconcileClock = (source: 'tick' | 'resume') => {
      const isResume = source === 'resume';
      const sleepDrifted = detectSleepDrift();
      updateClock();

      const realNow = getRealNow();
      if (realNow === null) {
        if (
          !syncing &&
          (isResume || performance.now() - lastInitialAttemptAt >= INITIAL_SYNC_RETRY_MS)
        ) {
          void syncClock('initial');
        }
        scheduleNextTick();
        return;
      }

      if (sleepDrifted) {
        requestRecovery(true);
        scheduleNextTick();
        return;
      }

      if (pendingRecovery) {
        if (isResume) {
          requestRecovery(true);
        } else if (previewOffsetRef.current === null) {
          requestRecovery(false);
        }
        scheduleNextTick();
        return;
      }

      if (!syncLocked && !syncing && previewOffsetRef.current === null) {
        const remainingSec = Math.ceil(Math.max(0, TARGET_2027_MS - realNow) / 1000);
        if (remainingSec <= FINAL_SYNC_LOCK_SEC) {
          syncLocked = true;
        } else if (isResume) {
          const sinceLastSyncMs = currentSample
            ? performance.now() - currentSample.syncedAt
            : Number.POSITIVE_INFINITY;
          const minIntervalMs =
            remainingSec <= FINAL_SYNC_WINDOW_SEC
              ? FINAL_WINDOW_FRESH_SKIP_MS
              : RESUME_SYNC_MIN_INTERVAL_MS;
          if (sinceLastSyncMs >= minIntervalMs) {
            void syncClock(remainingSec <= FINAL_SYNC_WINDOW_SEC ? 'window' : 'resume');
          }
        } else if (remainingSec <= FINAL_SYNC_WINDOW_SEC) {
          const nowPerf = performance.now();
          if (nextWindowSyncAt === 0) {
            if (currentSample && nowPerf - currentSample.syncedAt < FINAL_WINDOW_FRESH_SKIP_MS) {
              scheduleNextWindowSync(currentSample.syncedAt);
            } else {
              void syncClock('window');
            }
          } else if (nowPerf >= nextWindowSyncAt) {
            void syncClock('window');
          }
        }
      }

      scheduleNextTick();
    };

    function runTick() {
      if (disposed) return;
      reconcileClock('tick');
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      reconcileClock('resume');
    };

    const handleOnline = () => {
      if (clockOffsetRef.current === null) {
        if (!syncing) void syncClock('initial');
        return;
      }
      if (pendingRecovery) {
        requestRecovery(true);
      }
    };

    manualSyncRef.current = () => {
      if (disposed || syncing) return;
      if (clockOffsetRef.current === null) {
        void syncClock('initial');
        return;
      }
      if (syncLocked || previewOffsetRef.current !== null) return;
      void syncClock('manual');
    };

    rescheduleTickRef.current = scheduleNextTick;
    void syncClock('initial');
    scheduleNextTick();
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', handleOnline);

    return () => {
      disposed = true;
      rescheduleTickRef.current = null;
      manualSyncRef.current = null;
      activeAbortController?.abort();
      if (tickTimerId !== null) {
        window.clearTimeout(tickTimerId);
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  const clockReady = nowMs !== null;
  const diffMs = clockReady ? TARGET_2027_MS - nowMs : 0;
  diffMsRef.current = diffMs;
  const isNewYear = clockReady && diffMs <= 0;
  const isFireworkShow = isNewYear && fireworkShowMode !== 'none';
  const isLiveShow = isNewYear && fireworkShowMode === 'live';
  const isPreviewMode = previewOffsetMs !== null;

  // 倒计时阶段：仅保留 时 : 分 : 秒
  const remainingTotalSec = !clockReady || isNewYear ? 0 : Math.ceil(diffMs / 1000);
  const isPreloadWindow = clockReady && !isNewYear && remainingTotalSec <= 9 && remainingTotalSec > 0;
  const isFinalTenSeconds = clockReady && !isNewYear && remainingTotalSec <= 10 && remainingTotalSec > 0;
  const remHours = Math.floor(remainingTotalSec / 3600);
  const remMinutes = Math.floor((remainingTotalSec % 3600) / 60);
  const remSeconds = remainingTotalSec % 60;
  // 临近零点 25 秒内及烟花秀期间暂停心跳上报；25→10 秒内基于真实基数（预演时约 5000 人）温和递增
  const isPresenceWindow = clockReady && !isNewYear && remainingTotalSec <= 25;
  const isPresencePaused = isFireworkShow || isPreviewMode || isPresenceWindow;
  const presenceCount = useNewYearPresence({
    paused: isPresencePaused,
    simulateDrift: isPresenceWindow && !isFinalTenSeconds,
    previewBaseCount: isPreviewMode ? previewPresenceBase : null,
  });
  const showPresenceLine =
    presenceCount !== null && presenceCount >= 2 && !isFinalTenSeconds && !isFireworkShow;

  useEffect(() => {
    const interactionDisabled = !clockReady || isFinalTenSeconds || isFireworkShow;
    document.documentElement.classList.toggle(
      'ny-sky-interaction-disabled',
      interactionDisabled,
    );
    document.documentElement.classList.toggle(
      'ny-countdown-chrome-hidden',
      isFinalTenSeconds || (isLiveShow && !chromeRevealed),
    );

    return () => {
      document.documentElement.classList.remove('ny-sky-interaction-disabled');
      document.documentElement.classList.remove('ny-countdown-chrome-hidden');
    };
  }, [chromeRevealed, clockReady, isFinalTenSeconds, isFireworkShow, isLiveShow]);

  useLayoutEffect(() => {
    const shell = stageShellRef.current;
    const section = shell?.parentElement;
    if (!isFireworkShow || !shell || !section) return;

    const viewport = window.visualViewport;
    const measure = () => {
      // 扣掉当前帧的实际位移，避免把动画中途的位置算进最终落点。
      const translationY = new DOMMatrixReadOnly(getComputedStyle(shell).transform).m42;
      const layoutBottom = shell.getBoundingClientRect().bottom - translationY;
      const viewportBottom = viewport ? viewport.offsetTop + viewport.height : window.innerHeight;
      shell.style.setProperty('--ny-stage-room', `${viewportBottom - layoutBottom}px`);
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(shell);
    observer.observe(section);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure);
    viewport?.addEventListener('resize', measure);
    viewport?.addEventListener('scroll', measure);

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure);
      viewport?.removeEventListener('resize', measure);
      viewport?.removeEventListener('scroll', measure);
    };
  }, [isFireworkShow]);

  useEffect(
    () => () => {
      if (chromeRevealTimerRef.current !== null) {
        window.clearTimeout(chromeRevealTimerRef.current);
      }
      if (finalTenTriggeredRef.current && !celebrationTriggeredRef.current) {
        restoreVolume();
      }
      releaseFadeOutResources();
    },
    [releaseFadeOutResources, restoreVolume],
  );

  // 在倒计时页内通过用户手势预热并按需预解码当前曲目，供 iOS/iPadOS 在 10-5 秒无缝平滑淡出
  useEffect(() => {
    if (isNewYear) return;
    prepareFadeOut(false);
  }, [currentTrack?.id, isNewYear, prepareFadeOut]);

  useEffect(() => {
    if (isNewYear) return;
    const handleUnlockGesture = () => {
      prepareFadeOut(true);
    };
    window.addEventListener('pointerdown', handleUnlockGesture, { capture: true, passive: true });
    window.addEventListener('touchstart', handleUnlockGesture, { capture: true, passive: true });
    window.addEventListener('touchend', handleUnlockGesture, { capture: true, passive: true });
    window.addEventListener('click', handleUnlockGesture, { capture: true, passive: true });
    window.addEventListener('keydown', handleUnlockGesture, { capture: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', handleUnlockGesture, true);
      window.removeEventListener('touchstart', handleUnlockGesture, true);
      window.removeEventListener('touchend', handleUnlockGesture, true);
      window.removeEventListener('click', handleUnlockGesture, true);
      window.removeEventListener('keydown', handleUnlockGesture, true);
    };
  }, [isNewYear, prepareFadeOut]);

  useEffect(() => {
    if (!isPreloadWindow) return;
    preloadTrackById(COUNTDOWN_START_TRACK_ID);
  }, [isPreloadWindow, preloadTrackById]);

  useEffect(() => {
    if (!isFinalTenSeconds) {
      finalTenTriggeredRef.current = false;
      return;
    }
    if (finalTenTriggeredRef.current) return;
    finalTenTriggeredRef.current = true;
    const fadeDurationMs = clamp(Math.round(diffMsRef.current - 5000), 0, 5000);
    fadeOutForDuration(fadeDurationMs);
  }, [fadeOutForDuration, isFinalTenSeconds]);

  useEffect(() => {
    if (!clockReady) return;
    if (!initialPhaseResolvedRef.current) {
      initialPhaseResolvedRef.current = true;
      if (diffMsRef.current <= 0) {
        const elapsedMs = -diffMsRef.current;
        if (elapsedMs >= LATE_JOIN_WINDOW_MS) {
          // 跨年超过 5 分钟后再进入或切回倒计时页时，保持静默正计时，不自动触发烟花秀
          enteredAfterNewYearRef.current = true;
          return;
        }
        // 跨年后 5 分钟内进入视为错过跨年瞬间，直接同步加入现场烟花秀
        enteredAfterNewYearRef.current = false;
      }
    }
    if (!isNewYear || enteredAfterNewYearRef.current || celebrationTriggeredRef.current) return;
    celebrationTriggeredRef.current = true;
    setFireworkShowMode('live');
    playTrackSequence(COUNTDOWN_START_TRACK_ID, COUNTDOWN_NEXT_TRACK_ID);
    releaseFadeOutResources();
  }, [clockReady, isNewYear, playTrackSequence, releaseFadeOutResources]);

  // 正计时阶段：2027年已过去 时 : 分 : 秒
  const elapsedTotalSec = isNewYear ? Math.floor(-diffMs / 1000) : 0;
  const elapsedHours = Math.floor(elapsedTotalSec / 3600);
  const elapsedMinutes = Math.floor((elapsedTotalSec % 3600) / 60);
  const elapsedSeconds = elapsedTotalSec % 60;

  const displayHours = clockReady ? pad2(isNewYear ? elapsedHours : remHours) : '--';
  const displayMinutes = clockReady ? pad2(isNewYear ? elapsedMinutes : remMinutes) : '--';
  const displaySeconds = clockReady ? pad2(isNewYear ? elapsedSeconds : remSeconds) : '--';

  const clockSizeClass =
    displayHours.length >= 4
      ? 'text-[2.8rem] sm:text-[5rem] md:text-[6.8rem]'
      : displayHours.length >= 3
        ? 'text-[3.3rem] sm:text-[5.8rem] md:text-[7.5rem]'
        : 'text-[3.8rem] sm:text-[6.4rem] md:text-[8.25rem]';

  const colonSizeClass =
    displayHours.length >= 4
      ? 'text-[2.2rem] sm:text-[4rem] md:text-[5.2rem]'
      : 'text-[2.6rem] sm:text-[4.6rem] md:text-[6rem]';

  const digitColorClass = 'text-[#faf5f9]';

  const startPreviewCountdown = useCallback(() => {
    const offsetBase = clockOffsetRef.current;
    if (offsetBase === null) return;
    fireworksRef.current?.unlockAudio(false);
    prepareFadeOut(true);
    if (chromeRevealTimerRef.current !== null) {
      window.clearTimeout(chromeRevealTimerRef.current);
      chromeRevealTimerRef.current = null;
    }
    finalTenTriggeredRef.current = false;
    celebrationTriggeredRef.current = false;
    initialPhaseResolvedRef.current = true;
    enteredAfterNewYearRef.current = false;
    setFireworkShowMode('none');
    setChromeRevealed(false);
    const realInternetNow = performance.now() + offsetBase;
    const offset = TARGET_2027_MS - PREVIEW_LEAD_MS - realInternetNow;
    previewOffsetRef.current = offset;
    setPreviewOffsetMs(offset);
    // 贴近 1000 边界起跳，便于预演时直观验证 3 位到 4 位的滚轮进位布局
    setPreviewPresenceBase(992 + Math.floor(Math.random() * 6));
    setNowMs(TARGET_2027_MS - PREVIEW_LEAD_MS);
    rescheduleTickRef.current?.();
  }, [prepareFadeOut]);

  const restoreRealTime = useCallback(() => {
    if (chromeRevealTimerRef.current !== null) {
      window.clearTimeout(chromeRevealTimerRef.current);
      chromeRevealTimerRef.current = null;
    }
    const shouldRestoreVol = finalTenTriggeredRef.current && !celebrationTriggeredRef.current;
    finalTenTriggeredRef.current = false;
    celebrationTriggeredRef.current = false;
    initialPhaseResolvedRef.current = true;
    setFireworkShowMode('none');
    setChromeRevealed(false);
    previewOffsetRef.current = null;
    setPreviewOffsetMs(null);
    setPreviewPresenceBase(null);
    if (shouldRestoreVol) {
      restoreVolume();
    }
    const offsetBase = clockOffsetRef.current;
    if (offsetBase !== null) {
      const realNow = performance.now() + offsetBase;
      const realDiffMs = TARGET_2027_MS - realNow;
      enteredAfterNewYearRef.current = realDiffMs <= 0 && -realDiffMs >= LATE_JOIN_WINDOW_MS;
      setNowMs(realNow);
      rescheduleTickRef.current?.();
    }
  }, [restoreVolume]);

  const getElapsedSec = useCallback((): number | null => {
    const offsetBase = clockOffsetRef.current;
    if (offsetBase === null) return null;
    const internetNow = performance.now() + offsetBase + (previewOffsetRef.current ?? 0);
    return (internetNow - TARGET_2027_MS) / 1000;
  }, []);

  const handleStartReplayShow = useCallback(() => {
    fireworksRef.current?.unlockAudio(false);
    setFireworkShowMode('replay');
  }, []);

  const handleExitReplayShow = useCallback(() => {
    setFireworkShowMode('none');
  }, []);

  const handleMessagesFinished = useCallback((alreadyFinished = false) => {
    if (chromeRevealTimerRef.current !== null) {
      window.clearTimeout(chromeRevealTimerRef.current);
      chromeRevealTimerRef.current = null;
    }
    void alreadyFinished;
    setChromeRevealed(true);
  }, []);

  const handleToggleSound = useCallback(() => {
    if (!soundEnabled) {
      fireworksRef.current?.unlockAudio(true);
    }
    setSoundEnabled((enabled) => !enabled);
  }, [soundEnabled]);

  const handleManualSync = useCallback(() => {
    manualSyncRef.current?.();
  }, []);

  const handleLaunchPaperPlane = useCallback(() => {
    fireworksRef.current?.unlockAudio(false);
    fireworksRef.current?.launchPaperPlane();
  }, []);

  return (
    <>
      <FireworksCanvas
        ref={fireworksRef}
        active={isFireworkShow}
        soundEnabled={soundEnabled}
        clickToLaunch={isFireworkShow}
        enableMessages={isLiveShow}
        messageClockRef={stageHeaderRef}
        getElapsedSec={getElapsedSec}
        onMessagesFinished={handleMessagesFinished}
      />

      {debugMode && (
        <div
          data-no-firework="true"
          className="fixed bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] left-[calc(1rem+env(safe-area-inset-left,0px))] z-40 sm:bottom-6 sm:left-6"
        >
          <button
            type="button"
            onClick={handleLaunchPaperPlane}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#66d4ff]/45 bg-[#0b182c]/72 px-3.5 py-2 text-xs font-medium text-[#dff6ff] shadow-[0_0_20px_-8px_rgba(102,212,255,0.55)] backdrop-blur-md transition-all hover:border-[#66d4ff]/75 hover:bg-[#102644]/85 active:scale-95"
          >
            <Send className="h-3.5 w-3.5 text-[#7ce0ff]" />
            <span>{t.countdown.debug.launchPaperPlane}</span>
          </button>
        </div>
      )}

      <section
        aria-label={t.countdown.sectionAriaLabel}
        className="relative z-10 flex flex-1 flex-col items-center justify-center py-6 text-center"
      >
        <div
          ref={stageShellRef}
          data-celebrating={isFireworkShow ? 'true' : 'false'}
          className="ny-stage-shell flex w-full flex-col items-center"
        >
          {/* 主标题（保持大字号渲染，跨年时纯 GPU 缩小，避免逐帧重排与发糊） */}
          <div ref={stageHeaderRef} className="ny-header-scale page-rise [--page-rise-delay:70ms]">
            <p className="script text-2xl text-[var(--color-rose)] sm:text-3xl">
              {isNewYear ? t.countdown.welcomeEyebrow : t.countdown.countingEyebrow}
            </p>
            <h1
              className={`${
                isEn
                  ? 'font-display font-medium tracking-[0.02em]'
                  : 'font-handwriting-cn font-normal tracking-[0.04em]'
              } page-title mt-2 text-4xl sm:text-5xl md:text-6xl ${
                isNewYear
                  ? 'bg-gradient-to-r from-[#fff6fa] via-[#f7c8db] to-[#f5d39b] bg-clip-text text-transparent'
                  : 'text-[var(--color-ink)]'
              }`}
            >
              {isNewYear ? t.countdown.elapsedTitle : t.countdown.remainingTitle}
            </h1>
          </div>

          {/* 全屏无边框通透悬浮滚轮计时（时 : 分 : 秒） */}
          <div
            aria-live="off"
            className="ny-clock-scale ny-clock-glow page-rise mt-7 flex items-center justify-center gap-2 [--page-rise-delay:140ms] sm:mt-10 sm:gap-4 md:gap-6"
          >
            <RollingSegment
              value={displayHours}
              ariaUnit={t.countdown.unitHours}
              direction={isNewYear ? 'up' : 'down'}
              sizeClass={clockSizeClass}
              digitColorClass={digitColorClass}
            />
            <ColonSeparator sizeClass={colonSizeClass} />
            <RollingSegment
              value={displayMinutes}
              ariaUnit={t.countdown.unitMinutes}
              direction={isNewYear ? 'up' : 'down'}
              sizeClass={clockSizeClass}
              digitColorClass={digitColorClass}
            />
            <ColonSeparator sizeClass={colonSizeClass} />
            <RollingSegment
              value={displaySeconds}
              ariaUnit={t.countdown.unitSeconds}
              direction={isNewYear ? 'up' : 'down'}
              sizeClass={clockSizeClass}
              digitColorClass={digitColorClass}
            />
          </div>

          <div className="ny-footer-lift page-rise flex flex-col items-center [--page-rise-delay:210ms]">
            {!clockReady && (
              <p role="status" className="font-body mt-4 text-xs text-[var(--color-ink-mute)]">
                {clockUnavailable ? t.countdown.clockUnavailable : t.countdown.clockSyncing}
              </p>
            )}

            {presenceCount !== null && presenceCount >= 2 && !isFireworkShow && (
              <p
                aria-hidden={!showPresenceLine}
                className={`ny-presence-row font-body mt-5 flex items-center justify-center gap-2 text-xs tracking-wide text-[#f2e4ee]/72 sm:mt-6 sm:text-[13px] ${
                  showPresenceLine ? 'opacity-100' : 'pointer-events-none opacity-0'
                }`}
              >
                <span className="ny-presence-dot h-1.5 w-1.5 shrink-0 rounded-full bg-[#f5c2d6]" aria-hidden="true" />
                <span className="inline-flex flex-wrap items-center justify-center gap-1">
                  {(isNewYear ? t.countdown.presenceAfterManyPrefix : t.countdown.presenceManyPrefix) && (
                    <span>
                      {isNewYear ? t.countdown.presenceAfterManyPrefix : t.countdown.presenceManyPrefix}
                    </span>
                  )}
                  <PresenceRollingCount value={presenceCount} />
                  <span>
                    {isNewYear ? t.countdown.presenceAfterManySuffix : t.countdown.presenceManySuffix}
                  </span>
                </span>
              </p>
            )}

            {isFireworkShow && (
              <div className="mt-4 flex flex-col items-center gap-3 sm:mt-5">
                <p className="ny-sky-hint font-body text-xs tracking-wide text-[#f5eaf2]/70 [--ny-hint-lift:1rem] sm:[--ny-hint-lift:1.75rem] md:[--ny-hint-lift:2.25rem]">
                  {t.countdown.skyTapHint}
                </p>
                {fireworkShowMode === 'replay' && (
                  <button
                    type="button"
                    onClick={handleExitReplayShow}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/18 bg-white/[0.08] px-4 py-1.5 text-xs font-medium text-[var(--color-ink-soft)] backdrop-blur-md transition-all hover:border-white/30 hover:text-[var(--color-ink)] active:scale-95"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>{t.countdown.backToClock}</span>
                  </button>
                )}
              </div>
            )}

            {isNewYear && !isFireworkShow && (
              <div className="mt-8 flex items-center justify-center sm:mt-10">
                <button
                  type="button"
                  onClick={handleStartReplayShow}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-[#f5d39b]/45 bg-gradient-to-r from-[var(--color-rose)]/22 to-[var(--color-violet)]/22 px-5 py-2.5 text-sm font-medium text-[#fff4fa] shadow-[0_0_24px_-8px_rgba(239,177,201,0.5)] backdrop-blur-md transition-all hover:scale-[1.03] hover:border-[#f5d39b]/75 active:scale-95"
                >
                  <Sparkles className="h-4 w-4 text-[var(--color-gold)]" />
                  <span>{t.countdown.replayShow}</span>
                </button>
              </div>
            )}

            {debugMode && !isFireworkShow && (
              <div className="mt-8 flex flex-wrap items-center justify-center gap-2.5 sm:mt-10">
                <button
                  type="button"
                  disabled={!clockReady}
                  onClick={startPreviewCountdown}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--color-rose)]/38 bg-gradient-to-r from-[var(--color-rose)]/18 to-[var(--color-violet)]/18 px-4 py-2 text-xs font-medium text-[#ffe9f2] backdrop-blur-md transition-all hover:border-[var(--color-rose)]/62 hover:from-[var(--color-rose)]/26 hover:to-[var(--color-violet)]/26 active:scale-95 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Wand2 className="h-3.5 w-3.5" />
                  <span>{t.countdown.debug.previewFinale}</span>
                </button>

                <button
                  type="button"
                  onClick={handleToggleSound}
                  aria-pressed={soundEnabled}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-medium backdrop-blur-md transition-all active:scale-95 ${
                    soundEnabled
                      ? 'border-[var(--color-rose)]/50 bg-[var(--color-rose)]/18 text-[#ffe6f0]'
                      : 'border-white/14 bg-white/[0.06] text-[var(--color-ink-soft)] hover:border-white/26 hover:text-[var(--color-ink)]'
                  }`}
                >
                  {soundEnabled ? (
                    <Volume2 className="h-3.5 w-3.5" />
                  ) : (
                    <VolumeX className="h-3.5 w-3.5" />
                  )}
                  <span>{t.countdown.debug.finaleSoundLabel(soundEnabled)}</span>
                </button>

                {!isPreviewMode &&
                  (!clockReady || (!isNewYear && remainingTotalSec > FINAL_SYNC_LOCK_SEC)) && (
                    <button
                      type="button"
                      onClick={handleManualSync}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/14 bg-white/[0.06] px-3.5 py-2 text-xs font-medium text-[var(--color-ink-soft)] backdrop-blur-md transition-all hover:border-white/26 hover:text-[var(--color-ink)] active:scale-95"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>{t.countdown.debug.syncNow}</span>
                    </button>
                  )}

                {isPreviewMode && (
                  <button
                    type="button"
                    onClick={restoreRealTime}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/18 bg-white/[0.09] px-3.5 py-2 text-xs font-medium text-[var(--color-ink)] backdrop-blur-md transition-all hover:border-[var(--color-rose)]/50 active:scale-95"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>{t.countdown.debug.restoreRealTime}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </section>
    </>
  );
};
