import { validatePlayerName } from '../domain/playerNameGuard.js';
import { fetchAllBannedWordsCached } from './bannedWordsStore.js';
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
const MAX_POST_BODY_BYTES = 1024;
const MODE_CACHE_TTL_MS = 10 * 1000;

const modeCache = {
  key: '',
  value: 'open',
  fetchedAt: 0,
  inFlight: null,
  inFlightKey: '',
};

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
  const cacheKey = String(config?.url ?? '');
  const now = Date.now();
  if (modeCache.key === cacheKey && now - modeCache.fetchedAt < MODE_CACHE_TTL_MS) {
    return modeCache.value;
  }
  if (modeCache.inFlight && modeCache.inFlightKey === cacheKey) {
    return modeCache.inFlight;
  }
  const requestPromise = (async () => {
    try {
      const result = await fetchSiteConfigFromDb(config);
      const rawMode = result.config?.leaderboard?.mode;
      const mode = rawMode === 'readonly' || rawMode === 'hidden' ? rawMode : 'open';
      modeCache.key = cacheKey;
      modeCache.value = mode;
      modeCache.fetchedAt = Date.now();
      return mode;
    } catch {
      // 动态配置异常时不阻断主流程，且不缓存失败状态
      return 'open';
    } finally {
      if (modeCache.inFlight === requestPromise) {
        modeCache.inFlight = null;
        modeCache.inFlightKey = '';
      }
    }
  })();
  modeCache.inFlight = requestPromise;
  modeCache.inFlightKey = cacheKey;
  return requestPromise;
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

async function readBodyTextWithLimit(request, maxBytes) {
  const contentLength = request?.headers?.get('Content-Length');
  if (contentLength) {
    const parsedLen = Number.parseInt(contentLength, 10);
    if (Number.isFinite(parsedLen) && parsedLen > maxBytes) {
      return { tooLarge: true, text: '' };
    }
  }

  const reader = request?.body?.getReader?.();
  if (!reader) {
    const text = await request.text();
    const byteLength = new TextEncoder().encode(text).byteLength;
    return byteLength > maxBytes ? { tooLarge: true, text: '' } : { tooLarge: false, text };
  }

  const chunks = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = value instanceof Uint8Array ? value : new Uint8Array(value);
      totalBytes += chunk.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        return { tooLarge: true, text: '' };
      }
      chunks.push(chunk);
    }
  } finally {
    reader.releaseLock?.();
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { tooLarge: false, text: new TextDecoder('utf-8').decode(merged) };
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
    const { tooLarge, text } = await readBodyTextWithLimit(request, MAX_POST_BODY_BYTES);
    if (tooLarge) {
      return { response: jsonResponse({ error: 'payload-too-large' }, 413) };
    }
    body = JSON.parse(text);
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
