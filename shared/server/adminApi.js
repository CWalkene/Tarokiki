import { cleanWord, mapBannedWordRow } from '../domain/bannedWords.js';
import { PRESENCE_TTL_SECONDS } from '../domain/nyPresenceProtocol.js';
import {
  normalizePlayerKey,
  sanitizePlayerName,
  validatePlayerName,
} from '../domain/playerNameGuard.js';
import {
  DEFAULT_SITE_CONFIG,
  SITE_CONFIG_KEY,
  computeNextMinuteTriggerMs,
  sanitizeSiteConfig,
} from '../domain/siteConfig.js';
import {
  fetchAllBannedWords,
  invalidateBannedWordsCache,
} from './bannedWordsStore.js';
import { matchBannedWordsServer, normalizeForServerWordFilter } from './serverWordFilter.js';
import { fetchSiteConfigFromDb, updateNewYearShowCache } from './siteConfigApi.js';
import {
  MAX_SCORE,
  cancelResponseBody,
  createSlidingWindowLimiter,
  extractBearerToken,
  getClientIp,
  getSupabaseConfig,
  hasJsonContentType,
  isAllowedOrigin,
  isMissingFunctionError,
  isMissingTableError,
  jsonResponse,
  parseContentRangeTotal,
  readJsonSafe,
  resolveEnvValue,
  supabaseFetch,
  verifySecretToken,
} from './supabaseClient.js';

const MAX_PAGE_SIZE = 100;
const MAX_SWEEPER_SECONDS = 999;

const LEADERBOARD_BOARDS = {
  merge: {
    id: 'merge',
    kind: 'merge',
    table: 'merge_leaderboard',
    valueCol: 'score',
    difficulty: null,
    maxValue: MAX_SCORE,
    defaultOrder: 'score.desc,updated_at.asc',
    updatedOrder: 'updated_at.desc,score.desc',
    renameRpc: 'admin_rename_merge_player',
  },
  'sweeper:easy': {
    id: 'sweeper:easy',
    kind: 'sweeper',
    table: 'sweeper_leaderboard',
    valueCol: 'elapsed_seconds',
    difficulty: 'easy',
    maxValue: MAX_SWEEPER_SECONDS,
    defaultOrder: 'elapsed_seconds.asc,updated_at.asc',
    updatedOrder: 'updated_at.desc,elapsed_seconds.asc',
    renameRpc: 'admin_rename_sweeper_player',
  },
  'sweeper:medium': {
    id: 'sweeper:medium',
    kind: 'sweeper',
    table: 'sweeper_leaderboard',
    valueCol: 'elapsed_seconds',
    difficulty: 'medium',
    maxValue: MAX_SWEEPER_SECONDS,
    defaultOrder: 'elapsed_seconds.asc,updated_at.asc',
    updatedOrder: 'updated_at.desc,elapsed_seconds.asc',
    renameRpc: 'admin_rename_sweeper_player',
  },
  'sweeper:hard': {
    id: 'sweeper:hard',
    kind: 'sweeper',
    table: 'sweeper_leaderboard',
    valueCol: 'elapsed_seconds',
    difficulty: 'hard',
    maxValue: MAX_SWEEPER_SECONDS,
    defaultOrder: 'elapsed_seconds.asc,updated_at.asc',
    updatedOrder: 'updated_at.desc,elapsed_seconds.asc',
    renameRpc: 'admin_rename_sweeper_player',
  },
  pinball: {
    id: 'pinball',
    kind: 'pinball',
    table: 'pinball_leaderboard',
    valueCol: 'score',
    difficulty: null,
    maxValue: MAX_SCORE,
    defaultOrder: 'score.desc,updated_at.asc',
    updatedOrder: 'updated_at.desc,score.desc',
    renameRpc: 'admin_rename_pinball_player',
  },
};

function resolveBoardSpec(rawBoard) {
  const key = typeof rawBoard === 'string' && rawBoard.trim() ? rawBoard.trim() : 'merge';
  return LEADERBOARD_BOARDS[key] ?? null;
}

function boardScopeQuery(spec, nameNorm) {
  const parts = [];
  if (spec.difficulty) {
    parts.push(`difficulty=eq.${encodeURIComponent(spec.difficulty)}`);
  }
  if (nameNorm !== undefined) {
    parts.push(`name_norm=eq.${encodeURIComponent(nameNorm)}`);
  }
  return parts.join('&');
}

function mapAdminLeaderboardRow(row, spec = LEADERBOARD_BOARDS.merge) {
  return {
    nameNorm: String(row.name_norm ?? ''),
    displayName: String(row.display_name ?? ''),
    score: Number(row[spec.valueCol] ?? 0),
    isHidden: Boolean(row.is_hidden),
    updatedAt: String(row.updated_at ?? ''),
  };
}
const ALLOWED_METHODS_HEADERS = {
  Allow: 'GET, POST, OPTIONS',
  'Cache-Control': 'no-store',
};
const adminAuthFailLimiter = createSlidingWindowLimiter({
  maxRequests: 10,
  windowMs: 5 * 60 * 1000,
});
// 平台 IP 头缺失落入 'unknown' 时使用独立桶，避免未授权探测锁定真实管理员
const adminUnknownAuthFailLimiter = createSlidingWindowLimiter({
  maxRequests: 30,
  windowMs: 5 * 60 * 1000,
  maxEntries: 4,
});

function extractAdminToken(request) {
  return extractBearerToken(request) || (request.headers.get('X-Admin-Token') || '').trim();
}

function cleanCategory(raw) {
  if (typeof raw !== 'string') return 'general';
  const trimmed = raw.trim().slice(0, 32);
  return trimmed || 'general';
}

async function countTableRows(config, table, filter = '', selectCol = '*') {
  const query = `/rest/v1/${table}?select=${selectCol}${filter ? `&${filter}` : ''}&limit=0`;
  const res = await supabaseFetch(config, query, {
    method: 'GET',
    headers: { Prefer: 'count=exact' },
  });
  if (res.ok) {
    const total = parseContentRangeTotal(res.headers.get('Content-Range'));
    await cancelResponseBody(res);
    if (total !== null) {
      return { ready: true, count: total };
    }
  } else {
    const errBody = await readJsonSafe(res);
    if (isMissingTableError(res.status, errBody)) {
      return { ready: false, count: 0 };
    }
  }

  // 回退：按页拉取主键列计数，避开部分边缘运行时对 limit=0 / Content-Range 的兼容问题及 PostgREST 1000 行上限
  const pageSize = 500;
  const maxRows = 20000;
  const orderClause =
    selectCol && selectCol !== '*' ? `&order=${encodeURIComponent(selectCol)}.asc` : '';
  let totalCount = 0;
  for (let offset = 0; offset < maxRows; offset += pageSize) {
    const fallbackQuery = `/rest/v1/${table}?select=${selectCol}${filter ? `&${filter}` : ''}${orderClause}&limit=${pageSize}&offset=${offset}`;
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
    if (!Array.isArray(rows)) {
      throw new Error(`Supabase COUNT ${table} returned invalid payload`);
    }
    totalCount += rows.length;
    if (rows.length < pageSize) {
      break;
    }
  }
  return {
    ready: true,
    count: totalCount,
  };
}

async function fetchNyPresenceSummary(config) {
  const totalRes = await countTableRows(config, 'ny_presence', '', 'client_id');
  if (!totalRes.ready) {
    return { ready: false, total: 0, active: 0 };
  }
  if (totalRes.count === 0) {
    return { ready: true, total: 0, active: 0 };
  }
  const cutoffIso = new Date(Date.now() - PRESENCE_TTL_SECONDS * 1000).toISOString();
  const activeRes = await countTableRows(
    config,
    'ny_presence',
    `last_seen_at=gte.${encodeURIComponent(cutoffIso)}`,
    'client_id',
  );
  return {
    ready: true,
    total: totalRes.count,
    active: activeRes.ready ? activeRes.count : 0,
  };
}

function mapAdminStatusRpcPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return null;
  }
  const lb = payload.leaderboard;
  const bw = payload.bannedWords;
  const sc = payload.siteConfig;
  if (!lb || !bw || !sc) return null;

  const total = Math.max(0, Number(lb.total ?? 0) || 0);
  const hidden = Math.max(0, Number(lb.hidden ?? 0) || 0);
  const slb = payload.sweeperLeaderboard;
  const slbTotal = slb ? Math.max(0, Number(slb.total ?? 0) || 0) : 0;
  const slbHidden = slb ? Math.max(0, Number(slb.hidden ?? 0) || 0) : 0;
  const plb = payload.pinballLeaderboard;
  const plbTotal = plb ? Math.max(0, Number(plb.total ?? 0) || 0) : 0;
  const plbHidden = plb ? Math.max(0, Number(plb.hidden ?? 0) || 0) : 0;
  const np = payload.nyPresence;
  return {
    leaderboard: {
      ready: Boolean(lb.ready),
      total,
      hidden,
      visible: Math.max(0, Number(lb.visible ?? total - hidden) || 0),
      topScore: Math.max(0, Number(lb.topScore ?? 0) || 0),
    },
    sweeperLeaderboard: slb
      ? {
          ready: Boolean(slb.ready),
          total: slbTotal,
          hidden: slbHidden,
          visible: Math.max(0, Number(slb.visible ?? slbTotal - slbHidden) || 0),
        }
      : {
          ready: false,
          total: 0,
          hidden: 0,
          visible: 0,
        },
    pinballLeaderboard: plb
      ? {
          ready: Boolean(plb.ready),
          total: plbTotal,
          hidden: plbHidden,
          visible: Math.max(0, Number(plb.visible ?? plbTotal - plbHidden) || 0),
          topScore: Math.max(0, Number(plb.topScore ?? 0) || 0),
        }
      : null,
    bannedWords: {
      ready: Boolean(bw.ready),
      total: Math.max(0, Number(bw.total ?? 0) || 0),
    },
    siteConfig: {
      ready: Boolean(sc.ready),
      updatedAt: sc.updatedAt ? String(sc.updatedAt) : null,
    },
    nyPresence: np
      ? {
          ready: Boolean(np.ready),
          total: Math.max(0, Number(np.total ?? 0) || 0),
          active: Math.max(0, Number(np.active ?? 0) || 0),
        }
      : null,
  };
}

const MAX_RECENT_ENTRIES = 5;
const DEFAULT_RECENT_PAGE_SIZE = 30;
const RECENT_CURSOR_TIE_BUFFER = 20;

function parseIsoSubMs(iso) {
  const match = /\.(\d+)/.exec(String(iso || ''));
  if (!match) return 0;
  const frac = match[1].padEnd(6, '0').slice(0, 6);
  return Number(frac.slice(3, 6)) || 0;
}

function compareRecentTimestampsDesc(isoA, isoB) {
  const ta = Date.parse(isoA) || 0;
  const tb = Date.parse(isoB) || 0;
  if (tb !== ta) return tb - ta;
  return parseIsoSubMs(isoB) - parseIsoSubMs(isoA);
}

function compareRecentEntries(a, b) {
  const timeCmp = compareRecentTimestampsDesc(a.updatedAt, b.updatedAt);
  if (timeCmp !== 0) return timeCmp;
  if (a.board !== b.board) return a.board < b.board ? -1 : 1;
  if (a.nameNorm !== b.nameNorm) return a.nameNorm < b.nameNorm ? -1 : 1;
  return 0;
}

function mapRecentLeaderboardRow(row, boardKey, valueCol) {
  return {
    board: boardKey,
    nameNorm: String(row.name_norm ?? ''),
    displayName: String(row.display_name ?? ''),
    score: Number(row[valueCol] ?? 0),
    isHidden: Boolean(row.is_hidden),
    updatedAt: String(row.updated_at ?? ''),
  };
}

function resolveRecentFeedTargets(rawBoard) {
  const key = typeof rawBoard === 'string' && rawBoard.trim() ? rawBoard.trim() : 'all';
  if (key === 'all') {
    return [
      { kind: 'merge', table: 'merge_leaderboard', difficulty: null },
      { kind: 'pinball', table: 'pinball_leaderboard', difficulty: null },
      { kind: 'sweeper', table: 'sweeper_leaderboard', difficulty: null },
    ];
  }
  if (key === 'merge') {
    return [{ kind: 'merge', table: 'merge_leaderboard', difficulty: null }];
  }
  if (key === 'pinball') {
    return [{ kind: 'pinball', table: 'pinball_leaderboard', difficulty: null }];
  }
  if (key === 'sweeper') {
    return [{ kind: 'sweeper', table: 'sweeper_leaderboard', difficulty: null }];
  }
  if (key === 'sweeper:easy' || key === 'sweeper:medium' || key === 'sweeper:hard') {
    return [{ kind: 'sweeper', table: 'sweeper_leaderboard', difficulty: key.slice('sweeper:'.length) }];
  }
  return null;
}

async function fetchRecentLeaderboardFeed(config, params) {
  const targets = resolveRecentFeedTargets(params.get('board'));
  if (!targets) {
    return { invalidBoard: true };
  }

  const filter = params.get('filter') || 'all';
  const q = (params.get('q') || '').trim();
  const limit = Math.min(
    MAX_PAGE_SIZE,
    Math.max(
      1,
      Number.parseInt(params.get('limit') || String(DEFAULT_RECENT_PAGE_SIZE), 10) ||
        DEFAULT_RECENT_PAGE_SIZE,
    ),
  );

  const beforeRaw = (params.get('before') || '').trim();
  const hasValidBefore = Boolean(beforeRaw && Number.isFinite(Date.parse(beforeRaw)));
  const beforeBoard = (params.get('beforeBoard') || '').trim();
  const beforeNameNorm = (params.get('beforeNameNorm') || '').trim();
  const perTableLimit = limit + 1 + (hasValidBefore ? RECENT_CURSOR_TIE_BUFFER : 0);

  const sharedClauses = [];
  if (filter === 'visible') sharedClauses.push('is_hidden=eq.false');
  if (filter === 'hidden') sharedClauses.push('is_hidden=eq.true');
  if (q) {
    const safeQ = q.replace(/[,()]/g, ' ').trim();
    if (safeQ) {
      const encoded = encodeURIComponent(`*${safeQ}*`);
      sharedClauses.push(`or=(display_name.ilike.${encoded},name_norm.ilike.${encoded})`);
    }
  }
  if (hasValidBefore) {
    sharedClauses.push(`updated_at=lte.${encodeURIComponent(beforeRaw)}`);
  }

  const results = await Promise.all(
    targets.map(async (target) => {
      const clauses = [...sharedClauses];
      if (target.difficulty) {
        clauses.push(`difficulty=eq.${encodeURIComponent(target.difficulty)}`);
      }
      const selectCols =
        target.kind === 'sweeper'
          ? 'difficulty,name_norm,display_name,elapsed_seconds,is_hidden,updated_at'
          : 'name_norm,display_name,score,is_hidden,updated_at';
      const orderClause =
        target.kind === 'sweeper'
          ? 'updated_at.desc,difficulty.asc,name_norm.asc'
          : 'updated_at.desc,name_norm.asc';
      const query =
        `/rest/v1/${target.table}?select=${selectCols}` +
        (clauses.length ? `&${clauses.join('&')}` : '') +
        `&order=${orderClause}&limit=${perTableLimit}`;

      const res = await supabaseFetch(config, query);
      if (!res.ok) {
        const errBody = await readJsonSafe(res);
        if (isMissingTableError(res.status, errBody)) {
          return { ready: false, items: [] };
        }
        throw new Error(`Supabase recent ${target.table} query failed: ${res.status}`);
      }
      const rows = await readJsonSafe(res);
      if (!Array.isArray(rows)) {
        return { ready: true, items: [] };
      }
      if (target.kind === 'sweeper') {
        const mapped = rows
          .map((r) => {
            const diff = String(r.difficulty ?? '');
            const boardKey =
              diff === 'easy' || diff === 'medium' || diff === 'hard'
                ? `sweeper:${diff}`
                : null;
            return boardKey
              ? mapRecentLeaderboardRow(r, boardKey, 'elapsed_seconds')
              : null;
          })
          .filter(Boolean);
        return { ready: true, items: mapped };
      }
      return {
        ready: true,
        items: rows.map((r) => mapRecentLeaderboardRow(r, target.kind, 'score')),
      };
    }),
  );

  const anyReady = results.some((r) => r.ready);
  const combined = [];
  for (const r of results) {
    combined.push(...r.items);
  }

  let filtered = combined;
  if (hasValidBefore) {
    if (beforeBoard && beforeNameNorm) {
      const cursor = {
        updatedAt: beforeRaw,
        board: beforeBoard,
        nameNorm: beforeNameNorm,
      };
      filtered = combined.filter((entry) => compareRecentEntries(entry, cursor) > 0);
    } else {
      filtered = combined.filter(
        (entry) => compareRecentTimestampsDesc(entry.updatedAt, beforeRaw) > 0,
      );
    }
  }

  filtered.sort(compareRecentEntries);
  const hasMore = filtered.length > limit;
  const items = filtered.slice(0, limit);
  const last = items[items.length - 1];
  const nextCursor =
    hasMore && last
      ? {
          before: last.updatedAt,
          beforeBoard: last.board,
          beforeNameNorm: last.nameNorm,
        }
      : null;

  return {
    anyReady,
    items,
    hasMore,
    nextCursor,
  };
}

async function fetchRecentLeaderboardEntries(config, { mergeReady, sweeperReady, pinballReady }) {
  const tasks = [];
  if (mergeReady) {
    tasks.push(
      supabaseFetch(
        config,
        `/rest/v1/merge_leaderboard?select=name_norm,display_name,score,is_hidden,updated_at&order=updated_at.desc&limit=${MAX_RECENT_ENTRIES}`,
      ).then(async (res) => {
        if (!res.ok) {
          await cancelResponseBody(res);
          throw new Error(`recent merge_leaderboard failed: ${res.status}`);
        }
        const rows = await readJsonSafe(res);
        return Array.isArray(rows)
          ? rows.map((r) => mapRecentLeaderboardRow(r, 'merge', 'score'))
          : [];
      }),
    );
  }
  if (pinballReady) {
    tasks.push(
      supabaseFetch(
        config,
        `/rest/v1/pinball_leaderboard?select=name_norm,display_name,score,is_hidden,updated_at&order=updated_at.desc&limit=${MAX_RECENT_ENTRIES}`,
      ).then(async (res) => {
        if (!res.ok) {
          await cancelResponseBody(res);
          throw new Error(`recent pinball_leaderboard failed: ${res.status}`);
        }
        const rows = await readJsonSafe(res);
        return Array.isArray(rows)
          ? rows.map((r) => mapRecentLeaderboardRow(r, 'pinball', 'score'))
          : [];
      }),
    );
  }
  if (sweeperReady) {
    tasks.push(
      supabaseFetch(
        config,
        `/rest/v1/sweeper_leaderboard?select=difficulty,name_norm,display_name,elapsed_seconds,is_hidden,updated_at&order=updated_at.desc&limit=${MAX_RECENT_ENTRIES}`,
      ).then(async (res) => {
        if (!res.ok) {
          await cancelResponseBody(res);
          throw new Error(`recent sweeper_leaderboard failed: ${res.status}`);
        }
        const rows = await readJsonSafe(res);
        if (!Array.isArray(rows)) return [];
        return rows
          .map((r) => {
            const diff = String(r.difficulty ?? '');
            const boardKey =
              diff === 'easy' || diff === 'medium' || diff === 'hard'
                ? `sweeper:${diff}`
                : null;
            return boardKey
              ? mapRecentLeaderboardRow(r, boardKey, 'elapsed_seconds')
              : null;
          })
          .filter(Boolean);
      }),
    );
  }
  if (tasks.length === 0) return [];

  const settled = await Promise.allSettled(tasks);
  const combined = [];
  for (const item of settled) {
    if (item.status === 'fulfilled') {
      combined.push(...item.value);
    } else {
      console.error('[admin/status] recent entries failed:', item.reason);
    }
  }
  combined.sort(compareRecentEntries);
  return combined.slice(0, MAX_RECENT_ENTRIES);
}

async function fetchPinballLeaderboardSummary(config) {
  const [totalRes, hiddenRes, topRes] = await Promise.allSettled([
    countTableRows(config, 'pinball_leaderboard', '', 'name_norm'),
    countTableRows(config, 'pinball_leaderboard', 'is_hidden=eq.true', 'name_norm'),
    supabaseFetch(
      config,
      '/rest/v1/pinball_leaderboard?select=score&is_hidden=eq.false&order=score.desc&limit=1',
    ),
  ]);
  if (totalRes.status !== 'fulfilled' || !totalRes.value.ready) {
    if (topRes.status === 'fulfilled') {
      await cancelResponseBody(topRes.value);
    }
    return { ready: false, total: 0, visible: 0, hidden: 0, topScore: 0 };
  }
  const total = totalRes.value.count;
  const hidden =
    hiddenRes.status === 'fulfilled' && hiddenRes.value.ready ? hiddenRes.value.count : 0;
  let topScore = 0;
  if (topRes.status === 'fulfilled') {
    if (topRes.value.ok) {
      const rows = await readJsonSafe(topRes.value);
      if (Array.isArray(rows) && rows[0]) {
        topScore = Number(rows[0].score ?? 0);
      }
    } else {
      await cancelResponseBody(topRes.value);
    }
  }
  return {
    ready: true,
    total,
    hidden,
    visible: Math.max(0, total - hidden),
    topScore,
  };
}

async function fetchAdminStatus(config) {
  const status = {
    supabaseConfigured: Boolean(config),
    databaseProvider: config?.provider ?? null,
    tables: {
      leaderboard: { ready: false, total: 0, visible: 0, hidden: 0, topScore: 0 },
      sweeperLeaderboard: { ready: false, total: 0, visible: 0, hidden: 0 },
      pinballLeaderboard: { ready: false, total: 0, visible: 0, hidden: 0, topScore: 0 },
      bannedWords: { ready: false, total: 0 },
      siteConfig: { ready: false, updatedAt: null },
      nyPresence: { ready: false, total: 0, active: 0 },
    },
    recentEntries: [],
  };
  if (!config) return status;

  // 优先走单次聚合 RPC，避免边缘运行时多次出网与 Content-Range 响应头兼容问题；未创建 RPC 时回退 REST 查询
  const rpcRes = await supabaseFetch(config, '/rest/v1/rpc/admin_get_status', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_config_key: SITE_CONFIG_KEY }),
  });
  if (rpcRes.ok) {
    const mapped = mapAdminStatusRpcPayload(await readJsonSafe(rpcRes));
    if (mapped) {
      // 兼容尚未重跑初始化脚本升级 admin_get_status 的旧实例
      if (!mapped.nyPresence) {
        try {
          mapped.nyPresence = await fetchNyPresenceSummary(config);
        } catch (err) {
          console.error('[admin/status] ny_presence failed:', err);
          mapped.nyPresence = { ready: false, total: 0, active: 0 };
        }
      }
      if (!mapped.pinballLeaderboard) {
        try {
          mapped.pinballLeaderboard = await fetchPinballLeaderboardSummary(config);
        } catch (err) {
          console.error('[admin/status] pinball_leaderboard failed:', err);
          mapped.pinballLeaderboard = { ready: false, total: 0, visible: 0, hidden: 0, topScore: 0 };
        }
      }
      status.tables = mapped;
      status.recentEntries = await fetchRecentLeaderboardEntries(config, {
        mergeReady: mapped.leaderboard.ready,
        sweeperReady: mapped.sweeperLeaderboard.ready,
        pinballReady: mapped.pinballLeaderboard.ready,
      });
      return status;
    }
    throw new Error('Supabase admin_get_status RPC returned invalid payload');
  }
  const rpcErr = await readJsonSafe(rpcRes);
  if (!isMissingFunctionError(rpcRes.status, rpcErr)) {
    throw new Error(
      `Supabase admin_get_status RPC failed: ${rpcRes.status} ${rpcErr?.code ?? ''}`.trim(),
    );
  }

  // 分两小批执行，避免边缘运行时单次并发出网连接过多导致偶发失败
  const [lbTotal, lbHidden, topRes] = await Promise.allSettled([
    countTableRows(config, 'merge_leaderboard', '', 'name_norm'),
    countTableRows(config, 'merge_leaderboard', 'is_hidden=eq.true', 'name_norm'),
    supabaseFetch(
      config,
      '/rest/v1/merge_leaderboard?select=score&is_hidden=eq.false&order=score.desc&limit=1',
    ),
  ]);
  const [wordsCount, cfgResult, slbTotal, slbHidden, npResult, plbResult] = await Promise.allSettled([
    countTableRows(config, 'merge_banned_words', '', 'word'),
    fetchSiteConfigFromDb(config),
    countTableRows(config, 'sweeper_leaderboard', '', 'name_norm'),
    countTableRows(config, 'sweeper_leaderboard', 'is_hidden=eq.true', 'name_norm'),
    fetchNyPresenceSummary(config),
    fetchPinballLeaderboardSummary(config),
  ]);

  if (lbTotal.status === 'rejected') {
    console.error('[admin/status] merge_leaderboard failed:', lbTotal.reason);
  }
  if (lbHidden.status === 'rejected') {
    console.error('[admin/status] merge_leaderboard hidden count failed:', lbHidden.reason);
  }
  if (wordsCount.status === 'rejected') {
    console.error('[admin/status] merge_banned_words failed:', wordsCount.reason);
  }
  if (npResult.status === 'rejected') {
    console.error('[admin/status] ny_presence failed:', npResult.reason);
  }

  if (lbTotal.status === 'fulfilled' && lbTotal.value.ready) {
    const total = lbTotal.value.count;
    const hidden = lbHidden.status === 'fulfilled' && lbHidden.value.ready ? lbHidden.value.count : 0;
    let topScore = 0;
    if (topRes.status === 'fulfilled') {
      if (topRes.value.ok) {
        const rows = await readJsonSafe(topRes.value);
        if (Array.isArray(rows) && rows[0]) {
          topScore = Number(rows[0].score ?? 0);
        }
      } else {
        await cancelResponseBody(topRes.value);
      }
    }
    status.tables.leaderboard = {
      ready: true,
      total,
      hidden,
      visible: Math.max(0, total - hidden),
      topScore,
    };
  } else if (topRes.status === 'fulfilled') {
    await cancelResponseBody(topRes.value);
  }

  if (slbTotal.status === 'fulfilled' && slbTotal.value.ready) {
    const total = slbTotal.value.count;
    const hidden =
      slbHidden.status === 'fulfilled' && slbHidden.value.ready ? slbHidden.value.count : 0;
    status.tables.sweeperLeaderboard = {
      ready: true,
      total,
      hidden,
      visible: Math.max(0, total - hidden),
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

  if (npResult.status === 'fulfilled') {
    status.tables.nyPresence = npResult.value;
  }

  if (plbResult.status === 'fulfilled') {
    status.tables.pinballLeaderboard = plbResult.value;
  }

  status.recentEntries = await fetchRecentLeaderboardEntries(config, {
    mergeReady: status.tables.leaderboard.ready,
    sweeperReady: status.tables.sweeperLeaderboard.ready,
    pinballReady: status.tables.pinballLeaderboard.ready,
  });

  return status;
}

async function fetchLeaderboardList(config, params) {
  const spec = resolveBoardSpec(params.get('board'));
  if (!spec) {
    return { invalidBoard: true };
  }
  const q = (params.get('q') || '').trim();
  const filter = params.get('filter') || 'all';
  const sort = params.get('sort') || 'score';
  const limit = Math.min(
    MAX_PAGE_SIZE,
    Math.max(1, Number.parseInt(params.get('limit') || '50', 10) || 50),
  );
  const offset = Math.max(0, Number.parseInt(params.get('offset') || '0', 10) || 0);

  const clauses = [];
  if (spec.difficulty) clauses.push(`difficulty=eq.${encodeURIComponent(spec.difficulty)}`);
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
      ? spec.updatedOrder
      : sort === 'name'
        ? 'display_name.asc'
        : spec.defaultOrder;

  const query =
    `/rest/v1/${spec.table}` +
    `?select=name_norm,display_name,${spec.valueCol},is_hidden,updated_at` +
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
  const items = Array.isArray(rows) ? rows.map((r) => mapAdminLeaderboardRow(r, spec)) : [];
  let total = parseContentRangeTotal(res.headers.get('Content-Range'));
  if (total === null) {
    if (items.length < limit) {
      total = offset + items.length;
    } else {
      const countResult = await countTableRows(
        config,
        spec.table,
        clauses.join('&'),
        'name_norm',
      );
      total = countResult.ready ? countResult.count : offset + items.length;
    }
  }
  return {
    tableReady: true,
    items,
    total,
  };
}

async function fetchAllLeaderboardRows(config, spec) {
  const items = [];
  const pageSize = 500;
  const scope = boardScopeQuery(spec);
  for (let offset = 0; offset < 5000; offset += pageSize) {
    const res = await supabaseFetch(
      config,
      `/rest/v1/${spec.table}?select=name_norm,display_name,${spec.valueCol},is_hidden,updated_at${scope ? `&${scope}` : ''}&order=${spec.defaultOrder}&limit=${pageSize}&offset=${offset}`,
    );
    if (!res.ok) {
      await cancelResponseBody(res);
      throw new Error(`Supabase leaderboard scan fetch failed: ${res.status}`);
    }
    const rows = await readJsonSafe(res);
    if (!Array.isArray(rows) || rows.length === 0) break;
    for (const r of rows) items.push(mapAdminLeaderboardRow(r, spec));
    if (rows.length < pageSize) break;
  }
  return items;
}

async function handleLeaderboardUpdate(config, body) {
  const spec = resolveBoardSpec(body?.board);
  if (!spec) {
    return jsonResponse({ error: 'invalid-board' }, 400);
  }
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
    const rawValue = Number(body.score);
    if (!Number.isInteger(rawValue) || rawValue < 0 || rawValue > spec.maxValue) {
      return jsonResponse({ error: spec.kind === 'sweeper' ? 'invalid-time' : 'invalid-score' }, 400);
    }
    patch[spec.valueCol] = rawValue;
  }

  if (typeof body?.isHidden === 'boolean') {
    patch.is_hidden = body.isHidden;
  }

  if (Object.keys(patch).length === 0) {
    return jsonResponse({ error: 'no-changes' }, 400);
  }

  if (nextNorm === targetNorm) {
    const res = await supabaseFetch(
      config,
      `/rest/v1/${spec.table}?${boardScopeQuery(spec, targetNorm)}`,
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
      await cancelResponseBody(res);
      throw new Error(`Supabase leaderboard patch failed: ${res.status}`);
    }
    const rows = await readJsonSafe(res);
    const updated = Array.isArray(rows) ? rows[0] : null;
    if (!updated) {
      return jsonResponse({ error: 'not-found' }, 404);
    }
    return jsonResponse({ item: mapAdminLeaderboardRow(updated, spec), method: 'patch' }, 200);
  }

  const rpcPayload =
    spec.kind === 'sweeper'
      ? {
          p_difficulty: spec.difficulty,
          p_old_norm: targetNorm,
          p_new_norm: nextNorm,
          p_new_display_name: nextDisplayName,
          p_elapsed_seconds: patch.elapsed_seconds ?? null,
          p_is_hidden: patch.is_hidden ?? null,
        }
      : {
          p_old_norm: targetNorm,
          p_new_norm: nextNorm,
          p_new_display_name: nextDisplayName,
          p_score: patch.score ?? null,
          p_is_hidden: patch.is_hidden ?? null,
        };

  const rpcRes = await supabaseFetch(config, `/rest/v1/rpc/${spec.renameRpc}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(rpcPayload),
  });

  if (rpcRes.ok) {
    const rpcRows = await readJsonSafe(rpcRes);
    const row = Array.isArray(rpcRows) ? rpcRows[0] : rpcRows;
    if (!row) return jsonResponse({ error: 'not-found' }, 404);
    return jsonResponse({ item: mapAdminLeaderboardRow(row, spec), method: 'rpc' }, 200);
  }

  const rpcErr = await readJsonSafe(rpcRes);
  const rpcMsg = String(rpcErr?.message ?? '');
  if (rpcMsg.includes('NAME_CONFLICT')) {
    return jsonResponse({ error: 'name-conflict' }, 409);
  }
  if (rpcMsg.includes('NOT_FOUND')) {
    return jsonResponse({ error: 'not-found' }, 404);
  }
  if (isMissingFunctionError(rpcRes.status, rpcErr)) {
    return jsonResponse({ error: 'function-missing', function: spec.renameRpc }, 503);
  }
  throw new Error(`Supabase rename RPC failed: ${rpcRes.status}`);
}

async function handleLeaderboardCreate(config, body) {
  const spec = resolveBoardSpec(body?.board);
  if (!spec) {
    return jsonResponse({ error: 'invalid-board' }, 400);
  }
  const check = validatePlayerName(body?.displayName);
  if (!check.ok) {
    return jsonResponse({ error: 'invalid-name', reason: check.reason }, 400);
  }
  const rawValue = Number(body?.score);
  if (!Number.isInteger(rawValue) || rawValue < 0 || rawValue > spec.maxValue) {
    return jsonResponse({ error: spec.kind === 'sweeper' ? 'invalid-time' : 'invalid-score' }, 400);
  }
  const isHidden = Boolean(body?.isHidden);

  const conflictRes = await supabaseFetch(
    config,
    `/rest/v1/${spec.table}?select=name_norm&${boardScopeQuery(spec, check.normalizedKey)}&limit=1`,
  );
  if (conflictRes.ok) {
    const conflictRows = await readJsonSafe(conflictRes);
    if (Array.isArray(conflictRows) && conflictRows.length > 0) {
      return jsonResponse({ error: 'name-conflict' }, 409);
    }
  } else {
    await cancelResponseBody(conflictRes);
  }

  const insertBody = {
    ...(spec.difficulty ? { difficulty: spec.difficulty } : {}),
    name_norm: check.normalizedKey,
    display_name: check.name,
    [spec.valueCol]: rawValue,
    is_hidden: isHidden,
    updated_at: new Date().toISOString(),
  };

  const res = await supabaseFetch(config, `/rest/v1/${spec.table}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify(insertBody),
  });
  if (!res.ok) {
    const err = await readJsonSafe(res);
    if (res.status === 409 || String(err?.code ?? '') === '23505') {
      return jsonResponse({ error: 'name-conflict' }, 409);
    }
    throw new Error(`Supabase leaderboard create failed: ${res.status}`);
  }
  const rows = await readJsonSafe(res);
  return jsonResponse({ item: mapAdminLeaderboardRow(Array.isArray(rows) ? rows[0] : rows, spec) }, 200);
}

async function handleLeaderboardDelete(config, body) {
  const spec = resolveBoardSpec(body?.board);
  if (!spec) {
    return jsonResponse({ error: 'invalid-board' }, 400);
  }
  const nameNorm = typeof body?.nameNorm === 'string' ? body.nameNorm.trim() : '';
  if (!nameNorm) return jsonResponse({ error: 'missing-name-norm' }, 400);
  const res = await supabaseFetch(
    config,
    `/rest/v1/${spec.table}?${boardScopeQuery(spec, nameNorm)}`,
    { method: 'DELETE' },
  );
  if (!res.ok) {
    await cancelResponseBody(res);
    throw new Error(`Supabase leaderboard delete failed: ${res.status}`);
  }
  await cancelResponseBody(res);
  return jsonResponse({ ok: true }, 200);
}

const BULK_HIDE_BATCH_MAX_ITEMS = 50;
const BULK_HIDE_BATCH_MAX_URL_LEN = 2500;

function formatPostgrestInValue(raw) {
  const escaped = String(raw).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return encodeURIComponent(`"${escaped}"`);
}

async function handleLeaderboardBulkHide(config, body) {
  const spec = resolveBoardSpec(body?.board);
  if (!spec) {
    return jsonResponse({ error: 'invalid-board' }, 400);
  }
  const rawList = Array.isArray(body?.nameNorms) ? body.nameNorms : [];
  const unique = new Set();
  for (const item of rawList) {
    if (typeof item === 'string' && item.trim()) {
      unique.add(item.trim());
    }
  }
  const targets = Array.from(unique).slice(0, 100);
  if (targets.length === 0) {
    return jsonResponse({ error: 'empty-targets' }, 400);
  }
  const isHidden = typeof body?.isHidden === 'boolean' ? body.isHidden : true;
  const scope = boardScopeQuery(spec);
  const batches = [];
  let current = [];
  let currentLen = 0;
  for (const target of targets) {
    const encodedVal = formatPostgrestInValue(target);
    if (
      current.length > 0 &&
      (current.length >= BULK_HIDE_BATCH_MAX_ITEMS ||
        currentLen + encodedVal.length + 1 > BULK_HIDE_BATCH_MAX_URL_LEN)
    ) {
      batches.push(current);
      current = [];
      currentLen = 0;
    }
    current.push(encodedVal);
    currentLen += encodedVal.length + 1;
  }
  if (current.length > 0) batches.push(current);

  let affected = 0;
  for (const batch of batches) {
    const res = await supabaseFetch(
      config,
      `/rest/v1/${spec.table}?${scope ? `${scope}&` : ''}name_norm=in.(${batch.join(',')})`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: JSON.stringify({ is_hidden: isHidden }),
      },
    );
    if (!res.ok) {
      await cancelResponseBody(res);
      throw new Error(`Supabase bulk hide failed: ${res.status}`);
    }
    const rows = await readJsonSafe(res);
    affected += Array.isArray(rows) ? rows.length : 0;
  }
  return jsonResponse({ ok: true, count: affected }, 200);
}

async function handleLeaderboardScan(config, body) {
  const spec = resolveBoardSpec(body?.board);
  if (!spec) {
    return jsonResponse({ error: 'invalid-board' }, 400);
  }
  const [rows, wordsResult] = await Promise.all([
    fetchAllLeaderboardRows(config, spec),
    fetchAllBannedWords(config),
  ]);
  const bannedWords = wordsResult.items;
  const flagged = [];
  for (const row of rows) {
    const nameCheck = validatePlayerName(row.displayName);
    const matchedWords = matchBannedWordsServer(row.displayName, bannedWords);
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
  invalidateBannedWordsCache();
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
  await cancelResponseBody(res);
  invalidateBannedWordsCache();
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
    await cancelResponseBody(res);
    throw new Error(`Supabase banned word delete failed: ${res.status}`);
  }
  await cancelResponseBody(res);
  invalidateBannedWordsCache();
  return jsonResponse({ ok: true }, 200);
}

async function handleBannedWordTest(config, body) {
  const rawName = typeof body?.name === 'string' ? body.name : '';
  const sanitized = sanitizePlayerName(rawName);
  const check = validatePlayerName(rawName);
  const wordsResult = await fetchAllBannedWords(config);
  const matchedWords = sanitized ? matchBannedWordsServer(sanitized, wordsResult.items) : [];
  return jsonResponse(
    {
      sanitized,
      normalizedKey: check.ok ? check.normalizedKey : normalizePlayerKey(sanitized),
      compactKey: normalizeForServerWordFilter(sanitized),
      guardOk: check.ok,
      guardReason: check.ok ? null : check.reason,
      matchedWords,
      allowed: check.ok && matchedWords.length === 0,
      wordsTableReady: wordsResult.tableReady,
    },
    200,
  );
}

const MAX_SITE_CONFIG_RETRIES = 3;

async function persistSiteConfigOptimistic(config, nextConfig, expectedUpdatedAt) {
  const prevMs = expectedUpdatedAt ? Date.parse(expectedUpdatedAt) : NaN;
  const nextMs = Number.isFinite(prevMs) ? Math.max(Date.now(), prevMs + 1) : Date.now();
  const updatedAt = new Date(nextMs).toISOString();

  let res;
  if (expectedUpdatedAt) {
    res = await supabaseFetch(
      config,
      `/rest/v1/site_config?key=eq.${encodeURIComponent(SITE_CONFIG_KEY)}&updated_at=eq.${encodeURIComponent(expectedUpdatedAt)}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: JSON.stringify({
          value: nextConfig,
          updated_at: updatedAt,
        }),
      },
    );
  } else {
    res = await supabaseFetch(config, '/rest/v1/site_config', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      },
      body: JSON.stringify({
        key: SITE_CONFIG_KEY,
        value: nextConfig,
        updated_at: updatedAt,
      }),
    });
  }

  if (!res.ok) {
    const err = await readJsonSafe(res);
    if (isMissingTableError(res.status, err)) {
      return { missingTable: true, conflict: false };
    }
    if (!expectedUpdatedAt && (res.status === 409 || String(err?.code ?? '') === '23505')) {
      return { missingTable: false, conflict: true };
    }
    throw new Error(`Supabase site_config save failed: ${res.status}`);
  }
  const rows = await readJsonSafe(res);
  const saved = Array.isArray(rows) ? rows[0] : null;
  if (!saved) {
    return { missingTable: false, conflict: true };
  }
  const finalConfig = sanitizeSiteConfig(saved.value);
  updateNewYearShowCache(finalConfig.newYearShow);
  return {
    missingTable: false,
    conflict: false,
    config: finalConfig,
    updatedAt: saved?.updated_at ? String(saved.updated_at) : updatedAt,
  };
}

async function handleSiteConfigSave(config, body) {
  const rawConfig = body?.config;
  if (!rawConfig || typeof rawConfig !== 'object' || Array.isArray(rawConfig)) {
    return jsonResponse({ error: 'invalid-config' }, 400);
  }
  const baseNextConfig = sanitizeSiteConfig(rawConfig);
  for (let attempt = 0; attempt < MAX_SITE_CONFIG_RETRIES; attempt += 1) {
    const latest = await fetchSiteConfigFromDb(config);
    if (!latest.tableReady) {
      return jsonResponse({ error: 'table-missing', table: 'site_config' }, 503);
    }
    const nextConfig = {
      ...baseNextConfig,
      newYearShow: { ...baseNextConfig.newYearShow },
    };
    const dbShow = latest.config.newYearShow;
    if (
      dbShow.runId === nextConfig.newYearShow.runId &&
      dbShow.peakPresence !== null &&
      (nextConfig.newYearShow.peakPresence === null ||
        dbShow.peakPresence > nextConfig.newYearShow.peakPresence)
    ) {
      nextConfig.newYearShow.peakPresence = dbShow.peakPresence;
    }
    const saved = await persistSiteConfigOptimistic(config, nextConfig, latest.updatedAt);
    if (saved.missingTable) {
      return jsonResponse({ error: 'table-missing', table: 'site_config' }, 503);
    }
    if (!saved.conflict) {
      return jsonResponse({ config: saved.config, updatedAt: saved.updatedAt }, 200);
    }
  }
  return jsonResponse({ error: 'config-conflict' }, 409);
}

const NEW_YEAR_SHOW_RPC_RETRY_MS = 60_000;
let newYearShowRpcMissingUntil = 0;

async function handleNewYearShowAction(config, mode, body = null) {
  const serverNowMs = Date.now();
  const desiredTriggerAtMs =
    mode === 'triggerNextMinute' ? computeNextMinuteTriggerMs(serverNowMs) : null;
  const desiredStandbyReady = mode === 'setStandbyReady' ? Boolean(body?.ready) : false;

  // 优先走单次原子 RPC（1 次 PG 往返，无乐观锁重试）；旧库未执行迁移时静默回退至两步读写
  if (Date.now() >= newYearShowRpcMissingUntil) {
    const rpcRes = await supabaseFetch(config, '/rest/v1/rpc/admin_update_new_year_show', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        p_config_key: SITE_CONFIG_KEY,
        p_mode: mode,
        p_trigger_at_ms: desiredTriggerAtMs,
        p_standby_ready: desiredStandbyReady,
        p_server_now_ms: serverNowMs,
        p_default_config: DEFAULT_SITE_CONFIG,
      }),
    });

    if (rpcRes.ok) {
      const rpcRows = await readJsonSafe(rpcRes);
      const row = Array.isArray(rpcRows) ? rpcRows[0] : rpcRows;
      if (row && typeof row === 'object' && 'value' in row) {
        const finalConfig = sanitizeSiteConfig(row.value);
        updateNewYearShowCache(finalConfig.newYearShow);
        const finalTriggerAtMs = finalConfig.newYearShow.triggerAtMs;
        return jsonResponse(
          {
            config: finalConfig,
            updatedAt: row.updated_at ? String(row.updated_at) : new Date(serverNowMs).toISOString(),
            serverNowMs,
            leadMs: finalTriggerAtMs !== null ? Math.max(0, finalTriggerAtMs - serverNowMs) : null,
          },
          200,
        );
      }
      throw new Error('Supabase admin_update_new_year_show RPC returned invalid payload');
    }

    const rpcErr = await readJsonSafe(rpcRes);
    const rpcMsg = String(rpcErr?.message ?? '');
    if (rpcMsg.includes('SHOW_ALREADY_ACTIVE')) {
      return jsonResponse({ error: 'show-already-active' }, 409);
    }
    if (isMissingTableError(rpcRes.status, rpcErr)) {
      return jsonResponse({ error: 'table-missing', table: 'site_config' }, 503);
    }
    if (isMissingFunctionError(rpcRes.status, rpcErr)) {
      newYearShowRpcMissingUntil = Date.now() + NEW_YEAR_SHOW_RPC_RETRY_MS;
    } else {
      throw new Error(
        `Supabase admin_update_new_year_show RPC failed: ${rpcRes.status} ${rpcErr?.code ?? ''}`.trim(),
      );
    }
  }

  for (let attempt = 0; attempt < MAX_SITE_CONFIG_RETRIES; attempt += 1) {
    const latest = await fetchSiteConfigFromDb(config);
    if (!latest.tableReady) {
      return jsonResponse({ error: 'table-missing', table: 'site_config' }, 503);
    }
    if (mode === 'setStandbyReady' && latest.config.newYearShow?.triggerAtMs !== null) {
      return jsonResponse({ error: 'show-already-active' }, 409);
    }
    const attemptNowMs = Date.now();
    const prevRunId = latest.config.newYearShow?.runId ?? 0;
    const nextRunId = Math.max(prevRunId + 1, attemptNowMs);
    const nextTriggerAtMs =
      mode === 'triggerNextMinute' ? computeNextMinuteTriggerMs(attemptNowMs) : null;
    const nextStandbyReady = mode === 'setStandbyReady' ? Boolean(body?.ready) : false;
    const nextConfig = sanitizeSiteConfig({
      ...latest.config,
      newYearShow: {
        triggerAtMs: nextTriggerAtMs,
        runId: nextRunId,
        peakPresence: null,
        standbyReady: nextStandbyReady,
      },
    });
    const saved = await persistSiteConfigOptimistic(config, nextConfig, latest.updatedAt);
    if (saved.missingTable) {
      return jsonResponse({ error: 'table-missing', table: 'site_config' }, 503);
    }
    if (!saved.conflict) {
      return jsonResponse(
        {
          config: saved.config,
          updatedAt: saved.updatedAt,
          serverNowMs: attemptNowMs,
          leadMs: nextTriggerAtMs !== null ? Math.max(0, nextTriggerAtMs - attemptNowMs) : null,
        },
        200,
      );
    }
  }
  return jsonResponse({ error: 'config-conflict' }, 409);
}

export async function handleAdminRequest(request, env, options) {
  const method = (request?.method || 'GET').toUpperCase();
  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: ALLOWED_METHODS_HEADERS });
  }
  if (method !== 'GET' && method !== 'POST') {
    return new Response(null, { status: 405, headers: ALLOWED_METHODS_HEADERS });
  }

  if (!isAllowedOrigin(request, env)) {
    return jsonResponse({ error: 'forbidden-origin' }, 403);
  }

  if (method === 'POST' && !hasJsonContentType(request)) {
    return jsonResponse({ error: 'unsupported-media-type' }, 415);
  }

  const adminToken = resolveEnvValue(env, 'ADMIN_TOKEN');
  if (!adminToken) {
    return jsonResponse({ error: 'admin-unconfigured' }, 503);
  }

  // 先校验凭证基本格式，缺失或格式非法时不扣减限流桶（防止无头探测锁定 unknown 共享桶）
  const providedToken = extractAdminToken(request);
  if (!providedToken || /\s/.test(providedToken)) {
    return jsonResponse({ error: 'unauthorized' }, 401);
  }

  const clientIp = getClientIp(request, options);
  const authLimiter =
    clientIp === 'unknown' ? adminUnknownAuthFailLimiter : adminAuthFailLimiter;
  // 鉴权前先预占额度，避免并发请求在 verifySecretToken 的异步窗口内绕过失败限流
  const authRate = authLimiter.consume(clientIp);
  if (!authRate.allowed) {
    return jsonResponse(
      { error: 'rate-limited', retryAfter: authRate.retryAfter },
      429,
      { 'Retry-After': String(authRate.retryAfter) },
    );
  }

  const valid = await verifySecretToken(providedToken, adminToken);
  if (!valid) {
    return jsonResponse({ error: 'unauthorized' }, 401);
  }
  authLimiter.reset(clientIp);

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

      if (section === 'recent') {
        const data = await fetchRecentLeaderboardFeed(config, url.searchParams);
        if (data && data.invalidBoard) {
          return jsonResponse({ error: 'invalid-board' }, 400);
        }
        return jsonResponse(data, 200);
      }

      if (section === 'leaderboard') {
        const data = await fetchLeaderboardList(config, url.searchParams);
        if (data && data.invalidBoard) {
          return jsonResponse({ error: 'invalid-board' }, 400);
        }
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
        return await handleLeaderboardScan(config, body);
      case 'bannedWords.upsert':
        return await handleBannedWordUpsert(config, body);
      case 'bannedWords.bulkAdd':
        return await handleBannedWordBulkAdd(config, body);
      case 'bannedWords.delete':
        return await handleBannedWordDelete(config, body);
      case 'bannedWords.test':
        return await handleBannedWordTest(config, body);
      case 'siteConfig.save':
        return await handleSiteConfigSave(config, body);
      case 'newYearShow.setStandbyReady':
        return await handleNewYearShowAction(config, 'setStandbyReady', body);
      case 'newYearShow.triggerNextMinute':
        return await handleNewYearShowAction(config, 'triggerNextMinute');
      case 'newYearShow.reset':
        return await handleNewYearShowAction(config, 'reset');
      default:
        return jsonResponse({ error: 'unknown-action' }, 400);
    }
  } catch (err) {
    console.error('[admin-api]', err);
    return jsonResponse({ error: 'upstream-error' }, 502);
  }
}
