import { SITE_CONFIG_KEY } from './siteConfig.js';
import {
  fetchNewYearShowCached,
  updateNewYearShowCache,
} from './siteConfigApi.js';
import {
  cancelResponseBody,
  createSlidingWindowLimiter,
  getClientIp,
  getSupabaseConfig,
  hasJsonContentType,
  isAllowedOrigin,
  isMissingFunctionError,
  isMissingTableError,
  jsonResponse,
  parseContentRangeTotal,
  readJsonSafe,
  supabaseFetch,
} from './supabaseClient.js';

export const PRESENCE_TTL_SECONDS = 100;
const COUNT_CACHE_TTL_MS = 15 * 1000;
const PEAK_RECORD_WINDOW_MS = 10 * 60 * 1000;
const MISSING_PEAK_RPC_WARN_INTERVAL_MS = 10 * 60 * 1000;
const CLIENT_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;
const MAX_BODY_BYTES = 512;

// 放宽单 IP 额度以容纳宿舍/校园网等共享 NAT 并发心跳，并对 POST 叠加按 clientId 的细粒度防刷
const getRateLimiter = createSlidingWindowLimiter({
  maxRequests: 300,
  windowMs: 60 * 1000,
  maxEntries: 8192,
});
const postRateLimiter = createSlidingWindowLimiter({
  maxRequests: 600,
  windowMs: 60 * 1000,
  maxEntries: 8192,
});
// 平台未携带可信 IP 头（落入 'unknown'）时使用独立宽松共享桶，避免公开心跳接口误伤全站
const unknownGetRateLimiter = createSlidingWindowLimiter({
  maxRequests: 1200,
  windowMs: 60 * 1000,
  maxEntries: 4,
});
const unknownPostRateLimiter = createSlidingWindowLimiter({
  maxRequests: 3000,
  windowMs: 60 * 1000,
  maxEntries: 4,
});
const clientPostRateLimiter = createSlidingWindowLimiter({
  maxRequests: 12,
  windowMs: 60 * 1000,
  maxEntries: 8192,
});

let lastMissingPeakRpcWarnAt = 0;

const ALLOWED_METHODS_HEADERS = {
  Allow: 'GET, POST, OPTIONS',
  'Cache-Control': 'no-store',
};

const GET_CACHE_HEADERS = {
  'Cache-Control': 'public, max-age=5, s-maxage=10',
  'CDN-Cache-Control': 'max-age=10',
};

// 实例内短缓存活跃人数并合并并发 COUNT 查询，避免数千人同时心跳时反复扫索引
const countCache = {
  value: null,
  fetchedAt: 0,
  inFlight: null,
  refreshPending: false,
};

function getFreshCachedCount(now = Date.now()) {
  if (countCache.value !== null && now - countCache.fetchedAt < COUNT_CACHE_TTL_MS) {
    return countCache.value;
  }
  return null;
}

function updateCachedCount(count) {
  if (typeof count === 'number' && Number.isFinite(count) && count >= 0) {
    countCache.value = Math.floor(count);
    countCache.fetchedAt = Date.now();
  }
}

function parsePeakPresence(payload) {
  const raw = Array.isArray(payload)
    ? payload[0]?.peak_presence ?? payload[0]
    : payload?.peak_presence ?? payload;
  if (raw === null || raw === undefined) return null;
  const num = Number(raw);
  if (!Number.isSafeInteger(num) || num < 2 || num > 999_999) return null;
  return num;
}

async function recordPeakPresenceIfNeeded(config, count) {
  if (!Number.isSafeInteger(count) || count < 2) return;
  try {
    const show = await fetchNewYearShowCached(config);
    if (!show || show.triggerAtMs === null || show.runId <= 0) return;
    const now = Date.now();
    if (now < show.triggerAtMs || now > show.triggerAtMs + PEAK_RECORD_WINDOW_MS) return;
    if (show.peakPresence !== null && count <= show.peakPresence) return;

    const rpcRes = await supabaseFetch(config, '/rest/v1/rpc/update_ny_show_peak_presence', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        p_config_key: SITE_CONFIG_KEY,
        p_run_id: show.runId,
        p_count: count,
      }),
    });

    if (rpcRes.ok) {
      const peak = parsePeakPresence(await readJsonSafe(rpcRes));
      if (peak !== null) {
        updateNewYearShowCache({ ...show, peakPresence: peak });
      }
      return;
    }

    const errBody = await readJsonSafe(rpcRes);
    if (!isMissingFunctionError(rpcRes.status, errBody)) {
      return;
    }

    // PostgREST 不支持局部 jsonb_set PATCH；无原子 RPC 时跳过持久化，避免整对象覆写管理员配置
    if (now - lastMissingPeakRpcWarnAt >= MISSING_PEAK_RPC_WARN_INTERVAL_MS) {
      lastMissingPeakRpcWarnAt = now;
      console.warn(
        '[ny-presence] missing RPC update_ny_show_peak_presence; skipping peak persistence to avoid overwriting site_config. Run scripts/postgres-schema-init-01.sql to enable atomic updates.',
      );
    }
  } catch (err) {
    console.error('[ny-presence] peak update failed:', err);
  }
}

export function isValidPresenceClientId(value) {
  return typeof value === 'string' && CLIENT_ID_RE.test(value.trim());
}

async function readClientId(request) {
  try {
    const rawText = await request.text();
    if (!rawText || rawText.length > MAX_BODY_BYTES) return null;
    const body = JSON.parse(rawText);
    const rawId = typeof body?.clientId === 'string' ? body.clientId.trim() : '';
    return CLIENT_ID_RE.test(rawId) ? rawId : null;
  } catch {
    return null;
  }
}

function parseOnlineCount(payload) {
  const raw = Array.isArray(payload)
    ? payload[0]?.online_count ?? payload[0]
    : payload?.online_count ?? payload;
  if (raw === null || raw === undefined) return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.floor(num);
}

async function countActiveRowsByPagination(config, cutoffIso) {
  const pageSize = 500;
  const maxRows = 50000;
  let totalCount = 0;
  for (let offset = 0; offset < maxRows; offset += pageSize) {
    const pageQuery =
      `/rest/v1/ny_presence` +
      `?select=client_id` +
      `&last_seen_at=gte.${encodeURIComponent(cutoffIso)}` +
      `&order=client_id.asc` +
      `&limit=${pageSize}&offset=${offset}`;
    const pageRes = await supabaseFetch(config, pageQuery);
    if (!pageRes.ok) {
      const errBody = await readJsonSafe(pageRes);
      if (isMissingTableError(pageRes.status, errBody)) {
        return { ready: false, count: null };
      }
      throw new Error(
        `Supabase ny_presence pagination count failed: ${pageRes.status} ${errBody?.code ?? ''}`.trim(),
      );
    }
    const rows = await readJsonSafe(pageRes);
    if (!Array.isArray(rows)) {
      throw new Error('Supabase ny_presence pagination count returned invalid payload');
    }
    totalCount += rows.length;
    if (rows.length < pageSize) {
      break;
    }
  }
  return { ready: true, count: totalCount };
}

async function fetchActiveCountFromDb(config) {
  const cutoffIso = new Date(Date.now() - PRESENCE_TTL_SECONDS * 1000).toISOString();
  const query =
    `/rest/v1/ny_presence` +
    `?select=client_id` +
    `&last_seen_at=gte.${encodeURIComponent(cutoffIso)}` +
    `&limit=1`;
  const res = await supabaseFetch(config, query, {
    headers: {
      Prefer: 'count=exact',
    },
  });
  if (res.status === 416) {
    const total = parseContentRangeTotal(res.headers.get('Content-Range')) ?? 0;
    await cancelResponseBody(res);
    updateCachedCount(total);
    return { ready: true, count: total };
  }
  if (!res.ok) {
    const errBody = await readJsonSafe(res);
    if (isMissingTableError(res.status, errBody)) {
      return { ready: false, count: null };
    }
    throw new Error(`Supabase ny_presence count failed: ${res.status} ${errBody?.code ?? ''}`.trim());
  }
  const total = parseContentRangeTotal(res.headers.get('Content-Range'));
  await cancelResponseBody(res);
  if (total !== null) {
    updateCachedCount(total);
    await recordPeakPresenceIfNeeded(config, total);
    return { ready: true, count: total };
  }
  // Content-Range 缺失时不能直接用 limit=1 响应的 rows.length 当总数，改为按 client_id 分页计数
  const fallback = await countActiveRowsByPagination(config, cutoffIso);
  if (fallback.ready && fallback.count !== null) {
    updateCachedCount(fallback.count);
    await recordPeakPresenceIfNeeded(config, fallback.count);
  }
  return fallback;
}

async function fetchActiveCountCached(config) {
  const cached = getFreshCachedCount();
  if (cached !== null) {
    return { ready: true, count: cached };
  }
  if (!countCache.inFlight) {
    countCache.inFlight = fetchActiveCountFromDb(config).finally(() => {
      countCache.inFlight = null;
    });
  }
  return countCache.inFlight;
}

async function callHeartbeatRpc(config, body) {
  return supabaseFetch(config, '/rest/v1/rpc/heartbeat_ny_presence', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}

async function sendHeartbeat(config, clientId) {
  const cached = getFreshCachedCount();
  const shouldRefreshCount = cached === null && !countCache.inFlight && !countCache.refreshPending;
  if (shouldRefreshCount) {
    countCache.refreshPending = true;
  }

  let res;
  try {
    res = await callHeartbeatRpc(config, {
      p_client_id: clientId,
      p_ttl_seconds: PRESENCE_TTL_SECONDS,
      p_include_count: shouldRefreshCount,
    });
    if (!res.ok) {
      const errBody = await readJsonSafe(res);
      // 兼容尚未更新为 3 参数签名函数的数据库实例
      if (errBody?.code === 'PGRST202' || errBody?.code === '42883') {
        res = await callHeartbeatRpc(config, {
          p_client_id: clientId,
          p_ttl_seconds: PRESENCE_TTL_SECONDS,
        });
        if (!res.ok) {
          const fallbackErr = await readJsonSafe(res);
          if (isMissingTableError(res.status, fallbackErr) || isMissingFunctionError(res.status, fallbackErr)) {
            return { ready: false, count: null };
          }
          throw new Error(`Supabase heartbeat_ny_presence failed: ${res.status} ${fallbackErr?.code ?? ''}`.trim());
        }
      } else if (isMissingTableError(res.status, errBody) || isMissingFunctionError(res.status, errBody)) {
        return { ready: false, count: null };
      } else {
        throw new Error(`Supabase heartbeat_ny_presence failed: ${res.status} ${errBody?.code ?? ''}`.trim());
      }
    }

    const payload = await readJsonSafe(res);
    const freshCount = parseOnlineCount(payload);
    if (freshCount !== null) {
      updateCachedCount(freshCount);
      await recordPeakPresenceIfNeeded(config, freshCount);
      return { ready: true, count: freshCount };
    }
  } finally {
    if (shouldRefreshCount) {
      countCache.refreshPending = false;
    }
  }

  if (countCache.value !== null) {
    return { ready: true, count: countCache.value };
  }

  if (countCache.inFlight) {
    return countCache.inFlight;
  }

  return fetchActiveCountCached(config);
}

export async function handleNyPresenceRequest(request, env, options = {}) {
  const method = (request?.method || 'GET').toUpperCase();
  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: ALLOWED_METHODS_HEADERS });
  }
  if (method !== 'GET' && method !== 'POST') {
    return new Response(null, { status: 405, headers: ALLOWED_METHODS_HEADERS });
  }

  const clientIp = getClientIp(request, options);
  const isUnknownIp = clientIp === 'unknown';
  const limiter = method === 'POST'
    ? (isUnknownIp ? unknownPostRateLimiter : postRateLimiter)
    : (isUnknownIp ? unknownGetRateLimiter : getRateLimiter);
  const limit = limiter.consume(`${method}:${clientIp}`);
  if (!limit.allowed) {
    return jsonResponse(
      { error: '请求过于频繁，请稍后再试', count: null, ready: false },
      429,
      { 'Retry-After': String(limit.retryAfter) },
    );
  }

  if (method === 'POST') {
    if (!isAllowedOrigin(request, env, { requireSource: true })) {
      return jsonResponse({ error: '不允许的请求来源' }, 403);
    }
    if (!hasJsonContentType(request)) {
      return jsonResponse({ error: '请求格式错误' }, 415);
    }
  }

  const config = getSupabaseConfig(env);
  if (!config) {
    return jsonResponse({ count: null, ttlSeconds: PRESENCE_TTL_SECONDS, ready: false });
  }

  try {
    if (method === 'GET') {
      const result = await fetchActiveCountCached(config);
      return jsonResponse(
        {
          count: result.count,
          ttlSeconds: PRESENCE_TTL_SECONDS,
          ready: result.ready,
        },
        200,
        result.ready ? GET_CACHE_HEADERS : undefined,
      );
    }

    const clientId = await readClientId(request);
    if (!clientId) {
      return jsonResponse({ error: '无效的客户端标识' }, 400);
    }

    const clientLimit = clientPostRateLimiter.consume(`CID:${clientId}`);
    if (!clientLimit.allowed) {
      return jsonResponse(
        { error: '请求过于频繁，请稍后再试', count: null, ready: false },
        429,
        { 'Retry-After': String(clientLimit.retryAfter) },
      );
    }

    const result = await sendHeartbeat(config, clientId);
    return jsonResponse({
      count: result.count,
      ttlSeconds: PRESENCE_TTL_SECONDS,
      ready: result.ready,
    });
  } catch (err) {
    console.error('[ny-presence]', err);
    return jsonResponse({ count: null, ttlSeconds: PRESENCE_TTL_SECONDS, ready: false });
  }
}
