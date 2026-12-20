import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronUp,
  GripVertical,
  Loader2,
  Megaphone,
  Pin,
  RotateCcw,
  Snowflake,
  Trophy,
  Wrench,
} from 'lucide-react';
import {
  AdminApiError,
  adminGetSiteConfig,
  adminSaveSiteConfig,
  formatAdminError,
} from '../../utils/adminApi';
import { AdminCheckbox } from './AdminCheckbox';
import {
  DEFAULT_SITE_CONFIG,
  type ManagedToolId,
  type SiteConfig,
  applyLocalSiteConfig,
  getSiteConfigSnapshot,
  sanitizeSiteConfig,
} from '../../utils/siteConfig';

interface AdminSiteConfigTabProps {
  token: string;
  onNotify: (type: 'success' | 'error', text: string) => void;
  onDataChanged: () => void;
  onUnauthorized?: (message?: string) => void;
}

const TOOL_LABELS: Record<ManagedToolId, string> = {
  'new-year-2027': '2027 新年倒计时',
  'ambient-noise': '氛围白噪音',
  'feiba-pomodoro': '菲八番茄钟',
  'radix-lab': '进制转换',
  'receipt-printer': '热敏小票机',
  'merge-tarokiki': '合成芋圆子',
};

export const AdminSiteConfigTab: React.FC<AdminSiteConfigTabProps> = ({
  token,
  onNotify,
  onDataChanged,
  onUnauthorized,
}) => {
  const [draft, setDraft] = useState<SiteConfig>(DEFAULT_SITE_CONFIG);
  const [tableReady, setTableReady] = useState(true);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [draggingId, setDraggingId] = useState<ManagedToolId | null>(null);
  const [dropTargetId, setDropTargetId] = useState<ManagedToolId | null>(null);

  const handleRefs = useRef<Partial<Record<ManagedToolId, HTMLButtonElement | null>>>({});
  const pinnedToolId = draft.toolOrder.find((id) => draft.tools[id]?.pinned) ?? null;

  const moveToolOrder = useCallback((fromId: ManagedToolId, toId: ManagedToolId) => {
    if (fromId === toId) return;
    setDraft((prev) => {
      const lockedId = prev.toolOrder.find((id) => prev.tools[id]?.pinned) ?? null;
      if (lockedId && (fromId === lockedId || toId === lockedId)) return prev;
      const next = [...prev.toolOrder];
      const fromIdx = next.indexOf(fromId);
      const toIdx = next.indexOf(toId);
      if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return prev;
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return { ...prev, toolOrder: next };
    });
  }, []);

  const toggleToolPinned = useCallback((id: ManagedToolId, nextPinned: boolean) => {
    setDraft((prev) => {
      const nextTools = { ...prev.tools };
      for (const toolId of prev.toolOrder) {
        if (toolId === id) {
          nextTools[toolId] = { ...prev.tools[toolId], pinned: nextPinned };
        } else if (nextPinned && prev.tools[toolId].pinned) {
          nextTools[toolId] = { ...prev.tools[toolId], pinned: false };
        }
      }
      if (!nextPinned) {
        return { ...prev, tools: nextTools };
      }
      const nextOrder = [id, ...prev.toolOrder.filter((toolId) => toolId !== id)];
      return { ...prev, toolOrder: nextOrder, tools: nextTools };
    });
  }, []);

  const clearDragState = useCallback(() => {
    setDraggingId(null);
    setDropTargetId(null);
  }, []);

  const handleDragStart = (e: React.DragEvent<HTMLDivElement>, id: ManagedToolId) => {
    if (id === pinnedToolId) {
      e.preventDefault();
      return;
    }
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', id);
    setDraggingId(id);
    setDropTargetId(null);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>, id: ManagedToolId) => {
    if (!draggingId || draggingId === id || id === pinnedToolId) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dropTargetId !== id) {
      setDropTargetId(id);
    }
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>, id: ManagedToolId) => {
    // 子节点间移动也会触发 dragleave，仅真正离开卡片容器时清除高亮
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setDropTargetId((prev) => (prev === id ? null : prev));
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>, targetId: ManagedToolId) => {
    e.preventDefault();
    const rawId = e.dataTransfer.getData('text/plain') as ManagedToolId;
    const sourceId = draggingId ?? rawId;
    clearDragState();
    if (!sourceId || sourceId === targetId || targetId === pinnedToolId) return;
    if (!draft.toolOrder.includes(sourceId)) return;
    moveToolOrder(sourceId, targetId);
  };

  const moveByOffset = (id: ManagedToolId, index: number, delta: -1 | 1) => {
    if (id === pinnedToolId) return;
    const targetId = draft.toolOrder[index + delta];
    if (!targetId || targetId === pinnedToolId) return;
    moveToolOrder(id, targetId);
  };

  const handleDragKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    id: ManagedToolId,
    index: number,
  ) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      e.preventDefault();
      moveByOffset(id, index, -1);
      requestAnimationFrame(() => {
        handleRefs.current[id]?.focus();
      });
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
      e.preventDefault();
      moveByOffset(id, index, 1);
      requestAnimationFrame(() => {
        handleRefs.current[id]?.focus();
      });
    }
  };

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminGetSiteConfig(token);
      setDraft(res.config);
      setTableReady(res.tableReady);
      setUpdatedAt(res.updatedAt);
      if (res.tableReady) {
        applyLocalSiteConfig(res.config);
      }
    } catch (err) {
      if (err instanceof AdminApiError && err.status === 401) {
        onUnauthorized?.(formatAdminError(err));
        return;
      }
      onNotify('error', formatAdminError(err));
    } finally {
      setLoading(false);
    }
  }, [onNotify, onUnauthorized, token]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const handleSave = async () => {
    setSaving(true);
    try {
      let latest: Awaited<ReturnType<typeof adminGetSiteConfig>>;
      try {
        latest = await adminGetSiteConfig(token);
      } catch (err) {
        if (err instanceof AdminApiError && err.status === 401) {
          onUnauthorized?.(formatAdminError(err));
          return;
        }
        // 拉取失败时中止保存，避免用本地陈旧状态覆盖线上紧急封锁等字段
        onNotify('error', `无法读取最新线上配置，已中止保存：${formatAdminError(err)}`);
        return;
      }
      if (!latest.tableReady) {
        setTableReady(false);
        onNotify('error', '尚未检测到 public.site_config 表，已中止保存');
        return;
      }
      applyLocalSiteConfig(latest.config);
      const payload: SiteConfig = {
        ...latest.config,
        announcement: {
          ...latest.config.announcement,
          ...draft.announcement,
          linkLabelEn: latest.config.announcement.linkLabelEn,
        },
        holidays: { ...latest.config.holidays, ...draft.holidays },
        leaderboard: {
          ...latest.config.leaderboard,
          ...draft.leaderboard,
          noticeEn: latest.config.leaderboard.noticeEn,
        },
        toolOrder: draft.toolOrder,
        tools: draft.tools,
        lockdown: latest.config.lockdown,
      };
      const res = await adminSaveSiteConfig(token, payload);
      setDraft(res.config);
      setUpdatedAt(res.updatedAt);
      applyLocalSiteConfig(res.config);
      onNotify('success', '全站动态配置已保存并立即生效');
      onDataChanged();
    } catch (err) {
      if (err instanceof AdminApiError && err.status === 401) {
        onUnauthorized?.(formatAdminError(err));
        return;
      }
      onNotify('error', formatAdminError(err));
    } finally {
      setSaving(false);
    }
  };

  const renderToolCard = (id: ManagedToolId, index: number) => {
    const item = draft.tools[id];
    const isPinned = Boolean(item.pinned);
    const isDragging = draggingId === id;
    const isDropTarget = dropTargetId === id && draggingId !== id;
    const minMovableIndex = pinnedToolId && pinnedToolId !== id ? 1 : 0;
    const canMoveUp = !isPinned && index > minMovableIndex;
    const canMoveDown = !isPinned && index < draft.toolOrder.length - 1;

    return (
      <div
        key={id}
        draggable={!isPinned}
        onDragStart={(e) => handleDragStart(e, id)}
        onDragOver={(e) => handleDragOver(e, id)}
        onDragLeave={(e) => handleDragLeave(e, id)}
        onDrop={(e) => handleDrop(e, id)}
        onDragEnd={clearDragState}
        className={`rounded-2xl border p-3.5 text-xs select-none transition-[background-color,border-color,box-shadow,opacity] duration-150 ${
          isDragging
            ? 'border-dashed border-[var(--color-rose)]/75 bg-[rgba(232,164,189,0.08)] opacity-45'
            : isDropTarget
              ? 'border-[var(--color-rose)] bg-[rgba(232,164,189,0.14)] ring-2 ring-[var(--color-rose)]/45 shadow-[0_8px_22px_-12px_rgba(184,110,145,0.35)]'
              : isPinned
                ? 'border-[var(--color-rose)]/85 bg-[rgba(255,245,249,0.9)] ring-1 ring-[var(--color-rose)]/30'
                : 'cursor-grab border-[var(--color-line)] bg-white/70 hover:border-[var(--color-rose)]/55 hover:shadow-[0_8px_22px_-12px_rgba(184,110,145,0.28)] active:cursor-grabbing'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {isPinned ? (
              <span
                title="已置顶固定在第一位，取消置顶后可拖动"
                aria-label="已置顶固定在第一位"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-xl border border-[var(--color-rose)]/65 bg-[rgba(232,164,189,0.22)] text-[var(--color-rose-deep)]"
              >
                <Pin className="h-3.5 w-3.5 rotate-45" aria-hidden="true" />
              </span>
            ) : (
              <div className="flex shrink-0 items-center gap-1">
                <button
                  ref={(el) => {
                    handleRefs.current[id] = el;
                  }}
                  type="button"
                  aria-label={`拖拽调整「${TOOL_LABELS[id]}」顺序，当前第 ${index + 1} 位（支持方向键）`}
                  title="拖动卡片或使用方向键调整顺序"
                  onKeyDown={(e) => handleDragKeyDown(e, id, index)}
                  className="inline-flex h-7 w-7 cursor-grab items-center justify-center rounded-xl border border-[var(--color-line)] bg-white/80 text-[var(--color-ink-mute)] transition-colors hover:border-[var(--color-rose)]/60 hover:text-[var(--color-rose-deep)] active:cursor-grabbing"
                >
                  <GripVertical className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <div className="flex flex-col gap-0.5">
                  <button
                    type="button"
                    disabled={!canMoveUp}
                    onClick={() => moveByOffset(id, index, -1)}
                    aria-label={`将「${TOOL_LABELS[id]}」前移一位`}
                    title="前移"
                    className="inline-flex h-3.5 w-5 cursor-pointer items-center justify-center rounded border border-[var(--color-line)] bg-white/80 text-[var(--color-ink-mute)] transition-colors hover:border-[var(--color-rose)]/60 hover:text-[var(--color-rose-deep)] disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    <ChevronUp className="h-3 w-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={!canMoveDown}
                    onClick={() => moveByOffset(id, index, 1)}
                    aria-label={`将「${TOOL_LABELS[id]}」后移一位`}
                    title="后移"
                    className="inline-flex h-3.5 w-5 cursor-pointer items-center justify-center rounded border border-[var(--color-line)] bg-white/80 text-[var(--color-ink-mute)] transition-colors hover:border-[var(--color-rose)]/60 hover:text-[var(--color-rose-deep)] disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    <ChevronDown className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
            <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[rgba(232,164,189,0.18)] font-mono text-[10px] font-semibold text-[var(--color-rose-deep)]">
              {index + 1}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <p className="truncate font-semibold text-[var(--color-ink)]">{TOOL_LABELS[id]}</p>
                <Link
                  to={`/tools/${id}`}
                  draggable={false}
                  title={`打开测试「${TOOL_LABELS[id]}」`}
                  aria-label={`打开测试「${TOOL_LABELS[id]}」`}
                  className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-[var(--color-line)] bg-white/85 px-1.5 py-0.5 text-[10px] font-medium text-[var(--color-ink-soft)] transition-colors hover:border-[var(--color-rose)]/60 hover:text-[var(--color-rose-deep)]"
                >
                  <span>打开</span>
                  <ArrowUpRight className="h-2.5 w-2.5" aria-hidden="true" />
                </Link>
              </div>
              <p className="truncate font-mono text-[10px] text-[var(--color-ink-mute)]">{id}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <AdminCheckbox
              size="sm"
              checked={isPinned}
              onChange={(e) => toggleToolPinned(id, e.target.checked)}
              label="置顶"
              labelClassName={
                isPinned
                  ? 'font-medium text-[var(--color-rose-deep)]'
                  : 'text-[var(--color-ink-soft)]'
              }
            />
            <AdminCheckbox
              size="sm"
              checked={item.visible}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  tools: {
                    ...d.tools,
                    [id]: { ...d.tools[id], visible: e.target.checked },
                  },
                }))
              }
              label="显示"
              labelClassName="text-[var(--color-ink-soft)]"
            />
            <AdminCheckbox
              size="sm"
              tone="amber"
              checked={item.maintenance}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  tools: {
                    ...d.tools,
                    [id]: { ...d.tools[id], maintenance: e.target.checked },
                  },
                }))
              }
              label="维护中"
              labelClassName={
                item.maintenance ? 'font-medium text-[#b5741a]' : 'text-[var(--color-ink-soft)]'
              }
            />
          </div>
        </div>
      </div>
    );
  };

  if (loading) {
    return (
      <div className="glass-card flex items-center justify-center gap-2 rounded-3xl py-16 text-xs text-[var(--color-ink-soft)]">
        <Loader2 className="h-4 w-4 animate-spin text-[var(--color-rose-deep)]" />
        <span>正在读取全站配置…</span>
      </div>
    );
  }

  return (
    <div className="page-rise-list space-y-5">
      <div
        className="flex flex-wrap items-center justify-between gap-3"
        style={{ '--page-rise-delay': '40ms' } as React.CSSProperties}
      >
        <div>
          <h2 className="font-display text-xl font-semibold text-[var(--color-ink)]">
            全站动态配置中心
          </h2>
          <p className="mt-0.5 text-xs text-[var(--color-ink-soft)]">
            在线控制全站公告条、节日装饰、排行榜运行状态与工具集显隐/维护模式。
            {updatedAt && ` 上次保存：${new Date(updatedAt).toLocaleString('zh-CN')}`}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              setDraft({
                ...sanitizeSiteConfig(DEFAULT_SITE_CONFIG),
                lockdown: { enabled: getSiteConfigSnapshot().lockdown.enabled },
              })
            }
            className="glass-card inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium text-[var(--color-ink-soft)] hover:text-[var(--color-ink)]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>恢复默认草稿</span>
          </button>
          <button
            type="button"
            disabled={saving || !tableReady}
            onClick={() => void handleSave()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[linear-gradient(135deg,#e8a4bd_0%,#c97595_100%)] px-4 py-2 text-xs font-semibold text-white shadow-sm disabled:opacity-60"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            <span>保存并生效</span>
          </button>
        </div>
      </div>

      {!tableReady && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-[#e6be73]/60 bg-[#fff8e8] px-4 py-3 text-xs text-[#7c4d10]">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#b5741a]" />
          <p>
            尚未检测到 <code className="font-mono">public.site_config</code> 表，请先在 Supabase SQL Editor
            执行 <code className="font-mono">scripts/supabase-admin-migration.sql</code> 后刷新。
          </p>
        </div>
      )}

      {/* 全站公告条 */}
      <section className="glass-card space-y-4 rounded-3xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--color-ink)]">
            <Megaphone className="h-4 w-4 text-[var(--color-rose-deep)]" />
            <span>全站公告条</span>
          </div>
          <AdminCheckbox
            checked={draft.announcement.enabled}
            onChange={(e) =>
              setDraft((d) => ({
                ...d,
                announcement: { ...d.announcement, enabled: e.target.checked },
              }))
            }
            label="启用公告条"
            className="text-xs"
            labelClassName="font-medium text-[var(--color-ink)]"
          />
        </div>

        <div className="grid gap-3 text-xs md:grid-cols-2">
          <div>
            <label className="mb-1 block text-[var(--color-ink-soft)]">中文文案</label>
            <input
              type="text"
              value={draft.announcement.zh}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  announcement: { ...d.announcement, zh: e.target.value },
                }))
              }
              placeholder="例如：欢迎体验全新小游戏「合成芋圆子」~"
              className="w-full rounded-2xl border border-[var(--color-line)] bg-white/95 px-3.5 py-2 outline-none focus:border-[var(--color-rose)]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[var(--color-ink-soft)]">英文文案（可选）</label>
            <input
              type="text"
              value={draft.announcement.en}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  announcement: { ...d.announcement, en: e.target.value },
                }))
              }
              placeholder="English announcement (optional)"
              className="w-full rounded-2xl border border-[var(--color-line)] bg-white/95 px-3.5 py-2 outline-none focus:border-[var(--color-rose)]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[var(--color-ink-soft)]">跳转链接（支持站内 / 或 https://）</label>
            <input
              type="text"
              value={draft.announcement.link}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  announcement: { ...d.announcement, link: e.target.value },
                }))
              }
              placeholder="/tools/merge-tarokiki"
              className="w-full rounded-2xl border border-[var(--color-line)] bg-white/95 px-3.5 py-2 outline-none focus:border-[var(--color-rose)]"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-[var(--color-ink-soft)]">链接文字（中）</label>
              <input
                type="text"
                value={draft.announcement.linkLabelZh}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    announcement: { ...d.announcement, linkLabelZh: e.target.value },
                  }))
                }
                placeholder="去看看"
                className="w-full rounded-2xl border border-[var(--color-line)] bg-white/95 px-3.5 py-2 outline-none focus:border-[var(--color-rose)]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[var(--color-ink-soft)]">色调</label>
              <select
                value={draft.announcement.tone}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    announcement: {
                      ...d.announcement,
                      tone: e.target.value as 'rose' | 'gold' | 'sky',
                    },
                  }))
                }
                className="w-full rounded-2xl border border-[var(--color-line)] bg-white/95 px-3 py-2 outline-none focus:border-[var(--color-rose)]"
              >
                <option value="rose">玫瑰粉（默认）</option>
                <option value="gold">暖金色</option>
                <option value="sky">海雾蓝</option>
              </select>
            </div>
          </div>
        </div>
      </section>

      {/* 节日装饰与排行榜模式 */}
      <div className="page-rise-list grid gap-4 lg:grid-cols-2">
        <section className="glass-card space-y-3 rounded-3xl p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--color-ink)]">
            <Snowflake className="h-4 w-4 text-[#5e9bb2]" />
            <span>节日装饰覆盖（圣诞雪景 & 菲比）</span>
          </div>
          <div className="grid grid-cols-3 gap-2 text-xs">
            {(
              [
                { value: 'auto', label: '跟随日期自动' },
                { value: 'on', label: '强制开启' },
                { value: 'off', label: '强制关闭' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() =>
                  setDraft((d) => ({ ...d, holidays: { christmas: opt.value } }))
                }
                className={`cursor-pointer rounded-2xl border px-3 py-2.5 font-medium transition-colors ${
                  draft.holidays.christmas === opt.value
                    ? 'border-[var(--color-rose)] bg-[rgba(232,164,189,0.16)] text-[var(--color-rose-deep)]'
                    : 'border-[var(--color-line)] bg-white/75 text-[var(--color-ink-soft)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </section>

        <section className="glass-card space-y-3 rounded-3xl p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--color-ink)]">
            <Trophy className="h-4 w-4 text-[#d49a42]" />
            <span>合成芋圆子排行榜状态</span>
          </div>
          <div className="grid grid-cols-3 gap-2 text-xs">
            {(
              [
                { value: 'open', label: '正常开放' },
                { value: 'readonly', label: '只读暂休' },
                { value: 'hidden', label: '临时隐藏' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() =>
                  setDraft((d) => ({
                    ...d,
                    leaderboard: { ...d.leaderboard, mode: opt.value },
                  }))
                }
                className={`cursor-pointer rounded-2xl border px-3 py-2.5 font-medium transition-colors ${
                  draft.leaderboard.mode === opt.value
                    ? 'border-[var(--color-rose)] bg-[rgba(232,164,189,0.16)] text-[var(--color-rose-deep)]'
                    : 'border-[var(--color-line)] bg-white/75 text-[var(--color-ink-soft)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {draft.leaderboard.mode === 'readonly' && (
            <input
              type="text"
              value={draft.leaderboard.noticeZh}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  leaderboard: { ...d.leaderboard, noticeZh: e.target.value },
                }))
              }
              placeholder="只读提示语（例：排行榜维护中，暂停新成绩提交）"
              className="w-full rounded-2xl border border-[var(--color-line)] bg-white/95 px-3.5 py-2 text-xs outline-none focus:border-[var(--color-rose)]"
            />
          )}
        </section>
      </div>

      {/* 工具集显隐、维护与排序 */}
      <section
        className="glass-card space-y-3 rounded-3xl p-5"
        style={{ '--page-rise-delay': '210ms' } as React.CSSProperties}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--color-ink)]">
            <Wrench className="h-4 w-4 text-[var(--color-violet)]" />
            <span>工具集卡片控制</span>
          </div>
          <span className="text-[11px] text-[var(--color-ink-soft)]">
            勾选「置顶」将固定在第一位；其余卡片可拖拽调整顺序，或使用方向键 / 上下按钮重排
          </span>
        </div>
        <div className="page-rise-list grid gap-3 md:grid-cols-2">
          {draft.toolOrder.map((id, index) => renderToolCard(id, index))}
        </div>
      </section>
    </div>
  );
};
