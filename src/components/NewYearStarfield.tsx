import React, { useEffect, useRef } from 'react';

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
const FRAME_INTERVAL_MS = 1000 / 90;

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
    const pointer: PointerState = {
      x: -1000,
      y: -1000,
      lastMoveAt: -10000,
    };
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let width = 0;
    let height = 0;
    let dpr = 1;
    let rafId = 0;
    let lastFrameAt = 0;

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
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
      const interactionFade = interactionDisabled
        ? 0
        : Math.max(0, 1 - (now - pointer.lastMoveAt) / 3200);
      const points: { x: number; y: number; radius: number; alpha: number; influence: number }[] = [];
      const buckets: { x: number; y: number; radius: number }[][] = [[], [], [], []];

      for (const star of stars) {
        const baseX = star.x * width;
        const baseY = star.y * height;
        const dx = baseX - pointer.x;
        const dy = baseY - pointer.y;
        const distance = Math.hypot(dx, dy);
        const influence = Math.max(0, 1 - distance / INTERACTION_RADIUS) * interactionFade;
        const wave = reduceMotion ? 0.82 : 0.65 + 0.35 * Math.sin(now * 0.001 * star.speed + star.phase);
        const alpha = Math.min(1, star.alpha * wave + influence * 0.34);
        const pull = influence * 7 * star.depth;
        const x = baseX - (distance > 0 ? (dx / distance) * pull : 0);
        const y = baseY - (distance > 0 ? (dy / distance) * pull : 0);
        const radius = star.radius * (1 + influence * 0.22);
        const bucket = alpha > 0.82 ? 3 : alpha > 0.64 ? 2 : alpha > 0.46 ? 1 : 0;

        buckets[bucket].push({ x, y, radius });
        points.push({ x, y, radius, alpha, influence });
      }

      const bucketColors = [
        'rgba(194, 208, 236, 0.36)',
        'rgba(215, 226, 248, 0.54)',
        'rgba(235, 241, 255, 0.76)',
        'rgba(255, 255, 255, 0.96)',
      ];
      buckets.forEach((bucket, index) => {
        ctx.fillStyle = bucketColors[index];
        ctx.beginPath();
        for (const star of bucket) {
          ctx.moveTo(star.x + star.radius, star.y);
          ctx.arc(star.x, star.y, star.radius, 0, Math.PI * 2);
        }
        ctx.fill();
      });

      for (const point of points) {
        if (point.radius < 1.25 && point.influence < 0.38) continue;
        const glowRadius = point.radius * (point.influence > 0 ? 4.5 : 3.4);
        const glow = ctx.createRadialGradient(point.x, point.y, 0, point.x, point.y, glowRadius);
        glow.addColorStop(0, `rgba(255, 255, 255, ${point.alpha * 0.62})`);
        glow.addColorStop(0.22, `rgba(231, 239, 255, ${point.alpha * 0.18})`);
        glow.addColorStop(1, 'rgba(220, 231, 255, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(point.x, point.y, glowRadius, 0, Math.PI * 2);
        ctx.fill();
      }

      if (interactionFade > 0) {
        ctx.lineWidth = 0.5;
        for (let i = 0; i < points.length; i++) {
          const a = points[i];
          if (a.influence < 0.38) continue;
          let nearestIndex = -1;
          let nearestDistance = 78;
          for (let j = i + 1; j < points.length; j++) {
            const b = points[j];
            if (b.influence < 0.38) continue;
            const distance = Math.hypot(a.x - b.x, a.y - b.y);
            if (distance < nearestDistance) {
              nearestDistance = distance;
              nearestIndex = j;
            }
          }
          if (nearestIndex !== -1) {
            const b = points[nearestIndex];
            ctx.strokeStyle = `rgba(222, 234, 255, ${Math.min(a.influence, b.influence) * 0.1})`;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
      }

    };

    const animate = (now: number) => {
      if (now - lastFrameAt >= FRAME_INTERVAL_MS) {
        render(now);
        lastFrameAt = now;
      }
      if (!reduceMotion) rafId = window.requestAnimationFrame(animate);
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (document.documentElement.classList.contains('ny-sky-interaction-disabled')) return;
      if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') return;
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      pointer.lastMoveAt = performance.now();
      if (reduceMotion) render(pointer.lastMoveAt);
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (document.documentElement.classList.contains('ny-sky-interaction-disabled')) return;
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      pointer.lastMoveAt = performance.now();
      if (reduceMotion) render(pointer.lastMoveAt);
    };

    resize();
    rafId = window.requestAnimationFrame(animate);
    window.addEventListener('resize', resize, { passive: true });
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerdown', handlePointerDown);
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden="true" className="absolute inset-0 pointer-events-none" />;
};
