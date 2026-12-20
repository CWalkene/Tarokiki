import { useCallback, useEffect, useRef, useState } from 'react';
import type React from 'react';
import type { LeaderboardViewStatus } from '../MergeLeaderboardModal';
import {
  fetchLeaderboard,
  loadPlayerName,
  normalizePlayerKey,
  savePlayerName,
  submitLeaderboardScore,
  validatePlayerName,
  validatePlayerNameRemotely,
  type LeaderboardEntry,
  type PlayerNameInvalidReason,
  type PlayerStanding,
} from '../../utils/mergeLeaderboard';

const REFRESH_COOLDOWN_MS = 1200;

export type ScoreSubmitState =
  | { phase: 'idle' }
  | { phase: 'submitting' }
  | { phase: 'updated'; rank: number | null; playerName: string }
  | { phase: 'kept'; bestScore: number; playerName: string }
  | { phase: 'unavailable' };

interface UseMergeLeaderboardOptions {
  leaderboardHidden: boolean;
  leaderboardReadOnly: boolean;
  getCurrentScore: () => number;
}

export function useMergeLeaderboard({
  leaderboardHidden,
  leaderboardReadOnly,
  getCurrentScore,
}: UseMergeLeaderboardOptions) {
  const playerNameRef = useRef('');
  const playerNameSeqRef = useRef(0);
  const roundSeqRef = useRef(0);
  const lastRefreshAtRef = useRef(0);
  const leaderboardReqSeqRef = useRef(0);
  const leaderboardAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const getCurrentScoreRef = useRef(getCurrentScore);
  getCurrentScoreRef.current = getCurrentScore;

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

  const executeLeaderboardFetch = useCallback((targetName: string, showLoading: boolean) => {
    leaderboardAbortRef.current?.abort();
    const controller = new AbortController();
    leaderboardAbortRef.current = controller;
    const reqSeq = ++leaderboardReqSeqRef.current;

    if (showLoading) {
      setLeaderboardStatus('loading');
    }
    void fetchLeaderboard(targetName, controller.signal).then((result) => {
      if (controller.signal.aborted || reqSeq !== leaderboardReqSeqRef.current) {
        return;
      }
      if (leaderboardAbortRef.current === controller) {
        leaderboardAbortRef.current = null;
      }
      if (result.status === 'ok') {
        setLeaderboardEntries(result.entries);
        setPlayerStanding(result.player);
        setLeaderboardStatus('ready');
      } else {
        setLeaderboardStatus('unavailable');
      }
    });

    return () => {
      controller.abort();
      if (leaderboardAbortRef.current === controller) {
        leaderboardAbortRef.current = null;
      }
      leaderboardReqSeqRef.current += 1;
    };
  }, []);

  const refreshLeaderboard = useCallback(
    (overrideName?: string, force = false) => {
      const now = performance.now();
      if (!force && !overrideName && now - lastRefreshAtRef.current < REFRESH_COOLDOWN_MS) {
        return;
      }
      lastRefreshAtRef.current = now;
      executeLeaderboardFetch(overrideName ?? playerNameRef.current, true);
    },
    [executeLeaderboardFetch],
  );

  const handleManualRefresh = useCallback(() => {
    refreshLeaderboard();
  }, [refreshLeaderboard]);

  const handleCloseLeaderboard = useCallback(() => {
    setLeaderboardOpen(false);
  }, []);

  const submitScoreForRound = useCallback(
    async (rawName: string, score: number, persistName = false) => {
      if (score <= 0 || leaderboardHidden || leaderboardReadOnly) return;
      const check = validatePlayerName(rawName);
      if (!check.ok) {
        setNameError(check.reason);
        return;
      }
      const cleaned = check.name;
      const cleanedKey = normalizePlayerKey(cleaned);
      const seq = roundSeqRef.current;
      const nameSeq = playerNameSeqRef.current;
      setSubmitState({ phase: 'submitting' });

      const outcome = await submitLeaderboardScore(cleaned, score);
      if (!mountedRef.current || roundSeqRef.current !== seq) return;

      const nameChanged =
        playerNameSeqRef.current !== nameSeq ||
        (!persistName && cleanedKey !== normalizePlayerKey(playerNameRef.current));

      if (outcome.status === 'ok') {
        if (nameChanged) {
          setSubmitState(
            outcome.updated
              ? { phase: 'updated', rank: outcome.rank, playerName: cleaned }
              : { phase: 'kept', bestScore: outcome.entry.score, playerName: cleaned },
          );
          return;
        }
        // 中止在途 GET 并递增统一序号，避免晚到的旧榜单覆盖刚提交的成绩与名次
        leaderboardAbortRef.current?.abort();
        leaderboardAbortRef.current = null;
        leaderboardReqSeqRef.current += 1;
        if (persistName) {
          playerNameSeqRef.current += 1;
          const saved = savePlayerName(cleaned);
          playerNameRef.current = saved;
          setPlayerName(saved);
          setNameInput('');
        }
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
        if (nameChanged) {
          setSubmitState({ phase: 'idle' });
          return;
        }
        // 服务端判定昵称不合法时清掉刚写入的无效昵称，重新弹出输入框并提示具体原因
        setNameInput(cleaned);
        playerNameSeqRef.current += 1;
        savePlayerName('');
        playerNameRef.current = '';
        setPlayerName('');
        setNameError(outcome.reason);
        setSubmitState({ phase: 'idle' });
      } else if (outcome.status === 'unavailable' || outcome.status === 'readonly') {
        if (persistName && !nameChanged) {
          playerNameSeqRef.current += 1;
          const saved = savePlayerName(cleaned);
          playerNameRef.current = saved;
          setPlayerName(saved);
          setNameInput('');
        }
        setSubmitState({ phase: 'unavailable' });
      } else {
        setSubmitState({ phase: 'idle' });
      }
    },
    [leaderboardHidden, leaderboardReadOnly],
  );

  const handleSavePlayerName = useCallback(
    async (nextName: string): Promise<PlayerNameInvalidReason | null> => {
      const remoteCheck = await validatePlayerNameRemotely(nextName);
      if (!mountedRef.current) {
        return null;
      }
      if (!remoteCheck.ok) {
        return remoteCheck.reason;
      }
      playerNameSeqRef.current += 1;
      const saved = savePlayerName(remoteCheck.name);
      playerNameRef.current = saved;
      setPlayerName(saved);
      leaderboardAbortRef.current?.abort();
      leaderboardAbortRef.current = null;
      leaderboardReqSeqRef.current += 1;
      setPlayerStanding(null);
      if (saved) {
        refreshLeaderboard(saved, true);
      }
      return null;
    },
    [refreshLeaderboard],
  );

  const handleOpenLeaderboard = useCallback(() => {
    setLeaderboardOpen(true);
    refreshLeaderboard();
  }, [refreshLeaderboard]);

  const handleTopCardClick = useCallback(() => {
    // 宽屏下排行榜已贴右常驻，点击「榜首」改为就地刷新，避免重复弹窗
    if (typeof window !== 'undefined' && window.matchMedia('(min-width: 1280px)').matches) {
      refreshLeaderboard();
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
      void submitScoreForRound(check.name, getCurrentScoreRef.current(), true);
    },
    [nameInput, submitScoreForRound],
  );

  const resetRoundState = useCallback(() => {
    roundSeqRef.current += 1;
    setNameError(null);
    setSubmitState({ phase: 'idle' });
  }, []);

  const submitScoreIfNamed = useCallback((score: number) => {
    if (playerNameRef.current && score > 0) {
      void submitScoreForRoundRef.current(playerNameRef.current, score);
    }
  }, []);

  const submitScoreForRoundRef = useRef(submitScoreForRound);
  submitScoreForRoundRef.current = submitScoreForRound;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      leaderboardAbortRef.current?.abort();
      leaderboardAbortRef.current = null;
      leaderboardReqSeqRef.current += 1;
    };
  }, []);

  // 进入页面时静默拉取一次排行榜，用于在 HUD「榜首」卡片及宽屏侧栏展示全网分数
  useEffect(() => {
    if (leaderboardHidden) return;
    return executeLeaderboardFetch(playerNameRef.current, false);
  }, [executeLeaderboardFetch, leaderboardHidden]);

  return {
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
  };
}
