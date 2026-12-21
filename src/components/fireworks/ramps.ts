import type { BakedRamp, BakedRampAtlas, Rgb, SpriteRect, ThermalRamp } from './types';

export const THERMAL_RAMPS: readonly ThermalRamp[] = [
  {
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
    name: 'phoebe-cream-gold',
    stages: [
      [255, 253, 240],
      [255, 232, 156],
      [238, 182, 88],
      [134, 82, 26],
    ],
    flashRgb: [255, 224, 146],
  },
  {
    name: 'paper-plane-cyan',
    stages: [
      [245, 254, 255],
      [102, 212, 255],
      [40, 152, 240],
      [18, 74, 150],
    ],
    flashRgb: [96, 206, 255],
  },
] as const;

const ATLAS_PAD = 2;
const SPARK_SIZE = 32;
const PATTERN_SIZE = 48;
const CORE_FLASH_SIZE = 128;
const AMBIENT_GLOW_SIZE = 256;

const AMBIENT_COLS = 3;
const CORE_COLS = 6;
const PATTERN_COLS = 16;
const SPARK_COLS = 24;

function drawInSlot(
  g: CanvasRenderingContext2D,
  rect: SpriteRect,
  paint: (ctx: CanvasRenderingContext2D, size: number) => void,
): void {
  g.save();
  g.translate(rect.x, rect.y);
  g.beginPath();
  g.rect(0, 0, rect.size, rect.size);
  g.clip();
  paint(g, rect.size);
  g.restore();
}

function paintSparkSprite(
  g: CanvasRenderingContext2D,
  size: number,
  rgb: Rgb,
  intensity: number,
): void {
  const half = size / 2;
  const [r, gr, b] = rgb;
  const grad = g.createRadialGradient(half, half, 0, half, half, half);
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
}

// 预烘焙“外光晕 + 亮核心”单张纹理，将图案烟花每颗粒子的双次 drawImage 合并为单次绘制
function paintPatternSparkSprite(
  g: CanvasRenderingContext2D,
  size: number,
  coreRgb: Rgb,
  haloRgb: Rgb,
  intensity: number,
): void {
  const half = size / 2;
  const [hr, hg, hb] = haloRgb;
  const halo = g.createRadialGradient(half, half, 0, half, half, half);
  halo.addColorStop(
    0,
    `rgba(${Math.min(255, hr + 40)}, ${Math.min(255, hg + 40)}, ${Math.min(255, hb + 40)}, ${0.38 * intensity})`,
  );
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
}

function paintAmbientGlowSprite(g: CanvasRenderingContext2D, size: number, rgb: Rgb): void {
  const half = size / 2;
  const [r, gr, b] = rgb;
  const grad = g.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(
    0,
    `rgba(${Math.min(255, r + 40)}, ${Math.min(255, gr + 40)}, ${Math.min(255, b + 40)}, 1)`,
  );
  grad.addColorStop(0.12, `rgba(${r}, ${gr}, ${b}, 0.72)`);
  grad.addColorStop(0.3, `rgba(${r}, ${gr}, ${b}, 0.36)`);
  grad.addColorStop(0.55, `rgba(${r}, ${gr}, ${b}, 0.13)`);
  grad.addColorStop(0.8, `rgba(${r}, ${gr}, ${b}, 0.035)`);
  grad.addColorStop(1, `rgba(${r}, ${gr}, ${b}, 0)`);

  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
}

function paintCoreFlashSprite(g: CanvasRenderingContext2D, size: number, rgb: Rgb): void {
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
}

// 统一烘焙至单张离屏图集并留出透明间距，减少移动 GPU 纹理切换与 Canvas 显存句柄占用
export function bakeRamps(): BakedRampAtlas {
  const rampCount = THERMAL_RAMPS.length;
  const ambientStep = AMBIENT_GLOW_SIZE + ATLAS_PAD;
  const coreStep = CORE_FLASH_SIZE + ATLAS_PAD;
  const patternStep = PATTERN_SIZE + ATLAS_PAD;
  const sparkStep = SPARK_SIZE + ATLAS_PAD;

  const ambientY = ATLAS_PAD;
  const ambientRows = Math.ceil(rampCount / AMBIENT_COLS);
  const coreY = ambientY + ambientRows * ambientStep;
  const coreRows = Math.ceil(rampCount / CORE_COLS);
  const patternY = coreY + coreRows * coreStep;
  const patternRows = Math.ceil((rampCount * 4) / PATTERN_COLS);
  const sparkY = patternY + patternRows * patternStep;
  const sparkRows = Math.ceil((rampCount * 4) / SPARK_COLS);

  const atlas = document.createElement('canvas');
  atlas.width =
    ATLAS_PAD +
    Math.max(
      Math.min(rampCount, AMBIENT_COLS) * ambientStep,
      Math.min(rampCount, CORE_COLS) * coreStep,
      Math.min(rampCount * 4, PATTERN_COLS) * patternStep,
      Math.min(rampCount * 4, SPARK_COLS) * sparkStep,
    );
  atlas.height = sparkY + sparkRows * sparkStep;
  const g = atlas.getContext('2d');

  const stageIntensities = [1.0, 0.96, 0.86, 0.64] as const;

  const ramps: BakedRamp[] = THERMAL_RAMPS.map((ramp, rampIdx) => {
    const ambientGlow: SpriteRect = {
      x: ATLAS_PAD + (rampIdx % AMBIENT_COLS) * ambientStep,
      y: ambientY + Math.floor(rampIdx / AMBIENT_COLS) * ambientStep,
      size: AMBIENT_GLOW_SIZE,
    };
    const coreFlash: SpriteRect = {
      x: ATLAS_PAD + (rampIdx % CORE_COLS) * coreStep,
      y: coreY + Math.floor(rampIdx / CORE_COLS) * coreStep,
      size: CORE_FLASH_SIZE,
    };

    const sprites: SpriteRect[] = [];
    const patternSprites: SpriteRect[] = [];

    for (let stage = 0; stage < 4; stage++) {
      const slotIdx = rampIdx * 4 + stage;
      const sparkRect: SpriteRect = {
        x: ATLAS_PAD + (slotIdx % SPARK_COLS) * sparkStep,
        y: sparkY + Math.floor(slotIdx / SPARK_COLS) * sparkStep,
        size: SPARK_SIZE,
      };
      const patternRect: SpriteRect = {
        x: ATLAS_PAD + (slotIdx % PATTERN_COLS) * patternStep,
        y: patternY + Math.floor(slotIdx / PATTERN_COLS) * patternStep,
        size: PATTERN_SIZE,
      };
      sprites.push(sparkRect);
      patternSprites.push(patternRect);

      if (g) {
        const intensity = stageIntensities[stage];
        const haloRgb = stage >= 2 ? ramp.stages[1] : ramp.stages[stage];
        drawInSlot(g, sparkRect, (ctx, size) =>
          paintSparkSprite(ctx, size, ramp.stages[stage], intensity),
        );
        drawInSlot(g, patternRect, (ctx, size) =>
          paintPatternSparkSprite(ctx, size, ramp.stages[stage], haloRgb, intensity),
        );
      }
    }

    if (g) {
      drawInSlot(g, ambientGlow, (ctx, size) => paintAmbientGlowSprite(ctx, size, ramp.flashRgb));
      drawInSlot(g, coreFlash, (ctx, size) => paintCoreFlashSprite(ctx, size, ramp.flashRgb));
    }

    return {
      sprites,
      patternSprites,
      headStrokes: ramp.stages.map(([r, gr, b], idx) => {
        const a = idx === 0 ? 0.92 : idx === 1 ? 0.82 : idx === 2 ? 0.64 : 0.36;
        return `rgba(${r}, ${gr}, ${b}, ${a})`;
      }),
      tailStrokes: ramp.stages.map(([r, gr, b], idx) => {
        const a = idx === 0 ? 0.42 : idx === 1 ? 0.36 : idx === 2 ? 0.25 : 0.14;
        return `rgba(${r}, ${gr}, ${b}, ${a})`;
      }),
      ambientGlow,
      coreFlash,
    };
  });

  return { atlas, ramps };
}
