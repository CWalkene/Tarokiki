import type { BakedRamp, Rgb, ThermalRamp } from './types';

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
] as const;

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
  return c;
}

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
  return c;
}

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

export function bakeRamps(): BakedRamp[] {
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
