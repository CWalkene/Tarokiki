import React, { useState } from 'react';
import { useLocale } from '../../context/LocaleContext';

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

  const handleToggle = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    setAnimTick((prev) => prev + 1);
    setLocale(isEn ? 'zh' : 'en');
  };

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isEn}
      data-locale={locale}
      aria-label={isEn ? t.common.switchToZh : t.common.switchToEn}
      title={isEn ? t.common.switchToZh : t.common.switchToEn}
      onClick={handleToggle}
      className={`lang-toggle relative isolate inline-grid shrink-0 cursor-pointer grid-cols-2 items-center rounded-full p-[3px] select-none ${
        compact ? 'h-7 w-[72px]' : 'h-8 w-[84px]'
      } ${className}`}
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
      <span
        aria-hidden="true"
        className={`lang-toggle-btn pointer-events-none relative z-10 flex h-full w-full items-center justify-center rounded-full font-body font-medium ${
          compact ? 'text-[11px]' : 'text-[12px]'
        } ${!isEn ? 'lang-toggle-btn--active' : ''}`}
      >
        中
      </span>
      <span
        aria-hidden="true"
        className={`lang-toggle-btn pointer-events-none relative z-10 flex h-full w-full items-center justify-center rounded-full font-body font-semibold tracking-[0.04em] ${
          compact ? 'text-[10.5px]' : 'text-[11.5px]'
        } ${isEn ? 'lang-toggle-btn--active' : ''}`}
      >
        EN
      </span>
    </button>
  );
};
