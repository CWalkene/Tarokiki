import React, { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { ArrowDown, ArrowUpRight, Calendar, MapPin, Pause, Play, Sparkles } from 'lucide-react';
import { StarSparkle } from '../components/EditorialOrnaments';
import { useRadio } from '../context/RadioContext';
import { CONCERTS } from '../data/siteData';
import { resolveAsset } from '../utils/assets';

const HERO_TITLE_CHARS = ['鸣', '潮', '演', '唱', '会'];
const THEME_TRACK_ID = 'brand-new-sky';
const LIVE_THEME_ONCE_KEY = 'live-page-theme';
const UPCOMING_CONCERTS = CONCERTS.filter((c) => c.status === 'upcoming');
const PAST_CONCERTS = CONCERTS.filter((c) => c.status === 'past');

export const LivePage: React.FC = () => {
  const { currentTrack, isPlaying, playTrackById, ensureTrackPlaying } = useRadio();
  const location = useLocation();
  const fromPortal = Boolean((location.state as { fromPortal?: boolean } | null)?.fromPortal);
  // 从暗夜胶囊扩散进入时顺延标题入场，让星海铺满屏幕后再逐字凝聚
  const baseDelay = fromPortal ? 440 : 0;

  // 当前页面会话首次进入演出页时切到 Brand New Sky 并确保播放，已触发过则不再重复切换
  useEffect(() => {
    ensureTrackPlaying(THEME_TRACK_ID, { onceKey: LIVE_THEME_ONCE_KEY });
  }, [ensureTrackPlaying]);

  const isThemePlaying = currentTrack?.id === THEME_TRACK_ID && isPlaying;

  const scrollToArchive = () => {
    const target = document.getElementById('concert-stops');
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="relative pb-6">
      {/* 沉浸式首屏：左侧逐字渐入主标题，右侧留白展现星海舞台 */}
      <section className="flex min-h-[76dvh] flex-col justify-center pt-10 pb-14 md:min-h-[82dvh] md:pt-14 md:pb-20">
        <div className="max-w-2xl">
          <p
            className="concert-fade-in inline-flex items-center gap-2.5 text-xs font-medium tracking-[0.26em] text-[#9bd3ff] uppercase sm:text-[13px]"
            style={{ animationDelay: `${baseDelay + 60}ms` }}
          >
            <StarSparkle size={13} className="twinkle text-[#9bd3ff]" />
            <span>Wuthering Waves Concert · Live Archive</span>
          </p>

          <h1
            aria-label="鸣潮演唱会"
            className="font-editorial-cn mt-5 flex flex-wrap items-baseline gap-x-1.5 text-5xl leading-none font-medium tracking-[0.12em] sm:gap-x-2.5 sm:text-6xl md:text-7xl lg:text-[5.25rem]"
          >
            {HERO_TITLE_CHARS.map((char, idx) => (
              <span
                key={`${char}-${idx}`}
                className="concert-title-char"
                style={{ animationDelay: `${baseDelay + 150 + idx * 145}ms` }}
              >
                {char}
              </span>
            ))}
          </h1>

          {/* 标题下方星轨光束 */}
          <div
            className="concert-beam mt-6 w-56 sm:w-72"
            style={{ animationDelay: `${baseDelay + 720}ms` }}
            aria-hidden="true"
          />

          <p
            className="concert-fade-in font-display mt-5 text-lg tracking-wide text-[#a8d6ff] italic sm:text-xl"
            style={{ animationDelay: `${baseDelay + 820}ms` }}
          >
            To the New World · Global Symphony Tour
          </p>

          {/* 沉浸交互按钮 */}
          <div
            className="concert-fade-in mt-8 flex flex-wrap items-center gap-3.5"
            style={{ animationDelay: `${baseDelay + 1040}ms` }}
          >
            <button
              type="button"
              data-radio-control="true"
              onClick={() => playTrackById(THEME_TRACK_ID)}
              className={`inline-flex items-center gap-2.5 rounded-full px-5 py-2.5 text-xs font-semibold tracking-wide transition-all duration-300 sm:text-sm ${
                isThemePlaying
                  ? 'border border-[#a8dbff]/70 bg-gradient-to-r from-[#2c75e8]/90 via-[#4895ff]/90 to-[#69b7ff]/90 text-white shadow-[0_0_28px_-4px_rgba(88,172,255,0.75)]'
                  : 'border border-[#9bd3ff]/40 bg-[#0d224a]/75 text-[#eef6ff] backdrop-blur-md hover:border-[#b8e2ff]/70 hover:bg-[#15346e]/85 hover:shadow-[0_0_26px_-6px_rgba(88,172,255,0.6)]'
              }`}
            >
              {isThemePlaying ? (
                <>
                  <Pause className="h-3.5 w-3.5 fill-current" />
                  <span>正在重温 · Brand New Sky</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5 fill-current text-[#8fd0ff]" />
                  <span>开始重温 · Brand New Sky</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={scrollToArchive}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#8cc8ff]/25 bg-[#07142e]/55 px-4 py-2.5 text-xs font-medium text-[#b9d7f6] backdrop-blur-md transition-all hover:border-[#a8d8ff]/45 hover:bg-[#0d224a]/70 hover:text-white sm:text-sm"
            >
              <span>浏览巡演足迹</span>
              <ArrowDown className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* 轻盈现场注记 */}
          <div
            className="concert-fade-in mt-10 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-[#90c8ff]/15 pt-5 text-xs text-[#8eb1d8]"
            style={{ animationDelay: `${baseDelay + 1160}ms` }}
          >
            <span className="inline-flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-[#7ec4ff]" />
              <span>2026 致予新世界全球巡演</span>
            </span>
            <span className="text-[#5676a2]" aria-hidden="true">
              /
            </span>
            <span>上海 · 东京 · 首尔 · 台北 · 新加坡 · 洛杉矶</span>
            <span className="text-[#5676a2]" aria-hidden="true">
              /
            </span>
            <span className="tabular-nums">共 {PAST_CONCERTS.length} 站全球巡回</span>
          </div>
        </div>
      </section>

      {/* 往期巡演时间线（从早到近按巡演顺序排列） */}
      <section id="concert-stops" className="scroll-mt-24 pt-6 md:pt-10">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <p className="inline-flex items-center gap-2 text-xs font-medium tracking-[0.22em] text-[#84c5ff] uppercase">
            <StarSparkle size={12} className="text-[#84c5ff]" />
            <span>Tour Chronicle · 巡演足迹</span>
          </p>
          <p className="text-balance text-xs leading-relaxed text-[#94b5da] md:whitespace-nowrap md:text-right md:text-sm">
            从上海启程，跨越亚洲与太平洋，沿着时间线重温每一座城市的星海与声线。
          </p>
        </div>

        <div className="relative mt-10 space-y-7 before:absolute before:top-6 before:bottom-6 before:left-4 before:hidden before:w-px before:bg-gradient-to-b before:from-[#7ec4ff] before:via-[#4d8de8]/45 before:to-transparent md:pl-12 md:before:block">
          {PAST_CONCERTS.map((concert, concertIdx) => (
            <article
              key={concert.id}
              className="concert-panel relative overflow-hidden rounded-[2rem] p-6 md:p-8"
            >
              {/* 星轨时间线节点 */}
              <span
                aria-hidden="true"
                className="absolute top-10 -left-[2.6rem] hidden h-3.5 w-3.5 rounded-full border-2 border-[#c8e7ff] bg-[#3b8df5] shadow-[0_0_16px_rgba(96,178,255,0.95)] md:block"
              />

              {/* 卡片顶部星辉微光装饰线 */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-[#9ad2ff]/45 to-transparent"
              />

              <div className="grid items-center gap-6 lg:grid-cols-12 lg:gap-8">
                {/* 左侧剧照与场次编号 */}
                <div className="lg:col-span-4">
                  <div className="group relative overflow-hidden rounded-2xl border border-[#9fd4ff]/25 bg-[#040c1f] shadow-[0_14px_34px_-16px_rgba(0,0,0,0.9)]">
                    <img
                      src={resolveAsset(concert.cover)}
                      alt={concert.title}
                      loading="lazy"
                      decoding="async"
                      className="aspect-[16/10] w-full object-cover transition-transform duration-700 ease-out group-hover:scale-105 lg:aspect-[16/11]"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#03091a]/80 via-[#05122c]/15 to-transparent"
                    />
                    <span className="absolute right-3 bottom-2.5 font-mono text-[11px] tracking-[0.2em] text-[#9bd3ff]/90">
                      STOP {String(concertIdx + 1).padStart(2, '0')}
                    </span>
                  </div>
                </div>

                {/* 右侧演出详情与实录入口 */}
                <div className="flex flex-col justify-between space-y-5 lg:col-span-8">
                  <div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#9cbce0]">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-[#8ed0ff] tabular-nums">
                        <Calendar className="h-3.5 w-3.5" />
                        {concert.date}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 text-[#6ea8fe]" />
                        {concert.city} · {concert.venue}
                      </span>
                    </div>

                    <h3 className="font-editorial-cn mt-2.5 text-xl font-medium tracking-wide text-[#f2f8ff] md:text-2xl">
                      {concert.title}
                    </h3>
                    <p className="font-display mt-0.5 text-sm text-[#7fa4ce] italic">
                      {concert.tour}
                    </p>
                    <p className="mt-3 text-sm leading-relaxed text-[#bdd5f0]/90">
                      {concert.highlight}
                    </p>
                  </div>

                  {/* 现场实录入口 */}
                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    {concert.videoLinks.map((link) => (
                      <a
                        key={link.url}
                        href={link.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-full border border-[#96ceff]/25 bg-[#0b1d42]/70 px-4 py-1.5 text-xs font-medium text-[#d4e9ff] transition-all hover:border-[#b4e0ff]/55 hover:bg-[#143066]/85 hover:text-white hover:shadow-[0_0_18px_-6px_rgba(88,172,255,0.65)]"
                      >
                        <span>{link.label}</span>
                        <ArrowUpRight className="h-3.5 w-3.5 text-[#87cbff]" />
                      </a>
                    ))}
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* 安可尾声：近期演出预告 */}
      <section className="mt-16 md:mt-20">
        {UPCOMING_CONCERTS.length === 0 ? (
          <div className="concert-panel relative overflow-hidden rounded-[2rem] px-8 py-12 text-center md:py-14">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-16 top-0 h-px bg-gradient-to-r from-transparent via-[#9ad2ff]/45 to-transparent"
            />
            <StarSparkle size={20} className="twinkle mx-auto text-[#8fd0ff]" />
            <p className="mt-3 text-xs font-medium tracking-[0.26em] text-[#84c5ff] uppercase">
              Next Encore · 近期排期
            </p>
            <h2 className="font-editorial-cn mt-2 text-2xl font-medium text-[#f2f8ff] md:text-3xl">
              下一束追光，静候再次点亮
            </h2>
          </div>
        ) : null}
      </section>
    </div>
  );
};
