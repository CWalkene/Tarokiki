import { useSyncExternalStore } from 'react';

/**
 * 节日特征注册表：统一按访客本地时区判定，新增节日只需扩展 HolidayId 与 HOLIDAYS。
 */
type HolidayId = 'christmas';

interface HolidayDefinition {
  id: HolidayId;
  isActive: (date: Date) => boolean;
}

/** month 为 1-12，判定本地日期是否命中给定的若干月日。 */
const onMonthDays =
  (month: number, days: readonly number[]) =>
  (date: Date): boolean =>
    date.getMonth() + 1 === month && days.includes(date.getDate());

const HOLIDAYS: readonly HolidayDefinition[] = [
  // 平安夜 + 圣诞节
  { id: 'christmas', isActive: onMonthDays(12, [24, 25]) },
];

// 开发环境可用 ?holiday=christmas 强制开启，便于非节日期间调试
const forcedHoliday: string | null =
  import.meta.env.DEV && typeof window !== 'undefined'
    ? new URLSearchParams(window.location.search).get('holiday')
    : null;

export type HolidayOverrideMode = 'auto' | 'on' | 'off';

const holidayOverrides = new Map<HolidayId, HolidayOverrideMode>();

function computeActiveKey(): string {
  const now = new Date();
  return HOLIDAYS.filter((h) => {
    const override = holidayOverrides.get(h.id);
    if (override === 'on') return true;
    if (override === 'off') return false;
    return h.id === forcedHoliday || h.isActive(now);
  })
    .map((h) => h.id)
    .join(',');
}

export function setHolidayOverride(id: HolidayId, mode: HolidayOverrideMode): void {
  if (mode === 'auto') {
    holidayOverrides.delete(id);
  } else {
    holidayOverrides.set(id, mode);
  }
  refresh();
}

let activeKey = computeActiveKey();
const listeners = new Set<() => void>();
let midnightTimer: number | null = null;

function refresh() {
  const next = computeActiveKey();
  if (next === activeKey) return;
  activeKey = next;
  listeners.forEach((listener) => listener());
}

function scheduleNextMidnight() {
  const now = new Date();
  const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  // 多等 1 秒，避免计时器略早触发时仍落在前一天
  midnightTimer = window.setTimeout(
    () => {
      refresh();
      scheduleNextMidnight();
    },
    nextMidnight.getTime() - now.getTime() + 1000,
  );
}

// 休眠唤醒或切换系统时区后计时器可能失准，回到页面时重新判定
function handleVisibilityChange() {
  if (document.visibilityState === 'visible') refresh();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    refresh();
    scheduleNextMidnight();
    document.addEventListener('visibilitychange', handleVisibilityChange);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      if (midnightTimer !== null) window.clearTimeout(midnightTimer);
      midnightTimer = null;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    }
  };
}

export function subscribeHoliday(listener: () => void): () => void {
  return subscribe(listener);
}

export function isHolidayActive(id: HolidayId): boolean {
  return activeKey.split(',').includes(id);
}

/** 订阅指定节日是否处于激活状态，跨过本地零点时自动更新。 */
export function useHoliday(id: HolidayId): boolean {
  return useSyncExternalStore(
    subscribe,
    () => isHolidayActive(id),
    () => false,
  );
}
