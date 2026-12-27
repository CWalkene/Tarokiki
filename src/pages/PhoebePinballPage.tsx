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
import {
  playPinballSound,
  releasePinballAudioSession,
  warmUpPinballAudio,
} from '../utils/pinballAudio';
import {
  INITIAL_BALLS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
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
  const worldRef = useRef<PinballWorldState>(createInitialPinballWorld());
  const assetsRef = useRef<PinballAssets>({
    tiers: Array.from({ length: 10 }, () => null),
    phoebe: null,
  });
  const dprRef = useRef(1);
  const inputRef = useRef({
    leftFlipper: false,
    rightFlipper: false,
    plungerHeld: false,
  });
  const mutedRef = useRef(false);
  const bestScoreRef = useRef(0);
  const isNewRecordRef = useRef(false);
  const roundEndedReportedRef = useRef(false);

  const [muted, setMuted] = useState<boolean>(() => {
    const initial = loadPinballMuted();
    mutedRef.current = initial;
    return initial;
  });
  const [leftActiveUi, setLeftActiveUi] = useState(false);
  const [rightActiveUi, setRightActiveUi] = useState(false);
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
          phoebeVoice.playRandomParallel({
            fromUserGesture: false,
            onSpeakingChange: handleSpeakingChange,
          });
        } else {
          playPinballSound(sound);
        }
      }
    },
    [handleSpeakingChange],
  );
  const triggerEffectsRef = useRef(triggerEventEffects);
  triggerEffectsRef.current = triggerEventEffects;

  // 预加载 1..9 芋圆子贴图、菲比头像与全部语音
  useEffect(() => {
    let cancelled = false;
    for (let tier = 1; tier <= 9; tier += 1) {
      const img = new Image();
      img.src = resolveAsset(`images/merge-tarokiki/${tier}.webp`);
      img.onload = () => {
        if (!cancelled) assetsRef.current.tiers[tier] = img;
      };
    }
    const phoebeImg = new Image();
    phoebeImg.src = phoebeSrc;
    phoebeImg.onload = () => {
      if (!cancelled) assetsRef.current.phoebe = phoebeImg;
    };
    phoebeVoice.preloadAll();
    return () => {
      cancelled = true;
    };
  }, [phoebeSrc]);

  // 离开页面时释放音频会话与电台压低
  useEffect(() => {
    return () => {
      setDucking(false, 'phoebe');
      releasePinballAudioSession();
    };
  }, [setDucking]);

  const handleToggleMute = useCallback(() => {
    const next = !mutedRef.current;
    mutedRef.current = next;
    setMuted(next);
    savePinballMuted(next);
    if (next) {
      phoebeVoice.stop();
      setDucking(false, 'phoebe');
    } else {
      warmUpPinballAudio();
      phoebeVoice.warmUpFromUserGesture();
    }
  }, [setDucking]);

  const handleRestart = useCallback(() => {
    worldRef.current = createInitialPinballWorld();
    inputRef.current = { leftFlipper: false, rightFlipper: false, plungerHeld: false };
    setLeftActiveUi(false);
    setRightActiveUi(false);
    setPlungerActiveUi(false);
    isNewRecordRef.current = false;
    roundEndedReportedRef.current = false;
    resetForNewRound();
    setHud(makeHudSnapshot(worldRef.current, bestScoreRef.current, false));
  }, [resetForNewRound]);

  const handleSetLeft = useCallback((pressed: boolean) => {
    if (pressed && !mutedRef.current) {
      warmUpPinballAudio();
    }
    inputRef.current.leftFlipper = pressed;
    setLeftActiveUi(pressed);
  }, []);

  const handleSetRight = useCallback((pressed: boolean) => {
    if (pressed && !mutedRef.current) {
      warmUpPinballAudio();
    }
    inputRef.current.rightFlipper = pressed;
    setRightActiveUi(pressed);
  }, []);

  const handlePlungerDown = useCallback(() => {
    if (!mutedRef.current) {
      warmUpPinballAudio();
      phoebeVoice.warmUpFromUserGesture();
    }
    inputRef.current.plungerHeld = true;
    setPlungerActiveUi(true);
  }, []);

  const handlePlungerUp = useCallback(() => {
    if (!inputRef.current.plungerHeld) return;
    inputRef.current.plungerHeld = false;
    setPlungerActiveUi(false);
    const ev = launchPlunger(worldRef.current);
    triggerEffectsRef.current(ev);
  }, []);

  const handleNudge = useCallback((dir: 'left' | 'right' | 'up') => {
    if (!mutedRef.current) {
      warmUpPinballAudio();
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
      const key = e.key.toLowerCase();
      if (key === 'arrowleft' || key === 'a' || key === 'z' || e.code === 'ShiftLeft') {
        if (!e.repeat) handleSetLeft(true);
        if (key === 'arrowleft') e.preventDefault();
      } else if (key === 'arrowright' || key === 'd' || key === 'c' || key === '/' || e.code === 'ShiftRight') {
        if (!e.repeat) handleSetRight(true);
        if (key === 'arrowright' || key === '/') e.preventDefault();
      } else if (key === ' ' || key === 'arrowdown' || key === 's' || key === 'enter') {
        if (worldRef.current.gameOver) return;
        e.preventDefault();
        if (!e.repeat) handlePlungerDown();
      } else if (key === 'arrowup' || key === 'w' || key === 'x' || key === '.') {
        e.preventDefault();
        if (!e.repeat) handleNudge('up');
      } else if (key === 'r' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (!e.repeat) handleRestart();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (key === 'arrowleft' || key === 'a' || key === 'z' || e.code === 'ShiftLeft') {
        handleSetLeft(false);
      } else if (key === 'arrowright' || key === 'd' || key === 'c' || key === '/' || e.code === 'ShiftRight') {
        handleSetRight(false);
      } else if (key === ' ' || key === 'arrowdown' || key === 's' || key === 'enter') {
        handlePlungerUp();
      }
    };

    const onBlur = () => {
      inputRef.current = { leftFlipper: false, rightFlipper: false, plungerHeld: false };
      setLeftActiveUi(false);
      setRightActiveUi(false);
      setPlungerActiveUi(false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [handleNudge, handlePlungerDown, handlePlungerUp, handleRestart, handleSetLeft, handleSetRight, leaderboardOpen]);

  // Canvas 尺寸与渲染主循环
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const updateSize = () => {
      const dpr = Math.min(MAX_CANVAS_DPR, window.devicePixelRatio || 1);
      dprRef.current = dpr;
      canvas.width = Math.round(WORLD_WIDTH * dpr);
      canvas.height = Math.round(WORLD_HEIGHT * dpr);
    };
    updateSize();
    window.addEventListener('resize', updateSize);

    let rafId = 0;
    let lastTs = performance.now();
    let lastHudSync = 0;

    const frame = (ts: number) => {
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
          onRoundFinishedRef.current(world.score);
          setHud(makeHudSnapshot(world, bestScoreRef.current, isNewRecordRef.current));
        }
      }

      renderPinballWorld(
        ctx,
        world,
        assetsRef.current,
        bannerLabelsRef.current,
        dprRef.current,
      );

      if (ts - lastHudSync > 70) {
        lastHudSync = ts;
        setHud(makeHudSnapshot(world, bestScoreRef.current, isNewRecordRef.current));
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', updateSize);
    };
  }, []);

  const topEntry = leaderboardEntries[0] ?? null;
  const nameErrorText = getPlayerNameErrorText(nameError, commonLb);

  return (
    <div className="mt-6 md:mt-10">
      {/* 顶部返回与标题栏 */}
      <div className="page-rise flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <Link
            to="/tools"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--color-ink-soft)] transition-colors hover:text-[var(--color-rose-deep)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.tools.title}</span>
          </Link>
          <div className="mt-1.5 flex items-center gap-2.5">
            <h1 className="font-display text-2xl font-medium text-[var(--color-ink)] sm:text-3xl md:text-4xl">
              {pb.title}
            </h1>
            <StarSparkle size={14} className="text-[var(--color-rose)]" />
          </div>
          <p className="mt-1 text-xs text-[var(--color-ink-soft)] sm:text-sm">{pb.subtitle}</p>
        </div>

        {/* 右侧操作栏 */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={muted ? pb.unmute : pb.mute}
            title={muted ? pb.unmute : pb.mute}
            className="glass-card inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-[var(--color-ink-soft)] transition-colors hover:text-[var(--color-rose-deep)]"
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={handleRestart}
            aria-label={pb.restart}
            title={pb.restart}
            className="glass-card inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-medium text-[var(--color-ink)] transition-colors hover:text-[var(--color-rose-deep)]"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">{pb.restart}</span>
          </button>

          {!leaderboardHidden && (
            <button
              type="button"
              onClick={handleOpenLeaderboard}
              className="glass-card inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-medium text-[var(--color-rose-deep)] transition-colors hover:bg-white/90 xl:hidden"
            >
              <Trophy className="h-3.5 w-3.5 text-[#d49a42]" aria-hidden="true" />
              <span>{pb.leaderboard.button}</span>
            </button>
          )}
        </div>
      </div>

      {/* 主体：桌面左台右榜 */}
      <div className="mt-5 grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex flex-col items-center gap-3">
          {/* 常驻全网榜首横条：沿用合成芋圆子/菲比扫雷样式，完整展示冠军昵称与分数 */}
          {!leaderboardHidden && (
            <button
              type="button"
              onClick={handleTopCardClick}
              aria-label={pb.leaderboard.title}
              className="page-rise group flex w-full max-w-[440px] cursor-pointer items-center justify-between gap-2.5 rounded-full border border-[#e6be73]/45 bg-[linear-gradient(90deg,rgba(255,248,232,0.88)_0%,rgba(255,252,246,0.84)_100%)] px-3.5 py-1.5 text-left shadow-[0_6px_18px_-12px_rgba(181,116,26,0.35)] backdrop-blur-sm transition-colors [--page-rise-delay:95ms] hover:border-[#d49a42]/70"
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

          {/* 紧凑状态条：得分 / 本地最高 / 剩余球数 */}
          <div className="grid w-full max-w-[440px] grid-cols-3 gap-2 sm:gap-2.5">
            <div className="glass-card rounded-2xl px-3 py-2 text-center">
              <p className="text-[10px] font-medium tracking-wide text-[var(--color-ink-soft)]">
                {pb.scoreLabel}
              </p>
              <p className="font-countdown-num mt-0.5 text-lg font-semibold tabular-nums text-[var(--color-ink)] sm:text-xl">
                {hud.score}
              </p>
            </div>

            <div className="glass-card rounded-2xl px-3 py-2 text-center">
              <p className="text-[10px] font-medium tracking-wide text-[var(--color-ink-soft)]">
                {pb.bestLabel}
              </p>
              <p className="font-countdown-num mt-0.5 text-lg font-semibold tabular-nums text-[var(--color-rose-deep)] sm:text-xl">
                {hud.bestScore}
              </p>
            </div>

            <div className="glass-card flex flex-col items-center justify-center rounded-2xl px-3 py-2 text-center">
              <p className="text-[10px] font-medium tracking-wide text-[var(--color-ink-soft)]">
                {pb.ballsLabel}
              </p>
              <div className="mt-1 flex items-center justify-center gap-1">
                {Array.from({ length: INITIAL_BALLS }).map((_, idx) => (
                  <img
                    key={idx}
                    src={phoebeSrc}
                    alt=""
                    className={`h-5 w-5 rounded-full border object-cover transition-all ${
                      idx < hud.ballsRemaining
                        ? 'border-[var(--color-rose)] opacity-100 shadow-sm'
                        : 'border-transparent opacity-20 grayscale'
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* 倍率 / 连击 / 多球微胶囊 */}
          <div className="flex w-full max-w-[440px] flex-wrap items-center justify-end gap-2 px-1 text-xs">
            {hud.multiballActive && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#fff2cf] px-2 py-0.5 text-[11px] font-semibold text-[#9c6215]">
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                {pb.multiballBadge}
              </span>
            )}
            {hud.combo >= 2 && (
              <span className="rounded-full bg-[var(--color-rose)]/20 px-2 py-0.5 text-[11px] font-semibold text-[var(--color-rose-deep)]">
                {pb.comboBadge(hud.combo)}
              </span>
            )}
            <span className="rounded-full border border-[var(--color-rose)]/35 bg-white/75 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--color-ink)]">
              ×{hud.multiplier}
            </span>
          </div>

          {/* Canvas 球桌 */}
          <div className="relative w-full max-w-[440px] select-none">
            <canvas
              ref={canvasRef}
              className="block aspect-[440/720] w-full touch-none rounded-[2rem] shadow-[0_24px_56px_-24px_rgba(148,96,118,0.42)]"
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
                      {!playerName ? (
                        <form onSubmit={handleGameOverSubmitName} className="space-y-2 text-left">
                          <label className="block text-center text-[11px] font-medium text-[var(--color-ink-soft)]">
                            {pb.leaderboard.promptTitle}
                          </label>
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={nameInput}
                              maxLength={MAX_PLAYER_NAME_LENGTH}
                              disabled={submitState.phase === 'submitting'}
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
                              disabled={submitState.phase === 'submitting'}
                              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full bg-[linear-gradient(135deg,#e8a4bd_0%,#c97595_100%)] px-3 py-1.5 text-xs font-semibold text-white shadow-sm disabled:opacity-60"
                            >
                              {submitState.phase === 'submitting' && (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              )}
                              <span>{pb.leaderboard.promptSubmit}</span>
                            </button>
                          </div>
                          {nameErrorText && (
                            <p role="alert" className="text-center text-[11px] text-[#c93f62]">
                              {nameErrorText}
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

          {/* 触控/快捷操作区（手机大拇指 & 鼠标点按友好） */}
          <div className="grid w-full max-w-[440px] grid-cols-[1fr_auto_1fr] gap-2.5 select-none">
            <button
              type="button"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture?.(e.pointerId);
                handleSetLeft(true);
              }}
              onPointerUp={() => handleSetLeft(false)}
              onPointerCancel={() => handleSetLeft(false)}
              onPointerLeave={() => handleSetLeft(false)}
              style={{ touchAction: 'manipulation' }}
              className={`inline-flex h-14 cursor-pointer flex-col items-center justify-center rounded-2xl border text-sm font-semibold transition-all ${
                leftActiveUi
                  ? 'translate-y-0.5 border-[var(--color-rose-deep)] bg-[linear-gradient(135deg,#e8a4bd_0%,#c97595_100%)] text-white shadow-inner'
                  : 'border-[var(--color-rose)]/40 bg-white/85 text-[var(--color-ink)] shadow-sm hover:bg-white'
              }`}
            >
              <span>{pb.controls.leftFlipper}</span>
              <span className={`text-[10px] font-normal ${leftActiveUi ? 'text-white/80' : 'text-[var(--color-ink-soft)]'}`}>
                Z / ←
              </span>
            </button>

            {hud.readyToLaunch ? (
              <button
                type="button"
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture?.(e.pointerId);
                  handlePlungerDown();
                }}
                onPointerUp={handlePlungerUp}
                onPointerCancel={handlePlungerUp}
                style={{ touchAction: 'manipulation' }}
                className={`inline-flex h-14 min-w-[96px] cursor-pointer flex-col items-center justify-center rounded-2xl border px-3 text-sm font-semibold transition-all ${
                  plungerActiveUi
                    ? 'scale-95 border-[#c98e38] bg-[linear-gradient(135deg,#f6d288_0%,#d49a42_100%)] text-white shadow-inner'
                    : 'border-[#e6be73] bg-[#fff7e2] text-[#9a6318] shadow-sm hover:bg-[#ffefc8]'
                }`}
              >
                <span>{pb.controls.launch}</span>
                <span className={`text-[10px] font-normal ${plungerActiveUi ? 'text-white/85' : 'text-[#9a6318]/75'}`}>
                  Space
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleNudge('up')}
                disabled={hud.tilted}
                style={{ touchAction: 'manipulation' }}
                className={`inline-flex h-14 min-w-[96px] cursor-pointer flex-col items-center justify-center rounded-2xl border px-3 text-sm font-semibold transition-all disabled:opacity-50 ${
                  hud.tilted
                    ? 'border-[#d96b88] bg-[#ffeef2] text-[#c43e61]'
                    : 'border-[var(--color-violet)]/45 bg-[rgba(247,238,245,0.9)] text-[var(--color-ink-soft)] shadow-sm hover:bg-white'
                }`}
              >
                <span>{hud.tilted ? 'TILT' : pb.controls.nudge}</span>
                <span className="text-[10px] font-normal opacity-75">X / ↑</span>
              </button>
            )}

            <button
              type="button"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture?.(e.pointerId);
                handleSetRight(true);
              }}
              onPointerUp={() => handleSetRight(false)}
              onPointerCancel={() => handleSetRight(false)}
              onPointerLeave={() => handleSetRight(false)}
              style={{ touchAction: 'manipulation' }}
              className={`inline-flex h-14 cursor-pointer flex-col items-center justify-center rounded-2xl border text-sm font-semibold transition-all ${
                rightActiveUi
                  ? 'translate-y-0.5 border-[var(--color-rose-deep)] bg-[linear-gradient(135deg,#e8a4bd_0%,#c97595_100%)] text-white shadow-inner'
                  : 'border-[var(--color-rose)]/40 bg-white/85 text-[var(--color-ink)] shadow-sm hover:bg-white'
              }`}
            >
              <span>{pb.controls.rightFlipper}</span>
              <span className={`text-[10px] font-normal ${rightActiveUi ? 'text-white/80' : 'text-[var(--color-ink-soft)]'}`}>
                C / →
              </span>
            </button>
          </div>

          <p className="max-w-[420px] text-center text-[11px] leading-relaxed text-[var(--color-ink-soft)]">
            {pb.tipText}
          </p>
        </div>

        {/* 桌面右栏：全网排行榜 */}
        {!leaderboardHidden && (
          <aside className="hidden xl:sticky xl:top-24 xl:block">
            <PinballLeaderboardPanel
              status={leaderboardStatus}
              entries={leaderboardEntries}
              playerName={playerName}
              playerStanding={playerStanding}
              onSavePlayerName={handleSavePlayerName}
              onRefresh={() => refreshLeaderboard()}
              readOnlyNotice={leaderboardReadOnlyNotice}
              className="max-h-[calc(100dvh-7.5rem)]"
            />
          </aside>
        )}
      </div>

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
