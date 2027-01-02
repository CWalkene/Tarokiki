import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Check, Pause, Play, RotateCcw } from 'lucide-react';
import { StarSparkle } from '../components/ui/EditorialOrnaments';
import { useLocale } from '../context/LocaleContext';
import { useRadioActions } from '../context/RadioContext';
import { resolveAsset } from '../lib/assets';
import { phoebeVoice } from '../audio/phoebeVoice';
import {
  MAX_POMODORO_MINUTES,
  MIN_POMODORO_MINUTES,
  formatPomodoroClock,
  pomodoroTimer,
} from '../services/pomodoroTimer';
import { clamp } from '../lib/random';
import '../styles/pomodoro.css';

const PRESET_MINUTES = [5, 15, 25, 45] as const;

const DEGREES_PER_MINUTE = 6;
const MIN_DIAL_ANGLE = MIN_POMODORO_MINUTES * DEGREES_PER_MINUTE;
const MAX_DIAL_ANGLE = MAX_POMODORO_MINUTES * DEGREES_PER_MINUTE;
const ROTATE_START_DISTANCE_PX = 6;
const ROTATE_START_ANGLE_DEG = 3;
const CENTER_DEADZONE_PX = 12;

const DIAL_VIEWBOX = 380;
const DIAL_CENTER = DIAL_VIEWBOX / 2;
const RING_RADIUS = 148;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

// 60 格三级精密机械刻度（1 分 / 5 分 / 15 分）
const MECHANICAL_TICKS = Array.from({ length: 60 }, (_, index) => {
  const angleDeg = index * 6;
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  const isQuarter = index % 15 === 0;
  const isFive = index % 5 === 0;
  const innerR = isQuarter ? 154 : isFive ? 155 : 156.5;
  const outerR = isQuarter ? 165 : isFive ? 163 : 160.5;
  return {
    index,
    isQuarter,
    isFive,
    x1: DIAL_CENTER + innerR * Math.cos(rad),
    y1: DIAL_CENTER + innerR * Math.sin(rad),
    x2: DIAL_CENTER + outerR * Math.cos(rad),
    y2: DIAL_CENTER + outerR * Math.sin(rad),
  };
});

// 响铃时在菲比周围绽放的小星芒，配色取自菲比本身的金发、腮红粉与蓝丝带
const CELEBRATE_STARS: readonly {
  className: string;
  size: number;
  color: string;
  delay: string;
}[] = [
  { className: 'top-6 left-9 sm:top-8 sm:left-11', size: 18, color: '#e8c898', delay: '0s' },
  { className: 'top-14 right-7 sm:top-16 sm:right-9', size: 15, color: '#6ba8e5', delay: '0.25s' },
  { className: 'bottom-12 left-7 sm:bottom-14 sm:left-9', size: 14, color: '#e8a4bd', delay: '0.5s' },
  { className: 'bottom-9 right-10 sm:bottom-11 sm:right-12', size: 17, color: '#b89ac4', delay: '0.75s' },
];

function getPointerAngle(clientX: number, clientY: number, cx: number, cy: number): number {
  const rad = Math.atan2(clientY - cy, clientX - cx);
  return ((rad * 180) / Math.PI + 90 + 360) % 360;
}

function clampAngle(angle: number): number {
  return clamp(angle, MIN_DIAL_ANGLE, MAX_DIAL_ANGLE);
}

function angleToMinutes(angle: number): number {
  return clamp(
    Math.round(angle / DEGREES_PER_MINUTE),
    MIN_POMODORO_MINUTES,
    MAX_POMODORO_MINUTES,
  );
}

function getRingStrokeOffset(sweepDeg: number): number {
  const clamped = clamp(sweepDeg, 0, 360);
  return RING_CIRCUMFERENCE * (1 - clamped / 360);
}

interface DragSession {
  pointerId: number;
  cx: number;
  cy: number;
  startX: number;
  startY: number;
  lastPointerAngle: number | null;
  rawAngle: number;
  accumulatedAbsAngle: number;
  hasRotated: boolean;
  lastCommittedMinutes: number;
  canRotate: boolean;
}

export const FeibaPomodoroPage: React.FC = () => {
  const { t } = useLocale();
  const { setDucking } = useRadioActions();
  const { phase, durationSeconds, remainingSeconds, shoutCount } = useSyncExternalStore(
    pomodoroTimer.subscribe,
    pomodoroTimer.getState,
  );

  const selectedMinutes = Math.round(durationSeconds / 60);
  const adjustBaseMinutes = Math.round(
    (phase === 'paused' ? remainingSeconds : durationSeconds) / 60,
  );

  const [dragAngle, setDragAngle] = useState<number | null>(null);
  const [isDraggingDial, setIsDraggingDial] = useState(false);
  const [pokeSeq, setPokeSeq] = useState(0);
  const [showPokeBubble, setShowPokeBubble] = useState(false);
  const [isPoking, setIsPoking] = useState(false);
  const [isShrinkingFromRing, setIsShrinkingFromRing] = useState(false);

  const dialRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragSession | null>(null);
  const prevRingingRef = useRef(false);
  const pokeBubbleTimerRef = useRef<number | null>(null);
  const pokeAnimTimerRef = useRef<number | null>(null);
  const shrinkAnimTimerRef = useRef<number | null>(null);

  const isLocked = phase === 'running';
  const isRinging = phase === 'ringing';
  const canRotate = !isLocked && !isRinging;
  const canStart = remainingSeconds > 0;

  useEffect(() => {
    pomodoroTimer.setDuckingHandler(setDucking);
    phoebeVoice.preloadFeiba();
  }, [setDucking]);

  useEffect(() => {
    const wasRinging = prevRingingRef.current;
    prevRingingRef.current = isRinging;

    if (isRinging) {
      if (shrinkAnimTimerRef.current !== null) {
        window.clearTimeout(shrinkAnimTimerRef.current);
        shrinkAnimTimerRef.current = null;
      }
      setIsShrinkingFromRing(false);
      return;
    }

    if (wasRinging) {
      setIsShrinkingFromRing(true);
      if (shrinkAnimTimerRef.current !== null) {
        window.clearTimeout(shrinkAnimTimerRef.current);
      }
      shrinkAnimTimerRef.current = window.setTimeout(() => {
        setIsShrinkingFromRing(false);
        shrinkAnimTimerRef.current = null;
      }, 540);
    }
  }, [isRinging]);

  useEffect(() => {
    return () => {
      if (pokeBubbleTimerRef.current !== null) {
        window.clearTimeout(pokeBubbleTimerRef.current);
      }
      if (pokeAnimTimerRef.current !== null) {
        window.clearTimeout(pokeAnimTimerRef.current);
      }
      if (shrinkAnimTimerRef.current !== null) {
        window.clearTimeout(shrinkAnimTimerRef.current);
      }
    };
  }, []);

  // 桌面端滚轮微调分钟数（±1 分钟）与移动端 touchend 预热兜底
  useEffect(() => {
    const el = dialRef.current;
    if (!el) return;
    const handleWheel = (e: WheelEvent) => {
      if (isLocked || isRinging) return;
      if (Math.abs(e.deltaY) < 2 && Math.abs(e.deltaX) < 2) return;
      e.preventDefault();
      const dominant = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      const step = dominant < 0 ? 1 : -1;
      const state = pomodoroTimer.getState();
      const current = Math.round(
        (state.phase === 'paused' ? state.remainingSeconds : state.durationSeconds) / 60,
      );
      const next = clamp(current + step, MIN_POMODORO_MINUTES, MAX_POMODORO_MINUTES);
      if (next !== current) {
        pomodoroTimer.setDurationMinutes(next);
      }
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', handleWheel);
    };
  }, [isLocked, isRinging]);

  useEffect(() => {
    const el = dialRef.current;
    if (!el) return;
    const handleTouchEnd = () => {
      phoebeVoice.warmUpFromUserGesture();
    };
    el.addEventListener('touchend', handleTouchEnd, { passive: true });
    return () => {
      el.removeEventListener('touchend', handleTouchEnd);
    };
  }, []);

  // 全程统一按 1 圈 = 60 分钟：从 0° 正立起调，倒计时严格沿同一角度转回 0° 正立
  const clockAngle = remainingSeconds * (DEGREES_PER_MINUTE / 60);
  const displayAngle = dragAngle !== null ? dragAngle : clockAngle;

  const extraHours = Math.floor((displayAngle - 0.01) / 360);
  const turn1Sweep = clamp(displayAngle, 0, 360);
  const turn2Sweep = clamp(displayAngle - 360, 0, 360);
  const turn3Sweep = clamp(displayAngle - 720, 0, 360);
  const turn1Offset = getRingStrokeOffset(turn1Sweep);
  const turn2Offset = getRingStrokeOffset(turn2Sweep);
  const turn3Offset = getRingStrokeOffset(turn3Sweep);

  const triggerPoke = () => {
    pomodoroTimer.pokeFeiba();
    setPokeSeq((prev) => prev + 1);
    setIsPoking(true);
    setShowPokeBubble(true);

    if (pokeAnimTimerRef.current !== null) {
      window.clearTimeout(pokeAnimTimerRef.current);
    }
    pokeAnimTimerRef.current = window.setTimeout(() => {
      setIsPoking(false);
      pokeAnimTimerRef.current = null;
    }, 540);

    if (pokeBubbleTimerRef.current !== null) {
      window.clearTimeout(pokeBubbleTimerRef.current);
    }
    pokeBubbleTimerRef.current = window.setTimeout(() => {
      setShowPokeBubble(false);
      pokeBubbleTimerRef.current = null;
    }, 1350);
  };

  const handleDialPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const el = dialRef.current;
    if (!el) return;

    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dist = Math.hypot(e.clientX - cx, e.clientY - cy);
    const startAngle =
      dist >= CENTER_DEADZONE_PX ? getPointerAngle(e.clientX, e.clientY, cx, cy) : null;
    const baseAngle = clampAngle(clockAngle);

    dragRef.current = {
      pointerId: e.pointerId,
      cx,
      cy,
      startX: e.clientX,
      startY: e.clientY,
      lastPointerAngle: startAngle,
      rawAngle: baseAngle,
      accumulatedAbsAngle: 0,
      hasRotated: false,
      lastCommittedMinutes: angleToMinutes(baseAngle),
      canRotate,
    };

    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // 忽略不支持指针捕获的环境
    }
  };

  const handleDialPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const session = dragRef.current;
    if (!session || session.pointerId !== e.pointerId || !session.canRotate) return;

    const moveDist = Math.hypot(e.clientX - session.startX, e.clientY - session.startY);
    const distFromCenter = Math.hypot(e.clientX - session.cx, e.clientY - session.cy);
    if (distFromCenter < CENTER_DEADZONE_PX) return;

    const pointerAngle = getPointerAngle(e.clientX, e.clientY, session.cx, session.cy);
    if (session.lastPointerAngle === null) {
      session.lastPointerAngle = pointerAngle;
      return;
    }

    let delta = pointerAngle - session.lastPointerAngle;
    if (delta > 180) delta -= 360;
    if (delta < -180) delta += 360;
    session.lastPointerAngle = pointerAngle;
    session.accumulatedAbsAngle += Math.abs(delta);

    if (
      !session.hasRotated &&
      (moveDist >= ROTATE_START_DISTANCE_PX || session.accumulatedAbsAngle >= ROTATE_START_ANGLE_DEG)
    ) {
      session.hasRotated = true;
      setIsDraggingDial(true);
    }

    if (!session.hasRotated) return;

    session.rawAngle = clampAngle(session.rawAngle + delta);
    setDragAngle(session.rawAngle);

    const nextMinutes = angleToMinutes(session.rawAngle);
    if (nextMinutes !== session.lastCommittedMinutes) {
      session.lastCommittedMinutes = nextMinutes;
      pomodoroTimer.setDurationMinutes(nextMinutes);
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(6);
        } catch {
          // 忽略无震动权限设备
        }
      }
    }
  };

  const finishDialPointer = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const session = dragRef.current;
    if (!session || session.pointerId !== e.pointerId) return;
    dragRef.current = null;

    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // 忽略已释放状态
    }

    if (session.hasRotated) {
      setIsDraggingDial(false);
      setDragAngle(null);
      return;
    }

    if (cancelled) return;

    if (isRinging) {
      pomodoroTimer.acknowledge();
      return;
    }
    triggerPoke();
  };

  const handleDialKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (isRinging) {
        pomodoroTimer.acknowledge();
      } else {
        triggerPoke();
      }
      return;
    }

    if (!canRotate) return;

    const step = e.shiftKey ? 5 : 1;
    let delta = 0;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') delta = step;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') delta = -step;
    else if (e.key === 'PageUp') delta = 15;
    else if (e.key === 'PageDown') delta = -15;
    else return;

    e.preventDefault();
    const next = clamp(
      adjustBaseMinutes + delta,
      MIN_POMODORO_MINUTES,
      MAX_POMODORO_MINUTES,
    );
    pomodoroTimer.setDurationMinutes(next);
  };

  const handleSelectPreset = (minutes: number) => {
    if (isLocked) return;
    pomodoroTimer.setDurationMinutes(minutes);
  };

  const draggingMinutes = dragAngle !== null ? angleToMinutes(dragAngle) : selectedMinutes;
  const statusText = isDraggingDial
    ? t.pomodoro.statusDragging(draggingMinutes)
    : phase === 'running'
      ? t.pomodoro.statusRunning
      : phase === 'paused'
        ? t.pomodoro.statusPaused
        : phase === 'ringing'
          ? t.pomodoro.statusRinging
          : t.pomodoro.statusIdle;

  const bubbleVisible = isRinging || showPokeBubble;
  const bubbleText = isRinging ? t.pomodoro.shoutBubble : t.pomodoro.pokeBubble;
  const bubbleKey = isRinging ? `ring-${shoutCount}` : `poke-${pokeSeq}`;

  const rotorMotionClass = isDraggingDial
    ? ''
    : phase === 'running'
      ? 'feiba-dial-rotor--tick'
      : 'feiba-dial-rotor--snap';

  const ringTransitionClass = isDraggingDial
    ? ''
    : phase === 'running'
      ? 'transition-[stroke-dashoffset] duration-[950ms] ease-linear'
      : 'transition-[stroke-dashoffset] duration-[400ms] ease-[cubic-bezier(0.22,1,0.36,1)]';

  return (
    <div className="relative z-10 flex flex-1 flex-col pt-4 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:pt-8 md:pb-12">
      {/* 顶部返回按钮 */}
      <div className="page-rise flex flex-wrap items-center justify-between gap-2 sm:gap-3">
        <Link
          to="/tools"
          className="glass-card inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-2 text-xs font-medium text-[var(--color-ink-soft)] transition-all hover:-translate-x-0.5 hover:text-[var(--color-ink)] sm:px-4 sm:text-[13px]"
        >
          <ArrowLeft className="h-3.5 w-3.5 shrink-0 text-[var(--color-rose-deep)]" />
          <span>{t.common.backToTools}</span>
        </Link>
      </div>

      {/* 居中主舞台：简约机械刻度表盘 + 整体可旋转超大菲比 */}
      <section
        aria-label={t.pomodoro.sectionAriaLabel}
        className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center py-5 md:py-7"
      >
        <header className="page-rise text-center [--page-rise-delay:70ms]">
          <p className="eyebrow inline-flex items-center gap-2">
            <StarSparkle size={12} className="text-[var(--color-rose)]" />
            <span>{t.pomodoro.eyebrow}</span>
          </p>
          <h1 className="font-display page-title mt-1 text-3xl font-medium text-[var(--color-ink)] sm:text-4xl">
            {t.pomodoro.title}
          </h1>
        </header>

        {/* 简约机械表盘舞台 */}
        <div
          ref={dialRef}
          role={canRotate ? 'slider' : 'button'}
          tabIndex={0}
          aria-label={isRinging ? t.pomodoro.phoebeAriaRinging : t.pomodoro.dialAriaLabel}
          aria-valuemin={canRotate ? MIN_POMODORO_MINUTES : undefined}
          aria-valuemax={canRotate ? MAX_POMODORO_MINUTES : undefined}
          aria-valuenow={canRotate ? adjustBaseMinutes : undefined}
          aria-valuetext={canRotate ? t.pomodoro.dialValueText(adjustBaseMinutes) : undefined}
          onPointerDown={handleDialPointerDown}
          onPointerMove={handleDialPointerMove}
          onPointerUp={(e) => finishDialPointer(e, false)}
          onPointerCancel={(e) => finishDialPointer(e, true)}
          onKeyDown={handleDialKeyDown}
          className={`page-rise group relative mt-5 flex h-[336px] w-[336px] touch-none select-none items-center justify-center rounded-full [--page-rise-delay:140ms] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-rose)] sm:mt-6 sm:h-[428px] sm:w-[428px] ${
            isDraggingDial
              ? 'cursor-grabbing'
              : canRotate
                ? 'cursor-grab'
                : 'cursor-pointer'
          }`}
        >
          {/* 轻盈暖奶油柔光底托（无厚重实心壳） */}
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-8 rounded-full transition-all duration-700 ${
              isRinging
                ? 'scale-105 bg-[radial-gradient(circle,rgba(255,245,214,0.88)_0%,rgba(244,204,215,0.46)_52%,transparent_76%)]'
                : 'bg-[radial-gradient(circle,rgba(255,250,240,0.78)_0%,rgba(232,164,189,0.16)_52%,transparent_78%)]'
            }`}
          />

          {/* 简约精密机械刻度 + 三圈分色外圈圆条 */}
          <svg
            aria-hidden="true"
            viewBox={`0 0 ${DIAL_VIEWBOX} ${DIAL_VIEWBOX}`}
            className="pointer-events-none absolute inset-0 h-full w-full"
          >
            <defs>
              {/* 第 1 圈（0-60 分钟）：高对比玫瑰粉 → 暖珊瑚 → 琥珀暖金 */}
              <linearGradient id="feiba-outer-ring-1" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#de6895" />
                <stop offset="52%" stopColor="#e68678" />
                <stop offset="100%" stopColor="#e2a545" />
              </linearGradient>
              {/* 第 2 圈（60-120 分钟）：晴空钴蓝 → 紫罗兰 */}
              <linearGradient id="feiba-outer-ring-2" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#4f99de" />
                <stop offset="55%" stopColor="#7b78d6" />
                <stop offset="100%" stopColor="#9c6bc7" />
              </linearGradient>
              {/* 第 3 圈（120-180 分钟）：深莓玫瑰 → 浓绛紫 */}
              <linearGradient id="feiba-outer-ring-3" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#c4477b" />
                <stop offset="55%" stopColor="#8d3f88" />
                <stop offset="100%" stopColor="#5d377f" />
              </linearGradient>
            </defs>

            {/* 内侧极细精密参考圈 */}
            <circle
              cx={DIAL_CENTER}
              cy={DIAL_CENTER}
              r={RING_RADIUS - 7}
              fill="none"
              stroke="rgba(74, 52, 56, 0.12)"
              strokeWidth="0.85"
            />

            {/* 外圈进度条极简底轨 */}
            <circle
              cx={DIAL_CENTER}
              cy={DIAL_CENTER}
              r={RING_RADIUS}
              fill="none"
              stroke={isDraggingDial ? 'rgba(74, 52, 56, 0.12)' : 'rgba(74, 52, 56, 0.08)'}
              strokeWidth="6.5"
              className="transition-colors duration-300"
            />

            {/* 第一圈（0-60 分钟）平切口精密进度圆条 */}
            {turn1Sweep > 0 && (
              <circle
                cx={DIAL_CENTER}
                cy={DIAL_CENTER}
                r={RING_RADIUS}
                fill="none"
                stroke="url(#feiba-outer-ring-1)"
                strokeWidth="6.5"
                strokeLinecap="butt"
                strokeDasharray={RING_CIRCUMFERENCE}
                strokeDashoffset={turn1Offset}
                transform={`rotate(-90 ${DIAL_CENTER} ${DIAL_CENTER})`}
                className={ringTransitionClass}
              />
            )}

            {/* 第二圈（60-120 分钟）叠层进度圆条 */}
            {turn2Sweep > 0 && (
              <circle
                cx={DIAL_CENTER}
                cy={DIAL_CENTER}
                r={RING_RADIUS}
                fill="none"
                stroke="url(#feiba-outer-ring-2)"
                strokeWidth="6.5"
                strokeLinecap="butt"
                strokeDasharray={RING_CIRCUMFERENCE}
                strokeDashoffset={turn2Offset}
                transform={`rotate(-90 ${DIAL_CENTER} ${DIAL_CENTER})`}
                className={ringTransitionClass}
              />
            )}

            {/* 第三圈（120-180 分钟）叠层进度圆条 */}
            {turn3Sweep > 0 && (
              <circle
                cx={DIAL_CENTER}
                cy={DIAL_CENTER}
                r={RING_RADIUS}
                fill="none"
                stroke="url(#feiba-outer-ring-3)"
                strokeWidth="6.5"
                strokeLinecap="butt"
                strokeDasharray={RING_CIRCUMFERENCE}
                strokeDashoffset={turn3Offset}
                transform={`rotate(-90 ${DIAL_CENTER} ${DIAL_CENTER})`}
                className={ringTransitionClass}
              />
            )}

            {/* 60 格三级精密机械刻度 */}
            {MECHANICAL_TICKS.map((tick) => (
              <line
                key={tick.index}
                x1={tick.x1}
                y1={tick.y1}
                x2={tick.x2}
                y2={tick.y2}
                stroke={
                  tick.index === 0
                    ? '#c97595'
                    : tick.isQuarter
                      ? 'rgba(74, 52, 56, 0.56)'
                      : tick.isFive
                        ? 'rgba(74, 52, 56, 0.36)'
                        : 'rgba(74, 52, 56, 0.16)'
                }
                strokeWidth={tick.isQuarter ? 1.8 : tick.isFive ? 1.3 : 0.9}
              />
            ))}

            {/* 12 点钟极简精密倒三角归零基准标 */}
            <polygon
              points={`${DIAL_CENTER},22 ${DIAL_CENTER - 4.5},13 ${DIAL_CENTER + 4.5},13`}
              fill={isRinging ? '#c97595' : '#8c566b'}
              className="transition-colors duration-300"
            />

            {/* 15 / 30 / 45 干练等宽机械刻度数字 */}
            <text
              x="370"
              y="190"
              textAnchor="middle"
              dominantBaseline="central"
              className={`font-countdown-num text-[11px] font-medium tracking-wider transition-colors duration-300 ${
                isDraggingDial ? 'fill-[var(--color-ink)]' : 'fill-[var(--color-ink-soft)]'
              }`}
            >
              15
            </text>
            <text
              x="190"
              y="370"
              textAnchor="middle"
              dominantBaseline="central"
              className={`font-countdown-num text-[11px] font-medium tracking-wider transition-colors duration-300 ${
                isDraggingDial ? 'fill-[var(--color-ink)]' : 'fill-[var(--color-ink-soft)]'
              }`}
            >
              30
            </text>
            <text
              x="10"
              y="190"
              textAnchor="middle"
              dominantBaseline="central"
              className={`font-countdown-num text-[11px] font-medium tracking-wider transition-colors duration-300 ${
                isDraggingDial ? 'fill-[var(--color-ink)]' : 'fill-[var(--color-ink-soft)]'
              }`}
            >
              45
            </text>
            {/* 随大菲比同步旋转的精密三角指针（与圆环共享 SVG 圆心，确保精准对齐切口） */}
            <g
              className={`feiba-dial-rotor transition-opacity duration-200 ${rotorMotionClass} ${
                isRinging || displayAngle <= 0.05 ? 'opacity-0' : 'opacity-100'
              }`}
              style={{
                transformOrigin: `${DIAL_CENTER}px ${DIAL_CENTER}px`,
                transform: `rotate(${displayAngle}deg)`,
              }}
            >
              <polygon
                points={`${DIAL_CENTER},${DIAL_CENTER - (RING_RADIUS - 2)} ${DIAL_CENTER + 5.5},${DIAL_CENTER - (RING_RADIUS - 11.5)} ${DIAL_CENTER - 5.5},${DIAL_CENTER - (RING_RADIUS - 11.5)}`}
                fill="#4a3438"
                stroke="#fffdf9"
                strokeWidth="1.4"
                strokeLinejoin="round"
                className={phase === 'running' ? 'feiba-pointer-pulse' : undefined}
              />
            </g>
          </svg>

          {/* 响铃时绽放的四颗菲比配色小星芒 */}
          {isRinging &&
            CELEBRATE_STARS.map((star, idx) => (
              <span
                key={idx}
                aria-hidden="true"
                style={{ color: star.color, animationDelay: star.delay }}
                className={`feiba-celebrate-star pointer-events-none absolute z-20 ${star.className}`}
              >
                <StarSparkle size={star.size} />
              </span>
            ))}

          {/* 整体旋转层：超大菲比，100% 同步对准外圈刻度 */}
          <div
            className={`feiba-dial-rotor pointer-events-none absolute inset-0 flex items-center justify-center ${
              isRinging || isShrinkingFromRing ? 'z-20' : ''
            } ${rotorMotionClass}`}
            style={{ transform: `rotate(${displayAngle}deg)` }}
          >
            {/* 超大菲八本体 */}
            <img
              key={isPoking ? `poke-img-${pokeSeq}` : 'steady-img'}
              src={resolveAsset('images/feiba-chibi.webp')}
              alt={t.pomodoro.imgAlt}
              width={304}
              height={304}
              draggable={false}
              fetchPriority="high"
              className={`h-[242px] w-[242px] select-none object-contain transition-[transform,filter] duration-200 sm:h-[304px] sm:w-[304px] ${
                isRinging
                  ? 'feiba-hero-ringing drop-shadow-[0_18px_28px_rgba(201,117,149,0.34)]'
                  : isShrinkingFromRing
                    ? 'feiba-hero-shrink drop-shadow-[0_14px_24px_rgba(184,154,196,0.28)]'
                    : isPoking
                      ? 'feiba-hero-poke drop-shadow-[0_14px_24px_rgba(184,154,196,0.32)]'
                      : isDraggingDial
                        ? 'scale-[1.03] drop-shadow-[0_18px_28px_rgba(74,52,56,0.22)]'
                        : 'feiba-hero-idle drop-shadow-[0_12px_20px_rgba(184,154,196,0.25)]'
              }`}
            />
          </div>

          {/* 超过 1 小时多圈轻巧徽章 */}
          {extraHours > 0 && (
            <span
              aria-hidden="true"
              className="glass-card-strong pointer-events-none absolute top-4 left-4 z-20 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[var(--color-rose-deep)]"
            >
              +{extraHours}h
            </span>
          )}

          {/* 呼应菲比立绘深棕描边的奶油漫画风「菲八！」气泡（始终正立） */}
          {bubbleVisible && (
            <div
              key={bubbleKey}
              aria-live="polite"
              className={`feiba-bubble-enter feiba-comic-bubble pointer-events-none absolute z-30 rounded-full px-4 py-1.5 ${
                isRinging
                  ? '-top-7 -right-1 sm:-top-10 sm:-right-4'
                  : 'top-2 right-1 sm:top-3 sm:right-2'
              }`}
            >
              <span className="font-display text-base font-semibold tracking-wide text-[#4a3438] sm:text-lg">
                {bubbleText}
              </span>
            </div>
          )}
        </div>

        {/* 倒计时数字与状态 */}
        <div className="page-rise relative z-30 mt-4 text-center [--page-rise-delay:210ms] sm:mt-5">
          <div
            role="timer"
            aria-live="off"
            className={`font-countdown-num text-5xl font-semibold tracking-tight transition-colors duration-300 sm:text-6xl ${
              isRinging || isDraggingDial
                ? 'text-[var(--color-rose-deep)]'
                : 'text-[var(--color-ink)]'
            }`}
          >
            {formatPomodoroClock(remainingSeconds)}
          </div>
          <p
            aria-live="polite"
            className={`mt-2 min-h-[1.35rem] text-sm transition-colors ${
              isRinging
                ? 'font-semibold text-[var(--color-rose-deep)]'
                : 'text-[var(--color-ink-soft)]'
            }`}
          >
            {statusText}
          </p>
        </div>

        {/* 快捷常用时长胶囊（点击也会带动大菲比从零转到位） */}
        <div
          role="group"
          aria-label={t.pomodoro.presetsAriaLabel}
          aria-disabled={isLocked}
          className={`mt-5 flex flex-wrap items-center justify-center gap-2 transition-opacity duration-300 *:[--page-rise-delay:280ms] ${
            isLocked ? 'pointer-events-none opacity-45' : 'opacity-100'
          }`}
        >
          {PRESET_MINUTES.map((minutes) => {
            const active = selectedMinutes === minutes;
            return (
              <button
                key={minutes}
                type="button"
                disabled={isLocked}
                onClick={() => handleSelectPreset(minutes)}
                className={`page-rise cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-medium tabular-nums transition-all sm:px-4 sm:text-[13px] ${
                  active
                    ? 'border border-[var(--color-rose)]/80 bg-[linear-gradient(135deg,rgba(232,164,189,0.28),rgba(232,200,152,0.24))] text-[var(--color-ink)] shadow-[0_6px_18px_-8px_rgba(201,117,149,0.45)]'
                    : 'glass-card text-[var(--color-ink-soft)] hover:text-[var(--color-ink)]'
                }`}
              >
                {t.pomodoro.presetMinutes(minutes)}
              </button>
            );
          })}
        </div>

        {/* 主操作按钮组 */}
        <div className="page-rise relative z-30 mt-6 flex flex-wrap items-center justify-center gap-3 [--page-rise-delay:350ms]">
          {isRinging ? (
            <button
              type="button"
              onClick={() => pomodoroTimer.acknowledge()}
              className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-[linear-gradient(135deg,#e8a4bd_0%,#c97595_100%)] px-8 py-3 text-sm font-semibold text-white shadow-[0_14px_30px_-10px_rgba(201,117,149,0.68)] transition-all hover:-translate-y-0.5 hover:shadow-[0_18px_36px_-10px_rgba(201,117,149,0.78)] active:translate-y-0"
            >
              <Check className="h-4 w-4" />
              <span>{t.pomodoro.acknowledge}</span>
            </button>
          ) : phase === 'running' ? (
            <>
              <button
                type="button"
                onClick={() => pomodoroTimer.pause()}
                className="glass-card-strong inline-flex cursor-pointer items-center gap-2 rounded-full px-7 py-3 text-sm font-semibold text-[var(--color-ink)] transition-all hover:-translate-y-0.5 hover:text-[var(--color-rose-deep)] active:translate-y-0"
              >
                <Pause className="h-4 w-4 text-[var(--color-rose-deep)]" />
                <span>{t.pomodoro.pause}</span>
              </button>
              <button
                type="button"
                onClick={() => pomodoroTimer.reset()}
                className="glass-card inline-flex cursor-pointer items-center gap-1.5 rounded-full px-5 py-3 text-sm font-medium text-[var(--color-ink-soft)] transition-all hover:text-[var(--color-ink)]"
              >
                <RotateCcw className="h-4 w-4" />
                <span>{t.pomodoro.reset}</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={!canStart}
                onClick={() => pomodoroTimer.start()}
                className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-[linear-gradient(135deg,#e8a4bd_0%,#c97595_100%)] px-8 py-3 text-sm font-semibold text-white shadow-[0_14px_30px_-10px_rgba(201,117,149,0.62)] transition-all hover:-translate-y-0.5 hover:shadow-[0_18px_36px_-10px_rgba(201,117,149,0.72)] active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:translate-y-0 disabled:hover:shadow-[0_14px_30px_-10px_rgba(201,117,149,0.62)]"
              >
                <Play className="h-4 w-4 fill-current" />
                <span>{phase === 'paused' ? t.pomodoro.resume : t.pomodoro.start}</span>
              </button>
              {(phase === 'paused' || (phase === 'idle' && canStart)) && (
                <button
                  type="button"
                  onClick={() => pomodoroTimer.reset()}
                  className="glass-card inline-flex cursor-pointer items-center gap-1.5 rounded-full px-5 py-3 text-sm font-medium text-[var(--color-ink-soft)] transition-all hover:text-[var(--color-ink)]"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>{t.pomodoro.reset}</span>
                </button>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
};
