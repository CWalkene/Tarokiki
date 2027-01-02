import React from 'react';
import { resolveAsset } from '../../lib/assets';
import type { ManagedToolId } from '../../services/siteConfig';

export interface ToolCardTheme {
  isDark: boolean;
  cardClass: string;
  subtitleClass: string;
  titleClass: string;
}

const DARK_TOOLS = new Set<ManagedToolId>(['new-year-2027', 'ambient-noise', 'radix-lab']);

const THEME_MAP: Record<ManagedToolId, Omit<ToolCardTheme, 'isDark'>> = {
  'new-year-2027': {
    cardClass: 'tool-card--dark tool-card--new-year-2027',
    subtitleClass: 'text-[#e8e3d8]/88',
    titleClass: 'text-[#ffffff] group-hover:text-[#ffefc9]',
  },
  'merge-tarokiki': {
    cardClass: 'tool-card--light tool-card--merge-tarokiki',
    subtitleClass: 'text-[var(--color-rose-deep)]/90',
    titleClass: 'text-[var(--color-ink)] group-hover:text-[var(--color-rose-deep)]',
  },
  'phoebe-sweeper': {
    cardClass: 'tool-card--light tool-card--phoebe-sweeper',
    subtitleClass: 'text-[#a56f89]/92',
    titleClass: 'text-[var(--color-ink)] group-hover:text-[#a85579]',
  },
  'phoebe-pinball': {
    cardClass: 'tool-card--light tool-card--phoebe-pinball',
    subtitleClass: 'text-[var(--color-rose-deep)]/90',
    titleClass: 'text-[var(--color-ink)] group-hover:text-[var(--color-rose-deep)]',
  },
  'receipt-printer': {
    cardClass: 'tool-card--light tool-card--receipt-printer',
    subtitleClass: 'text-[#8c6449]/90',
    titleClass: 'text-[#3c2d25] group-hover:text-[#8c4f3e]',
  },
  'feiba-pomodoro': {
    cardClass: 'tool-card--light tool-card--feiba-pomodoro',
    subtitleClass: 'text-[#c46458]/92',
    titleClass: 'text-[#3f282a] group-hover:text-[#c2544a]',
  },
  'ambient-noise': {
    cardClass: 'tool-card--dark tool-card--ambient-noise',
    subtitleClass: 'text-[#f2c8aa]/92',
    titleClass: 'text-[#faf5f2] group-hover:text-[#ffd8b8]',
  },
  'radix-lab': {
    cardClass: 'tool-card--dark tool-card--radix-lab',
    subtitleClass: 'text-[#b2e4f4]/92',
    titleClass: 'text-[#f7f6fc] group-hover:text-[#d5f4ff]',
  },
  'answers-book': {
    cardClass: 'tool-card--light tool-card--answers-book',
    subtitleClass: 'text-[#9b6a7c]/92',
    titleClass: 'text-[#3d2a4d] group-hover:text-[#8c4f72]',
  },
};

export function getToolCardTheme(toolId: ManagedToolId): ToolCardTheme {
  return {
    isDark: DARK_TOOLS.has(toolId),
    ...THEME_MAP[toolId],
  };
}

// 统一在卡片内层裁切特征背景，避免裁掉外层顶部溢出的 Featured / 维护中徽章
export const ToolCardBackdrop: React.FC<{ toolId: ManagedToolId }> = ({ toolId }) => {
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]"
    >
      {toolId === 'new-year-2027' && <NewYearBackdrop />}
      {toolId === 'merge-tarokiki' && <MergeBackdrop />}
      {toolId === 'phoebe-sweeper' && <SweeperBackdrop />}
      {toolId === 'phoebe-pinball' && <PinballBackdrop />}
      {toolId === 'receipt-printer' && <ReceiptBackdrop />}
      {toolId === 'feiba-pomodoro' && <PomodoroBackdrop />}
      {toolId === 'ambient-noise' && <AmbientBackdrop />}
      {toolId === 'radix-lab' && <RadixBackdrop />}
      {toolId === 'answers-book' && <AnswersBookBackdrop />}
    </span>
  );
};

const NewYearBackdrop: React.FC = () => (
  <>
    <span className="tool-card-bg--new-year-2027 absolute inset-0" />
    {/* 纯黑夜空：银河微尘、流星尾迹、星晕与纤细星芒 */}
    <svg
      viewBox="0 0 360 100"
      preserveAspectRatio="xMaxYMid slice"
      className="tool-card-motif tool-card-motif--stars absolute inset-0 h-full w-full opacity-95"
    >
      <defs>
        <radialGradient id="ny-star-glow-warm" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fff4d8" stopOpacity="0.95" />
          <stop offset="28%" stopColor="#f5d39b" stopOpacity="0.34" />
          <stop offset="100%" stopColor="#f5d39b" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="ny-star-glow-cool" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
          <stop offset="30%" stopColor="#c9dcff" stopOpacity="0.32" />
          <stop offset="100%" stopColor="#c9dcff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="ny-meteor-trail" x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="72%" stopColor="#d8e6ff" stopOpacity="0.3" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0.92" />
        </linearGradient>
      </defs>

      {/* 极细星轨弧线 */}
      <circle cx="330" cy="96" r="64" fill="none" stroke="#fff6e6" strokeOpacity="0.09" strokeWidth="0.8" />
      <circle cx="330" cy="96" r="92" fill="none" stroke="#cddcff" strokeOpacity="0.065" strokeWidth="0.8" strokeDasharray="2 6" />

      {/* 优雅流星 */}
      <line x1="252" y1="32" x2="296" y2="12" stroke="url(#ny-meteor-trail)" strokeWidth="1.05" strokeLinecap="round" />
      <circle cx="296" cy="12" r="2.2" fill="url(#ny-star-glow-cool)" />
      <circle cx="296" cy="12" r="0.9" fill="#ffffff" />

      {/* 刊物年份水印 */}
      <text
        x="342"
        y="76"
        textAnchor="end"
        fill="#fff8eb"
        fillOpacity="0.075"
        fontFamily="Playfair Display, Georgia, serif"
        fontStyle="italic"
        fontWeight="600"
        fontSize="52"
        letterSpacing="2"
      >
        2027
      </text>

      {/* 细密星尘（远景银白微点） */}
      <circle cx="152" cy="18" r="0.6" fill="#ffffff" fillOpacity="0.35" />
      <circle cx="168" cy="76" r="0.7" fill="#d9e5ff" fillOpacity="0.32" />
      <circle cx="182" cy="40" r="0.65" fill="#ffffff" fillOpacity="0.4" />
      <circle cx="196" cy="22" r="0.75" fill="#fff2d8" fillOpacity="0.38" />
      <circle cx="204" cy="64" r="0.6" fill="#ffffff" fillOpacity="0.3" />
      <circle cx="212" cy="84" r="0.7" fill="#cddcff" fillOpacity="0.42" />
      <circle cx="220" cy="48" r="0.85" fill="#ffffff" fillOpacity="0.46" />
      <circle cx="226" cy="14" r="0.65" fill="#d9e5ff" fillOpacity="0.38" />
      <circle cx="234" cy="72" r="0.75" fill="#ffffff" fillOpacity="0.52" />
      <circle cx="242" cy="56" r="0.55" fill="#fff2d8" fillOpacity="0.38" />
      <circle cx="250" cy="19" r="0.9" fill="#ffffff" fillOpacity="0.55" />
      <circle cx="264" cy="42" r="0.6" fill="#d9e5ff" fillOpacity="0.44" />
      <circle cx="272" cy="12" r="0.7" fill="#ffffff" fillOpacity="0.46" />
      <circle cx="282" cy="56" r="0.8" fill="#ffe9c2" fillOpacity="0.5" />
      <circle cx="288" cy="30" r="0.6" fill="#ffffff" fillOpacity="0.38" />
      <circle cx="294" cy="86" r="0.75" fill="#cddcff" fillOpacity="0.46" />
      <circle cx="308" cy="46" r="0.85" fill="#ffffff" fillOpacity="0.58" />
      <circle cx="316" cy="20" r="0.65" fill="#fff2d8" fillOpacity="0.45" />
      <circle cx="322" cy="66" r="0.6" fill="#ffffff" fillOpacity="0.42" />
      <circle cx="330" cy="10" r="0.9" fill="#ffffff" fillOpacity="0.62" />
      <circle cx="338" cy="36" r="0.75" fill="#d9e5ff" fillOpacity="0.54" />
      <circle cx="348" cy="22" r="0.65" fill="#ffffff" fillOpacity="0.5" />
      <circle cx="352" cy="58" r="0.8" fill="#ffe8c4" fillOpacity="0.56" />
      <circle cx="344" cy="88" r="0.65" fill="#ffffff" fillOpacity="0.42" />

      {/* 中景微光主星（柔光晕） */}
      <circle cx="238" cy="31" r="7" fill="url(#ny-star-glow-warm)" />
      <path d="M238 22 L238.9 29.8 L246.5 31 L238.9 32.2 L238 40 L237.1 32.2 L229.5 31 L237.1 29.8 Z" fill="#fff6e2" />

      <circle cx="319" cy="33" r="6" fill="url(#ny-star-glow-cool)" />
      <path d="M319 25.5 L319.8 32 L326 33 L319.8 34 L319 40.5 L318.2 34 L312 33 L318.2 32 Z" fill="#f7faff" />

      <circle cx="268" cy="70" r="5" fill="url(#ny-star-glow-warm)" />
      <path d="M268 64 L268.65 69.2 L273.5 70 L268.65 70.8 L268 76 L267.35 70.8 L262.5 70 L267.35 69.2 Z" fill="#ffe8c2" fillOpacity="0.92" />

      <circle cx="206" cy="32" r="3.5" fill="url(#ny-star-glow-cool)" />
      <circle cx="206" cy="32" r="1.05" fill="#ffffff" fillOpacity="0.88" />
    </svg>
    <span className="absolute inset-y-0 left-0 w-[56%] bg-gradient-to-r from-[#020204]/90 via-[#030307]/48 to-transparent" />
  </>
);

const MergeBackdrop: React.FC = () => (
  <>
    <span className="tool-card-bg--merge-tarokiki absolute inset-0" />
    <span className="tool-card-motif tool-card-motif--bubbles absolute inset-0">
      {/* 顶部虚线落球引导线 */}
      <svg viewBox="0 0 360 100" preserveAspectRatio="xMaxYMid slice" className="absolute inset-0 h-full w-full">
        <line x1="258" y1="0" x2="258" y2="86" stroke="#c97595" strokeOpacity="0.18" strokeWidth="1" strokeDasharray="3 4" />
        {/* 柔和糖果色浮泡 */}
        <circle cx="204" cy="24" r="10" fill="#f5c79e" fillOpacity="0.34" />
        <circle cx="201" cy="20" r="2.6" fill="#ffffff" fillOpacity="0.6" />
        <circle cx="222" cy="78" r="13" fill="#b7dfb9" fillOpacity="0.32" />
        <circle cx="218" cy="73" r="3.2" fill="#ffffff" fillOpacity="0.58" />
        <circle cx="258" cy="14" r="8" fill="#f2d98e" fillOpacity="0.38" />
        <circle cx="255.5" cy="11.5" r="2" fill="#ffffff" fillOpacity="0.62" />
        <circle cx="332" cy="16" r="15" fill="#f3b7c8" fillOpacity="0.28" />
        <circle cx="327" cy="10" r="3.8" fill="#ffffff" fillOpacity="0.55" />
      </svg>
      {/* 三枚低饱和真实球体叠层 */}
      <img
        src={resolveAsset('images/merge-tarokiki/5.webp')}
        alt=""
        loading="lazy"
        decoding="async"
        className="absolute right-[78px] -bottom-3 h-11 w-11 rounded-full object-cover opacity-[0.38] ring-2 ring-[#a9cde8]/75 shadow-[0_4px_12px_-4px_rgba(94,153,209,0.35)]"
      />
      <img
        src={resolveAsset('images/merge-tarokiki/1.webp')}
        alt=""
        loading="lazy"
        decoding="async"
        className="absolute right-[52px] top-2.5 h-7 w-7 rounded-full object-cover opacity-[0.34] ring-2 ring-[#f3b7c8]/80 shadow-[0_3px_8px_-3px_rgba(222,125,157,0.35)]"
      />
      <img
        src={resolveAsset('images/merge-tarokiki/9.webp')}
        alt=""
        loading="lazy"
        decoding="async"
        className="absolute -right-2.5 -bottom-3.5 h-[62px] w-[62px] rounded-full object-cover opacity-[0.42] ring-[2.5px] ring-[#cbb7e6]/85 shadow-[0_6px_16px_-4px_rgba(148,116,199,0.36)]"
      />
    </span>
    {/* 左侧文字区轻度提亮遮罩 */}
    <span className="absolute inset-0 bg-gradient-to-r from-[#fffdf9]/90 via-[#fff9f9]/68 to-[#fdf3f7]/28" />
  </>
);

const SweeperBackdrop: React.FC = () => (
  <>
    <span className="tool-card-sweeper-grid absolute -inset-4 origin-right rotate-[-8deg] opacity-95" />
    {/* 数字提示与小红旗细节 */}
    <svg
      viewBox="0 0 360 100"
      preserveAspectRatio="xMaxYMid slice"
      className="tool-card-motif absolute inset-0 h-full w-full"
    >
      <g transform="rotate(-8 280 50)" opacity="0.58">
        <rect x="218" y="18" width="22" height="22" rx="3" fill="#fcf8f4" fillOpacity="0.82" stroke="#d6c2cc" strokeOpacity="0.45" />
        <text x="229" y="34" textAnchor="middle" fill="#6b8fd6" fontSize="13" fontWeight="700" fontFamily="ui-rounded, system-ui, sans-serif">1</text>

        <rect x="240" y="40" width="22" height="22" rx="3" fill="#fcf8f4" fillOpacity="0.78" stroke="#d6c2cc" strokeOpacity="0.45" />
        <text x="251" y="56" textAnchor="middle" fill="#5da678" fontSize="13" fontWeight="700" fontFamily="ui-rounded, system-ui, sans-serif">2</text>

        <rect x="262" y="18" width="22" height="22" rx="3" fill="#ffe7ef" fillOpacity="0.78" stroke="#df9cb5" strokeOpacity="0.52" />
        <path d="M270 34 V23 L278 26.5 L270 30" fill="#d4638c" stroke="#a84369" strokeWidth="1" strokeLinejoin="round" />
      </g>
    </svg>
    <img
      src={resolveAsset('images/phoebe-chibi.webp')}
      alt=""
      loading="lazy"
      decoding="async"
      className="tool-card-motif tool-card-motif--peek absolute right-1 -bottom-5 h-[76px] w-[76px] object-contain opacity-[0.42] drop-shadow-[0_4px_10px_rgba(164,120,140,0.22)]"
    />
    <span className="absolute inset-0 bg-gradient-to-r from-[#fffdfd]/92 via-[#fcf6f8]/62 to-transparent" />
  </>
);

const PinballBackdrop: React.FC = () => (
  <>
    <span className="tool-card-bg--phoebe-pinball absolute inset-0" />
    <svg
      viewBox="0 0 360 100"
      preserveAspectRatio="xMaxYMid slice"
      className="tool-card-motif tool-card-motif--pinball absolute inset-0 h-full w-full"
    >
      {/* 拱形球台外轨与同心纹 */}
      <circle cx="308" cy="64" r="66" fill="none" stroke="#c97595" strokeOpacity="0.16" strokeWidth="1.2" />
      <circle cx="308" cy="64" r="46" fill="none" stroke="#c97595" strokeOpacity="0.13" strokeWidth="1" />
      <circle cx="308" cy="64" r="26" fill="none" stroke="#b89ac4" strokeOpacity="0.16" strokeWidth="1" />
      {/* 弹珠轨迹虚线 */}
      <path
        d="M214 78 Q248 20 296 28 T344 52"
        fill="none"
        stroke="#d892ad"
        strokeOpacity="0.34"
        strokeWidth="1.4"
        strokeDasharray="3 4"
        strokeLinecap="round"
      />
      {/* 三个复古 Bumper 圆钮 */}
      <circle cx="248" cy="30" r="11" fill="#ffffff" fillOpacity="0.72" stroke="#e8a4bd" strokeOpacity="0.65" strokeWidth="2" />
      <circle cx="248" cy="30" r="5" fill="#e8a4bd" fillOpacity="0.58" />
      <circle cx="298" cy="24" r="9" fill="#fff8e8" fillOpacity="0.78" stroke="#e8c898" strokeOpacity="0.8" strokeWidth="1.8" />
      <circle cx="298" cy="24" r="4" fill="#dfab5c" fillOpacity="0.68" />
      <circle cx="272" cy="72" r="10" fill="#f7f0fb" fillOpacity="0.78" stroke="#b89ac4" strokeOpacity="0.65" strokeWidth="1.8" />
      <circle cx="272" cy="72" r="4.2" fill="#a280bc" fillOpacity="0.55" />
      {/* 底部档板剪影 */}
      <line x1="292" y1="82" x2="318" y2="91" stroke="#c97595" strokeOpacity="0.32" strokeWidth="4.5" strokeLinecap="round" />
      <line x1="354" y1="82" x2="328" y2="91" stroke="#c97595" strokeOpacity="0.32" strokeWidth="4.5" strokeLinecap="round" />
      {/* 复古倍率印章 */}
      <g transform="rotate(-10 222 68)" opacity="0.48">
        <circle cx="222" cy="68" r="16" fill="#fff8eb" fillOpacity="0.65" stroke="#d8a64e" strokeWidth="1.2" />
        <text x="222" y="73" textAnchor="middle" fill="#a56c1f" fontFamily="Playfair Display, Georgia, serif" fontWeight="700" fontSize="13">×2</text>
      </g>
    </svg>
    <span className="absolute inset-0 bg-gradient-to-r from-[#fff9fb]/90 via-[#fcf2f6]/58 to-transparent" />
  </>
);

const ReceiptBackdrop: React.FC = () => (
  <>
    <span className="tool-card-receipt-grain absolute inset-0" />
    {/* 倾斜迷你小票残影、锯齿撕线与条形码 */}
    <svg
      viewBox="0 0 360 100"
      preserveAspectRatio="xMaxYMid slice"
      className="tool-card-motif tool-card-motif--receipt absolute inset-0 h-full w-full"
    >
      {/* 纵向虚线撕纸线 */}
      <line x1="274" y1="0" x2="274" y2="100" stroke="#8c6d53" strokeOpacity="0.2" strokeWidth="1" strokeDasharray="3 4" />
      {/* 票据微倾角角标 */}
      <g transform="rotate(4 316 54)">
        <rect x="282" y="10" width="66" height="84" rx="2" fill="#fffdf7" fillOpacity="0.72" stroke="#b99c7c" strokeOpacity="0.28" />
        <path
          d="M282 10 L287.5 6 L293 10 L298.5 6 L304 10 L309.5 6 L315 10 L320.5 6 L326 10 L331.5 6 L337 10 L342.5 6 L348 10"
          fill="#fffdf7"
          fillOpacity="0.72"
          stroke="#b99c7c"
          strokeOpacity="0.28"
          strokeWidth="0.9"
        />
        <text x="290" y="25" fill="#6b5242" fillOpacity="0.46" fontFamily="ui-monospace, Menlo, monospace" fontSize="6.5" letterSpacing="0.8">POS-88</text>
        <line x1="290" y1="30" x2="340" y2="30" stroke="#6b5242" strokeOpacity="0.22" strokeWidth="0.8" strokeDasharray="2 2" />
        <line x1="290" y1="38" x2="328" y2="38" stroke="#6b5242" strokeOpacity="0.18" strokeWidth="1.6" />
        <line x1="290" y1="44" x2="336" y2="44" stroke="#6b5242" strokeOpacity="0.14" strokeWidth="1.2" />
        <line x1="290" y1="50" x2="322" y2="50" stroke="#6b5242" strokeOpacity="0.14" strokeWidth="1.2" />
        {/* 极简条形码 */}
        <g fill="#4a372c" fillOpacity="0.28">
          <rect x="291" y="62" width="1.6" height="17" />
          <rect x="294.5" y="62" width="0.9" height="17" />
          <rect x="297" y="62" width="2.4" height="17" />
          <rect x="301" y="62" width="1.1" height="17" />
          <rect x="304" y="62" width="2.8" height="17" />
          <rect x="308.5" y="62" width="0.9" height="17" />
          <rect x="311.5" y="62" width="1.8" height="17" />
          <rect x="315" y="62" width="2.5" height="17" />
          <rect x="319.5" y="62" width="1" height="17" />
          <rect x="322" y="62" width="2.2" height="17" />
          <rect x="326" y="62" width="1.2" height="17" />
          <rect x="329" y="62" width="2.6" height="17" />
          <rect x="333.5" y="62" width="1" height="17" />
          <rect x="336" y="62" width="1.9" height="17" />
        </g>
        <text x="315" y="86" textAnchor="middle" fill="#6b5242" fillOpacity="0.38" fontFamily="ui-monospace, Menlo, monospace" fontSize="5.8" letterSpacing="1.2">NO.027</text>
      </g>
    </svg>
    <span className="absolute inset-0 bg-gradient-to-r from-[#fffdf8]/92 via-[#fbf4e7]/64 to-transparent" />
  </>
);

const POMODORO_TICKS = Array.from({ length: 24 }, (_, idx) => {
  const angleDeg = idx * 15;
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  const isMajor = idx % 3 === 0;
  const inner = isMajor ? 52 : 55;
  const outer = isMajor ? 61 : 59;
  return {
    idx,
    isMajor,
    x1: Math.cos(rad) * inner,
    y1: Math.sin(rad) * inner,
    x2: Math.cos(rad) * outer,
    y2: Math.sin(rad) * outer,
  };
});

const PomodoroBackdrop: React.FC = () => (
  <>
    <span className="tool-card-bg--feiba-pomodoro absolute inset-0" />
    {/* 右侧半露精密机械刻度表盘 */}
    <svg
      viewBox="0 0 360 100"
      preserveAspectRatio="xMaxYMid slice"
      className="absolute inset-0 h-full w-full"
    >
      <g className="tool-card-motif tool-card-motif--dial" style={{ transformOrigin: '322px 50px' }}>
        <g transform="translate(322 50)">
          <circle r="64" fill="none" stroke="#dc8b7b" strokeOpacity="0.16" strokeWidth="1" />
          <circle r="48" fill="none" stroke="#e49b8c" strokeOpacity="0.14" strokeWidth="5" />
          {/* 25 分钟柔和番茄弧 */}
          <path
            d="M 0 -48 A 48 48 0 0 1 41.57 24"
            fill="none"
            stroke="#e06f61"
            strokeOpacity="0.34"
            strokeWidth="5"
            strokeLinecap="round"
          />
          {POMODORO_TICKS.map((tick) => (
            <line
              key={tick.idx}
              x1={tick.x1}
              y1={tick.y1}
              x2={tick.x2}
              y2={tick.y2}
              stroke="#c9685c"
              strokeOpacity={tick.isMajor ? 0.36 : 0.18}
              strokeWidth={tick.isMajor ? 1.6 : 1}
              strokeLinecap="round"
            />
          ))}
          <circle cx="0" cy="-48" r="3" fill="#e06f61" fillOpacity="0.58" />
        </g>
      </g>
      <text
        x="248"
        y="80"
        textAnchor="end"
        fill="#c9685c"
        fillOpacity="0.16"
        fontFamily="ui-monospace, Menlo, monospace"
        fontSize="16"
        fontWeight="600"
        letterSpacing="1"
      >
        25:00
      </text>
    </svg>
    <img
      src={resolveAsset('images/feiba-chibi.webp')}
      alt=""
      loading="lazy"
      decoding="async"
      className="tool-card-motif tool-card-motif--peek absolute right-2 -bottom-5 h-[74px] w-[74px] object-contain opacity-[0.42] drop-shadow-[0_4px_10px_rgba(196,110,98,0.22)]"
    />
    <span className="absolute inset-0 bg-gradient-to-r from-[#fffbf7]/92 via-[#fdf2ea]/60 to-transparent" />
  </>
);

const AmbientBackdrop: React.FC = () => (
  <>
    <span className="tool-card-bg--ambient-noise absolute inset-0" />
    <span className="tool-card-ambient-grain absolute inset-0" />
    <svg
      viewBox="0 0 360 100"
      preserveAspectRatio="xMaxYMid slice"
      className="absolute inset-0 h-full w-full"
    >
      {/* 右侧黑胶同心纹与高光扇形 */}
      <g className="tool-card-motif tool-card-motif--vinyl" style={{ transformOrigin: '332px 54px' }}>
        <g transform="translate(332 54)">
          <circle r="76" fill="none" stroke="#f5d2b8" strokeOpacity="0.12" strokeWidth="1" />
          <circle r="66" fill="none" stroke="#f5d2b8" strokeOpacity="0.11" strokeWidth="0.9" />
          <circle r="56" fill="none" stroke="#f5d2b8" strokeOpacity="0.14" strokeWidth="1" />
          <circle r="46" fill="none" stroke="#f5d2b8" strokeOpacity="0.1" strokeWidth="0.9" />
          <circle r="36" fill="none" stroke="#f5d2b8" strokeOpacity="0.16" strokeWidth="1" />
          <circle r="24" fill="#d9895b" fillOpacity="0.18" stroke="#f5d2b8" strokeOpacity="0.24" strokeWidth="1" />
          <circle r="5" fill="#171115" stroke="#f5d2b8" strokeOpacity="0.3" strokeWidth="0.8" />
          <path d="M 0 0 L -56 -48 A 74 74 0 0 1 -28 -68 Z" fill="#fff0e2" fillOpacity="0.06" />
        </g>
      </g>
      {/* 轻柔氛围波纹 */}
      <path d="M186 58 Q208 44 230 58 T274 58" fill="none" stroke="#f2c8aa" strokeOpacity="0.2" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M196 68 Q218 56 240 68 T280 68" fill="none" stroke="#8fd0c0" strokeOpacity="0.16" strokeWidth="1" strokeLinecap="round" />
    </svg>
    <span className="absolute inset-y-0 left-0 w-[58%] bg-gradient-to-r from-[#100e15]/88 via-[#151017]/54 to-transparent" />
  </>
);

const RadixBackdrop: React.FC = () => (
  <>
    <span className="tool-card-bg--radix-lab absolute inset-0" />
    <span className="tool-card-radix-grid absolute inset-0" />
    <svg
      viewBox="0 0 360 100"
      preserveAspectRatio="xMaxYMid slice"
      className="tool-card-motif tool-card-motif--radix absolute inset-0 h-full w-full opacity-90"
    >
      {/* 棱镜斜线与等宽进制符号矩阵 */}
      <line x1="202" y1="98" x2="294" y2="0" stroke="#67e8f9" strokeOpacity="0.16" strokeWidth="1" />
      <line x1="268" y1="98" x2="360" y2="0" stroke="#efb1c9" strokeOpacity="0.16" strokeWidth="1" />
      <g fontFamily="ui-monospace, JetBrains Mono, Menlo, monospace" fontWeight="600">
        <text x="236" y="25" fill="#67e8f9" fillOpacity="0.24" fontSize="11">0b1011</text>
        <text x="296" y="22" fill="#c5a5df" fillOpacity="0.22" fontSize="10">0x24</text>
        <text x="218" y="54" fill="#c5a5df" fillOpacity="0.18" fontSize="12">BASE-36</text>
        <text x="344" y="58" textAnchor="end" fill="#efb1c9" fillOpacity="0.2" fontSize="22" letterSpacing="1">FF</text>
        <text x="242" y="84" fill="#67e8f9" fillOpacity="0.18" fontSize="10">0110</text>
        <text x="294" y="86" fill="#efb1c9" fillOpacity="0.2" fontSize="10">10 → 16</text>
      </g>
      <circle cx="268" cy="40" r="2.2" fill="#67e8f9" fillOpacity="0.55" />
      <circle cx="316" cy="70" r="2" fill="#efb1c9" fillOpacity="0.55" />
    </svg>
    <span className="absolute inset-y-0 left-0 w-[60%] bg-gradient-to-r from-[#0d0b19]/90 via-[#120e24]/56 to-transparent" />
  </>
);

const AnswersBookBackdrop: React.FC = () => (
  <>
    <span className="tool-card-bg--answers-book absolute inset-0" />
    <svg
      viewBox="0 0 360 100"
      preserveAspectRatio="xMaxYMid slice"
      className="tool-card-motif tool-card-motif--book absolute inset-0 h-full w-full"
    >
      <defs>
        <linearGradient id="ab-cover-grad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#5b3a60" stopOpacity="0.88" />
          <stop offset="100%" stopColor="#351f3b" stopOpacity="0.92" />
        </linearGradient>
      </defs>
      {/* 柔和星芒轨迹环 */}
      <circle cx="298" cy="52" r="54" fill="none" stroke="#c9a273" strokeOpacity="0.16" strokeWidth="0.9" strokeDasharray="2 5" />
      <circle cx="298" cy="52" r="38" fill="none" stroke="#c97595" strokeOpacity="0.14" strokeWidth="0.8" />
      {/* 倾斜精装小典籍 */}
      <g transform="rotate(-7 308 56)">
        {/* 底部叠纸厚度 */}
        <rect x="275" y="15" width="60" height="78" rx="4" fill="#f3e8d8" stroke="#cbb298" strokeOpacity="0.55" strokeWidth="0.8" />
        {/* 深梅子布面封面 */}
        <rect x="271" y="12" width="60" height="78" rx="4" fill="url(#ab-cover-grad)" />
        {/* 书脊高光与凹槽 */}
        <rect x="271" y="12" width="8" height="78" rx="2" fill="#221227" fillOpacity="0.35" />
        <line x1="281" y1="13" x2="281" y2="89" stroke="#f0d29c" strokeOpacity="0.28" strokeWidth="0.8" />
        {/* 烫金内框 */}
        <rect x="284" y="19" width="41" height="64" rx="2" fill="none" stroke="#f0d29c" strokeOpacity="0.55" strokeWidth="0.9" />
        {/* 中心星芒徽章 */}
        <path
          d="M304.5 36 L306.6 47.5 L318 49.5 L306.6 51.5 L304.5 63 L302.4 51.5 L291 49.5 L302.4 47.5 Z"
          fill="#f6e0b5"
          fillOpacity="0.88"
        />
        {/* 底部两行极细烫金字纹 */}
        <line x1="293" y1="70" x2="316" y2="70" stroke="#f0d29c" strokeOpacity="0.45" strokeWidth="1" strokeLinecap="round" />
        <line x1="297" y1="74.5" x2="312" y2="74.5" stroke="#f0d29c" strokeOpacity="0.3" strokeWidth="0.8" strokeLinecap="round" />
        {/* 丝带书签 */}
        <path d="M316 12 H322 V28 L319 25 L316 28 Z" fill="#c97595" fillOpacity="0.92" />
      </g>
      {/* 漂浮星尘 */}
      <circle cx="246" cy="24" r="1.4" fill="#d4a46a" fillOpacity="0.48" />
      <circle cx="256" cy="76" r="1.1" fill="#c97595" fillOpacity="0.42" />
    </svg>
    <span className="absolute inset-0 bg-gradient-to-r from-[#fffdf9]/92 via-[#fcf4ee]/66 to-transparent" />
  </>
);
