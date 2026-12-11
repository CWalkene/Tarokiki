import React, { useEffect, useLayoutEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { resolveAsset } from '../utils/assets';
import {
  isConcertBackdropReady,
  preloadConcertBackdrop,
  subscribeConcertBackdropReady,
} from '../utils/concertBackdrop';

export const DreamyBackdrop: React.FC = () => {
  const { pathname } = useLocation();
  const isLivePage = pathname === '/live' || pathname.startsWith('/live/');
  const isDarkToolPage = pathname === '/tools/new-year-2027' || pathname.startsWith('/tools/new-year-2027/');
  const [concertMounted, setConcertMounted] = useState(
    () => isLivePage || isConcertBackdropReady(),
  );

  // 使用 useLayoutEffect 同步切换主题类，确保 View Transition 捕获新视图时暗夜样式已生效
  useLayoutEffect(() => {
    document.documentElement.classList.toggle('theme-concert', isLivePage);
    document.documentElement.classList.toggle('theme-tools', isDarkToolPage);
    const themeColorMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (themeColorMeta) {
      themeColorMeta.content = isLivePage ? '#030714' : isDarkToolPage ? '#030208' : '#fff7f2';
    }
    if (isLivePage) {
      setConcertMounted(true);
      preloadConcertBackdrop();
    }
    return () => {
      document.documentElement.classList.remove('theme-concert');
      document.documentElement.classList.remove('theme-tools');
    };
  }, [isLivePage, isDarkToolPage]);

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
          isLivePage || isDarkToolPage ? 'invisible' : 'visible'
        }`}
        style={{
          backgroundImage: [
            'radial-gradient(100% 60% at 15% 0%, rgba(232, 164, 189, 0.35), transparent 65%)',
            'radial-gradient(80% 50% at 90% 5%, rgba(184, 154, 196, 0.32), transparent 65%)',
            'radial-gradient(70% 55% at 50% 100%, rgba(180, 212, 224, 0.28), transparent 65%)',
          ].join(', '),
        }}
      />

      {/* 新年倒计时专属：极夜黑丝绒高对比度暗色调背景 */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#030208] [contain:strict] ${
          isDarkToolPage ? 'visible' : 'invisible'
        }`}
        style={{
          backgroundImage: [
            'radial-gradient(88% 58% at 50% -10%, rgba(140, 88, 192, 0.14), transparent 60%)',
            'radial-gradient(60% 44% at 15% 84%, rgba(239, 177, 201, 0.07), transparent 64%)',
            'radial-gradient(58% 44% at 86% 76%, rgba(245, 211, 155, 0.05), transparent 64%)',
            'linear-gradient(180deg, #020106 0%, #030208 55%, #06040e 100%)',
          ].join(', '),
        }}
      >
        <div
          className="absolute inset-0 opacity-45"
          style={{
            backgroundImage: [
              'radial-gradient(1px 1px at 12% 18%, rgba(255,244,250,0.85), transparent)',
              'radial-gradient(1.2px 1.2px at 26% 34%, rgba(214,228,255,0.7), transparent)',
              'radial-gradient(1px 1px at 42% 14%, rgba(255,232,206,0.75), transparent)',
              'radial-gradient(1.5px 1.5px at 66% 22%, rgba(255,244,250,0.85), transparent)',
              'radial-gradient(1px 1px at 82% 16%, rgba(239,192,226,0.75), transparent)',
              'radial-gradient(1.2px 1.2px at 91% 38%, rgba(255,240,214,0.65), transparent)',
              'radial-gradient(1px 1px at 18% 62%, rgba(214,228,255,0.6), transparent)',
              'radial-gradient(1.3px 1.3px at 74% 58%, rgba(255,232,196,0.65), transparent)',
              'radial-gradient(1px 1px at 54% 76%, rgba(255,244,250,0.5), transparent)',
              'radial-gradient(1px 1px at 31% 84%, rgba(232,194,255,0.55), transparent)',
            ].join(', '),
          }}
        />
      </div>

      {/* 演出页专属：仅在进入演出页或空闲预热就绪后挂载大图，避免抢占首屏带宽与常驻纹理显存 */}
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
            src={resolveAsset('images/concerts/originals/shanghai.png')}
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
