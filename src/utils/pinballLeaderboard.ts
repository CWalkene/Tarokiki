import {
  MAX_PLAYER_NAME_LENGTH,
  normalizePlayerKey,
  sanitizePlayerName,
  validatePlayerName,
  type PlayerNameInvalidReason,
} from '../../shared/playerNameGuard';
import { resolveAsset } from './assets';
import {
  MAX_EXACT_RANK,
  formatLeaderboardRank,
  isReadonlyErrorResponse,
  isRecord,
  parseCommonEntryFields,
  parseEntriesWith,
  parseInvalidNameReason,
  parsePositiveRank,
  readJsonResponse,
  validateNameRemotely,
} from './leaderboardShared';
import { type LeaderboardEntry, type PlayerStanding, type DevLeaderboardMode } from './mergeLeaderboard';

export {
  MAX_PLAYER_NAME_LENGTH,
  MAX_EXACT_RANK,
  formatLeaderboardRank,
  normalizePlayerKey,
  sanitizePlayerName,
  validatePlayerName,
  type DevLeaderboardMode,
  type LeaderboardEntry,
  type PlayerNameInvalidReason,
  type PlayerStanding,
};

// 与其他小游戏共用玩家昵称键，避免玩家重复填写昵称
export const PINBALL_PLAYER_NAME_STORAGE_KEY = 'tarokiki-merge-player-name-v1';
export const PINBALL_LEADERBOARD_API_PATH = resolveAsset('api/pinball-leaderboard');

export type PinballLeaderboardFetchResult =
  | {
      status: 'ok';
      entries: LeaderboardEntry[];
      player: PlayerStanding | null;
      source: 'remote' | 'mock';
      hidden?: boolean;
    }
  | { status: 'unavailable' };

export type SubmitPinballScoreOutcome =
  | {
      status: 'ok';
      updated: boolean;
      entry: LeaderboardEntry;
      rank: number | null;
      entries: LeaderboardEntry[];
    }
  | { status: 'invalid-name'; reason: PlayerNameInvalidReason }
  | { status: 'readonly' }
  | { status: 'unavailable' };

const DEV_MOCK_SEED: readonly LeaderboardEntry[] = [
  { displayName: '菲八弹珠王', score: 28650, updatedAt: '2026-12-26T15:12:00Z' },
  { displayName: '芋圆头号粉丝', score: 21400, updatedAt: '2026-12-26T14:40:00Z' },
  { displayName: '夜航听歌机', score: 17280, updatedAt: '2026-12-26T13:58:00Z' },
  { displayName: '菲比啾比', score: 13950, updatedAt: '2026-12-26T12:15:00Z' },
  { displayName: '星光台下', score: 10800, updatedAt: '2026-12-26T11:44:00Z' },
  { displayName: '奶油小票', score: 8420, updatedAt: '2026-12-26T10:31:00Z' },
  { displayName: '纸飞机乘客', score: 6350, updatedAt: '2026-12-26T09:12:00Z' },
  { displayName: '蓝调晚风', score: 4820, updatedAt: '2026-12-26T08:55:00Z' },
];

const DEV_PREVIEW_LIMIT = 100;
const DEV_MOCK_TOTAL = 1060;
const DEV_DEFAULT_SELF_RANK = 1020;
const DEV_MODE_STORAGE_KEY = 'tarokiki-pinball-lb-mode-dev';
let devMockEntries: LeaderboardEntry[] | null = null;

export function getDevPinballLeaderboardMode(): DevLeaderboardMode {
  try {
    const query = new URLSearchParams(window.location.search).get('leaderboard');
    if (query === 'mock' || query === 'real' || query === 'auto') return query;
    const saved = window.localStorage.getItem(DEV_MODE_STORAGE_KEY);
    if (saved === 'mock' || saved === 'real' || saved === 'auto') return saved;
  } catch {
    // 忽略异常参数或存储限制
  }
  return 'auto';
}

export function setDevPinballLeaderboardMode(mode: DevLeaderboardMode): void {
  try {
    window.localStorage.setItem(DEV_MODE_STORAGE_KEY, mode);
    const url = new URL(window.location.href);
    if (url.searchParams.has('leaderboard')) {
      url.searchParams.delete('leaderboard');
      window.history.replaceState({}, '', url.toString());
    }
  } catch {
    // 忽略存储异常
  }
}

function getDevMockEntries(): LeaderboardEntry[] {
  if (!devMockEntries) {
    const list: LeaderboardEntry[] = DEV_MOCK_SEED.map((item) => ({ ...item }));
    const baseTime = Date.parse('2026-12-26T08:00:00Z');
    for (let rank = list.length + 1; rank <= DEV_MOCK_TOTAL; rank += 1) {
      let score: number;
      if (rank <= 100) {
        score = Math.max(1200, 4600 - (rank - DEV_MOCK_SEED.length) * 35);
      } else if (rank <= MAX_EXACT_RANK) {
        score = Math.max(100, 1200 - (rank - 100));
      } else {
        score = Math.max(10, 99 - (rank - (MAX_EXACT_RANK + 1)));
      }
      list.push({
        displayName: `占位玩家${String(rank).padStart(3, '0')}`,
        score,
        updatedAt: new Date(baseTime + rank * 60_000).toISOString(),
      });
    }
    devMockEntries = list;
  }
  return devMockEntries;
}

function toMockRank(idx: number): number | null {
  if (idx < 0) return null;
  return Math.min(idx + 1, MAX_EXACT_RANK + 1);
}

function sortMockEntries(list: LeaderboardEntry[]): void {
  list.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.updatedAt.localeCompare(b.updatedAt)));
}

function getMockSnapshot(playerName?: string) {
  const list = getDevMockEntries();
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
        score: selfSlot?.score ?? 80,
        rank: fallbackRank,
      },
    };
  }
  const idx = list.findIndex((i) => normalizePlayerKey(i.displayName) === key);
  if (idx >= 0) {
    const found = list[idx];
    return {
      entries,
      player: { displayName: found.displayName, score: found.score, rank: toMockRank(idx) },
    };
  }
  const cleaned = sanitizePlayerName(playerName || '');
  if (cleaned && selfSlot) {
    return {
      entries,
      player: { displayName: cleaned, score: selfSlot.score, rank: fallbackRank },
    };
  }
  return {
    entries,
    player: { displayName: cleaned, score: 0, rank: null },
  };
}

export function loadPinballPlayerName(): string {
  try {
    const raw = window.localStorage.getItem(PINBALL_PLAYER_NAME_STORAGE_KEY);
    if (!raw) return '';
    const check = validatePlayerName(raw);
    return check.ok ? check.name : '';
  } catch {
    return '';
  }
}

export function savePinballPlayerName(name: string): string {
  const check = validatePlayerName(name);
  const cleaned = check.ok ? check.name : '';
  try {
    if (cleaned) {
      window.localStorage.setItem(PINBALL_PLAYER_NAME_STORAGE_KEY, cleaned);
    } else {
      window.localStorage.removeItem(PINBALL_PLAYER_NAME_STORAGE_KEY);
    }
  } catch {
    // 忽略隐私模式或配额限制
  }
  return cleaned;
}

function parseEntry(raw: unknown): LeaderboardEntry | null {
  if (!isRecord(raw)) return null;
  const score = raw.score;
  if (typeof score !== 'number' || !Number.isFinite(score)) return null;
  const common = parseCommonEntryFields(raw);
  if (!common) return null;
  return { ...common, score: Math.max(0, Math.floor(score)) };
}

function parseEntries(raw: unknown): LeaderboardEntry[] {
  return parseEntriesWith(raw, parseEntry);
}

function parsePlayerStanding(raw: unknown): PlayerStanding | null {
  if (!isRecord(raw)) return null;
  const entry = parseEntry(raw);
  if (!entry) return null;
  return {
    displayName: entry.displayName,
    score: entry.score,
    rank: parsePositiveRank(raw.rank),
  };
}

export async function fetchPinballLeaderboard(
  playerName?: string,
  signal?: AbortSignal,
): Promise<PinballLeaderboardFetchResult> {
  if (import.meta.env.DEV && getDevPinballLeaderboardMode() === 'mock') {
    return { status: 'ok', ...getMockSnapshot(playerName), source: 'mock' };
  }
  try {
    const cleaned = playerName ? sanitizePlayerName(playerName) : '';
    const url = cleaned
      ? `${PINBALL_LEADERBOARD_API_PATH}?name=${encodeURIComponent(cleaned)}`
      : PINBALL_LEADERBOARD_API_PATH;
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal,
    });
    if (res.status === 429) return { status: 'unavailable' };
    const data = await readJsonResponse(res);
    if (!data) {
      if (import.meta.env.DEV && getDevPinballLeaderboardMode() !== 'real') {
        return { status: 'ok', ...getMockSnapshot(cleaned), source: 'mock' };
      }
      return { status: 'unavailable' };
    }
    if (data.mode === 'hidden') {
      return { status: 'ok', entries: [], player: null, source: 'remote', hidden: true };
    }
    return {
      status: 'ok',
      entries: parseEntries(data.entries),
      player: parsePlayerStanding(data.player),
      source: 'remote',
    };
  } catch {
    if (import.meta.env.DEV && getDevPinballLeaderboardMode() !== 'real') {
      return { status: 'ok', ...getMockSnapshot(playerName), source: 'mock' };
    }
    return { status: 'unavailable' };
  }
}

export async function validatePinballPlayerNameRemotely(
  rawName: string,
): Promise<{ ok: true; name: string } | { ok: false; reason: PlayerNameInvalidReason }> {
  const check = validatePlayerName(rawName);
  if (!check.ok) return { ok: false, reason: check.reason };
  if (import.meta.env.DEV && getDevPinballLeaderboardMode() === 'mock') {
    return { ok: true, name: check.name };
  }
  return validateNameRemotely(PINBALL_LEADERBOARD_API_PATH, check.name);
}

export async function submitPinballScore(
  rawName: string,
  rawScore: number,
): Promise<SubmitPinballScoreOutcome> {
  const check = validatePlayerName(rawName);
  if (!check.ok) return { status: 'invalid-name', reason: check.reason };
  const name = check.name;
  const score = Math.max(0, Math.floor(rawScore));

  if (import.meta.env.DEV && getDevPinballLeaderboardMode() === 'mock') {
    return submitMockScore(name, score);
  }
  try {
    const res = await fetch(PINBALL_LEADERBOARD_API_PATH, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ name, score }),
    });
    if (res.status === 403) {
      return (await isReadonlyErrorResponse(res))
        ? { status: 'readonly' }
        : { status: 'unavailable' };
    }
    if (res.status === 429) return { status: 'unavailable' };
    if (res.status === 400) {
      const reason = await parseInvalidNameReason(res, { allowUndefinedError: true });
      return reason ? { status: 'invalid-name', reason } : { status: 'unavailable' };
    }
    const data = await readJsonResponse(res);
    if (!data) {
      if (import.meta.env.DEV && getDevPinballLeaderboardMode() !== 'real') {
        return submitMockScore(name, score);
      }
      return { status: 'unavailable' };
    }
    const entry = parseEntry(data.entry) ?? {
      displayName: name,
      score,
      updatedAt: new Date().toISOString(),
    };
    return {
      status: 'ok',
      updated: Boolean(data.updated),
      entry,
      rank: parsePositiveRank(data.rank),
      entries: parseEntries(data.entries),
    };
  } catch {
    if (import.meta.env.DEV && getDevPinballLeaderboardMode() !== 'real') {
      return submitMockScore(name, score);
    }
    return { status: 'unavailable' };
  }
}

function submitMockScore(name: string, score: number): SubmitPinballScoreOutcome {
  const list = getDevMockEntries();
  const key = normalizePlayerKey(name);
  const idx = list.findIndex((i) => normalizePlayerKey(i.displayName) === key);
  let updated = false;
  let entry: LeaderboardEntry;
  if (idx >= 0) {
    if (score > list[idx].score) {
      entry = { displayName: name, score, updatedAt: new Date().toISOString() };
      list[idx] = entry;
      updated = true;
    } else {
      entry = list[idx];
    }
  } else {
    entry = { displayName: name, score, updatedAt: new Date().toISOString() };
    list.push(entry);
    updated = true;
  }
  sortMockEntries(list);
  const rankIdx = list.findIndex((i) => normalizePlayerKey(i.displayName) === key);
  return {
    status: 'ok',
    updated,
    entry,
    rank: toMockRank(rankIdx),
    entries: list.slice(0, DEV_PREVIEW_LIMIT),
  };
}
