import React, { Suspense, useEffect, useLayoutEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { resolveAsset } from '../utils/assets';
import {
  CONCERT_BACKDROP_ASSET,
  isConcertBackdropReady,
  preloadConcertBackdrop,
  subscribeConcertBackdropReady,
} from '../utils/concertBackdrop';
import { NewYearStarfield } from '../utils/routePreload';
import { isAmbientNoiseRoute, isLiveRoute, isNewYearCountdownRoute } from '../utils/routeTheme';

const DEFAULT_THEME_COLOR = '#f9e8ee';

// 重建 theme-color meta 节点，避免 iOS Safari 等浏览器原地修改 content 时不触发状态栏重绘
function syncThemeColorMeta(color: string): void {
  const existing = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (existing && existing.content === color) return;
  const next = document.createElement('meta');
  next.name = 'theme-color';
  next.content = color;
  if (existing) {
    existing.replaceWith(next);
  } else {
    document.head.appendChild(next);
  }
}

export const DreamyBackdrop: React.FC = () => {
  const { pathname } = useLocation();
  const isLivePage = isLiveRoute(pathname);
  const isDarkToolPage = isNewYearCountdownRoute(pathname);
  const isAmbientPage = isAmbientNoiseRoute(pathname);
  const [concertMounted, setConcertMounted] = useState(
    () => isLivePage || isConcertBackdropReady(),
  );

  // 使用 useLayoutEffect 同步切换主题类，确保 View Transition 捕获新视图时暗夜样式已生效
  useLayoutEffect(() => {
    document.documentElement.classList.toggle('theme-concert', isLivePage);
    document.documentElement.classList.toggle('theme-tools', isDarkToolPage);
    document.documentElement.classList.toggle('theme-ambient', isAmbientPage);
    const nextThemeColor = isLivePage
      ? '#030714'
      : isDarkToolPage
        ? '#030208'
        : isAmbientPage
          ? '#0a090d'
          : DEFAULT_THEME_COLOR;
    syncThemeColorMeta(nextThemeColor);
    if (isLivePage) {
      setConcertMounted(true);
      preloadConcertBackdrop();
    }
    return () => {
      document.documentElement.classList.remove('theme-concert');
      document.documentElement.classList.remove('theme-tools');
      document.documentElement.classList.remove('theme-ambient');
    };
  }, [isLivePage, isDarkToolPage, isAmbientPage]);

  useEffect(() => {
    if (concertMounted) return;
    return subscribeConcertBackdropReady(() => {
      setConcertMounted(true);
    });
  }, [concertMounted]);

  return (
    <>
      {/* 默认柔光月色背景 */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[var(--color-cream)] [contain:strict] ${
          isLivePage || isDarkToolPage || isAmbientPage ? 'invisible' : 'visible'
        }`}
        style={{
          backgroundImage: [
            'radial-gradient(100% 60% at 15% 0%, rgba(232, 164, 189, 0.35), transparent 65%)',
            'radial-gradient(80% 50% at 90% 5%, rgba(184, 154, 196, 0.32), transparent 65%)',
            'radial-gradient(70% 55% at 50% 100%, rgba(180, 212, 224, 0.28), transparent 65%)',
          ].join(', '),
        }}
      />

      {/* 新年倒计时专属：仅进入倒计时页时挂载星空画布，避免全站空跑帧循环 */}
      {isDarkToolPage && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#030208] [contain:strict]"
          style={{
            backgroundImage: 'linear-gradient(180deg, #020106 0%, #030208 55%, #020106 100%)',
          }}
        >
          <Suspense fallback={null}>
            <NewYearStarfield />
          </Suspense>
        </div>
      )}

      {/* 演出页专属：仅在进入演出页或悬停预热就绪后挂载大图，避免抢占首屏带宽与常驻纹理显存 */}
      {concertMounted && (
        <div
          aria-hidden="true"
          className={`concert-backdrop-layer pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#030714] [contain:strict] ${
            isLivePage
              ? 'visible opacity-100 [transform:translateZ(0)]'
              : 'invisible opacity-0 transition-[opacity,visibility] duration-500 ease-out'
          }`}
        >
          <img
            src={resolveAsset(CONCERT_BACKDROP_ASSET)}
            alt=""
            decoding="async"
            fetchPriority={isLivePage ? 'high' : 'low'}
            className="h-full w-full object-cover object-center"
          />
        </div>
      )}
    </>
  );
};
