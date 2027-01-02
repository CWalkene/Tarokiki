import React from 'react';
import { Pause, Play } from 'lucide-react';
import { useLocale } from '../../context/LocaleContext';
import { buttonHoverMotion } from '../../styles/buttonStyles';
import type { Track } from '../../types/music';
import { formatTime, resolveAsset } from '../../lib/assets';
import { StarSparkle } from '../../components/ui/EditorialOrnaments';
import { PlatformBadges } from '../../components/ui/PlatformBadges';

interface TrackCardProps {
  track: Track;
  isCurrent: boolean;
  isPlaying: boolean;
  onTogglePlay: (trackId: string) => void;
}

export const TrackCard: React.FC<TrackCardProps> = React.memo(
  ({ track, isCurrent, isPlaying, onTogglePlay }) => {
    const { t } = useLocale();
    const isActivePlaying = isCurrent && isPlaying;

  return (
    <article
      className={`glass-card cv-card group relative overflow-hidden rounded-[2rem] p-6 transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_24px_50px_-20px_rgba(184,154,196,0.38)] md:rounded-[2.25rem] md:p-9 ${
        isCurrent ? 'ring-2 ring-[var(--color-rose)]/60' : ''
      }`}
    >
      <div className="grid gap-6 md:grid-cols-12 md:items-start md:gap-8">
        {/* 刊物编号 + 发行日期 + 轻量封面 */}
        <div className="flex items-center justify-between gap-4 md:col-span-3 md:flex-col md:items-start">
          <div>
            <div className="flex items-baseline gap-3">
              <span className="font-display text-4xl font-medium tabular-nums text-[var(--color-rose)] md:text-5xl">
                {track.orderLabel}
              </span>
              <span className="text-xs font-medium tracking-wider text-[var(--color-ink-mute)] tabular-nums">
                {track.releaseDate}
              </span>
            </div>
            <p className="mt-1.5 text-[11px] font-medium tracking-wider text-[var(--color-ink-soft)]">
              {track.category}
            </p>
          </div>

          <button
            type="button"
            onClick={() => onTogglePlay(track.id)}
            aria-label={
              isActivePlaying
                ? t.music.pauseTrackAria(track.title)
                : t.music.playBgmAria(track.title)
            }
            className="relative h-24 w-24 shrink-0 overflow-hidden rounded-2xl border-2 border-white shadow-md transition-transform duration-300 group-hover:scale-[1.04] md:mt-3 md:h-32 md:w-32"
          >
            <img
              src={resolveAsset(track.cover)}
              alt={track.title}
              width={128}
              height={128}
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover"
            />
            <span
              className={`absolute inset-0 flex items-center justify-center transition-colors ${
                isCurrent
                  ? 'bg-[#3d2a4d]/25'
                  : 'bg-[#3d2a4d]/0 md:group-hover:bg-[#3d2a4d]/22'
              }`}
            >
              <span
                className={`flex h-10 w-10 items-center justify-center rounded-full bg-white/92 text-[var(--color-ink)] shadow transition-opacity ${
                  isCurrent ? 'opacity-100' : 'opacity-0 md:group-hover:opacity-100'
                }`}
              >
                {isActivePlaying ? (
                  <Pause className="h-4 w-4 fill-current" />
                ) : (
                  <Play className="ml-0.5 h-4 w-4 fill-current" />
                )}
              </span>
            </span>
            {!isCurrent && (
              <span
                aria-hidden="true"
                className="absolute right-1.5 bottom-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-white/90 text-[var(--color-ink)] shadow-sm md:hidden"
              >
                <Play className="ml-0.5 h-3 w-3 fill-current" />
              </span>
            )}
          </button>
        </div>

        {/* 右侧档案主内容 */}
        <div className="md:col-span-9">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl font-medium text-[var(--color-ink)] md:text-3xl">
                {track.title}
              </h2>
              {track.subtitle && (
                <p className="font-display mt-1 text-base text-[var(--color-ink-soft)] italic md:text-lg">
                  {track.subtitle}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => onTogglePlay(track.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold sm:py-1.5 ${buttonHoverMotion} ${
                isActivePlaying
                  ? 'bg-gradient-to-r from-[var(--color-rose)] to-[var(--color-violet)] text-white shadow-sm'
                  : 'bg-[var(--color-blush)] text-[var(--color-ink)] hover:bg-[var(--color-rose-soft)]/70'
              }`}
            >
              {isActivePlaying ? (
                <>
                  <Pause className="h-3 w-3 fill-current" />
                  {t.music.nowPlaying}
                </>
              ) : (
                <>
                  <Play className="h-3 w-3 fill-current" />
                  {t.music.playInSite(formatTime(track.duration))}
                </>
              )}
            </button>
          </div>

          {track.credits && track.credits.length > 0 ? (
            <p className="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm leading-relaxed text-[var(--color-ink-soft)] md:text-[15px]">
              {track.credits.map((item) => (
                <span key={`${item.role}-${item.name}`}>
                  <span className="text-[var(--color-ink-mute)]">
                    {item.role}
                    {t.music.creditColon}
                  </span>
                  <span>{item.name}</span>
                </span>
              ))}
            </p>
          ) : (
            <p className="mt-3 text-sm leading-relaxed text-[var(--color-ink-soft)] md:text-[15px]">
              <span className="text-[var(--color-ink-mute)]">
                {t.music.vocalsFallbackRole}
                {t.music.creditColon}
              </span>
              <span>{track.artist}</span>
            </p>
          )}

          {track.album && (
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--color-blush)] px-3.5 py-1 text-xs font-semibold text-[var(--color-ink)]">
                <StarSparkle size={10} className="text-[var(--color-rose)]" />
                {track.album}
              </span>
            </div>
          )}

          <div className="mt-5 border-t border-[var(--color-line)] pt-4">
            <PlatformBadges track={track} />
          </div>
        </div>
      </div>
    </article>
  );
  },
);
