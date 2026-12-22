import {
  createSlidingWindowLimiter,
  extractBearerToken,
  getClientIp,
  getSupabaseConfig,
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

const VALID_DIRECTIONS = new Set(['edgeone-to-supabase', 'supabase-to-edgeone']);
const VALID_MODES = new Set(['mirror', 'merge']);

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

async function fetchAllRows(config, table, selectCols, timeoutMs, onLog) {
  const rows = [];
  const select = selectCols.join(',');
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const path = `/rest/v1/${table.name}?select=${encodeURIComponent(select)}&order=${encodeURIComponent(table.order)}&limit=${PAGE_SIZE}&offset=${offset}`;
    const res = await pgFetch(
      config,
      path,
      { method: 'GET' },
      `${config.label} SELECT ${table.name}`,
      timeoutMs,
      onLog,
    );
    if (!res.ok) {
      const detail = await readErrorSummary(res);
      throw new Error(
        `${config.label} 读取表 ${table.name} 失败：HTTP ${res.status}${detail ? ` (${detail})` : ''}`,
      );
    }
    const batch = await res.json();
    if (!Array.isArray(batch)) {
      throw new Error(`${config.label} 读取表 ${table.name} 返回非数组载荷`);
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

function parseTimeMs(raw) {
  if (raw === null || raw === undefined || raw === '') return NaN;
  const ms = Date.parse(String(raw));
  return Number.isFinite(ms) ? ms : NaN;
}

function sameTimestamp(a, b) {
  const msA = parseTimeMs(a);
  const msB = parseTimeMs(b);
  if (Number.isFinite(msA) && Number.isFinite(msB)) {
    return msA === msB;
  }
  return String(a ?? '') === String(b ?? '');
}

function pickEarlierTimestamp(a, b) {
  const msA = parseTimeMs(a);
  const msB = parseTimeMs(b);
  if (Number.isFinite(msA) && Number.isFinite(msB)) {
    return msA < msB ? a : b;
  }
  if (Number.isFinite(msA)) return a;
  return b;
}

function mergeTableRow(tableName, sourceRow, targetRow) {
  if (tableName === 'merge_leaderboard') {
    const srcScore = Number(sourceRow.score ?? 0);
    const tgtScore = Number(targetRow.score ?? 0);
    const isHidden = Boolean(targetRow.is_hidden || sourceRow.is_hidden);
    const next =
      srcScore > tgtScore
        ? {
            name_norm: targetRow.name_norm,
            display_name: sourceRow.display_name,
            score: srcScore,
            is_hidden: isHidden,
            updated_at: sourceRow.updated_at,
          }
        : {
            name_norm: targetRow.name_norm,
            display_name: targetRow.display_name,
            score: tgtScore,
            is_hidden: isHidden,
            updated_at:
              srcScore === tgtScore
                ? pickEarlierTimestamp(sourceRow.updated_at, targetRow.updated_at)
                : targetRow.updated_at,
          };
    const changed =
      next.score !== tgtScore ||
      next.display_name !== targetRow.display_name ||
      next.is_hidden !== Boolean(targetRow.is_hidden) ||
      !sameTimestamp(next.updated_at, targetRow.updated_at);
    return { next, changed };
  }

  if (tableName === 'sweeper_leaderboard') {
    const srcTime = Number(sourceRow.elapsed_seconds ?? 0);
    const tgtTime = Number(targetRow.elapsed_seconds ?? 0);
    const isHidden = Boolean(targetRow.is_hidden || sourceRow.is_hidden);
    const next =
      srcTime < tgtTime
        ? {
            difficulty: targetRow.difficulty,
            name_norm: targetRow.name_norm,
            display_name: sourceRow.display_name,
            elapsed_seconds: srcTime,
            is_hidden: isHidden,
            updated_at: sourceRow.updated_at,
          }
        : {
            difficulty: targetRow.difficulty,
            name_norm: targetRow.name_norm,
            display_name: targetRow.display_name,
            elapsed_seconds: tgtTime,
            is_hidden: isHidden,
            updated_at:
              srcTime === tgtTime
                ? pickEarlierTimestamp(sourceRow.updated_at, targetRow.updated_at)
                : targetRow.updated_at,
          };
    const changed =
      next.elapsed_seconds !== tgtTime ||
      next.display_name !== targetRow.display_name ||
      next.is_hidden !== Boolean(targetRow.is_hidden) ||
      !sameTimestamp(next.updated_at, targetRow.updated_at);
    return { next, changed };
  }

  if (tableName === 'merge_banned_words') {
    return { next: targetRow, changed: false };
  }

  if (tableName === 'site_config') {
    const srcMs = parseTimeMs(sourceRow.updated_at);
    const tgtMs = parseTimeMs(targetRow.updated_at);
    if (Number.isFinite(srcMs) && (!Number.isFinite(tgtMs) || srcMs > tgtMs)) {
      return { next: sourceRow, changed: true };
    }
    return { next: targetRow, changed: false };
  }

  return { next: targetRow, changed: false };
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
      `${target.label} UPSERT ${table.name}`,
      timeoutMs,
      onLog,
    );
    if (!res.ok) {
      const detail = await readErrorSummary(res);
      throw new Error(
        `${target.label} 写入表 ${table.name} 失败：HTTP ${res.status}${detail ? ` (${detail})` : ''}`,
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
      `${target.label} DELETE ${table.name}`,
      timeoutMs,
      onLog,
    );
    if (!res.ok) {
      const detail = await readErrorSummary(res);
      throw new Error(
        `${target.label} 清理表 ${table.name} 过期记录失败：HTTP ${res.status}${detail ? ` (${detail})` : ''}`,
      );
    }
    deleted += 1;
  }
  return deleted;
}

export function getBackupConfigs(env, direction = 'edgeone-to-supabase') {
  const edgeoneUrl = normalizeRestBaseUrl(resolveEnvValue(env, 'TAROKIKI_PG_URL'));
  const edgeoneKey = resolveEnvValue(env, 'TAROKIKI_PG_SECRET_KEY');
  const supabaseUrl = normalizeRestBaseUrl(resolveEnvValue(env, 'SUPABASE_URL'));
  const supabaseKey =
    resolveEnvValue(env, 'SUPABASE_SECRET_KEY') ||
    resolveEnvValue(env, 'SUPABASE_SERVICE_ROLE_KEY');

  const missing = [];
  if (!edgeoneUrl) missing.push('TAROKIKI_PG_URL');
  if (!edgeoneKey) missing.push('TAROKIKI_PG_SECRET_KEY');
  if (!supabaseUrl) missing.push('SUPABASE_URL');
  if (!supabaseKey) missing.push('SUPABASE_SECRET_KEY / SUPABASE_SERVICE_ROLE_KEY');

  if (missing.length > 0) {
    return { ok: false, error: 'backup-env-missing', missing };
  }

  if (edgeoneUrl === supabaseUrl) {
    return { ok: false, error: 'backup-same-database' };
  }

  const edgeone = { url: edgeoneUrl, secretKey: edgeoneKey, label: 'EdgeOne' };
  const supabase = { url: supabaseUrl, secretKey: supabaseKey, label: 'Supabase' };

  return direction === 'supabase-to-edgeone'
    ? { ok: true, source: supabase, target: edgeone }
    : { ok: true, source: edgeone, target: supabase };
}

async function mirrorTable(source, target, table, options) {
  const { timeoutMs, onLog } = options;
  const [sourceRows, targetKeys] = await Promise.all([
    fetchAllRows(source, table, table.columns, timeoutMs, onLog),
    options.noPrune
      ? Promise.resolve([])
      : fetchAllRows(target, table, table.pk, timeoutMs, onLog),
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

async function mergeTable(source, target, table, options) {
  const { timeoutMs, onLog } = options;
  const [sourceRows, targetRows] = await Promise.all([
    fetchAllRows(source, table, table.columns, timeoutMs, onLog),
    fetchAllRows(target, table, table.columns, timeoutMs, onLog),
  ]);
  const targetMap = new Map(targetRows.map((row) => [makeKey(row, table.pk), row]));

  const toInsert = [];
  const toUpdate = [];
  for (const sourceRow of sourceRows) {
    const key = makeKey(sourceRow, table.pk);
    const targetRow = targetMap.get(key);
    if (!targetRow) {
      toInsert.push(sourceRow);
      continue;
    }
    const { next, changed } = mergeTableRow(table.name, sourceRow, targetRow);
    if (changed) {
      toUpdate.push(next);
    }
  }

  const toWrite = [...toInsert, ...toUpdate];
  if (options.dryRun) {
    return {
      name: table.name,
      sourceCount: sourceRows.length,
      targetCount: targetRows.length,
      inserted: 0,
      updated: 0,
      upserted: 0,
      pruned: 0,
      note: `dry-run（拟新增 ${toInsert.length}，拟更新 ${toUpdate.length}，不删除）`,
    };
  }

  const upserted = await upsertRows(target, table, toWrite, timeoutMs, onLog);
  return {
    name: table.name,
    sourceCount: sourceRows.length,
    targetCount: targetRows.length,
    inserted: toInsert.length,
    updated: toUpdate.length,
    upserted,
    pruned: 0,
    note: '合并成功（不删除）',
  };
}

export async function runEdgeOneToSupabaseBackup(env, options = {}) {
  const direction = options.direction || 'edgeone-to-supabase';
  const mode = options.mode || 'mirror';

  if (!VALID_DIRECTIONS.has(direction)) {
    const err = new Error(`不支持的同步方向：${direction}`);
    err.code = 'backup-invalid-option';
    throw err;
  }
  if (!VALID_MODES.has(mode)) {
    const err = new Error(`不支持的同步模式：${mode}`);
    err.code = 'backup-invalid-option';
    throw err;
  }

  const cfg = getBackupConfigs(env, direction);
  if (!cfg.ok) {
    const detail =
      cfg.error === 'backup-same-database'
        ? 'EdgeOne（TAROKIKI_PG_URL）与 Supabase（SUPABASE_URL）地址相同，已中止备份'
        : `缺少必需环境变量：${cfg.missing.join(', ')}`;
    const err = new Error(detail);
    err.code = cfg.error;
    err.missing = cfg.missing;
    throw err;
  }

  const startedAt = Date.now();
  const normalizedOptions = {
    direction,
    mode,
    dryRun: Boolean(options.dryRun),
    noPrune: mode === 'merge' ? true : Boolean(options.noPrune),
    allowEmptyPrune: Boolean(options.allowEmptyPrune),
    timeoutMs: Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : DEFAULT_TIMEOUT_MS,
    onLog: typeof options.onLog === 'function' ? options.onLog : null,
  };

  normalizedOptions.onLog?.(
    `[backup] 开始执行 ${cfg.source.label} -> ${cfg.target.label}（mode=${mode}, dryRun=${normalizedOptions.dryRun}, noPrune=${normalizedOptions.noPrune}）`,
    'info',
  );

  const tables = [];
  for (const table of TABLES) {
    const result =
      mode === 'merge'
        ? await mergeTable(cfg.source, cfg.target, table, normalizedOptions)
        : await mirrorTable(cfg.source, cfg.target, table, normalizedOptions);
    tables.push(result);
    normalizedOptions.onLog?.(
      mode === 'merge'
        ? `[backup] public.${result.name}: source=${result.sourceCount}, target=${result.targetCount}, inserted=${result.inserted}, updated=${result.updated} (${result.note})`
        : `[backup] public.${result.name}: source=${result.sourceCount}, upserted=${result.upserted}, pruned=${result.pruned} (${result.note})`,
      'info',
    );
  }

  const summary = {
    ok: true,
    direction,
    mode,
    dryRun: normalizedOptions.dryRun,
    elapsedMs: Date.now() - startedAt,
    tables,
  };
  normalizedOptions.onLog?.(`[backup] 任务完成，总耗时 ${summary.elapsedMs} ms`, 'info');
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

  // 故障切换期间主库不在 EdgeOne 时自动拒绝镜像备份，防止旧数据反向覆盖备用库
  const activeDb = getSupabaseConfig(env);
  if (!activeDb || activeDb.provider !== 'edgeone') {
    return jsonResponse(
      {
        ok: false,
        error: 'backup-paused-failover',
        activeProvider: activeDb?.provider ?? null,
        message: '当前主库不是 EdgeOne PostgreSQL，已自动暂停备份以防覆盖备用库数据',
      },
      409,
    );
  }

  const reqOpts = await parseBackupRequestOptions(request);

  try {
    const summary = await runEdgeOneToSupabaseBackup(env, {
      direction: 'edgeone-to-supabase',
      mode: 'mirror',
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
