import { useCallback, useEffect, useRef, useState } from 'react';
import type React from 'react';
import type { LeaderboardViewStatus } from '../MergeLeaderboardModal';
import type { ScoreSubmitState } from '../merge/useMergeLeaderboard';
import {
  fetchPinballLeaderboard,
  loadPinballPlayerName,
  normalizePlayerKey,
  savePinballPlayerName,
  submitPinballScore,
  validatePinballPlayerNameRemotely,
  validatePlayerName,
  type LeaderboardEntry,
  type PlayerNameInvalidReason,
  type PlayerStanding,
} from '../../utils/pinballLeaderboard';

const REFRESH_COOLDOWN_MS = 1200;

interface UsePinballLeaderboardOptions {
  leaderboardHidden: boolean;
  leaderboardReadOnly: boolean;
  getCurrentScore: () => number;
}

export function usePinballLeaderboard({
  leaderboardHidden,
  leaderboardReadOnly,
  getCurrentScore,
}: UsePinballLeaderboardOptions) {
  const playerNameRef = useRef('');
  const playerNameSeqRef = useRef(0);
  const roundSeqRef = useRef(0);
  const lastRefreshAtRef = useRef(0);
  const reqSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const getCurrentScoreRef = useRef(getCurrentScore);
  getCurrentScoreRef.current = getCurrentScore;

  const [playerName, setPlayerName] = useState<string>(() => {
    const initial = loadPinballPlayerName();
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

  const executeFetch = useCallback((targetName: string, showLoading: boolean) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const reqSeq = ++reqSeqRef.current;

    if (showLoading) setLeaderboardStatus('loading');

    void fetchPinballLeaderboard(targetName, controller.signal).then((result) => {
      if (controller.signal.aborted || reqSeq !== reqSeqRef.current) return;
      if (abortRef.current === controller) abortRef.current = null;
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
      if (abortRef.current === controller) abortRef.current = null;
      reqSeqRef.current += 1;
    };
  }, []);

  const refreshLeaderboard = useCallback(
    (overrideName?: string, force = false) => {
      const now = performance.now();
      if (!force && !overrideName && now - lastRefreshAtRef.current < REFRESH_COOLDOWN_MS) {
        return;
      }
      lastRefreshAtRef.current = now;
      executeFetch(overrideName ?? playerNameRef.current, true);
    },
    [executeFetch],
  );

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

      const outcome = await submitPinballScore(cleaned, score);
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
        abortRef.current?.abort();
        abortRef.current = null;
        reqSeqRef.current += 1;
        if (persistName) {
          playerNameSeqRef.current += 1;
          const saved = savePinballPlayerName(cleaned);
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
        setSubmitState(
          outcome.updated
            ? { phase: 'updated', rank: outcome.rank, playerName: cleaned }
            : { phase: 'kept', bestScore: outcome.entry.score, playerName: cleaned },
        );
      } else if (outcome.status === 'invalid-name') {
        if (nameChanged) {
          setSubmitState({ phase: 'idle' });
          return;
        }
        setNameInput(cleaned);
        playerNameSeqRef.current += 1;
        savePinballPlayerName('');
        playerNameRef.current = '';
        setPlayerName('');
        setNameError(outcome.reason);
        setSubmitState({ phase: 'idle' });
      } else if (outcome.status === 'unavailable' || outcome.status === 'readonly') {
        if (persistName && !nameChanged) {
          playerNameSeqRef.current += 1;
          const saved = savePinballPlayerName(cleaned);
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
      const remoteCheck = await validatePinballPlayerNameRemotely(nextName);
      if (!mountedRef.current) return null;
      if (!remoteCheck.ok) return remoteCheck.reason;

      playerNameSeqRef.current += 1;
      const saved = savePinballPlayerName(remoteCheck.name);
      playerNameRef.current = saved;
      setPlayerName(saved);
      abortRef.current?.abort();
      abortRef.current = null;
      reqSeqRef.current += 1;
      setPlayerStanding(null);
      if (saved) refreshLeaderboard(saved, true);
      return null;
    },
    [refreshLeaderboard],
  );

  const handleOpenLeaderboard = useCallback(() => {
    setLeaderboardOpen(true);
    refreshLeaderboard();
  }, [refreshLeaderboard]);

  const handleCloseLeaderboard = useCallback(() => {
    setLeaderboardOpen(false);
  }, []);

  const handleTopCardClick = useCallback(() => {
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

  const resetForNewRound = useCallback(() => {
    roundSeqRef.current += 1;
    setSubmitState({ phase: 'idle' });
    setNameError(null);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (leaderboardHidden) return;
    return executeFetch(playerNameRef.current, false);
  }, [executeFetch, leaderboardHidden]);

  const onRoundFinished = useCallback(
    (finalScore: number) => {
      if (leaderboardHidden || leaderboardReadOnly || finalScore <= 0) return;
      if (playerNameRef.current) {
        void submitScoreForRound(playerNameRef.current, finalScore);
      }
    },
    [leaderboardHidden, leaderboardReadOnly, submitScoreForRound],
  );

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
    refreshLeaderboard,
    handleSavePlayerName,
    handleOpenLeaderboard,
    handleCloseLeaderboard,
    handleTopCardClick,
    handleGameOverSubmitName,
    resetForNewRound,
    onRoundFinished,
  };
}
