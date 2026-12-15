import React, { useState } from 'react';
import { useLocale, type Locale } from '../context/LocaleContext';

interface LanguageToggleProps {
  compact?: boolean;
  className?: string;
}

export const LanguageToggle: React.FC<LanguageToggleProps> = ({
  compact = false,
  className = '',
}) => {
  const { locale, setLocale, t } = useLocale();
  const [animTick, setAnimTick] = useState(0);
  const isEn = locale === 'en';

  const handleSelect = (next: Locale) => {
    if (next === locale) return;
    setAnimTick((prev) => prev + 1);
    setLocale(next);
  };

  return (
    <div
      role="group"
      data-locale={locale}
      aria-label={t.common.langSwitchAriaLabel}
      className={`lang-toggle relative isolate inline-grid shrink-0 grid-cols-2 items-center rounded-full p-[3px] select-none ${
        compact ? 'h-7 w-[72px]' : 'h-8 w-[84px]'
      } ${className}`}
      onClick={(e) => e.stopPropagation()}
    >
      <span
        aria-hidden="true"
        className="lang-toggle-thumb pointer-events-none absolute top-[3px] bottom-[3px] left-[3px] w-[calc(50%-3px)] rounded-full"
      >
        <span
          key={animTick}
          className={`lang-toggle-thumb-inner block h-full w-full rounded-full ${
            animTick > 0 ? 'lang-toggle-thumb-inner--jelly' : ''
          }`}
        />
      </span>
      <button
        type="button"
        aria-pressed={!isEn}
        aria-label={t.common.switchToZh}
        onClick={() => handleSelect('zh')}
        className={`lang-toggle-btn relative z-10 flex h-full w-full cursor-pointer items-center justify-center rounded-full font-body font-medium ${
          compact ? 'text-[11px]' : 'text-[12px]'
        } ${!isEn ? 'lang-toggle-btn--active' : ''}`}
      >
        中
      </button>
      <button
        type="button"
        aria-pressed={isEn}
        aria-label={t.common.switchToEn}
        onClick={() => handleSelect('en')}
        className={`lang-toggle-btn relative z-10 flex h-full w-full cursor-pointer items-center justify-center rounded-full font-body font-semibold tracking-[0.04em] ${
          compact ? 'text-[10.5px]' : 'text-[11.5px]'
        } ${isEn ? 'lang-toggle-btn--active' : ''}`}
      >
        EN
      </button>
    </div>
  );
};
