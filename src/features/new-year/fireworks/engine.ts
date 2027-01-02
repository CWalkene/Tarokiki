import type React from 'react';
import type { FireworkSoundEngine } from '../../../audio/fireworkAudio';
import { clamp } from '../../../lib/random';
import { getViewportSize } from '../../../lib/viewport';
import { launchFinaleVolley, launchOpeningShow } from './choreography';
import { createMessagePlayer } from './messagePlayer';
import { bakeRamps } from './ramps';
import { createFireworksRenderer } from './renderer';
import { createShellSystem } from './shells';
import { createSparkler } from './sparkler';
import {
  FINALE_FLIGHT_SEC,
  INTERACTIVE_SELECTOR,
  ROCKET_TRAIL_CAP,
  SHELL_PAIRS,
  pick,
  pickKind,
  pickOrdinaryKind,
  rand,
  type FireworkAuthor,
  type Rocket,
  type ShellKind,
  type SpawnRocketOptions,
} from './types';

export interface FireworksEngineDeps {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  activeRef: React.MutableRefObject<boolean>;
  clickToLaunchRef: React.MutableRefObject<boolean>;
  enableMessagesRef: React.MutableRefObject<boolean>;
  getMessageBounds: () => { left: number; right: number; top: number; bottom: number } | null;
  getElapsedSecRef: React.MutableRefObject<(() => number | null) | undefined>;
  onMessagesFinishedRef: React.MutableRefObject<((alreadyFinished?: boolean) => void) | undefined>;
  soundEngineRef: React.MutableRefObject<FireworkSoundEngine | null>;
  setAuthor: React.Dispatch<React.SetStateAction<FireworkAuthor | null>>;
}

export interface FireworksEngineController {
  launchAt: (clientX: number, clientY: number) => void;
  launchPaperPlane: () => void;
  wakeLoop: () => void;
  dispose: () => void;
}

export function createFireworksEngine(deps: FireworksEngineDeps): FireworksEngineController {
  const {
    canvas,
    ctx,
    activeRef,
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

  const initialVp = getViewportSize();
  let width = initialVp.vw;
  let height = initialVp.vh;
  let isPortrait = height > width * 1.1;
  let isMobilePortrait = width < 640 && height > width * 1.15;
  let dpr = Math.min(window.devicePixelRatio || 1, isMobilePortrait ? 1.5 : 1.35);
  let maxSparks = width < 768 ? 1050 : 1750;

  const getFireworkScaleFactor = () => {
    if (isMobilePortrait) {
      return clamp(width / 680, 0.46, 0.64);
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
  const timers = new Set<number>();

  let rafId: number | null = null;
  let inTick = false;
  let lastTime = performance.now();
  let simTime = 0;
  let nextAutoLaunchIn = 0.2;
  let lastPhoebeAt = 0;
  let fallbackMessageClock = 0;
  let openingShowLaunched = false;
  let finaleTriggered = false;
  let finaleOpeningEnd = 0;
  let finaleFrenzyUntil = 0;
  let finaleChromeNotified = false;
  let wasActive = false;
  let windX = 0;

  const schedule = (fn: () => void, delayMs: number) => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      fn();
    }, delayMs);
    timers.add(id);
  };

  const clearAllTimers = () => {
    timers.forEach((id) => window.clearTimeout(id));
    timers.clear();
  };

  const getViewport = () => ({ width, height, isPortrait, isMobilePortrait, maxSparks });

  // messagePlayer 与 shells 互相读取对方状态（预留火花数 / 爱心轮廓点）
  let getMessageSparkReserve = () => 0;
  const shells = createShellSystem({
    getViewport,
    getMessageSparkReserve: () => getMessageSparkReserve(),
    soundEngineRef,
  });

  const renderer = createFireworksRenderer({
    rampAtlas,
    ramps,
    shells,
    sparkler,
  });

  const pickPortraitAccentPos = () => {
    const messageTopY = messagePlayer.getMessageTopY();
    const messageBottomY = messagePlayer.getMessageBottomY();
    const topHeadroom = messageTopY - height * 0.08;
    const bottomSpace = height * 0.53 - messageBottomY;
    const useBottom = bottomSpace > 56 && (topHeadroom < 44 || Math.random() < 0.42);
    const x =
      Math.random() < 0.5 ? rand(width * 0.16, width * 0.3) : rand(width * 0.7, width * 0.84);
    const y = useBottom
      ? rand(Math.min(height * 0.5, messageBottomY + 28), height * 0.52)
      : rand(height * 0.075, clamp(messageTopY - 22, height * 0.11, height * 0.17));
    return { x, y };
  };

  const resolveOrdinaryTargetX = (preferredX?: number): number => {
    if (!finaleTriggered && simTime < messagePlayer.getCenterClearUntil()) {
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
        : clamp(
            targetX +
              rand(
                -width * (isMobilePortrait ? 0.07 : 0.1),
                width * (isMobilePortrait ? 0.07 : 0.1),
              ),
            width * (isMobilePortrait ? 0.14 : 0.08),
            width * (isMobilePortrait ? 0.86 : 0.92),
          ));
    const startY = height + 8;

    const [defaultOuter, defaultInner] =
      kind === 'solidHeart'
        ? ([7, 7] as const)
        : kind === 'solidStar'
          ? ([0, 8] as const)
          : kind === 'paperPlane'
            ? ([12, 1] as const)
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
      patternScale: options?.patternScale,
      silentBurst: options?.silentBurst,
      isMotto: options?.isMotto,
      onBurst: options?.onBurst,
    });
  };

  const triggerFinale = () => {
    if (finaleTriggered) return;
    finaleTriggered = true;
    // 在 02:29.15 统一升空，02:30.00 同一帧齐爆；绽放 1s 后进入 21s 狂暴模式（02:52.00 结束）再回落
    launchFinaleVolley(makeChoreographyContext(), FINALE_FLIGHT_SEC);
    finaleOpeningEnd = simTime + FINALE_FLIGHT_SEC + 1;
    finaleFrenzyUntil = simTime + FINALE_FLIGHT_SEC + 22;
    finaleChromeNotified = false;
    nextAutoLaunchIn = FINALE_FLIGHT_SEC + 1;
    lastPhoebeAt = simTime;
  };

  const messagePlayer = createMessagePlayer({
    activeRef,
    onMessagesFinishedRef,
    onFinaleTrigger: triggerFinale,
    getMessageBounds,
    getViewport,
    getSimTime: () => simTime,
    hollowHeartPoints: shells.hollowHeartPoints,
    spawnRocket,
    schedule,
    setAuthor,
  });
  getMessageSparkReserve = messagePlayer.getMessageSparkReserve;

  const makeChoreographyContext = () => ({
    width,
    height,
    isMobilePortrait,
    isActive: () => activeRef.current,
    spawnRocket,
    schedule,
  });

  const ensureOpeningShow = () => {
    if (openingShowLaunched) return;
    launchOpeningShow(makeChoreographyContext());
    openingShowLaunched = true;
    nextAutoLaunchIn = 3.6;
  };

  const wakeLoop = () => {
    if (rafId !== null || inTick) return;
    lastTime = performance.now();
    rafId = window.requestAnimationFrame(tick);
  };

  const launchAt = (clientX: number, clientY: number) => {
    const clampedX = isMobilePortrait ? clamp(clientX, width * 0.1, width * 0.9) : clientX;
    const clampedY = clamp(clientY, height * 0.08, height * 0.62);
    spawnRocket({
      targetX: clampedX,
      targetY: clampedY,
      scale: isMobilePortrait ? rand(1.06, 1.32) : rand(1.18, 1.48),
    });
    wakeLoop();
  };

  const launchPaperPlane = () => {
    spawnRocket({
      kind: 'paperPlane',
      targetX: isMobilePortrait
        ? rand(width * 0.34, width * 0.66)
        : rand(width * 0.32, width * 0.68),
      targetY: isMobilePortrait
        ? rand(height * 0.2, height * 0.36)
        : rand(height * 0.2, height * 0.38),
      outerRamp: 12,
      innerRamp: 1,
      scale: isMobilePortrait ? 1.18 : 1.32,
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
    if (event.type === 'pointerup') {
      soundEngineRef.current?.unlockFromUserGesture();
    }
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
  window.addEventListener('click', handleCommittedGestureUnlock, true);
  window.addEventListener('keydown', handleCommittedGestureUnlock, true);

  const getTimelineSec = (): number => {
    const synced = getElapsedSecRef.current?.();
    if (typeof synced === 'number' && Number.isFinite(synced)) {
      return Math.max(0, synced);
    }
    return fallbackMessageClock;
  };

  const handleVisibilityChange = () => {
    if (!document.hidden) {
      lastTime = performance.now();
      if (activeRef.current) {
        messagePlayer.handleVisibilityResume(getTimelineSec());
      }
      if (
        activeRef.current ||
        rockets.length > 0 ||
        shells.sparks.length > 0 ||
        shells.glows.length > 0 ||
        sparkler.hasContent()
      ) {
        wakeLoop();
      }
    }
  };
  document.addEventListener('visibilitychange', handleVisibilityChange);

  const stepAutoLaunch = (dt: number) => {
    if (messagePlayer.isInFinaleQuietWindow()) return;
    const centerClearUntil = messagePlayer.getCenterClearUntil();
    const inCenterClear = !finaleTriggered && simTime < centerClearUntil;
    const messagesFinished = messagePlayer.isMessagesFinished();
    const inFinaleFrenzy = simTime < finaleFrenzyUntil;
    if (finaleTriggered && !finaleChromeNotified && finaleFrenzyUntil > 0 && !inFinaleFrenzy) {
      finaleChromeNotified = true;
      onMessagesFinishedRef.current?.(false);
    }
    const autoLaunchRate = inFinaleFrenzy
      ? isMobilePortrait
        ? 0.38
        : 0.24
      : (messagesFinished ? 0.72 : 1) * (isMobilePortrait ? 1.2 : 1);

    if (
      !inCenterClear &&
      !inFinaleFrenzy &&
      simTime >= finaleOpeningEnd &&
      simTime - lastPhoebeAt >= 5
    ) {
      spawnPhoebeRocket();
      nextAutoLaunchIn = Math.max(nextAutoLaunchIn, rand(1.1, 1.6) * autoLaunchRate);
    }

    nextAutoLaunchIn -= dt;
    if (nextAutoLaunchIn > 0) return;

    if (inCenterClear) {
      const accentRoll = Math.random();
      const canSpawnPhoebe = simTime - lastPhoebeAt >= 4.5;

      if (isMobilePortrait) {
        const pos = pickPortraitAccentPos();
        const kind: ShellKind =
          accentRoll < 0.46
            ? 'peonyClassic'
            : accentRoll < 0.74
              ? 'silverStrobe'
              : accentRoll < 0.9
                ? 'paperPlane'
                : canSpawnPhoebe
                  ? 'phoebe'
                  : 'silverStrobe';
        if (kind === 'phoebe') lastPhoebeAt = simTime;
        spawnRocket({
          startX: pos.x,
          targetX: pos.x,
          targetY: pos.y,
          kind,
          outerRamp: kind === 'paperPlane' ? 12 : kind === 'phoebe' ? 10 : undefined,
          innerRamp: kind === 'paperPlane' ? 1 : kind === 'phoebe' ? 11 : undefined,
          scale: kind === 'paperPlane' ? 1.05 : 0.72,
          patternScale: kind === 'phoebe' ? 0.4 : undefined,
          silentLaunch: true,
        });
        nextAutoLaunchIn = rand(0.9, 1.4) * (messagesFinished ? 0.78 : 1);
      } else {
        const kind: ShellKind =
          accentRoll < 0.46
            ? 'peonyClassic'
            : accentRoll < 0.7
              ? 'silverStrobe'
              : accentRoll < 0.88
                ? 'paperPlane'
                : canSpawnPhoebe
                  ? 'phoebe'
                  : 'peonyClassic';
        const isShapedAccent = kind === 'paperPlane' || kind === 'phoebe';
        if (kind === 'phoebe') lastPhoebeAt = simTime;
        const sideX = isShapedAccent
          ? Math.random() < 0.5
            ? rand(width * 0.1, width * 0.15)
            : rand(width * 0.85, width * 0.9)
          : Math.random() < 0.5
            ? rand(width * 0.06, width * 0.11)
            : rand(width * 0.89, width * 0.94);
        spawnRocket({
          startX: sideX,
          targetX: sideX,
          targetY: rand(height * 0.18, height * 0.38),
          kind,
          outerRamp: kind === 'paperPlane' ? 12 : kind === 'phoebe' ? 10 : undefined,
          innerRamp: kind === 'paperPlane' ? 1 : kind === 'phoebe' ? 11 : undefined,
          scale: kind === 'paperPlane' ? 0.68 : 0.92,
          patternScale: kind === 'phoebe' ? 0.5 : undefined,
          silentLaunch: true,
        });
        nextAutoLaunchIn = rand(0.45, 0.8) * autoLaunchRate;
      }
      return;
    }

    const roll = Math.random();
    const phoebeCut = inFinaleFrenzy ? 0 : 0.16;
    const pairCut = inFinaleFrenzy ? 0.44 : 0.44;
    const burstCut = inFinaleFrenzy ? 0.86 : 0.6;
    if (roll < phoebeCut) {
      spawnPhoebeRocket();
      nextAutoLaunchIn = rand(1.3, 1.9) * autoLaunchRate;
    } else if (roll < pairCut) {
      const offset = isMobilePortrait ? rand(0.2, 0.3) : rand(0.16, 0.34);
      const ty = isMobilePortrait
        ? rand(height * 0.14, height * 0.38)
        : rand(height * 0.14, height * 0.34);
      const pairRoll = Math.random();
      const kind: ShellKind = inFinaleFrenzy
        ? pick(['kamuro', 'chrysanthemumPistil', 'silverStrobe', 'goldenPalm'] as const)
        : pairRoll < 0.12
          ? 'solidHeart'
          : pairRoll < 0.24
            ? 'solidStar'
            : pairRoll < 0.34
              ? 'paperPlane'
              : pick(['kamuro', 'chrysanthemumPistil', 'silverStrobe', 'goldenPalm'] as const);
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
    } else if (roll < burstCut) {
      const burstCount = inFinaleFrenzy
        ? isMobilePortrait
          ? 3
          : Math.random() < 0.5
            ? 4
            : 5
        : isMobilePortrait
          ? 2
          : 3;
      const burstGapMs = inFinaleFrenzy
        ? isMobilePortrait
          ? 140
          : 110
        : isMobilePortrait
          ? 240
          : 190;
      for (let i = 0; i < burstCount; i++) {
        schedule(() => {
          if (
            !activeRef.current ||
            messagePlayer.isInFinaleQuietWindow() ||
            (!finaleTriggered && simTime < messagePlayer.getCenterClearUntil())
          ) {
            return;
          }
          spawnRocket({
            targetX: isMobilePortrait
              ? rand(width * 0.18, width * 0.82)
              : rand(width * 0.12, width * 0.88),
            targetY: isMobilePortrait
              ? rand(height * 0.12, height * 0.44)
              : rand(height * 0.12, height * 0.4),
            kind: inFinaleFrenzy ? pickOrdinaryKind() : undefined,
            scale: isMobilePortrait ? rand(1.04, 1.26) : rand(1.12, 1.42),
            silentLaunch: inFinaleFrenzy && i > 0,
          });
        }, i * burstGapMs);
      }
      nextAutoLaunchIn = rand(1.45, 2.1) * autoLaunchRate;
    } else {
      spawnRocket(inFinaleFrenzy ? { kind: pickOrdinaryKind() } : undefined);
      nextAutoLaunchIn = rand(0.58, 1.15) * autoLaunchRate;
    }
  };

  const tick = (now: number) => {
    if (document.hidden) {
      rafId = null;
      return;
    }
    rafId = null;
    inTick = true;

    const rawDt = (now - lastTime) / 1000;
    lastTime = now;
    const dt = clamp(rawDt, 0.001, 0.05);
    const frameScale = dt * 60;
    simTime += dt;
    windX = Math.sin(now * 0.00025) * 11;

    const isActiveNow = activeRef.current;
    if (isActiveNow && !wasActive) {
      wasActive = true;
      lastPhoebeAt = simTime;
      fallbackMessageClock = 0;
      openingShowLaunched = false;
      finaleTriggered = false;
      finaleOpeningEnd = 0;
      finaleFrenzyUntil = 0;
      finaleChromeNotified = false;
      const shouldPlayMessages = enableMessagesRef.current;
      messagePlayer.resetOnActivate(shouldPlayMessages);
      const initialTimelineSec = shouldPlayMessages ? getTimelineSec() : 0;
      if (!shouldPlayMessages || initialTimelineSec <= 2.5) {
        ensureOpeningShow();
      } else {
        nextAutoLaunchIn = 0.45;
      }
    } else if (!isActiveNow && wasActive) {
      wasActive = false;
      openingShowLaunched = false;
      finaleTriggered = false;
      finaleOpeningEnd = 0;
      finaleFrenzyUntil = 0;
      finaleChromeNotified = false;
      clearAllTimers();
      rockets.length = 0;
      shells.clear();
      messagePlayer.resetOnDeactivate();
      gesturePointerId = null;
      gestureIsSparkler = false;
      sparkler.clear();
    }

    if (isActiveNow && !document.hidden) {
      fallbackMessageClock += rawDt;
      if (enableMessagesRef.current) {
        messagePlayer.step(getTimelineSec(), ensureOpeningShow);
      }
      stepAutoLaunch(dt);
    }

    ctx.clearRect(0, 0, width, height);

    const hasParticles =
      rockets.length > 0 ||
      shells.sparks.length > 0 ||
      shells.glows.length > 0 ||
      sparkler.hasContent();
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

    renderer.renderFrame(ctx, {
      width,
      height,
      isMobilePortrait,
      dt,
      frameScale,
      windX,
      rockets,
    });
    inTick = false;
  };

  if (activeRef.current) {
    wakeLoop();
  }

  const dispose = () => {
    messagePlayer.dispose();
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
    window.removeEventListener('click', handleCommittedGestureUnlock, true);
    window.removeEventListener('keydown', handleCommittedGestureUnlock, true);
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    rampAtlas.width = 0;
    rampAtlas.height = 0;
  };

  return {
    launchAt,
    launchPaperPlane,
    wakeLoop,
    dispose,
  };
}
