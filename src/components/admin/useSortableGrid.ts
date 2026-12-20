import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type React from 'react';

const DRAG_THRESHOLD_PX = 4;
const FLIP_DURATION_MS = 220;
const SETTLE_DURATION_MS = 190;
const FLIP_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';
const OVERLAY_LIFT_SHADOW =
  '0 22px 44px -14px rgba(164,86,126,0.38), 0 8px 18px -8px rgba(45,32,42,0.14)';
const OVERLAY_SETTLE_SHADOW = '0 4px 12px -4px rgba(184,110,145,0.2)';
const INTERACTIVE_SELECTOR = 'a, input, label, button, textarea, select';

interface SlotRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface DragSession<T extends string> {
  id: T;
  pointerId: number;
  startX: number;
  startY: number;
  grabOffsetX: number;
  grabOffsetY: number;
  width: number;
  height: number;
  currentLeft: number;
  currentTop: number;
  active: boolean;
  settling: boolean;
  slotRects: SlotRect[];
}

export interface ActiveDragOverlay<T extends string> {
  id: T;
  width: number;
  height: number;
}

export interface UseSortableGridOptions<T extends string> {
  items: readonly T[];
  lockedId?: T | null;
  onReorder: (nextItems: T[]) => void;
}

export interface UseSortableGridResult<T extends string> {
  draggingId: T | null;
  overlayItem: ActiveDragOverlay<T> | null;
  overlayRef: React.RefObject<HTMLDivElement | null>;
  registerCard: (id: T, el: HTMLDivElement | null) => void;
  registerHandle: (id: T, el: HTMLButtonElement | null) => void;
  getCardPointerDown: (id: T) => (e: React.PointerEvent<HTMLDivElement>) => void;
  getHandleKeyDown: (id: T, index: number) => (e: React.KeyboardEvent<HTMLButtonElement>) => void;
  snapshotRects: () => void;
}

const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function useSortableGrid<T extends string>({
  items,
  lockedId = null,
  onReorder,
}: UseSortableGridOptions<T>): UseSortableGridResult<T> {
  const [draggingId, setDraggingId] = useState<T | null>(null);
  const [overlayItem, setOverlayItem] = useState<ActiveDragOverlay<T> | null>(null);

  const overlayRef = useRef<HTMLDivElement | null>(null);
  const sessionRef = useRef<DragSession<T> | null>(null);
  const orderRef = useRef<readonly T[]>(items);
  const lockedIdRef = useRef<T | null>(lockedId);
  const onReorderRef = useRef(onReorder);
  const cardElsRef = useRef<Map<T, HTMLDivElement>>(new Map());
  const handleElsRef = useRef<Map<T, HTMLButtonElement>>(new Map());
  const prevRectsRef = useRef<Map<T, DOMRect>>(new Map());
  const animationsRef = useRef<Map<T, Animation>>(new Map());
  const settleAnimRef = useRef<Animation | null>(null);
  const cleanupListenersRef = useRef<(() => void) | null>(null);

  orderRef.current = items;
  lockedIdRef.current = lockedId;
  onReorderRef.current = onReorder;

  const registerCard = useCallback((id: T, el: HTMLDivElement | null) => {
    if (el) cardElsRef.current.set(id, el);
    else cardElsRef.current.delete(id);
  }, []);

  const registerHandle = useCallback((id: T, el: HTMLButtonElement | null) => {
    if (el) handleElsRef.current.set(id, el);
    else handleElsRef.current.delete(id);
  }, []);

  // 读取包含进行中 WAAPI 位移的视觉矩形，确保快速连续换位时无跳变
  const snapshotRects = useCallback(() => {
    const rects = new Map<T, DOMRect>();
    for (const id of orderRef.current) {
      const el = cardElsRef.current.get(id);
      if (el) rects.set(id, el.getBoundingClientRect());
    }
    prevRectsRef.current = rects;
  }, []);

  const captureSlotRects = useCallback((): SlotRect[] => {
    // 若上一轮 FLIP 动画尚未结束，先结束以读取真实静止槽位矩形
    for (const anim of animationsRef.current.values()) anim.cancel();
    animationsRef.current.clear();

    const sx = window.scrollX;
    const sy = window.scrollY;
    const rects: SlotRect[] = [];
    for (const id of orderRef.current) {
      const el = cardElsRef.current.get(id);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      rects.push({
        left: r.left + sx,
        top: r.top + sy,
        right: r.right + sx,
        bottom: r.bottom + sy,
      });
    }
    return rects;
  }, []);

  const stopTracking = useCallback(() => {
    cleanupListenersRef.current?.();
    cleanupListenersRef.current = null;
    document.body.style.userSelect = '';
    document.body.style.cursor = '';
  }, []);

  const clearOverlay = useCallback(() => {
    if (settleAnimRef.current) {
      settleAnimRef.current.cancel();
      settleAnimRef.current = null;
    }
    sessionRef.current = null;
    setDraggingId(null);
    setOverlayItem(null);
  }, []);

  const applyReorder = useCallback(
    (fromIdx: number, toIdx: number) => {
      const order = orderRef.current;
      if (
        fromIdx === -1 ||
        toIdx === -1 ||
        fromIdx === toIdx ||
        toIdx >= order.length ||
        order[toIdx] === lockedIdRef.current
      ) {
        return;
      }
      snapshotRects();
      const next = [...order];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      orderRef.current = next;
      onReorderRef.current(next);
    },
    [snapshotRects],
  );

  // 在浮层首次挂载时同步写入起始 transform，避免首帧闪回 (0, 0)
  useLayoutEffect(() => {
    const el = overlayRef.current;
    const session = sessionRef.current;
    if (!overlayItem || !el || !session) return;
    el.style.transform = `translate3d(${session.currentLeft}px, ${session.currentTop}px, 0) scale(1.02)`;
  }, [overlayItem]);

  useLayoutEffect(() => {
    const prevRects = prevRectsRef.current;
    if (prevRects.size === 0) return;
    prevRectsRef.current = new Map();

    if (prefersReducedMotion()) return;

    const session = sessionRef.current;
    const activeDragId = session?.active && !session.settling ? session.id : null;

    // 先取消旧动画再读取最终布局矩形，避免将进行中位移误算为静止位置
    for (const id of items) {
      if (id === activeDragId) continue;
      const prevAnim = animationsRef.current.get(id);
      if (prevAnim) {
        prevAnim.cancel();
        animationsRef.current.delete(id);
      }
    }

    for (const id of items) {
      if (id === activeDragId) continue;
      const el = cardElsRef.current.get(id);
      const prev = prevRects.get(id);
      if (!el || !prev) continue;
      const next = el.getBoundingClientRect();
      const dx = prev.left - next.left;
      const dy = prev.top - next.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;

      const anim = el.animate(
        [
          { transform: `translate3d(${dx}px, ${dy}px, 0)` },
          { transform: 'translate3d(0, 0, 0)' },
        ],
        { duration: FLIP_DURATION_MS, easing: FLIP_EASING },
      );
      animationsRef.current.set(id, anim);
      const cleanup = () => {
        if (animationsRef.current.get(id) === anim) {
          animationsRef.current.delete(id);
        }
      };
      anim.onfinish = cleanup;
      anim.oncancel = cleanup;
    }
  }, [items]);

  useEffect(() => {
    const animations = animationsRef.current;
    return () => {
      stopTracking();
      for (const anim of animations.values()) anim.cancel();
      animations.clear();
      if (settleAnimRef.current) {
        settleAnimRef.current.cancel();
        settleAnimRef.current = null;
      }
    };
  }, [stopTracking]);

  const getCardPointerDown = useCallback(
    (id: T) => (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      if (id === lockedIdRef.current) return;
      const target = e.target as HTMLElement | null;
      const isHandle = Boolean(target?.closest('[data-drag-handle="true"]'));
      // 触屏端仅从手柄起拖，避免影响页面正常上下滚动
      if (e.pointerType === 'touch' && !isHandle) return;
      if (!isHandle && target?.closest(INTERACTIVE_SELECTOR)) return;

      const cardEl = cardElsRef.current.get(id);
      if (!cardEl) return;

      stopTracking();
      // 若上一张卡片仍在落位动画中，先彻底卸载旧浮层再启动新会话
      if (settleAnimRef.current || sessionRef.current?.settling) {
        clearOverlay();
      }

      const rect = cardEl.getBoundingClientRect();
      const startImmediately = isHandle && e.pointerType === 'touch';
      if (startImmediately) e.preventDefault();

      const session: DragSession<T> = {
        id,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        grabOffsetX: e.clientX - rect.left,
        grabOffsetY: e.clientY - rect.top,
        width: rect.width,
        height: rect.height,
        currentLeft: rect.left,
        currentTop: rect.top,
        active: false,
        settling: false,
        slotRects: [],
      };
      sessionRef.current = session;

      const activateSession = (current: DragSession<T>) => {
        current.active = true;
        current.slotRects = captureSlotRects();
        document.body.style.userSelect = 'none';
        document.body.style.cursor = 'grabbing';
        setDraggingId(current.id);
        setOverlayItem({ id: current.id, width: current.width, height: current.height });
      };

      if (startImmediately) {
        activateSession(session);
      }

      const onPointerMove = (ev: PointerEvent) => {
        const current = sessionRef.current;
        if (!current || current.pointerId !== ev.pointerId || current.settling) return;

        if (!current.active) {
          if (Math.hypot(ev.clientX - current.startX, ev.clientY - current.startY) < DRAG_THRESHOLD_PX) {
            return;
          }
          activateSession(current);
        }

        ev.preventDefault();
        const left = ev.clientX - current.grabOffsetX;
        const top = ev.clientY - current.grabOffsetY;
        current.currentLeft = left;
        current.currentTop = top;

        if (overlayRef.current) {
          overlayRef.current.style.transform = `translate3d(${left}px, ${top}px, 0) scale(1.02)`;
        }

        // 以文档坐标匹配起拖时缓存的静止槽位矩形，避免换位后发生回弹抖动
        const centerX = left + current.width / 2 + window.scrollX;
        const centerY = top + current.height / 2 + window.scrollY;
        const currentIdx = orderRef.current.indexOf(current.id);
        const targetIdx = current.slotRects.findIndex(
          (r) => centerX >= r.left && centerX <= r.right && centerY >= r.top && centerY <= r.bottom,
        );
        if (targetIdx !== -1 && targetIdx !== currentIdx) {
          applyReorder(currentIdx, targetIdx);
        }
      };

      const endDrag = (ev: PointerEvent, cancelled: boolean) => {
        const current = sessionRef.current;
        if (!current || current.pointerId !== ev.pointerId) return;
        stopTracking();

        const overlayEl = overlayRef.current;
        const slotEl = cardElsRef.current.get(current.id);
        if (!current.active || cancelled || !overlayEl || !slotEl || prefersReducedMotion()) {
          clearOverlay();
          return;
        }

        const slotRect = slotEl.getBoundingClientRect();
        current.settling = true;
        const anim = overlayEl.animate(
          [
            {
              transform: `translate3d(${current.currentLeft}px, ${current.currentTop}px, 0) scale(1.02)`,
              boxShadow: OVERLAY_LIFT_SHADOW,
            },
            {
              transform: `translate3d(${slotRect.left}px, ${slotRect.top}px, 0) scale(1)`,
              boxShadow: OVERLAY_SETTLE_SHADOW,
            },
          ],
          {
            duration: SETTLE_DURATION_MS,
            easing: FLIP_EASING,
            fill: 'forwards',
          },
        );
        settleAnimRef.current = anim;
        const finishSettle = () => {
          if (settleAnimRef.current === anim) {
            settleAnimRef.current = null;
            sessionRef.current = null;
            setDraggingId(null);
            setOverlayItem(null);
          }
        };
        void anim.finished.then(finishSettle, finishSettle);
      };

      const onPointerUp = (ev: PointerEvent) => endDrag(ev, false);
      const onPointerCancel = (ev: PointerEvent) => endDrag(ev, true);

      window.addEventListener('pointermove', onPointerMove, { passive: false });
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerCancel);
      cleanupListenersRef.current = () => {
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerCancel);
      };
    },
    [applyReorder, captureSlotRects, clearOverlay, stopTracking],
  );

  const getHandleKeyDown = useCallback(
    (id: T, index: number) => (e: React.KeyboardEvent<HTMLButtonElement>) => {
      if (id === lockedIdRef.current) return;
      const order = orderRef.current;
      let targetIndex = -1;
      if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') targetIndex = index - 1;
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') targetIndex = index + 1;
      if (targetIndex < 0 || targetIndex >= order.length || order[targetIndex] === lockedIdRef.current) {
        return;
      }

      e.preventDefault();
      applyReorder(index, targetIndex);
      requestAnimationFrame(() => {
        handleElsRef.current.get(id)?.focus();
      });
    },
    [applyReorder],
  );

  return {
    draggingId,
    overlayItem,
    overlayRef,
    registerCard,
    registerHandle,
    getCardPointerDown,
    getHandleKeyDown,
    snapshotRects,
  };
}
