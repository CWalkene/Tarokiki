import {
  LEADERBOARD_MAX_EXACT_RANK,
  LEADERBOARD_TOP_LIMIT,
  checkLeaderboardMethod,
  consumeRateLimit,
  createLeaderboardRateLimiters,
  createUpstreamError,
  fetchLeaderboardMode,
  handleLeaderboardError,
  handleValidateName,
  isBannedPlayerName,
  normalizeRankForClient,
  prepareLeaderboardPost,
} from './leaderboardApiShared.js';
import { normalizePlayerKey, validatePlayerName } from '../domain/playerNameGuard.js';
import { normalizeForServerWordFilter } from './serverWordFilter.js';
import {
  cancelResponseBody,
  getClientIp,
  getSupabaseConfig,
  jsonResponse,
  readJsonSafe,
  supabaseFetch,
} from './supabaseClient.js';

const MAX_ELAPSED_SECONDS = 999;
const MIN_ELAPSED_SECONDS_BY_DIFFICULTY = {
  easy: 1,
  medium: 3,
  hard: 5,
};
const VALID_DIFFICULTIES = new Set(['easy', 'medium', 'hard']);

const { getRateLimiter, postRateLimiter } = createLeaderboardRateLimiters();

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
    `&limit=${LEADERBOARD_TOP_LIMIT}`;
  const res = await supabaseFetch(config, query);
  if (!res.ok) {
    const errBody = await readJsonSafe(res);
    throw createUpstreamError('Supabase sweeper top query failed', res, errBody);
  }
  const rows = await readJsonSafe(res);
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
  if (!rowRes.ok) {
    await cancelResponseBody(rowRes);
    return null;
  }

  const rows = await readJsonSafe(rowRes);
  const row = Array.isArray(rows) ? rows[0] : null;
  if (!row || row.is_hidden) return null;
  return row;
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
    `/rest/v1/sweeper_leaderboard?select=name_norm&difficulty=eq.${encodeURIComponent(difficulty)}&is_hidden=eq.false&${filter}&limit=${LEADERBOARD_MAX_EXACT_RANK}`;
  const aheadRes = await supabaseFetch(config, aheadQuery);

  let rank = null;
  if (aheadRes.ok) {
    const aheadRows = await readJsonSafe(aheadRes);
    if (Array.isArray(aheadRows)) {
      rank =
        aheadRows.length >= LEADERBOARD_MAX_EXACT_RANK
          ? LEADERBOARD_MAX_EXACT_RANK + 1
          : aheadRows.length + 1;
    }
  } else {
    await cancelResponseBody(aheadRes);
  }
  return {
    displayName: String(row.display_name ?? ''),
    elapsedSeconds,
    updatedAt,
    rank,
  };
}

export async function handleSweeperLeaderboardRequest(request, env, options) {
  const methodCheck = checkLeaderboardMethod(request);
  if (methodCheck.response) return methodCheck.response;
  const { method } = methodCheck;

  const config = getSupabaseConfig(env);
  if (!config) {
    return jsonResponse({ error: 'service-unconfigured' }, 503);
  }

  try {
    const clientIp = getClientIp(request, options);

    if (method === 'GET') {
      const rateResponse = consumeRateLimit(getRateLimiter, clientIp);
      if (rateResponse) return rateResponse;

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

    const post = await prepareLeaderboardPost(request, env, postRateLimiter, clientIp);
    if (post.response) return post.response;
    const { body, nameCheck } = post;

    if (body?.action === 'validate-name') {
      return await handleValidateName(config, nameCheck.name);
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

    // 数据库端 RPC 不执行 OpenCC 繁转简与词表侧去分隔符，提交前需先用服务端规则权威校验，RPC 校验仅作纵深防御
    if (await isBannedPlayerName(config, nameCheck.name)) {
      return jsonResponse({ error: 'invalid-name', reason: 'banned-word' }, 400);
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
      throw createUpstreamError('Supabase sweeper RPC failed', rpcRes, errBody);
    }

    const rpcRows = await readJsonSafe(rpcRes);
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
    return handleLeaderboardError('[sweeper-leaderboard]', err);
  }
}
