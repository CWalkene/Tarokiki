import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Download,
  Eye,
  EyeOff,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import {
  MAX_PLAYER_NAME_LENGTH,
  normalizePlayerKey,
  validatePlayerName,
} from '../../../shared/domain/playerNameGuard';
import {
  ADMIN_LEADERBOARD_BOARDS,
  type AdminFlaggedRow,
  type AdminLeaderboardBoardId,
  type AdminLeaderboardRow,
  AdminApiError,
  adminBulkHideLeaderboard,
  adminCreateLeaderboard,
  adminDeleteLeaderboard,
  adminListLeaderboard,
  adminScanLeaderboard,
  adminUpdateLeaderboard,
  formatAdminError,
  getAdminLeaderboardBoard,
} from '../../services/adminApi';
import { AdminCheckbox } from './AdminCheckbox';
import { AnimatedModal, AnimatedPresence } from './AdminMotion';

interface AdminLeaderboardFocusRequest {
  board: AdminLeaderboardBoardId;
  query: string;
  seq: number;
}

interface AdminLeaderboardTabProps {
  token: string;
  focusTarget?: AdminLeaderboardFocusRequest | null;
  onConsumeFocusTarget?: () => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
  onDataChanged: () => void;
  onUnauthorized?: (message?: string) => void;
}

const REASON_LABEL: Record<string, string> = {
  'banned-word': '命中违禁词',
  'spam-link': '疑似外链/引流号',
  'too-long': '超过长度限制',
  empty: '空昵称',
};

export const AdminLeaderboardTab: React.FC<AdminLeaderboardTabProps> = ({
  token,
  focusTarget,
  onConsumeFocusTarget,
  onNotify,
  onDataChanged,
  onUnauthorized,
}) => {
  const [board, setBoard] = useState<AdminLeaderboardBoardId>(() => focusTarget?.board ?? 'merge');
  const activeBoardRef = useRef<AdminLeaderboardBoardId>(board);
  activeBoardRef.current = board;
  const boardDef = getAdminLeaderboardBoard(board);
  const invalidMetricCode = boardDef.ascending ? 'invalid-time' : 'invalid-score';

  const [items, setItems] = useState<AdminLeaderboardRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [tableReady, setTableReady] = useState(true);

  const [searchInput, setSearchInput] = useState(() => focusTarget?.query ?? '');
  const [appliedQuery, setAppliedQuery] = useState(() => focusTarget?.query.trim() ?? '');
  const consumedFocusSeqRef = useRef<number | null>(focusTarget?.seq ?? null);
  const [filter, setFilter] = useState<'all' | 'visible' | 'hidden'>('all');
  const [sort, setSort] = useState<'score' | 'updated' | 'name'>('score');
  const [page, setPage] = useState(0);
  const pageSize = 30;
  const loadSeqRef = useRef(0);

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [scanning, setScanning] = useState(false);
  const [scanResult, setScanResult] = useState<{
    scannedCount: number;
    wordCount: number;
    wordsTableReady: boolean;
    flagged: AdminFlaggedRow[];
  } | null>(null);
  const [onlyFlagged, setOnlyFlagged] = useState(false);

  const [editingRow, setEditingRow] = useState<AdminLeaderboardRow | null>(null);
  const [editName, setEditName] = useState('');
  const [editScore, setEditScore] = useState('');
  const [editHidden, setEditHidden] = useState(false);
  const [editSaving, setEditSaving] = useState(false);
  const editSaveSeqRef = useRef(0);

  const [createOpen, setCreateOpen] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createScore, setCreateScore] = useState('0');
  const [createHidden, setCreateHidden] = useState(false);
  const [createSaving, setCreateSaving] = useState(false);
  const createSaveSeqRef = useRef(0);

  const [pendingDelete, setPendingDelete] = useState<string | null>(null);

  const handleRequestError = useCallback(
    (err: unknown) => {
      if (err instanceof AdminApiError && err.status === 401) {
        onUnauthorized?.(formatAdminError(err));
        return;
      }
      onNotify('error', formatAdminError(err));
    },
    [onNotify, onUnauthorized],
  );

  useEffect(() => {
    if (!focusTarget) return;
    if (focusTarget.seq !== consumedFocusSeqRef.current) {
      consumedFocusSeqRef.current = focusTarget.seq;
      activeBoardRef.current = focusTarget.board;
      loadSeqRef.current += 1;
      editSaveSeqRef.current += 1;
      createSaveSeqRef.current += 1;
      setBoard(focusTarget.board);
      setSearchInput(focusTarget.query);
      setAppliedQuery(focusTarget.query.trim());
      setFilter('all');
      setPage(0);
      setSelected(new Set());
      setScanResult(null);
      setOnlyFlagged(false);
      setPendingDelete(null);
      setEditingRow(null);
      setCreateOpen(false);
    }
    onConsumeFocusTarget?.();
  }, [focusTarget, onConsumeFocusTarget]);

  // 搜索输入防抖 300ms 后再更新生效查询词并回到第一页
  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === appliedQuery) return;
    const timer = window.setTimeout(() => {
      setPage(0);
      setAppliedQuery(trimmed);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [appliedQuery, searchInput]);

  useEffect(() => {
    return () => {
      loadSeqRef.current += 1;
      editSaveSeqRef.current += 1;
      createSaveSeqRef.current += 1;
    };
  }, []);

  const loadList = useCallback(
    async (overridePage?: number) => {
      const originBoard = board;
      const seq = ++loadSeqRef.current;
      setLoading(true);
      try {
        const nextPage = overridePage ?? page;
        const res = await adminListLeaderboard(token, {
          board: originBoard,
          q: appliedQuery,
          filter,
          sort,
          limit: pageSize,
          offset: nextPage * pageSize,
        });
        if (seq !== loadSeqRef.current || originBoard !== activeBoardRef.current) return;
        setTableReady(res.tableReady);
        setItems(res.items);
        setTotal(res.total);
        setSelected(new Set());
      } catch (err) {
        if (seq !== loadSeqRef.current || originBoard !== activeBoardRef.current) {
          if (err instanceof AdminApiError && err.status === 401) {
            handleRequestError(err);
          }
          return;
        }
        handleRequestError(err);
      } finally {
        if (seq === loadSeqRef.current && originBoard === activeBoardRef.current) {
          setLoading(false);
        }
      }
    },
    [appliedQuery, board, filter, handleRequestError, page, sort, token],
  );

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchInput.trim();
    setOnlyFlagged(false);
    if (trimmed !== appliedQuery) {
      setPage(0);
      setAppliedQuery(trimmed);
      return;
    }
    if (page !== 0) {
      setPage(0);
      return;
    }
    void loadList(0);
  };

  const handleScan = async () => {
    const originBoard = board;
    setScanning(true);
    try {
      const res = await adminScanLeaderboard(token, originBoard);
      if (originBoard !== activeBoardRef.current) return;
      setScanResult(res);
      if (res.flagged.length > 0) {
        setOnlyFlagged(true);
        onNotify('success', `扫描完成：共检测 ${res.scannedCount} 条，发现 ${res.flagged.length} 条疑似异常`);
      } else {
        setOnlyFlagged(false);
        onNotify('success', `扫描完成：共检测 ${res.scannedCount} 条，未发现异常昵称`);
      }
    } catch (err) {
      if (originBoard !== activeBoardRef.current) {
        if (err instanceof AdminApiError && err.status === 401) {
          handleRequestError(err);
        }
        return;
      }
      handleRequestError(err);
    } finally {
      if (originBoard === activeBoardRef.current) {
        setScanning(false);
      }
    }
  };

  const openEditModal = (row: AdminLeaderboardRow) => {
    setEditingRow(row);
    setEditName(row.displayName);
    setEditScore(String(row.score));
    setEditHidden(row.isHidden);
  };

  const parseStrictInteger = (raw: string, max: number): number | null => {
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const value = Number(trimmed);
    if (!Number.isSafeInteger(value) || value < 0 || value > max) return null;
    return value;
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRow) return;
    const originBoard = board;
    const originRow = editingRow;
    const nameCheck = validatePlayerName(editName);
    if (!nameCheck.ok) {
      onNotify('error', formatAdminError(new AdminApiError('invalid-name', 400, nameCheck.reason)));
      return;
    }
    const parsedScore = parseStrictInteger(editScore, boardDef.maxValue);
    if (parsedScore === null) {
      onNotify('error', formatAdminError(new AdminApiError(invalidMetricCode, 400)));
      return;
    }

    const saveSeq = ++editSaveSeqRef.current;
    setEditSaving(true);
    try {
      const res = await adminUpdateLeaderboard(token, {
        board: originBoard,
        nameNorm: originRow.nameNorm,
        displayName: nameCheck.name,
        score: parsedScore,
        isHidden: editHidden,
      });
      const renamedHint =
        originRow.nameNorm !== res.item.nameNorm
          ? `（已改名，方式：${res.method === 'rpc' ? '事务 RPC' : res.method}）`
          : '';
      onNotify('success', `已保存「${res.item.displayName}」${renamedHint}`);
      onDataChanged();
      if (originBoard !== activeBoardRef.current) return;
      setEditingRow(null);
      setScanResult((prev) =>
        prev
          ? {
              ...prev,
              flagged: prev.flagged.filter((f) => f.nameNorm !== originRow.nameNorm),
            }
          : null,
      );
      void loadList();
    } catch (err) {
      if (originBoard !== activeBoardRef.current) {
        if (err instanceof AdminApiError && err.status === 401) {
          handleRequestError(err);
        }
        return;
      }
      handleRequestError(err);
    } finally {
      if (saveSeq === editSaveSeqRef.current) {
        setEditSaving(false);
      }
    }
  };

  const handleToggleHidden = async (row: AdminLeaderboardRow) => {
    const originBoard = board;
    try {
      const nextHidden = !row.isHidden;
      await adminUpdateLeaderboard(token, {
        board: originBoard,
        nameNorm: row.nameNorm,
        isHidden: nextHidden,
      });
      onNotify('success', nextHidden ? `已隐藏「${row.displayName}」` : `已恢复展示「${row.displayName}」`);
      onDataChanged();
      if (originBoard !== activeBoardRef.current) return;
      void loadList();
      setScanResult((prev) =>
        prev
          ? {
              ...prev,
              flagged: prev.flagged.map((f) =>
                f.nameNorm === row.nameNorm ? { ...f, isHidden: nextHidden } : f,
              ),
            }
          : null,
      );
    } catch (err) {
      if (originBoard !== activeBoardRef.current) {
        if (err instanceof AdminApiError && err.status === 401) {
          handleRequestError(err);
        }
        return;
      }
      handleRequestError(err);
    }
  };

  const handleDelete = async (row: AdminLeaderboardRow) => {
    const originBoard = board;
    try {
      await adminDeleteLeaderboard(token, row.nameNorm, originBoard);
      onNotify('success', `已彻底删除「${row.displayName}」`);
      onDataChanged();
      if (originBoard !== activeBoardRef.current) return;
      setPendingDelete(null);
      setScanResult((prev) =>
        prev
          ? {
              ...prev,
              flagged: prev.flagged.filter((f) => f.nameNorm !== row.nameNorm),
            }
          : null,
      );
      void loadList();
    } catch (err) {
      if (originBoard !== activeBoardRef.current) {
        if (err instanceof AdminApiError && err.status === 401) {
          handleRequestError(err);
        }
        return;
      }
      handleRequestError(err);
    }
  };

  const handleBulkHide = async (hidden: boolean) => {
    if (selected.size === 0) return;
    const originBoard = board;
    const targetList = Array.from(selected);
    const truncated = targetList.length > 100;
    const submitted = truncated ? targetList.slice(0, 100) : targetList;
    try {
      const res = await adminBulkHideLeaderboard(token, submitted, hidden, originBoard);
      const truncatedHint = truncated ? '（单次最多处理 100 条，已截断）' : '';
      onNotify(
        'success',
        `已批量${hidden ? '隐藏' : '恢复'} ${res.count} 条记录${truncatedHint}`,
      );
      onDataChanged();
      if (originBoard !== activeBoardRef.current) return;
      setSelected(new Set());
      void loadList();
    } catch (err) {
      if (originBoard !== activeBoardRef.current) {
        if (err instanceof AdminApiError && err.status === 401) {
          handleRequestError(err);
        }
        return;
      }
      handleRequestError(err);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const originBoard = board;
    const check = validatePlayerName(createName);
    if (!check.ok) {
      onNotify('error', formatAdminError(new AdminApiError('invalid-name', 400, check.reason)));
      return;
    }
    const parsedScore = parseStrictInteger(createScore, boardDef.maxValue);
    if (parsedScore === null) {
      onNotify('error', formatAdminError(new AdminApiError(invalidMetricCode, 400)));
      return;
    }
    const saveSeq = ++createSaveSeqRef.current;
    setCreateSaving(true);
    try {
      await adminCreateLeaderboard(token, {
        board: originBoard,
        displayName: check.name,
        score: parsedScore,
        isHidden: createHidden,
      });
      onNotify('success', `已添加「${check.name}」`);
      onDataChanged();
      if (originBoard !== activeBoardRef.current) return;
      setCreateOpen(false);
      setCreateName('');
      setCreateScore('0');
      setCreateHidden(false);
      void loadList(0);
    } catch (err) {
      if (originBoard !== activeBoardRef.current) {
        if (err instanceof AdminApiError && err.status === 401) {
          handleRequestError(err);
        }
        return;
      }
      handleRequestError(err);
    } finally {
      if (saveSeq === createSaveSeqRef.current) {
        setCreateSaving(false);
      }
    }
  };

  const handleExportJson = () => {
    const rows = onlyFlagged && scanResult ? scanResult.flagged : items;
    const blob = new Blob([JSON.stringify(rows, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${board.replace(':', '-')}-leaderboard-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const displayRows: (AdminLeaderboardRow | AdminFlaggedRow)[] =
    onlyFlagged && scanResult ? scanResult.flagged : items;

  const flaggedMap = new Map<string, AdminFlaggedRow>();
  if (scanResult) {
    for (const f of scanResult.flagged) flaggedMap.set(f.nameNorm, f);
  }

  const allSelected =
    displayRows.length > 0 && displayRows.every((row) => selected.has(row.nameNorm));
  const someSelected =
    !allSelected && displayRows.some((row) => selected.has(row.nameNorm));

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelected(new Set());
    } else {
      setSelected(new Set(displayRows.map((row) => row.nameNorm)));
    }
  };

  const toggleSelectOne = (nameNorm: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(nameNorm)) next.delete(nameNorm);
      else next.add(nameNorm);
      return next;
    });
  };

  const editPreviewNorm = editName.trim() ? normalizePlayerKey(editName) : '';
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="page-rise-list space-y-4">
      {/* 标题与快捷操作 */}
      <div
        className="flex flex-wrap items-center justify-between gap-3"
        style={{ '--page-rise-delay': '40ms' } as React.CSSProperties}
      >
        <div>
          <h2 className="font-display text-xl font-semibold text-[var(--color-ink)]">
            排行榜治理
          </h2>
          <p className="mt-0.5 text-xs text-[var(--color-ink-soft)]">
            统一管理站内各游戏全网排行榜：审核、改名（同步更新主键）、改成绩、隐藏或删除违规记录。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleScan()}
            disabled={scanning || !tableReady}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#d94a6c]/40 bg-[#fff1f4] px-3.5 py-2 text-xs font-medium text-[#b53253] transition-colors hover:bg-[#ffe4ea] disabled:opacity-60"
          >
            {scanning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldAlert className="h-3.5 w-3.5" />}
            <span>一键扫描违禁词</span>
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            disabled={!tableReady}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[linear-gradient(135deg,#e8a4bd_0%,#c97595_100%)] px-3.5 py-2 text-xs font-medium text-white shadow-sm disabled:opacity-60"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>手动补录</span>
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="glass-card inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-2 text-xs font-medium text-[var(--color-ink-soft)] hover:text-[var(--color-ink)]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>导出 JSON</span>
          </button>
        </div>
      </div>

      {/* 榜单切换胶囊 */}
      <div className="glass-card flex flex-wrap items-center gap-1.5 rounded-3xl p-2">
        {ADMIN_LEADERBOARD_BOARDS.map((item) => {
          const active = item.id === board;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={active}
              onClick={() => {
                if (item.id === board) return;
                activeBoardRef.current = item.id;
                loadSeqRef.current += 1;
                editSaveSeqRef.current += 1;
                createSaveSeqRef.current += 1;
                setBoard(item.id);
                setItems([]);
                setTotal(0);
                setLoading(true);
                setScanning(false);
                setEditSaving(false);
                setCreateSaving(false);
                setPage(0);
                setSelected(new Set());
                setScanResult(null);
                setOnlyFlagged(false);
                setPendingDelete(null);
                setEditingRow(null);
                setCreateOpen(false);
              }}
              className={`cursor-pointer whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-medium transition-all ${
                active
                  ? 'bg-gradient-to-r from-[var(--color-rose)] to-[var(--color-violet)] text-white shadow-sm'
                  : 'text-[var(--color-ink-soft)] hover:bg-white/75 hover:text-[var(--color-ink)]'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {/* 扫描结果提示 */}
      <AnimatedPresence value={scanResult} offsetPx={8}>
        {(result) => (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--color-rose)]/35 bg-white/80 px-4 py-2.5 text-xs">
            <p className="text-[var(--color-ink)]">
              上次巡检：已扫 <strong>{result.scannedCount}</strong> 条 / 词库{' '}
              <strong>{result.wordCount}</strong> 词，命中{' '}
              <strong className={result.flagged.length > 0 ? 'text-[#c93f62]' : 'text-[#286b45]'}>
                {result.flagged.length}
              </strong>{' '}
              条疑似异常。
              {!result.wordsTableReady && (
                <span className="ml-1 text-[#9a5c1d]">（未检测到违禁词表，仅执行内置规则检测）</span>
              )}
            </p>
            <div className="flex items-center gap-2">
              {result.flagged.length > 0 && (
                <button
                  type="button"
                  onClick={() => setOnlyFlagged((v) => !v)}
                  className="cursor-pointer rounded-full border border-[var(--color-rose)]/50 bg-[var(--color-rose)]/12 px-2.5 py-1 text-[11px] font-medium text-[var(--color-rose-deep)]"
                >
                  {onlyFlagged ? '返回全部列表' : '仅看命中项'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setScanResult(null);
                  setOnlyFlagged(false);
                }}
                aria-label="关闭扫描提示"
                className="cursor-pointer rounded-full p-1 text-[var(--color-ink-soft)] hover:bg-black/5"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </AnimatedPresence>

      {/* 筛选与搜索栏 */}
      <div className="glass-card flex flex-wrap items-center gap-2.5 rounded-3xl p-3.5">
        <form onSubmit={handleSearchSubmit} className="flex min-w-[200px] flex-1 items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--color-ink-mute)]" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="搜索展示名或 name_norm…"
              className="w-full rounded-full border border-[var(--color-line)] bg-white/90 py-1.5 pr-3 pl-8 text-xs text-[var(--color-ink)] outline-none focus:border-[var(--color-rose)]"
            />
          </div>
          <button
            type="submit"
            className="cursor-pointer rounded-full border border-[var(--color-rose)]/40 bg-white/85 px-3 py-1.5 text-xs font-medium text-[var(--color-rose-deep)] hover:bg-[var(--color-rose)]/12"
          >
            搜索
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: '全部' },
              { id: 'visible', label: '展示中' },
              { id: 'hidden', label: '已隐藏' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setFilter(tab.id);
                setOnlyFlagged(false);
                setPage(0);
              }}
              className={`cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                filter === tab.id && !onlyFlagged
                  ? 'bg-[var(--color-ink)] text-white'
                  : 'bg-white/75 text-[var(--color-ink-soft)] hover:text-[var(--color-ink)]'
              }`}
            >
              {tab.label}
            </button>
          ))}

          <select
            value={sort}
            onChange={(e) => {
              setSort(e.target.value as 'score' | 'updated' | 'name');
              setPage(0);
            }}
            aria-label="排序方式"
            className="rounded-full border border-[var(--color-line)] bg-white/90 px-2.5 py-1 text-xs text-[var(--color-ink)] outline-none focus:border-[var(--color-rose)]"
          >
            <option value="score">{boardDef.sortLabel}</option>
            <option value="updated">按最近更新</option>
            <option value="name">按昵称排序</option>
          </select>

          <button
            type="button"
            onClick={() => void loadList()}
            disabled={loading}
            aria-label="刷新"
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-white/80 text-[var(--color-ink-soft)] hover:text-[var(--color-rose-deep)]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* 列表表格 */}
      <div className="glass-card overflow-hidden rounded-3xl">
        {!tableReady ? (
          <div className="p-10 text-center text-xs text-[var(--color-ink-soft)]">
            未检测到 <code className="font-mono">{boardDef.tableName}</code> 表，请检查数据库初始化状态。
          </div>
        ) : loading && items.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-12 text-xs text-[var(--color-ink-soft)]">
            <Loader2 className="h-4 w-4 animate-spin text-[var(--color-rose-deep)]" />
            <span>正在载入排行榜数据…</span>
          </div>
        ) : displayRows.length === 0 ? (
          <div className="py-12 text-center text-xs text-[var(--color-ink-soft)]">
            没有符合条件的记录
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="border-b border-[var(--color-line)] bg-[rgba(255,248,244,0.75)] text-[11px] font-medium text-[var(--color-ink-soft)]">
                <tr>
                  <th className="w-10 px-4 py-3">
                    <AdminCheckbox
                      size="sm"
                      checked={allSelected}
                      indeterminate={someSelected}
                      onChange={toggleSelectAll}
                      aria-label="全选当前页"
                      className="-m-1 p-1"
                    />
                  </th>
                  <th className="px-3 py-3">玩家昵称 / 主键</th>
                  <th className="px-3 py-3 text-right">{boardDef.metricLabel}</th>
                  <th className="px-3 py-3">状态</th>
                  <th className="px-3 py-3">更新时间</th>
                  <th className="px-4 py-3 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-line)]/70">
                {displayRows.map((row) => {
                  const flagged = flaggedMap.get(row.nameNorm);
                  const isSelected = selected.has(row.nameNorm);
                  return (
                    <tr
                      key={row.nameNorm}
                      className={`transition-colors hover:bg-white/60 ${
                        isSelected
                          ? 'bg-[rgba(232,164,189,0.09)]'
                          : row.isHidden
                            ? 'bg-black/[0.02] opacity-75'
                            : ''
                      }`}
                    >
                      <td className="px-4 py-3">
                        <AdminCheckbox
                          size="sm"
                          checked={isSelected}
                          onChange={() => toggleSelectOne(row.nameNorm)}
                          aria-label={`选择 ${row.displayName}`}
                          className="-m-1 p-1"
                        />
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-col gap-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <bdi className="font-medium text-[var(--color-ink)]">
                              {row.displayName}
                            </bdi>
                            {flagged && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-[#ffe8ee] px-2 py-0.5 text-[10px] font-medium text-[#b53253]">
                                <ShieldAlert className="h-2.5 w-2.5" />
                                <span>
                                  {REASON_LABEL[flagged.reason] || flagged.reason}
                                  {flagged.matchedWords.length > 0
                                    ? `：${flagged.matchedWords.map((m) => m.word).join('、')}`
                                    : ''}
                                </span>
                              </span>
                            )}
                          </div>
                          <span className="font-mono text-[10px] text-[var(--color-ink-mute)]">
                            {row.nameNorm}
                          </span>
                        </div>
                      </td>
                      <td className="font-countdown-num px-3 py-3 text-right text-sm font-semibold tabular-nums text-[var(--color-rose-deep)]">
                        {row.score}{boardDef.unit}
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium ${
                            row.isHidden
                              ? 'bg-[#f4ecee] text-[#8d5f6f]'
                              : 'bg-[#ecf8f1] text-[#286b45]'
                          }`}
                        >
                          {row.isHidden ? '已隐藏' : '展示中'}
                        </span>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap text-[11px] text-[var(--color-ink-soft)]">
                        {row.updatedAt ? new Date(row.updatedAt).toLocaleString('zh-CN') : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(row)}
                            title="修改昵称或分数"
                            className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-white/85 px-2.5 py-1 text-[11px] font-medium text-[var(--color-ink-soft)] hover:bg-[var(--color-rose)]/12 hover:text-[var(--color-rose-deep)]"
                          >
                            <Pencil className="h-3 w-3" />
                            <span>编辑</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleHidden(row)}
                            title={row.isHidden ? '恢复展示' : '隐藏此记录'}
                            className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium ${
                              row.isHidden
                                ? 'bg-[#ecf8f1] text-[#286b45]'
                                : 'bg-[#fff3e6] text-[#9a5c1d]'
                            }`}
                          >
                            {row.isHidden ? (
                              <>
                                <Eye className="h-3 w-3" />
                                <span>恢复</span>
                              </>
                            ) : (
                              <>
                                <EyeOff className="h-3 w-3" />
                                <span>隐藏</span>
                              </>
                            )}
                          </button>
                          {pendingDelete === row.nameNorm ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleDelete(row)}
                                className="cursor-pointer rounded-full bg-[#c93f62] px-2.5 py-1 text-[11px] font-medium text-white"
                              >
                                确认删除
                              </button>
                              <button
                                type="button"
                                onClick={() => setPendingDelete(null)}
                                className="cursor-pointer rounded-full bg-white/80 px-2 py-1 text-[11px] text-[var(--color-ink-soft)]"
                              >
                                取消
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setPendingDelete(row.nameNorm)}
                              title="彻底删除"
                              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--color-ink-mute)] hover:bg-[#ffe8ee] hover:text-[#c93f62]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* 分页 */}
        {!onlyFlagged && total > pageSize && (
          <div className="flex items-center justify-between border-t border-[var(--color-line)] px-4 py-3 text-xs text-[var(--color-ink-soft)]">
            <span>
              共 {total} 条 · 第 {page + 1} / {totalPages} 页
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                className="cursor-pointer rounded-full border border-[var(--color-line)] bg-white/80 px-3 py-1 disabled:opacity-40"
              >
                上一页
              </button>
              <button
                type="button"
                disabled={page + 1 >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="cursor-pointer rounded-full border border-[var(--color-line)] bg-white/80 px-3 py-1 disabled:opacity-40"
              >
                下一页
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 底部悬浮批量操作胶囊：通过 Portal 挂载到 body，脱离文档流与 <main> 包含块，避免挤压表格 */}
      {typeof document !== 'undefined' &&
        createPortal(
          <div className="pointer-events-none fixed bottom-6 left-1/2 z-40 max-w-[calc(100vw-2rem)] -translate-x-1/2">
            <AnimatedPresence value={selected.size > 0 ? selected.size : null} offsetPx={16}>
              {(count) => (
                <div className="pointer-events-auto glass-card-strong flex flex-wrap items-center justify-center gap-2.5 rounded-full border border-[var(--color-rose)]/50 px-4 py-2 text-xs shadow-[0_18px_42px_-12px_rgba(148,96,118,0.42)] sm:gap-3 sm:px-5">
                  <span className="whitespace-nowrap font-medium text-[var(--color-ink)]">
                    已选{' '}
                    <strong className="font-countdown-num tabular-nums text-[var(--color-rose-deep)]">
                      {count}
                    </strong>{' '}
                    条
                  </span>
                  <span className="h-3.5 w-px bg-[var(--color-line)]" aria-hidden="true" />
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleBulkHide(true)}
                      className="inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-full bg-[#fff1f4] px-3 py-1 font-medium text-[#b53253] transition-colors hover:bg-[#ffe2e9]"
                    >
                      <EyeOff className="h-3 w-3" />
                      <span>批量隐藏</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleBulkHide(false)}
                      className="inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-full bg-[#ecf8f1] px-3 py-1 font-medium text-[#286b45] transition-colors hover:bg-[#ddf3e6]"
                    >
                      <Eye className="h-3 w-3" />
                      <span>批量恢复</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelected(new Set())}
                      className="cursor-pointer whitespace-nowrap rounded-full px-2 py-1 text-[var(--color-ink-soft)] transition-colors hover:bg-black/5 hover:text-[var(--color-ink)]"
                    >
                      取消
                    </button>
                  </div>
                </div>
              )}
            </AnimatedPresence>
          </div>,
          document.body,
        )}

      {/* 编辑记录弹窗 */}
      <AnimatedModal
        value={editingRow}
        onClose={() => setEditingRow(null)}
        ariaLabel={`编辑记录 · ${boardDef.label}`}
      >
        {(row) => (
          <form
            onSubmit={handleSaveEdit}
            className="glass-card-strong w-full space-y-4 rounded-[1.75rem] p-6"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-[var(--color-ink)]">
                编辑记录 · {boardDef.label}
              </h3>
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                aria-label="关闭"
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[var(--color-ink-soft)] hover:bg-black/5"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-medium text-[var(--color-ink-soft)]">
                  展示昵称（最多 {MAX_PLAYER_NAME_LENGTH} 字，保留颜文字与复合 Emoji）
                </label>
                <input
                  type="text"
                  value={editName}
                  maxLength={MAX_PLAYER_NAME_LENGTH}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full rounded-2xl border border-[var(--color-line)] bg-white/95 px-3.5 py-2 text-sm text-[var(--color-ink)] outline-none focus:border-[var(--color-rose)]"
                />
                <p className="mt-1 font-mono text-[10px] text-[var(--color-ink-mute)]">
                  原主键：{row.nameNorm}
                  {editPreviewNorm && editPreviewNorm !== row.nameNorm
                    ? ` → 新主键：${editPreviewNorm}`
                    : ''}
                </p>
              </div>

              <div>
                <label className="mb-1 block font-medium text-[var(--color-ink-soft)]">
                  {boardDef.metricLabel}（0 – {boardDef.maxValue}{boardDef.unit}）
                </label>
                <input
                  type="number"
                  step={1}
                  min={0}
                  max={boardDef.maxValue}
                  value={editScore}
                  onChange={(e) => setEditScore(e.target.value)}
                  className="w-full rounded-2xl border border-[var(--color-line)] bg-white/95 px-3.5 py-2 text-sm text-[var(--color-ink)] outline-none focus:border-[var(--color-rose)]"
                />
              </div>

              <AdminCheckbox
                checked={editHidden}
                onChange={(e) => setEditHidden(e.target.checked)}
                label="在公开排行榜中隐藏此记录"
                className="flex w-full rounded-2xl border border-[var(--color-line)]/85 bg-white/75 px-3.5 py-2.5 transition-colors hover:border-[var(--color-rose)]/55 hover:bg-white"
                labelClassName="text-[var(--color-ink)]"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                className="cursor-pointer rounded-full border border-[var(--color-line)] bg-white/80 px-4 py-2 text-xs font-medium text-[var(--color-ink-soft)]"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={editSaving}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[linear-gradient(135deg,#e8a4bd_0%,#c97595_100%)] px-4 py-2 text-xs font-medium text-white shadow-sm disabled:opacity-60"
              >
                {editSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                <span>保存更改</span>
              </button>
            </div>
          </form>
        )}
      </AnimatedModal>

      {/* 手动补录弹窗 */}
      <AnimatedModal
        value={createOpen ? true : null}
        onClose={() => setCreateOpen(false)}
        ariaLabel={`手动补录 · ${boardDef.label}`}
      >
        {() => (
          <form
            onSubmit={handleCreate}
            className="glass-card-strong w-full space-y-4 rounded-[1.75rem] p-6"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-[var(--color-ink)]">
                手动补录 · {boardDef.label}
              </h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="关闭"
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[var(--color-ink-soft)] hover:bg-black/5"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-medium text-[var(--color-ink-soft)]">
                  展示昵称
                </label>
                <input
                  type="text"
                  value={createName}
                  maxLength={MAX_PLAYER_NAME_LENGTH}
                  onChange={(e) => setCreateName(e.target.value)}
                  className="w-full rounded-2xl border border-[var(--color-line)] bg-white/95 px-3.5 py-2 text-sm text-[var(--color-ink)] outline-none focus:border-[var(--color-rose)]"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-[var(--color-ink-soft)]">
                  {boardDef.metricLabel}（0 – {boardDef.maxValue}{boardDef.unit}）
                </label>
                <input
                  type="number"
                  step={1}
                  min={0}
                  max={boardDef.maxValue}
                  value={createScore}
                  onChange={(e) => setCreateScore(e.target.value)}
                  className="w-full rounded-2xl border border-[var(--color-line)] bg-white/95 px-3.5 py-2 text-sm text-[var(--color-ink)] outline-none focus:border-[var(--color-rose)]"
                />
              </div>
              <AdminCheckbox
                checked={createHidden}
                onChange={(e) => setCreateHidden(e.target.checked)}
                label="创建后默认隐藏"
                className="flex w-full rounded-2xl border border-[var(--color-line)]/85 bg-white/75 px-3.5 py-2.5 transition-colors hover:border-[var(--color-rose)]/55 hover:bg-white"
                labelClassName="text-[var(--color-ink)]"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="cursor-pointer rounded-full border border-[var(--color-line)] bg-white/80 px-4 py-2 text-xs font-medium text-[var(--color-ink-soft)]"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={createSaving}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[linear-gradient(135deg,#e8a4bd_0%,#c97595_100%)] px-4 py-2 text-xs font-medium text-white shadow-sm disabled:opacity-60"
              >
                {createSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                <span>确认添加</span>
              </button>
            </div>
          </form>
        )}
      </AnimatedModal>
    </div>
  );
};
