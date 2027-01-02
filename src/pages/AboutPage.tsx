import React, { useMemo } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { StarSparkle } from '../components/ui/EditorialOrnaments';
import { useLocale } from '../context/LocaleContext';
import { getMilestones, getOfficialPlatforms, getProfileFacts } from '../data/siteData';
import { resolveAsset } from '../lib/assets';

function renderWithNoWrapBookTitles(text: string): React.ReactNode {
  const parts = text.split(/(《[^》]+》)/g);
  return parts.map((part, idx) =>
    part.startsWith('《') && part.endsWith('》') ? (
      <span key={idx} className="whitespace-nowrap">
        {part}
      </span>
    ) : (
      part
    ),
  );
}

export const AboutPage: React.FC = () => {
  const { locale, t } = useLocale();
  const profileFacts = useMemo(() => getProfileFacts(locale), [locale]);
  const milestones = useMemo(() => getMilestones(locale), [locale]);
  const officialPlatforms = useMemo(() => getOfficialPlatforms(locale), [locale]);

  return (
    <div className="mt-10 md:mt-16">
      {/* 刊物式页眉与代表签名 */}
      <header className="page-rise flex flex-col items-start gap-6 sm:flex-row sm:items-center sm:gap-9">
        <div className="relative shrink-0">
          <div
            data-tarokiki-avatar="true"
            data-pet-perch="avatar"
            className="rounded-full bg-gradient-to-tr from-[var(--color-rose)] via-[var(--color-violet-soft)] to-[var(--color-gold)] p-[3.5px] shadow-[0_14px_36px_-10px_rgba(184,154,196,0.52)]"
          >
            <div className="h-28 w-28 overflow-hidden rounded-full ring-2 ring-white md:h-36 md:w-36">
              <img
                src={resolveAsset('images/avatar.webp')}
                alt="Tarokiki"
                width={144}
                height={144}
                fetchPriority="high"
                className="h-full w-full object-cover object-[50%_22%]"
              />
            </div>
          </div>
          <StarSparkle
            size={15}
            className="twinkle absolute -top-1 -right-1 text-[var(--color-rose)]"
          />
        </div>

        <div className="max-w-3xl">
          <p className="eyebrow inline-flex items-center gap-2">
            <StarSparkle size={12} className="text-[var(--color-rose)]" />
            <span>{t.about.eyebrow}</span>
          </p>
          <h1 className="font-display page-title mt-3 text-4xl font-medium text-[var(--color-ink)] md:text-6xl">
            {t.about.title}
          </h1>
          <p className="font-display mt-4 text-2xl text-[var(--color-ink-soft)] italic md:text-3xl">
            {t.about.tagline}
          </p>
        </div>
      </header>

      <div className="hairline my-10" />

      {/* 故事（首字下沉）+ 结构化档案卡 */}
      <section className="page-rise-list grid items-start gap-8 md:grid-cols-12 md:gap-10">
        <article className="glass-card-warm rounded-[2.5rem] p-8 md:col-span-7 md:p-12">
          <p className="script text-xl text-[var(--color-rose)]">{t.about.storyEyebrow}</p>
          <h2 className="font-display mt-1 text-3xl font-medium text-[var(--color-ink)]">
            {t.about.storyTitle}
          </h2>

          <div className="mt-6 space-y-5 text-sm leading-[1.85] text-[var(--color-ink-soft)] md:text-base">
            {t.about.storyParagraphs.map((paragraph, idx) => (
              <p
                key={idx}
                className={
                  idx === 0
                    ? 'first-letter:font-display first-letter:float-left first-letter:mt-1 first-letter:mr-3 first-letter:text-6xl first-letter:leading-none first-letter:font-medium first-letter:text-[var(--color-rose)]'
                    : undefined
                }
              >
                {paragraph}
              </p>
            ))}
          </div>
        </article>

        <aside className="glass-card rounded-[2.5rem] p-8 md:col-span-5 md:p-10">
          <p className="script text-xl text-[var(--color-rose)]">{t.about.factsEyebrow}</p>
          <h2 className="font-display mt-1 text-3xl font-medium text-[var(--color-ink)]">
            {t.about.factsTitle}
          </h2>

          <dl className="mt-6 divide-y divide-[var(--color-line)]">
            {profileFacts.map((fact) => (
              <div key={fact.label} className="py-4 first:pt-0 last:pb-0">
                <dt className="text-xs font-medium tracking-wider text-[var(--color-ink-mute)]">
                  {fact.label}
                </dt>
                <dd className="mt-1.5 text-sm font-medium text-[var(--color-ink)] md:text-base">
                  {fact.value}
                </dd>
              </div>
            ))}
          </dl>
        </aside>
      </section>

      {/* 音乐旅程时间线 */}
      <section className="page-rise mt-20 [--page-rise-delay:280ms]">
        <p className="script text-xl text-[var(--color-rose)]">{t.about.timelineEyebrow}</p>
        <h2 className="font-display mt-1 text-3xl font-medium text-[var(--color-ink)]">
          {t.about.timelineTitle}
        </h2>

        <ol className="relative mt-8 space-y-6 border-l border-[var(--color-line)] pl-7">
          {milestones.map((item) => (
            <li key={`${item.date}-${item.title}`} className="relative">
              <span
                aria-hidden="true"
                className="absolute top-1.5 -left-[2.15rem] h-3 w-3 rounded-full border-2 border-white bg-[var(--color-rose)] shadow-sm"
              />
              <p className="text-xs font-semibold tracking-wider text-[var(--color-rose-deep)] tabular-nums">
                {item.date}
              </p>
              <h3 className="font-display mt-1 text-lg font-medium text-[var(--color-ink)] md:text-xl">
                {renderWithNoWrapBookTitles(item.title)}
              </h3>
              {item.detail && (
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--color-ink-soft)] md:text-sm">
                  {renderWithNoWrapBookTitles(item.detail)}
                </p>
              )}
            </li>
          ))}
        </ol>
      </section>

      {/* 外部收听与关注导航 */}
      <section className="page-rise mt-20 [--page-rise-delay:350ms]">
        <p className="script text-xl text-[var(--color-rose)]">{t.about.channelsEyebrow}</p>
        <h2 className="font-display mt-1 text-3xl font-medium text-[var(--color-ink)]">
          {t.about.channelsTitle}
        </h2>
        <p className="mt-2 text-sm text-[var(--color-ink-soft)]">{t.about.channelsDesc}</p>

        <div className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {officialPlatforms.map((platform) => (
            <a
              key={platform.name}
              href={platform.url}
              target="_blank"
              rel="noopener noreferrer"
              className="glass-card group flex flex-col justify-between rounded-[1.75rem] p-6 transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_24px_50px_-20px_rgba(184,154,196,0.38)]"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-full bg-[var(--color-blush)] px-3 py-0.5 text-[11px] font-semibold text-[var(--color-ink)]">
                    {platform.region}
                  </span>
                  <ArrowUpRight className="h-4 w-4 text-[var(--color-rose-deep)] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                </div>
                <h3 className="font-display mt-3.5 text-xl font-medium text-[var(--color-ink)]">
                  {platform.name}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--color-ink-soft)]">
                  {platform.desc}
                </p>
              </div>
              <span className="mt-4 text-xs font-medium text-[var(--color-rose-deep)]">
                {t.about.visitProfile}
              </span>
            </a>
          ))}
        </div>
      </section>
    </div>
  );
};
