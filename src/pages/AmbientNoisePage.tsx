import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Disc3,
  Flame,
  Pause,
  Play,
  Timer,
  Trees,
  Waves,
} from 'lucide-react';
import { AmbientBackdrop } from '../components/AmbientBackdrop';
import { StarSparkle } from '../components/EditorialOrnaments';
import { useRadioActions, useRadioPlayback } from '../context/RadioContext';
import {
  type AmbientLoadingState,
  type AmbientSceneId,
  ambientNoiseEngine,
} from '../utils/ambientNoiseAudio';

interface SceneMeta {
  id: AmbientSceneId;
  title: string;
  subtitle: string;
  description: string;
  accentText: string;
  accentGlow: string;
  Icon: React.ComponentType<{ className?: string }>;
}

const SCENES: SceneMeta[] = [
  {
    id: 'campfire',
    title: '柴火',
    subtitle: 'Campfire',
    description: '木柴轻响与暖意余烬，适合深夜阅读与放空',
    accentText: 'text-amber-300',
    accentGlow: 'border-amber-300/40 shadow-[0_18px_46px_-20px_rgba(255,148,72,0.48)]',
    Icon: Flame,
  },
  {
    id: 'forest',
    title: '森林',
    subtitle: 'Forest',
    description: '松风拂过林梢与远处的萤火微光',
    accentText: 'text-emerald-300',
    accentGlow: 'border-emerald-300/40 shadow-[0_18px_46px_-20px_rgba(110,224,168,0.44)]',
    Icon: Trees,
  },
  {
    id: 'ocean',
    title: '潮鸣',
    subtitle: 'WAVES WUTHERING',
    description: '欢迎回到黑海岸，漂泊者',
    accentText: 'text-sky-300',
    accentGlow: 'border-sky-300/40 shadow-[0_18px_46px_-20px_rgba(116,192,255,0.46)]',
    Icon: Waves,
  },
  {
    id: 'vinyl',
    title: '黑胶唱片机',
    subtitle: 'Vinyl Player',
    description: '唱针落下的细腻底噪与复古胶片温度',
    accentText: 'text-rose-200',
    accentGlow: 'border-rose-200/40 shadow-[0_18px_46px_-20px_rgba(238,184,198,0.44)]',
    Icon: Disc3,
  },
];

const TIMER_OPTIONS = [
  { minutes: 0, label: '不定时' },
  { minutes: 15, label: '15 分钟' },
  { minutes: 30, label: '30 分钟' },
  { minutes: 60, label: '60 分钟' },
];

function formatRemain(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const AmbientNoisePage: React.FC = () => {
  const { isPlaying: radioIsPlaying } = useRadioPlayback();
  const { togglePlay: toggleRadioPlay } = useRadioActions();

  const [activeScene, setActiveScene] = useState<AmbientSceneId>('campfire');
  const [isPlaying, setIsPlaying] = useState(false);
  const [timerMinutes, setTimerMinutes] = useState(0);
  const [remainSeconds, setRemainSeconds] = useState(0);
  const [loadingState, setLoadingState] = useState<AmbientLoadingState>({
    campfire: false,
    forest: false,
    ocean: false,
    vinyl: false,
  });

  const prevRadioPlayingRef = useRef(radioIsPlaying);

  // 订阅音频加载状态并在卸载时释放节点
  useEffect(() => {
    const unsubscribe = ambientNoiseEngine.subscribeLoading(setLoadingState);
    return () => {
      unsubscribe();
      ambientNoiseEngine.dispose();
    };
  }, []);

  // 若用户在白噪音播放期间手动启动电台，自动淡出暂停白噪音
  useEffect(() => {
    const wasPlaying = prevRadioPlayingRef.current;
    prevRadioPlayingRef.current = radioIsPlaying;
    if (!wasPlaying && radioIsPlaying && isPlaying) {
      ambientNoiseEngine.pause();
      setIsPlaying(false);
    }
  }, [radioIsPlaying, isPlaying]);

  // 定时关闭倒计时
  useEffect(() => {
    if (!isPlaying || timerMinutes === 0 || remainSeconds <= 0) return;
    const id = window.setInterval(() => {
      setRemainSeconds((prev) => {
        if (prev <= 1) {
          ambientNoiseEngine.pause();
          setIsPlaying(false);
          setTimerMinutes(0);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [isPlaying, timerMinutes, remainSeconds]);

  const pauseRadioIfNeeded = () => {
    if (radioIsPlaying) {
      toggleRadioPlay(950);
    }
  };

  const startScene = (sceneId: AmbientSceneId) => {
    pauseRadioIfNeeded();
    setActiveScene(sceneId);
    setIsPlaying(true);
    if (timerMinutes > 0 && remainSeconds === 0) {
      setRemainSeconds(timerMinutes * 60);
    }
    void ambientNoiseEngine.playScene(sceneId, true);
  };

  const pauseAmbient = () => {
    ambientNoiseEngine.pause();
    setIsPlaying(false);
  };

  const handleCardClick = (sceneId: AmbientSceneId) => {
    if (activeScene === sceneId && isPlaying) {
      pauseAmbient();
      return;
    }
    startScene(sceneId);
  };

  const handleSelectTimer = (minutes: number) => {
    setTimerMinutes(minutes);
    setRemainSeconds(minutes > 0 ? minutes * 60 : 0);
  };

  return (
    <>
      <AmbientBackdrop activeScene={activeScene} isPlaying={isPlaying} />

      <div className="relative z-10 flex flex-1 flex-col pt-4 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:pt-8 md:pb-12">
        {/* 顶部返回与全局控制栏 */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to="/tools"
            data-portal-to="/tools"
            className="glass-card inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-medium text-[var(--color-ink-soft)] transition-all hover:-translate-x-0.5 hover:text-[var(--color-ink)] sm:text-[13px]"
          >
            <ArrowLeft className="h-3.5 w-3.5 text-[var(--color-rose)]" />
            <span>返回工具集</span>
          </Link>

          {/* 定时关闭胶囊 */}
          <div className="glass-card inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs text-[var(--color-ink-soft)]">
            <Timer className="h-3.5 w-3.5 text-[var(--color-rose)]" />
            <div className="flex items-center gap-1">
              {TIMER_OPTIONS.map((opt) => {
                const active = timerMinutes === opt.minutes;
                return (
                  <button
                    key={opt.minutes}
                    type="button"
                    onClick={() => handleSelectTimer(opt.minutes)}
                    className={`rounded-full px-2 py-0.5 transition-colors ${
                      active
                        ? 'bg-white/15 font-medium text-[var(--color-ink)]'
                        : 'text-[var(--color-ink-soft)] hover:text-[var(--color-ink)]'
                    }`}
                  >
                    {opt.minutes > 0 && active && isPlaying && remainSeconds > 0
                      ? formatRemain(remainSeconds)
                      : opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* 刊物风页眉 */}
        <header className="fade-up mt-8 max-w-2xl md:mt-12">
          <p className="eyebrow inline-flex items-center gap-2">
            <StarSparkle size={12} className="text-[var(--color-rose)]" />
            <span>Ambient Soundscape · 氛围白噪音</span>
          </p>
          <h1 className="font-display page-title mt-3 text-3xl font-medium text-[var(--color-ink)] md:text-5xl">
            声景氛围
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-[var(--color-ink-soft)] md:text-[15px]">
            点击任意卡片即刻进入对应的夜晚与声景，再次点击可暂停。
          </p>
        </header>

        {/* 四选一声音场景卡片 */}
        <section
          aria-label="白噪音场景选择"
          className="mt-8 grid gap-4 sm:grid-cols-2 lg:mt-10 lg:gap-5"
        >
          {SCENES.map((scene) => {
            const isSelected = activeScene === scene.id;
            const isScenePlaying = isSelected && isPlaying;
            const isLoading = loadingState[scene.id];
            const Icon = scene.Icon;

            return (
              <button
                key={scene.id}
                type="button"
                onClick={() => handleCardClick(scene.id)}
                className={`glass-card group relative flex items-start justify-between gap-4 rounded-[1.5rem] p-6 text-left transition-all duration-300 hover:-translate-y-0.5 md:p-7 ${
                  isSelected ? scene.accentGlow : 'hover:border-white/25'
                }`}
              >
                <div className="flex items-start gap-4">
                  <span
                    className={`mt-0.5 inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/8 transition-transform duration-300 group-hover:scale-105 ${
                      isScenePlaying ? scene.accentText : 'text-[var(--color-ink-soft)]'
                    }`}
                  >
                    <Icon
                      className={`h-5 w-5 ${
                        scene.id === 'vinyl' && isScenePlaying
                          ? 'animate-[spin_7s_linear_infinite]'
                          : ''
                      }`}
                    />
                  </span>

                  <div>
                    <div className="flex items-center gap-2.5">
                      <h2 className="text-lg font-semibold text-[var(--color-ink)] md:text-xl">
                        {scene.title}
                      </h2>
                      <span className="text-[11px] font-medium tracking-wider text-[var(--color-ink-mute)] uppercase">
                        {scene.subtitle}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-[var(--color-ink-soft)] md:text-[13px]">
                      {scene.description}
                    </p>
                  </div>
                </div>

                <span
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium transition-colors ${
                    isScenePlaying
                      ? `bg-white/14 ${scene.accentText}`
                      : isSelected
                        ? 'bg-white/10 text-[var(--color-ink)]'
                        : 'bg-white/6 text-[var(--color-ink-mute)] group-hover:text-[var(--color-ink-soft)]'
                  }`}
                >
                  {isLoading ? (
                    '加载中…'
                  ) : isScenePlaying ? (
                    <>
                      <Pause className="h-3 w-3" />
                      <span>播放中</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-3 w-3 fill-current" />
                      <span>点击播放</span>
                    </>
                  )}
                </span>
              </button>
            );
          })}
        </section>
      </div>
    </>
  );
};
