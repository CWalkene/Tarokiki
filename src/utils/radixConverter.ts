export const MIN_RADIX = 2;
export const MAX_RADIX = 36;
export const MAX_FRACTION_DIGITS = 16;
export const RADIX_DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export type StandardBase = 2 | 8 | 10 | 16;

export interface ParsedRadixNumber {
  negative: boolean;
  integer: bigint;
  /** 小数部分采用精确有理数 numerator / denominator 表示，保证任意进制间互转零浮点漂移 */
  fracNum: bigint;
  fracDen: bigint;
  hasFraction: boolean;
}

export interface ParseRadixResult {
  ok: true;
  value: ParsedRadixNumber;
}

export interface ParseRadixError {
  ok: false;
  reason: 'empty' | 'invalid-format' | 'invalid-digit' | 'too-long';
}

export type RadixParseOutcome = ParseRadixResult | ParseRadixError;

export interface FormatRadixOptions {
  group?: boolean;
  uppercase?: boolean;
  fractionPrecision?: number;
}

export interface FormattedRadixOutput {
  raw: string;
  display: string;
  truncatedFraction: boolean;
}

const MAX_RAW_INPUT_CHARS = 1024;
const MAX_INT_INPUT_CHARS = 256;
const MAX_FRAC_INPUT_CHARS = 48;

/** ASCII 字符 -> 进制数字值查表（255 表示非法字符） */
const CHAR_TO_DIGIT = new Uint8Array(128).fill(255);
for (let i = 0; i < 10; i++) CHAR_TO_DIGIT[48 + i] = i; // '0'-'9'
for (let i = 0; i < 26; i++) {
  CHAR_TO_DIGIT[65 + i] = 10 + i; // 'A'-'Z'
  CHAR_TO_DIGIT[97 + i] = 10 + i; // 'a'-'z'
}

/** 各进制在 Number.MAX_SAFE_INTEGER 内的安全分块长度，避免逐位 BigInt 乘法 */
const SAFE_CHUNK_SIZE = new Uint8Array(MAX_RADIX + 1);
for (let r = MIN_RADIX; r <= MAX_RADIX; r++) {
  SAFE_CHUNK_SIZE[r] = Math.floor(Math.log(Number.MAX_SAFE_INTEGER) / Math.log(r));
}

function gcdBigInt(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x === 0n ? 1n : x;
}

export function clampRadix(radix: number): number {
  if (!Number.isFinite(radix)) return 10;
  return Math.min(MAX_RADIX, Math.max(MIN_RADIX, Math.round(radix)));
}

export function getAllowedCharsetDescription(radix: number): string {
  const safe = clampRadix(radix);
  if (safe <= 10) {
    return `0–${safe - 1}`;
  }
  return `0–9, A–${RADIX_DIGITS[safe - 1]}`;
}

export function getRadixPrefix(radix: number): string {
  if (radix === 2) return '0b';
  if (radix === 8) return '0o';
  if (radix === 16) return '0x';
  return '';
}

/** 识别粘贴文本中的常见进制前缀（0b / 0o / 0x / #十六进制色值） */
export function detectPrefixedRadix(rawInput: string): { radix: StandardBase; stripped: string } | null {
  if (rawInput.length > MAX_RAW_INPUT_CHARS) return null;
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  const sign = trimmed.startsWith('-') ? '-' : trimmed.startsWith('+') ? '+' : '';
  const body = sign ? trimmed.slice(1).trim() : trimmed;

  if (/^0[bB][01_.\s]+$/.test(body)) {
    return { radix: 2, stripped: `${sign}${body.slice(2)}` };
  }
  if (/^0[oO][0-7_.\s]+$/.test(body)) {
    return { radix: 8, stripped: `${sign}${body.slice(2)}` };
  }
  if (/^0[xX][0-9a-fA-F_.\s]+$/.test(body)) {
    return { radix: 16, stripped: `${sign}${body.slice(2)}` };
  }
  if (!sign && /^#[0-9a-fA-F]{3,8}$/.test(body)) {
    return { radix: 16, stripped: body.slice(1) };
  }
  return null;
}

export function stripInputFormatting(raw: string, radix: number): string {
  let cleaned = raw.trim().replace(/[\s_,]+/g, '');
  const sign = cleaned.startsWith('-') ? '-' : cleaned.startsWith('+') ? '+' : '';
  let body = sign ? cleaned.slice(1) : cleaned;

  if (radix === 2 && /^0[bB]/.test(body)) body = body.slice(2);
  else if (radix === 8 && /^0[oO]/.test(body)) body = body.slice(2);
  else if (radix === 16 && /^0[xX]/.test(body)) body = body.slice(2);
  else if (radix === 16 && !sign && body.startsWith('#')) body = body.slice(1);

  return `${sign === '-' ? '-' : ''}${body}`;
}

function validateDigits(segment: string, radix: number): boolean {
  for (let i = 0; i < segment.length; i++) {
    const code = segment.charCodeAt(i);
    if (code >= 128 || CHAR_TO_DIGIT[code] >= radix) {
      return false;
    }
  }
  return true;
}

function parseValidatedUnsigned(segment: string, radix: number): bigint {
  if (!segment) return 0n;
  if (radix === 16) return BigInt(`0x${segment}`);
  if (radix === 2) return BigInt(`0b${segment}`);
  if (radix === 8) return BigInt(`0o${segment}`);
  if (radix === 10) return BigInt(segment);

  const chunkSize = SAFE_CHUNK_SIZE[radix];
  const baseBig = BigInt(radix);
  const fullChunkMul = baseBig ** BigInt(chunkSize);
  let acc = 0n;

  for (let i = 0; i < segment.length; i += chunkSize) {
    const end = Math.min(i + chunkSize, segment.length);
    let chunkVal = 0;
    for (let j = i; j < end; j++) {
      chunkVal = chunkVal * radix + CHAR_TO_DIGIT[segment.charCodeAt(j)];
    }
    const len = end - i;
    const mul = len === chunkSize ? fullChunkMul : baseBig ** BigInt(len);
    acc = acc * mul + BigInt(chunkVal);
  }
  return acc;
}

export function parseRadixString(raw: string, radix: number): RadixParseOutcome {
  if (raw.length > MAX_RAW_INPUT_CHARS) {
    return { ok: false, reason: 'too-long' };
  }

  const safeRadix = clampRadix(radix);
  const cleaned = stripInputFormatting(raw, safeRadix);
  if (!cleaned || cleaned === '-' || cleaned === '.' || cleaned === '-.') {
    return { ok: false, reason: 'empty' };
  }

  const negative = cleaned.startsWith('-');
  const unsigned = negative ? cleaned.slice(1) : cleaned;
  const dotIdx = unsigned.indexOf('.');
  if (dotIdx !== -1 && unsigned.indexOf('.', dotIdx + 1) !== -1) {
    return { ok: false, reason: 'invalid-format' };
  }

  const intPart = dotIdx === -1 ? unsigned : unsigned.slice(0, dotIdx);
  const fracPart = dotIdx === -1 ? '' : unsigned.slice(dotIdx + 1);

  if (intPart.length > MAX_INT_INPUT_CHARS || fracPart.length > MAX_FRAC_INPUT_CHARS) {
    return { ok: false, reason: 'too-long' };
  }

  if (!validateDigits(intPart, safeRadix) || !validateDigits(fracPart, safeRadix)) {
    return { ok: false, reason: 'invalid-digit' };
  }

  const integer = parseValidatedUnsigned(intPart, safeRadix);
  let fracNum = parseValidatedUnsigned(fracPart, safeRadix);
  let fracDen = fracNum > 0n ? BigInt(safeRadix) ** BigInt(fracPart.length) : 1n;

  if (fracNum > 0n) {
    const divisor = gcdBigInt(fracNum, fracDen);
    fracNum /= divisor;
    fracDen /= divisor;
  }

  const isZero = integer === 0n && fracNum === 0n;

  return {
    ok: true,
    value: {
      negative: negative && !isZero,
      integer,
      fracNum,
      fracDen,
      hasFraction: fracNum > 0n,
    },
  };
}

export function groupDigitsFromRight(digits: string, groupSize: number, separator: string): string {
  if (groupSize <= 0 || digits.length <= groupSize) return digits;
  const chunks: string[] = [];
  for (let i = digits.length; i > 0; i -= groupSize) {
    chunks.push(digits.slice(Math.max(0, i - groupSize), i));
  }
  return chunks.reverse().join(separator);
}

export function groupDigitsFromLeft(digits: string, groupSize: number, separator: string): string {
  if (groupSize <= 0 || digits.length <= groupSize) return digits;
  const chunks: string[] = [];
  for (let i = 0; i < digits.length; i += groupSize) {
    chunks.push(digits.slice(i, i + groupSize));
  }
  return chunks.join(separator);
}

function getGroupSpec(radix: number): { size: number; separator: string } {
  if (radix === 2 || radix === 16) return { size: 4, separator: ' ' };
  if (radix === 8) return { size: 3, separator: ' ' };
  if (radix === 10) return { size: 3, separator: ',' };
  return { size: 4, separator: ' ' };
}

export function formatParsedNumber(
  value: ParsedRadixNumber,
  targetRadix: number,
  options: FormatRadixOptions = {},
): FormattedRadixOutput {
  const safeRadix = clampRadix(targetRadix);
  const { group = true, uppercase = true, fractionPrecision = 12 } = options;
  const maxFracDigits = Math.min(MAX_FRACTION_DIGITS, Math.max(0, fractionPrecision));

  let intStr = value.integer.toString(safeRadix);
  let fracStr = '';
  let truncatedFraction = false;

  if (value.fracNum > 0n && maxFracDigits > 0) {
    let rem = value.fracNum;
    const den = value.fracDen;
    const baseBig = BigInt(safeRadix);
    const digits: string[] = [];

    for (let i = 0; i < maxFracDigits && rem > 0n; i++) {
      rem *= baseBig;
      const q = Number(rem / den);
      rem %= den;
      digits.push(RADIX_DIGITS[q]);
    }
    truncatedFraction = rem > 0n;
    fracStr = digits.join('').replace(/0+$/, '');
  }

  if (uppercase) {
    intStr = intStr.toUpperCase();
    fracStr = fracStr.toUpperCase();
  } else {
    intStr = intStr.toLowerCase();
    fracStr = fracStr.toLowerCase();
  }

  const sign = value.negative ? '-' : '';
  const raw = fracStr ? `${sign}${intStr}.${fracStr}` : `${sign}${intStr}`;

  if (!group) {
    return { raw, display: raw, truncatedFraction };
  }

  const spec = getGroupSpec(safeRadix);
  const groupedInt = groupDigitsFromRight(intStr, spec.size, spec.separator);
  const groupedFrac = fracStr
    ? groupDigitsFromLeft(fracStr, safeRadix === 10 ? 3 : 4, ' ')
    : '';
  const display = groupedFrac ? `${sign}${groupedInt}.${groupedFrac}` : `${sign}${groupedInt}`;

  return { raw, display, truncatedFraction };
}

/** 若 16 进制整数恰好为 6 位标准 RGB 色值，则返回 #RRGGBB 用于趣味色卡预览 */
export function extractHexColorPreview(value: ParsedRadixNumber): string | null {
  if (value.negative || value.hasFraction) return null;
  if (value.integer < 0n || value.integer > 0xffffffn) return null;
  const hex = value.integer.toString(16).toUpperCase();
  if (hex.length !== 6) return null;
  return `#${hex}`;
}
