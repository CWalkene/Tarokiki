import React, { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { NewYearCountdownTool } from '../features/new-year/NewYearCountdownTool';
import { useLocale } from '../context/LocaleContext';

export const NewYearCountdownPage: React.FC = () => {
  const { t } = useLocale();
  const pageRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const page = pageRef.current;
    if (!page) return;

    const preventSelection = (event: Event) => event.preventDefault();
    const clearSelection = () => window.getSelection()?.removeAllRanges();

    page.addEventListener('selectstart', preventSelection, true);
    page.addEventListener('dragstart', preventSelection, true);
    page.addEventListener('pointerdown', clearSelection, true);

    return () => {
      page.removeEventListener('selectstart', preventSelection, true);
      page.removeEventListener('dragstart', preventSelection, true);
      page.removeEventListener('pointerdown', clearSelection, true);
    };
  }, []);

  return (
    <div
      ref={pageRef}
      className="ny-countdown-page relative flex flex-1 flex-col pt-4 pb-[calc(4.75rem+env(safe-area-inset-bottom,0px))] md:pt-8 md:pb-10"
    >
      {/* 顶部返回工具列表导航 */}
      <div data-countdown-hideable="true" className="page-rise relative z-10 flex items-center">
        <Link
          to="/tools"
          data-portal-to="/tools"
          className="glass-card inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-medium text-[var(--color-ink-soft)] transition-all hover:-translate-x-0.5 hover:text-[var(--color-ink)] sm:text-[13px]"
        >
          <ArrowLeft className="h-3.5 w-3.5 text-[var(--color-rose)]" />
          <span>{t.common.backToTools}</span>
        </Link>
      </div>

      {/* 2027 新年倒计时与全屏烟花舞台 */}
      <NewYearCountdownTool />
    </div>
  );
};
