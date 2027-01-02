import React from 'react';
import { ArrowUpRight } from 'lucide-react';
import { useLocale } from '../../context/LocaleContext';
import { buttonHoverMotion } from '../../styles/buttonStyles';
import type { PlatformLinks, Track } from '../../types/music';

interface PlatformBadgesProps {
  track: Pick<Track, 'id' | 'links'>;
}

const BADGE_KEYS: (keyof PlatformLinks)[] = [
  'bilibili',
  'qqmusic',
  'netease',
  'youtube',
  'spotify',
  'appleMusic',
];

export const PlatformBadges: React.FC<PlatformBadgesProps> = ({ track: { id, links } }) => {
  const { t } = useLocale();
  const available = BADGE_KEYS.filter((key) => Boolean(links[key]));
  if (available.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-2.5">
      {available.map((key) => {
        const href = links[key];
        if (!href) return null;
        const isLive = id === 'voyaging-stars-farewell' && key === 'bilibili';
        return (
          <a
            key={key}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className={`group/platform inline-flex cursor-pointer items-center gap-1 rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-[var(--color-ink)] shadow-sm shadow-[var(--color-ink)]/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-rose-deep)] ${buttonHoverMotion}`}
          >
            <span>{isLive ? 'Bilibili (Live)' : t.platforms[key]}</span>
            <ArrowUpRight
              className="h-3 w-3 shrink-0 text-[var(--color-rose-deep)] motion-safe:transition-transform motion-safe:duration-200 motion-safe:group-hover/platform:translate-x-0.5 motion-safe:group-hover/platform:-translate-y-0.5"
            />
          </a>
        );
      })}
    </div>
  );
};
