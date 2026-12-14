export interface VelocitySample {
  x: number;
  y: number;
  t: number;
}

export interface StandingSurface {
  el: HTMLElement;
  leftOffset: number;
  rightOffset: number;
  topOffset: number;
  left: number;
  right: number;
  top: number;
  useDocAnchor: boolean;
}

export type PetPhase = 'hidden' | 'peeking' | 'active';
export type MenuPlacement = 'above' | 'below';

export interface PeekState {
  phase: PetPhase;
  startTime: number;
  avatarEl: HTMLElement | null;
  dir: -1 | 1;
  hovered: boolean;
  hoverBoost: number;
  emergeDone: boolean;
  nudgeStartTime: number;
}

export interface PeekLayerCache {
  left: number;
  top: number;
  width: number;
  height: number;
  maskKey: string;
}

export interface PetPhysicsState {
  size: number;
  safeBottom: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  angleVel: number;
  scaleX: number;
  scaleXVel: number;
  scaleY: number;
  scaleYVel: number;
  pointerId: number;
  pointerType: string;
  pointerDown: boolean;
  dragging: boolean;
  startClientX: number;
  startClientY: number;
  grabOffsetX: number;
  grabOffsetY: number;
  samples: VelocitySample[];
  cursorTilt: number;
  lastTapAt: number;
  tapCombo: number;
}

export const DESKTOP_SIZE = 116;
export const TABLET_SIZE = 104;
export const MOBILE_SIZE = 86;
export const DRAG_THRESHOLD_PX = 5;
export const TOUCH_DRAG_THRESHOLD_PX = 8;
export const LONG_PRESS_MS = 450;
export const MENU_EXIT_MS = 180;
export const MENU_HALF_WIDTH_SAFE = 68;
export const MENU_ABOVE_MIN_Y = 58;
export const MENU_GAP_PX = 10;
export const DISMISS_ANIM_MS = 240;
export const GRAVITY = 2450;
export const MAX_THROW_SPEED = 1650;
export const WALL_BOUNCE = 0.78;
export const CEILING_BOUNCE = 0.72;
export const FLOOR_BOUNCE = 0.62;
export const CURSOR_REACT_RADIUS = 240;
export const PEEK_EMERGE_MS = 520;
export const PEEK_TILT_LAG_MS = 55;
export const PEEK_NUDGE_INTERVAL_MS = 4500;
export const PEEK_NUDGE_DURATION_MS = 540;
export const PEEK_INIT_DELAY_MS = 220;
export const PLATFORM_EDGE_TOLERANCE = 10;
export const SCROLL_LAND_SUPPRESS_MS = 240;
export const PLATFORM_SCAN_MIN_INTERVAL_MS = 120;
export const DRAG_SCROLL_PLATFORM_SCAN_MS = 280;
export const AVATAR_PEEK_ROUTES = new Set(['/', '/about']);

export { clamp } from '../../utils/random';

export function easeOutQuart(t: number): number {
  return 1 - Math.pow(1 - t, 4);
}

export function getPetSize(vw: number): number {
  if (vw < 640) return MOBILE_SIZE;
  if (vw < 1024) return TABLET_SIZE;
  return DESKTOP_SIZE;
}

export function getFootInset(size: number): number {
  return Math.round(size * 0.045);
}

export function getBounds(vw: number, vh: number, size: number, safeBottom: number) {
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

export function syncStandingRect(surface: StandingSurface): boolean {
  if (!surface.el.isConnected) return false;
  const rect = surface.el.getBoundingClientRect();
  if (rect.width < 12 || rect.height < 8) return false;
  surface.left = rect.left + surface.leftOffset;
  surface.right = rect.left + surface.rightOffset;
  surface.top = rect.top + surface.topOffset;
  return true;
}

export function isInFixedOrStickyContext(el: HTMLElement): boolean {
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
