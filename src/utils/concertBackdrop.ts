import { resolveAsset } from './assets';

export const CONCERT_BACKDROP_ASSET = 'images/concerts/shanghai-backdrop.webp';

type Listener = () => void;

let preloadStarted = false;
let backdropReady = false;
const listeners = new Set<Listener>();

function notifyReady() {
  if (backdropReady) return;
  backdropReady = true;
  listeners.forEach((fn) => fn());
  listeners.clear();
}

export function isConcertBackdropReady(): boolean {
  return backdropReady;
}

export function subscribeConcertBackdropReady(listener: Listener): () => void {
  if (backdropReady) {
    listener();
    return () => {};
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

interface NavigatorConnection {
  saveData?: boolean;
  effectiveType?: string;
}

export function preloadConcertBackdrop(): void {
  if (preloadStarted || typeof window === 'undefined') return;
  preloadStarted = true;
  const img = new Image();
  img.decoding = 'async';
  img.onload = notifyReady;
  img.onerror = notifyReady;
  img.src = resolveAsset(CONCERT_BACKDROP_ASSET);
  if (typeof img.decode === 'function') {
    img.decode().then(notifyReady).catch(() => {});
  }
}

// 进站稳定后利用空闲时间静默预热演出背景图，跳过省流与弱网环境以免抢占首屏带宽
export function scheduleConcertBackdropPreload(delayMs = 1500): () => void {
  if (preloadStarted || backdropReady || typeof window === 'undefined') {
    return () => {};
  }

  const conn = (navigator as Navigator & { connection?: NavigatorConnection }).connection;
  if (conn?.saveData || conn?.effectiveType === '2g' || conn?.effectiveType === 'slow-2g') {
    return () => {};
  }

  let idleId: number | null = null;
  const timerId = window.setTimeout(() => {
    if (preloadStarted || backdropReady) return;
    if (typeof window.requestIdleCallback === 'function') {
      idleId = window.requestIdleCallback(() => preloadConcertBackdrop(), { timeout: 2000 });
    } else {
      preloadConcertBackdrop();
    }
  }, delayMs);

  return () => {
    window.clearTimeout(timerId);
    if (idleId !== null && typeof window.cancelIdleCallback === 'function') {
      window.cancelIdleCallback(idleId);
    }
  };
}
