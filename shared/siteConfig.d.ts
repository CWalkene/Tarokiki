export type ManagedToolId =
  | 'new-year-2027'
  | 'ambient-noise'
  | 'feiba-pomodoro'
  | 'radix-lab'
  | 'receipt-printer'
  | 'merge-tarokiki';

export type AnnouncementTone = 'rose' | 'gold' | 'sky';
export type HolidayOverrideMode = 'auto' | 'on' | 'off';
export type LeaderboardServiceMode = 'open' | 'readonly' | 'hidden';

export interface SiteLockdownConfig {
  enabled: boolean;
  reasonZh: string;
  reasonEn: string;
}

export interface SiteAnnouncementConfig {
  enabled: boolean;
  zh: string;
  en: string;
  tone: AnnouncementTone;
  link: string;
  linkLabelZh: string;
  linkLabelEn: string;
}

export interface SiteToolConfig {
  visible: boolean;
  pinned: boolean;
  maintenance: boolean;
}

export interface SiteConfig {
  lockdown: SiteLockdownConfig;
  announcement: SiteAnnouncementConfig;
  holidays: {
    christmas: HolidayOverrideMode;
  };
  leaderboard: {
    mode: LeaderboardServiceMode;
    noticeZh: string;
    noticeEn: string;
  };
  toolOrder: ManagedToolId[];
  tools: Record<ManagedToolId, SiteToolConfig>;
}

export const MANAGED_TOOL_IDS: readonly ManagedToolId[];
export const SITE_CONFIG_KEY: string;
export const DEFAULT_SITE_CONFIG: SiteConfig;

export function createDefaultSiteConfig(): SiteConfig;
export function sanitizeSiteConfig(raw: unknown): SiteConfig;
