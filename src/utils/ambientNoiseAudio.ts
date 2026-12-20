import { resolveAsset } from './assets';
import { decodeAudioBuffer, releasePlaybackAudioSession } from './audioCompat';
import { sharedAudio } from './sharedAudio';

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
  private activeTrack: ActiveTrack | null = null;
  private fadingOutTracks = new Set<{ track: ActiveTrack; timerId: number }>();
  private rawBuffers = new Map<AmbientSceneId, ArrayBuffer>();
  private pendingRawLoads = new Map<AmbientSceneId, Promise<ArrayBuffer | null>>();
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
  private disposed = false;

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
      recreateIfSuspended: fromUserGesture,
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

  private fetchRawBuffer(scene: AmbientSceneId): Promise<ArrayBuffer | null> {
    const cached = this.rawBuffers.get(scene);
    if (cached) return Promise.resolve(cached);

    const existing = this.pendingRawLoads.get(scene);
    if (existing) return existing;

    const rawTask = (async () => {
      try {
        const response = await fetch(resolveAsset(SCENE_AUDIO_PATHS[scene]));
        if (!response.ok) {
          throw new Error(`Failed to fetch ambient audio: ${scene}`);
        }
        const raw = await response.arrayBuffer();
        this.rawBuffers.set(scene, raw);
        return raw;
      } catch {
        return null;
      } finally {
        this.pendingRawLoads.delete(scene);
      }
    })();

    this.pendingRawLoads.set(scene, rawTask);
    return rawTask;
  }

  public async preloadScene(scene: AmbientSceneId): Promise<void> {
    if (this.rawBuffers.has(scene)) return;
    await this.fetchRawBuffer(scene);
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

    let loadTask!: Promise<AudioBuffer | null>;
    loadTask = (async () => {
      this.setSceneLoading(scene, true);
      try {
        const raw = await this.fetchRawBuffer(scene);
        if (!raw || this.disposed) return null;

        // decodeAudioData 会 detach ArrayBuffer，需传入副本以保留缓存
        const audioBuffer = await decodeAudioBuffer(ctx, raw.slice(0));
        if (this.disposed || this.ctx !== ctx) return null;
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
    try {
      track.source.stop();
    } catch {
      // 忽略已停止音源
    }
    try {
      track.source.disconnect();
    } catch {
      // 忽略断开异常
    }
    try {
      track.gain.disconnect();
    } catch {
      // 忽略断开异常
    }
  }

  public async playScene(scene: AmbientSceneId, fromUserGesture = true): Promise<void> {
    this.disposed = false;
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
    if (!buffer || this.disposed || this.playSeq !== seq || this.desiredScene !== scene || this.ctx !== ctx) {
      if (!buffer && !this.disposed && this.playSeq === seq && this.desiredScene === scene) {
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
    gain.connect(ctx.destination);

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

  public dispose(): void {
    this.disposed = true;
    this.desiredScene = null;
    this.playSeq += 1;
    this.clearTimerInterval();
    this.patchState({ isPlaying: false });
    this.pendingLoads.clear();
    this.teardownAllTracks();
    releasePlaybackAudioSession(AMBIENT_SESSION_OWNER);
  }

  private teardownAllTracks(): void {
    this.pendingLoads.clear();
    if (this.activeTrack) {
      this.stopAndDisconnect(this.activeTrack);
      this.activeTrack = null;
    }
    this.fadingOutTracks.forEach((entry) => {
      window.clearTimeout(entry.timerId);
      this.stopAndDisconnect(entry.track);
    });
    this.fadingOutTracks.clear();
    this.ctx = null;
  }
}

export const ambientNoiseEngine = new AmbientNoiseEngine();
