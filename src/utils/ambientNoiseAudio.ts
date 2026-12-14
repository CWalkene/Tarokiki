import { resolveAsset } from './assets';
import { decodeAudioBuffer } from './audioCompat';
import { sharedAudio } from './sharedAudio';

export type AmbientSceneId = 'campfire' | 'forest' | 'ocean' | 'vinyl';

export type AmbientLoadingState = Record<AmbientSceneId, boolean>;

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

type LoadingListener = (state: AmbientLoadingState) => void;

const FADE_TIME_CONSTANT = 0.42;
const STOP_DELAY_MS = 1600;

class AmbientNoiseEngine {
  private ctx: AudioContext | null = null;
  private activeTrack: ActiveTrack | null = null;
  private fadingOutTracks = new Set<{ track: ActiveTrack; timerId: number }>();
  private rawBuffers = new Map<AmbientSceneId, ArrayBuffer>();
  private decodedBuffers = new WeakMap<AudioContext, Partial<Record<AmbientSceneId, AudioBuffer>>>();
  private pendingLoads = new Map<AmbientSceneId, Promise<AudioBuffer | null>>();
  private loadingListeners = new Set<LoadingListener>();
  private loadingState: AmbientLoadingState = {
    campfire: false,
    forest: false,
    ocean: false,
    vinyl: false,
  };

  private desiredScene: AmbientSceneId | null = null;
  private playSeq = 0;
  private disposed = false;

  public subscribeLoading(listener: LoadingListener): () => void {
    this.loadingListeners.add(listener);
    listener({ ...this.loadingState });
    return () => {
      this.loadingListeners.delete(listener);
    };
  }

  private setSceneLoading(scene: AmbientSceneId, loading: boolean): void {
    if (this.loadingState[scene] === loading) return;
    this.loadingState = { ...this.loadingState, [scene]: loading };
    this.loadingListeners.forEach((fn) => fn({ ...this.loadingState }));
  }

  private ensureContext(fromUserGesture: boolean): AudioContext | null {
    const ctx = sharedAudio.ensureContext({
      fromUserGesture,
      recreateIfSuspended: fromUserGesture,
      sessionOwner: 'ambient-noise',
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

    const loadTask = (async () => {
      this.setSceneLoading(scene, true);
      try {
        let raw = this.rawBuffers.get(scene);
        if (!raw) {
          const response = await fetch(resolveAsset(SCENE_AUDIO_PATHS[scene]));
          if (!response.ok) {
            throw new Error(`Failed to fetch ambient audio: ${scene}`);
          }
          raw = await response.arrayBuffer();
          if (this.disposed) return null;
          this.rawBuffers.set(scene, raw);
        }

        // decodeAudioData 会 detach ArrayBuffer，需传入副本以保留缓存
        const audioBuffer = await decodeAudioBuffer(ctx, raw.slice(0));
        if (this.disposed || this.ctx !== ctx) return null;
        ctxBuffers[scene] = audioBuffer;
        return audioBuffer;
      } catch {
        return null;
      } finally {
        this.pendingLoads.delete(scene);
        this.setSceneLoading(scene, false);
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

    const ctx = this.ensureContext(fromUserGesture);
    if (!ctx) return;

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
    if (this.activeTrack && this.ctx) {
      this.fadeOutTrack(this.activeTrack, this.ctx);
      this.activeTrack = null;
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.desiredScene = null;
    this.playSeq += 1;
    this.pendingLoads.clear();
    this.teardownAllTracks();
  }

  private teardownAllTracks(): void {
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
