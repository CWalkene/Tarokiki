import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Megaphone, X } from 'lucide-react';
import { useLocale } from '../context/LocaleContext';
import { useSiteConfig } from '../utils/siteConfig';

const TONE_CLASS: Record<'rose' | 'gold' | 'sky', string> = {
  rose: 'border-[var(--color-rose)]/45 bg-[linear-gradient(90deg,rgba(255,244,248,0.92)_0%,rgba(255,251,247,0.9)_100%)] text-[var(--color-ink)]',
  gold: 'border-[#e6be73]/55 bg-[linear-gradient(90deg,rgba(255,248,232,0.94)_0%,rgba(255,252,246,0.9)_100%)] text-[#5e4017]',
  sky: 'border-[#9ec4d8]/55 bg-[linear-gradient(90deg,rgba(239,248,252,0.94)_0%,rgba(252,253,255,0.9)_100%)] text-[#294959]',
};

const ICON_TONE_CLASS: Record<'rose' | 'gold' | 'sky', string> = {
  rose: 'text-[var(--color-rose-deep)]',
  gold: 'text-[#b5741a]',
  sky: 'text-[#3c7a96]',
};

export const SiteAnnouncementBanner: React.FC = () => {
  const { isEn } = useLocale();
  const { announcement } = useSiteConfig();
  const [dismissedText, setDismissedText] = useState<string | null>(null);

  const message = (isEn ? announcement.en || announcement.zh : announcement.zh || announcement.en).trim();
  const linkLabel = (
    isEn ? announcement.linkLabelEn || announcement.linkLabelZh : announcement.linkLabelZh || announcement.linkLabelEn
  ).trim();
  const fingerprint = `${announcement.tone}:${message}:${announcement.link}`;

  if (!announcement.enabled || !message || dismissedText === fingerprint) {
    return null;
  }

  const isInternalLink = announcement.link.startsWith('/') && !announcement.link.startsWith('//');

  return (
    <div className="mx-auto mt-3 max-w-[1200px] pr-[max(1rem,env(safe-area-inset-right,0px))] pl-[max(1rem,env(safe-area-inset-left,0px))] md:mt-4 md:pr-[max(2rem,env(safe-area-inset-right,0px))] md:pl-[max(2rem,env(safe-area-inset-left,0px))]">
      <div
        role="status"
        className={`flex items-center gap-2.5 rounded-2xl border px-3.5 py-2 text-xs shadow-[0_10px_28px_-16px_rgba(148,96,118,0.28)] backdrop-blur-md sm:px-4 sm:py-2.5 sm:text-[13px] ${TONE_CLASS[announcement.tone]}`}
      >
        <Megaphone
          className={`h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4 ${ICON_TONE_CLASS[announcement.tone]}`}
          aria-hidden="true"
        />
        <p className="min-w-0 flex-1 leading-snug">
          <span>{message}</span>
          {announcement.link &&
            (isInternalLink ? (
              <Link
                to={announcement.link}
                className="ml-2 inline-flex items-center gap-0.5 font-semibold underline decoration-current/40 underline-offset-2 transition-opacity hover:opacity-80"
              >
                <span>{linkLabel || (isEn ? 'Learn more' : '查看详情')}</span>
                <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
              </Link>
            ) : (
              <a
                href={announcement.link}
                target="_blank"
                rel="noopener noreferrer"
                className="ml-2 inline-flex items-center gap-0.5 font-semibold underline decoration-current/40 underline-offset-2 transition-opacity hover:opacity-80"
              >
                <span>{linkLabel || (isEn ? 'Open link' : '前往查看')}</span>
                <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
              </a>
            ))}
        </p>
        <button
          type="button"
          onClick={() => setDismissedText(fingerprint)}
          aria-label={isEn ? 'Dismiss announcement' : '关闭公告'}
          className="inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full opacity-65 transition-opacity hover:bg-black/5 hover:opacity-100"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};
