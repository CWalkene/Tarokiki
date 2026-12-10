import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { StarSparkle } from '../components/EditorialOrnaments';
import { GALLERY_ITEMS } from '../data/siteData';
import { resolveAsset } from '../utils/assets';

const SWIPE_THRESHOLD_PX = 45;

export const GalleryPage: React.FC = () => {
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const total = GALLERY_ITEMS.length;

  const showPrev = useCallback(() => {
    setLightboxIndex((prev) => (prev === null ? null : (prev - 1 + total) % total));
  }, [total]);

  const showNext = useCallback(() => {
    setLightboxIndex((prev) => (prev === null ? null : (prev + 1) % total));
  }, [total]);

  const isLightboxOpen = lightboxIndex !== null;

  useEffect(() => {
    if (!isLightboxOpen) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxIndex(null);
      } else if (e.key === 'ArrowRight') {
        showNext();
      } else if (e.key === 'ArrowLeft') {
        showPrev();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isLightboxOpen, showNext, showPrev]);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const touch = e.touches[0];
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || e.changedTouches.length !== 1 || total <= 1) return;

    const touch = e.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) >= SWIPE_THRESHOLD_PX && Math.abs(dx) > Math.abs(dy) * 1.2) {
      if (dx < 0) {
        showNext();
      } else {
        showPrev();
      }
    }
  };

  const activeItem = lightboxIndex !== null ? GALLERY_ITEMS[lightboxIndex] : null;

  return (
    <div className="mt-10 md:mt-16">
      {/* 极简页眉 */}
      <header className="fade-up max-w-3xl">
        <p className="eyebrow inline-flex items-center gap-2">
          <StarSparkle size={12} className="text-[var(--color-rose)]" />
          <span>Frames · 影像</span>
        </p>
        <h1 className="font-display page-title mt-3 text-4xl font-medium text-[var(--color-ink)] md:text-6xl">
          镜头之间
        </h1>
      </header>

      <div className="hairline my-8 md:my-10" />

      {/* 纯图自适应瀑布流：天然兼容横图、竖图、方图等任意比例 */}
      <section className="columns-1 gap-4 sm:columns-2 sm:gap-5 lg:columns-3 lg:gap-6">
        {GALLERY_ITEMS.map((item, idx) => (
          <figure
            key={item.id}
            className="glass-card group mb-4 break-inside-avoid overflow-hidden rounded-[1.5rem] p-2 transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_24px_50px_-20px_rgba(184,154,196,0.42)] sm:mb-5 sm:rounded-[1.75rem] sm:p-2.5 lg:mb-6"
          >
            <button
              type="button"
              onClick={() => setLightboxIndex(idx)}
              aria-label={`查看第 ${idx + 1} 张影像`}
              className="block w-full overflow-hidden rounded-[1.15rem] bg-[var(--color-veil)]/60 sm:rounded-[1.35rem]"
            >
              <img
                src={resolveAsset(item.image)}
                alt={`Tarokiki 影像 ${idx + 1}`}
                loading="lazy"
                decoding="async"
                className="block h-auto w-full transition-transform duration-500 group-hover:scale-[1.03]"
              />
            </button>
          </figure>
        ))}
      </section>

      {/* 纯图全屏灯箱（支持触屏左右滑动与键盘切换） */}
      {activeItem && lightboxIndex !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`第 ${lightboxIndex + 1} 张影像`}
          onClick={() => setLightboxIndex(null)}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          className="fixed inset-0 z-[60] flex flex-col items-center justify-center bg-[#1e1528]/80 p-4 pt-[calc(1rem+env(safe-area-inset-top,0px))] pb-[calc(1rem+env(safe-area-inset-bottom,0px))] backdrop-blur-md sm:p-8"
        >
          <button
            type="button"
            onClick={() => setLightboxIndex(null)}
            aria-label="关闭灯箱"
            className="fixed top-[calc(1rem+env(safe-area-inset-top,0px))] right-[calc(1rem+env(safe-area-inset-right,0px))] z-20 flex h-11 w-11 items-center justify-center rounded-full bg-white/90 text-[var(--color-ink)] shadow-lg transition-transform active:scale-90 sm:top-6 sm:right-6"
          >
            <X className="h-5 w-5" />
          </button>

          {total > 1 && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  showPrev();
                }}
                aria-label="上一张"
                className="fixed top-1/2 left-[calc(0.75rem+env(safe-area-inset-left,0px))] z-20 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/88 text-[var(--color-ink)] shadow-lg transition-transform active:scale-90 sm:left-6"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  showNext();
                }}
                aria-label="下一张"
                className="fixed top-1/2 right-[calc(0.75rem+env(safe-area-inset-right,0px))] z-20 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/88 text-[var(--color-ink)] shadow-lg transition-transform active:scale-90 sm:right-6"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </>
          )}

          <div
            onClick={(e) => e.stopPropagation()}
            className="relative flex max-h-[84dvh] max-w-[92vw] items-center justify-center overflow-hidden rounded-2xl shadow-2xl sm:rounded-3xl"
          >
            <img
              key={activeItem.id}
              src={resolveAsset(activeItem.image)}
              alt={`Tarokiki 影像 ${lightboxIndex + 1}`}
              decoding="async"
              className="block max-h-[84dvh] max-w-[92vw] object-contain select-none"
            />
          </div>

          {total > 1 && (
            <div className="pointer-events-none mt-4 rounded-full bg-white/85 px-3.5 py-1 text-xs font-medium text-[var(--color-ink)] tabular-nums shadow">
              {lightboxIndex + 1} / {total}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
