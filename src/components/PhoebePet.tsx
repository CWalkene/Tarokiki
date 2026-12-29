import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useLocale } from '../context/LocaleContext';
import { useRadioActions } from '../context/RadioContext';
import { useAnimatedMount, useDismissableLayer } from '../hooks/useOverlay';
import { resolveAsset } from '../utils/assets';
import { useHoliday } from '../utils/holidays';
import { phoebeVoice } from '../utils/phoebeVoice';
import { collectTextPlatforms, type TextPlatform } from '../utils/textPlatforms';
import { getViewportSize, type ViewportSize } from '../utils/viewport';
import {
  AVATAR_PEEK_ROUTES,
  DISMISS_ANIM_MS,
  MENU_EXIT_MS,
  PEEK_EMERGE_MS,
  PEEK_INIT_DELAY_MS,
  PEEK_NUDGE_DURATION_MS,
  PEEK_NUDGE_INTERVAL_MS,
  PEEK_TILT_LAG_MS,
  PLATFORM_SCAN_MIN_INTERVAL_MS,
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
import {
  computePeekDirection,
  computePhoebeMenuAnchor,
  computeShadowSurfaceY,
  findReadyAvatarElement,
  getLayerDocOrigin,
  readSafeBottomHeight,
  releasePointerCaptureSafe,
} from './phoebe/layout';
import { computeAndApplyPeekLayer } from './phoebe/peekMask';
import { stepActivePetPhysics } from './phoebe/physics';
import { usePhoebeInteractions } from './phoebe/usePhoebeInteractions';
import { usePhoebeViewportSync } from './phoebe/usePhoebeViewportSync';
import '../styles/phoebe.css';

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

  const didSpeakRef = useRef(false);

  const handleVoiceSpeakingChange = useCallback(
    (speaking: boolean) => {
      if (!speaking) {
        didSpeakRef.current = false;
      }
      setDucking(speaking, 'phoebe');
    },
    [setDucking],
  );

  const speakIntro = useCallback(() => {
    didSpeakRef.current = true;
    phoebeVoice.playIntro({ onSpeakingChange: handleVoiceSpeakingChange });
  }, [handleVoiceSpeakingChange]);

  const speakRandom = useCallback(
    (cooldownMs?: number) => {
      didSpeakRef.current = true;
      phoebeVoice.playRandom({
        cooldownMs,
        onSpeakingChange: handleVoiceSpeakingChange,
      });
    },
    [handleVoiceSpeakingChange],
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

  const clearLongPressTimer = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      if (didSpeakRef.current) {
        phoebeVoice.stop();
        setDucking(false, 'phoebe');
        didSpeakRef.current = false;
      }
      clearLongPressTimer();
      if (dismissTimerRef.current !== null) {
        window.clearTimeout(dismissTimerRef.current);
      }
    };
  }, [clearLongPressTimer, setDucking]);

  const closeActionMenu = useCallback((immediate = false) => {
    menuOpenRef.current = false;
    setMenuImmediate(immediate);
    setMenuOpen(false);
  }, []);

  const applyMenuAnchorTransform = useCallback((anchor: { x: number; y: number }) => {
    if (!menuAnchorRef.current) return;
    let offsetX = 0;
    let offsetY = 0;
    if (peekRef.current.phase === 'active' && docAnchoredRef.current) {
      const origin = getLayerDocOrigin(layerRef.current);
      offsetX = -origin.left;
      offsetY = -origin.top;
    }
    menuAnchorRef.current.style.transform = `translate3d(${(anchor.x + offsetX).toFixed(1)}px, ${(anchor.y + offsetY).toFixed(1)}px, 0)`;
  }, []);

  const openActionMenu = useCallback(() => {
    if (peekRef.current.phase !== 'active' || isDismissingRef.current) return;

    clearLongPressTimer();

    const p = physRef.current;
    if (p.pointerDown) {
      releasePointerCaptureSafe(bodyRef.current, p.pointerId);
      p.pointerDown = false;
      p.dragging = false;
      p.pointerId = -1;
      p.samples = [];
      setIsDragging(false);
    }

    const next = computePhoebeMenuAnchor(p, getViewportSize());
    menuOpenRef.current = true;
    menuPlacementRef.current = next.placement;
    setMenuPlacement(next.placement);
    setMenuImmediate(false);
    setMenuOpen(true);

    applyMenuAnchorTransform(next);
  }, [applyMenuAnchorTransform, clearLongPressTimer]);

  const applyDomTransforms = useCallback((vp?: ViewportSize) => {
    const p = physRef.current;
    const rootEl = rootRef.current;
    const bodyEl = bodyRef.current;
    const shadowEl = shadowRef.current;
    if (!rootEl || !bodyEl || !shadowEl) return;

    const docAnchored = peekRef.current.phase === 'active' && docAnchoredRef.current;
    let offsetX = 0;
    let offsetY = 0;
    if (docAnchored) {
      const origin = getLayerDocOrigin(layerRef.current);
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
    const bounds = getBounds(resolvedVp.vw, resolvedVp.vh, p.size, p.safeBottom);
    const footInset = getFootInset(p.size);
    const footX = p.x + p.size * 0.5;
    const footY = p.y + p.size - footInset;
    const floorSurfaceY = bounds.maxY + p.size - footInset;
    const surfaceY = computeShadowSurfaceY(
      footX,
      footY,
      floorSurfaceY,
      standingRef.current,
      platformsRef.current,
    );

    const heightAboveSurface = Math.max(0, surfaceY - footY);
    const factor = clamp(1 - heightAboveSurface / 420, 0.2, 1);

    shadowEl.style.transform = `translate3d(${(footX + offsetX).toFixed(2)}px, ${(surfaceY + 1 + offsetY).toFixed(2)}px, 0) translate(-50%, -50%) scale(${(factor * p.scaleX).toFixed(3)}, ${factor.toFixed(3)})`;
    shadowEl.style.opacity = (0.32 * factor).toFixed(3);

    if (menuOpenRef.current && menuAnchorRef.current) {
      const anchor = computePhoebeMenuAnchor(p, resolvedVp, menuPlacementRef.current);
      menuAnchorRef.current.style.transform = `translate3d(${(anchor.x + offsetX).toFixed(1)}px, ${(anchor.y + offsetY).toFixed(1)}px, 0)`;
    }
  }, []);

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
      const dt = clamp((now - lastFrameTimeRef.current) / 1000, 0.001, 0.032);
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
    if (didSpeakRef.current) {
      phoebeVoice.stop();
      setDucking(false, 'phoebe');
      didSpeakRef.current = false;
    }
    stopLoop();

    const p = physRef.current;
    if (p.pointerDown) {
      releasePointerCaptureSafe(bodyRef.current, p.pointerId);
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
  }, [applyDomTransforms, clearLongPressTimer, closeActionMenu, setDucking, setStandingSurface, stopLoop]);

  useLayoutEffect(() => {
    if (!menuMounted || !menuAnchorRef.current) return;
    const anchor = computePhoebeMenuAnchor(
      physRef.current,
      getViewportSize(),
      menuPlacementRef.current,
    );
    applyMenuAnchorTransform(anchor);
  }, [applyMenuAnchorTransform, menuMounted, menuPlacement]);

  useEffect(() => {
    if (!menuMounted || !menuVisible || phase !== 'active' || isDismissing) return;
    const rafId = window.requestAnimationFrame(() => {
      menuPanelRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [isDismissing, menuMounted, menuVisible, phase]);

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

    const initPeekOnAvatar = () => {
      if (cancelled || summonedRef.current) return;

      const avatarEl = findReadyAvatarElement();
      if (!avatarEl) return;

      const p = physRef.current;
      const { vw } = getViewportSize();
      const initSize = getPetSize(vw);
      p.size = initSize;
      p.safeBottom = readSafeBottomHeight(safeAreaProbeRef.current);
      setSize(initSize);

      const dir = computePeekDirection(avatarEl.getBoundingClientRect(), initSize, vw);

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

    if (findReadyAvatarElement()) {
      schedulePeekInit();
    } else if (typeof MutationObserver !== 'undefined') {
      observer = new MutationObserver(() => {
        if (!findReadyAvatarElement()) return;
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
    ready,
    refreshPlatforms,
    setStandingSurface,
    stopLoop,
    syncPeekToAvatar,
    wakeLoop,
  ]);

  usePhoebeViewportSync({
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
  });

  const {
    triggerPokeBounce,
    handlePointerDown,
    handlePointerMove,
    finishPointerInteraction,
    handleContextMenu,
  } = usePhoebeInteractions({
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
  });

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
