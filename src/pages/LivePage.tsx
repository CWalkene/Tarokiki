import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUpRight,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  MapPin,
  Pause,
  Play,
  X,
} from 'lucide-react';
import { StarSparkle } from '../components/ui/EditorialOrnaments';
import { useLocale } from '../context/LocaleContext';
import { useRadioActions, useRadioPlayback } from '../context/RadioContext';
import { getConcertPhotoWall, getConcerts } from '../data/siteData';
import { useAnimatedMount, useModalDialogSync } from '../hooks/useOverlay';
import { hasActiveExclusiveAudio } from '../audio/audioFocus';
import { resolveAsset } from '../lib/assets';

interface LightboxSlide {
  id: string;
  alt: string;
  label: string;
  originalSrc: string;
  downloadName: string;
}

type LightboxState = {
  group: 'concerts' | 'gallery';
  index: number;
} | null;

const HERO_TITLE_CHARS_ZH = ['鸣', '潮', '演', '唱', '会'];
const HERO_TITLE_LINES_EN = [['Wuthering', 'Waves'], ['Concert']];
const THEME_TRACK_ID = 'brand-new-sky';
const LIVE_THEME_ONCE_KEY = 'live-page-theme';

const getFileName = (path: string, fallback: string) => path.split('/').pop() || fallback;

// 移动端双列重排，使横图通栏展示、2:3 竖图两两成对，避免单张孤立留白
const MOBILE_PHOTO_CLASS: Record<string, string> = {
  'stage-blue-beams': 'col-span-2 order-1 md:order-none',
  'stage-singing-closeup': 'col-span-1 order-2 md:order-none',
  'stage-pink-dress-full': 'col-span-1 order-3 md:order-none',
  'stage-singing-smile': 'col-span-2 order-4 md:order-none',
  'stage-radiant-gaze': 'col-span-1 order-5 md:order-none',
  'backstage-floral-gown': 'col-span-1 order-6 md:order-none',
  'stage-wide-backdrop': 'col-span-2 order-7 md:order-none',
  'backstage-flower-bouquet': 'col-span-2 order-8 md:order-none',
};

export const LivePage: React.FC = () => {
  const { locale, isEn, t } = useLocale();
  const { currentTrack, isPlaying } = useRadioPlayback();
  const { playTrackById, ensureTrackPlaying } = useRadioActions();
  const location = useLocation();
  const fromPortal = Boolean((location.state as { fromPortal?: boolean } | null)?.fromPortal);
  const fromCountdown = Boolean((location.state as { fromCountdown?: boolean } | null)?.fromCountdown);
  // 从暗夜胶囊扩散进入时顺延标题入场，让星海铺满屏幕后再逐字凝聚
  const baseDelay = fromPortal ? 440 : 0;

  const concerts = useMemo(() => getConcerts(locale), [locale]);
  const upcomingConcerts = useMemo(
    () => concerts.filter((c) => c.status === 'upcoming'),
    [concerts],
  );
  const pastConcerts = useMemo(() => concerts.filter((c) => c.status === 'past'), [concerts]);
  const photoWall = useMemo(() => getConcertPhotoWall(locale), [locale]);

  const concertSlides = useMemo<LightboxSlide[]>(
    () =>
      pastConcerts.map((concert) => {
        const originalSrc = concert.originalCover ?? concert.cover;
        return {
          id: concert.id,
          alt: concert.title,
          label: concert.city,
          originalSrc,
          downloadName: getFileName(originalSrc, `${concert.id}.jpg`),
        };
      }),
    [pastConcerts],
  );

  const photoWallSlides = useMemo<LightboxSlide[]>(
    () =>
      photoWall.map((photo) => ({
        id: photo.id,
        alt: t.live.photoAlt(photo.title),
        label: photo.title,
        originalSrc: photo.originalImage,
        downloadName: getFileName(photo.originalImage, `${photo.id}.jpg`),
      })),
    [photoWall, t],
  );

  const photoWallRows = useMemo(
    () =>
      ([1, 2, 3] as const).map((rowNum) =>
        photoWall
          .map((photo, index) => ({ photo, index }))
          .filter(({ photo }) => photo.row === rowNum),
      ),
    [photoWall],
  );

  const [lightbox, setLightbox] = useState<LightboxState>(null);
  const lastLightboxRef = useRef<LightboxState>(null);
  if (lightbox !== null) {
    lastLightboxRef.current = lightbox;
  }
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const backdropPressedRef = useRef(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const isLightboxOpen = lightbox !== null;
  const reducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const { mounted: lightboxMounted, visible: lightboxVisible } = useAnimatedMount(isLightboxOpen, {
    exitMs: reducedMotion ? 120 : 240,
    doubleRaf: true,
  });
  const closingLightboxByEffectRef = useModalDialogSync(dialogRef, lightboxMounted);
  const displayedLightbox = isLightboxOpen ? lightbox : lastLightboxRef.current;
  const activeSlides =
    displayedLightbox === null
      ? []
      : displayedLightbox.group === 'concerts'
        ? concertSlides
        : photoWallSlides;
  const totalSlides = activeSlides.length;
  const activeSlide =
    displayedLightbox !== null ? activeSlides[displayedLightbox.index] ?? null : null;

  const showPrev = useCallback(() => {
    setLightbox((prev) => {
      if (!prev) return null;
      const len = prev.group === 'concerts' ? concertSlides.length : photoWallSlides.length;
      return { ...prev, index: (prev.index - 1 + len) % len };
    });
  }, [concertSlides.length, photoWallSlides.length]);

  const showNext = useCallback(() => {
    setLightbox((prev) => {
      if (!prev) return null;
      const len = prev.group === 'concerts' ? concertSlides.length : photoWallSlides.length;
      return { ...prev, index: (prev.index + 1) % len };
    });
  }, [concertSlides.length, photoWallSlides.length]);

  // 当前页面会话首次进入演出页时切到 Brand New Sky 并确保播放，已触发过则不再重复切换
  useEffect(() => {
    if (fromCountdown || hasActiveExclusiveAudio('radio')) return;
    ensureTrackPlaying(THEME_TRACK_ID, { onceKey: LIVE_THEME_ONCE_KEY });
  }, [ensureTrackPlaying, fromCountdown]);

  const handleTouchStart = (event: React.TouchEvent<HTMLDialogElement>) => {
    if (event.touches.length !== 1) return;
    const touch = event.touches[0];
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchEnd = (event: React.TouchEvent<HTMLDialogElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || event.changedTouches.length !== 1 || totalSlides <= 1) return;
    const touch = event.changedTouches[0];
    const deltaX = touch.clientX - start.x;
    const deltaY = touch.clientY - start.y;
    if (Math.abs(deltaX) < 42 || Math.abs(deltaX) <= Math.abs(deltaY) * 1.2) return;
    if (deltaX > 0) showPrev();
    else showNext();
  };

  const isThemePlaying = currentTrack?.id === THEME_TRACK_ID && isPlaying;

  const scrollToSection = (sectionId: string) => {
    const target = document.getElementById(sectionId);
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const headingFontClass = isEn ? 'font-display' : 'font-editorial-cn';

  return (
    <div className="relative pb-6">
      {/* 沉浸式首屏：左侧逐字渐入主标题，右侧留白展现星海舞台 */}
      <section className="flex min-h-[76svh] flex-col justify-center pt-10 pb-14 md:min-h-[82dvh] md:pt-14 md:pb-20">
        <div className="max-w-2xl">
          <p
            className="concert-fade-in concert-hero-text-shadow inline-flex items-center gap-2.5 text-xs font-semibold tracking-[0.26em] text-[#cde8ff] uppercase sm:text-[13px]"
            style={{ animationDelay: `${baseDelay + 60}ms` }}
          >
            <StarSparkle size={13} className="twinkle text-[#9bd3ff]" />
            <span>{t.live.heroEyebrow}</span>
          </p>

          {isEn ? (
            <h1
              aria-label={t.live.heroAriaLabel}
              className="font-display mt-5 flex flex-col gap-1.5 text-[clamp(2.35rem,9.5vw,3.3rem)] leading-[1.06] font-medium tracking-[0.02em] sm:text-6xl md:text-7xl lg:text-[5rem]"
            >
              {HERO_TITLE_LINES_EN.map((line, lineIdx) => (
                <span key={line.join('-')} className="flex flex-wrap items-baseline gap-x-3 sm:gap-x-4">
                  {line.map((word, wordIdx) => {
                    const order = lineIdx * 2 + wordIdx;
                    return (
                      <span
                        key={word}
                        className="concert-title-char"
                        style={{ animationDelay: `${baseDelay + 150 + order * 165}ms` }}
                      >
                        {word}
                      </span>
                    );
                  })}
                </span>
              ))}
            </h1>
          ) : (
            <h1
              aria-label={t.live.heroAriaLabel}
              className="font-editorial-cn mt-5 flex flex-nowrap items-baseline gap-x-1 text-[clamp(2.25rem,10.5vw,3rem)] leading-none font-medium tracking-[0.1em] whitespace-nowrap sm:flex-wrap sm:gap-x-2.5 sm:text-6xl sm:tracking-[0.12em] md:text-7xl lg:text-[5.25rem]"
            >
              {HERO_TITLE_CHARS_ZH.map((char, idx) => (
                <span
                  key={`${char}-${idx}`}
                  className="concert-title-char"
                  style={{ animationDelay: `${baseDelay + 150 + idx * 145}ms` }}
                >
                  {char}
                </span>
              ))}
            </h1>
          )}

          {/* 标题下方星轨光束 */}
          <div
            className="concert-beam mt-6 w-56 sm:w-72"
            style={{ animationDelay: `${baseDelay + 720}ms` }}
            aria-hidden="true"
          />

          <p
            className="concert-fade-in concert-subtitle-glow font-display mt-5 text-lg font-medium tracking-wide text-[#e2f2ff] italic sm:text-xl"
            style={{ animationDelay: `${baseDelay + 820}ms` }}
          >
            {t.live.heroSubtitle}
          </p>

          {/* 沉浸交互按钮 */}
          <div
            className="concert-fade-in mt-8 flex flex-wrap items-center gap-3.5"
            style={{ animationDelay: `${baseDelay + 1040}ms` }}
          >
            <button
              type="button"
              data-radio-control="true"
              onClick={() => playTrackById(THEME_TRACK_ID)}
              className={`inline-flex items-center gap-2.5 rounded-full px-5 py-2.5 text-xs font-semibold tracking-wide transition-all duration-300 sm:text-sm ${
                isThemePlaying
                  ? 'border border-[#a8dbff]/70 bg-gradient-to-r from-[#2c75e8]/90 via-[#4895ff]/90 to-[#69b7ff]/90 text-white shadow-[0_0_28px_-4px_rgba(88,172,255,0.75)]'
                  : 'border border-[#9bd3ff]/40 bg-[#0d224a]/75 text-[#eef6ff] backdrop-blur-md hover:border-[#b8e2ff]/70 hover:bg-[#15346e]/85 hover:shadow-[0_0_26px_-6px_rgba(88,172,255,0.6)]'
              }`}
            >
              {isThemePlaying ? (
                <>
                  <Pause className="h-3.5 w-3.5 fill-current" />
                  <span>{t.live.relivingTheme}</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5 fill-current text-[#8fd0ff]" />
                  <span>{t.live.startRelivingTheme}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => scrollToSection('concert-stops')}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#9bd3ff]/38 bg-[#06132d]/82 px-4 py-2.5 text-xs font-medium text-[#d6ebff] backdrop-blur-md transition-all hover:border-[#b8e2ff]/65 hover:bg-[#0d224a]/90 hover:text-white sm:text-sm"
            >
              <span>{t.live.browseTourStops}</span>
              <ArrowDown className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => scrollToSection('concert-gallery')}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#9bd3ff]/30 bg-[#06132d]/72 px-4 py-2.5 text-xs font-medium text-[#cde6ff] backdrop-blur-md transition-all hover:border-[#b8e2ff]/60 hover:bg-[#0d224a]/88 hover:text-white sm:text-sm"
            >
              <span>{t.live.stageGalleryCta}</span>
              <ArrowDown className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </section>

      {/* 往期巡演时间线（从早到近按巡演顺序排列） */}
      <section id="concert-stops" className="scroll-mt-24 pt-6 md:pt-10">
        <p className="inline-flex items-center gap-2 text-xs font-medium tracking-[0.22em] text-[#84c5ff] uppercase">
          <StarSparkle size={12} className="text-[#84c5ff]" />
          <span>{t.live.tourChronicleEyebrow}</span>
        </p>

        <div className="relative mt-10 space-y-7 before:absolute before:top-6 before:bottom-6 before:left-4 before:hidden before:w-px before:bg-gradient-to-b before:from-[#7ec4ff] before:via-[#4d8de8]/45 before:to-transparent md:pl-12 md:before:block">
          {pastConcerts.map((concert, concertIdx) => (
            <div key={concert.id} className="relative">
              {/* 星轨时间线节点置于卡片裁切容器外，避免被 overflow-hidden 遮挡 */}
              <span
                aria-hidden="true"
                className="absolute top-10 -left-[2.4rem] hidden h-3.5 w-3.5 rounded-full border-2 border-[#c8e7ff] bg-[#3b8df5] shadow-[0_0_16px_rgba(96,178,255,0.95)] md:block"
              />
              <article className="concert-panel relative overflow-hidden rounded-[2rem] p-6 md:p-8">
                {/* 卡片顶部星辉微光装饰线 */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-[#9ad2ff]/45 to-transparent"
                />

                <div className="grid items-center gap-6 lg:grid-cols-12 lg:gap-8">
                  {/* 左侧剧照与场次编号（点击可查看原图） */}
                  <div className="lg:col-span-4">
                    <button
                      type="button"
                      onClick={() => setLightbox({ group: 'concerts', index: concertIdx })}
                      aria-label={t.live.viewStopPhotoAria(concert.city)}
                      className="group relative block w-full cursor-zoom-in overflow-hidden rounded-2xl border border-[#9fd4ff]/25 bg-[#040c1f] text-left shadow-[0_14px_34px_-16px_rgba(0,0,0,0.9)] transition-colors hover:border-[#b4e0ff]/55 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#9bd3ff]"
                    >
                      <img
                        src={resolveAsset(concert.cover)}
                        alt={concert.title}
                        width={960}
                        height={640}
                        loading="lazy"
                        decoding="async"
                        className="aspect-[16/10] w-full object-cover transition-transform duration-700 ease-out group-hover:scale-105 lg:aspect-[16/11]"
                      />
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#03091a]/80 via-[#05122c]/15 to-transparent"
                      />
                      <span className="absolute right-3 bottom-2.5 font-mono text-[11px] tracking-[0.2em] text-[#9bd3ff]/90">
                        {t.live.stopPrefix} {String(concertIdx + 1).padStart(2, '0')}
                      </span>
                    </button>
                  </div>

                  {/* 右侧演出详情与实录入口 */}
                  <div className="flex flex-col justify-between space-y-5 lg:col-span-8">
                    <div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#9cbce0]">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-[#8ed0ff] tabular-nums">
                          <Calendar className="h-3.5 w-3.5" />
                          {concert.date}
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <MapPin className="h-3.5 w-3.5 text-[#6ea8fe]" />
                          {concert.city} · {concert.venue}
                        </span>
                      </div>

                      <h3
                        className={`${headingFontClass} mt-2.5 text-xl font-medium tracking-wide text-[#f2f8ff] md:text-2xl`}
                      >
                        {concert.title}
                      </h3>
                      <p className="font-display mt-0.5 text-sm text-[#7fa4ce] italic">
                        {concert.tour}
                      </p>
                      <p className="mt-3 text-sm leading-relaxed text-[#bdd5f0]/90">
                        {concert.highlight}
                      </p>
                    </div>

                    {/* 现场实录入口 */}
                    <div className="flex flex-wrap items-center gap-2.5 pt-1">
                      {concert.videoLinks.map((link) => (
                        <a
                          key={link.url}
                          href={link.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-full border border-[#96ceff]/25 bg-[#0b1d42]/70 px-4 py-1.5 text-xs font-medium text-[#d4e9ff] transition-all hover:border-[#b4e0ff]/55 hover:bg-[#143066]/85 hover:text-white hover:shadow-[0_0_18px_-6px_rgba(88,172,255,0.65)]"
                        >
                          <span>{link.label}</span>
                          <ArrowUpRight className="h-3.5 w-3.5 text-[#87cbff]" />
                        </a>
                      ))}
                    </div>
                  </div>
                </div>
              </article>
            </div>
          ))}
        </div>
      </section>

      {/* 舞台与幕后照片墙（桌面端等高自适应三行刊物排版，保留每张原生画幅比例） */}
      <section id="concert-gallery" className="mt-16 scroll-mt-24 md:mt-24">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <p className="inline-flex items-center gap-2 text-xs font-medium tracking-[0.22em] text-[#84c5ff] uppercase">
            <StarSparkle size={12} className="text-[#84c5ff]" />
            <span>{t.live.stageMomentsEyebrow}</span>
          </p>
          <p className="text-balance text-xs leading-relaxed text-[#94b5da] md:max-w-xl md:text-right md:text-sm">
            {t.live.stageMomentsDesc}
          </p>
        </div>

        <div className="mt-8 grid grid-cols-2 gap-3 md:mt-10 md:flex md:flex-col md:gap-4">
          {photoWallRows.map((rowItems, rowIdx) => (
            <div key={rowIdx} className="contents md:flex md:gap-4">
              {rowItems.map(({ photo, index }) => (
                <button
                  key={photo.id}
                  type="button"
                  onClick={() => setLightbox({ group: 'gallery', index })}
                  aria-label={t.live.viewOriginalPhotoAria(photo.title)}
                  style={{ flex: `${photo.width / photo.height} 1 0%` }}
                  className={`${MOBILE_PHOTO_CLASS[photo.id] ?? 'col-span-1'} group relative block min-w-0 w-full cursor-zoom-in overflow-hidden rounded-2xl border border-[#9fd4ff]/22 bg-[#040c1f] text-left shadow-[0_18px_42px_-18px_rgba(0,0,0,0.92)] transition-all duration-500 hover:border-[#b8e2ff]/55 hover:shadow-[0_24px_54px_-16px_rgba(0,6,24,0.95),0_0_32px_-12px_rgba(88,172,255,0.45)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#9bd3ff] sm:rounded-[1.35rem] md:w-auto`}
                >
                  <div
                    className="relative w-full"
                    style={{ aspectRatio: `${photo.width} / ${photo.height}` }}
                  >
                    <img
                      src={resolveAsset(photo.image)}
                      alt={t.live.photoAlt(photo.title)}
                      width={photo.width}
                      height={photo.height}
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.035]"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-[#a6daff]/40 to-transparent opacity-80"
                    />
                  </div>
                </button>
              ))}
            </div>
          ))}
        </div>
      </section>

      {/* 安可尾声：近期演出预告 */}
      <section className="mt-16 md:mt-20">
        {upcomingConcerts.length === 0 ? (
          <div className="concert-panel relative overflow-hidden rounded-[2rem] px-5 py-12 text-center sm:px-8 md:py-16">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-16 top-0 h-px bg-gradient-to-r from-transparent via-[#9ad2ff]/45 to-transparent"
            />
            <StarSparkle size={20} className="twinkle mx-auto text-[#8fd0ff]" />
            <h2
              className={
                isEn
                  ? 'font-script mt-4 text-[clamp(1.5rem,6.4vw,2.75rem)] leading-[1.22] font-medium tracking-[0.02em] text-white [text-shadow:0_2px_20px_rgba(126,196,255,0.28)] sm:text-[3.1rem] md:text-[3.6rem] lg:text-[4rem]'
                  : 'font-handwriting-cn mt-4 whitespace-nowrap text-[clamp(1.6rem,7.8vw,3.25rem)] leading-[1.25] font-normal tracking-[0.04em] text-white [text-shadow:0_2px_20px_rgba(126,196,255,0.28)] sm:text-[3.5rem] md:text-[4.25rem] lg:text-[4.75rem]'
              }
            >
              {isEn
                ? t.live.nextEncoreHeadline.split(', ').map((part, idx, arr) => (
                    <span key={part} className="block">
                      {idx < arr.length - 1 ? `${part},` : part}
                    </span>
                  ))
                : t.live.nextEncoreHeadline}
            </h2>
          </div>
        ) : (
          <div className="space-y-6">
            <p className="inline-flex items-center gap-2 text-xs font-medium tracking-[0.22em] text-[#84c5ff] uppercase">
              <StarSparkle size={12} className="twinkle text-[#84c5ff]" />
              <span>{t.live.nextEncoreEyebrow}</span>
            </p>
            <div className="space-y-6">
              {upcomingConcerts.map((concert) => (
                <article
                  key={concert.id}
                  className="concert-panel relative overflow-hidden rounded-[2rem] p-6 md:p-8"
                >
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-[#9ad2ff]/45 to-transparent"
                  />
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#9cbce0]">
                    <span className="rounded-full border border-[#8fd0ff]/40 bg-[#143066]/70 px-2.5 py-0.5 text-[11px] font-semibold text-[#c8e7ff]">
                      {concert.statusLabel}
                    </span>
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[#8ed0ff] tabular-nums">
                      <Calendar className="h-3.5 w-3.5" />
                      {concert.date}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5 text-[#6ea8fe]" />
                      {concert.city} · {concert.venue}
                    </span>
                  </div>
                  <h3
                    className={`${headingFontClass} mt-2.5 text-xl font-medium tracking-wide text-[#f2f8ff] md:text-2xl`}
                  >
                    {concert.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#bdd5f0]/90">
                    {concert.highlight}
                  </p>
                  {concert.videoLinks.length > 0 && (
                    <div className="mt-4 flex flex-wrap items-center gap-2.5">
                      {concert.videoLinks.map((link) => (
                        <a
                          key={link.url}
                          href={link.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-full border border-[#96ceff]/25 bg-[#0b1d42]/70 px-4 py-1.5 text-xs font-medium text-[#d4e9ff] transition-all hover:border-[#b4e0ff]/55 hover:bg-[#143066]/85 hover:text-white"
                        >
                          <span>{link.label}</span>
                          <ArrowUpRight className="h-3.5 w-3.5 text-[#87cbff]" />
                        </a>
                      ))}
                    </div>
                  )}
                </article>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 巡演剧照与照片墙原图灯箱（原生 dialog 提供 Top Layer、Esc 关闭与焦点陷阱） */}
      {lightboxMounted && activeSlide && displayedLightbox !== null && (
        <dialog
          ref={dialogRef}
          data-visible={lightboxVisible ? 'true' : 'false'}
          aria-label={t.live.lightboxOriginalAria(activeSlide.alt)}
          onCancel={(e) => {
            e.preventDefault();
            setLightbox(null);
          }}
          onClose={() => {
            if (!closingLightboxByEffectRef.current && isLightboxOpen) {
              setLightbox(null);
            }
          }}
          onPointerDown={(e) => {
            backdropPressedRef.current = e.target === e.currentTarget;
          }}
          onPointerCancel={() => {
            backdropPressedRef.current = false;
          }}
          onClick={(e) => {
            const startedOnBackdrop = backdropPressedRef.current;
            backdropPressedRef.current = false;
            if (startedOnBackdrop && e.target === e.currentTarget) {
              setLightbox(null);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') showPrev();
            else if (e.key === 'ArrowRight') showNext();
          }}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          className={`live-lightbox fixed inset-0 m-0 hidden h-dvh max-h-none w-screen max-w-none touch-none overscroll-none flex-col items-center justify-center border-0 bg-[#03091a]/88 pt-[calc(1rem+env(safe-area-inset-top,0px))] pr-[calc(1rem+env(safe-area-inset-right,0px))] pb-[calc(1rem+env(safe-area-inset-bottom,0px))] pl-[calc(1rem+env(safe-area-inset-left,0px))] backdrop-blur-md backdrop:bg-transparent open:flex sm:pt-[calc(2rem+env(safe-area-inset-top,0px))] sm:pr-[calc(2rem+env(safe-area-inset-right,0px))] sm:pb-[calc(2rem+env(safe-area-inset-bottom,0px))] sm:pl-[calc(2rem+env(safe-area-inset-left,0px))] ${
            isLightboxOpen ? '' : 'pointer-events-none'
          }`}
        >
          <button
            type="button"
            autoFocus
            onClick={() => setLightbox(null)}
            aria-label={t.live.closeLightboxAria}
            className="fixed top-[calc(1rem+env(safe-area-inset-top,0px))] right-[calc(1rem+env(safe-area-inset-right,0px))] z-20 flex h-11 w-11 items-center justify-center rounded-full border border-[#9fd4ff]/35 bg-[#0a1d42]/85 text-[#e8f4ff] shadow-lg backdrop-blur-md transition-transform hover:border-[#b8e2ff]/70 hover:bg-[#13326b] active:scale-90 sm:top-[calc(1.5rem+env(safe-area-inset-top,0px))] sm:right-[calc(1.5rem+env(safe-area-inset-right,0px))]"
          >
            <X className="h-5 w-5" />
          </button>

          {totalSlides > 1 && (
            <>
              <button
                type="button"
                onClick={showPrev}
                aria-label={t.live.prevSlideAria}
                className="fixed top-1/2 left-[calc(0.75rem+env(safe-area-inset-left,0px))] z-20 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-[#9fd4ff]/35 bg-[#0a1d42]/85 text-[#e8f4ff] shadow-lg backdrop-blur-md transition-transform hover:border-[#b8e2ff]/70 hover:bg-[#13326b] active:scale-90 sm:left-[calc(1.5rem+env(safe-area-inset-left,0px))]"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={showNext}
                aria-label={t.live.nextSlideAria}
                className="fixed top-1/2 right-[calc(0.75rem+env(safe-area-inset-right,0px))] z-20 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-[#9fd4ff]/35 bg-[#0a1d42]/85 text-[#e8f4ff] shadow-lg backdrop-blur-md transition-transform hover:border-[#b8e2ff]/70 hover:bg-[#13326b] active:scale-90 sm:right-[calc(1.5rem+env(safe-area-inset-right,0px))]"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </>
          )}

          <div className="live-lightbox-stage relative flex max-h-[80dvh] max-w-[92vw] items-center justify-center overflow-hidden rounded-2xl border border-[#9fd4ff]/25 bg-[#040c1f] shadow-2xl sm:rounded-3xl">
            <img
              key={`${displayedLightbox.group}-${activeSlide.id}`}
              src={resolveAsset(activeSlide.originalSrc)}
              alt={activeSlide.alt}
              decoding="async"
              className="block max-h-[80dvh] max-w-[92vw] object-contain select-none"
            />
          </div>

          <div className="live-lightbox-stage mt-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 rounded-full border border-[#9fd4ff]/25 bg-[#0a1d42]/82 px-4 py-1.5 text-xs text-[#d8ecff] shadow backdrop-blur-md">
            <span className="font-mono text-[#8ed0ff] tabular-nums">
              {displayedLightbox.index + 1} / {totalSlides}
            </span>
            <span className="text-[#5676a2]" aria-hidden="true">
              ·
            </span>
            <span>{activeSlide.label}</span>
            <span className="text-[#5676a2]" aria-hidden="true">
              ·
            </span>
            <a
              href={resolveAsset(activeSlide.originalSrc)}
              download={activeSlide.downloadName}
              className="inline-flex items-center gap-1 font-medium text-[#b5e1ff] transition-colors hover:text-white"
            >
              <Download className="h-3 w-3" />
              <span>{t.live.downloadOriginal}</span>
            </a>
            <span className="text-[#5676a2]" aria-hidden="true">
              ·
            </span>
            <a
              href={resolveAsset(activeSlide.originalSrc)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-[#9bd3ff] transition-colors hover:text-white"
            >
              <span>{t.live.openInNewTab}</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </dialog>
      )}
    </div>
  );
};
