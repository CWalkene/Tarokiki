import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { BellRing, ExternalLink, Loader2, Play, RotateCcw, Sparkles } from 'lucide-react';
import {
  AdminApiError,
  adminResetNewYearShow,
  adminSetNewYearShowStandby,
  adminTriggerNewYearShowNextMinute,
  formatAdminError,
} from '../../utils/adminApi';
import {
  applyLocalSiteConfig,
  computeNextMinuteTriggerMs,
  fetchNewYearShowState,
  useSiteConfig,
} from '../../utils/siteConfig';

const SHOW_LATE_JOIN_MS = 5 * 60 * 1000;
const CONFIRM_AUTO_CANCEL_MS = 6_000;

interface AdminNewYearShowCardProps {
  token: string;
  demoMode?: boolean;
  tableReady: boolean;
  serverTimeOffsetMs?: number | null;
  onNotify: (type: 'success' | 'error', text: string) => void;
  onRefreshStatus: () => void;
  onUnauthorized?: (message?: string) => void;
}

const beijingTimeFmt = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  hour12: false,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

const beijingDateTimeFmt = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  hour12: false,
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

function formatDurationSec(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const AdminNewYearShowCard: React.FC<AdminNewYearShowCardProps> = ({
  token,
  demoMode = false,
  tableReady,
  serverTimeOffsetMs,
  onNotify,
  onRefreshStatus,
  onUnauthorized,
}) => {
  const siteConfig = useSiteConfig();
  const { triggerAtMs, runId, standbyReady } = siteConfig.newYearShow;

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [busyAction, setBusyAction] = useState<'standby' | 'trigger' | 'reset' | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<'trigger' | 'reset' | null>(null);
  const [pendingTriggerTargetMs, setPendingTriggerTargetMs] = useState<number | null>(null);
  const confirmTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (demoMode) return;
    const controller = new AbortController();
    void fetchNewYearShowState(controller.signal);
    return () => controller.abort();
  }, [demoMode]);

  useEffect(() => {
    if (confirmTimerRef.current !== null) {
      window.clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = null;
    }
    if (pendingConfirm) {
      confirmTimerRef.current = window.setTimeout(() => {
        setPendingConfirm(null);
        setPendingTriggerTargetMs(null);
        confirmTimerRef.current = null;
      }, CONFIRM_AUTO_CANCEL_MS);
    }
    return () => {
      if (confirmTimerRef.current !== null) {
        window.clearTimeout(confirmTimerRef.current);
        confirmTimerRef.current = null;
      }
    };
  }, [pendingConfirm]);

  const effectiveNowMs = nowMs + (serverTimeOffsetMs ?? 0);
  const previewNextMs = computeNextMinuteTriggerMs(effectiveNowMs);
  const previewLeadSec = Math.max(0, Math.ceil((previewNextMs - effectiveNowMs) / 1000));

  useEffect(() => {
    if (
      pendingConfirm === 'trigger' &&
      pendingTriggerTargetMs !== null &&
      previewNextMs !== pendingTriggerTargetMs
    ) {
      setPendingConfirm(null);
      setPendingTriggerTargetMs(null);
      onNotify('error', `目标整分已顺延至北京时间 ${beijingTimeFmt.format(previewNextMs)}，请重新确认触发`);
    }
  }, [onNotify, pendingConfirm, pendingTriggerTargetMs, previewNextMs]);

  let statusKind: 'idle' | 'ready' | 'scheduled' | 'live' | 'ended' = 'idle';
  let remainingSec = 0;
  let elapsedSec = 0;

  if (triggerAtMs !== null) {
    if (effectiveNowMs < triggerAtMs) {
      statusKind = 'scheduled';
      remainingSec = Math.ceil((triggerAtMs - effectiveNowMs) / 1000);
    } else if (effectiveNowMs < triggerAtMs + SHOW_LATE_JOIN_MS) {
      statusKind = 'live';
      elapsedSec = Math.floor((effectiveNowMs - triggerAtMs) / 1000);
    } else {
      statusKind = 'ended';
      elapsedSec = Math.floor((effectiveNowMs - triggerAtMs) / 1000);
    }
  } else if (standbyReady) {
    statusKind = 'ready';
  }

  const statusMeta = {
    idle: {
      label: '待命中',
      badgeClass: 'bg-[rgba(128,112,130,0.12)] text-[var(--color-ink-soft)]',
      desc: '未下发触发时间，前台页面当前显示「留一片夜空，等某人到场」。',
    },
    ready: {
      label: '已预备',
      badgeClass: 'bg-[#fef4e6] text-[#9b5b22]',
      desc: '已切换预备提示，前台页面当前显示「请在此稍等片刻，活动马上开始....」。',
    },
    scheduled: {
      label: `倒数中 · ${remainingSec}s`,
      badgeClass: 'bg-[#fdf0f4] text-[#a94d6f]',
      desc: `将在北京时间 ${beijingDateTimeFmt.format(triggerAtMs!)} 全网同步触发。`,
    },
    live: {
      label: `进行中 · ${formatDurationSec(elapsedSec)}`,
      badgeClass: 'bg-[#fff3e4] text-[#9b5b22]',
      desc: `已于 ${beijingTimeFmt.format(triggerAtMs!)} 启动，随时可点击重置清空全网状态。`,
    },
    ended: {
      label: '已结束 · 已停轮询',
      badgeClass: 'bg-[#eef6fb] text-[#2f6682]',
      desc: `本轮于 ${beijingDateTimeFmt.format(triggerAtMs!)} 触发，已过 5 分钟窗口，普通访客已停止轮询。重置后刷新或打开「测试入口」可继续复测。`,
    },
  }[statusKind];

  const handleToggleStandby = async () => {
    if (busyAction || !tableReady || triggerAtMs !== null) return;
    setPendingConfirm(null);
    setPendingTriggerTargetMs(null);
    setBusyAction('standby');
    const nextReady = !standbyReady;
    try {
      const res = await adminSetNewYearShowStandby(token, nextReady);
      applyLocalSiteConfig(res.config);
      onNotify(
        'success',
        nextReady
          ? '已切换至预备文案，在线页面将在几秒内更新'
          : '已取消预备，在线页面将恢复默认待命文案',
      );
      onRefreshStatus();
    } catch (err) {
      if (err instanceof AdminApiError && err.status === 401) {
        onUnauthorized?.(formatAdminError(err));
        return;
      }
      onNotify('error', formatAdminError(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleAction = async (action: 'trigger' | 'reset') => {
    if (busyAction || !tableReady) return;
    if (pendingConfirm !== action) {
      setPendingConfirm(action);
      setPendingTriggerTargetMs(action === 'trigger' ? previewNextMs : null);
      return;
    }
    setPendingConfirm(null);
    setPendingTriggerTargetMs(null);
    setBusyAction(action);
    try {
      const res =
        action === 'trigger'
          ? await adminTriggerNewYearShowNextMinute(token)
          : await adminResetNewYearShow(token);
      applyLocalSiteConfig(res.config);
      if (action === 'trigger' && res.config.newYearShow.triggerAtMs !== null) {
        onNotify(
          'success',
          `已预约全网同步触发：北京时间 ${beijingTimeFmt.format(res.config.newYearShow.triggerAtMs)}（${Math.round((res.leadMs ?? 0) / 1000)} 秒后）`,
        );
      } else {
        onNotify(
          'success',
          statusKind === 'ended'
            ? '已重置服务端状态；已停轮询的普通页面刷新后生效，测试入口可实时同步'
            : '已完全重置，在线页面将在几秒内恢复待命态',
        );
      }
      onRefreshStatus();
    } catch (err) {
      if (err instanceof AdminApiError && err.status === 401) {
        onUnauthorized?.(formatAdminError(err));
        return;
      }
      onNotify('error', formatAdminError(err));
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <section
      className={`glass-card rounded-3xl border px-5 py-4 transition-colors sm:px-6 sm:py-5 ${
        statusKind === 'scheduled' || statusKind === 'live'
          ? 'border-[var(--color-rose)]/75 bg-[rgba(255,245,249,0.9)] ring-1 ring-[var(--color-rose)]/25'
          : statusKind === 'ready'
            ? 'border-[#e4b67a]/80 bg-[rgba(255,250,242,0.9)] ring-1 ring-[#e4b67a]/25'
            : 'border-[var(--color-line)]'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3.5">
          <span
            className={`mt-0.5 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl transition-colors ${
              statusKind === 'scheduled' || statusKind === 'live'
                ? 'bg-[linear-gradient(135deg,#e8a4bd_0%,#c97595_100%)] text-white shadow-[0_6px_18px_-6px_rgba(201,117,149,0.6)]'
                : 'bg-[rgba(232,164,189,0.16)] text-[var(--color-rose-deep)]'
            }`}
          >
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-display text-lg font-semibold text-[var(--color-ink)]">
                新年特别时刻遥控
              </p>
              <span
                className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${statusMeta.badgeClass}`}
              >
                {statusMeta.label}
              </span>
              {runId > 0 && (
                <span className="font-mono text-[10px] text-[var(--color-ink-mute)]">
                  #{String(runId).slice(-6)}
                </span>
              )}
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[var(--color-ink-soft)]">
              {statusMeta.desc}
            </p>
            <p className="mt-1 text-[11px] tabular-nums text-[var(--color-ink-mute)]">
              此刻点击将预约至北京时间{' '}
              <span className="font-semibold text-[var(--color-ink-soft)]">
                {beijingTimeFmt.format(previewNextMs)}
              </span>{' '}
              （约 {previewLeadSec} 秒后；距整分不足 30 秒时自动顺延一分钟）。
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={Boolean(busyAction) || !tableReady || triggerAtMs !== null}
            onClick={() => void handleToggleStandby()}
            aria-pressed={standbyReady}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-4 py-2 text-xs font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-45 ${
              standbyReady
                ? 'border-[#d99b4e]/80 bg-[#fff4e3] text-[#8d521a] shadow-sm hover:bg-[#ffebd0]'
                : 'border-[var(--color-rose)]/45 bg-white/90 text-[var(--color-rose-deep)] hover:border-[var(--color-rose)] hover:bg-[#fff5f8]'
            }`}
          >
            {busyAction === 'standby' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <BellRing className="h-3.5 w-3.5" />
            )}
            <span>{standbyReady ? '取消预备' : '预备'}</span>
          </button>

          <button
            type="button"
            disabled={Boolean(busyAction) || !tableReady}
            onClick={() => void handleAction('trigger')}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-55 ${
              pendingConfirm === 'trigger'
                ? 'bg-[#b9416a] text-white shadow-[0_6px_18px_-6px_rgba(185,65,106,0.7)] ring-2 ring-[#e8a4bd]/60'
                : 'bg-[linear-gradient(135deg,#e8a4bd_0%,#c97595_100%)] text-white shadow-sm hover:brightness-105'
            }`}
          >
            {busyAction === 'trigger' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Play className="h-3.5 w-3.5 fill-current" />
            )}
            <span>
              {pendingConfirm === 'trigger'
                ? `确认触发 · ${beijingTimeFmt.format(previewNextMs)}`
                : '下一分钟 00 秒触发'}
            </span>
          </button>

          <button
            type="button"
            disabled={Boolean(busyAction) || !tableReady || (triggerAtMs === null && !standbyReady)}
            onClick={() => void handleAction('reset')}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-4 py-2 text-xs font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-45 ${
              pendingConfirm === 'reset'
                ? 'border-[#bf354c] bg-[#bf354c] text-white shadow-sm'
                : 'border-[var(--color-line)] bg-white/85 text-[var(--color-ink-soft)] hover:border-[#d65e73]/60 hover:text-[#a32c42]'
            }`}
          >
            {busyAction === 'reset' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RotateCcw className="h-3.5 w-3.5" />
            )}
            <span>{pendingConfirm === 'reset' ? '确认完全重置？' : '完全重置'}</span>
          </button>

          {pendingConfirm && !busyAction && (
            <button
              type="button"
              onClick={() => {
                setPendingConfirm(null);
                setPendingTriggerTargetMs(null);
              }}
              className="cursor-pointer rounded-full px-2.5 py-2 text-xs text-[var(--color-ink-mute)] hover:text-[var(--color-ink)]"
            >
              取消
            </button>
          )}

          <Link
            to="/tools/new-year-2027?debug=1"
            target="_blank"
            rel="noopener noreferrer"
            title="生产测试页会持续保持轮询并显示预演/校时按钮，不影响普通访客"
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-line)] bg-white/75 px-3.5 py-2 text-xs font-medium text-[var(--color-ink-soft)] transition-colors hover:border-[var(--color-rose)]/55 hover:text-[var(--color-rose-deep)]"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>测试入口</span>
          </Link>
        </div>
      </div>
    </section>
  );
};
