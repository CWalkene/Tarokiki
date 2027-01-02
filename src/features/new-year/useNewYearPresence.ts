import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { resolveAsset } from '../../lib/assets';

const STORAGE_KEY = 'tarokiki-ny-presence-id-v1';
const HEARTBEAT_BASE_MS = 30_000;
const HEARTBEAT_JITTER_MS = 10_000;
const RESUME_MIN_GAP_MS = 15_000;
const RETRY_AFTER_FAILURE_MS = 60_000;
const REQUEST_TIMEOUT_MS = 5_000;

interface PresenceResponse {
  count?: number | null;
  ready?: boolean;
}

function createClientId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const randomPart = Math.random().toString(36).slice(2, 12);
  return `ny_${Date.now().toString(36)}_${randomPart}`;
}

function getOrCreateClientId(): string {
  try {
    const existing = window.sessionStorage.getItem(STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
      return existing;
    }
    const created = createClientId();
    window.sessionStorage.setItem(STORAGE_KEY, created);
    return created;
  } catch {
    return createClientId();
  }
}

function parsePresenceOverride(search: string): number | null {
  const raw = new URLSearchParams(search).get('presence');
  if (!raw) return null;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return null;
  return Math.min(parsed, 999_999);
}

export interface UseNewYearPresenceOptions {
  paused?: boolean;
  simulateDrift?: boolean;
  previewBaseCount?: number | null;
}

function nextDriftStep(baseCount: number): number {
  // 留一点“停顿帧”，避免每次定时都机械 +N
  if (Math.random() < 0.25) return 0;
  if (baseCount <= 30) {
    return 1;
  }
  const maxStep = Math.max(2, Math.min(18, Math.round(baseCount * 0.002)));
  const minStep = maxStep >= 4 ? Math.max(1, Math.floor(maxStep * 0.35)) : 1;
  return minStep + Math.floor(Math.random() * (maxStep - minStep + 1));
}

export function useNewYearPresence(options: UseNewYearPresenceOptions = {}): number | null {
  const { paused = false, simulateDrift = false, previewBaseCount = null } = options;
  const { search } = useLocation();
  const presenceOverride = useMemo(() => parsePresenceOverride(search), [search]);
  const [count, setCount] = useState<number | null>(presenceOverride);
  // 首次拿到可漂移的真实基数（>=2）时唤醒 simulateDrift 副作用，避免开启漂移时首包未归导致永不启动
  const [hasDriftBase, setHasDriftBase] = useState<boolean>(
    presenceOverride !== null && presenceOverride >= 2,
  );
  const pausedRef = useRef(paused);
  const realCountRef = useRef<number | null>(presenceOverride);
  const clientIdRef = useRef<string | null>(null);
  const lastSentAtRef = useRef<number>(0);

  pausedRef.current = paused;

  useEffect(() => {
    if (presenceOverride !== null) {
      realCountRef.current = presenceOverride;
      setCount(presenceOverride);
      setHasDriftBase(presenceOverride >= 2);
      return;
    }

    // 从带 ?presence=... 切回无参数时复位覆盖值与漂移基数标记，重新启动真实心跳
    realCountRef.current = null;
    setCount(null);
    setHasDriftBase(false);

    if (!clientIdRef.current) {
      clientIdRef.current = getOrCreateClientId();
    }

    let disposed = false;
    let inFlight = false;
    let timerId: number | null = null;
    let activeController: AbortController | null = null;

    const clearTimer = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
    };

    const scheduleNext = (delayMs: number) => {
      if (disposed) return;
      clearTimer();
      timerId = window.setTimeout(() => {
        void sendHeartbeat();
      }, delayMs);
    };

    const nextNormalDelay = () => HEARTBEAT_BASE_MS + Math.random() * HEARTBEAT_JITTER_MS;

    const sendHeartbeat = async () => {
      if (disposed || inFlight) return;
      if (document.visibilityState !== 'visible' || pausedRef.current) {
        scheduleNext(nextNormalDelay());
        return;
      }

      inFlight = true;
      lastSentAtRef.current = Date.now();
      const controller = new AbortController();
      activeController = controller;
      const timeoutId = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

      try {
        const res = await fetch(resolveAsset('api/ny-presence'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ clientId: clientIdRef.current }),
          cache: 'no-store',
          signal: controller.signal,
        });

        if (disposed) return;
        if (!res.ok) {
          scheduleNext(RETRY_AFTER_FAILURE_MS);
          return;
        }

        const data = (await res.json()) as PresenceResponse;
        if (disposed) return;

        if (data?.ready && typeof data.count === 'number' && Number.isFinite(data.count)) {
          const nextReal = Math.max(1, Math.floor(data.count));
          realCountRef.current = nextReal;
          setCount(nextReal);
          if (nextReal >= 2) {
            setHasDriftBase(true);
          }
          scheduleNext(nextNormalDelay());
        } else {
          scheduleNext(RETRY_AFTER_FAILURE_MS);
        }
      } catch {
        if (!disposed) {
          scheduleNext(RETRY_AFTER_FAILURE_MS);
        }
      } finally {
        window.clearTimeout(timeoutId);
        if (activeController === controller) {
          activeController = null;
        }
        inFlight = false;
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible' || pausedRef.current || disposed) return;
      const elapsed = Date.now() - lastSentAtRef.current;
      if (elapsed >= RESUME_MIN_GAP_MS) {
        void sendHeartbeat();
      }
    };

    void sendHeartbeat();
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      disposed = true;
      clearTimer();
      activeController?.abort();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [presenceOverride]);

  // 预演模式下同步模拟人数基数，退出预演后还原真实人数
  useEffect(() => {
    if (presenceOverride !== null) return;
    if (previewBaseCount !== null) {
      setCount(previewBaseCount);
    } else {
      setCount(realCountRef.current);
    }
  }, [presenceOverride, previewBaseCount]);

  // 最后 25 秒停止真实心跳后，基于当时的真实人数（或预演基数）缓慢温和地小幅递增，直到文字淡出
  const isPreviewDrift = previewBaseCount !== null;
  const effectiveDriftReady = isPreviewDrift || hasDriftBase;
  useEffect(() => {
    if (!simulateDrift || presenceOverride !== null || !effectiveDriftReady) return;
    const baseCount = isPreviewDrift ? previewBaseCount : realCountRef.current;
    if (baseCount === null || baseCount < 2) return;

    const maxAdded = Math.max(3, Math.round(baseCount * 0.03));
    let added = 0;
    let disposed = false;
    let firstTick = true;
    let timerId: number | null = null;

    const scheduleStep = () => {
      if (disposed || added >= maxAdded) return;
      const delayMs = isPreviewDrift
        ? firstTick
          ? 900 + Math.random() * 400
          : 1400 + Math.random() * 500
        : 3200 + Math.random() * 2600;
      firstTick = false;
      timerId = window.setTimeout(() => {
        if (disposed) return;
        const step = isPreviewDrift ? 6 + Math.floor(Math.random() * 7) : nextDriftStep(baseCount);
        if (step > 0) {
          added = Math.min(maxAdded, added + step);
          setCount(baseCount + added);
        }
        scheduleStep();
      }, delayMs);
    };

    scheduleStep();

    return () => {
      disposed = true;
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
    };
  }, [presenceOverride, previewBaseCount, isPreviewDrift, effectiveDriftReady, simulateDrift]);

  return count;
}
