import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAnimatedMount, useDismissableLayer } from '../../hooks/useOverlay';

const MOTION_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';
const ENTER_DURATION_MS = 320;
const MODAL_OVERLAY_ENTER_MS = 240;
const MODAL_DIALOG_ENTER_MS = 340;
const EXIT_DURATION_MS = 210;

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
  children: (value: T) => React.ReactNode;
  maxWidthClass?: string;
}

/**
 * 复用站点 MergeLeaderboardModal 同款遮罩与对话框淡入上浮 / 下沉淡出动画。
 */
export function AnimatedModal<T>({
  value,
  onClose,
  children,
  maxWidthClass = 'max-w-md',
}: AnimatedModalProps<T>): React.ReactElement | null {
  const isOpen = value !== null;
  const lastValueRef = useRef<T | null>(value);
  if (isOpen) {
    lastValueRef.current = value;
  }
  const reduced = prefersReducedMotion();
  const { mounted, visible } = useAnimatedMount(isOpen, {
    exitMs: EXIT_DURATION_MS,
    doubleRaf: true,
    immediate: reduced,
  });

  useDismissableLayer({
    enabled: isOpen,
    onEscape: onClose,
    preventDefaultOnEscape: true,
  });

  const displayValue = isOpen ? value : lastValueRef.current;
  if (!mounted || displayValue === null) return null;

  const modalNode = (
    <div
      role="presentation"
      onClick={onClose}
      className={`fixed inset-0 z-50 flex items-center justify-center bg-[rgba(61,42,77,0.28)] p-4 backdrop-blur-[4px] ${
        isOpen ? '' : 'pointer-events-none'
      }`}
      style={{
        opacity: visible ? 1 : 0,
        transition: reduced
          ? 'none'
          : `opacity ${isOpen ? MODAL_OVERLAY_ENTER_MS : EXIT_DURATION_MS}ms ${MOTION_EASING}`,
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className={`w-full ${maxWidthClass}`}
        style={{
          opacity: visible ? 1 : 0,
          translate: visible ? '0 0' : '0 14px',
          transition: reduced
            ? 'none'
            : `opacity ${isOpen ? MODAL_DIALOG_ENTER_MS : EXIT_DURATION_MS}ms ${MOTION_EASING}, translate ${isOpen ? MODAL_DIALOG_ENTER_MS : EXIT_DURATION_MS}ms ${MOTION_EASING}`,
        }}
      >
        {children(displayValue)}
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}
