import { useSyncExternalStore } from 'react';

export interface SiteTelemetrySnapshot {
  trackSwitches: number;
  tracksPlayed: number;
  phoebeThrows: number;
  phoebeTaps: number;
  phoebeMaxCombo: number;
  receiptsPrinted: number;
  sessionStartAt: number;
}

const STORAGE_KEY = 'tarokiki_site_telemetry_v1';
const sessionStartAt = Date.now();
type SiteCounters = Omit<SiteTelemetrySnapshot, 'sessionStartAt'>;
const emptyCounters: SiteCounters = {
  trackSwitches: 0,
  tracksPlayed: 0,
  phoebeThrows: 0,
  phoebeTaps: 0,
  phoebeMaxCombo: 0,
  receiptsPrinted: 0,
};

let canPersist = typeof window !== 'undefined';

function readStoredCounters(): SiteCounters | null {
  if (!canPersist) return null;
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    canPersist = false;
    return null;
  }
  if (!raw) return emptyCounters;

  try {
    const parsed = JSON.parse(raw) as Partial<SiteCounters>;
    return {
      trackSwitches: Number.isFinite(parsed.trackSwitches) ? Math.max(0, Number(parsed.trackSwitches)) : 0,
      tracksPlayed: Number.isFinite(parsed.tracksPlayed) ? Math.max(0, Number(parsed.tracksPlayed)) : 0,
      phoebeThrows: Number.isFinite(parsed.phoebeThrows) ? Math.max(0, Number(parsed.phoebeThrows)) : 0,
      phoebeTaps: Number.isFinite(parsed.phoebeTaps) ? Math.max(0, Number(parsed.phoebeTaps)) : 0,
      phoebeMaxCombo: Number.isFinite(parsed.phoebeMaxCombo) ? Math.max(0, Number(parsed.phoebeMaxCombo)) : 0,
      receiptsPrinted: Number.isFinite(parsed.receiptsPrinted) ? Math.max(0, Number(parsed.receiptsPrinted)) : 0,
    };
  } catch {
    return emptyCounters;
  }
}

let counters = readStoredCounters() ?? emptyCounters;
let snapshot: SiteTelemetrySnapshot = { ...counters, sessionStartAt };
const listeners = new Set<() => void>();

function notify(next: SiteCounters): void {
  counters = next;
  snapshot = { ...counters, sessionStartAt };
  listeners.forEach((listener) => listener());
}

function updateCounters(update: (current: SiteCounters) => SiteCounters): void {
  const commit = () => {
    const next = update(readStoredCounters() ?? counters);
    if (canPersist) {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        canPersist = false;
      }
    }
    notify(next);
  };

  // 锁住同源标签页的整次读改写，避免两个页面从同一份计数开始累加。
  if (canPersist && typeof navigator !== 'undefined' && navigator.locks) {
    let started = false;
    void navigator.locks
      .request(STORAGE_KEY, () => {
        started = true;
        commit();
      })
      .catch(() => {
        if (!started) commit();
      });
  } else {
    commit();
  }
}

function syncCounters(event: StorageEvent): void {
  if (event.key !== STORAGE_KEY && event.key !== null) return;
  const stored = readStoredCounters();
  if (stored) notify(stored);
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', syncCounters);
}

export function recordTrackSwitch(): void {
  updateCounters((current) => ({ ...current, trackSwitches: current.trackSwitches + 1 }));
}

export function recordTrackPlay(): void {
  updateCounters((current) => ({ ...current, tracksPlayed: current.tracksPlayed + 1 }));
}

export function recordPhoebeTap(combo: number): void {
  updateCounters((current) => ({
    ...current,
    phoebeTaps: current.phoebeTaps + 1,
    phoebeMaxCombo: Math.max(current.phoebeMaxCombo, combo),
  }));
}

export function recordPhoebeThrow(): void {
  updateCounters((current) => ({ ...current, phoebeThrows: current.phoebeThrows + 1 }));
}

export function recordReceiptPrinted(): void {
  updateCounters((current) => ({ ...current, receiptsPrinted: current.receiptsPrinted + 1 }));
}

export function getSiteTelemetrySnapshot(): SiteTelemetrySnapshot {
  return snapshot;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSiteTelemetry(): SiteTelemetrySnapshot {
  return useSyncExternalStore(subscribe, getSiteTelemetrySnapshot, getSiteTelemetrySnapshot);
}
