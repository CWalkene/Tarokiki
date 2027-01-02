export const RECEIPT_COLORS = {
  ink: '#2d2422',
  muted: '#7c6a64',
  stamp: {
    crimson: '#c0392b',
    rose: '#b85c75',
    ink: '#3d312e',
  },
} as const;

export function buildBarcodeBars(seed: string): number[] {
  if (!seed) return [];
  return Array.from({ length: 34 }, (_, index) => {
    const code = seed.charCodeAt(index % seed.length);
    return (code % 3) + 1;
  });
}

export type ReceiptMode = 'bill' | 'lyric' | 'pass' | 'summons';

export interface ReceiptLineItem {
  label: string;
  qty?: string;
  amount?: string;
  detail?: string;
}

export interface ReceiptData {
  id: string;
  variant: ReceiptMode | 'special-show';
  storeTitle: string;
  storeSubtitle: string;
  serialNo: string;
  printedAt: string;
  customerName: string;
  items: ReceiptLineItem[];
  highlightTitle?: string;
  highlightBody?: string;
  noteLines: string[];
  totalLabel: string;
  totalValue: string;
  stampText: string;
  stampTone: 'rose' | 'crimson' | 'ink';
  barcodeValue: string;
  footerText: string;
  tiltDeg: number;
}

const receiptGraphemes =
  typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;

function wrapCanvasText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const tokens = text.match(/\s+|[\p{Ps}“‘]*[\p{Script=Han}][、。，！？：；…％\p{Pe}”’]*|[^\s\p{Script=Han}]+/gu) ?? [];
  const lines: string[] = [];
  let current = '';
  for (const token of tokens) {
    if (!token.trim()) {
      if (current) current += ' ';
      continue;
    }
    if (current && ctx.measureText(current + token).width > maxWidth) {
      lines.push(current.trimEnd());
      current = '';
    }
    if (ctx.measureText(token).width <= maxWidth) {
      current += token;
      continue;
    }
    const characters = receiptGraphemes
      ? Array.from(receiptGraphemes.segment(token), ({ segment }) => segment)
      : Array.from(token);
    for (const character of characters) {
      if (current && ctx.measureText(current + character).width > maxWidth) {
        lines.push(current);
        current = '';
      }
      current += character;
    }
  }
  if (current) lines.push(current.trimEnd());
  return lines;
}

/** 用原生 Canvas 2D 导出高清 2x 复古热敏小票 PNG */
export function exportReceiptAsPng(receipt: ReceiptData): void {
  const scale = 2;
  const width = 360;
  const padX = 24;
  const innerW = width - padX * 2;
  const mono = 'ui-monospace, "Cascadia Mono", "JetBrains Mono", Consolas, monospace';

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const { ink, muted } = RECEIPT_COLORS;
  const right = width - padX;
  const center = width / 2;
  const paint: (() => void)[] = [];
  let y = 28;

  // 测量与绘制共用同一套行距，延迟绘制以便按实际内容设置画布高度。
  const placeText = (
    text: string,
    font: string,
    x: number,
    top: number,
    maxWidth: number,
    lineHeight: number,
    align: CanvasTextAlign = 'left',
    color: string = ink,
  ) => {
    ctx.font = font;
    const lines = wrapCanvasText(ctx, text, maxWidth);
    paint.push(() => {
      ctx.font = font;
      ctx.fillStyle = color;
      ctx.textAlign = align;
      ctx.textBaseline = 'middle';
      lines.forEach((line, index) => ctx.fillText(line, x, top + (index + 0.5) * lineHeight));
    });
    return lines.length * lineHeight;
  };

  const placeRule = () => {
    const ruleY = y + 8;
    paint.push(() => {
      ctx.strokeStyle = 'rgba(45, 36, 34, 0.25)';
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(padX, ruleY);
      ctx.lineTo(right, ruleY);
      ctx.stroke();
      ctx.setLineDash([]);
    });
    y += 17;
  };

  const placeRow = (label: string, value: string, font: string, lineHeight: number) => {
    ctx.font = font;
    const valueWidth = Math.min(innerW * 0.58, ctx.measureText(value).width);
    const labelHeight = placeText(label, font, padX, y, innerW - valueWidth - 10, lineHeight);
    const valueHeight = placeText(value, font, right, y, valueWidth, lineHeight, 'right');
    y += Math.max(labelHeight, valueHeight);
  };

  y += placeText(receipt.storeTitle, `700 17px ${mono}`, center, y, innerW, 22, 'center');
  y += 3;
  const metaFont = `500 11px ${mono}`;
  y += placeText(receipt.storeSubtitle, metaFont, center, y, innerW, 16, 'center', muted);
  placeRule();

  const serial = `NO: ${receipt.serialNo}`;
  ctx.font = metaFont;
  const serialWidth = ctx.measureText(serial).width;
  const dateWidth = ctx.measureText(receipt.printedAt).width;
  const sameLine = serialWidth + dateWidth + 8 <= innerW;
  const dateTop = y + (sameLine ? 0 : 16);
  placeText(serial, metaFont, padX, y, innerW, 16, 'left', muted);
  placeText(
    receipt.printedAt,
    metaFont,
    sameLine ? right : padX,
    dateTop,
    innerW,
    16,
    sameLine ? 'right' : 'left',
    muted,
  );
  y = dateTop + 16;
  const guestLabel = 'GUEST:';
  ctx.font = metaFont;
  const guestOffset = ctx.measureText(`${guestLabel} `).width;
  placeText(guestLabel, metaFont, padX, y, guestOffset, 16, 'left', muted);
  y += placeText(receipt.customerName, metaFont, padX + guestOffset, y, innerW - guestOffset, 16);
  placeRule();

  for (const item of receipt.items) {
    const label = item.qty ? `${item.label} (${item.qty})` : item.label;
    const itemFont = `600 12px ${mono}`;
    if (item.amount) {
      placeRow(label, item.amount, itemFont, 17);
    } else {
      y += placeText(label, itemFont, padX, y, innerW, 17);
    }
    if (item.detail) {
      y += 2;
      y += placeText(item.detail, `500 12px ${mono}`, padX, y, innerW, 17);
    }
    y += 7;
  }

  if (receipt.highlightBody) {
    const boxTop = y + 4;
    const boxPadding = 10;
    const textWidth = innerW - boxPadding * 2;
    y = boxTop + boxPadding;
    if (receipt.highlightTitle) {
      y += placeText(receipt.highlightTitle, `700 11px ${mono}`, padX + boxPadding, y, textWidth, 16) + 3;
    }
    y += placeText(receipt.highlightBody, metaFont, padX + boxPadding, y, textWidth, 17) + boxPadding;
    const boxHeight = y - boxTop;
    paint.push(() => {
      ctx.strokeStyle = 'rgba(45, 36, 34, 0.30)';
      ctx.strokeRect(padX, boxTop, innerW, boxHeight);
    });
  }

  placeRule();
  placeRow(receipt.totalLabel, receipt.totalValue, `700 14px ${mono}`, 19);
  y += 9;
  for (const note of receipt.noteLines) {
    y += placeText(note, metaFont, padX, y, innerW, 16, 'left', muted) + 3;
  }

  const stampFont = `700 11px ${mono}`;
  ctx.font = stampFont;
  const stampWidth = Math.min(innerW - 4, Math.ceil(ctx.measureText(receipt.stampText).width) + 18);
  const stampLines = wrapCanvasText(ctx, receipt.stampText, stampWidth - 16);
  const stampHeight = stampLines.length * 15 + 8;
  const stampY = y + 8 + stampHeight / 2 + Math.sin(0.16) * stampWidth / 2;
  paint.push(() => {
    const stampColor = RECEIPT_COLORS.stamp[receipt.stampTone];
    ctx.save();
    ctx.translate(right - stampWidth / 2 - 2, stampY);
    ctx.rotate(-0.16);
    ctx.strokeStyle = ctx.fillStyle = stampColor;
    ctx.lineWidth = 2;
    ctx.strokeRect(-stampWidth / 2, -stampHeight / 2, stampWidth, stampHeight);
    ctx.font = stampFont;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    stampLines.forEach((line, index) => {
      ctx.fillText(line, 0, (index - (stampLines.length - 1) / 2) * 15);
    });
    ctx.restore();
  });
  y = Math.ceil(stampY + stampHeight / 2 + Math.sin(0.16) * stampWidth / 2) + 10;

  const bars = buildBarcodeBars(receipt.barcodeValue);
  const barY = y;
  paint.push(() => {
    const barWidth = bars.reduce((sum, bar) => sum + bar + 2, -2);
    let x = center - barWidth / 2;
    ctx.save();
    ctx.fillStyle = ink;
    bars.forEach((bar, index) => {
      ctx.globalAlpha = index % 3 === 0 ? 0.92 : 0.65;
      ctx.fillRect(x, barY, bar, 27);
      x += bar + 2;
    });
    ctx.restore();
  });
  y += 34;
  y += placeText(receipt.footerText, `500 10px ${mono}`, center, y, innerW, 15, 'center', muted);

  const height = y + 26;
  canvas.width = width * scale;
  canvas.height = height * scale;
  ctx.scale(scale, scale);
  const toothW = 10;
  const toothH = 6;
  ctx.beginPath();
  ctx.moveTo(0, toothH);
  for (let x = 0; x < width; x += toothW) {
    ctx.lineTo(x + toothW / 2, 0);
    ctx.lineTo(Math.min(width, x + toothW), toothH);
  }
  ctx.lineTo(width, height - toothH);
  for (let x = width; x > 0; x -= toothW) {
    ctx.lineTo(Math.max(0, x - toothW / 2), height);
    ctx.lineTo(Math.max(0, x - toothW), height - toothH);
  }
  ctx.closePath();

  ctx.fillStyle = '#fcf7ec';
  ctx.fill();
  ctx.strokeStyle = 'rgba(74, 58, 53, 0.14)';
  ctx.lineWidth = 1;
  ctx.stroke();

  paint.forEach((draw) => draw());

  const link = document.createElement('a');
  const filePrefix = receipt.variant === 'special-show' ? 'tarokiki-ticket' : 'tarokiki-receipt';
  link.download = `${filePrefix}-${receipt.serialNo}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}
