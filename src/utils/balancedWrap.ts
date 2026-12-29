export const CLOSING_PUNCT_RE = /^[，。！？、；：～,.!?;:]$/u;
export const CLAUSE_BREAK_PUNCT_RE = /^[，。！？、；：,!?;:]$/u;
export const TRAILING_AVOID_RE = /^[这那每各在和与为向从把被将给祝愿场个位份次段首不]$/u;
export const LEADING_AVOID_RE = /^[的了着过吧呀呢啊嘛吗来地得]$/u;

export const zhWordSegmenter =
  typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter('zh-CN', { granularity: 'word' })
    : null;

export interface BalancedBreakToken {
  text: string;
  preferBreakAfter: boolean;
  isLatinWord: boolean;
}

/**
 * 基于词组、标点停顿与避头尾规则，用动态规划求均衡折行断点（单位：字号 em）。
 */
export function computeBalancedBreaks(
  tokens: readonly BalancedBreakToken[],
  measureUnits: (from: number, to: number) => number,
  maxRowUnits: number,
  totalUnits: number,
): number[] {
  const n = tokens.length;
  if (n <= 1) return [n];

  const safeMaxRowUnits = Math.max(1, maxRowUnits);
  const minLines = Math.max(2, Math.ceil(totalUnits / safeMaxRowUnits));
  const idealUnits = totalUnits / minLines;
  const dp = new Float64Array(n + 1).fill(Infinity);
  const nextBreak = new Int32Array(n + 1).fill(n);
  dp[n] = 0;

  for (let i = n - 1; i >= 0; i--) {
    for (let j = i + 1; j <= n; j++) {
      const lineUnits = measureUnits(i, j);
      if (j > i + 1 && lineUnits > safeMaxRowUnits) break;
      const isLastLine = j === n;
      const diff = lineUnits - idealUnits;
      let cost = 18 + diff * diff * 1.15;
      if (lineUnits < 2.2) cost += 14;
      for (let k = i; k < j - 1; k++) {
        if (tokens[k].preferBreakAfter && measureUnits(i, k + 1) >= 3.5) {
          cost += 8;
        }
      }
      if (!isLastLine) {
        if (diff < 0) cost += 0.45;
        const lastTok = tokens[j - 1];
        const nextTok = tokens[j];
        if (lastTok.preferBreakAfter) {
          cost -= lineUnits >= 3.5 ? 12 : 5;
        }
        if (lastTok.isLatinWord !== nextTok.isLatinWord) {
          cost -= 2.5;
        }
        if (TRAILING_AVOID_RE.test(lastTok.text)) {
          cost += 8;
        }
        if (LEADING_AVOID_RE.test(nextTok.text)) {
          cost += 10;
        }
      }
      const total = cost + dp[j];
      if (total < dp[i]) {
        dp[i] = total;
        nextBreak[i] = j;
      }
    }
  }

  const breaks: number[] = [];
  let start = 0;
  while (start < n) {
    const end = Math.max(start + 1, nextBreak[start]);
    breaks.push(end);
    start = end;
  }
  return breaks;
}

const TEXT_CLOSING_PUNCT_RE = /^[，。！？、；：～,.!?;:\u2014]$/u;
const TEXT_CLAUSE_BREAK_PUNCT_RE = /^[，。！？、；：,!?;:\u2014]$/u;
const TEXT_LATIN_CHAR_RE = /[\p{Script=Latin}0-9'’\-]/u;

interface TextWrapToken extends BalancedBreakToken {
  leadSpace: string;
}

function tokenizeTextParagraph(text: string): TextWrapToken[] {
  const rawUnits = zhWordSegmenter
    ? Array.from(zhWordSegmenter.segment(text), (part) => part.segment).filter(Boolean)
    : Array.from(text);

  const tokens: TextWrapToken[] = [];
  let pendingSpace = '';

  for (const unit of rawUnits) {
    if (!unit.trim()) {
      pendingSpace = ' ';
      continue;
    }

    const chars = Array.from(unit);
    const allClosing = chars.every((ch) => TEXT_CLOSING_PUNCT_RE.test(ch));
    if (allClosing && tokens.length > 0 && pendingSpace === '') {
      const prev = tokens[tokens.length - 1];
      prev.text += unit;
      if (TEXT_CLAUSE_BREAK_PUNCT_RE.test(chars[chars.length - 1])) {
        prev.preferBreakAfter = true;
      }
      continue;
    }

    const isLatinWord = chars.every((ch) => TEXT_LATIN_CHAR_RE.test(ch));
    if (isLatinWord && pendingSpace === '' && tokens.length > 0) {
      const prev = tokens[tokens.length - 1];
      if (prev.isLatinWord && !prev.preferBreakAfter) {
        prev.text += unit;
        continue;
      }
    }

    tokens.push({
      text: unit,
      leadSpace: tokens.length > 0 ? pendingSpace : '',
      preferBreakAfter: TEXT_CLAUSE_BREAK_PUNCT_RE.test(chars[chars.length - 1]),
      isLatinWord,
    });
    pendingSpace = '';
  }

  return tokens;
}

function joinTokens(tokens: readonly TextWrapToken[], from: number, to: number): string {
  let out = '';
  for (let i = from; i < to; i++) {
    out += (i > from ? tokens[i].leadSpace : '') + tokens[i].text;
  }
  return out;
}

export interface WrapBalancedOptions {
  /** 折行时移除非末行行尾逗号，避免居中排版视觉偏斜 */
  trimBreakComma?: boolean;
}

/**
 * 将纯文本按词组、标点停顿与避头尾规则做均衡折行，返回行数组。
 */
export function wrapBalancedText(
  text: string,
  maxWidthPx: number,
  unitPx: number,
  measureWidthPx: (sample: string) => number,
  options?: WrapBalancedOptions,
): string[] {
  const safeUnit = Math.max(10, unitPx);
  const maxRowUnits = maxWidthPx / safeUnit;
  const paragraphs = text.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;

    const totalUnits = measureWidthPx(trimmed) / safeUnit;
    if (totalUnits <= maxRowUnits) {
      lines.push(trimmed);
      continue;
    }

    const tokens = tokenizeTextParagraph(trimmed);
    if (tokens.length <= 1) {
      lines.push(trimmed);
      continue;
    }

    const breaks = computeBalancedBreaks(
      tokens,
      (from, to) => measureWidthPx(joinTokens(tokens, from, to)) / safeUnit,
      maxRowUnits,
      totalUnits,
    );

    const paraLines: string[] = [];
    let start = 0;
    for (const end of breaks) {
      paraLines.push(joinTokens(tokens, start, end));
      start = end;
    }

    if (options?.trimBreakComma && paraLines.length > 1) {
      for (let i = 0; i < paraLines.length - 1; i++) {
        paraLines[i] = paraLines[i].replace(/[，,]+$/u, '');
      }
    }
    lines.push(...paraLines);
  }

  return lines.length > 0 ? lines : [text];
}
