import { releasePlaybackAudioSession } from './audioCompat';
import { disconnectOnEnded, sharedAudio } from './sharedAudio';

const SWEEPER_SESSION_OWNER = 'phoebe-sweeper';
const PENDING_SOUND_TTL_MS = 450;

interface PendingSound {
  queuedAt: number;
  play: (ctx: AudioContext) => void;
}

let pendingSound: PendingSound | null = null;
let unsubRunning: (() => void) | null = null;

function flushPendingSound(ctx: AudioContext): void {
  const pending = pendingSound;
  pendingSound = null;
  if (!pending) return;
  if (performance.now() - pending.queuedAt > PENDING_SOUND_TTL_MS) return;
  if (ctx.state !== 'running') return;
  pending.play(ctx);
}

function ensureRunningListener(): void {
  if (unsubRunning) return;
  unsubRunning = sharedAudio.onRunning((ctx) => {
    flushPendingSound(ctx);
  });
}

function scheduleSound(play: (ctx: AudioContext) => void, fromUserGesture = true): void {
  ensureRunningListener();
  const ctx = fromUserGesture
    ? sharedAudio.ensureContext({
        fromUserGesture: true,
        sessionOwner: SWEEPER_SESSION_OWNER,
      })
    : sharedAudio.getContext();

  if (ctx && ctx.state === 'running') {
    play(ctx);
    return;
  }

  pendingSound = { queuedAt: performance.now(), play };
}

export function warmUpSweeperAudio(): void {
  ensureRunningListener();
  sharedAudio.ensureContext({
    fromUserGesture: true,
    sessionOwner: SWEEPER_SESSION_OWNER,
  });
}

export function releaseSweeperAudioSession(): void {
  pendingSound = null;
  if (unsubRunning) {
    unsubRunning();
    unsubRunning = null;
  }
  releasePlaybackAudioSession(SWEEPER_SESSION_OWNER);
}

function playTone(
  ctx: AudioContext,
  startTime: number,
  startHz: number,
  endHz: number,
  duration: number,
  volume: number,
  type: OscillatorType = 'sine',
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(startHz, startTime);
  if (endHz !== startHz) {
    osc.frequency.exponentialRampToValueAtTime(endHz, startTime + duration * 0.8);
  }

  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(volume, startTime + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  disconnectOnEnded(osc, [gain]);
  osc.start(startTime);
  osc.stop(startTime + duration + 0.02);
}

/** 翻开格子时的轻巧气泡点按声，连锁展开大片区域时带一点清脆上扬 */
export function playSweeperRevealSound(revealedCount: number, muted: boolean): void {
  if (muted) return;
  scheduleSound((ctx) => {
    const now = ctx.currentTime;
    if (revealedCount >= 6) {
      playTone(ctx, now, 340, 520, 0.08, 0.2, 'sine');
      playTone(ctx, now + 0.032, 480, 680, 0.095, 0.16, 'triangle');
    } else {
      playTone(ctx, now, 420, 290, 0.06, 0.19, 'sine');
    }
  }, true);
}

/** 插旗 / 取消插旗的柔和轻响（长按定时器回调内复用已预热上下文） */
export function playSweeperFlagSound(
  placed: boolean,
  muted: boolean,
  fromUserGesture = true,
): void {
  if (muted) return;
  scheduleSound((ctx) => {
    const now = ctx.currentTime;
    if (placed) {
      playTone(ctx, now, 520, 740, 0.07, 0.17, 'triangle');
    } else {
      playTone(ctx, now, 580, 390, 0.065, 0.15, 'triangle');
    }
  }, fromUserGesture);
}

/** 全部避开菲比通关后的温暖五声音阶小琶音 */
export function playSweeperWinSound(muted: boolean): void {
  if (muted) return;
  scheduleSound((ctx) => {
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      playTone(ctx, now + idx * 0.075, freq, freq, 0.36, 0.18, 'sine');
    });
  }, true);
}
