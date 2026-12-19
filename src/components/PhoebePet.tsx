import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useLocale } from '../context/LocaleContext';
import { useRadioActions } from '../context/RadioContext';
import { useAnimatedMount, useDismissableLayer } from '../hooks/useOverlay';
import { resolveAsset } from '../utils/assets';
import { useHoliday } from '../utils/holidays';
import { phoebeVoice } from '../utils/phoebeVoice';
import { recordPhoebeTap, recordPhoebeThrow } from '../utils/siteTelemetry';
import { collectTextPlatforms, type TextPlatform } from '../utils/textPlatforms';
import { getViewportSize, type ViewportSize } from '../utils/viewport';
import {
  AVATAR_PEEK_ROUTES,
  CURSOR_REACT_RADIUS,
  DISMISS_ANIM_MS,
  DRAG_SCROLL_PLATFORM_SCAN_MS,
  DRAG_THRESHOLD_PX,
  LONG_PRESS_MS,
  MAX_THROW_SPEED,
  MENU_ABOVE_MIN_Y,
  MENU_EXIT_MS,
  MENU_GAP_PX,
  MENU_HALF_WIDTH_SAFE,
  PEEK_EMERGE_MS,
  PEEK_INIT_DELAY_MS,
  PEEK_NUDGE_DURATION_MS,
  PEEK_NUDGE_INTERVAL_MS,
  PEEK_TILT_LAG_MS,
  PLATFORM_EDGE_TOLERANCE,
  PLATFORM_SCAN_MIN_INTERVAL_MS,
  TOUCH_DRAG_THRESHOLD_PX,
  clamp,
  getBounds,
  getFootInset,
  getPetSize,
  syncStandingRect,
  type MenuPlacement,
  type PeekLayerCache,
  type PeekState,
  type PetPhase,
  type PetPhysicsState,
  type StandingSurface,
} from './phoebe/constants';
import { computeAndApplyPeekLayer } from './phoebe/peekMask';
import { stepActivePetPhysics } from './phoebe/physics';

interface PhoebePetProps {
  ready?: boolean;
}

export const PhoebePet: React.FC<PhoebePetProps> = ({ ready = true }) => {
  const { pathname } = useLocation();
  const { t } = useLocale();
  const { setDucking } = useRadioActions();
  const isChristmas = useHoliday('christmas');
  const [phase, setPhase] = useState<PetPhase>('hidden');
  const [isDragging, setIsDragging] = useState(false);
  const [isDismissing, setIsDismissing] = useState(false);
  const [dismissCount, setDismissCount] = useState(0);
  const [size, setSize] = useState<number>(() => getPetSize(getViewportSize().vw));
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuImmediate, setMenuImmediate] = useState(false);
  const [menuPlacement, setMenuPlacement] = useState<MenuPlacement>('above');

  const speakIntro = useCallback(() => {
    phoebeVoice.playIntro({ onSpeakingChange: setDucking });
  }, [setDucking]);

  const speakRandom = useCallback(
    (cooldownMs?: number) => {
      phoebeVoice.playRandom({
        cooldownMs,
        onSpeakingChange: setDucking,
      });
    },
    [setDucking],
  );

  useEffect(() => {
    if (!ready) return;
    phoebeVoice.preloadAll();
  }, [ready]);

  const layerRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const shadowRef = useRef<HTMLDivElement | null>(null);
  const menuAnchorRef = useRef<HTMLDivElement | null>(null);
  const menuPanelRef = useRef<HTMLDivElement | null>(null);
  const safeAreaProbeRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const lastFrameTimeRef = useRef<number>(0);
  const reducedMotionRef = useRef<boolean>(false);
  const summonedRef = useRef<boolean>(false);
  const isDismissingRef = useRef<boolean>(false);
  const menuOpenRef = useRef<boolean>(false);
  const menuPlacementRef = useRef<MenuPlacement>('above');
  const longPressTimerRef = useRef<number | null>(null);
  const dismissTimerRef = useRef<number | null>(null);
  const lastPlatformScanRef = useRef<number>(0);

  const { mounted: menuMounted, visible: menuVisible } = useAnimatedMount(menuOpen, {
    exitMs: MENU_EXIT_MS,
    immediate: menuImmediate || reducedMotionRef.current,
  });

  const platformsRef = useRef<TextPlatform[]>([]);
  const standingRef = useRef<StandingSurface | null>(null);
  const docAnchoredRef = useRef<boolean>(false);
  const docAnchorPosRef = useRef<{ x: number; y: number } | null>(null);
  const ignorePlatformsUntilFloorRef = useRef<boolean>(false);
  const lastScrollAtRef = useRef<number>(-Infinity);

  const peekRef = useRef<PeekState>({
    phase: 'hidden',
    startTime: 0,
    avatarEl: null,
    dir: 1,
    hovered: false,
    hoverBoost: 0,
    emergeDone: false,
    nudgeStartTime: 0,
  });
  const nudgeTimerRef = useRef<number | null>(null);
  const peekLayerCacheRef = useRef<PeekLayerCache | null>(null);

  const physRef = useRef<PetPhysicsState>({
    size: getPetSize(getViewportSize().vw),
    safeBottom: 0,
    x: 24,
    y: 400,
    vx: 0,
    vy: 0,
    angle: 0,
    angleVel: 0,
    scaleX: 1,
    scaleXVel: 0,
    scaleY: 1,
    scaleYVel: 0,
    pointerId: -1,
    pointerType: 'mouse',
    pointerDown: false,
    dragging: false,
    startClientX: 0,
    startClientY: 0,
    grabOffsetX: 0,
    grabOffsetY: 0,
    samples: [],
    cursorTilt: 0,
    lastTapAt: 0,
    tapCombo: 0,
  });

  const readSafeBottom = useCallback(() => {
    const probe = safeAreaProbeRef.current;
    if (!probe) return 0;
    const h = probe.getBoundingClientRect().height;
    return Number.isFinite(h) ? Math.max(0, Math.round(h)) : 0;
  }, []);

  const getDocOrigin = useCallback(() => {
    const parentEl = layerRef.current?.parentElement;
    if (parentEl) {
      const parentRect = parentEl.getBoundingClientRect();
      return { left: parentRect.left, top: parentRect.top };
    }
    return { left: -window.scrollX, top: -window.scrollY };
  }, []);

  const setDocAnchored = useCallback((enabled: boolean) => {
    if (docAnchoredRef.current === enabled) return;
    docAnchoredRef.current = enabled;
    docAnchorPosRef.current = null;
    const layerEl = layerRef.current;
    if (!layerEl) return;
    if (enabled) {
      layerEl.style.position = 'absolute';
      layerEl.style.inset = '0';
    } else if (peekRef.current.phase !== 'peeking') {
      layerEl.style.position = '';
      layerEl.style.inset = '';
    }
  }, []);

  const setStandingSurface = useCallback(
    (surface: StandingSurface | null) => {
      standingRef.current = surface;
      const shouldDocAnchor =
        Boolean(surface?.useDocAnchor) &&
        peekRef.current.phase === 'active' &&
        !physRef.current.dragging &&
        !isDismissingRef.current;
      setDocAnchored(shouldDocAnchor);
    },
    [setDocAnchored],
  );

  const clearPeekLayer = useCallback((promoteToViewport = false) => {
    const layerEl = layerRef.current;
    peekLayerCacheRef.current = null;
    docAnchoredRef.current = false;
    docAnchorPosRef.current = null;
    if (!layerEl) return;
    layerEl.style.maskImage = '';
    layerEl.style.webkitMaskImage = '';
    layerEl.style.left = '';
    layerEl.style.top = '';
    layerEl.style.width = '';
    layerEl.style.height = '';
    if (promoteToViewport) {
      layerEl.style.position = 'fixed';
      layerEl.style.inset = '0';
    } else {
      layerEl.style.position = '';
      layerEl.style.inset = '';
    }
  }, []);

  useLayoutEffect(() => {
    const layerEl = layerRef.current;
    if (!layerEl || docAnchoredRef.current) return;
    if (layerEl.style.position || layerEl.style.inset) {
      layerEl.style.position = '';
      layerEl.style.inset = '';
    }
  }, [phase]);

  const refreshPlatforms = useCallback(
    (force = false, minIntervalMs = PLATFORM_SCAN_MIN_INTERVAL_MS) => {
      const now = performance.now();
      if (!force && now - lastPlatformScanRef.current < minIntervalMs) return;
      lastPlatformScanRef.current = now;
      const { vw, vh } = getViewportSize();
      platformsRef.current = collectTextPlatforms(vw, vh);
    },
    [],
  );

  const computeMenuAnchor = useCallback(
    (vp?: ViewportSize, preferredPlacement?: MenuPlacement) => {
      const p = physRef.current;
      const { vw, vh } = vp ?? getViewportSize();
      const placement: MenuPlacement =
        preferredPlacement ?? (p.y >= MENU_ABOVE_MIN_Y ? 'above' : 'below');
      const maxAnchorX = Math.max(MENU_HALF_WIDTH_SAFE, vw - MENU_HALF_WIDTH_SAFE);
      const x = clamp(p.x + p.size * 0.5, MENU_HALF_WIDTH_SAFE, maxAnchorX);
      const y =
        placement === 'above'
          ? clamp(p.y - MENU_GAP_PX, 48, Math.max(48, vh - 12))
          : clamp(p.y + p.size + 8, 12, Math.max(12, vh - 52));
      return { x, y, placement };
    },
    [],
  );

  const clearLongPressTimer = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      phoebeVoice.stop();
      clearLongPressTimer();
      if (dismissTimerRef.current !== null) {
        window.clearTimeout(dismissTimerRef.current);
      }
    };
  }, [clearLongPressTimer]);

  const closeActionMenu = useCallback((immediate = false) => {
    menuOpenRef.current = false;
    setMenuImmediate(immediate);
    setMenuOpen(false);
  }, []);

  const applyMenuAnchorTransform = useCallback(
    (anchor: { x: number; y: number }) => {
      if (!menuAnchorRef.current) return;
      let offsetX = 0;
      let offsetY = 0;
      if (peekRef.current.phase === 'active' && docAnchoredRef.current) {
        const origin = getDocOrigin();
        offsetX = -origin.left;
        offsetY = -origin.top;
      }
      menuAnchorRef.current.style.transform = `translate3d(${(anchor.x + offsetX).toFixed(1)}px, ${(anchor.y + offsetY).toFixed(1)}px, 0)`;
    },
    [getDocOrigin],
  );

  const openActionMenu = useCallback(() => {
    if (peekRef.current.phase !== 'active' || isDismissingRef.current) return;

    clearLongPressTimer();

    const p = physRef.current;
    if (p.pointerDown) {
      if (bodyRef.current && p.pointerId !== -1 && bodyRef.current.hasPointerCapture?.(p.pointerId)) {
        try {
          bodyRef.current.releasePointerCapture(p.pointerId);
        } catch {
          // 忽略已释放的指针捕获
        }
      }
      p.pointerDown = false;
      p.dragging = false;
      p.pointerId = -1;
      p.samples = [];
      setIsDragging(false);
    }

    const next = computeMenuAnchor();
    menuOpenRef.current = true;
    menuPlacementRef.current = next.placement;
    setMenuPlacement(next.placement);
    setMenuImmediate(false);
    setMenuOpen(true);

    applyMenuAnchorTransform(next);
  }, [applyMenuAnchorTransform, clearLongPressTimer, computeMenuAnchor]);

  const applyDomTransforms = useCallback(
    (vp?: ViewportSize) => {
      const p = physRef.current;
      const rootEl = rootRef.current;
      const bodyEl = bodyRef.current;
      const shadowEl = shadowRef.current;
      if (!rootEl || !bodyEl || !shadowEl) return;

      const docAnchored = peekRef.current.phase === 'active' && docAnchoredRef.current;
      let offsetX = 0;
      let offsetY = 0;
      if (docAnchored) {
        const origin = getDocOrigin();
        offsetX = -origin.left;
        offsetY = -origin.top;
      }

      const renderX = p.x + offsetX;
      const renderY = p.y + offsetY;
      rootEl.style.transform = `translate3d(${renderX.toFixed(2)}px, ${renderY.toFixed(2)}px, 0)`;
      bodyEl.style.transform = `rotate(${p.angle.toFixed(2)}deg) scale3d(${p.scaleX.toFixed(4)}, ${p.scaleY.toFixed(4)}, 1)`;
      if (docAnchored) {
        docAnchorPosRef.current = { x: renderX, y: renderY };
      }

      if (peekRef.current.phase !== 'active') {
        shadowEl.style.opacity = '0';
        return;
      }

      const resolvedVp = vp ?? getViewportSize();
      const { vw, vh } = resolvedVp;
      const bounds = getBounds(vw, vh, p.size, p.safeBottom);
      const footInset = getFootInset(p.size);
      const footX = p.x + p.size * 0.5;
      const footY = p.y + p.size - footInset;
      const floorSurfaceY = bounds.maxY + p.size - footInset;

      let surfaceY = floorSurfaceY;
      const standing = standingRef.current;
      if (standing) {
        surfaceY = standing.top;
      } else {
        const platforms = platformsRef.current;
        for (let i = 0; i < platforms.length; i += 1) {
          const plat = platforms[i];
          if (
            plat.top >= footY - 4 &&
            plat.top < surfaceY &&
            footX >= plat.left - PLATFORM_EDGE_TOLERANCE &&
            footX <= plat.right + PLATFORM_EDGE_TOLERANCE
          ) {
            surfaceY = plat.top;
            break;
          }
        }
      }

      const heightAboveSurface = Math.max(0, surfaceY - footY);
      const factor = clamp(1 - heightAboveSurface / 420, 0.2, 1);

      shadowEl.style.transform = `translate3d(${(footX + offsetX).toFixed(2)}px, ${(surfaceY + 1 + offsetY).toFixed(2)}px, 0) translate(-50%, -50%) scale(${(factor * p.scaleX).toFixed(3)}, ${factor.toFixed(3)})`;
      shadowEl.style.opacity = (0.32 * factor).toFixed(3);

      if (menuOpenRef.current && menuAnchorRef.current) {
        const anchor = computeMenuAnchor(resolvedVp, menuPlacementRef.current);
        menuAnchorRef.current.style.transform = `translate3d(${(anchor.x + offsetX).toFixed(1)}px, ${(anchor.y + offsetY).toFixed(1)}px, 0)`;
      }
    },
    [computeMenuAnchor, getDocOrigin],
  );

  const syncPeekToAvatar = useCallback(
    (posProgress: number, tiltProgress: number, hoverBoost: number, nudge = 0): boolean => {
      const { ok, nextCache } = computeAndApplyPeekLayer({
        peek: peekRef.current,
        layerEl: layerRef.current,
        phys: physRef.current,
        cache: peekLayerCacheRef.current,
        posProgress,
        tiltProgress,
        hoverBoost,
        nudge,
      });
      peekLayerCacheRef.current = nextCache;
      if (!ok) return false;
      applyDomTransforms();
      return true;
    },
    [applyDomTransforms],
  );

  const stepPhysics = useCallback(
    (now: number) => {
      const p = physRef.current;
      const dt = Math.min(0.032, Math.max(0.001, (now - lastFrameTimeRef.current) / 1000));
      lastFrameTimeRef.current = now;

      if (peekRef.current.phase === 'peeking') {
        const peek = peekRef.current;
        const elapsed = now - peek.startTime;
        const posProgress = reducedMotionRef.current ? 1 : clamp(elapsed / PEEK_EMERGE_MS, 0, 1);
        const tiltProgress = reducedMotionRef.current
          ? 1
          : clamp((elapsed - PEEK_TILT_LAG_MS) / PEEK_EMERGE_MS, 0, 1);
        const targetHover = peek.hovered ? 1 : 0;
        peek.hoverBoost += (targetHover - peek.hoverBoost) * Math.min(1, dt * 14);

        let nudge = 0;
        let nudging = false;
        if (peek.nudgeStartTime > 0) {
          const nudgeT = (now - peek.nudgeStartTime) / PEEK_NUDGE_DURATION_MS;
          if (nudgeT >= 0 && nudgeT < 1) {
            nudge = Math.sin(nudgeT * Math.PI);
            nudging = true;
          } else {
            peek.nudgeStartTime = 0;
          }
        }

        const ok = syncPeekToAvatar(posProgress, tiltProgress, peek.hoverBoost, nudge);
        if (!ok) {
          rafRef.current = null;
          return;
        }

        const stillAnimating =
          posProgress < 1 ||
          tiltProgress < 1 ||
          nudging ||
          Math.abs(targetHover - peek.hoverBoost) > 0.01;
        if (stillAnimating) {
          rafRef.current = window.requestAnimationFrame(stepPhysics);
        } else {
          peek.emergeDone = true;
          peek.hoverBoost = targetHover;
          syncPeekToAvatar(1, 1, peek.hoverBoost, 0);
          rafRef.current = null;
        }
        return;
      }

      if (peekRef.current.phase !== 'active') {
        rafRef.current = null;
        return;
      }

      const vp = getViewportSize();
      const result = stepActivePetPhysics({
        now,
        dt,
        vp,
        phys: p,
        standing: standingRef.current,
        platforms: platformsRef.current,
        ignorePlatformsUntilFloor: ignorePlatformsUntilFloorRef.current,
        lastScrollAt: lastScrollAtRef.current,
        setStandingSurface,
        setIgnorePlatformsUntilFloor: (val) => {
          ignorePlatformsUntilFloorRef.current = val;
        },
        refreshPlatforms,
        speakRandom,
      });

      applyDomTransforms(vp);

      if (result.needsNextFrame || result.springsActive) {
        rafRef.current = window.requestAnimationFrame(stepPhysics);
      } else {
        p.angle = result.targetAngle;
        p.angleVel = 0;
        p.scaleX = result.targetScaleX;
        p.scaleXVel = 0;
        p.scaleY = result.targetScaleY;
        p.scaleYVel = 0;
        applyDomTransforms(vp);
        rafRef.current = null;
      }
    },
    [applyDomTransforms, refreshPlatforms, setStandingSurface, speakRandom, syncPeekToAvatar],
  );

  const wakeLoop = useCallback(() => {
    if (rafRef.current !== null) return;
    lastFrameTimeRef.current = performance.now();
    rafRef.current = window.requestAnimationFrame(stepPhysics);
  }, [stepPhysics]);

  const stopLoop = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const clearNudgeTimer = useCallback(() => {
    if (nudgeTimerRef.current !== null) {
      window.clearInterval(nudgeTimerRef.current);
      nudgeTimerRef.current = null;
    }
  }, []);

  const leapOutFromAvatar = useCallback(() => {
    const p = physRef.current;
    const peek = peekRef.current;
    const { vw, vh } = getViewportSize();
    const bounds = getBounds(vw, vh, p.size, p.safeBottom);
    const layerRect = layerRef.current?.getBoundingClientRect();
    const viewportX = (layerRect?.left ?? 0) + p.x;
    const viewportY = (layerRect?.top ?? 0) + p.y;

    summonedRef.current = true;
    peek.phase = 'active';
    peek.hovered = false;
    peek.hoverBoost = 0;
    peek.nudgeStartTime = 0;
    clearNudgeTimer();
    clearPeekLayer(true);
    setPhase('active');
    refreshPlatforms(true);

    p.x = clamp(viewportX, bounds.minX, bounds.maxX);
    p.y = clamp(viewportY, bounds.minY, bounds.maxY);
    p.vx = peek.dir * (vw < 640 ? 58 : 175);
    p.vy = vw < 640 ? -245 : -290;
    p.scaleX = 0.96;
    p.scaleY = 1.045;
    p.angleVel = peek.dir * 42;
    applyDomTransforms({ vw, vh });
    speakIntro();
    wakeLoop();
  }, [applyDomTransforms, clearNudgeTimer, clearPeekLayer, refreshPlatforms, speakIntro, wakeLoop]);

  const dismissPet = useCallback(() => {
    if (peekRef.current.phase !== 'active' || isDismissingRef.current) return;

    clearLongPressTimer();
    closeActionMenu(true);
    phoebeVoice.stop();
    stopLoop();

    const p = physRef.current;
    if (p.pointerDown && bodyRef.current && p.pointerId !== -1 && bodyRef.current.hasPointerCapture?.(p.pointerId)) {
      try {
        bodyRef.current.releasePointerCapture(p.pointerId);
      } catch {
        // 忽略已释放的指针捕获
      }
    }
    p.pointerDown = false;
    p.dragging = false;
    p.pointerId = -1;
    p.samples = [];
    setStandingSurface(null);
    applyDomTransforms();
    setIsDragging(false);

    if (shadowRef.current) {
      shadowRef.current.style.opacity = '0';
    }

    const finishDismiss = () => {
      dismissTimerRef.current = null;
      p.vx = 0;
      p.vy = 0;
      p.angle = 0;
      p.angleVel = 0;
      p.scaleX = 1;
      p.scaleXVel = 0;
      p.scaleY = 1;
      p.scaleYVel = 0;
      p.cursorTilt = 0;
      p.tapCombo = 0;
      summonedRef.current = false;
      peekRef.current.phase = 'hidden';
      isDismissingRef.current = false;
      setPhase('hidden');
      setIsDismissing(false);
      setDismissCount((prev) => prev + 1);
    };

    if (reducedMotionRef.current) {
      finishDismiss();
      return;
    }

    isDismissingRef.current = true;
    setIsDismissing(true);
    dismissTimerRef.current = window.setTimeout(finishDismiss, DISMISS_ANIM_MS);
  }, [applyDomTransforms, clearLongPressTimer, closeActionMenu, setStandingSurface, stopLoop]);

  useLayoutEffect(() => {
    if (!menuMounted || !menuAnchorRef.current) return;
    const anchor = computeMenuAnchor(undefined, menuPlacementRef.current);
    applyMenuAnchorTransform(anchor);
  }, [applyMenuAnchorTransform, computeMenuAnchor, menuMounted, menuPlacement]);

  useDismissableLayer({
    enabled: menuMounted,
    isInside: (target, e) =>
      Boolean(target && menuPanelRef.current?.contains(target)) ||
      (e.button === 2 && Boolean(target && bodyRef.current?.contains(target))),
    onPointerDownOutside: () => closeActionMenu(),
    onEscape: () => {
      const focusInsideMenu = menuPanelRef.current?.contains(document.activeElement);
      closeActionMenu();
      if (focusInsideMenu) {
        bodyRef.current?.focus();
      }
    },
  });

  useEffect(() => {
    reducedMotionRef.current = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    closeActionMenu(true);
    clearLongPressTimer();

    if (summonedRef.current) {
      const t1 = window.setTimeout(() => {
        refreshPlatforms(true);
        const standing = standingRef.current;
        if (standing && !syncStandingRect(standing)) {
          setStandingSurface(null);
          ignorePlatformsUntilFloorRef.current = false;
          applyDomTransforms();
          wakeLoop();
        }
      }, 80);
      const t2 = window.setTimeout(() => {
        refreshPlatforms(true);
      }, 450);
      return () => {
        window.clearTimeout(t1);
        window.clearTimeout(t2);
      };
    }

    stopLoop();
    clearNudgeTimer();
    clearPeekLayer();
    peekRef.current = {
      phase: 'hidden',
      startTime: 0,
      avatarEl: null,
      dir: 1,
      hovered: false,
      hoverBoost: 0,
      emergeDone: false,
      nudgeStartTime: 0,
    };
    setPhase('hidden');

    const normalizedPath = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
    if (!ready || !AVATAR_PEEK_ROUTES.has(normalizedPath)) {
      return;
    }

    let cancelled = false;
    let timer: number | null = null;
    let observer: MutationObserver | null = null;

    const findReadyAvatar = () => {
      const el = document.querySelector<HTMLElement>('[data-tarokiki-avatar="true"]');
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      return rect.width >= 24 ? el : null;
    };

    const initPeekOnAvatar = () => {
      if (cancelled || summonedRef.current) return;

      const avatarEl = findReadyAvatar();
      if (!avatarEl) return;

      const p = physRef.current;
      const { vw } = getViewportSize();
      const initSize = getPetSize(vw);
      p.size = initSize;
      p.safeBottom = readSafeBottom();
      setSize(initSize);

      const avatarRect = avatarEl.getBoundingClientRect();
      const cx = avatarRect.left + avatarRect.width * 0.5;
      const radius = Math.min(avatarRect.width, avatarRect.height) * 0.5;
      const dir: -1 | 1 = cx + radius + initSize * 0.65 > vw - 16 ? -1 : 1;

      peekRef.current = {
        phase: 'peeking',
        startTime: performance.now(),
        avatarEl,
        dir,
        hovered: false,
        hoverBoost: 0,
        emergeDone: reducedMotionRef.current,
        nudgeStartTime: 0,
      };
      setPhase('peeking');
      syncPeekToAvatar(reducedMotionRef.current ? 1 : 0, reducedMotionRef.current ? 1 : 0, 0, 0);
      wakeLoop();

      clearNudgeTimer();
      if (!reducedMotionRef.current) {
        nudgeTimerRef.current = window.setInterval(() => {
          const pk = peekRef.current;
          if (pk.phase !== 'peeking' || !pk.emergeDone || pk.hovered || !pk.avatarEl) return;
          const r = pk.avatarEl.getBoundingClientRect();
          const { vh } = getViewportSize();
          if (r.bottom < 0 || r.top > vh) return;
          pk.nudgeStartTime = performance.now();
          wakeLoop();
        }, PEEK_NUDGE_INTERVAL_MS);
      }
    };

    const schedulePeekInit = () => {
      if (cancelled || timer !== null) return;
      timer = window.setTimeout(() => {
        timer = null;
        initPeekOnAvatar();
      }, PEEK_INIT_DELAY_MS);
    };

    if (findReadyAvatar()) {
      schedulePeekInit();
    } else if (typeof MutationObserver !== 'undefined') {
      observer = new MutationObserver(() => {
        if (!findReadyAvatar()) return;
        observer?.disconnect();
        observer = null;
        schedulePeekInit();
      });
      observer.observe(document.getElementById('main-content') ?? document.body, {
        childList: true,
        subtree: true,
      });
    }

    return () => {
      cancelled = true;
      if (timer !== null) {
        window.clearTimeout(timer);
      }
      observer?.disconnect();
      clearNudgeTimer();
    };
  }, [
    applyDomTransforms,
    clearLongPressTimer,
    clearNudgeTimer,
    clearPeekLayer,
    closeActionMenu,
    dismissCount,
    pathname,
    readSafeBottom,
    ready,
    refreshPlatforms,
    setStandingSurface,
    stopLoop,
    syncPeekToAvatar,
    wakeLoop,
  ]);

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
          const origin = getDocOrigin();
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
        const avatarRect = peek.avatarEl.getBoundingClientRect();
        const cx = avatarRect.left + avatarRect.width * 0.5;
        const radius = Math.min(avatarRect.width, avatarRect.height) * 0.5;
        peek.dir = cx + radius + nextSize * 0.65 > next.vw - 16 ? -1 : 1;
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
      p.safeBottom = readSafeBottom();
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
    getDocOrigin,
    readSafeBottom,
    refreshPlatforms,
    setStandingSurface,
    stopLoop,
    syncPeekToAvatar,
    wakeLoop,
  ]);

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
  }, [wakeLoop]);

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
  }, [applyDomTransforms, refreshPlatforms, setStandingSurface, speakRandom, wakeLoop]);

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
          if (bodyRef.current?.hasPointerCapture?.(pointerId)) {
            try {
              bodyRef.current.releasePointerCapture(pointerId);
            } catch {
              // 忽略已释放的指针捕获
            }
          }
          p.pointerDown = false;
          p.pointerId = -1;
          p.samples = [];
          p.scaleX = 0.94;
          p.scaleY = 1.06;
          wakeLoop();
          try {
            navigator.vibrate?.(12);
          } catch {
            // 忽略不支持触觉反馈的浏览器
          }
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

    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // 忽略已释放的指针捕获
      }
    }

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

  const isVisible = phase !== 'hidden';
  const isPeeking = phase === 'peeking';
  const isActive = phase === 'active';

  return (
    <div
      ref={layerRef}
      data-phoebe-pet="true"
      className={`pointer-events-none overflow-hidden ${
        isPeeking ? 'absolute z-30' : isActive ? 'fixed inset-0 z-[45]' : 'fixed inset-0 z-30'
      } ${isVisible ? 'opacity-100' : 'opacity-0'}`}
      aria-label={t.phoebe.layerAria}
    >
      <div
        ref={safeAreaProbeRef}
        aria-hidden="true"
        className="pointer-events-none fixed bottom-0 left-0 w-0"
        style={{ height: 'env(safe-area-inset-bottom, 0px)' }}
      />

      <div
        ref={shadowRef}
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-0 rounded-full will-change-transform"
        style={{
          width: `${Math.round(size * 0.68)}px`,
          height: `${Math.round(size * 0.15)}px`,
          background:
            'radial-gradient(ellipse at center, rgba(61, 42, 77, 0.52) 0%, rgba(61, 42, 77, 0) 72%)',
        }}
      />

      <div
        ref={rootRef}
        className={`absolute top-0 left-0 select-none will-change-transform ${
          isVisible && !isDismissing ? 'pointer-events-auto' : 'pointer-events-none'
        }`}
        style={{
          width: `${size}px`,
          height: `${size}px`,
          WebkitUserSelect: 'none',
          WebkitTouchCallout: 'none',
        }}
      >
        <div
          ref={bodyRef}
          role="button"
          tabIndex={isVisible && !isDismissing ? 0 : -1}
          aria-label={isPeeking ? t.phoebe.peekingAria : t.phoebe.activeAria}
          aria-haspopup={isActive ? 'menu' : undefined}
          aria-expanded={isActive ? menuVisible : undefined}
          onMouseEnter={() => {
            if (peekRef.current.phase === 'peeking') {
              peekRef.current.hovered = true;
              wakeLoop();
            }
          }}
          onMouseLeave={() => {
            if (peekRef.current.phase === 'peeking') {
              peekRef.current.hovered = false;
              wakeLoop();
            }
          }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishPointerInteraction}
          onPointerCancel={finishPointerInteraction}
          onContextMenu={handleContextMenu}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              if (peekRef.current.phase === 'peeking') {
                leapOutFromAvatar();
              } else if (peekRef.current.phase === 'active') {
                triggerPokeBounce();
              }
            } else if (
              peekRef.current.phase === 'active' &&
              (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))
            ) {
              e.preventDefault();
              openActionMenu();
            }
          }}
          className={`h-full w-full touch-none origin-bottom will-change-transform ${
            isPeeking ? 'cursor-pointer' : isDragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
        >
          <div
            className={
              isDismissing
                ? 'phoebe-dismiss-exit h-full w-full'
                : isDragging
                  ? 'h-full w-full'
                  : 'phoebe-idle-breathe h-full w-full'
            }
          >
            <img
              src={resolveAsset(
                isChristmas ? 'images/phoebe-chibi-xmas.webp' : 'images/phoebe-chibi.webp',
              )}
              alt={t.phoebe.imgAlt}
              draggable={false}
              decoding="async"
              className="pointer-events-none h-full w-full object-contain drop-shadow-[0_3px_6px_rgba(61,42,77,0.16)]"
            />
          </div>
        </div>
      </div>

      {menuMounted && isActive && !isDismissing && (
        <div
          ref={menuAnchorRef}
          className="pointer-events-none absolute top-0 left-0 z-10 will-change-transform"
        >
          <div
            ref={menuPanelRef}
            role="menu"
            aria-label={t.phoebe.menuAria}
            data-open={menuVisible ? 'true' : 'false'}
            data-placement={menuPlacement}
            onPointerDown={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.preventDefault()}
            className="phoebe-action-menu pointer-events-auto"
          >
            <div className="glass-card-strong rounded-full p-1">
              <button
                type="button"
                role="menuitem"
                onClick={dismissPet}
                className="font-body flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium whitespace-nowrap text-[var(--color-ink)] transition-colors duration-150 hover:bg-[var(--color-blush)] hover:text-[var(--color-rose-deep)] active:scale-95"
              >
                <X className="h-3.5 w-3.5 shrink-0 text-[var(--color-rose-deep)]" aria-hidden="true" />
                <span>{t.phoebe.dismissLabel}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
