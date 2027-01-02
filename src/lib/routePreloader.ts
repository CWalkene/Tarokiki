export interface RoutePreloaderAdapter {
  isReady: (path: string) => boolean;
  preload: (path: string) => Promise<void>;
}

const NON_LIVE_PRELOAD_ROUTES = ['/music', '/tools', '/about'] as const;

let activeAdapter: RoutePreloaderAdapter | null = null;

export function registerRoutePreloader(adapter: RoutePreloaderAdapter): void {
  activeAdapter = adapter;
}

export function isRouteReady(path: string): boolean {
  return activeAdapter ? activeAdapter.isReady(path) : true;
}

export function preloadRoute(path: string): Promise<void> {
  if (!activeAdapter) return Promise.resolve();
  return activeAdapter.preload(path);
}

export function preloadNonLiveRoutes(): void {
  NON_LIVE_PRELOAD_ROUTES.forEach((path) => {
    void preloadRoute(path);
  });
}
