import type { PlayMode, Track } from '../../types/music';
import { shuffleWithoutRepeat } from '../../utils/random';

export interface PickNextIndexParams {
  tracks: Track[];
  failedIds: ReadonlySet<string>;
  playMode: PlayMode;
  shuffleBag: string[];
  fromIdx: number;
  direction: 1 | -1;
  manual: boolean;
}

export function pickNextTrackIndex({
  tracks,
  failedIds,
  playMode,
  shuffleBag,
  fromIdx,
  direction,
  manual,
}: PickNextIndexParams): { nextIndex: number; nextShuffleBag: string[] } {
  if (tracks.length === 0) return { nextIndex: -1, nextShuffleBag: shuffleBag };
  if (tracks.length === 1) return { nextIndex: 0, nextShuffleBag: shuffleBag };

  if (!manual && playMode === 'repeat-one' && fromIdx >= 0) {
    return { nextIndex: fromIdx, nextShuffleBag: shuffleBag };
  }

  const healthyIndices = tracks
    .map((t, idx) => ({ idx, failed: failedIds.has(t.id) }))
    .filter((item) => !item.failed)
    .map((item) => item.idx);

  const pool = healthyIndices.length > 0 ? healthyIndices : tracks.map((_, idx) => idx);

  if (playMode === 'shuffle') {
    const fromTrackId = fromIdx >= 0 && fromIdx < tracks.length ? tracks[fromIdx].id : undefined;
    const poolIds = pool.map((idx) => tracks[idx].id);
    const poolIdSet = new Set(poolIds);

    let bag = shuffleBag.filter((id) => poolIdSet.has(id) && id !== fromTrackId);
    if (bag.length === 0) {
      bag = shuffleWithoutRepeat(poolIds, fromTrackId);
    }

    const nextId = bag.shift();
    if (nextId) {
      const nextIdx = tracks.findIndex((t) => t.id === nextId);
      if (nextIdx >= 0) return { nextIndex: nextIdx, nextShuffleBag: bag };
    }
    const candidates = pool.filter((idx) => idx !== fromIdx);
    const fallbackIdx =
      candidates.length === 0 ? pool[0] : candidates[Math.floor(Math.random() * candidates.length)];
    return { nextIndex: fallbackIdx, nextShuffleBag: bag };
  }

  const start = fromIdx < 0 ? 0 : fromIdx;
  for (let step = 1; step <= tracks.length; step++) {
    const candidate = (start + direction * step + tracks.length) % tracks.length;
    if (pool.includes(candidate)) {
      return { nextIndex: candidate, nextShuffleBag: shuffleBag };
    }
  }
  return {
    nextIndex: (start + direction + tracks.length) % tracks.length,
    nextShuffleBag: shuffleBag,
  };
}
