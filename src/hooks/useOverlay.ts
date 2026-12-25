import { useEffect, useLayoutEffect, useRef, useState } from 'react';

interface AnimatedMountOptions {
  exitMs: number;
  doubleRaf?: boolean;
  immediate?: boolean;
}

export function useAnimatedMount(
  open: boolean,
  { exitMs, doubleRaf = false, immediate = false }: AnimatedMountOptions,
): { mounted: boolean; visible: boolean } {
  const [mounted, setMounted] = useState(open);
  const [visible, setVisible] = useState(false);
  const mountedRef = useRef(open);
  const exitTimerRef = useRef<number | null>(null);
  mountedRef.current = mounted;

  useEffect(() => {
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }

    if (open) {
      setMounted(true);
      if (immediate) {
        setVisible(true);
        return;
      }
      let raf2: number | null = null;
      const raf1 = window.requestAnimationFrame(() => {
        if (doubleRaf) {
          raf2 = window.requestAnimationFrame(() => {
            setVisible(true);
          });
        } else {
          setVisible(true);
        }
      });
      return () => {
        window.cancelAnimationFrame(raf1);
        if (raf2 !== null) window.cancelAnimationFrame(raf2);
      };
    }

    setVisible(false);
    if (!mountedRef.current) return;
    if (immediate) {
      setMounted(false);
      return;
    }

    exitTimerRef.current = window.setTimeout(() => {
      setMounted(false);
      exitTimerRef.current = null;
    }, exitMs);

    return () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
    };
  }, [doubleRaf, exitMs, immediate, open]);

  return { mounted, visible };
}

interface DismissableLayerOptions {
  enabled: boolean;
  onEscape?: () => void;
  preventDefaultOnEscape?: boolean;
  onPointerDownOutside?: (event: PointerEvent) => void;
  isInside?: (target: Node | null, event: PointerEvent) => boolean;
}

export function useDismissableLayer({
  enabled,
  onEscape,
  preventDefaultOnEscape = false,
  onPointerDownOutside,
  isInside,
}: DismissableLayerOptions): void {
  const handlersRef = useRef({
    onEscape,
    preventDefaultOnEscape,
    onPointerDownOutside,
    isInside,
  });
  handlersRef.current = {
    onEscape,
    preventDefaultOnEscape,
    onPointerDownOutside,
    isInside,
  };

  useEffect(() => {
    if (!enabled) return;

    const handlePointerDown = (event: PointerEvent) => {
      const { onPointerDownOutside: onOutside, isInside: checkInside } = handlersRef.current;
      if (!onOutside) return;
      const target = event.target as Node | null;
      if (checkInside?.(target, event)) return;
      onOutside(event);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const { onEscape: handleEscape, preventDefaultOnEscape: shouldPrevent } =
        handlersRef.current;
      if (!handleEscape) return;
      if (shouldPrevent) event.preventDefault();
      handleEscape();
    };

    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [enabled]);
}

function isPointOutsideDialog(event: React.PointerEvent<HTMLDialogElement>): boolean {
  const rect = event.currentTarget.getBoundingClientRect();
  return (
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom
  );
}

/**
 * 同步原生 <dialog> 的 showModal() / close() 生命周期，配合 useAnimatedMount 完成退场动画。
 */
export function useModalDialogSync(
  dialogRef: React.RefObject<HTMLDialogElement | null>,
  active: boolean,
): React.MutableRefObject<boolean> {
  const closingByEffectRef = useRef(false);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!active || !dialog) return;
    closingByEffectRef.current = false;
    if (!dialog.open) {
      dialog.showModal();
    }
    return () => {
      if (dialog.open) {
        closingByEffectRef.current = true;
        dialog.close();
      }
    };
  }, [active, dialogRef]);

  return closingByEffectRef;
}

/**
 * 为原生 <dialog closedby="any"> 提供 Safari 轻关闭回退（按下与抬起均在对话框外才触发关闭）。
 */
export function useModalDialogLightDismiss(onRequestClose: () => void) {
  const pressedOutsideRef = useRef(false);

  return {
    onPointerDown: (event: React.PointerEvent<HTMLDialogElement>) => {
      if ('closedBy' in HTMLDialogElement.prototype) return;
      pressedOutsideRef.current = isPointOutsideDialog(event);
    },
    onPointerUp: (event: React.PointerEvent<HTMLDialogElement>) => {
      if ('closedBy' in HTMLDialogElement.prototype) return;
      const shouldClose = pressedOutsideRef.current && isPointOutsideDialog(event);
      pressedOutsideRef.current = false;
      if (shouldClose) {
        onRequestClose();
      }
    },
    onPointerCancel: () => {
      pressedOutsideRef.current = false;
    },
  };
}
