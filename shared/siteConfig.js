export const MANAGED_TOOL_IDS = [
  'new-year-2027',
  'ambient-noise',
  'feiba-pomodoro',
  'radix-lab',
  'receipt-printer',
  'merge-tarokiki',
];

export const SITE_CONFIG_KEY = 'global';

export function createDefaultSiteConfig() {
  const tools = {};
  for (const id of MANAGED_TOOL_IDS) {
    tools[id] = {
      visible: true,
      maintenance: false,
      maintenanceNoteZh: '',
      maintenanceNoteEn: '',
    };
  }
  return {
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
    },
    tools,
  };
}

export const DEFAULT_SITE_CONFIG = createDefaultSiteConfig();

function cleanText(raw, maxLen) {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim().slice(0, maxLen);
}

function cleanSafeLink(raw) {
  const value = cleanText(raw, 240);
  if (!value) return '';
  if (value.startsWith('/') && !value.startsWith('//')) return value;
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

  const rawTools = raw.tools && typeof raw.tools === 'object' ? raw.tools : {};
  const tools = {};
  for (const id of MANAGED_TOOL_IDS) {
    const entry = rawTools[id] && typeof rawTools[id] === 'object' ? rawTools[id] : {};
    tools[id] = {
      visible: typeof entry.visible === 'boolean' ? entry.visible : true,
      maintenance: typeof entry.maintenance === 'boolean' ? entry.maintenance : false,
      maintenanceNoteZh: cleanText(entry.maintenanceNoteZh, 80),
      maintenanceNoteEn: cleanText(entry.maintenanceNoteEn, 120),
    };
  }

  return {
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
    },
    tools,
  };
}
