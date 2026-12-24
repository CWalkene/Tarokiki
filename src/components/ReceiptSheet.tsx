import React, { useMemo } from 'react';
import {
  RECEIPT_COLORS,
  buildBarcodeBars,
  type ReceiptData,
} from '../utils/receiptGenerator';

interface ReceiptSheetProps {
  receipt: ReceiptData;
  onDesk?: boolean;
  popStamp?: boolean;
  hideStamp?: boolean;
  customTransform?: string;
}

export const ReceiptSheet: React.FC<ReceiptSheetProps> = ({
  receipt,
  onDesk = false,
  popStamp = false,
  hideStamp = false,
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
          aria-hidden={hideStamp || undefined}
          className={`receipt-stamp max-w-full text-center text-[9.5px] sm:text-[10px] ${
            !hideStamp && popStamp ? 'is-pop' : ''
          }`}
          style={{ color: stampColor, opacity: hideStamp ? 0 : undefined }}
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
