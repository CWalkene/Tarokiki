import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { StarSparkle } from '../components/EditorialOrnaments';
import { useRadioActions } from '../context/RadioContext';
import { warmUpFireworkAudioFromUserGesture } from '../utils/fireworkAudio';
import { preloadRoute } from '../utils/routePreload';

interface ToolCardItem {
  id: string;
  to: string;
  title: string;
  subtitle: string;
}

const TOOL_CARDS: ToolCardItem[] = [
  {
    id: 'ambient-noise',
    to: '/tools/ambient-noise',
    title: '氛围白噪音',
    subtitle: 'Ambient Soundscape',
  },
  {
    id: 'new-year-2027',
    to: '/tools/new-year-2027',
    title: '2027 新年倒计时',
    subtitle: 'New Year Countdown',
  },
];

export const ToolsPage: React.FC = () => {
  const { prepareFadeOut } = useRadioActions();

  return (
    <div className="mt-10 md:mt-16">
      {/* 极简刊物页眉 */}
      <header className="fade-up max-w-3xl">
        <p className="eyebrow inline-flex items-center gap-2">
          <StarSparkle size={12} className="text-[var(--color-rose)]" />
          <span>Tools · 工具</span>
        </p>
        <h1 className="font-display page-title mt-3 text-4xl font-medium text-[var(--color-ink)] md:text-6xl">
          工具集
        </h1>
      </header>

      <div className="hairline my-8 md:my-10" />

      {/* 极简工具列表网格 */}
      <section aria-label="工具列表" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {TOOL_CARDS.map((tool) => (
          <Link
            key={tool.id}
            to={tool.to}
            data-portal-to={tool.to}
            onClick={() => {
              if (tool.id === 'new-year-2027') {
                warmUpFireworkAudioFromUserGesture();
                prepareFadeOut(true);
              }
            }}
            onMouseEnter={() => void preloadRoute(tool.to)}
            onFocus={() => void preloadRoute(tool.to)}
            className="glass-card group fade-up flex items-center justify-between gap-4 rounded-[1.5rem] px-6 py-5 transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_20px_44px_-20px_rgba(184,154,196,0.44)]"
          >
            <div className="min-w-0">
              <p className="text-[11px] font-medium tracking-wider text-[var(--color-ink-mute)] uppercase">
                {tool.subtitle}
              </p>
              <h2 className="font-countdown-num mt-1 truncate text-xl font-semibold tracking-wide text-[var(--color-ink)] transition-colors group-hover:text-[var(--color-rose-deep)]">
                {tool.title}
              </h2>
            </div>

            <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[var(--color-rose-deep)]">
              <span>进入</span>
              <ArrowUpRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </span>
          </Link>
        ))}
      </section>
    </div>
  );
};
