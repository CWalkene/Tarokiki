import {
  normalizeForWordFilter,
  normalizePlayerKey,
  sanitizePlayerName,
  validatePlayerName,
} from './playerNameGuard.js';
import {
  DEFAULT_SITE_CONFIG,
  SITE_CONFIG_KEY,
  sanitizeSiteConfig,
} from './siteConfig.js';
import { fetchSiteConfigFromDb } from './siteConfigApi.js';
import {
  getSupabaseConfig,
  isAllowedOrigin,
  isMissingFunctionError,
  isMissingTableError,
  jsonResponse,
  parseContentRangeTotal,
  resolveEnvValue,
  supabaseFetch,
} from './supabaseClient.js';

const MAX_SCORE = 999999;
const MAX_PAGE_SIZE = 100;
const ALLOWED_METHODS_HEADERS = {
  Allow: 'GET, POST, OPTIONS',
  'Cache-Control': 'no-store',
};

function extractAdminToken(request) {
  const auth = request.headers.get('Authorization') || '';
  if (/^Bearer\s+/i.test(auth)) {
    return auth.replace(/^Bearer\s+/i, '').trim();
  }
  return (request.headers.get('X-Admin-Token') || '').trim();
}

async function sha256Bytes(input) {
  const encoder = new TextEncoder();
  const data = encoder.encode(input);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
  return new Uint8Array(digest);
}

// 对两侧口令先做 SHA-256 摘要再恒定时间异或比较，避免长度与前缀时序泄漏
async function verifyAdminToken(provided, expected) {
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

async function readJsonSafe(res) {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

function mapAdminLeaderboardRow(row) {
  return {
    nameNorm: String(row.name_norm ?? ''),
    displayName: String(row.display_name ?? ''),
    score: Number(row.score ?? 0),
    isHidden: Boolean(row.is_hidden),
    updatedAt: String(row.updated_at ?? ''),
  };
}

function mapBannedWordRow(row) {
  return {
    word: String(row.word ?? ''),
    category: String(row.category ?? 'general'),
    exactOnly: Boolean(row.exact_only),
    createdAt: row.created_at ? String(row.created_at) : '',
  };
}

function cleanWord(raw) {
  if (typeof raw !== 'string') return '';
  return raw.normalize('NFKC').trim().toLowerCase().slice(0, 64);
}

function cleanCategory(raw) {
  if (typeof raw !== 'string') return 'general';
  const trimmed = raw.trim().slice(0, 32);
  return trimmed || 'general';
}

function matchBannedWords(displayName, bannedWords) {
  const normalizedKey = normalizePlayerKey(displayName);
  const compact = normalizeForWordFilter(displayName);
  const matched = [];
  for (const item of bannedWords) {
    const word = cleanWord(item.word);
    if (!word) continue;
    const compactWord = normalizeForWordFilter(word);
    if (!compactWord) continue;
    if (item.exactOnly) {
      if (compact === compactWord || normalizedKey === word) {
        matched.push({ word: item.word, category: item.category, exactOnly: true });
      }
    } else if (compact.includes(compactWord) || normalizedKey.includes(word)) {
      matched.push({ word: item.word, category: item.category, exactOnly: false });
    }
  }
  return matched;
}

async function countTableRows(config, table, filter = '', selectCol = '*') {
  const query = `/rest/v1/${table}?select=${selectCol}${filter ? `&${filter}` : ''}&limit=0`;
  const res = await supabaseFetch(config, query, {
    method: 'GET',
    headers: { Prefer: 'count=exact' },
  });
  if (res.ok) {
    const total = parseContentRangeTotal(res.headers.get('Content-Range'));
    if (total !== null) {
      return { ready: true, count: total };
    }
  } else {
    const errBody = await readJsonSafe(res);
    if (isMissingTableError(res.status, errBody)) {
      return { ready: false, count: 0 };
    }
  }

  // 回退：直接拉取主键列计数，避开部分边缘运行时对 limit=0 / Content-Range 的兼容问题
  const fallbackQuery = `/rest/v1/${table}?select=${selectCol}${filter ? `&${filter}` : ''}&limit=5000`;
  const fbRes = await supabaseFetch(config, fallbackQuery, { method: 'GET' });
  if (!fbRes.ok) {
    const fbErr = await readJsonSafe(fbRes);
    if (isMissingTableError(fbRes.status, fbErr)) {
      return { ready: false, count: 0 };
    }
    throw new Error(
      `Supabase COUNT ${table} failed: ${res.status}/${fbRes.status} ${fbErr?.code ?? ''}`.trim(),
    );
  }
  const rows = await readJsonSafe(fbRes);
  return {
    ready: true,
    count: Array.isArray(rows) ? rows.length : 0,
  };
}

async function fetchAdminStatus(config) {
  const status = {
    serverTimeMs: Date.now(),
    supabaseConfigured: Boolean(config),
    tables: {
      leaderboard: { ready: false, total: 0, visible: 0, hidden: 0, topScore: 0 },
      bannedWords: { ready: false, total: 0 },
      siteConfig: { ready: false, updatedAt: null },
    },
  };
  if (!config) return status;

  // 分两小批执行，避免边缘运行时单次并发出网连接过多导致偶发失败
  const [lbTotal, lbHidden, topRes] = await Promise.allSettled([
    countTableRows(config, 'merge_leaderboard', '', 'name_norm'),
    countTableRows(config, 'merge_leaderboard', 'is_hidden=eq.true', 'name_norm'),
    supabaseFetch(
      config,
      '/rest/v1/merge_leaderboard?select=score&is_hidden=eq.false&order=score.desc&limit=1',
    ),
  ]);
  const [wordsCount, cfgResult] = await Promise.allSettled([
    countTableRows(config, 'merge_banned_words', '', 'word'),
    fetchSiteConfigFromDb(config),
  ]);

  if (wordsCount.status === 'rejected') {
    console.error('[admin/status] merge_banned_words failed:', wordsCount.reason);
  }

  if (lbTotal.status === 'fulfilled' && lbTotal.value.ready) {
    const total = lbTotal.value.count;
    const hidden = lbHidden.status === 'fulfilled' && lbHidden.value.ready ? lbHidden.value.count : 0;
    let topScore = 0;
    if (topRes.status === 'fulfilled' && topRes.value.ok) {
      const rows = await readJsonSafe(topRes.value);
      if (Array.isArray(rows) && rows[0]) {
        topScore = Number(rows[0].score ?? 0);
      }
    }
    status.tables.leaderboard = {
      ready: true,
      total,
      hidden,
      visible: Math.max(0, total - hidden),
      topScore,
    };
  }

  if (wordsCount.status === 'fulfilled' && wordsCount.value.ready) {
    status.tables.bannedWords = {
      ready: true,
      total: wordsCount.value.count,
    };
  }

  if (cfgResult.status === 'fulfilled') {
    status.tables.siteConfig = {
      ready: cfgResult.value.tableReady,
      updatedAt: cfgResult.value.updatedAt,
    };
  }

  return status;
}

async function fetchLeaderboardList(config, params) {
  const q = (params.get('q') || '').trim();
  const filter = params.get('filter') || 'all';
  const sort = params.get('sort') || 'score';
  const limit = Math.min(
    MAX_PAGE_SIZE,
    Math.max(1, Number.parseInt(params.get('limit') || '50', 10) || 50),
  );
  const offset = Math.max(0, Number.parseInt(params.get('offset') || '0', 10) || 0);

  const clauses = [];
  if (filter === 'visible') clauses.push('is_hidden=eq.false');
  if (filter === 'hidden') clauses.push('is_hidden=eq.true');
  if (q) {
    const safeQ = q.replace(/[,()]/g, ' ').trim();
    if (safeQ) {
      const encoded = encodeURIComponent(`*${safeQ}*`);
      clauses.push(`or=(display_name.ilike.${encoded},name_norm.ilike.${encoded})`);
    }
  }

  const order =
    sort === 'updated'
      ? 'updated_at.desc,score.desc'
      : sort === 'name'
        ? 'display_name.asc'
        : 'score.desc,updated_at.asc';

  const query =
    `/rest/v1/merge_leaderboard` +
    `?select=name_norm,display_name,score,is_hidden,updated_at` +
    (clauses.length ? `&${clauses.join('&')}` : '') +
    `&order=${order}&limit=${limit}&offset=${offset}`;

  const res = await supabaseFetch(config, query, {
    headers: { Prefer: 'count=exact' },
  });
  if (!res.ok) {
    const errBody = await readJsonSafe(res);
    if (isMissingTableError(res.status, errBody)) {
      return { tableReady: false, items: [], total: 0 };
    }
    throw new Error(`Supabase admin leaderboard query failed: ${res.status}`);
  }
  const rows = await readJsonSafe(res);
  const total = parseContentRangeTotal(res.headers.get('Content-Range')) ?? 0;
  return {
    tableReady: true,
    items: Array.isArray(rows) ? rows.map(mapAdminLeaderboardRow) : [],
    total,
  };
}

async function fetchAllBannedWords(config) {
  const res = await supabaseFetch(
    config,
    '/rest/v1/merge_banned_words?select=word,category,exact_only,created_at&order=created_at.desc,word.asc&limit=5000',
  );
  if (!res.ok) {
    const errBody = await readJsonSafe(res);
    if (isMissingTableError(res.status, errBody)) {
      return { tableReady: false, items: [] };
    }
    throw new Error(`Supabase banned words query failed: ${res.status}`);
  }
  const rows = await readJsonSafe(res);
  return {
    tableReady: true,
    items: Array.isArray(rows) ? rows.map(mapBannedWordRow) : [],
  };
}

async function fetchAllLeaderboardRows(config) {
  const items = [];
  const pageSize = 500;
  for (let offset = 0; offset < 5000; offset += pageSize) {
    const res = await supabaseFetch(
      config,
      `/rest/v1/merge_leaderboard?select=name_norm,display_name,score,is_hidden,updated_at&order=score.desc,updated_at.asc&limit=${pageSize}&offset=${offset}`,
    );
    if (!res.ok) {
      throw new Error(`Supabase leaderboard scan fetch failed: ${res.status}`);
    }
    const rows = await readJsonSafe(res);
    if (!Array.isArray(rows) || rows.length === 0) break;
    for (const r of rows) items.push(mapAdminLeaderboardRow(r));
    if (rows.length < pageSize) break;
  }
  return items;
}

async function handleLeaderboardUpdate(config, body) {
  const targetNorm = typeof body?.nameNorm === 'string' ? body.nameNorm.trim() : '';
  if (!targetNorm) {
    return jsonResponse({ error: 'missing-name-norm' }, 400);
  }

  const patch = {};
  let nextDisplayName = null;
  let nextNorm = targetNorm;

  if (typeof body?.displayName === 'string') {
    const check = validatePlayerName(body.displayName);
    if (!check.ok) {
      return jsonResponse({ error: 'invalid-name', reason: check.reason }, 400);
    }
    nextDisplayName = check.name;
    nextNorm = check.normalizedKey;
    patch.display_name = check.name;
  }

  if (body?.score !== undefined && body?.score !== null) {
    const rawScore = Number(body.score);
    if (!Number.isInteger(rawScore) || rawScore < 0 || rawScore > MAX_SCORE) {
      return jsonResponse({ error: 'invalid-score' }, 400);
    }
    patch.score = rawScore;
  }

  if (typeof body?.isHidden === 'boolean') {
    patch.is_hidden = body.isHidden;
  }

  if (Object.keys(patch).length === 0) {
    return jsonResponse({ error: 'no-changes' }, 400);
  }

  // 主键未变化：直接 PATCH
  if (nextNorm === targetNorm) {
    const res = await supabaseFetch(
      config,
      `/rest/v1/merge_leaderboard?name_norm=eq.${encodeURIComponent(targetNorm)}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: JSON.stringify(patch),
      },
    );
    if (!res.ok) {
      throw new Error(`Supabase leaderboard patch failed: ${res.status}`);
    }
    const rows = await readJsonSafe(res);
    const updated = Array.isArray(rows) ? rows[0] : null;
    if (!updated) {
      return jsonResponse({ error: 'not-found' }, 404);
    }
    return jsonResponse({ item: mapAdminLeaderboardRow(updated), method: 'patch' }, 200);
  }

  // 主键发生变化（改名）：优先调用事务 RPC，未创建时自动回退至安全 REST 替换
  const rpcRes = await supabaseFetch(config, '/rest/v1/rpc/admin_rename_merge_player', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      p_old_norm: targetNorm,
      p_new_norm: nextNorm,
      p_new_display_name: nextDisplayName,
      p_score: patch.score ?? null,
      p_is_hidden: patch.is_hidden ?? null,
    }),
  });

  if (rpcRes.ok) {
    const rpcRows = await readJsonSafe(rpcRes);
    const row = Array.isArray(rpcRows) ? rpcRows[0] : rpcRows;
    if (!row) return jsonResponse({ error: 'not-found' }, 404);
    return jsonResponse({ item: mapAdminLeaderboardRow(row), method: 'rpc' }, 200);
  }

  const rpcErr = await readJsonSafe(rpcRes);
  const rpcMsg = String(rpcErr?.message ?? '');
  if (rpcMsg.includes('NAME_CONFLICT')) {
    return jsonResponse({ error: 'name-conflict' }, 409);
  }
  if (rpcMsg.includes('NOT_FOUND')) {
    return jsonResponse({ error: 'not-found' }, 404);
  }
  if (!isMissingFunctionError(rpcRes.status, rpcErr)) {
    throw new Error(`Supabase rename RPC failed: ${rpcRes.status}`);
  }

  // REST 安全回退：先查目标冲突与原记录
  const [oldRes, conflictRes] = await Promise.all([
    supabaseFetch(
      config,
      `/rest/v1/merge_leaderboard?select=name_norm,display_name,score,is_hidden,updated_at&name_norm=eq.${encodeURIComponent(targetNorm)}&limit=1`,
    ),
    supabaseFetch(
      config,
      `/rest/v1/merge_leaderboard?select=name_norm&name_norm=eq.${encodeURIComponent(nextNorm)}&limit=1`,
    ),
  ]);
  if (!oldRes.ok || !conflictRes.ok) {
    throw new Error('Supabase rename precheck failed');
  }
  const oldRows = await readJsonSafe(oldRes);
  const oldRow = Array.isArray(oldRows) ? oldRows[0] : null;
  if (!oldRow) {
    return jsonResponse({ error: 'not-found' }, 404);
  }
  const conflictRows = await readJsonSafe(conflictRes);
  if (Array.isArray(conflictRows) && conflictRows.length > 0) {
    return jsonResponse({ error: 'name-conflict' }, 409);
  }

  const newRowPayload = {
    name_norm: nextNorm,
    display_name: nextDisplayName,
    score: patch.score ?? Number(oldRow.score ?? 0),
    is_hidden: patch.is_hidden ?? Boolean(oldRow.is_hidden),
    updated_at: oldRow.updated_at ?? new Date().toISOString(),
  };

  const insertRes = await supabaseFetch(config, '/rest/v1/merge_leaderboard', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify(newRowPayload),
  });
  if (!insertRes.ok) {
    const insertErr = await readJsonSafe(insertRes);
    if (insertRes.status === 409 || String(insertErr?.code ?? '') === '23505') {
      return jsonResponse({ error: 'name-conflict' }, 409);
    }
    throw new Error(`Supabase rename insert failed: ${insertRes.status}`);
  }
  const insertedRows = await readJsonSafe(insertRes);
  const inserted = Array.isArray(insertedRows) ? insertedRows[0] : newRowPayload;

  const deleteRes = await supabaseFetch(
    config,
    `/rest/v1/merge_leaderboard?name_norm=eq.${encodeURIComponent(targetNorm)}`,
    { method: 'DELETE' },
  );
  if (!deleteRes.ok) {
    // 尽力回滚新建的记录，防止出现双份数据
    await supabaseFetch(
      config,
      `/rest/v1/merge_leaderboard?name_norm=eq.${encodeURIComponent(nextNorm)}`,
      { method: 'DELETE' },
    );
    throw new Error(`Supabase rename cleanup failed: ${deleteRes.status}`);
  }

  return jsonResponse({ item: mapAdminLeaderboardRow(inserted), method: 'rest-fallback' }, 200);
}

async function handleLeaderboardCreate(config, body) {
  const check = validatePlayerName(body?.displayName);
  if (!check.ok) {
    return jsonResponse({ error: 'invalid-name', reason: check.reason }, 400);
  }
  const score = Number(body?.score);
  if (!Number.isInteger(score) || score < 0 || score > MAX_SCORE) {
    return jsonResponse({ error: 'invalid-score' }, 400);
  }
  const isHidden = Boolean(body?.isHidden);

  const conflictRes = await supabaseFetch(
    config,
    `/rest/v1/merge_leaderboard?select=name_norm&name_norm=eq.${encodeURIComponent(check.normalizedKey)}&limit=1`,
  );
  if (conflictRes.ok) {
    const conflictRows = await readJsonSafe(conflictRes);
    if (Array.isArray(conflictRows) && conflictRows.length > 0) {
      return jsonResponse({ error: 'name-conflict' }, 409);
    }
  }

  const res = await supabaseFetch(config, '/rest/v1/merge_leaderboard', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify({
      name_norm: check.normalizedKey,
      display_name: check.name,
      score,
      is_hidden: isHidden,
      updated_at: new Date().toISOString(),
    }),
  });
  if (!res.ok) {
    const err = await readJsonSafe(res);
    if (res.status === 409 || String(err?.code ?? '') === '23505') {
      return jsonResponse({ error: 'name-conflict' }, 409);
    }
    throw new Error(`Supabase leaderboard create failed: ${res.status}`);
  }
  const rows = await readJsonSafe(res);
  return jsonResponse({ item: mapAdminLeaderboardRow(Array.isArray(rows) ? rows[0] : rows) }, 200);
}

async function handleLeaderboardDelete(config, body) {
  const nameNorm = typeof body?.nameNorm === 'string' ? body.nameNorm.trim() : '';
  if (!nameNorm) return jsonResponse({ error: 'missing-name-norm' }, 400);
  const res = await supabaseFetch(
    config,
    `/rest/v1/merge_leaderboard?name_norm=eq.${encodeURIComponent(nameNorm)}`,
    { method: 'DELETE' },
  );
  if (!res.ok) {
    throw new Error(`Supabase leaderboard delete failed: ${res.status}`);
  }
  return jsonResponse({ ok: true }, 200);
}

async function handleLeaderboardBulkHide(config, body) {
  const rawList = Array.isArray(body?.nameNorms) ? body.nameNorms : [];
  const targets = rawList
    .filter((item) => typeof item === 'string' && item.trim())
    .map((item) => item.trim())
    .slice(0, 100);
  if (targets.length === 0) {
    return jsonResponse({ error: 'empty-targets' }, 400);
  }
  const isHidden = typeof body?.isHidden === 'boolean' ? body.isHidden : true;
  const quoted = targets.map((t) => `"${t.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`).join(',');
  const res = await supabaseFetch(
    config,
    `/rest/v1/merge_leaderboard?name_norm=in.(${encodeURIComponent(quoted)})`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_hidden: isHidden }),
    },
  );
  if (!res.ok) {
    throw new Error(`Supabase bulk hide failed: ${res.status}`);
  }
  return jsonResponse({ ok: true, count: targets.length }, 200);
}

async function handleLeaderboardScan(config) {
  const [rows, wordsResult] = await Promise.all([
    fetchAllLeaderboardRows(config),
    fetchAllBannedWords(config),
  ]);
  const bannedWords = wordsResult.items;
  const flagged = [];
  for (const row of rows) {
    const nameCheck = validatePlayerName(row.displayName);
    const matchedWords = matchBannedWords(row.displayName, bannedWords);
    if (!nameCheck.ok || matchedWords.length > 0) {
      flagged.push({
        ...row,
        reason: !nameCheck.ok ? nameCheck.reason : 'banned-word',
        matchedWords,
      });
    }
  }
  return jsonResponse(
    {
      scannedCount: rows.length,
      wordCount: bannedWords.length,
      wordsTableReady: wordsResult.tableReady,
      flagged,
    },
    200,
  );
}

async function handleBannedWordUpsert(config, body) {
  const word = cleanWord(body?.word);
  if (!word) return jsonResponse({ error: 'invalid-word' }, 400);
  const category = cleanCategory(body?.category);
  const exactOnly = Boolean(body?.exactOnly);

  const res = await supabaseFetch(config, '/rest/v1/merge_banned_words?on_conflict=word', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=representation',
    },
    body: JSON.stringify({
      word,
      category,
      exact_only: exactOnly,
    }),
  });
  if (!res.ok) {
    const err = await readJsonSafe(res);
    if (isMissingTableError(res.status, err)) {
      return jsonResponse({ error: 'table-missing', table: 'merge_banned_words' }, 503);
    }
    throw new Error(`Supabase banned word upsert failed: ${res.status}`);
  }
  const rows = await readJsonSafe(res);
  const row = Array.isArray(rows) ? rows[0] : rows;
  return jsonResponse({ item: mapBannedWordRow(row) }, 200);
}

async function handleBannedWordBulkAdd(config, body) {
  const raw = body?.words;
  const category = cleanCategory(body?.category);
  const exactOnly = Boolean(body?.exactOnly);
  const tokens = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(/[\r\n,，]+/)
      : [];

  const unique = new Set();
  for (const token of tokens) {
    const word = cleanWord(token);
    if (word) unique.add(word);
  }
  const list = Array.from(unique).slice(0, 500);
  if (list.length === 0) {
    return jsonResponse({ error: 'empty-words' }, 400);
  }

  const payload = list.map((word) => ({
    word,
    category,
    exact_only: exactOnly,
  }));

  const res = await supabaseFetch(config, '/rest/v1/merge_banned_words?on_conflict=word', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal',
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await readJsonSafe(res);
    if (isMissingTableError(res.status, err)) {
      return jsonResponse({ error: 'table-missing', table: 'merge_banned_words' }, 503);
    }
    throw new Error(`Supabase banned word bulk upsert failed: ${res.status}`);
  }
  return jsonResponse({ ok: true, count: list.length }, 200);
}

async function handleBannedWordDelete(config, body) {
  const word = cleanWord(body?.word);
  if (!word) return jsonResponse({ error: 'invalid-word' }, 400);
  const res = await supabaseFetch(
    config,
    `/rest/v1/merge_banned_words?word=eq.${encodeURIComponent(word)}`,
    { method: 'DELETE' },
  );
  if (!res.ok) {
    throw new Error(`Supabase banned word delete failed: ${res.status}`);
  }
  return jsonResponse({ ok: true }, 200);
}

async function handleBannedWordTest(config, body) {
  const rawName = typeof body?.name === 'string' ? body.name : '';
  const sanitized = sanitizePlayerName(rawName);
  const check = validatePlayerName(rawName);
  const wordsResult = await fetchAllBannedWords(config);
  const matchedWords = sanitized ? matchBannedWords(sanitized, wordsResult.items) : [];
  return jsonResponse(
    {
      sanitized,
      normalizedKey: check.ok ? check.normalizedKey : normalizePlayerKey(sanitized),
      compactKey: normalizeForWordFilter(sanitized),
      guardOk: check.ok,
      guardReason: check.ok ? null : check.reason,
      matchedWords,
      allowed: check.ok && matchedWords.length === 0,
      wordsTableReady: wordsResult.tableReady,
    },
    200,
  );
}

async function handleSiteConfigSave(config, body) {
  const nextConfig = sanitizeSiteConfig(body?.config);
  const updatedAt = new Date().toISOString();
  const res = await supabaseFetch(config, '/rest/v1/site_config?on_conflict=key', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=representation',
    },
    body: JSON.stringify({
      key: SITE_CONFIG_KEY,
      value: nextConfig,
      updated_at: updatedAt,
    }),
  });
  if (!res.ok) {
    const err = await readJsonSafe(res);
    if (isMissingTableError(res.status, err)) {
      return jsonResponse({ error: 'table-missing', table: 'site_config' }, 503);
    }
    throw new Error(`Supabase site_config save failed: ${res.status}`);
  }
  const rows = await readJsonSafe(res);
  const saved = Array.isArray(rows) ? rows[0] : null;
  return jsonResponse(
    {
      config: saved ? sanitizeSiteConfig(saved.value) : nextConfig,
      updatedAt: saved?.updated_at ? String(saved.updated_at) : updatedAt,
    },
    200,
  );
}

export async function handleAdminRequest(request, env) {
  const method = (request?.method || 'GET').toUpperCase();
  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: ALLOWED_METHODS_HEADERS });
  }
  if (method !== 'GET' && method !== 'POST') {
    return new Response(null, { status: 405, headers: ALLOWED_METHODS_HEADERS });
  }

  if (!isAllowedOrigin(request)) {
    return jsonResponse({ error: 'forbidden-origin' }, 403);
  }

  const adminToken = resolveEnvValue(env, 'ADMIN_TOKEN');
  if (!adminToken) {
    return jsonResponse({ error: 'admin-unconfigured' }, 503);
  }

  const providedToken = extractAdminToken(request);
  const valid = await verifyAdminToken(providedToken, adminToken);
  if (!valid) {
    return jsonResponse({ error: 'unauthorized' }, 401);
  }

  const config = getSupabaseConfig(env);

  try {
    if (method === 'GET') {
      const url = new URL(request.url);
      const section = url.searchParams.get('section') || 'status';

      if (section === 'status') {
        const status = await fetchAdminStatus(config);
        return jsonResponse(status, 200);
      }

      if (!config) {
        return jsonResponse({ error: 'service-unconfigured' }, 503);
      }

      if (section === 'leaderboard') {
        const data = await fetchLeaderboardList(config, url.searchParams);
        return jsonResponse(data, 200);
      }

      if (section === 'banned-words') {
        const data = await fetchAllBannedWords(config);
        return jsonResponse(data, 200);
      }

      if (section === 'site-config') {
        const data = await fetchSiteConfigFromDb(config);
        return jsonResponse(data, 200);
      }

      return jsonResponse({ error: 'unknown-section' }, 400);
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: 'invalid-json' }, 400);
    }

    const action = typeof body?.action === 'string' ? body.action : '';

    if (action === 'verify') {
      const status = await fetchAdminStatus(config);
      return jsonResponse({ ok: true, status }, 200);
    }

    if (!config) {
      return jsonResponse({ error: 'service-unconfigured' }, 503);
    }

    switch (action) {
      case 'leaderboard.update':
        return await handleLeaderboardUpdate(config, body);
      case 'leaderboard.create':
        return await handleLeaderboardCreate(config, body);
      case 'leaderboard.delete':
        return await handleLeaderboardDelete(config, body);
      case 'leaderboard.bulkHide':
        return await handleLeaderboardBulkHide(config, body);
      case 'leaderboard.scan':
        return await handleLeaderboardScan(config);
      case 'bannedWords.list': {
        const data = await fetchAllBannedWords(config);
        return jsonResponse(data, 200);
      }
      case 'bannedWords.upsert':
        return await handleBannedWordUpsert(config, body);
      case 'bannedWords.bulkAdd':
        return await handleBannedWordBulkAdd(config, body);
      case 'bannedWords.delete':
        return await handleBannedWordDelete(config, body);
      case 'bannedWords.test':
        return await handleBannedWordTest(config, body);
      case 'siteConfig.get': {
        const data = await fetchSiteConfigFromDb(config);
        return jsonResponse(data, 200);
      }
      case 'siteConfig.save':
        return await handleSiteConfigSave(config, body);
      default:
        return jsonResponse({ error: 'unknown-action' }, 400);
    }
  } catch (err) {
    console.error('[admin-api]', err);
    return jsonResponse({ error: 'upstream-error' }, 502);
  }
}

export { DEFAULT_SITE_CONFIG };
