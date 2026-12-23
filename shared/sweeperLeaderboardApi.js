import { fetchAllBannedWords } from './bannedWords.js';
import { normalizePlayerKey, validatePlayerName } from './playerNameGuard.js';
import { matchBannedWordsServer, normalizeForServerWordFilter } from './serverWordFilter.js';
import { fetchSiteConfigFromDb } from './siteConfigApi.js';
import {
  createSlidingWindowLimiter,
  getClientIp,
  getSupabaseConfig,
  hasJsonContentType,
  isAllowedOrigin,
  jsonResponse,
  readJsonSafe,
  supabaseFetch,
} from './supabaseClient.js';

const TOP_LIMIT = 100;
const MAX_EXACT_RANK = 999;
const MAX_ELAPSED_SECONDS = 999;
const MIN_ELAPSED_SECONDS_BY_DIFFICULTY = {
  easy: 1,
  medium: 3,
  hard: 5,
};
const VALID_DIFFICULTIES = new Set(['easy', 'medium', 'hard']);

const getRateLimiter = createSlidingWindowLimiter({
  maxRequests: 30,
  windowMs: 60 * 1000,
});
const postRateLimiter = createSlidingWindowLimiter({
  maxRequests: 10,
  windowMs: 60 * 1000,
});

const ALLOWED_METHODS_HEADERS = {
  Allow: 'GET, POST, OPTIONS',
  'Cache-Control': 'no-store',
};

function parseDifficulty(raw, allowDefault = false) {
  if (raw === undefined || raw === null || raw === '') {
    return allowDefault ? 'easy' : null;
  }
  if (typeof raw !== 'string') return null;
  const normalized = raw.trim().toLowerCase();
  return VALID_DIFFICULTIES.has(normalized) ? normalized : null;
}

function mapRow(row) {
  return {
    displayName: String(row.display_name ?? ''),
    elapsedSeconds: Number(row.elapsed_seconds ?? 0),
    updatedAt: String(row.updated_at ?? ''),
  };
}

async function fetchTopEntries(config, difficulty) {
  const query =
    `/rest/v1/sweeper_leaderboard` +
    `?select=display_name,elapsed_seconds,updated_at` +
    `&difficulty=eq.${encodeURIComponent(difficulty)}` +
    `&is_hidden=eq.false` +
    `&order=elapsed_seconds.asc,updated_at.asc` +
    `&limit=${TOP_LIMIT}`;
  const res = await supabaseFetch(config, query);
  if (!res.ok) {
    const errBody = await readJsonSafe(res);
    const err = new Error(
      `Supabase sweeper top query failed: ${res.status} ${errBody?.code ?? ''} ${errBody?.message ?? ''}`.trim(),
    );
    err.upstreamStatus = res.status;
    err.upstreamCode = typeof errBody?.code === 'string' ? errBody.code : undefined;
    throw err;
  }
  const rows = await res.json();
  return Array.isArray(rows) ? rows.map(mapRow) : [];
}

async function fetchPlayerRow(config, difficulty, nameNorm) {
  const rowQuery =
    `/rest/v1/sweeper_leaderboard` +
    `?select=display_name,elapsed_seconds,updated_at,is_hidden` +
    `&difficulty=eq.${encodeURIComponent(difficulty)}` +
    `&name_norm=eq.${encodeURIComponent(nameNorm)}` +
    `&limit=1`;
  const rowRes = await supabaseFetch(config, rowQuery);
  if (!rowRes.ok) return null;

  const rows = await readJsonSafe(rowRes);
  const row = Array.isArray(rows) ? rows[0] : null;
  if (!row || row.is_hidden) return null;
  return row;
}

function normalizeRankForClient(rawRank) {
  if (rawRank === null || rawRank === undefined) return null;
  const num = Number(rawRank);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.min(Math.floor(num), MAX_EXACT_RANK + 1);
}

async function resolvePlayerStanding(config, difficulty, nameNorm, entries, prefetchedRowPromise) {
  const idx = entries.findIndex((entry) => normalizePlayerKey(entry.displayName) === nameNorm);
  if (idx >= 0) {
    return {
      ...entries[idx],
      rank: idx + 1,
    };
  }

  const row = await prefetchedRowPromise;
  if (!row) return null;

  const elapsedSeconds = Number(row.elapsed_seconds ?? 0);
  const updatedAt = String(row.updated_at ?? '');
  const filter = `or=(elapsed_seconds.lt.${elapsedSeconds},and(elapsed_seconds.eq.${elapsedSeconds},updated_at.lt.${encodeURIComponent(updatedAt)}))`;
  const aheadQuery =
    `/rest/v1/sweeper_leaderboard?select=name_norm&difficulty=eq.${encodeURIComponent(difficulty)}&is_hidden=eq.false&${filter}&limit=${MAX_EXACT_RANK}`;
  const aheadRes = await supabaseFetch(config, aheadQuery);

  let rank = null;
  if (aheadRes.ok) {
    const aheadRows = await readJsonSafe(aheadRes);
    if (Array.isArray(aheadRows)) {
      rank = aheadRows.length >= MAX_EXACT_RANK ? MAX_EXACT_RANK + 1 : aheadRows.length + 1;
    }
  }
  return {
    displayName: String(row.display_name ?? ''),
    elapsedSeconds,
    updatedAt,
    rank,
  };
}

async function fetchLeaderboardMode(config) {
  try {
    const result = await fetchSiteConfigFromDb(config);
    const mode = result.config?.leaderboard?.mode;
    if (mode === 'readonly' || mode === 'hidden') {
      return mode;
    }
  } catch {
    // 动态配置异常时不阻断主流程
  }
  return 'open';
}

export async function handleSweeperLeaderboardRequest(request, env, options) {
  const method = (request?.method || 'GET').toUpperCase();

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: ALLOWED_METHODS_HEADERS });
  }

  if (method !== 'GET' && method !== 'POST') {
    return new Response(null, { status: 405, headers: ALLOWED_METHODS_HEADERS });
  }

  const config = getSupabaseConfig(env);
  if (!config) {
    return jsonResponse({ error: 'service-unconfigured' }, 503);
  }

  try {
    const clientIp = getClientIp(request, options);

    if (method === 'GET') {
      const rate = getRateLimiter.consume(clientIp);
      if (!rate.allowed) {
        return jsonResponse(
          { error: 'rate-limited', retryAfter: rate.retryAfter },
          429,
          { 'Retry-After': String(rate.retryAfter) },
        );
      }

      const mode = await fetchLeaderboardMode(config);
      if (mode === 'hidden') {
        return jsonResponse({ entries: [], player: null, mode: 'hidden' }, 200);
      }

      const url = new URL(request.url);
      const difficulty = parseDifficulty(url.searchParams.get('difficulty'), true);
      if (!difficulty) {
        return jsonResponse({ error: 'invalid-difficulty' }, 400);
      }

      const rawName = url.searchParams.get('name') || '';
      const nameCheck = rawName.trim() ? validatePlayerName(rawName) : null;
      const topPromise = fetchTopEntries(config, difficulty);
      const playerRowPromise =
        nameCheck && nameCheck.ok
          ? fetchPlayerRow(config, difficulty, nameCheck.normalizedKey).catch(() => null)
          : null;

      const entries = await topPromise;
      const player =
        nameCheck && nameCheck.ok && playerRowPromise
          ? await resolvePlayerStanding(
              config,
              difficulty,
              nameCheck.normalizedKey,
              entries,
              playerRowPromise,
            )
          : null;
      return jsonResponse({ difficulty, entries, player }, 200);
    }

    if (!isAllowedOrigin(request, env, { requireSource: true })) {
      return jsonResponse({ error: 'forbidden-origin' }, 403);
    }

    if (!hasJsonContentType(request)) {
      return jsonResponse({ error: 'unsupported-media-type' }, 415);
    }

    const rate = postRateLimiter.consume(clientIp);
    if (!rate.allowed) {
      return jsonResponse(
        { error: 'rate-limited', retryAfter: rate.retryAfter },
        429,
        { 'Retry-After': String(rate.retryAfter) },
      );
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: 'invalid-json' }, 400);
    }

    const nameCheck = validatePlayerName(body?.name);
    if (!nameCheck.ok) {
      return jsonResponse({ error: 'invalid-name', reason: nameCheck.reason }, 400);
    }

    if (body?.action === 'validate-name') {
      const wordsResult = await fetchAllBannedWords(config);
      if (
        wordsResult.tableReady &&
        matchBannedWordsServer(nameCheck.name, wordsResult.items).length > 0
      ) {
        return jsonResponse({ error: 'invalid-name', reason: 'banned-word' }, 400);
      }
      return jsonResponse({ ok: true, name: nameCheck.name }, 200);
    }

    const mode = await fetchLeaderboardMode(config);
    if (mode !== 'open') {
      return jsonResponse({ error: 'leaderboard-readonly', mode }, 403);
    }

    const difficulty = parseDifficulty(body?.difficulty, false);
    if (!difficulty) {
      return jsonResponse({ error: 'invalid-difficulty' }, 400);
    }

    const rawSeconds = body?.elapsedSeconds;
    const minSeconds = MIN_ELAPSED_SECONDS_BY_DIFFICULTY[difficulty] ?? 1;
    if (
      typeof rawSeconds !== 'number' ||
      !Number.isFinite(rawSeconds) ||
      !Number.isInteger(rawSeconds) ||
      rawSeconds < minSeconds ||
      rawSeconds > MAX_ELAPSED_SECONDS
    ) {
      return jsonResponse({ error: 'invalid-time' }, 400);
    }

    const rpcRes = await supabaseFetch(config, '/rest/v1/rpc/submit_sweeper_time', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        p_difficulty: difficulty,
        p_name_norm: nameCheck.normalizedKey,
        p_display_name: nameCheck.name,
        p_elapsed_seconds: rawSeconds,
        p_compact_name: normalizeForServerWordFilter(nameCheck.name),
      }),
    });

    if (!rpcRes.ok) {
      const errBody = await readJsonSafe(rpcRes);
      if (rpcRes.status === 400 && String(errBody?.message ?? '').includes('BANNED_WORD')) {
        return jsonResponse({ error: 'invalid-name', reason: 'banned-word' }, 400);
      }
      const err = new Error(
        `Supabase sweeper RPC failed: ${rpcRes.status} ${errBody?.code ?? ''} ${errBody?.message ?? ''}`.trim(),
      );
      err.upstreamStatus = rpcRes.status;
      err.upstreamCode = typeof errBody?.code === 'string' ? errBody.code : undefined;
      throw err;
    }

    const rpcRows = await rpcRes.json();
    const row = Array.isArray(rpcRows) ? rpcRows[0] : rpcRows;
    const entries = await fetchTopEntries(config, difficulty);

    const entry = {
      displayName: String(row?.display_name ?? nameCheck.name),
      elapsedSeconds: Number(row?.elapsed_seconds ?? rawSeconds),
      updatedAt: String(row?.updated_at ?? new Date().toISOString()),
    };
    const rank = normalizeRankForClient(row?.rank);

    return jsonResponse(
      {
        difficulty,
        updated: Boolean(row?.updated),
        entry,
        rank,
        entries,
      },
      200,
    );
  } catch (err) {
    console.error('[sweeper-leaderboard]', err);
    const payload = { error: 'upstream-error' };
    if (err && typeof err.upstreamStatus === 'number') {
      payload.upstreamStatus = err.upstreamStatus;
    }
    if (err && typeof err.upstreamCode === 'string' && err.upstreamCode) {
      payload.upstreamCode = err.upstreamCode;
    }
    return jsonResponse(payload, 502);
  }
}
