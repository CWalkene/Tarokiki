import { getViewportSize } from '../../utils/viewport';
import {
  clamp,
  easeOutQuart,
  type PeekLayerCache,
  type PeekState,
  type PetPhysicsState,
} from './constants';

export interface SyncPeekParams {
  peek: PeekState;
  layerEl: HTMLDivElement | null;
  phys: PetPhysicsState;
  cache: PeekLayerCache | null;
  posProgress: number;
  tiltProgress: number;
  hoverBoost: number;
  nudge?: number;
}

// 同步菲比在头像背后探头的文档相对坐标与反向圆洞遮罩
export function computeAndApplyPeekLayer({
  peek,
  layerEl,
  phys: p,
  cache: cached,
  posProgress,
  tiltProgress,
  hoverBoost,
  nudge = 0,
}: SyncPeekParams): { ok: boolean; nextCache: PeekLayerCache | null } {
  const avatarEl = peek.avatarEl;
  if (!avatarEl || !avatarEl.isConnected || !layerEl) {
    return { ok: false, nextCache: cached };
  }

  const rect = avatarEl.getBoundingClientRect();
  if (rect.width < 24) {
    return { ok: false, nextCache: cached };
  }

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

  const nextCache: PeekLayerCache = {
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

  return { ok: true, nextCache };
}
