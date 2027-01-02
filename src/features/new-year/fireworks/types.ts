export interface FireworksCanvasHandle {
  launchAt: (clientX: number, clientY: number) => void;
  launchPaperPlane: () => void;
  unlockAudio: (force?: boolean) => void;
}

export interface FireworksCanvasProps {
  active: boolean;
  soundEnabled?: boolean;
  clickToLaunch?: boolean;
  enableMessages?: boolean;
  messageClockRef: { readonly current: HTMLElement | null };
  getElapsedSec?: () => number | null;
  onMessagesFinished?: (alreadyFinished?: boolean) => void;
}

export type ShellKind =
  | 'kamuro'
  | 'chrysanthemumPistil'
  | 'silverStrobe'
  | 'goldenPalm'
  | 'senrinCluster'
  | 'peonyClassic'
  | 'solidHeart'
  | 'solidStar'
  | 'paperPlane'
  | 'glyph'
  | 'hollowHeart'
  | 'phoebe';

export type Rgb = readonly [number, number, number];

// 真实金属盐黑体冷却色温色带：[高温白热, 火焰主色, 冷却过渡, 暗红/余烬熄灭]
export interface ThermalRamp {
  name: string;
  stages: readonly [Rgb, Rgb, Rgb, Rgb];
  flashRgb: Rgb;
}

export interface SpriteRect {
  x: number;
  y: number;
  size: number;
}

export interface BakedRamp {
  sprites: SpriteRect[];
  patternSprites: SpriteRect[];
  headStrokes: string[];
  tailStrokes: string[];
  ambientGlow: SpriteRect;
  coreFlash: SpriteRect;
}

export interface BakedRampAtlas {
  atlas: HTMLCanvasElement;
  ramps: BakedRamp[];
}

export interface GlyphSample {
  advance: number;
  points: { x: number; y: number }[];
}

export interface FireworkMessage {
  text: string;
  author: string;
  heart: boolean;
}

export interface FireworkAuthor {
  id: number;
  name: string;
  x: number;
  y: number;
  holdSec: number;
  fontSize: number;
}

export interface ScheduledMessageSlot {
  index: number;
  message: FireworkMessage;
  isLast: boolean;
  startSec: number;
  endSec: number;
  slotRevealMs: number;
  holdSec: number;
}

export interface MessageGlyphItem {
  char: string;
  advance: number;
  points: { x: number; y: number }[];
  latin: boolean;
  space: boolean;
  lineBreak: boolean;
}

export interface MessageRow {
  units: number;
  glyphs: { glyph: MessageGlyphItem; center: number }[];
}

export interface Rocket {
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
  patternScale?: number;
  silentBurst?: boolean;
  isMotto?: boolean;
  onBurst?: () => void;
}

export interface SpawnRocketOptions {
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
  patternScale?: number;
  silentBurst?: boolean;
  isMotto?: boolean;
  onBurst?: () => void;
}

export interface Spark {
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
  tx: Float32Array;
  ty: Float32Array;
  tLen: number;
  tHead: number;
  tAcc: number;
  tInterval: number;
}

export interface BurstGlow {
  x: number;
  y: number;
  radius: number;
  rampIdx: number;
  alpha: number;
  age: number;
  life: number;
  isCore: boolean;
}

export const MESSAGE_INTERVAL_SEC = 4;
export const MESSAGE_FLIGHT_SEC = 0.62;
export const MESSAGE_LINE_REVEAL_MS = 1800;
export const MESSAGE_HOLD_SEC = 4;
export const MIN_JOIN_MESSAGE_REMAINING_SEC = 1.8;
// 配合背景音乐高潮点（02:30.00）同步齐爆，前 6 秒静默蓄力
export const FINALE_TRIGGER_SEC = 150;
export const FINALE_QUIET_LEAD_SEC = 6;
export const FINALE_FLIGHT_SEC = 0.85;

export const TRAIL_CAP = 8;
export const ROCKET_TRAIL_CAP = 10;

export const INTERACTIVE_SELECTOR =
  'button, a, input, select, textarea, label, [role="button"], [role="tab"], [role="dialog"], [role="region"], [role="menu"], header, nav, [data-radio-dock="true"], [data-phoebe-pet="true"], [data-no-firework="true"]';

export const SHELL_PAIRS: readonly [number, number][] = [
  [0, 2],
  [1, 3],
  [2, 0],
  [5, 0],
  [0, 1],
  [3, 1],
  [6, 5],
  [4, 0],
];

import { pick, rand } from '../../../lib/random';
export { pick, rand };

export function randomSphereDir(): [number, number, number] {
  const u = Math.random() * 2 - 1;
  const phi = Math.random() * Math.PI * 2;
  const s = Math.sqrt(1 - u * u);
  return [s * Math.cos(phi), s * Math.sin(phi), u];
}

export function fibonacciSphereDir(
  index: number,
  total: number,
  jitter = 0.08,
): [number, number, number] {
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

export const pickOrdinaryKind = (): ShellKind => {
  const r = Math.random();
  if (r < 0.26) return 'kamuro';
  if (r < 0.52) return 'chrysanthemumPistil';
  if (r < 0.7) return 'silverStrobe';
  if (r < 0.83) return 'goldenPalm';
  if (r < 0.93) return 'senrinCluster';
  return 'peonyClassic';
};

export const pickKind = (): ShellKind => {
  const r = Math.random();
  if (r < 0.12) return 'solidHeart';
  if (r < 0.24) return 'solidStar';
  if (r < 0.34) return 'paperPlane';
  if (r < 0.52) return 'kamuro';
  if (r < 0.7) return 'chrysanthemumPistil';
  if (r < 0.81) return 'silverStrobe';
  if (r < 0.89) return 'goldenPalm';
  if (r < 0.95) return 'senrinCluster';
  return 'peonyClassic';
};
