import { useCallback, useEffect, type RefObject } from 'react';
import type React from 'react';
import { recordPhoebeTap, recordPhoebeThrow } from '../../services/siteTelemetry';
import { getViewportSize, type ViewportSize } from '../../lib/viewport';
import {
  CURSOR_REACT_RADIUS,
  DRAG_THRESHOLD_PX,
  LONG_PRESS_MS,
  MAX_THROW_SPEED,
  TOUCH_DRAG_THRESHOLD_PX,
  clamp,
  getBounds,
  getFootInset,
  syncStandingRect,
  type PeekState,
  type PetPhase,
  type PetPhysicsState,
  type StandingSurface,
} from './constants';
import { releasePointerCaptureSafe, triggerPhoebeHaptic } from './layout';

interface UsePhoebeInteractionsOptions {
  layerRef: RefObject<HTMLDivElement | null>;
  bodyRef: RefObject<HTMLDivElement | null>;
  longPressTimerRef: RefObject<number | null>;
  reducedMotionRef: RefObject<boolean>;
  summonedRef: RefObject<boolean>;
  isDismissingRef: RefObject<boolean>;
  menuOpenRef: RefObject<boolean>;
  docAnchoredRef: RefObject<boolean>;
  ignorePlatformsUntilFloorRef: RefObject<boolean>;
  peekRef: RefObject<PeekState>;
  physRef: RefObject<PetPhysicsState>;
  standingRef: RefObject<StandingSurface | null>;
  setPhase: (phase: PetPhase) => void;
  setIsDragging: (dragging: boolean) => void;
  setStandingSurface: (surface: StandingSurface | null) => void;
  refreshPlatforms: (force?: boolean) => void;
  clearLongPressTimer: () => void;
  clearNudgeTimer: () => void;
  clearPeekLayer: (promoteToViewport?: boolean) => void;
  closeActionMenu: (immediate?: boolean) => void;
  openActionMenu: () => void;
  applyDomTransforms: (vp?: ViewportSize) => void;
  leapOutFromAvatar: () => void;
  speakIntro: () => void;
  speakRandom: (cooldownMs?: number) => void;
  wakeLoop: () => void;
}

export function usePhoebeInteractions({
  layerRef,
  bodyRef,
  longPressTimerRef,
  reducedMotionRef,
  summonedRef,
  isDismissingRef,
  menuOpenRef,
  docAnchoredRef,
  ignorePlatformsUntilFloorRef,
  peekRef,
  physRef,
  standingRef,
  setPhase,
  setIsDragging,
  setStandingSurface,
  refreshPlatforms,
  clearLongPressTimer,
  clearNudgeTimer,
  clearPeekLayer,
  closeActionMenu,
  openActionMenu,
  applyDomTransforms,
  leapOutFromAvatar,
  speakIntro,
  speakRandom,
  wakeLoop,
}: UsePhoebeInteractionsOptions) {
  useEffect(() => {
    const handlePointerMoveGlobal = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || reducedMotionRef.current) return;
      if (peekRef.current.phase !== 'active') return;
      const p = physRef.current;
      if (p.dragging) return;

      const cx = p.x + p.size * 0.5;
      const cy = p.y + p.size * 0.5;
      const dx = e.clientX - cx;
      const dy = e.clientY - cy;
      const dist = Math.hypot(dx, dy);

      let nextTilt = 0;
      if (dist < CURSOR_REACT_RADIUS && dist > 6) {
        const proximity = 1 - dist / CURSOR_REACT_RADIUS;
        nextTilt = clamp((dx / CURSOR_REACT_RADIUS) * 7.5 * proximity, -4.5, 4.5);
      }

      if (Math.abs(nextTilt - p.cursorTilt) > 0.15) {
        p.cursorTilt = nextTilt;
        wakeLoop();
      }
    };

    const handlePointerLeaveWindow = () => {
      const p = physRef.current;
      if (p.cursorTilt !== 0) {
        p.cursorTilt = 0;
        wakeLoop();
      }
    };

    window.addEventListener('pointermove', handlePointerMoveGlobal, { passive: true });
    document.addEventListener('mouseleave', handlePointerLeaveWindow);
    return () => {
      window.removeEventListener('pointermove', handlePointerMoveGlobal);
      document.removeEventListener('mouseleave', handlePointerLeaveWindow);
    };
  }, [peekRef, physRef, reducedMotionRef, wakeLoop]);

  const triggerPokeBounce = useCallback(() => {
    const p = physRef.current;
    const now = performance.now();
    if (now - p.lastTapAt < 650) {
      p.tapCombo = Math.min(5, p.tapCombo + 1);
    } else {
      p.tapCombo = 1;
    }
    p.lastTapAt = now;
    recordPhoebeTap(p.tapCombo);

    setStandingSurface(null);
    ignorePlatformsUntilFloorRef.current = false;
    refreshPlatforms(true);

    const dir = Math.random() > 0.5 ? 1 : -1;
    const squash = 0.065 + p.tapCombo * 0.015;
    p.scaleX = 1 + squash;
    p.scaleY = 1 - squash * 0.76;
    p.scaleXVel = 0;
    p.scaleYVel = 0;
    p.angleVel += dir * (90 + p.tapCombo * 24);
    p.vy = -(285 + p.tapCombo * 38);
    p.vx += dir * (20 + p.tapCombo * 10);
    applyDomTransforms();
    speakRandom(240);
    wakeLoop();
  }, [
    applyDomTransforms,
    ignorePlatformsUntilFloorRef,
    physRef,
    refreshPlatforms,
    setStandingSurface,
    speakRandom,
    wakeLoop,
  ]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (peekRef.current.phase === 'hidden' || isDismissingRef.current) return;

    const p = physRef.current;
    const isPeekingNow = peekRef.current.phase === 'peeking';
    if (!isPeekingNow && standingRef.current && syncStandingRect(standingRef.current)) {
      p.y = standingRef.current.top - (p.size - getFootInset(p.size));
    }
    const layerRect = isPeekingNow ? layerRef.current?.getBoundingClientRect() : null;
    const currentX = isPeekingNow ? (layerRect?.left ?? 0) + p.x : p.x;
    const currentY = isPeekingNow ? (layerRect?.top ?? 0) + p.y : p.y;

    clearLongPressTimer();
    p.pointerDown = true;
    p.dragging = false;
    p.pointerId = e.pointerId;
    p.pointerType = e.pointerType;
    p.startClientX = e.clientX;
    p.startClientY = e.clientY;
    p.grabOffsetX = e.clientX - currentX;
    p.grabOffsetY = e.clientY - currentY;
    p.samples = [{ x: e.clientX, y: e.clientY, t: performance.now() }];

    if (peekRef.current.phase === 'active') {
      if (menuOpenRef.current) {
        closeActionMenu();
      }
      refreshPlatforms(true);
      p.scaleX = 1.035;
      p.scaleY = 0.965;
      wakeLoop();

      if (e.pointerType !== 'mouse') {
        const pointerId = e.pointerId;
        longPressTimerRef.current = window.setTimeout(() => {
          longPressTimerRef.current = null;
          if (
            !p.pointerDown ||
            p.pointerId !== pointerId ||
            p.dragging ||
            peekRef.current.phase !== 'active' ||
            isDismissingRef.current
          ) {
            return;
          }
          releasePointerCaptureSafe(bodyRef.current, pointerId);
          p.pointerDown = false;
          p.pointerId = -1;
          p.samples = [];
          p.scaleX = 0.94;
          p.scaleY = 1.06;
          wakeLoop();
          triggerPhoebeHaptic(12);
          openActionMenu();
        }, LONG_PRESS_MS);
      }
    }

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // 忽略部分移动端手势冲突或不支持指针捕获的设备
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = physRef.current;
    if (!p.pointerDown || e.pointerId !== p.pointerId) return;

    const now = performance.now();
    let pulledFromAvatar = false;
    let exitedDocAnchor = false;
    if (!p.dragging) {
      const moved = Math.hypot(e.clientX - p.startClientX, e.clientY - p.startClientY);
      const dragThreshold =
        p.pointerType === 'mouse' ? DRAG_THRESHOLD_PX : TOUCH_DRAG_THRESHOLD_PX;
      if (moved >= dragThreshold) {
        clearLongPressTimer();
        if (menuOpenRef.current) {
          closeActionMenu();
        }
        pulledFromAvatar = peekRef.current.phase === 'peeking';
        if (pulledFromAvatar) {
          summonedRef.current = true;
          peekRef.current.phase = 'active';
          peekRef.current.hovered = false;
          peekRef.current.hoverBoost = 0;
          peekRef.current.nudgeStartTime = 0;
          clearNudgeTimer();
          clearPeekLayer(true);
          setPhase('active');
          refreshPlatforms(true);
        }
        exitedDocAnchor = docAnchoredRef.current;
        p.dragging = true;
        setStandingSurface(null);
        ignorePlatformsUntilFloorRef.current = false;
        p.vx = 0;
        p.vy = 0;
        setIsDragging(true);
        if (pulledFromAvatar) {
          speakIntro();
        } else {
          speakRandom(900);
        }
      } else {
        return;
      }
    }

    const { vw, vh } = getViewportSize();
    const bounds = getBounds(vw, vh, p.size, p.safeBottom);
    p.x = clamp(e.clientX - p.grabOffsetX, bounds.minX, bounds.maxX);
    p.y = clamp(e.clientY - p.grabOffsetY, bounds.minY, bounds.maxY);
    if (pulledFromAvatar || exitedDocAnchor) {
      applyDomTransforms({ vw, vh });
    }

    p.samples.push({ x: e.clientX, y: e.clientY, t: now });
    while (p.samples.length > 2 && now - p.samples[0].t > 90) {
      p.samples.shift();
    }

    wakeLoop();
  };

  const finishPointerInteraction = (e: React.PointerEvent<HTMLDivElement>) => {
    clearLongPressTimer();
    const p = physRef.current;
    if (!p.pointerDown || e.pointerId !== p.pointerId) return;

    releasePointerCaptureSafe(e.currentTarget, e.pointerId);

    const wasDragging = p.dragging;
    p.pointerDown = false;
    p.dragging = false;
    p.pointerId = -1;
    setIsDragging(false);

    if (!wasDragging) {
      if (e.type === 'pointercancel') {
        p.samples = [];
        return;
      }
      if (peekRef.current.phase === 'peeking') {
        leapOutFromAvatar();
      } else {
        triggerPokeBounce();
      }
      return;
    }

    refreshPlatforms(true);

    const now = performance.now();
    const samples = p.samples;
    let vx = 0;
    let vy = 0;
    if (samples.length >= 2) {
      const last = samples[samples.length - 1];
      if (now - last.t < 85) {
        const first = samples[0];
        const spanSec = Math.max(0.016, (last.t - first.t) / 1000);
        vx = clamp((last.x - first.x) / spanSec, -MAX_THROW_SPEED, MAX_THROW_SPEED);
        vy = clamp((last.y - first.y) / spanSec, -MAX_THROW_SPEED, MAX_THROW_SPEED);
      }
    }

    p.vx = vx;
    p.vy = vy;
    p.samples = [];
    if (Math.hypot(vx, vy) >= 420) {
      recordPhoebeThrow();
    }
    wakeLoop();
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (peekRef.current.phase !== 'active' || isDismissingRef.current || physRef.current.dragging) {
      return;
    }
    openActionMenu();
  };

  return {
    triggerPokeBounce,
    handlePointerDown,
    handlePointerMove,
    finishPointerInteraction,
    handleContextMenu,
  };
}
