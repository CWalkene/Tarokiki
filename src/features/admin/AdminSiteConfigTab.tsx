import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  GripVertical,
  Loader2,
  Megaphone,
  Pin,
  Plus,
  RotateCcw,
  Snowflake,
  Trash2,
  Trophy,
  Wrench,
} from 'lucide-react';
import {
  MAX_PLAYER_NAME_LENGTH,
  normalizePlayerKey,
  sanitizePlayerName,
} from '../../../shared/domain/playerNameGuard';
import {
  AdminApiError,
  adminGetSiteConfig,
  adminSaveSiteConfig,
  formatAdminError,
} from '../../services/adminApi';
import { LeaderboardPlayerTagBadge } from '../../components/ui/LeaderboardPlayerTagBadge';
import { isOfficialPlayerTag } from '../../services/leaderboard/shared';
import { AdminCheckbox } from './AdminCheckbox';
import { useSortableGrid } from './useSortableGrid';
import {
  DEFAULT_SITE_CONFIG,
  MAX_LEADERBOARD_PLAYER_TAGS,
  type LeaderboardPlayerTag,
  type ManagedToolId,
  type SiteConfig,
  applyLocalSiteConfig,
  getSiteConfigSnapshot,
  sanitizeSiteConfig,
} from '../../services/siteConfig';

interface EditablePlayerTagRow extends LeaderboardPlayerTag {
  id: number;
}

interface AdminSiteConfigTabProps {
  token: string;
  onNotify: (type: 'success' | 'error', text: string) => void;
  onDataChanged: () => void;
  onUnauthorized?: (message?: string) => void;
}

export const TOOL_LABELS: Record<ManagedToolId, string> = {
  'new-year-2027': '2027 · 新年',
  'ambient-noise': '氛围白噪音',
  'feiba-pomodoro': '菲八番茄钟',
  'radix-lab': '进制转换',
  'receipt-printer': '热敏小票机',
  'merge-tarokiki': '合成芋圆子',
  'phoebe-sweeper': '菲比扫雷',
  'phoebe-pinball': 'ki维弹球',
  'answers-book': '答案之书',
};

export const AdminSiteConfigTab: React.FC<AdminSiteConfigTabProps> = ({
  token,
  onNotify,
  onDataChanged,
  onUnauthorized,
}) => {
  const [draft, setDraft] = useState<SiteConfig>(DEFAULT_SITE_CONFIG);
  const tagRowIdRef = useRef(0);
  const [tagRows, setTagRows] = useState<EditablePlayerTagRow[]>([]);
  const [tableReady, setTableReady] = useState(true);

  const toEditableTagRows = useCallback(
    (tags: readonly LeaderboardPlayerTag[]): EditablePlayerTagRow[] =>
      tags.map((item) => ({
        id: ++tagRowIdRef.current,
        name: item.name,
        tagZh: item.tagZh,
        tagEn: item.tagEn,
      })),
    [],
  );
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const pinnedToolId = draft.toolOrder.find((id) => draft.tools[id]?.pinned) ?? null;

  const {
    draggingId,
    overlayItem,
    overlayRef,
    registerCard,
    registerHandle,
    getCardPointerDown,
    getHandleKeyDown,
    snapshotRects,
  } = useSortableGrid<ManagedToolId>({
    items: draft.toolOrder,
    lockedId: pinnedToolId,
    onReorder: useCallback(
      (nextOrder: ManagedToolId[]) => setDraft((prev) => ({ ...prev, toolOrder: nextOrder })),
      [],
    ),
  });

  const toggleToolPinned = useCallback(
    (id: ManagedToolId, nextPinned: boolean) => {
      if (nextPinned) snapshotRects();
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
    },
    [snapshotRects],
  );

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminGetSiteConfig(token);
      setDraft(res.config);
      setTagRows(toEditableTagRows(res.config.leaderboard.playerTags));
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
  }, [onNotify, onUnauthorized, toEditableTagRows, token]);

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
        },
        holidays: { ...latest.config.holidays, ...draft.holidays },
        leaderboard: {
          ...latest.config.leaderboard,
          ...draft.leaderboard,
          playerTags: tagRows.map(({ name, tagZh, tagEn }) => ({ name, tagZh, tagEn })),
        },
        newYearShow: latest.config.newYearShow,
        toolOrder: draft.toolOrder,
        tools: draft.tools,
        lockdown: latest.config.lockdown,
      };
      const res = await adminSaveSiteConfig(token, payload);
      setDraft(res.config);
      setTagRows(toEditableTagRows(res.config.leaderboard.playerTags));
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

  const renderToolCardBody = (id: ManagedToolId, index: number, isOverlay: boolean) => {
    const item = draft.tools[id];
    const isPinned = Boolean(item.pinned);
    const isSlot = Boolean(!isOverlay && draggingId === id);
    return (
      <>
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
              <button
                ref={isOverlay ? undefined : (el) => registerHandle(id, el)}
                type="button"
                data-drag-handle="true"
                tabIndex={isOverlay ? -1 : 0}
                aria-label={`拖拽调整「${TOOL_LABELS[id]}」顺序，当前第 ${index + 1} 位（支持方向键）`}
                title="按住拖动整张卡片，或使用方向键调整顺序"
                onKeyDown={isOverlay ? undefined : getHandleKeyDown(id, index)}
                className={`inline-flex h-7 w-7 shrink-0 touch-none select-none items-center justify-center rounded-xl border transition-colors ${
                  isOverlay
                    ? 'border-[var(--color-rose)] bg-[rgba(232,164,189,0.2)] text-[var(--color-rose-deep)]'
                    : isSlot
                      ? 'cursor-grabbing border-[var(--color-rose)] bg-[rgba(232,164,189,0.2)] text-[var(--color-rose-deep)]'
                      : 'cursor-grab border-[var(--color-line)] bg-white/80 text-[var(--color-ink-mute)] hover:border-[var(--color-rose)]/60 hover:text-[var(--color-rose-deep)] active:cursor-grabbing'
                }`}
              >
                <GripVertical className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
            <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[rgba(232,164,189,0.18)] font-mono text-[10px] font-semibold text-[var(--color-rose-deep)]">
              {index + 1}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <p className="truncate font-semibold text-[var(--color-ink)]">{TOOL_LABELS[id]}</p>
                {isOverlay ? (
                  <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-[var(--color-line)] bg-white/85 px-1.5 py-0.5 text-[10px] font-medium text-[var(--color-ink-soft)]">
                    <span>打开</span>
                    <ArrowUpRight className="h-2.5 w-2.5" aria-hidden="true" />
                  </span>
                ) : (
                  <Link
                    to={`/tools/${id}`}
                    title={`打开测试「${TOOL_LABELS[id]}」`}
                    aria-label={`打开测试「${TOOL_LABELS[id]}」`}
                    className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-[var(--color-line)] bg-white/85 px-1.5 py-0.5 text-[10px] font-medium text-[var(--color-ink-soft)] transition-colors hover:border-[var(--color-rose)]/60 hover:text-[var(--color-rose-deep)]"
                  >
                    <span>打开</span>
                    <ArrowUpRight className="h-2.5 w-2.5" aria-hidden="true" />
                  </Link>
                )}
              </div>
              <p className="truncate font-mono text-[10px] text-[var(--color-ink-mute)]">{id}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <AdminCheckbox
              size="sm"
              checked={isPinned}
              readOnly={isOverlay}
              tabIndex={isOverlay ? -1 : 0}
              onChange={
                isOverlay ? undefined : (e) => toggleToolPinned(id, e.target.checked)
              }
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
              readOnly={isOverlay}
              tabIndex={isOverlay ? -1 : 0}
              onChange={
                isOverlay
                  ? undefined
                  : (e) =>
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
              readOnly={isOverlay}
              tabIndex={isOverlay ? -1 : 0}
              onChange={
                isOverlay
                  ? undefined
                  : (e) =>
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
      </>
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
            onClick={() => {
              setDraft({
                ...sanitizeSiteConfig(DEFAULT_SITE_CONFIG),
                lockdown: { enabled: getSiteConfigSnapshot().lockdown.enabled },
                newYearShow: getSiteConfigSnapshot().newYearShow,
              });
              setTagRows([]);
            }}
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
            尚未检测到 <code className="font-mono">public.site_config</code> 表，请先在 EdgeOne PostgreSQL SQL
            控制台按序执行 <code className="font-mono">scripts/postgres-schema-init-01.sql</code> 与{' '}
            <code className="font-mono">02.sql</code>（建表仅需 <code className="font-mono">01.sql</code>）后刷新。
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
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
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
              <label className="mb-1 block text-[var(--color-ink-soft)]">链接文字（英，可选）</label>
              <input
                type="text"
                maxLength={32}
                value={draft.announcement.linkLabelEn}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    announcement: { ...d.announcement, linkLabelEn: e.target.value },
                  }))
                }
                placeholder="Learn more"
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
            <span>全网排行榜状态</span>
          </div>
          <p className="-mt-1.5 text-[11px] text-[var(--color-ink-soft)]">
            同时控制合成芋圆子、菲比扫雷与 ki维弹球排行榜。
          </p>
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
            <div className="space-y-2">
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
              <input
                type="text"
                maxLength={180}
                value={draft.leaderboard.noticeEn}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    leaderboard: { ...d.leaderboard, noticeEn: e.target.value },
                  }))
                }
                placeholder="Readonly notice in English (optional)"
                className="w-full rounded-2xl border border-[var(--color-line)] bg-white/95 px-3.5 py-2 text-xs outline-none focus:border-[var(--color-rose)]"
              />
            </div>
          )}

          <div className="space-y-2.5 border-t border-[var(--color-line)]/80 pt-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-[var(--color-ink)]">玩家专属标签</span>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] text-[var(--color-ink-mute)]">
                  {tagRows.length} / {MAX_LEADERBOARD_PLAYER_TAGS}
                </span>
                <button
                  type="button"
                  disabled={tagRows.length >= MAX_LEADERBOARD_PLAYER_TAGS}
                  onClick={() =>
                    setTagRows((prev) => [
                      ...prev,
                      { id: ++tagRowIdRef.current, name: '', tagZh: '', tagEn: '' },
                    ])
                  }
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--color-rose)]/45 bg-white/90 px-2.5 py-1 text-[11px] font-medium text-[var(--color-rose-deep)] transition-colors hover:bg-[var(--color-rose)]/12 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Plus className="h-3 w-3" />
                  <span>添加标签</span>
                </button>
              </div>
            </div>
            <p className="text-[11px] leading-relaxed text-[var(--color-ink-soft)]">
              按昵称匹配（不区分大小写与全半角），英文留空时默认沿用中文；中文标签为「本人」时使用暖金细标，其余标签使用中性细标。
            </p>
            {tagRows.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[var(--color-line)] bg-white/55 px-3 py-3 text-center text-[11px] text-[var(--color-ink-mute)]">
                暂未配置玩家标签，点击右上角「添加标签」即可为指定玩家设置专属身份徽章。
              </div>
            ) : (
              <div className="space-y-2">
                {tagRows.map((row, idx) => {
                  const cleanedName = sanitizePlayerName(row.name);
                  const key = normalizePlayerKey(cleanedName);
                  const previewLabel = row.tagZh.trim() || row.tagEn.trim();
                  const hasTag = Boolean(previewLabel);
                  const isDup =
                    Boolean(key) &&
                    tagRows.some(
                      (other, otherIdx) =>
                        otherIdx < idx &&
                        Boolean(other.tagZh.trim() || other.tagEn.trim()) &&
                        normalizePlayerKey(other.name) === key,
                    );
                  const isIncomplete = !key || !hasTag;
                  const isOfficial = isOfficialPlayerTag(row.tagZh);
                  return (
                    <div
                      key={row.id}
                      className="space-y-1.5 rounded-2xl border border-[var(--color-line)] bg-white/75 p-2.5"
                    >
                      <div className="grid gap-1.5 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,0.9fr)_minmax(0,0.9fr)_auto]">
                        <input
                          type="text"
                          maxLength={MAX_PLAYER_NAME_LENGTH}
                          value={row.name}
                          onChange={(e) =>
                            setTagRows((prev) =>
                              prev.map((item) =>
                                item.id === row.id ? { ...item, name: e.target.value } : item,
                              ),
                            )
                          }
                          placeholder="玩家昵称"
                          aria-label="玩家昵称"
                          className={`min-w-0 rounded-xl border bg-white px-2.5 py-1.5 text-xs outline-none focus:border-[var(--color-rose)] ${
                            isDup ? 'border-[#d94a6c]' : 'border-[var(--color-line)]'
                          }`}
                        />
                        <input
                          type="text"
                          maxLength={12}
                          value={row.tagZh}
                          onChange={(e) =>
                            setTagRows((prev) =>
                              prev.map((item) =>
                                item.id === row.id ? { ...item, tagZh: e.target.value } : item,
                              ),
                            )
                          }
                          placeholder="中文标签（如：本人）"
                          aria-label="中文标签"
                          className="min-w-0 rounded-xl border border-[var(--color-line)] bg-white px-2.5 py-1.5 text-xs outline-none focus:border-[var(--color-rose)]"
                        />
                        <input
                          type="text"
                          maxLength={16}
                          value={row.tagEn}
                          onChange={(e) =>
                            setTagRows((prev) =>
                              prev.map((item) =>
                                item.id === row.id ? { ...item, tagEn: e.target.value } : item,
                              ),
                            )
                          }
                          placeholder="EN（可选）"
                          aria-label="英文标签"
                          className="min-w-0 rounded-xl border border-[var(--color-line)] bg-white px-2.5 py-1.5 text-xs outline-none focus:border-[var(--color-rose)]"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setTagRows((prev) => prev.filter((item) => item.id !== row.id))
                          }
                          aria-label="删除该玩家标签"
                          title="删除"
                          className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center self-center rounded-xl text-[var(--color-ink-mute)] transition-colors hover:bg-[#fdecef] hover:text-[#c93f62]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 text-[11px]">
                        {isDup ? (
                          <span className="text-[#c93f62]">昵称与上方重复，保存时将保留前一条</span>
                        ) : isIncomplete ? (
                          <span className="text-[#b5741a]">
                            {!key && !hasTag
                              ? '请填写玩家昵称与标签，未填写完整时保存将忽略'
                              : !key
                                ? '未填写有效昵称，保存时将忽略该条'
                                : '未填写中英文标签，保存时将忽略该条'}
                          </span>
                        ) : (
                          <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[var(--color-line)] bg-white/90 py-1 pl-2.5 pr-1.5 text-[11px] font-medium text-[var(--color-ink)]">
                            <bdi className="min-w-0 truncate">{cleanedName}</bdi>
                            <LeaderboardPlayerTagBadge
                              tag={{ label: previewLabel, isOfficial }}
                            />
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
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
            勾选「置顶」将固定在第一位；其余卡片可直接拖动调整顺序（触屏请拖动左侧手柄）
          </span>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {draft.toolOrder.map((id, index) => {
            const isPinned = Boolean(draft.tools[id]?.pinned);
            const isSlot = draggingId === id;
            return (
              <div
                key={id}
                ref={(el) => registerCard(id, el)}
                onPointerDown={getCardPointerDown(id)}
                className={`space-y-2 rounded-2xl border p-3.5 text-xs select-none transition-[background-color,border-color,box-shadow,opacity] duration-150 ${
                  isSlot
                    ? 'border-dashed border-[var(--color-rose)]/75 bg-[rgba(232,164,189,0.08)]'
                    : isPinned
                      ? 'border-[var(--color-rose)]/85 bg-[rgba(255,245,249,0.9)] ring-1 ring-[var(--color-rose)]/30'
                      : 'cursor-grab border-[var(--color-line)] bg-white/70 hover:border-[var(--color-rose)]/55 hover:shadow-[0_8px_22px_-12px_rgba(184,110,145,0.28)]'
                }`}
              >
                <div className={isSlot ? 'pointer-events-none space-y-2 opacity-0' : 'space-y-2'}>
                  {renderToolCardBody(id, index, false)}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {overlayItem &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={overlayRef}
            aria-hidden="true"
            className="pointer-events-none fixed left-0 top-0 z-50 space-y-2 rounded-2xl border border-[var(--color-rose)] bg-white/95 p-3.5 text-xs backdrop-blur-md"
            style={{
              width: overlayItem.width,
              minHeight: overlayItem.height,
              boxShadow:
                '0 22px 44px -14px rgba(164,86,126,0.38), 0 8px 18px -8px rgba(45,32,42,0.14)',
              willChange: 'transform',
            }}
          >
            {renderToolCardBody(
              overlayItem.id,
              Math.max(0, draft.toolOrder.indexOf(overlayItem.id)),
              true,
            )}
          </div>,
          document.body,
        )}
    </div>
  );
};
