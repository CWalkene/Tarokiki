export type ManagedToolId =
  | 'new-year-2027'
  | 'ambient-noise'
  | 'feiba-pomodoro'
  | 'radix-lab'
  | 'receipt-printer'
  | 'merge-tarokiki'
  | 'phoebe-sweeper'
  | 'phoebe-pinball'
  | 'answers-book';

export type AnnouncementTone = 'rose' | 'gold' | 'sky';
export type HolidayOverrideMode = 'auto' | 'on' | 'off';
export type LeaderboardServiceMode = 'open' | 'readonly' | 'hidden';

export interface SiteLockdownConfig {
  enabled: boolean;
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

export interface SiteNewYearShowConfig {
  triggerAtMs: number | null;
  runId: number;
  peakPresence: number | null;
  standbyReady: boolean;
}

export interface LeaderboardPlayerTag {
  name: string;
  tagZh: string;
  tagEn: string;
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
    playerTags: LeaderboardPlayerTag[];
  };
  newYearShow: SiteNewYearShowConfig;
  toolOrder: ManagedToolId[];
  tools: Record<ManagedToolId, SiteToolConfig>;
}

export const MANAGED_TOOL_IDS: readonly ManagedToolId[];
export const SITE_CONFIG_KEY: string;
export const NEW_YEAR_SHOW_MIN_LEAD_MS: number;
export const MAX_LEADERBOARD_PLAYER_TAGS: number;
export const DEFAULT_SITE_CONFIG: SiteConfig;

export function computeNextMinuteTriggerMs(nowMs?: number, minLeadMs?: number): number;
export function sanitizeSiteConfig(raw: unknown): SiteConfig;
