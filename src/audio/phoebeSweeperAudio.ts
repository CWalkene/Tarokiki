import { releasePlaybackAudioSession } from './audioCompat';
import { createWhiteNoiseBuffer, disconnectOnEnded, sharedAudio } from './sharedAudio';

const SWEEPER_SESSION_OWNER = 'phoebe-sweeper';
const PENDING_SOUND_TTL_MS = 1200;

interface AudioBus {
  ctx: AudioContext;
  dry: GainNode;
  wet: GainNode;
  graphNodes: AudioNode[];
  noise: AudioBuffer;
  activeArpDry: GainNode | null;
  activeArpWet: GainNode | null;
  activeSingleDry: GainNode | null;
  activeSingleWet: GainNode | null;
}

interface PendingSound {
  queuedAt: number;
  play: (bus: AudioBus) => void;
}

const SINGLE_REVEAL_NOTE_HZ = 523.25;

let cachedBus: AudioBus | null = null;
let pendingSound: PendingSound | null = null;
let unsubRunning: (() => void) | null = null;
let visibilityBound = false;

function handleVisibilityChange(): void {
  if (document.visibilityState !== 'visible') {
    releasePlaybackAudioSession(SWEEPER_SESSION_OWNER);
  }
}

sharedAudio.onContextChange((nextCtx) => {
  if (cachedBus && cachedBus.ctx !== nextCtx) {
    cachedBus = null;
  }
});

// 轻微柔化极高频并叠加克制的短延时余韵，兼顾连点干脆度与手机外放清晰度
function getBus(ctx: AudioContext): AudioBus {
  if (cachedBus && cachedBus.ctx === ctx) {
    return cachedBus;
  }

  const masterFilter = ctx.createBiquadFilter();
  masterFilter.type = 'lowpass';
  masterFilter.frequency.value = 5800;
  masterFilter.Q.value = 0.5;

  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -16;
  compressor.knee.value = 20;
  compressor.ratio.value = 3.2;
  compressor.attack.value = 0.005;
  compressor.release.value = 0.12;

  const masterGain = ctx.createGain();
  masterGain.gain.value = 0.94;

  masterFilter.connect(compressor);
  compressor.connect(masterGain);
  masterGain.connect(ctx.destination);

  const dry = ctx.createGain();
  dry.gain.value = 1;
  dry.connect(masterFilter);

  const wet = ctx.createGain();
  wet.gain.value = 0.14;

  const delay = ctx.createDelay(0.35);
  delay.delayTime.value = 0.105;

  const delayTone = ctx.createBiquadFilter();
  delayTone.type = 'lowpass';
  delayTone.frequency.value = 2600;

  const feedback = ctx.createGain();
  feedback.gain.value = 0.16;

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
    activeArpDry: null,
    activeArpWet: null,
    activeSingleDry: null,
    activeSingleWet: null,
  };
  return cachedBus;
}

function fadeOutNodes(
  ctx: AudioContext,
  nodes: ReadonlyArray<GainNode | null>,
  fadeSeconds = 0.025,
): void {
  const now = ctx.currentTime;
  for (const node of nodes) {
    if (!node) continue;
    try {
      node.gain.cancelScheduledValues(now);
      node.gain.setValueAtTime(Math.max(0.0001, node.gain.value), now);
      node.gain.exponentialRampToValueAtTime(0.0001, now + fadeSeconds);
      window.setTimeout(() => {
        try {
          node.disconnect();
        } catch {
          // 忽略已断开节点
        }
      }, Math.ceil((fadeSeconds + 0.04) * 1000));
    } catch {
      // 忽略异常节点
    }
  }
}

function fadeOutActiveArp(bus: AudioBus, fadeSeconds = 0.025): void {
  const targets = [bus.activeArpDry, bus.activeArpWet];
  bus.activeArpDry = null;
  bus.activeArpWet = null;
  fadeOutNodes(bus.ctx, targets, fadeSeconds);
}

// 为每次连锁琶音或单格音建独立分组增益，连点时软收尾上一组避免叠音发糊
function createVoiceGroup(
  bus: AudioBus,
  slot: 'arp' | 'single',
  wetLevel: number,
  cleanupAfterSeconds: number,
): { dry: AudioNode; wet: AudioNode } {
  const { ctx } = bus;
  if (slot === 'arp') {
    fadeOutActiveArp(bus);
  } else {
    const prev = [bus.activeSingleDry, bus.activeSingleWet];
    bus.activeSingleDry = null;
    bus.activeSingleWet = null;
    fadeOutNodes(ctx, prev, 0.022);
  }

  const dryGroup = ctx.createGain();
  dryGroup.gain.value = 1;
  dryGroup.connect(bus.dry);

  const wetGroup = ctx.createGain();
  wetGroup.gain.value = wetLevel;
  wetGroup.connect(bus.wet);

  if (slot === 'arp') {
    bus.activeArpDry = dryGroup;
    bus.activeArpWet = wetGroup;
  } else {
    bus.activeSingleDry = dryGroup;
    bus.activeSingleWet = wetGroup;
  }

  window.setTimeout(() => {
    if (slot === 'arp') {
      if (bus.activeArpDry === dryGroup) bus.activeArpDry = null;
      if (bus.activeArpWet === wetGroup) bus.activeArpWet = null;
    } else {
      if (bus.activeSingleDry === dryGroup) bus.activeSingleDry = null;
      if (bus.activeSingleWet === wetGroup) bus.activeSingleWet = null;
    }
    try {
      dryGroup.disconnect();
    } catch {
      // 忽略已断开节点
    }
    try {
      wetGroup.disconnect();
    } catch {
      // 忽略已断开节点
    }
  }, Math.ceil(cleanupAfterSeconds * 1000));

  return { dry: dryGroup, wet: wetGroup };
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

function scheduleSound(play: (bus: AudioBus) => void, fromUserGesture = true): void {
  ensureRunningListener();
  const ctx = fromUserGesture
    ? sharedAudio.ensureContext({
        fromUserGesture: true,
        sessionOwner: SWEEPER_SESSION_OWNER,
      })
    : sharedAudio.getContext();

  if (ctx && ctx.state === 'running') {
    pendingSound = null;
    play(getBus(ctx));
    return;
  }

  pendingSound = { queuedAt: performance.now(), play };
  // ensureContext 已在手势路径发起 resume；此处仅在非手势路径补试一次恢复
  if (ctx && !fromUserGesture) {
    void sharedAudio.resume(ctx);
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
  if (cachedBus) {
    fadeOutActiveArp(cachedBus, 0.02);
    const singles = [cachedBus.activeSingleDry, cachedBus.activeSingleWet];
    cachedBus.activeSingleDry = null;
    cachedBus.activeSingleWet = null;
    fadeOutNodes(cachedBus.ctx, singles, 0.02);
  }
  if (unsubRunning) {
    unsubRunning();
    unsubRunning = null;
  }
  if (visibilityBound && typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    visibilityBound = false;
  }
  releasePlaybackAudioSession(SWEEPER_SESSION_OWNER);
}

/** 极短促软触噪声，给点击提供温润纸面/木壳质感 */
function triggerSoftTap(
  bus: AudioBus,
  startTime: number,
  centerHz: number,
  volume: number,
  duration = 0.016,
  q = 1.3,
): void {
  const { ctx } = bus;
  const src = ctx.createBufferSource();
  src.buffer = bus.noise;

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = centerHz;
  filter.Q.value = q;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(volume, startTime + 0.0025);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(bus.dry);
  disconnectOnEnded(src, [filter, gain]);

  const maxOffset = Math.max(0, bus.noise.duration - duration - 0.01);
  src.start(startTime, maxOffset * Math.random());
  src.stop(startTime + duration + 0.008);
}

/** 圆润木质/水滴短敲（默认纯正弦 + 微幅阻尼下沉，高频连点也耐听） */
function triggerWoodTap(
  bus: AudioBus,
  startTime: number,
  startHz: number,
  endHz: number,
  duration: number,
  volume: number,
  type: OscillatorType = 'sine',
): void {
  const { ctx } = bus;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(startHz, startTime);
  if (endHz !== startHz) {
    osc.frequency.exponentialRampToValueAtTime(endHz, startTime + duration * 0.72);
  }

  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(volume, startTime + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  osc.connect(gain);
  gain.connect(bus.dry);
  disconnectOnEnded(osc, [gain]);
  osc.start(startTime);
  osc.stop(startTime + duration + 0.015);
}

/** 干净无滑音的卡林巴/钢片琴柔和单音 */
function triggerSoftChime(
  bus: AudioBus,
  startTime: number,
  freq: number,
  volume: number,
  decay: number,
  dest: { dry: AudioNode; wet?: AudioNode } = { dry: bus.dry },
): void {
  const { ctx } = bus;

  const body = ctx.createOscillator();
  const bodyGain = ctx.createGain();
  body.type = 'sine';
  body.frequency.setValueAtTime(freq, startTime);

  bodyGain.gain.setValueAtTime(0.0001, startTime);
  bodyGain.gain.linearRampToValueAtTime(volume, startTime + 0.006);
  bodyGain.gain.exponentialRampToValueAtTime(0.0001, startTime + decay);

  body.connect(bodyGain);
  bodyGain.connect(dest.dry);
  if (dest.wet) bodyGain.connect(dest.wet);
  disconnectOnEnded(body, [bodyGain]);
  body.start(startTime);
  body.stop(startTime + decay + 0.03);

  const over = ctx.createOscillator();
  const overGain = ctx.createGain();
  over.type = 'sine';
  over.frequency.setValueAtTime(freq * 2, startTime);

  overGain.gain.setValueAtTime(0.0001, startTime);
  overGain.gain.linearRampToValueAtTime(volume * 0.12, startTime + 0.005);
  overGain.gain.exponentialRampToValueAtTime(0.0001, startTime + Math.min(0.12, decay * 0.42));

  over.connect(overGain);
  overGain.connect(dest.dry);
  if (dest.wet) overGain.connect(dest.wet);
  disconnectOnEnded(over, [overGain]);
  over.start(startTime);
  over.stop(startTime + 0.14);
}

/** 翻开格子：单格干爽轻敲，小范围干脆拨音，连锁展开时随规模弹奏清澈五声琶音 */
export function playSweeperRevealSound(revealedCount: number, muted: boolean): void {
  if (muted) return;
  scheduleSound((bus) => {
    const now = bus.ctx.currentTime;
    const jitter = 0.96 + Math.random() * 0.08;

    if (revealedCount >= 6) {
      triggerSoftTap(bus, now, 1680 * jitter, 0.052, 0.013, 1.4);
      triggerWoodTap(bus, now, 360 * jitter, 240 * jitter, 0.048, 0.14);
      const arp =
        revealedCount >= 28
          ? [329.63, 392.0, 523.25, 659.25, 783.99]
          : revealedCount >= 14
            ? [392.0, 523.25, 659.25, 783.99]
            : [392.0, 523.25, 659.25];
      const step = arp.length >= 5 ? 0.04 : 0.046;
      const lastDecay = 0.3;
      const group = createVoiceGroup(bus, 'arp', 0.72, (arp.length - 1) * step + lastDecay + 0.12);
      arp.forEach((freq, idx) => {
        const isFinal = idx === arp.length - 1;
        triggerSoftChime(
          bus,
          now + 0.01 + idx * step,
          freq,
          0.145 - idx * 0.01,
          isFinal ? lastDecay : 0.24,
          group,
        );
      });
    } else if (revealedCount >= 2) {
      triggerSoftTap(bus, now, 1680 * jitter, 0.048, 0.012, 1.35);
      triggerWoodTap(bus, now, 210, 125, 0.036, 0.09);
      const group = createVoiceGroup(bus, 'arp', 0.45, 0.38);
      triggerSoftChime(bus, now + 0.004, 523.25, 0.115, 0.2, group);
      triggerSoftChime(bus, now + 0.044, 659.25, 0.105, 0.22, group);
    } else {
      const group = createVoiceGroup(bus, 'single', 0.42, 0.38);
      triggerSoftTap(bus, now, 1450 * jitter, 0.028, 0.011, 1.2);
      triggerWoodTap(bus, now, 185, 115, 0.032, 0.075);
      triggerSoftChime(bus, now + 0.003, SINGLE_REVEAL_NOTE_HZ, 0.13, 0.24, group);
    }
  }, true);
}

/** 插旗（紧致干脆的落针“笃-咔”）/ 取消插旗（轻柔拔起弱反馈），与翻格打开感区分开 */
export function playSweeperFlagSound(
  placed: boolean,
  muted: boolean,
  fromUserGesture = true,
): void {
  if (muted) return;
  scheduleSound((bus) => {
    const now = bus.ctx.currentTime;
    if (placed) {
      triggerSoftTap(bus, now, 2400, 0.075, 0.011, 2.2);
      triggerWoodTap(bus, now, 290, 185, 0.052, 0.22);
      triggerWoodTap(bus, now + 0.018, 1046.5, 980, 0.042, 0.072, 'triangle');
    } else {
      triggerSoftTap(bus, now, 980, 0.042, 0.014, 1.2);
      triggerWoodTap(bus, now, 295, 200, 0.042, 0.14);
    }
  }, fromUserGesture);
}

/** 踩雷瞬间即时短促“咯噔”触感音，垫在异步加载/带静音头的人声之前 */
export function playSweeperHitSound(muted: boolean): void {
  if (muted) return;
  scheduleSound((bus) => {
    const now = bus.ctx.currentTime;
    fadeOutActiveArp(bus, 0.015);
    triggerSoftTap(bus, now, 420, 0.09, 0.045, 0.9);
    triggerWoodTap(bus, now, 210, 92, 0.11, 0.24);
    triggerWoodTap(bus, now, 330, 180, 0.07, 0.08, 'triangle');
  }, true);
}

/** 全部避开菲比通关后的温暖清澈 C 大调琶音 */
export function playSweeperWinSound(muted: boolean): void {
  if (muted) return;
  scheduleSound((bus) => {
    const now = bus.ctx.currentTime;
    const notes = [392.0, 523.25, 659.25, 783.99, 1046.5];
    const step = 0.072;
    const group = createVoiceGroup(bus, 'arp', 1, (notes.length - 1) * step + 0.78);
    triggerSoftTap(bus, now, 1680, 0.045, 0.014, 1.4);
    notes.forEach((freq, idx) => {
      const start = now + idx * step;
      const isFinal = idx === notes.length - 1;
      triggerSoftChime(
        bus,
        start,
        freq,
        isFinal ? 0.165 : 0.14 - idx * 0.008,
        isFinal ? 0.62 : 0.42,
        group,
      );
    });
    triggerSoftChime(bus, now + (notes.length - 1) * step, 1318.51, 0.095, 0.58, group);
  }, true);
}
