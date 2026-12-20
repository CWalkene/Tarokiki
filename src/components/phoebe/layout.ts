import type { TextPlatform } from '../../utils/textPlatforms';
import type { ViewportSize } from '../../utils/viewport';
import {
  MENU_ABOVE_MIN_Y,
  MENU_GAP_PX,
  MENU_HALF_WIDTH_SAFE,
  PLATFORM_EDGE_TOLERANCE,
  clamp,
  type MenuPlacement,
  type PetPhysicsState,
  type StandingSurface,
} from './constants';

export function readSafeBottomHeight(probe: HTMLDivElement | null): number {
  if (!probe) return 0;
  const h = probe.getBoundingClientRect().height;
  return Number.isFinite(h) ? Math.max(0, Math.round(h)) : 0;
}

export function getLayerDocOrigin(layerEl: HTMLDivElement | null): { left: number; top: number } {
  const parentEl = layerEl?.parentElement;
  if (parentEl) {
    const parentRect = parentEl.getBoundingClientRect();
    return { left: parentRect.left, top: parentRect.top };
  }
  return { left: -window.scrollX, top: -window.scrollY };
}

export function computePhoebeMenuAnchor(
  phys: Pick<PetPhysicsState, 'x' | 'y' | 'size'>,
  vp: ViewportSize,
  preferredPlacement?: MenuPlacement,
): { x: number; y: number; placement: MenuPlacement } {
  const { vw, vh } = vp;
  const placement: MenuPlacement =
    preferredPlacement ?? (phys.y >= MENU_ABOVE_MIN_Y ? 'above' : 'below');
  const maxAnchorX = Math.max(MENU_HALF_WIDTH_SAFE, vw - MENU_HALF_WIDTH_SAFE);
  const x = clamp(phys.x + phys.size * 0.5, MENU_HALF_WIDTH_SAFE, maxAnchorX);
  const y =
    placement === 'above'
      ? clamp(phys.y - MENU_GAP_PX, 48, Math.max(48, vh - 12))
      : clamp(phys.y + phys.size + 8, 12, Math.max(12, vh - 52));
  return { x, y, placement };
}

export function computeShadowSurfaceY(
  footX: number,
  footY: number,
  floorSurfaceY: number,
  standing: StandingSurface | null,
  platforms: TextPlatform[],
): number {
  if (standing) {
    return standing.top;
  }
  let surfaceY = floorSurfaceY;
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
  return surfaceY;
}

export function findReadyAvatarElement(): HTMLElement | null {
  const el = document.querySelector<HTMLElement>('[data-tarokiki-avatar="true"]');
  if (!el) return null;
  const rect = el.getBoundingClientRect();
  return rect.width >= 24 ? el : null;
}

export function computePeekDirection(
  avatarRect: DOMRect,
  petSize: number,
  vw: number,
): -1 | 1 {
  const cx = avatarRect.left + avatarRect.width * 0.5;
  const radius = Math.min(avatarRect.width, avatarRect.height) * 0.5;
  return cx + radius + petSize * 0.65 > vw - 16 ? -1 : 1;
}

export function releasePointerCaptureSafe(el: Element | null, pointerId: number): void {
  if (!el || pointerId === -1 || !el.hasPointerCapture?.(pointerId)) return;
  try {
    el.releasePointerCapture(pointerId);
  } catch {
    // 忽略已释放的指针捕获
  }
}

export function triggerPhoebeHaptic(ms: number): void {
  try {
    navigator.vibrate?.(ms);
  } catch {
    // 忽略不支持触觉反馈的浏览器
  }
}
