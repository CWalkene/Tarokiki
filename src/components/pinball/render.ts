import {
  ARCH_CX,
  ARCH_CY,
  ARCH_RADIUS,
  BALL_RADIUS,
  LANE_RIGHT,
  PLUNGER_LANE_X,
  PLUNGER_MAX_PULL,
  PLUNGER_REST_Y,
  TABLE_CX,
  TABLE_LEFT,
  TABLE_RIGHT,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  type PinballBall,
  type PinballBumper,
  type PinballFlipper,
  type PinballRollover,
  type PinballSlingshot,
  type PinballTarget,
  type PinballWorldState,
} from '../../utils/pinballGame';

export const MAX_CANVAS_DPR = 2;

export interface PinballAssets {
  tiers: Array<HTMLImageElement | null>; // 索引 1..9
  phoebe: HTMLImageElement | null;
}

export interface PinballBannerLabels {
  ballSave: string;
  multiball: string;
  multiplierUp: (mult: number) => string;
  targetsCleared: string;
  tilt: string;
  pullHint: string;
}

function drawRoundedTablePath(ctx: CanvasRenderingContext2D, inset = 0): void {
  const left = TABLE_LEFT - inset;
  const right = LANE_RIGHT + inset;
  const radius = ARCH_RADIUS + inset;
  const bottom = WORLD_HEIGHT - 10 + inset;
  ctx.beginPath();
  ctx.arc(ARCH_CX, ARCH_CY, radius, Math.PI, 0, false);
  ctx.lineTo(right, bottom - 22);
  ctx.quadraticCurveTo(right, bottom, right - 22, bottom);
  ctx.lineTo(left + 22, bottom);
  ctx.quadraticCurveTo(left, bottom, left, bottom - 22);
  ctx.closePath();
}

function drawCoverCircleImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  r: number,
  rotation = 0,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.translate(x, y);
  if (rotation !== 0) {
    ctx.rotate(rotation);
  }
  const nw = img.naturalWidth || 1;
  const nh = img.naturalHeight || 1;
  const size = r * 2;
  const scale = Math.max(size / nw, size / nh);
  ctx.drawImage(img, (-nw * scale) / 2, (-nh * scale) / 2, nw * scale, nh * scale);
  ctx.restore();
}

function drawTableBackground(
  ctx: CanvasRenderingContext2D,
  world: PinballWorldState,
  assets: PinballAssets,
  labels: PinballBannerLabels,
): void {
  // 外框奶油玫瑰木壳
  ctx.save();
  drawRoundedTablePath(ctx, 10);
  const frameGrad = ctx.createLinearGradient(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
  frameGrad.addColorStop(0, '#f3d8e2');
  frameGrad.addColorStop(0.5, '#ebd9e8');
  frameGrad.addColorStop(1, '#e7c6d4');
  ctx.fillStyle = frameGrad;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(201, 117, 149, 0.42)';
  ctx.stroke();
  ctx.restore();

  // 主桌面裁剪区域
  ctx.save();
  drawRoundedTablePath(ctx, 0);
  ctx.clip();

  const playGrad = ctx.createLinearGradient(0, 0, 0, WORLD_HEIGHT);
  playGrad.addColorStop(0, '#fff4f7');
  playGrad.addColorStop(0.32, '#fff9f5');
  playGrad.addColorStop(0.7, '#f7eef5');
  playGrad.addColorStop(1, '#f2e0ea');
  ctx.fillStyle = playGrad;
  ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

  // 柔和氛围光晕
  const glow1 = ctx.createRadialGradient(TABLE_CX, 260, 12, TABLE_CX, 260, 190);
  glow1.addColorStop(0, 'rgba(232, 164, 189, 0.24)');
  glow1.addColorStop(1, 'rgba(232, 164, 189, 0)');
  ctx.fillStyle = glow1;
  ctx.fillRect(0, 60, WORLD_WIDTH, 400);

  const glow2 = ctx.createRadialGradient(TABLE_CX, 560, 10, TABLE_CX, 560, 150);
  glow2.addColorStop(0, 'rgba(184, 154, 196, 0.2)');
  glow2.addColorStop(1, 'rgba(184, 154, 196, 0)');
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 400, WORLD_WIDTH, 300);

  // 刊物风同心细线装饰
  ctx.strokeStyle = 'rgba(201, 117, 149, 0.1)';
  ctx.lineWidth = 1.2;
  for (const r of [72, 124, 168]) {
    ctx.beginPath();
    ctx.arc(TABLE_CX, 268, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 右侧发射道凹槽底色
  ctx.fillStyle = 'rgba(230, 211, 219, 0.45)';
  ctx.fillRect(TABLE_RIGHT, ARCH_CY, LANE_RIGHT - TABLE_RIGHT, WORLD_HEIGHT - ARCH_CY);

  // 中央刊物水印文字 + 复古倍率徽章
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(126, 108, 140, 0.24)';
  ctx.font = 'italic 600 13px "Playfair Display", Georgia, serif';
  ctx.fillText('TAROKIKI · ARCADE', TABLE_CX, 408);

  // 倍率印章
  const multR = 26;
  ctx.beginPath();
  ctx.arc(TABLE_CX, 462, multR, 0, Math.PI * 2);
  ctx.fillStyle = world.multiplier > 1 ? 'rgba(255, 244, 214, 0.92)' : 'rgba(255, 255, 255, 0.72)';
  ctx.fill();
  ctx.lineWidth = world.multiplier > 1 ? 2.5 : 1.5;
  ctx.strokeStyle = world.multiplier > 1 ? '#d8a64e' : 'rgba(201, 117, 149, 0.35)';
  ctx.stroke();

  ctx.fillStyle = world.multiplier > 1 ? '#9d661b' : '#7e6c8c';
  ctx.font = '700 20px "Playfair Display", "Noto Serif SC", serif';
  ctx.fillText(`×${world.multiplier}`, TABLE_CX, 461);

  // 芋圆目标收集进度小圆点（6 枚）
  const litTargets = world.targets.filter((t) => t.lit).length;
  for (let i = 0; i < 6; i += 1) {
    const px = TABLE_CX + (i - 2.5) * 14;
    const py = 502;
    ctx.beginPath();
    ctx.arc(px, py, 4, 0, Math.PI * 2);
    ctx.fillStyle = i < litTargets ? '#d96f93' : 'rgba(201, 117, 149, 0.22)';
    ctx.fill();
  }

  // Ball Save 呼吸灯
  const saveOn = world.ballSaveTimer > 0;
  const blink = saveOn && (world.ballSaveTimer > 2.5 || Math.floor(world.elapsedTime * 8) % 2 === 0);
  ctx.beginPath();
  ctx.roundRect(TABLE_CX - 38, 668, 76, 22, 11);
  ctx.fillStyle = blink ? 'rgba(232, 164, 189, 0.92)' : 'rgba(255, 255, 255, 0.65)';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = blink ? '#c97595' : 'rgba(181, 166, 189, 0.45)';
  ctx.stroke();
  ctx.fillStyle = blink ? '#ffffff' : 'rgba(126, 108, 140, 0.65)';
  ctx.font = '700 9.5px system-ui, sans-serif';
  ctx.fillText('BALL SAVE', TABLE_CX, 679.5);

  // 底部漏球口阴影提示
  const drainGrad = ctx.createLinearGradient(0, 646, 0, WORLD_HEIGHT);
  drainGrad.addColorStop(0, 'rgba(61, 42, 77, 0)');
  drainGrad.addColorStop(1, 'rgba(61, 42, 77, 0.14)');
  ctx.fillStyle = drainGrad;
  ctx.fillRect(96, 646, 192, WORLD_HEIGHT - 646);

  // 发射道文字提示（球在发射道待发时显示）
  const waitingLaunch = world.balls.some(
    (b) => b.inLane && b.y > PLUNGER_REST_Y - 110 && b.vy > -120,
  );
  if (waitingLaunch && !world.gameOver) {
    const pulseAlpha = 0.55 + 0.35 * Math.sin(world.elapsedTime * 5);
    ctx.save();
    ctx.translate(PLUNGER_LANE_X, 420);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = `rgba(180, 96, 130, ${pulseAlpha.toFixed(2)})`;
    ctx.font = '600 11px system-ui, sans-serif';
    ctx.fillText(labels.pullHint, 0, 0);
    ctx.restore();
  }

  // 右上角微缩装饰（无干扰）
  if (assets.tiers[9] && world.multiballActive) {
    ctx.fillStyle = 'rgba(216, 166, 78, 0.14)';
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
  }
  ctx.restore();

  ctx.restore();
}

function drawWallsAndArch(ctx: CanvasRenderingContext2D, world: PinballWorldState): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 外拱顶描边
  ctx.beginPath();
  ctx.arc(ARCH_CX, ARCH_CY, ARCH_RADIUS, Math.PI, 0, false);
  ctx.strokeStyle = 'rgba(191, 132, 159, 0.72)';
  ctx.lineWidth = 4;
  ctx.stroke();

  for (const wall of world.walls) {
    if (wall.slingshotId) continue; // 由 slingshot 单独绘制
    ctx.beginPath();
    ctx.moveTo(wall.x1, wall.y1);
    ctx.lineTo(wall.x2, wall.y2);
    if (wall.isOneWayLeft) {
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(184, 154, 196, 0.6)';
      ctx.lineWidth = 2;
    } else {
      ctx.setLineDash([]);
      ctx.strokeStyle = '#c490a8';
      ctx.lineWidth = 4.5;
    }
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // 星轨隔板顶部圆帽
  for (const x of [88, 140, 192, 244, 296]) {
    ctx.beginPath();
    ctx.arc(x, 112, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#fff3f7';
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = '#c97595';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, 156, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = '#e8c898';
    ctx.fill();
  }

  ctx.restore();
}

function drawPlunger(ctx: CanvasRenderingContext2D, world: PinballWorldState): void {
  const topY = PLUNGER_REST_Y + world.plungerCharge * PLUNGER_MAX_PULL;
  const bottomY = 702;
  const cx = PLUNGER_LANE_X;

  ctx.save();
  // 弹簧线圈
  const coils = 7;
  const springH = Math.max(12, bottomY - topY - 12);
  ctx.beginPath();
  ctx.moveTo(cx, topY + 6);
  for (let i = 1; i <= coils; i += 1) {
    const sy = topY + 6 + (springH * i) / coils;
    const sx = cx + (i % 2 === 0 ? -9 : 9);
    ctx.lineTo(sx, sy);
  }
  ctx.strokeStyle = world.plungerCharge > 0.65 ? '#d95f86' : '#a98ca5';
  ctx.lineWidth = 2.6;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // 发射道 25% / 50% / 75% 蓄力刻度线，辅助控力打 Skill Shot
  ctx.strokeStyle = 'rgba(169, 140, 165, 0.35)';
  ctx.lineWidth = 1;
  for (const mark of [0.25, 0.5, 0.75]) {
    const my = PLUNGER_REST_Y + mark * PLUNGER_MAX_PULL;
    ctx.beginPath();
    ctx.moveTo(TABLE_RIGHT + 4, my);
    ctx.lineTo(TABLE_RIGHT + 11, my);
    ctx.moveTo(LANE_RIGHT - 11, my);
    ctx.lineTo(LANE_RIGHT - 4, my);
    ctx.stroke();
  }

  // 蓄力条发光底座
  if (world.plungerCharge > 0.02) {
    ctx.fillStyle =
      world.plungerCharge > 0.72 ? 'rgba(217, 95, 134, 0.35)' : 'rgba(232, 200, 152, 0.4)';
    ctx.fillRect(TABLE_RIGHT + 3, topY, LANE_RIGHT - TABLE_RIGHT - 6, bottomY - topY);
  }

  // 顶推橡胶头
  ctx.beginPath();
  ctx.roundRect(cx - 14, topY, 28, 10, 5);
  const headGrad = ctx.createLinearGradient(cx - 14, topY, cx + 14, topY);
  headGrad.addColorStop(0, '#c97595');
  headGrad.addColorStop(0.5, '#f0b6cb');
  headGrad.addColorStop(1, '#c97595');
  ctx.fillStyle = headGrad;
  ctx.fill();
  ctx.strokeStyle = '#9e5370';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

function drawRollovers(ctx: CanvasRenderingContext2D, rollovers: PinballRollover[]): void {
  for (const r of rollovers) {
    const scale = 1 + r.pulse * 0.22;
    ctx.save();
    ctx.translate(r.x, r.y);
    ctx.scale(scale, scale);

    if (r.lit) {
      ctx.beginPath();
      ctx.arc(0, 0, r.radius + 5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(232, 200, 152, 0.45)';
      ctx.fill();
    }

    ctx.beginPath();
    ctx.arc(0, 0, r.radius, 0, Math.PI * 2);
    ctx.fillStyle = r.lit ? '#f6d288' : 'rgba(255, 255, 255, 0.85)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = r.lit ? '#c48324' : 'rgba(184, 154, 196, 0.65)';
    ctx.stroke();

    ctx.fillStyle = r.lit ? '#7d4b0f' : '#7e6c8c';
    ctx.font = '700 12px "Playfair Display", Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(r.label, 0, 0.5);
    ctx.restore();
  }
}

function drawBumpers(ctx: CanvasRenderingContext2D, bumpers: PinballBumper[], assets: PinballAssets): void {
  for (const b of bumpers) {
    const scale = 1 + b.pulse * 0.2;
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.scale(scale, scale);

    // 底部柔和阴影
    ctx.beginPath();
    ctx.arc(0, 4, b.radius + 2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(61, 42, 77, 0.14)';
    ctx.fill();

    if (b.isMini) {
      ctx.beginPath();
      ctx.arc(0, 0, b.radius + (b.pulse > 0 ? 3 : 0), 0, Math.PI * 2);
      ctx.fillStyle = b.pulse > 0.2 ? '#ffe9b8' : '#d6eaf2';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = b.pulse > 0.2 ? '#d49a42' : '#7ea8ba';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, b.radius * 0.4, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.restore();
      continue;
    }

    // 主 Bumper 外花环
    ctx.beginPath();
    ctx.arc(0, 0, b.radius + 3, 0, Math.PI * 2);
    ctx.fillStyle = b.pulse > 0.15 ? '#f8d284' : b.tier === 9 ? '#f2cf91' : '#f4ccd7';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = b.tier === 9 ? '#c98e38' : '#c97595';
    ctx.stroke();

    // 嵌入芋圆子贴图（7 / 8 / 9）
    const img = assets.tiers[b.tier];
    if (img && img.complete && img.naturalWidth > 0) {
      ctx.beginPath();
      ctx.arc(0, 0, b.radius - 1.5, 0, Math.PI * 2);
      ctx.fillStyle = '#fffaf6';
      ctx.fill();
      drawCoverCircleImage(ctx, img, 0, 0, b.radius - 2);
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, b.radius - 2, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    }

    // 高光玻璃环
    ctx.beginPath();
    ctx.arc(0, 0, b.radius - 1.5, 0, Math.PI * 2);
    ctx.lineWidth = 2;
    ctx.strokeStyle = b.pulse > 0.1 ? 'rgba(255, 255, 255, 0.95)' : 'rgba(255, 255, 255, 0.65)';
    ctx.stroke();

    // 撞击闪光蒙版
    if (b.pulse > 0.08) {
      ctx.beginPath();
      ctx.arc(0, 0, b.radius - 1, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255, 248, 224, ${(b.pulse * 0.38).toFixed(2)})`;
      ctx.fill();
    }

    ctx.restore();
  }
}

function drawTargets(ctx: CanvasRenderingContext2D, targets: PinballTarget[], assets: PinballAssets): void {
  for (const t of targets) {
    const scale = 1 + t.pulse * 0.22;
    ctx.save();
    ctx.translate(t.x, t.y);
    ctx.scale(scale, scale);

    if (t.lit) {
      ctx.beginPath();
      ctx.arc(0, 0, t.radius + 5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(232, 164, 189, 0.42)';
      ctx.fill();
    }

    ctx.beginPath();
    ctx.arc(0, 0, t.radius + 2, 0, Math.PI * 2);
    ctx.fillStyle = t.lit ? '#e8a4bd' : 'rgba(255, 255, 255, 0.85)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = t.lit ? '#c97595' : 'rgba(184, 154, 196, 0.55)';
    ctx.stroke();

    const img = assets.tiers[t.tier];
    if (img && img.complete && img.naturalWidth > 0) {
      ctx.globalAlpha = t.lit ? 1 : 0.72;
      drawCoverCircleImage(ctx, img, 0, 0, t.radius - 1.5);
      ctx.globalAlpha = 1;
    }

    if (t.lit) {
      // 右上角小金星徽章提示已点亮
      ctx.beginPath();
      ctx.arc(t.radius * 0.65, -t.radius * 0.65, 5.2, 0, Math.PI * 2);
      ctx.fillStyle = '#f2c15d';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawSlingshots(ctx: CanvasRenderingContext2D, slingshots: PinballSlingshot[]): void {
  for (const s of slingshots) {
    const [p0, p1, p2] = s.points;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.closePath();

    const grad = ctx.createLinearGradient(p0.x, p0.y, p2.x, p2.y);
    grad.addColorStop(0, s.pulse > 0.15 ? '#f9d4e2' : '#f4e0eb');
    grad.addColorStop(1, s.pulse > 0.15 ? '#fae3b4' : '#e6d6eb');
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.lineWidth = 3;
    ctx.strokeStyle = '#c495b3';
    ctx.lineJoin = 'round';
    ctx.stroke();

    // 弹性斜边高亮
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.lineWidth = s.pulse > 0.1 ? 5.5 : 4;
    ctx.strokeStyle = s.pulse > 0.1 ? '#d49a42' : '#e08bab';
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();
  }
}

function drawFlipper(ctx: CanvasRenderingContext2D, flipper: PinballFlipper): void {
  ctx.save();
  ctx.translate(flipper.pivotX, flipper.pivotY);
  ctx.rotate(flipper.angle);

  // 柔和阴影
  ctx.save();
  ctx.translate(0, 4);
  ctx.beginPath();
  ctx.arc(0, 0, 10, Math.PI * 0.5, Math.PI * 1.5);
  ctx.lineTo(flipper.length, -6);
  ctx.arc(flipper.length, 0, 6, -Math.PI * 0.5, Math.PI * 0.5);
  ctx.closePath();
  ctx.fillStyle = 'rgba(61, 42, 77, 0.18)';
  ctx.fill();
  ctx.restore();

  // 主体橡皮外形
  ctx.beginPath();
  ctx.arc(0, 0, 9.5, Math.PI * 0.5, Math.PI * 1.5);
  ctx.lineTo(flipper.length, -5.5);
  ctx.arc(flipper.length, 0, 5.5, -Math.PI * 0.5, Math.PI * 0.5);
  ctx.closePath();

  const grad = ctx.createLinearGradient(0, -10, 0, 10);
  grad.addColorStop(0, '#fffafd');
  grad.addColorStop(0.55, '#f6d8e4');
  grad.addColorStop(1, '#d88ca8');
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = '#b95c80';
  ctx.stroke();

  // 内层细线装饰
  ctx.beginPath();
  ctx.moveTo(10, 0);
  ctx.lineTo(flipper.length - 6, 0);
  ctx.strokeStyle = 'rgba(201, 117, 149, 0.45)';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.stroke();

  // 转轴金属铆钉
  ctx.beginPath();
  ctx.arc(0, 0, 4.4, 0, Math.PI * 2);
  ctx.fillStyle = '#e8c898';
  ctx.fill();
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = '#a06a26';
  ctx.stroke();

  ctx.restore();
}

function drawBall(
  ctx: CanvasRenderingContext2D,
  ball: PinballBall,
  img: HTMLImageElement | null,
): void {
  // 柔和浅粉拖尾
  for (let i = 0; i < ball.trail.length - 1; i += 1) {
    const pt = ball.trail[i];
    const ratio = (i + 1) / ball.trail.length;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, BALL_RADIUS * ratio * 0.62, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(232, 164, 189, ${(ratio * 0.18).toFixed(2)})`;
    ctx.fill();
  }

  // 球体投影
  ctx.beginPath();
  ctx.arc(ball.x + 2, ball.y + 4, BALL_RADIUS, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(61, 42, 77, 0.2)';
  ctx.fill();

  // 干净白底衬托菲比头像
  ctx.beginPath();
  ctx.arc(ball.x, ball.y, BALL_RADIUS, 0, Math.PI * 2);
  ctx.fillStyle = '#fffdf9';
  ctx.fill();

  // 菲比保持正向并随横向速度轻摆，避免高速旋转导致头像看不清
  const gentleTilt = Math.max(-0.24, Math.min(0.24, ball.vx / 1100));
  if (img && img.complete && img.naturalWidth > 0) {
    drawCoverCircleImage(ctx, img, ball.x, ball.y, BALL_RADIUS - 1.5, gentleTilt);
  } else {
    ctx.beginPath();
    ctx.arc(ball.x, ball.y, BALL_RADIUS - 1.5, 0, Math.PI * 2);
    ctx.fillStyle = '#e8a4bd';
    ctx.fill();
  }

  // 左上角通透月牙高光（不遮挡正脸）
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(ball.x - BALL_RADIUS * 0.36, ball.y - BALL_RADIUS * 0.42, 5.2, 2.6, -0.68, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.62)';
  ctx.fill();
  ctx.restore();

  // 双层清亮描边
  ctx.beginPath();
  ctx.arc(ball.x, ball.y, BALL_RADIUS, 0, Math.PI * 2);
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(ball.x, ball.y, BALL_RADIUS + 0.5, 0, Math.PI * 2);
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = '#c97595';
  ctx.stroke();
}

function drawParticlesAndTexts(ctx: CanvasRenderingContext2D, world: PinballWorldState): void {
  for (const p of world.particles) {
    const alpha = Math.max(0, p.life / p.maxLife);
    ctx.save();
    if (p.kind === 'ring') {
      const r = p.size * (0.55 + (1 - alpha) * 0.65);
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.strokeStyle = p.color;
      ctx.globalAlpha = alpha * 0.72;
      ctx.lineWidth = 2.6 * alpha + 0.8;
      ctx.stroke();
    } else {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * alpha + 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  for (const ft of world.floatingTexts) {
    const alpha = Math.min(1, (ft.life / ft.maxLife) * 1.4);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `700 ${Math.round(14 * ft.scale)}px "Playfair Display", "Noto Serif SC", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.strokeText(ft.text, ft.x, ft.y);
    ctx.fillStyle = ft.color;
    ctx.fillText(ft.text, ft.x, ft.y);
    ctx.restore();
  }
}

function drawBanner(
  ctx: CanvasRenderingContext2D,
  world: PinballWorldState,
  labels: PinballBannerLabels,
): void {
  if (!world.banner) return;
  const alpha = Math.min(1, world.banner.timer * 2.2);
  let text = '';
  let bg = 'rgba(255, 249, 244, 0.95)';
  let fg = '#c97595';
  let border = '#e8a4bd';

  switch (world.banner.kind) {
    case 'ball-save':
      text = labels.ballSave;
      break;
    case 'multiball':
      text = labels.multiball;
      bg = 'rgba(255, 245, 214, 0.96)';
      fg = '#9c6215';
      border = '#e2b458';
      break;
    case 'multiplier-up':
      text = labels.multiplierUp(world.multiplier);
      bg = 'rgba(255, 245, 214, 0.96)';
      fg = '#9c6215';
      border = '#e2b458';
      break;
    case 'targets-cleared':
      text = labels.targetsCleared;
      break;
    case 'tilt':
      text = labels.tilt;
      bg = 'rgba(255, 232, 236, 0.96)';
      fg = '#c43e61';
      border = '#d96b88';
      break;
  }

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = '700 15px "Playfair Display", "Noto Serif SC", sans-serif';
  const textW = ctx.measureText(text).width;
  const padX = 18;
  const w = Math.max(120, textW + padX * 2);
  const h = 36;
  const x = TABLE_CX - w / 2;
  const y = 374;

  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 18);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = border;
  ctx.stroke();

  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, TABLE_CX, y + h / 2 + 0.5);
  ctx.restore();
}

export function renderPinballWorld(
  ctx: CanvasRenderingContext2D,
  world: PinballWorldState,
  assets: PinballAssets,
  labels: PinballBannerLabels,
  dpr: number,
): void {
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

  ctx.translate(world.shakeX, world.shakeY);

  drawTableBackground(ctx, world, assets, labels);
  drawRollovers(ctx, world.rollovers);
  drawWallsAndArch(ctx, world);
  drawPlunger(ctx, world);
  drawSlingshots(ctx, world.slingshots);
  drawTargets(ctx, world.targets, assets);
  drawBumpers(ctx, world.bumpers, assets);
  drawFlipper(ctx, world.leftFlipper);
  drawFlipper(ctx, world.rightFlipper);

  for (const ball of world.balls) {
    drawBall(ctx, ball, assets.phoebe);
  }

  drawParticlesAndTexts(ctx, world);
  drawBanner(ctx, world, labels);

  ctx.restore();
}
