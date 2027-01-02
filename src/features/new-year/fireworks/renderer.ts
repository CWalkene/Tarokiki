import { THERMAL_RAMPS } from './ramps';
import type { ShellSystem } from './shells';
import type { SparklerController } from './sparkler';
import { ROCKET_TRAIL_CAP, TRAIL_CAP, rand, type BakedRamp, type Rocket } from './types';

export interface FireworksRendererDeps {
  rampAtlas: HTMLCanvasElement;
  ramps: BakedRamp[];
  shells: ShellSystem;
  sparkler: SparklerController;
}

export interface RenderFrameParams {
  width: number;
  height: number;
  isMobilePortrait: boolean;
  dt: number;
  frameScale: number;
  windX: number;
  rockets: Rocket[];
}

export interface FireworksRenderer {
  renderFrame: (ctx: CanvasRenderingContext2D, params: RenderFrameParams) => void;
}

export function createFireworksRenderer(deps: FireworksRendererDeps): FireworksRenderer {
  const { rampAtlas, ramps, shells, sparkler } = deps;
  const { sparks, glows, makeSpark, releaseSparkAt, explodeShell, spawnSubBurst } = shells;

  // 按 (rampIdx * 4 + stage) 合批绘制所有拖尾线段，每帧仅 ~25 次 stroke()
  const bucketCount = THERMAL_RAMPS.length * 4;
  const headBatches: number[][] = Array.from({ length: bucketCount }, () => []);
  const tailBatches: number[][] = Array.from({ length: bucketCount }, () => []);
  const dragFactorCache = new Map<number, number>();

  const renderFrame = (ctx: CanvasRenderingContext2D, params: RenderFrameParams) => {
    const { width, height, isMobilePortrait, dt, frameScale, windX, rockets } = params;

    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (let i = glows.length - 1; i >= 0; i--) {
      const g = glows[i];
      g.age += dt;
      if (g.age >= g.life) {
        const lastGlow = glows.pop();
        if (lastGlow && i < glows.length) glows[i] = lastGlow;
        continue;
      }
      const progress = g.age / g.life;
      const alpha =
        g.alpha *
        (g.isCore
          ? Math.pow(1 - progress, 1.6)
          : Math.pow(1 - progress, 1.55) * (progress < 0.06 ? progress / 0.06 : 1));
      const radius = g.radius * (g.isCore ? 0.6 + progress * 0.6 : 0.62 + progress * 0.48);
      ctx.globalAlpha = alpha;
      const sprite = g.isCore ? ramps[g.rampIdx].coreFlash : ramps[g.rampIdx].ambientGlow;
      ctx.drawImage(
        rampAtlas,
        sprite.x,
        sprite.y,
        sprite.size,
        sprite.size,
        g.x - radius,
        g.y - radius,
        radius * 2,
        radius * 2,
      );
    }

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
            : r.kind === 'paperPlane'
              ? 'rgba(132, 218, 255, 0.9)'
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
      const rocketSprite =
        ramps[
          r.kind === 'hollowHeart' || r.kind === 'solidHeart'
            ? 7
            : r.kind === 'paperPlane'
              ? 12
              : r.kind === 'phoebe'
                ? 10
                : 0
        ].sprites[0];
      ctx.drawImage(
        rampAtlas,
        rocketSprite.x,
        rocketSprite.y,
        rocketSprite.size,
        rocketSprite.size,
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

    for (let b = 0; b < bucketCount; b++) {
      headBatches[b].length = 0;
      tailBatches[b].length = 0;
    }
    dragFactorCache.clear();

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
        spawnSubBurst(sx, sy, svx, svy, subRamp, subScale);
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

      if (!s.isPattern && !s.isProtected && s.y > height + 36 && s.vy > 0) {
        releaseSparkAt(i);
        continue;
      }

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
      const cullMargin = Math.max(48, s.glowRadius * 4);
      if (
        s.x < -cullMargin ||
        s.x > width + cullMargin ||
        s.y < -cullMargin ||
        s.y > height + cullMargin
      ) {
        continue;
      }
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

      const ramp = ramps[s.rampIdx];
      const rDraw =
        s.glowRadius * (stage === 0 ? 1.18 : 1 - progress * (s.isPattern ? 0.14 : 0.3));
      if (Math.abs(clampedAlpha - lastGlobalAlpha) >= 0.05) {
        ctx.globalAlpha = clampedAlpha;
        lastGlobalAlpha = clampedAlpha;
      }
      if (s.isPattern) {
        const drawRadius = rDraw * (s.patternHaloScale ?? 2.35);
        const sprite = ramp.patternSprites[stage];
        ctx.drawImage(
          rampAtlas,
          sprite.x,
          sprite.y,
          sprite.size,
          sprite.size,
          s.x - drawRadius,
          s.y - drawRadius,
          drawRadius * 2,
          drawRadius * 2,
        );
      } else {
        const sprite = ramp.sprites[stage];
        ctx.drawImage(
          rampAtlas,
          sprite.x,
          sprite.y,
          sprite.size,
          sprite.size,
          s.x - rDraw,
          s.y - rDraw,
          rDraw * 2,
          rDraw * 2,
        );
      }
    }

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

    sparkler.render(ctx, dt, isMobilePortrait);
  };

  return { renderFrame };
}
