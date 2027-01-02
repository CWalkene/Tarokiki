import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  CheckCircle2,
  Database,
  Eye,
  EyeOff,
  LayoutDashboard,
  Loader2,
  Lock,
  LogOut,
  Settings2,
  ShieldAlert,
  Sparkles,
  Trophy,
  X,
  AlertCircle,
} from 'lucide-react';
import { AdminBannedWordsTab } from '../features/admin/AdminBannedWordsTab';
import { AdminLeaderboardTab } from '../features/admin/AdminLeaderboardTab';
import { AnimatedPresence } from '../features/admin/AdminMotion';
import { AdminOverviewTab } from '../features/admin/AdminOverviewTab';
import {
  type AdminLeaderboardFocusTarget,
  AdminRecentActivityTab,
} from '../features/admin/AdminRecentActivityTab';
import { AdminSiteConfigTab } from '../features/admin/AdminSiteConfigTab';
import { StarSparkle } from '../components/ui/EditorialOrnaments';
import { useSiteConfig } from '../services/siteConfig';
import {
  type AdminLeaderboardBoardId,
  type AdminStatus,
  AdminApiError,
  adminGetStatus,
  adminVerify,
  formatAdminError,
} from '../services/adminApi';
import {
  isAdminDemoActive,
  loadStoredAdminToken,
  markAdminSessionVerified,
  saveStoredAdminToken,
  setAdminDemoActive,
  subscribeAdminStorageChange,
} from '../services/adminSession';

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

type AdminTabId = 'overview' | 'recent' | 'leaderboard' | 'banned-words' | 'site-config';

interface ToastMessage {
  id: number;
  type: 'success' | 'error';
  text: string;
}

const TABS: readonly { id: AdminTabId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'overview', label: '全站总览', icon: LayoutDashboard },
  { id: 'recent', label: '上榜动态', icon: Activity },
  { id: 'leaderboard', label: '排行榜治理', icon: Trophy },
  { id: 'banned-words', label: '违禁词库', icon: ShieldAlert },
  { id: 'site-config', label: '全站配置', icon: Settings2 },
];

export const AdminPage: React.FC = () => {
  const [token, setToken] = useState<string>(() => loadStoredAdminToken());
  const [authenticated, setAuthenticated] = useState(false);
  const [demoMode, setDemoMode] = useState<boolean>(() =>
    import.meta.env.DEV ? isAdminDemoActive() : false,
  );
  const [checkingSession, setCheckingSession] = useState(() =>
    Boolean(loadStoredAdminToken() || (import.meta.env.DEV && isAdminDemoActive())),
  );

  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState('');

  const [activeTab, setActiveTab] = useState<AdminTabId>('overview');
  const [renderedTab, setRenderedTab] = useState<AdminTabId>('overview');
  const [tabExiting, setTabExiting] = useState(false);
  const tabSwitchTimerRef = React.useRef<number | null>(null);
  const [status, setStatus] = useState<AdminStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);
  const [leaderboardFocus, setLeaderboardFocus] = useState<{
    board: AdminLeaderboardBoardId;
    query: string;
    seq: number;
  } | null>(null);
  const leaderboardFocusSeqRef = React.useRef(0);

  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastIdRef = React.useRef(0);
  const toastTimerRef = React.useRef<number | null>(null);
  const siteConfig = useSiteConfig();

  const switchTab = useCallback(
    (next: AdminTabId) => {
      if (next !== 'leaderboard') {
        setLeaderboardFocus(null);
      }
      if (next === activeTab && !tabExiting) return;
      setActiveTab(next);
      if (tabSwitchTimerRef.current !== null) {
        window.clearTimeout(tabSwitchTimerRef.current);
        tabSwitchTimerRef.current = null;
      }
      if (prefersReducedMotion()) {
        setRenderedTab(next);
        setTabExiting(false);
        return;
      }
      setTabExiting(true);
      tabSwitchTimerRef.current = window.setTimeout(() => {
        setRenderedTab(next);
        setTabExiting(false);
        tabSwitchTimerRef.current = null;
      }, 160);
    },
    [activeTab, tabExiting],
  );

  const handleJumpToLeaderboard = useCallback(
    (target: AdminLeaderboardFocusTarget) => {
      leaderboardFocusSeqRef.current += 1;
      setLeaderboardFocus({
        board: target.board,
        query: target.query,
        seq: leaderboardFocusSeqRef.current,
      });
      switchTab('leaderboard');
    },
    [switchTab],
  );

  const handleConsumeLeaderboardFocus = useCallback(() => {
    setLeaderboardFocus(null);
  }, []);

  useEffect(() => {
    return () => {
      if (tabSwitchTimerRef.current !== null) {
        window.clearTimeout(tabSwitchTimerRef.current);
      }
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // 设置管理页独立标题与禁止搜索引擎收录
  useEffect(() => {
    const prevTitle = document.title;
    document.title = '管理面板 · Tarokiki';
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);
    return () => {
      document.title = prevTitle;
      meta.remove();
    };
  }, []);

  const handleUnauthorized = useCallback(
    (message = '管理口令已失效，请重新登录') => {
      if (demoMode) return;
      saveStoredAdminToken('');
      setToken('');
      setStatus(null);
      setLeaderboardFocus(null);
      setAuthenticated(false);
      setCheckingSession(false);
      setToast(null);
      setLoginError(message);
    },
    [demoMode],
  );

  const showToast = useCallback((type: 'success' | 'error', text: string) => {
    const id = ++toastIdRef.current;
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast({ id, type, text });
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToast((curr) => (curr && curr.id === id ? null : curr));
    }, 3600);
  }, []);

  const refreshStatus = useCallback(
    async (overrideToken?: string) => {
      const effectiveToken = overrideToken ?? token;
      setStatusLoading(true);
      try {
        const res = await adminGetStatus(effectiveToken);
        setStatus(res);
      } catch (err) {
        if (err instanceof AdminApiError && err.status === 401) {
          handleUnauthorized(formatAdminError(err));
          return;
        }
        showToast('error', formatAdminError(err));
      } finally {
        setStatusLoading(false);
      }
    },
    [handleUnauthorized, showToast, token],
  );

  // 跨标签页同步退出或口令变更（复用 adminSession 的单一 storage 监听器）
  useEffect(() => {
    return subscribeAdminStorageChange(() => {
      if (demoMode || (import.meta.env.DEV && isAdminDemoActive())) return;
      const stored = loadStoredAdminToken();
      if (!stored) {
        setToken('');
        setStatus(null);
        setAuthenticated(false);
        setCheckingSession(false);
        setToast(null);
        setLoginError('');
        return;
      }
      if (stored !== token) {
        setToken(stored);
        setStatus(null);
        setAuthenticated(false);
        setToast(null);
        setLoginError('');
        setCheckingSession(true);
      }
    });
  }, [demoMode, token]);

  // 页面加载时验证 localStorage 里已有口令或 DEV 演示状态
  useEffect(() => {
    if (!checkingSession) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await adminVerify(token);
        if (!cancelled) {
          if (token) markAdminSessionVerified(token);
          setStatus(res.status);
          setAuthenticated(true);
        }
      } catch (err) {
        if (!cancelled) {
          if (err instanceof AdminApiError && err.status === 401) {
            saveStoredAdminToken('');
            setToken('');
            setAuthenticated(false);
            setLoginError(formatAdminError(err));
          } else {
            // 403 forbidden-origin、网络波动/5xx/429/静态预览回退时保留本地口令，便于用户重试验证
            setAuthenticated(false);
            setLoginError(`会话验证失败，已保留本地口令：${formatAdminError(err)}`);
          }
        }
      } finally {
        if (!cancelled) setCheckingSession(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [checkingSession, token]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = passwordInput.trim();
    if (!cleaned) {
      setLoginError('请输入管理口令');
      return;
    }
    setLoginLoading(true);
    setLoginError('');
    try {
      setAdminDemoActive(false);
      setDemoMode(false);
      const res = await adminVerify(cleaned);
      saveStoredAdminToken(cleaned, { verified: true });
      setToken(cleaned);
      setStatus(res.status);
      setAuthenticated(true);
      setPasswordInput('');
    } catch (err) {
      setLoginError(formatAdminError(err));
    } finally {
      setLoginLoading(false);
    }
  };

  const handleEnterDemo = async () => {
    if (!import.meta.env.DEV) return;
    setAdminDemoActive(true);
    setDemoMode(true);
    setLoginLoading(true);
    setLoginError('');
    try {
      const res = await adminVerify('dev-demo');
      setToken('dev-demo');
      setStatus(res.status);
      setAuthenticated(true);
    } finally {
      setLoginLoading(false);
    }
  };

  const handleLogout = () => {
    saveStoredAdminToken('');
    setAdminDemoActive(false);
    setDemoMode(false);
    setToken('');
    setStatus(null);
    setLeaderboardFocus(null);
    setAuthenticated(false);
    setLoginError('');
  };

  if (checkingSession) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[var(--color-cream)] px-4">
        <div className="glass-card flex items-center gap-2.5 rounded-full px-5 py-3 text-sm text-[var(--color-ink-soft)]">
          <Loader2 className="h-4 w-4 animate-spin text-[var(--color-rose-deep)]" />
          <span>正在验证管理会话…</span>
        </div>
      </div>
    );
  }

  if (!authenticated) {
    return (
      <div className="relative flex min-h-dvh items-center justify-center bg-[radial-gradient(circle_at_top_left,#fceef2_0%,#fff7f2_48%,#f4eef6_100%)] p-4">
        <div className="page-rise glass-card-strong w-full max-w-sm rounded-[2rem] p-7">
          <div className="text-center">
            <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[linear-gradient(135deg,#fce4ec_0%,#f3dce8_100%)] text-[var(--color-rose-deep)]">
              <Lock className="h-5 w-5" />
            </div>
            <p className="eyebrow mt-3 inline-flex items-center gap-1.5">
              <StarSparkle size={11} className="text-[var(--color-rose)]" />
              <span>Admin Console</span>
            </p>
            <h1 className="font-display mt-1 text-2xl font-semibold text-[var(--color-ink)]">
              Tarokiki 管理面板
            </h1>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--color-ink-soft)]">
              请输入服务端环境变量 <code className="font-mono">ADMIN_TOKEN</code> 对应的口令。
              口令保存在当前浏览器本地（<code className="font-mono">localStorage</code>），便于跨标签页共享登录态；在公共或共用设备上使用后请务必点击退出登录。
            </p>
          </div>

          <form onSubmit={handleLogin} className="mt-6 space-y-3">
            <div className="relative">
              <input
                id="admin-token"
                name="admin-token"
                type={showPassword ? 'text' : 'password'}
                value={passwordInput}
                onChange={(e) => {
                  setPasswordInput(e.target.value);
                  if (loginError) setLoginError('');
                }}
                aria-label="管理口令"
                aria-invalid={Boolean(loginError)}
                aria-describedby={loginError ? 'admin-login-error' : undefined}
                placeholder="输入管理口令…"
                autoFocus
                autoComplete="current-password"
                className="w-full rounded-2xl border border-[var(--color-line)] bg-white/95 py-2.5 pr-10 pl-4 text-sm text-[var(--color-ink)] outline-none transition-colors focus:border-[var(--color-rose)]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? '隐藏口令' : '显示口令'}
                className="absolute top-1/2 right-2.5 inline-flex h-7 w-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-[var(--color-ink-mute)] hover:text-[var(--color-ink)]"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>

            {loginError && (
              <div
                id="admin-login-error"
                role="alert"
                className="space-y-2 rounded-xl bg-[#fff1f4] px-3 py-2 text-xs text-[#b53253]"
              >
                <p>{loginError}</p>
                {!demoMode && token && (
                  <button
                    type="button"
                    onClick={() => {
                      setLoginError('');
                      setCheckingSession(true);
                    }}
                    className="cursor-pointer rounded-full border border-[#e08b9a]/80 bg-white/90 px-2.5 py-1 text-[11px] font-medium text-[#b53253] hover:bg-white"
                  >
                    使用已保存口令重试验证
                  </button>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={loginLoading}
              className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[linear-gradient(135deg,#e8a4bd_0%,#c97595_100%)] py-2.5 text-sm font-semibold text-white shadow-[0_12px_24px_-10px_rgba(201,117,149,0.65)] transition-all hover:-translate-y-0.5 disabled:opacity-60"
            >
              {loginLoading && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>进入管理面板</span>
            </button>

            {import.meta.env.DEV && (
              <button
                type="button"
                onClick={() => void handleEnterDemo()}
                className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-full border border-dashed border-[var(--color-rose)]/55 bg-white/80 py-2 text-xs font-medium text-[var(--color-rose-deep)] hover:bg-[var(--color-rose)]/10"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>DEV：进入本地演示模式</span>
              </button>
            )}
          </form>

          <div className="mt-5 text-center">
            <Link
              to="/"
              className="inline-flex items-center gap-1 text-xs text-[var(--color-ink-soft)] hover:text-[var(--color-rose-deep)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>返回主站</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-[radial-gradient(circle_at_top_left,#fceef2_0%,#fff7f2_45%,#f5f0f7_100%)] pb-14">
      {/* 顶栏 */}
      <header className="sticky top-0 z-30 border-b border-[var(--color-line)]/80 bg-[rgba(255,249,245,0.88)] backdrop-blur-md">
        <div className="page-rise mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 rounded-full bg-white/85 px-3 py-1.5 text-xs font-medium text-[var(--color-ink-soft)] hover:text-[var(--color-rose-deep)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">返回主站</span>
            </Link>
            <div className="flex items-center gap-2">
              <StarSparkle size={16} className="text-[var(--color-rose)]" />
              <h1 className="font-display text-lg font-semibold text-[var(--color-ink)]">
                Tarokiki 管理面板
              </h1>
              {demoMode && (
                <span className="rounded-full border border-dashed border-[var(--color-rose)]/60 bg-white/80 px-2 py-0.5 text-[10px] font-medium text-[var(--color-rose-deep)]">
                  DEV 演示数据
                </span>
              )}
              {!demoMode && status?.databaseProvider && (
                <span
                  title={
                    status.databaseProvider === 'edgeone'
                      ? '当前使用腾讯云 EdgeOne PostgreSQL'
                      : '当前使用 Supabase PostgreSQL'
                  }
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                    status.databaseProvider === 'edgeone'
                      ? 'border-[#b9d6e4]/90 bg-[#f0f7fb] text-[#285d78]'
                      : 'border-[#b5dfc8]/90 bg-[#eff9f3] text-[#236341]'
                  }`}
                >
                  <Database className="h-3 w-3" aria-hidden="true" />
                  <span>
                    {status.databaseProvider === 'edgeone' ? 'EdgeOne' : 'Supabase'}
                  </span>
                </span>
              )}
              {siteConfig.lockdown.enabled && (
                <button
                  type="button"
                  onClick={() => switchTab('overview')}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#e08b9a]/80 bg-[#fff2f4] px-2.5 py-0.5 text-[10px] font-semibold text-[#bf354c] transition-colors hover:bg-[#ffe5ea]"
                >
                  <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                  <span>全站封锁中</span>
                </button>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[var(--color-line)] bg-white/85 px-3.5 py-1.5 text-xs font-medium text-[var(--color-ink-soft)] hover:border-[var(--color-rose)]/50 hover:text-[var(--color-rose-deep)]"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>退出登录</span>
          </button>
        </div>

        {/* 导航标签 */}
        <div
          className="page-rise mx-auto flex max-w-[1280px] gap-1.5 overflow-x-auto px-4 pb-2.5 sm:px-6"
          style={{ '--page-rise-delay': '60ms' } as React.CSSProperties}
        >
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => switchTab(tab.id)}
                className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-all ${
                  active
                    ? 'bg-[var(--color-ink)] text-white shadow-sm'
                    : 'bg-white/65 text-[var(--color-ink-soft)] hover:bg-white hover:text-[var(--color-ink)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      {/* 内容主体（切换标签时先下沉淡出，再错峰上浮） */}
      <main
        className={`mx-auto mt-6 max-w-[1280px] px-4 transition-[opacity,translate] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] sm:px-6 ${
          tabExiting ? 'pointer-events-none translate-y-2.5 opacity-0' : 'translate-y-0 opacity-100'
        }`}
      >
        {renderedTab === 'overview' && (
          <AdminOverviewTab
            token={token}
            status={status}
            statusLoading={statusLoading}
            demoMode={demoMode}
            onNotify={showToast}
            onRefreshStatus={() => void refreshStatus()}
            onNavigateTab={switchTab}
            onUnauthorized={handleUnauthorized}
          />
        )}
        {renderedTab === 'recent' && (
          <AdminRecentActivityTab
            token={token}
            onNotify={showToast}
            onDataChanged={() => void refreshStatus()}
            onJumpToLeaderboard={handleJumpToLeaderboard}
            onUnauthorized={handleUnauthorized}
          />
        )}
        {renderedTab === 'leaderboard' && (
          <AdminLeaderboardTab
            token={token}
            focusTarget={leaderboardFocus}
            onConsumeFocusTarget={handleConsumeLeaderboardFocus}
            onNotify={showToast}
            onDataChanged={() => void refreshStatus()}
            onUnauthorized={handleUnauthorized}
          />
        )}
        {renderedTab === 'banned-words' && (
          <AdminBannedWordsTab
            token={token}
            onNotify={showToast}
            onDataChanged={() => void refreshStatus()}
            onUnauthorized={handleUnauthorized}
          />
        )}
        {renderedTab === 'site-config' && (
          <AdminSiteConfigTab
            token={token}
            onNotify={showToast}
            onDataChanged={() => void refreshStatus()}
            onUnauthorized={handleUnauthorized}
          />
        )}
      </main>

      {/* 浮动通知（淡入上浮 / 下沉淡出） */}
      <AnimatedPresence
        value={toast}
        offsetPx={12}
        className="fixed right-4 bottom-5 z-50 max-w-sm"
      >
        {(currentToast) => (
          <div
            role="status"
            className={`flex items-center gap-2 rounded-2xl border px-4 py-2.5 text-xs font-medium shadow-lg backdrop-blur-md ${
              currentToast.type === 'success'
                ? 'border-[#9ed5b7]/80 bg-[#f0faf4]/95 text-[#225c3b]'
                : 'border-[#f1a8ba]/80 bg-[#fff2f5]/95 text-[#9d2b49]'
            }`}
          >
            {currentToast.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span className="leading-snug">{currentToast.text}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="关闭通知"
              className="ml-1 cursor-pointer opacity-60 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </AnimatedPresence>
    </div>
  );
};
