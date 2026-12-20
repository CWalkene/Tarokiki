import React, { Suspense, lazy, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { DreamyBackdrop } from './components/DreamyBackdrop';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SnowEffect } from './components/SnowEffect';
import { Layout } from './components/Layout';
import { OpeningGate } from './components/OpeningGate';
import { PomodoroTabSync } from './components/PomodoroTabSync';
import { RadioDock } from './components/RadioDock';
import { RadioProvider, useRadioActions } from './context/RadioContext';
import { type GatePhase, HomePage } from './pages/HomePage';
import { scheduleConcertBackdropPreload } from './utils/concertBackdrop';
import {
  AboutPage,
  AdminPage,
  AmbientNoisePage,
  FeibaPomodoroPage,
  LivePage,
  MergeTarokikiPage,
  MusicPage,
  NewYearCountdownPage,
  RadixLabPage,
  ReceiptPrinterPage,
  ToolsPage,
} from './utils/routePreload';
import { isLiveRoute } from './utils/routeTheme';
import { forceScrollToTop } from './utils/scroll';

const loadPhoebePet = () =>
  import('./components/PhoebePet').then((m) => ({ default: m.PhoebePet }));
const PhoebePet = lazy(loadPhoebePet);

const AppShell: React.FC = () => {
  const { pathname } = useLocation();
  const { startPlayback } = useRadioActions();
  const isAdminRoute = pathname === '/admin' || pathname.startsWith('/admin/');

  // 从根路径进入时展示开门页；直接访问子路由（如 /music）则直接展示内容
  const [gatePhase, setGatePhase] = useState<GatePhase>(() =>
    pathname === '/' ? 'idle' : 'entered',
  );
  const enteredFromGateRef = useRef(gatePhase !== 'entered');
  const isGateLocked = !isAdminRoute && gatePhase !== 'entered';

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
    if (isAdminRoute || gatePhase === 'entered') return;
    const timer = window.setTimeout(() => {
      void loadPhoebePet();
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [gatePhase, isAdminRoute]);

  useEffect(() => {
    if (isAdminRoute || gatePhase !== 'entered' || isLiveRoute(pathname)) return;
    return scheduleConcertBackdropPreload();
  }, [gatePhase, isAdminRoute, pathname]);

  const handleMorphComplete = () => {
    setGatePhase('entered');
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
                <Route path="/tools" element={<ToolsPage />} />
                <Route path="/tools/new-year-2027" element={<NewYearCountdownPage />} />
                <Route path="/tools/ambient-noise" element={<AmbientNoisePage />} />
                <Route path="/tools/feiba-pomodoro" element={<FeibaPomodoroPage />} />
                <Route path="/tools/radix-lab" element={<RadixLabPage />} />
                <Route path="/tools/receipt-printer" element={<ReceiptPrinterPage />} />
                <Route path="/tools/merge-tarokiki" element={<MergeTarokikiPage />} />
                <Route path="/gallery" element={<Navigate to="/tools" replace />} />
                <Route path="/about" element={<AboutPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
          </ErrorBoundary>
        </Layout>
        <RadioDock />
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
