import { cleanWord, matchBannedWords } from '../../shared/domain/bannedWords';
import {
  normalizeForWordFilter,
  normalizePlayerKey,
  sanitizePlayerName,
  validatePlayerName,
  type PlayerNameInvalidReason,
} from '../../shared/domain/playerNameGuard';
import {
  ADMIN_API_PATH,
  isAdminDemoActive,
} from './adminSession';
import { isJsonResponse } from '../lib/http';
import {
  DEFAULT_SITE_CONFIG,
  computeNextMinuteTriggerMs,
  readDevNewYearShowState,
  sanitizeSiteConfig,
  writeDevNewYearShowState,
  type SiteConfig,
} from './siteConfig';

export const MAX_SCORE = 999999;
export const MAX_SWEEPER_SECONDS = 999;

export type AdminLeaderboardBoardId =
  | 'merge'
  | 'sweeper:easy'
  | 'sweeper:medium'
  | 'sweeper:hard'
  | 'pinball';

export interface AdminLeaderboardBoardDef {
  id: AdminLeaderboardBoardId;
  label: string;
  tableName: string;
  metricLabel: string;
  sortLabel: string;
  maxValue: number;
  unit: string;
  ascending: boolean;
}

export const ADMIN_LEADERBOARD_BOARDS: readonly AdminLeaderboardBoardDef[] = [
  {
    id: 'merge',
    label: '合成芋圆子',
    tableName: 'public.merge_leaderboard',
    metricLabel: '分数',
    sortLabel: '按分数降序',
    maxValue: MAX_SCORE,
    unit: '',
    ascending: false,
  },
  {
    id: 'sweeper:easy',
    label: '菲比扫雷 · 9×9',
    tableName: 'public.sweeper_leaderboard (easy)',
    metricLabel: '用时',
    sortLabel: '按用时升序',
    maxValue: MAX_SWEEPER_SECONDS,
    unit: 's',
    ascending: true,
  },
  {
    id: 'sweeper:medium',
    label: '菲比扫雷 · 12×12',
    tableName: 'public.sweeper_leaderboard (medium)',
    metricLabel: '用时',
    sortLabel: '按用时升序',
    maxValue: MAX_SWEEPER_SECONDS,
    unit: 's',
    ascending: true,
  },
  {
    id: 'sweeper:hard',
    label: '菲比扫雷 · 16×16',
    tableName: 'public.sweeper_leaderboard (hard)',
    metricLabel: '用时',
    sortLabel: '按用时升序',
    maxValue: MAX_SWEEPER_SECONDS,
    unit: 's',
    ascending: true,
  },
  {
    id: 'pinball',
    label: 'ki维弹球',
    tableName: 'public.pinball_leaderboard',
    metricLabel: '分数',
    sortLabel: '按分数降序',
    maxValue: MAX_SCORE,
    unit: '',
    ascending: false,
  },
] as const;

export function getAdminLeaderboardBoard(id: AdminLeaderboardBoardId): AdminLeaderboardBoardDef {
  return ADMIN_LEADERBOARD_BOARDS.find((item) => item.id === id) ?? ADMIN_LEADERBOARD_BOARDS[0];
}

export interface AdminTableSummary {
  leaderboard: {
    ready: boolean;
    total: number;
    visible: number;
    hidden: number;
    topScore: number;
  };
  sweeperLeaderboard?: {
    ready: boolean;
    total: number;
    visible: number;
    hidden: number;
  };
  pinballLeaderboard?: {
    ready: boolean;
    total: number;
    visible: number;
    hidden: number;
    topScore: number;
  };
  bannedWords: {
    ready: boolean;
    total: number;
  };
  siteConfig: {
    ready: boolean;
    updatedAt: string | null;
  };
  nyPresence?: {
    ready: boolean;
    total: number;
    active: number;
  };
}

export type AdminDatabaseProvider = 'edgeone' | 'supabase';

export interface AdminRecentEntry {
  board: AdminLeaderboardBoardId;
  nameNorm: string;
  displayName: string;
  score: number;
  isHidden: boolean;
  updatedAt: string;
}

export type AdminRecentBoardFilter = 'all' | 'sweeper' | AdminLeaderboardBoardId;

export interface AdminRecentCursor {
  before: string;
  beforeBoard: AdminLeaderboardBoardId;
  beforeNameNorm: string;
}

export interface AdminRecentListResponse {
  anyReady: boolean;
  items: AdminRecentEntry[];
  hasMore: boolean;
  nextCursor: AdminRecentCursor | null;
}

export interface AdminStatus {
  supabaseConfigured: boolean;
  databaseProvider?: AdminDatabaseProvider | null;
  tables: AdminTableSummary;
  recentEntries?: AdminRecentEntry[];
}

export interface AdminLeaderboardRow {
  nameNorm: string;
  displayName: string;
  score: number;
  isHidden: boolean;
  updatedAt: string;
}

export interface AdminMatchedWord {
  word: string;
  category: string;
  exactOnly: boolean;
}

export interface AdminFlaggedRow extends AdminLeaderboardRow {
  reason: PlayerNameInvalidReason | 'banned-word';
  matchedWords: AdminMatchedWord[];
}

export interface AdminScanResult {
  scannedCount: number;
  wordCount: number;
  wordsTableReady: boolean;
  flagged: AdminFlaggedRow[];
}

export interface AdminBannedWord {
  word: string;
  category: string;
  exactOnly: boolean;
  createdAt: string;
}

export interface AdminWordTestResult {
  sanitized: string;
  normalizedKey: string;
  compactKey: string;
  guardOk: boolean;
  guardReason: PlayerNameInvalidReason | null;
  matchedWords: AdminMatchedWord[];
  allowed: boolean;
  wordsTableReady: boolean;
}

export class AdminApiError extends Error {
  code: string;
  status: number;
  detail?: string;

  constructor(code: string, status: number, detail?: string) {
    super(code);
    this.name = 'AdminApiError';
    this.code = code;
    this.status = status;
    this.detail = detail;
  }
}

export function formatAdminError(err: unknown): string {
  if (err instanceof AdminApiError) {
    switch (err.code) {
      case 'unauthorized':
        return '管理口令无效，请重新输入';
      case 'admin-unconfigured':
        return '服务端尚未配置 ADMIN_TOKEN 环境变量';
      case 'service-unconfigured':
        return '服务端尚未配置数据库环境变量（TAROKIKI_PG_URL / TAROKIKI_PG_SECRET_KEY，或兼容的 SUPABASE_URL / SUPABASE_SECRET_KEY）';
      case 'name-conflict':
        return '目标昵称已存在于排行榜中，请换一个昵称或先处理重名记录';
      case 'invalid-name':
        return err.detail === 'spam-link'
          ? '昵称不能包含链接或联系方式'
          : err.detail === 'too-long'
            ? '昵称最多 16 个字符'
            : '请输入有效的昵称';
      case 'invalid-score':
        return `分数必须是 0 到 ${MAX_SCORE} 之间的整数`;
      case 'invalid-time':
        return `用时必须是 0 到 ${MAX_SWEEPER_SECONDS} 之间的整数`;
      case 'invalid-board':
        return '未知的排行榜标识';
      case 'invalid-word':
        return '请输入有效的违禁词条';
      case 'empty-words':
        return '未识别到可导入的词条';
      case 'not-found':
        return '未找到对应记录，可能已被删除或修改';
      case 'table-missing':
        return `数据库表 public.${err.detail || ''} 尚未创建，请先执行 SQL 迁移脚本`;
      case 'function-missing':
        return `数据库函数 public.${err.detail || 'admin_rename_merge_player'} 尚未创建，请先执行 SQL 迁移脚本`;
      case 'html-fallback':
        return '当前环境未挂载 /api/admin 边缘函数（静态开发模式可先体验演示模式）';
      case 'forbidden-origin':
        return '当前请求来源未被服务端允许';
      case 'rate-limited':
        return '请求过于频繁，请稍后再试';
      case 'upstream-error':
        return '上游数据库服务暂不可用，请稍后重试';
      case 'unsupported-media-type':
        return '请求格式不受支持（需使用 JSON）';
      case 'invalid-json':
        return '请求内容不是有效的 JSON';
      case 'empty-targets':
        return '请至少选择一条目标记录';
      case 'missing-name-norm':
        return '缺少目标记录主键';
      case 'no-changes':
        return '未检测到需要修改的内容';
      case 'invalid-config':
        return '全站配置数据格式无效，已拒绝保存';
      case 'show-already-active':
        return '已预约或正在进行中，如需切回预备态请先完全重置';
      default:
        return `请求失败（${err.code}）`;
    }
  }
  return '网络请求失败，请检查连接后重试';
}

// 仅开发环境使用的内存演示数据集，生产构建会被彻底 tree-shake
interface DevDemoStore {
  leaderboards: Record<AdminLeaderboardBoardId, AdminLeaderboardRow[]>;
  bannedWords: AdminBannedWord[];
  siteConfig: SiteConfig;
  siteConfigUpdatedAt: string;
}

let devDemoStore: DevDemoStore | null = null;

function getDemoStore(): DevDemoStore {
  if (!devDemoStore) {
    const now = Date.now();
    const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
    devDemoStore = {
      leaderboards: {
        merge: [
          { nameNorm: '芋圆头号粉丝', displayName: '芋圆头号粉丝', score: 1428, isHidden: false, updatedAt: ago(3) },
          { nameNorm: '夜航听歌机', displayName: '夜航听歌机', score: 1186, isHidden: false, updatedAt: ago(42) },
          { nameNorm: '菲八啾比', displayName: '菲八啾比', score: 964, isHidden: false, updatedAt: ago(3 * 60 + 15) },
          { nameNorm: '示例敏感昵称', displayName: '示例敏感昵称', score: 820, isHidden: false, updatedAt: ago(19 * 60) },
          { nameNorm: '已隐藏示例用户', displayName: '已隐藏示例用户', score: 612, isHidden: true, updatedAt: ago(2 * 24 * 60) },
          { nameNorm: '(∠・ω< )⌒★', displayName: '(∠・ω< )⌒★', score: 540, isHidden: false, updatedAt: ago(9 * 24 * 60) },
        ],
        'sweeper:easy': [
          { nameNorm: '芋圆扫雷王', displayName: '芋圆扫雷王', score: 9, isHidden: false, updatedAt: ago(12) },
          { nameNorm: '菲八啾比', displayName: '菲八啾比', score: 14, isHidden: false, updatedAt: ago(5 * 60) },
          { nameNorm: '示例敏感昵称', displayName: '示例敏感昵称', score: 19, isHidden: false, updatedAt: ago(4 * 24 * 60) },
        ],
        'sweeper:medium': [
          { nameNorm: '蓝调晚风', displayName: '蓝调晚风', score: 42, isHidden: false, updatedAt: ago(2 * 60 + 5) },
          { nameNorm: '奶油小票', displayName: '奶油小票', score: 58, isHidden: false, updatedAt: ago(6 * 24 * 60) },
        ],
        'sweeper:hard': [
          { nameNorm: '黑海岸指挥官', displayName: '黑海岸指挥官', score: 88, isHidden: false, updatedAt: ago(26) },
        ],
        pinball: [
          { nameNorm: '菲八弹珠王', displayName: '菲八弹珠王', score: 28650, isHidden: false, updatedAt: ago(0.5) },
          { nameNorm: '芋圆头号粉丝', displayName: '芋圆头号粉丝', score: 21400, isHidden: false, updatedAt: ago(14 * 24 * 60) },
        ],
      },
      bannedWords: [
        { word: '示例敏感', category: 'general', exactOnly: false, createdAt: '2026-12-19T12:00:00Z' },
        { word: '加群领', category: 'spam', exactOnly: false, createdAt: '2026-12-19T10:30:00Z' },
        { word: 'sb', category: 'profanity', exactOnly: true, createdAt: '2026-12-19T09:00:00Z' },
      ],
      siteConfig: sanitizeSiteConfig({
        ...DEFAULT_SITE_CONFIG,
        newYearShow: readDevNewYearShowState() ?? DEFAULT_SITE_CONFIG.newYearShow,
      }),
      siteConfigUpdatedAt: new Date().toISOString(),
    };
  }
  return devDemoStore;
}

function buildDemoStatus(): AdminStatus {
  const store = getDemoStore();
  const mergeRows = store.leaderboards.merge;
  const hidden = mergeRows.filter((r) => r.isHidden).length;
  const visibleRows = mergeRows.filter((r) => !r.isHidden);
  const topScore = visibleRows.reduce((max, r) => Math.max(max, r.score), 0);
  const sweeperRows = [
    ...store.leaderboards['sweeper:easy'],
    ...store.leaderboards['sweeper:medium'],
    ...store.leaderboards['sweeper:hard'],
  ];
  const sweeperHidden = sweeperRows.filter((r) => r.isHidden).length;
  const recentEntries: AdminRecentEntry[] = (
    ['merge', 'sweeper:easy', 'sweeper:medium', 'sweeper:hard', 'pinball'] as const
  )
    .flatMap((board) =>
      store.leaderboards[board].map((row) => ({
        board,
        nameNorm: row.nameNorm,
        displayName: row.displayName,
        score: row.score,
        isHidden: row.isHidden,
        updatedAt: row.updatedAt,
      })),
    )
    .sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0))
    .slice(0, 5);
  return {
    supabaseConfigured: true,
    databaseProvider: null,
    tables: {
      leaderboard: {
        ready: true,
        total: mergeRows.length,
        visible: mergeRows.length - hidden,
        hidden,
        topScore,
      },
      sweeperLeaderboard: {
        ready: true,
        total: sweeperRows.length,
        visible: sweeperRows.length - sweeperHidden,
        hidden: sweeperHidden,
      },
      pinballLeaderboard: {
        ready: true,
        total: store.leaderboards.pinball.length,
        visible: store.leaderboards.pinball.filter((r) => !r.isHidden).length,
        hidden: store.leaderboards.pinball.filter((r) => r.isHidden).length,
        topScore: store.leaderboards.pinball
          .filter((r) => !r.isHidden)
          .reduce((max, r) => Math.max(max, r.score), 0),
      },
      bannedWords: {
        ready: true,
        total: store.bannedWords.length,
      },
      siteConfig: {
        ready: true,
        updatedAt: store.siteConfigUpdatedAt,
      },
      nyPresence: {
        ready: true,
        total: 12,
        active: 5,
      },
    },
    recentEntries,
  };
}

async function rawAdminRequest<T>(
  token: string,
  method: 'GET' | 'POST',
  url: string,
  body?: unknown,
): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    cache: 'no-store',
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (!isJsonResponse(res)) {
    throw new AdminApiError('html-fallback', res.status);
  }

  const raw: unknown = await res.json();
  const data = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  if (!res.ok) {
    const code = typeof data.error === 'string' ? data.error : `http-${res.status}`;
    const detail =
      typeof data.reason === 'string'
        ? data.reason
        : typeof data.table === 'string'
          ? data.table
          : typeof data.function === 'string'
            ? data.function
            : undefined;
    throw new AdminApiError(code, res.status, detail);
  }
  return raw as T;
}

export async function adminVerify(token: string): Promise<{ ok: true; status: AdminStatus }> {
  if (import.meta.env.DEV && isAdminDemoActive()) {
    return { ok: true, status: buildDemoStatus() };
  }
  return rawAdminRequest(token, 'POST', ADMIN_API_PATH, { action: 'verify' });
}

export async function adminGetStatus(token: string): Promise<AdminStatus> {
  if (import.meta.env.DEV && isAdminDemoActive()) {
    return buildDemoStatus();
  }
  return rawAdminRequest(token, 'GET', `${ADMIN_API_PATH}?section=status`);
}

function compareDemoRecentEntries(
  a: { updatedAt: string; board: string; nameNorm: string },
  b: { updatedAt: string; board: string; nameNorm: string },
): number {
  const ta = Date.parse(a.updatedAt) || 0;
  const tb = Date.parse(b.updatedAt) || 0;
  if (tb !== ta) return tb - ta;
  if (a.board !== b.board) return a.board < b.board ? -1 : 1;
  if (a.nameNorm !== b.nameNorm) return a.nameNorm < b.nameNorm ? -1 : 1;
  return 0;
}

export async function adminListRecentEntries(
  token: string,
  params: {
    board?: AdminRecentBoardFilter;
    filter?: 'all' | 'visible' | 'hidden';
    q?: string;
    limit?: number;
    cursor?: AdminRecentCursor | null;
  } = {},
): Promise<AdminRecentListResponse> {
  const board = params.board || 'all';
  const filter = params.filter || 'all';
  const limit = Math.min(100, Math.max(1, params.limit ?? 30));
  if (import.meta.env.DEV && isAdminDemoActive()) {
    const store = getDemoStore();
    const targetBoards: AdminLeaderboardBoardId[] =
      board === 'all'
        ? ['merge', 'sweeper:easy', 'sweeper:medium', 'sweeper:hard', 'pinball']
        : board === 'sweeper'
          ? ['sweeper:easy', 'sweeper:medium', 'sweeper:hard']
          : [board];
    const q = (params.q || '').trim().toLowerCase();
    let list: AdminRecentEntry[] = targetBoards.flatMap((boardId) =>
      store.leaderboards[boardId]
        .filter((row) => {
          if (filter === 'visible' && row.isHidden) return false;
          if (filter === 'hidden' && !row.isHidden) return false;
          if (
            q &&
            !row.displayName.toLowerCase().includes(q) &&
            !row.nameNorm.toLowerCase().includes(q)
          ) {
            return false;
          }
          return true;
        })
        .map((row) => ({
          board: boardId,
          nameNorm: row.nameNorm,
          displayName: row.displayName,
          score: row.score,
          isHidden: row.isHidden,
          updatedAt: row.updatedAt,
        })),
    );
    if (params.cursor) {
      const cursorEntry = {
        updatedAt: params.cursor.before,
        board: params.cursor.beforeBoard,
        nameNorm: params.cursor.beforeNameNorm,
      };
      list = list.filter((entry) => compareDemoRecentEntries(entry, cursorEntry) > 0);
    }
    list.sort(compareDemoRecentEntries);
    const hasMore = list.length > limit;
    const items = list.slice(0, limit);
    const last = items[items.length - 1];
    return {
      anyReady: true,
      items,
      hasMore,
      nextCursor:
        hasMore && last
          ? {
              before: last.updatedAt,
              beforeBoard: last.board,
              beforeNameNorm: last.nameNorm,
            }
          : null,
    };
  }
  const sp = new URLSearchParams({ section: 'recent', board, filter, limit: String(limit) });
  if (params.q) sp.set('q', params.q);
  if (params.cursor) {
    sp.set('before', params.cursor.before);
    sp.set('beforeBoard', params.cursor.beforeBoard);
    sp.set('beforeNameNorm', params.cursor.beforeNameNorm);
  }
  return rawAdminRequest(token, 'GET', `${ADMIN_API_PATH}?${sp.toString()}`);
}

export async function adminListLeaderboard(
  token: string,
  params: {
    board?: AdminLeaderboardBoardId;
    q?: string;
    filter?: 'all' | 'visible' | 'hidden';
    sort?: 'score' | 'updated' | 'name';
    limit?: number;
    offset?: number;
  },
): Promise<{ tableReady: boolean; items: AdminLeaderboardRow[]; total: number }> {
  const board = params.board || 'merge';
  const def = getAdminLeaderboardBoard(board);
  if (import.meta.env.DEV && isAdminDemoActive()) {
    const store = getDemoStore();
    const q = (params.q || '').trim().toLowerCase();
    let list = store.leaderboards[board].filter((item) => {
      if (params.filter === 'visible' && item.isHidden) return false;
      if (params.filter === 'hidden' && !item.isHidden) return false;
      if (q && !item.displayName.toLowerCase().includes(q) && !item.nameNorm.includes(q)) return false;
      return true;
    });
    const sort = params.sort || 'score';
    list = [...list].sort((a, b) => {
      if (sort === 'updated') return b.updatedAt.localeCompare(a.updatedAt);
      if (sort === 'name') return a.displayName.localeCompare(b.displayName);
      if (a.score !== b.score) return def.ascending ? a.score - b.score : b.score - a.score;
      return a.updatedAt.localeCompare(b.updatedAt);
    });
    const offset = params.offset || 0;
    const limit = params.limit || 50;
    return { tableReady: true, items: list.slice(offset, offset + limit), total: list.length };
  }
  const sp = new URLSearchParams({ section: 'leaderboard', board });
  if (params.q) sp.set('q', params.q);
  if (params.filter) sp.set('filter', params.filter);
  if (params.sort) sp.set('sort', params.sort);
  if (params.limit) sp.set('limit', String(params.limit));
  if (params.offset !== undefined) sp.set('offset', String(params.offset));
  return rawAdminRequest(token, 'GET', `${ADMIN_API_PATH}?${sp.toString()}`);
}

export async function adminUpdateLeaderboard(
  token: string,
  payload: {
    board?: AdminLeaderboardBoardId;
    nameNorm: string;
    displayName?: string;
    score?: number;
    isHidden?: boolean;
  },
): Promise<{ item: AdminLeaderboardRow; method: string }> {
  const board = payload.board || 'merge';
  if (import.meta.env.DEV && isAdminDemoActive()) {
    const store = getDemoStore();
    const list = store.leaderboards[board];
    const idx = list.findIndex((r) => r.nameNorm === payload.nameNorm);
    if (idx < 0) throw new AdminApiError('not-found', 404);
    const current = list[idx];
    let nextNorm = current.nameNorm;
    let nextName = current.displayName;
    if (typeof payload.displayName === 'string') {
      const check = validatePlayerName(payload.displayName);
      if (!check.ok) throw new AdminApiError('invalid-name', 400, check.reason);
      if (
        check.normalizedKey !== current.nameNorm &&
        list.some((r) => r.nameNorm === check.normalizedKey)
      ) {
        throw new AdminApiError('name-conflict', 409);
      }
      nextNorm = check.normalizedKey;
      nextName = check.name;
    }
    const updated: AdminLeaderboardRow = {
      nameNorm: nextNorm,
      displayName: nextName,
      score: typeof payload.score === 'number' ? payload.score : current.score,
      isHidden: typeof payload.isHidden === 'boolean' ? payload.isHidden : current.isHidden,
      updatedAt: current.updatedAt,
    };
    list[idx] = updated;
    return { item: updated, method: 'demo' };
  }
  return rawAdminRequest(token, 'POST', ADMIN_API_PATH, {
    action: 'leaderboard.update',
    ...payload,
    board,
  });
}

export async function adminCreateLeaderboard(
  token: string,
  payload: { board?: AdminLeaderboardBoardId; displayName: string; score: number; isHidden: boolean },
): Promise<{ item: AdminLeaderboardRow }> {
  const board = payload.board || 'merge';
  if (import.meta.env.DEV && isAdminDemoActive()) {
    const store = getDemoStore();
    const list = store.leaderboards[board];
    const check = validatePlayerName(payload.displayName);
    if (!check.ok) throw new AdminApiError('invalid-name', 400, check.reason);
    if (list.some((r) => r.nameNorm === check.normalizedKey)) {
      throw new AdminApiError('name-conflict', 409);
    }
    const item: AdminLeaderboardRow = {
      nameNorm: check.normalizedKey,
      displayName: check.name,
      score: payload.score,
      isHidden: payload.isHidden,
      updatedAt: new Date().toISOString(),
    };
    list.push(item);
    return { item };
  }
  return rawAdminRequest(token, 'POST', ADMIN_API_PATH, {
    action: 'leaderboard.create',
    ...payload,
    board,
  });
}

export async function adminDeleteLeaderboard(
  token: string,
  nameNorm: string,
  board: AdminLeaderboardBoardId = 'merge',
): Promise<void> {
  if (import.meta.env.DEV && isAdminDemoActive()) {
    const store = getDemoStore();
    store.leaderboards[board] = store.leaderboards[board].filter((r) => r.nameNorm !== nameNorm);
    return;
  }
  await rawAdminRequest(token, 'POST', ADMIN_API_PATH, {
    action: 'leaderboard.delete',
    board,
    nameNorm,
  });
}

export async function adminBulkHideLeaderboard(
  token: string,
  nameNorms: string[],
  isHidden: boolean,
  board: AdminLeaderboardBoardId = 'merge',
): Promise<{ ok: true; count: number }> {
  if (import.meta.env.DEV && isAdminDemoActive()) {
    const store = getDemoStore();
    const set = new Set(nameNorms);
    store.leaderboards[board] = store.leaderboards[board].map((r) =>
      set.has(r.nameNorm) ? { ...r, isHidden } : r,
    );
    return { ok: true, count: nameNorms.length };
  }
  return rawAdminRequest(token, 'POST', ADMIN_API_PATH, {
    action: 'leaderboard.bulkHide',
    board,
    nameNorms,
    isHidden,
  });
}

export async function adminScanLeaderboard(
  token: string,
  board: AdminLeaderboardBoardId = 'merge',
): Promise<AdminScanResult> {
  if (import.meta.env.DEV && isAdminDemoActive()) {
    const store = getDemoStore();
    const list = store.leaderboards[board];
    const flagged: AdminFlaggedRow[] = [];
    for (const row of list) {
      const check = validatePlayerName(row.displayName);
      const matchedWords = matchBannedWords(row.displayName, store.bannedWords);
      if (!check.ok || matchedWords.length > 0) {
        flagged.push({
          ...row,
          reason: !check.ok ? check.reason : 'banned-word',
          matchedWords,
        });
      }
    }
    return {
      scannedCount: list.length,
      wordCount: store.bannedWords.length,
      wordsTableReady: true,
      flagged,
    };
  }
  return rawAdminRequest(token, 'POST', ADMIN_API_PATH, { action: 'leaderboard.scan', board });
}

export async function adminListBannedWords(
  token: string,
): Promise<{ tableReady: boolean; items: AdminBannedWord[] }> {
  if (import.meta.env.DEV && isAdminDemoActive()) {
    return { tableReady: true, items: [...getDemoStore().bannedWords] };
  }
  return rawAdminRequest(token, 'GET', `${ADMIN_API_PATH}?section=banned-words`);
}

export async function adminUpsertBannedWord(
  token: string,
  payload: { word: string; category: string; exactOnly: boolean },
): Promise<{ item: AdminBannedWord }> {
  if (import.meta.env.DEV && isAdminDemoActive()) {
    const store = getDemoStore();
    const word = cleanWord(payload.word);
    if (!word) throw new AdminApiError('invalid-word', 400);
    const existing = store.bannedWords.findIndex((w) => w.word === word);
    const item: AdminBannedWord = {
      word,
      category: payload.category.trim() || 'general',
      exactOnly: payload.exactOnly,
      createdAt: new Date().toISOString(),
    };
    if (existing >= 0) store.bannedWords[existing] = item;
    else store.bannedWords.unshift(item);
    return { item };
  }
  return rawAdminRequest(token, 'POST', ADMIN_API_PATH, { action: 'bannedWords.upsert', ...payload });
}

export async function adminBulkAddBannedWords(
  token: string,
  payload: { words: string; category: string; exactOnly: boolean },
): Promise<{ ok: true; count: number }> {
  if (import.meta.env.DEV && isAdminDemoActive()) {
    const store = getDemoStore();
    const list = Array.from(
      new Set(
        payload.words
          .split(/[\r\n,，]+/)
          .map((s) => cleanWord(s))
          .filter(Boolean),
      ),
    ).slice(0, 500);
    if (list.length === 0) throw new AdminApiError('empty-words', 400);
    for (const word of list) {
      const idx = store.bannedWords.findIndex((w) => w.word === word);
      const item: AdminBannedWord = {
        word,
        category: payload.category.trim() || 'general',
        exactOnly: payload.exactOnly,
        createdAt: new Date().toISOString(),
      };
      if (idx >= 0) store.bannedWords[idx] = item;
      else store.bannedWords.unshift(item);
    }
    return { ok: true, count: list.length };
  }
  return rawAdminRequest(token, 'POST', ADMIN_API_PATH, { action: 'bannedWords.bulkAdd', ...payload });
}

export async function adminDeleteBannedWord(token: string, word: string): Promise<void> {
  if (import.meta.env.DEV && isAdminDemoActive()) {
    const store = getDemoStore();
    store.bannedWords = store.bannedWords.filter((w) => w.word !== word);
    return;
  }
  await rawAdminRequest(token, 'POST', ADMIN_API_PATH, { action: 'bannedWords.delete', word });
}

export async function adminTestBannedWord(
  token: string,
  name: string,
): Promise<AdminWordTestResult> {
  if (import.meta.env.DEV && isAdminDemoActive()) {
    const sanitized = sanitizePlayerName(name);
    const check = validatePlayerName(name);
    const matchedWords = sanitized ? matchBannedWords(sanitized, getDemoStore().bannedWords) : [];
    return {
      sanitized,
      normalizedKey: check.ok ? check.normalizedKey : normalizePlayerKey(sanitized),
      compactKey: normalizeForWordFilter(sanitized),
      guardOk: check.ok,
      guardReason: check.ok ? null : check.reason,
      matchedWords,
      allowed: check.ok && matchedWords.length === 0,
      wordsTableReady: true,
    };
  }
  return rawAdminRequest(token, 'POST', ADMIN_API_PATH, { action: 'bannedWords.test', name });
}

export async function adminGetSiteConfig(
  token: string,
): Promise<{ config: SiteConfig; tableReady: boolean; updatedAt: string | null }> {
  if (import.meta.env.DEV && isAdminDemoActive()) {
    const store = getDemoStore();
    return {
      config: sanitizeSiteConfig(store.siteConfig),
      tableReady: true,
      updatedAt: store.siteConfigUpdatedAt,
    };
  }
  return rawAdminRequest(token, 'GET', `${ADMIN_API_PATH}?section=site-config`);
}

export async function adminSaveSiteConfig(
  token: string,
  config: SiteConfig,
): Promise<{ config: SiteConfig; updatedAt: string }> {
  if (import.meta.env.DEV && isAdminDemoActive()) {
    const store = getDemoStore();
    store.siteConfig = sanitizeSiteConfig(config);
    store.siteConfigUpdatedAt = new Date().toISOString();
    return { config: store.siteConfig, updatedAt: store.siteConfigUpdatedAt };
  }
  return rawAdminRequest(token, 'POST', ADMIN_API_PATH, { action: 'siteConfig.save', config });
}

export interface AdminNewYearShowActionResult {
  config: SiteConfig;
  updatedAt: string;
  serverNowMs: number;
  leadMs: number | null;
}

export async function adminSetNewYearShowStandby(
  token: string,
  ready: boolean,
): Promise<AdminNewYearShowActionResult> {
  if (import.meta.env.DEV && isAdminDemoActive()) {
    const store = getDemoStore();
    const prevShow = readDevNewYearShowState() ?? store.siteConfig.newYearShow;
    if (prevShow.triggerAtMs !== null) {
      throw new AdminApiError('show-already-active', 409);
    }
    const serverNowMs = Date.now();
    const nextRunId = Math.max(prevShow.runId + 1, serverNowMs);
    const nextShow = {
      triggerAtMs: null,
      runId: nextRunId,
      peakPresence: null,
      standbyReady: ready,
    };
    store.siteConfig = sanitizeSiteConfig({
      ...store.siteConfig,
      newYearShow: nextShow,
    });
    store.siteConfigUpdatedAt = new Date(serverNowMs).toISOString();
    writeDevNewYearShowState(nextShow);
    return {
      config: store.siteConfig,
      updatedAt: store.siteConfigUpdatedAt,
      serverNowMs,
      leadMs: null,
    };
  }
  return rawAdminRequest(token, 'POST', ADMIN_API_PATH, {
    action: 'newYearShow.setStandbyReady',
    ready,
  });
}

export async function adminTriggerNewYearShowNextMinute(
  token: string,
): Promise<AdminNewYearShowActionResult> {
  if (import.meta.env.DEV && isAdminDemoActive()) {
    const store = getDemoStore();
    const serverNowMs = Date.now();
    const prevShow = readDevNewYearShowState() ?? store.siteConfig.newYearShow;
    const triggerAtMs = computeNextMinuteTriggerMs(serverNowMs);
    const nextRunId = Math.max(prevShow.runId + 1, serverNowMs);
    const nextShow = {
      triggerAtMs,
      runId: nextRunId,
      peakPresence: null,
      standbyReady: false,
    };
    store.siteConfig = sanitizeSiteConfig({
      ...store.siteConfig,
      newYearShow: nextShow,
    });
    store.siteConfigUpdatedAt = new Date(serverNowMs).toISOString();
    writeDevNewYearShowState(nextShow);
    return {
      config: store.siteConfig,
      updatedAt: store.siteConfigUpdatedAt,
      serverNowMs,
      leadMs: Math.max(0, triggerAtMs - serverNowMs),
    };
  }
  return rawAdminRequest(token, 'POST', ADMIN_API_PATH, {
    action: 'newYearShow.triggerNextMinute',
  });
}

export async function adminResetNewYearShow(
  token: string,
): Promise<AdminNewYearShowActionResult> {
  if (import.meta.env.DEV && isAdminDemoActive()) {
    const store = getDemoStore();
    const serverNowMs = Date.now();
    const prevShow = readDevNewYearShowState() ?? store.siteConfig.newYearShow;
    const nextRunId = Math.max(prevShow.runId + 1, serverNowMs);
    const nextShow = {
      triggerAtMs: null,
      runId: nextRunId,
      peakPresence: null,
      standbyReady: false,
    };
    store.siteConfig = sanitizeSiteConfig({
      ...store.siteConfig,
      newYearShow: nextShow,
    });
    store.siteConfigUpdatedAt = new Date(serverNowMs).toISOString();
    writeDevNewYearShowState(nextShow);
    return {
      config: store.siteConfig,
      updatedAt: store.siteConfigUpdatedAt,
      serverNowMs,
      leadMs: null,
    };
  }
  return rawAdminRequest(token, 'POST', ADMIN_API_PATH, {
    action: 'newYearShow.reset',
  });
}
