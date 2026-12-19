import React, { useEffect, useRef } from 'react';
import { useHoliday } from '../utils/holidays';

type SpriteKind = 'mote' | 'puff' | 'oval' | 'crystal' | 'starlet' | 'bokeh';

interface Flake {
  x: number;
  y: number;
  size: number;
  vy: number;
  vxBias: number;
  depth: number;
  phase: number;
  swayAmp: number;
  swaySpeed: number;
  angle: number;
  spin: number;
  alpha: number;
  twinklePhase: number;
  twinkleSpeed: number;
  kind: SpriteKind;
  pushX: number;
  pushY: number;
}

type SpriteBank = Record<SpriteKind, HTMLCanvasElement>;

function isDarkThemeActive(): boolean {
  const cl = document.documentElement.classList;
  return (
    cl.contains('theme-concert') ||
    cl.contains('theme-tools') ||
    cl.contains('theme-ambient')
  );
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function buildCrystal(size: number, dark: boolean, branched: boolean): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(size);
  const cx = size / 2;
  const cy = size / 2;
  const arm = size * 0.37;

  // 底层柔雾光晕：亮色下以极淡冷蓝紫反差衬托冰晶，避免雪花隐入暖奶油底色
  const halo = ctx.createRadialGradient(cx, cy, 0, cx, cy, size * 0.48);
  if (dark) {
    halo.addColorStop(0, 'rgba(255, 255, 255, 0.45)');
    halo.addColorStop(0.55, 'rgba(195, 224, 255, 0.16)');
    halo.addColorStop(1, 'rgba(195, 224, 255, 0)');
  } else {
    halo.addColorStop(0, 'rgba(128, 152, 198, 0.34)');
    halo.addColorStop(0.55, 'rgba(148, 172, 212, 0.14)');
    halo.addColorStop(1, 'rgba(148, 172, 212, 0)');
  }
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, size, size);

  const drawHex = (stroke: string, width: number) => {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 0; i < 6; i++) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate((Math.PI / 3) * i);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -arm);
      if (branched) {
        const b1 = arm * 0.48;
        const b2 = arm * 0.74;
        ctx.moveTo(0, -b1);
        ctx.lineTo(-arm * 0.22, -b1 - arm * 0.2);
        ctx.moveTo(0, -b1);
        ctx.lineTo(arm * 0.22, -b1 - arm * 0.2);
        ctx.moveTo(0, -b2);
        ctx.lineTo(-arm * 0.14, -b2 - arm * 0.13);
        ctx.moveTo(0, -b2);
        ctx.lineTo(arm * 0.14, -b2 - arm * 0.13);
      } else {
        const b = arm * 0.62;
        ctx.moveTo(0, -b);
        ctx.lineTo(-arm * 0.18, -b - arm * 0.16);
        ctx.moveTo(0, -b);
        ctx.lineTo(arm * 0.18, -b - arm * 0.16);
      }
      ctx.stroke();
      ctx.restore();
    }
  };

  if (dark) {
    drawHex('rgba(196, 224, 255, 0.52)', size * 0.068);
    drawHex('rgba(255, 255, 255, 0.98)', size * 0.036);
  } else {
    drawHex('rgba(116, 144, 194, 0.62)', size * 0.072);
    drawHex('rgba(255, 255, 255, 0.98)', size * 0.038);
  }

  const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, size * 0.13);
  core.addColorStop(0, 'rgba(255, 255, 255, 1)');
  core.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.13, 0, Math.PI * 2);
  ctx.fill();

  return c;
}

function buildPuff(size: number, dark: boolean, bokeh: boolean): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(size);
  const cx = size / 2;
  const cy = size / 2;
  const r = size * 0.46;

  // 先绘冷调漫反射底晕，再叠高光白芯，营造立体绒雪而非平面圆圈
  const base = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
  if (dark) {
    if (bokeh) {
      base.addColorStop(0, 'rgba(255, 255, 255, 0.42)');
      base.addColorStop(0.45, 'rgba(224, 238, 255, 0.24)');
      base.addColorStop(0.78, 'rgba(196, 222, 255, 0.08)');
      base.addColorStop(1, 'rgba(196, 222, 255, 0)');
    } else {
      base.addColorStop(0, 'rgba(255, 255, 255, 1)');
      base.addColorStop(0.32, 'rgba(246, 250, 255, 0.88)');
      base.addColorStop(0.68, 'rgba(206, 226, 255, 0.22)');
      base.addColorStop(1, 'rgba(206, 226, 255, 0)');
    }
  } else if (bokeh) {
    base.addColorStop(0, 'rgba(255, 255, 255, 0.7)');
    base.addColorStop(0.42, 'rgba(220, 232, 250, 0.46)');
    base.addColorStop(0.72, 'rgba(148, 170, 208, 0.2)');
    base.addColorStop(1, 'rgba(148, 170, 208, 0)');
  } else {
    base.addColorStop(0, 'rgba(255, 255, 255, 0)');
    base.addColorStop(0.28, 'rgba(142, 162, 200, 0.26)');
    base.addColorStop(0.56, 'rgba(128, 148, 188, 0.34)');
    base.addColorStop(0.8, 'rgba(148, 168, 206, 0.12)');
    base.addColorStop(1, 'rgba(148, 168, 206, 0)');
  }
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);

  if (!dark && !bokeh) {
    const core = ctx.createRadialGradient(
      cx - size * 0.03,
      cy - size * 0.03,
      0,
      cx,
      cy,
      r * 0.62,
    );
    core.addColorStop(0, 'rgba(255, 255, 255, 1)');
    core.addColorStop(0.58, 'rgba(248, 251, 255, 0.94)');
    core.addColorStop(0.86, 'rgba(218, 230, 248, 0.56)');
    core.addColorStop(1, 'rgba(218, 230, 248, 0)');
    ctx.fillStyle = core;
    ctx.fillRect(0, 0, size, size);
  }

  return c;
}

function buildOval(size: number, dark: boolean): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(size);
  ctx.save();
  ctx.translate(size / 2, size / 2);
  ctx.scale(1, 0.68);
  const puff = buildPuff(size, dark, false);
  ctx.drawImage(puff, -size / 2, -size / 2);
  ctx.restore();
  return c;
}

function buildMote(size: number, dark: boolean): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(size);
  const cx = size / 2;
  const cy = size / 2;
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, size * 0.45);
  if (dark) {
    g.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
    g.addColorStop(0.55, 'rgba(216, 232, 255, 0.42)');
    g.addColorStop(1, 'rgba(216, 232, 255, 0)');
  } else {
    g.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
    g.addColorStop(0.42, 'rgba(182, 200, 228, 0.72)');
    g.addColorStop(0.72, 'rgba(138, 160, 200, 0.32)');
    g.addColorStop(1, 'rgba(138, 160, 200, 0)');
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return c;
}

function createSpriteBank(dark: boolean): SpriteBank {
  return {
    mote: buildMote(24, dark),
    puff: buildPuff(44, dark, false),
    oval: buildOval(44, dark),
    crystal: buildCrystal(64, dark, true),
    starlet: buildCrystal(48, dark, false),
    bokeh: buildPuff(64, dark, true),
  };
}

function createFlake(w: number, h: number, randomY: boolean): Flake {
  const roll = Math.random();
  let kind: SpriteKind;
  let depth: number;
  let size: number;
  let vy: number;
  let alpha: number;
  let swayAmp: number;
  let spin: number;

  if (roll < 0.38) {
    // 远景微雪点
    kind = 'mote';
    depth = 0.25 + Math.random() * 0.28;
    size = 5 + Math.random() * 5.5;
    vy = 18 + Math.random() * 18;
    alpha = 0.55 + Math.random() * 0.35;
    swayAmp = 6 + Math.random() * 10;
    spin = 0;
  } else if (roll < 0.68) {
    // 中景柔绒雪团
    kind = 'puff';
    depth = 0.5 + Math.random() * 0.28;
    size = 9.5 + Math.random() * 8.5;
    vy = 30 + Math.random() * 24;
    alpha = 0.72 + Math.random() * 0.26;
    swayAmp = 12 + Math.random() * 16;
    spin = 0;
  } else if (roll < 0.8) {
    // 扁平雪絮
    kind = 'oval';
    depth = 0.55 + Math.random() * 0.28;
    size = 10 + Math.random() * 9;
    vy = 28 + Math.random() * 22;
    alpha = 0.7 + Math.random() * 0.25;
    swayAmp = 16 + Math.random() * 20;
    spin = (Math.random() - 0.5) * 1.1;
  } else if (roll < 0.91) {
    // 近景羽枝六角冰晶
    kind = 'crystal';
    depth = 0.78 + Math.random() * 0.24;
    size = 15 + Math.random() * 11;
    vy = 42 + Math.random() * 28;
    alpha = 0.78 + Math.random() * 0.22;
    swayAmp = 14 + Math.random() * 20;
    spin = (Math.random() < 0.5 ? -1 : 1) * (0.28 + Math.random() * 0.5);
  } else if (roll < 0.965) {
    // 六瓣小雪星
    kind = 'starlet';
    depth = 0.68 + Math.random() * 0.26;
    size = 12 + Math.random() * 8;
    vy = 36 + Math.random() * 24;
    alpha = 0.74 + Math.random() * 0.24;
    swayAmp = 12 + Math.random() * 18;
    spin = (Math.random() < 0.5 ? -1 : 1) * (0.35 + Math.random() * 0.6);
  } else {
    // 虚化前景大雪斑
    kind = 'bokeh';
    depth = 1.05 + Math.random() * 0.22;
    size = 24 + Math.random() * 16;
    vy = 58 + Math.random() * 34;
    alpha = 0.5 + Math.random() * 0.28;
    swayAmp = 18 + Math.random() * 24;
    spin = 0;
  }

  return {
    x: Math.random() * (w + 80) - 40,
    y: randomY ? Math.random() * h : -size - Math.random() * 40,
    size,
    vy,
    vxBias: (Math.random() - 0.5) * 10,
    depth,
    phase: Math.random() * Math.PI * 2,
    swayAmp,
    swaySpeed: 0.45 + Math.random() * 0.55,
    angle: Math.random() * Math.PI * 2,
    spin,
    alpha,
    twinklePhase: Math.random() * Math.PI * 2,
    twinkleSpeed: 1.2 + Math.random() * 2.1,
    kind,
    pushX: 0,
    pushY: 0,
  };
}

function getTargetCount(w: number, h: number): number {
  const isMobile = w < 640;
  const density = isMobile ? 1 / 5200 : 1 / 9200;
  const max = isMobile ? 76 : 138;
  const min = isMobile ? 36 : 58;
  return Math.max(min, Math.min(max, Math.round(w * h * density)));
}

/** 圣诞期间的全页面飘雪；随主题自动切换光学质感，活动结束后自动卸载。 */
export const SnowEffect: React.FC = () => {
  const active = useHoliday('christmas');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!active || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const lightBank = createSpriteBank(false);
    const darkBank = createSpriteBank(true);
    let currentBank = isDarkThemeActive() ? darkBank : lightBank;

    let w = 0;
    let h = 0;
    let flakes: Flake[] = [];
    let raf = 0;
    let last = 0;
    let elapsed = 0;
    const pointer = { x: -9999, y: -9999, active: false };

    const drawStaticOrFrame = (dt: number) => {
      elapsed += dt;
      // 缓慢起伏的自然微风，带动各层雪片呈现顺风斜落感
      const gust = Math.sin(elapsed * 0.17) * 16 + Math.sin(elapsed * 0.43 + 1.2) * 8;

      ctx.clearRect(0, 0, w, h);

      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];

        if (dt > 0) {
          f.y += f.vy * dt;
          f.x += (f.vxBias + gust * (0.45 + f.depth * 0.55)) * dt;
          f.phase += f.swaySpeed * dt;
          f.angle += f.spin * dt;
          f.twinklePhase += f.twinkleSpeed * dt;

          if (pointer.active) {
            const dx = f.x + Math.sin(f.phase) * f.swayAmp + f.pushX - pointer.x;
            const dy = f.y + f.pushY - pointer.y;
            const distSq = dx * dx + dy * dy;
            if (distSq < 9000 && distSq > 4) {
              const dist = Math.sqrt(distSq);
              const force = (1 - dist / 95) * 42 * f.depth * dt;
              f.pushX += (dx / dist) * force;
              f.pushY += (dy / dist) * force;
            }
          }
          const damp = Math.exp(-3.2 * dt);
          f.pushX *= damp;
          f.pushY *= damp;

          if (f.y > h + f.size + 12) {
            flakes[i] = createFlake(w, h, false);
            continue;
          }
          if (f.x < -60) f.x = w + 48;
          else if (f.x > w + 60) f.x = -48;
        }

        const drawX = f.x + Math.sin(f.phase) * f.swayAmp + f.pushX;
        const drawY = f.y + f.pushY;
        const twinkle =
          f.kind === 'crystal' || f.kind === 'starlet'
            ? 0.8 + 0.2 * Math.sin(f.twinklePhase)
            : 1;
        const sprite = currentBank[f.kind];
        const half = f.size / 2;

        ctx.globalAlpha = Math.max(0.08, Math.min(1, f.alpha * twinkle));
        if (f.spin !== 0) {
          ctx.save();
          ctx.translate(drawX, drawY);
          ctx.rotate(f.angle);
          ctx.drawImage(sprite, -half, -half, f.size, f.size);
          ctx.restore();
        } else {
          ctx.drawImage(sprite, drawX - half, drawY - half, f.size, f.size);
        }
      }
      ctx.globalAlpha = 1;
    };

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const target = getTargetCount(w, h);
      if (flakes.length > target) flakes.length = target;
      while (flakes.length < target) flakes.push(createFlake(w, h, true));
      if (reducedMotion) drawStaticOrFrame(0);
    };

    const themeObserver = new MutationObserver(() => {
      currentBank = isDarkThemeActive() ? darkBank : lightBank;
      if (reducedMotion) drawStaticOrFrame(0);
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });

    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.active = true;
    };

    const handlePointerLeave = () => {
      pointer.active = false;
    };

    resize();
    window.addEventListener('resize', resize);

    if (!reducedMotion) {
      window.addEventListener('pointermove', handlePointerMove, { passive: true });
      document.addEventListener('pointerleave', handlePointerLeave);
      const loop = (now: number) => {
        raf = window.requestAnimationFrame(loop);
        if (document.hidden) {
          last = 0;
          return;
        }
        const dt = last ? Math.min((now - last) / 1000, 0.05) : 0.016;
        last = now;
        drawStaticOrFrame(dt);
      };
      raf = window.requestAnimationFrame(loop);
    }

    return () => {
      themeObserver.disconnect();
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('pointerleave', handlePointerLeave);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [active]);

  if (!active) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[48] h-full w-full"
    />
  );
};
