import { recordRound } from '../utils/arcade';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ChevronRight,
  Crown,
  Loader2,
  RotateCcw,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { StarSparkle } from '../components/EditorialOrnaments';
import { LanguageToggle } from '../components/LanguageToggle';
import { getPlayerNameErrorText } from '../components/MergeLeaderboardModal';
import {
  PinballLeaderboardModal,
  PinballLeaderboardPanel,
} from '../components/PinballLeaderboardModal';
import { triggerHaptic } from '../components/merge/prefs';
import {
  loadPinballBestScore,
  loadPinballMuted,
  savePinballBestScore,
  savePinballMuted,
} from '../components/pinball/prefs';
import {
  MAX_CANVAS_DPR,
  renderPinballWorld,
  type PinballAssets,
  type PinballBannerLabels,
} from '../components/pinball/render';
import { usePinballLeaderboard } from '../components/pinball/usePinballLeaderboard';
import { useLocale } from '../context/LocaleContext';
import { useRadioActions } from '../context/RadioContext';
import { resolveAsset } from '../utils/assets';
import { useHoliday } from '../utils/holidays';
import { releasePlaybackAudioSession } from '../utils/audioCompat';
import {
  INITIAL_BALLS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  cancelPlungerCharge,
  createInitialPinballWorld,
  hasBallReadyToLaunch,
  launchPlunger,
  nudgeTable,
  stepPinballWorld,
  type PinballEvent,
  type PinballWorldState,
} from '../utils/pinballGame';
import { MAX_PLAYER_NAME_LENGTH } from '../utils/pinballLeaderboard';
import { phoebeVoice } from '../utils/phoebeVoice';
import { useSiteConfig } from '../utils/siteConfig';

interface HudSnapshot {
  score: number;
  bestScore: number;
  ballsRemaining: number;
  multiplier: number;
  combo: number;
  maxCombo: number;
  targetSetsCleared: number;
  ballSaveActive: boolean;
  readyToLaunch: boolean;
  multiballActive: boolean;
  tilted: boolean;
  gameOver: boolean;
  isNewRecord: boolean;
}

function makeHudSnapshot(
  world: PinballWorldState,
  bestScore: number,
  isNewRecord: boolean,
): HudSnapshot {
  return {
    score: world.score,
    bestScore,
    ballsRemaining: world.ballsRemaining,
    multiplier: world.multiplier,
    combo: world.combo,
    maxCombo: world.maxCombo,
    targetSetsCleared: world.targetSetsCleared,
    ballSaveActive: world.ballSaveTimer > 0,
    readyToLaunch: hasBallReadyToLaunch(world),
    multiballActive: world.multiballActive,
    tilted: world.tilted,
    gameOver: world.gameOver,
    isNewRecord,
  };
}

export const PhoebePinballPage: React.FC = () => {
  const { isEn, t } = useLocale();
  const { setDucking } = useRadioActions();
  const isChristmas = useHoliday('christmas');
  const siteConfig = useSiteConfig();

  const pb = t.phoebePinball;
  const commonLb = t.mergeTarokiki.leaderboard;
  const leaderboardMode = siteConfig.leaderboard.mode;
  const leaderboardHidden = leaderboardMode === 'hidden';
  const leaderboardReadOnly = leaderboardMode === 'readonly';
  const leaderboardReadOnlyNotice = leaderboardReadOnly
    ? isEn
      ? siteConfig.leaderboard.noticeEn ||
        siteConfig.leaderboard.noticeZh ||
        'Submissions paused temporarily.'
      : siteConfig.leaderboard.noticeZh ||
        siteConfig.leaderboard.noticeEn ||
        '排行榜暂休中，当前仅展示历史榜单。'
    : '';

  const phoebeSrc = useMemo(
    () => resolveAsset(isChristmas ? 'images/phoebe-chibi-xmas.webp' : 'images/phoebe-chibi.webp'),
    [isChristmas],
  );

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playZoneRef = useRef<HTMLDivElement | null>(null);
  const worldRef = useRef<PinballWorldState>(createInitialPinballWorld());
  const assetsRef = useRef<PinballAssets>({
    tiers: Array.from({ length: 10 }, () => null),
    phoebe: null,
  });
  const dprRef = useRef(1);
  const renderDirtyRef = useRef(true);
  const wakeLoopRef = useRef<() => void>(() => {});
  const inputRef = useRef({
    leftFlipper: false,
    rightFlipper: false,
    plungerHeld: false,
  });
  const leftKeyRef = useRef(false);
  const rightKeyRef = useRef(false);
  const plungerKeyRef = useRef(false);
  const leftPointersRef = useRef<Set<number>>(new Set());
  const rightPointersRef = useRef<Set<number>>(new Set());
  const plungerPointersRef = useRef<Set<number>>(new Set());
  const canvasPointerRoleRef = useRef<
    Map<number, { role: 'left' | 'right' | 'plunger'; pointerType: string }>
  >(new Map());
  const mutedRef = useRef(false);
  const bestScoreRef = useRef(0);
  const isNewRecordRef = useRef(false);
  const roundEndedReportedRef = useRef(false);
  const didSpeakRef = useRef(false);

  const [muted, setMuted] = useState<boolean>(() => {
    const initial = loadPinballMuted();
    mutedRef.current = initial;
    return initial;
  });
  const [plungerActiveUi, setPlungerActiveUi] = useState(false);

  const [hud, setHud] = useState<HudSnapshot>(() => {
    const best = loadPinballBestScore();
    bestScoreRef.current = best;
    return makeHudSnapshot(worldRef.current, best, false);
  });

  const bannerLabels = useMemo<PinballBannerLabels>(
    () => ({
      ballSave: pb.banners.ballSave,
      multiball: pb.banners.multiball,
      multiplierUp: pb.banners.multiplierUp,
      targetsCleared: pb.banners.targetsCleared,
      tilt: pb.banners.tilt,
      pullHint: pb.pullHint,
    }),
    [pb.banners, pb.pullHint],
  );
  const bannerLabelsRef = useRef(bannerLabels);
  bannerLabelsRef.current = bannerLabels;

  const getCurrentScore = useCallback(() => worldRef.current.score, []);
  const {
    playerName,
    nameInput,
    setNameInput,
    nameError,
    setNameError,
    submitState,
    leaderboardOpen,
    leaderboardStatus,
    leaderboardEntries,
    playerStanding,
    refreshLeaderboard,
    handleSavePlayerName,
    handleOpenLeaderboard,
    handleCloseLeaderboard,
    handleTopCardClick,
    handleGameOverSubmitName,
    resetForNewRound,
    onRoundFinished,
  } = usePinballLeaderboard({
    leaderboardHidden,
    leaderboardReadOnly,
    getCurrentScore,
  });

  const onRoundFinishedRef = useRef(onRoundFinished);
  onRoundFinishedRef.current = onRoundFinished;

  const handleSpeakingChange = useCallback(
    (speaking: boolean) => {
      if (!speaking) {
        didSpeakRef.current = false;
      }
      setDucking(speaking, 'phoebe');
    },
    [setDucking],
  );

  const triggerEventEffects = useCallback(
    (event: PinballEvent) => {
      if (event.hapticMs > 0) {
        triggerHaptic(event.hapticMs);
      }
      if (mutedRef.current) return;
      for (const sound of event.sounds) {
        if (sound.type === 'voice') {
          didSpeakRef.current = true;
          phoebeVoice.playRandomParallel({
            fromUserGesture: false,
            onSpeakingChange: handleSpeakingChange,
          });
        }
      }
    },
    [handleSpeakingChange],
  );
  const triggerEffectsRef = useRef(triggerEventEffects);
  triggerEffectsRef.current = triggerEventEffects;

  // 预加载 1..9 芋圆子贴图与全部语音（不随节日贴图切换重复加载）
  useEffect(() => {
    let cancelled = false;
    for (let tier = 1; tier <= 9; tier += 1) {
      const img = new Image();
      img.src = resolveAsset(`images/merge-tarokiki/${tier}.webp`);
      img.onload = () => {
        if (!cancelled) {
          assetsRef.current.tiers[tier] = img;
          renderDirtyRef.current = true;
          wakeLoopRef.current();
        }
      };
    }
    phoebeVoice.preloadAll();
    return () => {
      cancelled = true;
    };
  }, []);

  // 预加载菲比头像（随节日贴图切换单独更新）
  useEffect(() => {
    let cancelled = false;
    const phoebeImg = new Image();
    phoebeImg.src = phoebeSrc;
    phoebeImg.onload = () => {
      if (!cancelled) {
        assetsRef.current.phoebe = phoebeImg;
        renderDirtyRef.current = true;
        wakeLoopRef.current();
      }
    };
    return () => {
      cancelled = true;
    };
  }, [phoebeSrc]);

  // 离开页面时释放音频会话，若本页触发过菲比语音则一并停播并恢复电台音量
  useEffect(() => {
    return () => {
      if (didSpeakRef.current) {
        phoebeVoice.stop();
        didSpeakRef.current = false;
        setDucking(false, 'phoebe');
      }
      releasePlaybackAudioSession('phoebe-voice');
    };
  }, [setDucking]);

  // 在 touchend 同步预热音频（passive 不阻断滚动），覆盖画布及左右空白扩展触控区，兼容安卓/鸿蒙/iOS WebView 解锁
  useEffect(() => {
    const playZone = playZoneRef.current;
    if (!playZone) return;
    const onTouchEnd = () => {
      if (mutedRef.current) return;
      phoebeVoice.warmUpFromUserGesture();
    };
    playZone.addEventListener('touchend', onTouchEnd, { passive: true });
    return () => {
      playZone.removeEventListener('touchend', onTouchEnd);
    };
  }, []);

  const handleToggleMute = useCallback(() => {
    const next = !mutedRef.current;
    mutedRef.current = next;
    setMuted(next);
    savePinballMuted(next);
    if (next) {
      if (didSpeakRef.current) {
        phoebeVoice.stop();
        didSpeakRef.current = false;
        setDucking(false, 'phoebe');
      }
    } else {
      phoebeVoice.warmUpFromUserGesture();
    }
  }, [setDucking]);

  const syncInputState = useCallback(() => {
    const left = leftKeyRef.current || leftPointersRef.current.size > 0;
    const right = rightKeyRef.current || rightPointersRef.current.size > 0;
    const plunger = plungerKeyRef.current || plungerPointersRef.current.size > 0;
    inputRef.current.leftFlipper = left;
    inputRef.current.rightFlipper = right;
    inputRef.current.plungerHeld = plunger;
    setPlungerActiveUi(plunger);
  }, []);

  const clearAllInputs = useCallback(() => {
    leftKeyRef.current = false;
    rightKeyRef.current = false;
    plungerKeyRef.current = false;
    leftPointersRef.current.clear();
    rightPointersRef.current.clear();
    plungerPointersRef.current.clear();
    canvasPointerRoleRef.current.clear();
    cancelPlungerCharge(worldRef.current);
    syncInputState();
  }, [syncInputState]);

  useEffect(() => {
    if (leaderboardOpen) {
      clearAllInputs();
    }
  }, [leaderboardOpen, clearAllInputs]);

  const handleRestart = useCallback(() => {
    worldRef.current = createInitialPinballWorld();
    clearAllInputs();
    isNewRecordRef.current = false;
    roundEndedReportedRef.current = false;
    resetForNewRound();
    renderDirtyRef.current = true;
    wakeLoopRef.current();
    setHud(makeHudSnapshot(worldRef.current, bestScoreRef.current, false));
  }, [clearAllInputs, resetForNewRound]);

  const handleSetLeft = useCallback(
    (pressed: boolean, pointerId?: number) => {
      if (pressed && !mutedRef.current) {
        phoebeVoice.warmUpFromUserGesture();
      }
      if (pointerId !== undefined) {
        if (pressed) leftPointersRef.current.add(pointerId);
        else leftPointersRef.current.delete(pointerId);
      } else {
        leftKeyRef.current = pressed;
      }
      syncInputState();
    },
    [syncInputState],
  );

  const handleSetRight = useCallback(
    (pressed: boolean, pointerId?: number) => {
      if (pressed && !mutedRef.current) {
        phoebeVoice.warmUpFromUserGesture();
      }
      if (pointerId !== undefined) {
        if (pressed) rightPointersRef.current.add(pointerId);
        else rightPointersRef.current.delete(pointerId);
      } else {
        rightKeyRef.current = pressed;
      }
      syncInputState();
    },
    [syncInputState],
  );

  const handlePlungerDown = useCallback(
    (pointerId?: number) => {
      if (!mutedRef.current) {
        phoebeVoice.warmUpFromUserGesture();
      }
      if (pointerId !== undefined) {
        plungerPointersRef.current.add(pointerId);
      } else {
        plungerKeyRef.current = true;
      }
      syncInputState();
    },
    [syncInputState],
  );

  const handlePlungerUp = useCallback(
    (pointerId?: number) => {
      const wasHeld = inputRef.current.plungerHeld;
      if (pointerId !== undefined) {
        plungerPointersRef.current.delete(pointerId);
      } else {
        plungerKeyRef.current = false;
      }
      const stillHeld = plungerKeyRef.current || plungerPointersRef.current.size > 0;
      syncInputState();
      if (wasHeld && !stillHeld) {
        const ev = launchPlunger(worldRef.current);
        triggerEffectsRef.current(ev);
      }
    },
    [syncInputState],
  );

  const releasePointerById = useCallback(
    (pointerId: number, cancel = false) => {
      const entry = canvasPointerRoleRef.current.get(pointerId);
      if (!entry) return;
      canvasPointerRoleRef.current.delete(pointerId);

      if (entry.role === 'plunger') {
        if (cancel) {
          plungerPointersRef.current.delete(pointerId);
          const stillHeld = plungerKeyRef.current || plungerPointersRef.current.size > 0;
          if (!stillHeld) {
            cancelPlungerCharge(worldRef.current);
          }
          syncInputState();
        } else {
          handlePlungerUp(pointerId);
        }
      } else if (entry.role === 'left') {
        handleSetLeft(false, pointerId);
      } else {
        handleSetRight(false, pointerId);
      }
    },
    [handlePlungerUp, handleSetLeft, handleSetRight, syncInputState],
  );

  const clearTouchPointers = useCallback(() => {
    const touchIds: number[] = [];
    canvasPointerRoleRef.current.forEach((entry, pointerId) => {
      if (entry.pointerType === 'touch') {
        touchIds.push(pointerId);
      }
    });
    for (const pointerId of touchIds) {
      releasePointerById(pointerId, true);
    }
  }, [releasePointerById]);

  const handlePlayZonePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (worldRef.current.gameOver || leaderboardOpen) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, a, input, select, textarea, aside, [role="dialog"], [data-no-playzone]')) return;

      const canvasEl = canvasRef.current;
      const rect = canvasEl?.getBoundingClientRect() ?? e.currentTarget.getBoundingClientRect();
      if (rect.width <= 0) return;

      const relX = (e.clientX - rect.left) / rect.width;
      const isInsideCanvas =
        canvasEl !== null &&
        e.clientX >= rect.left &&
        e.clientX <= rect.right &&
        e.clientY >= rect.top &&
        e.clientY <= rect.bottom;
      const world = worldRef.current;
      const canLaunch = hasBallReadyToLaunch(world);
      const onlyWaitingBall = canLaunch && world.balls.length === 1;
      // 仅待发球时球桌与左右空白区按住都可蓄力发射；多球时仅球桌发射道蓄力；其余时间以球桌中线分左右挡板
      const role: 'left' | 'right' | 'plunger' =
        onlyWaitingBall || (canLaunch && isInsideCanvas && relX >= 0.8)
          ? 'plunger'
          : e.clientX < rect.left + rect.width * 0.5
            ? 'left'
            : 'right';

      // 若同一 pointerId 上次抬起事件丢失后被复用，先清理旧角色防止集合永久残留
      releasePointerById(e.pointerId, true);
      canvasPointerRoleRef.current.set(e.pointerId, { role, pointerType: e.pointerType });
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // 部分旧版 WebView 不支持显式捕获指针时忽略
      }

      if (role === 'plunger') handlePlungerDown(e.pointerId);
      else if (role === 'left') handleSetLeft(true, e.pointerId);
      else handleSetRight(true, e.pointerId);
    },
    [handlePlungerDown, handleSetLeft, handleSetRight, leaderboardOpen, releasePointerById],
  );

  const handlePlayZonePointerRelease = useCallback(
    (e: React.PointerEvent<HTMLDivElement>, cancel = false) => {
      releasePointerById(e.pointerId, cancel);
    },
    [releasePointerById],
  );

  const handleNudge = useCallback((dir: 'left' | 'right' | 'up') => {
    if (!mutedRef.current) {
      phoebeVoice.warmUpFromUserGesture();
    }
    const ev = nudgeTable(worldRef.current, dir);
    triggerEffectsRef.current(ev);
  }, []);

  // 键盘事件
  useEffect(() => {
    const isInputFocused = () => {
      const el = document.activeElement;
      if (!el) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || (el as HTMLElement).isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isInputFocused() || leaderboardOpen) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'arrowleft' || key === 'a' || key === 'z' || e.code === 'ShiftLeft') {
        if (!e.repeat) handleSetLeft(true);
        if (key === 'arrowleft') e.preventDefault();
      } else if (
        key === 'arrowright' ||
        key === 'd' ||
        key === 'c' ||
        key === '/' ||
        e.code === 'Slash' ||
        e.code === 'ShiftRight'
      ) {
        if (!e.repeat) handleSetRight(true);
        if (key === 'arrowright' || key === '/' || e.code === 'Slash') e.preventDefault();
      } else if (key === ' ' || key === 'arrowdown' || key === 's' || key === 'enter') {
        if (worldRef.current.gameOver) return;
        e.preventDefault();
        if (!e.repeat) handlePlungerDown();
      } else if (key === 'arrowup' || key === 'w' || key === 'x' || key === '.') {
        e.preventDefault();
        if (!e.repeat) handleNudge('up');
      } else if (key === 'r') {
        if (!e.repeat) handleRestart();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (key === 'arrowleft' || key === 'a' || key === 'z' || e.code === 'ShiftLeft') {
        handleSetLeft(false);
      } else if (
        key === 'arrowright' ||
        key === 'd' ||
        key === 'c' ||
        key === '/' ||
        e.code === 'Slash' ||
        e.code === 'ShiftRight'
      ) {
        handleSetRight(false);
      } else if (key === ' ' || key === 'arrowdown' || key === 's' || key === 'enter') {
        handlePlungerUp();
      }
    };

    const onWindowPointerUp = (e: PointerEvent) => {
      releasePointerById(e.pointerId, false);
    };

    const onWindowPointerCancel = (e: PointerEvent) => {
      releasePointerById(e.pointerId, true);
    };

    const onWindowTouchCancel = (e: TouchEvent) => {
      // Touch.identifier 与 PointerEvent.pointerId 不保证一一对应，仅在无残留触点时清理以避免误断另一指
      if (e.touches.length === 0) {
        clearTouchPointers();
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        clearAllInputs();
      }
    };

    const onBlur = () => {
      clearAllInputs();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('pointerup', onWindowPointerUp, true);
    window.addEventListener('pointercancel', onWindowPointerCancel, true);
    window.addEventListener('touchcancel', onWindowTouchCancel, { passive: true });
    window.addEventListener('blur', onBlur);
    window.addEventListener('pagehide', onBlur);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('pointerup', onWindowPointerUp, true);
      window.removeEventListener('pointercancel', onWindowPointerCancel, true);
      window.removeEventListener('touchcancel', onWindowTouchCancel);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('pagehide', onBlur);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [
    clearAllInputs,
    clearTouchPointers,
    handleNudge,
    handlePlungerDown,
    handlePlungerUp,
    handleRestart,
    handleSetLeft,
    handleSetRight,
    leaderboardOpen,
    releasePointerById,
  ]);

  const hasComboBadge = hud.combo >= 2;

  // Canvas 尺寸与渲染主循环（支持后台暂停、结算静止停帧与尺寸去冗余重设）
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const updateSize = () => {
      const dpr = Math.min(MAX_CANVAS_DPR, window.devicePixelRatio || 1);
      const nextW = Math.round(WORLD_WIDTH * dpr);
      const nextH = Math.round(WORLD_HEIGHT * dpr);
      if (dprRef.current !== dpr || canvas.width !== nextW || canvas.height !== nextH) {
        dprRef.current = dpr;
        canvas.width = nextW;
        canvas.height = nextH;
        renderDirtyRef.current = true;
      }
    };
    updateSize();

    let rafId = 0;
    let lastTs = performance.now();
    let lastHudSync = 0;
    let disposed = false;

    const drawCurrentFrame = () => {
      renderPinballWorld(
        ctx,
        worldRef.current,
        assetsRef.current,
        bannerLabelsRef.current,
        dprRef.current,
      );
      renderDirtyRef.current = false;
    };

    const frame = (ts: number) => {
      rafId = 0;
      if (disposed || document.hidden) return;

      const rawDt = (ts - lastTs) / 1000;
      lastTs = ts;
      const dt = Math.min(0.05, Math.max(0, rawDt));

      const world = worldRef.current;
      if (!world.gameOver) {
        const ev = stepPinballWorld(world, inputRef.current, dt);
        triggerEffectsRef.current(ev);

        if (world.score > bestScoreRef.current) {
          bestScoreRef.current = world.score;
          isNewRecordRef.current = true;
          savePinballBestScore(world.score);
        }

        if (world.gameOver && !roundEndedReportedRef.current) {
          roundEndedReportedRef.current = true;
          recordRound({ game: 'pinball', score: world.score });
          onRoundFinishedRef.current(world.score);
          lastHudSync = ts;
          setHud(makeHudSnapshot(world, bestScoreRef.current, isNewRecordRef.current));
        }
      }

      drawCurrentFrame();

      if (ts - lastHudSync > 70) {
        lastHudSync = ts;
        setHud(makeHudSnapshot(world, bestScoreRef.current, isNewRecordRef.current));
      }

      if (!world.gameOver) {
        rafId = window.requestAnimationFrame(frame);
      }
    };

    const wakeLoop = () => {
      if (disposed || document.hidden) return;
      if (worldRef.current.gameOver) {
        if (renderDirtyRef.current) {
          drawCurrentFrame();
        }
        return;
      }
      if (!rafId) {
        lastTs = performance.now();
        rafId = window.requestAnimationFrame(frame);
      }
    };
    wakeLoopRef.current = wakeLoop;

    const handleResize = () => {
      updateSize();
      wakeLoop();
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else {
        updateSize();
        renderDirtyRef.current = true;
        wakeLoop();
      }
    };

    window.addEventListener('resize', handleResize);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    drawCurrentFrame();
    wakeLoop();

    return () => {
      disposed = true;
      wakeLoopRef.current = () => {};
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  const topEntry = leaderboardEntries[0] ?? null;
  const nameErrorText = getPlayerNameErrorText(nameError, commonLb);
  // 各断点均按首屏完整可见（移动端隐藏刊头后）精确扣除顶部导航/顶栏/HUD/底部提示高度
  const pinballColWidthClass = leaderboardHidden
    ? 'max-w-[min(420px,calc((100svh-160px-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))*440/720))] sm:max-w-[min(440px,calc((100dvh-190px)*440/720))] md:max-w-[min(440px,calc((100dvh-228px)*440/720))]'
    : 'max-w-[min(420px,calc((100svh-196px-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))*440/720))] sm:max-w-[min(440px,calc((100dvh-234px)*440/720))] md:max-w-[min(440px,calc((100dvh-272px)*440/720))]';
  // 榜首横条与三格状态卡保持最小可读宽度（超矮屏不挤压文字且不超出视口）
  const hudMinWidthClass = 'min-w-[min(268px,calc(100vw-2rem))] md:min-w-0';

  const statusCardsContent = (
    <>
      <div className="glass-card flex flex-col items-center justify-center rounded-2xl px-2 py-0.5 text-center sm:px-3 sm:py-1.5">
        <p className="whitespace-nowrap text-[10px] font-medium leading-tight tracking-wider text-[var(--color-ink-soft)] sm:text-[11px]">
          {pb.scoreLabel}
        </p>
        <p className="font-countdown-num mt-0.5 text-base font-semibold leading-none tabular-nums text-[var(--color-ink)] sm:text-xl">
          {hud.score}
        </p>
      </div>

      <div className="glass-card flex flex-col items-center justify-center rounded-2xl px-2 py-0.5 text-center sm:px-3 sm:py-1.5">
        <p className="whitespace-nowrap text-[10px] font-medium leading-tight tracking-wider text-[var(--color-ink-soft)] sm:text-[11px]">
          {isEn ? 'Best' : pb.bestLabel}
        </p>
        <p className="font-countdown-num mt-0.5 text-base font-semibold leading-none tabular-nums text-[var(--color-rose-deep)] sm:text-xl">
          {hud.bestScore}
        </p>
      </div>

      <div className="glass-card flex flex-col items-center justify-center rounded-2xl px-2 py-0.5 text-center sm:px-3 sm:py-1.5">
        <p className="whitespace-nowrap text-[10px] font-medium leading-tight tracking-wider text-[var(--color-ink-soft)] sm:text-[11px]">
          {pb.ballsLabel}
        </p>
        <div
          className="mt-0.5 flex h-4 items-center justify-center gap-1 sm:h-5"
          aria-label={`${pb.ballsLabel}: ${hud.ballsRemaining}`}
        >
          {Array.from({ length: INITIAL_BALLS }).map((_, idx) => (
            <img
              key={idx}
              src={phoebeSrc}
              alt=""
              className={`h-4 w-4 rounded-full border object-cover transition-all sm:h-5 sm:w-5 ${
                idx < hud.ballsRemaining
                  ? 'border-[var(--color-rose)] opacity-100 shadow-sm'
                  : 'border-transparent opacity-20 grayscale'
              }`}
            />
          ))}
        </div>
      </div>
    </>
  );

  return (
    <div className="mt-1 pb-[max(0.375rem,env(safe-area-inset-bottom))] sm:mt-2 md:mt-3 md:pb-3">
      {/* 顶部返回与标题栏（移动端左靠紧致单行并内置中/EN切换；sm+ 三列等分严格对称） */}
      <div className="page-rise flex items-center justify-between gap-1.5 sm:grid sm:grid-cols-[1fr_auto_1fr] sm:gap-3">
        <div className="flex min-w-0 items-center gap-1 sm:gap-2 sm:justify-self-start">
          <Link
            to="/games"
            aria-label={isEn ? 'Back to Games' : '返回游乐园'}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--color-ink-soft)] transition-colors hover:bg-[var(--color-rose)]/12 hover:text-[var(--color-rose-deep)] sm:h-auto sm:w-auto sm:justify-start sm:gap-1 sm:rounded-none sm:text-xs sm:font-medium sm:hover:bg-transparent"
          >
            <ArrowLeft className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">{isEn ? 'Back to Games' : '返回游乐园'}</span>
          </Link>
          <div className="flex min-w-0 items-center gap-1 sm:hidden">
            <h1 className="font-display truncate text-[17px] font-medium leading-tight text-[var(--color-ink)]">
              {pb.title}
            </h1>
          </div>
        </div>

        <div className="hidden items-center gap-2 sm:flex sm:justify-self-center">
          <StarSparkle size={13} className="shrink-0 text-[var(--color-rose)]" />
          <h1 className="font-display whitespace-nowrap text-2xl font-medium text-[var(--color-ink)] md:text-[26px]">
            {pb.title}
          </h1>
          <StarSparkle size={13} className="shrink-0 text-[var(--color-rose)]" />
        </div>

        {/* 右侧操作栏 */}
        <div className="flex shrink-0 items-center gap-1 sm:gap-2 sm:justify-self-end">
          <LanguageToggle compact className="md:hidden" />

          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={muted ? pb.unmute : pb.mute}
            title={muted ? pb.unmute : pb.mute}
            className="glass-card inline-flex h-[30px] w-[30px] cursor-pointer items-center justify-center rounded-full text-[var(--color-ink-soft)] transition-colors hover:text-[var(--color-rose-deep)] sm:h-9 sm:w-9"
          >
            {muted ? <VolumeX className="h-3.5 w-3.5 sm:h-4 sm:w-4" /> : <Volume2 className="h-3.5 w-3.5 sm:h-4 sm:w-4" />}
          </button>

          <button
            type="button"
            onClick={handleRestart}
            aria-label={pb.restart}
            title={pb.restart}
            className="glass-card inline-flex h-[30px] w-[30px] cursor-pointer items-center justify-center gap-1.5 rounded-full text-xs font-medium text-[var(--color-ink)] transition-colors hover:text-[var(--color-rose-deep)] sm:h-9 sm:w-9 md:w-auto md:px-3"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden md:inline">{pb.restart}</span>
          </button>

          {!leaderboardHidden && (
            <button
              type="button"
              onClick={handleOpenLeaderboard}
              aria-label={pb.leaderboard.title}
              title={pb.leaderboard.title}
              className="glass-card inline-flex h-[30px] w-[30px] cursor-pointer items-center justify-center gap-1.5 rounded-full text-xs font-medium text-[var(--color-rose-deep)] transition-colors hover:bg-white/90 sm:h-9 sm:w-9 md:w-auto md:px-3 xl:hidden"
            >
              <Trophy className="h-3.5 w-3.5 text-[#d49a42]" aria-hidden="true" />
              <span className="hidden md:inline">{pb.leaderboard.button}</span>
            </button>
          )}
        </div>
      </div>

      {/* 主体：游戏主列严格居中，宽屏排行榜贴右齐平；左右空白区域同样响应挡板与待发球蓄力 */}
      <div
        ref={playZoneRef}
        className="relative mt-1 flex w-full flex-col items-center select-none [-webkit-touch-callout:none] sm:mt-2 md:mt-3 xl:block"
        onPointerDown={handlePlayZonePointerDown}
        onPointerUp={(e) => handlePlayZonePointerRelease(e)}
        onPointerCancel={(e) => handlePlayZonePointerRelease(e, true)}
        onLostPointerCapture={(e) => handlePlayZonePointerRelease(e, true)}
        onContextMenu={(e) => {
          const target = e.target as HTMLElement | null;
          if (!target?.closest('input, textarea, aside')) {
            e.preventDefault();
          }
        }}
      >
        {!hud.gameOver && <div aria-hidden="true" className="absolute inset-0 touch-none" />}
        {/* 中心游戏主列：榜首横条 + 独立三格状态卡 + 弹球桌（全端严格居中且等宽） */}
        <div
          className={`relative z-[1] mx-auto flex w-full touch-pan-y flex-col items-center gap-1 sm:gap-2 [&_input]:select-text ${pinballColWidthClass}`}
        >
          {/* 常驻全网榜首横条：移动端紧致 32px，桌面 36px 精致胶囊，与合成芋圆子、菲比扫雷一致 */}
          {!leaderboardHidden && (
            <button
              type="button"
              onClick={handleTopCardClick}
              aria-label={pb.leaderboard.title}
              className={`page-rise group flex h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-full border border-[#e6be73]/45 bg-[linear-gradient(90deg,rgba(255,248,232,0.88)_0%,rgba(255,252,246,0.84)_100%)] px-3 py-1 text-left shadow-[0_6px_18px_-12px_rgba(181,116,26,0.35)] backdrop-blur-sm transition-colors [--page-rise-delay:95ms] hover:border-[#d49a42]/70 sm:h-[36px] sm:gap-2.5 sm:px-3.5 sm:py-1.5 ${hudMinWidthClass}`}
            >
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#fff1cc]/90 px-2 py-0.5 text-[11px] font-semibold tracking-wide text-[#b5741a]">
                <Crown className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>{pb.topLabel}</span>
              </span>

              <bdi className="min-w-0 flex-1 truncate text-xs font-medium text-[var(--color-ink)]">
                {topEntry ? (
                  topEntry.displayName
                ) : (
                  <span className="text-[var(--color-ink-soft)]">
                    {leaderboardStatus === 'loading' || leaderboardStatus === 'idle'
                      ? commonLb.loading
                      : leaderboardStatus === 'unavailable'
                        ? commonLb.topUnavailable
                        : commonLb.topEmpty}
                  </span>
                )}
              </bdi>

              <span className="inline-flex shrink-0 items-center gap-1">
                {topEntry && (
                  <span className="font-countdown-num text-sm font-semibold leading-none tabular-nums text-[#b5741a] sm:text-[15px]">
                    {topEntry.score}
                  </span>
                )}
                <ChevronRight
                  className="h-3.5 w-3.5 text-[#b5741a]/60 transition-transform group-hover:translate-x-0.5 xl:hidden"
                  aria-hidden="true"
                />
              </span>
            </button>
          )}

          {/* 独立三格状态卡片：得分 / 最高分 / 剩余球数 */}
          <div
            data-no-playzone="true"
            className={`page-rise grid w-full grid-cols-3 gap-1 [--page-rise-delay:120ms] sm:gap-2 ${hudMinWidthClass}`}
          >
            {statusCardsContent}
          </div>

          <div className="page-rise relative w-full select-none [--page-rise-delay:160ms]">
            {/* 左上角：倍率 / 连击 / 多球微胶囊 */}
            <div className="pointer-events-none absolute top-2.5 left-2.5 z-10 flex flex-wrap items-center gap-1.5 text-xs">
              <span className="rounded-full border border-[var(--color-rose)]/40 bg-white/85 px-2 py-0.5 text-[11px] font-semibold text-[var(--color-ink)] shadow-sm backdrop-blur-xs">
                ×{hud.multiplier}
              </span>
              {hud.multiballActive && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#fff2cf]/95 px-2 py-0.5 text-[11px] font-semibold text-[#9c6215] shadow-sm">
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  {pb.multiballBadge}
                </span>
              )}
              {hasComboBadge && (
                <span className="rounded-full bg-[var(--color-rose)]/90 px-2 py-0.5 text-[11px] font-semibold text-white shadow-sm">
                  {pb.comboBadge(hud.combo)}
                </span>
              )}
            </div>

            {/* 右上角：迷你悬浮「脱离卡死」按钮（独立于球桌挡板触控） */}
            {!hud.gameOver && (
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => handleNudge('up')}
                disabled={hud.tilted}
                title={pb.controls.nudge}
                aria-label={pb.controls.nudge}
                className={`absolute top-2.5 right-2.5 z-10 inline-flex cursor-pointer items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium shadow-sm backdrop-blur-xs transition-all active:scale-95 disabled:opacity-60 [-webkit-touch-callout:none] ${
                  hud.tilted
                    ? 'border-[#d96b88]/70 bg-[#ffeef2]/95 text-[#c43e61]'
                    : 'border-[var(--color-violet)]/40 bg-white/80 text-[var(--color-ink-soft)] hover:bg-white hover:text-[var(--color-rose-deep)]'
                }`}
              >
                {hud.tilted ? 'TILT' : pb.controls.nudge}
              </button>
            )}

            {/* 发射蓄力时的淡金内环反馈 */}
            {!hud.gameOver && plungerActiveUi && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 z-[1] rounded-[2rem] ring-2 ring-inset ring-[#e6be73]/75"
              />
            )}

            <canvas
              ref={canvasRef}
              className="block aspect-[440/720] w-full touch-none rounded-[2rem] shadow-[0_24px_56px_-24px_rgba(148,96,118,0.42)] [-webkit-touch-callout:none]"
              aria-label={pb.title}
            />

            {/* 结算浮层 */}
            {hud.gameOver && (
              <div className="absolute inset-0 flex items-center justify-center rounded-[2rem] bg-[rgba(61,42,77,0.28)] p-4 backdrop-blur-[3px]">
                <div className="glass-card-strong w-full max-w-[320px] rounded-[1.75rem] border border-[var(--color-rose)]/45 bg-[rgba(255,251,246,0.97)] p-5 text-center shadow-[0_28px_64px_-20px_rgba(74,52,56,0.42)]">
                  <p className="eyebrow">{pb.gameOverEyebrow}</p>
                  <h2 className="font-display mt-1 text-2xl font-semibold text-[var(--color-ink)]">
                    {pb.gameOverTitle}
                  </h2>

                  <div className="mt-3 flex flex-col items-center">
                    <span className="font-countdown-num text-4xl font-bold tabular-nums text-[var(--color-rose-deep)]">
                      {hud.score}
                    </span>
                    {hud.isNewRecord && (
                      <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-[#fff2cf] px-2.5 py-0.5 text-[11px] font-semibold text-[#a56a18]">
                        <Crown className="h-3 w-3" aria-hidden="true" />
                        <span>{pb.newRecord}</span>
                      </span>
                    )}
                    <p className="mt-2 text-xs text-[var(--color-ink-soft)]">
                      {pb.statsSummary(hud.maxCombo, hud.targetSetsCleared)}
                    </p>
                  </div>

                  {/* 排行榜提交反馈 / 首次昵称输入 */}
                  {!leaderboardHidden && !leaderboardReadOnly && hud.score > 0 && (
                    <div className="mt-4 border-t border-[var(--color-rose)]/20 pt-3">
                      {!playerName &&
                      (submitState.phase === 'idle' || submitState.phase === 'unavailable') ? (
                        <form onSubmit={handleGameOverSubmitName} className="space-y-2 text-left">
                          <label
                            htmlFor="pinball-player-name"
                            className="block text-center text-[11px] font-medium text-[var(--color-ink-soft)]"
                          >
                            {pb.leaderboard.promptTitle}
                          </label>
                          <div className="flex items-center gap-2">
                            <input
                              id="pinball-player-name"
                              name="pinball-player-name"
                              type="text"
                              value={nameInput}
                              maxLength={MAX_PLAYER_NAME_LENGTH}
                              aria-label={commonLb.namePlaceholder}
                              onChange={(e) => {
                                setNameInput(e.target.value);
                                if (nameError) setNameError(null);
                              }}
                              placeholder={commonLb.namePlaceholder}
                              className={`min-w-0 flex-1 rounded-full border bg-white px-3 py-1.5 text-xs text-[var(--color-ink)] outline-none focus:border-[var(--color-rose)] ${
                                nameError ? 'border-[#d94a6c]' : 'border-[var(--color-rose)]/35'
                              }`}
                            />
                            <button
                              type="submit"
                              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full bg-[linear-gradient(135deg,#e8a4bd_0%,#c97595_100%)] px-3 py-1.5 text-xs font-semibold text-white shadow-sm"
                            >
                              <span>{pb.leaderboard.promptSubmit}</span>
                            </button>
                          </div>
                          {nameErrorText && (
                            <p role="alert" className="text-center text-[11px] text-[#c93f62]">
                              {nameErrorText}
                            </p>
                          )}
                          {submitState.phase === 'unavailable' && (
                            <p className="text-center text-[11px] text-[var(--color-ink-soft)]">
                              {pb.leaderboard.submitUnavailable}
                            </p>
                          )}
                        </form>
                      ) : submitState.phase === 'submitting' ? (
                        <p className="inline-flex items-center gap-1.5 text-xs text-[var(--color-ink-soft)]">
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--color-rose-deep)]" />
                          <span>{pb.leaderboard.submitting}</span>
                        </p>
                      ) : submitState.phase === 'updated' ? (
                        <p className="text-xs font-medium text-[var(--color-rose-deep)]">
                          {pb.leaderboard.submittedUpdated(submitState.rank)}
                        </p>
                      ) : submitState.phase === 'kept' ? (
                        <p className="text-xs text-[var(--color-ink-soft)]">
                          {pb.leaderboard.submittedKept(submitState.bestScore)}
                        </p>
                      ) : submitState.phase === 'unavailable' ? (
                        <p className="text-xs text-[var(--color-ink-soft)]">
                          {pb.leaderboard.submitUnavailable}
                        </p>
                      ) : submitState.phase === 'readonly' ? (
                        <p className="text-xs font-medium text-[#9a6318]">
                          {leaderboardReadOnlyNotice || t.common.leaderboardReadOnlyNotice}
                        </p>
                      ) : null}
                    </div>
                  )}

                  <div className="mt-4 flex items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={handleRestart}
                      className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[linear-gradient(135deg,#e8a4bd_0%,#c97595_100%)] px-4 py-2.5 text-sm font-semibold text-white shadow-[0_10px_24px_-12px_rgba(201,117,149,0.75)] transition-transform active:scale-95"
                    >
                      <RotateCcw className="h-4 w-4" aria-hidden="true" />
                      <span>{pb.playAgain}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          <p
            data-no-playzone="true"
            className="page-rise max-w-[420px] text-center text-[10px] leading-tight text-[var(--color-ink-soft)] [--page-rise-delay:190ms] sm:text-[11px] md:hidden"
          >
            {hud.readyToLaunch
              ? isEn
                ? 'Hold anywhere to launch'
                : '按住球桌任意处蓄力发球'
              : isEn
                ? 'Tap left / right half for flippers'
                : '按住左 / 右半边控制挡板'}
          </p>
        </div>

        {/* 宽屏桌面端贴右侧常驻排行榜（顶底随中心游戏主列严格齐平，不影响主列居中） */}
        {!leaderboardHidden && (
          <aside
            aria-label={pb.leaderboard.title}
            className="page-rise relative z-[1] hidden w-[304px] shrink-0 touch-auto select-auto [--page-rise-delay:190ms] xl:absolute xl:inset-y-0 xl:right-0 xl:block"
          >
            <PinballLeaderboardPanel
              status={leaderboardStatus}
              entries={leaderboardEntries}
              playerName={playerName}
              playerStanding={playerStanding}
              onSavePlayerName={handleSavePlayerName}
              onRefresh={() => refreshLeaderboard()}
              readOnlyNotice={leaderboardReadOnlyNotice}
              className="h-full min-h-0"
            />
          </aside>
        )}
      </div>

      {/* 底部轻盈操作提示（平板与桌面端通栏居中，不破坏双栏顶底齐平） */}
      <p className="page-rise mt-2 hidden text-center text-[11px] leading-relaxed text-[var(--color-ink-soft)] [--page-rise-delay:210ms] md:block lg:mt-2.5">
        {pb.tipText}
      </p>

      {/* 窄屏弹窗排行榜 */}
      {!leaderboardHidden && (
        <PinballLeaderboardModal
          open={leaderboardOpen}
          onClose={handleCloseLeaderboard}
          status={leaderboardStatus}
          entries={leaderboardEntries}
          playerName={playerName}
          playerStanding={playerStanding}
          onSavePlayerName={handleSavePlayerName}
          onRefresh={() => refreshLeaderboard()}
          readOnlyNotice={leaderboardReadOnlyNotice}
        />
      )}
    </div>
  );
};
