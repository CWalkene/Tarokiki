import { useEffect, useRef, useState } from 'react';
import { resolveAsset } from '../utils/assets';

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

function parsePresenceOverride(): number | null {
  if (typeof window === 'undefined') return null;
  const raw = new URLSearchParams(window.location.search).get('presence');
  if (!raw) return null;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return null;
  return Math.min(parsed, 999_999);
}

export function useNewYearPresence(options: { paused?: boolean } = {}): number | null {
  const { paused = false } = options;
  const presenceOverride = parsePresenceOverride();
  const [count, setCount] = useState<number | null>(presenceOverride);
  const pausedRef = useRef(paused);
  const clientIdRef = useRef<string | null>(null);
  const lastSentAtRef = useRef<number>(0);

  pausedRef.current = paused;

  useEffect(() => {
    if (presenceOverride !== null) {
      setCount(presenceOverride);
      return;
    }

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
          setCount(Math.max(1, Math.floor(data.count)));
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

  return count;
}
