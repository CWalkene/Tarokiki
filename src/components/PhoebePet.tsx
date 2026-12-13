import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useRadioActions } from '../context/RadioContext';
import { resolveAsset } from '../utils/assets';
import { phoebeVoice } from '../utils/phoebeVoice';
import { collectTextPlatforms, type TextPlatform } from '../utils/textPlatforms';

interface PhoebePetProps {
  ready?: boolean;
}

interface VelocitySample {
  x: number;
  y: number;
  t: number;
}

interface StandingSurface {
  el: HTMLElement;
  leftOffset: number;
  rightOffset: number;
  topOffset: number;
  left: number;
  right: number;
  top: number;
  useDocAnchor: boolean;
}

type PetPhase = 'hidden' | 'peeking' | 'active';
type MenuPlacement = 'above' | 'below';

const DESKTOP_SIZE = 116;
const TABLET_SIZE = 104;
const MOBILE_SIZE = 86;
const DRAG_THRESHOLD_PX = 5;
const TOUCH_DRAG_THRESHOLD_PX = 8;
const LONG_PRESS_MS = 450;
const MENU_EXIT_MS = 180;
const MENU_HALF_WIDTH_SAFE = 68;
const MENU_ABOVE_MIN_Y = 58;
const MENU_GAP_PX = 10;
const DISMISS_ANIM_MS = 240;
const GRAVITY = 2450;
const MAX_THROW_SPEED = 1650;
const WALL_BOUNCE = 0.78;
const CEILING_BOUNCE = 0.72;
const FLOOR_BOUNCE = 0.62;
const CURSOR_REACT_RADIUS = 240;
const PEEK_EMERGE_MS = 520;
const PEEK_TILT_LAG_MS = 55;
const PEEK_NUDGE_INTERVAL_MS = 4500;
const PEEK_NUDGE_DURATION_MS = 540;
const PEEK_INIT_DELAY_MS = 220;
const PLATFORM_EDGE_TOLERANCE = 10;
const SCROLL_LAND_SUPPRESS_MS = 240;
const AVATAR_PEEK_ROUTES = new Set(['/', '/about']);

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function easeOutQuart(t: number): number {
  return 1 - Math.pow(1 - t, 4);
}

function getViewportSize() {
  if (typeof window === 'undefined') {
    return { vw: 1280, vh: 800 };
  }
  const vv = window.visualViewport;
  // 仅在未发生双指缩放时采用 visualViewport，适配移动端地址栏显隐而不受缩放干扰
  if (vv && vv.scale <= 1.05) {
    return {
      vw: Math.round(vv.width),
      vh: Math.round(vv.height),
    };
  }
  return {
    vw: Math.round(window.innerWidth),
    vh: Math.round(window.innerHeight),
  };
}

function getPetSize(vw: number): number {
  if (vw < 640) return MOBILE_SIZE;
  if (vw < 1024) return TABLET_SIZE;
  return DESKTOP_SIZE;
}

function getFootInset(size: number): number {
  return Math.round(size * 0.045);
}

function getBounds(vw: number, vh: number, size: number, safeBottom: number) {
  const isMobile = vw < 640;
  const marginX = isMobile ? 6 : 12;
  const marginTop = isMobile ? 8 : 10;
  const floorPadding = (isMobile ? 8 : 10) + safeBottom;

  return {
    minX: marginX,
    maxX: Math.max(marginX, vw - size - marginX),
    minY: marginTop,
    maxY: Math.max(marginTop, vh - size - floorPadding),
  };
}

function syncStandingRect(surface: StandingSurface): boolean {
  if (!surface.el.isConnected) return false;
  const rect = surface.el.getBoundingClientRect();
  if (rect.width < 12 || rect.height < 8) return false;
  surface.left = rect.left + surface.leftOffset;
  surface.right = rect.left + surface.rightOffset;
  surface.top = rect.top + surface.topOffset;
  return true;
}

function isInFixedOrStickyContext(el: HTMLElement): boolean {
  let cur: HTMLElement | null = el;
  while (cur && cur !== document.body && cur !== document.documentElement) {
    const pos = window.getComputedStyle(cur).position;
    if (pos === 'fixed' || pos === 'sticky') {
      return true;
    }
    cur = cur.parentElement;
  }
  return false;
}

export const PhoebePet: React.FC<PhoebePetProps> = ({ ready = true }) => {
  const { pathname } = useLocation();
  const { setDucking } = useRadioActions();
  const [phase, setPhase] = useState<PetPhase>('hidden');
  const [isDragging, setIsDragging] = useState(false);
  const [isDismissing, setIsDismissing] = useState(false);
  const [dismissCount, setDismissCount] = useState(0);
  const [size, setSize] = useState<number>(() => getPetSize(getViewportSize().vw));
  const [menuMounted, setMenuMounted] = useState(false);
  const [menuVisible, setMenuVisible] = useState(false);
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
  const menuExitTimerRef = useRef<number | null>(null);
  const menuEnterRafRef = useRef<number | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const dismissTimerRef = useRef<number | null>(null);
  const lastPlatformScanRef = useRef<number>(0);

  const platformsRef = useRef<TextPlatform[]>([]);
  const standingRef = useRef<StandingSurface | null>(null);
  const docAnchoredRef = useRef<boolean>(false);
  const docAnchorPosRef = useRef<{ x: number; y: number } | null>(null);
  const ignorePlatformsUntilFloorRef = useRef<boolean>(false);
  const lastScrollAtRef = useRef<number>(-Infinity);

  const peekRef = useRef<{
    phase: PetPhase;
    startTime: number;
    avatarEl: HTMLElement | null;
    dir: -1 | 1;
    hovered: boolean;
    hoverBoost: number;
    emergeDone: boolean;
    nudgeStartTime: number;
  }>({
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
  const peekLayerCacheRef = useRef<{
    left: number;
    top: number;
    width: number;
    height: number;
    maskKey: string;
  } | null>(null);

  const physRef = useRef({
    size: getPetSize(getViewportSize().vw),
    safeBottom: 0,
    x: 24,
    y: 400,
    vx: 0,
    vy: 0,
    // 弹簧驱动的倾斜角与柔和果冻缩放
    angle: 0,
    angleVel: 0,
    scaleX: 1,
    scaleXVel: 0,
    scaleY: 1,
    scaleYVel: 0,
    // 交互与拖拽状态
    pointerId: -1,
    pointerType: 'mouse',
    pointerDown: false,
    dragging: false,
    startClientX: 0,
    startClientY: 0,
    grabOffsetX: 0,
    grabOffsetY: 0,
    samples: [] as VelocitySample[],
    // 鼠标靠近微倾目标角度与连戳计数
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
      // 落脚在文档流文字上时切为文档绝对定位，由浏览器合成器原生随页面零延迟滚动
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
      // 在 React 提交 fixed inset-0 类名之前先同步切至全视口定位，避免 absolute 容器坍缩导致 1 帧消失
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

  const refreshPlatforms = useCallback((force = false) => {
    const now = performance.now();
    if (!force && now - lastPlatformScanRef.current < 120) return;
    lastPlatformScanRef.current = now;
    const { vw, vh } = getViewportSize();
    platformsRef.current = collectTextPlatforms(vw, vh);
  }, []);

  const computeMenuAnchor = useCallback(
    (vp?: { vw: number; vh: number }, preferredPlacement?: MenuPlacement) => {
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
      if (menuEnterRafRef.current !== null) {
        window.cancelAnimationFrame(menuEnterRafRef.current);
      }
      if (menuExitTimerRef.current !== null) {
        window.clearTimeout(menuExitTimerRef.current);
      }
      if (dismissTimerRef.current !== null) {
        window.clearTimeout(dismissTimerRef.current);
      }
    };
  }, [clearLongPressTimer]);

  const closeActionMenu = useCallback((immediate = false) => {
    if (menuEnterRafRef.current !== null) {
      window.cancelAnimationFrame(menuEnterRafRef.current);
      menuEnterRafRef.current = null;
    }
    if (menuExitTimerRef.current !== null) {
      window.clearTimeout(menuExitTimerRef.current);
      menuExitTimerRef.current = null;
    }

    const wasOpen = menuOpenRef.current;
    menuOpenRef.current = false;
    setMenuVisible(false);

    if (immediate || reducedMotionRef.current) {
      setMenuMounted(false);
      return;
    }

    if (wasOpen) {
      menuExitTimerRef.current = window.setTimeout(() => {
        menuExitTimerRef.current = null;
        if (!menuOpenRef.current) {
          setMenuMounted(false);
        }
      }, MENU_EXIT_MS);
    }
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
    if (menuExitTimerRef.current !== null) {
      window.clearTimeout(menuExitTimerRef.current);
      menuExitTimerRef.current = null;
    }
    if (menuEnterRafRef.current !== null) {
      window.cancelAnimationFrame(menuEnterRafRef.current);
      menuEnterRafRef.current = null;
    }

    // 移动端系统 contextmenu 若早于长按定时器触发，提前结束本次指针追踪避免松手误触弹跳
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

    const wasOpen = menuOpenRef.current;
    const next = computeMenuAnchor();
    menuOpenRef.current = true;
    menuPlacementRef.current = next.placement;
    setMenuPlacement(next.placement);
    setMenuMounted(true);

    applyMenuAnchorTransform(next);

    if (wasOpen || reducedMotionRef.current) {
      setMenuVisible(true);
    } else {
      menuEnterRafRef.current = window.requestAnimationFrame(() => {
        menuEnterRafRef.current = null;
        if (menuOpenRef.current) {
          setMenuVisible(true);
        }
      });
    }
  }, [applyMenuAnchorTransform, clearLongPressTimer, computeMenuAnchor]);

  const applyDomTransforms = useCallback(
    (vp?: { vw: number; vh: number }) => {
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

      // 探头躲在头像背面期间隐藏投影，跳出后投影落到下方最近文字或地板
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

  /**
   * 同步菲比在头像背后探头的文档相对坐标与反向圆洞遮罩：
   * 探头态图层采用文档绝对定位随页面原生滚动，零延迟紧贴头像。
   */
  const syncPeekToAvatar = useCallback(
    (posProgress: number, tiltProgress: number, hoverBoost: number, nudge = 0): boolean => {
      const peek = peekRef.current;
      const avatarEl = peek.avatarEl;
      const layerEl = layerRef.current;
      if (!avatarEl || !avatarEl.isConnected || !layerEl) return false;

      const p = physRef.current;
      const rect = avatarEl.getBoundingClientRect();
      if (rect.width < 24) return false;

      const parentEl = layerEl.parentElement;
      const parentRect = parentEl ? parentEl.getBoundingClientRect() : null;
      const originLeft = parentRect ? parentRect.left : -window.scrollX;
      const originTop = parentRect ? parentRect.top : -window.scrollY;
      const maxWidth = parentRect ? Math.ceil(parentRect.width) : getViewportSize().vw;
      const maxHeight = parentRect
        ? Math.ceil(parentRect.height)
        : Math.max(document.documentElement.scrollHeight, getViewportSize().vh);

      const avatarCx = rect.left - originLeft + rect.width * 0.5;
      const avatarCy = rect.top - originTop + rect.height * 0.5;
      const radius = Math.min(rect.width, rect.height) * 0.5;

      const pad = p.size * 1.35;
      const boxLeft = Math.max(0, Math.floor(avatarCx - radius - pad));
      const boxTop = Math.max(0, Math.floor(avatarCy - radius - pad));
      const boxRight = Math.min(maxWidth, Math.ceil(avatarCx + radius + pad));
      const boxBottom = Math.min(maxHeight, Math.ceil(avatarCy + radius + pad));
      const boxWidth = Math.max(1, boxRight - boxLeft);
      const boxHeight = Math.max(1, boxBottom - boxTop);

      const cx = avatarCx - boxLeft;
      const cy = avatarCy - boxTop;
      const maskKey = `${cx.toFixed(1)},${cy.toFixed(1)},${radius.toFixed(1)}`;
      const cached = peekLayerCacheRef.current;

      if (
        !cached ||
        cached.left !== boxLeft ||
        cached.top !== boxTop ||
        cached.width !== boxWidth ||
        cached.height !== boxHeight
      ) {
        layerEl.style.left = `${boxLeft}px`;
        layerEl.style.top = `${boxTop}px`;
        layerEl.style.width = `${boxWidth}px`;
        layerEl.style.height = `${boxHeight}px`;
      }

      if (!cached || cached.maskKey !== maskKey) {
        const inner = Math.max(0, radius - 1.5);
        const outer = radius + 0.8;
        const mask = `radial-gradient(circle at ${cx.toFixed(1)}px ${cy.toFixed(1)}px, transparent ${inner.toFixed(1)}px, black ${outer.toFixed(1)}px)`;
        layerEl.style.maskImage = mask;
        layerEl.style.webkitMaskImage = mask;
      }

      peekLayerCacheRef.current = {
        left: boxLeft,
        top: boxTop,
        width: boxWidth,
        height: boxHeight,
        maskKey,
      };

      const easedPos = easeOutQuart(clamp(posProgress, 0, 1));
      const easedTilt = easeOutQuart(clamp(tiltProgress, 0, 1));
      const arcAngleDeg = 18 + 16 * easedPos;
      const peekAngleRad = (arcAngleDeg * Math.PI) / 180;
      const startDist = radius * 0.56;
      const endDist = radius * 0.9 + p.size * (0.18 + hoverBoost * 0.07) + nudge * 2.5;
      const dist = startDist + (endDist - startDist) * easedPos;
      const targetCx = cx + peek.dir * Math.sin(peekAngleRad) * dist;
      const targetCy = cy - Math.cos(peekAngleRad) * dist;

      const s = 0.9 + 0.1 * easedPos;
      const tiltDeg = peek.dir * (24 * easedTilt + hoverBoost * 3 + nudge * 4.5);
      const tiltRad = (tiltDeg * Math.PI) / 180;

      // 抵消 bodyRef(origin-bottom) 旋转缩放导致的视觉中心偏移，使露头比例精确可控
      p.x = targetCx - p.size * 0.5 - Math.sin(tiltRad) * (p.size * 0.5 * s);
      p.y = targetCy - p.size + Math.cos(tiltRad) * (p.size * 0.5 * s);
      p.scaleX = s;
      p.scaleY = s;
      p.angle = tiltDeg;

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

      // 探头态：清爽的微弧线先快后慢滑出，停稳后偶尔极轻歪头提示可点击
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

      const { vw, vh } = getViewportSize();
      const bounds = getBounds(vw, vh, p.size, p.safeBottom);
      const footInset = getFootInset(p.size);

      let targetAngle = 0;
      let targetScaleX = 1;
      let targetScaleY = 1;
      let needsNextFrame = false;

      if (p.dragging) {
        // 拎起时根据瞬时水平拖速计算摆角，形成布偶悬吊惯性
        const recent = p.samples;
        let instantVx = 0;
        if (recent.length >= 2) {
          const first = recent[0];
          const last = recent[recent.length - 1];
          const spanSec = Math.max(0.012, (last.t - first.t) / 1000);
          instantVx = (last.x - first.x) / spanSec;
        }
        targetAngle = clamp(-instantVx * 0.024, -26, 26);
        targetScaleX = 0.97;
        targetScaleY = 1.035;
        needsNextFrame = true;
      } else {
        // 检查当前站立的文字控件是否依然有效且脚底仍在平台范围内
        let standing = standingRef.current;
        if (standing) {
          const valid = syncStandingRect(standing);
          const standY = standing.top - (p.size - footInset);
          const footX = p.x + p.size * 0.5;
          const onSpan =
            footX >= standing.left - PLATFORM_EDGE_TOLERANCE &&
            footX <= standing.right + PLATFORM_EDGE_TOLERANCE;

          if (!valid || !onSpan || standY < bounds.minY - 6 || standY > bounds.maxY + 2) {
            setStandingSurface(null);
            standing = null;
            if (!valid || standY < bounds.minY - 6) {
              ignorePlatformsUntilFloorRef.current = true;
            } else {
              refreshPlatforms(true);
            }
            if (p.y > bounds.maxY) {
              p.y = bounds.maxY;
            }
          } else {
            p.y = standY;
          }
        }

        const onFloor = !standing && p.y >= bounds.maxY - 0.5 && Math.abs(p.vy) < 1;
        if (onFloor) {
          ignorePlatformsUntilFloorRef.current = false;
        }
        const isGrounded = Boolean(standing) || onFloor;

        if (!isGrounded) {
          const prevFootY = p.y + p.size - footInset;

          p.vy += GRAVITY * dt;
          p.vx *= Math.exp(-0.45 * dt);
          p.x += p.vx * dt;
          p.y += p.vy * dt;

          // 左右墙体弹性碰撞
          if (p.x < bounds.minX) {
            p.x = bounds.minX;
            if (p.vx < -40) {
              const impact = clamp(Math.abs(p.vx) / 1700, 0.04, 0.11);
              p.scaleX = Math.min(p.scaleX, 1 - impact);
              p.scaleY = Math.max(p.scaleY, 1 + impact * 0.75);
              p.angleVel += 125;
              if (Math.abs(p.vx) > 580) {
                speakRandom(720);
              }
            }
            p.vx = Math.abs(p.vx) * WALL_BOUNCE;
          } else if (p.x > bounds.maxX) {
            p.x = bounds.maxX;
            if (p.vx > 40) {
              const impact = clamp(Math.abs(p.vx) / 1700, 0.04, 0.11);
              p.scaleX = Math.min(p.scaleX, 1 - impact);
              p.scaleY = Math.max(p.scaleY, 1 + impact * 0.75);
              p.angleVel -= 125;
              if (Math.abs(p.vx) > 580) {
                speakRandom(720);
              }
            }
            p.vx = -Math.abs(p.vx) * WALL_BOUNCE;
          }

          // 顶部碰撞
          if (p.y < bounds.minY) {
            p.y = bounds.minY;
            if (p.vy < -60) {
              const impact = clamp(Math.abs(p.vy) / 2000, 0.04, 0.1);
              p.scaleX = Math.max(p.scaleX, 1 + impact);
              p.scaleY = Math.min(p.scaleY, 1 - impact * 0.75);
            }
            p.vy = Math.abs(p.vy) * CEILING_BOUNCE;
          }

          // 单向文字平台着陆检测：仅下落时脚底穿过文字顶边才落脚，上升与拖动完全穿透；滚动期间或落脚点滚消失后直接落底
          const allowPlatformLanding =
            !ignorePlatformsUntilFloorRef.current &&
            now - lastScrollAtRef.current > SCROLL_LAND_SUPPRESS_MS;
          let landedOnPlatform = false;
          if (p.vy > 0 && allowPlatformLanding) {
            const nextFootY = p.y + p.size - footInset;
            const footX = p.x + p.size * 0.5;
            const platforms = platformsRef.current;

            for (let i = 0; i < platforms.length; i += 1) {
              const plat = platforms[i];
              const platStandY = plat.top - (p.size - footInset);
              if (platStandY < bounds.minY || platStandY > bounds.maxY - 2) continue;

              if (
                footX >= plat.left - PLATFORM_EDGE_TOLERANCE &&
                footX <= plat.right + PLATFORM_EDGE_TOLERANCE &&
                prevFootY <= plat.top + 8 &&
                nextFootY >= plat.top
              ) {
                p.y = platStandY;
                const impact = Math.abs(p.vy);
                if (impact > 90) {
                  const squash = clamp(impact / 2900, 0.04, 0.15);
                  p.scaleX = 1 + squash;
                  p.scaleY = 1 - squash * 0.76;
                  p.scaleXVel = 0;
                  p.scaleYVel = 0;
                  p.angleVel += clamp(p.vx * 0.12, -100, 100);
                  if (impact > 620) {
                    speakRandom(700);
                  }
                }

                if (impact > 210) {
                  p.vy = -impact * 0.36;
                  p.vx *= 0.88;
                } else {
                  p.vy = 0;
                  setStandingSurface({
                    el: plat.el,
                    leftOffset: plat.leftOffset,
                    rightOffset: plat.rightOffset,
                    topOffset: plat.topOffset,
                    left: plat.left,
                    right: plat.right,
                    top: plat.top,
                    useDocAnchor: !isInFixedOrStickyContext(plat.el),
                  });
                }
                landedOnPlatform = true;
                break;
              }
            }
          }

          // 屏幕地板着陆
          if (!landedOnPlatform && p.y >= bounds.maxY) {
            p.y = bounds.maxY;
            const impact = Math.abs(p.vy);
            if (impact > 90) {
              const squash = clamp(impact / 2900, 0.04, 0.16);
              p.scaleX = 1 + squash;
              p.scaleY = 1 - squash * 0.78;
              p.scaleXVel = 0;
              p.scaleYVel = 0;
              p.angleVel += clamp(p.vx * 0.12, -110, 110);
              if (impact > 620) {
                speakRandom(700);
              }
            }

            if (impact > 140) {
              p.vy = -impact * FLOOR_BOUNCE;
              p.vx *= 0.94;
            } else {
              p.vy = 0;
            }
          }

          // 空中轻微速度拉伸
          const stretch = clamp(Math.abs(p.vy) / 4800, 0, 0.055);
          targetScaleX = 1 - stretch * 0.5;
          targetScaleY = 1 + stretch;
          targetAngle = clamp(p.vx * 0.017, -18, 18);
          needsNextFrame = true;
        } else {
          // 落地或落在文字控件上后的低摩擦冰面滑行
          if (Math.abs(p.vx) > 5) {
            p.x += p.vx * dt;
            p.vx *= Math.exp(-3.4 * dt);
            if (p.x < bounds.minX) {
              p.x = bounds.minX;
              p.vx = Math.abs(p.vx) * WALL_BOUNCE;
            } else if (p.x > bounds.maxX) {
              p.x = bounds.maxX;
              p.vx = -Math.abs(p.vx) * WALL_BOUNCE;
            }

            // 滑行出文字平台边界时自然失足坠落
            if (standing) {
              const footX = p.x + p.size * 0.5;
              if (
                footX < standing.left - PLATFORM_EDGE_TOLERANCE ||
                footX > standing.right + PLATFORM_EDGE_TOLERANCE
              ) {
                setStandingSurface(null);
                refreshPlatforms(true);
              }
            }

            targetAngle = clamp(p.vx * 0.014, -9, 9);
            needsNextFrame = true;
          } else if (p.vx !== 0) {
            p.vx = 0;
          } else {
            // 移动端落地静止若恰好压在右下角悬浮电台主控球下方，自动轻滑让位避免被遮挡无法拖拽
            if (vw < 640 && onFloor && p.x + p.size > vw - 76 && bounds.minX < vw - p.size - 76) {
              p.vx = -220;
              needsNextFrame = true;
            } else {
              targetAngle = p.cursorTilt;
            }
          }
        }
      }

      // 二阶阻尼弹簧更新倾斜角
      const angleStiffness = p.dragging ? 250 : 190;
      const angleDamping = p.dragging ? 15.5 : 14.5;
      p.angleVel += ((targetAngle - p.angle) * angleStiffness - p.angleVel * angleDamping) * dt;
      p.angle += p.angleVel * dt;

      // 二阶阻尼弹簧更新柔和果冻缩放
      const scaleStiffness = 340;
      const scaleDamping = 20;
      p.scaleXVel += ((targetScaleX - p.scaleX) * scaleStiffness - p.scaleXVel * scaleDamping) * dt;
      p.scaleX += p.scaleXVel * dt;
      p.scaleYVel += ((targetScaleY - p.scaleY) * scaleStiffness - p.scaleYVel * scaleDamping) * dt;
      p.scaleY += p.scaleYVel * dt;

      const springsActive =
        Math.abs(targetAngle - p.angle) > 0.08 ||
        Math.abs(p.angleVel) > 0.25 ||
        Math.abs(targetScaleX - p.scaleX) > 0.002 ||
        Math.abs(p.scaleXVel) > 0.01 ||
        Math.abs(targetScaleY - p.scaleY) > 0.002 ||
        Math.abs(p.scaleYVel) > 0.01;

      const vp = { vw, vh };
      applyDomTransforms(vp);

      if (needsNextFrame || springsActive) {
        rafRef.current = window.requestAnimationFrame(stepPhysics);
      } else {
        // 静止收敛后自动休眠 RAF
        p.angle = targetAngle;
        p.angleVel = 0;
        p.scaleX = targetScaleX;
        p.scaleXVel = 0;
        p.scaleY = targetScaleY;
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

  /**
   * 响应用户点击探头中的菲比：撤掉头像遮罩并向前一跃，正式进入全站重力陪伴模式。
   */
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
    // 桌面端跃向右侧 Tarokiki 字标；移动端头像居中在字标正上方，横向速度收敛以稳落字标
    p.vx = peek.dir * (vw < 640 ? 58 : 175);
    p.vy = vw < 640 ? -245 : -290;
    p.scaleX = 0.96;
    p.scaleY = 1.045;
    p.angleVel = peek.dir * 42;
    applyDomTransforms({ vw, vh });
    speakIntro();
    wakeLoop();
  }, [applyDomTransforms, clearNudgeTimer, clearPeekLayer, refreshPlatforms, speakIntro, wakeLoop]);

  /**
   * 收起已激活的菲比：停止语音并播放轻盈退场动画，退回未激活状态（首页/关于页回到头像后待机，其余页面隐藏）。
   */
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

  // 菜单首次挂载到 DOM 时在绘制前同步初始锚点坐标，避免首帧闪烁
  useLayoutEffect(() => {
    if (!menuMounted || !menuAnchorRef.current) return;
    const anchor = computeMenuAnchor(undefined, menuPlacementRef.current);
    applyMenuAnchorTransform(anchor);
  }, [applyMenuAnchorTransform, computeMenuAnchor, menuMounted, menuPlacement]);

  // 菜单展开时监听外部点击与 Escape 键关闭
  useEffect(() => {
    if (!menuMounted) return;

    const handleOutsidePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (target && menuPanelRef.current?.contains(target)) return;
      // 右键再次点击菲比本体时交由 onContextMenu 刷新菜单，避免先关再开闪烁
      if (e.button === 2 && target && bodyRef.current?.contains(target)) return;
      closeActionMenu();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const focusInsideMenu = menuPanelRef.current?.contains(document.activeElement);
      closeActionMenu();
      if (focusInsideMenu) {
        bodyRef.current?.focus();
      }
    };

    window.addEventListener('pointerdown', handleOutsidePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handleOutsidePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [closeActionMenu, menuMounted]);

  // 未召唤前，在首页和关于页的 Tarokiki 头像后探头；召唤后全站陪伴，不再回到头像后
  useEffect(() => {
    reducedMotionRef.current = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    closeActionMenu(true);
    clearLongPressTimer();

    if (summonedRef.current) {
      // 已召唤出来后全站陪伴：切页时若原站立文字被卸载则自然落向新页面文字；补一次延迟刷新覆盖懒加载与 fade-up 落位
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
      // 优先从头像右上方钻出朝向标题；若右侧空间不足则改为左上方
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

      // 探头就位后每隔数秒轻歪一下小脑袋，清爽暗示她可点击互动（头像不在视口内时不唤醒）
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
      // 关于页按需懒加载，等待头像节点挂载完成后再触发探头初始化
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

  // 监听滚动与视口/布局变化：文档流文字由图层原生跟随滚动，这里同步处理进出视口边界与吸顶元素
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
        // 坐着的文字滚出屏幕顶部或消失时，直接掉到最下面，不再中途落脚
        setStandingSurface(null);
        ignorePlatformsUntilFloorRef.current = true;
        p.y = Math.max(bounds.minY, standY);
        applyDomTransforms(vp);
        wakeLoop();
      } else if (standY >= bounds.maxY) {
        // 文字滚出屏幕底部时，菲比留在地板上不随文字消失
        setStandingSurface(null);
        ignorePlatformsUntilFloorRef.current = false;
        p.y = bounds.maxY;
        applyDomTransforms(vp);
      } else {
        p.y = standY;
        if (docAnchoredRef.current) {
          // 常规滚动时文档相对坐标不变，跳过冗余 DOM 写入；仅在动画/重排位移或菜单打开时校准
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
          refreshPlatforms(false);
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

  // 桌面端鼠标靠近时身体微微向光标方向倾斜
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
        // 探头态被用户直接揪出来拖拽时，立刻撤除头像遮罩并切入活跃态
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

    // 仅在松手前 85ms 内仍有移动时赋予抛掷初速度，先停稳再松手则垂直自然下落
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
      aria-label="菲比啾比桌宠"
    >
      {/* 测量移动端底部安全区（如全面屏手势条）高度 */}
      <div
        ref={safeAreaProbeRef}
        aria-hidden="true"
        className="pointer-events-none fixed bottom-0 left-0 w-0"
        style={{ height: 'env(safe-area-inset-bottom, 0px)' }}
      />

      {/* 动态表面投影（自动落在下方最近文字控件或屏幕地板上） */}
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

      {/* 桌宠主体 */}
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
          aria-label={
            isPeeking
              ? '点一下把菲比啾比叫出来'
              : '菲比啾比，可拖拽或点击互动，右键或长按可移除'
          }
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
              src={resolveAsset('images/phoebe-chibi.webp')}
              alt="菲比啾比"
              draggable={false}
              decoding="async"
              className="pointer-events-none h-full w-full object-contain drop-shadow-[0_3px_6px_rgba(61,42,77,0.16)]"
            />
          </div>
        </div>
      </div>

      {/* 活跃态快捷操作气泡（桌面端右键 / 移动端长按触发） */}
      {menuMounted && isActive && !isDismissing && (
        <div
          ref={menuAnchorRef}
          className="pointer-events-none absolute top-0 left-0 z-10 will-change-transform"
        >
          <div
            ref={menuPanelRef}
            role="menu"
            aria-label="菲比啾比操作"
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
                <span>移除菲比</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
