import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Megaphone, X } from 'lucide-react';
import { useLocale } from '../context/LocaleContext';
import { useAnimatedMount } from '../hooks/useOverlay';
import { useSiteConfig, type AnnouncementTone } from '../utils/siteConfig';

const EXIT_MS = 380;

const TONE_CLASS: Record<AnnouncementTone, string> = {
  rose: 'border-[var(--color-rose)]/45 bg-[linear-gradient(90deg,rgba(255,244,248,0.92)_0%,rgba(255,251,247,0.9)_100%)] text-[var(--color-ink)]',
  gold: 'border-[#e6be73]/55 bg-[linear-gradient(90deg,rgba(255,248,232,0.94)_0%,rgba(255,252,246,0.9)_100%)] text-[#5e4017]',
  sky: 'border-[#9ec4d8]/55 bg-[linear-gradient(90deg,rgba(239,248,252,0.94)_0%,rgba(252,253,255,0.9)_100%)] text-[#294959]',
};

const ICON_TONE_CLASS: Record<AnnouncementTone, string> = {
  rose: 'text-[var(--color-rose-deep)]',
  gold: 'text-[#b5741a]',
  sky: 'text-[#3c7a96]',
};

interface AnnouncementSnapshot {
  tone: AnnouncementTone;
  message: string;
  link: string;
  linkLabel: string;
  fingerprint: string;
}

export const SiteAnnouncementBanner: React.FC = () => {
  const { isEn } = useLocale();
  const { announcement } = useSiteConfig();
  const [dismissedText, setDismissedText] = useState<string | null>(null);
  const lastSnapshotRef = useRef<AnnouncementSnapshot | null>(null);

  const message = (isEn ? announcement.en || announcement.zh : announcement.zh || announcement.en).trim();
  const linkLabel = (
    isEn ? announcement.linkLabelEn || announcement.linkLabelZh : announcement.linkLabelZh || announcement.linkLabelEn
  ).trim();
  const fingerprint = `${announcement.tone}:${message}:${announcement.link}`;

  const activeSnapshot: AnnouncementSnapshot | null =
    announcement.enabled && message && dismissedText !== fingerprint
      ? {
          tone: announcement.tone,
          message,
          link: announcement.link,
          linkLabel,
          fingerprint,
        }
      : null;

  if (activeSnapshot) {
    lastSnapshotRef.current = activeSnapshot;
  }

  const { mounted, visible } = useAnimatedMount(Boolean(activeSnapshot), {
    exitMs: EXIT_MS,
    doubleRaf: true,
  });

  const displayed = activeSnapshot ?? lastSnapshotRef.current;

  if (!mounted || !displayed) {
    return null;
  }

  const isInternalLink = displayed.link.startsWith('/') && !displayed.link.startsWith('//');
  const copyKey = `${displayed.tone}:${displayed.message}:${displayed.link}:${displayed.linkLabel}`;

  return (
    <div
      data-visible={visible ? 'true' : 'false'}
      aria-hidden={!visible || undefined}
      className="announcement-collapse mx-auto w-full max-w-[1200px] pr-[max(1rem,env(safe-area-inset-right,0px))] pl-[max(1rem,env(safe-area-inset-left,0px))] md:pr-[max(2rem,env(safe-area-inset-right,0px))] md:pl-[max(2rem,env(safe-area-inset-left,0px))]"
    >
      <div className="announcement-collapse-inner">
        <div
          role="status"
          data-tone={displayed.tone}
          className={`announcement-card flex items-center gap-2.5 rounded-2xl border px-3.5 py-2 text-xs shadow-[0_10px_28px_-16px_rgba(148,96,118,0.28)] backdrop-blur-md sm:gap-3 sm:px-4 sm:py-2.5 sm:text-[13px] ${TONE_CLASS[displayed.tone]}`}
        >
          <span className="announcement-badge" aria-hidden="true">
            <Megaphone
              className={`announcement-icon h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4 ${ICON_TONE_CLASS[displayed.tone]}`}
            />
          </span>
          <p key={copyKey} className="announcement-copy min-w-0 flex-1 leading-snug">
            <span>{displayed.message}</span>
            {displayed.link &&
              (isInternalLink ? (
                <Link
                  to={displayed.link}
                  className="announcement-link ml-2 inline-flex items-center gap-0.5 font-semibold"
                >
                  <span>{displayed.linkLabel || (isEn ? 'Learn more' : '查看详情')}</span>
                  <ArrowUpRight className="announcement-link-arrow h-3 w-3" aria-hidden="true" />
                </Link>
              ) : (
                <a
                  href={displayed.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="announcement-link ml-2 inline-flex items-center gap-0.5 font-semibold"
                >
                  <span>{displayed.linkLabel || (isEn ? 'Open link' : '前往查看')}</span>
                  <ArrowUpRight className="announcement-link-arrow h-3 w-3" aria-hidden="true" />
                </a>
              ))}
          </p>
          <button
            type="button"
            onClick={() => setDismissedText(displayed.fingerprint)}
            aria-label={isEn ? 'Dismiss announcement' : '关闭公告'}
            className="announcement-close inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full opacity-65"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
};
