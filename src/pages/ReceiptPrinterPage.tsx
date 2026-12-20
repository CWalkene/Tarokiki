import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Download, Printer, Scissors, Trash2 } from 'lucide-react';
import { StarSparkle } from '../components/EditorialOrnaments';
import { useLocale } from '../context/LocaleContext';
import { useRadioActions, useRadioPlayback } from '../context/RadioContext';
import { clamp } from '../utils/random';
import {
  RECEIPT_COLORS,
  buildBarcodeBars,
  exportReceiptAsPng,
  generateReceiptData,
  type ReceiptData,
  type ReceiptMode,
} from '../utils/receiptGenerator';
import {
  playButtonClickSound,
  playPrinterStepTick,
  playStampThudSound,
  playTearFinishSnap,
  playTearGrain,
  warmUpPrinterAudio,
} from '../utils/receiptPrinterAudio';
import { recordReceiptPrinted, useSiteTelemetry } from '../utils/siteTelemetry';
import '../styles/receipt.css';

type PrinterStatus = 'idle' | 'printing' | 'hanging' | 'tearing' | 'waiting';

interface PaperSpeck {
  id: number;
  leftPct: number;
  sx: number;
  sy: number;
  sr: number;
}

// 每推进约 2.2% 触发一颗独立的纸纤维断裂微音（整张约 45 颗）
const GRAIN_STEP = 0.022;
const MAX_DESK_RECEIPTS = 5;
const SUMMONS_UNLOCK_COUNT = 5;
const PAPER_TIP_HEIGHT = 16;

const ReceiptSheet: React.FC<{
  receipt: ReceiptData;
  onDesk?: boolean;
  popStamp?: boolean;
  customTransform?: string;
}> = ({
  receipt,
  onDesk = false,
  popStamp = false,
  customTransform,
}) => {
  const stampColor = RECEIPT_COLORS.stamp[receipt.stampTone];

  const barcodeBars = useMemo(
    () => buildBarcodeBars(receipt.barcodeValue),
    [receipt.barcodeValue],
  );

  return (
    <div
      className="receipt-paper receipt-copy w-full max-w-[312px] select-none px-3.5 py-5 text-[11.5px] leading-relaxed sm:px-5 sm:py-6 sm:text-[12px]"
      style={{
        transform: customTransform ?? (onDesk ? `rotate(${receipt.tiltDeg}deg)` : undefined),
      }}
    >
      <div className="text-center text-balance">
        <p className="text-[14.5px] leading-snug font-bold text-[#2d2422] sm:text-[15px]">
          {receipt.storeTitle}
        </p>
        <p className="mt-1 text-[10px] text-[#7c6a64] sm:text-[10.5px]">
          {receipt.storeSubtitle}
        </p>
      </div>

      <div className="my-3 border-t border-dashed border-[#2d2422]/25" />

      <div className="space-y-1 text-[10px] leading-snug text-[#7c6a64] sm:text-[10.5px]">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
          <span className="whitespace-nowrap">NO: {receipt.serialNo}</span>
          <span className="whitespace-nowrap">{receipt.printedAt}</span>
        </div>
        <div className="flex items-baseline gap-1.5">
          <span className="shrink-0">GUEST:</span>
          <bdi className="min-w-0 font-medium text-[#2d2422]">{receipt.customerName}</bdi>
        </div>
      </div>

      <div className="my-3 border-t border-dashed border-[#2d2422]/25" />

      <ul className="space-y-2">
        {receipt.items.map((item, idx) => (
          <li key={`${item.label}-${idx}`} className="receipt-line">
            <span className="min-w-0 font-medium text-[#2d2422]">
              {item.label}
              {item.qty ? (
                <span className="ml-1 inline-block max-w-full text-[10px] text-[#7c6a64]">
                  ({item.qty})
                </span>
              ) : null}
            </span>
            {item.amount && (
              <bdi className="min-w-0 text-right font-semibold text-[#2d2422]">{item.amount}</bdi>
            )}
            {item.detail && (
              <bdi className="col-span-full block text-pretty text-[#2d2422]">{item.detail}</bdi>
            )}
          </li>
        ))}
      </ul>

      {receipt.highlightBody && (
        <div className="mt-3.5 border border-[#2d2422]/30 bg-[#f6ebd5]/55 px-3 py-2.5">
          {receipt.highlightTitle && (
            <p className="text-[10.5px] font-bold text-[#2d2422]">
              {receipt.highlightTitle}
            </p>
          )}
          <p className="mt-1 text-[11px] leading-snug text-[#2d2422] sm:text-[11.5px]">
            {receipt.highlightBody}
          </p>
        </div>
      )}

      <div className="my-3 border-t border-dashed border-[#2d2422]/25" />

      <div className="receipt-line text-[13px] font-bold text-[#2d2422] sm:text-[13.5px]">
        <span>{receipt.totalLabel}</span>
        <span className="text-right">{receipt.totalValue}</span>
      </div>

      <div className="mt-3 space-y-1 text-[10px] leading-relaxed text-[#7c6a64] sm:text-[10.5px]">
        {receipt.noteLines.map((line, i) => (
          <p key={i}>{line}</p>
        ))}
      </div>
      <div className="mt-2.5 flex justify-end pr-0.5">
        <span
          className={`receipt-stamp max-w-full text-center text-[9.5px] sm:text-[10px] ${
            popStamp ? 'is-pop' : ''
          }`}
          style={{ color: stampColor }}
        >
          {receipt.stampText}
        </span>
      </div>

      <div
        className="mt-4 flex h-7 items-stretch justify-center gap-[2px] opacity-85"
        aria-hidden="true"
      >
        {barcodeBars.map((w, idx) => (
          <span
            key={idx}
            style={{
              width: `${w}px`,
              backgroundColor: RECEIPT_COLORS.ink,
              opacity: idx % 3 === 0 ? 0.92 : 0.65,
            }}
          />
        ))}
      </div>
      <p className="mt-2 text-center text-[10px] text-balance text-[#7c6a64]">
        {receipt.footerText}
      </p>
    </div>
  );
};

export const ReceiptPrinterPage: React.FC = () => {
  const { locale, t } = useLocale();
  const { currentTrack, isPlaying } = useRadioPlayback();
  const { setDucking } = useRadioActions();
  const telemetry = useSiteTelemetry();

  const [mode, setMode] = useState<ReceiptMode>('bill');
  const [customName, setCustomName] = useState('');
  const [status, setStatus] = useState<PrinterStatus>('idle');
  const [activeReceipt, setActiveReceipt] = useState<ReceiptData | null>(null);
  const [revealPercent, setRevealPercent] = useState(0);

  // 渐进撕纸核心状态：统一从左往右撕，撕开进度持久化，松手不复原
  const [tearProgress, setTearProgress] = useState(0);
  const [isDraggingTear, setIsDraggingTear] = useState(false);
  const [livePullOffset, setLivePullOffset] = useState({ x: 0, y: 0 });
  const [specks, setSpecks] = useState<PaperSpeck[]>([]);
  const [deskReceipts, setDeskReceipts] = useState<ReceiptData[]>([]);
  const [newestDeskId, setNewestDeskId] = useState<string | null>(null);
  const [relaxMode, setRelaxMode] = useState(false);
  const [relaxCount, setRelaxCount] = useState(0);
  const [paperSpacerPx, setPaperSpacerPx] = useState(0);

  const stepTimerRef = useRef<number | null>(null);
  const tearTimeoutRef = useRef<number | null>(null);
  const autoNextTimeoutRef = useRef<number | null>(null);
  const autoTearRafRef = useRef<number | null>(null);
  const speckTimersRef = useRef<Set<number>>(new Set());
  const stepCountRef = useRef(0);
  const feedViewportRef = useRef<HTMLDivElement | null>(null);
  const feedPaperRef = useRef<HTMLDivElement | null>(null);

  const relaxModeRef = useRef(false);

  const printContextRef = useRef({
    mode,
    locale,
    telemetry,
    currentTrack,
    isPlaying,
    customName,
  });
  printContextRef.current = {
    mode,
    locale,
    telemetry,
    currentTrack,
    isPlaying,
    customName,
  };

  const tearProgressRef = useRef(0);
  const lastGrainAtRef = useRef(0);
  const lastPointerRef = useRef<{ id: number; x: number; y: number; t: number } | null>(null);
  const speckSeqRef = useRef(0);

  const rp = t.receiptPrinter;
  const printDisabled = status === 'printing' || status === 'tearing' || status === 'waiting';

  const clearTimers = useCallback(() => {
    if (stepTimerRef.current !== null) {
      window.clearInterval(stepTimerRef.current);
      stepTimerRef.current = null;
    }
    if (tearTimeoutRef.current !== null) {
      window.clearTimeout(tearTimeoutRef.current);
      tearTimeoutRef.current = null;
    }
    if (autoNextTimeoutRef.current !== null) {
      window.clearTimeout(autoNextTimeoutRef.current);
      autoNextTimeoutRef.current = null;
    }
    if (autoTearRafRef.current !== null) {
      window.cancelAnimationFrame(autoTearRafRef.current);
      autoTearRafRef.current = null;
    }
  }, []);

  useEffect(() => {
    const speckTimers = speckTimersRef.current;
    return () => {
      clearTimers();
      speckTimers.forEach((timerId) => window.clearTimeout(timerId));
      speckTimers.clear();
    };
  }, [clearTimers]);

  // 小票绝对定位垂出机身外，同步测量其高度作为透明占位，防止移动端遮挡下方桌面堆
  useLayoutEffect(() => {
    if (!activeReceipt) {
      if (!relaxMode) setPaperSpacerPx(20);
      return;
    }
    const paperEl = feedPaperRef.current;
    if (!paperEl) return;
    const updateSpacer = () => {
      const nextSpacerPx = paperEl.offsetHeight + 88;
      // 连撕换票时，等新票出完再收短占位，避免桌面票据堆跳进视口。
      setPaperSpacerPx((prev) =>
        relaxMode && status === 'printing' ? Math.max(prev, nextSpacerPx) : nextSpacerPx,
      );
    };
    updateSpacer();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateSpacer);
    observer.observe(paperEl);
    return () => observer.disconnect();
  }, [activeReceipt, relaxMode, status]);

  // 机器出纸（非静音解压出纸）或动手撕纸期间临时压低 BGM，确保机器音效稳稳压过背景音乐
  useEffect(() => {
    const shouldDuck =
      (status === 'printing' && !relaxMode) ||
      status === 'tearing' ||
      (status === 'hanging' && isDraggingTear);

    if (shouldDuck) {
      setDucking(true, 'receipt-printer');
      return;
    }
    const timer = window.setTimeout(() => {
      setDucking(false, 'receipt-printer');
    }, 320);
    return () => window.clearTimeout(timer);
  }, [isDraggingTear, relaxMode, setDucking, status]);

  useEffect(() => () => setDucking(false, 'receipt-printer'), [setDucking]);

  // 移动端竖屏打印时，视角随小票吐出实时下移，确保完整看到小票与撕纸按钮
  useEffect(() => {
    if (status !== 'printing' && status !== 'hanging') return;
    if (lastPointerRef.current) return;
    if (typeof window === 'undefined') return;
    const isMobilePortrait =
      window.innerWidth < 1024 && window.innerHeight >= window.innerWidth;
    if (!isMobilePortrait) return;

    const viewportEl = feedViewportRef.current;
    const paperEl = feedPaperRef.current;
    if (!viewportEl || !paperEl) return;

    const viewportRect = viewportEl.getBoundingClientRect();
    const paperHeight = paperEl.offsetHeight;
    const pct = status === 'hanging' ? 100 : revealPercent;
    const emergedBottomY =
      viewportRect.top + PAPER_TIP_HEIGHT + ((paperHeight - PAPER_TIP_HEIGHT) * pct) / 100;
    const safeBottomLimit = window.innerHeight - (status === 'hanging' ? 108 : 88);
    const neededScroll = emergedBottomY - safeBottomLimit;
    if (neededScroll <= 2) return;

    // 限制顶部不滚出视口外，确保整张小票从出纸口到尾端都完整可见
    const maxScroll = Math.max(0, viewportRect.top - 16);
    const delta = Math.min(neededScroll, maxScroll);
    if (delta > 2) {
      window.scrollBy({
        top: delta,
        behavior: 'instant',
      });
    }
  }, [revealPercent, status]);

  const emitSpeckAt = useCallback((leftPct: number, count = 1) => {
    const batch: PaperSpeck[] = Array.from({ length: count }, () => {
      speckSeqRef.current += 1;
      return {
        id: speckSeqRef.current,
        leftPct: clamp(leftPct + (Math.random() - 0.5) * 6, 4, 96),
        sx: (Math.random() - 0.5) * 28,
        sy: 18 + Math.random() * 28,
        sr: (Math.random() - 0.5) * 280,
      };
    });
    const ids = new Set(batch.map((b) => b.id));
    setSpecks((prev) => [...prev.slice(-14), ...batch]);
    const timerId = window.setTimeout(() => {
      speckTimersRef.current.delete(timerId);
      setSpecks((prev) => prev.filter((item) => !ids.has(item.id)));
    }, 480);
    speckTimersRef.current.add(timerId);
  }, []);

  const runPrintSteps = useCallback((fast = false) => {
    let current = 0;
    setStatus('printing');
    setRevealPercent(current);

    stepTimerRef.current = window.setInterval(
      () => {
        stepCountRef.current += 1;
        const stepSize = fast
          ? stepCountRef.current % 2 === 0
            ? 14
            : 11
          : stepCountRef.current % 3 === 0
            ? 9
            : 6;
        current = Math.min(100, current + stepSize);
        setRevealPercent(current);
        if (!fast) {
          playPrinterStepTick(stepCountRef.current);
        }

        if (current >= 100) {
          if (stepTimerRef.current !== null) {
            window.clearInterval(stepTimerRef.current);
            stepTimerRef.current = null;
          }
          setStatus('hanging');
          recordReceiptPrinted();
        }
      },
      fast ? 44 : 84,
    );
  }, []);

  const spawnAndPrintNext = useCallback(
    (fast: boolean) => {
      clearTimers();
      const ctx = printContextRef.current;
      const nextReceipt = generateReceiptData({
        mode: ctx.mode,
        locale: ctx.locale,
        telemetry: ctx.telemetry,
        currentTrack: ctx.currentTrack,
        isPlaying: ctx.isPlaying,
        customName: ctx.customName,
      });

      setActiveReceipt(nextReceipt);
      setTearProgress(0);
      tearProgressRef.current = 0;
      lastGrainAtRef.current = 0;
      lastPointerRef.current = null;
      setIsDraggingTear(false);
      setLivePullOffset({ x: 0, y: 0 });
      stepCountRef.current = 0;

      runPrintSteps(fast);
    },
    [clearTimers, runPrintSteps],
  );

  const finishTearToDesk = useCallback(
    (receiptToCommit: ReceiptData) => {
      if (autoTearRafRef.current !== null) {
        window.cancelAnimationFrame(autoTearRafRef.current);
        autoTearRafRef.current = null;
      }
      playTearFinishSnap();
      emitSpeckAt(92, 4);
      setIsDraggingTear(false);
      setStatus('tearing');

      tearTimeoutRef.current = window.setTimeout(() => {
        tearTimeoutRef.current = null;
        setDeskReceipts((prev) => [receiptToCommit, ...prev].slice(0, MAX_DESK_RECEIPTS));
        setNewestDeskId(receiptToCommit.id);
        setActiveReceipt(null);
        setRevealPercent(0);
        setTearProgress(0);
        tearProgressRef.current = 0;
        lastGrainAtRef.current = 0;
        setLivePullOffset({ x: 0, y: 0 });
        playStampThudSound();

        if (relaxModeRef.current) {
          setStatus('waiting');
          setRelaxCount((c) => c + 1);
          autoNextTimeoutRef.current = window.setTimeout(() => {
            autoNextTimeoutRef.current = null;
            spawnAndPrintNext(true);
          }, 120);
        } else {
          setStatus('idle');
        }
      }, 310);
    },
    [emitSpeckAt, spawnAndPrintNext],
  );

  const advanceTearBy = useCallback(
    (deltaProgress: number, velocityNorm: number, receiptRef: ReceiptData) => {
      if (deltaProgress <= 0 || tearProgressRef.current >= 1) return;
      const next = Math.min(1, tearProgressRef.current + deltaProgress);
      tearProgressRef.current = next;
      setTearProgress(next);

      // 位移每越过一个微颗粒步长，就播放一次细颗粒撕纸音并掉一颗微小纸屑
      while (next - lastGrainAtRef.current >= GRAIN_STEP) {
        lastGrainAtRef.current += GRAIN_STEP;
        playTearGrain(lastGrainAtRef.current, velocityNorm);
        if (Math.random() < 0.34) {
          emitSpeckAt(lastGrainAtRef.current * 100, 1);
        }
      }

      if (next >= 1) {
        finishTearToDesk(receiptRef);
      }
    },
    [emitSpeckAt, finishTearToDesk],
  );

  const handlePrint = () => {
    if (printDisabled) return;

    warmUpPrinterAudio();
    playButtonClickSound();

    // 若出纸口还挂着上一张，直接收进桌面再打新的一张
    if (status === 'hanging' && activeReceipt) {
      playTearFinishSnap(true);
      setDeskReceipts((prev) => [activeReceipt, ...prev].slice(0, MAX_DESK_RECEIPTS));
      setNewestDeskId(activeReceipt.id);
    }

    spawnAndPrintNext(relaxModeRef.current);
  };

  const handleToggleRelaxMode = () => {
    warmUpPrinterAudio();
    playButtonClickSound();
    const next = !relaxMode;
    relaxModeRef.current = next;
    setRelaxMode(next);
    if (!next) {
      if (autoNextTimeoutRef.current !== null) {
        window.clearTimeout(autoNextTimeoutRef.current);
        autoNextTimeoutRef.current = null;
        setStatus('idle');
      }
      return;
    }
    setRelaxCount(0);
    if (status === 'idle') {
      spawnAndPrintNext(true);
    }
  };

  /** 点击快捷按钮时，也以高颗粒度一点一点平滑扯完，而不是瞬间闪断 */
  const handleAutoProgressiveTear = () => {
    if (status !== 'hanging' || !activeReceipt || autoTearRafRef.current !== null) return;
    warmUpPrinterAudio();
    const targetReceipt = activeReceipt;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(48, now - lastTs);
      lastTs = now;
      // 约 460ms 完整撕完，每帧推进并触发细颗粒音效
      const delta = dt / 460;
      advanceTearBy(delta, 0.78, targetReceipt);
      if (tearProgressRef.current < 1) {
        autoTearRafRef.current = window.requestAnimationFrame(tick);
      } else {
        autoTearRafRef.current = null;
      }
    };
    autoTearRafRef.current = window.requestAnimationFrame(tick);
  };

  const handleHangPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (status !== 'hanging' || !activeReceipt || lastPointerRef.current || e.button !== 0) return;
    if (autoTearRafRef.current !== null) {
      window.cancelAnimationFrame(autoTearRafRef.current);
      autoTearRafRef.current = null;
    }
    warmUpPrinterAudio();
    setIsDraggingTear(true);
    lastPointerRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleHangPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const previous = lastPointerRef.current;
    if (previous?.id !== e.pointerId || status !== 'hanging' || !activeReceipt) return;

    const now = performance.now();
    const stepDx = e.clientX - previous.x;
    const stepDy = e.clientY - previous.y;
    const dt = Math.max(8, now - previous.t);
    lastPointerRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: now };

    // 统一从左往右撕：向右拉动与向下拉动均推进撕裂进度
    const forwardX = Math.max(0, stepDx);
    const forwardY = Math.max(0, stepDy);
    const effectivePx = Math.hypot(forwardX * 0.95, forwardY * 0.85);

    if (effectivePx > 0.35) {
      const fullTearPx = e.pointerType === 'touch' ? 130 : window.innerWidth < 640 ? 155 : 210;
      const speedNorm = Math.min(1.35, (effectivePx / dt) * 1.45);
      advanceTearBy(effectivePx / fullTearPx, speedNorm, activeReceipt);
    }

    setLivePullOffset((prev) => ({
      x: clamp(prev.x + stepDx * 0.14, -22, 22),
      y: clamp(prev.y + stepDy * 0.16, 0, 22),
    }));
  };

  const handleHangPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (lastPointerRef.current?.id !== e.pointerId) return;
    lastPointerRef.current = null;
    setIsDraggingTear(false);
    setLivePullOffset({ x: 0, y: 0 });
  };

  const phoebeAbuseCount = telemetry.phoebeThrows + telemetry.phoebeTaps;
  const summonsUnlocked = phoebeAbuseCount >= SUMMONS_UNLOCK_COUNT;
  const availableModes: ReceiptMode[] = summonsUnlocked
    ? ['bill', 'lyric', 'pass', 'summons']
    : ['bill', 'lyric', 'pass'];

  const unfedFraction = revealPercent / 100 - 1;
  const tearAngleDeg = -(tearProgress * 16 + Math.max(0, livePullOffset.x) * 0.12);
  const elasticPullY = Math.min(2, tearProgress * 2 + livePullOffset.y * 0.06);

  const tearTransform =
    status === 'hanging' && tearProgress > 0
      ? `translate3d(0px, ${elasticPullY.toFixed(1)}px, 0) rotate(${tearAngleDeg.toFixed(2)}deg)`
      : undefined;

  return (
    <div className="mt-6 md:mt-14">
      <div className="page-rise flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/tools"
          className="inline-flex items-center gap-1.5 text-xs font-medium tracking-[0.14em] text-[var(--color-ink-muted)] transition-colors hover:text-[var(--color-rose-deep)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{rp.backToTools}</span>
        </Link>
        <span className="eyebrow inline-flex items-center gap-2">
          <StarSparkle size={12} className="text-[var(--color-rose)]" />
          <span>{rp.eyebrow}</span>
        </span>
      </div>

      <header className="page-rise mt-4 max-w-3xl [--page-rise-delay:70ms]">
        <h1 className="font-display page-title text-3xl font-medium text-[var(--color-ink)] sm:text-4xl md:text-5xl">
          {rp.title}
        </h1>
        <p className="mt-2.5 text-sm leading-relaxed text-[var(--color-ink-muted)] md:text-base">
          {rp.subtitle}
        </p>
      </header>

      <div className="hairline my-6 md:my-9" />

      <div className="page-rise-list grid items-start gap-7 lg:grid-cols-[380px_minmax(0,1fr)] lg:gap-8">
        {/* 左侧：复古热敏小票机 */}
        <section className="flex flex-col items-center">
          <div
            className={`receipt-printer-body relative z-20 w-full max-w-[360px] rounded-[1.6rem] p-4 pb-5 sm:rounded-[1.75rem] sm:p-5 sm:pb-6 ${
              status === 'printing' ? 'is-printing' : ''
            }`}
          >
            {/* 机身铭牌、纸卷透视窗与 LED */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className={`receipt-led-ok h-2.5 w-2.5 rounded-full bg-emerald-400 ${
                    status === 'printing' ? 'animate-pulse' : ''
                  }`}
                />
                <span className="font-mono text-[11px] font-semibold tracking-[0.14em] text-[#5e4d47]">
                  TAROKIKI POS-88
                </span>
              </div>

              {/* 纸卷仓透视小窗：走纸时纸卷滚筒同步转动 */}
              <div
                className="receipt-roll-window h-4 w-16 overflow-hidden rounded-full border border-[#5e4d47]/20 p-[2px]"
                aria-hidden="true"
              >
                <div
                  className={`receipt-roll-drum h-full w-full rounded-full ${
                    status === 'printing' ? 'is-spinning' : ''
                  }`}
                />
              </div>
            </div>

            <div className="mt-3 flex min-h-10 items-center justify-between gap-2 rounded-lg border border-[#4a3a35]/25 bg-[#262c25] px-3 py-2 font-mono text-[11px] shadow-inner">
              <span className="font-semibold text-[#e3f9df]">
                {status === 'printing'
                  ? rp.lcdPrinting
                  : status === 'tearing' || tearProgress > 0
                    ? `${rp.lcdTearing} ${Math.round(tearProgress * 100)}%`
                    : status === 'hanging'
                      ? rp.lcdHanging
                      : rp.lcdReady}
              </span>
              <span className="text-right text-[#b9e6b2]">
                {relaxMode ? rp.relaxCombo(relaxCount) : rp.lcdSkips(telemetry.trackSwitches)}
              </span>
            </div>

            {/* 模式拨片（互动达阈值后解锁第 4 个「菲比传票」模式） */}
            <fieldset className="mt-3 grid min-w-0 grid-cols-2 gap-1.5">
              <legend className="sr-only">{rp.modeLabel}</legend>
              {availableModes.map((itemMode) => {
                const isSummons = itemMode === 'summons';
                return (
                  <label
                    key={itemMode}
                    className={!summonsUnlocked && itemMode === 'pass' ? 'col-span-2' : undefined}
                  >
                    <input
                      className="peer sr-only"
                      type="radio"
                      name="receipt-mode"
                      value={itemMode}
                      checked={mode === itemMode}
                      onChange={() => {
                        warmUpPrinterAudio();
                        playButtonClickSound();
                        setMode(itemMode);
                      }}
                    />
                    <span
                      className={`flex min-h-10 cursor-pointer items-center justify-center rounded-lg border border-[#5e4d47]/20 bg-white/35 px-2 py-1.5 text-center text-xs font-medium transition-colors hover:bg-white/65 peer-checked:border-[var(--color-rose-deep)]/55 peer-checked:bg-[#fff1f3] peer-checked:font-semibold peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--color-rose-deep)] ${
                        isSummons ? 'text-red-800' : 'text-[var(--color-ink)]'
                      }`}
                    >
                      {rp.modes[itemMode]}
                    </span>
                  </label>
                );
              })}
            </fieldset>

            <label className="mt-2.5 flex items-center gap-2.5 text-xs font-medium text-[#5e4d47]">
              <span className="shrink-0">{rp.nameLabel}</span>
              <input
                type="text"
                maxLength={20}
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder={rp.namePlaceholder}
                className="min-h-9 min-w-0 flex-1 rounded-lg border border-[#5e4d47]/20 bg-white/65 px-2.5 py-1.5 text-[var(--color-ink)] placeholder:text-[#76635c] focus:outline-2 focus:outline-[var(--color-rose-deep)]"
              />
            </label>

            <div className="mt-3 grid grid-cols-[minmax(0,1fr)_6.5rem] gap-2 pb-1">
              <button
                type="button"
                disabled={printDisabled}
                onClick={handlePrint}
                className="receipt-key-btn inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[var(--color-rose-deep)] px-2 py-2 text-center text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-55"
              >
                <Printer className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{status === 'printing' ? rp.printingBtn : rp.printBtn}</span>
              </button>

              <button
                type="button"
                role="switch"
                onClick={handleToggleRelaxMode}
                aria-checked={relaxMode}
                className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-1.5 text-xs font-semibold transition-colors ${
                  relaxMode
                    ? 'border-[var(--color-rose-deep)]/50 bg-[#fff1f3] text-[var(--color-ink)]'
                    : 'border-[#5e4d47]/20 bg-white/35 text-[#5e4d47] hover:bg-white/65'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`inline-flex h-3.5 w-6 shrink-0 items-center rounded-full px-0.5 ${
                    relaxMode ? 'justify-end bg-[var(--color-rose-deep)]' : 'bg-[#826f65]'
                  }`}
                >
                  <span className="h-2.5 w-2.5 rounded-full bg-white" />
                </span>
                <span>{rp.relaxBtn}</span>
              </button>
            </div>

            <div className="relative mt-3">
              <div className="receipt-slot relative z-10 h-4 w-full overflow-hidden rounded-full">
                <div
                  className="receipt-thermal-glow h-full w-full"
                  style={{ opacity: status === 'printing' ? 0.9 : 0 }}
                />
              </div>

              <div
                className="receipt-hang-anchor"
                style={{ '--receipt-tip-height': `${PAPER_TIP_HEIGHT}px` } as React.CSSProperties}
              >
                {activeReceipt ? (
                  <div
                    ref={feedViewportRef}
                    className={`receipt-feed-viewport flex flex-col items-center ${
                      status === 'hanging' || status === 'tearing' ? 'is-tearable' : ''
                    }`}
                  >
                    {/* 撕裂尖端实时掉落的微小纸屑 */}
                    {specks.map((sp) => (
                      <span
                        key={sp.id}
                        className="receipt-confetti-speck"
                        style={
                          {
                            left: `${sp.leftPct}%`,
                            '--sx': `${sp.sx}px`,
                            '--sy': `${sp.sy}px`,
                            '--sr': `${sp.sr}deg`,
                          } as React.CSSProperties
                        }
                      />
                    ))}

                    <div
                      key={activeReceipt.id}
                      ref={feedPaperRef}
                      onPointerDown={handleHangPointerDown}
                      onPointerMove={handleHangPointerMove}
                      onPointerUp={handleHangPointerEnd}
                      onPointerCancel={handleHangPointerEnd}
                      onLostPointerCapture={handleHangPointerEnd}
                      className={`receipt-feed-paper ${tearProgress === 0 ? 'is-joined' : ''} ${
                        status === 'hanging' ? 'is-grabbable' : ''
                      }`}
                      style={{
                        transform:
                          status === 'printing'
                            ? `translateY(calc((100% - var(--receipt-tip-height)) * ${unfedFraction}))`
                            : undefined,
                      }}
                    >
                      <div className="receipt-paper receipt-paper-tip w-full" aria-hidden="true" />
                      <div
                        className={`receipt-tear-sheet flex w-full justify-center ${
                          status === 'tearing' ? 'receipt-tear-flyout pointer-events-none' : ''
                        }`}
                        style={
                          status === 'tearing'
                            ? ({
                                '--tear-y': `${elasticPullY}px`,
                                '--tear-rot': `${tearAngleDeg}deg`,
                              } as React.CSSProperties)
                            : {
                                transform: tearTransform,
                                transition: isDraggingTear
                                  ? undefined
                                  : 'transform 220ms cubic-bezier(0.22, 1.15, 0.36, 1)',
                              }
                        }
                      >
                        <ReceiptSheet receipt={activeReceipt} />
                      </div>
                    </div>

                    {status === 'hanging' && (
                      <button
                        type="button"
                        onClick={handleAutoProgressiveTear}
                        className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-[var(--color-rose)]/45 bg-[var(--color-cream)] px-4 py-1.5 text-xs font-semibold text-[var(--color-rose-deep)] shadow-sm transition hover:bg-white active:scale-95"
                      >
                        <Scissors className="h-3.5 w-3.5" />
                        <span>
                          {tearProgress > 0
                            ? `${rp.tearContinueCta} (${Math.round(tearProgress * 100)}%)`
                            : rp.tearCta}
                        </span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="receipt-paper receipt-paper-tip w-full max-w-[312px]" aria-hidden="true" />
                )}
              </div>
            </div>
          </div>

          {paperSpacerPx > 0 && (
            <div
              className="pointer-events-none w-full shrink-0"
              style={{ height: `${paperSpacerPx}px` }}
              aria-hidden="true"
            />
          )}
        </section>

        {/* 右侧：桌面已撕下的小票堆 */}
        <section className="receipt-desk glass-card min-h-[340px] min-w-0 rounded-[1.6rem] p-4 sm:rounded-[1.75rem] sm:p-6 md:p-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-xl font-medium text-[var(--color-ink)] sm:text-2xl">
                {rp.deskTitle}
              </h2>
              <p className="mt-0.5 text-xs text-[var(--color-ink-muted)]">
                {rp.deskCount(deskReceipts.length)}
              </p>
            </div>
            {deskReceipts.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  warmUpPrinterAudio();
                  playButtonClickSound();
                  setDeskReceipts([]);
                }}
                className="inline-flex items-center gap-1 rounded-full border border-[var(--color-ink)]/15 px-3 py-1 text-xs text-[var(--color-ink-muted)] transition hover:border-red-400/50 hover:text-red-700"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{rp.clearDesk}</span>
              </button>
            )}
          </div>

          <div className="hairline my-4" />

          {deskReceipts.length === 0 ? (
            <div className="flex min-h-[220px] flex-col items-center justify-center px-3 text-center text-sm text-[var(--color-ink-muted)] sm:min-h-[260px]">
              <Printer className="mb-3 h-8 w-8 opacity-30" />
              <p>{rp.deskEmpty}</p>
            </div>
          ) : (
            <div className="receipt-desk-grid grid gap-6">
              {deskReceipts.map((item) => {
                const isNewest = item.id === newestDeskId;
                return (
                  <div
                    key={item.id}
                    className={`flex flex-col items-center ${isNewest ? 'receipt-desk-drop' : ''}`}
                  >
                    <ReceiptSheet receipt={item} onDesk popStamp={isNewest} />
                    <div className="mt-3 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          warmUpPrinterAudio();
                          playButtonClickSound();
                          exportReceiptAsPng(item);
                        }}
                        className="inline-flex items-center gap-1 rounded-full bg-[var(--color-ink)] px-3.5 py-1.5 text-xs font-medium text-[var(--color-cream)] transition hover:opacity-90 active:scale-95"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>{rp.savePng}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          warmUpPrinterAudio();
                          playTearFinishSnap(true);
                          setDeskReceipts((prev) => prev.filter((entry) => entry.id !== item.id));
                        }}
                        aria-label={rp.discardOne}
                        className="inline-flex items-center justify-center rounded-full border border-[var(--color-ink)]/15 p-1.5 text-[var(--color-ink-muted)] transition hover:border-red-400/50 hover:text-red-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
