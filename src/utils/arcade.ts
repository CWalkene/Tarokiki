import type { SweeperDifficultyId } from './phoebeSweeper';

type Result =
  | { game: 'merge' | 'pinball'; score: number }
  | { game: 'sweeper'; difficulty: SweeperDifficultyId; seconds: number; won: boolean };
type Round = Result & { at: number };
const key = 'tarokiki-arcade-rounds-v1';
export const historyLimit = 30;

function valid(round: Round): boolean {
  if (!round || !Number.isSafeInteger(round.at) || round.at <= 0 || round.at > 8640000000000000) return false;
  if (round.game === 'sweeper') {
    return ['easy', 'medium', 'hard'].includes(round.difficulty) &&
      typeof round.won === 'boolean' && Number.isInteger(round.seconds) &&
      round.seconds >= 0 && round.seconds <= 999;
  }
  return (round.game === 'merge' || round.game === 'pinball') &&
    Number.isFinite(round.score) && round.score >= 0;
}

export function readRounds(): Round[] {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(data) ? data.filter(valid).slice(0, historyLimit) : [];
  } catch {
    return [];
  }
}

export function recordRound(result: Result): void {
  try {
    const round = { ...result, at: Date.now() };
    if (!valid(round)) return;
    const history = [round, ...readRounds()].slice(0, historyLimit);
    localStorage.setItem(key, JSON.stringify(history));
  } catch {
    // Storage restrictions must never interrupt game over or leaderboard submission.
  }
}
