import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ChevronRight, Crown, Loader2, RotateCcw, Trophy, Volume2, VolumeX } from 'lucide-react';
import { StarSparkle } from '../components/EditorialOrnaments';
import {
  LeaderboardPanel,
  MergeLeaderboardModal,
  type LeaderboardViewStatus,
} from '../components/MergeLeaderboardModal';
import { useLocale } from '../context/LocaleContext';
import { useSiteConfig } from '../utils/siteConfig';
import { resolveAsset } from '../utils/assets';
import {
  MAX_PLAYER_NAME_LENGTH,
  fetchLeaderboard,
  loadPlayerName,
  savePlayerName,
  submitLeaderboardScore,
  validatePlayerName,
  type LeaderboardEntry,
  type PlayerNameInvalidReason,
  type PlayerStanding,
} from '../utils/mergeLeaderboard';
import {
  playBumpSound,
  playDropSound,
  playGameOverSound,
  playGrandMergeSound,
  playMergeSound,
  warmUpMergeAudio,
} from '../utils/mergeAudio';
import {
  DANGER_LIMIT_SECONDS,
  DANGER_Y,
  DROP_Y,
  MAX_TIER,
  TIER_CONFIGS,
  WALL_PADDING,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  createInitialWorld,
  dropCurrentBall,
  getTierConfig,
  setAimX,
  stepWorld,
  type MergeWorldState,
} from '../utils/mergeGame';

const BEST_SCORE_STORAGE_KEY = 'tarokiki-merge-best-v2';
const MUTE_STORAGE_KEY = 'tarokiki-merge-muted-v1';
const FIXED_DT = 1 / 60;
const KEYBOARD_AIM_STEP = 18;

function loadBestScore(): number {
  try {
    const raw = window.localStorage.getItem(BEST_SCORE_STORAGE_KEY);
    const parsed = raw ? Number.parseInt(raw, 10) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function saveBestScore(score: number): void {
  try {
    window.localStorage.setItem(BEST_SCORE_STORAGE_KEY, String(score));
  } catch {
    // 忽略隐私模式或配额导致的存储异常
  }
}

function loadMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function saveMuted(muted: boolean): void {
  try {
    window.localStorage.setItem(MUTE_STORAGE_KEY, muted ? '1' : '0');
  } catch {
    // 忽略隐私模式或配额导致的存储异常
  }
}

function triggerHaptic(ms: number): void {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(ms);
    } catch {
      // 忽略无震动权限设备
    }
  }
}

function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  outerR: number,
  rotation: number,
): void {
  const innerR = outerR * 0.34;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.beginPath();
  for (let i = 0; i < 8; i += 1) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (Math.PI * i) / 4;
    const px = Math.cos(angle) * r;
    const py = Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function getOrLoadTierImage(
  images: Map<number, HTMLImageElement>,
  tier: number,
): HTMLImageElement {
  const cfg = getTierConfig(tier);
  const targetSrc = resolveAsset(cfg.imagePath);
  const existing = images.get(tier);
  if (existing && existing.dataset.src === targetSrc) {
    return existing;
  }
  const img = new Image();
  img.decoding = 'async';
  img.dataset.src = targetSrc;
  img.src = targetSrc;
  images.set(tier, img);
  return img;
}

function drawBallSprite(
  ctx: CanvasRenderingContext2D,
  tier: number,
  x: number,
  y: number,
  radius: number,
  angle: number,
  images: Map<number, HTMLImageElement>,
  options?: {
    scaleX?: number;
    scaleY?: number;
    alpha?: number;
    inDanger?: boolean;
    pulsePhase?: number;
  },
): void {
  const cfg = getTierConfig(tier);
  const scaleX = options?.scaleX ?? 1;
  const scaleY = options?.scaleY ?? 1;
  const alpha = options?.alpha ?? 1;
  const inDanger = options?.inDanger ?? false;
  const pulsePhase = options?.pulsePhase ?? 0;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);

  // 最高级 9 号球自带柔和金色光环脉冲
  if (tier >= MAX_TIER && alpha > 0.9) {
    const glowScale = 1.12 + Math.sin(pulsePhase * 4.2) * 0.04;
    const glow = ctx.createRadialGradient(0, 0, radius * 0.72, 0, 0, radius * glowScale);
    glow.addColorStop(0, 'rgba(243, 198, 117, 0.34)');
    glow.addColorStop(1, 'rgba(243, 198, 117, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, radius * glowScale, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.scale(scaleX, scaleY);

  // 轻柔投影，强化玻璃罐内的叠放层次
  ctx.save();
  ctx.fillStyle = 'rgba(74, 52, 56, 0.14)';
  ctx.beginPath();
  ctx.arc(0, radius * 0.09, radius * 0.98, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 底衬马卡龙色圆盘，图片未加载完时也有优雅占位
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fillStyle = cfg.rimColor;
  ctx.fill();

  const img = getOrLoadTierImage(images, tier);
  if (img.complete && img.naturalWidth > 0) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(1, radius - 1.5), 0, Math.PI * 2);
    ctx.clip();
    ctx.rotate(angle);
    const drawSize = radius * 2;
    ctx.drawImage(img, -radius, -radius, drawSize, drawSize);
    ctx.restore();
  } else {
    ctx.fillStyle = '#4a3438';
    ctx.font = `600 ${Math.round(radius * 0.72)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(tier), 0, 1);
  }

  // 柔美分级描边（警戒态改为脉冲玫瑰红）
  ctx.beginPath();
  ctx.arc(0, 0, radius - 1, 0, Math.PI * 2);
  ctx.lineWidth = inDanger ? 3.2 : tier >= MAX_TIER ? 3 : 2.1;
  ctx.strokeStyle = inDanger
    ? `rgba(217, 74, 108, ${0.55 + Math.sin(pulsePhase * 12) * 0.35})`
    : cfg.rimColor;
  ctx.stroke();

  ctx.restore();
}

function renderWorld(
  ctx: CanvasRenderingContext2D,
  state: MergeWorldState,
  images: Map<number, HTMLImageElement>,
  showAimGuide: boolean,
): void {
  ctx.clearRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

  ctx.save();
  if (state.shakeTimer > 0) {
    const ratio = state.shakeTimer / 0.26;
    const amp = state.shakeStrength * Math.min(1, ratio);
    const sx = (Math.random() - 0.5) * amp * 2;
    const sy = (Math.random() - 0.5) * amp * 2;
    ctx.translate(sx, sy);
  }

  // 罐内暖奶油渐变底色
  const bg = ctx.createLinearGradient(0, 0, 0, WORLD_HEIGHT);
  bg.addColorStop(0, 'rgba(255, 252, 246, 0.92)');
  bg.addColorStop(0.65, 'rgba(253, 243, 236, 0.88)');
  bg.addColorStop(1, 'rgba(247, 229, 226, 0.92)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

  // 顶部投球区柔色背景带
  ctx.fillStyle = 'rgba(232, 164, 189, 0.08)';
  ctx.fillRect(0, 0, WORLD_WIDTH, DANGER_Y);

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
      { alpha: 1, pulsePhase: state.elapsed },
    );
  }

  // 合成扩散涟漪
  for (let i = 0; i < state.ripples.length; i += 1) {
    const r = state.ripples[i];
    const alpha = Math.max(0, 1 - r.life / r.maxLife);
    ctx.save();
    ctx.globalAlpha = alpha * 0.7;
    ctx.strokeStyle = r.color;
    ctx.lineWidth = 2.5 + alpha * 3;
    ctx.beginPath();
    ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 罐内所有物理球体
  for (let i = 0; i < state.balls.length; i += 1) {
    const b = state.balls[i];
    const sx = b.scale * (1 + b.squash * 0.85);
    const sy = b.scale * (1 - b.squash * 0.7);
    drawBallSprite(ctx, b.tier, b.x, b.y, b.radius, b.angle, images, {
      scaleX: sx,
      scaleY: sy,
      inDanger: b.inDanger,
      pulsePhase: state.elapsed,
    });
  }

  // 合成粒子与星芒
  for (let i = 0; i < state.particles.length; i += 1) {
    const p = state.particles[i];
    ctx.save();
    ctx.globalAlpha = Math.max(0, p.alpha);
    ctx.fillStyle = p.color;
    if (p.star) {
      drawFourPointStar(ctx, p.x, p.y, p.size * 1.45, p.rotation);
    } else {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 加分飘字
  for (let i = 0; i < state.popups.length; i += 1) {
    const pop = state.popups[i];
    const progress = pop.life / pop.maxLife;
    const alpha = progress < 0.7 ? 1 : (1 - progress) / 0.3;
    const popScale = progress < 0.16 ? 0.78 + (progress / 0.16) * 0.32 : 1;
    ctx.save();
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.translate(pop.x, pop.y);
    ctx.scale(popScale, popScale);
    ctx.font = `${pop.large ? '700 20px' : '700 16px'} ui-rounded, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(255, 251, 245, 0.92)';
    ctx.strokeText(pop.text, 0, 0);
    ctx.fillStyle = pop.color;
    ctx.fillText(pop.text, 0, 0);
    ctx.restore();
  }

  // 底部柔光厚度条，增强玻璃容器质感
  ctx.fillStyle = 'rgba(218, 174, 188, 0.25)';
  ctx.fillRect(0, WORLD_HEIGHT - WALL_PADDING, WORLD_WIDTH, WALL_PADDING);

  ctx.restore();
}

interface HudSnapshot {
  score: number;
  bestScore: number;
  nextTier: number;
  highestTier: number;
  maxMerges: number;
  gameOver: boolean;
  isNewRecord: boolean;
}

type ScoreSubmitState =
  | { phase: 'idle' }
  | { phase: 'submitting' }
  | { phase: 'updated'; rank: number | null; playerName: string }
  | { phase: 'kept'; bestScore: number; playerName: string }
  | { phase: 'unavailable' };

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
  const imagesRef = useRef<Map<number, HTMLImageElement>>(new Map());
  const activePointerIdRef = useRef<number | null>(null);
  const showAimGuideRef = useRef(true);
  const mutedRef = useRef(false);
  const bestScoreRef = useRef(0);
  const isNewRecordRef = useRef(false);
  const playerNameRef = useRef('');
  const roundSeqRef = useRef(0);

  const [muted, setMuted] = useState<boolean>(() => {
    const initial = loadMuted();
    mutedRef.current = initial;
    return initial;
  });

  const [playerName, setPlayerName] = useState<string>(() => {
    const initial = loadPlayerName();
    playerNameRef.current = initial;
    return initial;
  });
  const [nameInput, setNameInput] = useState('');
  const [nameError, setNameError] = useState<PlayerNameInvalidReason | null>(null);
  const [submitState, setSubmitState] = useState<ScoreSubmitState>({ phase: 'idle' });
  const [leaderboardOpen, setLeaderboardOpen] = useState(false);
  const [leaderboardStatus, setLeaderboardStatus] = useState<LeaderboardViewStatus>('idle');
  const [leaderboardEntries, setLeaderboardEntries] = useState<LeaderboardEntry[]>([]);
  const [playerStanding, setPlayerStanding] = useState<PlayerStanding | null>(null);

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

  const refreshLeaderboard = useCallback(async (overrideName?: string) => {
    setLeaderboardStatus('loading');
    const targetName = overrideName ?? playerNameRef.current;
    const result = await fetchLeaderboard(targetName);
    if (result.status === 'ok') {
      setLeaderboardEntries(result.entries);
      setPlayerStanding(result.player);
      setLeaderboardStatus('ready');
    } else {
      setLeaderboardStatus('unavailable');
    }
  }, []);

  const submitScoreForRound = useCallback(async (rawName: string, score: number) => {
    if (score <= 0 || leaderboardHidden || leaderboardReadOnly) return;
    const check = validatePlayerName(rawName);
    if (!check.ok) {
      setNameError(check.reason);
      return;
    }
    const cleaned = check.name;
    const seq = roundSeqRef.current;
    setSubmitState({ phase: 'submitting' });

    const outcome = await submitLeaderboardScore(cleaned, score);
    if (roundSeqRef.current !== seq) return;

    if (outcome.status === 'ok') {
      if (outcome.entries.length > 0) {
        setLeaderboardEntries(outcome.entries);
        setLeaderboardStatus('ready');
      }
      setPlayerStanding({
        displayName: outcome.entry.displayName,
        score: outcome.entry.score,
        rank: outcome.rank,
      });
      if (outcome.updated) {
        setSubmitState({ phase: 'updated', rank: outcome.rank, playerName: cleaned });
      } else {
        setSubmitState({
          phase: 'kept',
          bestScore: outcome.entry.score,
          playerName: cleaned,
        });
      }
    } else if (outcome.status === 'invalid-name') {
      // 服务端判定昵称不合法时清掉刚写入的无效昵称，重新弹出输入框并提示具体原因
      setNameInput(cleaned);
      savePlayerName('');
      playerNameRef.current = '';
      setPlayerName('');
      setNameError(outcome.reason);
      setSubmitState({ phase: 'idle' });
    } else if (outcome.status === 'unavailable' || outcome.status === 'readonly') {
      setSubmitState({ phase: 'unavailable' });
    } else {
      setSubmitState({ phase: 'idle' });
    }
  }, [leaderboardHidden, leaderboardReadOnly]);

  const handleSavePlayerName = useCallback(
    (nextName: string) => {
      const saved = savePlayerName(nextName);
      playerNameRef.current = saved;
      setPlayerName(saved);
      setPlayerStanding(null);
      if (saved) {
        void refreshLeaderboard(saved);
      }
      return saved;
    },
    [refreshLeaderboard],
  );

  const handleOpenLeaderboard = useCallback(() => {
    setLeaderboardOpen(true);
    void refreshLeaderboard();
  }, [refreshLeaderboard]);

  const handleTopCardClick = useCallback(() => {
    // 宽屏下排行榜已贴右常驻，点击「榜首」改为就地刷新，避免重复弹窗
    if (typeof window !== 'undefined' && window.matchMedia('(min-width: 1280px)').matches) {
      void refreshLeaderboard();
      return;
    }
    handleOpenLeaderboard();
  }, [handleOpenLeaderboard, refreshLeaderboard]);

  const handleGameOverSubmitName = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const check = validatePlayerName(nameInput);
      if (!check.ok) {
        setNameError(check.reason);
        return;
      }
      setNameError(null);
      handleSavePlayerName(check.name);
      setNameInput('');
      void submitScoreForRound(check.name, worldRef.current.score);
    },
    [handleSavePlayerName, nameInput, submitScoreForRound],
  );

  const syncHudFromWorld = useCallback((state: MergeWorldState) => {
    if (state.score > bestScoreRef.current) {
      bestScoreRef.current = state.score;
      isNewRecordRef.current = true;
      saveBestScore(state.score);
    }
    setHud({
      score: state.score,
      bestScore: bestScoreRef.current,
      nextTier: state.nextTier,
      highestTier: state.highestTier,
      maxMerges: state.maxMerges,
      gameOver: state.gameOver,
      isNewRecord: isNewRecordRef.current,
    });
  }, []);

  const handleRestart = useCallback(() => {
    warmUpMergeAudio();
    roundSeqRef.current += 1;
    const fresh = createInitialWorld();
    worldRef.current = fresh;
    activePointerIdRef.current = null;
    isNewRecordRef.current = false;
    showAimGuideRef.current = true;
    setNameError(null);
    setSubmitState({ phase: 'idle' });
    setHud({
      score: 0,
      bestScore: bestScoreRef.current,
      nextTier: fresh.nextTier,
      highestTier: fresh.highestTier,
      maxMerges: 0,
      gameOver: false,
      isNewRecord: false,
    });
  }, []);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      mutedRef.current = next;
      saveMuted(next);
      return next;
    });
  }, []);

  // 进入页面时静默拉取一次排行榜，用于在 HUD「榜首」卡片及宽屏侧栏展示全网分数
  useEffect(() => {
    if (leaderboardHidden) return;
    const controller = new AbortController();
    void fetchLeaderboard(playerNameRef.current, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result.status === 'ok') {
        setLeaderboardEntries(result.entries);
        setPlayerStanding(result.player);
        setLeaderboardStatus('ready');
      } else {
        setLeaderboardStatus('unavailable');
      }
    });
    return () => controller.abort();
  }, [leaderboardHidden]);

  // 预加载 1~9 号圆形头像素材
  useEffect(() => {
    TIER_CONFIGS.forEach((cfg) => {
      getOrLoadTierImage(imagesRef.current, cfg.tier);
    });
  }, []);

  // 主物理与渲染循环（固定步长，兼容 60/120/144Hz 屏幕）
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resizeCanvas = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      canvas.width = Math.round(WORLD_WIDTH * dpr);
      canvas.height = Math.round(WORLD_HEIGHT * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);

    let rafId = 0;
    let lastTime = performance.now();
    let accumulator = 0;

    const loop = (now: number) => {
      const rawDt = (now - lastTime) / 1000;
      lastTime = now;
      const clampedDt = Math.min(0.05, Math.max(0, rawDt));
      accumulator += clampedDt;

      const world = worldRef.current;
      let shouldSyncHud = false;

      while (accumulator >= FIXED_DT) {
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
          // 已有本地昵称则自动静默同步本局分数；未设置昵称则在结算弹窗里向用户索要
          if (playerNameRef.current && world.score > 0) {
            void submitScoreForRound(playerNameRef.current, world.score);
          }
        }
      }

      if (shouldSyncHud) {
        syncHudFromWorld(world);
      }

      renderWorld(ctx, world, imagesRef.current, showAimGuideRef.current);
      rafId = window.requestAnimationFrame(loop);
    };

    rafId = window.requestAnimationFrame(loop);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resizeCanvas);
    };
  }, [submitScoreForRound, syncHudFromWorld]);

  // 阻止 iOS Safari 长按画布时弹出选中放大镜与拷贝菜单（须为非 passive 监听）
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const prevent = (e: Event) => {
      e.preventDefault();
    };
    canvas.addEventListener('touchstart', prevent, { passive: false });
    canvas.addEventListener('selectstart', prevent);
    return () => {
      canvas.removeEventListener('touchstart', prevent);
      canvas.removeEventListener('selectstart', prevent);
    };
  }, []);

  const clientXToWorldX = (clientX: number): number | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0) return null;
    return ((clientX - rect.left) / rect.width) * WORLD_WIDTH;
  };

  const tryDrop = useCallback(() => {
    const world = worldRef.current;
    const droppedTier = dropCurrentBall(world);
    if (droppedTier !== null) {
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
    warmUpMergeAudio();
    const wx = clientXToWorldX(e.clientX);
    if (wx !== null) {
      setAimX(worldRef.current, wx);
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
    } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
      e.preventDefault();
      showAimGuideRef.current = true;
      setAimX(world, world.aimX + KEYBOARD_AIM_STEP);
    } else if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      warmUpMergeAudio();
      tryDrop();
    }
  };

  const nextCfg = getTierConfig(hud.nextTier);
  const highestCfg = getTierConfig(hud.highestTier);
  const topEntry = leaderboardEntries[0] ?? null;

  const gameOverNameErrorText =
    nameError === 'banned-word'
      ? t.mergeTarokiki.leaderboard.nameBanned
      : nameError === 'spam-link'
        ? t.mergeTarokiki.leaderboard.nameSpamLink
        : nameError === 'too-long'
          ? t.mergeTarokiki.leaderboard.nameTooLong
          : nameError === 'empty'
            ? t.mergeTarokiki.leaderboard.nameInvalid
            : '';

  return (
    <div className="relative z-10 flex flex-1 flex-col pt-3 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:pt-7 md:pb-12">
      {/* 顶部返回与快捷控制 */}
      <div className="page-rise flex select-none items-center justify-between gap-2 [-webkit-touch-callout:none] [-webkit-user-select:none] [&_*]:select-none [&_*]:[-webkit-touch-callout:none] [&_*]:[-webkit-user-select:none]">
        <Link
          to="/tools"
          className="glass-card inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-2 text-xs font-medium text-[var(--color-ink-soft)] transition-all hover:-translate-x-0.5 hover:text-[var(--color-ink)] sm:px-4 sm:text-[13px]"
        >
          <ArrowLeft className="h-3.5 w-3.5 shrink-0 text-[var(--color-rose-deep)]" />
          <span>{t.common.backToTools}</span>
        </Link>

        <div className="flex items-center gap-2">
          {!leaderboardHidden && (
            <button
              type="button"
              onClick={handleOpenLeaderboard}
              aria-label={t.mergeTarokiki.leaderboard.title}
              title={t.mergeTarokiki.leaderboard.title}
              className="glass-card inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-medium text-[var(--color-ink-soft)] transition-all hover:text-[var(--color-rose-deep)] sm:px-3.5 xl:hidden"
            >
              <Trophy className="h-3.5 w-3.5 text-[#d49a42]" />
              <span className="hidden sm:inline">{t.mergeTarokiki.leaderboard.button}</span>
            </button>
          )}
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
            className="glass-card inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium text-[var(--color-ink-soft)] transition-all hover:text-[var(--color-rose-deep)] sm:px-4"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{t.mergeTarokiki.restart}</span>
          </button>
        </div>
      </div>

      {/* 游戏主体始终保持页面正中；宽屏时排行榜贴右侧对齐页眉右沿 */}
      <section
        aria-label={t.mergeTarokiki.title}
        className="mx-auto mt-2.5 flex w-full flex-1 flex-col items-center sm:mt-4 md:mt-5"
      >
        <header className="page-rise select-none text-center [-webkit-touch-callout:none] [-webkit-user-select:none] [--page-rise-delay:60ms] [&_*]:select-none [&_*]:[-webkit-touch-callout:none] [&_*]:[-webkit-user-select:none]">
          <p className="eyebrow inline-flex items-center gap-2">
            <StarSparkle size={12} className="text-[var(--color-rose)]" />
            <span>{t.mergeTarokiki.eyebrow}</span>
          </p>
          <h1 className="font-display page-title mt-0.5 text-[26px] font-medium text-[var(--color-ink)] sm:mt-1 sm:text-4xl">
            {t.mergeTarokiki.title}
          </h1>
        </header>

        <div className="relative mt-2.5 flex w-full justify-center sm:mt-3.5 xl:mt-4">
          <div className="flex w-full max-w-[400px] select-none flex-col items-center [-webkit-touch-callout:none] [-webkit-user-select:none] [&_*]:select-none [&_*]:[-webkit-touch-callout:none] [&_*]:[-webkit-user-select:none] [&_input]:select-text [&_input]:[-webkit-touch-callout:default] [&_input]:[-webkit-user-select:text]">
            {/* 常驻全网榜首横条：完整展示冠军昵称与分数，不挤压下方计分卡 */}
            {!leaderboardHidden && (
            <button
              type="button"
              onClick={handleTopCardClick}
              aria-label={t.mergeTarokiki.leaderboard.title}
              className="page-rise group mb-2 flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-full border border-[#e6be73]/45 bg-[linear-gradient(90deg,rgba(255,248,232,0.88)_0%,rgba(255,252,246,0.84)_100%)] px-3.5 py-1.5 text-left shadow-[0_6px_18px_-12px_rgba(181,116,26,0.35)] backdrop-blur-sm transition-colors [--page-rise-delay:95ms] hover:border-[#d49a42]/70"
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
            <div className="page-rise grid w-full grid-cols-[1fr_1fr_auto] items-stretch gap-2 [--page-rise-delay:120ms] sm:gap-2.5">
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
        <div className="page-rise relative mt-2.5 w-full max-w-[308px] [--page-rise-delay:160ms] sm:mt-3 sm:max-w-[400px]">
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
                className="absolute inset-0 flex flex-col items-center justify-center bg-[rgba(255,248,242,0.84)] px-6 text-center backdrop-blur-[6px]"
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
                {!leaderboardHidden && !leaderboardReadOnly && hud.score > 0 && !playerName && submitState.phase === 'idle' && (
                  <form
                    onSubmit={handleGameOverSubmitName}
                    className="mt-4 w-full max-w-[260px] space-y-2"
                  >
                    <p className="text-[11px] text-[var(--color-ink-soft)]">
                      {t.mergeTarokiki.leaderboard.promptTitle}
                    </p>
                    <div className="flex items-center gap-1.5">
                      <input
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
                  <p className="mt-3.5 text-[11px] text-[var(--color-ink-soft)]">
                    {t.mergeTarokiki.leaderboard.submitUnavailable}
                  </p>
                )}

                {!leaderboardHidden && leaderboardReadOnlyNotice && (
                  <p className="mt-3.5 rounded-full bg-[#fff8e8] px-3 py-1 text-[11px] font-medium text-[#9a6318]">
                    {leaderboardReadOnlyNotice}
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

          {/* 宽屏桌面端贴右侧常驻排行榜（不影响中间游戏区严格居中） */}
          {!leaderboardHidden && (
          <aside
            aria-label={t.mergeTarokiki.leaderboard.title}
            className="page-rise hidden w-[304px] shrink-0 [--page-rise-delay:190ms] xl:absolute xl:top-0 xl:right-0 xl:block"
          >
            <LeaderboardPanel
              status={leaderboardStatus}
              entries={leaderboardEntries}
              playerName={playerName}
              playerStanding={playerStanding}
              onSavePlayerName={handleSavePlayerName}
              onRefresh={() => void refreshLeaderboard()}
              readOnlyNotice={leaderboardReadOnlyNotice}
              className="h-[686px]"
            />
          </aside>
          )}
        </div>
      </section>

      {!leaderboardHidden && (
      <MergeLeaderboardModal
        open={leaderboardOpen}
        onClose={() => setLeaderboardOpen(false)}
        status={leaderboardStatus}
        entries={leaderboardEntries}
        playerName={playerName}
        playerStanding={playerStanding}
        onSavePlayerName={handleSavePlayerName}
        onRefresh={() => void refreshLeaderboard()}
        readOnlyNotice={leaderboardReadOnlyNotice}
      />
      )}
    </div>
  );
};
