import React, { useSyncExternalStore } from 'react';
import {
  getLocale,
  setLocale,
  subscribeLocale,
  toggleLocale,
  type Locale,
} from '../i18n/locale';
import { TRANSLATIONS, type TranslationDictionary } from '../i18n/translations';

export type { Locale };

export interface LocaleHookValue {
  locale: Locale;
  isEn: boolean;
  isZh: boolean;
  setLocale: (next: Locale) => void;
  toggleLocale: () => void;
  t: TranslationDictionary;
}

export function useLocale(): LocaleHookValue {
  const locale = useSyncExternalStore(subscribeLocale, getLocale, () => 'zh' as Locale);
  return {
    locale,
    isEn: locale === 'en',
    isZh: locale === 'zh',
    setLocale,
    toggleLocale,
    t: TRANSLATIONS[locale],
  };
}

// 兼容需要 Provider 包裹语义的场景，同时底层直接基于轻量外部 store 零额外 Context 嵌套
export const LocaleProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <>{children}</>
);
