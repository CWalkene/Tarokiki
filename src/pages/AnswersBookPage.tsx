import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { BookPageCurl, type BookPageCurlHandle } from '../features/answers-book/BookPageCurl';
import { StarSparkle } from '../components/ui/EditorialOrnaments';
import { useLocale } from '../context/LocaleContext';
import {
  ANSWER_ENTRIES,
  AnswerDeck,
  type AnswerEntry,
  type AnswerTone,
  formatBookPage,
} from '../features/answers-book/answersBookData';
import {
  playAnswerRevealSound,
  playBookCloseSound,
  playBookTouchSound,
  playPageFlipSound,
  releaseAnswersBookAudioSession,
  warmUpAnswersBookAudio,
} from '../audio/answersBookAudio';
import { wrapBalancedText } from '../lib/balancedWrap';
import '../styles/answers-book.css';

interface TurnLeaf {
  id: number;
  delayMs: number;
  durationMs: number;
  page: number;
}

type CoverState = 'closed' | 'opening' | 'opened' | 'closing';

const MUTED_STORAGE_KEY = 'tarokiki-answers-book-muted-v1';
const HOLD_THRESHOLD_MS = 300;
const DRAG_SLOP_PX = 10;
const VERTICAL_CANCEL_PX = 22;
const FLICK_MIN_DISTANCE_PX = 28;
const FLICK_VELOCITY_PX_PER_MS = 0.32;
const VELOCITY_WINDOW_MS = 120;
const COVER_HOLD_TILT_DEG = 12;
const COVER_MAX_DRAG_DEG = 68;
const COVER_OPEN_MS = 380;
const COVER_CLOSE_MS = 420;
const REDUCED_REVEAL_MS = 480;

interface PointerSample {
  x: number;
  t: number;
}

interface ActiveGesture {
  pointerId: number;
  kind: 'cover' | 'page';
  rect: DOMRect;
  target: HTMLElement;
  startX: number;
  startY: number;
  downTime: number;
  mode: 'hold' | 'drag';
  dragBaseProgress: number;
  currentProgress: number;
  samples: PointerSample[];
}

// 打开封面后哗啦啦连翻 12 张纸页（封面与内页同速起步，前段疾速拨页，尾段渐慢刹车停格）
const OPEN_LEAF_TIMELINE: readonly { delayMs: number; durationMs: number }[] = [
  { delayMs: 95, durationMs: 360 },
  { delayMs: 170, durationMs: 360 },
  { delayMs: 245, durationMs: 370 },
  { delayMs: 325, durationMs: 380 },
  { delayMs: 410, durationMs: 390 },
  { delayMs: 500, durationMs: 410 },
  { delayMs: 600, durationMs: 430 },
  { delayMs: 710, durationMs: 460 },
  { delayMs: 835, durationMs: 500 },
  { delayMs: 980, durationMs: 550 },
  { delayMs: 1150, durationMs: 610 },
  { delayMs: 1355, durationMs: 680 },
];

// 再翻一页：折角扫向左书脊盖住旧页后，无缝接力连翻 8 张过渡页落定新答案
const NEXT_LEAF_TIMELINE: readonly { delayMs: number; durationMs: number }[] = [
  { delayMs: 40, durationMs: 360 },
  { delayMs: 120, durationMs: 360 },
  { delayMs: 205, durationMs: 375 },
  { delayMs: 300, durationMs: 400 },
  { delayMs: 405, durationMs: 435 },
  { delayMs: 530, durationMs: 480 },
  { delayMs: 675, durationMs: 540 },
  { delayMs: 845, durationMs: 620 },
];

function readInitialMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function pickDistinctPage(prevPage: number): number {
  const idx = Math.floor(Math.random() * ANSWER_ENTRIES.length);
  const next = ANSWER_ENTRIES[idx].page;
  return next === prevPage
    ? ANSWER_ENTRIES[(idx + 1) % ANSWER_ENTRIES.length].page
    : next;
}

function getAnswerSizeClass(text: string, isEn: boolean): string {
  if (isEn) {
    if (text.length <= 16) return 'font-display max-w-[18ch] text-[30px] leading-[1.28] italic font-medium sm:text-[44px]';
    if (text.length <= 30) return 'font-display max-w-[24ch] text-[24px] leading-[1.35] italic font-medium sm:text-[34px]';
    return 'font-display max-w-[30ch] text-[21px] leading-[1.42] italic font-medium sm:text-[28px]';
  }
  if (text.length <= 5) return 'font-editorial-cn max-w-[12ch] text-[38px] leading-[1.3] font-semibold tracking-[0.08em] sm:max-w-none sm:text-[56px]';
  if (text.length <= 9) return 'font-editorial-cn max-w-[14ch] text-[30px] leading-[1.38] font-semibold tracking-[0.06em] sm:max-w-none sm:text-[42px]';
  return 'font-editorial-cn max-w-[18ch] text-[24px] leading-[1.48] font-semibold tracking-[0.05em] sm:max-w-none sm:text-[31px]';
}

let textMeasureCanvas: HTMLCanvasElement | null = null;

function getTextMeasureContext(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (!textMeasureCanvas) {
    textMeasureCanvas = document.createElement('canvas');
  }
  return textMeasureCanvas.getContext('2d');
}

const BalancedParagraph: React.FC<{
  text: string;
  shown: boolean;
  className: string;
}> = ({ text, shown, className }) => {
  const ref = useRef<HTMLParagraphElement | null>(null);
  const [lines, setLines] = useState<string[]>([text]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;

    const recompute = () => {
      const style = window.getComputedStyle(el);
      const padLeft = parseFloat(style.paddingLeft) || 0;
      const padRight = parseFloat(style.paddingRight) || 0;
      const innerWidth = el.clientWidth - padLeft - padRight;
      const ctx = getTextMeasureContext();
      if (innerWidth <= 0 || !ctx) {
        setLines((prev) => (prev.length === 1 && prev[0] === text ? prev : [text]));
        return;
      }

      const fontSize = parseFloat(style.fontSize) || 16;
      const letterSpacing =
        style.letterSpacing && style.letterSpacing !== 'normal'
          ? parseFloat(style.letterSpacing) || 0
          : 0;
      ctx.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;

      const nextLines = wrapBalancedText(
        text,
        Math.max(40, innerWidth - 4),
        fontSize,
        (sample) =>
          ctx.measureText(sample).width +
          Math.max(0, Array.from(sample).length - 1) * letterSpacing,
        { trimBreakComma: true },
      );

      setLines((prev) =>
        prev.length === nextLines.length && prev.every((line, idx) => line === nextLines[idx])
          ? prev
          : nextLines,
      );
    };

    recompute();

    let active = true;
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(recompute) : null;
    ro?.observe(el);
    if (document.fonts && typeof document.fonts.ready?.then === 'function') {
      void document.fonts.ready.then(() => {
        if (active) recompute();
      });
    }

    return () => {
      active = false;
      ro?.disconnect();
    };
  }, [text, className]);

  return (
    <p
      ref={ref}
      data-shown={shown ? 'true' : 'false'}
      className={className}
      style={{ textWrap: 'balance' }}
    >
      {lines.map((line, idx) => (
        <span key={idx} className="block">
          {line}
        </span>
      ))}
    </p>
  );
};

const CornerFlourish: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    className={`h-4 w-4 text-[#d6b280]/70 ${className}`}
  >
    <path d="M2 10V2H10" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    <circle cx="5.5" cy="5.5" r="1.2" fill="currentColor" />
  </svg>
);

const CoverCompass: React.FC = () => (
  <svg
    viewBox="0 0 120 120"
    aria-hidden="true"
    className="answers-compass-spin h-24 w-24 text-[#f0d29c] sm:h-28 sm:w-28"
  >
    <circle cx="60" cy="60" r="52" fill="none" stroke="currentColor" strokeOpacity="0.28" strokeWidth="1" />
    <circle
      cx="60"
      cy="60"
      r="43"
      fill="none"
      stroke="currentColor"
      strokeOpacity="0.4"
      strokeWidth="0.9"
      strokeDasharray="2 5"
    />
    <circle cx="60" cy="60" r="19" fill="none" stroke="currentColor" strokeOpacity="0.34" strokeWidth="0.9" />
    <path
      d="M60 12 L63.5 52 L104 60 L63.5 68 L60 108 L56.5 68 L16 60 L56.5 52 Z"
      fill="currentColor"
      fillOpacity="0.16"
      stroke="currentColor"
      strokeOpacity="0.72"
      strokeWidth="1"
      strokeLinejoin="round"
    />
    <path
      d="M60 28 L62.2 55.2 L89 60 L62.2 64.8 L60 92 L57.8 64.8 L31 60 L57.8 55.2 Z"
      fill="#fff3dc"
      fillOpacity="0.72"
    />
    <circle cx="60" cy="60" r="3.4" fill="#fffaf0" />
  </svg>
);

export const AnswersBookPage: React.FC = () => {
  const { isEn, t } = useLocale();
  const ab = t.answersBook;

  const [coverState, setCoverState] = useState<CoverState>('closed');
  const [openedFromHold, setOpenedFromHold] = useState(false);
  const [focusing, setFocusing] = useState(false);
  const [turning, setTurning] = useState(false);
  const [answerVisible, setAnswerVisible] = useState(false);
  const [currentAnswer, setCurrentAnswer] = useState<AnswerEntry | null>(null);
  const [previewPage, setPreviewPage] = useState(147);
  const [leaves, setLeaves] = useState<TurnLeaf[]>([]);
  const [shadowDurMs, setShadowDurMs] = useState(1200);
  const [muted, setMuted] = useState<boolean>(() => readInitialMuted());

  const isOpen = coverState === 'opening' || coverState === 'opened';

  const deckRef = useRef<AnswerDeck | null>(null);
  const curlRef = useRef<BookPageCurlHandle | null>(null);
  const coverRef = useRef<HTMLButtonElement | null>(null);
  const pageContainerRef = useRef<HTMLDivElement | null>(null);
  const bookSlotRef = useRef<HTMLDivElement | null>(null);
  const timersRef = useRef<number[]>([]);
  const holdTimerRef = useRef<number | null>(null);
  const holdStartRef = useRef<ActiveGesture | null>(null);
  const leafSeqRef = useRef(0);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const coverStateRef = useRef<CoverState>(coverState);
  coverStateRef.current = coverState;
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;
  const focusingRef = useRef(focusing);
  focusingRef.current = focusing;
  const turningRef = useRef(turning);
  turningRef.current = turning;
  const currentAnswerRef = useRef(currentAnswer);
  currentAnswerRef.current = currentAnswer;

  const clearCoverDragStyle = useCallback((clearOpenFrom = false) => {
    const coverEl = coverRef.current;
    if (!coverEl) return;
    delete coverEl.dataset.dragging;
    coverEl.style.removeProperty('--cover-drag-deg');
    if (clearOpenFrom) {
      coverEl.style.removeProperty('--cover-open-from');
    }
  }, []);

  const clearHold = useCallback((cancelCurl = true) => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    const active = holdStartRef.current;
    if (active) {
      try {
        if (active.target.hasPointerCapture(active.pointerId)) {
          active.target.releasePointerCapture(active.pointerId);
        }
      } catch {
        // 忽略已释放或不支持的指针捕获
      }
      holdStartRef.current = null;
    }
    clearCoverDragStyle();
    focusingRef.current = false;
    setFocusing(false);
    if (cancelCurl) {
      curlRef.current?.cancelHold();
    }
  }, [clearCoverDragStyle]);

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  }, []);

  const schedule = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timersRef.current = timersRef.current.filter((item) => item !== id);
      fn();
    }, ms);
    timersRef.current.push(id);
  }, []);

  useEffect(() => {
    const el = pageContainerRef.current;
    const handleTouchEnd = () => {
      if (!mutedRef.current) {
        warmUpAnswersBookAudio();
      }
    };
    el?.addEventListener('touchend', handleTouchEnd, { passive: true });
    return () => {
      el?.removeEventListener('touchend', handleTouchEnd);
      clearHold();
      clearTimers();
      curlRef.current?.reset();
      releaseAnswersBookAudioSession();
    };
  }, [clearHold, clearTimers]);

  const drawNextAnswer = useCallback((): AnswerEntry => {
    if (!deckRef.current) {
      deckRef.current = new AnswerDeck();
    }
    return deckRef.current.draw();
  }, []);

  const runLeafSequence = useCallback(
    (
      timeline: readonly { delayMs: number; durationMs: number }[],
      chosen: AnswerEntry,
    ) => {
      let lastPage = currentAnswerRef.current?.page ?? chosen.page;
      const nextLeaves: TurnLeaf[] = timeline.map((step) => {
        leafSeqRef.current += 1;
        lastPage = pickDistinctPage(lastPage);
        return {
          id: leafSeqRef.current,
          delayMs: step.delayMs,
          durationMs: step.durationMs,
          page: lastPage,
        };
      });

      const lastStep = timeline[timeline.length - 1];
      const totalMs = lastStep.delayMs + lastStep.durationMs;

      setShadowDurMs(totalMs);
      setLeaves(nextLeaves);
      setTurning(true);
      turningRef.current = true;
      setAnswerVisible(false);
      setPreviewPage(chosen.page);
      setCurrentAnswer(chosen);

      timeline.forEach((step, idx) => {
        schedule(() => {
          playPageFlipSound(idx, mutedRef.current);
        }, Math.max(0, step.delayMs + 40));
      });

      // 最后一张纸刚掀过一半露出页码时，让答案文字柔和落纸并响起和弦
      schedule(() => {
        setAnswerVisible(true);
        playAnswerRevealSound(chosen.tone === 'special', mutedRef.current);
      }, Math.max(200, totalMs - 340));

      schedule(() => {
        setLeaves([]);
        setTurning(false);
        turningRef.current = false;
      }, totalMs + 80);
    },
    [schedule],
  );

  const openBook = useCallback(
    (fromHold = false, fromAngleDeg?: number) => {
      if (turningRef.current || coverStateRef.current !== 'closed') return;
      clearTimers();
      setAnswerVisible(false);

      const coverEl = coverRef.current;
      if (coverEl) {
        delete coverEl.dataset.dragging;
        coverEl.style.removeProperty('--cover-drag-deg');
        if (typeof fromAngleDeg === 'number') {
          coverEl.style.setProperty('--cover-open-from', `${fromAngleDeg.toFixed(1)}deg`);
        } else {
          coverEl.style.removeProperty('--cover-open-from');
        }
      }

      const chosen = drawNextAnswer();
      focusingRef.current = false;
      setFocusing(false);
      setOpenedFromHold(fromHold);

      if (prefersReducedMotion()) {
        coverStateRef.current = 'opened';
        setCoverState('opened');
        setPreviewPage(chosen.page);
        setCurrentAnswer(chosen);
        setTurning(true);
        turningRef.current = true;
        schedule(() => {
          setAnswerVisible(true);
          setTurning(false);
          turningRef.current = false;
          playAnswerRevealSound(chosen.tone === 'special', mutedRef.current);
        }, REDUCED_REVEAL_MS);
        return;
      }

      coverStateRef.current = 'opening';
      setCoverState('opening');
      schedule(() => {
        coverStateRef.current = 'opened';
        setCoverState('opened');
      }, COVER_OPEN_MS);

      playPageFlipSound(0, mutedRef.current);
      runLeafSequence(OPEN_LEAF_TIMELINE, chosen);
    },
    [clearTimers, drawNextAnswer, runLeafSequence, schedule],
  );

  const turnNextPage = useCallback(
    (fromHold = false) => {
      if (turningRef.current || !isOpenRef.current) return;
      clearTimers();

      const chosen = drawNextAnswer();

      if (prefersReducedMotion()) {
        setAnswerVisible(false);
        setTurning(true);
        turningRef.current = true;
        schedule(() => {
          setPreviewPage(chosen.page);
          setCurrentAnswer(chosen);
          setAnswerVisible(true);
          setTurning(false);
          turningRef.current = false;
          playAnswerRevealSound(chosen.tone === 'special', mutedRef.current);
        }, REDUCED_REVEAL_MS);
        return;
      }

      if (!fromHold) {
        playBookTouchSound(mutedRef.current);
      }
      setTurning(true);
      turningRef.current = true;
      playPageFlipSound(0, mutedRef.current);

      const curl = curlRef.current;
      if (!curl) {
        runLeafSequence(NEXT_LEAF_TIMELINE, chosen);
        return;
      }

      // 等折角底页扫过旧文字后，再在底层无缝切换至新页并接力连翻
      curl.sweep({
        fromCurrent: fromHold,
        onCovered: () => {
          runLeafSequence(NEXT_LEAF_TIMELINE, chosen);
        },
      });
    },
    [clearTimers, drawNextAnswer, runLeafSequence, schedule],
  );

  const handlePrimaryAction = useCallback(() => {
    if (turningRef.current || coverStateRef.current === 'closing') return;
    clearHold();
    if (isOpenRef.current) {
      turnNextPage();
    } else {
      playBookTouchSound(mutedRef.current);
      openBook();
    }
  }, [clearHold, openBook, turnNextPage]);

  const isInsideHoldRect = (event: React.PointerEvent<HTMLElement>, rect: DOMRect): boolean =>
    event.clientX >= rect.left &&
    event.clientX <= rect.right &&
    event.clientY >= rect.top &&
    event.clientY <= rect.bottom;

  const pushSample = (gesture: ActiveGesture, x: number, t: number) => {
    gesture.samples.push({ x, t });
    const cutoff = t - VELOCITY_WINDOW_MS;
    while (gesture.samples.length > 2 && gesture.samples[0].t < cutoff) {
      gesture.samples.shift();
    }
  };

  const computeVelocityX = (gesture: ActiveGesture, endX: number, endT: number): number => {
    pushSample(gesture, endX, endT);
    const oldest = gesture.samples[0];
    const dt = endT - oldest.t;
    if (dt <= 4) return 0;
    return (endX - oldest.x) / dt;
  };

  const applyCoverDragDeg = (deg: number) => {
    const coverEl = coverRef.current;
    if (!coverEl) return;
    coverEl.dataset.dragging = 'true';
    coverEl.style.setProperty('--cover-drag-deg', `${deg.toFixed(1)}deg`);
  };

  const startHold = (event: React.PointerEvent<HTMLElement>, kind: 'cover' | 'page') => {
    if ((event.pointerType === 'mouse' && event.button !== 0) || !event.isPrimary || turningRef.current) {
      return;
    }
    if (kind === 'cover' && coverStateRef.current !== 'closed') return;
    if (kind === 'page' && (!isOpenRef.current || coverStateRef.current !== 'opened')) return;
    if (holdStartRef.current && holdStartRef.current.pointerId !== event.pointerId) return;

    clearHold();
    const target = event.currentTarget;
    // 以未旋转的书本容器边界为准，避免封面微抬 3D 旋转后右边缘误判为离开
    const rect = bookSlotRef.current?.getBoundingClientRect() ?? target.getBoundingClientRect();
    try {
      target.setPointerCapture(event.pointerId);
    } catch {
      // 忽略不支持指针捕获的环境
    }
    const now = event.timeStamp;
    holdStartRef.current = {
      pointerId: event.pointerId,
      kind,
      rect,
      target,
      startX: event.clientX,
      startY: event.clientY,
      downTime: performance.now(),
      mode: 'hold',
      dragBaseProgress: 0,
      currentProgress: 0,
      samples: [{ x: event.clientX, t: now }],
    };
    playBookTouchSound(mutedRef.current);
    if (kind === 'cover') {
      focusingRef.current = true;
      setFocusing(true);
    } else if (!prefersReducedMotion()) {
      curlRef.current?.startHold();
    }

    holdTimerRef.current = window.setTimeout(() => {
      holdTimerRef.current = null;
      const active = holdStartRef.current;
      if (!active || active.mode !== 'hold') return;
      holdStartRef.current = null;
      try {
        if (active.target.hasPointerCapture(active.pointerId)) {
          active.target.releasePointerCapture(active.pointerId);
        }
      } catch {
        // 忽略已释放或不支持的指针捕获
      }
      if (active.kind === 'cover') {
        openBook(true);
      } else {
        turnNextPage(true);
      }
    }, HOLD_THRESHOLD_MS);
  };

  const handleHoldMove = (event: React.PointerEvent<HTMLElement>) => {
    const gesture = holdStartRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;

    const dx = event.clientX - gesture.startX;
    const dy = event.clientY - gesture.startY;
    pushSample(gesture, event.clientX, event.timeStamp);

    if (gesture.mode === 'hold') {
      if (dx <= -DRAG_SLOP_PX && Math.abs(dx) > Math.abs(dy) * 1.15) {
        gesture.mode = 'drag';
        if (holdTimerRef.current !== null) {
          window.clearTimeout(holdTimerRef.current);
          holdTimerRef.current = null;
        }
        if (gesture.kind === 'cover') {
          const elapsedRatio = Math.min(
            1,
            Math.max(0, (performance.now() - gesture.downTime) / HOLD_THRESHOLD_MS),
          );
          gesture.dragBaseProgress = elapsedRatio * (COVER_HOLD_TILT_DEG / COVER_MAX_DRAG_DEG);
        } else {
          gesture.dragBaseProgress = curlRef.current?.getProgress() ?? 0;
        }
      } else if (
        (dx >= DRAG_SLOP_PX && Math.abs(dx) > Math.abs(dy) * 1.15) ||
        (Math.abs(dy) > VERTICAL_CANCEL_PX && Math.abs(dy) > Math.abs(dx) * 1.3) ||
        !isInsideHoldRect(event, gesture.rect)
      ) {
        clearHold();
        return;
      } else {
        return;
      }
    }

    if (prefersReducedMotion()) return;

    const dragRange = Math.max(180, gesture.rect.width * 0.72);
    if (gesture.kind === 'cover') {
      const progress = Math.min(1, Math.max(0, gesture.dragBaseProgress + -dx / dragRange));
      gesture.currentProgress = progress;
      applyCoverDragDeg(-progress * COVER_MAX_DRAG_DEG);
    } else {
      const progress = Math.min(1.35, Math.max(0, gesture.dragBaseProgress + -dx / dragRange));
      gesture.currentProgress = progress;
      curlRef.current?.setDragProgress(progress);
    }
  };

  const handleHoldEnd = (event: React.PointerEvent<HTMLElement>) => {
    const gesture = holdStartRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;

    if (gesture.mode === 'drag') {
      const dx = event.clientX - gesture.startX;
      const vx = computeVelocityX(gesture, event.clientX, event.timeStamp);
      const commitDistance = Math.min(88, Math.max(48, gesture.rect.width * 0.2));
      const committed =
        dx <= -commitDistance ||
        (dx <= -FLICK_MIN_DISTANCE_PX && vx <= -FLICK_VELOCITY_PX_PER_MS) ||
        (dx < -14 && gesture.currentProgress >= 0.45);

      if (committed) {
        const { kind, currentProgress } = gesture;
        const fromAngleDeg =
          kind === 'cover' && !prefersReducedMotion() && currentProgress > 0
            ? -currentProgress * COVER_MAX_DRAG_DEG
            : undefined;
        clearHold(false);
        if (kind === 'cover') {
          openBook(true, fromAngleDeg);
        } else {
          turnNextPage(true);
        }
        return;
      }
    }

    clearHold();
  };

  const handleHoldCancel = (event: React.PointerEvent<HTMLElement>) => {
    const gesture = holdStartRef.current;
    if (gesture && gesture.pointerId !== event.pointerId) return;
    clearHold();
  };

  const handleHoldLeave = (event: React.PointerEvent<HTMLElement>) => {
    const gesture = holdStartRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    if (gesture.mode === 'drag') return;
    if (!isInsideHoldRect(event, gesture.rect)) {
      clearHold();
    }
  };

  const handleCoverKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    if (coverStateRef.current === 'closed' && !turningRef.current) {
      clearHold();
      playBookTouchSound(mutedRef.current);
      openBook();
    }
  };

  const handleCloseBook = useCallback(() => {
    if (coverStateRef.current === 'closed' || coverStateRef.current === 'closing') return;
    clearHold();
    clearCoverDragStyle(true);
    clearTimers();
    curlRef.current?.reset();
    turningRef.current = false;
    setTurning(false);
    setLeaves([]);
    setAnswerVisible(false);
    playBookCloseSound(mutedRef.current);

    if (prefersReducedMotion()) {
      coverStateRef.current = 'closed';
      setCoverState('closed');
      return;
    }

    coverStateRef.current = 'closing';
    setCoverState('closing');
    schedule(() => {
      coverStateRef.current = 'closed';
      setCoverState('closed');
    }, COVER_CLOSE_MS);
  }, [clearCoverDragStyle, clearHold, clearTimers, schedule]);

  const handleToggleMuted = () => {
    setMuted((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(MUTED_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // 忽略存储异常
      }
      if (!next) {
        warmUpAnswersBookAudio();
      }
      return next;
    });
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (event.key === 'Escape' && isOpenRef.current) {
        event.preventDefault();
        handleCloseBook();
        return;
      }
      if (event.code === 'Space' && tag !== 'BUTTON' && tag !== 'A') {
        event.preventDefault();
        handlePrimaryAction();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleCloseBook, handlePrimaryAction]);

  const toneLabel = (tone: AnswerTone): string => ab.tones[tone];
  const isSpecial = currentAnswer?.tone === 'special';
  const primaryText = currentAnswer ? (isEn ? currentAnswer.en : currentAnswer.zh) : '';
  const secondaryText = currentAnswer ? (isEn ? currentAnswer.zh : currentAnswer.en) : '';
  const specialNote = currentAnswer
    ? isEn
      ? currentAnswer.noteEn
      : currentAnswer.noteZh
    : undefined;
  const pageDisplay = formatBookPage(currentAnswer ? currentAnswer.page : previewPage);
  const busy = turning || coverState === 'closing';
  const announcedAnswer =
    isOpen && answerVisible && currentAnswer
      ? [primaryText, secondaryText, specialNote ? `— ${specialNote}` : '']
          .filter(Boolean)
          .join(' ')
      : '';

  return (
    <div ref={pageContainerRef} className="mt-8 pb-10 md:mt-12">
      {/* 返回链接与音效开关 */}
      <div className="page-rise flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/tools"
          className="inline-flex items-center gap-1.5 rounded-full px-1 py-1 text-sm text-[var(--color-ink-soft)] transition-colors hover:text-[var(--color-rose-deep)]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>{ab.backToTools}</span>
        </Link>

        <button
          type="button"
          onClick={handleToggleMuted}
          aria-label={muted ? ab.unmuteAria : ab.muteAria}
          title={muted ? ab.unmuteAria : ab.muteAria}
          className="glass-card inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[var(--color-ink-soft)] transition-colors hover:text-[var(--color-rose-deep)]"
        >
          {muted ? (
            <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>
      </div>

      {/* 极简刊物页眉 */}
      <header className="page-rise mt-6 max-w-2xl">
        <p className="eyebrow inline-flex items-center gap-2">
          <StarSparkle size={12} className="text-[var(--color-rose)]" />
          <span>{ab.eyebrow}</span>
        </p>
        <h1 className="font-display page-title mt-2.5 text-4xl font-medium text-[var(--color-ink)] md:text-5xl">
          {ab.title}
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[var(--color-ink-soft)] md:text-[15px]">
          {ab.subtitle}
        </p>
      </header>

      {/* 单页精装书主舞台 */}
      <section aria-label={ab.stageAria} className="answers-stage mt-10 flex flex-col items-center md:mt-12">
        <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
          {announcedAnswer}
        </div>
        <div ref={bookSlotRef} className="answers-book-slot select-none">
          {/* 底部垂落丝带书签 */}
          <span
            aria-hidden="true"
            className="answers-ribbon pointer-events-none absolute -bottom-5 right-10 z-0 sm:right-14"
          />

          {/* 静态底座 + 最终答案内页 */}
          <div className="answers-book-base">
            <div className="relative h-full w-full">
              <div
                role="button"
                tabIndex={isOpen ? 0 : -1}
                aria-hidden={!isOpen}
                aria-disabled={busy}
                aria-label={ab.pageTurnAria}
                data-interactive={isOpen && !busy ? 'true' : 'false'}
                onPointerDown={(event) => startHold(event, 'page')}
                onPointerMove={handleHoldMove}
                onPointerUp={handleHoldEnd}
                onPointerLeave={handleHoldLeave}
                onPointerCancel={handleHoldCancel}
                onLostPointerCapture={handleHoldCancel}
                onContextMenu={(event) => event.preventDefault()}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' && event.key !== ' ') return;
                  event.preventDefault();
                  if (isOpen && !busy) {
                    clearHold();
                    turnNextPage();
                  }
                }}
                className={`answers-paper-page flex flex-col justify-between p-4 select-none sm:p-5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--color-rose)] ${
                  busy ? 'cursor-wait' : 'cursor-pointer'
                }`}
              >
                <div
                  className={`relative flex h-full flex-col justify-between rounded-[0.4rem] px-5 py-6 answers-paper-frame ${
                    isSpecial ? 'answers-paper-frame--special' : ''
                  }`}
                >
                  <CornerFlourish className="absolute top-2 left-2" />
                  <CornerFlourish className="absolute top-2 right-2 rotate-90" />
                  <CornerFlourish className="absolute bottom-2 right-2 rotate-180" />
                  <CornerFlourish className="absolute bottom-2 left-2 -rotate-90" />

                  <div className="flex items-center justify-between text-[11px] tracking-[0.16em] text-[#9b8278] uppercase">
                    <span>{ab.rightPageLabel}</span>
                    <span className="shrink-0 font-mono">p. {pageDisplay}</span>
                  </div>

                  <div className="my-auto py-6 text-center">
                    {currentAnswer && (
                      <div className="space-y-4">
                        <BalancedParagraph
                          text={primaryText}
                          shown={answerVisible}
                          className={`answers-ink-reveal mx-auto px-1 text-[#3d2a4d] sm:px-4 ${getAnswerSizeClass(primaryText, isEn)}`}
                        />
                        <BalancedParagraph
                          text={secondaryText}
                          shown={answerVisible}
                          className={`answers-ink-reveal answers-ink-reveal--secondary mx-auto max-w-[34ch] px-1 text-[15px] leading-relaxed text-[#8d7684] sm:max-w-[44ch] sm:px-4 sm:text-[18px] ${
                            isEn ? 'font-editorial-cn' : 'font-display italic'
                          }`}
                        />
                        {specialNote && (
                          <p
                            data-shown={answerVisible ? 'true' : 'false'}
                            className="answers-ink-reveal answers-ink-reveal--note pt-1 text-[13px] tracking-[0.08em] text-[#b46080] sm:text-[14px]"
                          >
                            — {specialNote}
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex min-h-6 flex-col items-center justify-end gap-2">
                    {currentAnswer && isSpecial && (
                      <span
                        data-shown={answerVisible ? 'true' : 'false'}
                        className="answers-ink-reveal answers-ink-reveal--note answers-special-stamp inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-[11px] font-medium tracking-[0.12em] sm:text-[12px]"
                      >
                        <StarSparkle size={10} />
                        <span>{toneLabel(currentAnswer.tone)}</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* 上层书页掀开时的扫掠阴影 */}
                <span
                  aria-hidden="true"
                  data-active={turning ? 'true' : 'false'}
                  style={{ '--shadow-dur': `${shadowDurMs}ms` } as React.CSSProperties}
                  className="answers-cast-shadow"
                />
              </div>

              {/* 接力掀开的纸页层（早出发的纸叠在更上层，位于实时折角下方） */}
              {leaves.map((leaf, idx) => (
                <div
                  key={leaf.id}
                  aria-hidden="true"
                  style={
                    {
                      zIndex: 30 - idx,
                      '--leaf-delay': `${leaf.delayMs}ms`,
                      '--leaf-dur': `${leaf.durationMs}ms`,
                    } as React.CSSProperties
                  }
                  className="answers-turn-leaf flex flex-col justify-between p-4 sm:p-5"
                >
                  <div className="relative flex h-full flex-col justify-between rounded-[0.4rem] px-5 py-6 answers-paper-frame">
                    <CornerFlourish className="absolute top-2 left-2" />
                    <CornerFlourish className="absolute top-2 right-2 rotate-90" />
                    <CornerFlourish className="absolute bottom-2 right-2 rotate-180" />
                    <CornerFlourish className="absolute bottom-2 left-2 -rotate-90" />
                    <div className="flex items-center justify-between text-[11px] tracking-[0.16em] text-[#b49c8f] uppercase">
                      <span>{ab.rightPageLabel}</span>
                      <span className="font-mono">p. {formatBookPage(leaf.page)}</span>
                    </div>
                  </div>
                </div>
              ))}

              {/* 实时刚体折角翻页层（置于最上层，从右下角平滑掀至左书脊无断档交接） */}
              <BookPageCurl ref={curlRef} />
            </div>
          </div>

          {/* 精装布纹封面（覆于最顶层，绕左书脊真实掀开与盖回） */}
          <button
            ref={coverRef}
            type="button"
            tabIndex={coverState === 'closed' ? 0 : -1}
            aria-hidden={coverState !== 'closed'}
            data-cover-state={coverState}
            data-from-hold={openedFromHold ? 'true' : 'false'}
            data-focusing={focusing ? 'true' : 'false'}
            onPointerDown={(event) => startHold(event, 'cover')}
            onPointerMove={handleHoldMove}
            onPointerUp={handleHoldEnd}
            onPointerLeave={handleHoldLeave}
            onPointerCancel={handleHoldCancel}
            onLostPointerCapture={handleHoldCancel}
            onContextMenu={(event) => event.preventDefault()}
            onKeyDown={handleCoverKeyDown}
            aria-label={ab.coverAria}
            className="answers-cover-leaf group cursor-pointer select-none px-7 py-8 text-center focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--color-rose)]"
          >
            <span
              aria-hidden="true"
              className="answers-cover-halo pointer-events-none absolute inset-6 rounded-full"
            />
            <span
              aria-hidden="true"
              className="answers-cover-spine pointer-events-none absolute inset-y-0 left-0 z-10 w-8 rounded-l-[inherit] sm:w-10"
            />
            <span
              aria-hidden="true"
              className="answers-ribbon pointer-events-none absolute top-0 right-10 z-20 sm:right-14"
            />

            <span className="answers-foil-frame relative z-10 ml-3 flex h-full flex-col items-center justify-between rounded-[0.45rem] px-6 py-7 sm:ml-4 sm:py-8">
              <span className="text-[10px] font-medium tracking-[0.28em] text-[#f0d8b0]/78 uppercase">
                Tarokiki Press
              </span>

              <span className="flex flex-col items-center gap-4">
                <CoverCompass />
                <span className="space-y-1.5">
                  <span
                    className={`answers-foil-text block font-semibold ${
                      isEn
                        ? 'font-display text-3xl tracking-[0.06em] sm:text-[36px]'
                        : 'font-editorial-cn text-3xl tracking-[0.14em] sm:text-[34px]'
                    }`}
                  >
                    {ab.coverTitle}
                  </span>
                  <span className="font-display block text-xs tracking-[0.22em] text-[#f0d8b0]/78 uppercase italic">
                    The Book of Answers
                  </span>
                </span>
              </span>

              <span className="flex flex-col items-center gap-2">
                <span className="h-px w-12 bg-[#f0d8b0]/38" aria-hidden="true" />
                <span className="text-xs tracking-[0.12em] text-[#f8e7ca]/88">
                  {focusing ? ab.focusingHint : ab.holdHint}
                </span>
              </span>
            </span>
          </button>
        </div>

        <p className="mt-8 text-center text-[13px] text-[var(--color-ink-mute)]">
          {isOpen ? ab.openHint : ab.keyboardHint}
        </p>
      </section>
    </div>
  );
};
