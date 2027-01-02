import React, { useEffect, useRef, useState } from 'react';
import {
  useAnimatedMount,
  useModalDialogLightDismiss,
  useModalDialogSync,
} from '../../hooks/useOverlay';

const MOTION_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';
const ENTER_DURATION_MS = 320;
const EXIT_DURATION_MS = 260;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

interface AnimatedPresenceProps<T> {
  value: T | null | undefined;
  children: (value: NonNullable<T>) => React.ReactNode;
  className?: string;
  offsetPx?: number;
  enterDurationMs?: number;
  exitDurationMs?: number;
}

/**
 * 轻量挂载/卸载动画容器：保留最后一份非空数据完成下沉淡出后再卸载。
 */
export function AnimatedPresence<T>({
  value,
  children,
  className = '',
  offsetPx = 10,
  enterDurationMs = ENTER_DURATION_MS,
  exitDurationMs = EXIT_DURATION_MS,
}: AnimatedPresenceProps<T>): React.ReactElement | null {
  const isOpen = value !== null && value !== undefined && value !== false;
  const [cachedValue, setCachedValue] = useState<NonNullable<T> | null>(
    isOpen ? (value as NonNullable<T>) : null,
  );
  const [mounted, setMounted] = useState(isOpen);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const animSeqRef = useRef(0);

  useEffect(() => {
    if (isOpen) {
      setCachedValue(value as NonNullable<T>);
      setMounted(true);
    }
  }, [isOpen, value]);

  useEffect(() => {
    if (!mounted) return;
    const el = containerRef.current;
    if (!el) return;

    const seq = ++animSeqRef.current;
    if (prefersReducedMotion() || typeof el.animate !== 'function') {
      if (!isOpen) {
        setMounted(false);
        setCachedValue(null);
      }
      return;
    }

    const anim = el.animate(
      isOpen
        ? [
            { opacity: 0, translate: `0 ${offsetPx}px` },
            { opacity: 1, translate: '0 0' },
          ]
        : [
            { opacity: 1, translate: '0 0' },
            { opacity: 0, translate: `0 ${offsetPx}px` },
          ],
      {
        duration: isOpen ? enterDurationMs : exitDurationMs,
        easing: MOTION_EASING,
        fill: 'forwards',
      },
    );

    anim.finished
      .then(() => {
        if (animSeqRef.current !== seq) return;
        if (isOpen) {
          el.style.opacity = '';
          el.style.translate = '';
        } else {
          setMounted(false);
          setCachedValue(null);
        }
      })
      .catch(() => {
        // 快速切换打断动画时忽略
      });

    return () => {
      anim.cancel();
    };
  }, [enterDurationMs, exitDurationMs, isOpen, mounted, offsetPx]);

  if (!mounted || cachedValue === null) return null;

  return (
    <div
      ref={containerRef}
      className={`${className} ${isOpen ? '' : 'pointer-events-none'}`}
    >
      {children(cachedValue)}
    </div>
  );
}

interface AnimatedModalProps<T> {
  value: T | null;
  onClose: () => void;
  ariaLabel?: string;
  children: (value: T) => React.ReactNode;
  maxWidthClass?: string;
}

/**
 * 复用站点 MergeLeaderboardModal 同款原生 <dialog> 淡入上浮 / 下沉淡出动画。
 */
export function AnimatedModal<T>({
  value,
  onClose,
  ariaLabel,
  children,
  maxWidthClass = 'max-w-md',
}: AnimatedModalProps<T>): React.ReactElement | null {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const isOpen = value !== null;
  const lastValueRef = useRef<T | null>(value);
  if (isOpen) {
    lastValueRef.current = value;
  }
  const reduced = prefersReducedMotion();
  const { mounted, visible } = useAnimatedMount(isOpen, {
    exitMs: reduced ? 120 : EXIT_DURATION_MS,
    doubleRaf: true,
  });
  const closingByEffectRef = useModalDialogSync(dialogRef, mounted);
  const lightDismissHandlers = useModalDialogLightDismiss(onClose);

  const displayValue = isOpen ? value : lastValueRef.current;
  if (!mounted || displayValue === null) return null;

  return (
    <dialog
      ref={dialogRef}
      aria-label={ariaLabel}
      data-visible={visible ? 'true' : 'false'}
      {...({ closedby: 'any' } as React.DialogHTMLAttributes<HTMLDialogElement>)}
      {...lightDismissHandlers}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClose={() => {
        if (!closingByEffectRef.current && isOpen) {
          onClose();
        }
      }}
      className={`site-modal-dialog m-auto hidden w-[calc(100vw-2rem)] overflow-visible border-0 bg-transparent p-0 text-inherit outline-none open:block ${maxWidthClass} ${
        isOpen ? '' : 'pointer-events-none'
      }`}
    >
      {children(displayValue)}
    </dialog>
  );
}
