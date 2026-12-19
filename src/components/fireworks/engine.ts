import type React from 'react';
import { PHOEBE_FIREWORK_POINTS } from '../../data/phoebeFireworkPattern';
import type { FireworkSoundEngine } from '../../utils/fireworkAudio';
import { scheduleIdleTask, type IdleDeadlineLike } from '../../utils/idle';
import { getViewportSize } from '../../utils/viewport';
import { launchGrandSalvo, launchOpeningShow } from './choreography';
import { THERMAL_RAMPS, bakeRamps } from './ramps';
import { createSparkler } from './sparkler';
import {
  computeMessageSchedule,
  filterGlyphPointsForSpan,
  layoutMessageRows,
  loadMessages,
  sampleGlyph,
  sampleHollowHeart,
  sampleMottoGlyph,
  sampleSolidHeart,
  sampleSolidStar,
  usesLatinFont,
} from './typography';
import {
  INTERACTIVE_SELECTOR,
  MESSAGE_FLIGHT_SEC,
  MESSAGE_INTERVAL_SEC,
  MIN_JOIN_MESSAGE_REMAINING_SEC,
  ROCKET_TRAIL_CAP,
  SHELL_PAIRS,
  TRAIL_CAP,
  fibonacciSphereDir,
  pick,
  pickKind,
  rand,
  randomSphereDir,
  type BurstGlow,
  type FireworkAuthor,
  type FireworkMessage,
  type GlyphSample,
  type MessageGlyphItem,
  type Rocket,
  type ScheduledMessageSlot,
  type ShellKind,
  type Spark,
  type SpawnRocketOptions,
} from './types';

export interface FireworksEngineDeps {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  activeRef: React.MutableRefObject<boolean>;
  pausedRef: React.MutableRefObject<boolean>;
  clickToLaunchRef: React.MutableRefObject<boolean>;
  enableMessagesRef: React.MutableRefObject<boolean>;
  getMessageBounds: () => { left: number; right: number; top: number; bottom: number } | null;
  getElapsedSecRef: React.MutableRefObject<(() => number | null) | undefined>;
  onMessagesFinishedRef: React.MutableRefObject<((alreadyFinished?: boolean) => void) | undefined>;
  soundEngineRef: React.MutableRefObject<FireworkSoundEngine | null>;
  setAuthor: React.Dispatch<React.SetStateAction<FireworkAuthor | null>>;
}

export interface FireworksEngineController {
  launchSalvo: () => void;
  launchPhoebe: () => void;
  playMessages: () => void;
  launchAt: (clientX: number, clientY: number) => void;
  wakeLoop: () => void;
  dispose: () => void;
}

export function createFireworksEngine(deps: FireworksEngineDeps): FireworksEngineController {
  const {
    canvas,
    ctx,
    activeRef,
    pausedRef,
    clickToLaunchRef,
    enableMessagesRef,
    getMessageBounds,
    getElapsedSecRef,
    onMessagesFinishedRef,
    soundEngineRef,
    setAuthor,
  } = deps;

  const { atlas: rampAtlas, ramps } = bakeRamps();
  const sparkler = createSparkler(
    { atlas: rampAtlas, glow: ramps[0].coreFlash, core: ramps[0].sprites[0] },
    getViewportSize().vw < 768 ? 220 : 360,
  );
  const glyphCache = new Map<string, GlyphSample>();
  const getGlyph = (char: string, latin: boolean) => {
    const cacheKey = `${latin ? 'L' : 'H'}:${char}`;
    const cached = glyphCache.get(cacheKey);
    if (cached) return cached;
    const glyph = !char.trim()
      ? { advance: 0.32, points: [] }
      : latin
        ? sampleGlyph(char)
        : sampleMottoGlyph(char);
    glyphCache.set(cacheKey, glyph);
    return glyph;
  };

  const configRequest = new AbortController();
  let scheduleSlots: ScheduledMessageSlot[] = [];
  let messagesLoadFailed = false;
  let cancelGlyphPrewarm: (() => void) | null = null;

  const scheduleGlyphPrewarm = (loadedMessages: FireworkMessage[]) => {
    const uniqueChars = Array.from(
      new Set(loadedMessages.flatMap(({ text }) => Array.from(text))),
    ).filter((char) => char.trim());
    let cursor = 0;

    const runSlice = (deadline?: IdleDeadlineLike) => {
      if (configRequest.signal.aborted) return;
      let sampled = 0;
      while (cursor < uniqueChars.length) {
        const char = uniqueChars[cursor++];
        const latin = usesLatinFont(char);
        const cacheKey = `${latin ? 'L' : 'H'}:${char}`;
        if (!glyphCache.has(cacheKey)) {
          getGlyph(char, latin);
          sampled++;
        }
        if (deadline ? deadline.timeRemaining() < 4 : sampled >= 3) break;
      }
      if (cursor < uniqueChars.length) {
        cancelGlyphPrewarm = scheduleIdleTask(runSlice, { timeout: 1200, fallbackDelayMs: 32 });
      } else {
        cancelGlyphPrewarm = null;
      }
    };

    if (uniqueChars.length > 0) {
      cancelGlyphPrewarm = scheduleIdleTask(runSlice, { timeout: 1200, fallbackDelayMs: 32 });
    }
  };

  void loadMessages(configRequest.signal)
    .then((config) => {
      if (configRequest.signal.aborted) return;
      scheduleSlots = computeMessageSchedule(config);
      scheduleGlyphPrewarm(config);
    })
    .catch((error: unknown) => {
      if (!configRequest.signal.aborted) {
        messagesLoadFailed = true;
        console.warn('无法加载文字烟花配置', error);
      }
    });

  const hollowHeartPoints = sampleHollowHeart(108);
  const solidHeartPoints = sampleSolidHeart();
  const solidStarPoints = sampleSolidStar();

  // 按 (rampIdx * 4 + stage) 合批绘制所有拖尾线段，每帧仅 ~25 次 stroke()
  const bucketCount = THERMAL_RAMPS.length * 4;
  const headBatches: number[][] = Array.from({ length: bucketCount }, () => []);
  const tailBatches: number[][] = Array.from({ length: bucketCount }, () => []);

  const initialVp = getViewportSize();
  let width = initialVp.vw;
  let height = initialVp.vh;
  let isPortrait = height > width * 1.1;
  let isMobilePortrait = width < 640 && height > width * 1.15;
  let dpr = Math.min(window.devicePixelRatio || 1, isMobilePortrait ? 1.5 : 1.35);
  let maxSparks = width < 768 ? 1050 : 1750;
  let messageSparkReserve = 0;

  const getFireworkScaleFactor = () => {
    if (isMobilePortrait) {
      return Math.max(0.46, Math.min(0.64, width / 680));
    }
    return width < 640 ? 0.72 : 1;
  };

  const resize = () => {
    const vp = getViewportSize();
    width = vp.vw;
    height = vp.vh;
    isPortrait = height > width * 1.1;
    isMobilePortrait = width < 640 && height > width * 1.15;
    dpr = Math.min(window.devicePixelRatio || 1, isMobilePortrait ? 1.5 : 1.35);
    maxSparks = width < 768 ? 1050 : 1750;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  window.addEventListener('resize', resize, { passive: true });
  window.addEventListener('orientationchange', resize, { passive: true });
  window.visualViewport?.addEventListener('resize', resize);

  const rockets: Rocket[] = [];
  const sparks: Spark[] = [];
  const sparkPool: Spark[] = [];
  const glows: BurstGlow[] = [];
  const timers = new Set<number>();
  const dragFactorCache = new Map<number, number>();

  let rafId: number | null = null;
  let inTick = false;
  let lastTime = performance.now();
  let simTime = 0;
  let nextAutoLaunchIn = 0.2;
  let lastPhoebeAt = 0;
  let fallbackMessageClock = 0;
  let manualReplayStartSimSec: number | null = null;
  let lastDispatchedSlotIndex = -1;
  let activeSlotEndSec = -Infinity;
  let activeSlotIsLast = false;
  let syncedInitialSlot = false;
  let openingShowLaunched = false;
  let activeMessageRunId = 0;
  let messagesFinished = false;
  let wasActive = false;
  let windX = rand(-10, 12);
  let centerClearUntil = 0;
  let messageTopY = 0;
  let messageBottomY = 0;

  let authorSeq = 0;
  let authorClearTimer: number | null = null;
  const clearAuthorTimer = () => {
    if (authorClearTimer !== null) {
      window.clearTimeout(authorClearTimer);
      authorClearTimer = null;
    }
  };

  const schedule = (fn: () => void, delayMs: number) => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      fn();
    }, delayMs);
    timers.add(id);
  };

  const clearAllTimers = () => {
    clearAuthorTimer();
    timers.forEach((id) => window.clearTimeout(id));
    timers.clear();
  };

  const releaseSparkAt = (index: number) => {
    const removed = sparks[index];
    const last = sparks.pop();
    if (last && index < sparks.length) {
      sparks[index] = last;
    }
    if (removed && sparkPool.length < maxSparks + 512) {
      sparkPool.push(removed);
    }
  };

  const recycleAllSparks = () => {
    const cap = maxSparks + 512;
    while (sparks.length > 0) {
      const item = sparks.pop()!;
      if (sparkPool.length < cap) {
        sparkPool.push(item);
      }
    }
  };

  let evictCursor = 0;

  const makeSpark = (
    params: Omit<Spark, 'tx' | 'ty' | 'tLen' | 'tHead' | 'tAcc' | 'tInterval'> & {
      trailInterval?: number;
    },
    priority = false,
  ) => {
    if (sparks.length >= maxSparks + messageSparkReserve) {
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
      reused.patternHaloAlpha = params.patternHaloAlpha;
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

  const pickPortraitAccentPos = () => {
    const topHeadroom = messageTopY - height * 0.08;
    const bottomSpace = height * 0.53 - messageBottomY;
    const useBottom = bottomSpace > 56 && (topHeadroom < 44 || Math.random() < 0.42);
    const x =
      Math.random() < 0.5 ? rand(width * 0.16, width * 0.3) : rand(width * 0.7, width * 0.84);
    const y = useBottom
      ? rand(Math.min(height * 0.5, messageBottomY + 28), height * 0.52)
      : rand(height * 0.075, Math.max(height * 0.11, Math.min(height * 0.17, messageTopY - 22)));
    return { x, y };
  };

  const resolveOrdinaryTargetX = (preferredX?: number): number => {
    if (simTime < centerClearUntil) {
      if (isMobilePortrait) {
        return Math.random() < 0.5
          ? rand(width * 0.16, width * 0.28)
          : rand(width * 0.72, width * 0.84);
      }
      return Math.random() < 0.5
        ? rand(width * 0.06, width * 0.14)
        : rand(width * 0.86, width * 0.94);
    }
    if (preferredX !== undefined) return preferredX;
    return isMobilePortrait ? rand(width * 0.18, width * 0.82) : rand(width * 0.12, width * 0.88);
  };

  const spawnRocket = (options?: SpawnRocketOptions) => {
    const kind = options?.kind ?? pickKind();
    const isPatternKind = kind === 'glyph' || kind === 'hollowHeart';

    const targetX = isPatternKind
      ? (options?.targetX ?? width * 0.5)
      : resolveOrdinaryTargetX(options?.targetX);
    const targetY =
      options?.targetY ??
      (isMobilePortrait ? rand(height * 0.11, height * 0.46) : rand(height * 0.12, height * 0.44));
    const startX =
      options?.startX ??
      (isPatternKind
        ? targetX
        : Math.max(
            width * (isMobilePortrait ? 0.14 : 0.08),
            Math.min(
              width * (isMobilePortrait ? 0.86 : 0.92),
              targetX +
                rand(
                  -width * (isMobilePortrait ? 0.07 : 0.1),
                  width * (isMobilePortrait ? 0.07 : 0.1),
                ),
            ),
          ));
    const startY = height + 8;

    const [defaultOuter, defaultInner] =
      kind === 'solidHeart'
        ? ([7, 7] as const)
        : kind === 'solidStar'
          ? ([0, 8] as const)
          : kind === 'kamuro' || kind === 'goldenPalm'
            ? SHELL_PAIRS[0]
            : kind === 'silverStrobe'
              ? SHELL_PAIRS[1]
              : pick(SHELL_PAIRS);

    const outerRamp = options?.outerRamp ?? defaultOuter;
    const innerRamp = options?.innerRamp ?? defaultInner;
    const scale = (options?.scale ?? rand(1.05, 1.42)) * getFireworkScaleFactor();

    const riseHeight = Math.max(120, startY - targetY);
    let gravity = 460;
    let flightDuration = Math.sqrt((2 * riseHeight) / gravity);
    if (options?.flightDurationOverride) {
      flightDuration = options.flightDurationOverride;
      gravity = (2 * riseHeight) / (flightDuration * flightDuration);
    }

    const vx = (targetX - startX) / flightDuration;
    const vy = -gravity * flightDuration;

    if (!options?.silentLaunch) {
      const pan = width > 0 ? (startX / width) * 2 - 1 : 0;
      soundEngineRef.current?.playLaunch(pan);
    }

    const tx = new Float32Array(ROCKET_TRAIL_CAP);
    const ty = new Float32Array(ROCKET_TRAIL_CAP);
    tx[0] = startX;
    ty[0] = startY;

    rockets.push({
      x: startX,
      y: startY,
      vx,
      vy,
      gravity,
      targetX,
      targetY,
      kind,
      outerRamp,
      innerRamp,
      scale,
      age: 0,
      maxAge: isPatternKind ? flightDuration : flightDuration * 0.96,
      wobblePhase: isPatternKind ? 0 : rand(0, Math.PI * 2),
      tx,
      ty,
      tLen: 1,
      tHead: 0,
      tAcc: 0,
      glyphPoints: options?.glyphPoints,
      glyphSpanPx: options?.glyphSpanPx,
      glyphHoldSec: options?.glyphHoldSec,
      silentBurst: options?.silentBurst,
      isMotto: options?.isMotto,
      onBurst: options?.onBurst,
    });
  };

  const explodeShell = (r: Rocket) => {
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

    if (kind === 'phoebe') {
      if (!r.silentBurst) {
        soundEngineRef.current?.playBurst(pan, 1.32);
      }

      const spanPx = isMobilePortrait
        ? Math.min(width * 0.66, height * 0.34, 240)
        : Math.min(width * 0.34, height * 0.44, 300);

      glows.push({
        x,
        y,
        radius: spanPx * 0.72,
        rampIdx: 10,
        alpha: 0.4,
        age: 0,
        life: 0.38,
        isCore: false,
      });
      glows.push({
        x,
        y,
        radius: spanPx * 0.3,
        rampIdx: 11,
        alpha: 0.5,
        age: 0,
        life: 0.2,
        isCore: true,
      });

      const dragPerFrame = 0.885;
      const decayPerSec = -60 * Math.log(dragPerFrame);
      const tilt = rand(-0.06, 0.06);
      const cosT = Math.cos(tilt);
      const sinT = Math.sin(tilt);
      const baseRadius = isMobilePortrait ? 2.05 : 2.45;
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
      const mottoBaseRadius = Math.max(1.8, Math.min(2.4, spanPx * 0.048));
      const latinBaseRadius = Math.max(2.05, Math.min(2.65, spanPx * 0.052));
      const heartBaseRadius = Math.max(2.25, Math.min(3.0, spanPx * 0.054));
      const patternHaloScale = isSmallSpan ? 2.75 : 2.6;
      const patternHaloAlpha = isSmallSpan ? 0.42 : 0.34;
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
            patternHaloAlpha,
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
          subScale: Math.min(1, Math.max(0.55, scale * 0.85)),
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

  const launchMessage = (slot: ScheduledMessageSlot, elapsedOffsetSec = 0): void => {
    const { message, slotRevealMs, holdSec } = slot;
    const runId = ++activeMessageRunId;
    const compact = width < 640;
    const portraitCompact = isMobilePortrait;
    const chars = Array.from(message.text.replace(/[ \t]+/gu, ' '));
    const hasHandwriting = chars.some((char) => char !== ' ' && !usesLatinFont(char));
    const glyphs: MessageGlyphItem[] = chars.map((char) => {
      if (char === '\n') {
        return { char, advance: 0, points: [], latin: false, space: false, lineBreak: true };
      }
      const latin = usesLatinFont(char);
      const glyph = getGlyph(char, latin);
      return {
        char,
        ...glyph,
        latin,
        space: char === ' ',
        lineBreak: false,
      };
    });

    const maxRowWidth = portraitCompact
      ? width * (hasHandwriting ? 0.9 : 0.88)
      : compact
        ? width * (hasHandwriting ? 0.94 : 0.88)
        : Math.min(width * (hasHandwriting ? 0.9 : 0.8), hasHandwriting ? 1120 : 900);
    const heartWidth = portraitCompact ? 0.94 : 1.02;
    const heartGap = portraitCompact ? 0.24 : 0.34;
    const heartSpanScale = portraitCompact ? 1.04 : 1.12;
    const sideUnits = message.heart ? heartGap + heartWidth / 2 + 0.52 * heartSpanScale : 0;
    const maxRowUnits = portraitCompact
      ? Math.max(7.2, Math.min(hasHandwriting ? 10.2 : 11.5, maxRowWidth / 33)) - 2 * sideUnits
      : maxRowWidth / (compact ? 19 : 34) - 2 * sideUnits;

    const rows = layoutMessageRows(glyphs, maxRowUnits, portraitCompact || isPortrait);

    const maxUnitPx = portraitCompact
      ? hasHandwriting
        ? 52
        : 72
      : hasHandwriting
        ? compact
          ? 38
          : 78
        : compact
          ? 66
          : 118;
    const widestRow = Math.max(1, ...rows.map(({ units }) => units));
    const rowStepRatio = portraitCompact ? 1.24 : 1.18;
    const maxBlockHeight = height * (portraitCompact ? 0.35 : 0.24);
    const rowSpacingUnits = Math.max(0, rows.length - 1) * rowStepRatio;
    const verticalUnitCap = maxBlockHeight / (rowSpacingUnits + 1);
    const totalWidthUnits = widestRow + 2 * sideUnits;
    let unitPx = Math.min(maxRowWidth / totalWidthUnits, verticalUnitCap, maxUnitPx);
    let textCenterX = width / 2;
    let textCenterY = portraitCompact
      ? height * (rows.length >= 4 ? 0.28 : message.author ? 0.295 : 0.31)
      : height * (compact ? 0.28 : 0.31);
    const bounds = rows.length === 4 ? getMessageBounds() : null;
    let authorBounds: { left: number; right: number; bottom: number } | null = null;
    if (bounds) {
      const left = Math.max(0, bounds.left) + 12;
      const right = Math.min(width, bounds.right) - 12;
      const top = Math.max(0, bounds.top) + 12;
      const bottom = Math.min(height, bounds.bottom) - 12;
      const authorSpace = message.author ? (portraitCompact ? 32 : 44) : 0;
      // 署名单独占一行，字号和中心点都要为它留出空间。
      const heightUnits = rowSpacingUnits + 1.3;
      unitPx = Math.min(
        unitPx * 1.25,
        maxRowWidth / totalWidthUnits,
        (right - left) / totalWidthUnits,
        (bottom - top - authorSpace) / heightUnits,
      );
      if (unitPx <= 0) return;

      const halfWidth = (totalWidthUnits * unitPx) / 2;
      const halfHeight = (heightUnits * unitPx) / 2;
      textCenterX = Math.min(right - halfWidth, Math.max(left + halfWidth, textCenterX));
      textCenterY = Math.min(bottom - authorSpace - halfHeight, Math.max(top + halfHeight, textCenterY));
      authorBounds = { left, right, bottom };
    }
    const rowStep = unitPx * rowStepRatio;
    const firstRowY = textCenterY - ((rows.length - 1) * rowStep) / 2;
    const lastIndex = rows.reduce((count, line) => count + line.glyphs.length, 0) - 1;
    const heartDelayMs = message.heart ? 310 : 0;
    const textRevealBudgetMs = Math.max(600, slotRevealMs - heartDelayMs);
    const lineRevealMs = textRevealBudgetMs / Math.max(1, rows.length);
    const revealMs = slotRevealMs;
    const elapsedOffsetMs = Math.max(0, elapsedOffsetSec * 1000);
    const totalSlotMs = revealMs + (MESSAGE_FLIGHT_SEC + holdSec + 0.35) * 1000;
    const remainingSlotMs = Math.max(0, totalSlotMs - elapsedOffsetMs);
    const authorHoldSec = Math.max(
      0.5,
      (revealMs + holdSec * 1000 - Math.max(elapsedOffsetMs, revealMs)) / 1000,
    );

    const heartPoints = message.heart
      ? filterGlyphPointsForSpan(hollowHeartPoints, unitPx * heartSpanScale, true)
      : [];
    const preparedRows = rows.map((line) => ({
      ...line,
      glyphs: line.glyphs.map((entry) => ({
        ...entry,
        points: filterGlyphPointsForSpan(entry.glyph.points, unitPx, false),
      })),
    }));

    messageSparkReserve =
      preparedRows.reduce(
        (sum, line) => sum + line.glyphs.reduce((acc, entry) => acc + entry.points.length, 0),
        0,
      ) +
      heartPoints.length * 2;
    schedule(() => {
      if (runId !== activeMessageRunId) return;
      messageSparkReserve = 0;
    }, remainingSlotMs);
    centerClearUntil =
      simTime +
      Math.max(0, MESSAGE_FLIGHT_SEC + revealMs / 1000 + holdSec + 0.25 - elapsedOffsetSec);
    messageTopY = firstRowY - unitPx * 0.65;
    messageBottomY =
      firstRowY + (rows.length - 1) * rowStep + unitPx * 0.65 + (message.author ? 28 : 0);
    clearAuthorTimer();
    setAuthor(null);

    const lastRow = rows[rows.length - 1];
    const showAuthor = message.author
      ? () => {
          if (runId !== activeMessageRunId || !activeRef.current) return;
          clearAuthorTimer();
          const id = ++authorSeq;
          const authorMaxFont = portraitCompact ? Math.min(22, Math.max(15, unitPx * 0.56)) : 32;
          const authorLen = Array.from(`——${message.author}`).length;
          const rawAuthorX = textCenterX + (lastRow.units * unitPx) / 2;
          const preferredAuthorX = portraitCompact
            ? Math.min(width * 0.94, Math.max(width * 0.58, rawAuthorX))
            : rawAuthorX;
          const authorX = authorBounds ? Math.min(authorBounds.right, preferredAuthorX) : preferredAuthorX;
          const authorWidth = authorBounds ? authorX - authorBounds.left : width * 0.88;
          const authorFontSize = Math.min(authorMaxFont, authorWidth / authorLen);
          const rawAuthorY = firstRowY + (rows.length - 1) * rowStep + unitPx * 0.58 + 5;
          const authorY = authorBounds
            ? Math.min(rawAuthorY, authorBounds.bottom - authorFontSize * 1.2)
            : portraitCompact ? Math.min(rawAuthorY, height * 0.51) : rawAuthorY;

          setAuthor({
            id,
            name: message.author,
            x: authorX,
            y: authorY,
            holdSec: authorHoldSec,
            fontSize: authorFontSize,
          });
          authorClearTimer = window.setTimeout(() => {
            authorClearTimer = null;
            setAuthor((current) => (current?.id === id ? null : current));
          }, authorHoldSec * 1000 + 200);
        }
      : undefined;

    const totalGlyphCount = lastIndex + 1;
    let catchupCount = 0;
    let index = 0;
    preparedRows.forEach((line, lineIndex) => {
      const rowLeft = textCenterX - (line.units * unitPx) / 2;
      const rowY = firstRowY + lineIndex * rowStep;
      const lineStepMs = line.glyphs.length > 1 ? lineRevealMs / (line.glyphs.length - 1) : 0;
      line.glyphs.forEach(({ glyph, center, points }, glyphIndex) => {
        const targetX = rowLeft + center * unitPx;
        const offsetMs = lineIndex * lineRevealMs + glyphIndex * lineStepMs;
        const isLast = index === lastIndex;
        const silentLaunch = glyph.latin ? index % 2 === 1 : index % 3 !== 0;
        const ramp = glyph.latin ? 8 : 9;

        const rawDelayMs = offsetMs - elapsedOffsetMs;
        const launchDelayMs =
          rawDelayMs >= 0
            ? rawDelayMs
            : Math.min(180, (catchupCount++ * 180) / Math.max(1, totalGlyphCount));
        const glyphHoldSec =
          rawDelayMs >= 0
            ? (revealMs - offsetMs) / 1000 + holdSec
            : (revealMs + holdSec * 1000 - elapsedOffsetMs - launchDelayMs) / 1000;

        if (glyphHoldSec >= 0.45) {
          schedule(() => {
            if (!activeRef.current || runId !== activeMessageRunId) return;
            spawnRocket({
              startX: targetX,
              targetX,
              targetY: rowY,
              kind: 'glyph',
              outerRamp: ramp,
              innerRamp: ramp,
              flightDurationOverride: MESSAGE_FLIGHT_SEC,
              glyphPoints: points,
              glyphSpanPx: unitPx,
              glyphHoldSec,
              silentLaunch,
              silentBurst: !glyph.latin && !isLast && silentLaunch,
              isMotto: !glyph.latin,
              onBurst: isLast && !message.heart ? showAuthor : undefined,
            });
          }, launchDelayMs);
        }
        index++;
      });
    });

    if (message.heart) {
      const heartOffsetX = (widestRow / 2 + heartGap + heartWidth / 2) * unitPx;
      const heartDelayAdjustedMs = Math.max(0, revealMs - elapsedOffsetMs);
      const heartHoldSec =
        (revealMs + holdSec * 1000 - Math.max(elapsedOffsetMs, revealMs)) / 1000;
      if (heartHoldSec >= 0.45) {
        schedule(() => {
          if (!activeRef.current || runId !== activeMessageRunId) return;
          for (const side of [-1, 1]) {
            const targetX = textCenterX + side * heartOffsetX;
            spawnRocket({
              startX: targetX,
              targetX,
              targetY: textCenterY - unitPx * 0.04,
              kind: 'hollowHeart',
              outerRamp: 7,
              innerRamp: 7,
              flightDurationOverride: MESSAGE_FLIGHT_SEC,
              glyphPoints: heartPoints,
              glyphSpanPx: unitPx * heartSpanScale,
              glyphHoldSec: heartHoldSec,
              silentLaunch: side === 1,
              silentBurst: side === 1,
              onBurst: side === 1 ? showAuthor : undefined,
            });
          }
        }, heartDelayAdjustedMs);
      }
    }
  };

  const makeChoreographyContext = () => ({
    width,
    height,
    isMobilePortrait,
    isActive: () => activeRef.current,
    isCenterClear: () => simTime < centerClearUntil,
    pickPortraitAccentPos,
    spawnRocket,
    schedule,
  });

  const wakeLoop = () => {
    if (rafId !== null || inTick) return;
    lastTime = performance.now();
    rafId = window.requestAnimationFrame(tick);
  };

  const launchSalvo = () => {
    launchGrandSalvo(makeChoreographyContext());
    wakeLoop();
  };

  const playMessages = () => {
    activeMessageRunId++;
    clearAuthorTimer();
    setAuthor(null);
    messageSparkReserve = 0;
    const firstStartSec = scheduleSlots[0]?.startSec ?? MESSAGE_INTERVAL_SEC - MESSAGE_FLIGHT_SEC;
    manualReplayStartSimSec = simTime - firstStartSec;
    lastDispatchedSlotIndex = -1;
    activeSlotEndSec = -Infinity;
    activeSlotIsLast = false;
    syncedInitialSlot = true;
    messagesFinished = false;
    wakeLoop();
  };

  const launchAt = (clientX: number, clientY: number) => {
    const clampedX = isMobilePortrait
      ? Math.max(width * 0.1, Math.min(width * 0.9, clientX))
      : clientX;
    const clampedY = Math.max(height * 0.08, Math.min(height * 0.62, clientY));
    spawnRocket({
      targetX: clampedX,
      targetY: clampedY,
      scale: isMobilePortrait ? rand(1.06, 1.32) : rand(1.18, 1.48),
    });
    wakeLoop();
  };

  const spawnPhoebeRocket = () => {
    lastPhoebeAt = simTime;
    spawnRocket({
      kind: 'phoebe',
      targetX: isMobilePortrait
        ? rand(width * 0.32, width * 0.68)
        : rand(width * 0.24, width * 0.76),
      targetY: isMobilePortrait
        ? rand(height * 0.18, height * 0.34)
        : rand(height * 0.18, height * 0.36),
      outerRamp: 10,
      innerRamp: 11,
    });
  };

  const launchPhoebe = () => {
    spawnPhoebeRocket();
    wakeLoop();
  };

  // 轻点在抬起时发射烟花；按住拖动超过阈值则转为仙女棒光绘，避免写字时每笔都误发烟花
  let gesturePointerId: number | null = null;
  let gestureStartX = 0;
  let gestureStartY = 0;
  let gestureIsSparkler = false;

  const resetGesture = () => {
    gesturePointerId = null;
    if (gestureIsSparkler) sparkler.end();
    gestureIsSparkler = false;
  };

  const handlePointerDown = (event: PointerEvent) => {
    soundEngineRef.current?.unlockFromUserGesture();
    if (!activeRef.current || !clickToLaunchRef.current || event.button > 0) return;
    if (gesturePointerId !== null) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest(INTERACTIVE_SELECTOR)) return;
    gesturePointerId = event.pointerId;
    gestureStartX = event.clientX;
    gestureStartY = event.clientY;
    gestureIsSparkler = false;
  };

  const handlePointerMove = (event: PointerEvent) => {
    if (event.pointerId !== gesturePointerId) return;
    if (!activeRef.current) {
      resetGesture();
      return;
    }
    if (!gestureIsSparkler) {
      const dx = event.clientX - gestureStartX;
      const dy = event.clientY - gestureStartY;
      const threshold = event.pointerType === 'touch' ? 10 : 6;
      if (dx * dx + dy * dy < threshold * threshold) return;
      gestureIsSparkler = true;
      sparkler.begin(gestureStartX, gestureStartY);
    }
    const coalesced = event.getCoalescedEvents?.();
    if (coalesced && coalesced.length > 0) {
      for (const e of coalesced) sparkler.extend(e.clientX, e.clientY);
    } else {
      sparkler.extend(event.clientX, event.clientY);
    }
    wakeLoop();
  };

  const handlePointerEnd = (event: PointerEvent) => {
    if (event.pointerId !== gesturePointerId) return;
    const shouldLaunch =
      event.type === 'pointerup' &&
      !gestureIsSparkler &&
      activeRef.current &&
      clickToLaunchRef.current;
    resetGesture();
    if (shouldLaunch) launchAt(gestureStartX, gestureStartY);
  };

  // iOS Safari 中 pointerdown 不一定被视为有效音频激活手势，需同时在 touchend / pointerup / click 中解锁
  const handleSoftGestureUnlock = () => {
    soundEngineRef.current?.unlockFromUserGesture();
  };
  const handleCommittedGestureUnlock = () => {
    soundEngineRef.current?.unlockFromUserGesture({
      recreateIfSuspended: activeRef.current,
    });
  };
  window.addEventListener('pointerdown', handlePointerDown, true);
  window.addEventListener('pointermove', handlePointerMove, { capture: true, passive: true });
  window.addEventListener('pointerup', handlePointerEnd, true);
  window.addEventListener('pointercancel', handlePointerEnd, true);
  window.addEventListener('touchend', handleSoftGestureUnlock, true);
  window.addEventListener('pointerup', handleSoftGestureUnlock, true);
  window.addEventListener('click', handleCommittedGestureUnlock, true);
  window.addEventListener('keydown', handleCommittedGestureUnlock, true);

  const getTimelineSec = (): number => {
    if (manualReplayStartSimSec !== null) {
      return simTime - manualReplayStartSimSec;
    }
    const synced = getElapsedSecRef.current?.();
    if (typeof synced === 'number' && Number.isFinite(synced)) {
      return Math.max(0, synced);
    }
    return fallbackMessageClock;
  };

  const handleVisibilityChange = () => {
    if (!document.hidden) {
      lastTime = performance.now();
      if (activeRef.current && manualReplayStartSimSec === null) {
        const timelineSec = getTimelineSec();
        if (timelineSec >= activeSlotEndSec) {
          activeMessageRunId++;
          messageSparkReserve = 0;
          centerClearUntil = 0;
          clearAuthorTimer();
          setAuthor(null);
        }
      }
      if (activeRef.current || rockets.length > 0 || sparks.length > 0 || glows.length > 0) {
        wakeLoop();
      }
    }
  };
  document.addEventListener('visibilitychange', handleVisibilityChange);

  const tick = (now: number) => {
    rafId = null;
    inTick = true;

    const rawDt = (now - lastTime) / 1000;
    lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
    const frameScale = dt * 60;
    simTime += dt;

    windX = Math.sin(now * 0.00025) * 11;

    const isActiveNow = activeRef.current;
    if (isActiveNow && !wasActive) {
      wasActive = true;
      centerClearUntil = 0;
      lastPhoebeAt = simTime;
      fallbackMessageClock = 0;
      manualReplayStartSimSec = null;
      lastDispatchedSlotIndex = -1;
      activeSlotEndSec = -Infinity;
      activeSlotIsLast = false;
      syncedInitialSlot = false;
      openingShowLaunched = false;
      activeMessageRunId++;
      const shouldPlayMessages = enableMessagesRef.current;
      messagesFinished = !shouldPlayMessages;
      if (!pausedRef.current) {
        const initialTimelineSec = shouldPlayMessages ? getTimelineSec() : 0;
        if (!shouldPlayMessages || initialTimelineSec <= 2.5) {
          launchOpeningShow(makeChoreographyContext());
          openingShowLaunched = true;
          nextAutoLaunchIn = 3.6;
        } else {
          nextAutoLaunchIn = 0.45;
        }
      }
    } else if (!isActiveNow && wasActive) {
      wasActive = false;
      centerClearUntil = 0;
      manualReplayStartSimSec = null;
      syncedInitialSlot = false;
      openingShowLaunched = false;
      activeMessageRunId++;
      messageSparkReserve = 0;
      clearAllTimers();
      rockets.length = 0;
      recycleAllSparks();
      glows.length = 0;
      clearAuthorTimer();
      setAuthor(null);
      gesturePointerId = null;
      gestureIsSparkler = false;
      sparkler.clear();
    }

    if (isActiveNow && !pausedRef.current && !document.hidden) {
      fallbackMessageClock += rawDt;

      const allowMessages = enableMessagesRef.current || manualReplayStartSimSec !== null;
      if (allowMessages && messagesLoadFailed && !messagesFinished) {
        messagesFinished = true;
        onMessagesFinishedRef.current?.(true);
        if (!openingShowLaunched) {
          launchOpeningShow(makeChoreographyContext());
          openingShowLaunched = true;
          nextAutoLaunchIn = 3.6;
        }
      } else if (allowMessages && scheduleSlots.length > 0) {
        const timelineSec = getTimelineSec();
        const lastSlot = scheduleSlots[scheduleSlots.length - 1];

        if (!syncedInitialSlot) {
          syncedInitialSlot = true;
          if (timelineSec >= lastSlot.endSec) {
            lastDispatchedSlotIndex = scheduleSlots.length - 1;
            activeSlotEndSec = lastSlot.endSec;
            activeSlotIsLast = true;
            messagesFinished = true;
            onMessagesFinishedRef.current?.(true);
            if (!openingShowLaunched) {
              launchOpeningShow(makeChoreographyContext());
              openingShowLaunched = true;
              nextAutoLaunchIn = 3.6;
            }
          } else {
            const currentIdx = scheduleSlots.findIndex((slot) => slot.endSec > timelineSec);
            if (currentIdx !== -1) {
              const slot = scheduleSlots[currentIdx];
              if (timelineSec < slot.startSec) {
                lastDispatchedSlotIndex = currentIdx - 1;
                if (currentIdx === 0 && !openingShowLaunched) {
                  launchOpeningShow(makeChoreographyContext());
                  openingShowLaunched = true;
                  nextAutoLaunchIn = 3.6;
                }
              } else {
                lastDispatchedSlotIndex = currentIdx;
                activeSlotEndSec = slot.endSec;
                activeSlotIsLast = slot.isLast;
                const remainingSec = slot.endSec - timelineSec;
                if (remainingSec >= MIN_JOIN_MESSAGE_REMAINING_SEC) {
                  launchMessage(slot, timelineSec - slot.startSec);
                }
              }
            }
          }
        } else {
          if (activeSlotIsLast && !messagesFinished && timelineSec >= activeSlotEndSec) {
            messagesFinished = true;
            onMessagesFinishedRef.current?.(false);
          }

          while (lastDispatchedSlotIndex + 1 < scheduleSlots.length) {
            const nextSlot = scheduleSlots[lastDispatchedSlotIndex + 1];
            if (timelineSec < nextSlot.startSec) break;

            lastDispatchedSlotIndex = nextSlot.index;
            activeSlotEndSec = nextSlot.endSec;
            activeSlotIsLast = nextSlot.isLast;

            if (timelineSec >= nextSlot.endSec) {
              if (nextSlot.isLast && !messagesFinished) {
                messagesFinished = true;
                onMessagesFinishedRef.current?.(true);
              }
              continue;
            }

            const elapsedInSlot = Math.max(0, timelineSec - nextSlot.startSec);
            const remainingSec = nextSlot.endSec - timelineSec;
            if (elapsedInSlot <= 0.5) {
              launchMessage(nextSlot, 0);
            } else if (remainingSec >= MIN_JOIN_MESSAGE_REMAINING_SEC) {
              launchMessage(nextSlot, elapsedInSlot);
            }
            break;
          }
        }
      }

      const autoLaunchRate = (messagesFinished ? 0.78 : 1) * (isMobilePortrait ? 1.2 : 1);
      if (simTime >= centerClearUntil && simTime - lastPhoebeAt >= 5) {
        spawnPhoebeRocket();
        nextAutoLaunchIn = Math.max(nextAutoLaunchIn, rand(1.1, 1.6) * autoLaunchRate);
      }

      nextAutoLaunchIn -= dt;
      if (nextAutoLaunchIn <= 0) {
        if (simTime < centerClearUntil) {
          if (isMobilePortrait) {
            const pos = pickPortraitAccentPos();
            spawnRocket({
              startX: pos.x,
              targetX: pos.x,
              targetY: pos.y,
              kind: Math.random() < 0.35 ? 'silverStrobe' : 'peonyClassic',
              scale: 0.72,
              silentLaunch: true,
            });
            nextAutoLaunchIn = rand(1.15, 1.75) * (messagesFinished ? 0.78 : 1);
          } else {
            const sideX =
              Math.random() < 0.5
                ? rand(width * 0.06, width * 0.11)
                : rand(width * 0.89, width * 0.94);
            spawnRocket({
              startX: sideX,
              targetX: sideX,
              targetY: rand(height * 0.18, height * 0.38),
              kind: 'peonyClassic',
              scale: 0.92,
              silentLaunch: true,
            });
            nextAutoLaunchIn = rand(0.65, 1.05) * autoLaunchRate;
          }
        } else {
          const roll = Math.random();
          if (simTime - lastPhoebeAt >= 5 || roll < 0.3) {
            spawnPhoebeRocket();
            nextAutoLaunchIn = rand(1.3, 1.9) * autoLaunchRate;
          } else if (roll < 0.56) {
            const offset = isMobilePortrait ? rand(0.2, 0.3) : rand(0.16, 0.34);
            const ty = isMobilePortrait
              ? rand(height * 0.14, height * 0.38)
              : rand(height * 0.14, height * 0.34);
            const pairRoll = Math.random();
            const kind: ShellKind =
              pairRoll < 0.2
                ? 'solidHeart'
                : pairRoll < 0.4
                  ? 'solidStar'
                  : pick([
                      'kamuro',
                      'chrysanthemumPistil',
                      'silverStrobe',
                      'goldenPalm',
                    ] as const);
            const [outerRamp, innerRamp] = pick(SHELL_PAIRS);
            const sc = isMobilePortrait ? rand(1.06, 1.28) : rand(1.18, 1.42);
            spawnRocket({
              targetX: width * offset,
              targetY: ty,
              kind,
              outerRamp,
              innerRamp,
              scale: sc,
            });
            spawnRocket({
              targetX: width * (1 - offset),
              targetY: isMobilePortrait ? ty + rand(-height * 0.03, height * 0.03) : ty,
              kind,
              outerRamp,
              innerRamp,
              scale: sc,
              silentLaunch: true,
            });
            nextAutoLaunchIn = rand(1.15, 1.75) * autoLaunchRate;
          } else if (roll < 0.7) {
            const burstCount = isMobilePortrait ? 2 : 3;
            for (let i = 0; i < burstCount; i++) {
              schedule(() => {
                if (!activeRef.current || pausedRef.current || simTime < centerClearUntil) {
                  return;
                }
                spawnRocket({
                  targetX: isMobilePortrait
                    ? rand(width * 0.18, width * 0.82)
                    : rand(width * 0.15, width * 0.85),
                  targetY: isMobilePortrait
                    ? rand(height * 0.12, height * 0.44)
                    : rand(height * 0.13, height * 0.38),
                  scale: isMobilePortrait ? rand(1.04, 1.26) : rand(1.12, 1.38),
                });
              }, i * (isMobilePortrait ? 240 : 190));
            }
            nextAutoLaunchIn = rand(1.45, 2.1) * autoLaunchRate;
          } else {
            spawnRocket();
            nextAutoLaunchIn = rand(0.58, 1.15) * autoLaunchRate;
          }
        }
      }
    }

    ctx.clearRect(0, 0, width, height);

    const hasParticles =
      rockets.length > 0 || sparks.length > 0 || glows.length > 0 || sparkler.hasContent();
    if (!hasParticles) {
      inTick = false;
      if (isActiveNow && rafId === null) {
        rafId = window.requestAnimationFrame(tick);
      }
      return;
    }

    if (rafId === null) {
      rafId = window.requestAnimationFrame(tick);
    }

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
          r.kind === 'hollowHeart' || r.kind === 'solidHeart' ? 7 : r.kind === 'phoebe' ? 10 : 0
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
    inTick = false;
  };

  if (activeRef.current) {
    wakeLoop();
  }

  const dispose = () => {
    configRequest.abort();
    cancelGlyphPrewarm?.();
    if (rafId !== null) window.cancelAnimationFrame(rafId);
    clearAllTimers();
    window.removeEventListener('resize', resize);
    window.removeEventListener('orientationchange', resize);
    window.visualViewport?.removeEventListener('resize', resize);
    window.removeEventListener('pointerdown', handlePointerDown, true);
    window.removeEventListener('pointermove', handlePointerMove, true);
    window.removeEventListener('pointerup', handlePointerEnd, true);
    window.removeEventListener('pointercancel', handlePointerEnd, true);
    window.removeEventListener('touchend', handleSoftGestureUnlock, true);
    window.removeEventListener('pointerup', handleSoftGestureUnlock, true);
    window.removeEventListener('click', handleCommittedGestureUnlock, true);
    window.removeEventListener('keydown', handleCommittedGestureUnlock, true);
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    rampAtlas.width = 0;
    rampAtlas.height = 0;
  };

  return {
    launchSalvo,
    launchPhoebe,
    playMessages,
    launchAt,
    wakeLoop,
    dispose,
  };
}
