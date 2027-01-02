import {
  MAX_PLAYER_NAME_LENGTH,
  normalizePlayerKey,
  sanitizePlayerName,
  validatePlayerName,
  type PlayerNameInvalidReason,
} from '../../../shared/domain/playerNameGuard';
import { resolveAsset } from '../../lib/assets';
import {
  MAX_EXACT_RANK,
  createDevLeaderboardModeStore,
  formatLeaderboardRank,
  isReadonlyErrorResponse,
  isRecord,
  loadSharedPlayerName,
  parseCommonEntryFields,
  parseEntriesWith,
  parseInvalidNameReason,
  parsePositiveRank,
  readJsonResponse,
  saveSharedPlayerName,
  validateNameRemotely,
  type DevLeaderboardMode,
} from '../../services/leaderboard/shared';
import type { SweeperDifficultyId } from './phoebeSweeper';

const DEV_MODE_STORAGE_KEY = 'tarokiki-merge-lb-mode-dev';
const devModeStore = createDevLeaderboardModeStore(DEV_MODE_STORAGE_KEY);

export const getDevLeaderboardMode = devModeStore.getMode;
export const setDevLeaderboardMode = devModeStore.setMode;
export const loadPlayerName = loadSharedPlayerName;
export const savePlayerName = saveSharedPlayerName;

export {
  MAX_EXACT_RANK,
  MAX_PLAYER_NAME_LENGTH,
  formatLeaderboardRank,
  normalizePlayerKey,
  sanitizePlayerName,
  validatePlayerName,
  type DevLeaderboardMode,
  type PlayerNameInvalidReason,
};

export const SWEEPER_LEADERBOARD_API_PATH = resolveAsset('api/sweeper-leaderboard');

export interface SweeperLeaderboardEntry {
  displayName: string;
  elapsedSeconds: number;
  updatedAt: string;
}

export interface SweeperPlayerStanding {
  displayName: string;
  elapsedSeconds: number;
  rank: number | null;
}

export type SweeperLeaderboardFetchResult =
  | {
      status: 'ok';
      difficulty: SweeperDifficultyId;
      entries: SweeperLeaderboardEntry[];
      player: SweeperPlayerStanding | null;
      source: 'remote' | 'mock';
      hidden?: boolean;
    }
  | { status: 'unavailable' };

export type SubmitSweeperTimeOutcome =
  | {
      status: 'ok';
      difficulty: SweeperDifficultyId;
      updated: boolean;
      entry: SweeperLeaderboardEntry;
      rank: number | null;
      entries: SweeperLeaderboardEntry[];
    }
  | { status: 'invalid-name'; reason: PlayerNameInvalidReason }
  | { status: 'readonly' }
  | { status: 'unavailable' };

const DEV_MOCK_SEEDS: Record<SweeperDifficultyId, readonly SweeperLeaderboardEntry[]> = {
  easy: [
    { displayName: '芋圆扫雷王', elapsedSeconds: 9, updatedAt: '2026-12-20T05:10:00Z' },
    { displayName: '菲八啾比', elapsedSeconds: 13, updatedAt: '2026-12-20T04:30:00Z' },
    { displayName: '夜航听歌机', elapsedSeconds: 17, updatedAt: '2026-12-20T03:55:00Z' },
    { displayName: '草莓糯米团', elapsedSeconds: 21, updatedAt: '2026-12-20T03:18:00Z' },
    { displayName: 'Tarokiki酱', elapsedSeconds: 26, updatedAt: '2026-12-20T02:40:00Z' },
    { displayName: '纸飞机乘客', elapsedSeconds: 31, updatedAt: '2026-12-20T02:05:00Z' },
  ],
  medium: [
    { displayName: '芋圆扫雷王', elapsedSeconds: 34, updatedAt: '2026-12-20T05:22:00Z' },
    { displayName: '蓝调晚风', elapsedSeconds: 42, updatedAt: '2026-12-20T04:41:00Z' },
    { displayName: '星光台下', elapsedSeconds: 49, updatedAt: '2026-12-20T03:12:00Z' },
    { displayName: '奶油小票', elapsedSeconds: 58, updatedAt: '2026-12-20T02:35:00Z' },
  ],
  hard: [
    { displayName: '黑海岸指挥官', elapsedSeconds: 88, updatedAt: '2026-12-20T05:05:00Z' },
    { displayName: '芋圆扫雷王', elapsedSeconds: 103, updatedAt: '2026-12-20T04:15:00Z' },
    { displayName: '凌晨一点半', elapsedSeconds: 129, updatedAt: '2026-12-20T03:02:00Z' },
  ],
};

const DEV_PREVIEW_LIMIT = 100;
const DEV_MOCK_TOTAL = 1060;
const DEV_DEFAULT_SELF_RANK = 1020;

let devMockStore: Record<SweeperDifficultyId, SweeperLeaderboardEntry[]> | null = null;

function buildMockList(
  seed: readonly SweeperLeaderboardEntry[],
  baseSeconds: number,
  stepFactor: number,
): SweeperLeaderboardEntry[] {
  const list: SweeperLeaderboardEntry[] = seed.map((item) => ({ ...item }));
  const baseTime = Date.parse('2026-12-19T20:00:00Z');
  for (let rank = list.length + 1; rank <= DEV_MOCK_TOTAL; rank += 1) {
    const elapsedSeconds = Math.min(
      999,
      baseSeconds + Math.floor((rank - seed.length) * stepFactor),
    );
    list.push({
      displayName: `占位玩家${String(rank).padStart(3, '0')}`,
      elapsedSeconds,
      updatedAt: new Date(baseTime + rank * 60_000).toISOString(),
    });
  }
  return list;
}

function getDevMockList(difficulty: SweeperDifficultyId): SweeperLeaderboardEntry[] {
  if (!devMockStore) {
    devMockStore = {
      easy: buildMockList(DEV_MOCK_SEEDS.easy, 32, 0.55),
      medium: buildMockList(DEV_MOCK_SEEDS.medium, 60, 0.7),
      hard: buildMockList(DEV_MOCK_SEEDS.hard, 132, 0.8),
    };
  }
  return devMockStore[difficulty];
}

function toMockRank(idx: number): number | null {
  if (idx < 0) return null;
  return Math.min(idx + 1, MAX_EXACT_RANK + 1);
}

function sortMockEntries(list: SweeperLeaderboardEntry[]): void {
  list.sort((a, b) => {
    if (a.elapsedSeconds !== b.elapsedSeconds) return a.elapsedSeconds - b.elapsedSeconds;
    return a.updatedAt.localeCompare(b.updatedAt);
  });
}

function getMockSnapshot(difficulty: SweeperDifficultyId, playerName?: string) {
  const list = getDevMockList(difficulty);
  sortMockEntries(list);
  const entries = list.slice(0, DEV_PREVIEW_LIMIT);
  const key = playerName ? normalizePlayerKey(playerName) : '';
  const selfIdx = DEV_DEFAULT_SELF_RANK - 1;
  const selfSlot = list[selfIdx];
  const fallbackRank = toMockRank(selfIdx);
  if (!key) {
    return {
      entries,
      player: {
        displayName: '示例玩家（我）',
        elapsedSeconds: selfSlot?.elapsedSeconds ?? 180,
        rank: fallbackRank,
      },
    };
  }
  const idx = list.findIndex((item) => normalizePlayerKey(item.displayName) === key);
  if (idx >= 0) {
    return {
      entries,
      player: {
        displayName: list[idx].displayName,
        elapsedSeconds: list[idx].elapsedSeconds,
        rank: toMockRank(idx),
      },
    };
  }
  const cleaned = sanitizePlayerName(playerName || '');
  if (cleaned && selfSlot) {
    return {
      entries,
      player: {
        displayName: cleaned,
        elapsedSeconds: selfSlot.elapsedSeconds,
        rank: fallbackRank,
      },
    };
  }
  return { entries, player: null };
}

function parseEntry(raw: unknown): SweeperLeaderboardEntry | null {
  if (!isRecord(raw)) return null;
  const elapsedSeconds =
    typeof raw.elapsedSeconds === 'number' ? raw.elapsedSeconds : raw.elapsed_seconds;
  if (typeof elapsedSeconds !== 'number' || !Number.isFinite(elapsedSeconds)) return null;
  const common = parseCommonEntryFields(raw);
  if (!common) return null;
  return {
    ...common,
    elapsedSeconds: Math.max(0, Math.min(999, Math.floor(elapsedSeconds))),
  };
}

function parseEntries(raw: unknown): SweeperLeaderboardEntry[] {
  return parseEntriesWith(raw, parseEntry);
}

function parsePlayerStanding(raw: unknown): SweeperPlayerStanding | null {
  if (!isRecord(raw)) return null;
  const entry = parseEntry(raw);
  if (!entry) return null;
  return {
    displayName: entry.displayName,
    elapsedSeconds: entry.elapsedSeconds,
    rank: parsePositiveRank(raw.rank),
  };
}

export async function fetchSweeperLeaderboard(
  difficulty: SweeperDifficultyId,
  playerName?: string,
  signal?: AbortSignal,
): Promise<SweeperLeaderboardFetchResult> {
  if (import.meta.env.DEV && getDevLeaderboardMode() === 'mock') {
    const mock = getMockSnapshot(difficulty, playerName);
    return { status: 'ok', difficulty, ...mock, source: 'mock' };
  }

  try {
    const cleaned = playerName ? sanitizePlayerName(playerName) : '';
    const params = new URLSearchParams({ difficulty });
    if (cleaned) params.set('name', cleaned);
    const res = await fetch(`${SWEEPER_LEADERBOARD_API_PATH}?${params.toString()}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal,
    });
    if (res.status === 429) {
      return { status: 'unavailable' };
    }
    const data = await readJsonResponse(res);
    if (!data) {
      if (import.meta.env.DEV && getDevLeaderboardMode() !== 'real') {
        const mock = getMockSnapshot(difficulty, cleaned);
        return { status: 'ok', difficulty, ...mock, source: 'mock' };
      }
      return { status: 'unavailable' };
    }
    if (data.mode === 'hidden') {
      return {
        status: 'ok',
        difficulty,
        entries: [],
        player: null,
        source: 'remote',
        hidden: true,
      };
    }
    return {
      status: 'ok',
      difficulty,
      entries: parseEntries(data.entries),
      player: parsePlayerStanding(data.player),
      source: 'remote',
    };
  } catch {
    if (import.meta.env.DEV && getDevLeaderboardMode() !== 'real') {
      const mock = getMockSnapshot(difficulty, playerName);
      return { status: 'ok', difficulty, ...mock, source: 'mock' };
    }
    return { status: 'unavailable' };
  }
}

export async function validateSweeperPlayerNameRemotely(
  rawName: string,
): Promise<{ ok: true; name: string } | { ok: false; reason: PlayerNameInvalidReason }> {
  const check = validatePlayerName(rawName);
  if (!check.ok) {
    return { ok: false, reason: check.reason };
  }
  if (import.meta.env.DEV && getDevLeaderboardMode() === 'mock') {
    return { ok: true, name: check.name };
  }
  return validateNameRemotely(SWEEPER_LEADERBOARD_API_PATH, check.name);
}

function submitMockTime(
  difficulty: SweeperDifficultyId,
  name: string,
  elapsedSeconds: number,
): SubmitSweeperTimeOutcome {
  const list = getDevMockList(difficulty);
  const key = normalizePlayerKey(name);
  const existingIdx = list.findIndex((item) => normalizePlayerKey(item.displayName) === key);
  let updated = false;
  let entry: SweeperLeaderboardEntry;

  if (existingIdx >= 0) {
    const existing = list[existingIdx];
    if (elapsedSeconds < existing.elapsedSeconds) {
      entry = { displayName: name, elapsedSeconds, updatedAt: new Date().toISOString() };
      list[existingIdx] = entry;
      updated = true;
    } else {
      entry = existing;
    }
  } else {
    entry = { displayName: name, elapsedSeconds, updatedAt: new Date().toISOString() };
    list.push(entry);
    updated = true;
  }

  sortMockEntries(list);
  const rankIdx = list.findIndex((item) => normalizePlayerKey(item.displayName) === key);
  return {
    status: 'ok',
    difficulty,
    updated,
    entry,
    rank: rankIdx >= 0 ? Math.min(rankIdx + 1, MAX_EXACT_RANK + 1) : null,
    entries: list.slice(0, 100),
  };
}

export async function submitSweeperTime(
  difficulty: SweeperDifficultyId,
  rawName: string,
  rawSeconds: number,
): Promise<SubmitSweeperTimeOutcome> {
  const check = validatePlayerName(rawName);
  if (!check.ok) {
    return { status: 'invalid-name', reason: check.reason };
  }
  const name = check.name;
  const elapsedSeconds = Math.max(1, Math.min(999, Math.floor(rawSeconds)));

  if (import.meta.env.DEV && getDevLeaderboardMode() === 'mock') {
    return submitMockTime(difficulty, name, elapsedSeconds);
  }

  try {
    const res = await fetch(SWEEPER_LEADERBOARD_API_PATH, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ difficulty, name, elapsedSeconds }),
    });
    if (res.status === 403) {
      return (await isReadonlyErrorResponse(res))
        ? { status: 'readonly' }
        : { status: 'unavailable' };
    }
    if (res.status === 429) {
      return { status: 'unavailable' };
    }
    if (res.status === 400) {
      const reason = await parseInvalidNameReason(res, { allowUndefinedError: true });
      return reason ? { status: 'invalid-name', reason } : { status: 'unavailable' };
    }
    const data = await readJsonResponse(res);
    if (!data) {
      if (import.meta.env.DEV && getDevLeaderboardMode() !== 'real') {
        return submitMockTime(difficulty, name, elapsedSeconds);
      }
      return { status: 'unavailable' };
    }

    const entry = parseEntry(data.entry) ?? {
      displayName: name,
      elapsedSeconds,
      updatedAt: new Date().toISOString(),
    };

    return {
      status: 'ok',
      difficulty,
      updated: Boolean(data.updated),
      entry,
      rank: parsePositiveRank(data.rank),
      entries: parseEntries(data.entries),
    };
  } catch {
    if (import.meta.env.DEV && getDevLeaderboardMode() !== 'real') {
      return submitMockTime(difficulty, name, elapsedSeconds);
    }
    return { status: 'unavailable' };
  }
}
