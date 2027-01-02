import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowLeft, Wrench } from 'lucide-react';
import { useLocale } from '../context/LocaleContext';
import { isGameRoute, resolveRouteTheme } from '../utils/routeTheme';
import { StarSparkle } from './EditorialOrnaments';

export const ToolMaintenanceScreen: React.FC = () => {
  const { pathname } = useLocation();
  const { t } = useLocale();
  const routeTheme = resolveRouteTheme(pathname);
  const isDarkTheme = routeTheme === 'tools' || routeTheme === 'ambient';

  return (
    <div
      role="alert"
      className="flex min-h-[60dvh] flex-1 items-center justify-center px-1 py-12"
    >
      <section
        className={`glass-card page-rise w-full max-w-md rounded-[2rem] border p-8 text-center sm:p-10 ${
          isDarkTheme
            ? 'border-[#e6be73]/30 shadow-[0_28px_72px_-28px_rgba(2,1,10,0.72)]'
            : 'border-[#e6be73]/60 shadow-[0_28px_72px_-28px_rgba(154,99,24,0.22)]'
        }`}
      >
        <div
          className={`mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border ${
            isDarkTheme
              ? 'border-[#e6be73]/40 bg-[#e6be73]/12 text-[#f3ce85]'
              : 'border-[#e6be73]/75 bg-[#fff8e8] text-[#9a6318]'
          }`}
        >
          <Wrench className="h-7 w-7" aria-hidden="true" />
        </div>

        <p
          className={`eyebrow inline-flex items-center justify-center gap-1.5 ${
            isDarkTheme ? 'text-[#f0ca7d]' : 'text-[#9a6318]'
          }`}
        >
          <StarSparkle size={11} className={isDarkTheme ? 'text-[#f3ce85]' : 'text-[#c99234]'} />
          <span>{t.toolMaintenance.eyebrow}</span>
        </p>

        <h1 className="font-display mt-3 text-2xl font-semibold tracking-wide text-[var(--color-ink)] sm:text-3xl">
          {t.toolMaintenance.title}
        </h1>

        <p className="mt-4 text-sm leading-7 text-[var(--color-ink-soft)]">
          {t.toolMaintenance.description}
        </p>

        <Link
          to={isGameRoute(pathname) ? '/games' : '/tools'}
          className="mt-7 inline-flex items-center gap-2 rounded-full bg-[linear-gradient(135deg,#e8a4bd_0%,#c97595_100%)] px-6 py-2.5 text-sm font-semibold text-white shadow-[0_12px_24px_-10px_rgba(201,117,149,0.55)] transition-transform hover:-translate-y-0.5"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>{isGameRoute(pathname) ? t.nav.games : t.common.backToTools}</span>
        </Link>
      </section>
    </div>
  );
};
