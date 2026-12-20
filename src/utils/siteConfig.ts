import { useSyncExternalStore } from 'react';
import {
  DEFAULT_SITE_CONFIG,
  sanitizeSiteConfig,
  type SiteConfig,
} from '../../shared/siteConfig';
import { setHolidayOverride } from './holidays';

export type {
  AnnouncementTone,
  HolidayOverrideMode,
  LeaderboardServiceMode,
  ManagedToolId,
  SiteAnnouncementConfig,
  SiteConfig,
  SiteLockdownConfig,
  SiteToolConfig,
} from '../../shared/siteConfig';

export { DEFAULT_SITE_CONFIG, MANAGED_TOOL_IDS, sanitizeSiteConfig } from '../../shared/siteConfig';

export const SITE_CONFIG_API_PATH = '/api/site-config';

let currentConfig: SiteConfig = DEFAULT_SITE_CONFIG;
let hasFetched = false;
let inflight: Promise<SiteConfig> | null = null;
const listeners = new Set<() => void>();

function notifyListeners(): void {
  listeners.forEach((listener) => listener());
}

export function applyLocalSiteConfig(next: SiteConfig): void {
  const cleaned = sanitizeSiteConfig(next);
  currentConfig = cleaned;
  setHolidayOverride('christmas', cleaned.holidays.christmas);
  notifyListeners();
}

export async function refreshSiteConfig(): Promise<SiteConfig> {
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const res = await fetch(SITE_CONFIG_API_PATH, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      if (!res.ok) return currentConfig;
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.toLowerCase().includes('application/json')) return currentConfig;
      const data: unknown = await res.json();
      if (data && typeof data === 'object' && 'config' in data) {
        applyLocalSiteConfig((data as { config: unknown }).config as SiteConfig);
      }
    } catch {
      // 网络不可用或静态预览环境无后端时静默保持默认配置
    } finally {
      inflight = null;
      hasFetched = true;
    }
    return currentConfig;
  })();
  return inflight;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!hasFetched && typeof window !== 'undefined') {
    void refreshSiteConfig();
  }
  return () => {
    listeners.delete(listener);
  };
}

export function getSiteConfigSnapshot(): SiteConfig {
  return currentConfig;
}

export function useSiteConfig(): SiteConfig {
  return useSyncExternalStore(subscribe, getSiteConfigSnapshot, () => DEFAULT_SITE_CONFIG);
}
