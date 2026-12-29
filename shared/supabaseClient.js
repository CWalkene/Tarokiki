const UPSTREAM_TIMEOUT_MS = 8000;

export const MAX_SCORE = 999999;

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
  'CDN-Cache-Control': 'no-store',
};

const ALLOWED_ORIGIN_HOSTS = new Set([
  'tarokiki.cn',
  'www.tarokiki.cn',
]);

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export function jsonResponse(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...JSON_HEADERS, ...extraHeaders },
  });
}

function getEnvAllowedOriginSet(env) {
  const raw = resolveEnvValue(env, 'ALLOWED_ORIGINS');
  if (!raw) return null;
  const exactOrigins = new Set();
  const exactHosts = new Set();
  for (const part of raw.split(',')) {
    const entry = part.trim();
    if (!entry || entry === '*') continue;
    if (entry.includes('://')) {
      try {
        const parsed = new URL(entry);
        if (parsed.origin !== 'null') {
          exactOrigins.add(parsed.origin);
        }
      } catch {
        // 忽略非法配置项
      }
    } else {
      exactHosts.add(entry.toLowerCase());
    }
  }
  if (exactOrigins.size === 0 && exactHosts.size === 0) return null;
  return { exactOrigins, exactHosts };
}

function isAllowedSourceHeader(rawSource, request, env) {
  let sourceUrl;
  try {
    sourceUrl = new URL(rawSource);
  } catch {
    return false;
  }
  if (sourceUrl.origin === 'null') return false;
  if (sourceUrl.protocol !== 'https:' && sourceUrl.protocol !== 'http:') return false;

  let reqUrl = null;
  try {
    reqUrl = request.url ? new URL(request.url) : null;
  } catch {
    reqUrl = null;
  }

  // 同源请求始终放行（覆盖主域名与本项目各预览部署域名的同源调用）
  if (reqUrl && sourceUrl.origin === reqUrl.origin) {
    return true;
  }

  // 仅当服务端本身运行在本地回环地址时才放行本地跨端口开发请求
  if (LOCAL_HOSTS.has(sourceUrl.hostname)) {
    return Boolean(reqUrl && LOCAL_HOSTS.has(reqUrl.hostname));
  }

  if (sourceUrl.protocol !== 'https:') {
    return false;
  }

  if (ALLOWED_ORIGIN_HOSTS.has(sourceUrl.hostname)) {
    return true;
  }

  const extra = getEnvAllowedOriginSet(env);
  if (extra) {
    if (extra.exactOrigins.has(sourceUrl.origin)) return true;
    if (extra.exactHosts.has(sourceUrl.hostname.toLowerCase())) return true;
  }

  return false;
}

export function isAllowedOrigin(request, env, options = {}) {
  const origin = request.headers.get('Origin');
  if (origin) {
    return isAllowedSourceHeader(origin, request, env);
  }
  if (options?.requireSource) {
    const referer = request.headers.get('Referer');
    return referer ? isAllowedSourceHeader(referer, request, env) : false;
  }
  return true;
}

export function hasJsonContentType(request) {
  const contentType = request?.headers?.get('Content-Type') || '';
  const mimeType = contentType.split(';', 1)[0].trim().toLowerCase();
  return mimeType === 'application/json';
}

const MISSING_IP_WARN_INTERVAL_MS = 10 * 60 * 1000;
const lastMissingIpWarnAt = {
  edgeone: 0,
  cloudflare: 0,
};
let lastPartialPgWarnAt = 0;

const responseTimers = new WeakMap();

export function clearResponseTimeout(res) {
  if (!res || typeof res !== 'object') return;
  const timer = responseTimers.get(res);
  if (timer !== undefined) {
    clearTimeout(timer);
    responseTimers.delete(res);
  }
}

export async function cancelResponseBody(res) {
  clearResponseTimeout(res);
  try {
    await res?.body?.cancel?.();
  } catch {
    // 忽略连接已关闭时的取消异常
  }
}

export function getClientIp(request, options = {}) {
  const headers = request?.headers;
  if (!headers) return 'unknown';
  const platform = options?.platform;
  let candidates;
  if (platform === 'edgeone') {
    // 仅信任平台覆写的真实 IP 头；缺失时保持 'unknown' 而非回退到可伪造头，确保 /api/admin 与 /api/backup 防爆破不降级
    candidates = [headers.get('EO-Connecting-IP')];
  } else if (platform === 'cloudflare') {
    candidates = [headers.get('CF-Connecting-IP')];
  } else {
    // 未显式指定平台时不盲信 CF-Connecting-IP 或 X-Forwarded-For 首段，避免跨平台伪造绕过限流
    candidates = [headers.get('EO-Connecting-IP'), headers.get('X-Real-IP')];
  }
  for (const raw of candidates) {
    const ip = typeof raw === 'string' ? raw.trim() : '';
    if (ip) {
      return ip.toLowerCase() === 'unknown' ? 'unknown' : ip.slice(0, 64);
    }
  }
  if (platform === 'edgeone' || platform === 'cloudflare') {
    const now = Date.now();
    if (now - lastMissingIpWarnAt[platform] >= MISSING_IP_WARN_INTERVAL_MS) {
      lastMissingIpWarnAt[platform] = now;
      const expectedHeader = platform === 'edgeone' ? 'EO-Connecting-IP' : 'CF-Connecting-IP';
      console.warn(
        `[supabaseClient] Missing ${expectedHeader} header on platform="${platform}"; falling back to "unknown" rate-limit bucket.`,
      );
    }
  }
  return 'unknown';
}

// 边缘单实例内存级滑动窗口限流（尽力而为，全局防护仍需配合 EdgeOne/Cloudflare 控制台规则）
export function createSlidingWindowLimiter({ maxRequests, windowMs, maxEntries = 2048 }) {
  const buckets = new Map();
  let lastPruneAt = 0;

  function pruneExpired(now) {
    const cutoff = now - windowMs;
    for (const [key, timestamps] of buckets) {
      let firstValid = 0;
      while (firstValid < timestamps.length && timestamps[firstValid] <= cutoff) {
        firstValid += 1;
      }
      if (firstValid >= timestamps.length) {
        buckets.delete(key);
      } else if (firstValid > 0) {
        buckets.set(key, timestamps.slice(firstValid));
      }
    }
    lastPruneAt = now;
  }

  function getActiveTimestamps(key, now) {
    if (now - lastPruneAt >= windowMs || buckets.size >= maxEntries) {
      pruneExpired(now);
    }
    const existing = buckets.get(key);
    if (!existing) return [];
    const cutoff = now - windowMs;
    let firstValid = 0;
    while (firstValid < existing.length && existing[firstValid] <= cutoff) {
      firstValid += 1;
    }
    if (firstValid >= existing.length) {
      buckets.delete(key);
      return [];
    }
    const active = firstValid > 0 ? existing.slice(firstValid) : existing;
    if (firstValid > 0) {
      buckets.set(key, active);
    }
    return active;
  }

  function saveTimestamps(key, timestamps) {
    if (!buckets.has(key) && buckets.size >= maxEntries) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey !== undefined) {
        buckets.delete(oldestKey);
      }
    }
    buckets.delete(key);
    buckets.set(key, timestamps);
  }

  function consume(key, now = Date.now()) {
    const active = getActiveTimestamps(key, now);
    if (active.length >= maxRequests) {
      const retryAfter = Math.max(1, Math.ceil((active[0] + windowMs - now) / 1000));
      return { allowed: false, retryAfter };
    }
    active.push(now);
    saveTimestamps(key, active);
    return { allowed: true, retryAfter: 0 };
  }

  function reset(key) {
    buckets.delete(key);
  }

  return { consume, reset };
}

export function resolveEnvValue(env, key) {
  if (env && typeof env[key] === 'string' && env[key].trim()) {
    return env[key].trim();
  }
  const procEnv = typeof globalThis !== 'undefined' ? globalThis.process?.env : undefined;
  if (procEnv && typeof procEnv[key] === 'string' && procEnv[key].trim()) {
    return procEnv[key].trim();
  }
  return '';
}

export function extractBearerToken(request) {
  const auth = request?.headers?.get('Authorization') || '';
  if (/^Bearer\s+/i.test(auth)) {
    return auth.replace(/^Bearer\s+/i, '').trim();
  }
  return '';
}

async function sha256Bytes(input) {
  const encoder = new TextEncoder();
  const data = encoder.encode(input);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
  return new Uint8Array(digest);
}

// 对两侧口令先做 SHA-256 摘要再恒定时间异或比较，避免长度与前缀时序泄漏
export async function verifySecretToken(provided, expected) {
  if (!provided || !expected) return false;
  if (globalThis.crypto?.subtle) {
    const [a, b] = await Promise.all([sha256Bytes(provided), sha256Bytes(expected)]);
    let diff = a.length ^ b.length;
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      diff |= a[i] ^ b[i];
    }
    return diff === 0;
  }
  let diff = provided.length ^ expected.length;
  const maxLen = Math.max(provided.length, expected.length);
  for (let i = 0; i < maxLen; i++) {
    diff |= (provided.charCodeAt(i) || 0) ^ (expected.charCodeAt(i) || 0);
  }
  return diff === 0;
}

export function normalizeRestBaseUrl(raw) {
  return String(raw ?? '')
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/rest\/v1$/i, '')
    .replace(/\/+$/, '');
}

export function getSupabaseConfig(env) {
  const pgUrl = normalizeRestBaseUrl(resolveEnvValue(env, 'TAROKIKI_PG_URL'));
  const pgSecret = resolveEnvValue(env, 'TAROKIKI_PG_SECRET_KEY');
  if (pgUrl && pgSecret) {
    return { url: pgUrl, secretKey: pgSecret, provider: 'edgeone' };
  }
  if ((pgUrl && !pgSecret) || (!pgUrl && pgSecret)) {
    const now = Date.now();
    if (now - lastPartialPgWarnAt >= MISSING_IP_WARN_INTERVAL_MS) {
      lastPartialPgWarnAt = now;
      console.warn(
        '[supabaseClient] Only one of TAROKIKI_PG_URL / TAROKIKI_PG_SECRET_KEY is configured; ignoring incomplete EdgeOne PG config.',
      );
    }
  }

  const supabaseUrl = normalizeRestBaseUrl(resolveEnvValue(env, 'SUPABASE_URL'));
  const supabaseSecret =
    resolveEnvValue(env, 'SUPABASE_SECRET_KEY') ||
    resolveEnvValue(env, 'SUPABASE_SERVICE_ROLE_KEY');
  if (supabaseUrl && supabaseSecret) {
    return { url: supabaseUrl, secretKey: supabaseSecret, provider: 'supabase' };
  }

  return null;
}

function buildSupabaseHeaders(secretKey, extra = {}) {
  const headers = {
    apikey: secretKey,
    Accept: 'application/json',
    'User-Agent': 'tarokiki-edge-api/1.0',
    ...extra,
  };
  // 新版 Supabase sb_secret_ 密钥仅走 apikey 头；EdgeOne sk_ 与旧版 JWT 密钥需携带 Bearer
  if (!secretKey.startsWith('sb_secret_')) {
    headers.Authorization = `Bearer ${secretKey}`;
  }
  return headers;
}

export async function supabaseFetch(config, path, init = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const res = await fetch(`${config.url}${path}`, {
      ...init,
      headers: buildSupabaseHeaders(config.secretKey, init.headers),
      signal: controller.signal,
    });
    // 保留定时器覆盖响应体读取全链路，由 readJsonSafe / cancelResponseBody / clearResponseTimeout 负责释放
    responseTimers.set(res, timer);
    return res;
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}

export async function readJsonSafe(res) {
  try {
    return await res.json();
  } catch {
    return null;
  } finally {
    clearResponseTimeout(res);
  }
}

export function parseContentRangeTotal(header) {
  if (!header) return null;
  const slashIdx = header.lastIndexOf('/');
  if (slashIdx < 0) return null;
  const total = Number.parseInt(header.slice(slashIdx + 1), 10);
  return Number.isFinite(total) && total >= 0 ? total : null;
}

export function isMissingTableError(status, errBody) {
  if (status === 404) return true;
  const code = String(errBody?.code ?? '');
  const msg = String(errBody?.message ?? '');
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    msg.includes('Could not find the table') ||
    msg.includes('does not exist')
  );
}

export function isMissingFunctionError(status, errBody) {
  if (status === 404) return true;
  const code = String(errBody?.code ?? '');
  const msg = String(errBody?.message ?? '');
  return (
    code === 'PGRST202' ||
    code === '42883' ||
    msg.includes('Could not find the function')
  );
}
