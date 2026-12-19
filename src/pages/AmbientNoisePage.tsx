import React, { useEffect, useMemo, useSyncExternalStore } from 'react';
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
import { useLocale } from '../context/LocaleContext';
import { useRadioActions, useRadioPlayback } from '../context/RadioContext';
import {
  type AmbientSceneId,
  ambientNoiseEngine,
} from '../utils/ambientNoiseAudio';

interface SceneStyleMeta {
  id: AmbientSceneId;
  accentText: string;
  accentGlow: string;
  Icon: React.ComponentType<{ className?: string }>;
}

const SCENE_STYLES: SceneStyleMeta[] = [
  {
    id: 'campfire',
    accentText: 'text-amber-300',
    accentGlow: 'border-amber-300/40 shadow-[0_18px_46px_-20px_rgba(255,148,72,0.48)]',
    Icon: Flame,
  },
  {
    id: 'forest',
    accentText: 'text-emerald-300',
    accentGlow: 'border-emerald-300/40 shadow-[0_18px_46px_-20px_rgba(110,224,168,0.44)]',
    Icon: Trees,
  },
  {
    id: 'ocean',
    accentText: 'text-sky-300',
    accentGlow: 'border-sky-300/40 shadow-[0_18px_46px_-20px_rgba(116,192,255,0.46)]',
    Icon: Waves,
  },
  {
    id: 'vinyl',
    accentText: 'text-rose-200',
    accentGlow: 'border-rose-200/40 shadow-[0_18px_46px_-20px_rgba(238,184,198,0.44)]',
    Icon: Disc3,
  },
];

const TIMER_MINUTES = [0, 15, 30, 60] as const;

function formatRemain(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const AmbientNoisePage: React.FC = () => {
  const { t } = useLocale();
  const { isPlaying: radioIsPlaying } = useRadioPlayback();
  const { togglePlay: toggleRadioPlay } = useRadioActions();
  const { activeScene, isPlaying, timerMinutes, remainSeconds, loadingState } =
    useSyncExternalStore(ambientNoiseEngine.subscribe, ambientNoiseEngine.getState);

  const scenes = useMemo(
    () =>
      SCENE_STYLES.map((meta) => ({
        ...meta,
        ...t.ambient.scenes[meta.id],
      })),
    [t],
  );

  // 串行预加载场景音频，切离页面时保留正在后台播放的白噪音
  useEffect(() => {
    let cancelled = false;

    void (async () => {
      const preloadOrder: AmbientSceneId[] = ['campfire', 'forest', 'ocean', 'vinyl'];
      for (const sceneId of preloadOrder) {
        if (cancelled) break;
        await ambientNoiseEngine.preloadScene(sceneId);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const pauseRadioIfNeeded = () => {
    if (radioIsPlaying) {
      toggleRadioPlay(950);
    }
  };

  const startScene = (sceneId: AmbientSceneId) => {
    pauseRadioIfNeeded();
    void ambientNoiseEngine.playScene(sceneId, true);
  };

  const pauseAmbient = () => {
    ambientNoiseEngine.pause();
  };

  const handleCardClick = (sceneId: AmbientSceneId) => {
    if (activeScene === sceneId && isPlaying) {
      pauseAmbient();
      return;
    }
    startScene(sceneId);
  };

  const handleSelectTimer = (minutes: number) => {
    ambientNoiseEngine.setTimer(minutes);
  };

  return (
    <>
      <AmbientBackdrop activeScene={activeScene} isPlaying={isPlaying} />

      <div className="relative z-10 flex flex-1 flex-col pt-4 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:pt-8 md:pb-12">
        {/* 顶部返回与全局控制栏 */}
        <div className="page-rise flex flex-wrap items-center justify-between gap-2 sm:gap-3">
          <Link
            to="/tools"
            data-portal-to="/tools"
            className="glass-card inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-2 text-xs font-medium text-[var(--color-ink-soft)] transition-all hover:-translate-x-0.5 hover:text-[var(--color-ink)] sm:px-4 sm:text-[13px]"
          >
            <ArrowLeft className="h-3.5 w-3.5 shrink-0 text-[var(--color-rose)]" />
            <span>{t.common.backToTools}</span>
          </Link>

          {/* 定时关闭胶囊：通过同格占位锁定各档位宽度，避免倒计时生效或读秒时胶囊伸缩引发折行 */}
          <div className="glass-card inline-flex max-w-full shrink-0 items-center gap-1 rounded-full px-2.5 py-1.5 text-xs text-[var(--color-ink-soft)] sm:gap-1.5 sm:px-3">
            <Timer className="h-3.5 w-3.5 shrink-0 text-[var(--color-rose)]" />
            <div className="flex items-center gap-0.5 sm:gap-1">
              {TIMER_MINUTES.map((minutes) => {
                const active = timerMinutes === minutes;
                const label = minutes === 0 ? t.ambient.timerOff : t.ambient.timerMinutes(minutes);
                const isCounting = minutes > 0 && active && isPlaying && remainSeconds > 0;
                return (
                  <button
                    key={minutes}
                    type="button"
                    onClick={() => handleSelectTimer(minutes)}
                    className={`inline-grid place-items-center whitespace-nowrap rounded-full px-1.5 py-0.5 tabular-nums transition-colors sm:px-2 ${
                      active
                        ? 'bg-white/15 font-medium text-[var(--color-ink)]'
                        : 'text-[var(--color-ink-soft)] hover:text-[var(--color-ink)]'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="pointer-events-none invisible col-start-1 row-start-1 font-medium select-none"
                    >
                      {label}
                    </span>
                    {minutes > 0 && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none invisible col-start-1 row-start-1 font-medium select-none"
                      >
                        00:00
                      </span>
                    )}
                    <span className="col-start-1 row-start-1">
                      {isCounting ? formatRemain(remainSeconds) : label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* 刊物风页眉 */}
        <header className="page-rise mt-8 max-w-2xl [--page-rise-delay:70ms] md:mt-12">
          <p className="eyebrow inline-flex items-center gap-2">
            <StarSparkle size={12} className="text-[var(--color-rose)]" />
            <span>{t.ambient.eyebrow}</span>
          </p>
          <h1 className="font-display page-title mt-3 text-3xl font-medium text-[var(--color-ink)] md:text-5xl">
            {t.ambient.title}
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-[var(--color-ink-soft)] md:text-[15px]">
            {t.ambient.subtitle}
          </p>
        </header>

        {/* 四选一声音场景卡片 */}
        <section
          aria-label={t.ambient.sectionAriaLabel}
          className="page-rise-list mt-8 grid gap-4 sm:grid-cols-2 lg:mt-10 lg:gap-5"
        >
          {scenes.map((scene) => {
            const isSelected = activeScene === scene.id;
            const isScenePlaying = isSelected && isPlaying;
            const isLoading = loadingState[scene.id];
            const Icon = scene.Icon;

            return (
              <button
                key={scene.id}
                type="button"
                onClick={() => handleCardClick(scene.id)}
                onPointerEnter={() => void ambientNoiseEngine.preloadScene(scene.id)}
                onFocus={() => void ambientNoiseEngine.preloadScene(scene.id)}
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
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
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
                      : 'bg-white/6 text-[var(--color-ink-mute)] group-hover:text-[var(--color-ink-soft)]'
                  }`}
                >
                  {isLoading ? (
                    t.ambient.loading
                  ) : isScenePlaying ? (
                    <>
                      <Pause className="h-3 w-3" />
                      <span>{t.ambient.playing}</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-3 w-3 fill-current" />
                      <span>{t.ambient.clickToPlay}</span>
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
