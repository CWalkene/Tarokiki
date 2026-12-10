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
  const [concertMounted, setConcertMounted] = useState(
    () => isLivePage || isConcertBackdropReady(),
  );

  // 使用 useLayoutEffect 同步切换主题类，确保 View Transition 捕获新视图时暗夜样式已生效
  useLayoutEffect(() => {
    document.documentElement.classList.toggle('theme-concert', isLivePage);
    if (isLivePage) {
      setConcertMounted(true);
      preloadConcertBackdrop();
    }
    return () => {
      document.documentElement.classList.remove('theme-concert');
    };
  }, [isLivePage]);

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
          isLivePage ? 'invisible' : 'visible'
        }`}
        style={{
          backgroundImage: [
            'radial-gradient(100% 60% at 15% 0%, rgba(232, 164, 189, 0.35), transparent 65%)',
            'radial-gradient(80% 50% at 90% 5%, rgba(184, 154, 196, 0.32), transparent 65%)',
            'radial-gradient(70% 55% at 50% 100%, rgba(180, 212, 224, 0.28), transparent 65%)',
          ].join(', '),
        }}
      />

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
