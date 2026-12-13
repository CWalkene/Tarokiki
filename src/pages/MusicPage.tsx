import React, { useMemo, useState } from 'react';
import { TrackCard } from '../components/TrackCard';
import { StarSparkle } from '../components/EditorialOrnaments';
import { useRadioActions, useRadioPlayback } from '../context/RadioContext';
import type { TrackCategoryKey } from '../types/music';

type FilterValue = 'all' | Exclude<TrackCategoryKey, 'pgr'>;

const FILTERS: { value: FilterValue; label: string }[] = [
  { value: 'all', label: '全部作品' },
  { value: 'fleet-snowfluff', label: '飞行雪绒' },
  { value: 'wuthering-waves', label: '《鸣潮》' },
];

export const MusicPage: React.FC = () => {
  const { tracks, isLoadingList, currentTrack, isPlaying } = useRadioPlayback();
  const { playTrackById } = useRadioActions();
  const [activeCategory, setActiveCategory] = useState<FilterValue>('all');

  const categoryCounts = useMemo(() => {
    const counts: Record<FilterValue, number> = {
      all: tracks.length,
      'fleet-snowfluff': 0,
      'wuthering-waves': 0,
    };
    for (const t of tracks) {
      if (t.categoryKey === 'pgr') continue;
      counts[t.categoryKey] += 1;
    }
    return counts;
  }, [tracks]);

  const filteredTracks = useMemo(() => {
    if (activeCategory === 'all') return tracks;
    return tracks.filter((t) => t.categoryKey === activeCategory);
  }, [activeCategory, tracks]);

  return (
    <div className="mt-10 md:mt-16">
      {/* 刊物式页眉 */}
      <header className="fade-up max-w-3xl">
        <p className="eyebrow inline-flex items-center gap-2">
          <StarSparkle size={12} className="text-[var(--color-rose)]" />
          <span>Discography · 作品</span>
        </p>
        <h1 className="font-display page-title mt-3 text-4xl font-medium text-[var(--color-ink)] md:text-6xl">
          声乐档案
        </h1>

        {/* 柔和分类胶囊 */}
        <div className="mt-8 flex flex-wrap gap-2.5" role="tablist" aria-label="声乐档案分类">
          {FILTERS.map((f) => {
            const count = categoryCounts[f.value];
            const selected = activeCategory === f.value;
            return (
              <button
                key={f.value}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveCategory(f.value)}
                className={`rounded-full px-5 py-2 text-xs font-semibold transition-all sm:text-sm ${
                  selected
                    ? 'bg-gradient-to-r from-[var(--color-rose)] to-[var(--color-violet)] text-white shadow-sm'
                    : 'bg-white/75 text-[var(--color-ink-soft)] hover:bg-white hover:text-[var(--color-ink)]'
                }`}
              >
                {f.label}
                <span className={`ml-1.5 text-[11px] ${selected ? 'text-white/85' : 'text-[var(--color-ink-mute)]'}`}>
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
        <div className="glass-card rounded-[2rem] p-14 text-center text-sm text-[var(--color-ink-soft)]">
          正在载入声乐档案…
        </div>
      ) : filteredTracks.length === 0 ? (
        <div className="glass-card rounded-[2rem] px-8 py-14 text-center md:py-16">
          <StarSparkle size={18} className="mx-auto text-[var(--color-rose)]" />
          <p className="font-display mt-3 text-xl font-medium text-[var(--color-ink)] md:text-2xl">
            {FILTERS.find((f) => f.value === activeCategory)?.label} · 待收录
          </p>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[var(--color-ink-soft)]">
            该分类下的站内曲目仍在整理收录中，后续补充音频后将第一时间在此呈现。
          </p>
          <button
            type="button"
            onClick={() => setActiveCategory('all')}
            className="mt-6 inline-flex items-center rounded-full bg-white/80 px-5 py-2 text-xs font-semibold text-[var(--color-ink)] transition-all hover:bg-white hover:shadow-sm sm:text-sm"
          >
            浏览全部 {tracks.length} 首作品
          </button>
        </div>
      ) : (
        <section className="space-y-6">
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
