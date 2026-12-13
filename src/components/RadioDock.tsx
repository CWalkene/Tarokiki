import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ListMusic,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useRadio, useRadioProgress } from '../context/RadioContext';
import { formatTime, resolveAsset } from '../utils/assets';
import { StarSparkle } from './EditorialOrnaments';

const POPOVER_EXIT_MS = 230;
const NOTICE_EXIT_MS = 260;

const SoundWaveBars: React.FC<{
  isPlaying: boolean;
  isBuffering?: boolean;
  compact?: boolean;
}> = ({ isPlaying, isBuffering = false, compact = false }) => {
  const barHeight = compact ? 'h-3.5' : 'h-4';
  const heights = ['58%', '100%', '72%', '88%'];

  return (
    <span className={`inline-flex items-end gap-[2.5px] ${barHeight}`} aria-hidden="true">
      {heights.map((h, i) => (
        <span
          key={i}
          style={{ height: h }}
          className={`eq-bar w-[2.6px] bg-gradient-to-t from-[var(--color-rose)] via-[var(--color-violet)] to-[var(--color-sky)] ${
            isPlaying
              ? `eq-playing-${i + 1}`
              : isBuffering
                ? `eq-blocked-${i + 1}`
                : 'scale-y-[0.34] opacity-55'
          }`}
        />
      ))}
    </span>
  );
};

const PlayPauseGlyph: React.FC<{ isPlaying: boolean; sizeClass: string }> = ({
  isPlaying,
  sizeClass,
}) => (
  <span className="relative flex h-full w-full items-center justify-center">
    <Pause
      className={`${sizeClass} absolute fill-current transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        isPlaying ? 'scale-100 rotate-0 opacity-100' : 'scale-50 -rotate-45 opacity-0'
      }`}
    />
    <Play
      className={`${sizeClass} absolute ml-0.5 fill-current transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        isPlaying ? 'scale-50 rotate-45 opacity-0' : 'scale-100 rotate-0 opacity-100'
      }`}
    />
  </span>
);

const RadioProgressBar: React.FC<{
  trackId: string | null;
  fallbackDuration: number;
  onSeek: (time: number) => void;
}> = ({ trackId, fallbackDuration, onSeek }) => {
  const { currentTime, duration } = useRadioProgress();
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubTime, setScrubTime] = useState(0);
  const [settledTime, setSettledTime] = useState<number | null>(null);

  const isScrubbingRef = useRef(false);
  const scrubTimeRef = useRef(0);
  const hasChangedRef = useRef(false);
  const settleTimerRef = useRef<number | null>(null);
  const cleanupWindowListenersRef = useRef<(() => void) | null>(null);
  const finishScrubRef = useRef<((commit: boolean) => void) | null>(null);

  const clearSettleTimer = useCallback(() => {
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
  }, []);

  const clearWindowListeners = useCallback(() => {
    cleanupWindowListenersRef.current?.();
    cleanupWindowListenersRef.current = null;
  }, []);

  useEffect(() => {
    clearWindowListeners();
    clearSettleTimer();
    isScrubbingRef.current = false;
    hasChangedRef.current = false;
    setIsScrubbing(false);
    setSettledTime(null);
  }, [trackId, clearSettleTimer, clearWindowListeners]);

  useEffect(() => {
    return () => {
      clearWindowListeners();
      clearSettleTimer();
    };
  }, [clearSettleTimer, clearWindowListeners]);

  const effectiveTime = isScrubbing ? scrubTime : (settledTime ?? currentTime);
  const effectiveDuration = duration || fallbackDuration || 0;
  const clampedTime = effectiveDuration > 0 ? Math.min(effectiveTime, effectiveDuration) : 0;
  const progressPercent =
    effectiveDuration > 0 ? Math.min(100, Math.max(0, (clampedTime / effectiveDuration) * 100)) : 0;

  const handlePointerDown = (e: React.PointerEvent<HTMLInputElement>) => {
    clearSettleTimer();
    clearWindowListeners();

    const inputEl = e.currentTarget;
    const pointerId = e.pointerId;
    try {
      inputEl.setPointerCapture(pointerId);
    } catch {
      // 忽略不支持指针捕获的输入设备
    }

    const startVal = settledTime ?? currentTime;
    isScrubbingRef.current = true;
    hasChangedRef.current = false;
    scrubTimeRef.current = startVal;
    setScrubTime(startVal);
    setIsScrubbing(true);

    const finishScrub = (commit: boolean) => {
      clearWindowListeners();
      finishScrubRef.current = null;
      if (inputEl.hasPointerCapture?.(pointerId)) {
        try {
          inputEl.releasePointerCapture(pointerId);
        } catch {
          // 忽略已释放的指针捕获
        }
      }
      if (!isScrubbingRef.current) return;
      isScrubbingRef.current = false;
      setIsScrubbing(false);

      if (commit && hasChangedRef.current) {
        const finalVal = scrubTimeRef.current;
        setSettledTime(finalVal);
        onSeek(finalVal);
        clearSettleTimer();
        settleTimerRef.current = window.setTimeout(() => {
          setSettledTime(null);
          settleTimerRef.current = null;
        }, 180);
      }
      hasChangedRef.current = false;
    };

    finishScrubRef.current = finishScrub;
    const onUp = () => finishScrub(true);
    const onCancel = () => finishScrub(false);

    window.addEventListener('pointerup', onUp, { once: true });
    window.addEventListener('pointercancel', onCancel, { once: true });
    window.addEventListener('blur', onUp, { once: true });
    cleanupWindowListenersRef.current = () => {
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('blur', onUp);
    };
  };

  return (
    <div className="mt-2">
      <div className="group/progress relative flex h-8 items-center sm:h-5">
        <div
          className={`pointer-events-none absolute inset-x-0 overflow-hidden rounded-full bg-[var(--color-violet-soft)]/50 transition-[height] duration-200 ${
            isScrubbing ? 'h-2' : 'h-1.5 group-hover/progress:h-2'
          }`}
        >
          <div
            className="h-full rounded-full bg-gradient-to-r from-[var(--color-rose)] via-[var(--color-violet)] to-[var(--color-sky)]"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
        <input
          type="range"
          min={0}
          max={effectiveDuration || 1}
          step={0.1}
          value={clampedTime}
          data-scrubbing={isScrubbing ? 'true' : 'false'}
          aria-label="播放进度"
          onPointerDown={handlePointerDown}
          onLostPointerCapture={() => finishScrubRef.current?.(true)}
          onChange={(e) => {
            const val = Number(e.target.value);
            scrubTimeRef.current = val;
            setScrubTime(val);
            if (isScrubbingRef.current) {
              hasChangedRef.current = true;
            } else {
              onSeek(val);
            }
          }}
          className="dream-range relative z-10 h-8 w-full sm:h-5"
        />
      </div>
      <div className="mt-0.5 flex justify-between text-[11px] tabular-nums">
        <span
          className={`transition-colors duration-200 ${
            isScrubbing ? 'font-medium text-[var(--color-rose-deep)]' : 'text-[var(--color-ink-mute)]'
          }`}
        >
          {formatTime(clampedTime)}
        </span>
        <span className="text-[var(--color-ink-mute)]">{formatTime(effectiveDuration)}</span>
      </div>
    </div>
  );
};

const RadioVolumeSlider: React.FC<{
  volume: number;
  isMuted: boolean;
  onChange: (vol: number) => void;
}> = ({ volume, isMuted, onChange }) => {
  const effectiveVolume = isMuted ? 0 : volume;
  const percent = Math.min(100, Math.max(0, effectiveVolume * 100));

  return (
    <div className="group/vol relative hidden h-5 w-18 items-center sm:flex">
      <div className="pointer-events-none absolute inset-x-0 h-1.5 overflow-hidden rounded-full bg-[var(--color-violet-soft)]/50 transition-[height] duration-200 group-hover/vol:h-[7px]">
        <div
          className="h-full rounded-full bg-gradient-to-r from-[var(--color-rose)] via-[var(--color-violet)] to-[var(--color-sky)]"
          style={{ width: `${percent}%` }}
        />
      </div>
      <input
        type="range"
        min={0}
        max={1}
        step={0.02}
        value={effectiveVolume}
        aria-label="音量"
        onPointerDown={(event) => {
          event.currentTarget.dataset.pointerAdjusting = 'true';
        }}
        onPointerUp={(event) => {
          const slider = event.currentTarget;
          window.requestAnimationFrame(() => {
            delete slider.dataset.pointerAdjusting;
            slider.blur();
          });
        }}
        onPointerCancel={(event) => {
          delete event.currentTarget.dataset.pointerAdjusting;
          event.currentTarget.blur();
        }}
        onBlur={(event) => {
          delete event.currentTarget.dataset.pointerAdjusting;
        }}
        onChange={(e) => onChange(Number(e.target.value))}
        className="dream-range dream-range--compact relative z-10 h-5 w-full"
      />
    </div>
  );
};

export const RadioDock: React.FC = () => {
  const {
    tracks,
    currentTrack,
    isPlaying,
    isBuffering,
    volume,
    isMuted,
    isVolumeControllable,
    playMode,
    failedTrackIds,
    statusNotice,
    isDrawerOpen,
    setDrawerOpen,
    togglePlay,
    playTrackById,
    nextTrack,
    prevTrack,
    seekTo,
    setVolume,
    toggleMute,
    cyclePlayMode,
  } = useRadio();

  const [isExpanded, setIsExpanded] = useState(false);
  const [isOverflowing, setIsOverflowing] = useState(false);
  const [panelMounted, setPanelMounted] = useState(false);
  const [panelVisible, setPanelVisible] = useState(false);
  const [displayedNotice, setDisplayedNotice] = useState<string | null>(null);
  const [noticeVisible, setNoticeVisible] = useState(false);

  const dockRef = useRef<HTMLDivElement | null>(null);
  const capsuleRef = useRef<HTMLDivElement | null>(null);
  const activeTrackBtnRef = useRef<HTMLButtonElement | null>(null);
  const collapseTimerRef = useRef<number | null>(null);
  const panelExitTimerRef = useRef<number | null>(null);
  const noticeExitTimerRef = useRef<number | null>(null);
  const isMouseInsideCapsuleRef = useRef(false);
  const wasDrawerOpenRef = useRef(false);
  const lastOrbPointerTypeRef = useRef<string>('mouse');
  const titleBoxRef = useRef<HTMLDivElement | null>(null);
  const titleMeasureRef = useRef<HTMLSpanElement | null>(null);

  const effectiveExpanded = isExpanded || isDrawerOpen;

  const titleSeparator =
    currentTrack && (/[《》]/.test(currentTrack.title) || /[《》]/.test(currentTrack.subtitle ?? ''))
      ? ' '
      : ' · ';
  const displayTitle = currentTrack
    ? `${currentTrack.title}${currentTrack.subtitle ? `${titleSeparator}${currentTrack.subtitle}` : ''}`
    : '背景音乐载入中…';

  const clearCollapseTimer = useCallback(() => {
    if (collapseTimerRef.current !== null) {
      window.clearTimeout(collapseTimerRef.current);
      collapseTimerRef.current = null;
    }
  }, []);

  const scheduleCollapse = useCallback(
    (delay = 280) => {
      clearCollapseTimer();
      collapseTimerRef.current = window.setTimeout(() => {
        setIsExpanded(false);
        collapseTimerRef.current = null;
      }, delay);
    },
    [clearCollapseTimer],
  );

  const handleCapsulePointerEnter = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse') return;
    isMouseInsideCapsuleRef.current = true;
    clearCollapseTimer();
    setIsExpanded(true);
  };

  const handleCapsulePointerLeave = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse') return;
    isMouseInsideCapsuleRef.current = false;
    if (isDrawerOpen) return;
    const active = document.activeElement;
    if (active instanceof HTMLElement && capsuleRef.current?.contains(active) && active.matches(':focus-visible')) {
      return;
    }
    scheduleCollapse(280);
  };

  const handleCapsuleFocus = (e: React.FocusEvent<HTMLDivElement>) => {
    if (e.target instanceof HTMLElement && !e.target.matches(':focus-visible')) return;
    clearCollapseTimer();
    setIsExpanded(true);
  };

  const handleCapsuleBlur = (e: React.FocusEvent<HTMLDivElement>) => {
    if (dockRef.current?.contains(e.relatedTarget as Node | null)) return;
    if (!isDrawerOpen && !isMouseInsideCapsuleRef.current) {
      scheduleCollapse(200);
    }
  };

  const handleMainOrbPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    lastOrbPointerTypeRef.current = e.pointerType;
  };

  // 右侧主控球：触屏收起态首点仅展开胶囊防误停；展开后或桌面鼠标点击直接切换播放/暂停
  const handleMainOrbClick = () => {
    clearCollapseTimer();
    const pointerType = lastOrbPointerTypeRef.current;
    if (!effectiveExpanded && pointerType !== 'mouse') {
      setIsExpanded(true);
      return;
    }
    if (!effectiveExpanded) {
      setIsExpanded(true);
    }
    togglePlay();
  };

  useEffect(() => {
    return () => {
      clearCollapseTimer();
      if (panelExitTimerRef.current !== null) {
        window.clearTimeout(panelExitTimerRef.current);
      }
      if (noticeExitTimerRef.current !== null) {
        window.clearTimeout(noticeExitTimerRef.current);
      }
    };
  }, [clearCollapseTimer]);

  // 悬浮播放列表入场与退场过渡
  useEffect(() => {
    if (panelExitTimerRef.current !== null) {
      window.clearTimeout(panelExitTimerRef.current);
      panelExitTimerRef.current = null;
    }

    if (isDrawerOpen) {
      wasDrawerOpenRef.current = true;
      clearCollapseTimer();
      setIsExpanded(true);
      setPanelMounted(true);

      let raf2: number | null = null;
      const raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => {
          setPanelVisible(true);
        });
      });
      return () => {
        window.cancelAnimationFrame(raf1);
        if (raf2 !== null) window.cancelAnimationFrame(raf2);
      };
    }

    if (!wasDrawerOpenRef.current) return;
    wasDrawerOpenRef.current = false;

    setPanelVisible(false);
    panelExitTimerRef.current = window.setTimeout(() => {
      setPanelMounted(false);
      panelExitTimerRef.current = null;
    }, POPOVER_EXIT_MS);

    if (!isMouseInsideCapsuleRef.current) {
      scheduleCollapse(220);
    }
  }, [isDrawerOpen, clearCollapseTimer, scheduleCollapse]);

  // 浮层打开及切歌时自动将当前曲目平滑滚入列表可视区
  useEffect(() => {
    if (!panelVisible) return;
    const scrollTimer = window.setTimeout(() => {
      activeTrackBtnRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, 100);
    return () => window.clearTimeout(scrollTimer);
  }, [panelVisible, currentTrack?.id]);

  // 状态提示气泡丝滑入场与退场
  useEffect(() => {
    if (noticeExitTimerRef.current !== null) {
      window.clearTimeout(noticeExitTimerRef.current);
      noticeExitTimerRef.current = null;
    }

    if (statusNotice) {
      setDisplayedNotice(statusNotice);
      const raf = window.requestAnimationFrame(() => {
        setNoticeVisible(true);
      });
      return () => window.cancelAnimationFrame(raf);
    }

    setNoticeVisible(false);
    noticeExitTimerRef.current = window.setTimeout(() => {
      setDisplayedNotice(null);
      noticeExitTimerRef.current = null;
    }, NOTICE_EXIT_MS);
  }, [statusNotice]);

  // 点击控件外部时平滑收起悬浮播放列表（触屏同时收起胶囊）
  useEffect(() => {
    if (!effectiveExpanded) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!dockRef.current || dockRef.current.contains(e.target as Node)) return;
      if (isDrawerOpen) {
        setDrawerOpen(false);
      }
      if (e.pointerType !== 'mouse') {
        setIsExpanded(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [effectiveExpanded, isDrawerOpen, setDrawerOpen]);

  // 精确测量歌名是否超出显示区域，兼容展开过渡与字体就绪
  useEffect(() => {
    const checkOverflow = () => {
      const box = titleBoxRef.current;
      const text = titleMeasureRef.current;
      if (!box || !text || box.clientWidth < 20) return;
      setIsOverflowing(text.scrollWidth > box.clientWidth + 4);
    };

    const raf = window.requestAnimationFrame(checkOverflow);
    const box = titleBoxRef.current;
    let observer: ResizeObserver | null = null;
    if (box && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(checkOverflow);
      observer.observe(box);
    }
    window.addEventListener('resize', checkOverflow);
    document.fonts?.ready.then(checkOverflow).catch(() => {});

    return () => {
      window.cancelAnimationFrame(raf);
      observer?.disconnect();
      window.removeEventListener('resize', checkOverflow);
    };
  }, [displayTitle, effectiveExpanded]);

  useEffect(() => {
    if (!isDrawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDrawerOpen, setDrawerOpen]);

  const modeLabel =
    playMode === 'list' ? '列表循环' : playMode === 'shuffle' ? '随机漫游' : '单曲循环';
  const isEffectivelyMuted = isMuted || volume <= 0.001;
  const mainOrbLabel = !effectiveExpanded
    ? '展开 BGM 控制或播放暂停'
    : isPlaying
      ? '暂停播放'
      : '开始播放';

  return (
    <div
      ref={dockRef}
      data-radio-dock="true"
      data-countdown-hideable="true"
      className="pointer-events-none fixed right-[calc(0.75rem+env(safe-area-inset-right,0px))] bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] z-50 flex max-w-[calc(100vw-1.5rem-env(safe-area-inset-left,0px)-env(safe-area-inset-right,0px))] flex-col items-end gap-2.5 sm:right-[calc(1.5rem+env(safe-area-inset-right,0px))] sm:bottom-[calc(1.5rem+env(safe-area-inset-bottom,0px))]"
    >
      {/* 轻提示气泡（自动悬浮在控件或播放列表最上方，绝不被遮挡） */}
      {displayedNotice && (
        <div
          role="status"
          aria-live="polite"
          data-visible={noticeVisible ? 'true' : 'false'}
          className="radio-notice-toast glass-card-strong max-w-[min(calc(100vw-1.5rem),26rem)] rounded-2xl px-3.5 py-1.5 text-xs leading-snug text-[var(--color-ink)]"
        >
          <span className="inline-flex max-w-full items-start gap-1.5">
            <StarSparkle size={12} className="mt-0.5 shrink-0 text-[var(--color-rose)]" />
            <span className="break-words">{displayedNotice}</span>
          </span>
        </div>
      )}

      {/* 悬浮播放列表：锚定于底座正上方，与底座职责互补、零重复 */}
      {panelMounted && (
        <aside
          role="dialog"
          aria-label="背景音乐播放列表"
          data-open={panelVisible ? 'true' : 'false'}
          className={`radio-popover-panel glass-card-strong flex max-h-[min(66dvh,520px)] w-[min(calc(100vw-1.5rem),376px)] flex-col overflow-hidden rounded-[1.75rem] ${
            panelVisible ? 'pointer-events-auto' : 'pointer-events-none'
          }`}
        >
          <div className="flex items-center justify-between border-b border-[var(--color-line)] px-4 py-3">
            <div className="flex items-center gap-2.5">
              <SoundWaveBars isPlaying={isPlaying} isBuffering={isBuffering} compact />
              <div>
                <p className="script text-base leading-none text-[var(--color-rose)]">
                  Moonlight Radio
                </p>
                <p className="mt-0.5 text-[11px] text-[var(--color-ink-soft)]">
                  {isPlaying
                    ? '轻柔放送中 · 切换页面不断播'
                    : isBuffering
                      ? '正在缓冲音频…'
                      : '已暂停 · 点击右下主控球即可聆听'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="收起播放列表"
              className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--color-ink-soft)] transition-all duration-200 hover:bg-[var(--color-blush)] hover:text-[var(--color-ink)] active:scale-90 sm:h-7 sm:w-7"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* 进度条与扩展控制栏（模式 / 音量 / 小屏上一首） */}
          <div className="border-b border-[var(--color-line)] bg-gradient-to-b from-[var(--color-cream)]/85 to-[var(--color-blush)]/45 px-4 pt-3 pb-2.5">
            {currentTrack ? (
              <div
                key={currentTrack.id}
                className="radio-track-enter flex items-center gap-2 text-[11px]"
              >
                <span className="shrink-0 rounded-full bg-[var(--color-blush)] px-2 py-0.5 text-[10px] font-medium text-[var(--color-ink)]">
                  {currentTrack.category}
                </span>
                <span className="min-w-0 flex-1 truncate text-[var(--color-ink-soft)]">
                  {currentTrack.artist} · {currentTrack.contextLine}
                </span>
              </div>
            ) : (
              <p className="text-xs text-[var(--color-ink-soft)]">正在载入歌单…</p>
            )}

            {/* 可拖动进度条（独立订阅播放进度，面板关闭时零重渲染） */}
            <RadioProgressBar
              trackId={currentTrack?.id ?? null}
              fallbackDuration={currentTrack?.duration || 0}
              onSeek={seekTo}
            />

            {/* 播放模式 / 小屏上一首 / 静音与音量 */}
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={cyclePlayMode}
                title={`播放模式：${modeLabel}`}
                aria-label={`切换播放模式，当前${modeLabel}`}
                className="flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs text-[var(--color-ink-soft)] transition-all duration-200 hover:bg-[var(--color-blush)]/75 hover:text-[var(--color-ink)] active:scale-95"
              >
                {playMode === 'list' && <Repeat className="h-3.5 w-3.5" />}
                {playMode === 'shuffle' && <Shuffle className="h-3.5 w-3.5" />}
                {playMode === 'repeat-one' && <Repeat1 className="h-3.5 w-3.5" />}
                <span className="text-[11px]">{modeLabel}</span>
              </button>

              <button
                type="button"
                onClick={prevTrack}
                aria-label="上一首"
                className="flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] text-[var(--color-ink-soft)] transition-all duration-200 hover:bg-[var(--color-blush)]/75 hover:text-[var(--color-ink)] active:scale-95 sm:hidden"
              >
                <SkipBack className="h-3.5 w-3.5" />
                <span>上一首</span>
              </button>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={isEffectivelyMuted ? '取消静音' : '静音'}
                  className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--color-ink-soft)] transition-all duration-200 hover:bg-[var(--color-blush)]/75 hover:text-[var(--color-ink)] active:scale-90 sm:h-7 sm:w-7"
                >
                  {isEffectivelyMuted ? (
                    <VolumeX className="h-3.5 w-3.5" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5" />
                  )}
                </button>
                {isVolumeControllable && (
                  <RadioVolumeSlider volume={volume} isMuted={isMuted} onChange={setVolume} />
                )}
              </div>
            </div>
          </div>

          {/* 曲目列表 */}
          <div className="flex-1 touch-pan-y overflow-y-auto overscroll-contain px-2.5 py-2">
            <div className="mb-1 flex items-center justify-between px-2.5 text-[11px] text-[var(--color-ink-mute)]">
              <span>曲目列表（共 {tracks.length} 首）</span>
              <span>点击即播</span>
            </div>
            <ul className="space-y-0.5">
              {tracks.map((track) => {
                const isActive = currentTrack?.id === track.id;
                const hasFailed = failedTrackIds.has(track.id);
                return (
                  <li key={track.id}>
                    <button
                      ref={isActive ? activeTrackBtnRef : undefined}
                      type="button"
                      onClick={() => playTrackById(track.id)}
                      className={`flex w-full items-center gap-2.5 rounded-2xl px-2.5 py-2 text-left transition-all duration-200 active:scale-[0.985] sm:py-1.5 ${
                        isActive
                          ? 'bg-[var(--color-blush)]/85 text-[var(--color-ink)] ring-1 ring-[var(--color-rose-soft)]'
                          : 'text-[var(--color-ink)] hover:bg-[var(--color-blush)]/45'
                      }`}
                    >
                      <span className="flex w-5 shrink-0 justify-center text-[11px] tabular-nums text-[var(--color-ink-mute)]">
                        {isActive ? (
                          <SoundWaveBars
                            isPlaying={isPlaying}
                            isBuffering={isBuffering}
                            compact
                          />
                        ) : (
                          track.orderLabel
                        )}
                      </span>
                      <img
                        src={resolveAsset(track.cover)}
                        alt={track.title}
                        width={32}
                        height={32}
                        loading="lazy"
                        decoding="async"
                        className="h-8 w-8 shrink-0 rounded-lg object-cover ring-1 ring-white/80"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-medium">{track.title}</span>
                          {hasFailed && (
                            <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                          )}
                        </div>
                        <p className="truncate text-[11px] text-[var(--color-ink-soft)]">
                          {track.artist} · {track.releaseDate}
                        </p>
                      </div>
                      <span className="shrink-0 text-[11px] tabular-nums text-[var(--color-ink-mute)]">
                        {formatTime(track.duration)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* 版权说明 */}
          <div className="border-t border-[var(--color-line)] bg-[var(--color-cream)]/80 px-4 py-2 text-center text-[11px] text-[var(--color-ink-soft)]">
            音乐版权归原作者及版权方所有
          </div>
        </aside>
      )}

      {/* 右下角常驻悬浮胶囊（桌面 hover 向左展开且主控球就地变形为暂停/播放） */}
      <div
        ref={capsuleRef}
        onPointerEnter={handleCapsulePointerEnter}
        onPointerLeave={handleCapsulePointerLeave}
        onFocus={handleCapsuleFocus}
        onBlur={handleCapsuleBlur}
        className="pointer-events-auto max-w-full"
      >
        <div className="glass-card-strong flex h-[52px] max-w-full items-center rounded-full p-1.5 transition-shadow duration-300 hover:shadow-xl sm:h-12">
          {/* 左侧平滑展开控制区：封面歌名 / 上一首 / 下一首 / 播放列表 */}
          <div
            data-expanded={effectiveExpanded ? 'true' : 'false'}
            aria-hidden={!effectiveExpanded}
            className="radio-dock-expand"
          >
            <div className="min-w-0 overflow-hidden">
              <div
                className={`radio-dock-content flex items-center justify-end gap-0.5 pr-1 sm:gap-1 sm:pr-1.5 ${
                  effectiveExpanded ? '' : 'pointer-events-none'
                }`}
              >
                <button
                  type="button"
                  tabIndex={effectiveExpanded ? 0 : -1}
                  onClick={() => setDrawerOpen(!isDrawerOpen)}
                  aria-expanded={isDrawerOpen}
                  title={isDrawerOpen ? '收起播放列表' : '展开悬浮播放列表'}
                  className={`group ml-0.5 flex min-w-0 items-center gap-2 rounded-full py-1 pr-2 pl-1 text-left transition-colors active:scale-[0.98] ${
                    isDrawerOpen
                      ? 'bg-[var(--color-blush)]/80'
                      : 'hover:bg-[var(--color-blush)]/70'
                  }`}
                >
                  {currentTrack && (
                    <span className="relative h-7 w-7 shrink-0 overflow-hidden rounded-full ring-1 ring-white/85">
                      <img
                        src={resolveAsset(currentTrack.cover)}
                        alt={currentTrack.title}
                        width={28}
                        height={28}
                        loading="lazy"
                        decoding="async"
                        data-playing={isPlaying ? 'true' : 'false'}
                        className="radio-disc-spin h-full w-full object-cover"
                      />
                    </span>
                  )}
                  <div
                    ref={titleBoxRef}
                    className={`relative w-[116px] max-w-[calc(100vw-11.5rem)] overflow-hidden whitespace-nowrap sm:w-[172px] sm:max-w-none ${
                      isOverflowing ? 'radio-marquee-mask' : ''
                    }`}
                  >
                    <span
                      ref={titleMeasureRef}
                      aria-hidden="true"
                      className="pointer-events-none invisible absolute text-xs font-medium"
                    >
                      {displayTitle}
                    </span>

                    {isOverflowing ? (
                      <div
                        key={currentTrack?.id ?? 'loading'}
                        className="marquee-track text-xs font-medium text-[var(--color-ink)] group-hover:text-[var(--color-rose-deep)]"
                      >
                        <span className="pr-8">{displayTitle}</span>
                        <span className="pr-8" aria-hidden="true">
                          {displayTitle}
                        </span>
                      </div>
                    ) : (
                      <span className="block truncate text-xs font-medium text-[var(--color-ink)] group-hover:text-[var(--color-rose-deep)]">
                        {displayTitle}
                      </span>
                    )}
                  </div>
                </button>

                <button
                  type="button"
                  tabIndex={effectiveExpanded ? 0 : -1}
                  onClick={prevTrack}
                  aria-label="上一首"
                  className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--color-ink-soft)] transition-all duration-200 hover:bg-[var(--color-blush)] hover:text-[var(--color-ink)] active:scale-90 sm:flex"
                >
                  <SkipBack className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  tabIndex={effectiveExpanded ? 0 : -1}
                  onClick={nextTrack}
                  aria-label="下一首"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--color-ink-soft)] transition-all duration-200 hover:bg-[var(--color-blush)] hover:text-[var(--color-ink)] active:scale-90 sm:h-8 sm:w-8"
                >
                  <SkipForward className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  tabIndex={effectiveExpanded ? 0 : -1}
                  onClick={() => setDrawerOpen(!isDrawerOpen)}
                  aria-label={isDrawerOpen ? '收起播放列表' : '打开播放列表'}
                  aria-expanded={isDrawerOpen}
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-all duration-200 active:scale-90 sm:h-8 sm:w-8 ${
                    isDrawerOpen
                      ? 'bg-[var(--color-blush)] text-[var(--color-rose-deep)]'
                      : 'text-[var(--color-ink-soft)] hover:bg-[var(--color-blush)] hover:text-[var(--color-ink)]'
                  }`}
                >
                  <ListMusic className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          {/* 右侧常驻主控球：收起态素雅声波 <-> 展开态粉紫渐变播放/暂停，原地点击即暂停/续播 */}
          <button
            type="button"
            data-active={effectiveExpanded ? 'true' : 'false'}
            onPointerDown={handleMainOrbPointerDown}
            onClick={handleMainOrbClick}
            aria-label={mainOrbLabel}
            aria-pressed={isPlaying}
            className="radio-main-orb relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[var(--color-ink)] transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:scale-105 active:scale-90 sm:h-9 sm:w-9"
          >
            <span
              aria-hidden="true"
              className="radio-orb-bg pointer-events-none absolute inset-0 rounded-full bg-gradient-to-tr from-[var(--color-rose)] via-[var(--color-violet)] to-[var(--color-sky)]"
            />
            {isBuffering && !isPlaying && (
              <span
                aria-hidden="true"
                className={`radio-buffer-ring pointer-events-none absolute -inset-[2px] rounded-full border-2 ${
                  effectiveExpanded
                    ? 'border-white/30 border-t-white/95'
                    : 'border-[var(--color-rose-soft)]/50 border-t-[var(--color-rose)]'
                }`}
              />
            )}

            {/* 静谧声波层 */}
            <span
              className={`radio-orb-layer pointer-events-none absolute inset-0 flex items-center justify-center ${
                effectiveExpanded ? 'scale-50 opacity-0' : 'scale-100 opacity-100'
              }`}
            >
              <SoundWaveBars isPlaying={isPlaying} isBuffering={isBuffering} />
            </span>

            {/* 展开态播放/暂停主控层 */}
            <span
              className={`radio-orb-layer pointer-events-none absolute inset-0 flex items-center justify-center text-white ${
                effectiveExpanded ? 'scale-100 opacity-100' : 'scale-50 opacity-0'
              }`}
            >
              <PlayPauseGlyph isPlaying={isPlaying} sizeClass="h-4 w-4" />
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
