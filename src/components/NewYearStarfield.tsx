import React, { useEffect, useRef } from 'react';
import { getViewportSize } from '../utils/viewport';

interface Star {
  x: number;
  y: number;
  radius: number;
  alpha: number;
  phase: number;
  speed: number;
  depth: number;
}

interface PointerState {
  x: number;
  y: number;
  lastMoveAt: number;
}

const STAR_COUNT = 760;
const INTERACTION_RADIUS = 150;
const INTERACTION_RADIUS_SQ = INTERACTION_RADIUS * INTERACTION_RADIUS;
const LINK_DISTANCE_SQ = 78 * 78;
const FRAME_INTERVAL_MS = 1000 / 90;
const FIREWORKS_BG_FRAME_INTERVAL_MS = 1000 / 24;
const BUCKET_COLORS = [
  'rgba(194, 208, 236, 0.36)',
  'rgba(215, 226, 248, 0.54)',
  'rgba(235, 241, 255, 0.76)',
  'rgba(255, 255, 255, 0.96)',
] as const;

function createStarGlowSprite(): HTMLCanvasElement {
  const size = 64;
  const sprite = document.createElement('canvas');
  sprite.width = size;
  sprite.height = size;
  const g = sprite.getContext('2d');
  if (!g) return sprite;

  const half = size / 2;
  const grad = g.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.62)');
  grad.addColorStop(0.22, 'rgba(231, 239, 255, 0.18)');
  grad.addColorStop(1, 'rgba(220, 231, 255, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return sprite;
}

function createStars(): Star[] {
  let seed = 20270101;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  return Array.from({ length: STAR_COUNT }, (_, index) => {
    const inGalaxyBand = index < STAR_COUNT * 0.42;
    const x = random();
    const bandCenter = 0.76 - x * 0.48;
    const y = inGalaxyBand
      ? Math.max(0, Math.min(1, bandCenter + (random() - 0.5) * 0.34))
      : random();
    const sizeRoll = random();

    return {
      x,
      y,
      radius:
        sizeRoll > 0.96
          ? 1.45 + random() * 0.7
          : sizeRoll > 0.76
            ? 0.8 + random() * 0.45
            : 0.35 + random() * 0.45,
      alpha: 0.36 + random() * 0.56,
      phase: random() * Math.PI * 2,
      speed: 0.45 + random() * 1.6,
      depth: 0.25 + random() * 0.75,
    };
  });
}

export const NewYearStarfield: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const stars = createStars();
    const glowSprite = createStarGlowSprite();
    const pointer: PointerState = {
      x: -1000,
      y: -1000,
      lastMoveAt: -10000,
    };
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const px = new Float32Array(STAR_COUNT);
    const py = new Float32Array(STAR_COUNT);
    const pr = new Float32Array(STAR_COUNT);
    const pAlpha = new Float32Array(STAR_COUNT);
    const pInf = new Float32Array(STAR_COUNT);
    const buckets = [
      new Int32Array(STAR_COUNT),
      new Int32Array(STAR_COUNT),
      new Int32Array(STAR_COUNT),
      new Int32Array(STAR_COUNT),
    ];
    const bucketCounts = new Int32Array(4);
    const glowIndices = new Int32Array(STAR_COUNT);
    const activeIndices = new Int32Array(STAR_COUNT);
    let width = 0;
    let height = 0;
    let dpr = 1;
    let rafId = 0;
    let lastFrameAt = 0;

    const resize = () => {
      const vp = getViewportSize();
      width = vp.vw;
      height = vp.vh;
      dpr = Math.min(window.devicePixelRatio || 1, 1.25);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const render = (now: number) => {
      ctx.clearRect(0, 0, width, height);

      const interactionDisabled = document.documentElement.classList.contains(
        'ny-sky-interaction-disabled',
      );
      const elapsedSinceMove = Math.max(0, performance.now() - pointer.lastMoveAt);
      const interactionFade = interactionDisabled
        ? 0
        : Math.max(0, 1 - elapsedSinceMove / 3200);
      const hasInteraction = interactionFade > 0;
      const timeSec = now * 0.001;

      bucketCounts.fill(0);
      let glowCount = 0;
      let activeCount = 0;

      for (let i = 0; i < STAR_COUNT; i++) {
        const star = stars[i];
        const baseX = star.x * width;
        const baseY = star.y * height;

        let influence = 0;
        let x = baseX;
        let y = baseY;

        if (hasInteraction) {
          const dx = baseX - pointer.x;
          const dy = baseY - pointer.y;
          const distSq = dx * dx + dy * dy;
          if (distSq < INTERACTION_RADIUS_SQ) {
            const distance = Math.sqrt(distSq);
            influence = (1 - distance / INTERACTION_RADIUS) * interactionFade;
            if (distance > 0) {
              const pull = (influence * 7 * star.depth) / distance;
              x = baseX - dx * pull;
              y = baseY - dy * pull;
            }
          }
        }

        const wave = reduceMotion ? 0.82 : 0.65 + 0.35 * Math.sin(timeSec * star.speed + star.phase);
        const rawAlpha = star.alpha * wave + influence * 0.34;
        const alpha = rawAlpha > 1 ? 1 : rawAlpha;
        const radius = star.radius * (1 + influence * 0.22);

        px[i] = x;
        py[i] = y;
        pr[i] = radius;
        pAlpha[i] = alpha;
        pInf[i] = influence;

        const bucket = alpha > 0.82 ? 3 : alpha > 0.64 ? 2 : alpha > 0.46 ? 1 : 0;
        buckets[bucket][bucketCounts[bucket]++] = i;

        if (radius >= 1.25 || influence >= 0.38) {
          glowIndices[glowCount++] = i;
        }
        if (influence >= 0.38) {
          activeIndices[activeCount++] = i;
        }
      }

      for (let b = 0; b < 4; b++) {
        const count = bucketCounts[b];
        if (count === 0) continue;
        const indices = buckets[b];
        ctx.fillStyle = BUCKET_COLORS[b];
        ctx.beginPath();
        for (let k = 0; k < count; k++) {
          const idx = indices[k];
          const sx = px[idx];
          const sy = py[idx];
          const sr = pr[idx];
          ctx.moveTo(sx + sr, sy);
          ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        }
        ctx.fill();
      }

      for (let k = 0; k < glowCount; k++) {
        const idx = glowIndices[k];
        const glowRadius = pr[idx] * (pInf[idx] > 0 ? 4.5 : 3.4);
        ctx.globalAlpha = pAlpha[idx];
        ctx.drawImage(
          glowSprite,
          px[idx] - glowRadius,
          py[idx] - glowRadius,
          glowRadius * 2,
          glowRadius * 2,
        );
      }
      ctx.globalAlpha = 1;

      if (activeCount > 1) {
        ctx.lineWidth = 0.5;
        for (let i = 0; i < activeCount; i++) {
          const aIdx = activeIndices[i];
          const ax = px[aIdx];
          const ay = py[aIdx];
          let nearestIdx = -1;
          let nearestDistSq = LINK_DISTANCE_SQ;
          for (let j = i + 1; j < activeCount; j++) {
            const bIdx = activeIndices[j];
            const dx = ax - px[bIdx];
            const dy = ay - py[bIdx];
            const distSq = dx * dx + dy * dy;
            if (distSq < nearestDistSq) {
              nearestDistSq = distSq;
              nearestIdx = bIdx;
            }
          }
          if (nearestIdx !== -1) {
            const infA = pInf[aIdx];
            const infB = pInf[nearestIdx];
            ctx.strokeStyle = `rgba(222, 234, 255, ${(infA < infB ? infA : infB) * 0.1})`;
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            ctx.lineTo(px[nearestIdx], py[nearestIdx]);
            ctx.stroke();
          }
        }
      }
    };

    const animate = (now: number) => {
      if (document.hidden) {
        rafId = 0;
        return;
      }
      const skyDisabled = document.documentElement.classList.contains('ny-sky-interaction-disabled');
      const interval = skyDisabled ? FIREWORKS_BG_FRAME_INTERVAL_MS : FRAME_INTERVAL_MS;
      if (now - lastFrameAt >= interval) {
        render(now);
        lastFrameAt = now;
      }
      if (!reduceMotion) rafId = window.requestAnimationFrame(animate);
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
        return;
      }
      lastFrameAt = 0;
      if (reduceMotion) {
        render(performance.now());
      } else if (!rafId) {
        rafId = window.requestAnimationFrame(animate);
      }
    };

    const updatePointer = (clientX: number, clientY: number) => {
      if (document.documentElement.classList.contains('ny-sky-interaction-disabled')) return;
      const now = performance.now();
      if (
        Math.abs(pointer.x - clientX) < 0.5 &&
        Math.abs(pointer.y - clientY) < 0.5 &&
        now - pointer.lastMoveAt < 12
      ) {
        return;
      }
      pointer.x = clientX;
      pointer.y = clientY;
      pointer.lastMoveAt = now;
      if (reduceMotion) render(now);
    };

    const handlePointerMove = (event: PointerEvent) => {
      updatePointer(event.clientX, event.clientY);
    };

    const handlePointerDown = (event: PointerEvent) => {
      updatePointer(event.clientX, event.clientY);
    };

    const handleTouchMove = (event: TouchEvent) => {
      const touch = event.touches[0] ?? event.changedTouches[0];
      if (!touch) return;
      updatePointer(touch.clientX, touch.clientY);
    };

    const handleTouchStart = (event: TouchEvent) => {
      const touch = event.touches[0] ?? event.changedTouches[0];
      if (!touch) return;
      updatePointer(touch.clientX, touch.clientY);
    };

    resize();
    if (!document.hidden) {
      rafId = window.requestAnimationFrame(animate);
    }
    window.addEventListener('resize', resize, { passive: true });
    window.addEventListener('orientationchange', resize, { passive: true });
    window.visualViewport?.addEventListener('resize', resize);
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });
    window.addEventListener('touchmove', handleTouchMove, { passive: true });
    window.addEventListener('touchstart', handleTouchStart, { passive: true });
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('orientationchange', resize);
      window.visualViewport?.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchstart', handleTouchStart);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      glowSprite.width = 0;
      glowSprite.height = 0;
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden="true" className="absolute inset-0 pointer-events-none" />;
};
