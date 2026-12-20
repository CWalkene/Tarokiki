import {
  DEFAULT_SITE_CONFIG,
  SITE_CONFIG_KEY,
  sanitizeSiteConfig,
} from './siteConfig.js';
import {
  getSupabaseConfig,
  isMissingTableError,
  jsonResponse,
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

export async function fetchSiteConfigFromDb(config) {
  const query =
    `/rest/v1/site_config` +
    `?select=value,updated_at` +
    `&key=eq.${encodeURIComponent(SITE_CONFIG_KEY)}` +
    `&limit=1`;
  const res = await supabaseFetch(config, query);
  if (!res.ok) {
    let errBody = null;
    try {
      errBody = await res.json();
    } catch {
      errBody = null;
    }
    if (isMissingTableError(res.status, errBody)) {
      return {
        config: DEFAULT_SITE_CONFIG,
        tableReady: false,
        updatedAt: null,
      };
    }
    throw new Error(`Supabase site_config query failed: ${res.status}`);
  }
  const rows = await res.json();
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

  const config = getSupabaseConfig(env);
  if (!config) {
    return jsonResponse(
      { config: DEFAULT_SITE_CONFIG, source: 'default', updatedAt: null },
      200,
      PUBLIC_CACHE_HEADERS,
    );
  }

  try {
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
    return jsonResponse(
      { config: DEFAULT_SITE_CONFIG, source: 'default', updatedAt: null },
      200,
      { 'Cache-Control': 'no-store' },
    );
  }
}
