import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Database,
  Disc3,
  EyeOff,
  Loader2,
  RefreshCw,
  Settings2,
  ShieldAlert,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { getConcerts, getMilestones, getOfficialPlatforms } from '../../data/siteData';
import type { Track } from '../../types/music';
import {
  type AdminLeaderboardBoardId,
  type AdminStatus,
  AdminApiError,
  adminGetSiteConfig,
  adminSaveSiteConfig,
  formatAdminError,
} from '../../utils/adminApi';
import { resolveAsset } from '../../utils/assets';
import { applyLocalSiteConfig, useSiteConfig } from '../../utils/siteConfig';
import { AdminNewYearShowCard } from './AdminNewYearShowCard';
import { TOOL_LABELS } from './AdminSiteConfigTab';

const RECENT_BOARD_META: Record<
  AdminLeaderboardBoardId,
  { label: string; badgeClass: string; isSweeper: boolean }
> = {
  merge: {
    label: '芋圆子',
    badgeClass: 'bg-[#fdf0f4] text-[#a94d6f]',
    isSweeper: false,
  },
  'sweeper:easy': {
    label: '扫雷 9×9',
    badgeClass: 'bg-[#eef6fb] text-[#2f6682]',
    isSweeper: true,
  },
  'sweeper:medium': {
    label: '扫雷 12×12',
    badgeClass: 'bg-[#f1effa] text-[#5c4f8f]',
    isSweeper: true,
  },
  'sweeper:hard': {
    label: '扫雷 16×16',
    badgeClass: 'bg-[#fff4ea] text-[#9b5b22]',
    isSweeper: true,
  },
  pinball: {
    label: 'ki维弹球',
    badgeClass: 'bg-[#fef6e4] text-[#9a6318]',
    isSweeper: false,
  },
};

function formatRelativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '—';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return '刚刚';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
  if (diffSec < 7 * 86400) return `${Math.floor(diffSec / 86400)} 天前`;
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

interface AdminOverviewTabProps {
  token: string;
  status: AdminStatus | null;
  statusLoading: boolean;
  demoMode?: boolean;
  onNotify: (type: 'success' | 'error', text: string) => void;
  onRefreshStatus: () => void;
  onNavigateTab: (tab: 'leaderboard' | 'banned-words' | 'site-config') => void;
  onUnauthorized?: (message?: string) => void;
}

interface StaticAuditState {
  loading: boolean;
  tracks: Track[];
  trackIssues: { id: string; title: string; issues: string[] }[];
  messagesCount: number | null;
  messagesPreview: string[];
  timeOffsetMs: number | null;
  timeRttMs: number | null;
  timeOk: boolean;
}

export const AdminOverviewTab: React.FC<AdminOverviewTabProps> = ({
  token,
  status,
  statusLoading,
  demoMode = false,
  onNotify,
  onRefreshStatus,
  onNavigateTab,
  onUnauthorized,
}) => {
  const siteConfig = useSiteConfig();
  const [lockdownSaving, setLockdownSaving] = useState(false);
  const concerts = getConcerts('zh');
  const milestones = getMilestones('zh');
  const platforms = getOfficialPlatforms('zh');

  const [audit, setAudit] = useState<StaticAuditState>({
    loading: true,
    tracks: [],
    trackIssues: [],
    messagesCount: null,
    messagesPreview: [],
    timeOffsetMs: null,
    timeRttMs: null,
    timeOk: false,
  });

  const runStaticAudit = useCallback(async () => {
    setAudit((prev) => ({ ...prev, loading: true }));
    let tracks: Track[] = [];
    const trackIssues: { id: string; title: string; issues: string[] }[] = [];
    let messagesCount: number | null = null;
    const messagesPreview: string[] = [];
    let timeOffsetMs: number | null = null;
    let timeRttMs: number | null = null;
    let timeOk = false;

    const [playlistRes, msgRes, timeRes] = await Promise.allSettled([
      fetch(resolveAsset('playlist.json'), { cache: 'no-store' }),
      fetch(resolveAsset('firework-messages.json'), { cache: 'no-store' }),
      (async () => {
        const t0 = performance.now();
        const res = await fetch(resolveAsset('api/time'), { cache: 'no-store' });
        const rtt = Math.round(performance.now() - t0);
        if (!res.ok) throw new Error('time-failed');
        const data = (await res.json()) as { now?: number };
        const serverNow = typeof data.now === 'number' ? data.now : NaN;
        if (!Number.isFinite(serverNow)) throw new Error('time-invalid');
        return { offset: Math.round(serverNow - Date.now()), rtt };
      })(),
    ]);

    if (playlistRes.status === 'fulfilled' && playlistRes.value.ok) {
      try {
        const raw: unknown = await playlistRes.value.json();
        if (Array.isArray(raw)) {
          tracks = raw as Track[];
          for (const track of tracks) {
            const issues: string[] = [];
            if (!track.cover) issues.push('缺封面');
            if (!track.audio) issues.push('缺音频');
            if (!track.releaseDate) issues.push('缺发行日期');
            if (!track.links || Object.keys(track.links).length === 0) issues.push('缺外部链接');
            if (issues.length > 0) {
              trackIssues.push({
                id: track.id || '(no-id)',
                title: track.title || '(无标题)',
                issues,
              });
            }
          }
        }
      } catch {
        // 忽略异常 JSON
      }
    }

    if (msgRes.status === 'fulfilled' && msgRes.value.ok) {
      try {
        const raw: unknown = await msgRes.value.json();
        if (Array.isArray(raw)) {
          messagesCount = raw.length;
          for (const item of raw.slice(0, 6)) {
            if (item && typeof item === 'object' && 'text' in item) {
              const t = (item as { text: unknown; author?: unknown }).text;
              const textStr = Array.isArray(t) ? t.join(' / ') : String(t ?? '');
              const author = String((item as { author?: unknown }).author ?? '').trim();
              if (textStr) messagesPreview.push(author ? `${textStr} — ${author}` : textStr);
            }
          }
        }
      } catch {
        // 忽略异常 JSON
      }
    }

    if (timeRes.status === 'fulfilled') {
      timeOffsetMs = timeRes.value.offset;
      timeRttMs = timeRes.value.rtt;
      timeOk = true;
    }

    setAudit({
      loading: false,
      tracks,
      trackIssues,
      messagesCount,
      messagesPreview,
      timeOffsetMs,
      timeRttMs,
      timeOk,
    });
  }, []);

  useEffect(() => {
    void runStaticAudit();
  }, [runStaticAudit]);

  const lb = status?.tables.leaderboard;
  const slb = status?.tables.sweeperLeaderboard;
  const plb = status?.tables.pinballLeaderboard;
  const bw = status?.tables.bannedWords;
  const sc = status?.tables.siteConfig;
  const np = status?.tables.nyPresence;

  const totalLeaderboardRows =
    (lb?.ready ? lb.total : 0) + (slb?.ready ? slb.total : 0) + (plb?.ready ? plb.total : 0);
  const hasAnyLeaderboardReady = Boolean(lb?.ready || slb?.ready || plb?.ready);

  const missingMigration = Boolean(
    status?.supabaseConfigured &&
      (!lb?.ready ||
        (slb !== undefined && !slb.ready) ||
        (plb !== undefined && !plb.ready) ||
        !sc?.ready ||
        !bw?.ready ||
        (np !== undefined && !np.ready)),
  );
  const databaseProviderLabel = demoMode
    ? 'DEV 演示模式'
    : status?.databaseProvider === 'edgeone'
      ? 'EdgeOne PostgreSQL'
      : status?.databaseProvider === 'supabase'
        ? 'Supabase'
        : status?.supabaseConfigured
          ? '已配置（未标识类型）'
          : '缺少环境变量';
  const lockdownEnabled = Boolean(siteConfig.lockdown.enabled);
  const lockdownDisabled = lockdownSaving || (status !== null && !sc?.ready);

  const handleToggleLockdown = async () => {
    if (lockdownDisabled) return;
    const nextEnabled = !lockdownEnabled;
    setLockdownSaving(true);
    try {
      const latest = await adminGetSiteConfig(token);
      const res = await adminSaveSiteConfig(token, {
        ...latest.config,
        lockdown: { enabled: nextEnabled },
      });
      applyLocalSiteConfig(res.config);
      onNotify(
        'success',
        res.config.lockdown.enabled ? '已开启全站紧急封锁' : '已解除全站紧急封锁',
      );
      onRefreshStatus();
    } catch (err) {
      if (err instanceof AdminApiError && err.status === 401) {
        onUnauthorized?.(formatAdminError(err));
        return;
      }
      onNotify('error', formatAdminError(err));
    } finally {
      setLockdownSaving(false);
    }
  };

  return (
    <div className="page-rise-list space-y-5">
      {/* 全站紧急封锁大开关 */}
      <section
        className={`glass-card flex items-center justify-between gap-4 rounded-3xl border px-5 py-4 transition-colors sm:px-6 sm:py-5 ${
          lockdownEnabled
            ? 'border-[#e08b9a]/85 bg-[rgba(255,242,244,0.92)] ring-1 ring-[#e08b9a]/30'
            : 'border-[var(--color-line)]'
        }`}
      >
        <div className="flex min-w-0 items-center gap-3.5">
          <span
            className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl transition-colors ${
              lockdownEnabled
                ? 'bg-[#bf354c] text-white shadow-[0_6px_18px_-6px_rgba(191,53,76,0.65)]'
                : 'bg-[rgba(232,164,189,0.16)] text-[var(--color-ink-soft)]'
            }`}
          >
            <ShieldAlert className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="font-display text-lg font-semibold text-[var(--color-ink)]">
              全站紧急封锁
            </p>
            <p
              className={`mt-0.5 text-xs ${
                lockdownEnabled ? 'font-medium text-[#a32c42]' : 'text-[var(--color-ink-soft)]'
              }`}
            >
              {lockdownEnabled ? '封锁中，仅管理员可访问' : '正常开放中'}
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={lockdownEnabled}
          aria-label="全站紧急封锁"
          disabled={lockdownDisabled}
          onClick={() => void handleToggleLockdown()}
          className={`relative inline-flex h-11 w-20 shrink-0 cursor-pointer items-center rounded-full p-1 transition-[background,box-shadow,opacity] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d65e73]/55 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 ${
            lockdownEnabled
              ? 'bg-[linear-gradient(135deg,#e56b7f_0%,#bf354c_100%)] shadow-[0_6px_18px_-6px_rgba(191,53,76,0.6)]'
              : 'bg-[#dfd4dc] shadow-[inset_0_1px_3px_rgba(61,42,77,0.14)]'
          }`}
        >
          <span
            className={`inline-flex h-9 w-9 items-center justify-center rounded-full bg-white shadow-[0_2px_8px_rgba(45,32,42,0.18)] transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              lockdownEnabled ? 'translate-x-9 text-[#bf354c]' : 'translate-x-0 text-[var(--color-ink-mute)]'
            }`}
          >
            {lockdownSaving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          </span>
        </button>
      </section>

      {/* 新年特别时刻遥控 */}
      <AdminNewYearShowCard
        token={token}
        demoMode={demoMode}
        tableReady={sc?.ready ?? true}
        serverTimeOffsetMs={audit.timeOk ? audit.timeOffsetMs : null}
        onNotify={onNotify}
        onRefreshStatus={onRefreshStatus}
        onUnauthorized={onUnauthorized}
      />

      {/* 顶部工具栏 */}
      <div
        className="flex flex-wrap items-center justify-between gap-3"
        style={{ '--page-rise-delay': '40ms' } as React.CSSProperties}
      >
        <div>
          <h2 className="font-display text-xl font-semibold text-[var(--color-ink)]">全站业务总览</h2>
          <p className="mt-0.5 text-xs text-[var(--color-ink-soft)]">
            实时巡检服务端状态、数据库表就绪情况、当前线上配置与最新上榜动态。
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            onRefreshStatus();
            void runStaticAudit();
          }}
          disabled={statusLoading || audit.loading}
          className="glass-card inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium text-[var(--color-ink-soft)] transition-colors hover:text-[var(--color-rose-deep)] disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${statusLoading || audit.loading ? 'animate-spin' : ''}`} />
          <span>重新巡检</span>
        </button>
      </div>

      {/* 迁移提醒 */}
      {missingMigration && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-[#e6be73]/60 bg-[#fff8e8] px-4 py-3 text-xs text-[#7c4d10]">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#b5741a]" />
          <div className="space-y-1">
            <p className="font-semibold">检测到部分数据库表尚未创建</p>
            <p className="leading-relaxed">
              请在{' '}
              {status?.databaseProvider === 'supabase'
                ? 'Supabase SQL Editor'
                : 'EdgeOne PostgreSQL SQL 控制台'}{' '}
              按序执行仓库内的{' '}
              <code className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-[11px]">
                scripts/postgres-schema-init-01.sql
              </code>{' '}
              与{' '}
              <code className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-[11px]">
                02.sql
              </code>{' '}
              （索引见{' '}
              <code className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-[11px]">
                scripts/postgres-schema-init.sql
              </code>
              ），以初始化全站数据表与 RPC 函数。
            </p>
          </div>
        </div>
      )}

      {/* 核心指标卡片 */}
      <div className="page-rise-list grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => onNavigateTab('leaderboard')}
          className="glass-card cursor-pointer rounded-3xl p-4 text-left transition-all hover:-translate-y-0.5"
        >
          <div className="flex items-center justify-between text-xs text-[var(--color-ink-soft)]">
            <span>排行榜记录</span>
            <Trophy className="h-4 w-4 text-[#d49a42]" />
          </div>
          <p className="font-countdown-num mt-2 text-2xl font-semibold tabular-nums text-[var(--color-ink)]">
            {hasAnyLeaderboardReady ? totalLeaderboardRows : '—'}
          </p>
          <p className="mt-1 text-[11px] text-[var(--color-ink-soft)]">
            {hasAnyLeaderboardReady
              ? slb?.ready
                ? `芋圆子 ${lb?.ready ? lb.total : '—'} · 扫雷 ${slb.total}${plb?.ready ? ` · 弹球 ${plb.total}` : ''}`
                : `展示 ${lb?.visible ?? 0} · 隐藏 ${lb?.hidden ?? 0} · 最高 ${lb?.topScore ?? 0}`
              : '未连接或未建表'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('banned-words')}
          className="glass-card cursor-pointer rounded-3xl p-4 text-left transition-all hover:-translate-y-0.5"
        >
          <div className="flex items-center justify-between text-xs text-[var(--color-ink-soft)]">
            <span>违禁词库</span>
            <ShieldAlert className="h-4 w-4 text-[var(--color-rose-deep)]" />
          </div>
          <p className="font-countdown-num mt-2 text-2xl font-semibold tabular-nums text-[var(--color-ink)]">
            {bw?.ready ? bw.total : '—'}
          </p>
          <p className="mt-1 text-[11px] text-[var(--color-ink-soft)]">
            {bw?.ready ? '点击增删词条或测试昵称' : '尚未检测到词表'}
          </p>
        </button>

        <div className="glass-card rounded-3xl p-4">
          <div className="flex items-center justify-between text-xs text-[var(--color-ink-soft)]">
            <span>声乐档案 / 演出</span>
            <Disc3 className="h-4 w-4 text-[var(--color-violet)]" />
          </div>
          <p className="font-countdown-num mt-2 text-2xl font-semibold tabular-nums text-[var(--color-ink)]">
            {audit.tracks.length || '—'} / {concerts.length}
          </p>
          <p className="mt-1 text-[11px] text-[var(--color-ink-soft)]">
            里程碑 {milestones.length} · 平台 {platforms.length}
          </p>
        </div>

        <div className="glass-card rounded-3xl p-4">
          <div className="flex items-center justify-between text-xs text-[var(--color-ink-soft)]">
            <span>服务端时钟</span>
            <Clock className="h-4 w-4 text-[#5e9bb2]" />
          </div>
          <p className="font-countdown-num mt-2 text-2xl font-semibold tabular-nums text-[var(--color-ink)]">
            {audit.timeOk ? `${audit.timeRttMs}ms` : '—'}
          </p>
          <p className="mt-1 text-[11px] text-[var(--color-ink-soft)]">
            {audit.timeOk
              ? `本机偏差 ${audit.timeOffsetMs !== null && audit.timeOffsetMs >= 0 ? '+' : ''}${audit.timeOffsetMs}ms`
              : audit.loading
                ? '正在检测 /api/time…'
                : '当前环境无 /api/time'}
          </p>
        </div>
      </div>

      {/* 数据库与服务状态 */}
      <div className="page-rise-list grid gap-4 lg:grid-cols-2">
        <div className="glass-card rounded-3xl p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--color-ink)]">
            <Database className="h-4 w-4 text-[var(--color-rose-deep)]" />
            <span>数据库与接口状态</span>
          </div>
          <ul className="mt-3.5 space-y-2.5 text-xs">
            {[
              {
                key: 'provider',
                label: <span>当前数据库</span>,
                ok: Boolean(status?.supabaseConfigured),
                hint: databaseProviderLabel,
              },
              {
                key: 'merge_leaderboard',
                label: <span className="font-mono text-[11px]">public.merge_leaderboard</span>,
                ok: Boolean(lb?.ready),
                hint: lb?.ready ? `正常（${lb.total} 行）` : '未就绪',
              },
              {
                key: 'sweeper_leaderboard',
                label: <span className="font-mono text-[11px]">public.sweeper_leaderboard</span>,
                ok: Boolean(slb?.ready),
                hint: slb?.ready ? `正常（${slb.total} 行）` : '未就绪',
              },
              {
                key: 'pinball_leaderboard',
                label: <span className="font-mono text-[11px]">public.pinball_leaderboard</span>,
                ok: Boolean(plb?.ready),
                hint: plb?.ready ? `正常（${plb.total} 行）` : '未就绪',
              },
              {
                key: 'merge_banned_words',
                label: <span className="font-mono text-[11px]">public.merge_banned_words</span>,
                ok: Boolean(bw?.ready),
                hint: bw?.ready ? `正常（${bw.total} 词）` : '未就绪',
              },
              {
                key: 'site_config',
                label: <span className="font-mono text-[11px]">public.site_config</span>,
                ok: Boolean(sc?.ready),
                hint: sc?.ready
                  ? sc.updatedAt
                    ? `已保存（${new Date(sc.updatedAt).toLocaleString('zh-CN')}）`
                    : '已建表，使用默认配置'
                  : '需执行迁移 SQL',
              },
              {
                key: 'ny_presence',
                label: <span className="font-mono text-[11px]">public.ny_presence</span>,
                ok: Boolean(np?.ready),
                hint: np?.ready
                  ? `正常（在线 ${np.active} / 记录 ${np.total} 行）`
                  : '需执行迁移 SQL',
              },
              {
                key: 'time_api',
                label: (
                  <span>
                    <code className="font-mono text-[11px]">/api/time</code> 校准服务
                  </span>
                ),
                ok: audit.timeOk,
                hint: audit.timeOk ? `RTT ${audit.timeRttMs}ms` : '未响应',
              },
            ].map((item) => (
              <li
                key={item.key}
                className="flex items-center justify-between gap-2 rounded-2xl bg-white/65 px-3.5 py-2.5"
              >
                <span className="text-[var(--color-ink)]">{item.label}</span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    item.ok
                      ? 'bg-[#ecf8f1] text-[#286b45]'
                      : 'bg-[#fff2e6] text-[#9a5c1d]'
                  }`}
                >
                  {item.ok ? (
                    <CheckCircle2 className="h-3 w-3" />
                  ) : (
                    <AlertCircle className="h-3 w-3" />
                  )}
                  <span>{item.hint}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        {/* 当前线上配置快照 + 最新上榜动态 */}
        <div className="flex flex-col gap-4">
          {(() => {
            const ann = siteConfig.announcement;
            const annToneDot =
              ann.tone === 'gold'
                ? 'bg-[#d49a42]'
                : ann.tone === 'sky'
                  ? 'bg-[#5e9bb2]'
                  : 'bg-[#d46f91]';
            const lbModeMeta =
              siteConfig.leaderboard.mode === 'readonly'
                ? { text: '只读维护', cls: 'text-[#9a5c1d]' }
                : siteConfig.leaderboard.mode === 'hidden'
                  ? { text: '已隐藏', cls: 'text-[#a32c42]' }
                  : { text: '正常开放', cls: 'text-[#286b45]' };
            const holidayText =
              siteConfig.holidays.christmas === 'on'
                ? '常开'
                : siteConfig.holidays.christmas === 'off'
                  ? '已关闭'
                  : '自动';
            const pinnedId = siteConfig.toolOrder.find((id) => siteConfig.tools[id]?.pinned);
            const hiddenTools = siteConfig.toolOrder.filter((id) => !siteConfig.tools[id]?.visible);
            const maintenanceTools = siteConfig.toolOrder.filter(
              (id) => siteConfig.tools[id]?.maintenance,
            );
            const toolAlerts: string[] = [];
            if (hiddenTools.length > 0) toolAlerts.push(`隐藏 ${hiddenTools.length}`);
            if (maintenanceTools.length > 0) toolAlerts.push(`维护 ${maintenanceTools.length}`);
            const toolDetailTitle = [
              pinnedId ? `置顶：${TOOL_LABELS[pinnedId]}` : '无置顶',
              hiddenTools.length > 0
                ? `隐藏：${hiddenTools.map((id) => TOOL_LABELS[id]).join('、')}`
                : '',
              maintenanceTools.length > 0
                ? `维护：${maintenanceTools.map((id) => TOOL_LABELS[id]).join('、')}`
                : '',
            ]
              .filter(Boolean)
              .join(' / ');

            return (
              <div className="glass-card rounded-3xl p-5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[var(--color-ink)]">
                    <Settings2 className="h-4 w-4 text-[var(--color-violet)]" />
                    <span>当前线上配置</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigateTab('site-config')}
                    className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-[var(--color-ink-soft)] transition-colors hover:text-[var(--color-rose-deep)]"
                  >
                    <span>去调整</span>
                    <ArrowRight className="h-3 w-3" />
                  </button>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2.5">
                  <div
                    className="rounded-2xl bg-white/65 px-3 py-2.5"
                    title={ann.enabled && ann.zh ? ann.zh : undefined}
                  >
                    <p className="text-[11px] text-[var(--color-ink-soft)]">公告横幅</p>
                    <p className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-[var(--color-ink)]">
                      {ann.enabled ? (
                        <>
                          <span className={`h-2 w-2 shrink-0 rounded-full ${annToneDot}`} />
                          <span className="truncate">{ann.zh || '已开启'}</span>
                        </>
                      ) : (
                        <span className="font-medium text-[var(--color-ink-mute)]">已关闭</span>
                      )}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-white/65 px-3 py-2.5">
                    <p className="text-[11px] text-[var(--color-ink-soft)]">排行榜模式</p>
                    <p className={`mt-1 text-xs font-semibold ${lbModeMeta.cls}`}>
                      {lbModeMeta.text}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-white/65 px-3 py-2.5">
                    <p className="text-[11px] text-[var(--color-ink-soft)]">节日特效</p>
                    <p className="mt-1 text-xs font-semibold text-[var(--color-ink)]">
                      {holidayText}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-white/65 px-3 py-2.5" title={toolDetailTitle}>
                    <p className="text-[11px] text-[var(--color-ink-soft)]">工具箱状态</p>
                    <p className="mt-1 truncate text-xs font-semibold text-[var(--color-ink)]">
                      {toolAlerts.length > 0 ? (
                        <span className="text-[#9a5c1d]">{toolAlerts.join(' · ')}</span>
                      ) : pinnedId ? (
                        <span>置顶：{TOOL_LABELS[pinnedId]}</span>
                      ) : (
                        <span className="text-[#286b45]">全部正常</span>
                      )}
                    </p>
                  </div>
                </div>
              </div>
            );
          })()}

          <div className="glass-card flex-1 rounded-3xl p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--color-ink)]">
                <Trophy className="h-4 w-4 text-[#d49a42]" />
                <span>最新上榜动态</span>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('leaderboard')}
                className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-[var(--color-ink-soft)] transition-colors hover:text-[var(--color-rose-deep)]"
              >
                <span>前往治理</span>
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>
            {(() => {
              const entries = status?.recentEntries ?? [];
              if (!hasAnyLeaderboardReady) {
                return (
                  <p className="mt-3 rounded-2xl bg-white/65 px-3.5 py-4 text-center text-xs text-[var(--color-ink-soft)]">
                    尚未连接排行榜数据表
                  </p>
                );
              }
              if (entries.length === 0) {
                return (
                  <p className="mt-3 rounded-2xl bg-white/65 px-3.5 py-4 text-center text-xs text-[var(--color-ink-soft)]">
                    {statusLoading ? '正在加载最新记录…' : '暂无上榜记录'}
                  </p>
                );
              }
              return (
                <ul className="mt-3 space-y-2">
                  {entries.map((entry) => {
                    const meta = RECENT_BOARD_META[entry.board] ?? RECENT_BOARD_META.merge;
                    const valueText = meta.isSweeper
                      ? `${entry.score}s`
                      : `${entry.score.toLocaleString('zh-CN')} 分`;
                    return (
                      <li
                        key={`${entry.board}:${entry.nameNorm}`}
                        className="flex items-center justify-between gap-2 rounded-2xl bg-white/65 px-3 py-2 text-xs"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                          <span
                            className={`truncate font-medium ${
                              entry.isHidden
                                ? 'text-[var(--color-ink-mute)] line-through'
                                : 'text-[var(--color-ink)]'
                            }`}
                            title={entry.displayName}
                          >
                            {entry.displayName}
                          </span>
                          {entry.isHidden && (
                            <span
                              className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[#fff2e6] px-1.5 py-0.5 text-[10px] text-[#9a5c1d]"
                              title="已从公开榜单隐藏"
                            >
                              <EyeOff className="h-2.5 w-2.5" />
                            </span>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-2 tabular-nums">
                          <span className="font-countdown-num font-semibold text-[var(--color-ink)]">
                            {valueText}
                          </span>
                          <span
                            className="w-12 text-right text-[10px] text-[var(--color-ink-mute)]"
                            title={
                              entry.updatedAt
                                ? new Date(entry.updatedAt).toLocaleString('zh-CN')
                                : undefined
                            }
                          >
                            {formatRelativeTime(entry.updatedAt)}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              );
            })()}
          </div>
        </div>
      </div>

      {/* 静态内容完整性巡检 */}
      <div className="glass-card rounded-3xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--color-ink)]">
            <Sparkles className="h-4 w-4 text-[#d49a42]" />
            <span>静态内容只读巡检</span>
          </div>
          <span className="text-[11px] text-[var(--color-ink-soft)]">
            曲库与留言文件托管于 public/，如需修改请在仓库更新后推送部署
          </span>
        </div>

        {audit.loading ? (
          <div className="flex items-center gap-2 py-6 text-xs text-[var(--color-ink-soft)]">
            <Loader2 className="h-4 w-4 animate-spin text-[var(--color-rose-deep)]" />
            <span>正在扫描静态资源清单…</span>
          </div>
        ) : (
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl bg-white/65 p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-[var(--color-ink)]">
                  public/playlist.json
                </p>
                <span className="text-[11px] text-[var(--color-ink-soft)]">
                  共 {audit.tracks.length} 首
                </span>
              </div>
              {audit.trackIssues.length === 0 ? (
                <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-[#286b45]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>所有曲目关键字段（封面、音频、日期、外链）完整</span>
                </p>
              ) : (
                <ul className="mt-2.5 space-y-1.5 text-xs">
                  {audit.trackIssues.slice(0, 8).map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-2 rounded-xl bg-[#fff7ed] px-2.5 py-1.5 text-[#9a5c1d]"
                    >
                      <span className="truncate font-medium">{item.title}</span>
                      <span className="shrink-0 text-[11px]">{item.issues.join('、')}</span>
                    </li>
                  ))}
                  {audit.trackIssues.length > 8 && (
                    <li className="text-[11px] text-[var(--color-ink-soft)]">
                      另有 {audit.trackIssues.length - 8} 首存在缺项
                    </li>
                  )}
                </ul>
              )}
            </div>

            <div className="rounded-2xl bg-white/65 p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-[var(--color-ink)]">
                  节日留言档案（只读预览）
                </p>
                <span className="text-[11px] text-[var(--color-ink-soft)]">
                  {audit.messagesCount !== null ? `共 ${audit.messagesCount} 条` : '未加载'}
                </span>
              </div>
              {audit.messagesPreview.length > 0 ? (
                <ul className="mt-2.5 space-y-1.5 text-[11px] text-[var(--color-ink-soft)]">
                  {audit.messagesPreview.map((line, i) => (
                    <li key={i} className="truncate rounded-xl bg-white/80 px-2.5 py-1.5">
                      {line}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-xs text-[var(--color-ink-soft)]">暂无可预览条目</p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
