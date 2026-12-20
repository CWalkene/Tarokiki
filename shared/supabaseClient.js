export const UPSTREAM_TIMEOUT_MS = 8000;

export const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
  'CDN-Cache-Control': 'no-store',
};

export const ALLOWED_ORIGIN_HOSTS = new Set([
  'tarokiki.cn',
  'www.tarokiki.cn',
  'localhost',
  '127.0.0.1',
]);

export const ALLOWED_ORIGIN_SUFFIXES = [
  '.edgeone.app',
  '.edgeone.dev',
  '.pages.dev',
  '.workers.dev',
];

export function jsonResponse(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...JSON_HEADERS, ...extraHeaders },
  });
}

export function isAllowedOrigin(request) {
  const origin = request.headers.get('Origin');
  if (!origin) return true;
  try {
    const { hostname } = new URL(origin);
    if (ALLOWED_ORIGIN_HOSTS.has(hostname)) return true;
    return ALLOWED_ORIGIN_SUFFIXES.some((suffix) => hostname.endsWith(suffix));
  } catch {
    return false;
  }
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

export function getSupabaseConfig(env) {
  const rawUrl = resolveEnvValue(env, 'SUPABASE_URL')
    .replace(/\/+$/, '')
    .replace(/\/rest\/v1$/i, '')
    .replace(/\/+$/, '');
  const secretKey =
    resolveEnvValue(env, 'SUPABASE_SECRET_KEY') ||
    resolveEnvValue(env, 'SUPABASE_SERVICE_ROLE_KEY');
  if (!rawUrl || !secretKey) return null;
  return { url: rawUrl, secretKey };
}

export function buildSupabaseHeaders(secretKey, extra = {}) {
  const headers = {
    apikey: secretKey,
    Accept: 'application/json',
    'User-Agent': 'tarokiki-edge-api/1.0',
    ...extra,
  };
  // 新版 sb_secret_ 密钥仅走 apikey 头；旧版 JWT service_role 密钥仍需 Bearer
  if (!secretKey.startsWith('sb_secret_')) {
    headers.Authorization = `Bearer ${secretKey}`;
  }
  return headers;
}

export async function supabaseFetch(config, path, init = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    return await fetch(`${config.url}${path}`, {
      ...init,
      headers: buildSupabaseHeaders(config.secretKey, init.headers),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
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
