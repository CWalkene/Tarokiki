import {
  sanitizePlayerName,
  validatePlayerName,
  type PlayerNameInvalidReason,
} from '../../shared/playerNameGuard';
import { isJsonResponse } from './http';

export const MAX_EXACT_RANK = 999;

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
