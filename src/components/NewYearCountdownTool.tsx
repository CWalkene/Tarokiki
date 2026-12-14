import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Heart,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
  Wand2,
} from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { FireworksCanvas, type FireworksCanvasHandle } from './FireworksCanvas';
import { resolveAsset } from '../utils/assets';
import { useRadioActions, useRadioPlayback } from '../context/RadioContext';

const TARGET_2027_MS = new Date(2027, 0, 1, 0, 0, 0, 0).getTime();
const LATE_JOIN_WINDOW_MS = 5 * 60 * 1000;
const PREVIEW_LEAD_MS = 15_000;
const PRECISION_SYNC_WINDOW_SEC = 3600;
const FINAL_SYNC_REMAINING_SEC = 21;
const SILENT_SYNC_MODULO_SEC = 10;
const SILENT_SYNC_REMAINDER_SEC = 1;
const RESUME_SYNC_MIN_INTERVAL_MS = 60_000;
const INITIAL_SYNC_RETRY_MS = 10_000;
const SYNC_REQUEST_TIMEOUT_MS = 4_000;
const MAX_SILENT_SYNC_RTT_MS = 2_500;
const MAX_SMOOTH_SLEW_DELTA_MS = 2_500;
const MAX_SMOOTH_SLEW_RATE = 0.25;
const MAX_URGENT_SLEW_RATE = 0.4;
const HIGH_RES_SLEW_DEADBAND_MS = 15;
const FALLBACK_SLEW_DEADBAND_MS = 80;
const CLOCK_DRIFT_TOLERANCE_PPM = 100;
const MIN_VALID_EPOCH_MS = 1_700_000_000_000;
const COUNTDOWN_START_TRACK_ID = 'a-small-miracle';
const COUNTDOWN_NEXT_TRACK_ID = 'unwavering-startorch-cn';

type FireworkShowMode = 'none' | 'live' | 'replay';

interface InternetClockAnchor {
  baseOffsetMs: number;
  slewStartPerfMs: number;
  slewDurationMs: number;
  slewDeltaMs: number;
  boundLowMs: number;
  boundHighMs: number;
  lastBoundPerfMs: number;
}

interface ServerTimeSample {
  serverTimeMs: number;
  resolutionMs: number;
  requestStartedAt: number;
  responseReceivedAt: number;
}

const getRealClockOffsetMs = (anchor: InternetClockAnchor, perfNow: number): number => {
  if (anchor.slewDurationMs <= 0 || anchor.slewDeltaMs === 0) {
    return anchor.baseOffsetMs;
  }
  const elapsed = Math.max(0, perfNow - anchor.slewStartPerfMs);
  const progress = Math.min(1, elapsed / anchor.slewDurationMs);
  return anchor.baseOffsetMs + anchor.slewDeltaMs * progress;
};

const getRealInternetNowMs = (
  anchor: InternetClockAnchor,
  perfNow = performance.now(),
): number => perfNow + getRealClockOffsetMs(anchor, perfNow);

// 合并校时样本区间（毫秒接口分辨率 1ms，HTTP Date 回退 1000ms）；小偏差平滑吸收，避免倒计时跳秒或回退
const applyServerTimeSample = (
  previous: InternetClockAnchor | null,
  sample: ServerTimeSample,
): InternetClockAnchor => {
  const sampleLow = sample.serverTimeMs - sample.responseReceivedAt;
  const sampleHigh = sample.serverTimeMs + sample.resolutionMs - sample.requestStartedAt;
  const sampleMid = (sampleLow + sampleHigh) / 2;

  if (!previous) {
    return {
      baseOffsetMs: sampleMid,
      slewStartPerfMs: sample.responseReceivedAt,
      slewDurationMs: 0,
      slewDeltaMs: 0,
      boundLowMs: sampleLow,
      boundHighMs: sampleHigh,
      lastBoundPerfMs: sample.responseReceivedAt,
    };
  }

  const rtt = sample.responseReceivedAt - sample.requestStartedAt;
  if (rtt > MAX_SILENT_SYNC_RTT_MS) {
    return previous;
  }

  const elapsedSinceBound = Math.max(0, sample.responseReceivedAt - previous.lastBoundPerfMs);
  const driftMarginMs = elapsedSinceBound * (CLOCK_DRIFT_TOLERANCE_PPM / 1_000_000);
  const intersectedLow = Math.max(previous.boundLowMs - driftMarginMs, sampleLow);
  const intersectedHigh = Math.min(previous.boundHighMs + driftMarginMs, sampleHigh);
  const hasIntersection = intersectedLow <= intersectedHigh;

  const boundLowMs = hasIntersection ? intersectedLow : sampleLow;
  const boundHighMs = hasIntersection ? intersectedHigh : sampleHigh;
  const targetOffsetMs = (boundLowMs + boundHighMs) / 2;
  const currentOffsetMs = getRealClockOffsetMs(previous, sample.responseReceivedAt);
  const deltaMs = targetOffsetMs - currentOffsetMs;
  const deadbandMs =
    sample.resolutionMs <= 10 ? HIGH_RES_SLEW_DEADBAND_MS : FALLBACK_SLEW_DEADBAND_MS;

  if (Math.abs(deltaMs) < deadbandMs) {
    return {
      baseOffsetMs: currentOffsetMs,
      slewStartPerfMs: sample.responseReceivedAt,
      slewDurationMs: 0,
      slewDeltaMs: 0,
      boundLowMs,
      boundHighMs,
      lastBoundPerfMs: sample.responseReceivedAt,
    };
  }

  if (Math.abs(deltaMs) <= MAX_SMOOTH_SLEW_DELTA_MS) {
    const baseSlewDurationMs = Math.max(
      1500,
      Math.round(Math.abs(deltaMs) / MAX_SMOOTH_SLEW_RATE),
    );
    // 确保在进入最后 10 秒前完成偏差吸收
    const targetNowMs = sample.responseReceivedAt + targetOffsetMs;
    const budgetBeforeFinalTenMs = TARGET_2027_MS - 11_000 - targetNowMs;
    let slewDurationMs = baseSlewDurationMs;

    if (budgetBeforeFinalTenMs < baseSlewDurationMs) {
      const minUrgentDurationMs = Math.ceil(Math.abs(deltaMs) / MAX_URGENT_SLEW_RATE);
      if (budgetBeforeFinalTenMs >= minUrgentDurationMs) {
        slewDurationMs = Math.max(500, Math.floor(budgetBeforeFinalTenMs));
      } else {
        slewDurationMs = 0;
      }
    }

    if (slewDurationMs > 0) {
      return {
        baseOffsetMs: currentOffsetMs,
        slewStartPerfMs: sample.responseReceivedAt,
        slewDurationMs,
        slewDeltaMs: deltaMs,
        boundLowMs,
        boundHighMs,
        lastBoundPerfMs: sample.responseReceivedAt,
      };
    }
  }

  return {
    baseOffsetMs: targetOffsetMs,
    slewStartPerfMs: sample.responseReceivedAt,
    slewDurationMs: 0,
    slewDeltaMs: 0,
    boundLowMs,
    boundHighMs,
    lastBoundPerfMs: sample.responseReceivedAt,
  };
};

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

export const NewYearCountdownTool: React.FC = () => {
  const fireworksRef = useRef<FireworksCanvasHandle | null>(null);
  const internetClockRef = useRef<InternetClockAnchor | null>(null);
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
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [fireworkShowMode, setFireworkShowMode] = useState<FireworkShowMode>('none');
  const [fireworksPaused, setFireworksPaused] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [chromeRevealed, setChromeRevealed] = useState(false);
  const [clockUnavailable, setClockUnavailable] = useState(false);
  const debugMode = searchParams.get('debug') === '1';
  const debugModeRef = useRef(debugMode);
  debugModeRef.current = debugMode;

  // 优先用同源毫秒接口校时（失败时回退 HTTP Date）：
  // 常规模式在倒计时最后 1 小时内每 X1 秒静默校时（超过 1 小时仅初始校时与切回前台低频防休眠补校），
  // debug=1 模式下随时可按每 X1 秒自动校时及手动触发；21 秒最后校时一次，此后锁定不再校时
  useEffect(() => {
    let disposed = false;
    let syncing = false;
    let syncLocked = false;
    let lastSyncedRemainingSec: number | null = null;
    let lastSyncAt = 0;
    let lastInitialAttemptAt = 0;
    let activeAbortController: AbortController | null = null;
    let tickTimerId: number | null = null;

    const updateClock = () => {
      const anchor = internetClockRef.current;
      if (!anchor) return;

      const internetNow =
        getRealInternetNowMs(anchor) + (previewOffsetRef.current ?? 0);
      const currentSecond = Math.floor(internetNow / 1000);
      setNowMs((previous) =>
        previous !== null && Math.floor(previous / 1000) === currentSecond
          ? previous
          : internetNow,
      );
    };

    const fetchServerTime = async (signal: AbortSignal): Promise<ServerTimeSample> => {
      // 优先请求同源毫秒时间接口 /api/time
      const timeApiUrl = resolveAsset('api/time');
      if (!signal.aborted) {
        const requestStartedAt = performance.now();
        try {
          const response = await fetch(timeApiUrl, {
            method: 'GET',
            cache: 'no-store',
            headers: { Accept: 'application/json' },
            signal,
          });
          const responseReceivedAt = performance.now();
          if (response.ok) {
            const headerRaw = response.headers.get('X-Server-Time-Ms');
            const headerMs = headerRaw ? Number(headerRaw) : Number.NaN;
            if (Number.isFinite(headerMs) && headerMs >= MIN_VALID_EPOCH_MS) {
              void response.body?.cancel();
              return {
                serverTimeMs: headerMs,
                resolutionMs: 1,
                requestStartedAt,
                responseReceivedAt,
              };
            }

            const contentType = response.headers.get('Content-Type') ?? '';
            if (contentType.includes('application/json')) {
              const payload = (await response.json()) as { now?: unknown };
              const bodyMs = typeof payload?.now === 'number' ? payload.now : Number.NaN;
              if (Number.isFinite(bodyMs) && bodyMs >= MIN_VALID_EPOCH_MS) {
                return {
                  serverTimeMs: bodyMs,
                  resolutionMs: 1,
                  requestStartedAt,
                  responseReceivedAt,
                };
              }
            }
          }
        } catch {
          if (signal.aborted) {
            throw new DOMException('校时请求已超时或取消', 'AbortError');
          }
          // 接口不可用时回退至同源静态资源 HTTP Date 头
        }
      }

      const candidates = [resolveAsset('favicon.png'), resolveAsset('404.html')];
      for (const clockUrl of candidates) {
        for (const method of ['HEAD', 'GET'] as const) {
          if (signal.aborted) {
            throw new DOMException('校时请求已取消', 'AbortError');
          }
          const requestStartedAt = performance.now();
          try {
            const response = await fetch(clockUrl, {
              method,
              cache: 'no-store',
              signal,
            });
            const responseReceivedAt = performance.now();
            const dateHeader = response.headers.get('Date');
            const serverDateMs = dateHeader ? Date.parse(dateHeader) : Number.NaN;
            if (Number.isFinite(serverDateMs)) {
              return {
                serverTimeMs: serverDateMs,
                resolutionMs: 1000,
                requestStartedAt,
                responseReceivedAt,
              };
            }
          } catch {
            if (signal.aborted) {
              throw new DOMException('校时请求已超时或取消', 'AbortError');
            }
            // 继续尝试 GET 或下一个候选资源
          }
        }
      }
      throw new Error('网络时间响应无效');
    };

    const scheduleNextTick = () => {
      if (disposed) return;
      if (tickTimerId !== null) {
        window.clearTimeout(tickTimerId);
        tickTimerId = null;
      }

      const anchor = internetClockRef.current;
      let delayMs = 500;
      if (anchor) {
        const internetNow = getRealInternetNowMs(anchor) + (previewOffsetRef.current ?? 0);
        const msIntoSecond = ((internetNow % 1000) + 1000) % 1000;
        const msToNextSecond = 1000 - msIntoSecond;
        const isSlewing = anchor.slewDurationMs > 0 && anchor.slewDeltaMs !== 0;
        const realDelayMs = isSlewing ? Math.floor(msToNextSecond / 1.45) : msToNextSecond;
        delayMs = Math.max(16, Math.min(250, realDelayMs + 4));
      }

      tickTimerId = window.setTimeout(runTick, delayMs);
    };

    const syncInternetClock = async (mode: 'initial' | 'silent', isFinalSync = false) => {
      if (syncing || disposed) return;
      if (mode === 'silent' && syncLocked && !isFinalSync) return;

      syncing = true;
      if (mode === 'initial') {
        lastInitialAttemptAt = performance.now();
      }

      const controller = new AbortController();
      activeAbortController = controller;
      const timeoutId = window.setTimeout(() => controller.abort(), SYNC_REQUEST_TIMEOUT_MS);

      try {
        const sample = await fetchServerTime(controller.signal);
        if (disposed) return;

        // 飞行期间若已进入 21 秒后的锁定阶段，丢弃非最终校时的滞后结果
        if (mode === 'silent' && syncLocked && !isFinalSync) return;
        if (mode === 'silent' && previewOffsetRef.current !== null) return;

        const nextAnchor = applyServerTimeSample(internetClockRef.current, sample);
        internetClockRef.current = nextAnchor;
        lastSyncAt = sample.responseReceivedAt;

        const realNow = getRealInternetNowMs(nextAnchor, sample.responseReceivedAt);
        const realDiffMs = TARGET_2027_MS - realNow;
        const realRemainingSec = realDiffMs <= 0 ? 0 : Math.ceil(realDiffMs / 1000);

        if (mode === 'initial') {
          if (realRemainingSec <= FINAL_SYNC_REMAINING_SEC) {
            syncLocked = true;
            lastSyncedRemainingSec = realRemainingSec;
          } else if (realRemainingSec % SILENT_SYNC_MODULO_SEC === SILENT_SYNC_REMAINDER_SEC) {
            lastSyncedRemainingSec = realRemainingSec;
          }
          setClockUnavailable(false);
        } else if (isFinalSync || realRemainingSec < FINAL_SYNC_REMAINING_SEC) {
          syncLocked = true;
        }

        updateClock();
        scheduleNextTick();
      } catch {
        if (disposed) return;
        if (mode === 'initial' && !internetClockRef.current) {
          setClockUnavailable(true);
        }
      } finally {
        window.clearTimeout(timeoutId);
        if (activeAbortController === controller) {
          activeAbortController = null;
        }
        syncing = false;
      }
    };

    function runTick() {
      if (disposed) return;
      updateClock();

      const anchor = internetClockRef.current;
      if (!anchor) {
        if (!syncing && performance.now() - lastInitialAttemptAt >= INITIAL_SYNC_RETRY_MS) {
          void syncInternetClock('initial');
        }
        scheduleNextTick();
        return;
      }

      if (!syncLocked && !syncing && previewOffsetRef.current === null) {
        const realNow = getRealInternetNowMs(anchor);
        const realDiffMs = TARGET_2027_MS - realNow;
        const realRemainingSec = realDiffMs <= 0 ? 0 : Math.ceil(realDiffMs / 1000);

        if (realRemainingSec < FINAL_SYNC_REMAINING_SEC) {
          syncLocked = true;
        } else if (
          (debugModeRef.current || realRemainingSec <= PRECISION_SYNC_WINDOW_SEC) &&
          realRemainingSec % SILENT_SYNC_MODULO_SEC === SILENT_SYNC_REMAINDER_SEC &&
          lastSyncedRemainingSec !== realRemainingSec
        ) {
          lastSyncedRemainingSec = realRemainingSec;
          const isFinalSync = realRemainingSec === FINAL_SYNC_REMAINING_SEC;
          if (isFinalSync) {
            syncLocked = true;
          }
          void syncInternetClock('silent', isFinalSync);
        }
      }

      scheduleNextTick();
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      runTick();

      const anchor = internetClockRef.current;
      if (!anchor) {
        if (!syncing) {
          void syncInternetClock('initial');
        }
        return;
      }

      if (syncLocked || syncing || previewOffsetRef.current !== null) return;

      const realNow = getRealInternetNowMs(anchor);
      const realDiffMs = TARGET_2027_MS - realNow;
      const realRemainingSec = realDiffMs <= 0 ? 0 : Math.ceil(realDiffMs / 1000);

      if (realRemainingSec < FINAL_SYNC_REMAINING_SEC) {
        syncLocked = true;
        return;
      }

      if (
        !debugModeRef.current &&
        realRemainingSec > PRECISION_SYNC_WINDOW_SEC &&
        performance.now() - lastSyncAt >= RESUME_SYNC_MIN_INTERVAL_MS
      ) {
        void syncInternetClock('silent');
      }
    };

    const handleOnline = () => {
      if (!internetClockRef.current && !syncing) {
        void syncInternetClock('initial');
      }
    };

    manualSyncRef.current = () => {
      if (disposed || syncing) return;
      const anchor = internetClockRef.current;
      if (!anchor) {
        void syncInternetClock('initial');
        return;
      }
      if (syncLocked || previewOffsetRef.current !== null) return;

      const realNow = getRealInternetNowMs(anchor);
      const realDiffMs = TARGET_2027_MS - realNow;
      const realRemainingSec = realDiffMs <= 0 ? 0 : Math.ceil(realDiffMs / 1000);
      if (realRemainingSec < FINAL_SYNC_REMAINING_SEC) {
        syncLocked = true;
        return;
      }
      const isFinalSync = realRemainingSec === FINAL_SYNC_REMAINING_SEC;
      if (isFinalSync) {
        syncLocked = true;
      }
      void syncInternetClock('silent', isFinalSync);
    };

    rescheduleTickRef.current = scheduleNextTick;
    void syncInternetClock('initial');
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
    const fadeDurationMs = Math.max(0, Math.min(5000, Math.round(diffMsRef.current - 5000)));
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
    const anchor = internetClockRef.current;
    if (!anchor) return;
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
    const realInternetNow = getRealInternetNowMs(anchor);
    const offset = TARGET_2027_MS - PREVIEW_LEAD_MS - realInternetNow;
    previewOffsetRef.current = offset;
    setFireworksPaused(false);
    setPreviewOffsetMs(offset);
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
    setFireworksPaused(false);
    if (shouldRestoreVol) {
      restoreVolume();
    }
    const anchor = internetClockRef.current;
    if (anchor) {
      const realNow = getRealInternetNowMs(anchor);
      const realDiffMs = TARGET_2027_MS - realNow;
      enteredAfterNewYearRef.current = realDiffMs <= 0 && -realDiffMs >= LATE_JOIN_WINDOW_MS;
      setNowMs(realNow);
      rescheduleTickRef.current?.();
    }
  }, [restoreVolume]);

  const getElapsedSec = useCallback((): number | null => {
    const anchor = internetClockRef.current;
    if (!anchor) return null;
    const internetNow = getRealInternetNowMs(anchor) + (previewOffsetRef.current ?? 0);
    return (internetNow - TARGET_2027_MS) / 1000;
  }, []);

  const handleStartReplayShow = useCallback(() => {
    fireworksRef.current?.unlockAudio(false);
    setFireworksPaused(false);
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
    if (alreadyFinished) {
      setChromeRevealed(true);
      return;
    }
    chromeRevealTimerRef.current = window.setTimeout(() => {
      chromeRevealTimerRef.current = null;
      setChromeRevealed(true);
    }, 3000);
  }, []);

  const handleLaunchSalvo = useCallback(() => {
    setFireworksPaused(false);
    fireworksRef.current?.unlockAudio(false);
    fireworksRef.current?.launchSalvo();
  }, []);

  const handleLaunchPhoebe = useCallback(() => {
    setFireworksPaused(false);
    fireworksRef.current?.unlockAudio(false);
    fireworksRef.current?.launchPhoebe();
  }, []);

  const handlePlayFireworkMessages = useCallback(() => {
    setFireworksPaused(false);
    fireworksRef.current?.unlockAudio(false);
    fireworksRef.current?.playMessages();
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

  return (
    <>
      <FireworksCanvas
        ref={fireworksRef}
        active={isFireworkShow}
        paused={fireworksPaused}
        soundEnabled={soundEnabled}
        clickToLaunch={isFireworkShow}
        enableMessages={isLiveShow}
        getElapsedSec={getElapsedSec}
        onMessagesFinished={handleMessagesFinished}
      />

      <section
        aria-label="2027 新年倒计时"
        className="relative z-10 flex flex-1 flex-col items-center justify-center py-6 text-center"
      >
        <div
          data-celebrating={isFireworkShow ? 'true' : 'false'}
          className="ny-stage-shell flex w-full flex-col items-center"
        >
          {/* 主标题（保持大字号渲染，跨年时纯 GPU 缩小，避免逐帧重排与发糊） */}
          <div className="ny-header-scale">
            <p className="script text-2xl text-[var(--color-rose)] sm:text-3xl">
              {isNewYear ? 'Welcome to 2027' : 'Counting down to 2027'}
            </p>
            <h1
              className={`font-handwriting-cn page-title mt-2 text-4xl font-normal tracking-[0.04em] sm:text-5xl md:text-6xl ${
                isNewYear
                  ? 'bg-gradient-to-r from-[#fff6fa] via-[#f7c8db] to-[#f5d39b] bg-clip-text text-transparent'
                  : 'text-[var(--color-ink)]'
              }`}
            >
              {isNewYear ? '2027年已过去' : '距离 2027 年还有'}
            </h1>
          </div>

          {/* 全屏无边框通透悬浮滚轮计时（时 : 分 : 秒） */}
          <div
            aria-live="off"
            className="ny-clock-scale ny-clock-glow mt-7 flex items-center justify-center gap-2 sm:mt-10 sm:gap-4 md:gap-6"
          >
            <RollingSegment
              value={displayHours}
              ariaUnit="小时"
              direction={isNewYear ? 'up' : 'down'}
              sizeClass={clockSizeClass}
              digitColorClass={digitColorClass}
            />
            <ColonSeparator sizeClass={colonSizeClass} />
            <RollingSegment
              value={displayMinutes}
              ariaUnit="分钟"
              direction={isNewYear ? 'up' : 'down'}
              sizeClass={clockSizeClass}
              digitColorClass={digitColorClass}
            />
            <ColonSeparator sizeClass={colonSizeClass} />
            <RollingSegment
              value={displaySeconds}
              ariaUnit="秒"
              direction={isNewYear ? 'up' : 'down'}
              sizeClass={clockSizeClass}
              digitColorClass={digitColorClass}
            />
          </div>

          <div className="ny-footer-lift flex flex-col items-center">
            {!clockReady && (
              <p role="status" className="font-body mt-4 text-xs text-[var(--color-ink-mute)]">
                {clockUnavailable ? '暂时无法校准网络时间，请检查网络连接' : '正在校准网络时间…'}
              </p>
            )}

            {isFireworkShow && (
              <div className="mt-4 flex flex-col items-center gap-3 sm:mt-5">
                <p className="font-body text-xs tracking-wide text-[#f5eaf2]/70">
                  点击夜空任意处即可点亮专属烟花
                </p>
                {fireworkShowMode === 'replay' && (
                  <button
                    type="button"
                    onClick={handleExitReplayShow}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/18 bg-white/[0.08] px-4 py-1.5 text-xs font-medium text-[var(--color-ink-soft)] backdrop-blur-md transition-all hover:border-white/30 hover:text-[var(--color-ink)] active:scale-95"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>返回正计时</span>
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
                  <span>重温烟花秀</span>
                </button>
              </div>
            )}

            {debugMode && (
              <div
                className={`flex flex-wrap items-center justify-center gap-2 ${
                  isFireworkShow ? 'mt-4 sm:mt-5' : 'mt-8 gap-2.5 sm:mt-10'
                }`}
              >
          {isFireworkShow ? (
            <>
              <button
                type="button"
                onClick={handleLaunchSalvo}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#f5d39b]/45 bg-gradient-to-r from-[var(--color-rose)]/28 to-[var(--color-violet)]/28 px-4 py-2 text-xs font-medium text-[#fff4fa] shadow-[0_0_24px_-8px_rgba(239,177,201,0.55)] transition-all hover:scale-[1.03] hover:border-[#f5d39b]/70 active:scale-95"
              >
                <Sparkles className="h-3.5 w-3.5 text-[var(--color-gold)]" />
                <span>齐射烟花</span>
              </button>

              <button
                type="button"
                onClick={handleLaunchPhoebe}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#c89eff]/45 bg-[#8e5ce8]/16 px-3.5 py-2 text-xs font-medium text-[#f4ebff] backdrop-blur-md transition-all hover:scale-[1.03] hover:border-[#c89eff]/75 hover:bg-[#8e5ce8]/25 active:scale-95"
              >
                <Sparkles className="h-3.5 w-3.5 text-[#d4b2ff]" />
                <span>发射菲比</span>
              </button>

              <button
                type="button"
                onClick={handlePlayFireworkMessages}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#ff6b86]/40 bg-[#ff3b5c]/14 px-3.5 py-2 text-xs font-medium text-[#ffe6ec] backdrop-blur-md transition-all hover:scale-[1.03] hover:border-[#ff6b86]/70 hover:bg-[#ff3b5c]/22 active:scale-95"
              >
                <Heart className="h-3.5 w-3.5 text-[#ff5270]" />
                <span>重播文字烟花</span>
              </button>

              <button
                type="button"
                onClick={() => setFireworksPaused((p) => !p)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3.5 py-2 text-xs font-medium text-[var(--color-ink-soft)] backdrop-blur-md transition-all hover:border-white/28 hover:text-[var(--color-ink)] active:scale-95"
              >
                {fireworksPaused ? (
                  <>
                    <Play className="h-3.5 w-3.5" />
                    <span>继续自动燃放</span>
                  </>
                ) : (
                  <>
                    <Pause className="h-3.5 w-3.5" />
                    <span>暂停自动燃放</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleToggleSound}
                aria-pressed={soundEnabled}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-medium backdrop-blur-md transition-all active:scale-95 ${
                  soundEnabled
                    ? 'border-[var(--color-rose)]/50 bg-[var(--color-rose)]/18 text-[#ffe6f0]'
                    : 'border-white/15 bg-white/[0.06] text-[var(--color-ink-soft)] hover:border-white/28 hover:text-[var(--color-ink)]'
                }`}
              >
                {soundEnabled ? (
                  <Volume2 className="h-3.5 w-3.5" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5" />
                )}
                <span>烟花音效 {soundEnabled ? '开' : '关'}</span>
              </button>

              {isPreviewMode && (
                <>
                  <button
                    type="button"
                    onClick={startPreviewCountdown}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3.5 py-2 text-xs font-medium text-[var(--color-ink-soft)] backdrop-blur-md transition-all hover:border-white/28 hover:text-[var(--color-ink)] active:scale-95"
                  >
                    <Wand2 className="h-3.5 w-3.5" />
                    <span>再看 15 秒跨年</span>
                  </button>
                  <button
                    type="button"
                    onClick={restoreRealTime}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/20 bg-white/[0.1] px-3.5 py-2 text-xs font-medium text-[var(--color-ink)] backdrop-blur-md transition-all hover:border-[var(--color-rose)]/50 active:scale-95"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>恢复真实倒计时</span>
                  </button>
                </>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={startPreviewCountdown}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--color-rose)]/38 bg-gradient-to-r from-[var(--color-rose)]/18 to-[var(--color-violet)]/18 px-4 py-2 text-xs font-medium text-[#ffe9f2] backdrop-blur-md transition-all hover:border-[var(--color-rose)]/62 hover:from-[var(--color-rose)]/26 hover:to-[var(--color-violet)]/26 active:scale-95"
              >
                <Wand2 className="h-3.5 w-3.5" />
                <span>预演跨年时刻（15秒倒数）</span>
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
                <span>到点烟花音效 {soundEnabled ? '开' : '关'}</span>
              </button>

              {!isPreviewMode &&
                (!clockReady || (!isNewYear && remainingTotalSec > FINAL_SYNC_REMAINING_SEC)) && (
                  <button
                    type="button"
                    onClick={handleManualSync}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/14 bg-white/[0.06] px-3.5 py-2 text-xs font-medium text-[var(--color-ink-soft)] backdrop-blur-md transition-all hover:border-white/26 hover:text-[var(--color-ink)] active:scale-95"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>立即校时</span>
                  </button>
                )}

              {isPreviewMode && (
                <button
                  type="button"
                  onClick={restoreRealTime}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/18 bg-white/[0.09] px-3.5 py-2 text-xs font-medium text-[var(--color-ink)] backdrop-blur-md transition-all hover:border-[var(--color-rose)]/50 active:scale-95"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>恢复真实时间</span>
                </button>
              )}
            </>
            )}
            </div>
            )}
          </div>
        </div>
      </section>
    </>
  );
};
