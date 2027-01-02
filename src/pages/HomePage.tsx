import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Pause, Play } from 'lucide-react';
import {
  PaperPlaneIcon,
  PoeticMotto,
  StarfieldCanvas,
  StarSparkle,
  TarokikiWordmark,
} from '../components/ui/EditorialOrnaments';
import { PlatformBadges } from '../components/ui/PlatformBadges';
import { useLocale } from '../context/LocaleContext';
import { useRadioActions, useRadioPlayback } from '../context/RadioContext';
import { localizeTrack } from '../i18n/trackTranslations';
import { buttonHoverMotion } from '../styles/buttonStyles';
import { resolveAsset } from '../lib/assets';
import { preloadConcertBackdrop } from '../lib/concertBackdrop';
import { preloadRoute } from '../lib/routePreloader';

export type GatePhase = 'idle' | 'morphing' | 'entered';

interface HomePageProps {
  gatePhase?: GatePhase;
}

export const HomePage: React.FC<HomePageProps> = ({ gatePhase = 'entered' }) => {
  const { locale, t } = useLocale();
  const { tracks, currentTrack, isPlaying } = useRadioPlayback();
  const { playTrackById } = useRadioActions();
  const rawFeatured = tracks.find((t) => t.featured) ?? tracks[0];
  const featured = rawFeatured ? localizeTrack(rawFeatured, locale) : undefined;
  const isFeaturedPlaying = Boolean(featured && currentTrack?.id === featured.id && isPlaying);
  const hideSharedDuringMorph = gatePhase !== 'entered';
  const [animateCover] = useState(() => gatePhase === 'entered');

  return (
    <div>
      {/* Hero：星尘暖玻璃杂志封面 */}
      <section className={`glass-card-warm relative mt-6 overflow-hidden rounded-[2.5rem] md:rounded-[3rem] ${animateCover ? 'page-rise' : ''}`}>
        {gatePhase !== 'idle' && <StarfieldCanvas />}

        <div className="relative px-6 pt-12 pb-24 text-center sm:pt-20 md:px-16 md:pt-32 md:pb-36">
          <div
            data-shared-eyebrow="tarokiki"
            className={`inline-block ${hideSharedDuringMorph ? 'opacity-0' : 'opacity-100'}`}
          >
            <p className="eyebrow inline-flex items-center gap-2.5">
              <StarSparkle size={12} className="text-[var(--color-rose)]" />
              <span>· By CWalkene ·</span>
              <StarSparkle size={12} className="text-[var(--color-rose)]" />
            </p>
          </div>

          <div className="mt-16 flex flex-col items-center justify-center gap-5 sm:mt-10 sm:flex-row sm:gap-7 md:mt-8 md:gap-10">
            {/* 头像随 Tarokiki 落位柔和绽放显现 */}
            <div
              className={`relative shrink-0 transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                gatePhase === 'idle'
                  ? 'scale-75 opacity-0'
                  : 'delay-200 scale-100 opacity-100'
              }`}
            >
              <div
                data-tarokiki-avatar="true"
                data-pet-perch="avatar"
                className="rounded-full bg-gradient-to-tr from-[var(--color-rose)] via-[var(--color-violet-soft)] to-[var(--color-gold)] p-[3.5px] shadow-[0_14px_38px_-10px_rgba(232,164,189,0.6)]"
              >
                <div className="h-24 w-24 overflow-hidden rounded-full ring-2 ring-white sm:h-28 sm:w-28 md:h-36 md:w-36 lg:h-40 lg:w-40">
                  <img
                    src={resolveAsset('images/avatar.webp')}
                    alt="Tarokiki"
                    width={160}
                    height={160}
                    fetchPriority="high"
                    className="h-full w-full object-cover object-[50%_22%]"
                  />
                </div>
              </div>
              <StarSparkle
                size={16}
                className="twinkle absolute -top-1 -right-1 text-[var(--color-rose)]"
              />
            </div>

            <div
              data-shared-wordmark="tarokiki"
              className={hideSharedDuringMorph ? 'opacity-0' : 'opacity-100'}
            >
              <h1>
                <TarokikiWordmark className="text-[clamp(2.65rem,11.2vw,9.6rem)]" />
              </h1>
            </div>
          </div>

          <div className="mt-8 flex justify-center md:mt-10">
            <div
              data-shared-motto="tarokiki"
              className={hideSharedDuringMorph ? 'opacity-0' : 'opacity-100'}
            >
              <PoeticMotto />
            </div>
          </div>

          <div
            className={`mt-12 flex flex-wrap items-center justify-center gap-4 transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              gatePhase === 'idle'
                ? 'translate-y-4 opacity-0'
                : 'delay-300 translate-y-0 opacity-100'
            }`}
          >
            <Link
              to="/live"
              data-portal-to="/live"
              onMouseEnter={() => {
                preloadConcertBackdrop();
                void preloadRoute('/live');
              }}
              onFocus={() => {
                preloadConcertBackdrop();
                void preloadRoute('/live');
              }}
              className="hero-live-cta group inline-flex items-center gap-2 rounded-full px-7 py-3.5 text-sm font-semibold"
            >
              <span className="relative z-10 inline-flex items-center gap-2">
                <StarSparkle
                  size={13}
                  className="twinkle text-[#8fd0ff] drop-shadow-[0_0_6px_rgba(126,196,255,0.85)]"
                />
                <span>{t.home.liveCta}</span>
                <ArrowUpRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </span>
            </Link>

            <Link
              to="/about"
              className="inline-flex items-center gap-2 rounded-full bg-white/75 px-7 py-3.5 text-sm font-semibold text-[var(--color-ink)] transition-all hover:bg-white hover:shadow-[0_8px_20px_-10px_rgba(184,154,196,0.45)]"
            >
              {t.home.aboutCta}
            </Link>
          </div>
        </div>
      </section>

      {/* Featured Track：本期主打不对称杂志双栏 */}
      {featured && (
        <section className={`mt-20 grid items-center gap-10 md:mt-32 md:grid-cols-12 md:gap-12 ${hideSharedDuringMorph ? '' : 'page-rise [--page-rise-delay:140ms]'}`}>
          <div className="md:col-span-5">
            <p className="script mb-3 text-2xl text-[var(--color-rose)]">
              {t.home.featuredTrackLabel}
            </p>
            <h2 className="font-display text-4xl leading-tight font-medium text-[var(--color-ink)] md:text-6xl">
              {featured.title}
            </h2>
            {featured.subtitle && (
              <p className="font-display mt-2 text-xl text-[var(--color-ink-soft)] italic">
                {featured.subtitle}
              </p>
            )}
          </div>

          <div className="glass-card relative overflow-hidden rounded-[2.5rem] p-7 md:col-span-7 md:p-10">
            <StarSparkle
              size={34}
              className="drift absolute top-6 right-6 text-[var(--color-rose-soft)]"
            />

            <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
              <button
                type="button"
                onClick={() => playTrackById(featured.id)}
                aria-label={
                  isFeaturedPlaying
                    ? t.home.pauseTrackAria(featured.title)
                    : t.home.playTrackAria(featured.title)
                }
                className="group relative h-28 w-28 shrink-0 overflow-hidden rounded-2xl border-2 border-white shadow-md transition-transform duration-300 hover:scale-[1.03] sm:h-32 sm:w-32"
              >
                <img
                  src={resolveAsset(featured.cover)}
                  alt={featured.title}
                  width={128}
                  height={128}
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover"
                />
                <span className="absolute inset-0 hidden items-center justify-center bg-[#3d2a4d]/15 opacity-0 transition-opacity group-hover:opacity-100 md:flex">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/92 text-[var(--color-ink)] shadow">
                    {isFeaturedPlaying ? (
                      <Pause className="h-4 w-4 fill-current" />
                    ) : (
                      <Play className="ml-0.5 h-4 w-4 fill-current" />
                    )}
                  </span>
                </span>
                <span
                  aria-hidden="true"
                  className="absolute right-2 bottom-2 flex h-7 w-7 items-center justify-center rounded-full bg-white/90 text-[var(--color-ink)] shadow-sm md:hidden"
                >
                  {isFeaturedPlaying ? (
                    <Pause className="h-3 w-3 fill-current" />
                  ) : (
                    <Play className="ml-0.5 h-3 w-3 fill-current" />
                  )}
                </span>
              </button>

              <div className="min-w-0 flex-1 pr-6">
                <p className="text-xl leading-snug font-medium text-[var(--color-ink-soft)] md:text-2xl">
                  {featured.contextLine}
                </p>
                <p className="mt-1.5 text-sm text-[var(--color-ink-mute)]">
                  {featured.artist}
                </p>

                <div className="mt-4 flex flex-wrap items-center gap-2.5">
                  {featured.album && (
                    <span className="inline-flex items-center gap-2 rounded-full bg-[var(--color-blush)] px-4 py-1.5 text-xs font-semibold text-[var(--color-ink)]">
                      <StarSparkle size={11} className="text-[var(--color-rose)]" />
                      {featured.album}
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={() => playTrackById(featured.id)}
                    className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold ${buttonHoverMotion} ${
                      isFeaturedPlaying
                        ? 'bg-gradient-to-r from-[var(--color-rose)] to-[var(--color-violet)] text-white shadow-sm'
                        : 'bg-white/80 text-[var(--color-ink)] hover:bg-white hover:shadow-sm'
                    }`}
                  >
                    {isFeaturedPlaying ? (
                      <>
                        <Pause className="h-3 w-3 fill-current" />
                        {t.home.bgmPlaying}
                      </>
                    ) : (
                      <>
                        <Play className="h-3 w-3 fill-current" />
                        {t.home.setAsBgm}
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>

            <div className="mt-6 border-t border-[var(--color-line)] pt-5">
              <PlatformBadges track={featured} />
            </div>

            <Link
              to="/music"
              className="link-soft mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-[var(--color-rose-deep)] transition-colors hover:text-[var(--color-ink)]"
            >
              <span>{t.home.viewAllTracks(tracks.length)}</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </section>
      )}

      {/* 诗意引言收尾卡片 */}
      <section className={`mt-24 mb-8 md:mt-32 ${hideSharedDuringMorph ? '' : 'page-rise [--page-rise-delay:210ms]'}`}>
        <div className="glass-card-warm relative overflow-hidden rounded-[2.5rem] px-8 py-16 text-center md:px-16 md:py-24">
          <PaperPlaneIcon
            size={36}
            className="drift-slow absolute top-8 left-8 text-[var(--color-violet-soft)]"
          />
          <PaperPlaneIcon
            size={28}
            className="drift absolute right-10 bottom-8 text-[var(--color-rose-soft)]"
          />
          <StarSparkle
            size={20}
            className="twinkle absolute top-12 right-12 text-[var(--color-gold)]"
          />

          <blockquote>
            <p className="font-display mx-auto max-w-4xl whitespace-pre-line text-[clamp(1.15rem,5vw,1.875rem)] leading-[1.35] text-[var(--color-ink)] italic md:text-5xl">
              {t.home.closingQuote}
            </p>
            <footer className="script mt-8 text-2xl text-[var(--color-rose)]">— Tarokiki</footer>
          </blockquote>
        </div>
      </section>
    </div>
  );
};
