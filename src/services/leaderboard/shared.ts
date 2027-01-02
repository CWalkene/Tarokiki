import {
  normalizePlayerKey,
  sanitizePlayerName,
  validatePlayerName,
  type PlayerNameInvalidReason,
} from '../../../shared/domain/playerNameGuard';
import { isJsonResponse } from '../../lib/http';
import type { LeaderboardPlayerTag } from '../siteConfig';

export const MAX_EXACT_RANK = 999;

export const SHARED_PLAYER_NAME_STORAGE_KEY = 'tarokiki-merge-player-name-v1';

export type LeaderboardViewStatus = 'idle' | 'loading' | 'ready' | 'unavailable';

export type DevLeaderboardMode = 'auto' | 'mock' | 'real';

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

export type ScoreSubmitState =
  | { phase: 'idle' }
  | { phase: 'submitting' }
  | { phase: 'updated'; rank: number | null; playerName: string }
  | { phase: 'kept'; bestScore: number; playerName: string }
  | { phase: 'unavailable' }
  | { phase: 'readonly' };

export function loadSharedPlayerName(): string {
  try {
    const raw = window.localStorage.getItem(SHARED_PLAYER_NAME_STORAGE_KEY);
    if (!raw) return '';
    const check = validatePlayerName(raw);
    return check.ok ? check.name : '';
  } catch {
    return '';
  }
}

export function saveSharedPlayerName(name: string): string {
  const check = validatePlayerName(name);
  const cleaned = check.ok ? check.name : '';
  try {
    if (cleaned) {
      window.localStorage.setItem(SHARED_PLAYER_NAME_STORAGE_KEY, cleaned);
    } else {
      window.localStorage.removeItem(SHARED_PLAYER_NAME_STORAGE_KEY);
    }
  } catch {
    // 忽略隐私模式或配额导致的存储异常
  }
  return cleaned;
}

export function createDevLeaderboardModeStore(storageKey: string): {
  getMode: () => DevLeaderboardMode;
  setMode: (mode: DevLeaderboardMode) => void;
} {
  return {
    getMode(): DevLeaderboardMode {
      try {
        const query = new URLSearchParams(window.location.search).get('leaderboard');
        if (query === 'mock' || query === 'real' || query === 'auto') return query;
        const saved = window.localStorage.getItem(storageKey);
        if (saved === 'mock' || saved === 'real' || saved === 'auto') return saved;
      } catch {
        // 忽略异常参数或存储访问限制
      }
      return 'auto';
    },
    setMode(mode: DevLeaderboardMode): void {
      try {
        window.localStorage.setItem(storageKey, mode);
        const url = new URL(window.location.href);
        if (url.searchParams.has('leaderboard')) {
          url.searchParams.delete('leaderboard');
          window.history.replaceState({}, '', url.toString());
        }
      } catch {
        // 忽略存储异常
      }
    },
  };
}

export interface LeaderboardNameErrorMessages {
  nameInvalid: string;
  nameTooLong: string;
  nameBanned: string;
  nameSpamLink: string;
}

export function getPlayerNameErrorText(
  reason: PlayerNameInvalidReason | null,
  messages: LeaderboardNameErrorMessages,
): string {
  switch (reason) {
    case 'banned-word':
      return messages.nameBanned;
    case 'spam-link':
      return messages.nameSpamLink;
    case 'too-long':
      return messages.nameTooLong;
    case 'empty':
      return messages.nameInvalid;
    default:
      return '';
  }
}

const LEADERBOARD_BADGE_BASE_CLASS =
  'inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full border px-1.5 text-[10px] leading-none font-medium';

export const LEADERBOARD_SELF_BADGE_CLASS = `${LEADERBOARD_BADGE_BASE_CLASS} border-[var(--color-rose)]/35 bg-white/90 text-[var(--color-rose-deep)]`;

export const LEADERBOARD_FEATURED_BADGE_CLASS = `${LEADERBOARD_BADGE_BASE_CLASS} border-[#e6c696]/70 bg-[#fffaf0] text-[#9f7030]`;

export const LEADERBOARD_PLAYER_TAG_BADGE_CLASS = `${LEADERBOARD_BADGE_BASE_CLASS} border-[var(--color-line)] bg-white/85 text-[var(--color-ink-soft)]`;

export interface ResolvedLeaderboardPlayerTag {
  label: string;
  isOfficial: boolean;
}

export function isOfficialPlayerTag(tagZh: string): boolean {
  return tagZh.trim() === '本人';
}

export function buildPlayerTagMap(
  tags: readonly LeaderboardPlayerTag[],
  locale: 'zh' | 'en',
): Map<string, ResolvedLeaderboardPlayerTag> {
  const map = new Map<string, ResolvedLeaderboardPlayerTag>();
  for (const item of tags) {
    const key = normalizePlayerKey(item.name);
    if (!key || map.has(key)) continue;
    const tagZh = item.tagZh.trim();
    const tagEn = item.tagEn.trim();
    const label = locale === 'en' ? tagEn || tagZh : tagZh || tagEn;
    if (label) {
      map.set(key, {
        label,
        isOfficial: isOfficialPlayerTag(tagZh),
      });
    }
  }
  return map;
}

export function getLeaderboardRowClass(options: {
  isSelf: boolean;
  isFeatured: boolean;
}): string {
  if (options.isSelf) {
    // 双向原生 sticky 直接复用同一行，滚到原位时逐帧无缝卡回列表；6px 外圈遮住上下边缘避免圆角漏字
    return 'sticky top-1.5 bottom-1.5 z-10 border-[var(--color-rose)]/55 bg-[#fdf0f4] shadow-[0_0_0_6px_rgba(255,251,246,0.97),0_8px_18px_-14px_rgba(148,96,118,0.42)]';
  }
  if (options.isFeatured) {
    return 'page-rise border-transparent bg-[rgba(255,255,255,0.88)] shadow-[0_4px_14px_-12px_rgba(148,96,118,0.3)]';
  }
  return 'page-rise border-transparent bg-[rgba(255,255,255,0.62)]';
}

export function getExternalPinnedRowClass(): string {
  return 'border-[var(--color-rose)]/50 bg-white/75';
}

export function formatLeaderboardRank(rank: number | null | undefined): string {
  if (typeof rank !== 'number' || !Number.isFinite(rank) || rank <= 0) return '—';
  const normalized = Math.floor(rank);
  return normalized > MAX_EXACT_RANK ? `${MAX_EXACT_RANK}+` : String(normalized);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export async function readJsonResponse(response: Response): Promise<Record<string, unknown> | null> {
  if (!response.ok || !isJsonResponse(response)) return null;
  try {
    const data: unknown = await response.json();
    return isRecord(data) ? data : null;
  } catch {
    return null;
  }
}

export function isPlayerNameInvalidReason(value: unknown): value is PlayerNameInvalidReason {
  return (
    value === 'empty' ||
    value === 'too-long' ||
    value === 'banned-word' ||
    value === 'spam-link'
  );
}

export function parsePositiveRank(raw: unknown): number | null {
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : null;
}

export function parseCommonEntryFields(
  raw: Record<string, unknown>,
): { displayName: string; updatedAt: string } | null {
  const rawName = typeof raw.displayName === 'string' ? raw.displayName : raw.display_name;
  if (typeof rawName !== 'string') return null;
  const displayName = sanitizePlayerName(rawName);
  if (!displayName) return null;
  const rawUpdatedAt = typeof raw.updatedAt === 'string' ? raw.updatedAt : raw.updated_at;
  return {
    displayName,
    updatedAt: typeof rawUpdatedAt === 'string' ? rawUpdatedAt : '',
  };
}

export function parseEntriesWith<T>(raw: unknown, parser: (item: unknown) => T | null): T[] {
  if (!Array.isArray(raw)) return [];
  const result: T[] = [];
  for (const item of raw) {
    const parsed = parser(item);
    if (parsed) result.push(parsed);
  }
  return result;
}

export async function parseInvalidNameReason(
  res: Response,
  options?: { allowUndefinedError?: boolean },
): Promise<PlayerNameInvalidReason | null> {
  if (!isJsonResponse(res)) return null;
  try {
    const errBody: unknown = await res.json();
    if (!isRecord(errBody)) return null;
    const validError = options?.allowUndefinedError
      ? errBody.error === undefined || errBody.error === 'invalid-name'
      : errBody.error === 'invalid-name';
    return validError && isPlayerNameInvalidReason(errBody.reason) ? errBody.reason : null;
  } catch {
    return null;
  }
}

export async function isReadonlyErrorResponse(res: Response): Promise<boolean> {
  if (res.status !== 403 || !isJsonResponse(res)) return false;
  try {
    const errBody: unknown = await res.json();
    return isRecord(errBody) && errBody.error === 'leaderboard-readonly';
  } catch {
    return false;
  }
}

export async function validateNameRemotely(
  apiPath: string,
  rawName: string,
): Promise<{ ok: true; name: string } | { ok: false; reason: PlayerNameInvalidReason }> {
  const check = validatePlayerName(rawName);
  if (!check.ok) {
    return { ok: false, reason: check.reason };
  }
  const name = check.name;

  try {
    const res = await fetch(apiPath, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ action: 'validate-name', name }),
    });
    if (res.status === 400) {
      const reason = await parseInvalidNameReason(res);
      if (reason) {
        return { ok: false, reason };
      }
      // 兼容旧版后端未支持 action='validate-name' 时返回的错误，避免误拦合法昵称
      return { ok: true, name };
    }
    return { ok: true, name };
  } catch {
    return { ok: true, name };
  }
}
