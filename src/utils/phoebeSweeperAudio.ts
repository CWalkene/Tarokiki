import { disconnectOnEnded, sharedAudio } from './sharedAudio';

function getReadyContext(): AudioContext | null {
  const ctx = sharedAudio.ensureContext({ fromUserGesture: true });
  if (!ctx || ctx.state !== 'running') return null;
  return ctx;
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
  const ctx = getReadyContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  if (revealedCount >= 6) {
    playTone(ctx, now, 340, 520, 0.075, 0.09, 'sine');
    playTone(ctx, now + 0.032, 480, 680, 0.09, 0.07, 'triangle');
  } else {
    playTone(ctx, now, 420, 290, 0.055, 0.08, 'sine');
  }
}

/** 插旗 / 取消插旗的柔和轻响 */
export function playSweeperFlagSound(placed: boolean, muted: boolean): void {
  if (muted) return;
  const ctx = getReadyContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  if (placed) {
    playTone(ctx, now, 520, 740, 0.065, 0.075, 'triangle');
  } else {
    playTone(ctx, now, 580, 390, 0.06, 0.065, 'triangle');
  }
}

/** 全部避开菲比通关后的温暖五声音阶小琶音 */
export function playSweeperWinSound(muted: boolean): void {
  if (muted) return;
  const ctx = getReadyContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((freq, idx) => {
    playTone(ctx, now + idx * 0.075, freq, freq, 0.36, 0.09, 'sine');
  });
}
