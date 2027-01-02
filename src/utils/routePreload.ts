import React, { lazy, useRef } from 'react';

type PageModule = { default: React.ComponentType };
type PageLoader = () => Promise<PageModule>;

interface PreloadablePage {
  Component: React.FC;
  preload: () => Promise<void>;
  isReady: () => boolean;
}

function createPreloadablePage(loader: PageLoader): PreloadablePage {
  let resolved: React.ComponentType | null = null;
  let pending: Promise<PageModule> | null = null;

  const loadOnce = () => {
    if (!pending) {
      pending = loader().then(
        (mod) => {
          resolved = mod.default;
          return mod;
        },
        (err) => {
          pending = null;
          throw err;
        },
      );
    }
    return pending;
  };

  const LazyComponent = lazy(loadOnce);

  // 预热完成后直接同步渲染真实组件，避免 View Transition 捕获到 Suspense 空占位帧；
  // 单个挂载实例内锁定组件类型，防止冷加载完成后父组件重渲染导致整页卸载重挂。
  const Component: React.FC = () => {
    const targetRef = useRef<React.ComponentType>(resolved ?? LazyComponent);
    return React.createElement(targetRef.current);
  };

  return {
    Component,
    preload: async () => {
      if (resolved) return;
      await loadOnce();
    },
    isReady: () => resolved !== null,
  };
}

const musicPageEntry = createPreloadablePage(() =>
  import('../pages/MusicPage').then((m) => ({ default: m.MusicPage })),
);
const livePageEntry = createPreloadablePage(() =>
  import('../pages/LivePage').then((m) => ({ default: m.LivePage })),
);
const gamesPageEntry = createPreloadablePage(() =>
  import('../pages/GamesPage').then((m) => ({ default: m.GamesPage })),
);
const toolsPageEntry = createPreloadablePage(() =>
  import('../pages/ToolsPage').then((m) => ({ default: m.ToolsPage })),
);
const newYearStarfieldEntry = createPreloadablePage(() =>
  import('../components/NewYearStarfield').then((m) => ({ default: m.NewYearStarfield })),
);
const newYearCountdownPageEntry = createPreloadablePage(() =>
  import('../pages/NewYearCountdownPage').then((m) => ({ default: m.NewYearCountdownPage })),
);
const ambientNoisePageEntry = createPreloadablePage(() =>
  import('../pages/AmbientNoisePage').then((m) => ({ default: m.AmbientNoisePage })),
);
const feibaPomodoroPageEntry = createPreloadablePage(() =>
  import('../pages/FeibaPomodoroPage').then((m) => ({ default: m.FeibaPomodoroPage })),
);
const radixLabPageEntry = createPreloadablePage(() =>
  import('../pages/RadixLabPage').then((m) => ({ default: m.RadixLabPage })),
);
const answersBookPageEntry = createPreloadablePage(() =>
  import('../pages/AnswersBookPage').then((m) => ({ default: m.AnswersBookPage })),
);
const receiptPrinterPageEntry = createPreloadablePage(() =>
  import('../pages/ReceiptPrinterPage').then((m) => ({ default: m.ReceiptPrinterPage })),
);
const mergeTarokikiPageEntry = createPreloadablePage(() =>
  import('../pages/MergeTarokikiPage').then((m) => ({ default: m.MergeTarokikiPage })),
);
const phoebeSweeperPageEntry = createPreloadablePage(() =>
  import('../pages/PhoebeSweeperPage').then((m) => ({ default: m.PhoebeSweeperPage })),
);
const phoebePinballPageEntry = createPreloadablePage(() =>
  import('../pages/PhoebePinballPage').then((m) => ({ default: m.PhoebePinballPage })),
);
const aboutPageEntry = createPreloadablePage(() =>
  import('../pages/AboutPage').then((m) => ({ default: m.AboutPage })),
);
const adminPageEntry = createPreloadablePage(() =>
  import('../pages/AdminPage').then((m) => ({ default: m.AdminPage })),
);

export const MusicPage = musicPageEntry.Component;
export const LivePage = livePageEntry.Component;
export const GamesPage = gamesPageEntry.Component;
export const ToolsPage = toolsPageEntry.Component;
export const NewYearCountdownPage = newYearCountdownPageEntry.Component;
export const NewYearStarfield = newYearStarfieldEntry.Component;
export const AmbientNoisePage = ambientNoisePageEntry.Component;
export const FeibaPomodoroPage = feibaPomodoroPageEntry.Component;
export const RadixLabPage = radixLabPageEntry.Component;
export const AnswersBookPage = answersBookPageEntry.Component;
export const ReceiptPrinterPage = receiptPrinterPageEntry.Component;
export const MergeTarokikiPage = mergeTarokikiPageEntry.Component;
export const PhoebeSweeperPage = phoebeSweeperPageEntry.Component;
export const PhoebePinballPage = phoebePinballPageEntry.Component;
export const AboutPage = aboutPageEntry.Component;
export const AdminPage = adminPageEntry.Component;

const ROUTE_ENTRIES: Record<string, PreloadablePage> = {
  '/music': musicPageEntry,
  '/live': livePageEntry,
  '/games': gamesPageEntry,
  '/tools': toolsPageEntry,
  '/tools/new-year-2027': newYearCountdownPageEntry,
  '/tools/ambient-noise': ambientNoisePageEntry,
  '/tools/feiba-pomodoro': feibaPomodoroPageEntry,
  '/tools/radix-lab': radixLabPageEntry,
  '/tools/answers-book': answersBookPageEntry,
  '/tools/receipt-printer': receiptPrinterPageEntry,
  '/tools/merge-tarokiki': mergeTarokikiPageEntry,
  '/tools/phoebe-sweeper': phoebeSweeperPageEntry,
  '/tools/phoebe-pinball': phoebePinballPageEntry,
  '/about': aboutPageEntry,
  '/admin': adminPageEntry,
};

export function isRouteReady(path: string): boolean {
  const entry = ROUTE_ENTRIES[path];
  if (path === '/tools/new-year-2027') {
    return Boolean(entry?.isReady() && newYearStarfieldEntry.isReady());
  }
  return entry ? entry.isReady() : true;
}

export function preloadRoute(path: string): Promise<void> {
  const entry = ROUTE_ENTRIES[path];
  if (!entry) return Promise.resolve();
  if (path === '/tools/new-year-2027') {
    return Promise.all([entry.preload(), newYearStarfieldEntry.preload()])
      .then(() => undefined)
      .catch(() => {});
  }
  return entry.preload().catch(() => {});
}

export function preloadNonLiveRoutes(): void {
  ['/music', '/tools', '/about'].forEach((path) => {
    void preloadRoute(path);
  });
}
