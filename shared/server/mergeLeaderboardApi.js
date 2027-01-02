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
  MAX_SCORE,
  cancelResponseBody,
  getClientIp,
  getSupabaseConfig,
  jsonResponse,
  readJsonSafe,
  supabaseFetch,
} from './supabaseClient.js';

// 公开提交上限独立于管理端 MAX_SCORE：单次双 Lv.9 消除理论约 1200–2500 分，30000 足以覆盖超长耐力局
const MAX_SUBMIT_SCORE = 30000;

const { getRateLimiter, postRateLimiter } = createLeaderboardRateLimiters();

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
    `&limit=${LEADERBOARD_TOP_LIMIT}`;
  const res = await supabaseFetch(config, query);
  if (!res.ok) {
    const errBody = await readJsonSafe(res);
    throw createUpstreamError('Supabase top query failed', res, errBody);
  }
  const rows = await readJsonSafe(res);
  return Array.isArray(rows) ? rows.map(mapRow) : [];
}

async function fetchPlayerRow(config, nameNorm) {
  const rowQuery =
    `/rest/v1/merge_leaderboard` +
    `?select=display_name,score,updated_at,is_hidden` +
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
  // 最多取 LEADERBOARD_MAX_EXACT_RANK 行（低于 PostgREST 默认 1000 行上限），既封顶查询开销，满额即表示 999+
  const aheadQuery =
    `/rest/v1/merge_leaderboard?select=name_norm&is_hidden=eq.false&${filter}&limit=${LEADERBOARD_MAX_EXACT_RANK}`;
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
    score,
    updatedAt,
    rank,
  };
}

export async function handleMergeLeaderboardRequest(request, env, options) {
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

    // 数据库端 RPC 不执行 OpenCC 繁转简与词表侧去分隔符，提交前需先用服务端规则权威校验，RPC 校验仅作纵深防御
    if (await isBannedPlayerName(config, nameCheck.name)) {
      return jsonResponse({ error: 'invalid-name', reason: 'banned-word' }, 400);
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
      throw createUpstreamError('Supabase RPC failed', rpcRes, errBody);
    }

    const rpcRows = await readJsonSafe(rpcRes);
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
    return handleLeaderboardError('[merge-leaderboard]', err);
  }
}
