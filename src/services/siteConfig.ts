import { useSyncExternalStore } from 'react';
import {
  DEFAULT_SITE_CONFIG,
  sanitizeSiteConfig,
  type SiteConfig,
  type SiteNewYearShowConfig,
} from '../../shared/domain/siteConfig';
import { resolveAsset } from '../lib/assets';
import { setHolidayOverride } from './holidays';
import { isJsonResponse } from '../lib/http';

export type {
  AnnouncementTone,
  HolidayOverrideMode,
  LeaderboardPlayerTag,
  LeaderboardServiceMode,
  ManagedToolId,
  SiteAnnouncementConfig,
  SiteConfig,
  SiteLockdownConfig,
  SiteNewYearShowConfig,
  SiteToolConfig,
} from '../../shared/domain/siteConfig';

export {
  DEFAULT_SITE_CONFIG,
  MANAGED_TOOL_IDS,
  MAX_LEADERBOARD_PLAYER_TAGS,
  NEW_YEAR_SHOW_MIN_LEAD_MS,
  computeNextMinuteTriggerMs,
  sanitizeSiteConfig,
} from '../../shared/domain/siteConfig';

const SITE_CONFIG_API_PATH = 'api/site-config';
const DEV_NY_SHOW_STORAGE_KEY = 'tarokiki-dev-ny-show-v1';

let currentConfig: SiteConfig = DEFAULT_SITE_CONFIG;
let hasFetched = false;
let inflight: Promise<SiteConfig> | null = null;
let devStorageListenerBound = false;
const listeners = new Set<() => void>();

function notifyListeners(): void {
  listeners.forEach((listener) => listener());
}

export function readDevNewYearShowState(): SiteNewYearShowConfig | null {
  if (!import.meta.env.DEV || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(DEV_NY_SHOW_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return sanitizeSiteConfig({ newYearShow: parsed }).newYearShow;
  } catch {
    return null;
  }
}

export function writeDevNewYearShowState(nextShow: {
  triggerAtMs: number | null;
  runId: number;
  peakPresence?: number | null;
  standbyReady?: boolean;
}): void {
  if (!import.meta.env.DEV || typeof window === 'undefined') return;
  try {
    const sanitized = sanitizeSiteConfig({ newYearShow: nextShow }).newYearShow;
    window.localStorage.setItem(DEV_NY_SHOW_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // 忽略本地存储写入限制
  }
}

function applyNewYearShowIfChanged(sanitized: SiteNewYearShowConfig): void {
  if (sanitized.runId < currentConfig.newYearShow.runId) {
    return;
  }
  if (
    sanitized.triggerAtMs !== currentConfig.newYearShow.triggerAtMs ||
    sanitized.runId !== currentConfig.newYearShow.runId ||
    sanitized.peakPresence !== currentConfig.newYearShow.peakPresence ||
    sanitized.standbyReady !== currentConfig.newYearShow.standbyReady
  ) {
    applyLocalSiteConfig({ ...currentConfig, newYearShow: sanitized });
  }
}

function ensureDevStorageListener(): void {
  if (!import.meta.env.DEV || devStorageListenerBound || typeof window === 'undefined') return;
  devStorageListenerBound = true;
  window.addEventListener('storage', (event) => {
    if (event.key !== DEV_NY_SHOW_STORAGE_KEY) return;
    if (event.newValue === null) {
      applyLocalSiteConfig(
        { ...currentConfig, newYearShow: DEFAULT_SITE_CONFIG.newYearShow },
        { allowOlderRunId: true },
      );
      return;
    }
    const nextShow = readDevNewYearShowState() ?? DEFAULT_SITE_CONFIG.newYearShow;
    applyNewYearShowIfChanged(nextShow);
  });
}

export function applyLocalSiteConfig(
  next: SiteConfig,
  options?: { allowOlderRunId?: boolean },
): void {
  const cleaned = sanitizeSiteConfig(next);
  const preserveNewerShow =
    !options?.allowOlderRunId && cleaned.newYearShow.runId < currentConfig.newYearShow.runId;
  currentConfig = preserveNewerShow
    ? { ...cleaned, newYearShow: currentConfig.newYearShow }
    : cleaned;
  setHolidayOverride('christmas', currentConfig.holidays.christmas);
  notifyListeners();
}

async function refreshSiteConfig(): Promise<SiteConfig> {
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const res = await fetch(resolveAsset(SITE_CONFIG_API_PATH), {
        method: 'GET',
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      if (!res.ok || !isJsonResponse(res)) return currentConfig;
      const data: unknown = await res.json();
      if (data && typeof data === 'object' && 'config' in data) {
        applyLocalSiteConfig((data as { config: unknown }).config as SiteConfig);
      }
    } catch {
      // 网络不可用或静态预览环境无后端时静默保持默认配置
    } finally {
      inflight = null;
      if (!hasFetched) {
        hasFetched = true;
        notifyListeners();
      }
    }
    return currentConfig;
  })();
  return inflight;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (typeof window !== 'undefined') {
    if (import.meta.env.DEV) {
      ensureDevStorageListener();
      const devShow = readDevNewYearShowState();
      if (devShow) {
        applyNewYearShowIfChanged(devShow);
      }
    }
    if (!hasFetched) {
      void refreshSiteConfig();
    }
  }
  return () => {
    listeners.delete(listener);
  };
}

export function getSiteConfigSnapshot(): SiteConfig {
  return currentConfig;
}

export function getSiteConfigLoadedSnapshot(): boolean {
  return hasFetched;
}

export async function fetchNewYearShowState(signal?: AbortSignal): Promise<{
  newYearShow: SiteNewYearShowConfig;
  serverNowMs: number | null;
} | null> {
  try {
    const res = await fetch(resolveAsset(`${SITE_CONFIG_API_PATH}?scope=ny-show`), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal,
    });
    if (res.ok && isJsonResponse(res)) {
      const data: unknown = await res.json();
      if (data && typeof data === 'object' && 'newYearShow' in data) {
        const raw = data as { newYearShow: unknown; serverNowMs?: unknown };
        const sanitized = sanitizeSiteConfig({ newYearShow: raw.newYearShow }).newYearShow;
        const serverNowMs =
          typeof raw.serverNowMs === 'number' && Number.isFinite(raw.serverNowMs)
            ? raw.serverNowMs
            : null;
        applyNewYearShowIfChanged(sanitized);
        return { newYearShow: sanitized, serverNowMs };
      }
    }
  } catch {
    // 忽略网络异常，DEV 环境下继续回退读取本地演示状态
  }

  if (import.meta.env.DEV) {
    const devShow = readDevNewYearShowState();
    if (devShow) {
      applyNewYearShowIfChanged(devShow);
      return { newYearShow: devShow, serverNowMs: Date.now() };
    }
  }

  return null;
}

export function useSiteConfig(): SiteConfig {
  return useSyncExternalStore(subscribe, getSiteConfigSnapshot, () => DEFAULT_SITE_CONFIG);
}

export function useSiteConfigLoaded(): boolean {
  return useSyncExternalStore(subscribe, getSiteConfigLoadedSnapshot, () => false);
}
