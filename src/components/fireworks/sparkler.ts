import type { SpriteRect } from './types';

const TRAIL_CAP = 2048;
const TRAIL_HOLD_SEC = 1.5;
const TRAIL_LIFE_SEC = 3.6;
const TRAIL_BUCKETS = 6;
const MIN_POINT_DIST_SQ = 2.5 * 2.5;

const SPARK_BUCKETS = 3;
const SPARK_STYLES = [
  'rgba(255, 250, 232, 0.95)',
  'rgba(255, 208, 124, 0.82)',
  'rgba(255, 138, 58, 0.58)',
] as const;

type Rgb = readonly [number, number, number];

interface TrailPass {
  width: number;
  compactWidth: number;
  styles: string[];
}

const mixRgba = (from: Rgb, to: Rgb, t: number, alpha: number) => {
  const r = Math.round(from[0] + (to[0] - from[0]) * t);
  const g = Math.round(from[1] + (to[1] - from[1]) * t);
  const b = Math.round(from[2] + (to[2] - from[2]) * t);
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
};

// 光绘轨迹随时间由白金冷却为橙红并淡出，每档颜色预先生成，渲染时仅按档位合批 stroke
const buildPass = (
  width: number,
  compactWidth: number,
  fresh: Rgb,
  aged: Rgb,
  peakAlpha: number,
): TrailPass => ({
  width,
  compactWidth,
  styles: Array.from({ length: TRAIL_BUCKETS }, (_, b) => {
    const t = b / (TRAIL_BUCKETS - 1);
    return mixRgba(fresh, aged, t, peakAlpha * Math.pow(1 - b / TRAIL_BUCKETS, 1.35));
  }),
});

const TRAIL_PASSES: readonly TrailPass[] = [
  buildPass(11, 8, [255, 176, 86], [214, 64, 26], 0.07),
  buildPass(4.6, 3.6, [255, 206, 122], [238, 96, 38], 0.24),
  buildPass(1.7, 1.4, [255, 250, 230], [255, 150, 72], 0.95),
];

export interface SparklerSprites {
  atlas: CanvasImageSource;
  glow: SpriteRect;
  core: SpriteRect;
}

export interface SparklerController {
  begin: (x: number, y: number) => void;
  extend: (x: number, y: number) => void;
  end: () => void;
  clear: () => void;
  hasContent: () => boolean;
  render: (ctx: CanvasRenderingContext2D, dt: number, compact: boolean) => void;
}

export function createSparkler(sprites: SparklerSprites, maxSparks: number): SparklerController {
  const px = new Float32Array(TRAIL_CAP);
  const py = new Float32Array(TRAIL_CAP);
  const pt = new Float32Array(TRAIL_CAP);
  const pBreak = new Uint8Array(TRAIL_CAP);
  let head = -1;
  let count = 0;

  const sx = new Float32Array(maxSparks);
  const sy = new Float32Array(maxSparks);
  const svx = new Float32Array(maxSparks);
  const svy = new Float32Array(maxSparks);
  const sAge = new Float32Array(maxSparks);
  const sLife = new Float32Array(maxSparks);
  const sForked = new Uint8Array(maxSparks);
  let sparkCount = 0;

  // NaN 作为子路径起点标记：NaN, x, y 表示 moveTo，其余成对数据为 lineTo
  const trailBuckets: number[][] = Array.from({ length: TRAIL_BUCKETS }, () => []);
  const sparkBuckets: number[][] = Array.from({ length: SPARK_BUCKETS }, () => []);

  let clock = 0;
  let drawing = false;
  let tipX = 0;
  let tipY = 0;
  let frameTipX = 0;
  let frameTipY = 0;
  let lastX = 0;
  let lastY = 0;
  let emitAcc = 0;

  const pushPoint = (x: number, y: number, isBreak: boolean) => {
    head = (head + 1) % TRAIL_CAP;
    px[head] = x;
    py[head] = y;
    pt[head] = clock;
    pBreak[head] = isBreak ? 1 : 0;
    if (count < TRAIL_CAP) count++;
    lastX = x;
    lastY = y;
  };

  const addSpark = (
    x: number,
    y: number,
    vx: number,
    vy: number,
    life: number,
    forked: boolean,
  ) => {
    if (sparkCount >= maxSparks) return;
    const i = sparkCount++;
    sx[i] = x;
    sy[i] = y;
    svx[i] = vx;
    svy[i] = vy;
    sAge[i] = 0;
    sLife[i] = life;
    sForked[i] = forked ? 1 : 0;
  };

  const removeSpark = (i: number) => {
    const last = --sparkCount;
    if (i === last) return;
    sx[i] = sx[last];
    sy[i] = sy[last];
    svx[i] = svx[last];
    svy[i] = svy[last];
    sAge[i] = sAge[last];
    sLife[i] = sLife[last];
    sForked[i] = sForked[last];
  };

  const begin = (x: number, y: number) => {
    drawing = true;
    tipX = frameTipX = x;
    tipY = frameTipY = y;
    emitAcc = 0;
    pushPoint(x, y, true);
  };

  const extend = (x: number, y: number) => {
    if (!drawing) return;
    tipX = x;
    tipY = y;
    const dx = x - lastX;
    const dy = y - lastY;
    if (dx * dx + dy * dy >= MIN_POINT_DIST_SQ) {
      pushPoint(x, y, false);
    }
  };

  const end = () => {
    if (!drawing) return;
    drawing = false;
    if (tipX !== lastX || tipY !== lastY) {
      pushPoint(tipX, tipY, false);
    }
  };

  const clear = () => {
    drawing = false;
    head = -1;
    count = 0;
    sparkCount = 0;
  };

  const hasContent = () => drawing || count > 0 || sparkCount > 0;

  const strokeBuckets = (ctx: CanvasRenderingContext2D, buf: number[]) => {
    ctx.beginPath();
    let j = 0;
    while (j < buf.length) {
      const v = buf[j];
      if (v !== v) {
        ctx.moveTo(buf[j + 1], buf[j + 2]);
        j += 3;
      } else {
        ctx.lineTo(v, buf[j + 1]);
        j += 2;
      }
    }
    ctx.stroke();
  };

  const renderTrail = (ctx: CanvasRenderingContext2D, compact: boolean) => {
    while (count > 0) {
      const tail = (head - count + 1 + TRAIL_CAP) % TRAIL_CAP;
      if (clock - pt[tail] < TRAIL_LIFE_SEC) break;
      count--;
    }

    for (let b = 0; b < TRAIL_BUCKETS; b++) trailBuckets[b].length = 0;

    const tail = (head - count + 1 + TRAIL_CAP) % TRAIL_CAP;
    const fadeSpan = TRAIL_LIFE_SEC - TRAIL_HOLD_SEC;
    let prevX = 0;
    let prevY = 0;
    let prevBucket = -1;
    let hasPrev = false;
    let segments = 0;

    for (let n = 0; n < count; n++) {
      const i = (tail + n) % TRAIL_CAP;
      const x = px[i];
      const y = py[i];
      if (!hasPrev || pBreak[i]) {
        prevX = x;
        prevY = y;
        prevBucket = -1;
        hasPrev = true;
        continue;
      }
      const age = clock - pt[i];
      const k = age <= TRAIL_HOLD_SEC ? 0 : (age - TRAIL_HOLD_SEC) / fadeSpan;
      const bucket = Math.min(TRAIL_BUCKETS - 1, (k * TRAIL_BUCKETS) | 0);
      const buf = trailBuckets[bucket];
      if (bucket !== prevBucket) buf.push(NaN, prevX, prevY);
      buf.push(x, y);
      prevX = x;
      prevY = y;
      prevBucket = bucket;
      segments++;
    }

    if (drawing && count > 0 && (tipX !== lastX || tipY !== lastY)) {
      trailBuckets[0].push(NaN, lastX, lastY, tipX, tipY);
      segments++;
    }

    if (segments === 0) return;

    for (const pass of TRAIL_PASSES) {
      ctx.lineWidth = compact ? pass.compactWidth : pass.width;
      for (let b = 0; b < TRAIL_BUCKETS; b++) {
        const buf = trailBuckets[b];
        if (buf.length === 0) continue;
        ctx.strokeStyle = pass.styles[b];
        strokeBuckets(ctx, buf);
      }
    }
  };

  const renderSparks = (ctx: CanvasRenderingContext2D, dt: number, compact: boolean) => {
    if (drawing) {
      emitAcc += dt * (compact ? 210 : 320);
      const speedScale = compact ? 0.78 : 1;
      while (emitAcc >= 1) {
        emitAcc -= 1;
        const t = Math.random();
        const angle = Math.random() * Math.PI * 2;
        const speed = (90 + Math.random() * 300) * speedScale;
        addSpark(
          frameTipX + (tipX - frameTipX) * t,
          frameTipY + (tipY - frameTipY) * t,
          Math.cos(angle) * speed,
          Math.sin(angle) * speed,
          0.16 + Math.random() * 0.28,
          false,
        );
      }
    }
    frameTipX = tipX;
    frameTipY = tipY;

    if (sparkCount === 0) return;

    for (let b = 0; b < SPARK_BUCKETS; b++) sparkBuckets[b].length = 0;
    const drag = Math.exp(-3.4 * dt);
    const gravity = 280 * dt;
    const streak = compact ? 0.018 : 0.024;

    for (let i = sparkCount - 1; i >= 0; i--) {
      const age = sAge[i] + dt;
      const life = sLife[i];
      if (age >= life) {
        removeSpark(i);
        continue;
      }
      sAge[i] = age;
      const vx = svx[i] * drag;
      const vy = svy[i] * drag + gravity;
      svx[i] = vx;
      svy[i] = vy;
      const x = sx[i] + vx * dt;
      const y = sy[i] + vy * dt;
      sx[i] = x;
      sy[i] = y;

      const progress = age / life;
      // 仙女棒火花典型的二次分叉：主火花行至半程时裂成两束更短的细丝
      if (!sForked[i] && progress > 0.5) {
        sForked[i] = 1;
        if (Math.random() < 0.38) {
          for (let c = 0; c < 2; c++) {
            const turn = (c === 0 ? 1 : -1) * (0.4 + Math.random() * 0.5);
            const cos = Math.cos(turn);
            const sin = Math.sin(turn);
            addSpark(
              x,
              y,
              (vx * cos - vy * sin) * 0.62,
              (vx * sin + vy * cos) * 0.62,
              0.07 + Math.random() * 0.09,
              true,
            );
          }
        }
      }

      const bucket = progress < 0.35 ? 0 : progress < 0.7 ? 1 : 2;
      sparkBuckets[bucket].push(NaN, x, y, x - vx * streak, y - vy * streak);
    }

    ctx.lineWidth = compact ? 1.15 : 1.4;
    for (let b = 0; b < SPARK_BUCKETS; b++) {
      const buf = sparkBuckets[b];
      if (buf.length === 0) continue;
      ctx.strokeStyle = SPARK_STYLES[b];
      strokeBuckets(ctx, buf);
    }
  };

  const renderTip = (ctx: CanvasRenderingContext2D, compact: boolean) => {
    if (!drawing) return;
    const { atlas, glow, core } = sprites;
    const flicker = 0.82 + Math.random() * 0.36;
    const glowRadius = (compact ? 24 : 32) * flicker;
    ctx.globalAlpha = 0.5;
    ctx.drawImage(
      atlas,
      glow.x,
      glow.y,
      glow.size,
      glow.size,
      tipX - glowRadius,
      tipY - glowRadius,
      glowRadius * 2,
      glowRadius * 2,
    );
    const coreRadius = (compact ? 6 : 7.5) * flicker;
    ctx.globalAlpha = 1;
    ctx.drawImage(
      atlas,
      core.x,
      core.y,
      core.size,
      core.size,
      tipX - coreRadius,
      tipY - coreRadius,
      coreRadius * 2,
      coreRadius * 2,
    );
  };

  const render = (ctx: CanvasRenderingContext2D, dt: number, compact: boolean) => {
    clock += dt;
    if (!hasContent()) return;
    ctx.globalAlpha = 1;
    renderTrail(ctx, compact);
    renderSparks(ctx, dt, compact);
    renderTip(ctx, compact);
    ctx.globalAlpha = 1;
  };

  return { begin, extend, end, clear, hasContent, render };
}
