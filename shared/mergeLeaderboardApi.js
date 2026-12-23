import { fetchAllBannedWords } from './bannedWords.js';
import { normalizePlayerKey, validatePlayerName } from './playerNameGuard.js';
import { matchBannedWordsServer, normalizeForServerWordFilter } from './serverWordFilter.js';
import { fetchSiteConfigFromDb } from './siteConfigApi.js';
import {
  MAX_SCORE,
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
// 公开提交上限独立于管理端 MAX_SCORE：单次双 Lv.9 消除理论约 1200–2500 分，30000 足以覆盖超长耐力局
const MAX_SUBMIT_SCORE = 30000;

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

function mapRow(row) {
  return {
    displayName: String(row.display_name ?? ''),
    score: Number(row.score ?? 0),
    updatedAt: String(row.updated_at ?? ''),
  };
}

async function fetchTopEntries(config) {
  const query =
    `/rest/v1/merge_leaderboard` +
    `?select=display_name,score,updated_at` +
    `&is_hidden=eq.false` +
    `&order=score.desc,updated_at.asc` +
    `&limit=${TOP_LIMIT}`;
  const res = await supabaseFetch(config, query);
  if (!res.ok) {
    const errBody = await readJsonSafe(res);
    const err = new Error(`Supabase top query failed: ${res.status} ${errBody?.code ?? ''} ${errBody?.message ?? ''}`.trim());
    err.upstreamStatus = res.status;
    err.upstreamCode = typeof errBody?.code === 'string' ? errBody.code : undefined;
    throw err;
  }
  const rows = await res.json();
  return Array.isArray(rows) ? rows.map(mapRow) : [];
}

async function fetchPlayerRow(config, nameNorm) {
  const rowQuery =
    `/rest/v1/merge_leaderboard` +
    `?select=display_name,score,updated_at,is_hidden` +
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

async function resolvePlayerStanding(config, nameNorm, entries, prefetchedRowPromise) {
  const idx = entries.findIndex((entry) => normalizePlayerKey(entry.displayName) === nameNorm);
  if (idx >= 0) {
    return {
      ...entries[idx],
      rank: idx + 1,
    };
  }

  const row = await prefetchedRowPromise;
  if (!row) return null;

  const score = Number(row.score ?? 0);
  const updatedAt = String(row.updated_at ?? '');
  const filter = `or=(score.gt.${score},and(score.eq.${score},updated_at.lt.${encodeURIComponent(updatedAt)}))`;
  // 最多取 MAX_EXACT_RANK 行（低于 PostgREST 默认 1000 行上限），既封顶查询开销，满额即表示 999+
  const aheadQuery =
    `/rest/v1/merge_leaderboard?select=name_norm&is_hidden=eq.false&${filter}&limit=${MAX_EXACT_RANK}`;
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
    score,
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

export async function handleMergeLeaderboardRequest(request, env, options) {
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
      const rawName = url.searchParams.get('name') || '';
      const nameCheck = rawName.trim() ? validatePlayerName(rawName) : null;
      const topPromise = fetchTopEntries(config);
      // 并发预取本人记录，避免不在前 20 名时串行多等一轮往返
      const playerRowPromise =
        nameCheck && nameCheck.ok
          ? fetchPlayerRow(config, nameCheck.normalizedKey).catch(() => null)
          : null;

      const entries = await topPromise;
      const player =
        nameCheck && nameCheck.ok && playerRowPromise
          ? await resolvePlayerStanding(config, nameCheck.normalizedKey, entries, playerRowPromise)
          : null;
      return jsonResponse({ entries, player }, 200);
    }

    // POST：校验来源、Content-Type、速率限制、动态开关、昵称和分数后通过数据库原子 RPC 更新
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

    const rawScore = body?.score;
    const scoreCap = Math.min(MAX_SCORE, MAX_SUBMIT_SCORE);
    if (
      typeof rawScore !== 'number' ||
      !Number.isFinite(rawScore) ||
      !Number.isInteger(rawScore) ||
      rawScore <= 0 ||
      rawScore > scoreCap
    ) {
      return jsonResponse({ error: 'invalid-score' }, 400);
    }

    const rpcRes = await supabaseFetch(config, '/rest/v1/rpc/submit_merge_score', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        p_name_norm: nameCheck.normalizedKey,
        p_display_name: nameCheck.name,
        p_score: rawScore,
        p_compact_name: normalizeForServerWordFilter(nameCheck.name),
      }),
    });

    if (!rpcRes.ok) {
      const errBody = await readJsonSafe(rpcRes);
      if (rpcRes.status === 400 && String(errBody?.message ?? '').includes('BANNED_WORD')) {
        return jsonResponse({ error: 'invalid-name', reason: 'banned-word' }, 400);
      }
      const err = new Error(`Supabase RPC failed: ${rpcRes.status} ${errBody?.code ?? ''} ${errBody?.message ?? ''}`.trim());
      err.upstreamStatus = rpcRes.status;
      err.upstreamCode = typeof errBody?.code === 'string' ? errBody.code : undefined;
      throw err;
    }

    const rpcRows = await rpcRes.json();
    const row = Array.isArray(rpcRows) ? rpcRows[0] : rpcRows;
    const entries = await fetchTopEntries(config);

    const entry = {
      displayName: String(row?.display_name ?? nameCheck.name),
      score: Number(row?.score ?? rawScore),
      updatedAt: String(row?.updated_at ?? new Date().toISOString()),
    };
    const rank = normalizeRankForClient(row?.rank);

    return jsonResponse(
      {
        updated: Boolean(row?.updated),
        entry,
        rank,
        entries,
      },
      200,
    );
  } catch (err) {
    console.error('[merge-leaderboard]', err);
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
