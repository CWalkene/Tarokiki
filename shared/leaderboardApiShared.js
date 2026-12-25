import { fetchAllBannedWordsCached } from './bannedWords.js';
import { validatePlayerName } from './playerNameGuard.js';
import { matchBannedWordsServer } from './serverWordFilter.js';
import { fetchSiteConfigFromDb } from './siteConfigApi.js';
import {
  createSlidingWindowLimiter,
  hasJsonContentType,
  isAllowedOrigin,
  jsonResponse,
} from './supabaseClient.js';

export const LEADERBOARD_TOP_LIMIT = 100;
export const LEADERBOARD_MAX_EXACT_RANK = 999;

export const ALLOWED_METHODS_HEADERS = {
  Allow: 'GET, POST, OPTIONS',
  'Cache-Control': 'no-store',
};

export function createLeaderboardRateLimiters() {
  return {
    getRateLimiter: createSlidingWindowLimiter({
      maxRequests: 30,
      windowMs: 60 * 1000,
    }),
    postRateLimiter: createSlidingWindowLimiter({
      maxRequests: 10,
      windowMs: 60 * 1000,
    }),
  };
}

export function consumeRateLimit(limiter, clientIp) {
  const rate = limiter.consume(clientIp);
  if (!rate.allowed) {
    return jsonResponse(
      { error: 'rate-limited', retryAfter: rate.retryAfter },
      429,
      { 'Retry-After': String(rate.retryAfter) },
    );
  }
  return null;
}

export function checkLeaderboardMethod(request) {
  const method = (request?.method || 'GET').toUpperCase();
  if (method === 'OPTIONS') {
    return { response: new Response(null, { status: 204, headers: ALLOWED_METHODS_HEADERS }) };
  }
  if (method !== 'GET' && method !== 'POST') {
    return { response: new Response(null, { status: 405, headers: ALLOWED_METHODS_HEADERS }) };
  }
  return { method };
}

export function createUpstreamError(label, res, errBody) {
  const detail = `${res.status} ${errBody?.code ?? ''} ${errBody?.message ?? ''}`.trim();
  return new Error(`${label}: ${detail}`);
}

export function normalizeRankForClient(rawRank) {
  if (rawRank === null || rawRank === undefined) return null;
  const num = Number(rawRank);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.min(Math.floor(num), LEADERBOARD_MAX_EXACT_RANK + 1);
}

export async function fetchLeaderboardMode(config) {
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

export async function isBannedPlayerName(config, displayName) {
  const wordsResult = await fetchAllBannedWordsCached(config);
  return (
    wordsResult.tableReady &&
    matchBannedWordsServer(displayName, wordsResult.items).length > 0
  );
}

export async function handleValidateName(config, displayName) {
  if (await isBannedPlayerName(config, displayName)) {
    return jsonResponse({ error: 'invalid-name', reason: 'banned-word' }, 400);
  }
  return jsonResponse({ ok: true, name: displayName }, 200);
}

export async function prepareLeaderboardPost(request, env, postRateLimiter, clientIp) {
  if (!isAllowedOrigin(request, env, { requireSource: true })) {
    return { response: jsonResponse({ error: 'forbidden-origin' }, 403) };
  }

  if (!hasJsonContentType(request)) {
    return { response: jsonResponse({ error: 'unsupported-media-type' }, 415) };
  }

  const rateResponse = consumeRateLimit(postRateLimiter, clientIp);
  if (rateResponse) {
    return { response: rateResponse };
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return { response: jsonResponse({ error: 'invalid-json' }, 400) };
  }

  const nameCheck = validatePlayerName(body?.name);
  if (!nameCheck.ok) {
    return { response: jsonResponse({ error: 'invalid-name', reason: nameCheck.reason }, 400) };
  }

  return { body, nameCheck };
}

export function handleLeaderboardError(tag, err) {
  console.error(tag, err);
  // 对外只返回通用错误码，避免暴露上游状态码与数据库内部错误码
  return jsonResponse({ error: 'upstream-error' }, 502);
}
