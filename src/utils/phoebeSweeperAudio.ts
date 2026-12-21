import { releasePlaybackAudioSession } from './audioCompat';
import { createWhiteNoiseBuffer, disconnectOnEnded, sharedAudio } from './sharedAudio';

const SWEEPER_SESSION_OWNER = 'phoebe-sweeper';
const PENDING_SOUND_TTL_MS = 1200;

interface AudioBus {
  ctx: AudioContext;
  output: GainNode;
  noise: AudioBuffer;
}

interface PendingSound {
  queuedAt: number;
  play: (bus: AudioBus) => void;
}

let cachedBus: AudioBus | null = null;
let pendingSound: PendingSound | null = null;
let unsubRunning: (() => void) | null = null;

sharedAudio.onContextChange((nextCtx) => {
  if (cachedBus && cachedBus.ctx !== nextCtx) {
    cachedBus = null;
  }
});

// 经压缩限幅抬升中高频泛音与瞬态响度，确保手机小喇叭外放或开着 BGM 时仍清晰清脆
function getBus(ctx: AudioContext): AudioBus {
  if (cachedBus && cachedBus.ctx === ctx) {
    return cachedBus;
  }

  const output = ctx.createGain();
  output.gain.value = 1.6;

  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -10;
  compressor.knee.value = 12;
  compressor.ratio.value = 8;
  compressor.attack.value = 0.002;
  compressor.release.value = 0.08;

  output.connect(compressor);
  compressor.connect(ctx.destination);

  cachedBus = {
    ctx,
    output,
    noise: createWhiteNoiseBuffer(ctx, 0.08),
  };
  return cachedBus;
}

function flushPendingSound(ctx: AudioContext): void {
  const pending = pendingSound;
  pendingSound = null;
  if (!pending) return;
  if (performance.now() - pending.queuedAt > PENDING_SOUND_TTL_MS) return;
  if (ctx.state !== 'running') return;
  pending.play(getBus(ctx));
}

function ensureRunningListener(): void {
  if (unsubRunning) return;
  unsubRunning = sharedAudio.onRunning((ctx) => {
    flushPendingSound(ctx);
  });
}

function scheduleSound(play: (bus: AudioBus) => void, fromUserGesture = true): void {
  ensureRunningListener();
  const ctx = fromUserGesture
    ? sharedAudio.ensureContext({
        fromUserGesture: true,
        sessionOwner: SWEEPER_SESSION_OWNER,
      })
    : sharedAudio.getContext();

  if (ctx && ctx.state === 'running') {
    play(getBus(ctx));
    return;
  }

  pendingSound = { queuedAt: performance.now(), play };
  if (ctx && fromUserGesture) {
    void sharedAudio.resume(ctx).then((running) => {
      if (running && pendingSound) {
        flushPendingSound(ctx);
      }
    });
  }
}

export function warmUpSweeperAudio(): void {
  ensureRunningListener();
  const ctx = sharedAudio.ensureContext({
    fromUserGesture: true,
    sessionOwner: SWEEPER_SESSION_OWNER,
  });
  if (ctx && ctx.state === 'running') {
    getBus(ctx);
  }
}

export function releaseSweeperAudioSession(): void {
  pendingSound = null;
  if (unsubRunning) {
    unsubRunning();
    unsubRunning = null;
  }
  releasePlaybackAudioSession(SWEEPER_SESSION_OWNER);
}

function triggerClick(bus: AudioBus, startTime: number, centerHz: number, volume: number): void {
  const { ctx } = bus;
  const src = ctx.createBufferSource();
  src.buffer = bus.noise;

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = centerHz;
  filter.Q.value = 1.4;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(volume, startTime + 0.003);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.022);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(bus.output);
  disconnectOnEnded(src, [filter, gain]);
  src.start(startTime);
  src.stop(startTime + 0.03);
}

function triggerNote(
  bus: AudioBus,
  startTime: number,
  startHz: number,
  endHz: number,
  duration: number,
  volume: number,
  withHarmonic = true,
): void {
  const { ctx } = bus;

  const body = ctx.createOscillator();
  const bodyGain = ctx.createGain();
  body.type = 'triangle';
  body.frequency.setValueAtTime(startHz, startTime);
  if (endHz !== startHz) {
    body.frequency.exponentialRampToValueAtTime(endHz, startTime + duration * 0.78);
  }

  bodyGain.gain.setValueAtTime(0.0001, startTime);
  bodyGain.gain.linearRampToValueAtTime(volume, startTime + 0.006);
  bodyGain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  body.connect(bodyGain);
  bodyGain.connect(bus.output);
  disconnectOnEnded(body, [bodyGain]);
  body.start(startTime);
  body.stop(startTime + duration + 0.025);

  if (withHarmonic) {
    const over = ctx.createOscillator();
    const overGain = ctx.createGain();
    over.type = 'sine';
    over.frequency.setValueAtTime(startHz * 2, startTime);
    if (endHz !== startHz) {
      over.frequency.exponentialRampToValueAtTime(endHz * 2, startTime + duration * 0.6);
    }

    overGain.gain.setValueAtTime(0.0001, startTime);
    overGain.gain.linearRampToValueAtTime(volume * 0.34, startTime + 0.004);
    overGain.gain.exponentialRampToValueAtTime(0.0001, startTime + Math.min(0.11, duration * 0.55));

    over.connect(overGain);
    overGain.connect(bus.output);
    disconnectOnEnded(over, [overGain]);
    over.start(startTime);
    over.stop(startTime + 0.13);
  }
}

/** 翻开格子时的清脆气泡木琴音，连锁展开大片区域时弹奏上行三音 */
export function playSweeperRevealSound(revealedCount: number, muted: boolean): void {
  if (muted) return;
  scheduleSound((bus) => {
    const now = bus.ctx.currentTime;
    if (revealedCount >= 6) {
      triggerClick(bus, now, 2200, 0.14);
      triggerNote(bus, now, 523.25, 587.33, 0.13, 0.24);
      triggerNote(bus, now + 0.04, 659.25, 783.99, 0.16, 0.22);
      triggerNote(bus, now + 0.08, 783.99, 1046.5, 0.2, 0.2);
    } else {
      triggerClick(bus, now, 1850, 0.12);
      triggerNote(bus, now, 620, 440, 0.1, 0.26);
    }
  }, true);
}

/** 插旗 / 取消插旗的清脆木质轻响（长按定时器回调内复用已预热上下文） */
export function playSweeperFlagSound(
  placed: boolean,
  muted: boolean,
  fromUserGesture = true,
): void {
  if (muted) return;
  scheduleSound((bus) => {
    const now = bus.ctx.currentTime;
    if (placed) {
      triggerClick(bus, now, 2400, 0.11);
      triggerNote(bus, now, 659.25, 987.77, 0.11, 0.25);
    } else {
      triggerClick(bus, now, 1500, 0.09);
      triggerNote(bus, now, 740, 493.88, 0.1, 0.21);
    }
  }, fromUserGesture);
}

/** 全部避开菲比通关后的明亮五声音阶小琶音 */
export function playSweeperWinSound(muted: boolean): void {
  if (muted) return;
  scheduleSound((bus) => {
    const now = bus.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    triggerClick(bus, now, 2600, 0.12);
    notes.forEach((freq, idx) => {
      triggerNote(bus, now + idx * 0.068, freq, freq, 0.42, 0.22);
    });
  }, true);
}
