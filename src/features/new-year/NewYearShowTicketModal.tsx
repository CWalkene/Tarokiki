import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Download, Ticket, X } from 'lucide-react';
import { ReceiptSheet } from '../../components/ui/ReceiptSheet';
import { useLocale } from '../../context/LocaleContext';
import {
  useAnimatedMount,
  useModalDialogLightDismiss,
  useModalDialogSync,
} from '../../hooks/useOverlay';
import { exportReceiptAsPng, type ReceiptData } from '../../lib/receiptCanvas';
import {
  playPrinterStepTick,
  playStampThudSound,
  releasePrinterAudioSession,
} from '../../audio/receiptPrinterAudio';
import '../../styles/receipt.css';

const GUEST_STORAGE_KEY = 'tarokiki-ny-ticket-guest-v1';
const SEAT_NO_STORAGE_KEY = 'tarokiki-ny-ticket-no-v1';
const PRINT_STEP_INTERVAL_MS = 68;

const pad2 = (n: number) => String(Math.max(0, Math.floor(n))).padStart(2, '0');

function formatTicketTimestamp(timestampMs: number): string {
  const date = new Date(timestampMs);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(
    date.getHours(),
  )}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

function isNewYearWindow(timestampMs: number): boolean {
  const d = new Date(timestampMs);
  const month = d.getMonth();
  const day = d.getDate();
  const hour = d.getHours();
  return (month === 11 && day === 31 && hour >= 23) || (month === 0 && day === 1 && hour < 2);
}

function getOrCreateTicketTail(): string {
  try {
    const existing = window.localStorage.getItem(SEAT_NO_STORAGE_KEY);
    if (existing && /^\d{4}$/.test(existing)) return existing;
    const generated = String(Math.floor(1 + Math.random() * 9999)).padStart(4, '0');
    window.localStorage.setItem(SEAT_NO_STORAGE_KEY, generated);
    return generated;
  } catch {
    return String(Math.floor(1 + Math.random() * 9999)).padStart(4, '0');
  }
}

function readStoredGuest(): string {
  try {
    return window.localStorage.getItem(GUEST_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export interface NewYearShowTicketModalProps {
  open: boolean;
  onClose: () => void;
  isLiveEdition: boolean;
  runId: number;
  eventTimestampMs: number;
  peakPresence: number | null;
  soundEnabled?: boolean;
}

export const NewYearShowTicketModal: React.FC<NewYearShowTicketModalProps> = ({
  open,
  onClose,
  isLiveEdition,
  runId,
  eventTimestampMs,
  peakPresence,
  soundEnabled = true,
}) => {
  const { t } = useLocale();
  const tk = t.countdown.ticket;

  const [guestName, setGuestName] = useState<string>(() =>
    typeof window !== 'undefined' ? readStoredGuest() : '',
  );
  const [ticketTail] = useState<string>(() =>
    typeof window !== 'undefined' ? getOrCreateTicketTail() : '0001',
  );
  const [downloaded, setDownloaded] = useState(false);
  const [revealPercent, setRevealPercent] = useState(0);
  const [printFinished, setPrintFinished] = useState(false);
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const downloadTimerRef = useRef<number | null>(null);
  const printTimerRef = useRef<number | null>(null);
  const stampTimerRef = useRef<number | null>(null);
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const didWarmAudioRef = useRef(false);

  const reducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const { mounted, visible } = useAnimatedMount(open, {
    exitMs: reducedMotion ? 120 : 260,
    doubleRaf: true,
  });
  const closingByEffectRef = useModalDialogSync(dialogRef, mounted);
  const lightDismissHandlers = useModalDialogLightDismiss(onClose);

  // 打开弹窗时模拟热敏打印机逐格出票，吐完后落印并显示操作区
  useEffect(() => {
    const clearTimers = () => {
      if (printTimerRef.current !== null) {
        window.clearInterval(printTimerRef.current);
        printTimerRef.current = null;
      }
      if (stampTimerRef.current !== null) {
        window.clearTimeout(stampTimerRef.current);
        stampTimerRef.current = null;
      }
    };

    const releaseIfAcquired = () => {
      if (!didWarmAudioRef.current) return;
      didWarmAudioRef.current = false;
      releasePrinterAudioSession();
    };

    if (!open) {
      clearTimers();
      releaseIfAcquired();
      return;
    }

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      setRevealPercent(100);
      setPrintFinished(true);
      return;
    }

    if (soundEnabledRef.current) {
      didWarmAudioRef.current = true;
    }

    let current = 0;
    let stepCount = 0;
    setRevealPercent(0);
    setPrintFinished(false);

    printTimerRef.current = window.setInterval(() => {
      stepCount += 1;
      const stepSize = stepCount % 3 === 0 ? 10 : 6;
      current = Math.min(100, current + stepSize);
      setRevealPercent(current);
      if (soundEnabledRef.current) {
        playPrinterStepTick(stepCount);
      }

      if (current >= 100) {
        if (printTimerRef.current !== null) {
          window.clearInterval(printTimerRef.current);
          printTimerRef.current = null;
        }
        setPrintFinished(true);
        if (soundEnabledRef.current) {
          stampTimerRef.current = window.setTimeout(() => {
            stampTimerRef.current = null;
            playStampThudSound();
          }, 160);
        }
      }
    }, PRINT_STEP_INTERVAL_MS);

    return () => {
      clearTimers();
      releaseIfAcquired();
    };
  }, [open]);

  // 退场动画完全结束后再重置票据状态，避免淡出途中画面闪回
  useEffect(() => {
    if (mounted) return;
    setRevealPercent(0);
    setPrintFinished(false);
    setDownloaded(false);
  }, [mounted]);

  useEffect(
    () => () => {
      if (downloadTimerRef.current !== null) {
        window.clearTimeout(downloadTimerRef.current);
      }
    },
    [],
  );

  const handleGuestChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const next = event.target.value;
    setGuestName(next);
    try {
      if (next.trim()) {
        window.localStorage.setItem(GUEST_STORAGE_KEY, next);
      } else {
        window.localStorage.removeItem(GUEST_STORAGE_KEY);
      }
    } catch {
      // 忽略无痕模式下存储受限
    }
  };

  const receipt = useMemo<ReceiptData>(() => {
    const sessionCode = runId > 0 ? String(runId).slice(-4).padStart(4, '0') : 'LIVE';
    const serialNo = `SP-${sessionCode}-${ticketTail}`;
    const items: ReceiptData['items'] = [
      {
        label: tk.sessionLabel,
        amount: isLiveEdition ? tk.sessionLive : tk.sessionReplay,
      },
      {
        label: tk.tracksLabel,
        detail: tk.tracksValue,
      },
      {
        label: tk.statusLabel,
        amount: isLiveEdition ? tk.statusLive : tk.statusReplay,
      },
    ];

    const isMidnightWindow = isNewYearWindow(eventTimestampMs);
    const trimmedGuest = guestName.trim();
    const togetherBody =
      peakPresence !== null && peakPresence >= 2
        ? tk.togetherMany(peakPresence)
        : tk.togetherSolo;

    return {
      id: `ny-ticket-${serialNo}`,
      variant: 'special-show',
      storeTitle: tk.storeTitle,
      storeSubtitle: tk.storeSubtitle,
      serialNo,
      printedAt: formatTicketTimestamp(eventTimestampMs),
      customerName: trimmedGuest || tk.defaultGuest,
      items,
      highlightTitle: tk.togetherTitle,
      highlightBody: togetherBody,
      noteLines: [isMidnightWindow ? tk.noteNewYear : tk.noteAnytime, tk.noteKeep],
      totalLabel: tk.totalLabel,
      totalValue: tk.totalValue,
      stampText: tk.stampText,
      stampTone: 'rose',
      barcodeValue: `TRK-SP-${sessionCode}-${ticketTail}`,
      footerText: tk.footerText,
      tiltDeg: 0,
    };
  }, [eventTimestampMs, guestName, isLiveEdition, peakPresence, runId, ticketTail, tk]);

  const handleDownload = () => {
    exportReceiptAsPng(receipt);
    setDownloaded(true);
    if (downloadTimerRef.current !== null) {
      window.clearTimeout(downloadTimerRef.current);
    }
    downloadTimerRef.current = window.setTimeout(() => {
      downloadTimerRef.current = null;
      setDownloaded(false);
    }, 2600);
  };

  if (!mounted || typeof document === 'undefined') return null;

  const isPrinting = !printFinished;
  const paperTransform =
    revealPercent === 0
      ? 'translate3d(0, calc(-100% - 14px), 0)'
      : `translate3d(0, ${revealPercent - 100}%, 0)`;

  return createPortal(
    <dialog
      ref={dialogRef}
      data-visible={visible ? 'true' : 'false'}
      aria-labelledby={titleId}
      data-no-firework="true"
      {...({ closedby: 'any' } as React.DialogHTMLAttributes<HTMLDialogElement>)}
      {...lightDismissHandlers}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClose={() => {
        if (!closingByEffectRef.current && open) {
          onClose();
        }
      }}
      className={`site-modal-dialog site-modal-dialog--dark m-auto hidden max-h-[92dvh] w-[min(calc(100vw-2rem),380px)] flex-col items-center overflow-y-auto rounded-[1.75rem] border border-white/14 bg-[rgba(18,14,32,0.88)] px-4 pt-4 pb-5 text-inherit shadow-[0_32px_70px_-18px_rgba(0,0,0,0.75),0_0_40px_-16px_rgba(239,177,201,0.32)] open:flex sm:px-6 sm:pt-5 sm:pb-6 ${
        open ? '' : 'pointer-events-none'
      }`}
      style={{ touchAction: 'pan-y' }}
    >
      <div className="mb-3.5 flex w-full items-center justify-between gap-3">
        <h2
          id={titleId}
          className="inline-flex items-center gap-1.5 text-sm font-medium tracking-wide text-[#fff4fa]"
        >
          <Ticket className="h-4 w-4 text-[var(--color-gold,#f5d39b)]" aria-hidden="true" />
          <span>{tk.modalTitle}</span>
        </h2>
        <button
          type="button"
          autoFocus
          onClick={onClose}
          aria-label={tk.closeAria}
          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-white/14 bg-white/[0.06] text-[#e8dce6] transition-colors hover:border-white/28 hover:bg-white/[0.12] hover:text-white"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* 顶部热敏出纸口 + 步进出票动画（仅裁切出纸口上方，保留锯齿与星光投影） */}
      <div className="flex w-full max-w-[332px] flex-col items-center">
        <div
          className="receipt-slot relative z-10 h-3.5 w-full overflow-hidden rounded-full border border-white/10"
          aria-hidden="true"
        >
          <div
            className="receipt-thermal-glow h-full w-full"
            style={{ opacity: isPrinting && revealPercent < 100 ? 0.92 : 0 }}
          />
        </div>

        <div
          className="relative -mt-1 flex w-full justify-center pt-2 pb-3"
          style={{ clipPath: 'inset(0 -48px -48px -48px)' }}
        >
          <div
            className="receipt-feed-paper items-center"
            style={{
              transform: paperTransform,
            }}
          >
            <div className="w-full max-w-[312px] drop-shadow-[0_18px_32px_rgba(239,177,201,0.18)]">
              <ReceiptSheet receipt={receipt} popStamp={printFinished} hideStamp={!printFinished} />
            </div>
          </div>
        </div>
      </div>

      {/* 出票完成后柔和浮现署名输入与保存按钮 */}
      <div
        inert={!printFinished || undefined}
        className={`mt-2 flex w-full max-w-[312px] flex-col gap-2.5 transition-all duration-500 ${
          printFinished
            ? 'translate-y-0 opacity-100'
            : 'translate-y-2 opacity-0'
        }`}
      >
        <label className="flex items-center gap-2 rounded-xl border border-white/14 bg-white/[0.06] px-3 py-2 text-xs text-[#e8dce6] transition-colors focus-within:border-[var(--color-rose)]/65 focus-within:bg-white/[0.09]">
          <span className="shrink-0 text-[#cbb9c9]">{tk.guestLabel}</span>
          <input
            id="ny-ticket-guest"
            name="ny-ticket-guest"
            type="text"
            maxLength={20}
            value={guestName}
            onChange={handleGuestChange}
            placeholder={tk.guestPlaceholder}
            className="min-w-0 flex-1 bg-transparent text-xs text-[#fff8fc] placeholder:text-[#9c899b] focus:outline-none"
          />
        </label>

        <button
          type="button"
          onClick={handleDownload}
          className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[linear-gradient(135deg,#e8a4bd_0%,#c97595_100%)] px-4 py-2.5 text-sm font-semibold text-white shadow-[0_10px_24px_-10px_rgba(232,164,189,0.7)] transition-all hover:brightness-105 active:scale-[0.98]"
        >
          {downloaded ? (
            <Check className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Download className="h-4 w-4" aria-hidden="true" />
          )}
          <span>{downloaded ? tk.downloadedHint : tk.downloadBtn}</span>
        </button>
      </div>
    </dialog>,
    document.body,
  );
};
