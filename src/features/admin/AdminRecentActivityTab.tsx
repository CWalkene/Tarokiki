import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  type AdminLeaderboardBoardId,
  type AdminRecentBoardFilter,
  type AdminRecentCursor,
  type AdminRecentEntry,
  AdminApiError,
  adminDeleteLeaderboard,
  adminListRecentEntries,
  adminUpdateLeaderboard,
  formatAdminError,
} from '../../services/adminApi';
import {
  RECENT_BOARD_META,
  formatActivityRelativeTime,
  formatCompactDateTime,
  formatFullDateTime,
  formatRecentScore,
} from './adminRecentMeta';

export interface AdminLeaderboardFocusTarget {
  board: AdminLeaderboardBoardId;
  query: string;
}

interface AdminRecentActivityTabProps {
  token: string;
  onNotify: (type: 'success' | 'error', text: string) => void;
  onDataChanged: () => void;
  onJumpToLeaderboard: (target: AdminLeaderboardFocusTarget) => void;
  onUnauthorized?: (message?: string) => void;
}

const PAGE_SIZE = 30;

const BOARD_FILTERS: readonly { id: AdminRecentBoardFilter; label: string }[] = [
  { id: 'all', label: '全部游戏' },
  { id: 'merge', label: '合成芋圆子' },
  { id: 'sweeper', label: '菲比扫雷' },
  { id: 'pinball', label: 'ki维弹球' },
];

const VISIBILITY_FILTERS: readonly { id: 'all' | 'visible' | 'hidden'; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'visible', label: '展示中' },
  { id: 'hidden', label: '已隐藏' },
];

function entryKey(entry: Pick<AdminRecentEntry, 'board' | 'nameNorm'>): string {
  return `${entry.board}:${entry.nameNorm}`;
}

export const AdminRecentActivityTab: React.FC<AdminRecentActivityTabProps> = ({
  token,
  onNotify,
  onDataChanged,
  onJumpToLeaderboard,
  onUnauthorized,
}) => {
  const searchInputId = useId();
  const [boardFilter, setBoardFilter] = useState<AdminRecentBoardFilter>('all');
  const [visibilityFilter, setVisibilityFilter] = useState<'all' | 'visible' | 'hidden'>('all');
  const [searchInput, setSearchInput] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');

  const [items, setItems] = useState<AdminRecentEntry[]>([]);
  const [anyReady, setAnyReady] = useState(true);
  const [hasMore, setHasMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<AdminRecentCursor | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const [busyKeys, setBusyKeys] = useState<Set<string>>(() => new Set());
  const [pendingDeleteKey, setPendingDeleteKey] = useState<string | null>(null);
  const loadSeqRef = useRef(0);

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

  // 搜索输入防抖 300ms 后触发重新加载
  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === appliedQuery) return;
    const timer = window.setTimeout(() => {
      setAppliedQuery(trimmed);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [appliedQuery, searchInput]);

  useEffect(() => {
    return () => {
      loadSeqRef.current += 1;
    };
  }, []);

  const loadFeed = useCallback(
    async (opts?: { cursor?: AdminRecentCursor | null; append?: boolean }) => {
      const append = Boolean(opts?.append && opts?.cursor);
      const seq = ++loadSeqRef.current;
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
        setPendingDeleteKey(null);
      }
      try {
        const res = await adminListRecentEntries(token, {
          board: boardFilter,
          filter: visibilityFilter,
          q: appliedQuery,
          limit: PAGE_SIZE,
          cursor: append ? opts?.cursor : null,
        });
        if (seq !== loadSeqRef.current) return;
        setAnyReady(res.anyReady);
        setHasMore(res.hasMore);
        setNextCursor(res.nextCursor);
        if (append) {
          setItems((prev) => {
            const seen = new Set(prev.map(entryKey));
            const merged = [...prev];
            for (const row of res.items) {
              const k = entryKey(row);
              if (!seen.has(k)) {
                seen.add(k);
                merged.push(row);
              }
            }
            return merged;
          });
        } else {
          setItems(res.items);
        }
      } catch (err) {
        if (seq !== loadSeqRef.current) {
          if (err instanceof AdminApiError && err.status === 401) {
            handleRequestError(err);
          }
          return;
        }
        handleRequestError(err);
      } finally {
        if (seq === loadSeqRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [appliedQuery, boardFilter, handleRequestError, token, visibilityFilter],
  );

  useEffect(() => {
    void loadFeed();
  }, [loadFeed]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchInput.trim();
    if (trimmed !== appliedQuery) {
      setAppliedQuery(trimmed);
      return;
    }
    void loadFeed();
  };

  const setRowBusy = (key: string, active: boolean) => {
    setBusyKeys((prev) => {
      const next = new Set(prev);
      if (active) next.add(key);
      else next.delete(key);
      return next;
    });
  };

  const handleToggleHidden = async (entry: AdminRecentEntry) => {
    const key = entryKey(entry);
    if (busyKeys.has(key)) return;
    const seqAtStart = loadSeqRef.current;
    setRowBusy(key, true);
    try {
      const nextHidden = !entry.isHidden;
      await adminUpdateLeaderboard(token, {
        board: entry.board,
        nameNorm: entry.nameNorm,
        isHidden: nextHidden,
      });
      onNotify(
        'success',
        nextHidden ? `已隐藏「${entry.displayName}」` : `已恢复展示「${entry.displayName}」`,
      );
      if (seqAtStart === loadSeqRef.current) {
        setItems((prev) => {
          if (
            (visibilityFilter === 'visible' && nextHidden) ||
            (visibilityFilter === 'hidden' && !nextHidden)
          ) {
            return prev.filter((row) => entryKey(row) !== key);
          }
          return prev.map((row) =>
            entryKey(row) === key ? { ...row, isHidden: nextHidden } : row,
          );
        });
      }
      onDataChanged();
    } catch (err) {
      handleRequestError(err);
    } finally {
      setRowBusy(key, false);
    }
  };

  const handleDelete = async (entry: AdminRecentEntry) => {
    const key = entryKey(entry);
    if (busyKeys.has(key)) return;
    const seqAtStart = loadSeqRef.current;
    setRowBusy(key, true);
    try {
      await adminDeleteLeaderboard(token, entry.nameNorm, entry.board);
      onNotify('success', `已彻底删除「${entry.displayName}」`);
      setPendingDeleteKey((curr) => (curr === key ? null : curr));
      if (seqAtStart === loadSeqRef.current) {
        setItems((prev) => prev.filter((row) => entryKey(row) !== key));
      }
      onDataChanged();
    } catch (err) {
      handleRequestError(err);
    } finally {
      setRowBusy(key, false);
    }
  };

  const hasActiveFilters =
    boardFilter !== 'all' || visibilityFilter !== 'all' || appliedQuery.length > 0;

  const resetFilters = () => {
    setBoardFilter('all');
    setVisibilityFilter('all');
    setSearchInput('');
    setAppliedQuery('');
  };

  return (
    <div className="page-rise-list space-y-4">
      {/* 顶部标题栏 */}
      <div
        className="flex flex-wrap items-center justify-between gap-3"
        style={{ '--page-rise-delay': '40ms' } as React.CSSProperties}
      >
        <div>
          <h2 className="font-display text-xl font-semibold text-[var(--color-ink)]">
            上榜动态
          </h2>
          <p className="mt-0.5 text-xs text-[var(--color-ink-soft)]">
            跨游戏按最近更新时间查看最新上榜记录，可顺手隐藏、删除或一键跳转对应榜单精编。
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadFeed()}
          disabled={loading || loadingMore}
          className="glass-card inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium text-[var(--color-ink-soft)] transition-colors hover:text-[var(--color-rose-deep)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-rose-deep)] disabled:opacity-60"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>刷新动态</span>
        </button>
      </div>

      {/* 游戏筛选胶囊 */}
      <div
        role="group"
        aria-label="按游戏筛选"
        className="glass-card flex flex-wrap items-center gap-1.5 rounded-3xl p-2"
      >
        {BOARD_FILTERS.map((item) => {
          const active = item.id === boardFilter;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={active}
              onClick={() => {
                if (item.id === boardFilter) return;
                setBoardFilter(item.id);
              }}
              className={`min-h-8 cursor-pointer whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-medium transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-rose-deep)] ${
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

      {/* 搜索与可见性筛选 */}
      <div className="glass-card flex flex-wrap items-center gap-2.5 rounded-3xl p-3.5">
        <form onSubmit={handleSearchSubmit} className="flex min-w-[200px] flex-1 items-center gap-2">
          <div className="relative flex-1">
            <label htmlFor={searchInputId} className="sr-only">
              搜索玩家昵称或主键
            </label>
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--color-ink-mute)]"
              aria-hidden="true"
            />
            <input
              id={searchInputId}
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="搜索玩家昵称或 name_norm…"
              className="w-full rounded-full border border-[var(--color-line)] bg-white/90 py-1.5 pr-8 pl-8 text-xs text-[var(--color-ink)] outline-none transition-colors focus:border-[var(--color-rose)]"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setAppliedQuery('');
                }}
                aria-label="清空搜索词"
                className="absolute top-1/2 right-1.5 inline-flex h-6 w-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-[var(--color-ink-mute)] hover:bg-black/5 hover:text-[var(--color-ink)]"
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            )}
          </div>
          <button
            type="submit"
            className="min-h-8 cursor-pointer rounded-full border border-[var(--color-rose)]/40 bg-white/85 px-3 py-1.5 text-xs font-medium text-[var(--color-rose-deep)] hover:bg-[var(--color-rose)]/12 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-rose-deep)]"
          >
            搜索
          </button>
        </form>

        <div
          role="group"
          aria-label="按可见状态筛选"
          className="flex flex-wrap items-center gap-1.5"
        >
          {VISIBILITY_FILTERS.map((tab) => {
            const active = visibilityFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={active}
                onClick={() => setVisibilityFilter(tab.id)}
                className={`min-h-7 cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-rose-deep)] ${
                  active
                    ? 'bg-[var(--color-ink)] text-white'
                    : 'bg-white/75 text-[var(--color-ink-soft)] hover:text-[var(--color-ink)]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 动态列表 */}
      <div className="glass-card overflow-hidden rounded-3xl">
        {!anyReady && !loading ? (
          <div className="p-10 text-center text-xs text-[var(--color-ink-soft)]">
            尚未检测到已初始化的排行榜数据表，请先检查数据库初始化状态。
          </div>
        ) : loading && items.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-12 text-xs text-[var(--color-ink-soft)]">
            <Loader2 className="h-4 w-4 animate-spin text-[var(--color-rose-deep)]" aria-hidden="true" />
            <span>正在载入最新上榜动态…</span>
          </div>
        ) : items.length === 0 ? (
          <div className="space-y-3 py-12 text-center text-xs text-[var(--color-ink-soft)]">
            <p>没有符合条件的动态记录</p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="cursor-pointer rounded-full border border-[var(--color-rose)]/45 bg-white/85 px-3.5 py-1.5 text-xs font-medium text-[var(--color-rose-deep)] hover:bg-[var(--color-rose)]/10"
              >
                重置筛选条件
              </button>
            )}
          </div>
        ) : (
          <>
            <ul role="list" className="divide-y divide-[var(--color-line)]/70">
              {items.map((entry) => {
                const key = entryKey(entry);
                const meta = RECENT_BOARD_META[entry.board] ?? RECENT_BOARD_META.merge;
                const isBusy = busyKeys.has(key);
                const isConfirmingDelete = pendingDeleteKey === key;

                return (
                  <li
                    key={key}
                    className={`flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-white/60 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-5 ${
                      entry.isHidden ? 'bg-black/[0.02]' : ''
                    }`}
                  >
                    {/* 左侧：榜单徽章 + 玩家信息 */}
                    <div className="flex min-w-0 items-start gap-2.5 sm:items-center">
                      <span
                        className={`mt-0.5 shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium sm:mt-0 ${meta.badgeClass}`}
                      >
                        {meta.label}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <bdi
                            className={`truncate text-xs font-semibold sm:text-[13px] ${
                              entry.isHidden
                                ? 'text-[var(--color-ink-mute)] line-through'
                                : 'text-[var(--color-ink)]'
                            }`}
                            title={entry.displayName}
                          >
                            {entry.displayName}
                          </bdi>
                          {entry.isHidden && (
                            <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[#fff2e6] px-1.5 py-0.5 text-[10px] font-medium text-[#9a5c1d]">
                              <EyeOff className="h-2.5 w-2.5" aria-hidden="true" />
                              <span>已隐藏</span>
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 truncate font-mono text-[10px] text-[var(--color-ink-mute)]">
                          {entry.nameNorm}
                        </p>
                      </div>
                    </div>

                    {/* 右侧：成绩 + 时间 + 快捷治理 */}
                    <div className="flex flex-wrap items-center justify-between gap-3 sm:shrink-0 sm:justify-end">
                      <div className="flex items-baseline gap-3 tabular-nums">
                        <span className="font-countdown-num text-sm font-semibold text-[var(--color-rose-deep)]">
                          {formatRecentScore(entry.board, entry.score)}
                        </span>
                        <time
                          dateTime={entry.updatedAt || undefined}
                          title={formatFullDateTime(entry.updatedAt)}
                          className="flex items-center gap-1.5 whitespace-nowrap text-[11px] text-[var(--color-ink-soft)]"
                        >
                          <span className="font-medium text-[var(--color-ink)]">
                            {formatActivityRelativeTime(entry.updatedAt)}
                          </span>
                          <span className="text-[10px] text-[var(--color-ink-mute)]">
                            {formatCompactDateTime(entry.updatedAt)}
                          </span>
                        </time>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleToggleHidden(entry)}
                          aria-label={
                            entry.isHidden
                              ? `恢复展示 ${entry.displayName}`
                              : `隐藏 ${entry.displayName}`
                          }
                          title={entry.isHidden ? '恢复展示' : '隐藏此记录'}
                          className={`inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-rose-deep)] disabled:opacity-55 ${
                            entry.isHidden
                              ? 'bg-[#ecf8f1] text-[#286b45] hover:bg-[#dff4e7]'
                              : 'bg-[#fff3e6] text-[#9a5c1d] hover:bg-[#ffe7cf]'
                          }`}
                        >
                          {isBusy ? (
                            <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                          ) : entry.isHidden ? (
                            <Eye className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <EyeOff className="h-3 w-3" aria-hidden="true" />
                          )}
                          <span>{entry.isHidden ? '恢复' : '隐藏'}</span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            onJumpToLeaderboard({
                              board: entry.board,
                              query: entry.displayName,
                            })
                          }
                          aria-label={`编辑 ${entry.displayName}（前往排行榜治理）`}
                          title="前往排行榜治理定位并编辑该玩家"
                          className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-full bg-white/85 px-2.5 py-1 text-[11px] font-medium text-[var(--color-ink-soft)] transition-colors hover:bg-[var(--color-rose)]/12 hover:text-[var(--color-rose-deep)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-rose-deep)] disabled:opacity-55"
                        >
                          <span>编辑</span>
                          <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                        </button>

                        {isConfirmingDelete ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleDelete(entry)}
                              aria-label={`确认删除 ${entry.displayName}`}
                              className="min-h-7 cursor-pointer rounded-full bg-[#c93f62] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#b53253] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c93f62] disabled:opacity-55"
                            >
                              确认删除
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setPendingDeleteKey(null)}
                              className="min-h-7 cursor-pointer rounded-full bg-white/85 px-2 py-1 text-[11px] text-[var(--color-ink-soft)] hover:text-[var(--color-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-rose-deep)]"
                            >
                              取消
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setPendingDeleteKey(key)}
                            aria-label={`删除 ${entry.displayName}`}
                            title="彻底删除"
                            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--color-ink-mute)] transition-colors hover:bg-[#ffe8ee] hover:text-[#c93f62] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c93f62] disabled:opacity-55"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>

            {/* 底部加载更多 */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-line)]/80 bg-[rgba(255,248,244,0.55)] px-4 py-3 text-xs text-[var(--color-ink-soft)] sm:px-5">
              <span>
                已展示 <strong className="font-semibold text-[var(--color-ink)]">{items.length}</strong> 条动态
                {!hasMore && ' · 已显示全部符合条件的记录'}
              </span>

              {hasMore && nextCursor && (
                <button
                  type="button"
                  disabled={loadingMore || loading}
                  onClick={() => void loadFeed({ cursor: nextCursor, append: true })}
                  className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--color-rose)]/45 bg-white/90 px-4 py-1.5 text-xs font-medium text-[var(--color-rose-deep)] transition-colors hover:bg-[var(--color-rose)]/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-rose-deep)] disabled:opacity-60"
                >
                  {loadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                  <span>{loadingMore ? '正在加载更多…' : '加载更多动态'}</span>
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
