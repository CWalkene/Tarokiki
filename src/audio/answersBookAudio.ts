import { releasePlaybackAudioSession } from './audioCompat';
import { createWhiteNoiseBuffer, disconnectOnEnded, sharedAudio } from './sharedAudio';

interface AnswersBookAudioBus {
  ctx: AudioContext;
  dry: GainNode;
  wet: GainNode;
  graphNodes: AudioNode[];
  noise: AudioBuffer;
}

interface PendingSound {
  queuedAt: number;
  play: (bus: AnswersBookAudioBus) => void;
}

const BOOK_SESSION_OWNER = 'answers-book';
const PENDING_SOUND_TTL_MS = 400;

let cachedBus: AnswersBookAudioBus | null = null;
let pendingSound: PendingSound | null = null;
let unsubRunning: (() => void) | null = null;
let visibilityBound = false;

function handleVisibilityChange(): void {
  if (document.visibilityState !== 'visible') {
    releasePlaybackAudioSession(BOOK_SESSION_OWNER);
  }
}

sharedAudio.onContextChange((nextCtx) => {
  if (cachedBus && cachedBus.ctx !== nextCtx) {
    cachedBus = null;
  }
});

function getBus(ctx: AudioContext): AnswersBookAudioBus {
  if (cachedBus && cachedBus.ctx === ctx) {
    return cachedBus;
  }

  const masterFilter = ctx.createBiquadFilter();
  masterFilter.type = 'lowpass';
  masterFilter.frequency.value = 5200;
  masterFilter.Q.value = 0.55;

  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -16;
  compressor.knee.value = 18;
  compressor.ratio.value = 4;
  compressor.attack.value = 0.005;
  compressor.release.value = 0.14;

  const masterGain = ctx.createGain();
  masterGain.gain.value = 0.9;

  masterFilter.connect(compressor);
  compressor.connect(masterGain);
  masterGain.connect(ctx.destination);

  const dry = ctx.createGain();
  dry.gain.value = 1;
  dry.connect(masterFilter);

  const wet = ctx.createGain();
  wet.gain.value = 0.28;

  const delay = ctx.createDelay(0.5);
  delay.delayTime.value = 0.14;

  const delayTone = ctx.createBiquadFilter();
  delayTone.type = 'lowpass';
  delayTone.frequency.value = 2100;

  const feedback = ctx.createGain();
  feedback.gain.value = 0.3;

  wet.connect(delay);
  delay.connect(delayTone);
  delayTone.connect(masterFilter);
  delayTone.connect(feedback);
  feedback.connect(delay);

  cachedBus = {
    ctx,
    dry,
    wet,
    // 保留总线中间节点强引用，防止移动端 WebView/ArkWeb 提前回收导致静音
    graphNodes: [masterFilter, compressor, masterGain, delay, delayTone, feedback],
    noise: createWhiteNoiseBuffer(ctx, 0.9),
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
  if (!unsubRunning) {
    unsubRunning = sharedAudio.onRunning((ctx) => {
      flushPendingSound(ctx);
    });
  }
  if (!visibilityBound && typeof document !== 'undefined') {
    visibilityBound = true;
    document.addEventListener('visibilitychange', handleVisibilityChange);
  }
}

function queuePendingSound(play: (bus: AnswersBookAudioBus) => void): void {
  ensureRunningListener();
  pendingSound = { queuedAt: performance.now(), play };
}

function ensureGestureBus(): AnswersBookAudioBus | null {
  ensureRunningListener();
  const ctx = sharedAudio.ensureContext({
    fromUserGesture: true,
    sessionOwner: BOOK_SESSION_OWNER,
  });
  if (!ctx || ctx.state !== 'running') return null;
  return getBus(ctx);
}

// 非手势回调仅复用已 running 的上下文，避免触发重建死循环
function getActiveBus(): AnswersBookAudioBus | null {
  const ctx = sharedAudio.getContext();
  if (!ctx || ctx.state !== 'running') return null;
  return getBus(ctx);
}

function triggerHarpNote(
  bus: AnswersBookAudioBus,
  startTime: number,
  freq: number,
  volume: number,
  decay: number,
): void {
  const { ctx } = bus;

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, startTime);

  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(volume, startTime + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + decay);

  osc.connect(gain);
  gain.connect(bus.dry);
  gain.connect(bus.wet);
  disconnectOnEnded(osc, [gain]);
  osc.start(startTime);
  osc.stop(startTime + decay + 0.04);

  const over = ctx.createOscillator();
  const overGain = ctx.createGain();
  over.type = 'triangle';
  over.frequency.setValueAtTime(freq * 2, startTime);

  overGain.gain.setValueAtTime(0.0001, startTime);
  overGain.gain.linearRampToValueAtTime(volume * 0.22, startTime + 0.008);
  overGain.gain.exponentialRampToValueAtTime(0.0001, startTime + Math.min(0.22, decay * 0.35));

  over.connect(overGain);
  overGain.connect(bus.dry);
  disconnectOnEnded(over, [overGain]);
  over.start(startTime);
  over.stop(startTime + 0.25);
}

function triggerPaperRustle(
  bus: AnswersBookAudioBus,
  startTime: number,
  centerHz: number,
  duration: number,
  volume: number,
  sweepRatio = 1.32,
): void {
  const { ctx } = bus;
  const src = ctx.createBufferSource();
  src.buffer = bus.noise;
  const maxOffset = Math.max(0.01, bus.noise.duration - duration - 0.05);
  const offset = Math.random() * maxOffset;

  const bpf = ctx.createBiquadFilter();
  bpf.type = 'bandpass';
  bpf.frequency.setValueAtTime(centerHz, startTime);
  bpf.frequency.exponentialRampToValueAtTime(centerHz * sweepRatio, startTime + duration);
  bpf.Q.setValueAtTime(0.95, startTime);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(volume, startTime + duration * 0.28);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  src.connect(bpf);
  bpf.connect(gain);
  gain.connect(bus.dry);
  disconnectOnEnded(src, [bpf, gain]);
  src.start(startTime, offset, duration + 0.02);
}

export function warmUpAnswersBookAudio(): void {
  ensureRunningListener();
  const ctx = sharedAudio.ensureContext({
    fromUserGesture: true,
    sessionOwner: BOOK_SESSION_OWNER,
  });
  if (ctx && ctx.state === 'running') {
    getBus(ctx);
  }
}

export function releaseAnswersBookAudioSession(): void {
  pendingSound = null;
  if (unsubRunning) {
    unsubRunning();
    unsubRunning = null;
  }
  if (visibilityBound && typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    visibilityBound = false;
  }
  releasePlaybackAudioSession(BOOK_SESSION_OWNER);
}

/** 轻按书封 / 开始默念的温润木质轻叩 */
export function playBookTouchSound(muted: boolean): void {
  if (muted) return;
  const play = (bus: AnswersBookAudioBus) => {
    const now = bus.ctx.currentTime;
    const osc = bus.ctx.createOscillator();
    const gain = bus.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(98, now + 0.085);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);

    osc.connect(gain);
    gain.connect(bus.dry);
    disconnectOnEnded(osc, [gain]);
    osc.start(now);
    osc.stop(now + 0.11);

    triggerPaperRustle(bus, now + 0.01, 1450, 0.065, 0.055, 1.18);
  };
  const bus = ensureGestureBus();
  if (bus) {
    play(bus);
    return;
  }
  queuePendingSound(play);
}

/** 书页快速翻掠的轻柔沙沙声 */
export function playPageFlipSound(stepIndex: number, muted: boolean): void {
  if (muted) return;
  const bus = getActiveBus();
  if (!bus) return;
  const now = bus.ctx.currentTime;
  const baseHz = 1350 + (stepIndex % 5) * 140 + (Math.random() - 0.5) * 260;
  const dur = 0.062 + Math.random() * 0.032;
  triggerPaperRustle(bus, now, baseHz, dur, 0.11 + (stepIndex % 2) * 0.025, 1.38);
}

/** 停格揭示答案页的温柔竖琴和弦 */
export function playAnswerRevealSound(isSpecial: boolean, muted: boolean): void {
  if (muted) return;
  const bus = getActiveBus();
  if (!bus) return;
  const now = bus.ctx.currentTime;

  triggerPaperRustle(bus, now, 1180, 0.13, 0.1, 0.78);

  const chord = isSpecial
    ? [392.0, 493.88, 587.33, 783.99, 1174.66] // Gmaj7 + 高音星芒泛音
    : [329.63, 440.0, 523.25, 659.25]; // Am7 温润落页
  chord.forEach((freq, idx) => {
    triggerHarpNote(bus, now + 0.02 + idx * 0.065, freq, 0.095 - idx * 0.01, isSpecial ? 1.15 : 0.86);
  });
}

/** 合上精装书封的沉稳轻响 */
export function playBookCloseSound(muted: boolean): void {
  if (muted) return;
  const play = (bus: AnswersBookAudioBus) => {
    const now = bus.ctx.currentTime;
    triggerPaperRustle(bus, now, 1020, 0.12, 0.12, 0.65);

    const thud = bus.ctx.createOscillator();
    const gain = bus.ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(145, now + 0.045);
    thud.frequency.exponentialRampToValueAtTime(56, now + 0.16);

    gain.gain.setValueAtTime(0.0001, now + 0.045);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.052);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.175);

    thud.connect(gain);
    gain.connect(bus.dry);
    disconnectOnEnded(thud, [gain]);
    thud.start(now + 0.045);
    thud.stop(now + 0.19);
  };
  const bus = ensureGestureBus();
  if (bus) {
    play(bus);
    return;
  }
  queuePendingSound(play);
}
