import React, { lazy } from 'react';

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

  // 预热完成后直接同步渲染真实组件，避免 View Transition 捕获到 Suspense 空占位帧
  const Component: React.FC = () =>
    React.createElement(resolved ?? LazyComponent);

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
const galleryPageEntry = createPreloadablePage(() =>
  import('../pages/GalleryPage').then((m) => ({ default: m.GalleryPage })),
);
const aboutPageEntry = createPreloadablePage(() =>
  import('../pages/AboutPage').then((m) => ({ default: m.AboutPage })),
);

export const MusicPage = musicPageEntry.Component;
export const GalleryPage = galleryPageEntry.Component;
export const AboutPage = aboutPageEntry.Component;

const ROUTE_ENTRIES: Record<string, PreloadablePage> = {
  '/music': musicPageEntry,
  '/gallery': galleryPageEntry,
  '/about': aboutPageEntry,
};

export function isRouteReady(path: string): boolean {
  const entry = ROUTE_ENTRIES[path];
  return entry ? entry.isReady() : true;
}

export function preloadRoute(path: string): Promise<void> {
  const entry = ROUTE_ENTRIES[path];
  if (!entry) return Promise.resolve();
  return entry.preload().catch(() => {});
}

export function preloadNonLiveRoutes(): void {
  Object.values(ROUTE_ENTRIES).forEach((entry) => {
    void entry.preload().catch(() => {});
  });
}
