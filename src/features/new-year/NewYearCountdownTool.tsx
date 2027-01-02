import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  Ticket,
  Volume2,
  VolumeX,
  Wand2,
} from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { FireworksCanvas, type FireworksCanvasHandle } from './FireworksCanvas';
import { NewYearShowTicketModal } from './NewYearShowTicketModal';
import {
  fetchBestNetworkClockSample,
  shouldAdoptClockSample,
  type NetworkClockSample,
} from '../../services/networkClock';
import { useLocale } from '../../context/LocaleContext';
import { useRadioActions, useRadioPlayback } from '../../context/RadioContext';
import { useNewYearPresence } from './useNewYearPresence';
import { clamp } from '../../lib/random';
import { warmUpPrinterAudioFromGesture } from '../../audio/receiptPrinterAudio';
import { fetchNewYearShowState, type SiteNewYearShowConfig, useSiteConfig } from '../../services/siteConfig';

// 按访客设备所在本地时区的 2027-01-01 00:00:00 作为基础跨年时间点
const TARGET_2027_MS = new Date(2027, 0, 1, 0, 0, 0, 0).getTime();
const SHOW_STATE_POLL_READY_MS = 1_500;
const SHOW_STATE_POLL_FAST_MS = 3_000;
const SHOW_STATE_POLL_LIVE_MS = 8_000;
const SHOW_STATE_REQUEST_TIMEOUT_MS = 3_500;
const SHOW_STATE_TIMEOUT_RETRY_MS = 600;
const SHOW_STATE_FOCUS_MIN_GAP_MS = 1_000;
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
const PEAK_PRESENCE_STORAGE_KEY = 'tarokiki-ny-ticket-peak-v1';

function readStoredPeakPresence(runId: number): number | null {
  if (runId <= 0) return null;
  try {
    const raw = window.localStorage.getItem(PEAK_PRESENCE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { runId?: unknown; peak?: unknown };
    if (parsed.runId !== runId || typeof parsed.peak !== 'number' || parsed.peak < 2) {
      return null;
    }
    return Math.floor(parsed.peak);
  } catch {
    return null;
  }
}

function writeStoredPeakPresence(runId: number, peak: number): void {
  if (runId <= 0 || peak < 2) return;
  try {
    window.localStorage.setItem(PEAK_PRESENCE_STORAGE_KEY, JSON.stringify({ runId, peak }));
  } catch {
    // 忽略无痕模式下存储受限
  }
}

function clearStoredPeakPresence(): void {
  try {
    window.localStorage.removeItem(PEAK_PRESENCE_STORAGE_KEY);
  } catch {
    // 忽略无痕模式下存储受限
  }
}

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
  const siteConfig = useSiteConfig();
  const remoteShow: SiteNewYearShowConfig = siteConfig.newYearShow;
  const fireworksRef = useRef<FireworksCanvasHandle | null>(null);
  const stageShellRef = useRef<HTMLDivElement | null>(null);
  const stageHeaderRef = useRef<HTMLDivElement | null>(null);
  const clockOffsetRef = useRef<number | null>(null);
  const previewOffsetRef = useRef<number | null>(null);
  const targetMsRef = useRef<number>(TARGET_2027_MS);
  const hasShowTargetRef = useRef(false);
  const standbyReadyRef = useRef(false);
  const nowMsRef = useRef<number | null>(null);
  const activeRunIdRef = useRef<number | null>(null);
  const prevTriggerAtMsRef = useRef<number | null | undefined>(undefined);
  const finalTenTriggeredRef = useRef(false);
  const celebrationTriggeredRef = useRef(false);
  const enteredAfterShowRef = useRef(false);
  const chromeRevealTimerRef = useRef<number | null>(null);
  const rescheduleTickRef = useRef<(() => void) | null>(null);
  const handleTargetChangedRef = useRef<(() => void) | null>(null);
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
  const fireworkShowModeRef = useRef<FireworkShowMode>('none');
  fireworkShowModeRef.current = fireworkShowMode;
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [chromeRevealed, setChromeRevealed] = useState(false);
  const [clockUnavailable, setClockUnavailable] = useState(false);
  const [ticketOpen, setTicketOpen] = useState(false);
  const [ticketOpenedAtMs, setTicketOpenedAtMs] = useState<number>(() => Date.now());
  const [peakPresence, setPeakPresence] = useState<number | null>(null);
  const peakPresenceRef = useRef<number | null>(null);
  const debugMode = searchParams.get('debug') === '1';

  const isPreviewMode = previewOffsetMs !== null;
  const remoteTriggerAtMs = remoteShow.triggerAtMs;
  const showTargetMs = isPreviewMode ? TARGET_2027_MS : remoteTriggerAtMs;
  const hasShowTarget = showTargetMs !== null;
  targetMsRef.current = showTargetMs ?? TARGET_2027_MS;
  hasShowTargetRef.current = hasShowTarget;
  standbyReadyRef.current = remoteShow.standbyReady;
  nowMsRef.current = nowMs;

  // 轻量轮询服务端遥控指令：已预备 1.5s、待命/倒数/结束后 3s、播放期间 8s；单次 3.5s 超时快速重试防长尾卡死；
  // 普通访客在触发满 5 分钟窗口后自动停止轮询，debug 模式保持轮询供生产环境联调复测
  useEffect(() => {
    let disposed = false;
    let stopped = false;
    let timerId: number | null = null;
    let activeController: AbortController | null = null;
    let lastPollAt = 0;

    const clearTimer = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
    };

    const stopPolling = () => {
      stopped = true;
      clearTimer();
      activeController?.abort();
      activeController = null;
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('focus', handleResume);
    };

    const nextPollIntervalMs = (latestShow?: SiteNewYearShowConfig) => {
      if (fireworkShowModeRef.current === 'live') return SHOW_STATE_POLL_LIVE_MS;
      const isReadyStandby = latestShow
        ? latestShow.triggerAtMs === null && latestShow.standbyReady
        : !hasShowTargetRef.current && standbyReadyRef.current;
      return isReadyStandby ? SHOW_STATE_POLL_READY_MS : SHOW_STATE_POLL_FAST_MS;
    };

    const scheduleNext = (delayMs = nextPollIntervalMs()) => {
      if (disposed || stopped) return;
      clearTimer();
      timerId = window.setTimeout(() => {
        void poll();
      }, delayMs);
    };

    const poll = async (fromFocus = false) => {
      if (
        disposed ||
        stopped ||
        document.visibilityState !== 'visible' ||
        previewOffsetRef.current !== null
      ) {
        scheduleNext();
        return;
      }
      if (fromFocus && Date.now() - lastPollAt < SHOW_STATE_FOCUS_MIN_GAP_MS) {
        scheduleNext();
        return;
      }
      lastPollAt = Date.now();
      clearTimer();
      activeController?.abort();
      const controller = new AbortController();
      activeController = controller;
      let timedOut = false;
      let latestShow: SiteNewYearShowConfig | undefined;
      const timeoutId = window.setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, SHOW_STATE_REQUEST_TIMEOUT_MS);
      try {
        const result = await fetchNewYearShowState(controller.signal);
        latestShow = result?.newYearShow;
        if (!disposed && !debugMode && result?.newYearShow.triggerAtMs !== null && result) {
          const checkNow = result.serverNowMs ?? nowMsRef.current;
          if (
            checkNow !== null &&
            checkNow >= result.newYearShow.triggerAtMs + LATE_JOIN_WINDOW_MS
          ) {
            stopPolling();
            return;
          }
        }
      } finally {
        window.clearTimeout(timeoutId);
        if (activeController === controller) {
          activeController = null;
          scheduleNext(timedOut ? SHOW_STATE_TIMEOUT_RETRY_MS : nextPollIntervalMs(latestShow));
        }
      }
    };

    const handleResume = () => {
      if (!stopped && document.visibilityState === 'visible' && previewOffsetRef.current === null) {
        void poll(true);
      }
    };

    void poll();
    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('focus', handleResume);

    return () => {
      disposed = true;
      stopPolling();
    };
  }, [debugMode]);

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
        const remainingMs = targetMsRef.current - internetNow;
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
          Math.max(0, targetMsRef.current - (sample.syncedAt + sample.offsetMs)) / 1000,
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
            const remainingMs = targetMsRef.current - (first.syncedAt + first.offsetMs);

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
        const remainingSec = Math.ceil(Math.max(0, targetMsRef.current - realNow) / 1000);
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
    handleTargetChangedRef.current = () => {
      if (disposed) return;
      syncLocked = false;
      nextWindowSyncAt = 0;
      if (previewOffsetRef.current !== null) {
        scheduleNextTick();
        return;
      }
      const realNow = getRealNow();
      if (realNow === null || !hasShowTargetRef.current) {
        scheduleNextTick();
        return;
      }
      updateClock();
      const remainingSec = Math.ceil(Math.max(0, targetMsRef.current - realNow) / 1000);
      if (remainingSec > 0 && remainingSec <= FINAL_SYNC_WINDOW_SEC && !syncing) {
        void syncClock('window');
      }
      scheduleNextTick();
    };
    void syncClock('initial');
    scheduleNextTick();
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', handleOnline);

    return () => {
      disposed = true;
      rescheduleTickRef.current = null;
      handleTargetChangedRef.current = null;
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
  const showDiffMs = clockReady && hasShowTarget ? showTargetMs - nowMs : 0;
  diffMsRef.current = showDiffMs;

  const isWaitingAdmin = !hasShowTarget;
  const isScheduledCounting = clockReady && hasShowTarget && showDiffMs > 0;
  const isShowReached = clockReady && hasShowTarget && showDiffMs <= 0;
  const isFireworkShow = isShowReached && fireworkShowMode !== 'none';
  const isLiveShow = isShowReached && fireworkShowMode === 'live';
  const isCountingUp = isShowReached;
  const canReplayShow = isShowReached && !isFireworkShow;

  // 倒计时阶段：仅保留 时 : 分 : 秒；仅在管理员触发或预演时运行倒计时与临近特效
  const remainingTotalSec = !isScheduledCounting ? 0 : Math.ceil(showDiffMs / 1000);
  const isPreloadWindow = isScheduledCounting && remainingTotalSec <= 9 && remainingTotalSec > 0;
  const isFinalTenSeconds = isScheduledCounting && remainingTotalSec <= 10 && remainingTotalSec > 0;
  const remHours = Math.floor(remainingTotalSec / 3600);
  const remMinutes = Math.floor((remainingTotalSec % 3600) / 60);
  const remSeconds = remainingTotalSec % 60;
  // 临近触发 25 秒内及烟花秀期间暂停心跳上报；25→10 秒内基于真实基数温和递增
  const isPresenceWindow = isScheduledCounting && remainingTotalSec <= 25;
  const isPresencePaused = isFireworkShow || isPreviewMode || isPresenceWindow;
  const presenceCount = useNewYearPresence({
    paused: isPresencePaused,
    simulateDrift: isPresenceWindow && !isFinalTenSeconds,
    previewBaseCount: isPreviewMode ? previewPresenceBase : null,
  });
  const showPresenceLine =
    presenceCount !== null && presenceCount >= 2 && !isFinalTenSeconds && !isFireworkShow;

  useEffect(() => {
    if (isPreviewMode) return;
    const stored = readStoredPeakPresence(remoteShow.runId);
    if (stored !== null && (peakPresenceRef.current === null || stored > peakPresenceRef.current)) {
      peakPresenceRef.current = stored;
      setPeakPresence(stored);
    }
  }, [isPreviewMode, remoteShow.runId]);

  useEffect(() => {
    if (presenceCount === null || presenceCount < 2) return;
    if (peakPresenceRef.current === null || presenceCount > peakPresenceRef.current) {
      peakPresenceRef.current = presenceCount;
      setPeakPresence(presenceCount);
      if (!isPreviewMode && remoteShow.runId > 0) {
        writeStoredPeakPresence(remoteShow.runId, presenceCount);
      }
    }
  }, [isPreviewMode, presenceCount, remoteShow.runId]);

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
    if (isShowReached) return;
    prepareFadeOut(false);
  }, [currentTrack?.id, isShowReached, prepareFadeOut]);

  useEffect(() => {
    if (isShowReached) return;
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
  }, [isShowReached, prepareFadeOut]);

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

  const resetShowState = useCallback(() => {
    if (chromeRevealTimerRef.current !== null) {
      window.clearTimeout(chromeRevealTimerRef.current);
      chromeRevealTimerRef.current = null;
    }
    const shouldRestoreVol = finalTenTriggeredRef.current && !celebrationTriggeredRef.current;
    finalTenTriggeredRef.current = false;
    celebrationTriggeredRef.current = false;
    enteredAfterShowRef.current = false;
    peakPresenceRef.current = null;
    setPeakPresence(null);
    clearStoredPeakPresence();
    setTicketOpen(false);
    setFireworkShowMode('none');
    setChromeRevealed(false);
    if (shouldRestoreVol) {
      restoreVolume();
    }
    releaseFadeOutResources();
  }, [releaseFadeOutResources, restoreVolume]);

  // 响应后台遥控指令变化：支持新一轮触发（含重置后再触发）与任意时刻完全重置
  useEffect(() => {
    if (isPreviewMode) return;
    const prevRunId = activeRunIdRef.current;
    const nextRunId = remoteShow.runId;
    const runChanged = prevRunId !== null && prevRunId !== nextRunId;
    const prevTriggerAtMs = prevTriggerAtMsRef.current;
    const targetChanged =
      prevTriggerAtMs !== undefined && prevTriggerAtMs !== remoteShow.triggerAtMs;
    prevTriggerAtMsRef.current = remoteShow.triggerAtMs;

    if (remoteShow.triggerAtMs === null) {
      if (
        runChanged ||
        targetChanged ||
        fireworkShowMode !== 'none' ||
        finalTenTriggeredRef.current ||
        celebrationTriggeredRef.current
      ) {
        resetShowState();
      }
      activeRunIdRef.current = nextRunId;
      if (runChanged || targetChanged) {
        handleTargetChangedRef.current?.();
      }
      return;
    }

    if (runChanged) {
      resetShowState();
    }
    if (prevRunId !== nextRunId) {
      activeRunIdRef.current = nextRunId;
      handleTargetChangedRef.current?.();
      const latestNow = nowMsRef.current;
      if (latestNow !== null) {
        const elapsedMs = latestNow - remoteShow.triggerAtMs;
        enteredAfterShowRef.current = elapsedMs >= LATE_JOIN_WINDOW_MS;
      }
    } else if (targetChanged) {
      handleTargetChangedRef.current?.();
    }
  }, [
    fireworkShowMode,
    isPreviewMode,
    remoteShow.runId,
    remoteShow.triggerAtMs,
    resetShowState,
  ]);

  // 到达触发时刻后（且未超出 5 分钟加入窗口）自动进入主烟花秀并同步切歌
  useEffect(() => {
    if (!clockReady || !hasShowTarget || !isShowReached) return;
    if (!isPreviewMode && activeRunIdRef.current !== remoteShow.runId) return;
    if (celebrationTriggeredRef.current) return;
    if (nowMs !== null && !isPreviewMode && nowMs - showTargetMs >= LATE_JOIN_WINDOW_MS && !enteredAfterShowRef.current) {
      enteredAfterShowRef.current = true;
    }
    if (enteredAfterShowRef.current) return;
    celebrationTriggeredRef.current = true;
    setFireworkShowMode('live');
    const liveNow =
      clockOffsetRef.current !== null
        ? performance.now() + clockOffsetRef.current + (previewOffsetRef.current ?? 0)
        : nowMs;
    const rawElapsedSec = liveNow !== null ? Math.max(0, (liveNow - showTargetMs) / 1000) : 0;
    // 准点归零（<= 1.5s）直接从头起播保住前奏完整；晚进用户按实际已过秒数同步续播
    const musicStartOffsetSec = !isPreviewMode && rawElapsedSec > 1.5 ? rawElapsedSec : 0;
    playTrackSequence(COUNTDOWN_START_TRACK_ID, COUNTDOWN_NEXT_TRACK_ID, musicStartOffsetSec);
    releaseFadeOutResources();
  }, [
    clockReady,
    hasShowTarget,
    isPreviewMode,
    isShowReached,
    nowMs,
    playTrackSequence,
    releaseFadeOutResources,
    remoteShow.runId,
    showTargetMs,
  ]);

  // 仅用于展示「2027年已过去」正计时，与倒计时和烟花时间轴解耦；进入 2027 年后按真实零点计算，跨年前彩排时临时以本轮触发时刻起算
  const elapsedOriginMs =
    clockReady && nowMs >= TARGET_2027_MS ? TARGET_2027_MS : (showTargetMs ?? TARGET_2027_MS);
  const elapsedTotalSec = isCountingUp && clockReady ? Math.floor(Math.max(0, nowMs - elapsedOriginMs) / 1000) : 0;
  const elapsedHours = Math.floor(elapsedTotalSec / 3600);
  const elapsedMinutes = Math.floor((elapsedTotalSec % 3600) / 60);
  const elapsedSeconds = elapsedTotalSec % 60;

  const displayHours = clockReady ? pad2(isCountingUp ? elapsedHours : remHours) : '--';
  const displayMinutes = clockReady ? pad2(isCountingUp ? elapsedMinutes : remMinutes) : '--';
  const displaySeconds = clockReady ? pad2(isCountingUp ? elapsedSeconds : remSeconds) : '--';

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
    resetShowState();
    const realInternetNow = performance.now() + offsetBase;
    const offset = TARGET_2027_MS - PREVIEW_LEAD_MS - realInternetNow;
    previewOffsetRef.current = offset;
    targetMsRef.current = TARGET_2027_MS;
    setPreviewOffsetMs(offset);
    // 贴近 1000 边界起跳，便于预演时直观验证 3 位到 4 位的滚轮进位布局
    setPreviewPresenceBase(992 + Math.floor(Math.random() * 6));
    setNowMs(TARGET_2027_MS - PREVIEW_LEAD_MS);
    rescheduleTickRef.current?.();
  }, [prepareFadeOut, resetShowState]);

  const restoreRealTime = useCallback(() => {
    resetShowState();
    previewOffsetRef.current = null;
    setPreviewOffsetMs(null);
    setPreviewPresenceBase(null);
    targetMsRef.current = remoteShow.triggerAtMs ?? TARGET_2027_MS;
    const offsetBase = clockOffsetRef.current;
    if (offsetBase !== null) {
      const realNow = performance.now() + offsetBase;
      if (remoteShow.triggerAtMs !== null) {
        const realElapsedMs = realNow - remoteShow.triggerAtMs;
        enteredAfterShowRef.current = realElapsedMs >= LATE_JOIN_WINDOW_MS;
      }
      setNowMs(realNow);
      handleTargetChangedRef.current?.();
    }
  }, [remoteShow.triggerAtMs, resetShowState]);

  const getElapsedSec = useCallback((): number | null => {
    const offsetBase = clockOffsetRef.current;
    if (offsetBase === null) return null;
    const internetNow = performance.now() + offsetBase + (previewOffsetRef.current ?? 0);
    return (internetNow - targetMsRef.current) / 1000;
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

  const handleOpenTicket = useCallback(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (soundEnabled && !prefersReducedMotion) {
      warmUpPrinterAudioFromGesture();
    }
    setTicketOpenedAtMs(Date.now());
    setTicketOpen(true);
    if (!isPreviewMode) {
      void fetchNewYearShowState();
    }
  }, [isPreviewMode, soundEnabled]);

  const handleCloseTicket = useCallback(() => {
    setTicketOpen(false);
  }, []);

  const ticketEventTimestampMs =
    !isPreviewMode && remoteTriggerAtMs !== null ? remoteTriggerAtMs : ticketOpenedAtMs;
  const ticketIsLiveEdition = isLiveShow || (!enteredAfterShowRef.current && remoteTriggerAtMs !== null && isShowReached);
  // 真实场次优先使用服务端全场统一峰值，确保早进/晚进/事后补看印出完全一致的数字
  const effectiveTicketPeak = isPreviewMode
    ? peakPresence
    : (remoteShow.peakPresence ?? peakPresence);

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
              {isWaitingAdmin
                ? t.countdown.waitingEyebrow
                : isScheduledCounting
                  ? t.countdown.scheduledEyebrow
                  : isCountingUp
                    ? t.countdown.welcomeEyebrow
                    : t.countdown.countingEyebrow}
            </p>
            <h1
              className={`${
                isEn
                  ? 'font-display font-medium tracking-[0.02em]'
                  : 'font-handwriting-cn font-normal tracking-[0.04em]'
              } page-title mt-2 text-balance px-2 text-4xl sm:text-5xl md:text-6xl ${
                isWaitingAdmin ? '!leading-[1.35]' : ''
              } ${
                isCountingUp
                  ? 'bg-gradient-to-r from-[#fff6fa] via-[#f7c8db] to-[#f5d39b] bg-clip-text text-transparent'
                  : 'text-[var(--color-ink)]'
              }`}
            >
              {isWaitingAdmin
                ? (remoteShow.standbyReady
                    ? t.countdown.readyTitleSegments
                    : t.countdown.waitingTitleSegments
                  ).map((segment, idx) => {
                    const inlineAtXl = isEn || remoteShow.standbyReady;
                    return (
                      <React.Fragment key={segment}>
                        {idx > 0 && (
                          <>
                            <span className={`hidden ${inlineAtXl ? 'xl:inline' : 'lg:inline'}`}>
                              {isEn ? ',' : '，'}
                            </span>
                            <br className={inlineAtXl ? 'xl:hidden' : 'lg:hidden'} />
                          </>
                        )}
                        <span
                          className={`inline-block ${
                            isEn ? (idx > 0 ? 'xl:ml-[0.24em]' : '') : 'whitespace-nowrap'
                          }`}
                        >
                          {segment}
                        </span>
                      </React.Fragment>
                    );
                  })
                : isScheduledCounting
                  ? t.countdown.scheduledTitle
                  : isCountingUp
                    ? t.countdown.elapsedTitle
                    : t.countdown.remainingTitle}
            </h1>
          </div>

          {/* 仅在已触发倒数/正计时阶段渲染大号滚轮时钟；待命态不展示常驻倒计时 */}
          {!isWaitingAdmin && (
            <div
              aria-live="off"
              className="ny-clock-scale ny-clock-glow page-rise mt-7 flex items-center justify-center gap-2 [--page-rise-delay:140ms] sm:mt-10 sm:gap-4 md:gap-6"
            >
              <RollingSegment
                value={displayHours}
                ariaUnit={t.countdown.unitHours}
                direction={isCountingUp ? 'up' : 'down'}
                sizeClass={clockSizeClass}
                digitColorClass={digitColorClass}
              />
              <ColonSeparator sizeClass={colonSizeClass} />
              <RollingSegment
                value={displayMinutes}
                ariaUnit={t.countdown.unitMinutes}
                direction={isCountingUp ? 'up' : 'down'}
                sizeClass={clockSizeClass}
                digitColorClass={digitColorClass}
              />
              <ColonSeparator sizeClass={colonSizeClass} />
              <RollingSegment
                value={displaySeconds}
                ariaUnit={t.countdown.unitSeconds}
                direction={isCountingUp ? 'up' : 'down'}
                sizeClass={clockSizeClass}
                digitColorClass={digitColorClass}
              />
            </div>
          )}

          <div className="ny-footer-lift page-rise flex flex-col items-center [--page-rise-delay:210ms]">
            {!isWaitingAdmin && !clockReady && (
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
                  {(isCountingUp ? t.countdown.presenceAfterManyPrefix : t.countdown.presenceManyPrefix) && (
                    <span>
                      {isCountingUp ? t.countdown.presenceAfterManyPrefix : t.countdown.presenceManyPrefix}
                    </span>
                  )}
                  <PresenceRollingCount value={presenceCount} />
                  <span>
                    {isCountingUp ? t.countdown.presenceAfterManySuffix : t.countdown.presenceManySuffix}
                  </span>
                </span>
              </p>
            )}

            {isFireworkShow && (
              <div className="mt-4 flex flex-col items-center gap-3 sm:mt-5">
                <p className="ny-sky-hint font-body text-xs tracking-wide text-[#f5eaf2]/70 [--ny-hint-lift:1rem] sm:[--ny-hint-lift:1.75rem] md:[--ny-hint-lift:2.25rem]">
                  {t.countdown.skyTapHint}
                </p>
                {((isLiveShow && chromeRevealed) || fireworkShowMode === 'replay') && (
                  <div
                    data-no-firework="true"
                    className="flex flex-wrap items-center justify-center gap-2.5"
                  >
                    <button
                      type="button"
                      onClick={handleOpenTicket}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#f5d39b]/45 bg-gradient-to-r from-[var(--color-rose)]/26 to-[var(--color-violet)]/26 px-4 py-1.5 text-xs font-medium text-[#fff4fa] shadow-[0_0_20px_-8px_rgba(239,177,201,0.55)] backdrop-blur-md transition-all hover:scale-[1.03] hover:border-[#f5d39b]/75 active:scale-95"
                    >
                      <Ticket className="h-3.5 w-3.5 text-[var(--color-gold)]" aria-hidden="true" />
                      <span>{t.countdown.ticket.openCta}</span>
                    </button>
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
              </div>
            )}

            {canReplayShow && (
              <div className="mt-8 flex flex-wrap items-center justify-center gap-3 sm:mt-10">
                <button
                  type="button"
                  onClick={handleStartReplayShow}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-[#f5d39b]/45 bg-gradient-to-r from-[var(--color-rose)]/22 to-[var(--color-violet)]/22 px-5 py-2.5 text-sm font-medium text-[#fff4fa] shadow-[0_0_24px_-8px_rgba(239,177,201,0.5)] backdrop-blur-md transition-all hover:scale-[1.03] hover:border-[#f5d39b]/75 active:scale-95"
                >
                  <Sparkles className="h-4 w-4 text-[var(--color-gold)]" />
                  <span>{t.countdown.replayShow}</span>
                </button>
                <button
                  type="button"
                  onClick={handleOpenTicket}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-white/20 bg-white/[0.08] px-5 py-2.5 text-sm font-medium text-[#fff4fa] backdrop-blur-md transition-all hover:scale-[1.03] hover:border-[#f5d39b]/60 hover:bg-white/[0.13] active:scale-95"
                >
                  <Ticket className="h-4 w-4 text-[var(--color-gold)]" aria-hidden="true" />
                  <span>{t.countdown.ticket.openCta}</span>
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
                  (!clockReady || (!isCountingUp && remainingTotalSec > FINAL_SYNC_LOCK_SEC)) && (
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

                {!canReplayShow && (
                  <button
                    type="button"
                    onClick={handleOpenTicket}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#f5d39b]/35 bg-white/[0.07] px-3.5 py-2 text-xs font-medium text-[#ffeef5] backdrop-blur-md transition-all hover:border-[#f5d39b]/65 active:scale-95"
                  >
                    <Ticket className="h-3.5 w-3.5 text-[var(--color-gold)]" aria-hidden="true" />
                    <span>{t.countdown.debug.previewTicket}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      <NewYearShowTicketModal
        open={ticketOpen}
        onClose={handleCloseTicket}
        isLiveEdition={ticketIsLiveEdition}
        runId={remoteShow.runId}
        eventTimestampMs={ticketEventTimestampMs}
        peakPresence={effectiveTicketPeak}
        soundEnabled={soundEnabled}
      />
    </>
  );
};
