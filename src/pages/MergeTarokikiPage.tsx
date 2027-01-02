import { recordRound } from '../utils/arcade';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ChevronRight, Crown, Loader2, RotateCcw, Trophy, Volume2, VolumeX } from 'lucide-react';
import { StarSparkle } from '../components/EditorialOrnaments';
import {
  LeaderboardPanel,
  MergeLeaderboardModal,
  getPlayerNameErrorText,
} from '../components/MergeLeaderboardModal';
import {
  loadBestScore,
  loadMuted,
  saveBestScore,
  saveMuted,
  triggerHaptic,
} from '../components/merge/prefs';
import {
  MAX_CANVAS_DPR,
  captureBallPoses,
  createRenderInterpolation,
  detectBallMotion,
  isWorldSettledForIdle,
  renderWorld,
} from '../components/merge/render';
import { useMergeLeaderboard } from '../components/merge/useMergeLeaderboard';
import { useLocale } from '../context/LocaleContext';
import { resolveAsset } from '../utils/assets';
import {
  playBumpSound,
  playDropSound,
  playGameOverSound,
  playGrandMergeSound,
  playMergeSound,
  releaseMergeAudioSession,
  warmUpMergeAudio,
} from '../utils/mergeAudio';
import {
  MAX_TIER,
  TIER_CONFIGS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  createInitialWorld,
  dropCurrentBall,
  getTierConfig,
  setAimX,
  stepWorld,
  type MergeWorldState,
} from '../utils/mergeGame';
import { MAX_PLAYER_NAME_LENGTH } from '../utils/mergeLeaderboard';
import { clamp } from '../utils/random';
import { useSiteConfig } from '../utils/siteConfig';

const FIXED_DT = 1 / 60;
const KEYBOARD_AIM_STEP = 18;

interface HudSnapshot {
  score: number;
  bestScore: number;
  nextTier: number;
  highestTier: number;
  maxMerges: number;
  gameOver: boolean;
  isNewRecord: boolean;
}

export const MergeTarokikiPage: React.FC = () => {
  const { isEn, t } = useLocale();
  const siteConfig = useSiteConfig();
  const leaderboardMode = siteConfig.leaderboard.mode;
  const leaderboardHidden = leaderboardMode === 'hidden';
  const leaderboardReadOnly = leaderboardMode === 'readonly';
  const leaderboardReadOnlyNotice = leaderboardReadOnly
    ? (isEn
        ? siteConfig.leaderboard.noticeEn || siteConfig.leaderboard.noticeZh || 'Submissions paused temporarily.'
        : siteConfig.leaderboard.noticeZh || siteConfig.leaderboard.noticeEn || '排行榜暂休中，当前仅展示历史榜单。')
    : '';

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const worldRef = useRef<MergeWorldState>(createInitialWorld());
  const imagesRef = useRef<Array<HTMLImageElement | null>>(
    Array.from({ length: MAX_TIER + 1 }, () => null),
  );
  const dprRef = useRef(1);
  const canvasRectRef = useRef<{ left: number; width: number } | null>(null);
  const renderDirtyRef = useRef(true);
  const wakeLoopRef = useRef<() => void>(() => {});
  const activePointerIdRef = useRef<number | null>(null);
  const showAimGuideRef = useRef(true);
  const mutedRef = useRef(false);
  const bestScoreRef = useRef(0);
  const isNewRecordRef = useRef(false);

  const [muted, setMuted] = useState<boolean>(() => {
    const initial = loadMuted();
    mutedRef.current = initial;
    return initial;
  });

  const [hud, setHud] = useState<HudSnapshot>(() => {
    const best = loadBestScore();
    bestScoreRef.current = best;
    return {
      score: 0,
      bestScore: best,
      nextTier: worldRef.current.nextTier,
      highestTier: worldRef.current.highestTier,
      maxMerges: 0,
      gameOver: false,
      isNewRecord: false,
    };
  });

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
    handleManualRefresh,
    handleCloseLeaderboard,
    handleOpenLeaderboard,
    handleTopCardClick,
    handleSavePlayerName,
    handleGameOverSubmitName,
    resetRoundState,
    submitScoreIfNamed,
  } = useMergeLeaderboard({
    leaderboardHidden,
    leaderboardReadOnly,
    getCurrentScore,
  });

  const syncHudFromWorld = useCallback((state: MergeWorldState) => {
    if (state.score > bestScoreRef.current) {
      bestScoreRef.current = state.score;
      isNewRecordRef.current = true;
      saveBestScore(state.score);
    }
    setHud((prev) => {
      if (
        prev.score === state.score &&
        prev.bestScore === bestScoreRef.current &&
        prev.nextTier === state.nextTier &&
        prev.highestTier === state.highestTier &&
        prev.maxMerges === state.maxMerges &&
        prev.gameOver === state.gameOver &&
        prev.isNewRecord === isNewRecordRef.current
      ) {
        return prev;
      }
      return {
        score: state.score,
        bestScore: bestScoreRef.current,
        nextTier: state.nextTier,
        highestTier: state.highestTier,
        maxMerges: state.maxMerges,
        gameOver: state.gameOver,
        isNewRecord: isNewRecordRef.current,
      };
    });
  }, []);

  const submitScoreIfNamedRef = useRef(submitScoreIfNamed);
  submitScoreIfNamedRef.current = submitScoreIfNamed;
  const syncHudFromWorldRef = useRef(syncHudFromWorld);
  syncHudFromWorldRef.current = syncHudFromWorld;

  const handleRestart = useCallback(() => {
    if (!mutedRef.current) {
      warmUpMergeAudio();
    }
    resetRoundState();
    const fresh = createInitialWorld();
    worldRef.current = fresh;
    activePointerIdRef.current = null;
    isNewRecordRef.current = false;
    showAimGuideRef.current = true;
    renderDirtyRef.current = true;
    wakeLoopRef.current();
    setHud({
      score: 0,
      bestScore: bestScoreRef.current,
      nextTier: fresh.nextTier,
      highestTier: fresh.highestTier,
      maxMerges: 0,
      gameOver: false,
      isNewRecord: false,
    });
  }, [resetRoundState]);

  const toggleMute = useCallback(() => {
    const next = !mutedRef.current;
    mutedRef.current = next;
    saveMuted(next);
    setMuted(next);
    if (next) {
      releaseMergeAudioSession();
    } else {
      warmUpMergeAudio();
    }
  }, []);

  useEffect(() => {
    return () => {
      releaseMergeAudioSession();
    };
  }, []);

  // 预加载 1~9 号圆形头像素材，并在解码完成后触发重绘
  useEffect(() => {
    let cancelled = false;
    const cleanups: Array<() => void> = [];

    TIER_CONFIGS.forEach((cfg) => {
      const targetSrc = resolveAsset(cfg.imagePath);
      let img = imagesRef.current[cfg.tier];
      if (!img || img.dataset.src !== targetSrc) {
        img = new Image();
        img.decoding = 'async';
        img.dataset.src = targetSrc;
        img.src = targetSrc;
        imagesRef.current[cfg.tier] = img;
      }

      const targetImg = img;
      const markReady = () => {
        if (cancelled || !targetImg.naturalWidth) return;
        renderDirtyRef.current = true;
        wakeLoopRef.current();
      };

      if (targetImg.complete && targetImg.naturalWidth > 0) {
        markReady();
        return;
      }

      targetImg.addEventListener('load', markReady, { once: true });
      cleanups.push(() => targetImg.removeEventListener('load', markReady));
      if (typeof targetImg.decode === 'function') {
        targetImg.decode().then(markReady).catch(() => {});
      }
    });

    return () => {
      cancelled = true;
      cleanups.forEach((fn) => fn());
    };
  }, []);

  // 主物理与渲染循环（固定步长，支持后台暂停、静止休眠与高刷屏去冗余重绘）
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const updateRect = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width > 0) {
        canvasRectRef.current = { left: rect.left, width: rect.width };
      }
      return rect;
    };

    const ensureRenderResources = () => {
      const rect = updateRect();
      const rawDpr = window.devicePixelRatio || 1;
      const cssScale = rect.width > 0 ? Math.min(1, rect.width / WORLD_WIDTH) : 1;
      const dpr = clamp(Math.min(rawDpr, rawDpr * cssScale + 0.5), 1, MAX_CANVAS_DPR);
      const targetW = Math.round(WORLD_WIDTH * dpr);
      const targetH = Math.round(WORLD_HEIGHT * dpr);

      if (dprRef.current !== dpr || canvas.width !== targetW || canvas.height !== targetH) {
        dprRef.current = dpr;
        canvas.width = targetW;
        canvas.height = targetH;
        renderDirtyRef.current = true;
      }
    };

    ensureRenderResources();

    let rafId = 0;
    let lastTime = performance.now();
    let accumulator = 0;
    let disposed = false;
    let trackedWorld: MergeWorldState = worldRef.current;
    const interp = createRenderInterpolation();

    const drawFrame = () => {
      const dpr = dprRef.current;
      const targetW = Math.round(WORLD_WIDTH * dpr);
      const targetH = Math.round(WORLD_HEIGHT * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      renderWorld(ctx, worldRef.current, imagesRef.current, dpr, showAimGuideRef.current, interp);
      renderDirtyRef.current = false;
    };

    const loop = (now: number) => {
      rafId = 0;
      if (disposed || document.hidden) return;

      const world = worldRef.current;
      if (world !== trackedWorld) {
        trackedWorld = world;
        interp.poses.clear();
        interp.alpha = 1;
        interp.hasMotion = false;
        accumulator = 0;
      }

      const rawDt = (now - lastTime) / 1000;
      lastTime = now;
      const clampedDt = clamp(rawDt, 0, 0.05);
      accumulator += clampedDt;

      let shouldSyncHud = false;
      let didStep = false;

      while (accumulator >= FIXED_DT) {
        didStep = true;
        captureBallPoses(world, interp);
        const result = stepWorld(world, FIXED_DT);
        accumulator -= FIXED_DT;

        if (result.merges.length > 0) {
          shouldSyncHud = true;
          const hasGrand = result.merges.some((m) => m.grand);
          if (hasGrand) {
            playGrandMergeSound(mutedRef.current);
            triggerHaptic(22);
          } else {
            const top = result.merges.reduce((best, cur) =>
              cur.tier >= best.tier ? cur : best,
            );
            playMergeSound(top.tier, top.combo, mutedRef.current);
            triggerHaptic(8);
          }
        } else if (result.maxImpact > 0.22) {
          playBumpSound(result.maxImpact, mutedRef.current);
        }

        if (result.justGameOver) {
          shouldSyncHud = true;
          playGameOverSound(mutedRef.current);
          triggerHaptic(35);
          recordRound({ game: 'merge', score: world.score });
          // 已有本地昵称则自动静默同步本局分数；未设置昵称则在结算弹窗里向用户索要
          submitScoreIfNamedRef.current(world.score);
        }
      }

      if (didStep) {
        interp.hasMotion = detectBallMotion(world, interp);
      }
      interp.alpha = clamp(accumulator / FIXED_DT, 0, 1);

      if (shouldSyncHud) {
        syncHudFromWorldRef.current(world);
      }

      if (didStep || renderDirtyRef.current || interp.hasMotion) {
        drawFrame();
      }

      if (!isWorldSettledForIdle(world)) {
        rafId = window.requestAnimationFrame(loop);
      }
    };

    const wakeLoop = () => {
      if (disposed || document.hidden) return;
      if (isWorldSettledForIdle(worldRef.current)) {
        if (renderDirtyRef.current) drawFrame();
        return;
      }
      if (!rafId) {
        lastTime = performance.now();
        accumulator = 0;
        rafId = window.requestAnimationFrame(loop);
      }
    };
    wakeLoopRef.current = wakeLoop;

    const handleResize = () => {
      ensureRenderResources();
      wakeLoop();
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else {
        ensureRenderResources();
        renderDirtyRef.current = true;
        wakeLoop();
      }
    };

    const handleContextLost = (e: Event) => {
      e.preventDefault();
    };

    const handleContextRestored = () => {
      ensureRenderResources();
      renderDirtyRef.current = true;
      wakeLoop();
    };

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(handleResize) : null;
    resizeObserver?.observe(canvas);
    window.addEventListener('resize', handleResize);
    window.addEventListener('scroll', updateRect, { passive: true });
    document.addEventListener('visibilitychange', handleVisibilityChange);
    canvas.addEventListener('contextlost', handleContextLost);
    canvas.addEventListener('contextrestored', handleContextRestored);

    drawFrame();
    wakeLoop();

    return () => {
      disposed = true;
      wakeLoopRef.current = () => {};
      if (rafId) window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('scroll', updateRect);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      canvas.removeEventListener('contextlost', handleContextLost);
      canvas.removeEventListener('contextrestored', handleContextRestored);
    };
  }, []);

  // 阻止 iOS Safari 长按画布时弹出选中放大镜与拷贝菜单（须为非 passive 监听），
  // 并在 touchstart / touchend 同步预热音频，避免 preventDefault 后 pointerdown 无法稳定解锁
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const handleTouchStart = (e: Event) => {
      if (!mutedRef.current) {
        warmUpMergeAudio();
      }
      e.preventDefault();
    };
    const handleTouchEnd = () => {
      if (!mutedRef.current) {
        warmUpMergeAudio();
      }
    };
    const preventSelect = (e: Event) => {
      e.preventDefault();
    };
    canvas.addEventListener('touchstart', handleTouchStart, { passive: false });
    canvas.addEventListener('touchend', handleTouchEnd, { passive: true });
    canvas.addEventListener('selectstart', preventSelect);
    return () => {
      canvas.removeEventListener('touchstart', handleTouchStart);
      canvas.removeEventListener('touchend', handleTouchEnd);
      canvas.removeEventListener('selectstart', preventSelect);
    };
  }, []);

  const refreshCanvasRect = (): { left: number; width: number } | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0) return null;
    const cached = { left: rect.left, width: rect.width };
    canvasRectRef.current = cached;
    return cached;
  };

  const clientXToWorldX = (clientX: number, forceRefresh = false): number | null => {
    const rect = forceRefresh
      ? refreshCanvasRect()
      : (canvasRectRef.current ?? refreshCanvasRect());
    if (!rect || rect.width <= 0) return null;
    return ((clientX - rect.left) / rect.width) * WORLD_WIDTH;
  };

  const tryDrop = useCallback(() => {
    const world = worldRef.current;
    const droppedTier = dropCurrentBall(world);
    if (droppedTier !== null) {
      renderDirtyRef.current = true;
      playDropSound(droppedTier, mutedRef.current);
      syncHudFromWorld(world);
    }
  }, [syncHudFromWorld]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (worldRef.current.gameOver) return;

    if (e.pointerType !== 'mouse') {
      window.getSelection()?.removeAllRanges();
    }
    if (!mutedRef.current) {
      warmUpMergeAudio();
    }
    const wx = clientXToWorldX(e.clientX, true);
    if (wx !== null) {
      setAimX(worldRef.current, wx);
      renderDirtyRef.current = true;
    }
    showAimGuideRef.current = true;
    activePointerIdRef.current = e.pointerId;

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // 忽略不支持指针捕获的环境
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (worldRef.current.gameOver) return;
    // 触摸屏仅响应当前按下的手指；桌面鼠标悬停与拖拽均可跟随瞄准
    if (e.pointerType !== 'mouse' && activePointerIdRef.current !== e.pointerId) return;

    const wx = clientXToWorldX(e.clientX);
    if (wx !== null) {
      setAimX(worldRef.current, wx);
      showAimGuideRef.current = true;
      renderDirtyRef.current = true;
    }
  };

  const finishPointer = (e: React.PointerEvent<HTMLCanvasElement>, cancelled: boolean) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    activePointerIdRef.current = null;

    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // 忽略已释放状态
    }

    if (cancelled || worldRef.current.gameOver) return;

    const wx = clientXToWorldX(e.clientX);
    if (wx !== null) {
      setAimX(worldRef.current, wx);
      renderDirtyRef.current = true;
    }
    tryDrop();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    const world = worldRef.current;
    if (e.key === 'r' || e.key === 'R') {
      e.preventDefault();
      handleRestart();
      return;
    }
    if (world.gameOver) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleRestart();
      }
      return;
    }

    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
      e.preventDefault();
      showAimGuideRef.current = true;
      setAimX(world, world.aimX - KEYBOARD_AIM_STEP);
      renderDirtyRef.current = true;
    } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
      e.preventDefault();
      showAimGuideRef.current = true;
      setAimX(world, world.aimX + KEYBOARD_AIM_STEP);
      renderDirtyRef.current = true;
    } else if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if (!mutedRef.current) {
        warmUpMergeAudio();
      }
      tryDrop();
    }
  };

  const nextCfg = getTierConfig(hud.nextTier);
  const highestCfg = getTierConfig(hud.highestTier);
  const topEntry = leaderboardEntries[0] ?? null;
  const gameOverNameErrorText = getPlayerNameErrorText(nameError, t.mergeTarokiki.leaderboard);
  // 按各断点扣除刊头/顶栏/HUD 高度后保持榜首/计分条/罐子等宽对齐（超矮屏保留 296px 可读宽度）
  const mergeCanvasWidthClass = leaderboardHidden
    ? 'max-w-[min(400px,calc((100svh-238px-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))*400/560))] sm:max-w-[min(400px,calc((100dvh-250px)*400/560))] md:max-w-[min(400px,calc((100dvh-230px)*400/560))]'
    : 'max-w-[min(400px,calc((100svh-280px-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))*400/560))] sm:max-w-[min(400px,calc((100dvh-292px)*400/560))] md:max-w-[min(400px,calc((100dvh-272px)*400/560))]';
  const mergeHudWidthClass = leaderboardHidden
    ? 'max-w-[max(296px,min(400px,calc((100svh-238px-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))*400/560)))] sm:max-w-[min(400px,calc((100dvh-250px)*400/560))] md:max-w-[min(400px,calc((100dvh-230px)*400/560))]'
    : 'max-w-[max(296px,min(400px,calc((100svh-280px-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))*400/560)))] sm:max-w-[min(400px,calc((100dvh-292px)*400/560))] md:max-w-[min(400px,calc((100dvh-272px)*400/560))]';

  return (
    <div className="relative z-10 flex flex-1 flex-col pt-1.5 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] sm:pt-2.5 md:pt-3 md:pb-4">
      {/* 顶部返回与标题栏（移动端左靠紧致单行；sm+ 三列等分实现「左返回 / 中标题 / 右控制」严格对称） */}
      <div className="page-rise flex select-none items-center justify-between gap-2 sm:grid sm:grid-cols-[1fr_auto_1fr] sm:gap-3 [-webkit-touch-callout:none] [-webkit-user-select:none] [&_*]:select-none [&_*]:[-webkit-touch-callout:none] [&_*]:[-webkit-user-select:none]">
        <div className="flex min-w-0 items-center gap-2 sm:justify-self-start">
          <Link
            to="/games"
            aria-label={isEn ? 'Back to Games' : '返回游乐园'}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--color-ink-soft)] transition-colors hover:bg-[var(--color-rose)]/12 hover:text-[var(--color-rose-deep)] sm:h-auto sm:w-auto sm:justify-start sm:gap-1 sm:rounded-none sm:text-xs sm:font-medium sm:hover:bg-transparent"
          >
            <ArrowLeft className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">{isEn ? 'Back to Games' : '返回游乐园'}</span>
          </Link>
          <div className="flex min-w-0 items-center gap-1.5 sm:hidden">
            <h1 className="font-display shrink-0 text-xl font-medium text-[var(--color-ink)]">
              {t.mergeTarokiki.title}
            </h1>
            <StarSparkle size={13} className="shrink-0 text-[var(--color-rose)]" />
          </div>
        </div>

        <div className="hidden items-center gap-2 sm:flex sm:justify-self-center">
          <StarSparkle size={13} className="shrink-0 text-[var(--color-rose)]" />
          <h1 className="font-display whitespace-nowrap text-2xl font-medium text-[var(--color-ink)] md:text-[26px]">
            {t.mergeTarokiki.title}
          </h1>
          <StarSparkle size={13} className="shrink-0 text-[var(--color-rose)]" />
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2 sm:justify-self-end">
          <button
            type="button"
            onClick={toggleMute}
            aria-label={muted ? t.mergeTarokiki.unmute : t.mergeTarokiki.mute}
            title={muted ? t.mergeTarokiki.unmute : t.mergeTarokiki.mute}
            className="glass-card inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-[var(--color-ink-soft)] transition-all hover:text-[var(--color-rose-deep)]"
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={handleRestart}
            aria-label={t.mergeTarokiki.restart}
            title={t.mergeTarokiki.restart}
            className="glass-card inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-medium text-[var(--color-ink-soft)] transition-all hover:text-[var(--color-rose-deep)] sm:px-3.5"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t.mergeTarokiki.restart}</span>
          </button>
          {!leaderboardHidden && (
            <button
              type="button"
              onClick={handleOpenLeaderboard}
              aria-label={t.mergeTarokiki.leaderboard.title}
              title={t.mergeTarokiki.leaderboard.title}
              className="glass-card inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-medium text-[var(--color-rose-deep)] transition-all hover:bg-white/90 sm:px-3.5 xl:hidden"
            >
              <Trophy className="h-3.5 w-3.5 text-[#d49a42]" />
              <span className="hidden sm:inline">{t.mergeTarokiki.leaderboard.button}</span>
            </button>
          )}
        </div>
      </div>

      {/* 游戏主体始终保持页面正中；宽屏时排行榜贴右侧并与左侧顶底齐平 */}
      <section
        aria-label={t.mergeTarokiki.title}
        className="mx-auto mt-2 flex w-full flex-1 flex-col items-center sm:mt-2.5 md:mt-3"
      >
        <div className="relative flex w-full justify-center">
          <div className="flex w-full select-none flex-col items-center [-webkit-touch-callout:none] [-webkit-user-select:none] [&_*]:select-none [&_*]:[-webkit-touch-callout:none] [&_*]:[-webkit-user-select:none] [&_input]:select-text [&_input]:[-webkit-touch-callout:default] [&_input]:[-webkit-user-select:text]">
            {/* 常驻全网榜首横条：与计分条、罐子等宽对齐 */}
            {!leaderboardHidden && (
            <button
              type="button"
              onClick={handleTopCardClick}
              aria-label={t.mergeTarokiki.leaderboard.title}
              className={`page-rise group mb-2 flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-full border border-[#e6be73]/45 bg-[linear-gradient(90deg,rgba(255,248,232,0.88)_0%,rgba(255,252,246,0.84)_100%)] px-3.5 py-1.5 text-left shadow-[0_6px_18px_-12px_rgba(181,116,26,0.35)] backdrop-blur-sm transition-colors [--page-rise-delay:95ms] hover:border-[#d49a42]/70 ${mergeHudWidthClass}`}
            >
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#fff1cc]/90 px-2 py-0.5 text-[11px] font-semibold tracking-wide text-[#b5741a]">
                <Crown className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>{t.mergeTarokiki.topLabel}</span>
              </span>

              <bdi className="min-w-0 flex-1 truncate text-xs font-medium text-[var(--color-ink)]">
                {topEntry ? (
                  topEntry.displayName
                ) : (
                  <span className="text-[var(--color-ink-soft)]">
                    {leaderboardStatus === 'loading' || leaderboardStatus === 'idle'
                      ? t.mergeTarokiki.leaderboard.loading
                      : leaderboardStatus === 'unavailable'
                        ? t.mergeTarokiki.leaderboard.topUnavailable
                        : t.mergeTarokiki.leaderboard.topEmpty}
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

            {/* 得分、我的最高分与下一个预告（恢复清爽三卡排版） */}
            <div className={`page-rise grid w-full grid-cols-[1fr_1fr_auto] items-stretch gap-2 [--page-rise-delay:120ms] sm:gap-2.5 ${mergeHudWidthClass}`}>
              <div className="glass-card flex flex-col justify-center rounded-2xl px-3 py-1.5 text-center sm:px-3.5 sm:py-2">
                <p className="whitespace-nowrap text-[11px] font-medium leading-tight tracking-wider text-[var(--color-ink-soft)]">
                  {t.mergeTarokiki.scoreLabel}
                </p>
                <p className="font-countdown-num mt-0.5 text-xl font-semibold leading-none tabular-nums text-[var(--color-ink)] sm:text-2xl">
                  {hud.score}
                </p>
              </div>

              <div className="glass-card flex flex-col justify-center rounded-2xl px-3 py-1.5 text-center sm:px-3.5 sm:py-2">
                <p className="whitespace-nowrap text-[11px] font-medium leading-tight tracking-wider text-[var(--color-ink-soft)]">
                  {t.mergeTarokiki.bestLabel}
                </p>
                <p className="font-countdown-num mt-0.5 text-xl font-semibold leading-none tabular-nums text-[var(--color-rose-deep)] sm:text-2xl">
                  {hud.bestScore}
                </p>
              </div>

              <div className="glass-card flex items-center gap-2 rounded-2xl px-2.5 py-1.5 sm:px-3">
                <span className="text-[11px] font-medium tracking-wider text-[var(--color-ink-soft)]">
                  {t.mergeTarokiki.nextLabel}
                </span>
                <div
                  className="flex h-9 w-9 items-center justify-center rounded-full p-0.5 shadow-inner sm:h-10 sm:w-10"
                  style={{ border: `2px solid ${nextCfg.rimColor}`, backgroundColor: 'rgba(255,252,246,0.9)' }}
                >
                  <img
                    src={resolveAsset(nextCfg.imagePath)}
                    alt={t.mergeTarokiki.tierAlt(hud.nextTier)}
                    draggable={false}
                    className="pointer-events-none h-full w-full rounded-full object-cover"
                  />
                </div>
              </div>
            </div>

        {/* 暖奶油玻璃罐主画布 */}
        <div className={`page-rise relative mt-2 w-full [--page-rise-delay:160ms] sm:mt-3 ${mergeCanvasWidthClass}`}>
          <div className="relative overflow-hidden rounded-[1.75rem] border-[3px] border-[#e8b8c8]/85 bg-[rgba(255,252,246,0.82)] shadow-[0_22px_50px_-24px_rgba(148,96,118,0.45),inset_0_2px_10px_rgba(255,255,255,0.85)]">
            <canvas
              ref={canvasRef}
              tabIndex={0}
              role="application"
              aria-label={t.mergeTarokiki.canvasAriaLabel}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={(e) => finishPointer(e, false)}
              onPointerCancel={(e) => finishPointer(e, true)}
              onLostPointerCapture={(e) => finishPointer(e, true)}
              onContextMenu={(e) => e.preventDefault()}
              onDragStart={(e) => e.preventDefault()}
              onKeyDown={handleKeyDown}
              className="block aspect-[400/560] w-full cursor-crosshair touch-none select-none [-webkit-touch-callout:none] [-webkit-user-select:none] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-rose)]"
            />

            {/* 结算遮罩 */}
            {hud.gameOver && (
              <div
                role="dialog"
                aria-modal="false"
                aria-label={t.mergeTarokiki.gameOverTitle}
                className="absolute inset-0 flex flex-col items-center justify-center bg-[rgba(255,248,242,0.92)] px-6 text-center"
              >
                {hud.isNewRecord && (
                  <span className="mb-2 inline-flex items-center gap-1 rounded-full border border-[#e6be73]/70 bg-[#fff5de] px-3 py-0.5 text-[11px] font-semibold tracking-wide text-[#b5741a]">
                    <Crown className="h-3 w-3" aria-hidden="true" />
                    <span>{t.mergeTarokiki.newRecord}</span>
                  </span>
                )}

                <h2 className="font-display text-2xl font-semibold text-[var(--color-ink)] sm:text-3xl">
                  {t.mergeTarokiki.gameOverTitle}
                </h2>

                <div className="mt-4 flex items-center gap-3">
                  <div
                    className="h-16 w-16 overflow-hidden rounded-full shadow-md"
                    style={{ border: `3px solid ${highestCfg.rimColor}` }}
                  >
                    <img
                      src={resolveAsset(highestCfg.imagePath)}
                      alt={t.mergeTarokiki.tierAlt(hud.highestTier)}
                      draggable={false}
                      className="pointer-events-none h-full w-full object-cover"
                    />
                  </div>
                  <div className="text-left">
                    <p className="text-xs text-[var(--color-ink-soft)]">{t.mergeTarokiki.finalScore}</p>
                    <p className="font-countdown-num text-3xl font-semibold leading-tight tabular-nums text-[var(--color-rose-deep)]">
                      {hud.score}
                    </p>
                    {hud.maxMerges > 0 && (
                      <p className="mt-0.5 text-[11px] font-medium text-[#b5741a]">
                        {t.mergeTarokiki.maxMergeCount(hud.maxMerges)}
                      </p>
                    )}
                  </div>
                </div>

                {/* 排行榜提交 / 首次索要昵称 */}
                {!leaderboardHidden &&
                  !leaderboardReadOnly &&
                  hud.score > 0 &&
                  !playerName &&
                  (submitState.phase === 'idle' ||
                    submitState.phase === 'unavailable') && (
                  <form
                    onSubmit={handleGameOverSubmitName}
                    className="mt-4 w-full max-w-[260px] space-y-2"
                  >
                    <p className="text-[11px] text-[var(--color-ink-soft)]">
                      {t.mergeTarokiki.leaderboard.promptTitle}
                    </p>
                    <div className="flex items-center gap-1.5">
                      <input
                        id="merge-player-name"
                        name="merge-player-name"
                        type="text"
                        value={nameInput}
                        maxLength={MAX_PLAYER_NAME_LENGTH}
                        onChange={(e) => {
                          setNameInput(e.target.value);
                          if (nameError) setNameError(null);
                        }}
                        placeholder={t.mergeTarokiki.leaderboard.namePlaceholder}
                        aria-label={t.mergeTarokiki.leaderboard.namePlaceholder}
                        className={`min-w-0 flex-1 rounded-full border bg-white/95 px-3 py-1.5 text-xs text-[var(--color-ink)] outline-none transition-colors focus:border-[var(--color-rose)] ${
                          nameError ? 'border-[#d94a6c]' : 'border-[var(--color-rose)]/40'
                        }`}
                      />
                      <button
                        type="submit"
                        className="shrink-0 cursor-pointer rounded-full border border-[var(--color-rose)]/65 bg-white/90 px-3 py-1.5 text-xs font-medium text-[var(--color-rose-deep)] transition-colors hover:bg-[var(--color-rose)]/15"
                      >
                        {t.mergeTarokiki.leaderboard.promptSubmit}
                      </button>
                    </div>
                    {gameOverNameErrorText && (
                      <p className="text-[11px] text-[#c93f62]">
                        {gameOverNameErrorText}
                      </p>
                    )}
                  </form>
                )}

                {submitState.phase === 'submitting' && (
                  <p className="mt-3.5 inline-flex items-center gap-1.5 text-xs text-[var(--color-ink-soft)]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--color-rose-deep)]" />
                    <span>{t.mergeTarokiki.leaderboard.submitting}</span>
                  </p>
                )}
                {submitState.phase === 'updated' && (
                  <p className="mt-3.5 rounded-full bg-[rgba(232,164,189,0.2)] px-3 py-1 text-[11px] font-medium text-[var(--color-rose-deep)]">
                    {t.mergeTarokiki.leaderboard.submittedUpdated(submitState.rank)}
                  </p>
                )}
                {submitState.phase === 'kept' && (
                  <p className="mt-3.5 text-[11px] text-[var(--color-ink-soft)]">
                    {t.mergeTarokiki.leaderboard.submittedKept(submitState.bestScore)}
                  </p>
                )}
                {submitState.phase === 'unavailable' && (
                  <p className="mt-2.5 text-[11px] text-[var(--color-ink-soft)]">
                    {t.mergeTarokiki.leaderboard.submitUnavailable}
                  </p>
                )}

                {!leaderboardHidden && (leaderboardReadOnlyNotice || submitState.phase === 'readonly') && (
                  <p className="mt-2.5 rounded-full bg-[#fff8e8] px-3 py-1 text-[11px] font-medium text-[#9a6318]">
                    {leaderboardReadOnlyNotice || t.common.leaderboardReadOnlyNotice}
                  </p>
                )}

                <div className="mt-5 flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleRestart}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-[linear-gradient(135deg,#e8a4bd_0%,#c97595_100%)] px-6 py-2.5 text-sm font-semibold text-white shadow-[0_14px_28px_-10px_rgba(201,117,149,0.68)] transition-all hover:-translate-y-0.5 hover:shadow-[0_18px_34px_-10px_rgba(201,117,149,0.78)] active:translate-y-0"
                  >
                    <RotateCcw className="h-4 w-4" />
                    <span>{t.mergeTarokiki.playAgain}</span>
                  </button>
                  {!leaderboardHidden && (
                    <button
                      type="button"
                      onClick={handleOpenLeaderboard}
                      className="glass-card inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-2.5 text-xs font-medium text-[var(--color-ink-soft)] transition-all hover:text-[var(--color-rose-deep)] xl:hidden"
                    >
                      <Trophy className="h-3.5 w-3.5 text-[#d49a42]" />
                      <span>{t.mergeTarokiki.leaderboard.button}</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
          </div>

          {/* 宽屏桌面端贴右侧常驻排行榜（顶底随左侧内容严格齐平，不影响中间游戏区居中） */}
          {!leaderboardHidden && (
          <aside
            aria-label={t.mergeTarokiki.leaderboard.title}
            className="page-rise hidden w-[304px] shrink-0 [--page-rise-delay:190ms] xl:absolute xl:inset-y-0 xl:right-0 xl:block"
          >
            <LeaderboardPanel
              status={leaderboardStatus}
              entries={leaderboardEntries}
              playerName={playerName}
              playerStanding={playerStanding}
              onSavePlayerName={handleSavePlayerName}
              onRefresh={handleManualRefresh}
              readOnlyNotice={leaderboardReadOnlyNotice}
              className="h-full min-h-0"
            />
          </aside>
          )}
        </div>
      </section>

      {!leaderboardHidden && (
      <MergeLeaderboardModal
        open={leaderboardOpen}
        onClose={handleCloseLeaderboard}
        status={leaderboardStatus}
        entries={leaderboardEntries}
        playerName={playerName}
        playerStanding={playerStanding}
        onSavePlayerName={handleSavePlayerName}
        onRefresh={handleManualRefresh}
        readOnlyNotice={leaderboardReadOnlyNotice}
      />
      )}
    </div>
  );
};
