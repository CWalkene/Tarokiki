import { useEffect, type RefObject } from 'react';
import { getViewportSize, type ViewportSize } from '../../utils/viewport';
import {
  DRAG_SCROLL_PLATFORM_SCAN_MS,
  PEEK_EMERGE_MS,
  PEEK_TILT_LAG_MS,
  clamp,
  getBounds,
  getFootInset,
  getPetSize,
  syncStandingRect,
  type PeekState,
  type PetPhysicsState,
  type StandingSurface,
} from './constants';
import { computePeekDirection, getLayerDocOrigin, readSafeBottomHeight } from './layout';

interface UsePhoebeViewportSyncOptions {
  layerRef: RefObject<HTMLDivElement | null>;
  safeAreaProbeRef: RefObject<HTMLDivElement | null>;
  scrollRafRef: RefObject<number | null>;
  lastScrollAtRef: RefObject<number>;
  menuOpenRef: RefObject<boolean>;
  docAnchoredRef: RefObject<boolean>;
  docAnchorPosRef: RefObject<{ x: number; y: number } | null>;
  ignorePlatformsUntilFloorRef: RefObject<boolean>;
  peekRef: RefObject<PeekState>;
  physRef: RefObject<PetPhysicsState>;
  standingRef: RefObject<StandingSurface | null>;
  setSize: (next: number) => void;
  setStandingSurface: (surface: StandingSurface | null) => void;
  refreshPlatforms: (force?: boolean, minIntervalMs?: number) => void;
  applyDomTransforms: (vp?: ViewportSize) => void;
  syncPeekToAvatar: (
    posProgress: number,
    tiltProgress: number,
    hoverBoost: number,
    nudge?: number,
  ) => boolean;
  wakeLoop: () => void;
  stopLoop: () => void;
}

export function usePhoebeViewportSync({
  layerRef,
  safeAreaProbeRef,
  scrollRafRef,
  lastScrollAtRef,
  menuOpenRef,
  docAnchoredRef,
  docAnchorPosRef,
  ignorePlatformsUntilFloorRef,
  peekRef,
  physRef,
  standingRef,
  setSize,
  setStandingSurface,
  refreshPlatforms,
  applyDomTransforms,
  syncPeekToAvatar,
  wakeLoop,
  stopLoop,
}: UsePhoebeViewportSyncOptions): void {
  useEffect(() => {
    const syncStandingOnScroll = () => {
      if (peekRef.current.phase !== 'active') return;

      const p = physRef.current;
      if (p.dragging) return;

      const standing = standingRef.current;
      if (!standing) return;

      const vp = getViewportSize();
      const bounds = getBounds(vp.vw, vp.vh, p.size, p.safeBottom);
      const footInset = getFootInset(p.size);
      const valid = syncStandingRect(standing);
      const standY = standing.top - (p.size - footInset);

      if (!valid || standY < bounds.minY) {
        setStandingSurface(null);
        ignorePlatformsUntilFloorRef.current = true;
        p.y = Math.max(bounds.minY, standY);
        applyDomTransforms(vp);
        wakeLoop();
      } else if (standY >= bounds.maxY) {
        setStandingSurface(null);
        ignorePlatformsUntilFloorRef.current = false;
        p.y = bounds.maxY;
        applyDomTransforms(vp);
      } else {
        p.y = standY;
        if (docAnchoredRef.current) {
          const origin = getLayerDocOrigin(layerRef.current);
          const nextDocX = p.x - origin.left;
          const nextDocY = standY - origin.top;
          const prev = docAnchorPosRef.current;
          if (
            !prev ||
            Math.abs(nextDocX - prev.x) > 0.5 ||
            Math.abs(nextDocY - prev.y) > 0.5 ||
            menuOpenRef.current
          ) {
            applyDomTransforms(vp);
          }
        } else {
          applyDomTransforms(vp);
        }
      }
    };

    const handleScroll = () => {
      if (peekRef.current.phase !== 'active') return;
      lastScrollAtRef.current = performance.now();
      if (scrollRafRef.current !== null) return;
      scrollRafRef.current = window.requestAnimationFrame(() => {
        scrollRafRef.current = null;
        if (peekRef.current.phase !== 'active') return;
        if (physRef.current.dragging) {
          // 拖拽滚动期间放宽扫描间隔，松手瞬间再做一次全量精确刷新
          refreshPlatforms(false, DRAG_SCROLL_PLATFORM_SCAN_MS);
        } else {
          syncStandingOnScroll();
        }
      });
    };

    const resyncPeekLayout = () => {
      if (peekRef.current.phase !== 'peeking') return;
      const peek = peekRef.current;
      const next = getViewportSize();
      const nextSize = getPetSize(next.vw);
      if (peek.avatarEl?.isConnected) {
        peek.dir = computePeekDirection(peek.avatarEl.getBoundingClientRect(), nextSize, next.vw);
      }
      const elapsed = performance.now() - peek.startTime;
      const posProgress = peek.emergeDone ? 1 : clamp(elapsed / PEEK_EMERGE_MS, 0, 1);
      const tiltProgress = peek.emergeDone
        ? 1
        : clamp((elapsed - PEEK_TILT_LAG_MS) / PEEK_EMERGE_MS, 0, 1);
      syncPeekToAvatar(posProgress, tiltProgress, peek.hoverBoost, 0);
    };

    const syncViewport = () => {
      const p = physRef.current;
      const next = getViewportSize();
      const nextSize = getPetSize(next.vw);
      p.size = nextSize;
      p.safeBottom = readSafeBottomHeight(safeAreaProbeRef.current);
      setSize(nextSize);

      const currentPhase = peekRef.current.phase;
      if (currentPhase === 'peeking') {
        resyncPeekLayout();
        return;
      }

      if (currentPhase !== 'active') return;

      const nextBounds = getBounds(next.vw, next.vh, nextSize, p.safeBottom);
      p.x = clamp(p.x, nextBounds.minX, nextBounds.maxX);
      refreshPlatforms(true);

      const standing = standingRef.current;
      if (standing && !p.dragging) {
        const footInset = getFootInset(nextSize);
        if (syncStandingRect(standing)) {
          const standY = standing.top - (nextSize - footInset);
          if (standY >= nextBounds.minY && standY <= nextBounds.maxY) {
            p.y = standY;
            applyDomTransforms(next);
            return;
          }
        }
        setStandingSurface(null);
      }

      if (!p.dragging) {
        if (p.y > nextBounds.maxY) {
          p.y = nextBounds.maxY;
        } else if (p.y < nextBounds.maxY - 1) {
          wakeLoop();
        }
      } else {
        p.y = clamp(p.y, nextBounds.minY, nextBounds.maxY);
      }
      applyDomTransforms(next);
    };

    let layoutObserver: ResizeObserver | null = null;
    const parentEl = layerRef.current?.parentElement;
    if (parentEl && typeof ResizeObserver !== 'undefined') {
      layoutObserver = new ResizeObserver(() => {
        if (peekRef.current.phase === 'peeking') {
          resyncPeekLayout();
        } else if (peekRef.current.phase === 'active' && standingRef.current) {
          syncStandingOnScroll();
        }
      });
      layoutObserver.observe(parentEl);
    }

    let fontsCancelled = false;
    document.fonts?.ready
      .then(() => {
        if (fontsCancelled) return;
        if (peekRef.current.phase === 'peeking') {
          resyncPeekLayout();
        } else if (peekRef.current.phase === 'active' && standingRef.current) {
          syncStandingOnScroll();
        }
      })
      .catch(() => {});

    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', syncViewport);
    window.visualViewport?.addEventListener('resize', syncViewport);
    return () => {
      fontsCancelled = true;
      layoutObserver?.disconnect();
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', syncViewport);
      window.visualViewport?.removeEventListener('resize', syncViewport);
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = null;
      }
      stopLoop();
    };
  }, [
    applyDomTransforms,
    docAnchorPosRef,
    docAnchoredRef,
    ignorePlatformsUntilFloorRef,
    lastScrollAtRef,
    layerRef,
    menuOpenRef,
    peekRef,
    physRef,
    refreshPlatforms,
    safeAreaProbeRef,
    scrollRafRef,
    setSize,
    setStandingSurface,
    standingRef,
    stopLoop,
    syncPeekToAvatar,
    wakeLoop,
  ]);
}
