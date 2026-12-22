import {
  createSlidingWindowLimiter,
  extractBearerToken,
  getClientIp,
  jsonResponse,
  normalizeRestBaseUrl,
  resolveEnvValue,
  verifySecretToken,
} from './supabaseClient.js';

const DEFAULT_TIMEOUT_MS = 12000;
const PAGE_SIZE = 500;
const UPSERT_BATCH_SIZE = 500;
const MAX_RETRIES = 3;

const ALLOWED_METHODS_HEADERS = {
  Allow: 'POST',
  'Cache-Control': 'no-store',
};

const backupAuthFailLimiter = createSlidingWindowLimiter({
  maxRequests: 5,
  windowMs: 10 * 60 * 1000,
});

const TABLES = [
  {
    name: 'merge_leaderboard',
    pk: ['name_norm'],
    columns: ['name_norm', 'display_name', 'score', 'is_hidden', 'updated_at'],
    order: 'name_norm.asc',
  },
  {
    name: 'sweeper_leaderboard',
    pk: ['difficulty', 'name_norm'],
    columns: [
      'difficulty',
      'name_norm',
      'display_name',
      'elapsed_seconds',
      'is_hidden',
      'updated_at',
    ],
    order: 'difficulty.asc,name_norm.asc',
  },
  {
    name: 'merge_banned_words',
    pk: ['word'],
    columns: ['word', 'category', 'exact_only', 'created_at'],
    order: 'word.asc',
  },
  {
    name: 'site_config',
    pk: ['key'],
    columns: ['key', 'value', 'updated_at'],
    order: 'key.asc',
  },
];

function buildHeaders(secretKey, extra = {}) {
  const headers = {
    apikey: secretKey,
    Accept: 'application/json',
    'User-Agent': 'tarokiki-db-backup/1.0',
    ...extra,
  };
  if (!secretKey.startsWith('sb_secret_')) {
    headers.Authorization = `Bearer ${secretKey}`;
  }
  return headers;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableStatus(status) {
  return status === 429 || (status >= 500 && status <= 599);
}

async function readErrorSummary(res) {
  try {
    const text = await res.text();
    if (!text) return '';
    try {
      const json = JSON.parse(text);
      const code = json?.code ? String(json.code) : '';
      const message = json?.message ? String(json.message).slice(0, 180) : '';
      return [code, message].filter(Boolean).join(' ');
    } catch {
      return text.slice(0, 180);
    }
  } catch {
    return '';
  }
}

async function pgFetch(config, path, init, contextLabel, timeoutMs, onLog) {
  let lastError = null;
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${config.url}${path}`, {
        ...init,
        headers: buildHeaders(config.secretKey, init.headers),
        signal: controller.signal,
      });
      if (res.ok || !isRetryableStatus(res.status) || attempt === MAX_RETRIES) {
        return res;
      }
      const retryDelay = attempt * 1000;
      onLog?.(
        `[backup] ${contextLabel} 返回 HTTP ${res.status}，${retryDelay}ms 后第 ${attempt + 1} 次重试`,
        'warn',
      );
      await sleep(retryDelay);
    } catch (err) {
      lastError = err;
      if (attempt === MAX_RETRIES) {
        throw err;
      }
      const retryDelay = attempt * 1000;
      onLog?.(
        `[backup] ${contextLabel} 请求异常（${err?.name || 'Error'}），${retryDelay}ms 后第 ${attempt + 1} 次重试`,
        'warn',
      );
      await sleep(retryDelay);
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError ?? new Error(`${contextLabel} 请求失败`);
}

async function fetchAllRows(config, table, selectCols, label, timeoutMs, onLog) {
  const rows = [];
  const select = selectCols.join(',');
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const path = `/rest/v1/${table.name}?select=${encodeURIComponent(select)}&order=${encodeURIComponent(table.order)}&limit=${PAGE_SIZE}&offset=${offset}`;
    const res = await pgFetch(
      config,
      path,
      { method: 'GET' },
      `${label} SELECT ${table.name}`,
      timeoutMs,
      onLog,
    );
    if (!res.ok) {
      const detail = await readErrorSummary(res);
      throw new Error(
        `${label} 读取表 ${table.name} 失败：HTTP ${res.status}${detail ? ` (${detail})` : ''}`,
      );
    }
    const batch = await res.json();
    if (!Array.isArray(batch)) {
      throw new Error(`${label} 读取表 ${table.name} 返回非数组载荷`);
    }
    for (const row of batch) {
      rows.push(row);
    }
    if (batch.length < PAGE_SIZE) {
      break;
    }
  }
  return rows;
}

function makeKey(row, pkCols) {
  return JSON.stringify(pkCols.map((col) => row[col]));
}

function pickColumns(row, columns) {
  const picked = {};
  for (const col of columns) {
    if (Object.prototype.hasOwnProperty.call(row, col)) {
      picked[col] = row[col];
    }
  }
  return picked;
}

async function upsertRows(target, table, rows, timeoutMs, onLog) {
  if (rows.length === 0) return 0;
  const conflictTarget = table.pk.join(',');
  let upserted = 0;
  for (let i = 0; i < rows.length; i += UPSERT_BATCH_SIZE) {
    const batch = rows
      .slice(i, i + UPSERT_BATCH_SIZE)
      .map((row) => pickColumns(row, table.columns));
    const path = `/rest/v1/${table.name}?on_conflict=${encodeURIComponent(conflictTarget)}`;
    const res = await pgFetch(
      target,
      path,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=minimal',
        },
        body: JSON.stringify(batch),
      },
      `Supabase UPSERT ${table.name}`,
      timeoutMs,
      onLog,
    );
    if (!res.ok) {
      const detail = await readErrorSummary(res);
      throw new Error(
        `Supabase 写入表 ${table.name} 失败：HTTP ${res.status}${detail ? ` (${detail})` : ''}`,
      );
    }
    upserted += batch.length;
  }
  return upserted;
}

async function deleteStaleRows(target, table, staleRows, timeoutMs, onLog) {
  let deleted = 0;
  for (const row of staleRows) {
    const filters = table.pk
      .map((col) => `${encodeURIComponent(col)}=eq.${encodeURIComponent(String(row[col]))}`)
      .join('&');
    const path = `/rest/v1/${table.name}?${filters}`;
    const res = await pgFetch(
      target,
      path,
      { method: 'DELETE', headers: { Prefer: 'return=minimal' } },
      `Supabase DELETE ${table.name}`,
      timeoutMs,
      onLog,
    );
    if (!res.ok) {
      const detail = await readErrorSummary(res);
      throw new Error(
        `Supabase 清理表 ${table.name} 过期记录失败：HTTP ${res.status}${detail ? ` (${detail})` : ''}`,
      );
    }
    deleted += 1;
  }
  return deleted;
}

export function getBackupConfigs(env) {
  const sourceUrl = normalizeRestBaseUrl(resolveEnvValue(env, 'TAROKIKI_PG_URL'));
  const sourceKey = resolveEnvValue(env, 'TAROKIKI_PG_SECRET_KEY');
  const targetUrl = normalizeRestBaseUrl(resolveEnvValue(env, 'SUPABASE_URL'));
  const targetKey =
    resolveEnvValue(env, 'SUPABASE_SECRET_KEY') ||
    resolveEnvValue(env, 'SUPABASE_SERVICE_ROLE_KEY');

  const missing = [];
  if (!sourceUrl) missing.push('TAROKIKI_PG_URL');
  if (!sourceKey) missing.push('TAROKIKI_PG_SECRET_KEY');
  if (!targetUrl) missing.push('SUPABASE_URL');
  if (!targetKey) missing.push('SUPABASE_SECRET_KEY / SUPABASE_SERVICE_ROLE_KEY');

  if (missing.length > 0) {
    return { ok: false, error: 'backup-env-missing', missing };
  }

  if (sourceUrl === targetUrl) {
    return { ok: false, error: 'backup-same-database' };
  }

  return {
    ok: true,
    source: { url: sourceUrl, secretKey: sourceKey },
    target: { url: targetUrl, secretKey: targetKey },
  };
}

async function syncTable(source, target, table, options) {
  const { timeoutMs, onLog } = options;
  const [sourceRows, targetKeys] = await Promise.all([
    fetchAllRows(source, table, table.columns, 'EdgeOne', timeoutMs, onLog),
    options.noPrune
      ? Promise.resolve([])
      : fetchAllRows(target, table, table.pk, 'Supabase', timeoutMs, onLog),
  ]);
  const sourceKeySet = new Set(sourceRows.map((row) => makeKey(row, table.pk)));

  const staleRows = options.noPrune
    ? []
    : targetKeys.filter((row) => !sourceKeySet.has(makeKey(row, table.pk)));

  const guardTriggered =
    !options.noPrune &&
    sourceRows.length === 0 &&
    targetKeys.length > 0 &&
    !options.allowEmptyPrune;

  if (guardTriggered) {
    onLog?.(
      `[backup] 安全保护：源表 public.${table.name} 为空但目标表存在 ${targetKeys.length} 行，跳过清理`,
      'warn',
    );
  }

  if (options.dryRun) {
    return {
      name: table.name,
      sourceCount: sourceRows.length,
      upserted: 0,
      pruned: 0,
      note: guardTriggered
        ? `dry-run（拟更新 ${sourceRows.length}，跳过清空保护）`
        : `dry-run（拟更新 ${sourceRows.length}，拟清理 ${staleRows.length}）`,
    };
  }

  const upserted = await upsertRows(target, table, sourceRows, timeoutMs, onLog);
  const pruned = guardTriggered
    ? 0
    : await deleteStaleRows(target, table, staleRows, timeoutMs, onLog);

  return {
    name: table.name,
    sourceCount: sourceRows.length,
    upserted,
    pruned,
    note: guardTriggered ? '已同步（跳过清空保护）' : '成功',
  };
}

export async function runEdgeOneToSupabaseBackup(env, options = {}) {
  const cfg = getBackupConfigs(env);
  if (!cfg.ok) {
    const detail =
      cfg.error === 'backup-same-database'
        ? '源库（TAROKIKI_PG_URL）与目标库（SUPABASE_URL）地址相同，已中止备份'
        : `缺少必需环境变量：${cfg.missing.join(', ')}`;
    const err = new Error(detail);
    err.code = cfg.error;
    err.missing = cfg.missing;
    throw err;
  }

  const startedAt = Date.now();
  const normalizedOptions = {
    dryRun: Boolean(options.dryRun),
    noPrune: Boolean(options.noPrune),
    allowEmptyPrune: Boolean(options.allowEmptyPrune),
    timeoutMs: Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : DEFAULT_TIMEOUT_MS,
    onLog: typeof options.onLog === 'function' ? options.onLog : null,
  };

  normalizedOptions.onLog?.(
    `[backup] 开始执行 EdgeOne -> Supabase 备份（dryRun=${normalizedOptions.dryRun}, noPrune=${normalizedOptions.noPrune}）`,
    'info',
  );

  const tables = [];
  for (const table of TABLES) {
    const result = await syncTable(cfg.source, cfg.target, table, normalizedOptions);
    tables.push(result);
    normalizedOptions.onLog?.(
      `[backup] public.${result.name}: source=${result.sourceCount}, upserted=${result.upserted}, pruned=${result.pruned} (${result.note})`,
      'info',
    );
  }

  const summary = {
    ok: true,
    dryRun: normalizedOptions.dryRun,
    elapsedMs: Date.now() - startedAt,
    tables,
  };
  normalizedOptions.onLog?.(`[backup] 备份完成，总耗时 ${summary.elapsedMs} ms`, 'info');
  return summary;
}

async function parseBackupRequestOptions(request) {
  let dryRun = false;
  let noPrune = false;
  try {
    const url = new URL(request.url);
    dryRun = /^(1|true|yes)$/i.test(url.searchParams.get('dryRun') || '');
    noPrune = /^(1|true|yes)$/i.test(url.searchParams.get('noPrune') || '');
  } catch {
    // 忽略异常 URL 解析
  }

  const contentType = (request.headers.get('Content-Type') || '').toLowerCase();
  if (contentType.includes('application/json')) {
    try {
      const body = await request.json();
      if (body && typeof body === 'object' && !Array.isArray(body)) {
        if (typeof body.dryRun === 'boolean') dryRun = body.dryRun;
        if (typeof body.noPrune === 'boolean') noPrune = body.noPrune;
      }
    } catch {
      // 空 body 或非合法 JSON 按默认参数处理
    }
  }
  return { dryRun, noPrune };
}

export async function handleDbBackupRequest(request, env, options = {}) {
  const method = (request?.method || 'GET').toUpperCase();
  if (method !== 'POST') {
    return jsonResponse({ error: 'method-not-allowed' }, 405, ALLOWED_METHODS_HEADERS);
  }

  const expectedSecret = resolveEnvValue(env, 'BACKUP_CRON_SECRET');
  if (!expectedSecret) {
    return jsonResponse({ error: 'backup-unconfigured' }, 503);
  }

  const clientIp = getClientIp(request, options);
  const authRate = backupAuthFailLimiter.consume(clientIp);
  if (!authRate.allowed) {
    return jsonResponse(
      { error: 'rate-limited', retryAfter: authRate.retryAfter },
      429,
      { 'Retry-After': String(authRate.retryAfter) },
    );
  }

  const providedToken = extractBearerToken(request);
  const valid = await verifySecretToken(providedToken, expectedSecret);
  if (!valid) {
    return jsonResponse({ error: 'unauthorized' }, 401);
  }
  backupAuthFailLimiter.reset(clientIp);

  const reqOpts = await parseBackupRequestOptions(request);

  try {
    const summary = await runEdgeOneToSupabaseBackup(env, {
      dryRun: reqOpts.dryRun,
      noPrune: reqOpts.noPrune,
      // HTTP 入口禁止通过远端参数清空备份库
      allowEmptyPrune: false,
      timeoutMs: DEFAULT_TIMEOUT_MS,
      onLog: (msg, level) => {
        if (level === 'warn') console.warn(msg);
      },
    });
    return jsonResponse(summary, 200);
  } catch (err) {
    console.error('[db-backup]', err);
    if (err?.code === 'backup-env-missing' || err?.code === 'backup-same-database') {
      return jsonResponse({ ok: false, error: err.code, message: err.message }, 503);
    }
    return jsonResponse(
      {
        ok: false,
        error: 'backup-failed',
        message: err?.message ? String(err.message).slice(0, 240) : 'backup failed',
      },
      502,
    );
  }
}
