import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Clock,
  Database,
  Disc3,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { getConcerts, getMilestones, getOfficialPlatforms } from '../../data/siteData';
import type { Track } from '../../types/music';
import {
  type AdminStatus,
  AdminApiError,
  adminGetSiteConfig,
  adminSaveSiteConfig,
  formatAdminError,
} from '../../utils/adminApi';
import { resolveAsset } from '../../utils/assets';
import { applyLocalSiteConfig, useSiteConfig } from '../../utils/siteConfig';
import { useSiteTelemetry } from '../../utils/siteTelemetry';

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
  const telemetry = useSiteTelemetry();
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
  const bw = status?.tables.bannedWords;
  const sc = status?.tables.siteConfig;
  const np = status?.tables.nyPresence;

  const totalLeaderboardRows =
    (lb?.ready ? lb.total : 0) + (slb?.ready ? slb.total : 0);
  const hasAnyLeaderboardReady = Boolean(lb?.ready || slb?.ready);

  const missingMigration = Boolean(
    status?.supabaseConfigured && (!sc?.ready || !bw?.ready || (np !== undefined && !np.ready)),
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

      {/* 顶部工具栏 */}
      <div
        className="flex flex-wrap items-center justify-between gap-3"
        style={{ '--page-rise-delay': '40ms' } as React.CSSProperties}
      >
        <div>
          <h2 className="font-display text-xl font-semibold text-[var(--color-ink)]">全站业务总览</h2>
          <p className="mt-0.5 text-xs text-[var(--color-ink-soft)]">
            实时巡检服务端状态、数据库表就绪情况、静态档案完整性与本机互动遥测。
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
              执行仓库内的{' '}
              <code className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-[11px]">
                scripts/postgres-schema-init.sql
              </code>
              ，以初始化全站数据表与 RPC 函数。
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
                ? `芋圆子 ${lb?.ready ? lb.total : '—'} · 扫雷 ${slb.total}`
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

        {/* 本机互动遥测 */}
        <div className="glass-card rounded-3xl p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--color-ink)]">
            <Activity className="h-4 w-4 text-[var(--color-violet)]" />
            <span>当前浏览器互动遥测</span>
          </div>
          <p className="mt-1 text-[11px] text-[var(--color-ink-soft)]">
            来自本机 localStorage（<code className="font-mono">tarokiki_site_telemetry_v1</code>），仅用于快速验证站内统计链路。
          </p>
          <div className="mt-3.5 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {[
              { label: '播放曲目', value: telemetry.tracksPlayed },
              { label: '切歌次数', value: telemetry.trackSwitches },
              { label: '小票打印', value: telemetry.receiptsPrinted },
              { label: '轻拍菲比', value: telemetry.phoebeTaps },
              { label: '抛掷菲比', value: telemetry.phoebeThrows },
              { label: '最高连击', value: telemetry.phoebeMaxCombo },
            ].map((item) => (
              <div key={item.label} className="rounded-2xl bg-white/65 px-3 py-2.5">
                <p className="text-[11px] text-[var(--color-ink-soft)]">{item.label}</p>
                <p className="font-countdown-num mt-0.5 text-lg font-semibold tabular-nums text-[var(--color-ink)]">
                  {item.value}
                </p>
              </div>
            ))}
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
