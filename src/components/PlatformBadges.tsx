import React from 'react';
import { ArrowUpRight } from 'lucide-react';
import type { PlatformLinks } from '../types/music';

interface PlatformBadgesProps {
  links: PlatformLinks;
}

const BADGE_ORDER: { key: keyof PlatformLinks; label: string }[] = [
  { key: 'bilibili', label: 'Bilibili' },
  { key: 'qqmusic', label: 'QQ 音乐' },
  { key: 'netease', label: '网易云音乐' },
  { key: 'youtube', label: 'YouTube' },
  { key: 'spotify', label: 'Spotify' },
  { key: 'appleMusic', label: 'Apple Music' },
];

export const PlatformBadges: React.FC<PlatformBadgesProps> = ({ links }) => {
  const available = BADGE_ORDER.filter((item) => Boolean(links[item.key]));
  if (available.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-2.5">
      {available.map((item) => {
        const href = links[item.key];
        if (!href) return null;
        return (
          <a
            key={item.key}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-full bg-white/80 px-4 py-1.5 text-xs font-semibold text-[var(--color-ink)] transition-all hover:bg-white hover:shadow-md"
          >
            <span>{item.label}</span>
            <ArrowUpRight className="h-3 w-3 text-[var(--color-rose-deep)]" />
          </a>
        );
      })}
    </div>
  );
};
