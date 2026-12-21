import type React from 'react';
import { PAPER_PLANE_FIREWORK_POINTS } from '../../data/paperPlaneFireworkPattern';
import { PHOEBE_FIREWORK_POINTS } from '../../data/phoebeFireworkPattern';
import type { FireworkSoundEngine } from '../../utils/fireworkAudio';
import { clamp } from '../../utils/random';
import { sampleHollowHeart, sampleSolidHeart, sampleSolidStar } from './typography';
import {
  TRAIL_CAP,
  fibonacciSphereDir,
  rand,
  randomSphereDir,
  type BurstGlow,
  type Rocket,
  type Spark,
} from './types';

export interface ShellSystemViewport {
  width: number;
  height: number;
  isMobilePortrait: boolean;
  maxSparks: number;
}

export interface ShellSystemDeps {
  getViewport: () => ShellSystemViewport;
  getMessageSparkReserve: () => number;
  soundEngineRef: React.MutableRefObject<FireworkSoundEngine | null>;
}

export type SparkParams = Omit<Spark, 'tx' | 'ty' | 'tLen' | 'tHead' | 'tAcc' | 'tInterval'> & {
  trailInterval?: number;
};

export interface ShellSystem {
  readonly sparks: Spark[];
  readonly glows: BurstGlow[];
  readonly hollowHeartPoints: { x: number; y: number }[];
  makeSpark: (params: SparkParams, priority?: boolean) => void;
  releaseSparkAt: (index: number) => void;
  explodeShell: (rocket: Rocket) => void;
  spawnSubBurst: (
    sx: number,
    sy: number,
    svx: number,
    svy: number,
    subRamp: number,
    subScale: number,
  ) => void;
  clear: () => void;
}

export function createShellSystem(deps: ShellSystemDeps): ShellSystem {
  const { getViewport, getMessageSparkReserve, soundEngineRef } = deps;

  const hollowHeartPoints = sampleHollowHeart(108);
  const solidHeartPoints = sampleSolidHeart();
  const solidStarPoints = sampleSolidStar();

  const sparks: Spark[] = [];
  const sparkPool: Spark[] = [];
  const glows: BurstGlow[] = [];
  let evictCursor = 0;

  const releaseSparkAt = (index: number) => {
    const { maxSparks } = getViewport();
    const removed = sparks[index];
    const last = sparks.pop();
    if (last && index < sparks.length) {
      sparks[index] = last;
    }
    if (removed && sparkPool.length < maxSparks + 512) {
      sparkPool.push(removed);
    }
  };

  const clear = () => {
    const cap = getViewport().maxSparks + 512;
    while (sparks.length > 0) {
      const item = sparks.pop()!;
      if (sparkPool.length < cap) {
        sparkPool.push(item);
      }
    }
    glows.length = 0;
  };

  const makeSpark = (params: SparkParams, priority = false) => {
    const { maxSparks } = getViewport();
    if (sparks.length >= maxSparks + getMessageSparkReserve()) {
      if (!priority) return;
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

  const spawnSubBurst = (
    sx: number,
    sy: number,
    svx: number,
    svy: number,
    subRamp: number,
    subScale: number,
  ) => {
    const { width, isMobilePortrait } = getViewport();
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
  };

  const explodeShell = (r: Rocket) => {
    const { width, height, isMobilePortrait, maxSparks } = getViewport();
    const { x, y, kind, outerRamp, innerRamp, scale } = r;
    const load = Math.max(0.45, 1 - sparks.length / (maxSparks * 1.12));
    const pan = width > 0 ? (x / width) * 2 - 1 : 0;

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

    if (kind === 'paperPlane') {
      if (!r.silentBurst) {
        soundEngineRef.current?.playBurst(pan, Math.max(1.05, scale));
      }

      const spanPx = (isMobilePortrait ? 128 : 174) * scale;

      glows.push({
        x,
        y,
        radius: spanPx * 0.72,
        rampIdx: 12,
        alpha: 0.46,
        age: 0,
        life: 0.38,
        isCore: false,
      });
      glows.push({
        x,
        y,
        radius: spanPx * 0.28,
        rampIdx: 1,
        alpha: 0.54,
        age: 0,
        life: 0.19,
        isCore: true,
      });

      const dragPerFrame = 0.888;
      const decayPerSec = -60 * Math.log(dragPerFrame);
      const tilt = rand(-0.14, 0.14);
      const cosT = Math.cos(tilt);
      const sinT = Math.sin(tilt);
      const baseRadius = isMobilePortrait ? 2.05 : 2.45;
      const jitter = Math.max(0.35, spanPx * 0.0022);

      for (const [px, py, ptRamp, sizeScale] of PAPER_PLANE_FIREWORK_POINTS) {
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
            depth: rand(-0.16, 0.2),
            rampIdx: ptRamp,
            age: 0,
            life: 2.55 + rand(-0.22, 0.28),
            glowRadius: rand(ptRadius * 0.9, ptRadius * 1.12),
            drag: dragPerFrame,
            gravity: isMobilePortrait ? 7 : 9.5,
            strobe: Math.random() < 0.26,
            strobePhase: rand(0, Math.PI * 2),
            shedEmbers: false,
            splitAt: 0,
            subRamp: 0,
            isPattern: true,
            patternHaloScale: isMobilePortrait ? 2.4 : 2.32,
            trailInterval: 0.022,
          },
          true,
        );
      }
      return;
    }

    if (kind === 'phoebe') {
      const spanScale = r.patternScale ?? 1;
      if (!r.silentBurst) {
        soundEngineRef.current?.playBurst(pan, spanScale < 1 ? 0.85 + 0.47 * spanScale : 1.32);
      }

      const spanPx =
        (isMobilePortrait
          ? Math.min(width * 0.66, height * 0.34, 240)
          : Math.min(width * 0.34, height * 0.44, 300)) * spanScale;

      glows.push({
        x,
        y,
        radius: spanPx * 0.72,
        rampIdx: 10,
        alpha: spanScale < 1 ? 0.34 : 0.4,
        age: 0,
        life: 0.38,
        isCore: false,
      });
      glows.push({
        x,
        y,
        radius: spanPx * 0.3,
        rampIdx: 11,
        alpha: spanScale < 1 ? 0.42 : 0.5,
        age: 0,
        life: 0.2,
        isCore: true,
      });

      const dragPerFrame = 0.885;
      const decayPerSec = -60 * Math.log(dragPerFrame);
      const tilt = rand(-0.06, 0.06);
      const cosT = Math.cos(tilt);
      const sinT = Math.sin(tilt);
      const radiusFactor = spanScale < 1 ? Math.max(0.62, Math.sqrt(spanScale)) : 1;
      const baseRadius = (isMobilePortrait ? 2.05 : 2.45) * radiusFactor;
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

    if ((kind === 'glyph' || kind === 'hollowHeart') && r.glyphPoints && r.glyphSpanPx) {
      const isHeart = kind === 'hollowHeart';
      const isMotto = Boolean(r.isMotto);
      const spanPx = r.glyphSpanPx;
      const holdLife = r.glyphHoldSec ?? 2.8;
      const rampIdx = isHeart ? 7 : r.outerRamp;

      if (!r.silentBurst) {
        soundEngineRef.current?.playBurst(pan, isHeart ? 1.25 : 0.86);
      }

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
      const mottoBaseRadius = clamp(spanPx * 0.048, 1.8, 2.4);
      const latinBaseRadius = clamp(spanPx * 0.052, 2.05, 2.65);
      const heartBaseRadius = clamp(spanPx * 0.054, 2.25, 3.0);
      const patternHaloScale = isSmallSpan ? 2.75 : 2.6;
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
          subScale: clamp(scale * 0.85, 0.55, 1),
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

  return {
    sparks,
    glows,
    hollowHeartPoints,
    makeSpark,
    releaseSparkAt,
    explodeShell,
    spawnSubBurst,
    clear,
  };
}
