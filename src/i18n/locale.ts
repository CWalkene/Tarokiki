export type Locale = 'zh' | 'en';

const STORAGE_KEY = 'tarokiki-locale';

type LocaleListener = () => void;

const listeners = new Set<LocaleListener>();

function normalizeLocale(value: string | null | undefined): Locale | null {
  if (!value) return null;
  const lower = value.trim().toLowerCase();
  if (lower === 'zh' || lower.startsWith('zh-')) return 'zh';
  if (lower === 'en' || lower.startsWith('en-')) return 'en';
  return null;
}

function detectInitialLocale(): Locale {
  if (typeof window === 'undefined') return 'zh';

  try {
    const params = new URLSearchParams(window.location.search);
    const queryLocale = normalizeLocale(params.get('lang'));
    if (queryLocale) return queryLocale;
  } catch {
    // 忽略异常查询参数
  }

  try {
    const saved = normalizeLocale(window.localStorage.getItem(STORAGE_KEY));
    if (saved) return saved;
  } catch {
    // 忽略受限环境下的存储访问异常
  }

  try {
    const candidates =
      navigator.languages && navigator.languages.length > 0
        ? navigator.languages
        : [navigator.language];
    for (const lang of candidates) {
      const normalized = normalizeLocale(lang);
      if (normalized) return normalized;
    }
  } catch {
    // 忽略 navigator 访问异常
  }

  return 'en';
}

let currentLocale: Locale = detectInitialLocale();

function syncDocumentLang(locale: Locale): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = locale === 'zh' ? 'zh-CN' : 'en';
}

syncDocumentLang(currentLocale);

export function getLocale(): Locale {
  return currentLocale;
}

export function setLocale(next: Locale): void {
  if (next === currentLocale) return;
  currentLocale = next;
  syncDocumentLang(next);
  try {
    window.localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // 忽略隐私模式或配额导致的写入失败
  }
  listeners.forEach((listener) => listener());
}

export function toggleLocale(): void {
  setLocale(currentLocale === 'zh' ? 'en' : 'zh');
}

export function subscribeLocale(listener: LocaleListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
