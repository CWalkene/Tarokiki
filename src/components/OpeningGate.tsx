import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Music2 } from 'lucide-react';
import {
  PaperPlaneIcon,
  PoeticMotto,
  StarfieldCanvas,
  StarSparkle,
  TarokikiWordmark,
} from './EditorialOrnaments';
import { LanguageToggle } from './LanguageToggle';
import { SantaHat } from './SantaHat';
import { useLocale } from '../context/LocaleContext';
import { useHoliday } from '../utils/holidays';
import { forceScrollToTop } from '../utils/scroll';

interface OpeningGateProps {
  onStartMorph: () => void;
  onMorphComplete: () => void;
}

interface FlipDelta {
  x: number;
  y: number;
  scale: number;
}

const MORPH_DURATION_MS = 820;

function computeFlipDelta(sourceEl: HTMLElement | null, targetSelector: string): FlipDelta | null {
  if (!sourceEl) return null;
  const targetEl = document.querySelector<HTMLElement>(targetSelector);
  if (!targetEl) return null;

  const first = sourceEl.getBoundingClientRect();
  const last = targetEl.getBoundingClientRect();
  if (first.width === 0 || last.width === 0) return null;

  return {
    x: last.left + last.width / 2 - (first.left + first.width / 2),
    y: last.top + last.height / 2 - (first.top + first.height / 2),
    scale: last.width / first.width,
  };
}

export const OpeningGate: React.FC<OpeningGateProps> = ({ onStartMorph, onMorphComplete }) => {
  const { t } = useLocale();
  const isChristmas = useHoliday('christmas');
  const [isMorphing, setIsMorphing] = useState(false);
  const [eyebrowDelta, setEyebrowDelta] = useState<FlipDelta | null>(null);
  const [wordmarkDelta, setWordmarkDelta] = useState<FlipDelta | null>(null);
  const [mottoDelta, setMottoDelta] = useState<FlipDelta | null>(null);

  const eyebrowRef = useRef<HTMLDivElement | null>(null);
  const wordmarkRef = useRef<HTMLDivElement | null>(null);
  const mottoRef = useRef<HTMLDivElement | null>(null);
  const finishTimerRef = useRef<number | null>(null);

  const handleEnter = () => {
    if (isMorphing) return;

    // 确保主页处于顶部，精准测算共享元素落点坐标
    forceScrollToTop();

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setIsMorphing(true);
      onStartMorph();
      onMorphComplete();
      return;
    }

    const nextEyebrow = computeFlipDelta(eyebrowRef.current, '[data-shared-eyebrow="tarokiki"]');
    const nextWordmark = computeFlipDelta(wordmarkRef.current, '[data-shared-wordmark="tarokiki"]');
    const nextMotto = computeFlipDelta(mottoRef.current, '[data-shared-motto="tarokiki"]');

    setEyebrowDelta(nextEyebrow);
    setWordmarkDelta(nextWordmark);
    setMottoDelta(nextMotto);
    setIsMorphing(true);

    // 在真实用户点击事件栈中同步起播背景音乐并揭开首页
    onStartMorph();

    finishTimerRef.current = window.setTimeout(() => {
      onMorphComplete();
    }, MORPH_DURATION_MS);
  };

  const handleEnterRef = useRef(handleEnter);
  handleEnterRef.current = handleEnter;

  useEffect(() => {
    return () => {
      if (finishTimerRef.current !== null) {
        window.clearTimeout(finishTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (isMorphing) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleEnterRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isMorphing]);

  const makeFlightStyle = (delta: FlipDelta | null): React.CSSProperties => {
    const baseTransition = `transform ${MORPH_DURATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`;
    if (!isMorphing || !delta) {
      return {
        transform: 'translate3d(0, 0, 0) scale(1)',
        transition: baseTransition,
      };
    }
    return {
      transform: `translate3d(${delta.x}px, ${delta.y}px, 0) scale(${delta.scale})`,
      transition: baseTransition,
      willChange: 'transform',
    };
  };

  return (
    <div
      className={`fixed inset-0 z-[70] flex min-h-dvh touch-none overscroll-none flex-col items-center justify-center overflow-hidden pt-[env(safe-area-inset-top,0px)] pr-[max(1.25rem,env(safe-area-inset-right,0px))] pb-[env(safe-area-inset-bottom,0px)] pl-[max(1.25rem,env(safe-area-inset-left,0px))] text-center sm:pr-[max(1.5rem,env(safe-area-inset-right,0px))] sm:pl-[max(1.5rem,env(safe-area-inset-left,0px))] ${
        isMorphing ? 'pointer-events-none' : ''
      }`}
    >
      {/* 背景幕布与装饰独立淡出，让飞行中的 Tarokiki 丝滑融合进真实首页 */}
      <div
        aria-hidden="true"
        className={`absolute inset-0 transition-opacity duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isMorphing ? 'opacity-0' : 'opacity-100'
        }`}
        style={{
          backgroundColor: 'var(--color-cream)',
          backgroundImage: [
            'radial-gradient(95% 60% at 15% 8%, rgba(232, 164, 189, 0.42), transparent 65%)',
            'radial-gradient(85% 55% at 88% 12%, rgba(184, 154, 196, 0.38), transparent 65%)',
            'radial-gradient(75% 55% at 50% 95%, rgba(180, 212, 224, 0.34), transparent 65%)',
          ].join(', '),
        }}
      >
        <StarfieldCanvas />
        <PaperPlaneIcon
          size={34}
          className="drift-slow pointer-events-none absolute top-14 left-10 text-[var(--color-violet-soft)] opacity-80 sm:top-20 sm:left-20"
        />
        <PaperPlaneIcon
          size={26}
          className="drift pointer-events-none absolute right-10 bottom-16 text-[var(--color-rose-soft)] opacity-85 sm:right-24 sm:bottom-24"
        />
      </div>

      {/* 开门页右上角轻盈语言切换胶囊 */}
      <div
        className={`fixed top-[calc(1rem+env(safe-area-inset-top,0px))] right-[calc(1.25rem+env(safe-area-inset-right,0px))] z-20 transition-opacity duration-350 sm:top-[calc(1.5rem+env(safe-area-inset-top,0px))] sm:right-[calc(2rem+env(safe-area-inset-right,0px))] ${
          isMorphing ? 'pointer-events-none opacity-0' : 'opacity-100'
        }`}
      >
        <LanguageToggle />
      </div>

      {/* 共享复用主体元素 */}
      <div className="relative z-10 flex max-w-4xl flex-col items-center">
        {/* 共享眉标 */}
        <div ref={eyebrowRef} style={makeFlightStyle(eyebrowDelta)}>
          <p
            className="eyebrow fade-up inline-flex items-center gap-2.5"
            style={{ animationDelay: '0.04s' }}
          >
            <StarSparkle size={12} className="text-[var(--color-rose)]" />
            <span>· By CWalkene ·</span>
            <StarSparkle size={12} className="text-[var(--color-rose)]" />
          </p>
        </div>

        {/* 共享超大逐字母 Tarokiki 字标：点击后丝滑位移并缩放至首页头像右侧 */}
        <div ref={wordmarkRef} style={makeFlightStyle(wordmarkDelta)} className="relative mt-5">
          {isChristmas && (
            <div
              className={`pointer-events-none absolute -top-5 -left-2 z-10 transition-opacity duration-300 sm:-top-9 sm:-left-4 md:-top-12 md:-left-5 ${
                isMorphing ? 'opacity-0' : 'opacity-100'
              }`}
            >
              <div className="fade-up" style={{ animationDelay: '0.52s' }}>
                <SantaHat
                  flip
                  sway
                  className="h-12 w-14 -rotate-[18deg] sm:h-16 sm:w-20 md:h-24 md:w-28"
                />
              </div>
            </div>
          )}
          <h1>
            <TarokikiWordmark
              animated
              className="text-[clamp(2.85rem,15.5vw,12.2rem)]"
            />
          </h1>
        </div>

        {/* 共享标语 */}
        <div ref={mottoRef} style={makeFlightStyle(mottoDelta)} className="mt-6 sm:mt-8">
          <div className="fade-up" style={{ animationDelay: '0.96s' }}>
            <PoeticMotto />
          </div>
        </div>

        {/* 点击进入按钮：点击后轻柔消散 */}
        <div
          className={`mt-12 transition-all duration-350 ease-out sm:mt-14 ${
            isMorphing ? 'translate-y-4 scale-95 opacity-0' : 'translate-y-0 scale-100 opacity-100'
          }`}
        >
          <div className="fade-up" style={{ animationDelay: '1.16s' }}>
            <button
              type="button"
              onClick={handleEnter}
              className="gate-cta-pulse group inline-flex cursor-pointer items-center gap-2.5 rounded-full bg-gradient-to-r from-[var(--color-rose)] via-[var(--color-violet)] to-[var(--color-sky)] bg-[length:200%_100%] bg-left px-9 py-4 text-sm font-semibold tracking-wider text-white transition-all duration-300 hover:-translate-y-0.5 hover:bg-right active:scale-95 sm:px-11 sm:py-4 sm:text-base"
            >
              <Music2 className="h-4 w-4 transition-transform group-hover:rotate-12" />
              <span>{t.gate.enterCta}</span>
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
