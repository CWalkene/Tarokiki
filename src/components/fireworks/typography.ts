import { resolveAsset } from '../../utils/assets';
import { clamp } from '../../utils/random';
import {
  MESSAGE_FLIGHT_SEC,
  MESSAGE_HOLD_SEC,
  MESSAGE_INTERVAL_SEC,
  MESSAGE_LINE_REVEAL_MS,
  type FireworkMessage,
  type GlyphSample,
  type MessageGlyphItem,
  type MessageRow,
  type ScheduledMessageSlot,
} from './types';

const LATIN_FONT = '500 128px "Playfair Display"';
const HANDWRITING_FONT = '400 112px "Firework Handwriting"';

export const usesLatinFont = (char: string) => /[\p{Script=Latin}\x21-\x7e]/u.test(char);

// 依据配置原文本行数计算与视口无关的固定时间表，确保同一时区内各设备文字烟花同步
export function computeMessageSchedule(messages: FireworkMessage[]): ScheduledMessageSlot[] {
  const slots: ScheduledMessageSlot[] = [];
  let cursorSec = MESSAGE_INTERVAL_SEC - MESSAGE_FLIGHT_SEC;

  for (let i = 0; i < messages.length; i++) {
    const message = messages[i];
    const isLast = i === messages.length - 1;
    const canonicalLines = Math.max(1, message.text.split('\n').length);
    const heartDelayMs = message.heart ? 310 : 0;
    const canonicalLineRevealMs =
      canonicalLines <= 2
        ? MESSAGE_LINE_REVEAL_MS
        : Math.round(Math.min(MESSAGE_LINE_REVEAL_MS, 4600 / canonicalLines));
    const slotRevealMs = canonicalLines * canonicalLineRevealMs + heartDelayMs;
    const holdSec = isLast ? 14 : MESSAGE_HOLD_SEC;
    const durationSec = slotRevealMs / 1000 + MESSAGE_FLIGHT_SEC + holdSec + 0.35;

    slots.push({
      index: i,
      message,
      isLast,
      startSec: cursorSec,
      endSec: cursorSec + durationSec,
      slotRevealMs,
      holdSec,
    });

    cursorSec += durationSec + MESSAGE_INTERVAL_SEC;
  }

  return slots;
}

export async function loadMessages(signal: AbortSignal): Promise<FireworkMessage[]> {
  const response = await fetch(resolveAsset('firework-messages.json'), {
    signal,
    cache: 'no-cache',
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);

  const config: unknown = await response.json();
  if (!Array.isArray(config)) throw new Error('文字烟花配置必须是数组');

  const messages: FireworkMessage[] = [];
  for (const entry of config) {
    if (!entry || (typeof entry.text !== 'string' && !Array.isArray(entry.text))) continue;
    const text = (Array.isArray(entry.text) ? entry.text.join('\n') : entry.text).trim();
    if (!text) continue;
    messages.push({
      text,
      author: typeof entry.author === 'string' ? entry.author.trim() : '',
      heart: entry.heart === true,
    });
  }

  const chars = Array.from(new Set(messages.flatMap(({ text }) => Array.from(text)))).filter(
    (char) => char.trim(),
  );
  if (document.fonts) {
    const latin = chars.filter(usesLatinFont).join('');
    const handwriting = chars.filter((char) => !usesLatinFont(char)).join('');
    await Promise.allSettled([
      latin && document.fonts.load(LATIN_FONT, latin),
      handwriting && document.fonts.load(HANDWRITING_FONT, handwriting),
    ]);
  }

  return messages;
}

const scratchCanvasCache = new Map<number, CanvasRenderingContext2D>();

function getScratchContext(size: number): CanvasRenderingContext2D | null {
  const existing = scratchCanvasCache.get(size);
  if (existing) return existing;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  scratchCanvasCache.set(size, g);
  return g;
}

function createSpatialPointSelector(size: number, cellSize: number, maxPts = Infinity) {
  const cols = Math.ceil(size / cellSize);
  const grid: { x: number; y: number }[][] = Array.from({ length: cols * cols }, () => []);
  const selected: { x: number; y: number }[] = [];

  const tryAdd = (cand: { x: number; y: number }, minSq: number) => {
    if (selected.length >= maxPts) return false;
    const gx = Math.floor(cand.x / cellSize);
    const gy = Math.floor(cand.y / cellSize);
    const minX = gx > 0 ? gx - 1 : 0;
    const maxX = gx + 1 < cols ? gx + 1 : cols - 1;
    const minY = gy > 0 ? gy - 1 : 0;
    const maxY = gy + 1 < cols ? gy + 1 : cols - 1;

    for (let ny = minY; ny <= maxY; ny++) {
      const rowOffset = ny * cols;
      for (let nx = minX; nx <= maxX; nx++) {
        const bucket = grid[rowOffset + nx];
        for (let i = 0; i < bucket.length; i++) {
          const dx = cand.x - bucket[i].x;
          const dy = cand.y - bucket[i].y;
          if (dx * dx + dy * dy < minSq) return false;
        }
      }
    }
    grid[gy * cols + gx].push(cand);
    selected.push(cand);
    return true;
  };

  return { selected, tryAdd };
}

const CLOSING_PUNCT_RE = /^[，。！？、；：～,.!?;:]$/u;
const CLAUSE_BREAK_PUNCT_RE = /^[，。！？、；：,!?;:]$/u;
const TRAILING_AVOID_RE = /^[这那每各在和与为向从把被将给祝愿场个位份次段首]$/u;
const LEADING_AVOID_RE = /^[的了着过吧呀呢啊嘛吗来地得]$/u;

const zhWordSegmenter =
  typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter('zh-CN', { granularity: 'word' })
    : null;

interface RasterGlyphConfig {
  char: string;
  size: number;
  fontSize: number;
  font: string;
  textBaseline: CanvasTextBaseline;
  drawY: number;
  centerY: number;
  alphaThreshold: number;
  minDistEdge: number;
  minDistInner: number;
  maxPts?: number;
  edgeRatio?: number;
  computeAdvance: (g: CanvasRenderingContext2D) => number;
}

function sampleRasterizedGlyph(config: RasterGlyphConfig): GlyphSample {
  const {
    char,
    size,
    fontSize,
    font,
    textBaseline,
    drawY,
    centerY,
    alphaThreshold,
    minDistEdge,
    minDistInner,
    maxPts = Infinity,
    edgeRatio,
    computeAdvance,
  } = config;
  const g = getScratchContext(size);
  if (!g) return { advance: 0.6, points: [] };

  g.clearRect(0, 0, size, size);
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = textBaseline;
  g.fillStyle = '#ffffff';
  g.fillText(char, size / 2, drawY);

  const advance = computeAdvance(g);
  const img = g.getImageData(0, 0, size, size).data;
  const isFilled = (x: number, y: number) =>
    x >= 0 && x < size && y >= 0 && y < size && img[(y * size + x) * 4 + 3] > alphaThreshold;

  const edgeCandidates: { x: number; y: number }[] = [];
  const innerCandidates: { x: number; y: number }[] = [];
  for (let y = 2; y < size - 2; y += 2) {
    for (let x = 2; x < size - 2; x += 2) {
      if (!isFilled(x, y)) continue;
      const isEdge =
        !isFilled(x - 2, y) ||
        !isFilled(x + 2, y) ||
        !isFilled(x, y - 2) ||
        !isFilled(x, y + 2);
      if (isEdge) {
        edgeCandidates.push({ x, y });
      } else {
        innerCandidates.push({ x, y });
      }
    }
  }

  const minDistEdgeSq = minDistEdge * minDistEdge;
  const minDistInnerSq = minDistInner * minDistInner;
  const { selected, tryAdd } = createSpatialPointSelector(size, 7, maxPts);

  const edgeBudget = edgeRatio ? Math.ceil(maxPts * edgeRatio) : Infinity;
  for (const pt of edgeCandidates) {
    if (selected.length >= edgeBudget) break;
    tryAdd(pt, minDistEdgeSq);
  }
  for (const pt of innerCandidates) {
    tryAdd(pt, minDistInnerSq);
  }
  if (edgeBudget < maxPts) {
    for (const pt of edgeCandidates) {
      tryAdd(pt, minDistEdgeSq);
    }
  }

  const points = selected.map((pt) => ({
    x: (pt.x - size / 2) / fontSize,
    y: (pt.y - centerY) / fontSize,
  }));

  return { advance, points };
}

export function sampleGlyph(char: string): GlyphSample {
  const fontSize = 128;
  const baselineY = 132;
  return sampleRasterizedGlyph({
    char,
    size: 180,
    fontSize,
    font: `${LATIN_FONT}, Georgia, serif`,
    textBaseline: 'alphabetic',
    drawY: baselineY,
    centerY: baselineY - fontSize * 0.34,
    alphaThreshold: 110,
    minDistEdge: 4.6,
    minDistInner: 6.2,
    computeAdvance: (g) => Math.max(0.28, g.measureText(char).width / fontSize),
  });
}

export function sampleMottoGlyph(char: string): GlyphSample {
  const isPunct = CLOSING_PUNCT_RE.test(char);
  return sampleRasterizedGlyph({
    char,
    size: 160,
    fontSize: 112,
    font: `${HANDWRITING_FONT}, "Footer Motto Handwriting", "Kaiti SC", "STKaiti", "KaiTi", cursive`,
    textBaseline: 'middle',
    drawY: 80,
    centerY: 80,
    alphaThreshold: 95,
    minDistEdge: 4.8,
    minDistInner: 6.8,
    maxPts: isPunct ? 30 : 128,
    edgeRatio: isPunct ? 1 : 0.58,
    computeAdvance: () => (char === '，' || char === '、' || char === '。' ? 0.56 : isPunct ? 0.64 : 1.0),
  });
}

export function sampleHollowHeart(targetCount = 108): { x: number; y: number }[] {
  const denseCount = 600;
  const dense: { x: number; y: number; dist: number }[] = [];
  let totalLen = 0;

  for (let i = 0; i <= denseCount; i++) {
    const t = (Math.PI * 2 * i) / denseCount;
    const hx = 16 * Math.pow(Math.sin(t), 3);
    const hy = -(
      13 * Math.cos(t) -
      5 * Math.cos(2 * t) -
      2 * Math.cos(3 * t) -
      Math.cos(4 * t)
    );
    const nx = hx / 31;
    const ny = hy / 31;
    if (i > 0) {
      const prev = dense[i - 1];
      totalLen += Math.hypot(nx - prev.x, ny - prev.y);
    }
    dense.push({ x: nx, y: ny, dist: totalLen });
  }

  const points: { x: number; y: number }[] = [];
  let cursor = 0;
  for (let i = 0; i < targetCount; i++) {
    const targetDist = (totalLen * i) / targetCount;
    while (cursor < dense.length - 2 && dense[cursor + 1].dist < targetDist) {
      cursor++;
    }
    const p = dense[cursor];
    points.push({ x: p.x, y: p.y });
  }
  return points;
}

export function sampleSolidHeart(): { x: number; y: number; edge: boolean }[] {
  const rings: readonly [number, number][] = [
    [1.0, 34],
    [0.72, 24],
    [0.46, 16],
    [0.22, 8],
  ];
  const points: { x: number; y: number; edge: boolean }[] = [];
  for (const [ringScale, count] of rings) {
    const contour = sampleHollowHeart(count);
    for (const pt of contour) {
      points.push({
        x: pt.x * ringScale,
        y: pt.y * ringScale,
        edge: ringScale === 1.0,
      });
    }
  }
  points.push({ x: 0, y: 0.02, edge: false });
  return points;
}

function sampleStarRing(
  outerR: number,
  innerR: number,
  pointsPerEdge: number,
): { x: number; y: number }[] {
  const vertices: { x: number; y: number }[] = [];
  for (let i = 0; i < 10; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const radius = i % 2 === 0 ? outerR : innerR;
    vertices.push({ x: Math.cos(angle) * radius, y: Math.sin(angle) * radius });
  }
  const result: { x: number; y: number }[] = [];
  for (let i = 0; i < 10; i++) {
    const a = vertices[i];
    const b = vertices[(i + 1) % 10];
    for (let s = 0; s < pointsPerEdge; s++) {
      const t = s / pointsPerEdge;
      result.push({
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
      });
    }
  }
  return result;
}

export function sampleSolidStar(): { x: number; y: number; edge: boolean }[] {
  const rings: readonly [number, number][] = [
    [1.0, 4],
    [0.68, 3],
    [0.38, 1],
  ];
  const points: { x: number; y: number; edge: boolean }[] = [];
  for (const [ringScale, perEdge] of rings) {
    const outerR = 0.5 * ringScale;
    const innerR = outerR * 0.42;
    const contour = sampleStarRing(outerR, innerR, perEdge);
    for (const pt of contour) {
      points.push({ x: pt.x, y: pt.y, edge: ringScale === 1.0 });
    }
  }
  points.push({ x: 0, y: 0, edge: false });
  return points;
}

export function filterGlyphPointsForSpan(
  points: { x: number; y: number }[],
  spanPx: number,
  isHeart: boolean,
): { x: number; y: number }[] {
  if (points.length <= 24 || spanPx >= 52) return points;
  if (isHeart) {
    const target = clamp(Math.round(spanPx * 1.9), 76, points.length);
    if (target >= points.length) return points;
    const step = points.length / target;
    const picked: { x: number; y: number }[] = [];
    for (let i = 0; i < target; i++) {
      picked.push(points[Math.floor(i * step)]);
    }
    return picked;
  }

  const minDistNorm = clamp(2.45 - spanPx * 0.008, 1.85, 2.25) / spanPx;
  const minDistSq = minDistNorm * minDistNorm;
  const kept: { x: number; y: number }[] = [];
  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    let tooClose = false;
    for (let j = 0; j < kept.length; j++) {
      const dx = pt.x - kept[j].x;
      const dy = pt.y - kept[j].y;
      if (dx * dx + dy * dy < minDistSq) {
        tooClose = true;
        break;
      }
    }
    if (!tooClose) kept.push(pt);
  }
  return kept;
}

function buildRowFromGlyphs(items: MessageGlyphItem[]): MessageRow {
  const row: MessageRow = { units: 0, glyphs: [] };
  let space = 0;
  for (const glyph of items) {
    if (glyph.space) {
      if (row.glyphs.length > 0) space = glyph.advance;
      continue;
    }
    const gap = row.glyphs.length ? space + (glyph.latin ? 0.12 : 0.04) : 0;
    row.glyphs.push({ glyph, center: row.units + gap + glyph.advance / 2 });
    row.units += gap + glyph.advance;
    space = 0;
  }
  return row;
}

interface WrapToken {
  items: MessageGlyphItem[];
  text: string;
  leadSpace: number;
  preferBreakAfter: boolean;
  isLatinWord: boolean;
}

function tokenizeParagraph(para: MessageGlyphItem[]): WrapToken[] {
  const rawUnits: MessageGlyphItem[][] = [];
  if (zhWordSegmenter) {
    const paraStr = para.map((g) => g.char).join('');
    let cursor = 0;
    for (const part of zhWordSegmenter.segment(paraStr)) {
      const len = Array.from(part.segment).length;
      if (len > 0) {
        rawUnits.push(para.slice(cursor, cursor + len));
        cursor += len;
      }
    }
  } else {
    for (const glyph of para) {
      rawUnits.push([glyph]);
    }
  }

  const tokens: WrapToken[] = [];
  let pendingSpace = 0;
  for (const unit of rawUnits) {
    if (unit.every((g) => g.space)) {
      pendingSpace = unit[unit.length - 1].advance;
      continue;
    }

    if (
      unit.every((g) => CLOSING_PUNCT_RE.test(g.char)) &&
      tokens.length > 0 &&
      pendingSpace === 0
    ) {
      const prev = tokens[tokens.length - 1];
      prev.items.push(...unit);
      prev.text += unit.map((g) => g.char).join('');
      if (CLAUSE_BREAK_PUNCT_RE.test(unit[unit.length - 1].char)) {
        prev.preferBreakAfter = true;
      }
      continue;
    }

    const isLatinWord = unit.every((g) => g.latin && !CLOSING_PUNCT_RE.test(g.char));
    if (
      isLatinWord &&
      pendingSpace === 0 &&
      tokens.length > 0 &&
      tokens[tokens.length - 1].isLatinWord
    ) {
      const prev = tokens[tokens.length - 1];
      prev.items.push(...unit);
      prev.text += unit.map((g) => g.char).join('');
      continue;
    }

    const lastChar = unit[unit.length - 1].char;
    tokens.push({
      items: [...unit],
      text: unit.map((g) => g.char).join(''),
      leadSpace: pendingSpace,
      preferBreakAfter: CLAUSE_BREAK_PUNCT_RE.test(lastChar),
      isLatinWord,
    });
    pendingSpace = 0;
  }

  return tokens;
}

// 竖屏窄屏下按中英文词组、标点禁则与语义停顿做均衡折行
export function layoutMessageRows(
  glyphs: MessageGlyphItem[],
  maxRowUnits: number,
  balancedWrap: boolean,
): MessageRow[] {
  const paragraphs: MessageGlyphItem[][] = [[]];
  for (const glyph of glyphs) {
    if (glyph.lineBreak) {
      paragraphs.push([]);
    } else {
      paragraphs[paragraphs.length - 1].push(glyph);
    }
  }

  const rows: MessageRow[] = [];
  for (const para of paragraphs) {
    const singleRow = buildRowFromGlyphs(para);
    if (singleRow.glyphs.length === 0 || singleRow.units <= maxRowUnits) {
      rows.push(singleRow);
      continue;
    }

    const tokens = tokenizeParagraph(para);
    const measureTokens = (from: number, to: number): number => {
      let units = 0;
      for (let t = from; t < to; t++) {
        const tok = tokens[t];
        for (let k = 0; k < tok.items.length; k++) {
          const g = tok.items[k];
          const extraSpace = t > from && k === 0 ? tok.leadSpace : 0;
          const gap = t === from && k === 0 ? 0 : extraSpace + (g.latin ? 0.12 : 0.04);
          units += gap + g.advance;
        }
      }
      return units;
    };

    const pushTokenSlice = (from: number, to: number) => {
      const lineItems: MessageGlyphItem[] = [];
      for (let t = from; t < to; t++) {
        if (t > from && tokens[t].leadSpace > 0) {
          lineItems.push({
            char: ' ',
            advance: tokens[t].leadSpace,
            points: [],
            latin: false,
            space: true,
            lineBreak: false,
          });
        }
        lineItems.push(...tokens[t].items);
      }
      rows.push(buildRowFromGlyphs(lineItems));
    };

    const n = tokens.length;
    if (!balancedWrap) {
      let start = 0;
      while (start < n) {
        let end = start + 1;
        while (end < n && measureTokens(start, end + 1) <= maxRowUnits) {
          end++;
        }
        pushTokenSlice(start, end);
        start = end;
      }
      continue;
    }

    const minLines = Math.max(2, Math.ceil(singleRow.units / maxRowUnits));
    const idealUnits = singleRow.units / minLines;
    const dp = new Float64Array(n + 1).fill(Infinity);
    const nextBreak = new Int32Array(n + 1).fill(n);
    dp[n] = 0;

    for (let i = n - 1; i >= 0; i--) {
      for (let j = i + 1; j <= n; j++) {
        const lineUnits = measureTokens(i, j);
        if (j > i + 1 && lineUnits > maxRowUnits) break;
        const isLastLine = j === n;
        const diff = lineUnits - idealUnits;
        let cost = 18 + diff * diff * 1.15;
        if (lineUnits < 2.2) cost += 14;
        for (let k = i; k < j - 1; k++) {
          if (tokens[k].preferBreakAfter && measureTokens(i, k + 1) >= 3.5) {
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

    let start = 0;
    while (start < n) {
      const end = Math.max(start + 1, nextBreak[start]);
      pushTokenSlice(start, end);
      start = end;
    }
  }

  return rows.length > 0 ? rows : [{ units: 0, glyphs: [] }];
}
