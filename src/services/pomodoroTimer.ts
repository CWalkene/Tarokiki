import { formatTime } from '../lib/assets';
import { phoebeVoice } from '../audio/phoebeVoice';
import { clamp } from '../lib/random';

export type PomodoroPhase = 'idle' | 'running' | 'paused' | 'ringing';

export interface PomodoroState {
  phase: PomodoroPhase;
  durationSeconds: number;
  remainingSeconds: number;
  shoutCount: number;
}

type StateListener = () => void;
type DuckingHandler = (ducking: boolean) => void;

export const MIN_POMODORO_MINUTES = 0;
export const MAX_POMODORO_MINUTES = 180;
export const DEFAULT_POMODORO_MINUTES = 0;

export function formatPomodoroClock(totalSeconds: number): string {
  return formatTime(totalSeconds, { padMinutes: true });
}

const RING_INTERVAL_MS = 1500;

function clampMinutes(minutes: number): number {
  if (!Number.isFinite(minutes)) return DEFAULT_POMODORO_MINUTES;
  return clamp(Math.round(minutes), MIN_POMODORO_MINUTES, MAX_POMODORO_MINUTES);
}

class PomodoroTimerEngine {
  private state: PomodoroState;
  private listeners = new Set<StateListener>();
  private tickIntervalId: number | null = null;
  private ringIntervalId: number | null = null;
  private targetEndAt: number | null = null;
  private pausedRemainingMs: number | null = null;
  private duckingHandler: DuckingHandler | null = null;
  private visibilityBound = false;

  constructor() {
    const durationSeconds = DEFAULT_POMODORO_MINUTES * 60;
    this.state = {
      phase: 'idle',
      durationSeconds,
      remainingSeconds: durationSeconds,
      shoutCount: 0,
    };
  }

  public getState = (): PomodoroState => this.state;

  public getExactRemainingMs(): number {
    if (this.state.phase === 'running' && this.targetEndAt !== null) {
      return Math.max(0, this.targetEndAt - Date.now());
    }
    if (this.state.phase === 'paused' && this.pausedRemainingMs !== null) {
      return Math.max(0, this.pausedRemainingMs);
    }
    return this.state.remainingSeconds * 1000;
  }

  public subscribe = (listener: StateListener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  public setDuckingHandler(handler: DuckingHandler): void {
    this.duckingHandler = handler;
  }

  private emit(patch: Partial<PomodoroState>): void {
    const prev = this.state;
    const next: PomodoroState = { ...prev, ...patch };
    if (
      next.phase === prev.phase &&
      next.durationSeconds === prev.durationSeconds &&
      next.remainingSeconds === prev.remainingSeconds &&
      next.shoutCount === prev.shoutCount
    ) {
      return;
    }
    this.state = next;
    this.listeners.forEach((fn) => fn());
  }

  private handleVisibilityChange = (): void => {
    if (document.visibilityState === 'visible') {
      this.syncRemaining();
    }
  };

  private bindVisibility(): void {
    if (this.visibilityBound || typeof document === 'undefined') return;
    this.visibilityBound = true;
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
  }

  private unbindVisibility(): void {
    if (!this.visibilityBound || typeof document === 'undefined') return;
    this.visibilityBound = false;
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
  }

  private clearTickInterval(): void {
    if (this.tickIntervalId !== null) {
      window.clearInterval(this.tickIntervalId);
      this.tickIntervalId = null;
    }
    this.targetEndAt = null;
    this.unbindVisibility();
  }

  private clearRingInterval(): void {
    if (this.ringIntervalId !== null) {
      window.clearInterval(this.ringIntervalId);
      this.ringIntervalId = null;
    }
  }

  private triggerFeibaShout(fromUserGesture: boolean): void {
    phoebeVoice.playFeiba({
      force: true,
      fromUserGesture,
      onSpeakingChange: this.duckingHandler ?? undefined,
    });
  }

  private handleComplete(): void {
    this.clearTickInterval();
    this.clearRingInterval();
    this.pausedRemainingMs = null;

    let shouts = 1;
    this.emit({
      phase: 'ringing',
      remainingSeconds: 0,
      shoutCount: shouts,
    });
    this.triggerFeibaShout(false);

    this.ringIntervalId = window.setInterval(() => {
      if (this.state.phase !== 'ringing') {
        this.clearRingInterval();
        return;
      }
      shouts += 1;
      this.emit({ shoutCount: shouts });
      this.triggerFeibaShout(false);
    }, RING_INTERVAL_MS);
  }

  private syncRemaining(): void {
    if (this.state.phase !== 'running' || this.targetEndAt === null) return;
    const remainMs = this.targetEndAt - Date.now();
    if (remainMs <= 0) {
      this.handleComplete();
      return;
    }
    const nextSeconds = Math.ceil(remainMs / 1000);
    if (nextSeconds !== this.state.remainingSeconds) {
      this.emit({ remainingSeconds: nextSeconds });
    }
  }

  public setDurationMinutes(minutes: number): void {
    const safeMinutes = clampMinutes(minutes);
    const seconds = safeMinutes * 60;
    this.clearTickInterval();
    this.clearRingInterval();
    this.pausedRemainingMs = null;
    if (this.state.phase === 'ringing') {
      phoebeVoice.stop();
    }
    this.emit({
      phase: 'idle',
      durationSeconds: seconds,
      remainingSeconds: seconds,
      shoutCount: 0,
    });
  }

  public start(): void {
    const isFreshStart =
      this.state.phase === 'idle' ||
      this.state.phase === 'ringing' ||
      this.state.remainingSeconds <= 0;

    const startMs = isFreshStart
      ? this.state.durationSeconds * 1000
      : (this.pausedRemainingMs ?? this.state.remainingSeconds * 1000);
    if (startMs <= 0) return;

    phoebeVoice.warmUpFromUserGesture();
    this.clearTickInterval();
    this.clearRingInterval();
    this.bindVisibility();

    const startSeconds = Math.max(1, Math.ceil(startMs / 1000));

    if (this.state.phase === 'ringing') {
      phoebeVoice.stop();
    }

    this.pausedRemainingMs = null;
    this.targetEndAt = Date.now() + startMs;
    this.emit({
      phase: 'running',
      remainingSeconds: startSeconds,
      shoutCount: 0,
    });

    this.tickIntervalId = window.setInterval(() => {
      this.syncRemaining();
    }, 250);
  }

  public pause(): void {
    if (this.state.phase !== 'running') return;
    const exactMs = this.getExactRemainingMs();
    this.syncRemaining();
    if (this.state.phase !== 'running') return;
    this.pausedRemainingMs = exactMs;
    this.clearTickInterval();
    this.emit({ phase: 'paused' });
  }

  public reset(): void {
    this.clearTickInterval();
    this.clearRingInterval();
    this.pausedRemainingMs = null;
    if (this.state.phase === 'ringing') {
      phoebeVoice.stop();
    }
    this.emit({
      phase: 'idle',
      durationSeconds: 0,
      remainingSeconds: 0,
      shoutCount: 0,
    });
  }

  public acknowledge(): void {
    if (this.state.phase !== 'ringing') return;
    this.reset();
  }

  public pokeFeiba(): void {
    phoebeVoice.warmUpFromUserGesture();
    this.triggerFeibaShout(true);
  }
}

export const pomodoroTimer = new PomodoroTimerEngine();
