import React, { useEffect } from 'react';
import { ShieldAlert } from 'lucide-react';
import { StarSparkle } from './EditorialOrnaments';
import { useLocale } from '../context/LocaleContext';
import { useRadioActions, useRadioPlayback } from '../context/RadioContext';

interface SiteLockdownScreenProps {
  reasonZh: string;
  reasonEn: string;
}

export const SiteLockdownScreen: React.FC<SiteLockdownScreenProps> = ({ reasonZh, reasonEn }) => {
  const { isEn } = useLocale();
  const { isPlaying } = useRadioPlayback();
  const { togglePlay } = useRadioActions();

  useEffect(() => {
    if (isPlaying) {
      togglePlay(0);
    }
  }, [isPlaying, togglePlay]);

  const description = isEn
    ? reasonEn ||
      reasonZh ||
      'To keep everything safe and stable, public access is temporarily paused. Please check back later.'
    : reasonZh || reasonEn || '为保障站点稳定与安全，当前已临时关闭对外访问，请稍后再来。';

  return (
    <main
      role="alert"
      className="relative z-10 flex min-h-dvh items-center justify-center px-5 py-12"
    >
      <section className="glass-card page-rise w-full max-w-md rounded-[2rem] border border-[#e8c6cc]/80 p-8 text-center shadow-[0_28px_72px_-28px_rgba(145,58,76,0.28)] sm:p-10">
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border border-[#e8c6cc] bg-[#fff4f6] text-[#bf354c]">
          <ShieldAlert className="h-7 w-7" aria-hidden="true" />
        </div>

        <p className="eyebrow inline-flex items-center justify-center gap-1.5 text-[#a84356]">
          <StarSparkle size={11} className="text-[#d65e73]" />
          <span>{isEn ? 'Emergency Maintenance' : '紧急维护中'}</span>
        </p>

        <h1 className="font-display mt-3 text-2xl font-semibold tracking-wide text-[var(--color-ink)] sm:text-3xl">
          {isEn ? 'Site Temporarily Locked' : '站点暂时封锁维护中'}
        </h1>

        <p className="mt-4 text-sm leading-7 text-[var(--color-ink-soft)]">{description}</p>
      </section>
    </main>
  );
};
