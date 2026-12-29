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
const HTTP_REQUEST_TIMEOUT_MS = 8000;
const HTTP_DEADLINE_MS = 22000;
const HTTP_MAX_RETRIES = 2;
const PAGE_SIZE = 500;
const MAX_BACKUP_ROWS = 100000;
const UPSERT_BATCH_SIZE = 500;
const DELETE_BATCH_MAX_ITEMS = 50;
const DELETE_BATCH_MAX_URL_LEN = 3000;
const DELETE_CONCURRENCY = 5;
const MAX_RETRIES = 3;
const MASS_PRUNE_MIN_TARGET_ROWS = 20;
const MASS_PRUNE_MAX_RATIO = 0.5;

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
// 平台 IP 头缺失落入 'unknown' 时使用独立桶，避免未授权探测锁定真实定时备份
const backupUnknownAuthFailLimiter = createSlidingWindowLimiter({
  maxRequests: 20,
  windowMs: 10 * 60 * 1000,
  maxEntries: 4,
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
    name: 'pinball_leaderboard',
    pk: ['name_norm'],
    columns: ['name_norm', 'display_name', 'score', 'is_hidden', 'updated_at'],
    order: 'name_norm.asc',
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

async function cancelBodySafe(res) {
  try {
    await res?.body?.cancel?.();
  } catch {
    // 忽略连接已关闭时的取消异常
  }
}

function createTimeoutError(message) {
  const err = new Error(message);
  err.code = 'backup-timeout';
  return err;
}

function getAttemptTimeoutMs(options, contextLabel) {
  const baseTimeout = options.timeoutMs;
  if (!Number.isFinite(options.deadlineAt)) {
    return baseTimeout;
  }
  const remaining = options.deadlineAt - Date.now();
  if (remaining <= 0) {
    throw createTimeoutError(`${contextLabel} 超过总时长预算`);
  }
  return Math.max(1, Math.min(baseTimeout, remaining));
}

async function pgFetch(config, path, init, contextLabel, options, readMode = 'none') {
  const maxRetries = options.maxRetries ?? MAX_RETRIES;
  const onLog = options.onLog;
  let lastError = null;
  for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
    const attemptTimeoutMs = getAttemptTimeoutMs(options, contextLabel);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), attemptTimeoutMs);
    try {
      const res = await fetch(`${config.url}${path}`, {
        ...init,
        headers: buildHeaders(config.secretKey, init.headers),
        signal: controller.signal,
      });
      if (res.ok) {
        const data = readMode === 'json' ? await res.json() : null;
        if (readMode !== 'json') {
          await cancelBodySafe(res);
        }
        return { ok: true, status: res.status, data, errorSummary: '' };
      }
      if (!isRetryableStatus(res.status) || attempt === maxRetries) {
        const errorSummary = await readErrorSummary(res);
        return { ok: false, status: res.status, data: null, errorSummary };
      }
      await cancelBodySafe(res);
      const retryDelay = attempt * 600;
      if (Number.isFinite(options.deadlineAt) && options.deadlineAt - Date.now() <= retryDelay + 500) {
        return { ok: false, status: res.status, data: null, errorSummary: '剩余时间不足，跳过重试' };
      }
      onLog?.(
        `[backup] ${contextLabel} 返回 HTTP ${res.status}，${retryDelay}ms 后第 ${attempt + 1} 次重试`,
        'warn',
      );
      await sleep(retryDelay);
    } catch (err) {
      if (err?.code === 'backup-timeout') {
        throw err;
      }
      lastError = err;
      const retryDelay = attempt * 600;
      const outOfTime =
        Number.isFinite(options.deadlineAt) && options.deadlineAt - Date.now() <= retryDelay + 500;
      if (attempt === maxRetries || outOfTime) {
        if (outOfTime) {
          throw createTimeoutError(`${contextLabel} 请求超时（${err?.name || 'Error'}）`);
        }
        throw err;
      }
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

async function fetchAllRows(config, table, selectCols, options) {
  const rows = [];
  const select = selectCols.join(',');
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const path = `/rest/v1/${table.name}?select=${encodeURIComponent(select)}&order=${encodeURIComponent(table.order)}&limit=${PAGE_SIZE}&offset=${offset}`;
    const res = await pgFetch(
      config,
      path,
      { method: 'GET' },
      `${config.label} SELECT ${table.name}`,
      options,
      'json',
    );
    if (!res.ok) {
      throw new Error(
        `${config.label} 读取表 ${table.name} 失败：HTTP ${res.status}${res.errorSummary ? ` (${res.errorSummary})` : ''}`,
      );
    }
    const batch = res.data;
    if (!Array.isArray(batch)) {
      throw new Error(`${config.label} 读取表 ${table.name} 返回非数组载荷`);
    }
    for (const row of batch) {
      rows.push(row);
    }
    if (rows.length > MAX_BACKUP_ROWS) {
      throw new Error(`${config.label} 读取表 ${table.name} 超过防御上限（${MAX_BACKUP_ROWS} 行）`);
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

function stableJsonStringify(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableJsonStringify).join(',')}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableJsonStringify(value[k])}`).join(',')}}`;
}

function rowsEqual(table, sourceRow, targetRow) {
  for (const col of table.columns) {
    const hasSrc = Object.prototype.hasOwnProperty.call(sourceRow, col);
    const hasTgt = Object.prototype.hasOwnProperty.call(targetRow, col);
    if (!hasSrc || !hasTgt) return false;
    const srcVal = sourceRow[col];
    const tgtVal = targetRow[col];
    if (col === 'updated_at' || col === 'created_at') {
      if (!sameTimestamp(srcVal, tgtVal)) return false;
      continue;
    }
    if (typeof srcVal === 'object' || typeof tgtVal === 'object') {
      if (stableJsonStringify(srcVal) !== stableJsonStringify(tgtVal)) return false;
      continue;
    }
    if (srcVal !== tgtVal) return false;
  }
  return true;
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
  if (tableName === 'merge_leaderboard' || tableName === 'pinball_leaderboard') {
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

async function upsertRows(target, table, rows, options) {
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
      options,
      'none',
    );
    if (!res.ok) {
      throw new Error(
        `${target.label} 写入表 ${table.name} 失败：HTTP ${res.status}${res.errorSummary ? ` (${res.errorSummary})` : ''}`,
      );
    }
    upserted += batch.length;
  }
  return upserted;
}

function formatPostgrestInValue(raw) {
  const escaped = String(raw).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `"${escaped}"`;
}

async function deleteStaleRows(target, table, staleRows, options) {
  if (staleRows.length === 0) return 0;

  if (table.pk.length === 1) {
    const pkCol = table.pk[0];
    const encodedCol = encodeURIComponent(pkCol);
    const batches = [];
    let current = [];
    let currentLen = 0;
    for (const row of staleRows) {
      const encodedVal = encodeURIComponent(formatPostgrestInValue(row[pkCol]));
      if (
        current.length > 0 &&
        (current.length >= DELETE_BATCH_MAX_ITEMS ||
          currentLen + encodedVal.length + 1 > DELETE_BATCH_MAX_URL_LEN)
      ) {
        batches.push(current);
        current = [];
        currentLen = 0;
      }
      current.push(encodedVal);
      currentLen += encodedVal.length + 1;
    }
    if (current.length > 0) batches.push(current);

    let deleted = 0;
    for (const batch of batches) {
      const path = `/rest/v1/${table.name}?${encodedCol}=in.(${batch.join(',')})`;
      const res = await pgFetch(
        target,
        path,
        { method: 'DELETE', headers: { Prefer: 'return=minimal' } },
        `${target.label} DELETE ${table.name}`,
        options,
        'none',
      );
      if (!res.ok) {
        throw new Error(
          `${target.label} 清理表 ${table.name} 过期记录失败：HTTP ${res.status}${res.errorSummary ? ` (${res.errorSummary})` : ''}`,
        );
      }
      deleted += batch.length;
    }
    return deleted;
  }

  let deleted = 0;
  for (let i = 0; i < staleRows.length; i += DELETE_CONCURRENCY) {
    const chunk = staleRows.slice(i, i + DELETE_CONCURRENCY);
    await Promise.all(
      chunk.map(async (row) => {
        const filters = table.pk
          .map((col) => `${encodeURIComponent(col)}=eq.${encodeURIComponent(String(row[col]))}`)
          .join('&');
        const path = `/rest/v1/${table.name}?${filters}`;
        const res = await pgFetch(
          target,
          path,
          { method: 'DELETE', headers: { Prefer: 'return=minimal' } },
          `${target.label} DELETE ${table.name}`,
          options,
          'none',
        );
        if (!res.ok) {
          throw new Error(
            `${target.label} 清理表 ${table.name} 过期记录失败：HTTP ${res.status}${res.errorSummary ? ` (${res.errorSummary})` : ''}`,
          );
        }
      }),
    );
    deleted += chunk.length;
  }
  return deleted;
}

function getComparableDbKey(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
  } catch {
    return String(rawUrl ?? '').replace(/\/+$/, '');
  }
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

  if (getComparableDbKey(edgeoneUrl) === getComparableDbKey(supabaseUrl)) {
    return { ok: false, error: 'backup-same-database' };
  }

  const edgeone = { url: edgeoneUrl, secretKey: edgeoneKey, label: 'EdgeOne' };
  const supabase = { url: supabaseUrl, secretKey: supabaseKey, label: 'Supabase' };

  return direction === 'supabase-to-edgeone'
    ? { ok: true, source: supabase, target: edgeone }
    : { ok: true, source: edgeone, target: supabase };
}

async function mirrorTable(source, target, table, options) {
  const tableStart = Date.now();
  const { onLog } = options;
  const [sourceRows, targetRows] = await Promise.all([
    fetchAllRows(source, table, table.columns, options),
    fetchAllRows(target, table, table.columns, options),
  ]);
  const sourceKeySet = new Set(sourceRows.map((row) => makeKey(row, table.pk)));
  const targetMap = new Map(targetRows.map((row) => [makeKey(row, table.pk), row]));

  const toUpsert = [];
  let unchanged = 0;
  for (const sourceRow of sourceRows) {
    const targetRow = targetMap.get(makeKey(sourceRow, table.pk));
    if (targetRow && rowsEqual(table, sourceRow, targetRow)) {
      unchanged += 1;
    } else {
      toUpsert.push(sourceRow);
    }
  }

  const staleRows = options.noPrune
    ? []
    : targetRows.filter((row) => !sourceKeySet.has(makeKey(row, table.pk)));

  const emptyGuardTriggered =
    !options.noPrune &&
    sourceRows.length === 0 &&
    targetRows.length > 0 &&
    !options.allowEmptyPrune;

  const ratioGuardTriggered =
    !emptyGuardTriggered &&
    !options.noPrune &&
    !options.allowMassPrune &&
    targetRows.length >= MASS_PRUNE_MIN_TARGET_ROWS &&
    staleRows.length / targetRows.length > MASS_PRUNE_MAX_RATIO;

  const guardTriggered = emptyGuardTriggered || ratioGuardTriggered;

  if (emptyGuardTriggered) {
    onLog?.(
      `[backup] 安全保护：源表 public.${table.name} 为空但目标表存在 ${targetRows.length} 行，跳过清理`,
      'warn',
    );
  } else if (ratioGuardTriggered) {
    onLog?.(
      `[backup] 安全保护：目标表 public.${table.name} 拟清理 ${staleRows.length}/${targetRows.length} 行（超过 50%），跳过清理`,
      'warn',
    );
  }

  const guardLabel = emptyGuardTriggered ? '清空保护' : '大比例删除保护';

  if (options.dryRun) {
    return {
      name: table.name,
      sourceCount: sourceRows.length,
      upserted: 0,
      unchanged,
      pruned: 0,
      elapsedMs: Date.now() - tableStart,
      note: guardTriggered
        ? `dry-run（拟更新 ${toUpsert.length}，无变更 ${unchanged}，跳过${guardLabel}）`
        : `dry-run（拟更新 ${toUpsert.length}，无变更 ${unchanged}，拟清理 ${staleRows.length}）`,
    };
  }

  // 先 upsert 再 delete，避免写入失败时提前删除目标表已有数据
  const upserted = await upsertRows(target, table, toUpsert, options);
  const pruned = guardTriggered ? 0 : await deleteStaleRows(target, table, staleRows, options);

  return {
    name: table.name,
    sourceCount: sourceRows.length,
    upserted,
    unchanged,
    pruned,
    elapsedMs: Date.now() - tableStart,
    note: guardTriggered ? `已同步（跳过${guardLabel}）` : '成功',
  };
}

async function mergeTable(source, target, table, options) {
  const tableStart = Date.now();
  const [sourceRows, targetRows] = await Promise.all([
    fetchAllRows(source, table, table.columns, options),
    fetchAllRows(target, table, table.columns, options),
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
      elapsedMs: Date.now() - tableStart,
      note: `dry-run（拟新增 ${toInsert.length}，拟更新 ${toUpdate.length}，不删除）`,
    };
  }

  const upserted = await upsertRows(target, table, toWrite, options);
  return {
    name: table.name,
    sourceCount: sourceRows.length,
    targetCount: targetRows.length,
    inserted: toInsert.length,
    updated: toUpdate.length,
    upserted,
    pruned: 0,
    elapsedMs: Date.now() - tableStart,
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
    allowMassPrune: Boolean(options.allowMassPrune),
    timeoutMs: Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : DEFAULT_TIMEOUT_MS,
    deadlineAt:
      Number(options.deadlineMs) > 0 ? startedAt + Number(options.deadlineMs) : Number.POSITIVE_INFINITY,
    maxRetries: Number(options.maxRetries) > 0 ? Number(options.maxRetries) : MAX_RETRIES,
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
    normalizedOptions.onLog?.(
      mode === 'merge'
        ? `[backup] public.${result.name}: source=${result.sourceCount}, target=${result.targetCount}, inserted=${result.inserted}, updated=${result.updated}, elapsed=${result.elapsedMs}ms (${result.note})`
        : `[backup] public.${result.name}: source=${result.sourceCount}, upserted=${result.upserted}, unchanged=${result.unchanged}, pruned=${result.pruned}, elapsed=${result.elapsedMs}ms (${result.note})`,
      'info',
    );
    tables.push(result);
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

  // 先校验 Authorization 头基本格式，缺失或格式非法时不扣减限流桶（防止无头探测锁定 unknown 共享桶）
  const providedToken = extractBearerToken(request);
  if (!providedToken || /\s/.test(providedToken)) {
    return jsonResponse({ error: 'unauthorized' }, 401);
  }

  const clientIp = getClientIp(request, options);
  const authLimiter =
    clientIp === 'unknown' ? backupUnknownAuthFailLimiter : backupAuthFailLimiter;
  const authRate = authLimiter.consume(clientIp);
  if (!authRate.allowed) {
    return jsonResponse(
      { error: 'rate-limited', retryAfter: authRate.retryAfter },
      429,
      { 'Retry-After': String(authRate.retryAfter) },
    );
  }

  const valid = await verifySecretToken(providedToken, expectedSecret);
  if (!valid) {
    return jsonResponse({ error: 'unauthorized' }, 401);
  }
  authLimiter.reset(clientIp);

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
      // HTTP 入口禁止通过远端参数清空备份库或绕过大比例删除熔断
      allowEmptyPrune: false,
      allowMassPrune: false,
      timeoutMs: HTTP_REQUEST_TIMEOUT_MS,
      deadlineMs: HTTP_DEADLINE_MS,
      maxRetries: HTTP_MAX_RETRIES,
      onLog: (msg, level) => {
        if (level === 'warn') console.warn(msg);
      },
    });
    return jsonResponse(summary, 200);
  } catch (err) {
    console.error('[db-backup]', err);
    if (err?.code === 'backup-env-missing' || err?.code === 'backup-same-database') {
      return jsonResponse({ ok: false, error: err.code }, 503);
    }
    const status = err?.code === 'backup-timeout' ? 504 : 502;
    return jsonResponse(
      {
        ok: false,
        error: err?.code === 'backup-timeout' ? 'backup-timeout' : 'backup-failed',
      },
      status,
    );
  }
}
