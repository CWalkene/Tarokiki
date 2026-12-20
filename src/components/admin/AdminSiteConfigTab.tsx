import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Loader2,
  Megaphone,
  RotateCcw,
  Snowflake,
  Trophy,
  Wrench,
} from 'lucide-react';
import { adminGetSiteConfig, adminSaveSiteConfig, formatAdminError } from '../../utils/adminApi';
import {
  DEFAULT_SITE_CONFIG,
  MANAGED_TOOL_IDS,
  type ManagedToolId,
  type SiteConfig,
  applyLocalSiteConfig,
} from '../../utils/siteConfig';

interface AdminSiteConfigTabProps {
  token: string;
  onNotify: (type: 'success' | 'error', text: string) => void;
  onDataChanged: () => void;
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
}) => {
  const [draft, setDraft] = useState<SiteConfig>(DEFAULT_SITE_CONFIG);
  const [tableReady, setTableReady] = useState(true);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminGetSiteConfig(token);
      setDraft(res.config);
      setTableReady(res.tableReady);
      setUpdatedAt(res.updatedAt);
    } catch (err) {
      onNotify('error', formatAdminError(err));
    } finally {
      setLoading(false);
    }
  }, [onNotify, token]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await adminSaveSiteConfig(token, draft);
      setDraft(res.config);
      setUpdatedAt(res.updatedAt);
      applyLocalSiteConfig(res.config);
      onNotify('success', '全站动态配置已保存并立即生效');
      onDataChanged();
    } catch (err) {
      onNotify('error', formatAdminError(err));
    } finally {
      setSaving(false);
    }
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
            onClick={() => setDraft(DEFAULT_SITE_CONFIG)}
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
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={draft.announcement.enabled}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  announcement: { ...d.announcement, enabled: e.target.checked },
                }))
              }
              className="accent-[var(--color-rose-deep)]"
            />
            <span className="font-medium text-[var(--color-ink)]">启用公告条</span>
          </label>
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

      {/* 工具集显隐与维护 */}
      <section
        className="glass-card space-y-3 rounded-3xl p-5"
        style={{ '--page-rise-delay': '210ms' } as React.CSSProperties}
      >
        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--color-ink)]">
          <Wrench className="h-4 w-4 text-[var(--color-violet)]" />
          <span>工具集卡片控制</span>
        </div>
        <div className="page-rise-list grid gap-3 md:grid-cols-2">
          {MANAGED_TOOL_IDS.map((id) => {
            const item = draft.tools[id];
            return (
              <div
                key={id}
                className="space-y-2 rounded-2xl border border-[var(--color-line)] bg-white/70 p-3.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-[var(--color-ink)]">{TOOL_LABELS[id]}</p>
                    <p className="font-mono text-[10px] text-[var(--color-ink-mute)]">{id}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <label className="inline-flex cursor-pointer items-center gap-1.5">
                      <input
                        type="checkbox"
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
                        className="accent-[var(--color-rose-deep)]"
                      />
                      <span>显示</span>
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-1.5">
                      <input
                        type="checkbox"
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
                        className="accent-[#d49a42]"
                      />
                      <span>维护中</span>
                    </label>
                  </div>
                </div>
                {item.maintenance && (
                  <input
                    type="text"
                    value={item.maintenanceNoteZh}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        tools: {
                          ...d.tools,
                          [id]: { ...d.tools[id], maintenanceNoteZh: e.target.value },
                        },
                      }))
                    }
                    placeholder="维护说明（中文）"
                    className="w-full rounded-xl border border-[var(--color-line)] bg-white/95 px-3 py-1.5 text-[11px] outline-none focus:border-[var(--color-rose)]"
                  />
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
