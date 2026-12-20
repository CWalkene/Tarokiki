import { sharedAudio } from './sharedAudio';

let noiseBuffer: AudioBuffer | null = null;
let masterBusCtx: AudioContext | null = null;
let masterBusInput: GainNode | null = null;

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) {
    return noiseBuffer;
  }
  const length = Math.floor(ctx.sampleRate * 1.0);
  const buf = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }
  noiseBuffer = buf;
  return buf;
}

/** 满幅硬限幅输出总线：将机械与撕纸瞬态推至逼近 0dBFS，压过正常音乐响度同时防止爆音 */
function getMasterBus(ctx: AudioContext): AudioNode {
  if (masterBusCtx === ctx && masterBusInput) {
    return masterBusInput;
  }
  const gain = ctx.createGain();
  gain.gain.value = 4.6;

  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -0.5;
  limiter.knee.value = 3;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.0005;
  limiter.release.value = 0.045;

  gain.connect(limiter);
  limiter.connect(ctx.destination);

  masterBusCtx = ctx;
  masterBusInput = gain;
  return gain;
}

function ensureGestureCtx(): AudioContext | null {
  const ctx = sharedAudio.ensureContext({ fromUserGesture: true });
  if (!ctx || ctx.state !== 'running') return null;
  return ctx;
}

// 非手势回调仅复用已处于 running 的共享上下文，避免误标冻结引发重建死循环
function getActiveCtx(): AudioContext | null {
  const ctx = sharedAudio.getContext();
  if (!ctx || ctx.state !== 'running') return null;
  return ctx;
}

export function warmUpPrinterAudio(): void {
  void sharedAudio.ensureContext({ fromUserGesture: true });
}

function disconnectOnEnded(source: AudioScheduledSourceNode, nodes: AudioNode[]): void {
  source.onended = () => {
    for (const node of nodes) {
      try {
        node.disconnect();
      } catch {
        // 忽略已断开节点
      }
    }
  };
}

/** 实体机械按键按下时的微动开关“咔嗒”声 */
export function playButtonClickSound(): void {
  const ctx = ensureGestureCtx();
  if (!ctx) return;

  const out = getMasterBus(ctx);
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(860, now);
  osc.frequency.exponentialRampToValueAtTime(210, now + 0.032);

  gain.gain.setValueAtTime(0.85, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.04);

  osc.connect(gain);
  gain.connect(out);
  disconnectOnEnded(osc, [osc, gain]);
  osc.start(now);
  osc.stop(now + 0.045);
}

/** 模拟老式热敏打印机步进电机“滋——咔”单步走纸声 */
export function playPrinterStepTick(stepIndex = 0): void {
  const ctx = getActiveCtx();
  if (!ctx) return;

  const out = getMasterBus(ctx);
  const now = ctx.currentTime;
  const jitter = (Math.random() - 0.5) * 18;
  const baseFreq = 220 + (stepIndex % 4) * 12 + jitter;

  // 步进电机锯齿主脉冲（55ms 饱满包络，提高听感响度）
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(baseFreq, now);
  osc.frequency.exponentialRampToValueAtTime(92, now + 0.052);

  const lpf = ctx.createBiquadFilter();
  lpf.type = 'lowpass';
  lpf.frequency.setValueAtTime(2600, now);

  gain.gain.setValueAtTime(0.75, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.058);

  osc.connect(lpf);
  lpf.connect(gain);
  gain.connect(out);
  disconnectOnEnded(osc, [osc, lpf, gain]);
  osc.start(now);
  osc.stop(now + 0.062);

  // 热敏打印头走纸高频沙沙声
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);
  const offset = Math.random() * 0.85;
  const bpf = ctx.createBiquadFilter();
  bpf.type = 'bandpass';
  bpf.frequency.setValueAtTime(2900 + jitter * 24, now);
  bpf.Q.setValueAtTime(0.75, now);

  const nGain = ctx.createGain();
  nGain.gain.setValueAtTime(0.85, now);
  nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);

  noise.connect(bpf);
  bpf.connect(nGain);
  nGain.connect(out);
  disconnectOnEnded(noise, [noise, bpf, nGain]);
  noise.start(now, offset, 0.055);
}

/**
 * 位移驱动的微颗粒撕纸声：
 * 加厚至 34~50ms 瞬态能量窗口并聚焦 2~4kHz 人耳敏感频段，
 * 慢拉时每颗纤维断裂声清晰响亮，快拉时连成爆裂感十足的“刺啦啦”。
 */
export function playTearGrain(
  progress: number,
  velocityNorm = 0.5,
  fromUserGesture = false,
): void {
  const ctx = fromUserGesture ? ensureGestureCtx() : getActiveCtx();
  if (!ctx) return;

  const out = getMasterBus(ctx);
  const now = ctx.currentTime;
  const clampedProgress = Math.max(0, Math.min(1, progress));
  const clampedVel = Math.max(0.3, Math.min(1.4, velocityNorm));
  const buf = getNoiseBuffer(ctx);

  const grainDur = 0.034 + Math.random() * 0.016;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const startOffset = Math.random() * (buf.duration - 0.1);

  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  const centerFreq = 2200 + clampedProgress * 2000 + (Math.random() - 0.5) * 700;
  bp.frequency.setValueAtTime(centerFreq, now);
  bp.frequency.exponentialRampToValueAtTime(centerFreq * 1.24, now + grainDur);
  bp.Q.setValueAtTime(0.72 + Math.random() * 0.45, now);

  const gain = ctx.createGain();
  const peak = (1.1 + clampedVel * 0.45) * (0.9 + Math.random() * 0.2);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(peak, now + 0.003);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + grainDur);

  src.connect(bp);
  bp.connect(gain);
  gain.connect(out);
  disconnectOnEnded(src, [src, bp, gain]);
  src.start(now, startOffset, grainDur + 0.008);

  // 锯齿“咔”脆点，增强颗粒冲击感
  if (Math.random() < 0.78) {
    const snapOsc = ctx.createOscillator();
    const snapGain = ctx.createGain();
    snapOsc.type = 'triangle';
    snapOsc.frequency.setValueAtTime(2300 + Math.random() * 1400, now);
    snapOsc.frequency.exponentialRampToValueAtTime(520, now + 0.016);

    snapGain.gain.setValueAtTime(0.55 * clampedVel, now);
    snapGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.018);

    snapOsc.connect(snapGain);
    snapGain.connect(out);
    disconnectOnEnded(snapOsc, [snapOsc, snapGain]);
    snapOsc.start(now);
    snapOsc.stop(now + 0.02);
  }
}

/** 撕到 100% 彻底断开那一瞬的清脆收尾“嚓！” */
export function playTearFinishSnap(fromUserGesture = false): void {
  const ctx = fromUserGesture ? ensureGestureCtx() : getActiveCtx();
  if (!ctx) return;

  const out = getMasterBus(ctx);
  const now = ctx.currentTime;
  const buf = getNoiseBuffer(ctx);
  const src = ctx.createBufferSource();
  src.buffer = buf;

  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(3100, now);
  bp.frequency.exponentialRampToValueAtTime(5400, now + 0.085);
  bp.Q.setValueAtTime(0.68, now);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(1.2, now + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.115);

  src.connect(bp);
  bp.connect(gain);
  gain.connect(out);
  disconnectOnEnded(src, [src, bp, gain]);
  src.start(now, Math.random() * 0.8, 0.125);
}

/** 印章盖下 / 小票落桌的短促敦实闷响 */
export function playStampThudSound(): void {
  const ctx = getActiveCtx();
  if (!ctx) return;

  const out = getMasterBus(ctx);
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(185, now);
  osc.frequency.exponentialRampToValueAtTime(50, now + 0.09);

  gain.gain.setValueAtTime(0.95, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);

  osc.connect(gain);
  gain.connect(out);
  disconnectOnEnded(osc, [osc, gain]);
  osc.start(now);
  osc.stop(now + 0.11);
}
