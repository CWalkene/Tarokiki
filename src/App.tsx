import React, { Suspense, lazy, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { DreamyBackdrop } from './components/DreamyBackdrop';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SnowEffect } from './components/SnowEffect';
import { Layout } from './components/Layout';
import { OpeningGate } from './components/OpeningGate';
import { PomodoroTabSync } from './components/PomodoroTabSync';
import { RadioDock } from './components/RadioDock';
import { SiteLockdownScreen } from './components/SiteLockdownScreen';
import { ToolMaintenanceScreen } from './components/ToolMaintenanceScreen';
import { useLocale } from './context/LocaleContext';
import { RadioProvider, useRadioActions } from './context/RadioContext';
import { type GatePhase, HomePage } from './pages/HomePage';
import { useAdminSessionState } from './utils/adminSession';
import { scheduleConcertBackdropPreload } from './utils/concertBackdrop';
import { type ManagedToolId, useSiteConfig, useSiteConfigLoaded } from './utils/siteConfig';
import {
  AboutPage,
  AdminPage,
  AmbientNoisePage,
  AnswersBookPage,
  FeibaPomodoroPage,
  LivePage,
  MergeTarokikiPage,
  MusicPage,
  NewYearCountdownPage,
  PhoebePinballPage,
  PhoebeSweeperPage,
  RadixLabPage,
  ReceiptPrinterPage,
  GamesPage,
  ToolsPage,
} from './utils/routePreload';
import { isLiveRoute } from './utils/routeTheme';
import { forceScrollToTop } from './utils/scroll';

const loadPhoebePet = () =>
  import('./components/PhoebePet').then((m) => ({ default: m.PhoebePet }));
const PhoebePet = lazy(loadPhoebePet);

const TOOL_CONFIG_WAIT_TIMEOUT_MS = 1200;

const ToolRouteLoading: React.FC = () => {
  const { t } = useLocale();
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className="flex min-h-[60dvh] flex-1 items-center justify-center px-4 py-12"
    >
      <div className="flex flex-col items-center gap-3 text-[var(--color-ink-soft)]">
        <span
          className="h-7 w-7 rounded-full border-2 border-[var(--color-rose-soft)] border-t-[var(--color-rose-deep)] motion-safe:animate-spin"
          aria-hidden="true"
        />
        <span className="sr-only">{t.common.loading}</span>
      </div>
    </div>
  );
};

const AppShell: React.FC = () => {
  const { pathname } = useLocation();
  const { startPlayback } = useRadioActions();
  const siteConfig = useSiteConfig();
  const siteConfigLoaded = useSiteConfigLoaded();
  const isAdminRoute = pathname === '/admin' || pathname.startsWith('/admin/');
  const isManagedToolRoute = pathname.startsWith('/tools/');
  const [toolConfigTimedOut, setToolConfigTimedOut] = useState(false);
  const { verified: isAdminVerified, checking: isAdminChecking } = useAdminSessionState({
    autoVerify: !isAdminRoute,
  });
  const isLockdownActive = Boolean(siteConfig.lockdown.enabled);
  const isLockdownPending = !isAdminRoute && isLockdownActive && !isAdminVerified && isAdminChecking;
  const isLockdownBlocked = !isAdminRoute && isLockdownActive && !isAdminVerified && !isAdminChecking;

  // 从根路径进入时展示开门页；直接访问子路由（如 /music）则直接展示内容
  const [gatePhase, setGatePhase] = useState<GatePhase>(() =>
    pathname === '/' ? 'idle' : 'entered',
  );
  const enteredFromGateRef = useRef(gatePhase !== 'entered');
  const isGateLocked =
    !isAdminRoute && !isLockdownPending && !isLockdownBlocked && gatePhase !== 'entered';

  useLayoutEffect(() => {
    if (isGateLocked) {
      if ('scrollRestoration' in window.history) {
        window.history.scrollRestoration = 'manual';
      }
      forceScrollToTop();
      document.documentElement.style.overflow = 'hidden';
      document.body.style.overflow = 'hidden';

      const keepAtTop = () => {
        if (window.scrollY !== 0 || document.documentElement.scrollTop !== 0) {
          forceScrollToTop();
        }
      };
      window.addEventListener('scroll', keepAtTop, { passive: true });
      window.addEventListener('load', keepAtTop);
      window.addEventListener('pageshow', keepAtTop);

      return () => {
        window.removeEventListener('scroll', keepAtTop);
        window.removeEventListener('load', keepAtTop);
        window.removeEventListener('pageshow', keepAtTop);
        document.documentElement.style.overflow = '';
        document.body.style.overflow = '';
      };
    }

    document.documentElement.style.overflow = '';
    document.body.style.overflow = '';
    if (!enteredFromGateRef.current) return;
    enteredFromGateRef.current = false;

    forceScrollToTop();
    // 解除 overflow: hidden 后浏览器可能在下一帧完成重排并产生滚动偏移
    const rafId = window.requestAnimationFrame(() => {
      forceScrollToTop();
    });
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [isGateLocked]);

  const handleStartMorph = () => {
    startPlayback();
    void loadPhoebePet();
    setGatePhase('morphing');
  };

  useEffect(() => {
    if (isAdminRoute || isLockdownPending || isLockdownBlocked || gatePhase === 'entered') return;
    const timer = window.setTimeout(() => {
      void loadPhoebePet();
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [gatePhase, isAdminRoute, isLockdownPending, isLockdownBlocked]);

  useEffect(() => {
    if (
      isAdminRoute ||
      isLockdownPending ||
      isLockdownBlocked ||
      gatePhase !== 'entered' ||
      isLiveRoute(pathname)
    ) {
      return;
    }
    return scheduleConcertBackdropPreload();
  }, [gatePhase, isAdminRoute, isLockdownPending, isLockdownBlocked, pathname]);

  const handleMorphComplete = () => {
    setGatePhase('entered');
  };

  useEffect(() => {
    if (import.meta.env.DEV || isAdminVerified || !isManagedToolRoute || siteConfigLoaded) {
      return;
    }
    const timer = window.setTimeout(() => {
      setToolConfigTimedOut(true);
    }, TOOL_CONFIG_WAIT_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [isAdminVerified, isManagedToolRoute, siteConfigLoaded]);

  const guardTool = (toolId: ManagedToolId, element: React.ReactElement): React.ReactElement => {
    if (import.meta.env.DEV || isAdminVerified) {
      return element;
    }
    if (!siteConfigLoaded && !toolConfigTimedOut) {
      return <ToolRouteLoading />;
    }
    if (siteConfig.tools[toolId]?.maintenance) {
      return isAdminChecking ? <ToolRouteLoading /> : <ToolMaintenanceScreen />;
    }
    return element;
  };

  if (isAdminRoute) {
    return (
      <ErrorBoundary resetKey={pathname}>
        <Suspense fallback={<div className="min-h-dvh bg-[var(--color-cream)]" />}>
          <AdminPage />
        </Suspense>
      </ErrorBoundary>
    );
  }

  if (isLockdownPending) {
    return (
      <>
        <DreamyBackdrop />
        <div className="min-h-dvh" aria-busy="true" />
      </>
    );
  }

  if (isLockdownBlocked) {
    return (
      <>
        <DreamyBackdrop />
        <SiteLockdownScreen />
      </>
    );
  }

  const showSiteShell = gatePhase !== 'idle';

  return (
    <>
      <DreamyBackdrop />
      <SnowEffect />
      {gatePhase !== 'entered' && (
        <OpeningGate onStartMorph={handleStartMorph} onMorphComplete={handleMorphComplete} />
      )}
      <div
        className={`relative z-10 transition-opacity duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          showSiteShell ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
        aria-hidden={!showSiteShell}
        inert={!showSiteShell}
      >
        <Layout>
          <ErrorBoundary resetKey={pathname}>
            <Suspense fallback={<div className="min-h-[60dvh]" />}>
              <Routes>
                <Route path="/" element={<HomePage gatePhase={gatePhase} />} />
                <Route path="/music" element={<MusicPage />} />
                <Route path="/live" element={<LivePage />} />
                <Route path="/shows" element={<Navigate to="/live" replace />} />
                <Route path="/games" element={<GamesPage />} />
                <Route path="/tools" element={<ToolsPage />} />
                <Route path="/tools/new-year-2027" element={guardTool('new-year-2027', <NewYearCountdownPage />)} />
                <Route path="/tools/ambient-noise" element={guardTool('ambient-noise', <AmbientNoisePage />)} />
                <Route path="/tools/feiba-pomodoro" element={guardTool('feiba-pomodoro', <FeibaPomodoroPage />)} />
                <Route path="/tools/radix-lab" element={guardTool('radix-lab', <RadixLabPage />)} />
                <Route path="/tools/answers-book" element={guardTool('answers-book', <AnswersBookPage />)} />
                <Route path="/tools/receipt-printer" element={guardTool('receipt-printer', <ReceiptPrinterPage />)} />
                <Route path="/tools/merge-tarokiki" element={guardTool('merge-tarokiki', <MergeTarokikiPage />)} />
                <Route path="/tools/phoebe-sweeper" element={guardTool('phoebe-sweeper', <PhoebeSweeperPage />)} />
                <Route path="/tools/phoebe-pinball" element={guardTool('phoebe-pinball', <PhoebePinballPage />)} />
                <Route path="/gallery" element={<Navigate to="/tools" replace />} />
                <Route path="/about" element={<AboutPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
          </ErrorBoundary>
        </Layout>
        <RadioDock isGateEntered={gatePhase === 'entered'} />
        <PomodoroTabSync />
        {gatePhase === 'entered' && (
          <Suspense fallback={null}>
            <PhoebePet ready />
          </Suspense>
        )}
      </div>
    </>
  );
};

export const App: React.FC = () => {
  return (
    <RadioProvider>
      <AppShell />
    </RadioProvider>
  );
};

export default App;
