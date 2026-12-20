import {
  MAX_PLAYER_NAME_LENGTH,
  normalizePlayerKey,
  sanitizePlayerName,
  validatePlayerName,
  type PlayerNameInvalidReason,
} from '../../shared/playerNameGuard';

export {
  MAX_PLAYER_NAME_LENGTH,
  normalizePlayerKey,
  sanitizePlayerName,
  validatePlayerName,
  type PlayerNameInvalidReason,
};

export const PLAYER_NAME_STORAGE_KEY = 'tarokiki-merge-player-name-v1';
export const LEADERBOARD_API_PATH = '/api/merge-leaderboard';

export interface LeaderboardEntry {
  displayName: string;
  score: number;
  updatedAt: string;
}

export interface PlayerStanding {
  displayName: string;
  score: number;
  rank: number | null;
}

export type LeaderboardFetchResult =
  | {
      status: 'ok';
      entries: LeaderboardEntry[];
      player: PlayerStanding | null;
      source: 'remote' | 'mock';
    }
  | { status: 'unavailable' };

const DEV_MOCK_SEED: readonly LeaderboardEntry[] = [
  { displayName: '芋圆头号粉丝', score: 1428, updatedAt: '2026-12-20T05:12:00Z' },
  { displayName: '夜航听歌机', score: 1186, updatedAt: '2026-12-20T04:40:00Z' },
  { displayName: '菲八啾比', score: 964, updatedAt: '2026-12-20T03:58:00Z' },
  { displayName: '草莓糯米团', score: 817, updatedAt: '2026-12-20T03:15:00Z' },
  { displayName: 'Tarokiki酱', score: 773, updatedAt: '2026-12-20T02:51:00Z' },
  { displayName: '凌晨一点半', score: 728, updatedAt: '2026-12-20T02:20:00Z' },
  { displayName: '星光台下', score: 699, updatedAt: '2026-12-20T01:44:00Z' },
  { displayName: '纸飞机乘客', score: 646, updatedAt: '2026-12-20T01:12:00Z' },
  { displayName: '蓝调晚风', score: 629, updatedAt: '2026-12-20T00:55:00Z' },
  { displayName: '奶油小票', score: 608, updatedAt: '2026-12-20T00:31:00Z' },
  { displayName: '橘子汽水', score: 564, updatedAt: '2026-12-19T23:48:00Z' },
  { displayName: '软糖派送员', score: 512, updatedAt: '2026-12-19T23:19:00Z' },
  { displayName: '白噪音爱好者', score: 486, updatedAt: '2026-12-19T22:50:00Z' },
  { displayName: '小星星收藏家', score: 451, updatedAt: '2026-12-19T22:11:00Z' },
  { displayName: '午后抹茶拿铁', score: 420, updatedAt: '2026-12-19T21:42:00Z' },
];

const DEV_PREVIEW_LIMIT = 10;
const DEV_MODE_STORAGE_KEY = 'tarokiki-merge-lb-mode-dev';
let devMockEntries: LeaderboardEntry[] | null = null;

export type DevLeaderboardMode = 'auto' | 'mock' | 'real';

export function getDevLeaderboardMode(): DevLeaderboardMode {
  try {
    const query = new URLSearchParams(window.location.search).get('leaderboard');
    if (query === 'mock' || query === 'real' || query === 'auto') return query;
    const saved = window.localStorage.getItem(DEV_MODE_STORAGE_KEY);
    if (saved === 'mock' || saved === 'real' || saved === 'auto') return saved;
  } catch {
    // 忽略异常参数或存储访问限制
  }
  return 'auto';
}

export function setDevLeaderboardMode(mode: DevLeaderboardMode): void {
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
    devMockEntries = DEV_MOCK_SEED.map((item) => ({ ...item }));
  }
  return devMockEntries;
}

function sortMockEntries(list: LeaderboardEntry[]): void {
  list.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.updatedAt.localeCompare(b.updatedAt);
  });
}

function getMockSnapshot(playerName?: string): {
  entries: LeaderboardEntry[];
  player: PlayerStanding | null;
} {
  const list = getDevMockEntries();
  sortMockEntries(list);
  const entries = list.slice(0, DEV_PREVIEW_LIMIT);
  const key = playerName ? normalizePlayerKey(playerName) : '';
  if (!key) {
    // 没填昵称时放一个示例底部站位，方便直接预览「不在榜单窗口内」的底栏样式
    return {
      entries,
      player: { displayName: '示例玩家（我）', score: 318, rank: 27 },
    };
  }
  const idx = list.findIndex((item) => normalizePlayerKey(item.displayName) === key);
  if (idx >= 0) {
    const found = list[idx];
    return {
      entries,
      player: { displayName: found.displayName, score: found.score, rank: idx + 1 },
    };
  }
  return {
    entries,
    player: { displayName: sanitizePlayerName(playerName || ''), score: 0, rank: null },
  };
}

export type SubmitScoreOutcome =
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

export function loadPlayerName(): string {
  try {
    const raw = window.localStorage.getItem(PLAYER_NAME_STORAGE_KEY);
    if (!raw) return '';
    const check = validatePlayerName(raw);
    return check.ok ? check.name : '';
  } catch {
    return '';
  }
}

export function savePlayerName(name: string): string {
  const check = validatePlayerName(name);
  const cleaned = check.ok ? check.name : '';
  try {
    if (cleaned) {
      window.localStorage.setItem(PLAYER_NAME_STORAGE_KEY, cleaned);
    } else {
      window.localStorage.removeItem(PLAYER_NAME_STORAGE_KEY);
    }
  } catch {
    // 忽略隐私模式或配额导致的存储异常
  }
  return cleaned;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseEntry(raw: unknown): LeaderboardEntry | null {
  if (!isRecord(raw)) return null;
  const rawName = typeof raw.displayName === 'string' ? raw.displayName : raw.display_name;
  const score = raw.score;
  const updatedAt = typeof raw.updatedAt === 'string' ? raw.updatedAt : raw.updated_at;
  if (typeof rawName !== 'string' || typeof score !== 'number' || !Number.isFinite(score)) {
    return null;
  }
  const displayName = sanitizePlayerName(rawName);
  if (!displayName) return null;
  return {
    displayName,
    score: Math.max(0, Math.floor(score)),
    updatedAt: typeof updatedAt === 'string' ? updatedAt : '',
  };
}

function parseEntries(raw: unknown): LeaderboardEntry[] {
  if (!Array.isArray(raw)) return [];
  const result: LeaderboardEntry[] = [];
  for (const item of raw) {
    const parsed = parseEntry(item);
    if (parsed) result.push(parsed);
  }
  return result;
}

/** 静态托管尚未挂载 /api/* 时可能返回 SPA 的 HTML 200 页，这里严格校验 JSON Content-Type */
async function readJsonResponse(response: Response): Promise<Record<string, unknown> | null> {
  if (!response.ok) return null;
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('application/json')) return null;
  try {
    const data: unknown = await response.json();
    return isRecord(data) ? data : null;
  } catch {
    return null;
  }
}

function parsePlayerStanding(raw: unknown): PlayerStanding | null {
  if (!isRecord(raw)) return null;
  const entry = parseEntry(raw);
  if (!entry) return null;
  const rank =
    typeof raw.rank === 'number' && Number.isFinite(raw.rank) && raw.rank > 0
      ? Math.floor(raw.rank)
      : null;
  return {
    displayName: entry.displayName,
    score: entry.score,
    rank,
  };
}

export async function fetchLeaderboard(
  playerName?: string,
  signal?: AbortSignal,
): Promise<LeaderboardFetchResult> {
  if (import.meta.env.DEV && getDevLeaderboardMode() === 'mock') {
    const mock = getMockSnapshot(playerName);
    return { status: 'ok', ...mock, source: 'mock' };
  }

  try {
    const cleaned = playerName ? sanitizePlayerName(playerName) : '';
    const url = cleaned
      ? `${LEADERBOARD_API_PATH}?name=${encodeURIComponent(cleaned)}`
      : LEADERBOARD_API_PATH;
    const res = await fetch(url, {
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
        const mock = getMockSnapshot(cleaned);
        return { status: 'ok', ...mock, source: 'mock' };
      }
      return { status: 'unavailable' };
    }
    return {
      status: 'ok',
      entries: parseEntries(data.entries),
      player: parsePlayerStanding(data.player),
      source: 'remote',
    };
  } catch {
    if (import.meta.env.DEV && getDevLeaderboardMode() !== 'real') {
      const mock = getMockSnapshot(playerName);
      return { status: 'ok', ...mock, source: 'mock' };
    }
    return { status: 'unavailable' };
  }
}

function isPlayerNameInvalidReason(value: unknown): value is PlayerNameInvalidReason {
  return (
    value === 'empty' ||
    value === 'too-long' ||
    value === 'banned-word' ||
    value === 'spam-link'
  );
}

export async function validatePlayerNameRemotely(
  rawName: string,
): Promise<{ ok: true; name: string } | { ok: false; reason: PlayerNameInvalidReason }> {
  const check = validatePlayerName(rawName);
  if (!check.ok) {
    return { ok: false, reason: check.reason };
  }
  const name = check.name;

  if (import.meta.env.DEV && getDevLeaderboardMode() === 'mock') {
    return { ok: true, name };
  }

  try {
    const res = await fetch(LEADERBOARD_API_PATH, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ action: 'validate-name', name }),
    });
    if (res.status === 400) {
      const contentType = res.headers.get('content-type') || '';
      if (contentType.toLowerCase().includes('application/json')) {
        try {
          const errBody: unknown = await res.json();
          if (
            isRecord(errBody) &&
            errBody.error === 'invalid-name' &&
            isPlayerNameInvalidReason(errBody.reason)
          ) {
            return { ok: false, reason: errBody.reason };
          }
        } catch {
          // 忽略异常错误体
        }
      }
      // 兼容旧版后端未支持 action='validate-name' 时返回的 invalid-score，避免误拦合法昵称
      return { ok: true, name };
    }
    return { ok: true, name };
  } catch {
    return { ok: true, name };
  }
}

export async function submitLeaderboardScore(
  rawName: string,
  rawScore: number,
): Promise<SubmitScoreOutcome> {
  const check = validatePlayerName(rawName);
  if (!check.ok) {
    return { status: 'invalid-name', reason: check.reason };
  }
  const name = check.name;

  const score = Math.max(0, Math.floor(rawScore));
  if (import.meta.env.DEV && getDevLeaderboardMode() === 'mock') {
    return submitMockScore(name, score);
  }

  try {
    const res = await fetch(LEADERBOARD_API_PATH, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ name, score }),
    });
    if (res.status === 403) {
      return { status: 'readonly' };
    }
    if (res.status === 429) {
      return { status: 'unavailable' };
    }
    if (res.status === 400) {
      const contentType = res.headers.get('content-type') || '';
      if (contentType.toLowerCase().includes('application/json')) {
        try {
          const errBody: unknown = await res.json();
          if (
            isRecord(errBody) &&
            (errBody.error === undefined || errBody.error === 'invalid-name') &&
            isPlayerNameInvalidReason(errBody.reason)
          ) {
            return { status: 'invalid-name', reason: errBody.reason };
          }
        } catch {
          // 忽略异常错误体
        }
      }
      return { status: 'unavailable' };
    }
    const data = await readJsonResponse(res);
    if (!data) {
      if (import.meta.env.DEV && getDevLeaderboardMode() !== 'real') {
        return submitMockScore(name, score);
      }
      return { status: 'unavailable' };
    }

    const entry = parseEntry(data.entry) ?? {
      displayName: name,
      score,
      updatedAt: new Date().toISOString(),
    };
    const rank =
      typeof data.rank === 'number' && Number.isFinite(data.rank) && data.rank > 0
        ? Math.floor(data.rank)
        : null;

    return {
      status: 'ok',
      updated: Boolean(data.updated),
      entry,
      rank,
      entries: parseEntries(data.entries),
    };
  } catch {
    if (import.meta.env.DEV && getDevLeaderboardMode() !== 'real') {
      return submitMockScore(name, score);
    }
    return { status: 'unavailable' };
  }
}

function submitMockScore(name: string, score: number): SubmitScoreOutcome {
  const list = getDevMockEntries();
  const key = normalizePlayerKey(name);
  const existingIdx = list.findIndex((item) => normalizePlayerKey(item.displayName) === key);
  let updated = false;
  let entry: LeaderboardEntry;

  if (existingIdx >= 0) {
    const existing = list[existingIdx];
    if (score > existing.score) {
      entry = { displayName: name, score, updatedAt: new Date().toISOString() };
      list[existingIdx] = entry;
      updated = true;
    } else {
      entry = existing;
    }
  } else {
    entry = { displayName: name, score, updatedAt: new Date().toISOString() };
    list.push(entry);
    updated = true;
  }

  sortMockEntries(list);
  const rankIdx = list.findIndex((item) => normalizePlayerKey(item.displayName) === key);
  return {
    status: 'ok',
    updated,
    entry,
    rank: rankIdx >= 0 ? rankIdx + 1 : null,
    entries: list.slice(0, DEV_PREVIEW_LIMIT),
  };
}
