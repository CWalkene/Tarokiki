import { resolveAsset } from '../lib/assets';
import { releasePlaybackAudioSession } from './audioCompat';
import { registerExclusiveAudio } from './audioFocus';
import { safeStopAndDisconnect, sharedAudio } from './sharedAudio';

export type AmbientSceneId = 'campfire' | 'forest' | 'ocean' | 'vinyl';

export type AmbientLoadingState = Record<AmbientSceneId, boolean>;

export interface AmbientNoiseState {
  activeScene: AmbientSceneId;
  isPlaying: boolean;
  timerMinutes: number;
  remainSeconds: number;
  loadingState: AmbientLoadingState;
}

const AMBIENT_SESSION_OWNER = 'ambient-noise';

const SCENE_AUDIO_PATHS: Record<AmbientSceneId, string> = {
  campfire: 'ambient/campfire.mp3',
  forest: 'ambient/forest.mp3',
  ocean: 'ambient/ocean.mp3',
  vinyl: 'ambient/vinyl.mp3',
};

interface ActiveTrack {
  scene: AmbientSceneId;
  gain: GainNode;
  source: AudioBufferSourceNode;
}

type StateListener = () => void;

const FADE_TIME_CONSTANT = 0.42;
const STOP_DELAY_MS = 1600;

class AmbientNoiseEngine {
  private ctx: AudioContext | null = null;
  private busInput: GainNode | null = null;
  private busNodes: AudioNode[] = [];
  private activeTrack: ActiveTrack | null = null;
  private fadingOutTracks = new Set<{ track: ActiveTrack; timerId: number }>();
  private decodedBuffers = new WeakMap<AudioContext, Partial<Record<AmbientSceneId, AudioBuffer>>>();
  private pendingLoads = new Map<AmbientSceneId, Promise<AudioBuffer | null>>();
  private stateListeners = new Set<StateListener>();

  private state: AmbientNoiseState = {
    activeScene: 'campfire',
    isPlaying: false,
    timerMinutes: 0,
    remainSeconds: 0,
    loadingState: {
      campfire: false,
      forest: false,
      ocean: false,
      vinyl: false,
    },
  };

  private timerEndAt: number | null = null;
  private timerIntervalId: number | null = null;
  private desiredScene: AmbientSceneId | null = null;
  private playSeq = 0;

  constructor() {
    sharedAudio.onContextChange((nextCtx) => {
      if (this.ctx !== nextCtx) {
        this.teardownAllTracks();
      }
    });
  }

  public getState = (): AmbientNoiseState => this.state;

  public subscribe = (listener: StateListener): (() => void) => {
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  };

  public isPlaying(): boolean {
    return this.state.isPlaying;
  }

  private patchState(patch: Partial<AmbientNoiseState>): void {
    const prev = this.state;
    const next: AmbientNoiseState = { ...prev, ...patch };
    if (
      next.activeScene === prev.activeScene &&
      next.isPlaying === prev.isPlaying &&
      next.timerMinutes === prev.timerMinutes &&
      next.remainSeconds === prev.remainSeconds &&
      next.loadingState === prev.loadingState
    ) {
      return;
    }
    this.state = next;
    this.stateListeners.forEach((fn) => fn());
  }

  private setSceneLoading(scene: AmbientSceneId, loading: boolean): void {
    if (this.state.loadingState[scene] === loading) return;
    this.patchState({
      loadingState: { ...this.state.loadingState, [scene]: loading },
    });
  }

  private clearTimerInterval(): void {
    if (this.timerIntervalId !== null) {
      window.clearInterval(this.timerIntervalId);
      this.timerIntervalId = null;
    }
    this.timerEndAt = null;
  }

  private startTimerIfNeeded(): void {
    this.clearTimerInterval();
    if (!this.state.isPlaying || this.state.timerMinutes <= 0) return;

    const seconds =
      this.state.remainSeconds > 0 ? this.state.remainSeconds : this.state.timerMinutes * 60;
    if (seconds !== this.state.remainSeconds) {
      this.patchState({ remainSeconds: seconds });
    }

    this.timerEndAt = Date.now() + seconds * 1000;
    this.timerIntervalId = window.setInterval(() => {
      if (this.timerEndAt === null || !this.state.isPlaying) {
        this.clearTimerInterval();
        return;
      }
      const remaining = Math.max(0, Math.ceil((this.timerEndAt - Date.now()) / 1000));
      if (remaining <= 0) {
        this.clearTimerInterval();
        this.patchState({ timerMinutes: 0, remainSeconds: 0 });
        this.pause();
        return;
      }
      if (remaining !== this.state.remainSeconds) {
        this.patchState({ remainSeconds: remaining });
      }
    }, 500);
  }

  public setTimer(minutes: number): void {
    const safeMinutes = Math.max(0, minutes);
    this.clearTimerInterval();
    this.patchState({
      timerMinutes: safeMinutes,
      remainSeconds: safeMinutes > 0 ? safeMinutes * 60 : 0,
    });
    if (this.state.isPlaying && safeMinutes > 0) {
      this.startTimerIfNeeded();
    }
  }

  private ensureContext(fromUserGesture: boolean): AudioContext | null {
    const ctx = sharedAudio.ensureContext({
      fromUserGesture,
      sessionOwner: AMBIENT_SESSION_OWNER,
    });
    if (!ctx) return null;

    if (this.ctx !== ctx) {
      this.teardownAllTracks();
      this.ctx = ctx;
    }

    if (ctx.state !== 'running') {
      void sharedAudio.resume(ctx);
    }

    return ctx;
  }

  private ensureBus(ctx: AudioContext): AudioNode {
    if (this.busInput && this.ctx === ctx) {
      return this.busInput;
    }
    const busInput = ctx.createGain();
    busInput.gain.value = 1;

    // 动态压缩保护总线，防止切换场景交叉淡出叠加削波
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -10;
    compressor.knee.value = 16;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.006;
    compressor.release.value = 0.18;

    const masterGain = ctx.createGain();
    masterGain.gain.value = 0.95;

    busInput.connect(compressor);
    compressor.connect(masterGain);
    masterGain.connect(ctx.destination);

    this.busInput = busInput;
    // 保留总线中间节点强引用，防止移动端 WebView 提前 GC
    this.busNodes = [busInput, compressor, masterGain];
    return busInput;
  }

  public async preloadScene(scene: AmbientSceneId): Promise<void> {
    const url = resolveAsset(SCENE_AUDIO_PATHS[scene]);
    if (sharedAudio.getCachedRawBytes(url)) return;
    await sharedAudio.fetchRawBytes(url);
  }

  private async loadAudioBuffer(scene: AmbientSceneId, ctx: AudioContext): Promise<AudioBuffer | null> {
    let ctxBuffers = this.decodedBuffers.get(ctx);
    if (!ctxBuffers) {
      ctxBuffers = {};
      this.decodedBuffers.set(ctx, ctxBuffers);
    }
    const cached = ctxBuffers[scene];
    if (cached) return cached;

    const existingPromise = this.pendingLoads.get(scene);
    if (existingPromise) {
      return existingPromise;
    }

    const url = resolveAsset(SCENE_AUDIO_PATHS[scene]);
    let loadTask!: Promise<AudioBuffer | null>;
    loadTask = (async () => {
      this.setSceneLoading(scene, true);
      try {
        const audioBuffer = await sharedAudio.decodeUrl(ctx, url, { keepRawBytes: true });
        if (!audioBuffer || this.ctx !== ctx) return null;
        ctxBuffers[scene] = audioBuffer;
        return audioBuffer;
      } catch {
        return null;
      } finally {
        if (this.pendingLoads.get(scene) === loadTask) {
          this.pendingLoads.delete(scene);
          this.setSceneLoading(scene, false);
        }
      }
    })();

    this.pendingLoads.set(scene, loadTask);
    return loadTask;
  }

  private fadeOutTrack(track: ActiveTrack, ctx: AudioContext): void {
    try {
      track.gain.gain.cancelScheduledValues(ctx.currentTime);
      track.gain.gain.setValueAtTime(track.gain.gain.value, ctx.currentTime);
      track.gain.gain.setTargetAtTime(0, ctx.currentTime, FADE_TIME_CONSTANT);
    } catch {
      // 忽略状态异常
    }

    const entry = {
      track,
      timerId: window.setTimeout(() => {
        this.fadingOutTracks.delete(entry);
        this.stopAndDisconnect(track);
        if (!this.activeTrack && !this.desiredScene && this.fadingOutTracks.size === 0) {
          releasePlaybackAudioSession(AMBIENT_SESSION_OWNER);
        }
      }, STOP_DELAY_MS),
    };
    this.fadingOutTracks.add(entry);
  }

  private stopAndDisconnect(track: ActiveTrack): void {
    safeStopAndDisconnect(track.source);
    safeStopAndDisconnect(track.gain);
  }

  public async playScene(scene: AmbientSceneId, fromUserGesture = true): Promise<void> {
    this.desiredScene = scene;
    const seq = ++this.playSeq;

    const nextRemain =
      this.state.timerMinutes > 0 && this.state.remainSeconds === 0
        ? this.state.timerMinutes * 60
        : this.state.remainSeconds;
    this.patchState({
      activeScene: scene,
      isPlaying: true,
      remainSeconds: nextRemain,
    });
    this.startTimerIfNeeded();

    const ctx = this.ensureContext(fromUserGesture);
    if (!ctx) {
      if (this.playSeq === seq && this.desiredScene === scene) {
        this.desiredScene = null;
        this.clearTimerInterval();
        this.patchState({ isPlaying: false });
      }
      return;
    }

    // 如果当前正在播放别的场景，先平滑淡出旧场景
    if (this.activeTrack && this.activeTrack.scene !== scene) {
      this.fadeOutTrack(this.activeTrack, ctx);
      this.activeTrack = null;
    }

    // 如果已经在播同一场景，确保音量回到 100%
    if (this.activeTrack && this.activeTrack.scene === scene) {
      this.activeTrack.gain.gain.cancelScheduledValues(ctx.currentTime);
      this.activeTrack.gain.gain.setValueAtTime(this.activeTrack.gain.gain.value, ctx.currentTime);
      this.activeTrack.gain.gain.setTargetAtTime(1, ctx.currentTime, FADE_TIME_CONSTANT);
      return;
    }

    const buffer = await this.loadAudioBuffer(scene, ctx);
    if (!buffer || this.playSeq !== seq || this.desiredScene !== scene || this.ctx !== ctx) {
      if (!buffer && this.playSeq === seq && this.desiredScene === scene) {
        this.desiredScene = null;
        this.clearTimerInterval();
        this.patchState({ isPlaying: false });
        if (!this.activeTrack && this.fadingOutTracks.size === 0) {
          releasePlaybackAudioSession(AMBIENT_SESSION_OWNER);
        }
      }
      return;
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, ctx.currentTime);
    gain.gain.setTargetAtTime(1, ctx.currentTime, FADE_TIME_CONSTANT);
    gain.connect(this.ensureBus(ctx));

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(gain);
    source.start();

    this.activeTrack = { scene, gain, source };
  }

  public pause(): void {
    this.desiredScene = null;
    this.playSeq += 1;
    this.clearTimerInterval();
    this.patchState({ isPlaying: false });
    if (this.activeTrack && this.ctx) {
      this.fadeOutTrack(this.activeTrack, this.ctx);
      this.activeTrack = null;
    } else if (this.fadingOutTracks.size === 0) {
      releasePlaybackAudioSession(AMBIENT_SESSION_OWNER);
    }
  }

  private teardownAllTracks(): void {
    if (this.pendingLoads.size > 0) {
      this.pendingLoads.clear();
      if (Object.values(this.state.loadingState).some(Boolean)) {
        this.patchState({
          loadingState: {
            campfire: false,
            forest: false,
            ocean: false,
            vinyl: false,
          },
        });
      }
    }
    if (this.activeTrack) {
      this.stopAndDisconnect(this.activeTrack);
      this.activeTrack = null;
    }
    this.fadingOutTracks.forEach((entry) => {
      window.clearTimeout(entry.timerId);
      this.stopAndDisconnect(entry.track);
    });
    this.fadingOutTracks.clear();
    for (const node of this.busNodes) {
      safeStopAndDisconnect(node);
    }
    this.busNodes = [];
    this.busInput = null;
    this.ctx = null;
  }
}

export const ambientNoiseEngine = new AmbientNoiseEngine();

registerExclusiveAudio('ambient-noise', {
  isPlaying: () => ambientNoiseEngine.isPlaying(),
  stop: () => ambientNoiseEngine.pause(),
});
