import React, { useMemo, useState } from 'react';
import { TrackCard } from '../features/music/TrackCard';
import { StarSparkle } from '../components/ui/EditorialOrnaments';
import { useLocale } from '../context/LocaleContext';
import { useRadioActions, useRadioPlayback } from '../context/RadioContext';
import { localizeTrack } from '../i18n/trackTranslations';
import { accentButtonColors, buttonHoverMotion } from '../styles/buttonStyles';
import type { TrackCategoryKey } from '../types/music';

type FilterValue = 'all' | Exclude<TrackCategoryKey, 'pgr'>;

export const MusicPage: React.FC = () => {
  const { locale, t } = useLocale();
  const { tracks, isLoadingList, currentTrack, isPlaying } = useRadioPlayback();
  const { playTrackById } = useRadioActions();
  const [activeCategory, setActiveCategory] = useState<FilterValue>('all');

  const filters = useMemo<{ value: FilterValue; label: string }[]>(
    () => [
      { value: 'all', label: t.music.filters.all },
      { value: 'fleet-snowfluff', label: t.music.filters.fleetSnowfluff },
      { value: 'wuthering-waves', label: t.music.filters.wutheringWaves },
    ],
    [t],
  );

  const categoryCounts = useMemo(() => {
    const counts: Record<FilterValue, number> = {
      all: tracks.length,
      'fleet-snowfluff': 0,
      'wuthering-waves': 0,
    };
    for (const item of tracks) {
      if (item.categoryKey === 'pgr') continue;
      counts[item.categoryKey] += 1;
    }
    return counts;
  }, [tracks]);

  const filteredTracks = useMemo(() => {
    const list =
      activeCategory === 'all' ? tracks : tracks.filter((item) => item.categoryKey === activeCategory);
    return list.map((item) => localizeTrack(item, locale));
  }, [activeCategory, locale, tracks]);

  return (
    <div className="mt-10 md:mt-16">
      {/* 刊物式页眉 */}
      <header className="page-rise max-w-3xl">
        <p className="eyebrow inline-flex items-center gap-2">
          <StarSparkle size={12} className="text-[var(--color-rose)]" />
          <span>{t.music.eyebrow}</span>
        </p>
        <h1 className="font-display page-title mt-3 text-4xl font-medium text-[var(--color-ink)] md:text-6xl">
          {t.music.title}
        </h1>

        {/* 柔和分类胶囊 */}
        <div
          className="mt-8 flex flex-wrap gap-2.5"
          role="group"
          aria-label={t.music.filterGroupAria}
        >
          {filters.map((f) => {
            const count = categoryCounts[f.value];
            const selected = activeCategory === f.value;
            return (
              <button
                key={f.value}
                type="button"
                aria-pressed={selected}
                onClick={() => setActiveCategory(f.value)}
                className={`rounded-full px-5 py-2 text-xs font-semibold sm:text-sm ${buttonHoverMotion} ${
                  selected
                    ? accentButtonColors
                    : 'bg-white/75 text-[var(--color-ink-soft)] hover:bg-white hover:text-[var(--color-ink)]'
                }`}
              >
                {f.label}
                <span
                  className={`ml-1.5 text-[11px] ${
                    selected ? 'text-white/85' : 'text-[var(--color-ink-mute)]'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </header>

      <div className="hairline my-10" />

      {/* 编号式作品档案列表 */}
      {isLoadingList ? (
        <div className="glass-card page-rise rounded-[2rem] p-14 text-center text-sm text-[var(--color-ink-soft)] [--page-rise-delay:140ms]">
          {t.music.loading}
        </div>
      ) : filteredTracks.length === 0 ? (
        <div className="glass-card page-rise rounded-[2rem] px-8 py-14 text-center [--page-rise-delay:140ms] md:py-16">
          <StarSparkle size={18} className="mx-auto text-[var(--color-rose)]" />
          <p className="font-display mt-3 text-xl font-medium text-[var(--color-ink)] md:text-2xl">
            {t.music.emptyTitle(filters.find((f) => f.value === activeCategory)?.label ?? '')}
          </p>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[var(--color-ink-soft)]">
            {t.music.emptyDesc}
          </p>
          <button
            type="button"
            onClick={() => setActiveCategory('all')}
            className={`mt-6 inline-flex items-center rounded-full bg-white/80 px-5 py-2 text-xs font-semibold text-[var(--color-ink)] hover:bg-white sm:text-sm ${buttonHoverMotion}`}
          >
            {t.music.browseAll(tracks.length)}
          </button>
        </div>
      ) : (
        <section className="page-rise-list space-y-6">
          {filteredTracks.map((track) => {
            const isCurrent = currentTrack?.id === track.id;
            return (
              <TrackCard
                key={track.id}
                track={track}
                isCurrent={isCurrent}
                isPlaying={isCurrent && isPlaying}
                onTogglePlay={playTrackById}
              />
            );
          })}
        </section>
      )}
    </div>
  );
};
