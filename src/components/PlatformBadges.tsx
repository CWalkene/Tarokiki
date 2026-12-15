import React from 'react';
import { ArrowUpRight } from 'lucide-react';
import { useLocale } from '../context/LocaleContext';
import type { PlatformLinks } from '../types/music';

interface PlatformBadgesProps {
  links: PlatformLinks;
}

const BADGE_KEYS: (keyof PlatformLinks)[] = [
  'bilibili',
  'qqmusic',
  'netease',
  'youtube',
  'spotify',
  'appleMusic',
];

export const PlatformBadges: React.FC<PlatformBadgesProps> = ({ links }) => {
  const { t } = useLocale();
  const available = BADGE_KEYS.filter((key) => Boolean(links[key]));
  if (available.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-2.5">
      {available.map((key) => {
        const href = links[key];
        if (!href) return null;
        return (
          <a
            key={key}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-full bg-white/80 px-4 py-1.5 text-xs font-semibold text-[var(--color-ink)] transition-all hover:bg-white hover:shadow-md"
          >
            <span>{t.platforms[key]}</span>
            <ArrowUpRight className="h-3 w-3 text-[var(--color-rose-deep)]" />
          </a>
        );
      })}
    </div>
  );
};
