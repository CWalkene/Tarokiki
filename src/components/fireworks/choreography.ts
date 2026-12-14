import { pick, rand, type ShellKind, type SpawnRocketOptions } from './types';

export interface ChoreographyContext {
  width: number;
  height: number;
  isMobilePortrait: boolean;
  isActive: () => boolean;
  isCenterClear: () => boolean;
  pickPortraitAccentPos: () => { x: number; y: number };
  spawnRocket: (options?: SpawnRocketOptions) => void;
  schedule: (fn: () => void, delayMs: number) => void;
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

export function launchGrandSalvo(ctx: ChoreographyContext): void {
  const {
    width: w,
    height: h,
    isMobilePortrait,
    isActive,
    isCenterClear,
    pickPortraitAccentPos,
    spawnRocket,
    schedule,
  } = ctx;

  if (isMobilePortrait) {
    if (isCenterClear()) {
      for (let idx = 0; idx < 3; idx++) {
        schedule(() => {
          if (!isActive()) return;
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
        if (!isActive()) return;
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
    return;
  }

  const fanXs = isCenterClear() ? [0.1, 0.14, 0.86, 0.9] : [0.16, 0.36, 0.5, 0.64, 0.84];
  fanXs.forEach((px, idx) => {
    schedule(() => {
      if (!isActive()) return;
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
}
