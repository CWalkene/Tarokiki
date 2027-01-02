import { releasePlaybackAudioSession } from './audioCompat';
import { clamp } from '../lib/random';
import { createWhiteNoiseBuffer, disconnectOnEnded, sharedAudio } from './sharedAudio';

interface PrinterAudioBus {
  ctx: AudioContext;
  dry: GainNode;
  wet: GainNode;
  graphNodes: AudioNode[];
  noise: AudioBuffer;
}

interface PendingSound {
  queuedAt: number;
  play: (bus: PrinterAudioBus) => void;
}

const PRINTER_SESSION_OWNER = 'receipt-printer';
const PENDING_SOUND_TTL_MS = 400;

let cachedBus: PrinterAudioBus | null = null;
let pendingSound: PendingSound | null = null;
let unsubRunning: (() => void) | null = null;
let visibilityBound = false;

function handleVisibilityChange(): void {
  if (document.visibilityState !== 'visible') {
    releasePlaybackAudioSession(PRINTER_SESSION_OWNER);
  }
}

sharedAudio.onContextChange((nextCtx) => {
  if (cachedBus && cachedBus.ctx !== nextCtx) {
    cachedBus = null;
  }
});

/** 柔和滤波 + 动态压缩输出总线与克制短延时，保证机械与撕纸瞬态清晰而不削波爆音 */
function getBus(ctx: AudioContext): PrinterAudioBus {
  if (cachedBus && cachedBus.ctx === ctx) {
    return cachedBus;
  }

  const masterFilter = ctx.createBiquadFilter();
  masterFilter.type = 'lowpass';
  masterFilter.frequency.value = 6200;
  masterFilter.Q.value = 0.55;

  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -14;
  compressor.knee.value = 16;
  compressor.ratio.value = 4.5;
  compressor.attack.value = 0.003;
  compressor.release.value = 0.1;

  const masterGain = ctx.createGain();
  masterGain.gain.value = 0.95;

  masterFilter.connect(compressor);
  compressor.connect(masterGain);
  masterGain.connect(ctx.destination);

  const dry = ctx.createGain();
  dry.gain.value = 1;
  dry.connect(masterFilter);

  const wet = ctx.createGain();
  wet.gain.value = 0.1;

  const delay = ctx.createDelay(0.35);
  delay.delayTime.value = 0.068;

  const delayTone = ctx.createBiquadFilter();
  delayTone.type = 'lowpass';
  delayTone.frequency.value = 2800;

  const feedback = ctx.createGain();
  feedback.gain.value = 0.12;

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
    noise: createWhiteNoiseBuffer(ctx, 1.0),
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

function queuePendingSound(play: (bus: PrinterAudioBus) => void): void {
  ensureRunningListener();
  pendingSound = { queuedAt: performance.now(), play };
}

function ensureGestureBus(): PrinterAudioBus | null {
  ensureRunningListener();
  const ctx = sharedAudio.ensureContext({
    fromUserGesture: true,
    sessionOwner: PRINTER_SESSION_OWNER,
  });
  if (!ctx || ctx.state !== 'running') return null;
  return getBus(ctx);
}

// 非手势回调仅复用已处于 running 的共享上下文，避免误标冻结引发重建死循环
function getActiveBus(): PrinterAudioBus | null {
  const ctx = sharedAudio.getContext();
  if (!ctx || ctx.state !== 'running') return null;
  return getBus(ctx);
}

export function warmUpPrinterAudioFromGesture(): void {
  ensureRunningListener();
  const ctx = sharedAudio.ensureContext({
    fromUserGesture: true,
    sessionOwner: PRINTER_SESSION_OWNER,
  });
  if (ctx && ctx.state === 'running') {
    getBus(ctx);
  }
}

export function warmUpPrinterAudio(): void {
  warmUpPrinterAudioFromGesture();
}

export function releasePrinterAudioSession(): void {
  pendingSound = null;
  if (unsubRunning) {
    unsubRunning();
    unsubRunning = null;
  }
  if (visibilityBound && typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    visibilityBound = false;
  }
  releasePlaybackAudioSession(PRINTER_SESSION_OWNER);
}

/** 实体机械按键按下时的微动开关“咔嗒”声 */
export function playButtonClickSound(): void {
  const play = (bus: PrinterAudioBus) => {
    const { ctx } = bus;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(860, now);
    osc.frequency.exponentialRampToValueAtTime(210, now + 0.032);

    gain.gain.setValueAtTime(0.36, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.04);

    osc.connect(gain);
    gain.connect(bus.dry);
    gain.connect(bus.wet);
    disconnectOnEnded(osc, [gain]);
    osc.start(now);
    osc.stop(now + 0.045);
  };
  const bus = ensureGestureBus();
  if (bus) {
    play(bus);
    return;
  }
  queuePendingSound(play);
}

/** 模拟老式热敏打印机步进电机“滋——咔”单步走纸声 */
export function playPrinterStepTick(stepIndex = 0): void {
  const bus = getActiveBus();
  if (!bus) return;

  const { ctx } = bus;
  const now = ctx.currentTime;
  const jitter = (Math.random() - 0.5) * 18;
  const baseFreq = 220 + (stepIndex % 4) * 12 + jitter;

  // 步进电机锯齿主脉冲
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(baseFreq, now);
  osc.frequency.exponentialRampToValueAtTime(92, now + 0.052);

  const lpf = ctx.createBiquadFilter();
  lpf.type = 'lowpass';
  lpf.frequency.setValueAtTime(2600, now);

  gain.gain.setValueAtTime(0.24, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.058);

  osc.connect(lpf);
  lpf.connect(gain);
  gain.connect(bus.dry);
  disconnectOnEnded(osc, [lpf, gain]);
  osc.start(now);
  osc.stop(now + 0.062);

  // 热敏打印头走纸高频沙沙声
  const noise = ctx.createBufferSource();
  noise.buffer = bus.noise;
  const offset = Math.random() * 0.85;
  const bpf = ctx.createBiquadFilter();
  bpf.type = 'bandpass';
  bpf.frequency.setValueAtTime(2900 + jitter * 24, now);
  bpf.Q.setValueAtTime(0.75, now);

  const nGain = ctx.createGain();
  nGain.gain.setValueAtTime(0.28, now);
  nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);

  noise.connect(bpf);
  bpf.connect(nGain);
  nGain.connect(bus.dry);
  disconnectOnEnded(noise, [bpf, nGain]);
  noise.start(now, offset, 0.055);
}

/**
 * 位移驱动的微颗粒撕纸声：
 * 聚焦 2~4kHz 人耳敏感频段，慢拉时每颗纤维断裂声清晰，快拉时连成干脆的“刺啦啦”。
 */
export function playTearGrain(
  progress: number,
  velocityNorm = 0.5,
  fromUserGesture = false,
): void {
  const play = (bus: PrinterAudioBus) => {
    const { ctx } = bus;
    const now = ctx.currentTime;
    const clampedProgress = clamp(progress, 0, 1);
    const clampedVel = clamp(velocityNorm, 0.3, 1.4);

    const grainDur = 0.034 + Math.random() * 0.016;
    const src = ctx.createBufferSource();
    src.buffer = bus.noise;
    const startOffset = Math.random() * (bus.noise.duration - 0.1);

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    const centerFreq = 2200 + clampedProgress * 2000 + (Math.random() - 0.5) * 700;
    bp.frequency.setValueAtTime(centerFreq, now);
    bp.frequency.exponentialRampToValueAtTime(centerFreq * 1.24, now + grainDur);
    bp.Q.setValueAtTime(0.72 + Math.random() * 0.45, now);

    const gain = ctx.createGain();
    const peak = (0.38 + clampedVel * 0.18) * (0.9 + Math.random() * 0.2);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + grainDur);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(bus.dry);
    disconnectOnEnded(src, [bp, gain]);
    src.start(now, startOffset, grainDur + 0.008);

    // 锯齿“咔”脆点，增强颗粒冲击感
    if (Math.random() < 0.78) {
      const snapOsc = ctx.createOscillator();
      const snapGain = ctx.createGain();
      snapOsc.type = 'triangle';
      snapOsc.frequency.setValueAtTime(2300 + Math.random() * 1400, now);
      snapOsc.frequency.exponentialRampToValueAtTime(520, now + 0.016);

      snapGain.gain.setValueAtTime(0.2 * clampedVel, now);
      snapGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.018);

      snapOsc.connect(snapGain);
      snapGain.connect(bus.dry);
      disconnectOnEnded(snapOsc, [snapGain]);
      snapOsc.start(now);
      snapOsc.stop(now + 0.02);
    }
  };

  if (fromUserGesture) {
    const bus = ensureGestureBus();
    if (bus) {
      play(bus);
      return;
    }
    queuePendingSound(play);
    return;
  }

  const bus = getActiveBus();
  if (bus) play(bus);
}

/** 撕到 100% 彻底断开那一瞬的清脆收尾“嚓！” */
export function playTearFinishSnap(fromUserGesture = false): void {
  const play = (bus: PrinterAudioBus) => {
    const { ctx } = bus;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = bus.noise;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(3100, now);
    bp.frequency.exponentialRampToValueAtTime(5400, now + 0.085);
    bp.Q.setValueAtTime(0.68, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.48, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.115);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(bus.dry);
    gain.connect(bus.wet);
    disconnectOnEnded(src, [bp, gain]);
    src.start(now, Math.random() * 0.8, 0.125);
  };

  if (fromUserGesture) {
    const bus = ensureGestureBus();
    if (bus) {
      play(bus);
      return;
    }
    queuePendingSound(play);
    return;
  }

  const bus = getActiveBus();
  if (bus) play(bus);
}

/** 印章盖下 / 小票落桌的短促敦实闷响 */
export function playStampThudSound(): void {
  const bus = getActiveBus();
  if (!bus) return;

  const { ctx } = bus;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(185, now);
  osc.frequency.exponentialRampToValueAtTime(50, now + 0.09);

  gain.gain.setValueAtTime(0.42, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);

  osc.connect(gain);
  gain.connect(bus.dry);
  gain.connect(bus.wet);
  disconnectOnEnded(osc, [gain]);
  osc.start(now);
  osc.stop(now + 0.11);
}
