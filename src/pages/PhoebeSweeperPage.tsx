import { recordRound } from '../utils/arcade';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ChevronRight,
  Crown,
  Flag,
  Loader2,
  Pickaxe,
  RotateCcw,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { StarSparkle } from '../components/EditorialOrnaments';
import { getPlayerNameErrorText } from '../components/MergeLeaderboardModal';
import {
  SweeperLeaderboardModal,
  SweeperLeaderboardPanel,
} from '../components/SweeperLeaderboardModal';
import { triggerHaptic } from '../components/merge/prefs';
import { useSweeperLeaderboard } from '../components/sweeper/useSweeperLeaderboard';
import { useLocale } from '../context/LocaleContext';
import { useRadioActions } from '../context/RadioContext';
import { resolveAsset } from '../utils/assets';
import { useHoliday } from '../utils/holidays';
import {
  DEFAULT_DIFFICULTY,
  SWEEPER_DIFFICULTIES,
  chordSweeperCell,
  createSweeperBoard,
  getSweeperDifficulty,
  loadSweeperBestTimes,
  loadSweeperMuted,
  revealSweeperCell,
  saveSweeperBestTime,
  saveSweeperMuted,
  toggleSweeperFlag,
  type SweeperActionResult,
  type SweeperBoard,
  type SweeperCell,
  type SweeperDifficultyId,
} from '../utils/phoebeSweeper';
import {
  playSweeperFlagSound,
  playSweeperHitSound,
  playSweeperRevealSound,
  playSweeperWinSound,
  releaseSweeperAudioSession,
  warmUpSweeperAudio,
} from '../utils/phoebeSweeperAudio';
import { phoebeVoice } from '../utils/phoebeVoice';
import { useSiteConfig } from '../utils/siteConfig';
import { MAX_PLAYER_NAME_LENGTH } from '../utils/sweeperLeaderboard';
import '../styles/sweeper.css';

const LONG_PRESS_MS = 320;
const MOVE_CANCEL_PX = 8;
const FLAG_DEBOUNCE_MS = 400;
const LONG_PRESS_CLEAR_DELAY_MS = 450;

const NUMBER_COLORS: Record<number, string> = {
  1: '#2e72c4',
  2: '#2e8560',
  3: '#c94d70',
  4: '#6c4ea6',
  5: '#a95f1e',
  6: '#1f7f8c',
  7: '#6d4558',
  8: '#524a4f',
};

type InputMode = 'dig' | 'flag';

function formatCounter(value: number): string {
  if (value < 0) {
    return `-${String(Math.min(99, Math.abs(value))).padStart(2, '0')}`;
  }
  return String(Math.min(999, value)).padStart(3, '0');
}

function computeElapsedSeconds(startedAt: number | null, minSeconds = 0): number {
  if (startedAt === null) return minSeconds;
  const elapsed = Math.floor((Date.now() - startedAt) / 1000);
  return Math.max(minSeconds, Math.min(999, elapsed));
}

export const PhoebeSweeperPage: React.FC = () => {
  const { isEn, t } = useLocale();
  const { setDucking } = useRadioActions();
  const isChristmas = useHoliday('christmas');
  const siteConfig = useSiteConfig();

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

  const [difficultyId, setDifficultyId] = useState<SweeperDifficultyId>(DEFAULT_DIFFICULTY.id);
  const [board, setBoard] = useState<SweeperBoard>(() => createSweeperBoard(DEFAULT_DIFFICULTY));
  const [inputMode, setInputMode] = useState<InputMode>('dig');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [isNewRecord, setIsNewRecord] = useState(false);
  const [muted, setMuted] = useState<boolean>(() => loadSweeperMuted());
  const [isPressingCell, setIsPressingCell] = useState(false);
  const [isShaking, setIsShaking] = useState(false);
  const [shoutSeq, setShoutSeq] = useState(0);

  const boardRef = useRef<SweeperBoard>(board);
  boardRef.current = board;
  const elapsedRef = useRef(0);
  elapsedRef.current = elapsedSeconds;
  const startedAtRef = useRef<number | null>(null);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const didSpeakRef = useRef(false);

  const gridRef = useRef<HTMLDivElement | null>(null);
  const cellButtonsRef = useRef<Array<HTMLButtonElement | null>>([]);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressClearTimerRef = useRef<number | null>(null);
  const longPressStartRef = useRef<{ x: number; y: number; index: number } | null>(null);
  const longPressFiredIndexRef = useRef<number | null>(null);
  const lastFlagToggleRef = useRef<{ index: number; at: number } | null>(null);
  const lastPointerTypeRef = useRef<string>('mouse');

  const getCurrentSeconds = useCallback(() => elapsedRef.current, []);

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
    modalDifficulty,
    modalStatus,
    modalEntries,
    modalStanding,
    handleSelectModalDifficulty,
    handleManualRefresh,
    handleModalRefresh,
    handleCloseLeaderboard,
    handleOpenLeaderboard,
    handleTopCardClick,
    handleSavePlayerName,
    handleWinSubmitName,
    resetRoundState,
    submitTimeIfNamed,
  } = useSweeperLeaderboard({
    difficultyId,
    leaderboardHidden,
    leaderboardReadOnly,
    getCurrentSeconds,
  });

  const submitTimeIfNamedRef = useRef(submitTimeIfNamed);
  submitTimeIfNamedRef.current = submitTimeIfNamed;

  const clearLongPress = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressStartRef.current = null;
  }, []);

  const clearLongPressFiredResetTimer = useCallback(() => {
    if (longPressClearTimerRef.current !== null) {
      window.clearTimeout(longPressClearTimerRef.current);
      longPressClearTimerRef.current = null;
    }
  }, []);

  const handleCellPointerEnd = useCallback(() => {
    clearLongPress();
    if (longPressFiredIndexRef.current !== null) {
      clearLongPressFiredResetTimer();
      longPressClearTimerRef.current = window.setTimeout(() => {
        longPressClearTimerRef.current = null;
        longPressFiredIndexRef.current = null;
      }, LONG_PRESS_CLEAR_DELAY_MS);
    }
  }, [clearLongPress, clearLongPressFiredResetTimer]);

  const handleVoiceSpeakingChange = useCallback(
    (speaking: boolean) => {
      if (!speaking) {
        didSpeakRef.current = false;
      }
      setDucking(speaking, 'phoebe');
    },
    [setDucking],
  );

  const shoutWaFeibi = useCallback(() => {
    setShoutSeq((seq) => seq + 1);
    if (mutedRef.current) return;
    didSpeakRef.current = true;
    phoebeVoice.playIntro({
      force: true,
      onSpeakingChange: handleVoiceSpeakingChange,
    });
  }, [handleVoiceSpeakingChange]);

  useEffect(() => {
    phoebeVoice.preloadIntro();
    return () => {
      clearLongPress();
      clearLongPressFiredResetTimer();
      releaseSweeperAudioSession();
      if (didSpeakRef.current) {
        phoebeVoice.stop();
        didSpeakRef.current = false;
        setDucking(false, 'phoebe');
      }
    };
  }, [clearLongPress, clearLongPressFiredResetTimer, setDucking]);

  // 在 touchend 同步预热音频（passive 不阻断棋盘横向滚动），确保安卓/鸿蒙/iOS 均能稳定解锁
  useEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;

    let touchStart: { x: number; y: number } | null = null;
    let touchMoved = false;

    const resetTouch = () => {
      touchStart = null;
      touchMoved = false;
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        touchStart = null;
        touchMoved = true;
        return;
      }
      const touch = e.touches[0];
      touchStart = { x: touch.clientX, y: touch.clientY };
      touchMoved = false;
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (!touchStart || touchMoved) return;
      if (e.touches.length !== 1) {
        touchMoved = true;
        return;
      }
      const touch = e.touches[0];
      if (Math.hypot(touch.clientX - touchStart.x, touch.clientY - touchStart.y) > MOVE_CANCEL_PX) {
        touchMoved = true;
      }
    };

    const handleTouchEnd = (e: TouchEvent) => {
      const hadSingleTouch = touchStart !== null;
      const wasMoved = touchMoved;
      if (e.touches.length === 0) {
        resetTouch();
      }
      const status = boardRef.current.status;
      if (!hadSingleTouch || wasMoved || mutedRef.current || status === 'won' || status === 'lost') return;
      warmUpSweeperAudio();
    };

    grid.addEventListener('touchstart', handleTouchStart, { passive: true });
    grid.addEventListener('touchmove', handleTouchMove, { passive: true });
    grid.addEventListener('touchcancel', resetTouch, { passive: true });
    grid.addEventListener('touchend', handleTouchEnd, { passive: true });
    return () => {
      grid.removeEventListener('touchstart', handleTouchStart);
      grid.removeEventListener('touchmove', handleTouchMove);
      grid.removeEventListener('touchcancel', resetTouch);
      grid.removeEventListener('touchend', handleTouchEnd);
    };
  }, []);

  useEffect(() => {
    if (board.status !== 'playing') return;
    if (startedAtRef.current === null) {
      startedAtRef.current = Date.now();
    }
    const syncElapsed = () => {
      const next = computeElapsedSeconds(startedAtRef.current, 0);
      elapsedRef.current = next;
      setElapsedSeconds((prev) => (prev === next ? prev : next));
    };
    // 基于时间戳差值同步耗时，防止锁屏或后台标签页 setInterval 节流少算
    const timer = window.setInterval(syncElapsed, 250);
    const handleVisibilityChange = () => {
      if (!document.hidden) syncElapsed();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [board.status]);

  useEffect(() => {
    if (!isPressingCell) return;
    const release = () => setIsPressingCell(false);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    return () => {
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
    };
  }, [isPressingCell]);

  const applyActionResult = useCallback(
    (result: SweeperActionResult, fromUserGesture = true) => {
      if (!result.changed) return;
      const prevBoard = boardRef.current;
      if (prevBoard.status === 'idle' && result.board.status === 'playing') {
        startedAtRef.current = Date.now();
        elapsedRef.current = 0;
        setElapsedSeconds(0);
      }
      setBoard(result.board);

      if (result.hitMine) {
        recordRound({ game: 'sweeper', difficulty: result.board.difficulty.id, won: false, seconds: computeElapsedSeconds(startedAtRef.current) });
        if (startedAtRef.current !== null) {
          const finalTime = computeElapsedSeconds(startedAtRef.current, 0);
          startedAtRef.current = null;
          elapsedRef.current = finalTime;
          setElapsedSeconds(finalTime);
        }
        setIsShaking(true);
        triggerHaptic(48);
        playSweeperHitSound(mutedRef.current);
        shoutWaFeibi();
        return;
      }

      if (result.won) {
        const finalTime = computeElapsedSeconds(startedAtRef.current, 1);
        startedAtRef.current = null;
        elapsedRef.current = finalTime;
        setElapsedSeconds(finalTime);
        const diffId = result.board.difficulty.id;
        const prevBest = loadSweeperBestTimes()[diffId];
        saveSweeperBestTime(diffId, finalTime);
        recordRound({ game: 'sweeper', difficulty: diffId, won: true, seconds: finalTime });
        if (prevBest === undefined || finalTime < prevBest) {
          setIsNewRecord(true);
        }
        submitTimeIfNamedRef.current(diffId, finalTime);
        triggerHaptic(32);
        playSweeperWinSound(mutedRef.current);
        return;
      }

      if (result.toggledFlag) {
        const placed = result.board.flaggedCount > prevBoard.flaggedCount;
        triggerHaptic(12);
        playSweeperFlagSound(placed, mutedRef.current, fromUserGesture);
        return;
      }

      if (result.revealedCount > 0) {
        playSweeperRevealSound(result.revealedCount, mutedRef.current);
      }
    },
    [shoutWaFeibi],
  );

  const startNewGame = useCallback(
    (nextDifficultyId: SweeperDifficultyId = difficultyId) => {
      clearLongPress();
      clearLongPressFiredResetTimer();
      resetRoundState();
      if (!mutedRef.current) {
        warmUpSweeperAudio();
      }
      longPressFiredIndexRef.current = null;
      lastFlagToggleRef.current = null;
      startedAtRef.current = null;
      elapsedRef.current = 0;
      const diff = getSweeperDifficulty(nextDifficultyId);
      setDifficultyId(diff.id);
      setBoard(createSweeperBoard(diff));
      setElapsedSeconds(0);
      setIsNewRecord(false);
      setIsShaking(false);
      setShoutSeq(0);
      setIsPressingCell(false);
    },
    [clearLongPress, clearLongPressFiredResetTimer, difficultyId, resetRoundState],
  );

  const toggleMute = useCallback(() => {
    const next = !mutedRef.current;
    mutedRef.current = next;
    saveSweeperMuted(next);
    setMuted(next);
    if (next) {
      releaseSweeperAudioSession();
      if (didSpeakRef.current) {
        phoebeVoice.stop();
        didSpeakRef.current = false;
        setDucking(false, 'phoebe');
      }
    } else {
      warmUpSweeperAudio();
      phoebeVoice.preloadIntro();
    }
  }, [setDucking]);

  const toggleFlagDebounced = useCallback(
    (index: number, fromUserGesture = true, useDebounce = false) => {
      const now = Date.now();
      const last = lastFlagToggleRef.current;
      if (useDebounce && last && last.index === index && now - last.at < FLAG_DEBOUNCE_MS) {
        return;
      }
      if (useDebounce) {
        lastFlagToggleRef.current = { index, at: now };
      }
      applyActionResult(toggleSweeperFlag(boardRef.current, index), fromUserGesture);
    },
    [applyActionResult],
  );

  const handleCellFlag = useCallback(
    (index: number, useDebounce = false) => {
      toggleFlagDebounced(index, true, useDebounce);
    },
    [toggleFlagDebounced],
  );

  const handleCellClick = useCallback(
    (cell: SweeperCell) => {
      if (longPressFiredIndexRef.current === cell.index) {
        clearLongPressFiredResetTimer();
        longPressFiredIndexRef.current = null;
        return;
      }

      const current = boardRef.current;
      if (current.status === 'lost') {
        if (cell.isMine && cell.revealed) {
          shoutWaFeibi();
        }
        return;
      }
      if (current.status === 'won') return;

      if (cell.revealed) {
        if (cell.adjacent > 0) {
          applyActionResult(chordSweeperCell(current, cell.index));
        }
        return;
      }

      if (inputMode === 'flag') {
        const last = lastFlagToggleRef.current;
        if (
          lastPointerTypeRef.current !== 'mouse' &&
          last &&
          last.index === cell.index &&
          Date.now() - last.at < FLAG_DEBOUNCE_MS
        ) {
          return;
        }
        toggleFlagDebounced(cell.index, true, false);
        return;
      }

      applyActionResult(revealSweeperCell(current, cell.index));
    },
    [applyActionResult, clearLongPressFiredResetTimer, inputMode, shoutWaFeibi, toggleFlagDebounced],
  );

  const handleCellPointerDown = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>, cell: SweeperCell) => {
      lastPointerTypeRef.current = e.pointerType;
      if (boardRef.current.status === 'won' || boardRef.current.status === 'lost') return;

      if (e.pointerType === 'mouse' && e.button === 0 && !cell.revealed && !cell.flagged) {
        setIsPressingCell(true);
      }

      if (e.pointerType !== 'mouse' && !cell.revealed) {
        clearLongPress();
        clearLongPressFiredResetTimer();
        longPressFiredIndexRef.current = null;
        longPressStartRef.current = { x: e.clientX, y: e.clientY, index: cell.index };
        longPressTimerRef.current = window.setTimeout(() => {
          longPressTimerRef.current = null;
          longPressStartRef.current = null;
          longPressFiredIndexRef.current = cell.index;
          toggleFlagDebounced(cell.index, false, true);
        }, LONG_PRESS_MS);
      }
    },
    [clearLongPress, clearLongPressFiredResetTimer, toggleFlagDebounced],
  );

  const handleCellPointerMove = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      const start = longPressStartRef.current;
      if (!start) return;
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > MOVE_CANCEL_PX) {
        clearLongPress();
      }
    },
    [clearLongPress],
  );

  const handleGridKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const current = boardRef.current;
      if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        startNewGame(current.difficulty.id);
        return;
      }

      const target = e.target as HTMLElement | null;
      const idxRaw = target?.dataset?.cellIndex;
      if (idxRaw === undefined) return;
      const index = Number.parseInt(idxRaw, 10);
      if (!Number.isFinite(index)) return;

      if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        handleCellFlag(index);
        return;
      }

      const { rows, cols } = current.difficulty;
      const row = Math.floor(index / cols);
      const col = index % cols;
      let nextIndex = -1;

      if (e.key === 'ArrowUp' && row > 0) nextIndex = (row - 1) * cols + col;
      else if (e.key === 'ArrowDown' && row < rows - 1) nextIndex = (row + 1) * cols + col;
      else if (e.key === 'ArrowLeft' && col > 0) nextIndex = row * cols + (col - 1);
      else if (e.key === 'ArrowRight' && col < cols - 1) nextIndex = row * cols + (col + 1);

      if (nextIndex >= 0) {
        e.preventDefault();
        cellButtonsRef.current[nextIndex]?.focus();
      }
    },
    [handleCellFlag, startNewGame],
  );

  const remainingMines = board.difficulty.mines - board.flaggedCount;
  const { cols } = board.difficulty;
  const lb = t.phoebeSweeper.leaderboard;
  const topEntry = leaderboardEntries[0] ?? null;
  const winNameErrorText = getPlayerNameErrorText(nameError, t.mergeTarokiki.leaderboard);

  const isWideBoard = difficultyId === 'hard';
  const panelWidthClass =
    difficultyId === 'easy'
      ? 'max-w-[468px]'
      : difficultyId === 'medium'
        ? 'max-w-[480px]'
        : 'max-w-[650px]';

  const gridSizeClass =
    difficultyId === 'easy'
      ? 'w-full gap-1.5 sm:gap-2'
      : difficultyId === 'medium'
        ? 'min-w-[336px] w-full gap-1'
        : 'min-w-[480px] w-full gap-1';

  const statusText =
    board.status === 'lost'
      ? t.phoebeSweeper.statusLost
      : board.status === 'won'
        ? isNewRecord
          ? t.phoebeSweeper.statusWonRecord
          : t.phoebeSweeper.statusWon
        : board.status === 'playing'
          ? t.phoebeSweeper.statusPlaying
          : t.phoebeSweeper.statusIdle;

  return (
    <div className="relative z-10 flex flex-1 flex-col pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] md:pt-4 md:pb-8">
      {/* 顶部返回与标题栏（移动端左靠紧致单行；sm+ 三列等分实现「左返回 / 中标题 / 右控制」严格对称） */}
      <div className="page-rise flex select-none items-center justify-between gap-2 sm:grid sm:grid-cols-[1fr_auto_1fr] sm:gap-3">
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
              {t.phoebeSweeper.title}
            </h1>
            <StarSparkle size={13} className="shrink-0 text-[var(--color-rose)]" />
          </div>
        </div>

        <div className="hidden items-center gap-2 sm:flex sm:justify-self-center">
          <StarSparkle size={13} className="shrink-0 text-[var(--color-rose)]" />
          <h1 className="font-display whitespace-nowrap text-2xl font-medium text-[var(--color-ink)] md:text-[26px]">
            {t.phoebeSweeper.title}
          </h1>
          <StarSparkle size={13} className="shrink-0 text-[var(--color-rose)]" />
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2 sm:justify-self-end">
          <button
            type="button"
            onClick={toggleMute}
            aria-label={muted ? t.phoebeSweeper.unmute : t.phoebeSweeper.mute}
            title={muted ? t.phoebeSweeper.unmute : t.phoebeSweeper.mute}
            className="glass-card inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-[var(--color-ink-soft)] transition-all hover:text-[var(--color-rose-deep)]"
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => startNewGame()}
            aria-label={t.phoebeSweeper.restart}
            title={t.phoebeSweeper.restart}
            className="glass-card inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-medium text-[var(--color-ink-soft)] transition-all hover:text-[var(--color-rose-deep)] sm:px-3.5"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t.phoebeSweeper.restart}</span>
          </button>
          {!leaderboardHidden && (
            <button
              type="button"
              onClick={handleOpenLeaderboard}
              aria-label={lb.title}
              title={lb.title}
              className="glass-card inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-medium text-[var(--color-rose-deep)] transition-all hover:bg-white/90 sm:px-3.5 xl:hidden"
            >
              <Trophy className="h-3.5 w-3.5 text-[#d49a42]" />
              <span className="hidden sm:inline">{lb.button}</span>
            </button>
          )}
        </div>
      </div>

      {/* 难度切换 */}
      <div className="page-rise mx-auto mt-2.5 flex items-center justify-center sm:mt-3.5">
        <div
          role="group"
          aria-label={t.phoebeSweeper.difficultyAriaLabel}
          className="glass-card relative inline-grid grid-cols-3 items-center rounded-full p-1 select-none"
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1 bottom-1 left-1 w-[calc((100%-8px)/3)] rounded-full bg-gradient-to-r from-[var(--color-rose)] to-[var(--color-violet)] shadow-sm transition-transform duration-300 ease-[cubic-bezier(0.22,1.18,0.36,1)] motion-reduce:transition-none"
            style={{
              transform: `translate3d(${Math.max(
                0,
                SWEEPER_DIFFICULTIES.findIndex((d) => d.id === difficultyId),
              ) * 100}%, 0, 0)`,
            }}
          />
          {SWEEPER_DIFFICULTIES.map((diff) => {
            const active = diff.id === difficultyId;
            return (
              <button
                key={diff.id}
                type="button"
                aria-pressed={active}
                onClick={() => startNewGame(diff.id)}
                className={`relative z-10 min-w-[90px] cursor-pointer whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors duration-200 ${
                  active
                    ? 'text-white'
                    : 'text-[var(--color-ink-soft)] hover:text-[var(--color-ink)]'
                }`}
              >
                {t.phoebeSweeper.difficulties[diff.id]}
              </button>
            );
          })}
        </div>
      </div>

      {/* 主体：与合成芋圆子一致——游戏严格居中，宽屏排行榜贴最右侧且与左侧顶底齐平（16×16 超宽时自动并排防重叠） */}
      <div
        className={`relative mt-3 flex w-full flex-col items-center sm:mt-4 ${
          isWideBoard
            ? 'gap-5 xl:flex-row xl:items-stretch xl:justify-center xl:gap-5'
            : 'xl:block'
        }`}
      >
        <section
          aria-label={t.phoebeSweeper.boardAriaLabel}
          className={`page-rise flex w-full ${panelWidthClass} min-w-0 flex-col items-center ${
            isWideBoard ? '' : 'mx-auto'
          }`}
        >
          {/* 常驻榜首横条（与棋盘卡片等宽对齐；窄屏点击弹窗，宽屏点击就地刷新） */}
          {!leaderboardHidden && (
            <button
              type="button"
              onClick={handleTopCardClick}
              aria-label={lb.title}
              className="group mb-2.5 flex w-full shrink-0 cursor-pointer items-center justify-between gap-2.5 rounded-full border border-[#e6be73]/45 bg-[linear-gradient(90deg,rgba(255,248,232,0.92)_0%,rgba(255,252,246,0.88)_100%)] px-3.5 py-1.5 text-left shadow-[0_6px_18px_-12px_rgba(181,116,26,0.35)] backdrop-blur-sm transition-colors hover:border-[#d49a42]/70"
            >
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#fff1cc]/95 px-2 py-0.5 text-[11px] font-semibold tracking-wide text-[#b5741a]">
                <Crown className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>{lb.topLabel(board.difficulty.rows, board.difficulty.cols)}</span>
              </span>

              <bdi className="min-w-0 flex-1 truncate text-xs font-medium text-[var(--color-ink)]">
                {topEntry ? (
                  topEntry.displayName
                ) : (
                  <span className="text-[var(--color-ink-soft)]">
                    {leaderboardStatus === 'loading' || leaderboardStatus === 'idle'
                      ? lb.loading
                      : leaderboardStatus === 'unavailable'
                        ? lb.topUnavailable
                        : lb.topEmpty}
                  </span>
                )}
              </bdi>

              <span className="inline-flex shrink-0 items-center gap-1">
                {topEntry && (
                  <span className="font-countdown-num text-sm font-semibold leading-none tabular-nums text-[#b5741a]">
                    {t.phoebeSweeper.secondsShort(topEntry.elapsedSeconds)}
                  </span>
                )}
                <ChevronRight
                  className="h-3.5 w-3.5 text-[#b5741a]/60 transition-transform group-hover:translate-x-0.5 xl:hidden"
                  aria-hidden="true"
                />
              </span>
            </button>
          )}

          <div
            className={`glass-card relative flex w-full flex-1 flex-col rounded-[1.75rem] p-3.5 sm:p-5 ${
              isShaking ? 'sweeper-board-shake' : ''
            }`}
            onAnimationEnd={(e) => {
              if (e.target === e.currentTarget) {
                setIsShaking(false);
              }
            }}
          >
            {/* 顶栏状态仪表盘：剩余菲比 / 菲比复位头像 / 用时 */}
            <div className="relative flex items-center justify-between gap-2 pb-3.5 sm:pb-4">
              <div
                className="flex min-w-[78px] items-center gap-1.5 rounded-full border border-[var(--color-line)] bg-white/80 px-3 py-1.5 sm:min-w-[92px] sm:gap-2 sm:px-3.5"
                aria-label={t.phoebeSweeper.minesLeftAria(remainingMines)}
              >
                <img
                  src={phoebeSrc}
                  alt=""
                  draggable={false}
                  className="h-5 w-5 shrink-0 object-contain sm:h-6 sm:w-6"
                />
                <span className="font-countdown-num text-base font-semibold tabular-nums text-[var(--color-ink)] sm:text-lg">
                  {formatCounter(remainingMines)}
                </span>
              </div>

              <div className="relative flex flex-col items-center">
                {board.status === 'lost' && shoutSeq > 0 && (
                  <button
                    key={`shout-${shoutSeq}`}
                    type="button"
                    onClick={shoutWaFeibi}
                    className="sweeper-bubble-pop absolute -top-9 left-1/2 z-20 cursor-pointer whitespace-nowrap rounded-full border border-[var(--color-rose)]/70 bg-[#fff8fa] px-3 py-1 text-xs font-semibold text-[var(--color-rose-deep)] shadow-[0_8px_20px_-8px_rgba(201,77,112,0.45)]"
                  >
                    {t.phoebeSweeper.shoutBubble}
                    <span
                      aria-hidden="true"
                      className="absolute -bottom-1.5 left-1/2 h-2.5 w-2.5 -translate-x-1/2 rotate-45 border-r border-b border-[var(--color-rose)]/70 bg-[#fff8fa]"
                    />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => startNewGame()}
                  aria-label={t.phoebeSweeper.resetAvatarAria}
                  title={t.phoebeSweeper.restart}
                  className={`group relative flex h-12 w-12 cursor-pointer items-center justify-center rounded-full border transition-all duration-200 sm:h-13 sm:w-13 ${
                    board.status === 'lost'
                      ? 'border-[var(--color-rose)] bg-[#ffe4ec] shadow-[0_10px_24px_-12px_rgba(201,77,112,0.65)]'
                      : board.status === 'won'
                        ? 'border-[#e6be73] bg-[#fff7e2] shadow-[0_10px_24px_-12px_rgba(218,165,64,0.55)]'
                        : 'border-[var(--color-line)] bg-white/90 hover:border-[var(--color-rose)]/70 hover:bg-white'
                  }`}
                >
                  {board.status === 'won' && (
                    <StarSparkle
                      size={12}
                      className="pointer-events-none absolute -top-1 -right-1 text-[#d49628]"
                    />
                  )}
                  <img
                    src={phoebeSrc}
                    alt=""
                    draggable={false}
                    className={`h-9 w-9 object-contain transition-transform duration-150 sm:h-10 sm:w-10 ${
                      board.status === 'lost'
                        ? 'scale-105 rotate-[-8deg]'
                        : isPressingCell
                          ? 'scale-90'
                          : 'group-hover:scale-105'
                    }`}
                  />
                </button>
              </div>

              <div
                className="flex min-w-[78px] items-center justify-end gap-1 rounded-full border border-[var(--color-line)] bg-white/80 px-3 py-1.5 sm:min-w-[92px] sm:px-3.5"
                aria-label={t.phoebeSweeper.timerAria(elapsedSeconds)}
              >
                <span className="font-countdown-num text-base font-semibold tabular-nums text-[var(--color-ink)] sm:text-lg">
                  {formatCounter(elapsedSeconds)}
                </span>
                <span className="text-[11px] font-medium text-[var(--color-ink-soft)]">s</span>
              </div>
            </div>

            {/* 棋盘凹槽容器 */}
            <div className="sweeper-board-well overflow-x-auto rounded-2xl p-2 sm:p-2.5">
              <div
                ref={gridRef}
                role="grid"
                aria-label={t.phoebeSweeper.boardAriaLabel}
                onKeyDown={handleGridKeyDown}
                className={`grid select-none [-webkit-touch-callout:none] [-webkit-user-select:none] ${gridSizeClass}`}
                style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
              >
                {board.cells.map((cell) => {
                  const isEnded = board.status === 'won' || board.status === 'lost';
                  const numColor = cell.adjacent > 0 ? NUMBER_COLORS[cell.adjacent] : undefined;

                  let cellClass = 'sweeper-tile-hidden cursor-pointer';
                  if (cell.triggered) {
                    cellClass = 'sweeper-tile-triggered cursor-pointer';
                  } else if (cell.revealed && cell.isMine) {
                    cellClass = 'sweeper-tile-mine cursor-pointer';
                  } else if (cell.revealed || cell.wrongFlag) {
                    cellClass = 'sweeper-tile-revealed';
                  }

                  let ariaLabel = t.phoebeSweeper.cellHiddenAria(cell.row + 1, cell.col + 1);
                  if (cell.wrongFlag) {
                    ariaLabel = t.phoebeSweeper.cellWrongFlagAria(cell.row + 1, cell.col + 1);
                  } else if (cell.flagged) {
                    ariaLabel = t.phoebeSweeper.cellFlaggedAria(cell.row + 1, cell.col + 1);
                  } else if (cell.revealed && cell.isMine) {
                    ariaLabel = t.phoebeSweeper.cellPhoebeAria(cell.row + 1, cell.col + 1);
                  } else if (cell.revealed) {
                    ariaLabel = t.phoebeSweeper.cellRevealedAria(
                      cell.row + 1,
                      cell.col + 1,
                      cell.adjacent,
                    );
                  }

                  return (
                    <button
                      key={cell.index}
                      ref={(el) => {
                        cellButtonsRef.current[cell.index] = el;
                      }}
                      type="button"
                      role="gridcell"
                      data-cell-index={cell.index}
                      aria-label={ariaLabel}
                      onClick={() => handleCellClick(cell)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        if (longPressFiredIndexRef.current === cell.index) return;
                        const pointerType =
                          'pointerType' in e.nativeEvent &&
                          typeof e.nativeEvent.pointerType === 'string' &&
                          e.nativeEvent.pointerType
                            ? e.nativeEvent.pointerType
                            : lastPointerTypeRef.current;
                        handleCellFlag(cell.index, pointerType !== 'mouse');
                      }}
                      onPointerDown={(e) => handleCellPointerDown(e, cell)}
                      onPointerMove={handleCellPointerMove}
                      onPointerUp={handleCellPointerEnd}
                      onPointerCancel={handleCellPointerEnd}
                      onPointerLeave={clearLongPress}
                      className={`relative flex aspect-square items-center justify-center rounded-[0.55rem] p-0 leading-none transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--color-rose-deep)] sm:rounded-[0.65rem] ${cellClass} ${
                        cell.revealed && !cell.isMine ? 'sweeper-cell-reveal' : ''
                      } ${isEnded && !cell.revealed && !cell.wrongFlag ? 'opacity-90' : ''}`}
                      style={
                        cell.revealed && !cell.isMine && cell.revealOrder > 0
                          ? { animationDelay: `${cell.revealOrder * 20}ms` }
                          : undefined
                      }
                    >
                      {cell.revealed && cell.isMine ? (
                        <img
                          src={phoebeSrc}
                          alt=""
                          draggable={false}
                          className="sweeper-phoebe-pop h-[84%] w-[84%] object-contain"
                          style={
                            cell.revealOrder > 0
                              ? { animationDelay: `${cell.revealOrder * 28}ms` }
                              : undefined
                          }
                        />
                      ) : cell.wrongFlag ? (
                        <span className="relative flex h-full w-full items-center justify-center">
                          <Flag className="h-[48%] w-[48%] text-[var(--color-rose)]/55" />
                          <X className="absolute h-[62%] w-[62%] stroke-[2.5] text-[#c94d70]" />
                        </span>
                      ) : cell.flagged ? (
                        <Flag className="h-[52%] w-[52%] fill-[var(--color-rose)]/35 text-[var(--color-rose-deep)]" />
                      ) : cell.revealed && cell.adjacent > 0 ? (
                        <span
                          className={`font-countdown-num font-bold tabular-nums ${
                            difficultyId === 'hard'
                              ? 'text-[13px] sm:text-[15px]'
                              : difficultyId === 'medium'
                                ? 'text-[14px] sm:text-[17px]'
                                : 'text-[15px] sm:text-[19px]'
                          }`}
                          style={{ color: numColor }}
                        >
                          {cell.adjacent}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 通关上榜栏（不遮挡棋盘，方便欣赏全部插满旗的菲比） */}
            {board.status === 'won' && !leaderboardHidden && (
              <div className="mt-4 rounded-2xl border border-[#e6be73]/55 bg-[#fff8ea]/85 px-4 py-3 text-center">
                {!leaderboardReadOnly &&
                  !playerName &&
                  (submitState.phase === 'idle' ||
                    submitState.phase === 'unavailable') && (
                  <form
                    onSubmit={handleWinSubmitName}
                    className="mx-auto flex max-w-[340px] flex-col items-center gap-2"
                  >
                    <p className="text-xs font-medium text-[#8a5d1c]">{lb.promptTitle}</p>
                    <div className="flex w-full items-center gap-1.5">
                      <input
                        id="sweeper-player-name"
                        name="sweeper-player-name"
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
                          nameError ? 'border-[#d94a6c]' : 'border-[#e6be73]/70'
                        }`}
                      />
                      <button
                        type="submit"
                        className="shrink-0 cursor-pointer rounded-full bg-[linear-gradient(135deg,#e8a4bd_0%,#c97595_100%)] px-3.5 py-1.5 text-xs font-medium text-white shadow-sm"
                      >
                        {lb.promptSubmit}
                      </button>
                    </div>
                    {winNameErrorText && (
                      <p className="text-[11px] text-[#c93f62]">{winNameErrorText}</p>
                    )}
                  </form>
                )}

                {submitState.phase === 'submitting' && (
                  <p className="inline-flex items-center gap-1.5 text-xs text-[var(--color-ink-soft)]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--color-rose-deep)]" />
                    <span>{lb.submitting}</span>
                  </p>
                )}
                {submitState.phase === 'updated' && (
                  <p className="inline-flex items-center gap-1.5 rounded-full bg-[rgba(232,164,189,0.22)] px-3 py-1 text-xs font-medium text-[var(--color-rose-deep)]">
                    <Crown className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{lb.submittedUpdated(submitState.rank)}</span>
                  </p>
                )}
                {submitState.phase === 'kept' && (
                  <p className="text-xs text-[var(--color-ink-soft)]">
                    {lb.submittedKept(submitState.bestSeconds)}
                  </p>
                )}
                {submitState.phase === 'unavailable' && (
                  <p className="mt-1.5 text-xs text-[var(--color-ink-soft)]">{lb.submitUnavailable}</p>
                )}
                {(leaderboardReadOnlyNotice || submitState.phase === 'readonly') && (
                  <p className="mt-1.5 text-xs font-medium text-[#9a6318]">
                    {leaderboardReadOnlyNotice || t.common.leaderboardReadOnlyNotice}
                  </p>
                )}
              </div>
            )}

            {/* 底部状态提示与操作模式切换 */}
            <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--color-line)]/70 pt-3">
              <p className="min-w-0 flex-1 text-left text-xs text-[var(--color-ink-soft)]">
                {statusText}
              </p>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  role="switch"
                  aria-checked={inputMode === 'flag'}
                  aria-label={t.phoebeSweeper.modeAriaLabel}
                  onClick={() => setInputMode((prev) => (prev === 'dig' ? 'flag' : 'dig'))}
                  className="relative inline-grid cursor-pointer grid-cols-2 items-center rounded-full border border-[var(--color-line)] bg-white/70 p-0.5 select-none transition-colors hover:border-[var(--color-rose)]/55"
                >
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none absolute top-0.5 bottom-0.5 left-0.5 w-[calc((100%-4px)/2)] rounded-full shadow-xs transition-[transform,background-color] duration-300 ease-[cubic-bezier(0.22,1.18,0.36,1)] motion-reduce:transition-none ${
                      inputMode === 'flag'
                        ? 'translate-x-full bg-[var(--color-rose-deep)]'
                        : 'translate-x-0 bg-[var(--color-ink)]'
                    }`}
                  />
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none relative z-10 inline-flex items-center justify-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition-colors duration-200 ${
                      inputMode === 'dig'
                        ? 'text-white'
                        : 'text-[var(--color-ink-soft)]'
                    }`}
                  >
                    <Pickaxe className="h-3.5 w-3.5" />
                    <span>{t.phoebeSweeper.modeDig}</span>
                  </span>
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none relative z-10 inline-flex items-center justify-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition-colors duration-200 ${
                      inputMode === 'flag'
                        ? 'text-white'
                        : 'text-[var(--color-ink-soft)]'
                    }`}
                  >
                    <Flag className="h-3.5 w-3.5" />
                    <span>{t.phoebeSweeper.modeFlag}</span>
                  </span>
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* 宽屏桌面端贴右侧常驻排行榜（绝对定位与左侧整列顶底齐平，避免 100 条列表撑高棋盘卡片） */}
        {!leaderboardHidden && (
          <aside
            aria-label={lb.title}
            className={`page-rise hidden w-[304px] shrink-0 [--page-rise-delay:160ms] ${
              isWideBoard
                ? 'xl:relative xl:block'
                : 'xl:absolute xl:top-0 xl:right-0 xl:bottom-0 xl:block'
            }`}
          >
            <SweeperLeaderboardPanel
              difficulty={difficultyId}
              status={leaderboardStatus}
              entries={leaderboardEntries}
              playerName={playerName}
              playerStanding={playerStanding}
              onSavePlayerName={handleSavePlayerName}
              onRefresh={handleManualRefresh}
              readOnlyNotice={leaderboardReadOnlyNotice}
              className="xl:absolute xl:inset-0"
            />
          </aside>
        )}
      </div>

      {!leaderboardHidden && (
        <SweeperLeaderboardModal
          open={leaderboardOpen}
          onClose={handleCloseLeaderboard}
          difficulty={modalDifficulty}
          onSelectDifficulty={handleSelectModalDifficulty}
          status={modalStatus}
          entries={modalEntries}
          playerName={playerName}
          playerStanding={modalStanding}
          onSavePlayerName={handleSavePlayerName}
          onRefresh={handleModalRefresh}
          readOnlyNotice={leaderboardReadOnlyNotice}
        />
      )}
    </div>
  );
};
