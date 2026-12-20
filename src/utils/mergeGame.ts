export interface TierConfig {
  tier: number;
  radius: number;
  mass: number;
  mergeScore: number;
  rimColor: string;
  accentColor: string;
  imagePath: string;
}

export const WORLD_WIDTH = 400;
export const WORLD_HEIGHT = 560;
export const WALL_PADDING = 3;
export const DROP_Y = 56;
export const DANGER_Y = 112;
export const DANGER_LIMIT_SECONDS = 2.2;
export const DROP_COOLDOWN_SECONDS = 0.38;
export const MAX_TIER = 9;

export const TIER_CONFIGS: readonly TierConfig[] = [
  {
    tier: 1,
    radius: 18,
    mass: 1.0,
    mergeScore: 1,
    rimColor: '#f3b7c8',
    accentColor: '#de7d9d',
    imagePath: 'images/merge-tarokiki/1.webp',
  },
  {
    tier: 2,
    radius: 24,
    mass: 1.8,
    mergeScore: 1,
    rimColor: '#f5c79e',
    accentColor: '#e2985d',
    imagePath: 'images/merge-tarokiki/2.webp',
  },
  {
    tier: 3,
    radius: 31,
    mass: 3.0,
    mergeScore: 3,
    rimColor: '#f2d98e',
    accentColor: '#d9b142',
    imagePath: 'images/merge-tarokiki/3.webp',
  },
  {
    tier: 4,
    radius: 39,
    mass: 4.8,
    mergeScore: 6,
    rimColor: '#b7dfb9',
    accentColor: '#69b473',
    imagePath: 'images/merge-tarokiki/4.webp',
  },
  {
    tier: 5,
    radius: 48,
    mass: 7.2,
    mergeScore: 10,
    rimColor: '#a9cde8',
    accentColor: '#5e99d1',
    imagePath: 'images/merge-tarokiki/5.webp',
  },
  {
    tier: 6,
    radius: 58,
    mass: 10.6,
    mergeScore: 15,
    rimColor: '#cbb7e6',
    accentColor: '#9474c7',
    imagePath: 'images/merge-tarokiki/6.webp',
  },
  {
    tier: 7,
    radius: 70,
    mass: 15.2,
    mergeScore: 21,
    rimColor: '#f2b8a2',
    accentColor: '#de8266',
    imagePath: 'images/merge-tarokiki/7.webp',
  },
  {
    tier: 8,
    radius: 82,
    mass: 20.8,
    mergeScore: 28,
    rimColor: '#f0a3bd',
    accentColor: '#d96c93',
    imagePath: 'images/merge-tarokiki/8.webp',
  },
  {
    tier: 9,
    radius: 96,
    mass: 28.0,
    mergeScore: 36,
    rimColor: '#f3c675',
    accentColor: '#d48d30',
    imagePath: 'images/merge-tarokiki/9.webp',
  },
] as const;

export function getTierConfig(tier: number): TierConfig {
  const index = Math.min(TIER_CONFIGS.length - 1, Math.max(0, tier - 1));
  return TIER_CONFIGS[index];
}

export interface MergeBall {
  id: number;
  tier: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  mass: number;
  angle: number;
  angVel: number;
  age: number;
  scale: number;
  scaleVel: number;
  squash: number;
  merged: boolean;
  inDanger: boolean;
}

export interface MergeParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  star: boolean;
  rotation: number;
  rotVel: number;
}

export interface MergeRipple {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface ScorePopup {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  large: boolean;
}

export interface MergeEvent {
  tier: number;
  grand: boolean;
  scoreAdded: number;
  combo: number;
  x: number;
  y: number;
}

export interface MergeWorldState {
  balls: MergeBall[];
  particles: MergeParticle[];
  ripples: MergeRipple[];
  popups: ScorePopup[];
  nextId: number;
  currentTier: number;
  nextTier: number;
  aimX: number;
  dropCooldown: number;
  score: number;
  highestTier: number;
  maxMerges: number;
  combo: number;
  comboTimer: number;
  dangerTimer: number;
  dangerActive: boolean;
  gameOver: boolean;
  shakeTimer: number;
  shakeStrength: number;
  elapsed: number;
}

export interface StepResult {
  merges: MergeEvent[];
  maxImpact: number;
  justGameOver: boolean;
}

const GRAVITY = 1080;
const SUBSTEPS = 8;
// 对齐原版 H5《合成大西瓜》(Cocos Creator + Box2D) 实锤参数及 Box2D 混合规则
const RESTITUTION = 0.1;
const FRICTION = 1.0;
const WALL_FRICTION = Math.sqrt(1.0 * 0.2);
const WALL_BOUNCE = 0.1;
const FLOOR_BOUNCE = 0.1;
const FLOOR_ROLL_DRAG = 0.6;
const ANG_DAMPING_RATE = 0.6;
const CORRECTION_PERCENT = 0.78;
const CORRECTION_SLOP = 0.22;
const COMBO_WINDOW_SECONDS = 1.25;
const GRAND_MERGE_BASE_SCORE = 55;
const MAX_ANG_VEL = 7.5;
const SLEEP_RADIUS = 1.6;
const SLEEP_DELAY_SECONDS = 0.35;
const WAKE_IMPACT_SPEED = 28;
const SUPPORT_CONTACT_MARGIN = 3.0;
const MAX_PARTICLES = 96;
const MAX_RIPPLES = 10;
const MAX_POPUPS = 8;

interface SleepEntry {
  anchorX: number;
  anchorY: number;
  anchorAngle: number;
  timer: number;
  sleeping: boolean;
}

const EMPTY_MERGES: MergeEvent[] = [];
const spawnedBuffer: MergeBall[] = [];
const wakeQueue: MergeBall[] = [];
const prevXMap = new Map<number, number>();
const prevYMap = new Map<number, number>();
const prevAngleMap = new Map<number, number>();
const sleepStatesByWorld = new WeakMap<MergeWorldState, Map<number, SleepEntry>>();

function getSleepMap(state: MergeWorldState): Map<number, SleepEntry> {
  let map = sleepStatesByWorld.get(state);
  if (!map) {
    map = new Map<number, SleepEntry>();
    sleepStatesByWorld.set(state, map);
  }
  return map;
}

function resetSleepEntry(entry: SleepEntry, b: MergeBall): void {
  entry.anchorX = b.x;
  entry.anchorY = b.y;
  entry.anchorAngle = b.angle;
  entry.timer = 0;
  entry.sleeping = false;
}

function isBallSupportedByStatic(
  b: MergeBall,
  balls: MergeBall[],
  sleepMap: Map<number, SleepEntry>,
): boolean {
  const floor = WORLD_HEIGHT - WALL_PADDING - b.radius;
  if (b.y >= floor - SUPPORT_CONTACT_MARGIN) {
    return true;
  }
  for (let i = 0; i < balls.length; i += 1) {
    const other = balls[i];
    if (other.id === b.id || other.merged || other.y <= b.y) continue;
    if (sleepMap.get(other.id)?.sleeping !== true) continue;
    const dx = other.x - b.x;
    const dy = other.y - b.y;
    const reach = b.radius + other.radius + SUPPORT_CONTACT_MARGIN;
    if (dx * dx + dy * dy <= reach * reach) {
      return true;
    }
  }
  return false;
}

// 向上传播唤醒紧贴在上方受支撑的休眠球，避免支撑球滑走后上方球悬空
function wakeBallAndSupported(
  sleepMap: Map<number, SleepEntry>,
  balls: MergeBall[],
  root: MergeBall,
): void {
  const rootEntry = sleepMap.get(root.id);
  if (rootEntry) {
    resetSleepEntry(rootEntry, root);
  }
  wakeQueue.length = 0;
  wakeQueue.push(root);
  for (let head = 0; head < wakeQueue.length; head += 1) {
    const cur = wakeQueue[head];
    for (let i = 0; i < balls.length; i += 1) {
      const other = balls[i];
      if (other.merged || other.id === cur.id || other.y >= cur.y) continue;
      const otherEntry = sleepMap.get(other.id);
      if (!otherEntry?.sleeping) continue;
      const dx = other.x - cur.x;
      const dy = other.y - cur.y;
      const reach = cur.radius + other.radius + SUPPORT_CONTACT_MARGIN;
      if (dx * dx + dy * dy <= reach * reach) {
        resetSleepEntry(otherEntry, other);
        wakeQueue.push(other);
      }
    }
  }
  wakeQueue.length = 0;
}

function wakeAllBalls(sleepMap: Map<number, SleepEntry>, balls: MergeBall[]): void {
  for (let i = 0; i < balls.length; i += 1) {
    const b = balls[i];
    const entry = sleepMap.get(b.id);
    if (entry) {
      resetSleepEntry(entry, b);
    }
  }
}

// 缓存固定步长对应的指数衰减因子，避免每帧对每个球重复调用 Math.exp
let cachedDecayDt = -1;
let cachedAngDamp = 1;
let cachedScaleDamp = 1;
let cachedSquashDamp = 1;
let cachedFloorRollDamp = 1;
let cachedFloorIdleDamp = 1;

function syncDecayFactors(dt: number): void {
  if (dt === cachedDecayDt) return;
  cachedDecayDt = dt;
  cachedAngDamp = Math.exp(-ANG_DAMPING_RATE * dt);
  cachedScaleDamp = Math.exp(-13 * dt);
  cachedSquashDamp = Math.exp(-16 * dt);
  const subDt = dt / SUBSTEPS;
  cachedFloorRollDamp = Math.exp(-FLOOR_ROLL_DRAG * subDt);
  cachedFloorIdleDamp = Math.exp(-8 * subDt);
}

function swapPop<T>(list: T[], index: number): void {
  const last = list.length - 1;
  if (index !== last) {
    list[index] = list[last];
  }
  list.pop();
}

function sortBallsByMinX(balls: MergeBall[]): void {
  for (let i = 1; i < balls.length; i += 1) {
    const cur = balls[i];
    const curMinX = cur.x - cur.radius;
    let j = i - 1;
    while (j >= 0 && balls[j].x - balls[j].radius > curMinX) {
      balls[j + 1] = balls[j];
      j -= 1;
    }
    balls[j + 1] = cur;
  }
}

export function rollNextDropTier(highestTier: number): number {
  const r = Math.random();
  if (highestTier >= 5) {
    if (r < 0.34) return 1;
    if (r < 0.66) return 2;
    if (r < 0.88) return 3;
    return 4;
  }
  if (r < 0.42) return 1;
  if (r < 0.78) return 2;
  return 3;
}

export function clampAimX(x: number, tier: number): number {
  const r = getTierConfig(tier).radius;
  const minX = WALL_PADDING + r;
  const maxX = WORLD_WIDTH - WALL_PADDING - r;
  return Math.min(maxX, Math.max(minX, x));
}

export function createInitialWorld(): MergeWorldState {
  const firstTier = 1;
  const secondTier = Math.random() < 0.55 ? 1 : 2;
  return {
    balls: [],
    particles: [],
    ripples: [],
    popups: [],
    nextId: 1,
    currentTier: firstTier,
    nextTier: secondTier,
    aimX: WORLD_WIDTH / 2,
    dropCooldown: 0,
    score: 0,
    highestTier: firstTier,
    maxMerges: 0,
    combo: 0,
    comboTimer: 0,
    dangerTimer: 0,
    dangerActive: false,
    gameOver: false,
    shakeTimer: 0,
    shakeStrength: 0,
    elapsed: 0,
  };
}

export function setAimX(state: MergeWorldState, x: number): void {
  state.aimX = clampAimX(x, state.currentTier);
}

export function dropCurrentBall(state: MergeWorldState): number | null {
  if (state.gameOver || state.dropCooldown > 0) return null;

  const tier = state.currentTier;
  const cfg = getTierConfig(tier);
  const x = clampAimX(state.aimX, tier);
  const ball: MergeBall = {
    id: state.nextId++,
    tier,
    x,
    y: DROP_Y,
    vx: (Math.random() - 0.5) * 6,
    vy: 60,
    radius: cfg.radius,
    mass: cfg.mass,
    angle: 0,
    angVel: 0,
    age: 0,
    scale: 1,
    scaleVel: 0,
    squash: 0,
    merged: false,
    inDanger: false,
  };

  state.balls.push(ball);
  state.currentTier = state.nextTier;
  state.nextTier = rollNextDropTier(state.highestTier);
  state.aimX = clampAimX(state.aimX, state.currentTier);
  state.dropCooldown = DROP_COOLDOWN_SECONDS;
  if (tier > state.highestTier) state.highestTier = tier;

  return tier;
}

function spawnMergeEffects(
  state: MergeWorldState,
  x: number,
  y: number,
  cfg: TierConfig,
  scoreAdded: number,
  combo: number,
  grand: boolean,
): void {
  if (state.ripples.length >= MAX_RIPPLES) {
    state.ripples.shift();
  }
  state.ripples.push({
    x,
    y,
    radius: cfg.radius * 0.55,
    maxRadius: cfg.radius * (grand ? 2.4 : 1.75),
    color: cfg.rimColor,
    life: 0,
    maxLife: grand ? 0.58 : 0.36,
  });

  const desiredCount = grand ? 28 : 12 + cfg.tier * 2;
  const available = MAX_PARTICLES - state.particles.length;
  const count = grand
    ? Math.min(desiredCount, Math.max(12, available))
    : Math.min(desiredCount, Math.max(0, available));
  if (grand && state.particles.length + count > MAX_PARTICLES) {
    state.particles.splice(0, state.particles.length + count - MAX_PARTICLES);
  }
  const palette = grand
    ? ['#f3c675', '#e8a4bd', '#fff3cf', '#b89ac4', '#f7d89c']
    : [cfg.rimColor, cfg.accentColor, '#fffaf0', '#e8a4bd'];

  for (let i = 0; i < count; i += 1) {
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
    const speed = (grand ? 120 : 65) + Math.random() * (grand ? 210 : 120);
    state.particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - (grand ? 85 : 38),
      size: grand ? 4.5 + Math.random() * 4.5 : 2.8 + Math.random() * 3.4,
      color: palette[i % palette.length],
      alpha: 1,
      life: 0,
      maxLife: (grand ? 0.72 : 0.44) + Math.random() * 0.24,
      star: i % 3 === 0,
      rotation: Math.random() * Math.PI * 2,
      rotVel: (Math.random() - 0.5) * 9,
    });
  }

  if (state.popups.length >= MAX_POPUPS) {
    state.popups.shift();
  }
  const label = combo >= 4 ? `+${scoreAdded} ×2` : `+${scoreAdded}`;
  state.popups.push({
    x: Math.min(WORLD_WIDTH - 48, Math.max(48, x)),
    y: Math.max(DROP_Y, y - cfg.radius * 0.3),
    vy: grand ? -72 : -54,
    text: grand ? `★ ${label}` : label,
    color: grand ? '#b86e18' : '#7f445c',
    life: 0,
    maxLife: grand ? 1.15 : 0.78,
    large: grand || combo >= 2 || cfg.tier >= 5,
  });

  state.shakeTimer = grand ? 0.26 : 0.08 + cfg.tier * 0.014;
  state.shakeStrength = grand ? 5.5 : 1.1 + cfg.tier * 0.32;
}

function clampAngVel(angVel: number): number {
  return Math.max(-MAX_ANG_VEL, Math.min(MAX_ANG_VEL, angVel));
}

function handleWallCollisions(ball: MergeBall, applyContactDynamics: boolean): number {
  let maxImpact = 0;
  const left = WALL_PADDING + ball.radius;
  const right = WORLD_WIDTH - WALL_PADDING - ball.radius;
  const floor = WORLD_HEIGHT - WALL_PADDING - ball.radius;

  if (ball.x < left) {
    ball.x = left;
    if (ball.vx < 0) {
      const prevVx = ball.vx;
      maxImpact = Math.max(maxImpact, Math.abs(prevVx));
      ball.vx = -prevVx * WALL_BOUNCE;
      if (applyContactDynamics) {
        const jn = ball.vx - prevVx;
        const vt = ball.vy - ball.angVel * ball.radius;
        const maxJt = jn * WALL_FRICTION;
        const clampedJt = Math.max(-maxJt, Math.min(maxJt, -vt / 3));
        ball.vy += clampedJt;
        ball.angVel = clampAngVel(ball.angVel - (2 * clampedJt) / ball.radius);
      }
    }
  } else if (ball.x > right) {
    ball.x = right;
    if (ball.vx > 0) {
      const prevVx = ball.vx;
      maxImpact = Math.max(maxImpact, Math.abs(prevVx));
      ball.vx = -prevVx * WALL_BOUNCE;
      if (applyContactDynamics) {
        const jn = prevVx - ball.vx;
        const vt = ball.vy + ball.angVel * ball.radius;
        const maxJt = jn * WALL_FRICTION;
        const clampedJt = Math.max(-maxJt, Math.min(maxJt, -vt / 3));
        ball.vy += clampedJt;
        ball.angVel = clampAngVel(ball.angVel + (2 * clampedJt) / ball.radius);
      }
    }
  }

  if (ball.y > floor) {
    ball.y = floor;
    const prevVy = ball.vy;
    if (applyContactDynamics && prevVy > 95) {
      ball.squash = Math.min(0.16, prevVy / 2600);
      maxImpact = Math.max(maxImpact, prevVy);
    }
    if (prevVy > 0) {
      ball.vy = prevVy > 32 ? -prevVy * FLOOR_BOUNCE : 0;
    }
    if (applyContactDynamics) {
      // 实心圆盘与地板的库仑摩擦：无滑滚动时接触点速度 vx - ωr = 0，不被摩擦阻拦
      const jn = Math.max(0, prevVy - ball.vy);
      if (jn > 0) {
        const vt = ball.vx - ball.angVel * ball.radius;
        const maxJt = jn * WALL_FRICTION;
        const clampedJt = Math.max(-maxJt, Math.min(maxJt, -vt / 3));
        ball.vx += clampedJt;
        ball.angVel = clampAngVel(ball.angVel - (2 * clampedJt) / ball.radius);
      }
      // 轻微滚动阻尼，避免纯滚动在平底无限滑行
      ball.vx *= cachedFloorRollDamp;
      ball.angVel *= cachedFloorRollDamp;
      if (Math.abs(ball.vx) < 2.0) {
        ball.vx *= cachedFloorIdleDamp;
        ball.angVel *= cachedFloorIdleDamp;
      }
    }
  }
  return maxImpact;
}

export function stepWorld(state: MergeWorldState, dt: number): StepResult {
  let merges: MergeEvent[] | null = null;
  let maxImpactSpeed = 0;
  let justGameOver = false;

  state.elapsed += dt;
  if (state.dropCooldown > 0) {
    state.dropCooldown = Math.max(0, state.dropCooldown - dt);
  }
  if (state.comboTimer > 0) {
    state.comboTimer -= dt;
    if (state.comboTimer <= 0) {
      state.comboTimer = 0;
      state.combo = 0;
    }
  }
  if (state.shakeTimer > 0) {
    state.shakeTimer = Math.max(0, state.shakeTimer - dt);
  }

  // 更新粒子、涟漪与飘字（即使 gameOver 也继续播放完成）
  for (let i = state.particles.length - 1; i >= 0; i -= 1) {
    const p = state.particles[i];
    p.life += dt;
    if (p.life >= p.maxLife) {
      swapPop(state.particles, i);
      continue;
    }
    p.vy += 380 * dt;
    p.vx *= 0.985;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.rotation += p.rotVel * dt;
    p.alpha = 1 - p.life / p.maxLife;
  }

  for (let i = state.ripples.length - 1; i >= 0; i -= 1) {
    const r = state.ripples[i];
    r.life += dt;
    if (r.life >= r.maxLife) {
      swapPop(state.ripples, i);
      continue;
    }
    const inv = 1 - r.life / r.maxLife;
    r.radius = r.maxRadius * (1 - inv * inv * inv);
  }

  for (let i = state.popups.length - 1; i >= 0; i -= 1) {
    const pop = state.popups[i];
    pop.life += dt;
    if (pop.life >= pop.maxLife) {
      swapPop(state.popups, i);
      continue;
    }
    pop.y += pop.vy * dt;
    pop.vy *= 0.95;
  }

  if (state.gameOver) {
    return { merges: EMPTY_MERGES, maxImpact: 0, justGameOver };
  }

  syncDecayFactors(dt);
  const sleepMap = getSleepMap(state);
  prevXMap.clear();
  prevYMap.clear();
  prevAngleMap.clear();
  for (let i = 0; i < state.balls.length; i += 1) {
    const b = state.balls[i];
    prevXMap.set(b.id, b.x);
    prevYMap.set(b.id, b.y);
    prevAngleMap.set(b.id, b.angle);
  }
  const subDt = dt / SUBSTEPS;
  spawnedBuffer.length = 0;
  let hasMerged = false;

  for (let step = 0; step < SUBSTEPS; step += 1) {
    const balls = state.balls;

    for (let i = 0; i < balls.length; i += 1) {
      const b = balls[i];
      if (b.merged || sleepMap.get(b.id)?.sleeping) continue;
      b.vy += GRAVITY * subDt;
      b.x += b.vx * subDt;
      b.y += b.vy * subDt;
      b.angle += b.angVel * subDt;
      const wallImpact = handleWallCollisions(b, true);
      if (wallImpact > maxImpactSpeed) maxImpactSpeed = wallImpact;
    }

    // 按左边界排序后执行 X 轴扫掠剪枝，减少无交集球对的距离检查
    if (balls.length > 1) {
      sortBallsByMinX(balls);
    }

    const len = balls.length;
    for (let i = 0; i < len; i += 1) {
      const a = balls[i];
      if (a.merged) continue;
      const maxXA = a.x + a.radius;
      for (let j = i + 1; j < len; j += 1) {
        const b = balls[j];
        if (b.merged) continue;
        if (b.x - b.radius > maxXA) break;

        let dx = b.x - a.x;
        let dy = b.y - a.y;
        const minDist = a.radius + b.radius;
        let distSq = dx * dx + dy * dy;

        if (distSq >= minDist * minDist) continue;

        // 同等级触发合成
        if (a.tier === b.tier) {
          a.merged = true;
          b.merged = true;
          hasMerged = true;

          const totalMass = a.mass + b.mass;
          const mx = (a.x * a.mass + b.x * b.mass) / totalMass;
          const my = (a.y * a.mass + b.y * b.mass) / totalMass;
          const avgVx = (a.vx * a.mass + b.vx * b.mass) / totalMass;
          const avgVy = (a.vy * a.mass + b.vy * b.mass) / totalMass;

          state.combo = state.comboTimer > 0 ? state.combo + 1 : 1;
          state.comboTimer = COMBO_WINDOW_SECONDS;
          // 克制的连击倍率（4 连击起最高 ×2），避免分数指数膨胀
          const multiplier = state.combo >= 4 ? 2 : 1;

          if (!merges) merges = [];
          if (a.tier >= MAX_TIER) {
            const cfg = getTierConfig(MAX_TIER);
            const scoreAdded = GRAND_MERGE_BASE_SCORE * multiplier;
            state.score += scoreAdded;
            state.maxMerges += 1;
            spawnMergeEffects(state, mx, my, cfg, scoreAdded, state.combo, true);
            merges.push({
              tier: MAX_TIER,
              grand: true,
              scoreAdded,
              combo: state.combo,
              x: mx,
              y: my,
            });
          } else {
            const nextTier = a.tier + 1;
            const cfg = getTierConfig(nextTier);
            const scoreAdded = cfg.mergeScore * multiplier;
            state.score += scoreAdded;
            if (nextTier > state.highestTier) state.highestTier = nextTier;

            const safeX = Math.min(
              WORLD_WIDTH - WALL_PADDING - cfg.radius,
              Math.max(WALL_PADDING + cfg.radius, mx),
            );
            const safeY = Math.min(WORLD_HEIGHT - WALL_PADDING - cfg.radius, my);

            spawnedBuffer.push({
              id: state.nextId++,
              tier: nextTier,
              x: safeX,
              y: safeY,
              vx: avgVx * 0.45,
              vy: Math.min(-65, avgVy * 0.35 - 70),
              radius: cfg.radius,
              mass: cfg.mass,
              angle: (a.angle + b.angle) * 0.5,
              angVel: Math.max(-3.0, Math.min(3.0, (a.angVel + b.angVel) * 0.3)),
              age: 0.45,
              scale: 0.42,
              scaleVel: 4.2,
              squash: 0.14,
              merged: false,
              inDanger: false,
            });

            spawnMergeEffects(state, safeX, safeY, cfg, scoreAdded, state.combo, false);
            merges.push({
              tier: nextTier,
              grand: false,
              scoreAdded,
              combo: state.combo,
              x: safeX,
              y: safeY,
            });
          }
          break;
        }

        if (distSq < 1e-6) {
          dx = 0.01;
          dy = -1;
          distSq = dx * dx + dy * dy;
        }

        const sleepA = sleepMap.get(a.id);
        const sleepB = sleepMap.get(b.id);
        const isASleeping = sleepA?.sleeping === true;
        const isBSleeping = sleepB?.sleeping === true;
        if (isASleeping && isBSleeping) continue;

        const dist = Math.sqrt(distSq);
        const nx = dx / dist;
        const ny = dy / dist;
        const overlap = minDist - dist;

        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const velAlongNormal = rvx * nx + rvy * ny;

        // 仅在活动球有明显撞击速度时唤醒休眠球，避免静止微抖链式唤醒
        let dynamicASleep = isASleeping;
        let dynamicBSleep = isBSleeping;
        if ((dynamicASleep || dynamicBSleep) && -velAlongNormal > WAKE_IMPACT_SPEED) {
          if (dynamicASleep && sleepA) {
            wakeBallAndSupported(sleepMap, balls, a);
            dynamicASleep = false;
          }
          if (dynamicBSleep && sleepB) {
            wakeBallAndSupported(sleepMap, balls, b);
            dynamicBSleep = false;
          }
        }

        const invMassA = dynamicASleep ? 0 : 1 / a.mass;
        const invMassB = dynamicBSleep ? 0 : 1 / b.mass;
        const invMassSum = invMassA + invMassB;
        if (invMassSum <= 0) continue;

        // 位置投影修正（带 slop 防止堆叠微抖）
        const corrMag =
          (Math.max(overlap - CORRECTION_SLOP, 0) / invMassSum) * CORRECTION_PERCENT;
        const corrX = nx * corrMag;
        const corrY = ny * corrMag;
        if (!dynamicASleep) {
          a.x -= corrX * invMassA;
          a.y -= corrY * invMassA;
        }
        if (!dynamicBSleep) {
          b.x += corrX * invMassB;
          b.y += corrY * invMassB;
        }

        // 法向冲量
        if (velAlongNormal > 0) continue;

        if (-velAlongNormal > maxImpactSpeed) maxImpactSpeed = -velAlongNormal;
        const bounce = Math.abs(velAlongNormal) < 42 ? 0 : RESTITUTION;
        const impulseMag = (-(1 + bounce) * velAlongNormal) / invMassSum;
        const ix = nx * impulseMag;
        const iy = ny * impulseMag;
        if (!dynamicASleep) {
          a.vx -= ix * invMassA;
          a.vy -= iy * invMassA;
        }
        if (!dynamicBSleep) {
          b.vx += ix * invMassB;
          b.vy += iy * invMassB;
        }

        // 实心圆盘库仑摩擦：计入表面自转线速度，有效逆质量系数为 1/m + r²/I = 3/m
        if (impulseMag > 0) {
          const tx = -ny;
          const ty = nx;
          const vt = rvx * tx + rvy * ty - a.angVel * a.radius - b.angVel * b.radius;
          const jt = -vt / (3 * invMassSum);
          const maxFrictionImpulse = impulseMag * FRICTION;
          const clampedJt = Math.max(-maxFrictionImpulse, Math.min(maxFrictionImpulse, jt));
          if (clampedJt !== 0) {
            const fx = tx * clampedJt;
            const fy = ty * clampedJt;
            if (!dynamicASleep) {
              a.vx -= fx * invMassA;
              a.vy -= fy * invMassA;
            }
            if (!dynamicBSleep) {
              b.vx += fx * invMassB;
              b.vy += fy * invMassB;
            }
            const angDeltaFactor = 2 * clampedJt;
            if (!dynamicASleep) {
              a.angVel = clampAngVel(a.angVel - angDeltaFactor / (a.mass * a.radius));
            }
            if (!dynamicBSleep) {
              b.angVel = clampAngVel(b.angVel - angDeltaFactor / (b.mass * b.radius));
            }
          }
        }
      }
    }

    // 边界二次保护，避免相互挤压出容器
    for (let i = 0; i < balls.length; i += 1) {
      const b = balls[i];
      if (!b.merged && !sleepMap.get(b.id)?.sleeping) handleWallCollisions(b, false);
    }
  }

  if (hasMerged || spawnedBuffer.length > 0) {
    const balls = state.balls;
    let write = 0;
    for (let i = 0; i < balls.length; i += 1) {
      if (balls[i].merged) {
        sleepMap.delete(balls[i].id);
      } else {
        balls[write] = balls[i];
        write += 1;
      }
    }
    balls.length = write;
    for (let i = 0; i < spawnedBuffer.length; i += 1) {
      balls.push(spawnedBuffer[i]);
    }
    spawnedBuffer.length = 0;
    // 合成改变支撑结构后唤醒全罐，防止上方球悬空
    wakeAllBalls(sleepMap, balls);
  }

  // 每帧弹性动画、阻尼休眠与警戒线判定
  let anyInDanger = false;
  for (let i = 0; i < state.balls.length; i += 1) {
    const b = state.balls[i];
    b.age += dt;
    b.vx *= 0.996;
    b.vy *= 0.999;

    if (Math.abs(b.vx) < 1.2 && Math.abs(b.vy) < 1.2) {
      b.vx *= 0.8;
    }

    // 按锚点净位移做单球休眠：彻底阻断原地高频微抖与闭环齿轮空转
    let sleep = sleepMap.get(b.id);
    if (!sleep) {
      sleep = {
        anchorX: b.x,
        anchorY: b.y,
        anchorAngle: b.angle,
        timer: 0,
        sleeping: false,
      };
      sleepMap.set(b.id, sleep);
    }

    if (sleep.sleeping) {
      if (!isBallSupportedByStatic(b, state.balls, sleepMap)) {
        wakeBallAndSupported(sleepMap, state.balls, b);
      } else {
        b.x = sleep.anchorX;
        b.y = sleep.anchorY;
        b.angle = sleep.anchorAngle;
        b.vx = 0;
        b.vy = 0;
        b.angVel = 0;
      }
    } else {
      const netDisp = Math.hypot(b.x - sleep.anchorX, b.y - sleep.anchorY);
      if (netDisp > SLEEP_RADIUS) {
        sleep.anchorX = b.x;
        sleep.anchorY = b.y;
        sleep.anchorAngle = b.angle;
        sleep.timer = 0;
      } else {
        sleep.timer += dt;
        if (sleep.timer >= SLEEP_DELAY_SECONDS && isBallSupportedByStatic(b, state.balls, sleepMap)) {
          sleep.sleeping = true;
          sleep.anchorX = b.x;
          sleep.anchorY = b.y;
          sleep.anchorAngle = b.angle;
          b.vx = 0;
          b.vy = 0;
          b.angVel = 0;
        }
      }
    }

    // 过渡期内按本帧真实位移钳制微抖角漂移
    if (!sleep.sleeping) {
      const prevX = prevXMap.get(b.id);
      const prevY = prevYMap.get(b.id);
      const prevAngle = prevAngleMap.get(b.id);
      if (prevX !== undefined && prevY !== undefined && prevAngle !== undefined) {
        const moved = Math.hypot(b.x - prevX, b.y - prevY);
        if (moved < 0.08) {
          b.angle = prevAngle;
          b.angVel = 0;
        } else if (moved < 1.2) {
          const maxSpinRad = (moved * 1.1) / b.radius;
          const dAngle = b.angle - prevAngle;
          if (Math.abs(dAngle) > maxSpinRad) {
            b.angle = prevAngle + Math.sign(dAngle) * maxSpinRad;
            const clampedW = (Math.sign(dAngle) * maxSpinRad) / dt;
            if (Math.abs(b.angVel) > Math.abs(clampedW)) b.angVel = clampedW;
          }
        }
      }
    }

    // 自然角阻尼与低速休眠：自由停在当前角度，不会卡在堆里一直空转
    b.angVel *= cachedAngDamp;
    if ((Math.abs(b.vx) < 3 && Math.abs(b.vy) < 3 && Math.abs(b.angVel) < 0.12) || Math.abs(b.angVel) < 0.02) {
      b.angVel = 0;
    }

    // 弹簧缩放回到 1.0
    const springForce = (1 - b.scale) * 240;
    b.scaleVel = (b.scaleVel + springForce * dt) * cachedScaleDamp;
    b.scale += b.scaleVel * dt;
    if (Math.abs(1 - b.scale) < 0.002 && Math.abs(b.scaleVel) < 0.02) {
      b.scale = 1;
      b.scaleVel = 0;
    }

    b.squash *= cachedSquashDamp;
    if (b.squash < 0.002) b.squash = 0;

    b.inDanger = b.age > 0.85 && b.y - b.radius < DANGER_Y;
    if (b.inDanger) anyInDanger = true;
  }

  state.dangerActive = anyInDanger;
  if (anyInDanger) {
    state.dangerTimer += dt;
    if (state.dangerTimer >= DANGER_LIMIT_SECONDS) {
      state.dangerTimer = DANGER_LIMIT_SECONDS;
      state.gameOver = true;
      justGameOver = true;
    }
  } else {
    state.dangerTimer = Math.max(0, state.dangerTimer - dt * 2.4);
  }

  return {
    merges: merges ?? EMPTY_MERGES,
    maxImpact: Math.min(1, Math.max(0, (maxImpactSpeed - 110) / 460)),
    justGameOver,
  };
}
