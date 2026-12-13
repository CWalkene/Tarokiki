import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { resolveAsset } from '../utils/assets';
import { FireworkSoundEngine } from '../utils/fireworkAudio';
import { PHOEBE_FIREWORK_POINTS } from '../data/phoebeFireworkPattern';

export interface FireworksCanvasHandle {
  launchSalvo: () => void;
  launchPhoebe: () => void;
  playMessages: () => void;
  launchAt: (clientX: number, clientY: number) => void;
  unlockAudio: (force?: boolean) => void;
}

interface FireworksCanvasProps {
  active: boolean;
  paused?: boolean;
  soundEnabled?: boolean;
  clickToLaunch?: boolean;
  enableMessages?: boolean;
  getElapsedSec?: () => number | null;
  onMessagesFinished?: (alreadyFinished?: boolean) => void;
}

type ShellKind =
  | 'kamuro'
  | 'chrysanthemumPistil'
  | 'silverStrobe'
  | 'goldenPalm'
  | 'senrinCluster'
  | 'peonyClassic'
  | 'solidHeart'
  | 'solidStar'
  | 'glyph'
  | 'hollowHeart'
  | 'phoebe';

type Rgb = readonly [number, number, number];

// 真实金属盐黑体冷却色温色带：[高温白热, 火焰主色, 冷却过渡, 暗红/余烬熄灭]
interface ThermalRamp {
  name: string;
  stages: readonly [Rgb, Rgb, Rgb, Rgb];
  flashRgb: Rgb;
}

const THERMAL_RAMPS: readonly ThermalRamp[] = [
  {
    // 0: 皇室锦冠纯金
    name: 'kamuro-gold',
    stages: [
      [255, 252, 236],
      [255, 206, 108],
      [232, 126, 44],
      [130, 48, 16],
    ],
    flashRgb: [255, 198, 104],
  },
  {
    // 1: 镁粉银白星尘
    name: 'magnesium-silver',
    stages: [
      [255, 255, 255],
      [226, 240, 255],
      [148, 184, 235],
      [76, 104, 156],
    ],
    flashRgb: [196, 224, 255],
  },
  {
    // 2: 锶盐深绯红
    name: 'strontium-crimson',
    stages: [
      [255, 244, 242],
      [255, 62, 82],
      [214, 24, 54],
      [110, 14, 28],
    ],
    flashRgb: [255, 76, 98],
  },
  {
    // 3: 铜盐钴宝蓝
    name: 'copper-cobalt',
    stages: [
      [242, 250, 255],
      [74, 142, 255],
      [38, 86, 224],
      [22, 42, 130],
    ],
    flashRgb: [86, 148, 255],
  },
  {
    // 4: 钡盐翡翠绿
    name: 'barium-emerald',
    stages: [
      [244, 255, 248],
      [78, 232, 142],
      [34, 168, 98],
      [18, 84, 48],
    ],
    flashRgb: [88, 232, 152],
  },
  {
    // 5: 锶铜混合玫瑰紫红
    name: 'rose-violet',
    stages: [
      [255, 246, 252],
      [246, 102, 174],
      [178, 66, 198],
      [94, 30, 118],
    ],
    flashRgb: [238, 112, 184],
  },
  {
    // 6: 钠钙暖琥珀橙金
    name: 'amber-flame',
    stages: [
      [255, 250, 232],
      [255, 162, 64],
      [228, 88, 28],
      [116, 36, 12],
    ],
    flashRgb: [255, 166, 74],
  },
  {
    // 7: 炽烈亮红（专用于压轴亮红色空心爱心）
    name: 'vivid-heart-red',
    stages: [
      [255, 214, 218],
      [255, 40, 66],
      [226, 20, 44],
      [124, 12, 26],
    ],
    flashRgb: [255, 46, 68],
  },
  {
    // 8: 鎏金香槟（专用于 Tarokiki 逐字烟花）
    name: 'champagne-letter',
    stages: [
      [255, 246, 218],
      [255, 202, 108],
      [238, 138, 64],
      [136, 56, 24],
    ],
    flashRgb: [255, 204, 116],
  },
  {
    // 9: 柔雾玫瑰粉金（专用于页脚同款手写体应援诗）
    name: 'motto-rose-gold',
    stages: [
      [255, 244, 248],
      [255, 166, 206],
      [230, 108, 168],
      [126, 42, 88],
    ],
    flashRgb: [255, 158, 202],
  },
  {
    // 10: 菲比紫罗兰（专用于菲比彩色轮廓烟花的紫瞳与帽带）
    name: 'phoebe-lavender',
    stages: [
      [252, 246, 255],
      [204, 152, 255],
      [142, 92, 232],
      [66, 36, 134],
    ],
    flashRgb: [198, 146, 255],
  },
  {
    // 11: 菲比奶油金（专用于菲比彩色轮廓烟花的长发与刘海）
    name: 'phoebe-cream-gold',
    stages: [
      [255, 253, 240],
      [255, 232, 156],
      [238, 182, 88],
      [134, 82, 26],
    ],
    flashRgb: [255, 224, 146],
  },
] as const;

interface BakedRamp {
  sprites: HTMLCanvasElement[];
  patternSprites: HTMLCanvasElement[];
  headStrokes: string[];
  tailStrokes: string[];
  ambientGlow: HTMLCanvasElement;
  coreFlash: HTMLCanvasElement;
}

function makeSparkSprite(rgb: Rgb, intensity: number): HTMLCanvasElement {
  const size = 32;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return c;

  const half = size / 2;
  const [r, gr, b] = rgb;
  const grad = g.createRadialGradient(half, half, 0, half, half, half);
  // 针尖白炽核心 + 高饱和清晰星晕（因每帧完全 clearRect，不产生残影叠加雾）
  grad.addColorStop(0, `rgba(255, 255, 252, ${intensity})`);
  grad.addColorStop(
    0.16,
    `rgba(${Math.min(255, r + 55)}, ${Math.min(255, gr + 55)}, ${Math.min(255, b + 55)}, ${0.92 * intensity})`,
  );
  grad.addColorStop(0.36, `rgba(${r}, ${gr}, ${b}, ${0.46 * intensity})`);
  grad.addColorStop(0.66, `rgba(${r}, ${gr}, ${b}, ${0.1 * intensity})`);
  grad.addColorStop(1, `rgba(${r}, ${gr}, ${b}, 0)`);

  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

// 预烘焙“外光晕 + 亮核心”单张纹理，将图案烟花每颗粒子的双次 drawImage 合并为单次绘制
function makePatternSparkSprite(
  coreRgb: Rgb,
  haloRgb: Rgb,
  intensity: number,
): HTMLCanvasElement {
  const size = 48;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return c;

  const half = size / 2;
  const [hr, hg, hb] = haloRgb;
  const halo = g.createRadialGradient(half, half, 0, half, half, half);
  halo.addColorStop(0, `rgba(${Math.min(255, hr + 40)}, ${Math.min(255, hg + 40)}, ${Math.min(255, hb + 40)}, ${0.38 * intensity})`);
  halo.addColorStop(0.38, `rgba(${hr}, ${hg}, ${hb}, ${0.22 * intensity})`);
  halo.addColorStop(0.72, `rgba(${hr}, ${hg}, ${hb}, ${0.06 * intensity})`);
  halo.addColorStop(1, `rgba(${hr}, ${hg}, ${hb}, 0)`);
  g.fillStyle = halo;
  g.fillRect(0, 0, size, size);

  const [r, gr, b] = coreRgb;
  const coreRadius = half * 0.44;
  const core = g.createRadialGradient(half, half, 0, half, half, coreRadius);
  core.addColorStop(0, `rgba(255, 255, 252, ${intensity})`);
  core.addColorStop(
    0.22,
    `rgba(${Math.min(255, r + 55)}, ${Math.min(255, gr + 55)}, ${Math.min(255, b + 55)}, ${0.92 * intensity})`,
  );
  core.addColorStop(0.55, `rgba(${r}, ${gr}, ${b}, ${0.46 * intensity})`);
  core.addColorStop(1, `rgba(${r}, ${gr}, ${b}, 0)`);
  g.fillStyle = core;
  g.fillRect(0, 0, size, size);
  return c;
}

// 广域柔和夜空照亮辉光（每帧 clearRect 下单次绘制，绝不累积变脏，边缘丝滑无硬圈）
function makeAmbientGlowSprite(rgb: Rgb): HTMLCanvasElement {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return c;

  const half = size / 2;
  const [r, gr, b] = rgb;
  const grad = g.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, `rgba(${Math.min(255, r + 40)}, ${Math.min(255, gr + 40)}, ${Math.min(255, b + 40)}, 1)`);
  grad.addColorStop(0.12, `rgba(${r}, ${gr}, ${b}, 0.72)`);
  grad.addColorStop(0.3, `rgba(${r}, ${gr}, ${b}, 0.36)`);
  grad.addColorStop(0.55, `rgba(${r}, ${gr}, ${b}, 0.13)`);
  grad.addColorStop(0.8, `rgba(${r}, ${gr}, ${b}, 0.035)`);
  grad.addColorStop(1, `rgba(${r}, ${gr}, ${b}, 0)`);

  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

// 爆炸 0~0.14s 瞬间刺眼中心核闪
function makeCoreFlashSprite(rgb: Rgb): HTMLCanvasElement {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return c;

  const half = size / 2;
  const [r, gr, b] = rgb;
  const grad = g.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, 'rgba(255, 255, 252, 1)');
  grad.addColorStop(0.18, 'rgba(255, 252, 240, 0.95)');
  grad.addColorStop(0.4, `rgba(${r}, ${gr}, ${b}, 0.6)`);
  grad.addColorStop(0.7, `rgba(${r}, ${gr}, ${b}, 0.16)`);
  grad.addColorStop(1, `rgba(${r}, ${gr}, ${b}, 0)`);

  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

function bakeRamps(): BakedRamp[] {
  return THERMAL_RAMPS.map((ramp) => ({
    sprites: [
      makeSparkSprite(ramp.stages[0], 1.0),
      makeSparkSprite(ramp.stages[1], 0.96),
      makeSparkSprite(ramp.stages[2], 0.86),
      makeSparkSprite(ramp.stages[3], 0.64),
    ],
    patternSprites: [
      makePatternSparkSprite(ramp.stages[0], ramp.stages[0], 1.0),
      makePatternSparkSprite(ramp.stages[1], ramp.stages[1], 0.96),
      makePatternSparkSprite(ramp.stages[2], ramp.stages[1], 0.86),
      makePatternSparkSprite(ramp.stages[3], ramp.stages[1], 0.64),
    ],
    headStrokes: ramp.stages.map(([r, g, b], idx) => {
      const a = idx === 0 ? 0.92 : idx === 1 ? 0.82 : idx === 2 ? 0.64 : 0.36;
      return `rgba(${r}, ${g}, ${b}, ${a})`;
    }),
    tailStrokes: ramp.stages.map(([r, g, b], idx) => {
      const a = idx === 0 ? 0.42 : idx === 1 ? 0.36 : idx === 2 ? 0.25 : 0.14;
      return `rgba(${r}, ${g}, ${b}, ${a})`;
    }),
    ambientGlow: makeAmbientGlowSprite(ramp.flashRgb),
    coreFlash: makeCoreFlashSprite(ramp.flashRgb),
  }));
}

interface GlyphSample {
  advance: number;
  points: { x: number; y: number }[];
}

interface FireworkMessage {
  text: string;
  author: string;
  heart: boolean;
}

interface FireworkAuthor {
  id: number;
  name: string;
  x: number;
  y: number;
  holdSec: number;
  fontSize: number;
}

const MESSAGE_INTERVAL_SEC = 4;
const MESSAGE_FLIGHT_SEC = 0.62;
const MESSAGE_LINE_REVEAL_MS = 1800;
const MESSAGE_HOLD_SEC = 4;
const MIN_JOIN_MESSAGE_REMAINING_SEC = 1.8;
const LATIN_FONT = '500 128px "Playfair Display"';
const HANDWRITING_FONT = '400 112px "Firework Handwriting"';
const usesLatinFont = (char: string) => /[\p{Script=Latin}\x21-\x7e]/u.test(char);

interface ScheduledMessageSlot {
  index: number;
  message: FireworkMessage;
  isLast: boolean;
  startSec: number;
  endSec: number;
  slotRevealMs: number;
  holdSec: number;
}

// 依据配置原文本行数计算与视口无关的固定时间表，确保全员跨设备文字烟花严格同步
function computeMessageSchedule(messages: FireworkMessage[]): ScheduledMessageSlot[] {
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

async function loadMessages(signal: AbortSignal): Promise<FireworkMessage[]> {
  const response = await fetch(resolveAsset('firework-messages.json'), { signal, cache: 'no-cache' });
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

// 按首页同款 Playfair Display 字体做高分辨轮廓优先 + 最小间距均匀采样
function sampleGlyph(char: string): GlyphSample {
  const size = 180;
  const fontSize = 128;
  const g = getScratchContext(size);
  if (!g) return { advance: 0.6, points: [] };

  g.clearRect(0, 0, size, size);
  g.font = `${LATIN_FONT}, Georgia, serif`;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.fillStyle = '#ffffff';

  const baselineY = 132;
  g.fillText(char, size / 2, baselineY);

  const advance = Math.max(0.28, g.measureText(char).width / fontSize);
  const img = g.getImageData(0, 0, size, size).data;

  const isFilled = (x: number, y: number) =>
    x >= 0 && x < size && y >= 0 && y < size && img[(y * size + x) * 4 + 3] > 110;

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

  const minDistEdgeSq = 4.6 * 4.6;
  const minDistInnerSq = 6.2 * 6.2;
  const { selected, tryAdd } = createSpatialPointSelector(size, 7);

  for (const pt of edgeCandidates) {
    tryAdd(pt, minDistEdgeSq);
  }
  for (const pt of innerCandidates) {
    tryAdd(pt, minDistInnerSq);
  }

  const points = selected.map((pt) => ({
    x: (pt.x - size / 2) / fontSize,
    y: (pt.y - (baselineY - fontSize * 0.34)) / fontSize,
  }));

  return { advance, points };
}

function sampleHollowHeart(targetCount = 108): { x: number; y: number }[] {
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

function sampleSolidHeart(): { x: number; y: number; edge: boolean }[] {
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

function sampleStarRing(outerR: number, innerR: number, pointsPerEdge: number): { x: number; y: number }[] {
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

function sampleSolidStar(): { x: number; y: number; edge: boolean }[] {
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

const CLOSING_PUNCT_RE = /^[，。！？、；：～,.!?;:]$/u;
const CLAUSE_BREAK_PUNCT_RE = /^[，。！？、；：,!?;:]$/u;
const TRAILING_AVOID_RE = /^[这那每各在和与为向从把被将给祝愿场个位份次段首]$/u;
const LEADING_AVOID_RE = /^[的了着过吧呀呢啊嘛吗来地得]$/u;

const zhWordSegmenter =
  typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter('zh-CN', { granularity: 'word' })
    : null;

function sampleMottoGlyph(char: string): GlyphSample {
  const size = 160;
  const fontSize = 112;
  const g = getScratchContext(size);
  if (!g) return { advance: 1, points: [] };

  g.clearRect(0, 0, size, size);
  g.font = `${HANDWRITING_FONT}, "Footer Motto Handwriting", "Kaiti SC", "STKaiti", "KaiTi", cursive`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#ffffff';
  g.fillText(char, size / 2, size / 2);

  const isPunct = CLOSING_PUNCT_RE.test(char);
  const advance = char === '，' || char === '、' || char === '。' ? 0.56 : isPunct ? 0.64 : 1.0;
  const img = g.getImageData(0, 0, size, size).data;

  const isFilled = (x: number, y: number) =>
    x >= 0 && x < size && y >= 0 && y < size && img[(y * size + x) * 4 + 3] > 95;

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

  const minDistEdgeSq = 4.8 * 4.8;
  const minDistInnerSq = 6.8 * 6.8;
  const maxPts = isPunct ? 30 : 128;
  const { selected, tryAdd } = createSpatialPointSelector(size, 7, maxPts);

  const edgeBudget = isPunct ? maxPts : Math.ceil(maxPts * 0.58);
  for (const pt of edgeCandidates) {
    if (selected.length >= edgeBudget) break;
    tryAdd(pt, minDistEdgeSq);
  }
  for (const pt of innerCandidates) {
    tryAdd(pt, minDistInnerSq);
  }
  for (const pt of edgeCandidates) {
    tryAdd(pt, minDistEdgeSq);
  }

  const points = selected.map((pt) => ({
    x: (pt.x - size / 2) / fontSize,
    y: (pt.y - size / 2) / fontSize,
  }));

  return { advance, points };
}

// 小字号渲染时仅过滤近乎重合的冗余点，既保笔画连贯清晰又避免过密叠白
function filterGlyphPointsForSpan(
  points: { x: number; y: number }[],
  spanPx: number,
  isHeart: boolean,
): { x: number; y: number }[] {
  if (points.length <= 24 || spanPx >= 52) return points;
  if (isHeart) {
    const target = Math.max(76, Math.min(points.length, Math.round(spanPx * 1.9)));
    if (target >= points.length) return points;
    const step = points.length / target;
    const picked: { x: number; y: number }[] = [];
    for (let i = 0; i < target; i++) {
      picked.push(points[Math.floor(i * step)]);
    }
    return picked;
  }

  const minDistNorm = Math.max(1.85, Math.min(2.25, 2.45 - spanPx * 0.008)) / spanPx;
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

interface MessageGlyphItem {
  char: string;
  advance: number;
  points: { x: number; y: number }[];
  latin: boolean;
  space: boolean;
  lineBreak: boolean;
}

interface MessageRow {
  units: number;
  glyphs: { glyph: MessageGlyphItem; center: number }[];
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

    if (unit.every((g) => CLOSING_PUNCT_RE.test(g.char)) && tokens.length > 0 && pendingSpace === 0) {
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

// 竖屏窄屏下按中英文词组、标点禁则与语义停顿做均衡折行，避免单行过挤、词语劈裂或行首标点
function layoutMessageRows(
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
        // 已需折行时，尽量不在较长分句的句读标点后继续拼接而改在别处硬断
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

// 固定长度环形历史轨迹：每帧 clearRect 下仍能绘出平滑长拖尾，且零印子、零对象分配
const TRAIL_CAP = 8;
const ROCKET_TRAIL_CAP = 10;

interface Rocket {
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  targetX: number;
  targetY: number;
  kind: ShellKind;
  outerRamp: number;
  innerRamp: number;
  scale: number;
  age: number;
  maxAge: number;
  wobblePhase: number;
  tx: Float32Array;
  ty: Float32Array;
  tLen: number;
  tHead: number;
  tAcc: number;
  glyphPoints?: { x: number; y: number }[];
  glyphSpanPx?: number;
  glyphHoldSec?: number;
  silentBurst?: boolean;
  isMotto?: boolean;
  onBurst?: () => void;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  depth: number;
  rampIdx: number;
  age: number;
  life: number;
  glowRadius: number;
  drag: number;
  gravity: number;
  strobe: boolean;
  strobePhase: number;
  shedEmbers: boolean;
  splitAt: number;
  subRamp: number;
  subScale?: number;
  isPattern?: boolean;
  isProtected?: boolean;
  patternHaloScale?: number;
  patternHaloAlpha?: number;
  // 轻量环形轨迹缓冲（仅普通烟花与文字起爆初期使用）
  tx: Float32Array;
  ty: Float32Array;
  tLen: number;
  tHead: number;
  tAcc: number;
  tInterval: number;
}

interface BurstGlow {
  x: number;
  y: number;
  radius: number;
  rampIdx: number;
  alpha: number;
  age: number;
  life: number;
  isCore: boolean;
}

const INTERACTIVE_SELECTOR =
  'button, a, input, select, textarea, label, [role="button"], [role="tab"], [role="dialog"], [role="menu"], header, nav, [data-radio-dock="true"], [data-phoebe-pet="true"], [data-no-firework="true"]';

const rand = (min: number, max: number) => min + Math.random() * (max - min);
const pick = <T,>(items: readonly T[]): T => items[Math.floor(Math.random() * items.length)];

function randomSphereDir(): [number, number, number] {
  const u = Math.random() * 2 - 1;
  const phi = Math.random() * Math.PI * 2;
  const s = Math.sqrt(1 - u * u);
  return [s * Math.cos(phi), s * Math.sin(phi), u];
}

function fibonacciSphereDir(index: number, total: number, jitter = 0.08): [number, number, number] {
  const y = 1 - ((index + 0.5) / total) * 2;
  const r = Math.sqrt(Math.max(0, 1 - y * y));
  const goldenAngle = 2.399963229728653;
  const theta = goldenAngle * index;
  const dx = Math.cos(theta) * r + rand(-jitter, jitter);
  const dy = y + rand(-jitter, jitter);
  const dz = Math.sin(theta) * r + rand(-jitter, jitter);
  const len = Math.hypot(dx, dy, dz) || 1;
  return [dx / len, dy / len, dz / len];
}

const SHELL_PAIRS: readonly [number, number][] = [
  [0, 2],
  [1, 3],
  [2, 0],
  [5, 0],
  [0, 1],
  [3, 1],
  [6, 5],
  [4, 0],
];

const pickKind = (): ShellKind => {
  const r = Math.random();
  if (r < 0.2) return 'solidHeart';
  if (r < 0.4) return 'solidStar';
  if (r < 0.56) return 'kamuro';
  if (r < 0.72) return 'chrysanthemumPistil';
  if (r < 0.81) return 'silverStrobe';
  if (r < 0.89) return 'goldenPalm';
  if (r < 0.95) return 'senrinCluster';
  return 'peonyClassic';
};

export const FireworksCanvas = React.forwardRef<FireworksCanvasHandle, FireworksCanvasProps>(
  (
    {
      active,
      paused = false,
      soundEnabled = false,
      clickToLaunch = true,
      enableMessages = true,
      getElapsedSec,
      onMessagesFinished,
    },
    ref,
  ) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const activeRef = useRef(active);
    const pausedRef = useRef(paused);
    const clickToLaunchRef = useRef(clickToLaunch);
    const enableMessagesRef = useRef(enableMessages);
    const getElapsedSecRef = useRef(getElapsedSec);
    const onMessagesFinishedRef = useRef(onMessagesFinished);
    const soundEngineRef = useRef<FireworkSoundEngine | null>(null);
    const launchSalvoFnRef = useRef<(() => void) | null>(null);
    const launchPhoebeFnRef = useRef<(() => void) | null>(null);
    const playMessagesFnRef = useRef<(() => void) | null>(null);
    const launchAtFnRef = useRef<((clientX: number, clientY: number) => void) | null>(null);
    const wakeLoopFnRef = useRef<(() => void) | null>(null);
    const [author, setAuthor] = useState<FireworkAuthor | null>(null);

    activeRef.current = active;
    pausedRef.current = paused;
    clickToLaunchRef.current = clickToLaunch;
    enableMessagesRef.current = enableMessages;
    getElapsedSecRef.current = getElapsedSec;
    onMessagesFinishedRef.current = onMessagesFinished;

    useEffect(() => {
      if (active) {
        wakeLoopFnRef.current?.();
      }
    }, [active]);

    useEffect(() => {
      if (!soundEngineRef.current) {
        soundEngineRef.current = new FireworkSoundEngine();
      }
      soundEngineRef.current.setEnabled(soundEnabled);
    }, [soundEnabled]);

    useEffect(() => {
      return () => {
        soundEngineRef.current?.dispose();
        soundEngineRef.current = null;
      };
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        launchSalvo: () => launchSalvoFnRef.current?.(),
        launchPhoebe: () => launchPhoebeFnRef.current?.(),
        playMessages: () => playMessagesFnRef.current?.(),
        launchAt: (x: number, y: number) => launchAtFnRef.current?.(x, y),
        unlockAudio: (force = true) =>
          soundEngineRef.current?.unlockFromUserGesture({ force, recreateIfSuspended: true }),
      }),
      [],
    );

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d', { alpha: true });
      if (!ctx) return;

      const ramps = bakeRamps();
      const glyphCache = new Map<string, GlyphSample>();
      const getGlyph = (char: string, latin: boolean) => {
        const cached = glyphCache.get(char);
        if (cached) return cached;
        const glyph = !char.trim()
          ? { advance: 0.32, points: [] }
          : latin
            ? sampleGlyph(char)
            : sampleMottoGlyph(char);
        glyphCache.set(char, glyph);
        return glyph;
      };

      const configRequest = new AbortController();
      let scheduleSlots: ScheduledMessageSlot[] = [];
      let messagesLoadFailed = false;
      let cancelGlyphPrewarm: (() => void) | null = null;

      const scheduleGlyphPrewarm = (loadedMessages: FireworkMessage[]) => {
        const uniqueChars = Array.from(
          new Set(loadedMessages.flatMap(({ text }) => Array.from(text))),
        ).filter((char) => char.trim());
        let cursor = 0;
        const win = window as Window & {
          requestIdleCallback?: (
            cb: (deadline: { timeRemaining: () => number }) => void,
            opts?: { timeout: number },
          ) => number;
          cancelIdleCallback?: (id: number) => void;
        };

        const runSlice = (deadline?: { timeRemaining: () => number }) => {
          if (configRequest.signal.aborted) return;
          let sampled = 0;
          while (cursor < uniqueChars.length) {
            const char = uniqueChars[cursor++];
            if (!glyphCache.has(char)) {
              getGlyph(char, usesLatinFont(char));
              sampled++;
            }
            if (deadline ? deadline.timeRemaining() < 4 : sampled >= 3) break;
          }
          if (cursor < uniqueChars.length) {
            queueNext();
          } else {
            cancelGlyphPrewarm = null;
          }
        };

        const queueNext = () => {
          if (typeof win.requestIdleCallback === 'function') {
            const id = win.requestIdleCallback((deadline) => runSlice(deadline), { timeout: 1200 });
            cancelGlyphPrewarm = () => win.cancelIdleCallback?.(id);
          } else {
            const id = window.setTimeout(() => runSlice(), 32);
            cancelGlyphPrewarm = () => window.clearTimeout(id);
          }
        };

        if (uniqueChars.length > 0) queueNext();
      };

      void loadMessages(configRequest.signal)
        .then((config) => {
          if (configRequest.signal.aborted) return;
          scheduleSlots = computeMessageSchedule(config);
          scheduleGlyphPrewarm(config);
        })
        .catch((error: unknown) => {
          if (!configRequest.signal.aborted) {
            messagesLoadFailed = true;
            console.warn('无法加载文字烟花配置', error);
          }
        });

      const hollowHeartPoints = sampleHollowHeart(108);
      const solidHeartPoints = sampleSolidHeart();
      const solidStarPoints = sampleSolidStar();

      // 按 (rampIdx * 4 + stage) 合批绘制所有拖尾线段，每帧仅 ~25 次 stroke()，零残影且 60fps+ 丝滑
      const bucketCount = THERMAL_RAMPS.length * 4;
      const headBatches: number[][] = Array.from({ length: bucketCount }, () => []);
      const tailBatches: number[][] = Array.from({ length: bucketCount }, () => []);

      const readViewport = () => {
        const vv = window.visualViewport;
        if (vv && vv.scale <= 1.05) {
          return { vw: Math.round(vv.width), vh: Math.round(vv.height) };
        }
        return { vw: window.innerWidth, vh: window.innerHeight };
      };

      const initialVp = readViewport();
      let width = initialVp.vw;
      let height = initialVp.vh;
      let isPortrait = height > width * 1.1;
      let isMobilePortrait = width < 640 && height > width * 1.15;
      let dpr = Math.min(window.devicePixelRatio || 1, isMobilePortrait ? 1.5 : 1.35);
      let maxSparks = width < 768 ? 1050 : 1750;
      let messageSparkReserve = 0;

      const getFireworkScaleFactor = () => {
        if (isMobilePortrait) {
          return Math.max(0.46, Math.min(0.64, width / 680));
        }
        return width < 640 ? 0.72 : 1;
      };

      const resize = () => {
        const vp = readViewport();
        width = vp.vw;
        height = vp.vh;
        isPortrait = height > width * 1.1;
        isMobilePortrait = width < 640 && height > width * 1.15;
        dpr = Math.min(window.devicePixelRatio || 1, isMobilePortrait ? 1.5 : 1.35);
        maxSparks = width < 768 ? 1050 : 1750;
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      };
      resize();
      window.addEventListener('resize', resize, { passive: true });
      window.addEventListener('orientationchange', resize, { passive: true });
      window.visualViewport?.addEventListener('resize', resize);

      const rockets: Rocket[] = [];
      const sparks: Spark[] = [];
      const sparkPool: Spark[] = [];
      const glows: BurstGlow[] = [];
      const timers = new Set<number>();
      const dragFactorCache = new Map<number, number>();

      let rafId: number | null = null;
      let inTick = false;
      let lastTime = performance.now();
      let simTime = 0;
      let nextAutoLaunchIn = 0.2;
      let lastPhoebeAt = 0;
      let fallbackMessageClock = 0;
      let manualReplayStartSimSec: number | null = null;
      let lastDispatchedSlotIndex = -1;
      let activeSlotEndSec = -Infinity;
      let activeSlotIsLast = false;
      let syncedInitialSlot = false;
      let openingShowLaunched = false;
      let activeMessageRunId = 0;
      let messagesFinished = false;
      let wasActive = false;
      let windX = rand(-10, 12);
      let centerClearUntil = 0;
      let messageTopY = 0;
      let messageBottomY = 0;

      let authorSeq = 0;
      let authorClearTimer: number | null = null;
      const clearAuthorTimer = () => {
        if (authorClearTimer !== null) {
          window.clearTimeout(authorClearTimer);
          authorClearTimer = null;
        }
      };

      const schedule = (fn: () => void, delayMs: number) => {
        const id = window.setTimeout(() => {
          timers.delete(id);
          fn();
        }, delayMs);
        timers.add(id);
      };

      const clearAllTimers = () => {
        clearAuthorTimer();
        timers.forEach((id) => window.clearTimeout(id));
        timers.clear();
      };

      const releaseSparkAt = (index: number) => {
        const removed = sparks[index];
        const last = sparks.pop();
        if (last && index < sparks.length) {
          sparks[index] = last;
        }
        if (removed && sparkPool.length < maxSparks + 512) {
          sparkPool.push(removed);
        }
      };

      const recycleAllSparks = () => {
        const cap = maxSparks + 512;
        while (sparks.length > 0) {
          const item = sparks.pop()!;
          if (sparkPool.length < cap) {
            sparkPool.push(item);
          }
        }
      };

      let evictCursor = 0;

      const makeSpark = (
        params: Omit<Spark, 'tx' | 'ty' | 'tLen' | 'tHead' | 'tAcc' | 'tInterval'> & {
          trailInterval?: number;
        },
        priority = false,
      ) => {
        if (sparks.length >= maxSparks + messageSparkReserve) {
          if (!priority) return;
          // O(1) 常数步长探查淘汰最先命中的非文字保护粒子，避免满池时 O(N) 扫描导致单帧卡死
          const len = sparks.length;
          let dropIdx = -1;
          const probes = Math.min(len, 16);
          for (let p = 0; p < probes; p++) {
            const idx = (evictCursor + p) % len;
            if (!sparks[idx].isProtected) {
              dropIdx = idx;
              evictCursor = (idx + 1) % len;
              break;
            }
          }
          if (dropIdx !== -1) {
            releaseSparkAt(dropIdx);
          } else {
            return;
          }
        }
        const tInterval = params.trailInterval ?? 0.024;
        const reused = sparkPool.pop();
        if (reused) {
          reused.x = params.x;
          reused.y = params.y;
          reused.vx = params.vx;
          reused.vy = params.vy;
          reused.depth = params.depth;
          reused.rampIdx = params.rampIdx;
          reused.age = params.age;
          reused.life = params.life;
          reused.glowRadius = params.glowRadius;
          reused.drag = params.drag;
          reused.gravity = params.gravity;
          reused.strobe = params.strobe;
          reused.strobePhase = params.strobePhase;
          reused.shedEmbers = params.shedEmbers;
          reused.splitAt = params.splitAt;
          reused.subRamp = params.subRamp;
          reused.subScale = params.subScale;
          reused.isPattern = params.isPattern;
          reused.isProtected = params.isProtected;
          reused.patternHaloScale = params.patternHaloScale;
          reused.patternHaloAlpha = params.patternHaloAlpha;
          reused.tx[0] = params.x;
          reused.ty[0] = params.y;
          reused.tLen = 1;
          reused.tHead = 0;
          reused.tAcc = 0;
          reused.tInterval = tInterval;
          sparks.push(reused);
          return;
        }
        const tx = new Float32Array(TRAIL_CAP);
        const ty = new Float32Array(TRAIL_CAP);
        tx[0] = params.x;
        ty[0] = params.y;
        sparks.push({
          ...params,
          tx,
          ty,
          tLen: 1,
          tHead: 0,
          tAcc: 0,
          tInterval,
        });
      };

      const pickPortraitAccentPos = () => {
        const topHeadroom = messageTopY - height * 0.08;
        const bottomSpace = height * 0.53 - messageBottomY;
        const useBottom = bottomSpace > 56 && (topHeadroom < 44 || Math.random() < 0.42);
        const x =
          Math.random() < 0.5
            ? rand(width * 0.16, width * 0.3)
            : rand(width * 0.7, width * 0.84);
        const y = useBottom
          ? rand(Math.min(height * 0.5, messageBottomY + 28), height * 0.52)
          : rand(height * 0.075, Math.max(height * 0.11, Math.min(height * 0.17, messageTopY - 22)));
        return { x, y };
      };

      const resolveOrdinaryTargetX = (preferredX?: number): number => {
        if (simTime < centerClearUntil) {
          if (isMobilePortrait) {
            return Math.random() < 0.5
              ? rand(width * 0.16, width * 0.28)
              : rand(width * 0.72, width * 0.84);
          }
          return Math.random() < 0.5
            ? rand(width * 0.06, width * 0.14)
            : rand(width * 0.86, width * 0.94);
        }
        if (preferredX !== undefined) return preferredX;
        return isMobilePortrait ? rand(width * 0.18, width * 0.82) : rand(width * 0.12, width * 0.88);
      };

      const spawnRocket = (options?: {
        targetX?: number;
        targetY?: number;
        startX?: number;
        kind?: ShellKind;
        outerRamp?: number;
        innerRamp?: number;
        scale?: number;
        silentLaunch?: boolean;
        flightDurationOverride?: number;
        glyphPoints?: { x: number; y: number }[];
        glyphSpanPx?: number;
        glyphHoldSec?: number;
        silentBurst?: boolean;
        isMotto?: boolean;
        onBurst?: () => void;
      }) => {
        const kind = options?.kind ?? pickKind();
        const isPatternKind = kind === 'glyph' || kind === 'hollowHeart';

        const targetX = isPatternKind
          ? (options?.targetX ?? width * 0.5)
          : resolveOrdinaryTargetX(options?.targetX);
        const targetY =
          options?.targetY ??
          (isMobilePortrait ? rand(height * 0.11, height * 0.46) : rand(height * 0.12, height * 0.44));
        const startX =
          options?.startX ??
          (isPatternKind
            ? targetX
            : Math.max(
                width * (isMobilePortrait ? 0.14 : 0.08),
                Math.min(
                  width * (isMobilePortrait ? 0.86 : 0.92),
                  targetX + rand(-width * (isMobilePortrait ? 0.07 : 0.1), width * (isMobilePortrait ? 0.07 : 0.1)),
                ),
              ));
        const startY = height + 8;

        const [defaultOuter, defaultInner] =
          kind === 'solidHeart'
            ? ([7, 7] as const)
            : kind === 'solidStar'
              ? ([0, 8] as const)
              : kind === 'kamuro' || kind === 'goldenPalm'
                ? SHELL_PAIRS[0]
                : kind === 'silverStrobe'
                  ? SHELL_PAIRS[1]
                  : pick(SHELL_PAIRS);

        const outerRamp = options?.outerRamp ?? defaultOuter;
        const innerRamp = options?.innerRamp ?? defaultInner;
        const scale = (options?.scale ?? rand(1.05, 1.42)) * getFireworkScaleFactor();

        const riseHeight = Math.max(120, startY - targetY);
        let gravity = 460;
        let flightDuration = Math.sqrt((2 * riseHeight) / gravity);
        if (options?.flightDurationOverride) {
          flightDuration = options.flightDurationOverride;
          gravity = (2 * riseHeight) / (flightDuration * flightDuration);
        }

        const vx = (targetX - startX) / flightDuration;
        const vy = -gravity * flightDuration;

        if (!options?.silentLaunch) {
          const pan = width > 0 ? (startX / width) * 2 - 1 : 0;
          soundEngineRef.current?.playLaunch(pan);
        }

        const tx = new Float32Array(ROCKET_TRAIL_CAP);
        const ty = new Float32Array(ROCKET_TRAIL_CAP);
        tx[0] = startX;
        ty[0] = startY;

        rockets.push({
          x: startX,
          y: startY,
          vx,
          vy,
          gravity,
          targetX,
          targetY,
          kind,
          outerRamp,
          innerRamp,
          scale,
          age: 0,
          maxAge: isPatternKind ? flightDuration : flightDuration * 0.96,
          wobblePhase: isPatternKind ? 0 : rand(0, Math.PI * 2),
          tx,
          ty,
          tLen: 1,
          tHead: 0,
          tAcc: 0,
          glyphPoints: options?.glyphPoints,
          glyphSpanPx: options?.glyphSpanPx,
          glyphHoldSec: options?.glyphHoldSec,
          silentBurst: options?.silentBurst,
          isMotto: options?.isMotto,
          onBurst: options?.onBurst,
        });
      };

      const explodeShell = (r: Rocket) => {
        const { x, y, kind, outerRamp, innerRamp, scale } = r;
        const load = Math.max(0.45, 1 - sparks.length / (maxSparks * 1.12));
        const pan = width > 0 ? (x / width) * 2 - 1 : 0;

        // 实心红色爱心 & 金色实心五角星造型礼花
        if (kind === 'solidHeart' || kind === 'solidStar') {
          const isSolidHeart = kind === 'solidHeart';
          if (!r.silentBurst) {
            soundEngineRef.current?.playBurst(pan, Math.max(1.05, scale));
          }

          const baseSpan = isSolidHeart
            ? isMobilePortrait
              ? 136
              : 184
            : isMobilePortrait
              ? 144
              : 196;
          const spanPx = baseSpan * scale;
          const mainRamp = isSolidHeart ? 7 : 0;

          glows.push({
            x,
            y,
            radius: spanPx * 0.72,
            rampIdx: mainRamp,
            alpha: isSolidHeart ? 0.52 : 0.48,
            age: 0,
            life: 0.36,
            isCore: false,
          });
          glows.push({
            x,
            y,
            radius: spanPx * 0.28,
            rampIdx: isSolidHeart ? 7 : 8,
            alpha: 0.62,
            age: 0,
            life: 0.18,
            isCore: true,
          });

          const dragPerFrame = 0.892;
          const decayPerSec = -60 * Math.log(dragPerFrame);
          const tilt = isSolidHeart ? rand(-0.2, 0.2) : rand(-0.32, 0.32);
          const cosT = Math.cos(tilt);
          const sinT = Math.sin(tilt);
          const baseRadius = isMobilePortrait ? 2.35 : 2.85;
          const jitter = Math.max(0.6, spanPx * 0.006);
          const shapePoints = isSolidHeart ? solidHeartPoints : solidStarPoints;

          for (const pt of shapePoints) {
            const rx = pt.x * cosT - pt.y * sinT;
            const ry = pt.x * sinT + pt.y * cosT;
            const targetDx = rx * spanPx + rand(-jitter, jitter);
            const targetDy = ry * spanPx + rand(-jitter, jitter);
            const radiusScale = pt.edge ? 1.08 : 0.96;
            makeSpark(
              {
                x,
                y,
                vx: targetDx * decayPerSec,
                vy: targetDy * decayPerSec,
                depth: rand(-0.22, 0.26),
                rampIdx: isSolidHeart ? 7 : pt.edge || Math.random() < 0.72 ? 0 : 8,
                age: 0,
                life: (isSolidHeart ? 2.2 : 2.3) + rand(-0.22, 0.28),
                glowRadius: rand(baseRadius * radiusScale * 0.9, baseRadius * radiusScale * 1.12),
                drag: dragPerFrame,
                gravity: isMobilePortrait ? 9 : 12,
                strobe: Math.random() < (isSolidHeart ? 0.28 : 0.4),
                strobePhase: rand(0, Math.PI * 2),
                shedEmbers: false,
                splitAt: 0,
                subRamp: 0,
                isPattern: true,
                patternHaloScale: isMobilePortrait ? 2.4 : 2.3,
                trailInterval: 0.022,
              },
              true,
            );
          }
          return;
        }

        // 菲比 Q 版彩色轮廓彩蛋礼花
        if (kind === 'phoebe') {
          if (!r.silentBurst) {
            soundEngineRef.current?.playBurst(pan, 1.32);
          }

          const spanPx = isMobilePortrait
            ? Math.min(width * 0.66, height * 0.34, 240)
            : Math.min(width * 0.34, height * 0.44, 300);

          glows.push({
            x,
            y,
            radius: spanPx * 0.72,
            rampIdx: 10,
            alpha: 0.4,
            age: 0,
            life: 0.38,
            isCore: false,
          });
          glows.push({
            x,
            y,
            radius: spanPx * 0.3,
            rampIdx: 11,
            alpha: 0.5,
            age: 0,
            life: 0.2,
            isCore: true,
          });

          const dragPerFrame = 0.885;
          const decayPerSec = -60 * Math.log(dragPerFrame);
          const tilt = rand(-0.06, 0.06);
          const cosT = Math.cos(tilt);
          const sinT = Math.sin(tilt);
          const baseRadius = isMobilePortrait ? 2.05 : 2.45;
          const jitter = Math.max(0.35, spanPx * 0.0018);

          for (const [px, py, ptRamp, sizeScale] of PHOEBE_FIREWORK_POINTS) {
            const rx = px * cosT - py * sinT;
            const ry = px * sinT + py * cosT;
            const targetDx = rx * spanPx + rand(-jitter, jitter);
            const targetDy = ry * spanPx + rand(-jitter, jitter);
            const ptRadius = baseRadius * sizeScale;
            makeSpark(
              {
                x,
                y,
                vx: targetDx * decayPerSec,
                vy: targetDy * decayPerSec,
                depth: rand(-0.15, 0.18),
                rampIdx: ptRamp,
                age: 0,
                life: 2.75 + rand(-0.22, 0.28),
                glowRadius: rand(ptRadius * 0.9, ptRadius * 1.1),
                drag: dragPerFrame,
                gravity: isMobilePortrait ? 5.5 : 7.5,
                strobe: Math.random() < 0.22,
                strobePhase: rand(0, Math.PI * 2),
                shedEmbers: false,
                splitAt: 0,
                subRamp: 0,
                isPattern: true,
                patternHaloScale: isMobilePortrait ? 2.35 : 2.28,
                trailInterval: 0.022,
              },
              true,
            );
          }
          return;
        }

        // 逐字烟花与亮红空心爱心
        if ((kind === 'glyph' || kind === 'hollowHeart') && r.glyphPoints && r.glyphSpanPx) {
          const isHeart = kind === 'hollowHeart';
          const isMotto = Boolean(r.isMotto);
          const spanPx = r.glyphSpanPx;
          const holdLife = r.glyphHoldSec ?? 2.8;
          const rampIdx = isHeart ? 7 : r.outerRamp;

          if (!r.silentBurst) {
            if (isHeart) {
              soundEngineRef.current?.playBurst(pan, 1.25);
            } else {
              soundEngineRef.current?.playBurst(pan, 0.86);
            }
          }

          // 极干净瞬时微光（每帧 clearRect 渲染，绝不发脏留印）
          glows.push({
            x,
            y,
            radius: isHeart ? spanPx * 1.5 : spanPx * 0.95,
            rampIdx,
            alpha: isHeart ? 0.55 : isMotto ? 0.28 : 0.38,
            age: 0,
            life: 0.32,
            isCore: false,
          });
          if (!isHeart) {
            glows.push({
              x,
              y,
              radius: spanPx * 0.82,
              rampIdx,
              alpha: isMotto ? 0.12 : 0.16,
              age: 0,
              life: 0.72,
              isCore: false,
            });
          }

          const dragPerFrame = 0.87;
          const decayPerSec = -60 * Math.log(dragPerFrame);
          const isSmallSpan = spanPx < 56;
          const mottoBaseRadius = Math.max(1.8, Math.min(2.4, spanPx * 0.048));
          const latinBaseRadius = Math.max(2.05, Math.min(2.65, spanPx * 0.052));
          const heartBaseRadius = Math.max(2.25, Math.min(3.0, spanPx * 0.054));
          const patternHaloScale = isSmallSpan ? 2.75 : 2.6;
          const patternHaloAlpha = isSmallSpan ? 0.42 : 0.34;
          const patternGravity = isSmallSpan ? 3.5 : 5;
          const strobeChance = isHeart ? 0.42 : isSmallSpan ? 0.2 : 0.36;
          const jitter = isMotto
            ? Math.min(0.42, spanPx * 0.007)
            : Math.min(0.65, spanPx * 0.01);

          for (const pt of r.glyphPoints) {
            const targetDx = pt.x * spanPx + rand(-jitter, jitter);
            const targetDy = pt.y * spanPx + rand(-jitter, jitter);
            makeSpark(
              {
                x,
                y,
                vx: targetDx * decayPerSec,
                vy: targetDy * decayPerSec,
                depth: rand(-0.2, 0.3),
                rampIdx,
                age: 0,
                life: holdLife + rand(-0.22, 0.26),
                glowRadius: isHeart
                  ? rand(heartBaseRadius * 0.88, heartBaseRadius * 1.16)
                  : isMotto
                    ? rand(mottoBaseRadius * 0.9, mottoBaseRadius * 1.14)
                    : rand(latinBaseRadius * 0.88, latinBaseRadius * 1.14),
                drag: dragPerFrame,
                gravity: patternGravity,
                strobe: Math.random() < strobeChance,
                strobePhase: rand(0, Math.PI * 2),
                shedEmbers: Math.random() < (isMotto ? 0.08 : 0.12),
                splitAt: 0,
                subRamp: 0,
                isPattern: true,
                isProtected: true,
                patternHaloScale,
                patternHaloAlpha,
                trailInterval: 0.018,
              },
              true,
            );
          }
          return;
        }

        const sparkSizeScale = isMobilePortrait ? 0.82 : 1;
        const shellLoad = load * (isMobilePortrait ? 0.82 : 1);

        soundEngineRef.current?.playBurst(pan, scale);

        // 三层震撼夜空光晕：刺眼白炽核闪 + 中层火球辉光 + 广域照亮天际（每帧清屏独立绘制，不留印）
        glows.push({
          x,
          y,
          radius: rand(80, 110) * scale,
          rampIdx: outerRamp,
          alpha: isMobilePortrait ? 0.88 : 1,
          age: 0,
          life: 0.2,
          isCore: true,
        });
        glows.push({
          x,
          y,
          radius: rand(130, 170) * scale,
          rampIdx: outerRamp,
          alpha: isMobilePortrait ? 0.72 : 0.9,
          age: 0,
          life: 0.45,
          isCore: false,
        });
        glows.push({
          x,
          y,
          radius: rand(240, 315) * scale,
          rampIdx: outerRamp,
          alpha: isMobilePortrait ? 0.4 : 0.58,
          age: 0,
          life: 0.88,
          isCore: false,
        });

        if (kind === 'kamuro') {
          const count = Math.round(rand(135, 175) * shellLoad);
          for (let i = 0; i < count; i++) {
            const [dx, dy, dz] = fibonacciSphereDir(i, count, 0.09);
            const speed = rand(520, 690) * scale;
            const depthBoost = 0.72 + (dz + 1) * 0.22;
            makeSpark({
              x,
              y,
              vx: dx * speed,
              vy: dy * speed,
              depth: dz,
              rampIdx: 0,
              age: 0,
              life: rand(2.1, 3.1),
              glowRadius: rand(3.2, 4.9) * depthBoost * sparkSizeScale,
              drag: 0.916,
              gravity: 112,
              strobe: Math.random() < 0.35,
              strobePhase: rand(0, Math.PI * 2),
              shedEmbers: Math.random() < 0.24,
              splitAt: 0,
              subRamp: 0,
              trailInterval: 0.032,
            });
          }
          const pistilCount = Math.round(38 * shellLoad);
          for (let i = 0; i < pistilCount; i++) {
            const [dx, dy, dz] = randomSphereDir();
            const speed = rand(180, 290) * scale;
            makeSpark({
              x,
              y,
              vx: dx * speed,
              vy: dy * speed,
              depth: dz,
              rampIdx: innerRamp,
              age: 0,
              life: rand(0.85, 1.35),
              glowRadius: rand(3.4, 4.8) * sparkSizeScale,
              drag: 0.91,
              gravity: 78,
              strobe: true,
              strobePhase: rand(0, Math.PI * 2),
              shedEmbers: false,
              splitAt: 0,
              subRamp: 0,
              trailInterval: 0.022,
            });
          }
          return;
        }

        if (kind === 'silverStrobe') {
          const count = Math.round(rand(120, 155) * shellLoad);
          for (let i = 0; i < count; i++) {
            const [dx, dy, dz] = fibonacciSphereDir(i, count, 0.1);
            const speed = rand(460, 640) * scale;
            const depthBoost = 0.74 + (dz + 1) * 0.22;
            makeSpark({
              x,
              y,
              vx: dx * speed,
              vy: dy * speed,
              depth: dz,
              rampIdx: 1,
              age: 0,
              life: rand(1.6, 2.5),
              glowRadius: rand(3.5, 5.4) * depthBoost * sparkSizeScale,
              drag: 0.918,
              gravity: 96,
              strobe: true,
              strobePhase: rand(0, Math.PI * 2),
              shedEmbers: false,
              splitAt: 0,
              subRamp: 0,
              trailInterval: 0.026,
            });
          }
          return;
        }

        if (kind === 'goldenPalm') {
          const branches = Math.round(rand(11, 15));
          for (let b = 0; b < branches; b++) {
            const [dx, dy, dz] = fibonacciSphereDir(b, branches, 0.14);
            const baseSpeed = rand(480, 620) * scale;
            makeSpark({
              x,
              y,
              vx: dx * baseSpeed,
              vy: dy * baseSpeed - 35,
              depth: dz,
              rampIdx: 0,
              age: 0,
              life: rand(1.45, 2.0),
              glowRadius: 6.2 * sparkSizeScale,
              drag: 0.922,
              gravity: 132,
              strobe: false,
              strobePhase: 0,
              shedEmbers: true,
              splitAt: 0,
              subRamp: 0,
              trailInterval: 0.03,
            });
            for (let k = 0; k < 5; k++) {
              const sp = baseSpeed * rand(0.62, 0.94);
              makeSpark({
                x,
                y,
                vx: (dx + rand(-0.06, 0.06)) * sp,
                vy: (dy + rand(-0.06, 0.06)) * sp - 30,
                depth: dz,
                rampIdx: k === 0 ? 6 : 0,
                age: 0,
                life: rand(1.15, 1.8),
                glowRadius: rand(3.0, 4.6) * sparkSizeScale,
                drag: 0.918,
                gravity: 126,
                strobe: k >= 3,
                strobePhase: rand(0, Math.PI * 2),
                shedEmbers: k === 1,
                splitAt: 0,
                subRamp: 0,
                trailInterval: 0.028,
              });
            }
          }
          return;
        }

        if (kind === 'senrinCluster') {
          const clusters = Math.round(rand(12, 16) * Math.max(0.6, shellLoad));
          for (let i = 0; i < clusters; i++) {
            const [dx, dy, dz] = fibonacciSphereDir(i, clusters, 0.16);
            const speed = rand(340, 510) * scale;
            makeSpark({
              x,
              y,
              vx: dx * speed,
              vy: dy * speed,
              depth: dz,
              rampIdx: 0,
              age: 0,
              life: 0.9,
              glowRadius: 3.8 * sparkSizeScale,
              drag: 0.935,
              gravity: 96,
              strobe: false,
              strobePhase: 0,
              shedEmbers: false,
              splitAt: rand(0.32, 0.46),
              subRamp: i % 2 === 0 ? outerRamp : innerRamp,
              subScale: Math.min(1, Math.max(0.55, scale * 0.85)),
              trailInterval: 0.022,
            });
          }
          return;
        }

        const isPistil = kind === 'chrysanthemumPistil';
        const outerCount = Math.round(rand(115, 155) * shellLoad);
        const outerSpeedBase = rand(490, 640) * scale;

        for (let i = 0; i < outerCount; i++) {
          const [dx, dy, dz] = fibonacciSphereDir(i, outerCount, 0.08);
          const speed = outerSpeedBase * rand(0.92, 1.08);
          const depthBoost = 0.72 + (dz + 1) * 0.22;
          makeSpark({
            x,
            y,
            vx: dx * speed,
            vy: dy * speed,
            depth: dz,
            rampIdx: outerRamp,
            age: 0,
            life: rand(1.35, 2.05),
            glowRadius: rand(3.5, 5.4) * depthBoost * sparkSizeScale,
            drag: isPistil ? 0.916 : 0.91,
            gravity: 92,
            strobe: !isPistil && Math.random() < 0.25,
            strobePhase: rand(0, Math.PI * 2),
            shedEmbers: outerRamp === 0 && Math.random() < 0.16,
            splitAt: 0,
            subRamp: 0,
            trailInterval: 0.026,
          });
        }

        if (isPistil) {
          const innerCount = Math.round(rand(52, 72) * shellLoad);
          const innerSpeedBase = outerSpeedBase * 0.48;
          for (let i = 0; i < innerCount; i++) {
            const [dx, dy, dz] = fibonacciSphereDir(i, innerCount, 0.1);
            const speed = innerSpeedBase * rand(0.88, 1.12);
            const depthBoost = 0.75 + (dz + 1) * 0.2;
            makeSpark({
              x,
              y,
              vx: dx * speed,
              vy: dy * speed,
              depth: dz,
              rampIdx: innerRamp,
              age: 0,
              life: rand(1.0, 1.55),
              glowRadius: rand(3.2, 4.9) * depthBoost * sparkSizeScale,
              drag: 0.912,
              gravity: 84,
              strobe: Math.random() < 0.3,
              strobePhase: rand(0, Math.PI * 2),
              shedEmbers: false,
              splitAt: 0,
              subRamp: 0,
              trailInterval: 0.022,
            });
          }
        }
      };

      const launchMessage = (slot: ScheduledMessageSlot, elapsedOffsetSec = 0): void => {
        const { message, slotRevealMs, holdSec } = slot;
        const runId = ++activeMessageRunId;
        const compact = width < 640;
        const portraitCompact = isMobilePortrait;
        const chars = Array.from(message.text.replace(/[ \t]+/gu, ' '));
        const hasHandwriting = chars.some((char) => char !== ' ' && !usesLatinFont(char));
        const glyphs: MessageGlyphItem[] = chars.map((char) => {
          if (char === '\n') {
            return { char, advance: 0, points: [], latin: false, space: false, lineBreak: true };
          }
          const latin = usesLatinFont(char);
          const glyph = getGlyph(char, latin);
          return {
            char,
            ...glyph,
            latin,
            space: char === ' ',
            lineBreak: false,
          };
        });

        const maxRowWidth = portraitCompact
          ? width * (hasHandwriting ? 0.9 : 0.88)
          : compact
            ? width * (hasHandwriting ? 0.94 : 0.88)
            : Math.min(width * (hasHandwriting ? 0.9 : 0.8), hasHandwriting ? 1120 : 900);
        const heartWidth = portraitCompact ? 0.94 : 1.02;
        const heartGap = portraitCompact ? 0.24 : 0.34;
        const heartSpanScale = portraitCompact ? 1.04 : 1.12;
        const sideUnits = message.heart
          ? heartGap + heartWidth / 2 + 0.52 * heartSpanScale
          : 0;
        const maxRowUnits = portraitCompact
          ? Math.max(7.2, Math.min(hasHandwriting ? 10.2 : 11.5, maxRowWidth / 33)) - 2 * sideUnits
          : maxRowWidth / (compact ? 19 : 34) - 2 * sideUnits;

        const rows = layoutMessageRows(glyphs, maxRowUnits, portraitCompact || isPortrait);

        const maxUnitPx = portraitCompact
          ? hasHandwriting
            ? 52
            : 72
          : hasHandwriting
            ? compact
              ? 38
              : 78
            : compact
              ? 66
              : 118;
        const widestRow = Math.max(1, ...rows.map(({ units }) => units));
        const rowStepRatio = portraitCompact ? 1.24 : 1.18;
        const maxBlockHeight = height * (portraitCompact ? 0.35 : 0.24);
        const verticalUnitCap =
          maxBlockHeight / (rows.length === 1 ? 1 : (rows.length - 1) * rowStepRatio + 1);
        const unitPx = Math.min(
          maxRowWidth / (widestRow + 2 * sideUnits),
          verticalUnitCap,
          maxUnitPx,
        );
        const rowStep = unitPx * rowStepRatio;
        const textCenterY = portraitCompact
          ? height * (rows.length >= 4 ? 0.28 : message.author ? 0.295 : 0.31)
          : height * (compact ? 0.28 : 0.31);
        const firstRowY = textCenterY - ((rows.length - 1) * rowStep) / 2;
        const lastIndex = rows.reduce((count, line) => count + line.glyphs.length, 0) - 1;
        const heartDelayMs = message.heart ? 310 : 0;
        const textRevealBudgetMs = Math.max(600, slotRevealMs - heartDelayMs);
        const lineRevealMs = textRevealBudgetMs / Math.max(1, rows.length);
        const revealMs = slotRevealMs;
        const elapsedOffsetMs = Math.max(0, elapsedOffsetSec * 1000);
        const totalSlotMs = revealMs + (MESSAGE_FLIGHT_SEC + holdSec + 0.35) * 1000;
        const remainingSlotMs = Math.max(0, totalSlotMs - elapsedOffsetMs);
        const authorHoldSec = Math.max(
          0.5,
          (revealMs + holdSec * 1000 - Math.max(elapsedOffsetMs, revealMs)) / 1000,
        );

        const heartPoints = message.heart
          ? filterGlyphPointsForSpan(hollowHeartPoints, unitPx * heartSpanScale, true)
          : [];
        const preparedRows = rows.map((line) => ({
          ...line,
          glyphs: line.glyphs.map((entry) => ({
            ...entry,
            points: filterGlyphPointsForSpan(entry.glyph.points, unitPx, false),
          })),
        }));

        messageSparkReserve =
          preparedRows.reduce(
            (sum, line) => sum + line.glyphs.reduce((acc, entry) => acc + entry.points.length, 0),
            0,
          ) + heartPoints.length * 2;
        schedule(() => {
          if (runId !== activeMessageRunId) return;
          messageSparkReserve = 0;
        }, remainingSlotMs);
        centerClearUntil =
          simTime +
          Math.max(0, MESSAGE_FLIGHT_SEC + revealMs / 1000 + holdSec + 0.25 - elapsedOffsetSec);
        messageTopY = firstRowY - unitPx * 0.65;
        messageBottomY =
          firstRowY + (rows.length - 1) * rowStep + unitPx * 0.65 + (message.author ? 28 : 0);
        clearAuthorTimer();
        setAuthor(null);

        const lastRow = rows[rows.length - 1];
        const showAuthor = message.author
          ? () => {
              if (runId !== activeMessageRunId || !activeRef.current) return;
              clearAuthorTimer();
              const id = ++authorSeq;
              const authorMaxFont = portraitCompact
                ? Math.min(22, Math.max(15, unitPx * 0.56))
                : 32;
              const authorLen = Array.from(`——${message.author}`).length;
              const authorFontSize = Math.min(authorMaxFont, (width * 0.88) / authorLen);
              const rawAuthorX = (width + lastRow.units * unitPx) / 2;
              const authorX = portraitCompact
                ? Math.min(width * 0.94, Math.max(width * 0.58, rawAuthorX))
                : rawAuthorX;
              const rawAuthorY = firstRowY + (rows.length - 1) * rowStep + unitPx * 0.58 + 5;
              const authorY = portraitCompact ? Math.min(rawAuthorY, height * 0.51) : rawAuthorY;

              setAuthor({
                id,
                name: message.author,
                x: authorX,
                y: authorY,
                holdSec: authorHoldSec,
                fontSize: authorFontSize,
              });
              authorClearTimer = window.setTimeout(() => {
                authorClearTimer = null;
                setAuthor((current) => (current?.id === id ? null : current));
              }, authorHoldSec * 1000 + 200);
            }
          : undefined;

        const totalGlyphCount = lastIndex + 1;
        let catchupCount = 0;
        let index = 0;
        preparedRows.forEach((line, lineIndex) => {
          const rowLeft = (width - line.units * unitPx) / 2;
          const rowY = firstRowY + lineIndex * rowStep;
          const lineStepMs = line.glyphs.length > 1 ? lineRevealMs / (line.glyphs.length - 1) : 0;
          line.glyphs.forEach(({ glyph, center, points }, glyphIndex) => {
            const targetX = rowLeft + center * unitPx;
            const offsetMs = lineIndex * lineRevealMs + glyphIndex * lineStepMs;
            const isLast = index === lastIndex;
            const silentLaunch = glyph.latin ? index % 2 === 1 : index % 3 !== 0;
            const ramp = glyph.latin ? 8 : 9;

            const rawDelayMs = offsetMs - elapsedOffsetMs;
            const launchDelayMs =
              rawDelayMs >= 0
                ? rawDelayMs
                : Math.min(180, (catchupCount++ * 180) / Math.max(1, totalGlyphCount));
            const glyphHoldSec =
              rawDelayMs >= 0
                ? (revealMs - offsetMs) / 1000 + holdSec
                : (revealMs + holdSec * 1000 - elapsedOffsetMs - launchDelayMs) / 1000;

            if (glyphHoldSec >= 0.45) {
              schedule(() => {
                if (!activeRef.current || runId !== activeMessageRunId) return;
                spawnRocket({
                  startX: targetX,
                  targetX,
                  targetY: rowY,
                  kind: 'glyph',
                  outerRamp: ramp,
                  innerRamp: ramp,
                  flightDurationOverride: MESSAGE_FLIGHT_SEC,
                  glyphPoints: points,
                  glyphSpanPx: unitPx,
                  glyphHoldSec,
                  silentLaunch,
                  silentBurst: !glyph.latin && !isLast && silentLaunch,
                  isMotto: !glyph.latin,
                  onBurst: isLast && !message.heart ? showAuthor : undefined,
                });
              }, launchDelayMs);
            }
            index++;
          });
        });

        if (message.heart) {
          const heartOffsetX = (widestRow / 2 + heartGap + heartWidth / 2) * unitPx;
          const heartDelayAdjustedMs = Math.max(0, revealMs - elapsedOffsetMs);
          const heartHoldSec =
            (revealMs + holdSec * 1000 - Math.max(elapsedOffsetMs, revealMs)) / 1000;
          if (heartHoldSec >= 0.45) {
            schedule(() => {
              if (!activeRef.current || runId !== activeMessageRunId) return;
              for (const side of [-1, 1]) {
                const targetX = width / 2 + side * heartOffsetX;
                spawnRocket({
                  startX: targetX,
                  targetX,
                  targetY: textCenterY - unitPx * 0.04,
                  kind: 'hollowHeart',
                  outerRamp: 7,
                  innerRamp: 7,
                  flightDurationOverride: MESSAGE_FLIGHT_SEC,
                  glyphPoints: heartPoints,
                  glyphSpanPx: unitPx * heartSpanScale,
                  glyphHoldSec: heartHoldSec,
                  silentLaunch: side === 1,
                  silentBurst: side === 1,
                  onBurst: side === 1 ? showAuthor : undefined,
                });
              }
            }, heartDelayAdjustedMs);
          }
        }
      };

      const launchOpeningShow = () => {
        const w = width;
        const h = height;

        if (isMobilePortrait) {
          spawnRocket({
            startX: w * 0.28,
            targetX: w * 0.24,
            targetY: h * 0.3,
            kind: 'chrysanthemumPistil',
            outerRamp: 2,
            innerRamp: 0,
            scale: 1.22,
          });
          spawnRocket({
            startX: w * 0.5,
            targetX: w * 0.5,
            targetY: h * 0.16,
            kind: 'kamuro',
            outerRamp: 0,
            innerRamp: 2,
            scale: 1.4,
          });
          spawnRocket({
            startX: w * 0.72,
            targetX: w * 0.76,
            targetY: h * 0.3,
            kind: 'chrysanthemumPistil',
            outerRamp: 1,
            innerRamp: 3,
            scale: 1.22,
            silentLaunch: true,
          });

          schedule(() => {
            if (!activeRef.current) return;
            spawnRocket({
              startX: w * 0.3,
              targetX: w * 0.28,
              targetY: h * 0.22,
              kind: 'goldenPalm',
              outerRamp: 0,
              innerRamp: 6,
              scale: 1.18,
            });
            spawnRocket({
              startX: w * 0.7,
              targetX: w * 0.72,
              targetY: h * 0.22,
              kind: 'goldenPalm',
              outerRamp: 0,
              innerRamp: 6,
              scale: 1.18,
              silentLaunch: true,
            });
            spawnRocket({
              startX: w * 0.5,
              targetX: w * 0.5,
              targetY: h * 0.38,
              kind: 'chrysanthemumPistil',
              outerRamp: 5,
              innerRamp: 0,
              scale: 1.2,
            });
          }, 680);

          const portraitFan: readonly {
            px: number;
            py: number;
            kind: ShellKind;
            ramps: [number, number];
            scale: number;
            delay: number;
          }[] = [
            { px: 0.22, py: 0.29, kind: 'chrysanthemumPistil', ramps: [2, 0], scale: 1.1, delay: 1480 },
            { px: 0.5, py: 0.14, kind: 'silverStrobe', ramps: [1, 5], scale: 1.26, delay: 1640 },
            { px: 0.78, py: 0.29, kind: 'chrysanthemumPistil', ramps: [5, 0], scale: 1.1, delay: 1800 },
            { px: 0.33, py: 0.42, kind: 'chrysanthemumPistil', ramps: [0, 1], scale: 1.04, delay: 2040 },
            { px: 0.67, py: 0.42, kind: 'chrysanthemumPistil', ramps: [3, 1], scale: 1.04, delay: 2180 },
          ];
          portraitFan.forEach((item) => {
            schedule(() => {
              if (!activeRef.current) return;
              spawnRocket({
                startX: w * (0.5 + (item.px - 0.5) * 0.55),
                targetX: w * item.px,
                targetY: h * item.py,
                kind: item.kind,
                outerRamp: item.ramps[0],
                innerRamp: item.ramps[1],
                scale: item.scale,
              });
            }, item.delay);
          });

          schedule(() => {
            if (!activeRef.current) return;
            spawnRocket({
              startX: w * 0.24,
              targetX: w * 0.22,
              targetY: h * 0.24,
              kind: 'senrinCluster',
              outerRamp: 1,
              innerRamp: 5,
              scale: 1.08,
            });
            spawnRocket({
              startX: w * 0.76,
              targetX: w * 0.78,
              targetY: h * 0.24,
              kind: 'senrinCluster',
              outerRamp: 0,
              innerRamp: 2,
              scale: 1.08,
              silentLaunch: true,
            });
          }, 2720);

          schedule(() => {
            if (!activeRef.current) return;
            spawnRocket({
              startX: w * 0.2,
              targetX: w * 0.18,
              targetY: h * 0.39,
              kind: 'silverStrobe',
              outerRamp: 1,
              innerRamp: 3,
              scale: 0.96,
              silentLaunch: true,
            });
            spawnRocket({
              startX: w * 0.8,
              targetX: w * 0.82,
              targetY: h * 0.39,
              kind: 'silverStrobe',
              outerRamp: 1,
              innerRamp: 3,
              scale: 0.96,
              silentLaunch: true,
            });
          }, 3450);
          return;
        }

        spawnRocket({
          startX: w * 0.22,
          targetX: w * 0.2,
          targetY: h * 0.26,
          kind: 'chrysanthemumPistil',
          outerRamp: 2,
          innerRamp: 0,
          scale: 1.32,
        });
        spawnRocket({
          startX: w * 0.5,
          targetX: w * 0.5,
          targetY: h * 0.2,
          kind: 'kamuro',
          outerRamp: 0,
          innerRamp: 2,
          scale: 1.48,
        });
        spawnRocket({
          startX: w * 0.78,
          targetX: w * 0.8,
          targetY: h * 0.26,
          kind: 'chrysanthemumPistil',
          outerRamp: 1,
          innerRamp: 3,
          scale: 1.32,
          silentLaunch: true,
        });

        schedule(() => {
          if (!activeRef.current) return;
          spawnRocket({
            startX: w * 0.3,
            targetX: w * 0.28,
            targetY: h * 0.22,
            kind: 'goldenPalm',
            outerRamp: 0,
            innerRamp: 6,
            scale: 1.28,
          });
          spawnRocket({
            startX: w * 0.7,
            targetX: w * 0.72,
            targetY: h * 0.22,
            kind: 'goldenPalm',
            outerRamp: 0,
            innerRamp: 6,
            scale: 1.28,
            silentLaunch: true,
          });
          spawnRocket({
            startX: w * 0.5,
            targetX: w * 0.5,
            targetY: h * 0.29,
            kind: 'chrysanthemumPistil',
            outerRamp: 5,
            innerRamp: 0,
            scale: 1.3,
          });
        }, 600);

        const fanXs = [0.14, 0.32, 0.5, 0.68, 0.86];
        const fanRamps: [number, number][] = [
          [2, 0],
          [0, 1],
          [1, 5],
          [3, 1],
          [5, 0],
        ];
        fanXs.forEach((px, idx) => {
          schedule(() => {
            if (!activeRef.current) return;
            spawnRocket({
              startX: w * (0.5 + (px - 0.5) * 0.6),
              targetX: w * px,
              targetY: h * (idx === 2 ? 0.17 : idx === 1 || idx === 3 ? 0.24 : 0.32),
              kind: idx === 2 ? 'silverStrobe' : 'chrysanthemumPistil',
              outerRamp: fanRamps[idx][0],
              innerRamp: fanRamps[idx][1],
              scale: idx === 2 ? 1.32 : 1.18,
            });
          }, 1450 + idx * 120);
        });

        schedule(() => {
          if (!activeRef.current) return;
          spawnRocket({
            startX: w * 0.15,
            targetX: w * 0.13,
            targetY: h * 0.24,
            kind: 'senrinCluster',
            outerRamp: 1,
            innerRamp: 5,
            scale: 1.18,
          });
          spawnRocket({
            startX: w * 0.85,
            targetX: w * 0.87,
            targetY: h * 0.24,
            kind: 'senrinCluster',
            outerRamp: 0,
            innerRamp: 2,
            scale: 1.18,
            silentLaunch: true,
          });
        }, 2650);

        schedule(() => {
          if (!activeRef.current) return;
          spawnRocket({
            startX: w * 0.11,
            targetX: w * 0.1,
            targetY: h * 0.3,
            kind: 'silverStrobe',
            outerRamp: 1,
            innerRamp: 3,
            scale: 1.05,
            silentLaunch: true,
          });
          spawnRocket({
            startX: w * 0.89,
            targetX: w * 0.9,
            targetY: h * 0.3,
            kind: 'silverStrobe',
            outerRamp: 1,
            innerRamp: 3,
            scale: 1.05,
            silentLaunch: true,
          });
        }, 3450);
      };

      const wakeLoop = () => {
        if (rafId !== null || inTick) return;
        lastTime = performance.now();
        rafId = window.requestAnimationFrame(tick);
      };

      const launchGrandSalvo = () => {
        const w = width;
        const h = height;
        if (isMobilePortrait) {
          if (simTime < centerClearUntil) {
            for (let idx = 0; idx < 3; idx++) {
              schedule(() => {
                if (!activeRef.current) return;
                const pos = pickPortraitAccentPos();
                spawnRocket({
                  startX: pos.x,
                  targetX: pos.x,
                  targetY: pos.y,
                  kind: idx === 1 ? 'silverStrobe' : 'peonyClassic',
                  scale: 0.82,
                });
              }, idx * 170);
            }
            wakeLoop();
            return;
          }
          const portraitArch: readonly [number, number][] = [
            [0.2, 0.37],
            [0.36, 0.24],
            [0.5, 0.14],
            [0.64, 0.24],
            [0.8, 0.37],
          ];
          portraitArch.forEach(([px, py], idx) => {
            schedule(() => {
              if (!activeRef.current) return;
              spawnRocket({
                startX: w * (0.5 + (px - 0.5) * 0.65),
                targetX: w * px,
                targetY: h * py,
                kind:
                  idx === 2
                    ? 'kamuro'
                    : pick(['chrysanthemumPistil', 'silverStrobe', 'goldenPalm'] as const),
                scale: idx === 2 ? 1.42 : 1.14,
              });
            }, idx * 150);
          });
          wakeLoop();
          return;
        }

        const fanXs =
          simTime < centerClearUntil ? [0.1, 0.14, 0.86, 0.9] : [0.16, 0.36, 0.5, 0.64, 0.84];
        fanXs.forEach((px, idx) => {
          schedule(() => {
            if (!activeRef.current) return;
            spawnRocket({
              startX: w * px,
              targetX: w * px,
              targetY: h * rand(0.18, 0.34),
              kind:
                idx === 2
                  ? 'kamuro'
                  : pick(['chrysanthemumPistil', 'silverStrobe', 'goldenPalm'] as const),
              scale: idx === 2 ? 1.52 : 1.26,
            });
          }, idx * 130);
        });
        wakeLoop();
      };

      const replayMessages = () => {
        activeMessageRunId++;
        clearAuthorTimer();
        setAuthor(null);
        messageSparkReserve = 0;
        const firstStartSec = scheduleSlots[0]?.startSec ?? MESSAGE_INTERVAL_SEC - MESSAGE_FLIGHT_SEC;
        manualReplayStartSimSec = simTime - firstStartSec;
        lastDispatchedSlotIndex = -1;
        activeSlotEndSec = -Infinity;
        activeSlotIsLast = false;
        syncedInitialSlot = true;
        messagesFinished = false;
        wakeLoop();
      };

      const launchAtPoint = (clientX: number, clientY: number) => {
        const clampedX = isMobilePortrait
          ? Math.max(width * 0.1, Math.min(width * 0.9, clientX))
          : clientX;
        const clampedY = Math.max(height * 0.08, Math.min(height * 0.62, clientY));
        spawnRocket({
          targetX: clampedX,
          targetY: clampedY,
          scale: isMobilePortrait ? rand(1.06, 1.32) : rand(1.18, 1.48),
        });
        wakeLoop();
      };

      const spawnPhoebeRocket = () => {
        lastPhoebeAt = simTime;
        spawnRocket({
          kind: 'phoebe',
          targetX: isMobilePortrait
            ? rand(width * 0.32, width * 0.68)
            : rand(width * 0.24, width * 0.76),
          targetY: isMobilePortrait
            ? rand(height * 0.18, height * 0.34)
            : rand(height * 0.18, height * 0.36),
          outerRamp: 10,
          innerRamp: 11,
        });
      };

      const launchPhoebeShow = () => {
        spawnPhoebeRocket();
        wakeLoop();
      };

      launchSalvoFnRef.current = launchGrandSalvo;
      launchPhoebeFnRef.current = launchPhoebeShow;
      playMessagesFnRef.current = replayMessages;
      launchAtFnRef.current = launchAtPoint;
      wakeLoopFnRef.current = wakeLoop;

      const handlePointerDown = (event: PointerEvent) => {
        soundEngineRef.current?.unlockFromUserGesture();
        if (!activeRef.current || !clickToLaunchRef.current || event.button > 0) return;
        const target = event.target as HTMLElement | null;
        if (target?.closest(INTERACTIVE_SELECTOR)) return;
        launchAtPoint(event.clientX, event.clientY);
      };
      // iOS Safari 中 pointerdown 不一定被视为有效音频激活手势，需同时在 touchend / pointerup / click 中解锁
      const handleSoftGestureUnlock = () => {
        soundEngineRef.current?.unlockFromUserGesture();
      };
      const handleCommittedGestureUnlock = () => {
        soundEngineRef.current?.unlockFromUserGesture({ recreateIfSuspended: true });
      };
      window.addEventListener('pointerdown', handlePointerDown, true);
      window.addEventListener('touchend', handleSoftGestureUnlock, true);
      window.addEventListener('pointerup', handleSoftGestureUnlock, true);
      window.addEventListener('click', handleCommittedGestureUnlock, true);
      window.addEventListener('keydown', handleCommittedGestureUnlock, true);

      const getTimelineSec = (): number => {
        if (manualReplayStartSimSec !== null) {
          return simTime - manualReplayStartSimSec;
        }
        const synced = getElapsedSecRef.current?.();
        if (typeof synced === 'number' && Number.isFinite(synced)) {
          return Math.max(0, synced);
        }
        return fallbackMessageClock;
      };

      const handleVisibilityChange = () => {
        if (!document.hidden) {
          lastTime = performance.now();
          if (activeRef.current && manualReplayStartSimSec === null) {
            const timelineSec = getTimelineSec();
            if (timelineSec >= activeSlotEndSec) {
              activeMessageRunId++;
              messageSparkReserve = 0;
              centerClearUntil = 0;
              clearAuthorTimer();
              setAuthor(null);
            }
          }
          if (activeRef.current || rockets.length > 0 || sparks.length > 0 || glows.length > 0) {
            wakeLoop();
          }
        }
      };
      document.addEventListener('visibilitychange', handleVisibilityChange);

      const tick = (now: number) => {
        rafId = null;
        inTick = true;

        const rawDt = (now - lastTime) / 1000;
        lastTime = now;
        const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
        const frameScale = dt * 60;
        simTime += dt;

        windX = Math.sin(now * 0.00025) * 11;

        const isActiveNow = activeRef.current;
        if (isActiveNow && !wasActive) {
          wasActive = true;
          centerClearUntil = 0;
          lastPhoebeAt = simTime;
          fallbackMessageClock = 0;
          manualReplayStartSimSec = null;
          lastDispatchedSlotIndex = -1;
          activeSlotEndSec = -Infinity;
          activeSlotIsLast = false;
          syncedInitialSlot = false;
          openingShowLaunched = false;
          activeMessageRunId++;
          const shouldPlayMessages = enableMessagesRef.current;
          messagesFinished = !shouldPlayMessages;
          if (!pausedRef.current) {
            const initialTimelineSec = shouldPlayMessages ? getTimelineSec() : 0;
            if (!shouldPlayMessages || initialTimelineSec <= 2.5) {
              launchOpeningShow();
              openingShowLaunched = true;
              nextAutoLaunchIn = 3.6;
            } else {
              nextAutoLaunchIn = 0.45;
            }
          }
        } else if (!isActiveNow && wasActive) {
          wasActive = false;
          centerClearUntil = 0;
          manualReplayStartSimSec = null;
          syncedInitialSlot = false;
          openingShowLaunched = false;
          activeMessageRunId++;
          messageSparkReserve = 0;
          clearAllTimers();
          rockets.length = 0;
          recycleAllSparks();
          glows.length = 0;
          clearAuthorTimer();
          setAuthor(null);
        }

        if (isActiveNow && !pausedRef.current && !document.hidden) {
          fallbackMessageClock += rawDt;

          const allowMessages = enableMessagesRef.current || manualReplayStartSimSec !== null;
          if (allowMessages && messagesLoadFailed && !messagesFinished) {
            messagesFinished = true;
            onMessagesFinishedRef.current?.(true);
            if (!openingShowLaunched) {
              launchOpeningShow();
              openingShowLaunched = true;
              nextAutoLaunchIn = 3.6;
            }
          } else if (allowMessages && scheduleSlots.length > 0) {
            const timelineSec = getTimelineSec();
            const lastSlot = scheduleSlots[scheduleSlots.length - 1];

            if (!syncedInitialSlot) {
              syncedInitialSlot = true;
              if (timelineSec >= lastSlot.endSec) {
                lastDispatchedSlotIndex = scheduleSlots.length - 1;
                activeSlotEndSec = lastSlot.endSec;
                activeSlotIsLast = true;
                messagesFinished = true;
                onMessagesFinishedRef.current?.(true);
                if (!openingShowLaunched) {
                  launchOpeningShow();
                  openingShowLaunched = true;
                  nextAutoLaunchIn = 3.6;
                }
              } else {
                const currentIdx = scheduleSlots.findIndex((slot) => slot.endSec > timelineSec);
                if (currentIdx !== -1) {
                  const slot = scheduleSlots[currentIdx];
                  if (timelineSec < slot.startSec) {
                    lastDispatchedSlotIndex = currentIdx - 1;
                    if (currentIdx === 0 && !openingShowLaunched) {
                      launchOpeningShow();
                      openingShowLaunched = true;
                      nextAutoLaunchIn = 3.6;
                    }
                  } else {
                    lastDispatchedSlotIndex = currentIdx;
                    activeSlotEndSec = slot.endSec;
                    activeSlotIsLast = slot.isLast;
                    const remainingSec = slot.endSec - timelineSec;
                    if (remainingSec >= MIN_JOIN_MESSAGE_REMAINING_SEC) {
                      launchMessage(slot, timelineSec - slot.startSec);
                    }
                  }
                }
              }
            } else {
              if (activeSlotIsLast && !messagesFinished && timelineSec >= activeSlotEndSec) {
                messagesFinished = true;
                onMessagesFinishedRef.current?.(false);
              }

              while (lastDispatchedSlotIndex + 1 < scheduleSlots.length) {
                const nextSlot = scheduleSlots[lastDispatchedSlotIndex + 1];
                if (timelineSec < nextSlot.startSec) break;

                lastDispatchedSlotIndex = nextSlot.index;
                activeSlotEndSec = nextSlot.endSec;
                activeSlotIsLast = nextSlot.isLast;

                if (timelineSec >= nextSlot.endSec) {
                  if (nextSlot.isLast && !messagesFinished) {
                    messagesFinished = true;
                    onMessagesFinishedRef.current?.(true);
                  }
                  continue;
                }

                const elapsedInSlot = Math.max(0, timelineSec - nextSlot.startSec);
                const remainingSec = nextSlot.endSec - timelineSec;
                if (elapsedInSlot <= 0.5) {
                  launchMessage(nextSlot, 0);
                } else if (remainingSec >= MIN_JOIN_MESSAGE_REMAINING_SEC) {
                  launchMessage(nextSlot, elapsedInSlot);
                }
                break;
              }
            }
          }

          const autoLaunchRate = (messagesFinished ? 0.78 : 1) * (isMobilePortrait ? 1.2 : 1);
          if (simTime >= centerClearUntil && simTime - lastPhoebeAt >= 5) {
            spawnPhoebeRocket();
            nextAutoLaunchIn = Math.max(nextAutoLaunchIn, rand(1.1, 1.6) * autoLaunchRate);
          }

          nextAutoLaunchIn -= dt;
          if (nextAutoLaunchIn <= 0) {
            if (simTime < centerClearUntil) {
              if (isMobilePortrait) {
                const pos = pickPortraitAccentPos();
                spawnRocket({
                  startX: pos.x,
                  targetX: pos.x,
                  targetY: pos.y,
                  kind: Math.random() < 0.35 ? 'silverStrobe' : 'peonyClassic',
                  scale: 0.72,
                  silentLaunch: true,
                });
                nextAutoLaunchIn = rand(1.15, 1.75) * (messagesFinished ? 0.78 : 1);
              } else {
                const sideX =
                  Math.random() < 0.5
                    ? rand(width * 0.06, width * 0.11)
                    : rand(width * 0.89, width * 0.94);
                spawnRocket({
                  startX: sideX,
                  targetX: sideX,
                  targetY: rand(height * 0.18, height * 0.38),
                  kind: 'peonyClassic',
                  scale: 0.92,
                  silentLaunch: true,
                });
                nextAutoLaunchIn = rand(0.65, 1.05) * autoLaunchRate;
              }
            } else {
              const roll = Math.random();
              if (simTime - lastPhoebeAt >= 5 || roll < 0.3) {
                spawnPhoebeRocket();
                nextAutoLaunchIn = rand(1.3, 1.9) * autoLaunchRate;
              } else if (roll < 0.56) {
                const offset = isMobilePortrait ? rand(0.2, 0.3) : rand(0.16, 0.34);
                const ty = isMobilePortrait
                  ? rand(height * 0.14, height * 0.38)
                  : rand(height * 0.14, height * 0.34);
                const pairRoll = Math.random();
                const kind: ShellKind =
                  pairRoll < 0.2
                    ? 'solidHeart'
                    : pairRoll < 0.4
                      ? 'solidStar'
                      : pick([
                          'kamuro',
                          'chrysanthemumPistil',
                          'silverStrobe',
                          'goldenPalm',
                        ] as const);
                const [outerRamp, innerRamp] = pick(SHELL_PAIRS);
                const sc = isMobilePortrait ? rand(1.06, 1.28) : rand(1.18, 1.42);
                spawnRocket({
                  targetX: width * offset,
                  targetY: ty,
                  kind,
                  outerRamp,
                  innerRamp,
                  scale: sc,
                });
                spawnRocket({
                  targetX: width * (1 - offset),
                  targetY: isMobilePortrait ? ty + rand(-height * 0.03, height * 0.03) : ty,
                  kind,
                  outerRamp,
                  innerRamp,
                  scale: sc,
                  silentLaunch: true,
                });
                nextAutoLaunchIn = rand(1.15, 1.75) * autoLaunchRate;
              } else if (roll < 0.7) {
                const burstCount = isMobilePortrait ? 2 : 3;
                for (let i = 0; i < burstCount; i++) {
                  schedule(() => {
                    if (!activeRef.current || pausedRef.current || simTime < centerClearUntil) {
                      return;
                    }
                    spawnRocket({
                      targetX: isMobilePortrait
                        ? rand(width * 0.18, width * 0.82)
                        : rand(width * 0.15, width * 0.85),
                      targetY: isMobilePortrait
                        ? rand(height * 0.12, height * 0.44)
                        : rand(height * 0.13, height * 0.38),
                      scale: isMobilePortrait ? rand(1.04, 1.26) : rand(1.12, 1.38),
                    });
                  }, i * (isMobilePortrait ? 240 : 190));
                }
                nextAutoLaunchIn = rand(1.45, 2.1) * autoLaunchRate;
              } else {
                spawnRocket();
                nextAutoLaunchIn = rand(0.58, 1.15) * autoLaunchRate;
              }
            }
          }
        }

        // 每帧彻底透明清屏：彻底杜绝 8-bit 残影脏印子，同时让爆炸夜空光晕清澈无雾
        ctx.clearRect(0, 0, width, height);

        const hasParticles = rockets.length > 0 || sparks.length > 0 || glows.length > 0;
        if (!hasParticles) {
          inTick = false;
          if (isActiveNow && rafId === null) {
            rafId = window.requestAnimationFrame(tick);
          }
          return;
        }

        if (rafId === null) {
          rafId = window.requestAnimationFrame(tick);
        }

        ctx.globalCompositeOperation = 'lighter';
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        // 1. 洁净震撼的爆炸夜空辉光与瞬时核心闪点（独立绘制，绝不累积脏雾）
        for (let i = glows.length - 1; i >= 0; i--) {
          const g = glows[i];
          g.age += dt;
          if (g.age >= g.life) {
            const lastGlow = glows.pop();
            if (lastGlow && i < glows.length) glows[i] = lastGlow;
            continue;
          }
          const progress = g.age / g.life;
          // 前段快速冲亮后缓慢余辉衰减，模拟火药爆闪照亮硝烟的真实光感
          const alpha =
            g.alpha *
            (g.isCore ? Math.pow(1 - progress, 1.6) : Math.pow(1 - progress, 1.55) * (progress < 0.06 ? progress / 0.06 : 1));
          const radius = g.radius * (g.isCore ? 0.6 + progress * 0.6 : 0.62 + progress * 0.48);
          ctx.globalAlpha = alpha;
          const sprite = g.isCore ? ramps[g.rampIdx].coreFlash : ramps[g.rampIdx].ambientGlow;
          ctx.drawImage(sprite, g.x - radius, g.y - radius, radius * 2, radius * 2);
        }

        // 2. 升空礼花弹（真实多点弯曲尾焰，零印子）
        for (let i = rockets.length - 1; i >= 0; i--) {
          const r = rockets[i];
          r.age += dt;
          const isPatternRocket = r.kind === 'glyph' || r.kind === 'hollowHeart';
          r.vy += r.gravity * dt;

          const wobble = isPatternRocket ? 0 : Math.sin(r.age * 16 + r.wobblePhase) * 18;
          r.x += (r.vx + wobble) * dt;
          r.y += r.vy * dt;

          r.tAcc += dt;
          if (r.tAcc >= 0.016) {
            r.tAcc = 0;
            r.tHead = (r.tHead + 1) % ROCKET_TRAIL_CAP;
            r.tx[r.tHead] = r.x;
            r.ty[r.tHead] = r.y;
            if (r.tLen < ROCKET_TRAIL_CAP) r.tLen++;
          }

          if (!isPatternRocket && Math.random() < 0.35) {
            makeSpark({
              x: r.x + rand(-1.5, 1.5),
              y: r.y + rand(-1, 2),
              vx: rand(-18, 18),
              vy: rand(10, 48),
              depth: 0,
              rampIdx: 0,
              age: 0,
              life: rand(0.16, 0.32),
              glowRadius: 2.2,
              drag: 0.9,
              gravity: 90,
              strobe: false,
              strobePhase: 0,
              shedEmbers: false,
              splitAt: 0,
              subRamp: 0,
              trailInterval: 0.03,
            });
          }

          if (r.tLen >= 2) {
            ctx.globalAlpha = isPatternRocket ? 0.55 : 0.78;
            ctx.strokeStyle =
              r.kind === 'hollowHeart' || r.kind === 'solidHeart'
                ? 'rgba(255, 108, 124, 0.85)'
                : r.kind === 'phoebe'
                  ? 'rgba(214, 174, 255, 0.9)'
                  : 'rgba(255, 218, 146, 0.88)';
            ctx.lineWidth = isMobilePortrait ? 1.35 : 1.65;
            ctx.beginPath();
            ctx.moveTo(r.x, r.y);
            for (let k = 0; k < r.tLen; k++) {
              const idx = (r.tHead - k + ROCKET_TRAIL_CAP) % ROCKET_TRAIL_CAP;
              ctx.lineTo(r.tx[idx], r.ty[idx]);
            }
            ctx.stroke();
          }

          ctx.globalAlpha = 0.92;
          const rocketHeadHalf = isMobilePortrait ? 4.0 : 4.8;
          ctx.drawImage(
            ramps[r.kind === 'hollowHeart' || r.kind === 'solidHeart' ? 7 : r.kind === 'phoebe' ? 10 : 0].sprites[0],
            r.x - rocketHeadHalf,
            r.y - rocketHeadHalf,
            rocketHeadHalf * 2,
            rocketHeadHalf * 2,
          );

          if (r.age >= r.maxAge || (!isPatternRocket && r.vy >= -12)) {
            if (isPatternRocket) {
              r.x = r.targetX;
              r.y = r.targetY;
            }
            const lastRocket = rockets.pop();
            if (lastRocket && i < rockets.length) rockets[i] = lastRocket;
            explodeShell(r);
            r.onBurst?.();
          }
        }

        // 清空合批拖尾缓冲区
        for (let b = 0; b < bucketCount; b++) {
          headBatches[b].length = 0;
          tailBatches[b].length = 0;
        }
        dragFactorCache.clear();

        // 3. 更新火花粒子 + 收集丝滑拖尾折线 + 绘制精细发光火星精灵
        let lastGlobalAlpha = -1;
        for (let i = sparks.length - 1; i >= 0; i--) {
          const s = sparks[i];
          s.age += dt;
          if (s.age >= s.life) {
            releaseSparkAt(i);
            continue;
          }

          if (s.splitAt > 0 && s.age >= s.splitAt) {
            const sx = s.x;
            const sy = s.y;
            const svx = s.vx;
            const svy = s.vy;
            const subRamp = s.subRamp;
            const subScale = s.subScale ?? 1;
            releaseSparkAt(i);

            const subPan = width > 0 ? (sx / width) * 2 - 1 : 0;
            soundEngineRef.current?.playSubBurst(subPan);
            glows.push({
              x: sx,
              y: sy,
              radius: 56 * subScale,
              rampIdx: subRamp,
              alpha: 0.45,
              age: 0,
              life: 0.16,
              isCore: true,
            });
            const subCount = isMobilePortrait ? 18 : 22;
            const subSparkSize = isMobilePortrait ? 0.82 : 1;
            for (let c = 0; c < subCount; c++) {
              const [dx, dy, dz] = fibonacciSphereDir(c, subCount, 0.12);
              const speed = rand(180, 265) * subScale;
              makeSpark({
                x: sx,
                y: sy,
                vx: svx * 0.18 + dx * speed,
                vy: svy * 0.18 + dy * speed,
                depth: dz,
                rampIdx: subRamp,
                age: 0,
                life: rand(0.7, 1.15),
                glowRadius: rand(2.8, 4.1) * subSparkSize,
                drag: 0.905,
                gravity: 88,
                strobe: true,
                strobePhase: rand(0, Math.PI * 2),
                shedEmbers: false,
                splitAt: 0,
                subRamp: 0,
                trailInterval: 0.022,
              });
            }
            continue;
          }

          const progress = s.age / s.life;
          let dragFactor = dragFactorCache.get(s.drag);
          if (dragFactor === undefined) {
            dragFactor = Math.pow(s.drag, frameScale);
            dragFactorCache.set(s.drag, dragFactor);
          }

          if (s.isPattern) {
            const effGravity = progress < 0.74 ? s.gravity : 44;
            const effWind = progress < 0.74 ? windX * 0.12 : windX * 0.65;
            s.vx = s.vx * dragFactor + effWind * dt;
            s.vy = s.vy * dragFactor + effGravity * dt;
          } else {
            s.vx = s.vx * dragFactor + windX * dt;
            s.vy = s.vy * dragFactor + s.gravity * dt;
          }

          s.x += s.vx * dt;
          s.y += s.vy * dt;

          // 固定时间间隔采样历史轨迹点（图案烟花仅起爆初期需要拖尾，定格期跳过数组写入）
          if (!s.isPattern || s.age < 0.42) {
            s.tAcc += dt;
            if (s.tAcc >= s.tInterval) {
              s.tAcc -= s.tInterval;
              if (s.tAcc > s.tInterval) s.tAcc = 0;
              s.tHead = (s.tHead + 1) % TRAIL_CAP;
              s.tx[s.tHead] = s.x;
              s.ty[s.tHead] = s.y;
              if (s.tLen < TRAIL_CAP) s.tLen++;
            }
          }

          if (
            s.shedEmbers &&
            progress > 0.22 &&
            progress < 0.78 &&
            Math.random() < (s.isPattern ? 0.04 : 0.18)
          ) {
            makeSpark({
              x: s.x + rand(-1, 1),
              y: s.y + rand(-1, 1),
              vx: s.vx * 0.15 + rand(-14, 14),
              vy: s.vy * 0.15 + rand(6, 26),
              depth: s.depth,
              rampIdx: s.rampIdx === 7 ? 7 : 0,
              age: 0,
              life: rand(0.24, 0.45),
              glowRadius: rand(1.6, 2.5),
              drag: 0.89,
              gravity: 75,
              strobe: true,
              strobePhase: rand(0, Math.PI * 2),
              shedEmbers: false,
              splitAt: 0,
              subRamp: 0,
              trailInterval: 0.03,
            });
          }

          let alpha = s.isPattern
            ? progress < 0.76
              ? 1 - progress * 0.12
              : Math.pow(Math.max(0, 1 - (progress - 0.76) / 0.24), 1.45) * 0.9
            : progress < 0.65
              ? 1 - progress * 0.22
              : Math.pow(Math.max(0, 1 - (progress - 0.65) / 0.35), 1.45) * 0.88;

          alpha *= 0.78 + (s.depth + 1) * 0.13;

          if (s.strobe && progress > (s.isPattern ? 0.28 : 0.38)) {
            const wave = Math.sin(s.age * 36 + s.strobePhase);
            if (!s.isPattern && wave < -0.15) continue;
            alpha *= s.isPattern
              ? 0.78 + 0.26 * Math.max(0, wave)
              : 0.55 + 0.65 * Math.max(0, wave);
          }

          if (alpha <= 0.03) continue;
          const clampedAlpha = alpha > 1 ? 1 : alpha;

          const stage = s.isPattern
            ? progress < 0.08
              ? 0
              : progress < 0.68
                ? 1
                : progress < 0.88
                  ? 2
                  : 3
            : progress < 0.11
              ? 0
              : progress < 0.54
                ? 1
                : progress < 0.82
                  ? 2
                  : 3;

          // 收集拖尾线段到合批队列（普通烟花绘制流畅弯曲长尾，文字仅起爆飞散初期带微尾）
          if (s.tLen >= 1 && (!s.isPattern || s.age < 0.42)) {
            const bucket = s.rampIdx * 4 + stage;
            const headBuf = headBatches[bucket];
            const tailBuf = tailBatches[bucket];
            const splitPoint = Math.min(s.tLen, 3);

            let prevX = s.x;
            let prevY = s.y;
            for (let k = 0; k < splitPoint; k++) {
              const idx = (s.tHead - k + TRAIL_CAP) % TRAIL_CAP;
              const nx = s.tx[idx];
              const ny = s.ty[idx];
              headBuf.push(prevX, prevY, nx, ny);
              prevX = nx;
              prevY = ny;
            }
            for (let k = splitPoint; k < s.tLen; k++) {
              const idx = (s.tHead - k + TRAIL_CAP) % TRAIL_CAP;
              const nx = s.tx[idx];
              const ny = s.ty[idx];
              tailBuf.push(prevX, prevY, nx, ny);
              prevX = nx;
              prevY = ny;
            }
          }

          // 绘制针尖炽热火星精灵（图案粒子直接使用预烘焙光晕核心单纹理，绘制次数减半）
          const ramp = ramps[s.rampIdx];
          const rDraw =
            s.glowRadius * (stage === 0 ? 1.18 : 1 - progress * (s.isPattern ? 0.14 : 0.3));
          if (Math.abs(clampedAlpha - lastGlobalAlpha) >= 0.025) {
            ctx.globalAlpha = clampedAlpha;
            lastGlobalAlpha = clampedAlpha;
          }
          if (s.isPattern) {
            const drawRadius = rDraw * (s.patternHaloScale ?? 2.35);
            ctx.drawImage(
              ramp.patternSprites[stage],
              s.x - drawRadius,
              s.y - drawRadius,
              drawRadius * 2,
              drawRadius * 2,
            );
          } else {
            ctx.drawImage(ramp.sprites[stage], s.x - rDraw, s.y - rDraw, rDraw * 2, rDraw * 2);
          }
        }

        // 4. 批量一次性绘制所有拖尾光丝（每帧总计最多几十次 stroke，极致丝滑且 100% 无残影）
        ctx.globalAlpha = 1;
        const tailLineWidth = isMobilePortrait ? 0.85 : 1.05;
        const headLineWidth = isMobilePortrait ? 1.25 : 1.55;
        for (let b = 0; b < bucketCount; b++) {
          const ramp = ramps[Math.floor(b / 4)];
          const stage = b % 4;

          const tailBuf = tailBatches[b];
          if (tailBuf.length > 0) {
            ctx.strokeStyle = ramp.tailStrokes[stage];
            ctx.lineWidth = tailLineWidth;
            ctx.beginPath();
            for (let j = 0; j < tailBuf.length; j += 4) {
              ctx.moveTo(tailBuf[j], tailBuf[j + 1]);
              ctx.lineTo(tailBuf[j + 2], tailBuf[j + 3]);
            }
            ctx.stroke();
          }

          const headBuf = headBatches[b];
          if (headBuf.length > 0) {
            ctx.strokeStyle = ramp.headStrokes[stage];
            ctx.lineWidth = headLineWidth;
            ctx.beginPath();
            for (let j = 0; j < headBuf.length; j += 4) {
              ctx.moveTo(headBuf[j], headBuf[j + 1]);
              ctx.lineTo(headBuf[j + 2], headBuf[j + 3]);
            }
            ctx.stroke();
          }
        }
        inTick = false;
      };

      if (activeRef.current) {
        wakeLoop();
      }

      return () => {
        configRequest.abort();
        cancelGlyphPrewarm?.();
        if (rafId !== null) window.cancelAnimationFrame(rafId);
        clearAllTimers();
        window.removeEventListener('resize', resize);
        window.removeEventListener('orientationchange', resize);
        window.visualViewport?.removeEventListener('resize', resize);
        window.removeEventListener('pointerdown', handlePointerDown, true);
        window.removeEventListener('touchend', handleSoftGestureUnlock, true);
        window.removeEventListener('pointerup', handleSoftGestureUnlock, true);
        window.removeEventListener('click', handleCommittedGestureUnlock, true);
        window.removeEventListener('keydown', handleCommittedGestureUnlock, true);
        document.removeEventListener('visibilitychange', handleVisibilityChange);
        launchSalvoFnRef.current = null;
        playMessagesFnRef.current = null;
        launchAtFnRef.current = null;
        wakeLoopFnRef.current = null;
      };
    }, []);

    return (
      <>
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-[5] h-full w-full"
        />
        {active && author && (
          <span
            key={author.id}
            className="ny-firework-author pointer-events-none fixed z-[6] -translate-x-full text-right text-[#c9c9cf]"
            style={{
              left: `min(${author.x}px, 97vw)`,
              top: author.y,
              fontSize: `${author.fontSize}px`,
              animationDuration: `${author.holdSec}s`,
            }}
            onAnimationEnd={() => setAuthor((current) => (current?.id === author.id ? null : current))}
          >
            ——{author.name}
          </span>
        )}
      </>
    );
  },
);

FireworksCanvas.displayName = 'FireworksCanvas';
