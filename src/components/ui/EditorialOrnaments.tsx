import React from 'react';
import { useLocale } from '../../context/LocaleContext';

interface IconProps {
  size?: number;
  className?: string;
}

export const StarSparkle: React.FC<IconProps> = ({ size = 18, className = '' }) => (
  <svg
    viewBox="0 0 24 24"
    width={size}
    height={size}
    className={className}
    fill="currentColor"
    aria-hidden="true"
  >
    <path d="M12 0 L13.5 9 L22 12 L13.5 15 L12 24 L10.5 15 L2 12 L10.5 9 Z" opacity="0.95" />
    <circle cx="20" cy="4" r="1.4" opacity="0.55" />
    <circle cx="4" cy="20" r="1.2" opacity="0.4" />
  </svg>
);

export const PaperPlaneIcon: React.FC<IconProps> = ({ size = 32, className = '' }) => (
  <svg
    viewBox="0 0 24 24"
    width={size}
    height={size}
    className={className}
    fill="none"
    stroke="currentColor"
    strokeWidth="0.7"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M2 12L22 3L17 21L11 13.5L2 12Z" />
    <path d="M11 13.5L22 3" />
  </svg>
);

interface StarDot {
  left: string;
  top: string;
  size: number;
  color: string;
  delay: string;
}

const STAR_DOTS: StarDot[] = [
  { left: '6%', top: '8%', size: 3, color: 'rgba(232, 164, 189, 0.85)', delay: '0s' },
  { left: '14%', top: '22%', size: 5, color: 'rgba(184, 154, 196, 0.85)', delay: '0.4s' },
  { left: '24%', top: '6%', size: 2.5, color: 'rgba(180, 212, 224, 0.95)', delay: '1s' },
  { left: '32%', top: '18%', size: 4, color: 'rgba(232, 164, 189, 0.85)', delay: '1.6s' },
  { left: '42%', top: '4%', size: 3, color: 'rgba(232, 200, 152, 0.85)', delay: '0.8s' },
  { left: '51%', top: '16%', size: 5, color: 'rgba(184, 154, 196, 0.85)', delay: '2.2s' },
  { left: '61%', top: '7%', size: 3.5, color: 'rgba(180, 212, 224, 0.95)', delay: '1.4s' },
  { left: '70%', top: '22%', size: 4, color: 'rgba(232, 164, 189, 0.85)', delay: '0.2s' },
  { left: '81%', top: '9%', size: 3, color: 'rgba(184, 154, 196, 0.85)', delay: '1.8s' },
  { left: '90%', top: '19%', size: 4.5, color: 'rgba(232, 164, 189, 0.85)', delay: '0.6s' },
  { left: '4%', top: '38%', size: 3, color: 'rgba(232, 200, 152, 0.85)', delay: '2.4s' },
  { left: '16%', top: '48%', size: 4.5, color: 'rgba(232, 164, 189, 0.85)', delay: '0.9s' },
  { left: '28%', top: '36%', size: 2.5, color: 'rgba(180, 212, 224, 0.95)', delay: '1.2s' },
  { left: '38%', top: '52%', size: 3.5, color: 'rgba(184, 154, 196, 0.85)', delay: '2s' },
  { left: '50%', top: '38%', size: 5, color: 'rgba(232, 164, 189, 0.85)', delay: '0.5s' },
  { left: '62%', top: '50%', size: 3, color: 'rgba(232, 200, 152, 0.85)', delay: '1.7s' },
  { left: '74%', top: '36%', size: 4, color: 'rgba(184, 154, 196, 0.85)', delay: '2.5s' },
  { left: '86%', top: '48%', size: 3.5, color: 'rgba(180, 212, 224, 0.95)', delay: '0.3s' },
  { left: '96%', top: '38%', size: 2.5, color: 'rgba(232, 164, 189, 0.85)', delay: '1.1s' },
  { left: '9%', top: '68%', size: 4, color: 'rgba(184, 154, 196, 0.85)', delay: '2.7s' },
  { left: '22%', top: '78%', size: 3, color: 'rgba(232, 164, 189, 0.85)', delay: '0.6s' },
  { left: '34%', top: '66%', size: 5, color: 'rgba(180, 212, 224, 0.95)', delay: '1.5s' },
  { left: '46%', top: '82%', size: 3.5, color: 'rgba(232, 200, 152, 0.85)', delay: '2.1s' },
  { left: '56%', top: '70%', size: 4, color: 'rgba(232, 164, 189, 0.85)', delay: '0.7s' },
  { left: '68%', top: '80%', size: 3, color: 'rgba(184, 154, 196, 0.85)', delay: '1.9s' },
  { left: '78%', top: '68%', size: 4.5, color: 'rgba(232, 164, 189, 0.85)', delay: '0.4s' },
  { left: '88%', top: '78%', size: 3, color: 'rgba(180, 212, 224, 0.95)', delay: '2.3s' },
  { left: '12%', top: '92%', size: 4, color: 'rgba(184, 154, 196, 0.85)', delay: '1.3s' },
  { left: '44%', top: '96%', size: 3, color: 'rgba(232, 200, 152, 0.85)', delay: '0.1s' },
  { left: '72%', top: '94%', size: 4.5, color: 'rgba(232, 164, 189, 0.85)', delay: '2.6s' },
];

const STAR_GROUP_DELAYS = ['0s', '0.9s', '1.8s', '2.7s'] as const;

// 将 30 颗星按 4 个相位分组渲染，使 GPU 合成层从 30 个降至 4 个，并用径向渐变替代每颗星的 box-shadow
const STAR_DOT_GROUPS: { dot: StarDot; idx: number }[][] = STAR_GROUP_DELAYS.map((_, groupIdx) =>
  STAR_DOTS.map((dot, idx) => ({ dot, idx })).filter(({ idx }) => idx % STAR_GROUP_DELAYS.length === groupIdx),
);

export const StarfieldCanvas: React.FC = () => (
  <div className="pointer-events-none absolute inset-0 overflow-hidden opacity-90 [contain:layout_style_paint]" aria-hidden="true">
    {STAR_DOT_GROUPS.map((group, groupIdx) => (
      <div
        key={groupIdx}
        className="starfield-group absolute inset-0"
        style={{ animationDelay: STAR_GROUP_DELAYS[groupIdx] }}
      >
        {group.map(({ dot, idx }) => {
          const haloSize = dot.size * 3;
          return (
            <span
              key={idx}
              className={`absolute rounded-full ${idx % 2 === 1 ? 'hidden sm:block' : ''}`}
              style={{
                left: dot.left,
                top: dot.top,
                width: `${haloSize}px`,
                height: `${haloSize}px`,
                transform: 'translate(-50%, -50%)',
                background: `radial-gradient(circle, ${dot.color} 0%, ${dot.color} 32%, transparent 72%)`,
              }}
            />
          );
        })}
      </div>
    ))}
    <span
      className="shooting absolute top-0 left-0 h-[1px] w-[120px]"
      style={{
        background: 'linear-gradient(90deg, transparent, rgba(232, 164, 189, 0.9), rgba(255, 255, 255, 1))',
      }}
    />
  </div>
);

const BRAND_LETTERS = 'Tarokiki'.split('');

interface TarokikiWordmarkProps {
  animated?: boolean;
  className?: string;
}

export const TarokikiWordmark: React.FC<TarokikiWordmarkProps> = ({
  animated = false,
  className = '',
}) => (
  <span
    aria-label="Tarokiki"
    className={`font-display page-title inline-flex flex-nowrap items-baseline justify-center font-medium select-none ${className}`}
  >
    {BRAND_LETTERS.map((char, idx) => (
      <span
        key={`${char}-${idx}`}
        className={animated ? 'gate-letter inline-block' : 'inline-block'}
        style={{
          color: 'transparent',
          WebkitTextFillColor: 'transparent',
          backgroundImage:
            'linear-gradient(120deg, #b89ac4 0%, #e8a4bd 42%, #e8c898 72%, #b4d4e0 100%)',
          backgroundSize: `${BRAND_LETTERS.length * 100}% 100%`,
          backgroundPosition: `${(idx / (BRAND_LETTERS.length - 1)) * 100}% 50%`,
          WebkitBackgroundClip: 'text',
          backgroundClip: 'text',
          ...(animated ? { animationDelay: `${0.1 + idx * 0.085}s` } : {}),
        }}
      >
        {char}
      </span>
    ))}
  </span>
);

export const PoeticMotto: React.FC<{ className?: string }> = ({ className = '' }) => {
  const { isEn, t } = useLocale();
  const { motto } = t;

  return (
    <div className={`inline-flex max-w-full flex-col items-center ${className}`}>
      <div className="inline-flex max-w-full items-center justify-center px-0 py-1.5 sm:px-4">
        <p
          className={
            isEn
              ? 'font-display max-w-[92vw] text-center text-[clamp(0.96rem,3.6vw,1.3rem)] leading-relaxed tracking-[0.015em] text-[var(--color-ink)] italic sm:max-w-2xl sm:text-[1.4rem] md:max-w-3xl md:text-[1.6rem]'
              : 'font-editorial-cn flex flex-nowrap items-baseline justify-center whitespace-nowrap text-[clamp(0.78rem,3.6vw,1.125rem)] tracking-[0.06em] text-[var(--color-ink)] sm:text-2xl sm:tracking-[0.14em] md:text-[1.75rem]'
          }
        >
          <span>
            <span
              aria-hidden="true"
              className="mr-0.5 text-[1.08em] leading-none font-normal text-[var(--color-rose)] select-none"
            >
              {motto.openQuote}
            </span>
            {motto.part1Prefix}
            <span className="relative inline-block whitespace-nowrap px-0.5 font-semibold not-italic text-[#5b3d6e]">
              <span
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0.5 -z-10 h-2.5 rounded-full bg-gradient-to-r from-[var(--color-rose-soft)]/75 via-[var(--color-blush)] to-[var(--color-gold)]/45"
              />
              {motto.part1Highlight}
            </span>
            {motto.part1Suffix}
            <span className="mx-0.5 text-[var(--color-rose)]">{motto.separator}</span>
          </span>
          {isEn && <br />}
          <span>
            {motto.part2Prefix}
            <span className="relative inline-block whitespace-nowrap px-0.5 font-semibold text-[#6b4260]">
              <span
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0.5 -z-10 h-2.5 rounded-full bg-gradient-to-r from-[var(--color-gold)]/40 via-[var(--color-rose-soft)]/70 to-[var(--color-violet-soft)]/60"
              />
              {motto.part2Highlight}
            </span>
            {motto.part2Suffix}
            <span
              aria-hidden="true"
              className="ml-0.5 text-[1.08em] leading-none font-normal text-[var(--color-rose)] select-none"
            >
              {motto.closeQuote}
            </span>
          </span>
        </p>
      </div>

      {/* 极细星芒装饰底线 */}
      <div className="mt-1.5 flex items-center gap-2.5 opacity-80" aria-hidden="true">
        <span className="h-px w-10 bg-gradient-to-r from-transparent to-[var(--color-rose-soft)] sm:w-14" />
        <StarSparkle size={9} className="text-[var(--color-rose)]" />
        <span className="h-px w-10 bg-gradient-to-l from-transparent to-[var(--color-rose-soft)] sm:w-14" />
      </div>
    </div>
  );
};
