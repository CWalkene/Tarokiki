import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Pin } from 'lucide-react';
import { StarSparkle } from '../components/EditorialOrnaments';
import { useLocale } from '../context/LocaleContext';
import { useRadioActions } from '../context/RadioContext';
import { warmUpFireworkAudioFromUserGesture } from '../utils/fireworkAudio';
import { preloadRoute } from '../utils/routePreload';
import { useAdminSessionVerified } from '../utils/adminSession';
import { type ManagedToolId, useSiteConfig } from '../utils/siteConfig';

interface ToolCardItem {
  id: ManagedToolId;
  to: string;
  title: string;
  subtitle: string;
  usePortalTransition?: boolean;
}

export const ToolsPage: React.FC = () => {
  const { isEn, t } = useLocale();
  const { prepareFadeOut } = useRadioActions();
  const siteConfig = useSiteConfig();
  const isAdminVerified = useAdminSessionVerified();
  const canBypassMaintenance = import.meta.env.DEV || isAdminVerified;

  const toolCards = useMemo<ToolCardItem[]>(
    () => [
      {
        id: 'new-year-2027',
        to: '/tools/new-year-2027',
        title: t.tools.cards.newYear.title,
        subtitle: t.tools.cards.newYear.subtitle,
        usePortalTransition: true,
      },
      {
        id: 'merge-tarokiki',
        to: '/tools/merge-tarokiki',
        title: t.tools.cards.mergeTarokiki.title,
        subtitle: t.tools.cards.mergeTarokiki.subtitle,
      },
      {
        id: 'phoebe-sweeper',
        to: '/tools/phoebe-sweeper',
        title: t.tools.cards.phoebeSweeper.title,
        subtitle: t.tools.cards.phoebeSweeper.subtitle,
      },
      {
        id: 'phoebe-pinball',
        to: '/tools/phoebe-pinball',
        title: t.tools.cards.phoebePinball.title,
        subtitle: t.tools.cards.phoebePinball.subtitle,
      },
      {
        id: 'receipt-printer',
        to: '/tools/receipt-printer',
        title: t.tools.cards.receiptPrinter.title,
        subtitle: t.tools.cards.receiptPrinter.subtitle,
      },
      {
        id: 'feiba-pomodoro',
        to: '/tools/feiba-pomodoro',
        title: t.tools.cards.feibaPomodoro.title,
        subtitle: t.tools.cards.feibaPomodoro.subtitle,
      },
      {
        id: 'ambient-noise',
        to: '/tools/ambient-noise',
        title: t.tools.cards.ambientNoise.title,
        subtitle: t.tools.cards.ambientNoise.subtitle,
        usePortalTransition: true,
      },
      {
        id: 'radix-lab',
        to: '/tools/radix-lab',
        title: t.tools.cards.radixLab.title,
        subtitle: t.tools.cards.radixLab.subtitle,
        usePortalTransition: true,
      },
    ],
    [t],
  );

  const visibleTools = useMemo(() => {
    const orderMap = new Map<ManagedToolId, number>(
      siteConfig.toolOrder.map((id, index) => [id, index]),
    );
    return [...toolCards]
      .sort((a, b) => {
        const aPinned = siteConfig.tools[a.id]?.pinned ? 1 : 0;
        const bPinned = siteConfig.tools[b.id]?.pinned ? 1 : 0;
        if (aPinned !== bPinned) return bPinned - aPinned;
        return (
          (orderMap.get(a.id) ?? Number.MAX_SAFE_INTEGER) -
          (orderMap.get(b.id) ?? Number.MAX_SAFE_INTEGER)
        );
      })
      .filter((tool) => siteConfig.tools[tool.id]?.visible !== false);
  }, [siteConfig.toolOrder, siteConfig.tools, toolCards]);

  return (
    <div className="mt-10 md:mt-16">
      {/* 极简刊物页眉 */}
      <header className="page-rise max-w-3xl">
        <p className="eyebrow inline-flex items-center gap-2">
          <StarSparkle size={12} className="text-[var(--color-rose)]" />
          <span>{t.tools.eyebrow}</span>
        </p>
        <h1 className="font-display page-title mt-3 text-4xl font-medium text-[var(--color-ink)] md:text-6xl">
          {t.tools.title}
        </h1>
      </header>

      <div className="hairline my-8 md:my-10" />

      {/* 极简工具列表网格 */}
      <section aria-label={t.tools.listAriaLabel} className="page-rise-list grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {visibleTools.map((tool) => {
          const toolCfg = siteConfig.tools[tool.id];
          const isPinned = Boolean(toolCfg?.pinned);
          const inMaintenance = Boolean(toolCfg?.maintenance);
          const isLocked = inMaintenance && !canBypassMaintenance;

          // 固定外层容器承载入场动画，避免维护态 opacity-75 跳变及配置切换时重挂载重播动画
          return (
            <div key={tool.id} className="flex min-w-0">
              {isLocked ? (
                <div
                  aria-disabled="true"
                  className="glass-card relative flex w-full items-center justify-between gap-4 rounded-[1.5rem] px-6 py-5 opacity-75"
                >
                  <span className="absolute -top-2.5 left-5 inline-flex items-center gap-1 rounded-full border border-[#e6be73]/75 bg-[#fff8e8] px-2.5 py-0.5 text-[11px] font-medium tracking-wide text-[#9a6318]">
                    <span>{isEn ? 'Maintenance' : '维护中'}</span>
                  </span>
                  <div className="min-w-0">
                    <p className="font-script truncate text-[19px] leading-tight tracking-[0.04em] text-[var(--color-ink-soft)]">
                      {tool.subtitle}
                    </p>
                    <h2 className="font-countdown-num mt-1 truncate text-xl font-semibold tracking-wide text-[var(--color-ink)]/80">
                      {tool.title}
                    </h2>
                  </div>
                </div>
              ) : (
                <Link
                  to={tool.to}
                  data-portal-to={tool.usePortalTransition ? tool.to : undefined}
                  onClick={() => {
                    if (tool.id === 'new-year-2027') {
                      warmUpFireworkAudioFromUserGesture();
                      prepareFadeOut(true);
                    }
                  }}
                  onMouseEnter={() => void preloadRoute(tool.to)}
                  onFocus={() => void preloadRoute(tool.to)}
                  className={`glass-card group relative flex w-full items-center justify-between gap-4 rounded-[1.5rem] px-6 py-5 transition-all duration-300 hover:-translate-y-0.5 ${
                    inMaintenance
                      ? '!border !border-dashed !border-[#e6be73]/90 hover:shadow-[0_20px_44px_-20px_rgba(230,190,115,0.36)]'
                      : 'hover:shadow-[0_20px_44px_-20px_rgba(184,154,196,0.44)]'
                  } ${
                    !inMaintenance && isPinned ? '!border-2 !border-[var(--color-rose)]/85' : ''
                  }`}
                >
                  {inMaintenance ? (
                    <span className="absolute -top-2.5 left-5 inline-flex items-center gap-1 rounded-full border border-[#e6be73]/75 bg-[#fff8e8] px-2.5 py-0.5 text-[11px] font-medium tracking-wide text-[#9a6318]">
                      <span>{isEn ? 'Maintenance' : '维护中'}</span>
                    </span>
                  ) : (
                    isPinned && (
                      <span className="absolute -top-2.5 left-5 inline-flex items-center gap-1 rounded-full border border-[var(--color-rose)]/65 bg-[var(--color-cream)] px-2.5 py-0.5 text-[11px] font-medium tracking-wide text-[var(--color-rose-deep)]">
                        <Pin className="h-3 w-3 rotate-45" aria-hidden="true" />
                        <span>{t.tools.featuredBadge}</span>
                      </span>
                    )
                  )}
                  <div className="min-w-0">
                    <p
                      className={`font-script truncate text-[19px] leading-tight tracking-[0.04em] ${
                        inMaintenance ? 'text-[#9a6318]/80' : 'text-[var(--color-rose-deep)]/85'
                      }`}
                    >
                      {tool.subtitle}
                    </p>
                    <h2
                      className={`font-countdown-num mt-1 truncate text-xl font-semibold tracking-wide transition-colors ${
                        inMaintenance
                          ? 'text-[var(--color-ink)]/85 group-hover:text-[#9a6318]'
                          : 'text-[var(--color-ink)] group-hover:text-[var(--color-rose-deep)]'
                      }`}
                    >
                      {tool.title}
                    </h2>
                  </div>

                  <span
                    className={`inline-flex shrink-0 items-center gap-1 text-xs font-semibold ${
                      inMaintenance ? 'text-[#9a6318]' : 'text-[var(--color-rose-deep)]'
                    }`}
                  >
                    <span>{inMaintenance ? (isEn ? 'Test' : '测试进入') : t.tools.enterCta}</span>
                    <ArrowUpRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                  </span>
                </Link>
              )}
            </div>
          );
        })}
      </section>
    </div>
  );
};
