import {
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
const CLIENT_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;
const MAX_BODY_BYTES = 512;

const getRateLimiter = createSlidingWindowLimiter({
  maxRequests: 30,
  windowMs: 60 * 1000,
});
const postRateLimiter = createSlidingWindowLimiter({
  maxRequests: 15,
  windowMs: 60 * 1000,
});

const ALLOWED_METHODS_HEADERS = {
  Allow: 'GET, POST, OPTIONS',
  'Cache-Control': 'no-store',
};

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
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.floor(num);
}

async function fetchActiveCount(config) {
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
    const total = parseContentRangeTotal(res.headers.get('Content-Range'));
    return { ready: true, count: total ?? 0 };
  }
  if (!res.ok) {
    const errBody = await readJsonSafe(res);
    if (isMissingTableError(res.status, errBody)) {
      return { ready: false, count: null };
    }
    throw new Error(`Supabase ny_presence count failed: ${res.status} ${errBody?.code ?? ''}`.trim());
  }
  const total = parseContentRangeTotal(res.headers.get('Content-Range'));
  if (total !== null) {
    return { ready: true, count: total };
  }
  const rows = await readJsonSafe(res);
  return { ready: true, count: Array.isArray(rows) ? rows.length : null };
}

async function sendHeartbeat(config, clientId) {
  const res = await supabaseFetch(config, '/rest/v1/rpc/heartbeat_ny_presence', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      p_client_id: clientId,
      p_ttl_seconds: PRESENCE_TTL_SECONDS,
    }),
  });
  if (!res.ok) {
    const errBody = await readJsonSafe(res);
    if (isMissingTableError(res.status, errBody) || isMissingFunctionError(res.status, errBody)) {
      return { ready: false, count: null };
    }
    throw new Error(`Supabase heartbeat_ny_presence failed: ${res.status} ${errBody?.code ?? ''}`.trim());
  }
  const payload = await readJsonSafe(res);
  const count = parseOnlineCount(payload);
  return { ready: count !== null, count };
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
  const limiter = method === 'POST' ? postRateLimiter : getRateLimiter;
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
      const result = await fetchActiveCount(config);
      return jsonResponse({
        count: result.count,
        ttlSeconds: PRESENCE_TTL_SECONDS,
        ready: result.ready,
      });
    }

    const clientId = await readClientId(request);
    if (!clientId) {
      return jsonResponse({ error: '无效的客户端标识' }, 400);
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
