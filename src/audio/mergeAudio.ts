import { releasePlaybackAudioSession } from './audioCompat';
import { clamp } from '../lib/random';
import { createWhiteNoiseBuffer, disconnectOnEnded, sharedAudio } from './sharedAudio';

// C 大调五声音阶：连击与任意等级叠加都和谐悦耳，不会跑调刺耳
const PENTATONIC_HZ = [
  261.63, // C4
  293.66, // D4
  329.63, // E4
  392.0, // G4
  440.0, // A4
  523.25, // C5
  587.33, // D5
  659.25, // E5
  783.99, // G5
  880.0, // A5
  1046.5, // C6
  1174.66, // D6
  1318.51, // E6
];

interface AudioBus {
  ctx: AudioContext;
  dry: GainNode;
  wet: GainNode;
  graphNodes: AudioNode[];
  noise: AudioBuffer;
}

const MERGE_SESSION_OWNER = 'merge-tarokiki';
const PENDING_SOUND_TTL_MS = 400;

interface PendingSound {
  queuedAt: number;
  play: (bus: AudioBus) => void;
}

let cachedBus: AudioBus | null = null;
let lastBumpAtMs = 0;
let pendingSound: PendingSound | null = null;
let unsubRunning: (() => void) | null = null;
let visibilityBound = false;

function handleVisibilityChange(): void {
  if (document.visibilityState !== 'visible') {
    releasePlaybackAudioSession(MERGE_SESSION_OWNER);
  }
}

sharedAudio.onContextChange((nextCtx) => {
  if (cachedBus && cachedBus.ctx !== nextCtx) {
    cachedBus = null;
  }
});

function getBus(ctx: AudioContext): AudioBus {
  if (cachedBus && cachedBus.ctx === ctx) {
    return cachedBus;
  }

  const masterFilter = ctx.createBiquadFilter();
  masterFilter.type = 'lowpass';
  masterFilter.frequency.value = 5400;
  masterFilter.Q.value = 0.5;

  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -14;
  compressor.knee.value = 18;
  compressor.ratio.value = 4;
  compressor.attack.value = 0.004;
  compressor.release.value = 0.12;

  const masterGain = ctx.createGain();
  masterGain.gain.value = 0.92;

  masterFilter.connect(compressor);
  compressor.connect(masterGain);
  masterGain.connect(ctx.destination);

  const dry = ctx.createGain();
  dry.gain.value = 1;
  dry.connect(masterFilter);

  // 轻柔短延时余韵，让合成音效有圆润空间感而非干瘪蜂鸣
  const wet = ctx.createGain();
  wet.gain.value = 0.22;

  const delay = ctx.createDelay(0.4);
  delay.delayTime.value = 0.115;

  const delayTone = ctx.createBiquadFilter();
  delayTone.type = 'lowpass';
  delayTone.frequency.value = 2400;

  const feedback = ctx.createGain();
  feedback.gain.value = 0.26;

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
    noise: createWhiteNoiseBuffer(ctx, 0.12),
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

function queuePendingSound(play: (bus: AudioBus) => void): void {
  ensureRunningListener();
  pendingSound = { queuedAt: performance.now(), play };
}

function ensureGestureBus(): AudioBus | null {
  ensureRunningListener();
  const ctx = sharedAudio.ensureContext({
    fromUserGesture: true,
    sessionOwner: MERGE_SESSION_OWNER,
  });
  if (!ctx || ctx.state !== 'running') return null;
  return getBus(ctx);
}

// 非手势回调（如 rAF 物理循环）仅复用已处于 running 的共享上下文，避免误标冻结引发重建死循环
function getActiveBus(): AudioBus | null {
  const ctx = sharedAudio.getContext();
  if (!ctx || ctx.state !== 'running') return null;
  return getBus(ctx);
}

/** 柔弹气泡 "boop" 瞬态 */
function triggerBubblePop(
  bus: AudioBus,
  startTime: number,
  startHz: number,
  endHz: number,
  duration: number,
  volume: number,
): void {
  const osc = bus.ctx.createOscillator();
  const gain = bus.ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(startHz, startTime);
  osc.frequency.exponentialRampToValueAtTime(endHz, startTime + duration * 0.72);

  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(volume, startTime + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  osc.connect(gain);
  gain.connect(bus.dry);
  disconnectOnEnded(osc, [gain]);
  osc.start(startTime);
  osc.stop(startTime + duration + 0.015);
}

/** 温润卡林巴 / 八音盒单音（基频圆润 + 快衰减木质泛音） */
function triggerKalimbaNote(
  bus: AudioBus,
  startTime: number,
  freq: number,
  volume: number,
  decay: number,
  sendWet = true,
): void {
  const { ctx } = bus;

  const body = ctx.createOscillator();
  const bodyGain = ctx.createGain();
  body.type = 'sine';
  body.frequency.setValueAtTime(freq, startTime);

  bodyGain.gain.setValueAtTime(0.0001, startTime);
  bodyGain.gain.linearRampToValueAtTime(volume, startTime + 0.008);
  bodyGain.gain.exponentialRampToValueAtTime(0.0001, startTime + decay);

  body.connect(bodyGain);
  bodyGain.connect(bus.dry);
  if (sendWet) bodyGain.connect(bus.wet);
  disconnectOnEnded(body, [bodyGain]);
  body.start(startTime);
  body.stop(startTime + decay + 0.03);

  // 轻柔二次泛音模拟拨片弹性，很快收掉避免刺耳
  const over = ctx.createOscillator();
  const overGain = ctx.createGain();
  over.type = 'triangle';
  over.frequency.setValueAtTime(freq * 2, startTime);

  overGain.gain.setValueAtTime(0.0001, startTime);
  overGain.gain.linearRampToValueAtTime(volume * 0.28, startTime + 0.005);
  overGain.gain.exponentialRampToValueAtTime(0.0001, startTime + Math.min(0.14, decay * 0.42));

  over.connect(overGain);
  overGain.connect(bus.dry);
  disconnectOnEnded(over, [overGain]);
  over.start(startTime);
  over.stop(startTime + 0.16);
}

/** 极短促空气/软壳轻触质感 */
function triggerSoftClick(
  bus: AudioBus,
  startTime: number,
  centerHz: number,
  volume: number,
  duration = 0.018,
): void {
  const { ctx } = bus;
  const src = ctx.createBufferSource();
  src.buffer = bus.noise;

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = centerHz;
  filter.Q.value = 1.6;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(volume, startTime + 0.003);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(bus.dry);
  disconnectOnEnded(src, [filter, gain]);
  src.start(startTime);
  src.stop(startTime + duration + 0.01);
}

export function warmUpMergeAudio(): void {
  ensureRunningListener();
  const ctx = sharedAudio.ensureContext({
    fromUserGesture: true,
    sessionOwner: MERGE_SESSION_OWNER,
  });
  if (ctx && ctx.state === 'running') {
    getBus(ctx);
  }
}

export function releaseMergeAudioSession(): void {
  pendingSound = null;
  if (unsubRunning) {
    unsubRunning();
    unsubRunning = null;
  }
  if (visibilityBound && typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    visibilityBound = false;
  }
  releasePlaybackAudioSession(MERGE_SESSION_OWNER);
}

/** 轻柔释放糯米团子的 "噗噜" 落球声 */
export function playDropSound(tier: number, muted: boolean): void {
  if (muted) return;
  const play = (bus: AudioBus) => {
    const now = bus.ctx.currentTime;
    const pitchFactor = Math.max(0.76, 1.08 - (tier - 1) * 0.065);
    triggerBubblePop(bus, now, 280 * pitchFactor, 155 * pitchFactor, 0.075, 0.13);
    triggerSoftClick(bus, now, 1150 * pitchFactor, 0.04, 0.016);
  };
  const bus = ensureGestureBus();
  if (bus) {
    play(bus);
    return;
  }
  queuePendingSound(play);
}

/** 球体碰撞落地 / 互撞的轻柔闷响（带节流避免堆叠噪杂） */
export function playBumpSound(intensity: number, muted: boolean): void {
  if (muted || intensity < 0.22) return;
  const nowMs = performance.now();
  if (nowMs - lastBumpAtMs < 62) return;
  lastBumpAtMs = nowMs;

  const bus = getActiveBus();
  if (!bus) return;

  const now = bus.ctx.currentTime;
  const clamped = clamp(intensity, 0, 1);
  const jitter = 0.92 + Math.random() * 0.16;
  const vol = 0.025 + clamped * 0.06;

  triggerBubblePop(bus, now, 165 * jitter, 92 * jitter, 0.055, vol);
}

/** Q弹气泡 "啵!" + 五声音阶卡林巴和音 */
export function playMergeSound(newTier: number, combo: number, muted: boolean): void {
  if (muted) return;
  const bus = getActiveBus();
  if (!bus) return;

  const now = bus.ctx.currentTime;
  const stepIndex = clamp(
    newTier - 1 + Math.min(combo - 1, 4),
    0,
    PENTATONIC_HZ.length - 1,
  );
  const baseFreq = PENTATONIC_HZ[stepIndex];
  const popScale = Math.max(0.8, 1.16 - (newTier - 1) * 0.045);

  // Q 弹气泡爆开瞬态（越大声越饱满、起音微沉）
  triggerBubblePop(bus, now, 200 * popScale, 540 * popScale, 0.068, 0.17);
  triggerSoftClick(bus, now, 1900, 0.032, 0.014);

  // 温润五声主音
  const decay = 0.28 + Math.min(newTier, 8) * 0.024;
  triggerKalimbaNote(bus, now + 0.012, baseFreq, 0.16, decay, true);

  // 中高阶额外叠一颗柔和五度/八度泛音，成就感更饱满
  if (newTier >= 4) {
    const harmonyIdx = Math.min(PENTATONIC_HZ.length - 1, stepIndex + 2);
    triggerKalimbaNote(bus, now + 0.045, PENTATONIC_HZ[harmonyIdx], 0.095, decay * 1.1, true);
  }
  if (newTier >= 7) {
    const topIdx = Math.min(PENTATONIC_HZ.length - 1, stepIndex + 4);
    triggerKalimbaNote(bus, now + 0.08, PENTATONIC_HZ[topIdx], 0.08, decay * 1.2, true);
  }
}

/** 双 Lv.9 终极庆祝消除：饱满气泡 + 温柔竖琴琶音 */
export function playGrandMergeSound(muted: boolean): void {
  if (muted) return;
  const bus = getActiveBus();
  if (!bus) return;

  const now = bus.ctx.currentTime;
  triggerBubblePop(bus, now, 180, 620, 0.09, 0.2);
  triggerSoftClick(bus, now, 2200, 0.045, 0.02);

  const arp = [523.25, 659.25, 783.99, 987.77, 1046.5, 1318.51];
  arp.forEach((freq, i) => {
    const start = now + 0.02 + i * 0.055;
    triggerKalimbaNote(bus, start, freq, 0.12 - i * 0.008, 0.56, true);
  });
}

/** 结束提示：温柔轻叹的八音盒下行尾音 */
export function playGameOverSound(muted: boolean): void {
  if (muted) return;
  const bus = getActiveBus();
  if (!bus) return;

  const now = bus.ctx.currentTime;
  const notes = [392.0, 329.63, 293.66, 261.63];
  notes.forEach((freq, i) => {
    const start = now + i * 0.11;
    triggerKalimbaNote(bus, start, freq, 0.11 - i * 0.012, 0.42, true);
  });
}
