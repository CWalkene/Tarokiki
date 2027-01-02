import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Album, ArrowUpRight, Award, History, LockKeyhole, Star, Ticket, Trophy, Flag, Orbit, FerrisWheel, X, ZoomIn, type LucideIcon } from 'lucide-react';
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
  const viewer = useRef<HTMLDialogElement>(null);
  const [detail, setDetail] = useState<{ title: string; hint: string; image?: string; icon?: LucideIcon }>();
  const enlarge = (item: NonNullable<typeof detail>) => {
    setDetail(item);
    viewer.current?.showModal();
  };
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
  const levelCount = SWEEPER_DIFFICULTIES.length;
  const scoreStickers = (best: number, goals: readonly number[], art: readonly number[]) =>
    goals.map((goal, i) => ({ image: portrait(art[i]), hint: scores(goal), open: best >= goal }));
  const games = [
    {
      id: 'merge-tarokiki', key: 'merge', best: scores(merge),
      stickers: scoreStickers(merge, mergeGoals, [1, 2, 3]),
    },
    {
      id: 'phoebe-sweeper', key: 'sweeper',
      best: cleared + ' / ' + levelCount + tr(' 难度通关',' cleared'),
      stickers: SWEEPER_DIFFICULTIES.map(({id}) => ({
        image: portrait({ easy: 4, medium: 5, hard: 6 }[id]),
        hint: levels[id] + ' ≤ ' + timeGoals[id] + tr(' 秒','s'),
        open: (times[id] ?? Infinity) <= timeGoals[id],
      })),
    },
    {
      id: 'phoebe-pinball', key: 'pinball', best: scores(pinball),
      stickers: scoreStickers(pinball, pinballGoals, [7, 8, 9]),
    },
  ] as const;
  const visible = games.filter(g => config.tools[g.id]?.visible !== false).sort((a,b) =>
    Number(!!config.tools[b.id]?.pinned) - Number(!!config.tools[a.id]?.pinned) ||
    config.toolOrder.indexOf(a.id) - config.toolOrder.indexOf(b.id));
  const albums = games.filter(game => game.stickers.length > 0);
  const stickers = albums.flatMap(({key, stickers}) =>
    stickers.map(sticker => ({ ...sticker, game: names[key].title, key: key + ':' + sticker.image })),
  );
  const collected = stickers.filter(s => s.open).length;
  const badges = [
    [tr('初次入园','First visit'), tr('获得第一枚贴纸','Collect one sticker'), collected > 0, Ticket],
    [tr('芋圆满杯','Full cup'), names.merge.title + ' · ' + scores(mergeGoals[1]), merge >= mergeGoals[1], Trophy],
    [tr('步步为营','Clear path'), tr('通关扫雷所有难度','Clear all sweeper levels'), cleared === levelCount, Flag],
    [tr('弹无虚发','On target'), names.pinball.title + ' · ' + scores(pinballGoals[1]), pinball >= pinballGoals[1], Orbit],
    [tr('全园畅玩','All aboard'), tr('每款游戏各收集至少一枚贴纸','Collect a sticker in each game'), albums.length > 0 && albums.every(game => game.stickers.some(s => s.open)), FerrisWheel],
    [tr('圆满收官','Complete set'), tr('集齐全部贴纸','Collect all stickers'), collected > 0 && collected === stickers.length, Star],
  ] as const;
  const sections = [
    [Album, tr('图鉴','Album'), collected + '/' + stickers.length],
    [Award, tr('成就','Awards'), badges.filter(b => b[2]).length + '/' + badges.length],
    [History, tr('游戏记录','History'), rounds.length],
  ] as const;
  return (
    <div className="arc-page page-rise mt-8 md:mt-12">
      <header className="arc-ticket">
        <div className="relative z-10">
          <p className="eyebrow inline-flex items-center gap-2"><StarSparkle size={12} /> TAROKIKI · ARCADE</p>
          <h1 className="font-display page-title mt-3 text-4xl font-medium md:text-6xl">{tr('Kiki 游乐园','Kiki Arcade')}</h1>
          <p className="mt-4 text-sm text-[var(--color-ink-soft)]">{tr('收集芋圆贴纸，留住每一次新纪录。','Collect stickers and keep your personal bests.')}</p>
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
          {tab === 0 && <div className="grid grid-cols-3 gap-x-2 gap-y-5 lg:grid-cols-[repeat(auto-fit,minmax(96px,1fr))]">
            {stickers.map(({key,image,game,hint,open}) => <button key={key} className="arc-sticker arc-item" type="button"
              disabled={!open} aria-haspopup={open ? 'dialog' : undefined}
              onClick={() => enlarge({title:game,hint,image})}>
              <span className="arc-thumb">{open ? <><img src={image} alt={tr('已解锁','Unlocked')} /><ZoomIn size={18} aria-label={tr('放大查看','Enlarge')} /></> : <LockKeyhole size={17} aria-label={tr('未解锁','Locked')} />}</span>
              <span className="block">{game}</span><small>{hint}</small>
            </button>)}
          </div>}
          {tab === 1 && <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {badges.map(([label,hint,open,Icon]) => <button type="button" className="arc-item flex items-center gap-3 text-left" key={label}
              disabled={!open} aria-haspopup={open ? 'dialog' : undefined}
              onClick={() => enlarge({title:label,hint,icon:Icon})}>
              <span className="arc-medal" data-open={open}>{open ? <Icon size={21} aria-label={tr('已达成','Earned')} /> : <LockKeyhole size={16} aria-label={tr('未达成','Locked')} />}</span>
              <span><span className="block font-medium">{label}</span><small>{hint}</small></span>
              {open && <ZoomIn className="ml-auto shrink-0" size={16} aria-label={tr('放大查看','Enlarge')} />}
            </button>)}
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
      <dialog ref={viewer} className="arc-viewer" aria-labelledby="arc-title" aria-describedby="arc-hint"
        onClick={e => { if (e.target === e.currentTarget) e.currentTarget.close(); }}
        onClose={() => setDetail(undefined)}>
        <div>
          <button type="button" aria-label={tr('关闭','Close')} onClick={() => viewer.current?.close()}><X size={21}/></button>
          {detail?.image && <img src={detail.image} alt={detail.title} />}
          {detail?.icon && <span className="arc-emblem"><detail.icon strokeWidth={1.4} /></span>}
          <h2 id="arc-title" className="font-display text-2xl">{detail?.title}</h2>
          <p id="arc-hint">{detail?.hint}</p>
        </div>
      </dialog>
      <p className="mt-4 text-center text-xs text-[var(--color-ink-soft)]">{tr(
        '按本机最佳成绩解锁，扫雷需在限时内通关。仅在此浏览器保存最近 ' + historyLimit + ' 局结算记录。',
        'Use personal bests and timed sweeper clears to unlock stickers. The last ' + historyLimit + ' completed rounds are saved in this browser.'
      )}</p>
    </div>
  );
}
