import { useCallback, useEffect, useRef, useState } from 'react';
import type React from 'react';
import type { LeaderboardViewStatus } from '../MergeLeaderboardModal';
import type { SweeperDifficultyId } from '../../utils/phoebeSweeper';
import {
  fetchSweeperLeaderboard,
  loadPlayerName,
  normalizePlayerKey,
  savePlayerName,
  submitSweeperTime,
  validatePlayerName,
  validateSweeperPlayerNameRemotely,
  type PlayerNameInvalidReason,
  type SweeperLeaderboardEntry,
  type SweeperPlayerStanding,
} from '../../utils/sweeperLeaderboard';

const REFRESH_COOLDOWN_MS = 1200;

export type SweeperSubmitState =
  | { phase: 'idle' }
  | { phase: 'submitting' }
  | { phase: 'updated'; rank: number | null; playerName: string }
  | { phase: 'kept'; bestSeconds: number; playerName: string }
  | { phase: 'unavailable' };

interface UseSweeperLeaderboardOptions {
  difficultyId: SweeperDifficultyId;
  leaderboardHidden: boolean;
  leaderboardReadOnly: boolean;
  getCurrentSeconds: () => number;
}

export function useSweeperLeaderboard({
  difficultyId,
  leaderboardHidden,
  leaderboardReadOnly,
  getCurrentSeconds,
}: UseSweeperLeaderboardOptions) {
  const playerNameRef = useRef('');
  const playerNameSeqRef = useRef(0);
  const roundSeqRef = useRef(0);
  const lastRefreshAtRef = useRef(0);
  const reqSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const getCurrentSecondsRef = useRef(getCurrentSeconds);
  getCurrentSecondsRef.current = getCurrentSeconds;

  const difficultyIdRef = useRef<SweeperDifficultyId>(difficultyId);
  difficultyIdRef.current = difficultyId;

  const [playerName, setPlayerName] = useState<string>(() => {
    const initial = loadPlayerName();
    playerNameRef.current = initial;
    return initial;
  });
  const [nameInput, setNameInput] = useState('');
  const [nameError, setNameError] = useState<PlayerNameInvalidReason | null>(null);
  const [submitState, setSubmitState] = useState<SweeperSubmitState>({ phase: 'idle' });
  const [leaderboardOpen, setLeaderboardOpen] = useState(false);
  const [leaderboardStatus, setLeaderboardStatus] = useState<LeaderboardViewStatus>('idle');
  const [leaderboardEntries, setLeaderboardEntries] = useState<SweeperLeaderboardEntry[]>([]);
  const [playerStanding, setPlayerStanding] = useState<SweeperPlayerStanding | null>(null);

  // 弹窗独立视角难度（仅竖屏/窄屏弹窗可见），避免切看他榜污染顶部「榜首」横条
  const [modalDifficulty, setModalDifficulty] = useState<SweeperDifficultyId>(difficultyId);
  const [modalStatus, setModalStatus] = useState<LeaderboardViewStatus>('idle');
  const [modalEntries, setModalEntries] = useState<SweeperLeaderboardEntry[]>([]);
  const [modalStanding, setModalStanding] = useState<SweeperPlayerStanding | null>(null);
  const modalReqSeqRef = useRef(0);
  const modalAbortRef = useRef<AbortController | null>(null);
  const modalDifficultyRef = useRef<SweeperDifficultyId>(difficultyId);
  modalDifficultyRef.current = modalDifficulty;

  const executeFetch = useCallback(
    (targetDifficulty: SweeperDifficultyId, targetName: string, showLoading: boolean) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const reqSeq = ++reqSeqRef.current;

      if (showLoading) {
        setLeaderboardStatus('loading');
      }
      void fetchSweeperLeaderboard(targetDifficulty, targetName, controller.signal).then(
        (result) => {
          if (controller.signal.aborted || reqSeq !== reqSeqRef.current) return;
          if (abortRef.current === controller) abortRef.current = null;
          if (result.status === 'ok') {
            setLeaderboardEntries(result.entries);
            setPlayerStanding(result.player);
            setLeaderboardStatus('ready');
          } else {
            setLeaderboardStatus('unavailable');
          }
        },
      );

      return () => {
        controller.abort();
        if (abortRef.current === controller) abortRef.current = null;
        reqSeqRef.current += 1;
      };
    },
    [],
  );

  const executeModalFetch = useCallback(
    (targetDifficulty: SweeperDifficultyId, targetName: string, showLoading: boolean) => {
      modalAbortRef.current?.abort();
      const controller = new AbortController();
      modalAbortRef.current = controller;
      const reqSeq = ++modalReqSeqRef.current;

      if (showLoading) {
        setModalStatus('loading');
      }
      void fetchSweeperLeaderboard(targetDifficulty, targetName, controller.signal).then(
        (result) => {
          if (controller.signal.aborted || reqSeq !== modalReqSeqRef.current) return;
          if (modalAbortRef.current === controller) modalAbortRef.current = null;
          if (result.status === 'ok') {
            setModalEntries(result.entries);
            setModalStanding(result.player);
            setModalStatus('ready');
          } else {
            setModalStatus('unavailable');
          }
        },
      );

      return () => {
        controller.abort();
        if (modalAbortRef.current === controller) modalAbortRef.current = null;
        modalReqSeqRef.current += 1;
      };
    },
    [],
  );

  useEffect(() => {
    if (leaderboardHidden) return;
    // 切换难度时立刻清空上一难度的榜单与个人名次，避免新请求返回前或失败时串台
    setLeaderboardEntries([]);
    setPlayerStanding(null);
    return executeFetch(difficultyId, playerNameRef.current, true);
  }, [difficultyId, executeFetch, leaderboardHidden]);

  useEffect(() => {
    if (!leaderboardOpen || leaderboardHidden || modalDifficulty === difficultyId) return;
    setModalEntries([]);
    setModalStanding(null);
    return executeModalFetch(modalDifficulty, playerNameRef.current, true);
  }, [difficultyId, executeModalFetch, leaderboardHidden, leaderboardOpen, modalDifficulty]);

  const refreshLeaderboard = useCallback(
    (overrideDifficulty?: SweeperDifficultyId, overrideName?: string, force = false) => {
      const now = performance.now();
      if (
        !force &&
        !overrideDifficulty &&
        !overrideName &&
        now - lastRefreshAtRef.current < REFRESH_COOLDOWN_MS
      ) {
        return;
      }
      lastRefreshAtRef.current = now;
      executeFetch(
        overrideDifficulty ?? difficultyIdRef.current,
        overrideName ?? playerNameRef.current,
        true,
      );
    },
    [executeFetch],
  );

  const handleManualRefresh = useCallback(() => {
    refreshLeaderboard();
  }, [refreshLeaderboard]);

  const handleModalRefresh = useCallback(() => {
    if (modalDifficultyRef.current === difficultyIdRef.current) {
      refreshLeaderboard();
      return;
    }
    executeModalFetch(modalDifficultyRef.current, playerNameRef.current, true);
  }, [executeModalFetch, refreshLeaderboard]);

  const handleSelectModalDifficulty = useCallback((next: SweeperDifficultyId) => {
    setModalDifficulty(next);
  }, []);

  const handleCloseLeaderboard = useCallback(() => {
    setLeaderboardOpen(false);
    modalAbortRef.current?.abort();
    modalAbortRef.current = null;
    modalReqSeqRef.current += 1;
  }, []);

  const handleOpenLeaderboard = useCallback(() => {
    setModalDifficulty(difficultyIdRef.current);
    setLeaderboardOpen(true);
    refreshLeaderboard();
  }, [refreshLeaderboard]);

  const handleTopCardClick = useCallback(() => {
    if (typeof window !== 'undefined' && window.matchMedia('(min-width: 1280px)').matches) {
      refreshLeaderboard();
      return;
    }
    handleOpenLeaderboard();
  }, [handleOpenLeaderboard, refreshLeaderboard]);

  const submitTimeForRound = useCallback(
    async (
      targetDifficulty: SweeperDifficultyId,
      rawName: string,
      elapsedSeconds: number,
      persistName = false,
    ) => {
      if (leaderboardHidden || leaderboardReadOnly) return;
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

      const outcome = await submitSweeperTime(targetDifficulty, cleaned, elapsedSeconds);
      if (!mountedRef.current || roundSeqRef.current !== seq) return;

      const nameChanged =
        playerNameSeqRef.current !== nameSeq ||
        (!persistName && cleanedKey !== normalizePlayerKey(playerNameRef.current));

      if (outcome.status === 'ok') {
        if (nameChanged) {
          setSubmitState(
            outcome.updated
              ? { phase: 'updated', rank: outcome.rank, playerName: cleaned }
              : {
                  phase: 'kept',
                  bestSeconds: outcome.entry.elapsedSeconds,
                  playerName: cleaned,
                },
          );
          return;
        }
        if (persistName) {
          playerNameSeqRef.current += 1;
          const saved = savePlayerName(cleaned);
          playerNameRef.current = saved;
          setPlayerName(saved);
          setNameInput('');
        }
        if (difficultyIdRef.current === targetDifficulty) {
          abortRef.current?.abort();
          abortRef.current = null;
          reqSeqRef.current += 1;
          if (outcome.entries.length > 0) {
            setLeaderboardEntries(outcome.entries);
            setLeaderboardStatus('ready');
          }
          setPlayerStanding({
            displayName: outcome.entry.displayName,
            elapsedSeconds: outcome.entry.elapsedSeconds,
            rank: outcome.rank,
          });
        }
        if (outcome.updated) {
          setSubmitState({ phase: 'updated', rank: outcome.rank, playerName: cleaned });
        } else {
          setSubmitState({
            phase: 'kept',
            bestSeconds: outcome.entry.elapsedSeconds,
            playerName: cleaned,
          });
        }
      } else if (outcome.status === 'invalid-name') {
        if (nameChanged) {
          setSubmitState({ phase: 'idle' });
          return;
        }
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
      const remoteCheck = await validateSweeperPlayerNameRemotely(nextName);
      if (!mountedRef.current) return null;
      if (!remoteCheck.ok) return remoteCheck.reason;

      playerNameSeqRef.current += 1;
      const saved = savePlayerName(remoteCheck.name);
      playerNameRef.current = saved;
      setPlayerName(saved);
      abortRef.current?.abort();
      abortRef.current = null;
      reqSeqRef.current += 1;
      setPlayerStanding(null);
      setModalStanding(null);
      if (saved) {
        refreshLeaderboard(difficultyIdRef.current, saved, true);
        if (modalDifficultyRef.current !== difficultyIdRef.current) {
          executeModalFetch(modalDifficultyRef.current, saved, true);
        }
      }
      return null;
    },
    [executeModalFetch, refreshLeaderboard],
  );

  const handleWinSubmitName = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const check = validatePlayerName(nameInput);
      if (!check.ok) {
        setNameError(check.reason);
        return;
      }
      setNameError(null);
      void submitTimeForRound(difficultyId, check.name, getCurrentSecondsRef.current(), true);
    },
    [difficultyId, nameInput, submitTimeForRound],
  );

  const resetRoundState = useCallback(() => {
    roundSeqRef.current += 1;
    setNameError(null);
    setSubmitState({ phase: 'idle' });
  }, []);

  const submitTimeIfNamed = useCallback(
    (targetDifficulty: SweeperDifficultyId, elapsedSeconds: number) => {
      if (playerNameRef.current) {
        void submitTimeForRound(targetDifficulty, playerNameRef.current, elapsedSeconds);
      }
    },
    [submitTimeForRound],
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
      abortRef.current = null;
      reqSeqRef.current += 1;
      modalAbortRef.current?.abort();
      modalAbortRef.current = null;
      modalReqSeqRef.current += 1;
    };
  }, []);

  const isModalViewingCurrent = modalDifficulty === difficultyId;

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
    modalDifficulty,
    modalStatus: isModalViewingCurrent ? leaderboardStatus : modalStatus,
    modalEntries: isModalViewingCurrent ? leaderboardEntries : modalEntries,
    modalStanding: isModalViewingCurrent ? playerStanding : modalStanding,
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
  };
}
