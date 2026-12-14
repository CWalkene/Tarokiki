import type { Track } from '../../types/music';
import { resolveAsset } from '../../utils/assets';
import { acquirePlaybackAudioSession, releasePlaybackAudioSession } from '../../utils/audioCompat';
import { sharedAudio } from '../../utils/sharedAudio';

const IOS_FADE_SESSION_OWNER = 'radio-ios-fade';

export interface IOSFadeHooks {
  getAudio: () => HTMLAudioElement | null;
  getActiveTrackId: () => string;
  isFadeWindowActive: () => boolean;
  isCountdownMuted: () => boolean;
  getFadeEndAt: () => number | null;
  canTakeOverDecode: () => boolean;
  muteForCountdown: () => void;
  clearFallbackTimer: () => void;
}

interface ActiveBufferFade {
  source: AudioBufferSourceNode;
  gain: GainNode;
  timerId: number | null;
}

// 仅在 audio.volume 只读平台（iOS/iPadOS）按需复用共享 AudioContext 无缝接管淡出，避免污染主 Audio 实例
export class IOSFadeController {
  private bufferCache: { trackId: string; ctx: AudioContext; buffer: AudioBuffer } | null = null;
  private loadingTrackId: string | null = null;
  private abortController: AbortController | null = null;
  private activeFade: ActiveBufferFade | null = null;
  private unsubContextChange: () => void;

  constructor() {
    this.unsubContextChange = sharedAudio.onContextChange((nextCtx) => {
      if (this.bufferCache && this.bufferCache.ctx !== nextCtx) {
        this.bufferCache = null;
      }
      this.abortController?.abort();
      this.abortController = null;
      this.loadingTrackId = null;
      this.stopActiveFade();
    });
  }

  public hasActiveFade(): boolean {
    return this.activeFade !== null;
  }

  public resumeIfNeeded(): void {
    if (!this.activeFade) return;
    void sharedAudio.resume();
  }

  public stopActiveFade(): void {
    const active = this.activeFade;
    if (!active) return;
    this.activeFade = null;
    if (active.timerId !== null) {
      window.clearTimeout(active.timerId);
    }
    active.source.onended = null;
    try {
      active.source.stop();
    } catch {
      // 忽略已停止节点
    }
    try {
      active.source.disconnect();
      active.gain.disconnect();
    } catch {
      // 忽略断开异常
    }
  }

  public startFade(trackId: string, durationMs: number, hooks: IOSFadeHooks): boolean {
    const audio = hooks.getAudio();
    const ctx = sharedAudio.getContext();
    const cached = this.bufferCache;
    if (!audio || !ctx || !cached || cached.trackId !== trackId || cached.ctx !== ctx) {
      return false;
    }

    acquirePlaybackAudioSession(IOS_FADE_SESSION_OWNER);
    if (ctx.state !== 'running') {
      void sharedAudio.resume(ctx).then((running) => {
        if (
          !running ||
          !hooks.isFadeWindowActive() ||
          this.activeFade ||
          hooks.isCountdownMuted() ||
          hooks.getActiveTrackId() !== trackId
        ) {
          return;
        }
        const remainingMs = (hooks.getFadeEndAt() ?? 0) - performance.now();
        if (remainingMs >= 200 && this.startFade(trackId, remainingMs, hooks)) {
          hooks.clearFallbackTimer();
        }
      });
      return false;
    }

    const offset = Math.max(0, audio.currentTime || 0);
    const remainingTrackSec = cached.buffer.duration - offset;
    if (remainingTrackSec <= 0.08) {
      hooks.muteForCountdown();
      return true;
    }

    this.stopActiveFade();

    try {
      const source = ctx.createBufferSource();
      source.buffer = cached.buffer;
      const gain = ctx.createGain();
      source.connect(gain);
      gain.connect(ctx.destination);

      const now = ctx.currentTime;
      const fadeSec = Math.max(0.05, Math.min(durationMs / 1000, remainingTrackSec));
      const attackSec = Math.min(0.025, fadeSec * 0.15);

      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(1, now + attackSec);

      // 分段线性斜坡近似二次感知衰减，进入 10 秒立刻可听出渐弱且规避 Safari 的 exponentialRamp(0) 抛错
      const segments = 12;
      const rampSpan = Math.max(0.02, fadeSec - attackSec);
      for (let i = 1; i <= segments; i += 1) {
        const p = i / segments;
        const targetGain = i === segments ? 0 : Math.pow(1 - p, 2);
        gain.gain.linearRampToValueAtTime(targetGain, now + attackSec + rampSpan * p);
      }

      hooks.muteForCountdown();
      source.start(now, offset);

      const timerId = window.setTimeout(() => {
        this.stopActiveFade();
      }, Math.ceil(fadeSec * 1000) + 120);

      const entry: ActiveBufferFade = { source, gain, timerId };
      this.activeFade = entry;
      source.onended = () => {
        if (this.activeFade === entry) {
          this.stopActiveFade();
        }
      };
      return true;
    } catch {
      this.stopActiveFade();
      return false;
    }
  }

  public prepare(fromUserGesture: boolean, track: Track | undefined, hooks: IOSFadeHooks): void {
    const ctx = fromUserGesture
      ? sharedAudio.ensureContext({
          fromUserGesture: true,
          sessionOwner: IOS_FADE_SESSION_OWNER,
        })
      : sharedAudio.getContext();

    if (!ctx || !track) return;
    if (
      (this.bufferCache?.trackId === track.id && this.bufferCache.ctx === ctx) ||
      this.loadingTrackId === track.id
    ) {
      return;
    }

    this.abortController?.abort();
    const controller = new AbortController();
    this.abortController = controller;
    this.loadingTrackId = track.id;

    const targetCtx = ctx;
    void sharedAudio
      .decodeUrl(targetCtx, resolveAsset(track.audio), {
        signal: controller.signal,
        keepRawBytes: false,
      })
      .then((decoded) => {
        if (!decoded || controller.signal.aborted || sharedAudio.getContext() !== targetCtx) {
          return;
        }
        this.bufferCache = { trackId: track.id, ctx: targetCtx, buffer: decoded };

        // 若解码完成瞬间已进入淡出窗口且尚未被兜底静音，立即接管剩余时间平滑淡出
        if (
          hooks.isFadeWindowActive() &&
          !this.activeFade &&
          !hooks.isCountdownMuted() &&
          hooks.canTakeOverDecode() &&
          hooks.getActiveTrackId() === track.id
        ) {
          const remainingMs = (hooks.getFadeEndAt() ?? 0) - performance.now();
          if (remainingMs >= 250 && this.startFade(track.id, remainingMs, hooks)) {
            hooks.clearFallbackTimer();
          }
        }
      })
      .finally(() => {
        if (this.loadingTrackId === track.id) {
          this.loadingTrackId = null;
        }
        if (this.abortController === controller) {
          this.abortController = null;
        }
      });
  }

  public release(): void {
    this.abortController?.abort();
    this.abortController = null;
    this.loadingTrackId = null;
    this.bufferCache = null;
    this.stopActiveFade();
    releasePlaybackAudioSession(IOS_FADE_SESSION_OWNER);
  }

  public dispose(): void {
    this.unsubContextChange();
    this.release();
  }
}
