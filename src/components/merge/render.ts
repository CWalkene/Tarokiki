import {
  DANGER_LIMIT_SECONDS,
  DANGER_Y,
  DROP_Y,
  MAX_TIER,
  WALL_PADDING,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  getTierConfig,
  type MergeWorldState,
} from '../../utils/mergeGame';

export const MAX_CANVAS_DPR = 2;
const POPUP_FONT_LARGE = '700 20px ui-rounded, system-ui, sans-serif';
const POPUP_FONT_SMALL = '700 16px ui-rounded, system-ui, sans-serif';

const STAR_UNIT_POINTS: ReadonlyArray<readonly [number, number]> = Array.from(
  { length: 8 },
  (_, i) => {
    const r = i % 2 === 0 ? 1 : 0.34;
    const angle = (Math.PI * i) / 4;
    return [Math.cos(angle) * r, Math.sin(angle) * r] as const;
  },
);

export interface BallPoseSnapshot {
  x: number;
  y: number;
  angle: number;
  scale: number;
  squash: number;
  stamp: number;
}

export interface RenderInterpolation {
  poses: Map<number, BallPoseSnapshot>;
  stamp: number;
  alpha: number;
  hasMotion: boolean;
}

export function createRenderInterpolation(): RenderInterpolation {
  return {
    poses: new Map<number, BallPoseSnapshot>(),
    stamp: 0,
    alpha: 1,
    hasMotion: false,
  };
}

export function captureBallPoses(state: MergeWorldState, interp: RenderInterpolation): void {
  const nextStamp = interp.stamp + 1;
  interp.stamp = nextStamp;
  const balls = state.balls;
  const poses = interp.poses;
  for (let i = 0; i < balls.length; i += 1) {
    const b = balls[i];
    const existing = poses.get(b.id);
    if (existing) {
      existing.x = b.x;
      existing.y = b.y;
      existing.angle = b.angle;
      existing.scale = b.scale;
      existing.squash = b.squash;
      existing.stamp = nextStamp;
    } else {
      poses.set(b.id, {
        x: b.x,
        y: b.y,
        angle: b.angle,
        scale: b.scale,
        squash: b.squash,
        stamp: nextStamp,
      });
    }
  }
  if (poses.size > balls.length * 2 + 16) {
    for (const [id, pose] of poses) {
      if (pose.stamp !== nextStamp) {
        poses.delete(id);
      }
    }
  }
}

export function detectBallMotion(state: MergeWorldState, interp: RenderInterpolation): boolean {
  const balls = state.balls;
  const poses = interp.poses;
  const stamp = interp.stamp;
  for (let i = 0; i < balls.length; i += 1) {
    const b = balls[i];
    const prev = poses.get(b.id);
    if (!prev || prev.stamp !== stamp) return true;
    if (
      Math.abs(b.x - prev.x) > 0.005 ||
      Math.abs(b.y - prev.y) > 0.005 ||
      Math.abs(b.angle - prev.angle) > 0.0005 ||
      Math.abs(b.scale - prev.scale) > 0.0005 ||
      Math.abs(b.squash - prev.squash) > 0.0005
    ) {
      return true;
    }
  }
  return false;
}

export function isWorldSettledForIdle(state: MergeWorldState): boolean {
  return (
    state.gameOver &&
    state.particles.length === 0 &&
    state.ripples.length === 0 &&
    state.popups.length === 0 &&
    state.shakeTimer <= 0
  );
}

const bgGradientCache = new WeakMap<CanvasRenderingContext2D, CanvasGradient>();

function getBackdropGradient(ctx: CanvasRenderingContext2D): CanvasGradient {
  let cached = bgGradientCache.get(ctx);
  if (!cached) {
    cached = ctx.createLinearGradient(0, 0, 0, WORLD_HEIGHT);
    cached.addColorStop(0, 'rgba(255, 252, 246, 0.92)');
    cached.addColorStop(0.65, 'rgba(253, 243, 236, 0.88)');
    cached.addColorStop(1, 'rgba(247, 229, 226, 0.92)');
    bgGradientCache.set(ctx, cached);
  }
  return cached;
}

function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  outerR: number,
  rotation: number,
): void {
  const cos = Math.cos(rotation) * outerR;
  const sin = Math.sin(rotation) * outerR;
  ctx.beginPath();
  for (let i = 0; i < STAR_UNIT_POINTS.length; i += 1) {
    const [ux, uy] = STAR_UNIT_POINTS[i];
    const px = x + ux * cos - uy * sin;
    const py = y + ux * sin + uy * cos;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
}

function drawBallSprite(
  ctx: CanvasRenderingContext2D,
  tier: number,
  x: number,
  y: number,
  radius: number,
  angle: number,
  images: Array<HTMLImageElement | null>,
  options?: {
    scaleX?: number;
    scaleY?: number;
    inDanger?: boolean;
    pulsePhase?: number;
  },
): void {
  const cfg = getTierConfig(tier);
  const scaleX = options?.scaleX ?? 1;
  const scaleY = options?.scaleY ?? 1;
  const inDanger = options?.inDanger ?? false;
  const pulsePhase = options?.pulsePhase ?? 0;

  ctx.save();
  ctx.translate(x, y);

  if (tier >= MAX_TIER) {
    const glowScale = 1.12 + Math.sin(pulsePhase * 4.2) * 0.04;
    const glowRadius = radius * glowScale;
    const glow = ctx.createRadialGradient(0, 0, glowRadius * 0.62, 0, 0, glowRadius);
    glow.addColorStop(0, 'rgba(243, 198, 117, 0.34)');
    glow.addColorStop(1, 'rgba(243, 198, 117, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, glowRadius, 0, Math.PI * 2);
    ctx.fill();
  }

  if (scaleX !== 1 || scaleY !== 1) {
    ctx.scale(scaleX, scaleY);
  }

  // 轻柔投影始终朝正下方，不随球体旋转
  ctx.fillStyle = 'rgba(74, 52, 56, 0.14)';
  ctx.beginPath();
  ctx.arc(0, radius * 0.09, radius * 0.98, 0, Math.PI * 2);
  ctx.fill();

  // 底衬马卡龙色圆盘，图片未解码完成时仍有实色兜底
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fillStyle = cfg.rimColor;
  ctx.fill();

  // 直接绘制 <img> 而非离屏 canvas，避免 GPU 上下文回收后纹理变透明
  const img = images[tier];
  if (img && img.complete && img.naturalWidth > 0) {
    const imgRadius = Math.max(1, radius - 1.5);
    if (angle !== 0) {
      ctx.save();
      ctx.rotate(angle);
      ctx.drawImage(img, -imgRadius, -imgRadius, imgRadius * 2, imgRadius * 2);
      ctx.restore();
    } else {
      ctx.drawImage(img, -imgRadius, -imgRadius, imgRadius * 2, imgRadius * 2);
    }
  } else {
    ctx.fillStyle = '#4a3438';
    ctx.font = `600 ${Math.round(radius * 0.72)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(tier), 0, 1);
  }

  ctx.beginPath();
  ctx.arc(0, 0, radius - 1, 0, Math.PI * 2);
  ctx.lineWidth = inDanger ? 3.2 : tier >= MAX_TIER ? 3 : 2.1;
  ctx.strokeStyle = inDanger
    ? `rgba(217, 74, 108, ${0.55 + Math.sin(pulsePhase * 12) * 0.35})`
    : cfg.rimColor;
  ctx.stroke();

  ctx.restore();
}

export function renderWorld(
  ctx: CanvasRenderingContext2D,
  state: MergeWorldState,
  images: Array<HTMLImageElement | null>,
  dpr: number,
  showAimGuide: boolean,
  interp: RenderInterpolation,
): void {
  // 每帧按物理像素清屏并显式恢复 DPR 变换，防止上下文静默重置后缩角或留残影
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  ctx.save();
  if (state.shakeTimer > 0) {
    const ratio = state.shakeTimer / 0.26;
    const amp = state.shakeStrength * Math.min(1, ratio);
    const sx = (Math.random() - 0.5) * amp * 2;
    const sy = (Math.random() - 0.5) * amp * 2;
    ctx.translate(sx, sy);
  }

  ctx.fillStyle = getBackdropGradient(ctx);
  ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

  ctx.fillStyle = 'rgba(232, 164, 189, 0.08)';
  ctx.fillRect(0, 0, WORLD_WIDTH, DANGER_Y);

  ctx.fillStyle = 'rgba(218, 174, 188, 0.25)';
  ctx.fillRect(0, WORLD_HEIGHT - WALL_PADDING, WORLD_WIDTH, WALL_PADDING);

  // 警戒虚线 + 溢出倒计时细条
  const dangerProgress = Math.min(1, state.dangerTimer / DANGER_LIMIT_SECONDS);
  const dangerPulse = state.dangerActive ? 0.55 + Math.sin(state.elapsed * 9) * 0.35 : 0.34;
  ctx.save();
  ctx.setLineDash([7, 7]);
  ctx.lineWidth = state.dangerActive ? 2 : 1.4;
  ctx.strokeStyle = state.dangerActive
    ? `rgba(214, 72, 108, ${dangerPulse})`
    : `rgba(184, 134, 152, ${dangerPulse})`;
  ctx.beginPath();
  ctx.moveTo(WALL_PADDING + 8, DANGER_Y);
  ctx.lineTo(WORLD_WIDTH - WALL_PADDING - 8, DANGER_Y);
  ctx.stroke();
  ctx.restore();

  if (dangerProgress > 0.02) {
    const barW = (WORLD_WIDTH - WALL_PADDING * 2 - 20) * dangerProgress;
    ctx.fillStyle = 'rgba(217, 74, 108, 0.78)';
    ctx.fillRect(WALL_PADDING + 10, DANGER_Y - 2, barW, 4);
  }

  // 瞄准虚线与待落球
  if (!state.gameOver && state.dropCooldown <= 0.01) {
    const aimCfg = getTierConfig(state.currentTier);
    if (showAimGuide) {
      ctx.save();
      ctx.setLineDash([5, 6]);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(185, 118, 144, 0.48)';
      ctx.beginPath();
      ctx.moveTo(state.aimX, DROP_Y + aimCfg.radius);
      ctx.lineTo(state.aimX, WORLD_HEIGHT - WALL_PADDING);
      ctx.stroke();
      ctx.restore();
    }

    drawBallSprite(
      ctx,
      state.currentTier,
      state.aimX,
      DROP_Y,
      aimCfg.radius,
      0,
      images,
      { pulsePhase: state.elapsed },
    );
  }

  // 合成扩散涟漪
  for (let i = 0; i < state.ripples.length; i += 1) {
    const r = state.ripples[i];
    const alpha = Math.max(0, 1 - r.life / r.maxLife);
    ctx.globalAlpha = alpha * 0.7;
    ctx.strokeStyle = r.color;
    ctx.lineWidth = 2.5 + alpha * 3;
    ctx.beginPath();
    ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // 罐内所有物理球体（按固定步长剩余相位插值，消除 60Hz 抖动跳帧与高刷屏拍频顿挫）
  const alpha = interp.alpha;
  const poses = interp.poses;
  const stamp = interp.stamp;
  const canLerp = alpha < 0.999;
  for (let i = 0; i < state.balls.length; i += 1) {
    const b = state.balls[i];
    const prev = canLerp ? poses.get(b.id) : undefined;
    let drawX = b.x;
    let drawY = b.y;
    let drawAngle = b.angle;
    let drawScale = b.scale;
    let drawSquash = b.squash;
    if (prev && prev.stamp === stamp) {
      drawX = prev.x + (b.x - prev.x) * alpha;
      drawY = prev.y + (b.y - prev.y) * alpha;
      drawAngle = prev.angle + (b.angle - prev.angle) * alpha;
      drawScale = prev.scale + (b.scale - prev.scale) * alpha;
      drawSquash = prev.squash + (b.squash - prev.squash) * alpha;
    }
    const sx = drawScale * (1 + drawSquash * 0.85);
    const sy = drawScale * (1 - drawSquash * 0.7);
    drawBallSprite(ctx, b.tier, drawX, drawY, b.radius, drawAngle, images, {
      scaleX: sx,
      scaleY: sy,
      inDanger: b.inDanger,
      pulsePhase: state.elapsed,
    });
  }

  // 合成粒子与星芒
  for (let i = 0; i < state.particles.length; i += 1) {
    const p = state.particles[i];
    ctx.globalAlpha = Math.max(0, p.alpha);
    ctx.fillStyle = p.color;
    if (p.star) {
      drawFourPointStar(ctx, p.x, p.y, p.size * 1.45, p.rotation);
    } else {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;

  // 加分飘字
  if (state.popups.length > 0) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 4;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(255, 251, 245, 0.92)';
    for (let i = 0; i < state.popups.length; i += 1) {
      const pop = state.popups[i];
      const progress = pop.life / pop.maxLife;
      const alpha = progress < 0.7 ? 1 : (1 - progress) / 0.3;
      const popScale = progress < 0.16 ? 0.78 + (progress / 0.16) * 0.32 : 1;
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.translate(pop.x, pop.y);
      if (popScale !== 1) ctx.scale(popScale, popScale);
      ctx.font = pop.large ? POPUP_FONT_LARGE : POPUP_FONT_SMALL;
      ctx.strokeText(pop.text, 0, 0);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, 0, 0);
      ctx.restore();
    }
  }

  ctx.restore();
}
