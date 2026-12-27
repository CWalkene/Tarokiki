import { releasePlaybackAudioSession } from './audioCompat';
import type { PinballSoundEvent } from './pinballGame';
import { safeStopAndDisconnect, sharedAudio } from './sharedAudio';

const PINBALL_SESSION_OWNER = 'phoebe-pinball';

// C 大调五声音阶频率，连击撞击 Bumper 时逐级升调更悦耳
const PENTATONIC = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51];

function ensureCtx(): AudioContext | null {
  return sharedAudio.ensureContext({
    fromUserGesture: true,
    sessionOwner: PINBALL_SESSION_OWNER,
  });
}

export function warmUpPinballAudio(): void {
  ensureCtx();
}

export function releasePinballAudioSession(): void {
  releasePlaybackAudioSession(PINBALL_SESSION_OWNER);
}

function playTone(
  ctx: AudioContext,
  options: {
    freq: number;
    endFreq?: number;
    type?: OscillatorType;
    duration: number;
    volume: number;
    delay?: number;
  },
): void {
  const now = ctx.currentTime + (options.delay ?? 0);
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = options.type ?? 'triangle';
  osc.frequency.setValueAtTime(options.freq, now);
  if (options.endFreq !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, options.endFreq), now + options.duration);
  }
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(options.volume, now + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + options.duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.onended = () => {
    safeStopAndDisconnect(osc);
    safeStopAndDisconnect(gain);
  };
  try {
    osc.start(now);
    osc.stop(now + options.duration + 0.02);
  } catch {
    safeStopAndDisconnect(osc);
    safeStopAndDisconnect(gain);
  }
}

export function playPinballSound(event: PinballSoundEvent): void {
  if (event.type === 'voice') return;
  const ctx = sharedAudio.getContext() ?? ensureCtx();
  if (!ctx || ctx.state !== 'running') return;

  switch (event.type) {
    case 'flipper':
      playTone(ctx, { freq: 185, endFreq: 95, type: 'triangle', duration: 0.045, volume: 0.09 });
      playTone(ctx, { freq: 420, endFreq: 210, type: 'sine', duration: 0.025, volume: 0.04 });
      break;
    case 'launch':
      playTone(ctx, {
        freq: 140,
        endFreq: 420 + event.power * 240,
        type: 'triangle',
        duration: 0.16,
        volume: 0.11,
      });
      break;
    case 'bumper': {
      const idx = Math.min(PENTATONIC.length - 1, Math.max(0, (event.combo - 1) % PENTATONIC.length));
      const baseFreq = PENTATONIC[idx] * (event.isMini ? 1.25 : 1);
      playTone(ctx, {
        freq: baseFreq,
        endFreq: baseFreq * 1.18,
        type: event.isMini ? 'sine' : 'triangle',
        duration: event.isMini ? 0.08 : 0.13,
        volume: (event.isMini ? 0.07 : 0.11) * Math.min(1.2, event.intensity),
      });
      if (!event.isMini) {
        playTone(ctx, {
          freq: baseFreq * 1.5,
          type: 'sine',
          duration: 0.11,
          volume: 0.045,
          delay: 0.015,
        });
      }
      break;
    }
    case 'slingshot':
      playTone(ctx, { freq: 290, endFreq: 165, type: 'square', duration: 0.06, volume: 0.045 });
      playTone(ctx, { freq: 520, endFreq: 390, type: 'sine', duration: 0.08, volume: 0.06 });
      break;
    case 'target':
      if (event.cleared) {
        [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
          playTone(ctx, { freq, type: 'triangle', duration: 0.22, volume: 0.085, delay: i * 0.055 });
        });
      } else {
        const freq = 440 + event.litCount * 52;
        playTone(ctx, { freq, endFreq: freq * 1.2, type: 'triangle', duration: 0.11, volume: 0.08 });
      }
      break;
    case 'rollover':
      if (event.levelUp) {
        [659.25, 783.99, 987.77, 1318.51].forEach((freq, i) => {
          playTone(ctx, { freq, type: 'sine', duration: 0.2, volume: 0.085, delay: i * 0.05 });
        });
      } else {
        const freq = 740 + event.litCount * 95;
        playTone(ctx, { freq, type: 'sine', duration: 0.09, volume: 0.065 });
      }
      break;
    case 'multiball':
      [523.25, 659.25, 783.99, 1046.5, 1318.51].forEach((freq, i) => {
        playTone(ctx, { freq, type: 'triangle', duration: 0.26, volume: 0.09, delay: i * 0.06 });
      });
      break;
    case 'ballSave':
      playTone(ctx, { freq: 523.25, endFreq: 783.99, type: 'sine', duration: 0.16, volume: 0.085 });
      playTone(ctx, { freq: 783.99, endFreq: 1046.5, type: 'sine', duration: 0.2, volume: 0.085, delay: 0.11 });
      break;
    case 'nudge':
      playTone(ctx, { freq: 110, endFreq: 60, type: 'triangle', duration: 0.09, volume: 0.1 });
      break;
    case 'tiltWarning':
      playTone(ctx, {
        freq: event.tilted ? 150 : 230,
        endFreq: event.tilted ? 95 : 190,
        type: 'sawtooth',
        duration: event.tilted ? 0.32 : 0.14,
        volume: 0.06,
      });
      break;
    case 'drain':
      playTone(ctx, { freq: 330, endFreq: 130, type: 'triangle', duration: 0.26, volume: 0.085 });
      break;
    case 'gameOver':
      [392.0, 349.23, 329.63, 261.63].forEach((freq, i) => {
        playTone(ctx, { freq, type: 'triangle', duration: 0.28, volume: 0.08, delay: i * 0.11 });
      });
      break;
  }
}
