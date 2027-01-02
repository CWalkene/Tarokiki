import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Album, ArrowUpRight, Award, History, LockKeyhole, Star, Ticket } from 'lucide-react';
import { StarSparkle } from '../components/EditorialOrnaments';
import { ToolCardBackdrop, getToolCardTheme } from '../components/ToolCardBackdrop';
import { loadBestScore } from '../components/merge/prefs';
import { loadPinballBestScore } from '../components/pinball/prefs';
import { useLocale } from '../context/LocaleContext';
import { useAdminSessionVerified } from '../utils/adminSession';
import { historyLimit, readRounds } from '../utils/arcade';
import { resolveAsset } from '../utils/assets';
import { loadSweeperBestTimes, SWEEPER_DIFFICULTIES } from '../utils/phoebeSweeper';
import { preloadRoute } from '../utils/routePreload';
import { useSiteConfig } from '../utils/siteConfig';
import '../styles/games.css';

// Fixed targets based on the public leaderboards. Rank changes must not revoke stickers.
const mergeGoals = [800, 1600, 2250];
const pinballGoals = [6000, 30000, 60000];
const timeGoals = { easy: 60, medium: 180, hard: 240 };
const portrait = (n: number) => resolveAsset('images/merge-tarokiki/' + n + '.webp');

function Wheel() {
  return (
    <svg className="arc-wheel" viewBox="0 0 300 190" aria-hidden="true">
      <g fill="none" stroke="#cf91ad" strokeWidth="1.5">
        <path d="M92 186 150 91 208 186M73 186H227" strokeWidth="4" strokeLinecap="round" />
        <circle cx="150" cy="91" r="73" />
        <circle cx="150" cy="91" r="64" strokeDasharray="2 5" />
        {[1, 5, 3, 7, 2, 8, 4, 6].map((n, i) => {
          const x = 150 + 73 * Math.sin(i * Math.PI / 4);
          const y = 91 - 73 * Math.cos(i * Math.PI / 4);
          return <g key={n}>
            <line x1="150" y1="91" x2={x} y2={y} />
            <circle cx={x} cy={y} r="17" fill="#fffbf6" />
            <image href={portrait(n)} x={x-14} y={y-14} width="28" height="28" style={{ clipPath: 'circle(49%)' }} />
          </g>;
        })}
        <circle cx="150" cy="91" r="25" fill="#fff9ef" />
        <image href={portrait(9)} x="128" y="69" width="44" height="44" style={{ clipPath: 'circle(49%)' }} />
      </g>
      <path fill="#dc99b6" d="M34 66q0 15 13 15-13 0-13 15 0-15-13-15 13 0 13-15M249 24q0 12 11 12-11 0-11 12 0-12-11-12 11 0 11-12" />
      <path fill="#dfb771" d="M260 118q0 16 15 16-15 0-15 16 0-16-15-16 15 0 15-16M64 17q0 10 9 10-9 0-9 10 0-10-9-10 9 0 9-10"/>
    </svg>
  );
}

function snapshot() {
  return { merge: loadBestScore(), pinball: loadPinballBestScore(), times: loadSweeperBestTimes(), rounds: readRounds() };
}

export function GamesPage() {
  const { t, isEn } = useLocale();
  const config = useSiteConfig();
  const admin = useAdminSessionVerified();
  const [tab, select] = useState(0);
  const [{ merge, pinball, times, rounds }, update] = useState(snapshot);
  useEffect(() => {
    const refresh = () => update(snapshot());
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, []);
  const tr = (zh: string, en: string) => isEn ? en : zh;
  const levels = { easy: tr('初级','Easy'), medium: tr('中级','Medium'), hard: tr('高级','Hard') };
  const names = { merge: t.tools.cards.mergeTarokiki, sweeper: t.tools.cards.phoebeSweeper, pinball: t.tools.cards.phoebePinball };
  const cleared = Object.keys(times).length;
  const scores = (value: number) => value ? value.toLocaleString() + tr(' 分',' pts') : '—';
  const games = [
    { id: 'merge-tarokiki', key: 'merge', best: scores(merge) },
    { id: 'phoebe-sweeper', key: 'sweeper', best: cleared + tr(' / 3 难度通关',' / 3 cleared') },
    { id: 'phoebe-pinball', key: 'pinball', best: scores(pinball) },
  ] as const;
  const visible = games.filter(g => config.tools[g.id]?.visible !== false).sort((a,b) =>
    Number(!!config.tools[b.id]?.pinned) - Number(!!config.tools[a.id]?.pinned) ||
    config.toolOrder.indexOf(a.id) - config.toolOrder.indexOf(b.id));
  const stickers = [
    ...mergeGoals.map((goal,i) => ({ n: i+1, game: names.merge.title, hint: scores(goal), open: merge >= goal })),
    ...SWEEPER_DIFFICULTIES.map(({id},i) => ({ n: i+4, game: names.sweeper.title, hint: levels[id] + ' ≤ ' + timeGoals[id] + tr(' 秒','s'), open: (times[id] ?? Infinity) <= timeGoals[id] })),
    ...pinballGoals.map((goal,i) => ({ n: i+7, game: names.pinball.title, hint: scores(goal), open: pinball >= goal })),
  ];
  const collected = stickers.filter(s => s.open).length;
  const badges = [
    [tr('初次入园','First visit'), tr('获得第一枚贴纸','Collect one sticker'), collected > 0],
    [tr('芋圆满杯','Full cup'), names.merge.title + ' · ' + scores(mergeGoals[1]), merge >= mergeGoals[1]],
    [tr('步步为营','Clear path'), tr('扫雷三个难度全部通关','Clear all three sweeper levels'), cleared === 3],
    [tr('弹无虚发','On target'), names.pinball.title + ' · ' + scores(pinballGoals[1]), pinball >= pinballGoals[1]],
    [tr('全园畅玩','All aboard'), tr('每款游戏各收集至少一枚贴纸','Collect a sticker in each game'), merge >= mergeGoals[0] && pinball >= pinballGoals[0] && stickers.slice(3, 6).some(s => s.open)],
    [tr('圆满收官','Complete set'), tr('集齐九枚贴纸','Collect all nine stickers'), collected === 9],
  ] as const;
  const sections = [
    [Album, tr('图鉴','Album'), collected + '/9'],
    [Award, tr('成就','Awards'), badges.filter(b => b[2]).length + '/6'],
    [History, tr('游戏记录','History'), rounds.length],
  ] as const;
  return (
    <div className="arc-page page-rise mt-8 md:mt-12">
      <header className="arc-ticket">
        <div className="relative z-10">
          <p className="eyebrow inline-flex items-center gap-2"><StarSparkle size={12} /> TAROKIKI · ARCADE</p>
          <h1 className="font-display page-title mt-3 text-4xl font-medium md:text-6xl">{tr('Kiki 游乐园','Kiki Arcade')}</h1>
          <p className="mt-4 text-sm text-[var(--color-ink-soft)]">{tr('收集九枚芋圆贴纸，留住每一次新纪录。','Collect nine stickers and keep your personal bests.')}</p>
        </div>
        <Wheel />
        <div className="arc-stub" aria-hidden="true"><Ticket size={21}/><span className="font-script">Admit One</span><i /></div>
      </header>
      <section className="mt-6 grid gap-4 lg:grid-cols-3" aria-label={t.nav.games}>
        {visible.length === 0 && <p>{tr('暂无开放的游戏','No games available')}</p>}
        {visible.map(({id,key,best}) => {
          const maintenance = config.tools[id]?.maintenance;
          const path = '/tools/' + id;
          const cls = 'arc-game tool-card ' + getToolCardTheme(id).cardClass;
          const body = <>
            <ToolCardBackdrop toolId={id} />
            <div className="relative z-10">
              <p className="font-script text-xl text-[var(--color-rose-deep)]">{names[key].subtitle}</p>
              <h2 className="font-countdown-num mt-1 text-xl font-semibold">{names[key].title}</h2>
              <p className="mt-4 text-xs">{maintenance ? tr('维护中','Maintenance') : <>
                {key !== 'sweeper' && tr('最高分 · ','Best · ')}{best}
              </>}</p>
            </div>
            <ArrowUpRight className="arc-arrow" size={30} aria-hidden="true" />
          </>;
          return maintenance && !admin && !import.meta.env.DEV
            ? <div key={id} className={cls} aria-disabled="true">{body}</div>
            : <Link key={id} to={path} className={cls} onFocus={() => void preloadRoute(path)} onMouseEnter={() => void preloadRoute(path)}>{body}</Link>;
        })}
      </section>
      <section className="arc-book glass-card">
        <div className="arc-menu">
          {sections.map(([Icon,label,count],i) =>
            <button type="button" key={i} aria-pressed={tab === i} onClick={() => select(i)}>
              <Icon size={17} aria-hidden="true" />{label}<small>{count}</small>
            </button>)}
        </div>
        <div className="arc-panel" aria-label={sections[tab][1]} role="region">
          {tab === 0 && <div className="grid grid-cols-3 gap-x-2 gap-y-5 lg:grid-cols-9">
            {stickers.map(({n,game,hint,open}) => <div key={n} className="arc-sticker">
              <div>{open ? <img src={portrait(n)} alt={tr('已解锁','Unlocked')} /> : <LockKeyhole size={17} aria-label={tr('未解锁','Locked')} />}</div>
              <p>{game}</p><small>{hint}</small>
            </div>)}
          </div>}
          {tab === 1 && <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {badges.map(([label,hint,open]) => <div className="flex items-center gap-3" key={label}>
              <span className="arc-medal" data-open={open}>{open ? <Star size={19} fill="currentColor" aria-label={tr('已达成','Earned')} /> : <LockKeyhole size={16} aria-label={tr('未达成','Locked')} />}</span>
              <div><h3 className="font-medium">{label}</h3><small>{hint}</small></div>
            </div>)}
          </div>}
          {tab === 2 && <>
            <p className="mb-3 text-sm">{tr('扫雷最佳用时','Sweeper best times')} · {SWEEPER_DIFFICULTIES.map(({id}) => levels[id] + ' ' + (times[id] == null ? '—' : times[id] + 's')).join(' / ')}</p>
            {!rounds.length && <p className="py-6 text-center text-sm">{tr('还没有对局记录，完成一局后就会出现在这里。','Finish a round to see it here.')}</p>}
            {rounds.map((r,i) => <div className="arc-row" key={i}>
              <time>{new Date(r.at).toLocaleString(isEn ? 'en-GB' : 'zh-CN', { dateStyle:'short', timeStyle:'short' })}</time>
              <span>{names[r.game].title}</span>
              <strong>{r.game === 'sweeper' ? levels[r.difficulty] + ' · ' + (r.won ? tr('通关','Won') : tr('触雷','Lost')) + ' · ' + r.seconds + 's' : r.score.toLocaleString() + tr(' 分',' pts')}</strong>
            </div>)}
          </>}
        </div>
      </section>
      <p className="mt-4 text-center text-xs text-[var(--color-ink-soft)]">{tr(
        '按本机最佳成绩解锁，扫雷需在限时内通关。仅在此浏览器保存最近 ' + historyLimit + ' 局结算记录。',
        'Use personal bests and timed sweeper clears to unlock stickers. The last ' + historyLimit + ' completed rounds are saved in this browser.'
      )}</p>
    </div>
  );
}
