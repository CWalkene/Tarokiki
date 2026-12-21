import type { ShellKind, SpawnRocketOptions } from './types';

export interface ChoreographyContext {
  width: number;
  height: number;
  isMobilePortrait: boolean;
  isActive: () => boolean;
  spawnRocket: (options?: SpawnRocketOptions) => void;
  schedule: (fn: () => void, delayMs: number) => void;
}

export function launchFinaleVolley(ctx: ChoreographyContext, burstAfterSec: number): void {
  const { width: w, height: h, isMobilePortrait, spawnRocket } = ctx;
  // 普通弹 maxAge = flightDuration * 0.96，换算后可令所有礼花在同一帧齐爆
  const flightDurationOverride = burstAfterSec / 0.96;

  if (isMobilePortrait) {
    const shells: readonly {
      sx: number;
      tx: number;
      ty: number;
      kind: ShellKind;
      ramps: [number, number];
      scale: number;
      silentLaunch?: boolean;
    }[] = [
      { sx: 0.5, tx: 0.5, ty: 0.13, kind: 'kamuro', ramps: [0, 2], scale: 1.44 },
      { sx: 0.28, tx: 0.22, ty: 0.2, kind: 'silverStrobe', ramps: [1, 5], scale: 1.12, silentLaunch: true },
      { sx: 0.72, tx: 0.78, ty: 0.2, kind: 'silverStrobe', ramps: [1, 3], scale: 1.12, silentLaunch: true },
      { sx: 0.36, tx: 0.32, ty: 0.28, kind: 'goldenPalm', ramps: [0, 6], scale: 1.18, silentLaunch: true },
      { sx: 0.64, tx: 0.68, ty: 0.28, kind: 'goldenPalm', ramps: [0, 6], scale: 1.18, silentLaunch: true },
      { sx: 0.22, tx: 0.16, ty: 0.39, kind: 'chrysanthemumPistil', ramps: [2, 0], scale: 1.12, silentLaunch: true },
      { sx: 0.78, tx: 0.84, ty: 0.39, kind: 'chrysanthemumPistil', ramps: [1, 3], scale: 1.12, silentLaunch: true },
      { sx: 0.5, tx: 0.5, ty: 0.4, kind: 'senrinCluster', ramps: [0, 2], scale: 1.1, silentLaunch: true },
    ];
    for (const s of shells) {
      spawnRocket({
        startX: w * s.sx,
        targetX: w * s.tx,
        targetY: h * s.ty,
        kind: s.kind,
        outerRamp: s.ramps[0],
        innerRamp: s.ramps[1],
        scale: s.scale,
        flightDurationOverride,
        silentLaunch: s.silentLaunch,
      });
    }
    return;
  }

  const shells: readonly {
    sx: number;
    tx: number;
    ty: number;
    kind: ShellKind;
    ramps: [number, number];
    scale: number;
    silentLaunch?: boolean;
  }[] = [
    // 上层冠弧
    { sx: 0.5, tx: 0.5, ty: 0.15, kind: 'kamuro', ramps: [0, 2], scale: 1.56 },
    { sx: 0.29, tx: 0.24, ty: 0.17, kind: 'silverStrobe', ramps: [1, 5], scale: 1.22, silentLaunch: true },
    { sx: 0.71, tx: 0.76, ty: 0.17, kind: 'silverStrobe', ramps: [1, 3], scale: 1.22, silentLaunch: true },
    { sx: 0.4, tx: 0.37, ty: 0.18, kind: 'goldenPalm', ramps: [0, 6], scale: 1.28, silentLaunch: true },
    { sx: 0.6, tx: 0.63, ty: 0.18, kind: 'goldenPalm', ramps: [0, 6], scale: 1.28, silentLaunch: true },
    // 下层宽幅展开
    { sx: 0.16, tx: 0.12, ty: 0.31, kind: 'chrysanthemumPistil', ramps: [2, 0], scale: 1.28, silentLaunch: true },
    { sx: 0.84, tx: 0.88, ty: 0.31, kind: 'chrysanthemumPistil', ramps: [1, 3], scale: 1.28, silentLaunch: true },
    { sx: 0.33, tx: 0.29, ty: 0.33, kind: 'chrysanthemumPistil', ramps: [5, 0], scale: 1.24, silentLaunch: true },
    { sx: 0.67, tx: 0.71, ty: 0.33, kind: 'chrysanthemumPistil', ramps: [3, 1], scale: 1.24, silentLaunch: true },
    { sx: 0.46, tx: 0.44, ty: 0.35, kind: 'senrinCluster', ramps: [0, 2], scale: 1.22, silentLaunch: true },
    { sx: 0.54, tx: 0.56, ty: 0.35, kind: 'senrinCluster', ramps: [1, 5], scale: 1.22, silentLaunch: true },
  ];
  for (const s of shells) {
    spawnRocket({
      startX: w * s.sx,
      targetX: w * s.tx,
      targetY: h * s.ty,
      kind: s.kind,
      outerRamp: s.ramps[0],
      innerRamp: s.ramps[1],
      scale: s.scale,
      flightDurationOverride,
      silentLaunch: s.silentLaunch,
    });
  }
}

export function launchOpeningShow(ctx: ChoreographyContext): void {
  const { width: w, height: h, isMobilePortrait, isActive, spawnRocket, schedule } = ctx;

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
      if (!isActive()) return;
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
        if (!isActive()) return;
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
      if (!isActive()) return;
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
      if (!isActive()) return;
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
    if (!isActive()) return;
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
      if (!isActive()) return;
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
    if (!isActive()) return;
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
    if (!isActive()) return;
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
}
