import {
  DEFAULT_SITE_CONFIG,
  SITE_CONFIG_KEY,
  sanitizeSiteConfig,
} from '../domain/siteConfig.js';
import {
  getSupabaseConfig,
  isMissingTableError,
  jsonResponse,
  readJsonSafe,
  supabaseFetch,
} from './supabaseClient.js';

const ALLOWED_METHODS_HEADERS = {
  Allow: 'GET, OPTIONS',
  'Cache-Control': 'no-store',
};

const PUBLIC_CACHE_HEADERS = {
  'Cache-Control': 'public, max-age=15, s-maxage=30, stale-while-revalidate=60',
  'CDN-Cache-Control': 'max-age=30',
};

const SHOW_STATE_CACHE_HEADERS = {
  'Cache-Control': 'public, max-age=0, s-maxage=1',
  'CDN-Cache-Control': 'max-age=1',
};

const SHOW_STATE_CACHE_TTL_MS = 1_000;

const showStateCache = {
  value: null,
  fetchedAt: 0,
  inFlight: null,
  version: 0,
};

export function updateNewYearShowCache(nextShow) {
  showStateCache.version += 1;
  showStateCache.inFlight = null;
  if (!nextShow || typeof nextShow !== 'object') {
    showStateCache.value = null;
    showStateCache.fetchedAt = 0;
    return;
  }
  const sanitized = sanitizeSiteConfig({ newYearShow: nextShow }).newYearShow;
  if (
    showStateCache.value &&
    showStateCache.value.runId === sanitized.runId &&
    showStateCache.value.peakPresence !== null &&
    (sanitized.peakPresence === null || showStateCache.value.peakPresence > sanitized.peakPresence)
  ) {
    showStateCache.value = {
      ...sanitized,
      peakPresence: showStateCache.value.peakPresence,
    };
  } else {
    showStateCache.value = sanitized;
  }
  showStateCache.fetchedAt = Date.now();
}

export async function fetchNewYearShowCached(config, { ttlMs = SHOW_STATE_CACHE_TTL_MS } = {}) {
  const now = Date.now();
  if (ttlMs > 0 && showStateCache.value && now - showStateCache.fetchedAt < ttlMs) {
    return showStateCache.value;
  }
  if (!showStateCache.inFlight) {
    const reqVersion = showStateCache.version;
    const requestPromise = fetchSiteConfigFromDb(config)
      .then((result) => {
        if (showStateCache.version === reqVersion) {
          showStateCache.value = result.config.newYearShow;
          showStateCache.fetchedAt = Date.now();
          return result.config.newYearShow;
        }
        return showStateCache.value ?? result.config.newYearShow;
      })
      .finally(() => {
        if (showStateCache.inFlight === requestPromise) {
          showStateCache.inFlight = null;
        }
      });
    showStateCache.inFlight = requestPromise;
  }
  return showStateCache.inFlight;
}

export async function fetchSiteConfigFromDb(config) {
  const query =
    `/rest/v1/site_config` +
    `?select=value,updated_at` +
    `&key=eq.${encodeURIComponent(SITE_CONFIG_KEY)}` +
    `&limit=1`;
  const res = await supabaseFetch(config, query);
  if (!res.ok) {
    const errBody = await readJsonSafe(res);
    if (isMissingTableError(res.status, errBody)) {
      return {
        config: DEFAULT_SITE_CONFIG,
        tableReady: false,
        updatedAt: null,
      };
    }
    throw new Error(`Supabase site_config query failed: ${res.status}`);
  }
  const rows = await readJsonSafe(res);
  const row = Array.isArray(rows) ? rows[0] : null;
  if (!row) {
    return {
      config: DEFAULT_SITE_CONFIG,
      tableReady: true,
      updatedAt: null,
    };
  }
  return {
    config: sanitizeSiteConfig(row.value),
    tableReady: true,
    updatedAt: row.updated_at ? String(row.updated_at) : null,
  };
}

export async function handleSiteConfigRequest(request, env) {
  const method = (request?.method || 'GET').toUpperCase();
  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: ALLOWED_METHODS_HEADERS });
  }
  if (method !== 'GET') {
    return new Response(null, { status: 405, headers: ALLOWED_METHODS_HEADERS });
  }

  const url = new URL(request.url);
  const isShowScope = url.searchParams.get('scope') === 'ny-show';

  const config = getSupabaseConfig(env);
  if (!config) {
    if (isShowScope) {
      return jsonResponse(
        { newYearShow: DEFAULT_SITE_CONFIG.newYearShow, serverNowMs: Date.now() },
        200,
        SHOW_STATE_CACHE_HEADERS,
      );
    }
    return jsonResponse(
      { config: DEFAULT_SITE_CONFIG, source: 'default', updatedAt: null },
      200,
      PUBLIC_CACHE_HEADERS,
    );
  }

  try {
    if (isShowScope) {
      // CDN 已承担 s-maxage=1 短缓存，跳过实例内存 TTL 避免叠加成 2s 旧窗口，同时保留 inFlight 合并防并发击穿
      const newYearShow = await fetchNewYearShowCached(config, { ttlMs: 0 });
      return jsonResponse(
        { newYearShow, serverNowMs: Date.now() },
        200,
        SHOW_STATE_CACHE_HEADERS,
      );
    }
    const result = await fetchSiteConfigFromDb(config);
    return jsonResponse(
      {
        config: result.config,
        source: result.tableReady && result.updatedAt ? 'remote' : 'default',
        updatedAt: result.updatedAt,
      },
      200,
      PUBLIC_CACHE_HEADERS,
    );
  } catch (err) {
    console.error('[site-config]', err);
    if (isShowScope) {
      if (showStateCache.value) {
        return jsonResponse(
          { newYearShow: showStateCache.value, serverNowMs: Date.now() },
          200,
          { 'Cache-Control': 'no-store' },
        );
      }
      return jsonResponse(
        { error: 'site-config-unavailable', serverNowMs: Date.now() },
        503,
        { 'Cache-Control': 'no-store' },
      );
    }
    return jsonResponse(
      { config: DEFAULT_SITE_CONFIG, source: 'default', updatedAt: null },
      200,
      { 'Cache-Control': 'no-store' },
    );
  }
}
