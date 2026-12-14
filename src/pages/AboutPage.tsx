import React from 'react';
import { ArrowUpRight } from 'lucide-react';
import { StarSparkle } from '../components/EditorialOrnaments';
import { MILESTONES, OFFICIAL_PLATFORMS, PROFILE_FACTS } from '../data/siteData';
import { resolveAsset } from '../utils/assets';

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
  return (
    <div className="mt-10 md:mt-16">
      {/* 刊物式页眉与代表签名 */}
      <header className="fade-up flex flex-col items-start gap-6 sm:flex-row sm:items-center sm:gap-9">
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
            <span>Profile · 关于</span>
          </p>
          <h1 className="font-display page-title mt-3 text-4xl font-medium text-[var(--color-ink)] md:text-6xl">
            关于 Tarokiki
          </h1>
          <p className="font-display mt-4 text-2xl text-[var(--color-ink-soft)] italic md:text-3xl">
            “Singer, songwriter, sometimes a jazz cat.”
          </p>
        </div>
      </header>

      <div className="hairline my-10" />

      {/* 故事（首字下沉）+ 结构化档案卡 */}
      <section className="grid items-start gap-8 md:grid-cols-12 md:gap-10">
        <article className="glass-card-warm fade-up rounded-[2.5rem] p-8 md:col-span-7 md:p-12">
          <p className="script text-xl text-[var(--color-rose)]">Story</p>
          <h2 className="font-display mt-1 text-3xl font-medium text-[var(--color-ink)]">
            故事 ✦
          </h2>

          <div className="mt-6 space-y-5 text-sm leading-[1.85] text-[var(--color-ink-soft)] md:text-base">
            <p className="first-letter:font-display first-letter:float-left first-letter:mt-1 first-letter:mr-3 first-letter:text-6xl first-letter:leading-none first-letter:font-medium first-letter:text-[var(--color-rose)]">
              Tarokiki，常驻东京的中国籍独立歌手与词曲创作者。本科毕业于沈阳音乐学院，随后赴日本洗足学园音乐大学研究生院攻读爵士乐专业。扎实的学院派功底赋予了她游刃有余的音乐掌控力，而她本人却始终保持着一份谦逊与轻盈；每当歌声响起，清澈灵动的音色与丰沛的情感便瞬间抓住听众的耳朵，也让无数玩家由衷感叹——她真是“库洛挖来的宝藏女孩”。
            </p>
            <p>
              自 2025 年起，她与库洛游戏结下不解之缘，几乎承包了玩家耳机里的全部情绪开关：从《鸣潮》黎那汐塔篇《风语的即兴舞宴》和一周年主题曲《永不结束的歌》起步，到 2.4 版本露帕终章燃到起鸡皮疙瘩的《致以无名的抗争者》、爵士微醺的《当蓝色坠落成夜》，再到自己提笔参与作词的《万千星语》；转头还能去《战双帕弥什》的《Night&apos;s Bright（夜之明）》里走一遭冷冽夜色，又在《星炬不熄》里一人包揽中、英、日、韩四语版本，主打一个“只有你想不到的曲风，没有她接不住的麦克风”。
            </p>
            <p>
              真正让无数漂泊者一边单曲循环、一边疯狂找纸巾的，是 2026 年《鸣潮》拉海洛篇——她成为了虚拟偶像“飞行雪绒”的幕后灵魂声带，而且凡是推出中、英、日、韩四语版本的飞行雪绒歌曲，全由她一人包办。前脚还在《飞行雪绒的练习时间》《纸飞机》《碎花》《小小奇迹》里轻快地陪你吹风散步，后脚就在《星轨消逝之夜》里联袂传奇歌姬 Emi Evans 献上核弹级催泪曲《远航星的告别》，紧接着又在 3.2 版本悄悄放下隐藏曲《停泊的舟》，温柔又精准地刀穿每一个深夜。
            </p>
            <p>
              如果以为这副清亮又富有叙事感的嗓子只活在录音棚里，那就太小看 Tarokiki 了。2026 年《鸣潮》“致予新世界”全球巡回演唱会连经上海、东京、首尔、台北、新加坡五城，她凭借极稳的气声控制与无修音清唱实力，喜提观众认证的“行走的 CD 机”。至于 10 月洛杉矶收官站前夕意外惨遭美签“卡关”、被迫化身大屏特邀影像跨海献声的小插曲，倒也给这段巡游添了一段既心疼又好笑的番外——毕竟连跨洋签证官，也拦不住飞行雪绒的电波信号。
            </p>
          </div>
        </article>

        <aside className="glass-card fade-up rounded-[2.5rem] p-8 md:col-span-5 md:p-10">
          <p className="script text-xl text-[var(--color-rose)]">Facts</p>
          <h2 className="font-display mt-1 text-3xl font-medium text-[var(--color-ink)]">档案</h2>

          <dl className="mt-6 divide-y divide-[var(--color-line)]">
            {PROFILE_FACTS.map((fact) => (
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
      <section className="mt-20">
        <p className="script text-xl text-[var(--color-rose)]">Timeline</p>
        <h2 className="font-display mt-1 text-3xl font-medium text-[var(--color-ink)]">时间线</h2>

        <ol className="relative mt-8 space-y-6 border-l border-[var(--color-line)] pl-7">
          {MILESTONES.map((item) => (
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
      <section className="mt-20">
        <p className="script text-xl text-[var(--color-rose)]">Listen &amp; Follow</p>
        <h2 className="font-display mt-1 text-3xl font-medium text-[var(--color-ink)]">
          外部收听导航
        </h2>
        <p className="mt-2 text-sm text-[var(--color-ink-soft)]">
          可前往 Bilibili、QQ 音乐与网易云音乐等平台主页收听完整作品，同时附海外流媒体检索入口。
        </p>

        <div className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {OFFICIAL_PLATFORMS.map((platform) => (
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
                前往主页 →
              </span>
            </a>
          ))}
        </div>
      </section>
    </div>
  );
};
