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
import { useLocale } from '../../context/LocaleContext';
import { useRadio, useRadioProgress } from '../../context/RadioContext';
import { useAnimatedMount, useDismissableLayer } from '../../hooks/useOverlay';
import { localizeTrack } from '../../i18n/trackTranslations';
import { formatTime, resolveAsset } from '../../lib/assets';
import { useHoliday } from '../../services/holidays';
import { StarSparkle } from '../ui/EditorialOrnaments';
import { SantaHat } from './SantaHat';

const POPOVER_EXIT_MS = 230;
const NOTICE_EXIT_MS = 260;
const PEEK_ENTER_DELAY_MS = 220;
const PEEK_START_DURATION_MS = 3800;
const PEEK_SWITCH_DURATION_MS = 3000;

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
  ariaLabel: string;
  onSeek: (time: number) => void;
}> = ({ trackId, fallbackDuration, ariaLabel, onSeek }) => {
  const { currentTime, duration } = useRadioProgress();
  const [scrubTime, setScrubTime] = useState<number | null>(null);
  const scrubTimeRef = useRef<number | null>(null);
  const hasChangedRef = useRef(false);

  useEffect(() => {
    scrubTimeRef.current = null;
    hasChangedRef.current = false;
    setScrubTime(null);
  }, [trackId]);

  const isScrubbing = scrubTime !== null;
  const effectiveTime = scrubTime ?? currentTime;
  const effectiveDuration = duration || fallbackDuration || 0;
  const clampedTime = effectiveDuration > 0 ? Math.min(effectiveTime, effectiveDuration) : 0;
  const progressPercent =
    effectiveDuration > 0 ? Math.min(100, Math.max(0, (clampedTime / effectiveDuration) * 100)) : 0;

  const commitScrub = (shouldCommit: boolean) => {
    const finalVal = scrubTimeRef.current;
    if (finalVal === null) return;
    scrubTimeRef.current = null;
    setScrubTime(null);
    if (shouldCommit && hasChangedRef.current) {
      onSeek(finalVal);
    }
    hasChangedRef.current = false;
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
          id="radio-progress"
          name="radio-progress"
          type="range"
          min={0}
          max={effectiveDuration || 1}
          step={0.1}
          value={clampedTime}
          data-scrubbing={isScrubbing ? 'true' : 'false'}
          aria-label={ariaLabel}
          onPointerDown={(e) => {
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // 忽略不支持指针捕获的输入设备
            }
            hasChangedRef.current = false;
            scrubTimeRef.current = currentTime;
            setScrubTime(currentTime);
          }}
          onPointerUp={() => commitScrub(true)}
          onPointerCancel={() => commitScrub(false)}
          onLostPointerCapture={() => commitScrub(true)}
          onBlur={() => commitScrub(true)}
          onChange={(e) => {
            const val = Number(e.target.value);
            if (scrubTimeRef.current !== null) {
              scrubTimeRef.current = val;
              hasChangedRef.current = true;
              setScrubTime(val);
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
  ariaLabel: string;
  onChange: (vol: number) => void;
}> = ({ volume, isMuted, ariaLabel, onChange }) => {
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
        id="radio-volume"
        name="radio-volume"
        type="range"
        min={0}
        max={1}
        step={0.02}
        value={effectiveVolume}
        aria-label={ariaLabel}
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

interface RadioDockProps {
  isGateEntered?: boolean;
}

export const RadioDock: React.FC<RadioDockProps> = ({ isGateEntered = true }) => {
  const { locale, t } = useLocale();
  const isChristmas = useHoliday('christmas');
  const {
    queueTracks: tracks,
    currentTrack: rawCurrentTrack,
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
  const [isPeeking, setIsPeeking] = useState(false);
  const [isOverflowing, setIsOverflowing] = useState(false);
  const [displayedNotice, setDisplayedNotice] = useState<string | null>(statusNotice);

  const dockRef = useRef<HTMLDivElement | null>(null);
  const capsuleRef = useRef<HTMLDivElement | null>(null);
  const playlistTriggerBtnRef = useRef<HTMLButtonElement | null>(null);
  const activeTrackBtnRef = useRef<HTMLButtonElement | null>(null);
  const collapseTimerRef = useRef<number | null>(null);
  const peekDelayTimerRef = useRef<number | null>(null);
  const isMouseInsideCapsuleRef = useRef(false);
  const isDrawerOpenRef = useRef(isDrawerOpen);
  const isExpandedRef = useRef(isExpanded);
  const isPeekingRef = useRef(isPeeking);
  const prevIsPlayingRef = useRef(false);
  const prevTrackIdRef = useRef<string | null>(null);
  const deferredGatePeekRef = useRef(!isGateEntered);
  const wasDrawerOpenRef = useRef(false);
  const lastOrbPointerTypeRef = useRef<string>('mouse');
  const titleBoxRef = useRef<HTMLDivElement | null>(null);
  const titleMeasureRef = useRef<HTMLSpanElement | null>(null);

  isDrawerOpenRef.current = isDrawerOpen;
  isExpandedRef.current = isExpanded;
  isPeekingRef.current = isPeeking;

  const { mounted: panelMounted, visible: panelVisible } = useAnimatedMount(isDrawerOpen, {
    exitMs: POPOVER_EXIT_MS,
    doubleRaf: true,
  });
  const { mounted: noticeMounted, visible: noticeVisible } = useAnimatedMount(
    Boolean(statusNotice),
    { exitMs: NOTICE_EXIT_MS },
  );

  const currentTrack = rawCurrentTrack ? localizeTrack(rawCurrentTrack, locale) : null;
  const effectiveExpanded = isExpanded || isDrawerOpen;

  const titleSeparator =
    currentTrack && (/[《》]/.test(currentTrack.title) || /[《》]/.test(currentTrack.subtitle ?? ''))
      ? ' '
      : ' · ';
  const displayTitle = currentTrack
    ? `${currentTrack.title}${currentTrack.subtitle ? `${titleSeparator}${currentTrack.subtitle}` : ''}`
    : t.radio.loadingBgm;

  const clearCollapseTimer = useCallback(() => {
    if (collapseTimerRef.current !== null) {
      window.clearTimeout(collapseTimerRef.current);
      collapseTimerRef.current = null;
    }
  }, []);

  const clearPeekDelayTimer = useCallback(() => {
    if (peekDelayTimerRef.current !== null) {
      window.clearTimeout(peekDelayTimerRef.current);
      peekDelayTimerRef.current = null;
    }
  }, []);

  const hasKeyboardFocusInside = useCallback(() => {
    const active = document.activeElement;
    return Boolean(
      active instanceof HTMLElement &&
        dockRef.current?.contains(active) &&
        active.matches(':focus-visible'),
    );
  }, []);

  const cancelPeekAndTimers = useCallback(() => {
    clearPeekDelayTimer();
    clearCollapseTimer();
    if (isPeekingRef.current) {
      isPeekingRef.current = false;
      setIsPeeking(false);
    }
  }, [clearCollapseTimer, clearPeekDelayTimer]);

  const scheduleCollapse = useCallback(
    (delay = 280) => {
      cancelPeekAndTimers();
      collapseTimerRef.current = window.setTimeout(() => {
        collapseTimerRef.current = null;
        if (isDrawerOpenRef.current || isMouseInsideCapsuleRef.current || hasKeyboardFocusInside()) {
          return;
        }
        isPeekingRef.current = false;
        setIsPeeking(false);
        setIsExpanded(false);
      }, delay);
    },
    [cancelPeekAndTimers, hasKeyboardFocusInside],
  );

  const triggerPeek = useCallback(
    (holdMs: number, delayMs = 0) => {
      clearPeekDelayTimer();
      clearCollapseTimer();

      const openAndSchedule = () => {
        if (
          document.documentElement.classList.contains('ny-countdown-chrome-hidden') ||
          isDrawerOpenRef.current ||
          isMouseInsideCapsuleRef.current ||
          hasKeyboardFocusInside()
        ) {
          return;
        }
        isPeekingRef.current = true;
        setIsPeeking(true);
        setIsExpanded(true);
        collapseTimerRef.current = window.setTimeout(() => {
          collapseTimerRef.current = null;
          if (isDrawerOpenRef.current || isMouseInsideCapsuleRef.current || hasKeyboardFocusInside()) {
            return;
          }
          isPeekingRef.current = false;
          setIsPeeking(false);
          setIsExpanded(false);
        }, holdMs);
      };

      if (delayMs > 0) {
        peekDelayTimerRef.current = window.setTimeout(() => {
          peekDelayTimerRef.current = null;
          openAndSchedule();
        }, delayMs);
      } else {
        openAndSchedule();
      }
    },
    [clearCollapseTimer, clearPeekDelayTimer, hasKeyboardFocusInside],
  );

  const handleCapsulePointerEnter = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse') return;
    isMouseInsideCapsuleRef.current = true;
    cancelPeekAndTimers();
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
    cancelPeekAndTimers();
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
    cancelPeekAndTimers();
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
      clearPeekDelayTimer();
      clearCollapseTimer();
    };
  }, [clearCollapseTimer, clearPeekDelayTimer]);

  // 起播与切歌时自动轻展悬浮胶囊，引导用户识别播放/暂停与切歌位置
  useEffect(() => {
    if (!isGateEntered) {
      deferredGatePeekRef.current = true;
      return;
    }

    const currentTrackId = currentTrack?.id ?? null;
    const prevIsPlaying = prevIsPlayingRef.current;
    const prevTrackId = prevTrackIdRef.current;
    prevIsPlayingRef.current = isPlaying;
    prevTrackIdRef.current = currentTrackId;

    const shouldDelay = deferredGatePeekRef.current;
    deferredGatePeekRef.current = false;

    const startedPlaying = !prevIsPlaying && isPlaying;
    const switchedWhilePlaying =
      prevTrackId !== null &&
      currentTrackId !== null &&
      currentTrackId !== prevTrackId &&
      isPlaying;

    if (!startedPlaying && !switchedWhilePlaying) return;
    if (
      document.documentElement.classList.contains('ny-countdown-chrome-hidden') ||
      isDrawerOpenRef.current ||
      isMouseInsideCapsuleRef.current ||
      hasKeyboardFocusInside()
    ) {
      return;
    }
    if (isExpandedRef.current && !isPeekingRef.current) return;

    const holdMs = startedPlaying ? PEEK_START_DURATION_MS : PEEK_SWITCH_DURATION_MS;
    const delayMs = shouldDelay && startedPlaying ? PEEK_ENTER_DELAY_MS : 0;
    triggerPeek(holdMs, delayMs);
  }, [currentTrack?.id, hasKeyboardFocusInside, isGateEntered, isPlaying, triggerPeek]);

  useEffect(() => {
    if (isDrawerOpen) {
      wasDrawerOpenRef.current = true;
      cancelPeekAndTimers();
      setIsExpanded(true);
      return;
    }
    if (!wasDrawerOpenRef.current) return;
    wasDrawerOpenRef.current = false;
    if (!isMouseInsideCapsuleRef.current) {
      scheduleCollapse(220);
    }
  }, [isDrawerOpen, cancelPeekAndTimers, scheduleCollapse]);

  // 浮层打开及切歌时自动将当前曲目平滑滚入列表可视区
  useEffect(() => {
    if (!panelVisible) return;
    const scrollTimer = window.setTimeout(() => {
      activeTrackBtnRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, 100);
    return () => window.clearTimeout(scrollTimer);
  }, [panelVisible, currentTrack?.id]);

  useEffect(() => {
    if (statusNotice) {
      setDisplayedNotice(statusNotice);
    }
  }, [statusNotice]);

  // 点击控件外部或按 Escape 时平滑收起悬浮播放列表（触屏同时收起胶囊）
  useDismissableLayer({
    enabled: effectiveExpanded,
    isInside: (target) => Boolean(target && dockRef.current?.contains(target)),
    onPointerDownOutside: (e) => {
      if (isDrawerOpen) {
        setDrawerOpen(false);
      }
      if (e.pointerType !== 'mouse') {
        cancelPeekAndTimers();
        setIsExpanded(false);
      }
    },
    onEscape: () => {
      if (isDrawerOpen) {
        setDrawerOpen(false);
        playlistTriggerBtnRef.current?.focus();
      }
    },
  });

  // 精确测量歌名是否超出显示区域，兼容展开过渡与字体就绪
  useEffect(() => {
    let cancelled = false;
    const checkOverflow = () => {
      if (cancelled) return;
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
      cancelled = true;
      window.cancelAnimationFrame(raf);
      observer?.disconnect();
      window.removeEventListener('resize', checkOverflow);
    };
  }, [displayTitle, effectiveExpanded]);

  const modeLabel = t.radio.modes[playMode];
  const isEffectivelyMuted = isMuted || (isVolumeControllable && volume <= 0.001);
  const mainOrbLabel = !effectiveExpanded
    ? t.radio.orbExpandAria
    : isPlaying
      ? t.radio.orbPauseAria
      : t.radio.orbPlayAria;

  return (
    <div
      ref={dockRef}
      data-radio-dock="true"
      data-countdown-hideable="true"
      className="pointer-events-none fixed right-[calc(0.75rem+env(safe-area-inset-right,0px))] bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] z-50 flex max-w-[calc(100vw-1.5rem-env(safe-area-inset-left,0px)-env(safe-area-inset-right,0px))] flex-col items-end gap-2.5 sm:right-[calc(1.5rem+env(safe-area-inset-right,0px))] sm:bottom-[calc(1.5rem+env(safe-area-inset-bottom,0px))]"
    >
      {/* 轻提示气泡（自动悬浮在控件或播放列表最上方，绝不被遮挡） */}
      {noticeMounted && displayedNotice && (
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
          id="radio-playlist-panel"
          role="region"
          aria-label={t.radio.playlistRegionAria}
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
                    ? t.radio.statusPlaying
                    : isBuffering
                      ? t.radio.statusBuffering
                      : t.radio.statusPaused}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label={t.radio.closePlaylistAria}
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
              <p className="text-xs text-[var(--color-ink-soft)]">{t.radio.loadingPlaylist}</p>
            )}

            {/* 可拖动进度条（独立订阅播放进度，面板关闭时零重渲染） */}
            <RadioProgressBar
              trackId={currentTrack?.id ?? null}
              fallbackDuration={currentTrack?.duration || 0}
              ariaLabel={t.radio.progressAria}
              onSeek={seekTo}
            />

            {/* 播放模式 / 小屏上一首 / 静音与音量 */}
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={cyclePlayMode}
                title={t.radio.playModeTitle(modeLabel)}
                aria-label={t.radio.playModeAria(modeLabel)}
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
                aria-label={t.radio.prevTrack}
                className="flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] text-[var(--color-ink-soft)] transition-all duration-200 hover:bg-[var(--color-blush)]/75 hover:text-[var(--color-ink)] active:scale-95 sm:hidden"
              >
                <SkipBack className="h-3.5 w-3.5" />
                <span>{t.radio.prevTrack}</span>
              </button>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={isEffectivelyMuted ? t.radio.unmuteAria : t.radio.muteAria}
                  className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--color-ink-soft)] transition-all duration-200 hover:bg-[var(--color-blush)]/75 hover:text-[var(--color-ink)] active:scale-90 sm:h-7 sm:w-7"
                >
                  {isEffectivelyMuted ? (
                    <VolumeX className="h-3.5 w-3.5" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5" />
                  )}
                </button>
                {isVolumeControllable && (
                  <RadioVolumeSlider
                    volume={volume}
                    isMuted={isMuted}
                    ariaLabel={t.radio.volumeAria}
                    onChange={setVolume}
                  />
                )}
              </div>
            </div>
          </div>

          {/* 曲目列表 */}
          <div className="flex-1 touch-pan-y overflow-y-auto overscroll-contain px-2.5 py-2">
            <div className="mb-1 flex items-center justify-between px-2.5 text-[11px] text-[var(--color-ink-mute)]">
              <span>{t.radio.trackListHeader(tracks.length)}</span>
              <span>{t.radio.clickToPlay}</span>
            </div>
            <ul className="space-y-0.5">
              {tracks.map((rawTrack, index) => {
                const track = localizeTrack(rawTrack, locale);
                const isActive = currentTrack?.id === track.id;
                const hasFailed = failedTrackIds.has(track.id);
                const displayOrder = String(index + 1).padStart(2, '0');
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
                          displayOrder
                        )}
                      </span>
                      <img
                        src={resolveAsset(track.cover)}
                        alt={track.title}
                        width={32}
                        height={32}
                        loading="lazy"
                        decoding="async"
                        className="h-8 w-8 shrink-0 rounded-lg bg-[var(--color-cream)]/80 object-cover object-top ring-1 ring-white/80"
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
            {t.radio.copyrightNotice}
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
            inert={!effectiveExpanded || undefined}
            className="radio-dock-expand"
          >
            <div className="min-w-0 overflow-hidden">
              <div className="radio-dock-content flex items-center justify-end gap-0.5 pr-1 sm:gap-1 sm:pr-1.5">
                <button
                  type="button"
                  onClick={() => setDrawerOpen(!isDrawerOpen)}
                  aria-expanded={isDrawerOpen}
                  aria-controls="radio-playlist-panel"
                  title={isDrawerOpen ? t.radio.closePlaylistTitle : t.radio.openPlaylistTitle}
                  className={`group ml-0.5 flex min-w-0 items-center gap-2 rounded-full py-1 pr-2 pl-1 text-left transition-colors active:scale-[0.98] ${
                    isDrawerOpen
                      ? 'bg-[var(--color-blush)]/80'
                      : 'hover:bg-[var(--color-blush)]/70'
                  }`}
                >
                  {currentTrack && (
                    <span className="relative h-7 w-7 shrink-0 overflow-hidden rounded-full bg-[var(--color-cream)]/80 ring-1 ring-white/85">
                      <img
                        src={resolveAsset(currentTrack.cover)}
                        alt={currentTrack.title}
                        width={28}
                        height={28}
                        loading="lazy"
                        decoding="async"
                        data-playing={isPlaying ? 'true' : 'false'}
                        className="radio-disc-spin h-full w-full object-cover object-top"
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
                  onClick={prevTrack}
                  aria-label={t.radio.prevTrack}
                  className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--color-ink-soft)] transition-all duration-200 hover:bg-[var(--color-blush)] hover:text-[var(--color-ink)] active:scale-90 sm:flex"
                >
                  <SkipBack className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  onClick={nextTrack}
                  aria-label={t.radio.nextTrack}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--color-ink-soft)] transition-all duration-200 hover:bg-[var(--color-blush)] hover:text-[var(--color-ink)] active:scale-90 sm:h-8 sm:w-8"
                >
                  <SkipForward className="h-3.5 w-3.5" />
                </button>

                <button
                  ref={playlistTriggerBtnRef}
                  type="button"
                  onClick={() => setDrawerOpen(!isDrawerOpen)}
                  aria-label={isDrawerOpen ? t.radio.closePlaylistAria : t.radio.openPlaylistAria}
                  aria-expanded={isDrawerOpen}
                  aria-controls="radio-playlist-panel"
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
            {isPeeking && isPlaying && (
              <span
                aria-hidden="true"
                className="radio-peek-ring pointer-events-none absolute inset-0 rounded-full ring-2 ring-[var(--color-rose)]/70"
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

            {isChristmas && (
              <SantaHat
                sway
                className="absolute -top-3.5 -right-2 z-10 h-6 w-7 rotate-[18deg]"
              />
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
