import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  FlaskConical,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  type AdminBannedWord,
  type AdminWordTestResult,
  AdminApiError,
  adminBulkAddBannedWords,
  adminDeleteBannedWord,
  adminListBannedWords,
  adminTestBannedWord,
  adminUpsertBannedWord,
  formatAdminError,
} from '../../utils/adminApi';
import { AdminCheckbox } from './AdminCheckbox';
import { AnimatedPresence } from './AdminMotion';

interface AdminBannedWordsTabProps {
  token: string;
  onNotify: (type: 'success' | 'error', text: string) => void;
  onDataChanged: () => void;
  onUnauthorized?: (message?: string) => void;
}

const CATEGORY_PRESETS = ['abuse', 'adult', 'scam', 'danger', 'politics', 'community', 'general'];
const CUSTOM_CATEGORY_VALUE = '__custom__';

interface CategoryFieldProps {
  value: string;
  onChange: (value: string) => void;
  categories: string[];
  ariaLabel: string;
}

const CategoryField: React.FC<CategoryFieldProps> = ({
  value,
  onChange,
  categories,
  ariaLabel,
}) => {
  const [isCustom, setIsCustom] = useState(false);

  if (isCustom) {
    return (
      <div className="inline-flex items-center gap-1">
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          maxLength={32}
          autoFocus
          placeholder="新分类名（如 community）"
          aria-label={ariaLabel}
          className="w-40 rounded-full border border-[var(--color-rose)] bg-white/95 px-3 py-1.5 text-xs text-[var(--color-ink)] outline-none"
        />
        <button
          type="button"
          onClick={() => {
            setIsCustom(false);
            if (!categories.includes(value)) {
              onChange(categories[0] ?? 'general');
            }
          }}
          className="cursor-pointer rounded-full px-2 py-1 text-[11px] text-[var(--color-ink-soft)] hover:text-[var(--color-ink)]"
        >
          返回
        </button>
      </div>
    );
  }

  return (
    <select
      value={categories.includes(value) ? value : (categories[0] ?? 'general')}
      onChange={(e) => {
        if (e.target.value === CUSTOM_CATEGORY_VALUE) {
          onChange('');
          setIsCustom(true);
          return;
        }
        onChange(e.target.value);
      }}
      aria-label={ariaLabel}
      className="rounded-full border border-[var(--color-line)] bg-white/95 px-3 py-1.5 text-xs"
    >
      {categories.map((cat) => (
        <option key={cat} value={cat}>
          {cat}
        </option>
      ))}
      <option value={CUSTOM_CATEGORY_VALUE}>+ 新建分类…</option>
    </select>
  );
};

export const AdminBannedWordsTab: React.FC<AdminBannedWordsTabProps> = ({
  token,
  onNotify,
  onDataChanged,
  onUnauthorized,
}) => {
  const [items, setItems] = useState<AdminBannedWord[]>([]);
  const [tableReady, setTableReady] = useState(true);
  const [loading, setLoading] = useState(false);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');

  const [newWord, setNewWord] = useState('');
  const [newCategory, setNewCategory] = useState('abuse');
  const [newExactOnly, setNewExactOnly] = useState(false);
  const [adding, setAdding] = useState(false);

  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkCategory, setBulkCategory] = useState('abuse');
  const [bulkExactOnly, setBulkExactOnly] = useState(false);
  const [bulkSaving, setBulkSaving] = useState(false);

  const [testName, setTestName] = useState('');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<AdminWordTestResult | null>(null);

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

  const loadWords = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminListBannedWords(token);
      setTableReady(res.tableReady);
      setItems(res.items);
    } catch (err) {
      handleRequestError(err);
    } finally {
      setLoading(false);
    }
  }, [handleRequestError, token]);

  useEffect(() => {
    void loadWords();
  }, [loadWords]);

  const categories = useMemo(() => {
    const set = new Set<string>(CATEGORY_PRESETS);
    for (const item of items) {
      if (item.category) set.add(item.category);
    }
    return Array.from(set);
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (q && !item.word.toLowerCase().includes(q) && !item.category.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [categoryFilter, items, search]);

  const handleAddWord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWord.trim()) return;
    const category = newCategory.trim().slice(0, 32);
    if (!category) {
      onNotify('error', '请输入新分类名称');
      return;
    }
    setAdding(true);
    try {
      const res = await adminUpsertBannedWord(token, {
        word: newWord,
        category,
        exactOnly: newExactOnly,
      });
      setNewWord('');
      onNotify('success', `已保存词条「${res.item.word}」`);
      onDataChanged();
      void loadWords();
    } catch (err) {
      handleRequestError(err);
    } finally {
      setAdding(false);
    }
  };

  const handleToggleExact = async (item: AdminBannedWord) => {
    try {
      await adminUpsertBannedWord(token, {
        word: item.word,
        category: item.category,
        exactOnly: !item.exactOnly,
      });
      onNotify(
        'success',
        `已将「${item.word}」切换为${!item.exactOnly ? '整名精确匹配' : '子串包含匹配'}`,
      );
      void loadWords();
    } catch (err) {
      handleRequestError(err);
    }
  };

  const handleDeleteWord = async (word: string) => {
    try {
      await adminDeleteBannedWord(token, word);
      setPendingDelete(null);
      onNotify('success', `已删除词条「${word}」`);
      onDataChanged();
      void loadWords();
    } catch (err) {
      handleRequestError(err);
    }
  };

  const handleBulkSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bulkText.trim()) return;
    const category = bulkCategory.trim().slice(0, 32);
    if (!category) {
      onNotify('error', '请输入新分类名称');
      return;
    }
    setBulkSaving(true);
    try {
      const res = await adminBulkAddBannedWords(token, {
        words: bulkText,
        category,
        exactOnly: bulkExactOnly,
      });
      setBulkText('');
      setBulkOpen(false);
      onNotify('success', `已批量导入/更新 ${res.count} 个词条`);
      onDataChanged();
      void loadWords();
    } catch (err) {
      handleRequestError(err);
    } finally {
      setBulkSaving(false);
    }
  };

  const handleTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testName.trim()) return;
    setTesting(true);
    try {
      const res = await adminTestBannedWord(token, testName);
      setTestResult(res);
    } catch (err) {
      handleRequestError(err);
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="page-rise-list space-y-4">
      <div
        className="flex flex-wrap items-center justify-between gap-3"
        style={{ '--page-rise-delay': '40ms' } as React.CSSProperties}
      >
        <div>
          <h2 className="font-display text-xl font-semibold text-[var(--color-ink)]">违禁词库管理</h2>
          <p className="mt-0.5 text-xs text-[var(--color-ink-soft)]">
            维护 <code className="font-mono">public.merge_banned_words</code>，改动立即对新提交与扫描生效，无需重新部署。
          </p>
        </div>
        <button
          type="button"
          onClick={() => setBulkOpen((v) => !v)}
          className="glass-card inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium text-[var(--color-ink-soft)] hover:text-[var(--color-rose-deep)]"
        >
          <Upload className="h-3.5 w-3.5" />
          <span>{bulkOpen ? '收起批量导入' : '批量导入'}</span>
        </button>
      </div>

      {/* 实时昵称检测器 */}
      <form onSubmit={handleTest} className="glass-card rounded-3xl p-4 sm:p-5">
        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--color-ink)]">
          <FlaskConical className="h-4 w-4 text-[var(--color-violet)]" />
          <span>实时昵称拦截测试器</span>
        </div>
        <p className="mt-0.5 text-[11px] text-[var(--color-ink-soft)]">
          联合前端格式/外链规则与服务端违禁词表验证昵称，不会将完整明文词库下发到公开前端。
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={testName}
            onChange={(e) => setTestName(e.target.value)}
            placeholder="输入要测试的玩家昵称…"
            className="min-w-[200px] flex-1 rounded-full border border-[var(--color-line)] bg-white/95 px-4 py-2 text-xs text-[var(--color-ink)] outline-none focus:border-[var(--color-rose)]"
          />
          <button
            type="submit"
            disabled={testing}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[var(--color-ink)] px-4 py-2 text-xs font-medium text-white disabled:opacity-60"
          >
            {testing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>检测</span>
          </button>
        </div>

        <AnimatedPresence value={testResult} offsetPx={8}>
          {(result) => (
            <div
              className={`mt-3 rounded-2xl border px-3.5 py-2.5 text-xs ${
                result.allowed
                  ? 'border-[#9ed5b7]/60 bg-[#ecf8f1] text-[#225c3b]'
                  : 'border-[#f1a8ba]/70 bg-[#fff1f4] text-[#9d2b49]'
              }`}
            >
              <div className="flex flex-wrap items-center gap-2 font-medium">
                {result.allowed ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>允许上榜</span>
                  </>
                ) : (
                  <>
                    <ShieldAlert className="h-4 w-4 shrink-0" />
                    <span>
                      会被拦截：
                      {!result.guardOk ? `触发规则（${result.guardReason}）` : ''}
                      {result.matchedWords.length > 0
                        ? ` 命中词条（${result.matchedWords.map((m) => m.word).join('、')}）`
                        : ''}
                    </span>
                  </>
                )}
              </div>
              <p className="mt-1 font-mono text-[10px] opacity-80">
                normalizedKey: {result.normalizedKey || '—'} · compactKey:{' '}
                {result.compactKey || '—'}
              </p>
            </div>
          )}
        </AnimatedPresence>
      </form>

      {/* 批量导入 */}
      <AnimatedPresence value={bulkOpen ? true : null} offsetPx={8}>
        {() => (
          <form onSubmit={handleBulkSubmit} className="glass-card space-y-3 rounded-3xl p-5">
            <p className="text-xs font-semibold text-[var(--color-ink)]">
              批量导入词条（每行一个，或用逗号分隔，最多 500 词，自动去重）
            </p>
            <textarea
              rows={4}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder="在此粘贴违禁词，不会提交至 GitHub 仓库…"
              className="w-full rounded-2xl border border-[var(--color-line)] bg-white/95 p-3 text-xs text-[var(--color-ink)] outline-none focus:border-[var(--color-rose)]"
            />
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <CategoryField
                value={bulkCategory}
                onChange={setBulkCategory}
                categories={categories}
                ariaLabel="批量导入分类"
              />
              <AdminCheckbox
                size="sm"
                checked={bulkExactOnly}
                onChange={(e) => setBulkExactOnly(e.target.checked)}
                label="整名精确匹配（exact_only）"
                labelClassName="text-[var(--color-ink)]"
              />
              <button
                type="submit"
                disabled={bulkSaving}
                className="ml-auto inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[linear-gradient(135deg,#e8a4bd_0%,#c97595_100%)] px-4 py-1.5 font-medium text-white disabled:opacity-60"
              >
                {bulkSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>开始导入</span>
              </button>
            </div>
          </form>
        )}
      </AnimatedPresence>

      {/* 新增单条 */}
      <form onSubmit={handleAddWord} className="glass-card flex flex-wrap items-center gap-2.5 rounded-3xl p-3.5">
        <input
          type="text"
          value={newWord}
          onChange={(e) => setNewWord(e.target.value)}
          placeholder="新增单个词条…"
          className="min-w-[160px] flex-1 rounded-full border border-[var(--color-line)] bg-white/95 px-3.5 py-1.5 text-xs outline-none focus:border-[var(--color-rose)]"
        />
        <CategoryField
          value={newCategory}
          onChange={setNewCategory}
          categories={categories}
          ariaLabel="词条分类"
        />
        <AdminCheckbox
          size="sm"
          checked={newExactOnly}
          onChange={(e) => setNewExactOnly(e.target.checked)}
          label="精确匹配"
          className="px-1 text-xs"
          labelClassName="text-[var(--color-ink-soft)]"
        />
        <button
          type="submit"
          disabled={adding || !tableReady}
          className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[linear-gradient(135deg,#e8a4bd_0%,#c97595_100%)] px-3.5 py-1.5 text-xs font-medium text-white disabled:opacity-60"
        >
          {adding ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
          <span>添加</span>
        </button>
      </form>

      {/* 搜索筛选与词表 */}
      <div className="glass-card overflow-hidden rounded-3xl">
        <div className="flex flex-wrap items-center gap-2 border-b border-[var(--color-line)] px-4 py-3">
          <div className="relative min-w-[180px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--color-ink-mute)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="筛选现有词条…"
              className="w-full rounded-full border border-[var(--color-line)] bg-white/90 py-1.5 pr-3 pl-8 text-xs outline-none focus:border-[var(--color-rose)]"
            />
          </div>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="按分类筛选"
            className="rounded-full border border-[var(--color-line)] bg-white/90 px-3 py-1.5 text-xs"
          >
            <option value="all">全部分类（{items.length}）</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void loadWords()}
            aria-label="刷新词库"
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-white/80 text-[var(--color-ink-soft)] hover:text-[var(--color-rose-deep)]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {!tableReady ? (
          <div className="p-10 text-center text-xs text-[var(--color-ink-soft)]">
            未检测到 <code className="font-mono">public.merge_banned_words</code> 表。
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="py-12 text-center text-xs text-[var(--color-ink-soft)]">
            {loading ? '正在载入违禁词库…' : '暂无匹配词条'}
          </div>
        ) : (
          <div className="max-h-[460px] overflow-auto">
            <table className="w-full min-w-[520px] text-left text-xs">
              <thead className="sticky top-0 border-b border-[var(--color-line)] bg-[#fff8f4] text-[11px] font-medium text-[var(--color-ink-soft)]">
                <tr>
                  <th className="px-4 py-2.5">词条</th>
                  <th className="px-3 py-2.5">分类</th>
                  <th className="px-3 py-2.5">匹配方式</th>
                  <th className="px-4 py-2.5 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-line)]/70">
                {filteredItems.map((item) => (
                  <tr key={item.word} className="hover:bg-white/60">
                    <td className="px-4 py-2.5 font-mono text-[12px] text-[var(--color-ink)]">
                      {item.word}
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="rounded-full bg-white/85 px-2 py-0.5 text-[10px] text-[var(--color-ink-soft)]">
                        {item.category}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => void handleToggleExact(item)}
                        className={`cursor-pointer rounded-full px-2.5 py-0.5 text-[10px] font-medium transition-colors ${
                          item.exactOnly
                            ? 'bg-[#e8f2f9] text-[#2c5d78]'
                            : 'bg-[#fff2f6] text-[#a54566]'
                        }`}
                      >
                        {item.exactOnly ? '整名精确' : '子串包含'}
                      </button>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {pendingDelete === item.word ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handleDeleteWord(item.word)}
                            className="cursor-pointer rounded-full bg-[#c93f62] px-2.5 py-0.5 text-[11px] font-medium text-white"
                          >
                            删除
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDelete(null)}
                            className="cursor-pointer rounded-full bg-white/80 px-2 py-0.5 text-[11px] text-[var(--color-ink-soft)]"
                          >
                            取消
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setPendingDelete(item.word)}
                          aria-label={`删除 ${item.word}`}
                          className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--color-ink-mute)] hover:bg-[#ffe8ee] hover:text-[#c93f62]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
