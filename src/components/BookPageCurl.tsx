import React, { useEffect, useId, useImperativeHandle, useRef } from 'react';

export interface BookPageCurlHandle {
  startHold: () => void;
  getProgress: () => number;
  setDragProgress: (progress: number) => void;
  cancelHold: () => void;
  sweep: (options: {
    fromCurrent?: boolean;
    onCovered?: () => void;
    onDone?: () => void;
  }) => void;
  reset: () => void;
}

type Point = [number, number];

const HOLD_DURATION_MS = 300;
const RELEASE_DURATION_MS = 220;
const SWEEP_FROM_HOLD_MS = 350;
const SWEEP_FROM_FLAT_MS = 440;
const LEFT_RADIUS = 3.2;
const RIGHT_RADIUS = 14;
const ARC_STEPS = 5;

function buildRoundedPagePoly(w: number, h: number): Point[] {
  const rl = Math.min(LEFT_RADIUS, w * 0.1, h * 0.1);
  const rr = Math.min(RIGHT_RADIUS, w * 0.18, h * 0.18);
  const pts: Point[] = [
    [rl, 0],
    [w - rr, 0],
  ];

  for (let i = 1; i <= ARC_STEPS; i += 1) {
    const a = -Math.PI / 2 + (Math.PI / 2) * (i / ARC_STEPS);
    pts.push([w - rr + Math.cos(a) * rr, rr + Math.sin(a) * rr]);
  }
  for (let i = 0; i <= ARC_STEPS; i += 1) {
    const a = (Math.PI / 2) * (i / ARC_STEPS);
    pts.push([w - rr + Math.cos(a) * rr, h - rr + Math.sin(a) * rr]);
  }
  pts.push([rl, h]);
  pts.push([0, h - rl]);
  pts.push([0, rl]);
  return pts;
}

function buildRoundedPagePath(w: number, h: number): string {
  const rl = Math.min(LEFT_RADIUS, w * 0.1, h * 0.1);
  const rr = Math.min(RIGHT_RADIUS, w * 0.18, h * 0.18);
  return [
    `M ${rl} 0`,
    `L ${w - rr} 0`,
    `Q ${w} 0 ${w} ${rr}`,
    `L ${w} ${h - rr}`,
    `Q ${w} ${h} ${w - rr} ${h}`,
    `L ${rl} ${h}`,
    `Q 0 ${h} 0 ${h - rl}`,
    `L 0 ${rl}`,
    `Q 0 0 ${rl} 0`,
    'Z',
  ].join(' ');
}

// 用 Sutherland–Hodgman 半平面裁剪得到掀开区域与折痕线段，保证纸张始终为刚体翻折
function clipHalfPlane(poly: Point[], mx: number, my: number, nx: number, ny: number): Point[] {
  const out: Point[] = [];
  const count = poly.length;
  for (let i = 0; i < count; i += 1) {
    const a = poly[i];
    const b = poly[(i + 1) % count];
    const da = (a[0] - mx) * nx + (a[1] - my) * ny;
    const db = (b[0] - mx) * nx + (b[1] - my) * ny;
    const aIn = da >= -1e-4;
    const bIn = db >= -1e-4;
    if (aIn && bIn) {
      out.push(b);
    } else if (aIn && !bIn) {
      const t = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    } else if (!aIn && bIn) {
      const t = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      out.push(b);
    }
  }
  return out;
}

function getThumbPoint(t: number, w: number, h: number): Point {
  const isWide = w >= h;
  const pullX = isWide ? 0.56 : 0.62;
  const liftScale = Math.min(w, h) * (isWide ? 0.25 : 0.27);
  const startX = w * (1 - pullX);
  const startY = h - liftScale * Math.sin(Math.PI * 0.68);

  if (t <= 1) {
    const e = 1 - Math.pow(1 - t, 1.55);
    const dx = w * pullX * e;
    const dy = liftScale * Math.sin(e * Math.PI * 0.68);
    const extraDy = (isWide ? 14 : 6) * e * (1 - e);
    return [w - dx, h - (dy + extraDy)];
  }

  const u = Math.min(1, t - 1);
  const pX = Math.pow(u, 1.25);
  const pY = u * u * (3 - 2 * u);
  return [
    startX + (-w - startX) * pX,
    startY + (h - startY) * pY,
  ];
}

function toPointsAttr(pts: Point[]): string {
  return pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
}

function setGradLine(
  el: SVGLinearGradientElement | null,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
) {
  if (!el) return;
  el.setAttribute('x1', x1.toFixed(1));
  el.setAttribute('y1', y1.toFixed(1));
  el.setAttribute('x2', x2.toFixed(1));
  el.setAttribute('y2', y2.toFixed(1));
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

type AnimMode = 'idle' | 'holding' | 'dragging' | 'releasing' | 'sweeping';

interface BookPageCurlProps {
  ref?: React.Ref<BookPageCurlHandle>;
}

export const BookPageCurl: React.FC<BookPageCurlProps> = ({ ref }) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const clipPathRef = useRef<SVGPathElement | null>(null);
  const underPolyRef = useRef<SVGPolygonElement | null>(null);
  const underShadeRef = useRef<SVGPolygonElement | null>(null);
  const castShadowRef = useRef<SVGPolygonElement | null>(null);
  const flapGroupRef = useRef<SVGGElement | null>(null);
  const flapDropRef = useRef<SVGPolygonElement | null>(null);
  const flapPolyRef = useRef<SVGPolygonElement | null>(null);
  const creaseLineRef = useRef<SVGLineElement | null>(null);

  const castGradRef = useRef<SVGLinearGradientElement | null>(null);
  const underShadeGradRef = useRef<SVGLinearGradientElement | null>(null);
  const flapGradRef = useRef<SVGLinearGradientElement | null>(null);

  const sizeRef = useRef<{ w: number; h: number; poly: Point[]; initialized: boolean }>({
    w: 560,
    h: 420,
    poly: buildRoundedPagePoly(560, 420),
    initialized: false,
  });

  const animRef = useRef<{
    mode: AnimMode;
    rafId: number | null;
    startTime: number;
    fromT: number;
    duration: number;
    currentT: number;
    coveredFired: boolean;
    onCovered?: () => void;
    onDone?: () => void;
  }>({
    mode: 'idle',
    rafId: null,
    startTime: 0,
    fromT: 0,
    duration: HOLD_DURATION_MS,
    currentT: 0,
    coveredFired: false,
  });

  const stopRaf = () => {
    if (animRef.current.rafId !== null) {
      window.cancelAnimationFrame(animRef.current.rafId);
      animRef.current.rafId = null;
    }
  };

  const syncSize = () => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const w = Math.max(120, Math.round(rect.width));
    const h = Math.max(120, Math.round(rect.height));
    if (w === sizeRef.current.w && h === sizeRef.current.h && sizeRef.current.initialized) return;

    sizeRef.current = {
      w,
      h,
      poly: buildRoundedPagePoly(w, h),
      initialized: true,
    };
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    clipPathRef.current?.setAttribute('d', buildRoundedPagePath(w, h));
  };

  const hideSvg = () => {
    const svg = svgRef.current;
    if (svg) svg.style.opacity = '0';
  };

  const renderFrame = (t: number) => {
    const svg = svgRef.current;
    if (!svg) return;
    if (t <= 0.002) {
      hideSvg();
      return;
    }

    const { w, h, poly } = sizeRef.current;
    const [px, py] = getThumbPoint(t, w, h);
    const dx = w - px;
    const dy = h - py;
    const dist = Math.hypot(dx, dy);
    if (dist < 1) {
      hideSvg();
      return;
    }

    const nx = dx / dist;
    const ny = dy / dist;
    const mx = (w + px) / 2;
    const my = (h + py) / 2;

    const underPts = clipHalfPlane(poly, mx, my, nx, ny);
    if (underPts.length < 3) {
      hideSvg();
      return;
    }

    const flatPts = clipHalfPlane(poly, mx, my, -nx, -ny);
    const flapPts: Point[] = underPts.map(([x, y]) => {
      const d = (x - mx) * nx + (y - my) * ny;
      return [x - 2 * d * nx, y - 2 * d * ny];
    });

    const underAttr = toPointsAttr(underPts);
    const flapAttr = toPointsAttr(flapPts);

    // 用折痕切线方向投影得到实际折痕线段端点，绘制清晰锐利的纸折边缘
    const tx = -ny;
    const ty = nx;
    let minProj = Infinity;
    let maxProj = -Infinity;
    let cA: Point = [mx, my];
    let cB: Point = [mx, my];
    for (const pt of underPts) {
      const d = Math.abs((pt[0] - mx) * nx + (pt[1] - my) * ny);
      if (d < 1.2) {
        const proj = (pt[0] - mx) * tx + (pt[1] - my) * ty;
        if (proj < minProj) {
          minProj = proj;
          cA = pt;
        }
        if (proj > maxProj) {
          maxProj = proj;
          cB = pt;
        }
      }
    }

    const liftStrength = clamp01(t / 0.65);
    const fadeOut = t <= 1.54 ? 1 : clamp01((2 - t) / 0.46);
    const shadowFade = t <= 1.6 ? 1 : clamp01((2 - t) / 0.4);
    const castWidth = 26 + 44 * liftStrength;
    const underShadeWidth = 18 + 38 * liftStrength;

    // 渐变方向始终锁定垂直于实时折痕法线，模拟真实纸面受光与曲率高光
    const maxDepth = Math.min(w * 0.56, Math.max(48, dist * 0.48));
    setGradLine(castGradRef.current, mx, my, mx - nx * castWidth, my - ny * castWidth);
    setGradLine(underShadeGradRef.current, mx, my, mx + nx * underShadeWidth, my + ny * underShadeWidth);
    setGradLine(flapGradRef.current, mx, my, mx - nx * maxDepth, my - ny * maxDepth);

    underPolyRef.current?.setAttribute('points', underAttr);
    underShadeRef.current?.setAttribute('points', underAttr);
    underShadeRef.current?.setAttribute('opacity', (0.9 * shadowFade).toFixed(2));

    if (flatPts.length >= 3) {
      castShadowRef.current?.setAttribute('points', toPointsAttr(flatPts));
      castShadowRef.current?.setAttribute('opacity', (0.92 * liftStrength * shadowFade).toFixed(2));
    } else {
      castShadowRef.current?.setAttribute('opacity', '0');
    }

    const shift = 4 + 8 * liftStrength;
    flapDropRef.current?.setAttribute('points', flapAttr);
    flapDropRef.current?.setAttribute(
      'transform',
      `translate(${(-nx * shift).toFixed(1)}, ${(-ny * shift + 2).toFixed(1)})`,
    );
    flapPolyRef.current?.setAttribute('points', flapAttr);
    flapGroupRef.current?.setAttribute('opacity', fadeOut.toFixed(3));

    if (creaseLineRef.current) {
      creaseLineRef.current.setAttribute('x1', cA[0].toFixed(1));
      creaseLineRef.current.setAttribute('y1', cA[1].toFixed(1));
      creaseLineRef.current.setAttribute('x2', cB[0].toFixed(1));
      creaseLineRef.current.setAttribute('y2', cB[1].toFixed(1));
      creaseLineRef.current.setAttribute('opacity', (0.6 * fadeOut * liftStrength).toFixed(2));
    }

    svg.style.opacity = '1';

    if (animRef.current.mode === 'sweeping' && !animRef.current.coveredFired) {
      let minUnderX = w;
      for (const pt of underPts) {
        if (pt[0] < minUnderX) minUnderX = pt[0];
      }
      if (minUnderX <= w * 0.08) {
        animRef.current.coveredFired = true;
        animRef.current.onCovered?.();
      }
    }
  };

  const tick = (now: number) => {
    const state = animRef.current;
    if (state.mode === 'idle') return;

    const elapsed = Math.max(0, now - state.startTime);
    const ratio = clamp01(elapsed / state.duration);

    if (state.mode === 'holding') {
      state.currentT = ratio;
      renderFrame(state.currentT);
      if (ratio < 1) {
        state.rafId = window.requestAnimationFrame(tick);
      } else {
        state.rafId = null;
      }
      return;
    }

    if (state.mode === 'releasing') {
      const easeOut = 1 - Math.pow(1 - ratio, 2.4);
      state.currentT = state.fromT * (1 - easeOut);
      renderFrame(state.currentT);
      if (ratio < 1) {
        state.rafId = window.requestAnimationFrame(tick);
      } else {
        state.mode = 'idle';
        state.currentT = 0;
        state.rafId = null;
        hideSvg();
      }
      return;
    }

    if (state.mode === 'sweeping') {
      // 从按住点出发时保持前段惯性加速，从平铺出发时给轻微起步缓冲
      const eased =
        state.fromT > 0.2
          ? Math.pow(ratio, 1.12)
          : ratio < 0.5
            ? 2 * ratio * ratio
            : 1 - Math.pow(-2 * ratio + 2, 2) / 2;
      state.currentT = state.fromT + (2 - state.fromT) * eased;
      renderFrame(state.currentT);
      if (ratio < 1) {
        state.rafId = window.requestAnimationFrame(tick);
      } else {
        if (!state.coveredFired) {
          state.coveredFired = true;
          state.onCovered?.();
        }
        const done = state.onDone;
        state.mode = 'idle';
        state.currentT = 0;
        state.rafId = null;
        state.onCovered = undefined;
        state.onDone = undefined;
        hideSvg();
        done?.();
      }
    }
  };

  useImperativeHandle(ref, () => ({
    startHold() {
      stopRaf();
      syncSize();
      const state = animRef.current;
      state.mode = 'holding';
      state.startTime = performance.now();
      state.fromT = 0;
      state.duration = HOLD_DURATION_MS;
      state.currentT = 0;
      state.coveredFired = false;
      state.onCovered = undefined;
      state.onDone = undefined;
      state.rafId = window.requestAnimationFrame(tick);
    },
    getProgress() {
      return animRef.current.currentT;
    },
    setDragProgress(progress: number) {
      stopRaf();
      if (!sizeRef.current.initialized) {
        syncSize();
      }
      const state = animRef.current;
      state.mode = 'dragging';
      state.coveredFired = false;
      state.onCovered = undefined;
      state.onDone = undefined;
      const nextT = Math.min(1.35, Math.max(0, progress));
      state.currentT = nextT;
      renderFrame(nextT);
    },
    cancelHold() {
      const state = animRef.current;
      if (state.mode !== 'holding' && state.mode !== 'dragging') return;
      stopRaf();
      if (state.currentT <= 0.01) {
        state.mode = 'idle';
        state.currentT = 0;
        hideSvg();
        return;
      }
      state.mode = 'releasing';
      state.fromT = state.currentT;
      state.startTime = performance.now();
      state.duration = Math.max(120, Math.round(RELEASE_DURATION_MS * Math.min(1.25, state.fromT)));
      state.rafId = window.requestAnimationFrame(tick);
    },
    sweep({ fromCurrent = false, onCovered, onDone }) {
      stopRaf();
      syncSize();
      const state = animRef.current;
      const startT = fromCurrent ? Math.min(1.65, Math.max(0, state.currentT)) : 0;
      state.mode = 'sweeping';
      state.fromT = startT;
      state.startTime = performance.now();
      state.duration =
        startT > 0.2
          ? Math.max(180, Math.round(SWEEP_FROM_HOLD_MS * Math.min(1.15, 2 - startT)))
          : SWEEP_FROM_FLAT_MS;
      state.coveredFired = false;
      state.onCovered = onCovered;
      state.onDone = onDone;
      state.rafId = window.requestAnimationFrame(tick);
    },
    reset() {
      stopRaf();
      const state = animRef.current;
      state.mode = 'idle';
      state.currentT = 0;
      state.coveredFired = false;
      state.onCovered = undefined;
      state.onDone = undefined;
      hideSvg();
    },
  }));

  useEffect(() => {
    syncSize();
    const svg = svgRef.current;
    if (!svg || typeof ResizeObserver === 'undefined') {
      return () => stopRaf();
    }
    const ro = new ResizeObserver(() => {
      syncSize();
      if (animRef.current.mode !== 'idle' && animRef.current.currentT > 0) {
        renderFrame(animRef.current.currentT);
      }
    });
    ro.observe(svg);
    return () => {
      ro.disconnect();
      stopRaf();
    };
  }, []);

  const rawId = useId();
  const idSuffix = `answers-curl-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  return (
    <svg
      ref={svgRef}
      aria-hidden="true"
      className="answers-curl-svg"
      style={{ opacity: 0 }}
      preserveAspectRatio="none"
    >
      <defs>
        <clipPath id={`${idSuffix}-page-clip`}>
          <path ref={clipPathRef} d={buildRoundedPagePath(560, 420)} />
        </clipPath>

        <linearGradient id={`${idSuffix}-under-base`} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#e6d9cf" />
          <stop offset="8%" stopColor="#f8efe5" />
          <stop offset="22%" stopColor="#fffdf9" />
          <stop offset="90%" stopColor="#fdf7ee" />
          <stop offset="100%" stopColor="#efe1d0" />
        </linearGradient>

        <linearGradient
          ref={underShadeGradRef}
          id={`${idSuffix}-under-shade`}
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="rgba(48, 28, 42, 0.22)" />
          <stop offset="42%" stopColor="rgba(48, 28, 42, 0.08)" />
          <stop offset="100%" stopColor="rgba(48, 28, 42, 0)" />
        </linearGradient>

        <linearGradient
          ref={castGradRef}
          id={`${idSuffix}-cast-shadow`}
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="rgba(38, 20, 36, 0.24)" />
          <stop offset="35%" stopColor="rgba(38, 20, 36, 0.09)" />
          <stop offset="100%" stopColor="rgba(38, 20, 36, 0)" />
        </linearGradient>

        <linearGradient
          ref={flapGradRef}
          id={`${idSuffix}-flap-paper`}
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#cdbaa8" />
          <stop offset="13%" stopColor="#eaded1" />
          <stop offset="34%" stopColor="#fffdf9" />
          <stop offset="72%" stopColor="#f8eee2" />
          <stop offset="100%" stopColor="#ecdfd0" />
        </linearGradient>
      </defs>

      {/* 裁剪在书页轮廓内的底页揭示与投射阴影 */}
      <g clipPath={`url(#${idSuffix}-page-clip)`}>
        <polygon ref={underPolyRef} fill={`url(#${idSuffix}-under-base)`} />
        <polygon ref={underShadeRef} fill={`url(#${idSuffix}-under-shade)`} />
        <polygon ref={castShadowRef} fill={`url(#${idSuffix}-cast-shadow)`} />
      </g>

      {/* 掀起翻折的纸角背面不裁剪，自然探出书页边缘 */}
      <g ref={flapGroupRef}>
        <polygon ref={flapDropRef} fill="rgba(34, 18, 32, 0.13)" />
        <polygon
          ref={flapPolyRef}
          fill={`url(#${idSuffix}-flap-paper)`}
          stroke="rgba(168, 138, 118, 0.36)"
          strokeWidth="1"
          strokeLinejoin="round"
        />
        <line
          ref={creaseLineRef}
          stroke="rgba(120, 88, 72, 0.28)"
          strokeWidth="1"
          strokeLinecap="round"
        />
      </g>
    </svg>
  );
};
