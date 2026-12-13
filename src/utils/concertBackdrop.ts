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
