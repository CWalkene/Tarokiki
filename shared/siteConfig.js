import { normalizePlayerKey, sanitizePlayerName } from './playerNameGuard.js';

export const MANAGED_TOOL_IDS = [
  'new-year-2027',
  'merge-tarokiki',
  'phoebe-sweeper',
  'phoebe-pinball',
  'receipt-printer',
  'feiba-pomodoro',
  'ambient-noise',
  'radix-lab',
  'answers-book',
];

export const SITE_CONFIG_KEY = 'global';
export const NEW_YEAR_SHOW_MIN_LEAD_MS = 30_000;
export const MAX_LEADERBOARD_PLAYER_TAGS = 30;

const MIN_TRIGGER_EPOCH_MS = 1_700_000_000_000;
const MAX_TRIGGER_EPOCH_MS = 4_102_444_800_000;

export function computeNextMinuteTriggerMs(nowMs = Date.now(), minLeadMs = NEW_YEAR_SHOW_MIN_LEAD_MS) {
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  const nextMinuteMs = (Math.floor(safeNow / 60_000) + 1) * 60_000;
  return nextMinuteMs - safeNow < minLeadMs ? nextMinuteMs + 60_000 : nextMinuteMs;
}

function normalizeToolOrder(rawOrder) {
  const validIds = new Set(MANAGED_TOOL_IDS);
  const result = [];
  const seen = new Set();
  if (Array.isArray(rawOrder)) {
    for (const item of rawOrder) {
      if (typeof item === 'string' && validIds.has(item) && !seen.has(item)) {
        seen.add(item);
        result.push(item);
      }
    }
  }
  for (const id of MANAGED_TOOL_IDS) {
    if (!seen.has(id)) {
      result.push(id);
    }
  }
  return result;
}

function createDefaultSiteConfig() {
  const tools = {};
  for (const id of MANAGED_TOOL_IDS) {
    tools[id] = {
      visible: true,
      pinned: id === 'new-year-2027',
      maintenance: false,
    };
  }
  return {
    lockdown: {
      enabled: false,
    },
    announcement: {
      enabled: false,
      zh: '',
      en: '',
      tone: 'rose',
      link: '',
      linkLabelZh: '',
      linkLabelEn: '',
    },
    holidays: {
      christmas: 'auto',
    },
    leaderboard: {
      mode: 'open',
      noticeZh: '',
      noticeEn: '',
      playerTags: [],
    },
    newYearShow: {
      triggerAtMs: null,
      runId: 0,
      peakPresence: null,
      standbyReady: false,
    },
    toolOrder: [...MANAGED_TOOL_IDS],
    tools,
  };
}

export const DEFAULT_SITE_CONFIG = createDefaultSiteConfig();

function cleanText(raw, maxLen) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim();
  return Array.from(cleaned).slice(0, maxLen).join('');
}

function sanitizeLeaderboardPlayerTags(rawList) {
  if (!Array.isArray(rawList)) return [];
  const result = [];
  const seen = new Set();
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const name = sanitizePlayerName(item.name);
    if (!name) continue;
    const key = normalizePlayerKey(name);
    if (!key || seen.has(key)) continue;
    const tagZh = cleanText(item.tagZh, 12);
    const tagEn = cleanText(item.tagEn, 16);
    if (!tagZh && !tagEn) continue;
    seen.add(key);
    result.push({ name, tagZh, tagEn });
    if (result.length >= MAX_LEADERBOARD_PLAYER_TAGS) break;
  }
  return result;
}

function cleanSafeLink(raw) {
  const value = cleanText(raw, 240);
  if (!value) return '';
  if (value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/\\')) {
    try {
      const resolved = new URL(value, 'https://tarokiki.cn');
      if (resolved.origin === 'https://tarokiki.cn') {
        return value;
      }
    } catch {
      return '';
    }
    return '';
  }
  try {
    const parsed = new URL(value);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

export function sanitizeSiteConfig(raw) {
  const fallback = createDefaultSiteConfig();
  if (!raw || typeof raw !== 'object') return fallback;

  const rawLockdown = raw.lockdown && typeof raw.lockdown === 'object' ? raw.lockdown : {};
  const rawAnn = raw.announcement && typeof raw.announcement === 'object' ? raw.announcement : {};
  const tone =
    rawAnn.tone === 'gold' || rawAnn.tone === 'sky' || rawAnn.tone === 'rose'
      ? rawAnn.tone
      : 'rose';

  const rawHolidays = raw.holidays && typeof raw.holidays === 'object' ? raw.holidays : {};
  const christmas =
    rawHolidays.christmas === 'on' ||
    rawHolidays.christmas === 'off' ||
    rawHolidays.christmas === 'auto'
      ? rawHolidays.christmas
      : 'auto';

  const rawLb = raw.leaderboard && typeof raw.leaderboard === 'object' ? raw.leaderboard : {};
  const lbMode =
    rawLb.mode === 'readonly' || rawLb.mode === 'hidden' || rawLb.mode === 'open'
      ? rawLb.mode
      : 'open';

  const rawShow = raw.newYearShow && typeof raw.newYearShow === 'object' ? raw.newYearShow : {};
  const rawTrigger =
    typeof rawShow.triggerAtMs === 'number' && Number.isFinite(rawShow.triggerAtMs)
      ? Math.round(rawShow.triggerAtMs)
      : null;
  const triggerAtMs =
    rawTrigger !== null && rawTrigger >= MIN_TRIGGER_EPOCH_MS && rawTrigger <= MAX_TRIGGER_EPOCH_MS
      ? rawTrigger
      : null;
  const runId =
    typeof rawShow.runId === 'number' && Number.isSafeInteger(rawShow.runId) && rawShow.runId >= 0
      ? rawShow.runId
      : 0;
  const rawPeak =
    typeof rawShow.peakPresence === 'number' && Number.isSafeInteger(rawShow.peakPresence)
      ? rawShow.peakPresence
      : null;
  const peakPresence =
    rawPeak !== null && rawPeak >= 2 && rawPeak <= 999_999 ? rawPeak : null;
  const standbyReady = triggerAtMs === null && Boolean(rawShow.standbyReady);

  const rawTools = raw.tools && typeof raw.tools === 'object' ? raw.tools : {};
  const hasExplicitPinned = MANAGED_TOOL_IDS.some((id) => {
    const entry = rawTools[id];
    return entry && typeof entry === 'object' && typeof entry.pinned === 'boolean';
  });
  const toolOrder = normalizeToolOrder(raw.toolOrder);
  const tools = {};
  for (const id of MANAGED_TOOL_IDS) {
    const entry = rawTools[id] && typeof rawTools[id] === 'object' ? rawTools[id] : {};
    tools[id] = {
      visible: typeof entry.visible === 'boolean' ? entry.visible : true,
      pinned: hasExplicitPinned ? Boolean(entry.pinned) : id === 'new-year-2027',
      maintenance: typeof entry.maintenance === 'boolean' ? entry.maintenance : false,
    };
  }

  // 唯一置顶约束：若出现多个置顶项，按排序保留最前者并固定在第一位
  const pinnedId = toolOrder.find((id) => tools[id].pinned) ?? null;
  if (pinnedId) {
    for (const id of MANAGED_TOOL_IDS) {
      tools[id].pinned = id === pinnedId;
    }
    const pinnedIdx = toolOrder.indexOf(pinnedId);
    if (pinnedIdx > 0) {
      toolOrder.splice(pinnedIdx, 1);
      toolOrder.unshift(pinnedId);
    }
  }

  return {
    lockdown: {
      enabled: Boolean(rawLockdown.enabled),
    },
    announcement: {
      enabled: Boolean(rawAnn.enabled),
      zh: cleanText(rawAnn.zh, 160),
      en: cleanText(rawAnn.en, 240),
      tone,
      link: cleanSafeLink(rawAnn.link),
      linkLabelZh: cleanText(rawAnn.linkLabelZh, 24),
      linkLabelEn: cleanText(rawAnn.linkLabelEn, 32),
    },
    holidays: {
      christmas,
    },
    leaderboard: {
      mode: lbMode,
      noticeZh: cleanText(rawLb.noticeZh, 120),
      noticeEn: cleanText(rawLb.noticeEn, 180),
      playerTags: sanitizeLeaderboardPlayerTags(rawLb.playerTags),
    },
    newYearShow: {
      triggerAtMs,
      runId,
      peakPresence,
      standbyReady,
    },
    toolOrder,
    tools,
  };
}
