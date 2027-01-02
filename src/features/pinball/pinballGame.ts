import { clamp } from '../../lib/random';

export const WORLD_WIDTH = 440;
export const WORLD_HEIGHT = 720;
export const TABLE_LEFT = 16;
export const TABLE_RIGHT = 368;
export const LANE_RIGHT = 424;
export const TABLE_CX = (TABLE_LEFT + TABLE_RIGHT) / 2; // 192
export const ARCH_CX = (TABLE_LEFT + LANE_RIGHT) / 2; // 220
export const ARCH_CY = 220;
export const ARCH_RADIUS = (LANE_RIGHT - TABLE_LEFT) / 2; // 204
export const BALL_RADIUS = 20;
export const MAX_MULTIPLIER = 5;
export const INITIAL_BALLS = 3;
export const BALL_SAVE_DURATION = 6.0;
export const MULTIBALL_SAVE_DURATION = 5.5;
export const COMBO_WINDOW = 2.6;
export const MAX_SCORE_CAP = 999999;
export const PLUNGER_LANE_X = (TABLE_RIGHT + LANE_RIGHT) / 2; // 396
export const PLUNGER_REST_Y = 656;
export const PLUNGER_MAX_PULL = 44;

const GRAVITY = 880;
const MAX_SPEED = 1480;
const SUBSTEPS = 10;
const WALL_RESTITUTION = 0.42;
// 直径 40px 大菲比配套挡板：长度 68、转轴 96/288、静止角 26° → 净漏球间隙 58.8px（1.47× 球径）
const FLIPPER_LENGTH = 68;
const FLIPPER_ROOT_RADIUS = 9.5;
const FLIPPER_TIP_RADIUS = 5.5;
const FLIPPER_UP_SPEED = 22;
const FLIPPER_DOWN_SPEED = 14;
const LEFT_FLIPPER_REST = (26 * Math.PI) / 180;
const LEFT_FLIPPER_ACTIVE = (-30 * Math.PI) / 180;
const RIGHT_FLIPPER_REST = Math.PI - LEFT_FLIPPER_REST;
const RIGHT_FLIPPER_ACTIVE = Math.PI - LEFT_FLIPPER_ACTIVE;
const ONE_WAY_GATE_X = 342;
const ONE_WAY_GATE_TOP_Y = ARCH_CY - Math.sqrt(ARCH_RADIUS * ARCH_RADIUS - (ONE_WAY_GATE_X - ARCH_CX) ** 2);
const ONE_WAY_GATE_BOTTOM_Y = 128;
const TRAIL_SAMPLE_INTERVAL = 1 / 60;

export interface Vec2 {
  x: number;
  y: number;
}

export interface WallSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  restitution?: number;
  slingshotId?: string;
  slingshotKick?: number;
  isOneWayLeft?: boolean;
}

export interface PinballBumper {
  id: string;
  x: number;
  y: number;
  radius: number;
  tier: number; // 对应 merge-tarokiki/1..9.webp
  points: number;
  kickSpeed: number;
  pulse: number; // 0..1 撞击弹性动画
  isMini?: boolean;
}

export interface PinballTarget {
  id: string;
  side: 'left' | 'right';
  x: number;
  y: number;
  radius: number;
  tier: number; // 对应 merge-tarokiki/1..6.webp
  lit: boolean;
  pulse: number;
  cooldown: number;
}

export interface PinballRollover {
  id: string;
  label: string;
  x: number;
  y: number;
  radius: number;
  lit: boolean;
  pulse: number;
  cooldown: number;
}

export interface PinballFlipper {
  side: 'left' | 'right';
  pivotX: number;
  pivotY: number;
  length: number;
  angle: number;
  prevAngle: number;
  angularVelocity: number;
  pressed: boolean;
}

export interface PinballSlingshot {
  id: string;
  side: 'left' | 'right';
  points: [Vec2, Vec2, Vec2];
  pulse: number;
}

export interface PinballBall {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  spin: number;
  inLane: boolean;
  stuckTimer: number;
  trail: Vec2[];
  trailTimer: number;
}

export interface PinballParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  kind: 'spark' | 'ring';
}

export interface PinballFloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  scale: number;
}

export type PinballSoundEvent =
  | { type: 'flipper'; side: 'left' | 'right' }
  | { type: 'launch'; power: number }
  | { type: 'bumper'; combo: number; intensity: number; isMini: boolean }
  | { type: 'target'; litCount: number; cleared: boolean }
  | { type: 'rollover'; litCount: number; levelUp: boolean }
  | { type: 'slingshot' }
  | { type: 'multiball' }
  | { type: 'ballSave' }
  | { type: 'drain'; remainingBalls: number }
  | { type: 'tiltWarning'; tilted: boolean }
  | { type: 'nudge' }
  | { type: 'gameOver' }
  | { type: 'voice'; reason: 'launch' | 'bumper' | 'multiball' | 'drain' | 'nudge' | 'bounce' };

export interface PinballEvent {
  sounds: PinballSoundEvent[];
  scored: number;
  hapticMs: number;
  multiballTriggered: boolean;
  bannerText?: 'ball-save' | 'multiball' | 'multiplier-up' | 'targets-cleared' | 'tilt';
}

export interface PinballWorldState {
  balls: PinballBall[];
  nextBallId: number;
  bumpers: PinballBumper[];
  targets: PinballTarget[];
  rollovers: PinballRollover[];
  slingshots: PinballSlingshot[];
  leftFlipper: PinballFlipper;
  rightFlipper: PinballFlipper;
  walls: WallSegment[];
  particles: PinballParticle[];
  floatingTexts: PinballFloatingText[];
  score: number;
  ballsRemaining: number;
  multiplier: number;
  combo: number;
  comboTimer: number;
  ballSaveTimer: number;
  ballSaveAvailable: boolean;
  multiballActive: boolean;
  plungerCharging: boolean;
  plungerCharge: number; // 0..1
  tiltHeat: number; // 0..3
  tilted: boolean;
  tiltTimer: number;
  shakeIntensity: number;
  shakeX: number;
  shakeY: number;
  voiceCooldown: number;
  banner: { kind: NonNullable<PinballEvent['bannerText']>; timer: number } | null;
  gameOver: boolean;
  elapsedTime: number;
  maxCombo: number;
  targetSetsCleared: number;
}

export interface PinballInput {
  leftFlipper: boolean;
  rightFlipper: boolean;
  plungerHeld: boolean;
}

function createStaticWalls(): WallSegment[] {
  return [
    // 左外墙（接到左下导流坡面）
    { x1: TABLE_LEFT, y1: ARCH_CY, x2: TABLE_LEFT, y2: 558, restitution: WALL_RESTITUTION },
    // 左下导流坡面直通左挡板转轴附近
    { x1: TABLE_LEFT, y1: 558, x2: 96, y2: 622, restitution: 0.25 },
    // 右下导流坡面直通右挡板转轴附近
    { x1: TABLE_RIGHT, y1: 558, x2: 288, y2: 622, restitution: 0.25 },
    // 发射道外右墙
    { x1: LANE_RIGHT, y1: ARCH_CY, x2: LANE_RIGHT, y2: 702, restitution: 0.3 },
    // 发射道底部
    { x1: TABLE_RIGHT, y1: 702, x2: LANE_RIGHT, y2: 702, restitution: 0.1 },
    // 发射道分隔墙
    { x1: TABLE_RIGHT, y1: ARCH_CY, x2: TABLE_RIGHT, y2: 702, restitution: WALL_RESTITUTION },
    // 右上内斜导墙（与拱顶之间留出 71.5px 出口通道）
    { x1: TABLE_RIGHT, y1: ARCH_CY, x2: ONE_WAY_GATE_X, y2: ONE_WAY_GATE_BOTTOM_Y, restitution: WALL_RESTITUTION },
    // 单向门：仅允许球从发射道向左飞入主桌，阻挡主桌球回流
    {
      x1: ONE_WAY_GATE_X,
      y1: ONE_WAY_GATE_TOP_Y,
      x2: ONE_WAY_GATE_X,
      y2: ONE_WAY_GATE_BOTTOM_Y,
      restitution: 0.45,
      isOneWayLeft: true,
    },
    // 上部星轨 K·I·K·I 4 通道隔板（宽度均为 52px，居中于 x=192，适配直径 40px 大菲比）
    { x1: 88, y1: 112, x2: 88, y2: 156, restitution: 0.5 },
    { x1: 140, y1: 112, x2: 140, y2: 156, restitution: 0.5 },
    { x1: 192, y1: 112, x2: 192, y2: 156, restitution: 0.5 },
    { x1: 244, y1: 112, x2: 244, y2: 156, restitution: 0.5 },
    { x1: 296, y1: 112, x2: 296, y2: 156, restitution: 0.5 },
    // 左侧 Slingshot 三角形（左距外墙 52px，底距斜坡 72px）
    { x1: 68, y1: 470, x2: 68, y2: 526, restitution: 0.4 },
    { x1: 68, y1: 526, x2: 110, y2: 554, restitution: 0.4 },
    {
      x1: 68,
      y1: 470,
      x2: 110,
      y2: 554,
      restitution: 0.9,
      slingshotId: 'sling-left',
      slingshotKick: 520,
    },
    // 右侧 Slingshot 三角形
    { x1: 316, y1: 470, x2: 316, y2: 526, restitution: 0.4 },
    { x1: 316, y1: 526, x2: 274, y2: 554, restitution: 0.4 },
    {
      x1: 316,
      y1: 470,
      x2: 274,
      y2: 554,
      restitution: 0.9,
      slingshotId: 'sling-right',
      slingshotKick: 520,
    },
  ];
}

function createInitialBumpers(): PinballBumper[] {
  return [
    {
      id: 'b-7',
      x: 126,
      y: 244,
      radius: 28,
      tier: 7,
      points: 50,
      kickSpeed: 540,
      pulse: 0,
    },
    {
      id: 'b-8',
      x: 258,
      y: 244,
      radius: 28,
      tier: 8,
      points: 50,
      kickSpeed: 540,
      pulse: 0,
    },
    {
      id: 'b-9',
      x: TABLE_CX,
      y: 338,
      radius: 31,
      tier: 9,
      points: 80,
      kickSpeed: 580,
      pulse: 0,
    },
    // 两侧小星光弹柱贴合左右墙，避开 K·I·K·I 外侧隔板且杜绝背面夹球
    {
      id: 'mini-l',
      x: TABLE_LEFT + 10,
      y: 206,
      radius: 10,
      tier: 0,
      points: 15,
      kickSpeed: 420,
      pulse: 0,
      isMini: true,
    },
    {
      id: 'mini-r',
      x: 352,
      y: 206,
      radius: 10,
      tier: 0,
      points: 15,
      kickSpeed: 420,
      pulse: 0,
      isMini: true,
    },
  ];
}

function createInitialTargets(): PinballTarget[] {
  // 靶标圆边无缝贴合左右墙（TABLE_LEFT=16, TABLE_RIGHT=368），杜绝球钻进靶标背面卡死刷分
  return [
    { id: 't-1', side: 'left', x: TABLE_LEFT + 17, y: 286, radius: 17, tier: 1, lit: false, pulse: 0, cooldown: 0 },
    { id: 't-2', side: 'left', x: TABLE_LEFT + 17, y: 338, radius: 17, tier: 2, lit: false, pulse: 0, cooldown: 0 },
    { id: 't-3', side: 'left', x: TABLE_LEFT + 17, y: 390, radius: 17, tier: 3, lit: false, pulse: 0, cooldown: 0 },
    { id: 't-4', side: 'right', x: TABLE_RIGHT - 17, y: 286, radius: 17, tier: 4, lit: false, pulse: 0, cooldown: 0 },
    { id: 't-5', side: 'right', x: TABLE_RIGHT - 17, y: 338, radius: 17, tier: 5, lit: false, pulse: 0, cooldown: 0 },
    { id: 't-6', side: 'right', x: TABLE_RIGHT - 17, y: 390, radius: 17, tier: 6, lit: false, pulse: 0, cooldown: 0 },
  ];
}

function createInitialRollovers(): PinballRollover[] {
  return [
    { id: 'r-0', label: 'K', x: 114, y: 134, radius: 14, lit: false, pulse: 0, cooldown: 0 },
    { id: 'r-1', label: 'I', x: 166, y: 134, radius: 14, lit: false, pulse: 0, cooldown: 0 },
    { id: 'r-2', label: 'K', x: 218, y: 134, radius: 14, lit: false, pulse: 0, cooldown: 0 },
    { id: 'r-3', label: 'I', x: 270, y: 134, radius: 14, lit: false, pulse: 0, cooldown: 0 },
  ];
}

function createInitialSlingshots(): PinballSlingshot[] {
  return [
    {
      id: 'sling-left',
      side: 'left',
      points: [
        { x: 68, y: 470 },
        { x: 68, y: 526 },
        { x: 110, y: 554 },
      ],
      pulse: 0,
    },
    {
      id: 'sling-right',
      side: 'right',
      points: [
        { x: 316, y: 470 },
        { x: 316, y: 526 },
        { x: 274, y: 554 },
      ],
      pulse: 0,
    },
  ];
}

function spawnBallInLane(world: PinballWorldState): PinballBall {
  const ball: PinballBall = {
    id: world.nextBallId++,
    x: PLUNGER_LANE_X,
    y: PLUNGER_REST_Y - BALL_RADIUS - 2,
    vx: 0,
    vy: 0,
    angle: 0,
    spin: 0,
    inLane: true,
    stuckTimer: 0,
    trail: [],
    trailTimer: 0,
  };
  world.balls.push(ball);
  return ball;
}

function spawnMultiball(world: PinballWorldState): void {
  const ball: PinballBall = {
    id: world.nextBallId++,
    x: TABLE_CX + (Math.random() > 0.5 ? 24 : -24),
    y: 162,
    vx: (Math.random() > 0.5 ? 1 : -1) * (160 + Math.random() * 120),
    vy: -240,
    angle: 0,
    spin: 0,
    inLane: false,
    stuckTimer: 0,
    trail: [],
    trailTimer: 0,
  };
  world.balls.push(ball);
  world.multiballActive = true;
  world.ballSaveTimer = Math.max(world.ballSaveTimer, MULTIBALL_SAVE_DURATION);
  addRingParticle(world, ball.x, ball.y, '#e8a4bd', 46);
  addSparkBurst(world, ball.x, ball.y, '#e8c898', 16);
}

export function createInitialPinballWorld(): PinballWorldState {
  const world: PinballWorldState = {
    balls: [],
    nextBallId: 1,
    bumpers: createInitialBumpers(),
    targets: createInitialTargets(),
    rollovers: createInitialRollovers(),
    slingshots: createInitialSlingshots(),
    leftFlipper: {
      side: 'left',
      pivotX: 96,
      pivotY: 622,
      length: FLIPPER_LENGTH,
      angle: LEFT_FLIPPER_REST,
      prevAngle: LEFT_FLIPPER_REST,
      angularVelocity: 0,
      pressed: false,
    },
    rightFlipper: {
      side: 'right',
      pivotX: 288,
      pivotY: 622,
      length: FLIPPER_LENGTH,
      angle: RIGHT_FLIPPER_REST,
      prevAngle: RIGHT_FLIPPER_REST,
      angularVelocity: 0,
      pressed: false,
    },
    walls: createStaticWalls(),
    particles: [],
    floatingTexts: [],
    score: 0,
    ballsRemaining: INITIAL_BALLS,
    multiplier: 1,
    combo: 0,
    comboTimer: 0,
    ballSaveTimer: 0,
    ballSaveAvailable: true,
    multiballActive: false,
    plungerCharging: false,
    plungerCharge: 0,
    tiltHeat: 0,
    tilted: false,
    tiltTimer: 0,
    shakeIntensity: 0,
    shakeX: 0,
    shakeY: 0,
    voiceCooldown: 0,
    banner: null,
    gameOver: false,
    elapsedTime: 0,
    maxCombo: 0,
    targetSetsCleared: 0,
  };
  spawnBallInLane(world);
  return world;
}

export function hasBallReadyToLaunch(world: PinballWorldState): boolean {
  return world.balls.some((b) => b.inLane && b.y > PLUNGER_REST_Y - 110 && b.vy > -120);
}

function addScore(
  world: PinballWorldState,
  event: PinballEvent,
  basePoints: number,
  x: number,
  y: number,
  color = '#c97595',
  labelPrefix = '+',
  scale = 1,
): number {
  const gained = Math.round(basePoints * world.multiplier);
  world.score = Math.min(MAX_SCORE_CAP, world.score + gained);
  event.scored += gained;
  world.floatingTexts.push({
    x,
    y,
    text: `${labelPrefix}${gained}`,
    color,
    life: 0.85,
    maxLife: 0.85,
    scale,
  });
  if (world.floatingTexts.length > 24) {
    world.floatingTexts.shift();
  }
  return gained;
}

function addRingParticle(world: PinballWorldState, x: number, y: number, color: string, size = 34): void {
  world.particles.push({
    x,
    y,
    vx: 0,
    vy: 0,
    life: 0.36,
    maxLife: 0.36,
    size,
    color,
    kind: 'ring',
  });
}

function addSparkBurst(world: PinballWorldState, x: number, y: number, color: string, count = 8): void {
  for (let i = 0; i < count; i += 1) {
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
    const speed = 70 + Math.random() * 170;
    world.particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 0.35 + Math.random() * 0.2,
      maxLife: 0.55,
      size: 2.5 + Math.random() * 2.5,
      color,
      kind: 'spark',
    });
  }
  if (world.particles.length > 110) {
    world.particles.splice(0, world.particles.length - 110);
  }
}

function maybeEmitVoice(
  world: PinballWorldState,
  event: PinballEvent,
  reason: 'launch' | 'bumper' | 'multiball' | 'drain' | 'nudge' | 'bounce',
): void {
  // 极短防抖仅防止同一物理帧多个子步重复炸音，语音本体支持无限制并行叠播
  if (world.voiceCooldown > 0 && (reason === 'bumper' || reason === 'bounce')) return;
  event.sounds.push({ type: 'voice', reason });
  world.voiceCooldown = reason === 'bounce' ? 0.1 : 0.08;
}

export function cycleRolloverLanes(world: PinballWorldState, direction: -1 | 1): void {
  const states = world.rollovers.map((r) => r.lit);
  const len = states.length;
  for (let i = 0; i < len; i += 1) {
    const srcIdx = (i - direction + len) % len;
    world.rollovers[i].lit = states[srcIdx];
  }
}

export function cancelPlungerCharge(world: PinballWorldState): void {
  world.plungerCharging = false;
  world.plungerCharge = 0;
}

export function launchPlunger(world: PinballWorldState, powerOverride?: number): PinballEvent {
  const event: PinballEvent = {
    sounds: [],
    scored: 0,
    hapticMs: 0,
    multiballTriggered: false,
  };
  const readyBall = world.balls.find((b) => b.inLane && b.y > PLUNGER_REST_Y - 110 && b.vy > -120);
  const rawPower = powerOverride ?? world.plungerCharge;
  const power = clamp(rawPower, 0, 1);
  world.plungerCharging = false;
  world.plungerCharge = 0;

  if (!readyBall || world.gameOver) return event;

  // 1082 ~ 1212 px/s 与发射道 25% / 50% / 75% 刻度线精准对应：RIGHT → I₂ → K₂ → I₁ → K₁
  const speed = 1082 + power * 130 + (Math.random() - 0.5) * 6;
  readyBall.vy = -speed;
  readyBall.vx = -4 + (Math.random() - 0.5) * 2;
  readyBall.spin = (Math.random() - 0.5) * 8;
  // 每颗正式球仅享 1 次开局 BALL SAVE，防止免费重发后循环续命刷分
  if (world.ballSaveAvailable && world.ballSaveTimer <= 0 && !world.multiballActive) {
    world.ballSaveTimer = BALL_SAVE_DURATION;
    world.ballSaveAvailable = false;
  }
  event.sounds.push({ type: 'launch', power });
  maybeEmitVoice(world, event, 'launch');
  event.hapticMs = 16;
  world.shakeIntensity = Math.max(world.shakeIntensity, 2.5);
  addSparkBurst(world, readyBall.x, readyBall.y + BALL_RADIUS, '#e8c898', 8);
  return event;
}

export function nudgeTable(world: PinballWorldState, direction: 'left' | 'right' | 'up'): PinballEvent {
  const event: PinballEvent = {
    sounds: [],
    scored: 0,
    hapticMs: 0,
    multiballTriggered: false,
  };
  if (world.gameOver || world.tilted) return event;

  world.tiltHeat += 1.05;
  world.shakeIntensity = Math.max(world.shakeIntensity, direction === 'up' ? 6 : 5);

  if (world.tiltHeat >= 3.0) {
    world.tilted = true;
    world.tiltTimer = 2.6;
    world.leftFlipper.pressed = false;
    world.rightFlipper.pressed = false;
    world.banner = { kind: 'tilt', timer: 2.0 };
    event.bannerText = 'tilt';
    event.sounds.push({ type: 'tiltWarning', tilted: true });
    event.hapticMs = 40;
    return event;
  }

  for (const ball of world.balls) {
    if (ball.inLane) continue;
    if (direction === 'left') {
      ball.vx -= 120;
      ball.vy -= 45;
    } else if (direction === 'right') {
      ball.vx += 120;
      ball.vy -= 45;
    } else {
      ball.vy -= 130;
    }
  }
  event.sounds.push({ type: 'nudge' });
  maybeEmitVoice(world, event, 'nudge');
  event.hapticMs = 18;
  if (world.tiltHeat >= 2.0) {
    event.sounds.push({ type: 'tiltWarning', tilted: false });
  }
  return event;
}

function closestPointOnSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): Vec2 {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return { x: x1, y: y1 };
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / lenSq, 0, 1);
  return { x: x1 + dx * t, y: y1 + dy * t };
}

function resolveBallWallCollision(
  world: PinballWorldState,
  ball: PinballBall,
  wall: WallSegment,
  event: PinballEvent,
): void {
  if (wall.isOneWayLeft) {
    // 仍在发射道且向左入桌（或尚在门右侧）时放行，避免出膛被误挡
    if (ball.inLane && (ball.vx <= 0 || ball.x >= wall.x1)) {
      return;
    }
    // 已进入主桌的球若因挤压越至门线右侧，直接以向左方向挡回，防止回流发射道
    if (
      !ball.inLane &&
      ball.x >= wall.x1 &&
      ball.y >= wall.y1 - BALL_RADIUS &&
      ball.y <= wall.y2 + BALL_RADIUS
    ) {
      ball.x = wall.x1 - BALL_RADIUS;
      if (ball.vx > 0) {
        ball.vx = -ball.vx * (wall.restitution ?? WALL_RESTITUTION);
      }
      return;
    }
  }

  const closest = closestPointOnSegment(ball.x, ball.y, wall.x1, wall.y1, wall.x2, wall.y2);
  let dx = ball.x - closest.x;
  let dy = ball.y - closest.y;
  let dist = Math.hypot(dx, dy);
  if (dist >= BALL_RADIUS) return;

  if (dist < 1e-5) {
    // 防止球心与线段重合产生 NaN 法线
    const wx = wall.x2 - wall.x1;
    const wy = wall.y2 - wall.y1;
    const wl = Math.hypot(wx, wy) || 1;
    dx = -wy / wl;
    dy = wx / wl;
    dist = 1;
  }

  const nx = dx / dist;
  const ny = dy / dist;

  const overlap = BALL_RADIUS - dist;
  ball.x += nx * overlap;
  ball.y += ny * overlap;

  const vn = ball.vx * nx + ball.vy * ny;
  if (vn >= 0) return;

  const e = wall.restitution ?? WALL_RESTITUTION;
  ball.vx -= (1 + e) * vn * nx;
  ball.vy -= (1 + e) * vn * ny;

  // 切向微弱摩擦形成滚转感
  const tx = -ny;
  const ty = nx;
  const vt = ball.vx * tx + ball.vy * ty;
  ball.spin = clamp(vt / BALL_RADIUS, -22, 22);

  if (wall.slingshotId && wall.slingshotKick) {
    const sling = world.slingshots.find((s) => s.id === wall.slingshotId);
    if (sling && !world.tilted) {
      ball.vx = nx * wall.slingshotKick + (Math.random() - 0.5) * 30;
      ball.vy = ny * wall.slingshotKick - 110;
      sling.pulse = 1;
      world.combo = Math.min(99, world.combo + 1);
      world.maxCombo = Math.max(world.maxCombo, world.combo);
      world.comboTimer = COMBO_WINDOW;
      world.shakeIntensity = Math.max(world.shakeIntensity, 2.8);
      addScore(world, event, 25, closest.x, closest.y - 8, '#b89ac4');
      addSparkBurst(world, closest.x, closest.y, '#e8a4bd', 6);
      event.sounds.push({ type: 'slingshot' });
      maybeEmitVoice(world, event, 'bounce');
      event.hapticMs = Math.max(event.hapticMs, 10);
    }
  } else if (Math.abs(vn) > 160 && !ball.inLane) {
    maybeEmitVoice(world, event, 'bounce');
  }
}

function resolveBallArchCollision(
  world: PinballWorldState,
  ball: PinballBall,
  event: PinballEvent,
): void {
  // 拱顶圆弧（上半圆 y <= ARCH_CY）
  if (ball.y > ARCH_CY) return;
  const dx = ball.x - ARCH_CX;
  const dy = ball.y - ARCH_CY;
  const dist = Math.hypot(dx, dy);
  const maxDist = ARCH_RADIUS - BALL_RADIUS;
  if (dist <= maxDist) return;

  const nx = dx / (dist || 1);
  const ny = dy / (dist || 1);
  ball.x = ARCH_CX + nx * maxDist;
  ball.y = ARCH_CY + ny * maxDist;

  const vn = ball.vx * nx + ball.vy * ny;
  if (vn > 0) {
    ball.vx -= (1 + 0.36) * vn * nx;
    ball.vy -= (1 + 0.36) * vn * ny;
    if (vn > 180 && !ball.inLane) {
      maybeEmitVoice(world, event, 'bounce');
    }
  }
}

function resolveBallFlipperCollision(
  world: PinballWorldState,
  ball: PinballBall,
  flipper: PinballFlipper,
  event: PinballEvent,
): void {
  const cos = Math.cos(flipper.angle);
  const sin = Math.sin(flipper.angle);
  const tipX = flipper.pivotX + cos * flipper.length;
  const tipY = flipper.pivotY + sin * flipper.length;

  const dx = tipX - flipper.pivotX;
  const dy = tipY - flipper.pivotY;
  const lenSq = dx * dx + dy * dy;
  const t = clamp(((ball.x - flipper.pivotX) * dx + (ball.y - flipper.pivotY) * dy) / lenSq, 0, 1);

  const cx = flipper.pivotX + dx * t;
  const cy = flipper.pivotY + dy * t;
  const flipperR = FLIPPER_ROOT_RADIUS + (FLIPPER_TIP_RADIUS - FLIPPER_ROOT_RADIUS) * t;
  const minDist = BALL_RADIUS + flipperR;

  let nx = ball.x - cx;
  let ny = ball.y - cy;
  const dist = Math.hypot(nx, ny);
  if (dist >= minDist) return;

  if (dist < 1e-5) {
    nx = 0;
    ny = -1;
  } else {
    nx /= dist;
    ny /= dist;
  }

  const overlap = minDist - dist;
  ball.x += nx * overlap;
  ball.y += ny * overlap;

  // 计算挡板接触点因角速度产生的线速度
  const rx = cx - flipper.pivotX;
  const ry = cy - flipper.pivotY;
  const fvx = -flipper.angularVelocity * ry;
  const fvy = flipper.angularVelocity * rx;

  const rvx = ball.vx - fvx;
  const rvy = ball.vy - fvy;
  const vn = rvx * nx + rvy * ny;
  if (vn >= 0) return;

  const isStrikingUp =
    (flipper.side === 'left' && flipper.angularVelocity < -0.5) ||
    (flipper.side === 'right' && flipper.angularVelocity > 0.5);

  const restitution = isStrikingUp ? 0.55 : 0.28;
  ball.vx -= (1 + restitution) * vn * nx;
  ball.vy -= (1 + restitution) * vn * ny;

  if (isStrikingUp) {
    // 挥动瞬间补充少量额外向上冲量，确保末端击球也能干脆送上顶部星轨
    const leverBoost = 0.6 + t * 0.65;
    ball.vy -= 140 * leverBoost;
    ball.vx += (flipper.side === 'left' ? 1 : -1) * 28 * leverBoost;
    maybeEmitVoice(world, event, 'bounce');
  } else if (Math.abs(vn) > 130) {
    maybeEmitVoice(world, event, 'bounce');
  }
  ball.spin = clamp((ball.vx * ny - ball.vy * nx) / BALL_RADIUS, -26, 26);
}

function resolveBallBumperCollision(
  world: PinballWorldState,
  ball: PinballBall,
  bumper: PinballBumper,
  event: PinballEvent,
): void {
  const dx = ball.x - bumper.x;
  const dy = ball.y - bumper.y;
  const dist = Math.hypot(dx, dy);
  const minDist = BALL_RADIUS + bumper.radius;
  if (dist >= minDist) return;

  const nx = dist < 1e-5 ? 0 : dx / dist;
  const ny = dist < 1e-5 ? -1 : dy / dist;
  ball.x = bumper.x + nx * minDist;
  ball.y = bumper.y + ny * minDist;

  if (world.tilted) {
    const vn = ball.vx * nx + ball.vy * ny;
    if (vn < 0) {
      ball.vx -= 1.3 * vn * nx;
      ball.vy -= 1.3 * vn * ny;
    }
    return;
  }

  const speedOut = Math.max(bumper.kickSpeed, Math.hypot(ball.vx, ball.vy) * 0.92);
  ball.vx = nx * speedOut + (Math.random() - 0.5) * 22;
  ball.vy = ny * speedOut + (Math.random() - 0.5) * 22;
  ball.spin = clamp((nx * ball.vy - ny * ball.vx) / 24, -24, 24);

  bumper.pulse = 1;
  world.combo = Math.min(99, world.combo + 1);
  world.maxCombo = Math.max(world.maxCombo, world.combo);
  world.comboTimer = COMBO_WINDOW;
  world.shakeIntensity = Math.max(world.shakeIntensity, bumper.isMini ? 1.8 : 3.6);

  const color = bumper.tier === 9 ? '#d49a42' : bumper.isMini ? '#b4d4e0' : '#c97595';
  addScore(world, event, bumper.points, bumper.x, bumper.y - bumper.radius - 6, color);
  addRingParticle(world, bumper.x, bumper.y, color, bumper.radius * 2.1);
  addSparkBurst(world, bumper.x + nx * bumper.radius, bumper.y + ny * bumper.radius, '#f7d88b', bumper.isMini ? 5 : 9);

  event.sounds.push({
    type: 'bumper',
    combo: world.combo,
    intensity: bumper.tier === 9 ? 1.2 : 1,
    isMini: Boolean(bumper.isMini),
  });
  event.hapticMs = Math.max(event.hapticMs, bumper.isMini ? 6 : 12);
  if (!bumper.isMini) {
    maybeEmitVoice(world, event, 'bumper');
  } else {
    maybeEmitVoice(world, event, 'bounce');
  }
}

function resolveBallTargetCollision(
  world: PinballWorldState,
  ball: PinballBall,
  target: PinballTarget,
  event: PinballEvent,
): void {
  const dx = ball.x - target.x;
  const dy = ball.y - target.y;
  const dist = Math.hypot(dx, dy);
  const minDist = BALL_RADIUS + target.radius;
  if (dist >= minDist) return;

  const nx = dist < 1e-5 ? (target.side === 'left' ? 1 : -1) : dx / dist;
  const ny = dist < 1e-5 ? 0 : dy / dist;
  ball.x = target.x + nx * minDist;
  ball.y = target.y + ny * minDist;

  const vn = ball.vx * nx + ball.vy * ny;
  if (vn < 0) {
    const kick = target.lit ? 0.65 : 0.9;
    ball.vx -= (1 + kick) * vn * nx;
    ball.vy -= (1 + kick) * vn * ny;
  }
  if (world.tilted) return;

  if (!target.lit) {
    target.lit = true;
    target.cooldown = 0.25;
    target.pulse = 1;
    world.combo = Math.min(99, world.combo + 1);
    world.maxCombo = Math.max(world.maxCombo, world.combo);
    world.comboTimer = COMBO_WINDOW;
    addScore(world, event, 100, target.x, target.y - 18, '#c97595');
    addSparkBurst(world, target.x, target.y, '#e8a4bd', 10);

    // 靶标击中也随机叠播菲比语音
    maybeEmitVoice(world, event, 'bumper');
    const litCount = world.targets.filter((t) => t.lit).length;
    if (litCount === world.targets.length) {
      world.targetSetsCleared += 1;
      for (const t of world.targets) {
        t.lit = false;
        t.pulse = 1;
      }
      world.multiplier = Math.min(MAX_MULTIPLIER, world.multiplier + 1);
      if (!world.multiballActive && world.balls.length < 2) {
        addScore(world, event, 500, TABLE_CX, 210, '#d49a42', '✦ +', 1.25);
        spawnMultiball(world);
        world.banner = { kind: 'multiball', timer: 2.3 };
        event.bannerText = 'multiball';
        event.multiballTriggered = true;
        event.sounds.push({ type: 'multiball' });
        maybeEmitVoice(world, event, 'multiball');
      } else {
        addScore(world, event, 750, TABLE_CX, 210, '#d49a42', '★ +', 1.25);
        world.banner = { kind: 'targets-cleared', timer: 1.9 };
        event.bannerText = 'targets-cleared';
      }
      event.sounds.push({ type: 'target', litCount, cleared: true });
      event.hapticMs = Math.max(event.hapticMs, 26);
    } else {
      event.sounds.push({ type: 'target', litCount, cleared: false });
      event.hapticMs = Math.max(event.hapticMs, 10);
    }
  } else if (target.cooldown <= 0) {
    target.cooldown = 0.25;
    target.pulse = 0.65;
    addScore(world, event, 15, target.x, target.y - 14, '#7e6c8c');
    maybeEmitVoice(world, event, 'bounce');
  }
}

function resolveBallRollover(
  world: PinballWorldState,
  ball: PinballBall,
  rollover: PinballRollover,
  event: PinballEvent,
): void {
  if (rollover.cooldown > 0 || world.tilted) return;
  const dist = Math.hypot(ball.x - rollover.x, ball.y - rollover.y);
  if (dist > rollover.radius + BALL_RADIUS * 0.6) return;

  rollover.cooldown = 0.45;
  rollover.pulse = 1;
  const wasLit = rollover.lit;
  rollover.lit = true;

  addScore(world, event, wasLit ? 15 : 60, rollover.x, rollover.y - 12, '#7d9cb8');
  addSparkBurst(world, rollover.x, rollover.y, '#b4d4e0', wasLit ? 4 : 8);
  maybeEmitVoice(world, event, 'bounce');

  const litCount = world.rollovers.filter((r) => r.lit).length;
  if (litCount === world.rollovers.length) {
    for (const r of world.rollovers) {
      r.lit = false;
      r.pulse = 1;
    }
    if (world.multiplier < MAX_MULTIPLIER) {
      world.multiplier += 1;
      addScore(world, event, 250, TABLE_CX, 160, '#d49a42', `×${world.multiplier} +`, 1.2);
      world.banner = { kind: 'multiplier-up', timer: 1.8 };
      event.bannerText = 'multiplier-up';
    } else if (!world.multiballActive && world.balls.length < 2) {
      addScore(world, event, 800, TABLE_CX, 160, '#d49a42', '✦ +', 1.25);
      spawnMultiball(world);
      world.banner = { kind: 'multiball', timer: 2.3 };
      event.bannerText = 'multiball';
      event.multiballTriggered = true;
      event.sounds.push({ type: 'multiball' });
      maybeEmitVoice(world, event, 'multiball');
    } else {
      addScore(world, event, 650, TABLE_CX, 160, '#d49a42', '★ +', 1.2);
    }
    event.sounds.push({ type: 'rollover', litCount, levelUp: true });
    event.hapticMs = Math.max(event.hapticMs, 20);
  } else {
    event.sounds.push({ type: 'rollover', litCount, levelUp: false });
  }
}

function resolveBallBallCollisions(balls: PinballBall[]): void {
  const minDist = BALL_RADIUS * 2;
  for (let i = 0; i < balls.length; i += 1) {
    for (let j = i + 1; j < balls.length; j += 1) {
      const a = balls[i];
      const b = balls[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      if (dist >= minDist || dist < 1e-5) continue;

      const nx = dx / dist;
      const ny = dy / dist;
      const overlap = (minDist - dist) * 0.5;
      a.x -= nx * overlap;
      a.y -= ny * overlap;
      b.x += nx * overlap;
      b.y += ny * overlap;

      const rvx = b.vx - a.vx;
      const rvy = b.vy - a.vy;
      const vn = rvx * nx + rvy * ny;
      if (vn >= 0) continue;

      const jImp = -0.85 * vn;
      a.vx -= jImp * nx;
      a.vy -= jImp * ny;
      b.vx += jImp * nx;
      b.vy += jImp * ny;
    }
  }
}

function updateFlipper(flipper: PinballFlipper, pressed: boolean, subDt: number): void {
  flipper.prevAngle = flipper.angle;
  flipper.pressed = pressed;
  const target =
    flipper.side === 'left'
      ? pressed
        ? LEFT_FLIPPER_ACTIVE
        : LEFT_FLIPPER_REST
      : pressed
        ? RIGHT_FLIPPER_ACTIVE
        : RIGHT_FLIPPER_REST;
  const speed = pressed ? FLIPPER_UP_SPEED : FLIPPER_DOWN_SPEED;
  const diff = target - flipper.angle;
  const maxStep = speed * subDt;
  if (Math.abs(diff) <= maxStep) {
    flipper.angle = target;
  } else {
    flipper.angle += Math.sign(diff) * maxStep;
  }
  flipper.angularVelocity = subDt > 1e-6 ? (flipper.angle - flipper.prevAngle) / subDt : 0;
}

export function stepPinballWorld(
  world: PinballWorldState,
  input: PinballInput,
  dt: number,
): PinballEvent {
  const event: PinballEvent = {
    sounds: [],
    scored: 0,
    hapticMs: 0,
    multiballTriggered: false,
  };
  if (world.gameOver) return event;

  const clampedDt = clamp(dt, 0, 0.05);
  world.elapsedTime += clampedDt;

  // 衰减各类动画与计时器
  if (world.voiceCooldown > 0) world.voiceCooldown = Math.max(0, world.voiceCooldown - clampedDt);
  if (world.comboTimer > 0) {
    world.comboTimer = Math.max(0, world.comboTimer - clampedDt);
    if (world.comboTimer === 0) world.combo = 0;
  }
  if (world.ballSaveTimer > 0 && !hasBallReadyToLaunch(world)) {
    world.ballSaveTimer = Math.max(0, world.ballSaveTimer - clampedDt);
  }
  if (world.tiltHeat > 0) {
    world.tiltHeat = Math.max(0, world.tiltHeat - clampedDt * 0.42);
  }
  if (world.tilted) {
    world.tiltTimer = Math.max(0, world.tiltTimer - clampedDt);
    if (world.tiltTimer === 0) {
      world.tilted = false;
      world.tiltHeat = 0;
    }
  }
  if (world.banner) {
    world.banner.timer -= clampedDt;
    if (world.banner.timer <= 0) world.banner = null;
  }
  if (world.shakeIntensity > 0.1) {
    world.shakeX = (Math.random() - 0.5) * 2 * world.shakeIntensity;
    world.shakeY = (Math.random() - 0.5) * 2 * world.shakeIntensity;
    world.shakeIntensity *= Math.pow(0.001, clampedDt);
  } else {
    world.shakeIntensity = 0;
    world.shakeX = 0;
    world.shakeY = 0;
  }

  for (const b of world.bumpers) b.pulse = Math.max(0, b.pulse - clampedDt * 4.5);
  for (const t of world.targets) {
    t.pulse = Math.max(0, t.pulse - clampedDt * 3.8);
    t.cooldown = Math.max(0, t.cooldown - clampedDt);
  }
  for (const s of world.slingshots) s.pulse = Math.max(0, s.pulse - clampedDt * 5.2);
  for (const r of world.rollovers) {
    r.pulse = Math.max(0, r.pulse - clampedDt * 3.5);
    r.cooldown = Math.max(0, r.cooldown - clampedDt);
  }

  // 粒子与飘字
  for (let i = world.particles.length - 1; i >= 0; i -= 1) {
    const p = world.particles[i];
    p.life -= clampedDt;
    if (p.life <= 0) {
      world.particles.splice(i, 1);
      continue;
    }
    p.x += p.vx * clampedDt;
    p.y += p.vy * clampedDt;
    if (p.kind === 'spark') {
      p.vy += 260 * clampedDt;
      p.vx *= 0.96;
    }
  }
  for (let i = world.floatingTexts.length - 1; i >= 0; i -= 1) {
    const ft = world.floatingTexts[i];
    ft.life -= clampedDt;
    ft.y -= 34 * clampedDt;
    if (ft.life <= 0) {
      world.floatingTexts.splice(i, 1);
    }
  }

  // 发射弹簧蓄力（约 1.14 秒蓄满，便于玩家精准控力打 Skill Shot）
  const hasLaneBall = hasBallReadyToLaunch(world);
  if (input.plungerHeld && hasLaneBall) {
    world.plungerCharging = true;
    world.plungerCharge = clamp(world.plungerCharge + clampedDt * 0.88, 0, 1);
  }

  // 挡板按下瞬间音效 + 星轨移灯（Lane Change）
  const leftPressed = !world.tilted && input.leftFlipper;
  const rightPressed = !world.tilted && input.rightFlipper;
  if (leftPressed && !world.leftFlipper.pressed) {
    event.sounds.push({ type: 'flipper', side: 'left' });
    cycleRolloverLanes(world, -1);
  }
  if (rightPressed && !world.rightFlipper.pressed) {
    event.sounds.push({ type: 'flipper', side: 'right' });
    cycleRolloverLanes(world, 1);
  }

  const subDt = clampedDt / SUBSTEPS;
  for (let step = 0; step < SUBSTEPS; step += 1) {
    updateFlipper(world.leftFlipper, leftPressed, subDt);
    updateFlipper(world.rightFlipper, rightPressed, subDt);

    for (const ball of world.balls) {
      ball.vy += GRAVITY * subDt;
      // 极轻空气阻力防止无限加速
      const drag = Math.pow(0.996, subDt * 60);
      ball.vx *= drag;
      ball.vy *= drag;

      const speed = Math.hypot(ball.vx, ball.vy);
      if (speed > MAX_SPEED) {
        const s = MAX_SPEED / speed;
        ball.vx *= s;
        ball.vy *= s;
      }

      ball.x += ball.vx * subDt;
      ball.y += ball.vy * subDt;
      ball.angle += ball.spin * subDt;

      // 发射道内的弹簧顶托；蓄力下拉时让球稳稳贴合顶头，避免向下追赶导致误判不可发射
      if (ball.inLane && ball.x > TABLE_RIGHT + 2) {
        const plungerTop = PLUNGER_REST_Y + world.plungerCharge * PLUNGER_MAX_PULL;
        if (ball.y + BALL_RADIUS > plungerTop) {
          ball.y = plungerTop - BALL_RADIUS;
          if (ball.vy > 0) ball.vy = -ball.vy * 0.08;
          ball.vx *= 0.6;
        } else if (world.plungerCharging && ball.y > PLUNGER_REST_Y - 110 && ball.vy >= -40) {
          ball.y = plungerTop - BALL_RADIUS;
          ball.vy = 0;
          ball.vx = 0;
        }
      }

      // 整球完全越过单向门左侧后才标记进入主桌，避免穿越途中提前关门弹飞
      if (ball.inLane && ball.x < ONE_WAY_GATE_X - BALL_RADIUS) {
        ball.inLane = false;
      }
    }

    if (world.balls.length > 1) {
      resolveBallBallCollisions(world.balls);
    }

    for (const ball of world.balls) {
      resolveBallArchCollision(world, ball, event);
      for (const wall of world.walls) {
        resolveBallWallCollision(world, ball, wall, event);
      }
      resolveBallFlipperCollision(world, ball, world.leftFlipper, event);
      resolveBallFlipperCollision(world, ball, world.rightFlipper, event);
      for (const bumper of world.bumpers) {
        resolveBallBumperCollision(world, ball, bumper, event);
      }
      for (const target of world.targets) {
        resolveBallTargetCollision(world, ball, target, event);
      }
      for (const rollover of world.rollovers) {
        resolveBallRollover(world, ball, rollover, event);
      }

      // 安全边界兜底
      if (ball.x < TABLE_LEFT + BALL_RADIUS) {
        ball.x = TABLE_LEFT + BALL_RADIUS;
        if (ball.vx < 0) ball.vx = -ball.vx * 0.4;
      }
      if (ball.x > LANE_RIGHT - BALL_RADIUS) {
        ball.x = LANE_RIGHT - BALL_RADIUS;
        if (ball.vx > 0) ball.vx = -ball.vx * 0.4;
      }
      if (ball.y < ARCH_CY - ARCH_RADIUS + BALL_RADIUS) {
        ball.y = ARCH_CY - ARCH_RADIUS + BALL_RADIUS;
        if (ball.vy < 0) ball.vy = -ball.vy * 0.4;
      }
    }
  }

  // 更新尾迹 + 卡球脱困 + 漏球回收
  for (let i = world.balls.length - 1; i >= 0; i -= 1) {
    const ball = world.balls[i];
    ball.trailTimer += clampedDt;
    if (ball.trailTimer >= TRAIL_SAMPLE_INTERVAL) {
      ball.trailTimer %= TRAIL_SAMPLE_INTERVAL;
      ball.trail.push({ x: ball.x, y: ball.y });
      if (ball.trail.length > 8) ball.trail.shift();
    }

    // 防卡球自动脱困（忽略发射道待发和挡板主动停球）
    const speed = Math.hypot(ball.vx, ball.vy);
    const holdingOnFlipper =
      (leftPressed && ball.x < TABLE_CX && ball.y > 540) ||
      (rightPressed && ball.x > TABLE_CX && ball.y > 540);
    if (!ball.inLane && !holdingOnFlipper && speed < 22) {
      ball.stuckTimer += clampedDt;
      if (ball.stuckTimer > 2.2) {
        ball.vx += (ball.x < TABLE_CX ? 1 : -1) * 140;
        ball.vy -= 260;
        ball.stuckTimer = 0;
      }
    } else {
      ball.stuckTimer = 0;
    }

    if (ball.y - BALL_RADIUS > WORLD_HEIGHT + 16) {
      world.balls.splice(i, 1);

      if (world.balls.length > 0) {
        // 多球模式中掉一颗还有球在场
        if (world.balls.length === 1) {
          world.multiballActive = false;
        }
        event.sounds.push({ type: 'drain', remainingBalls: world.ballsRemaining });
        continue;
      }

      // 保护期间漏球：免费重发！
      if (world.ballSaveTimer > 0) {
        world.ballSaveTimer = 0;
        world.banner = { kind: 'ball-save', timer: 1.8 };
        event.bannerText = 'ball-save';
        event.sounds.push({ type: 'ballSave' });
        event.hapticMs = 20;
        spawnBallInLane(world);
        continue;
      }

      world.ballsRemaining -= 1;
      world.multiballActive = false;
      world.combo = 0;
      world.comboTimer = 0;
      world.multiplier = 1;
      world.tilted = false;
      world.tiltHeat = 0;
      world.ballSaveAvailable = true;
      event.sounds.push({ type: 'drain', remainingBalls: world.ballsRemaining });
      maybeEmitVoice(world, event, 'drain');
      event.hapticMs = 28;

      if (world.ballsRemaining <= 0) {
        world.gameOver = true;
        event.sounds.push({ type: 'gameOver' });
      } else {
        spawnBallInLane(world);
      }
    }
  }

  return event;
}
