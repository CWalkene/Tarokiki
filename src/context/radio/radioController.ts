import { getLocale, subscribeLocale } from '../../i18n/locale';
import { localizeTrack } from '../../i18n/trackTranslations';
import { TRANSLATIONS } from '../../i18n/translations';
import type { PlayMode, Track } from '../../types/music';
import { ambientNoiseEngine } from '../../utils/ambientNoiseAudio';
import { recordTrackPlay, recordTrackSwitch } from '../../utils/siteTelemetry';
import { resolveAsset } from '../../utils/assets';
import { isHolidayActive, subscribeHoliday } from '../../utils/holidays';
import {
  SILENT_WAV_DATA_URL,
  acquirePlaybackAudioSession,
  isIOSLikeDevice,
  releasePlaybackAudioSession,
} from '../../utils/audioCompat';
import { clamp } from '../../utils/random';
import { AutoplayRecoveryController } from './autoplayRecovery';
import { CHRISTMAS_TRACK_IDS, CHRISTMAS_TRACKS } from './christmasTracks';
import { IOSFadeController, type IOSFadeHooks } from './iosFadeController';
import { bindMediaSessionActions, syncMediaSessionMetadata } from './mediaSession';
import { pickNextTrackIndex } from './playlistUtils';
import { fetchPlaylistTracks, fetchTrackAudioBuffer, preloadTrackAudio } from './trackLoader';
import { VolumeFader } from './volumeFader';
import {
  CIRCUIT_BREAK_NOTICE_MS,
  DEFAULT_VOLUME,
  ERROR_SKIP_DELAY_MS,
  FADE_IN_MS,
  FADE_OUT_MS,
  MAX_CONSECUTIVE_FAILURES,
  MAX_PLAY_HISTORY,
  SHORT_FADE_COMMIT_THRESHOLD_MS,
  STABLE_PLAYBACK_SEC,
  SWITCH_FADE_OUT_MS,
  type RadioActionsValue,
  type RadioDuckingSource,
  type RadioPlaybackValue,
  type RadioProgressValue,
} from './types';

const RADIO_SESSION_OWNER = 'radio-bgm';

export interface RadioStateSnapshot extends RadioPlaybackValue {
  isBuffering: boolean;
  volume: number;
  isMuted: boolean;
  isVolumeControllable: boolean;
  playMode: PlayMode;
  failedTrackIds: Set<string>;
  statusNotice: string | null;
  isDrawerOpen: boolean;
}

type Listener = () => void;

export class RadioPlayerController {
  private audio: HTMLAudioElement | null = null;
  private iosFade: IOSFadeController | null = null;

  private stateListeners = new Set<Listener>();
  private playbackListeners = new Set<Listener>();
  private progressListeners = new Set<Listener>();

  private state: RadioStateSnapshot = {
    tracks: [],
    queueTracks: [],
    isLoadingList: true,
    currentTrack: null,
    currentIndex: -1,
    isPlaying: false,
    isBuffering: false,
    volume: DEFAULT_VOLUME,
    isMuted: false,
    isVolumeControllable: true,
    playMode: 'shuffle',
    failedTrackIds: new Set(),
    statusNotice: null,
    isDrawerOpen: false,
  };

  private playbackSnapshot: RadioPlaybackValue = {
    tracks: [],
    queueTracks: [],
    isLoadingList: true,
    currentTrack: null,
    currentIndex: -1,
    isPlaying: false,
  };

  private progress: RadioProgressValue = { currentTime: 0, duration: 0 };

  private readonly fader = new VolumeFader();
  private readonly autoplayRecovery = new AutoplayRecoveryController();
  private skipTimerId: number | null = null;
  private noticeTimerId: number | null = null;

  private lastNonZeroVolume = DEFAULT_VOLUME;
  private duckFactor = 1;
  private readonly duckingSources = new Set<RadioDuckingSource>();
  // 严格记录用户播放意图：默认静默待命，用户点击暂停后绝不自动恢复播放
  private shouldBePlaying = false;
  private userPaused = true;
  private pendingStartOnLoad = false;
  private pendingSequenceStartOffsetSec: number | null = null;
  private pendingTrackId: string | null = null;
  private pendingSeek: number | null = null;
  private targetTrackId: string | null = null;
  private history: number[] = [];
  private shuffleBag: string[] = [];
  private consecutiveFailures = 0;
  private lastFailedAttempt: { token: number; trackId: string } | null = null;
  private trackPlayStartedAt = 0;
  private lastUserSeekAt = 0;
  private activeBlobUrl: string | null = null;
  private activeBlobPlaybackTrackId: string | null = null;
  private blobFetchAbort: AbortController | null = null;
  private blobRetriedTrackId: string | null = null;
  private preferBlobPlayback = false;
  private onceTriggerKeys = new Set<string>();
  private queuedNextTrackId: string | null = null;
  private switchToken = 0;
  private volumeWritable = true;
  private isSwitching = false;
  private audioUnlocked = false;
  private isUnlockingAudio = false;
  private preloadedTrackIds = new Set<string>();
  // 外部长淡出（如倒计时）期间锁定静默态，防止自然切歌/桌宠语音恢复/切回前台打断
  private countdownFadeActive = false;
  private countdownFadeEndAt: number | null = null;
  private countdownMuted = false;
  private countdownFallbackTimerId: number | null = null;

  private baseTracks: Track[] = [];
  private christmasActive = false;
  private playlistAbort: AbortController | null = null;
  private unbindMediaSession: (() => void) | null = null;
  private unbindAudioEvents: (() => void) | null = null;
  private unbindWindowEvents: (() => void) | null = null;
  private unbindLocaleEvents: (() => void) | null = null;
  private unbindHolidayEvents: (() => void) | null = null;
  private disposed = false;

  public readonly actions: RadioActionsValue;

  constructor() {
    this.actions = {
      setDrawerOpen: (open) => this.setDrawerOpen(open),
      startPlayback: () => this.startPlayback(),
      togglePlay: (fadeOutMs) => this.togglePlay(fadeOutMs),
      playTrackById: (trackId) => this.playTrackById(trackId),
      prepareFadeOut: (fromUserGesture) => this.prepareFadeOut(fromUserGesture),
      preloadTrackById: (trackId) => this.preloadTrackById(trackId),
      releaseFadeOutResources: () => this.releaseFadeOutResources(),
      fadeOutForDuration: (durationMs) => this.fadeOutForDuration(durationMs),
      restoreVolume: () => this.restoreVolume(),
      playTrackSequence: (trackId, nextTrackId, startOffsetSec) =>
        this.playTrackSequence(trackId, nextTrackId, startOffsetSec),
      ensureTrackPlaying: (trackId, options) => this.ensureTrackPlaying(trackId, options),
      nextTrack: () => this.nextTrack(),
      prevTrack: () => this.prevTrack(),
      seekTo: (time) => this.seekTo(time),
      setVolume: (vol) => this.setVolume(vol),
      toggleMute: () => this.toggleMute(),
      setDucking: (active, source) => this.setDucking(active, source),
      cyclePlayMode: () => this.cyclePlayMode(),
    };
  }

  public getState = (): RadioStateSnapshot => this.state;
  public getPlayback = (): RadioPlaybackValue => this.playbackSnapshot;
  public getProgress = (): RadioProgressValue => this.progress;

  public subscribeState = (listener: Listener): (() => void) => {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  };

  public subscribePlayback = (listener: Listener): (() => void) => {
    this.playbackListeners.add(listener);
    return () => this.playbackListeners.delete(listener);
  };

  public subscribeProgress = (listener: Listener): (() => void) => {
    this.progressListeners.add(listener);
    return () => this.progressListeners.delete(listener);
  };

  private patchState(patch: Partial<Omit<RadioStateSnapshot, 'currentTrack'>>): void {
    const prev = this.state;
    const nextQueueTracks = patch.queueTracks ?? prev.queueTracks;
    const nextIndex = patch.currentIndex ?? prev.currentIndex;
    const nextCurrentTrack =
      nextIndex >= 0 && nextIndex < nextQueueTracks.length ? nextQueueTracks[nextIndex] : null;

    const next: RadioStateSnapshot = {
      ...prev,
      ...patch,
      currentTrack: nextCurrentTrack,
    };

    const playbackChanged =
      next.tracks !== prev.tracks ||
      next.queueTracks !== prev.queueTracks ||
      next.isLoadingList !== prev.isLoadingList ||
      next.currentIndex !== prev.currentIndex ||
      next.currentTrack !== prev.currentTrack ||
      next.isPlaying !== prev.isPlaying;

    const anyChanged =
      playbackChanged ||
      next.isBuffering !== prev.isBuffering ||
      next.volume !== prev.volume ||
      next.isMuted !== prev.isMuted ||
      next.isVolumeControllable !== prev.isVolumeControllable ||
      next.playMode !== prev.playMode ||
      next.failedTrackIds !== prev.failedTrackIds ||
      next.statusNotice !== prev.statusNotice ||
      next.isDrawerOpen !== prev.isDrawerOpen;

    if (!anyChanged) return;

    this.state = next;
    if (!prev.isPlaying && next.isPlaying && ambientNoiseEngine.isPlaying()) {
      ambientNoiseEngine.pause();
    }
    if (playbackChanged) {
      this.playbackSnapshot = {
        tracks: next.tracks,
        queueTracks: next.queueTracks,
        isLoadingList: next.isLoadingList,
        currentTrack: next.currentTrack,
        currentIndex: next.currentIndex,
        isPlaying: next.isPlaying,
      };
      if (next.currentTrack !== prev.currentTrack || next.isPlaying !== prev.isPlaying) {
        syncMediaSessionMetadata(next.currentTrack, next.isPlaying);
      }
      this.playbackListeners.forEach((fn) => fn());
    }
    this.stateListeners.forEach((fn) => fn());
  }

  private setProgress(currentTime: number, duration?: number): void {
    const nextDuration = duration ?? this.progress.duration;
    if (
      this.progress.currentTime === currentTime &&
      this.progress.duration === nextDuration
    ) {
      return;
    }
    this.progress = { currentTime, duration: nextDuration };
    this.progressListeners.forEach((fn) => fn());
  }

  public mount(): void {
    if (this.audio || typeof window === 'undefined') return;
    this.disposed = false;
    this.iosFade = new IOSFadeController();

    const audio = new Audio();
    audio.preload = 'metadata';
    audio.setAttribute('playsinline', '');
    audio.setAttribute('webkit-playsinline', '');
    audio.volume = 0.5;
    const runtimeWritable = Math.abs(audio.volume - 0.5) < 0.01;
    this.volumeWritable = !isIOSLikeDevice() && runtimeWritable;
    this.patchState({ isVolumeControllable: this.volumeWritable });
    audio.volume = this.volumeWritable ? 0 : 1;
    this.audio = audio;

    const onTimeUpdate = () => {
      if (!this.isUnlockingAudio && !audio.paused && audio.currentTime >= STABLE_PLAYBACK_SEC) {
        if (this.consecutiveFailures > 0 || this.lastFailedAttempt !== null) {
          this.resetFailureCircuit();
        }
        const activeTrackId = this.getActiveTrackId();
        if (activeTrackId) {
          if (this.activeBlobPlaybackTrackId === activeTrackId) {
            this.preferBlobPlayback = true;
          }
          if (this.state.failedTrackIds.has(activeTrackId)) {
            this.clearTrackFailedState(activeTrackId);
          }
        }
      }
      // 仅在歌单抽屉打开展示进度条时推送时间状态，避免全站每秒多次无效重渲染
      if (this.state.isDrawerOpen) {
        this.setProgress(audio.currentTime || 0);
      }
    };

    const onLoadedMetadata = () => {
      if (this.isUnlockingAudio) return;
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        this.setProgress(this.progress.currentTime, audio.duration);
      }
      if (this.pendingSeek !== null) {
        const maxDur =
          Number.isFinite(audio.duration) && audio.duration > 0
            ? audio.duration
            : this.progress.duration;
        const clamped = clamp(this.pendingSeek, 0, maxDur || 0);
        this.pendingSeek = null;
        audio.currentTime = clamped;
        this.setProgress(clamped);
      }
      this.patchState({ isBuffering: false });
    };

    const onWaiting = () => {
      if (this.isUnlockingAudio) return;
      if (this.shouldBePlaying && !this.userPaused) {
        this.patchState({ isBuffering: true });
      }
    };

    const onCanPlay = () => {
      if (this.isUnlockingAudio) return;
      this.patchState({ isBuffering: false });
    };

    const onEnded = () => {
      if (this.isUnlockingAudio) return;
      if (this.userPaused || !this.shouldBePlaying) {
        releasePlaybackAudioSession(RADIO_SESSION_OWNER);
        this.patchState({ isPlaying: false });
        return;
      }
      if (this.countdownFadeActive) {
        this.iosFade?.stopActiveFade();
        return;
      }

      // 防御部分浏览器（如 iPad Safari 缓存/管线异常）在未真正播放时直接触发 ended 引发无限切歌
      const curTrack = this.state.currentTrack;
      const expectedDur = curTrack?.duration || 0;
      const now = performance.now();
      const elapsedMs = now - this.trackPlayStartedAt;
      const recentlySeeked = now - this.lastUserSeekAt < 5000;
      const curTime = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
      const actualDur = Number.isFinite(audio.duration) ? audio.duration : NaN;
      const isPrematureEnded =
        expectedDur > 10 &&
        !recentlySeeked &&
        (curTime < 3 ||
          (Number.isFinite(actualDur) && actualDur < expectedDur * 0.5) ||
          elapsedMs < 1500);
      if (isPrematureEnded && curTrack) {
        this.handleTrackFailure(curTrack);
        return;
      }

      const queuedTrackId = this.queuedNextTrackId;
      if (queuedTrackId) {
        this.queuedNextTrackId = null;
        const queuedIdx = this.state.queueTracks.findIndex((track) => track.id === queuedTrackId);
        if (queuedIdx >= 0) {
          void this.loadAndPlayIndex(queuedIdx, { skipFadeOut: true });
          return;
        }
      }
      if (this.state.playMode === 'repeat-one') {
        audio.currentTime = 0;
        const token = ++this.switchToken;
        void this.attemptPlayWithFadeIn(token);
        return;
      }
      const nextIdx = this.pickNextIndex(this.state.currentIndex, 1, false);
      if (nextIdx >= 0) {
        void this.loadAndPlayIndex(nextIdx, { skipFadeOut: true });
      }
    };

    const onError = () => {
      if (this.isUnlockingAudio) return;
      const failedTrackId = audio.getAttribute('data-track-id');
      const track =
        (failedTrackId ? this.state.queueTracks.find((t) => t.id === failedTrackId) : undefined) ??
        this.state.currentTrack;
      if (!track) return;
      if (this.targetTrackId && track.id !== this.targetTrackId) return;
      this.handleTrackFailure(track);
    };

    const onNativePause = () => {
      if (
        this.isUnlockingAudio ||
        audio.ended ||
        this.isSwitching ||
        this.state.isBuffering ||
        this.userPaused ||
        !this.shouldBePlaying
      ) {
        return;
      }
      this.cancelFade();
      this.iosFade?.stopActiveFade();
      this.clearCountdownFallbackTimer();
      this.shouldBePlaying = false;
      this.userPaused = true;
      releasePlaybackAudioSession(RADIO_SESSION_OWNER);
      this.patchState({ isPlaying: false, isBuffering: false });
    };

    const onNativePlay = () => {
      if (this.isUnlockingAudio) return;
      this.audioUnlocked = true;
      if (this.isSwitching) return;
      if (this.userPaused || !this.shouldBePlaying) {
        this.shouldBePlaying = true;
        this.userPaused = false;
        acquirePlaybackAudioSession(RADIO_SESSION_OWNER);
        if (this.volumeWritable && !this.countdownFadeActive) {
          audio.volume = this.getTargetVolume();
        }
      }
      this.patchState({ isPlaying: true, isBuffering: false });
    };

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('loadedmetadata', onLoadedMetadata);
    audio.addEventListener('waiting', onWaiting);
    audio.addEventListener('canplay', onCanPlay);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);
    audio.addEventListener('pause', onNativePause);
    audio.addEventListener('play', onNativePlay);

    this.unbindAudioEvents = () => {
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('loadedmetadata', onLoadedMetadata);
      audio.removeEventListener('waiting', onWaiting);
      audio.removeEventListener('canplay', onCanPlay);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
      audio.removeEventListener('pause', onNativePause);
      audio.removeEventListener('play', onNativePlay);
    };

    const handleOnline = () => {
      if (this.disposed) return;
      if (this.state.failedTrackIds.size > 0) {
        this.patchState({ failedTrackIds: new Set() });
      }
      this.resetFailureCircuit();
      this.resumePlaybackIfNeeded({ showNetworkNotice: true });
    };

    const handleVisibility = () => {
      if (this.disposed) return;
      if (document.visibilityState === 'hidden') {
        // 仅短淡入/暂停淡出在退后台时立即收敛；长淡出交由定时采样继续在后台平滑推进
        this.fader.commitIfShort(audio, SHORT_FADE_COMMIT_THRESHOLD_MS);
        return;
      }
      this.iosFade?.resumeIfNeeded();
      this.resumePlaybackIfNeeded();
    };

    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibility);
    this.unbindWindowEvents = () => {
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibility);
    };

    this.unbindMediaSession = bindMediaSessionActions({
      onPlay: () => {
        if (!this.shouldBePlaying) this.togglePlay();
      },
      onPause: () => {
        if (this.shouldBePlaying) this.togglePlay();
      },
      onPrev: () => this.prevTrack(),
      onNext: () => this.nextTrack(),
    });

    this.unbindLocaleEvents = subscribeLocale(() => {
      syncMediaSessionMetadata(this.state.currentTrack, this.state.isPlaying);
    });

    this.christmasActive = isHolidayActive('christmas');
    this.unbindHolidayEvents = subscribeHoliday(() => {
      this.syncChristmasHoliday();
    });

    if (this.state.currentTrack && !audio.getAttribute('src')) {
      this.loadAudioSource(this.state.currentTrack, { forPlayback: false });
    }

    void this.fetchPlaylist();
  }

  public dispose(): void {
    this.disposed = true;
    this.isUnlockingAudio = false;
    this.switchToken += 1;
    this.duckingSources.clear();
    this.duckFactor = 1;
    this.playlistAbort?.abort();
    this.playlistAbort = null;
    this.unbindHolidayEvents?.();
    this.unbindHolidayEvents = null;
    this.unbindLocaleEvents?.();
    this.unbindLocaleEvents = null;
    this.unbindMediaSession?.();
    this.unbindMediaSession = null;
    this.unbindWindowEvents?.();
    this.unbindWindowEvents = null;
    this.cancelFade();
    this.clearSkipTimer();
    this.clearAutoplayRecovery();
    this.clearCountdownFadeState();
    this.iosFade?.dispose();
    this.iosFade = null;
    this.abortBlobFetch();
    this.revokeActiveBlobUrl();
    releasePlaybackAudioSession(RADIO_SESSION_OWNER);
    if (this.noticeTimerId !== null) {
      window.clearTimeout(this.noticeTimerId);
      this.noticeTimerId = null;
    }
    if (this.audio) {
      this.audio.pause();
      this.unbindAudioEvents?.();
      this.unbindAudioEvents = null;
      this.audio.src = '';
      this.audio = null;
    }
  }

  private buildQueueTracks(baseTracks: Track[], isChristmas: boolean): Track[] {
    return isChristmas ? [...CHRISTMAS_TRACKS, ...baseTracks] : baseTracks;
  }

  private pickInitialTrackIndex(queue: Track[]): number {
    if (queue.length === 0) return -1;
    if (this.christmasActive) {
      this.queuedNextTrackId = CHRISTMAS_TRACKS[1]?.id ?? null;
      return 0;
    }
    return Math.floor(Math.random() * queue.length);
  }

  private syncChristmasHoliday(): void {
    const nextActive = isHolidayActive('christmas');
    if (nextActive === this.christmasActive) return;
    this.christmasActive = nextActive;

    if (this.baseTracks.length === 0) return;

    const prevQueue = this.state.queueTracks;
    const prevTrack =
      this.state.currentIndex >= 0 && this.state.currentIndex < prevQueue.length
        ? prevQueue[this.state.currentIndex]
        : null;
    const nextQueue = this.buildQueueTracks(this.baseTracks, nextActive);
    const idToNextIndex = new Map(nextQueue.map((track, idx) => [track.id, idx]));

    this.history = this.history
      .map((oldIdx) => prevQueue[oldIdx]?.id)
      .filter((id): id is string => Boolean(id && idToNextIndex.has(id)))
      .map((id) => idToNextIndex.get(id)!);

    if (nextActive) {
      if (!this.shouldBePlaying || this.userPaused) {
        this.shuffleBag = [];
        this.history = [];
        this.queuedNextTrackId = CHRISTMAS_TRACKS[1]?.id ?? null;
        this.patchState({ queueTracks: nextQueue });
        this.prepareTrackSource(0);
        return;
      }

      const mappedIndex = prevTrack ? (idToNextIndex.get(prevTrack.id) ?? 0) : 0;
      this.patchState({ queueTracks: nextQueue, currentIndex: mappedIndex });
      return;
    }

    // 退出圣诞主题：移除限定曲目，若正播圣诞曲则平滑切换回普通列表
    if (this.queuedNextTrackId && CHRISTMAS_TRACK_IDS.has(this.queuedNextTrackId)) {
      this.queuedNextTrackId = null;
    }
    this.shuffleBag = this.shuffleBag.filter((id) => !CHRISTMAS_TRACK_IDS.has(id));
    const nextFailed = new Set(
      Array.from(this.state.failedTrackIds).filter((id) => !CHRISTMAS_TRACK_IDS.has(id)),
    );

    if (prevTrack && CHRISTMAS_TRACK_IDS.has(prevTrack.id)) {
      const fallbackIdx = nextQueue.length > 0 ? 0 : -1;
      this.patchState({ queueTracks: nextQueue, failedTrackIds: nextFailed });
      if (fallbackIdx < 0) return;
      if (this.shouldBePlaying && !this.userPaused) {
        void this.loadAndPlayIndex(fallbackIdx, { recordHistory: false });
      } else {
        this.prepareTrackSource(fallbackIdx);
      }
      return;
    }

    const mappedIndex = prevTrack ? (idToNextIndex.get(prevTrack.id) ?? -1) : -1;
    this.patchState({
      queueTracks: nextQueue,
      currentIndex: mappedIndex,
      failedTrackIds: nextFailed,
    });
  }

  private async fetchPlaylist(): Promise<void> {
    this.playlistAbort?.abort();
    const controller = new AbortController();
    this.playlistAbort = controller;

    try {
      const data = await fetchPlaylistTracks(controller.signal);
      if (this.disposed || controller.signal.aborted) return;

      this.baseTracks = data;
      const queue = this.buildQueueTracks(data, this.christmasActive);
      this.patchState({ tracks: data, queueTracks: queue, isLoadingList: false });

      if (queue.length > 0 && this.state.currentIndex < 0) {
        const pendingId = this.pendingTrackId;
        this.pendingTrackId = null;
        const pendingIdx = pendingId ? queue.findIndex((t) => t.id === pendingId) : -1;
        const initialIndex = pendingIdx >= 0 ? pendingIdx : this.pickInitialTrackIndex(queue);
        if (this.pendingStartOnLoad && !this.userPaused) {
          this.pendingStartOnLoad = false;
          const pendingOffset = this.pendingSequenceStartOffsetSec;
          this.pendingSequenceStartOffsetSec = null;
          if (pendingId && pendingOffset !== null && pendingOffset > 0) {
            const resolved = this.resolveSequenceTarget(
              pendingId,
              this.queuedNextTrackId,
              pendingOffset,
            );
            if (resolved) {
              this.queuedNextTrackId = resolved.nextTrackId;
              void this.loadAndPlayIndex(resolved.index, {
                skipFadeOut: true,
                retryOnAutoplayBlock: true,
                startOffsetSec: resolved.startOffsetSec,
              });
              return;
            }
          }
          const track = this.syncSelectedTrackState(initialIndex);
          if (track) {
            this.loadAudioSource(track, { forPlayback: true });
            const token = ++this.switchToken;
            void this.attemptPlayWithFadeIn(token, { retryOnAutoplayBlock: true });
          }
        } else {
          this.pendingStartOnLoad = false;
          this.pendingSequenceStartOffsetSec = null;
          this.prepareTrackSource(initialIndex);
        }
      }
    } catch {
      if (!this.disposed && !controller.signal.aborted) {
        this.patchState({ isLoadingList: false });
        this.flashNotice(TRANSLATIONS[getLocale()].radio.notices.playlistLoadFailed, 4000);
      }
    }
  }

  private getActiveTrackId(): string {
    return this.audio?.getAttribute('data-track-id') ?? this.state.currentTrack?.id ?? '';
  }

  private getTargetVolume(): number {
    return this.state.isMuted ? 0 : this.state.volume * this.duckFactor;
  }

  private resumePlaybackIfNeeded(options?: { showNetworkNotice?: boolean }): void {
    const audio = this.audio;
    if (
      this.disposed ||
      !audio ||
      this.countdownFadeActive ||
      !this.shouldBePlaying ||
      this.userPaused ||
      !audio.paused
    ) {
      return;
    }

    const currentTrack = this.state.currentTrack;
    if (!currentTrack) return;

    const needsReload = Boolean(
      options?.showNetworkNotice ||
        audio.error ||
        !audio.getAttribute('src') ||
        (this.preferBlobPlayback && !this.activeBlobUrl),
    );
    if (needsReload) {
      const resumePos = audio.currentTime || 0;
      if (options?.showNetworkNotice) {
        this.flashNotice(TRANSLATIONS[getLocale()].radio.notices.networkResumed, 2000);
      }
      this.pendingSeek = resumePos > 0 ? resumePos : null;
      const token = ++this.switchToken;
      if (this.preferBlobPlayback) {
        this.blobRetriedTrackId = currentTrack.id;
        void this.loadAndPlayTrackViaBlob(currentTrack, { token, retryOnAutoplayBlock: true });
      } else {
        this.loadAudioSource(currentTrack, { forPlayback: true, forceReload: true });
        void this.attemptPlayWithFadeIn(token);
      }
      return;
    }

    const token = ++this.switchToken;
    void this.attemptPlayWithFadeIn(token);
  }

  private flashNotice(msg: string, ms = 2600): void {
    if (this.disposed) return;
    this.patchState({ statusNotice: msg });
    if (this.noticeTimerId !== null) {
      window.clearTimeout(this.noticeTimerId);
    }
    this.noticeTimerId = window.setTimeout(() => {
      if (this.disposed) return;
      this.patchState({ statusNotice: null });
      this.noticeTimerId = null;
    }, ms);
  }

  private syncAudioMuted(): void {
    const audio = this.audio;
    if (!audio) return;
    const userMuted = this.state.isMuted || (this.volumeWritable && this.state.volume <= 0.001);
    audio.muted = userMuted || this.countdownMuted;
  }

  private clearCountdownFallbackTimer(): void {
    if (this.countdownFallbackTimerId !== null) {
      window.clearTimeout(this.countdownFallbackTimerId);
      this.countdownFallbackTimerId = null;
    }
  }

  private getIOSFadeHooks(): IOSFadeHooks {
    return {
      getAudio: () => this.audio,
      getActiveTrackId: () => this.getActiveTrackId(),
      isFadeWindowActive: () => this.countdownFadeActive,
      isCountdownMuted: () => this.countdownMuted,
      getFadeEndAt: () => this.countdownFadeEndAt,
      canTakeOverDecode: () =>
        Boolean(
          this.audio &&
            !this.audio.paused &&
            this.shouldBePlaying &&
            !this.userPaused &&
            !this.state.isMuted,
        ),
      muteForCountdown: () => {
        this.countdownMuted = true;
        this.syncAudioMuted();
      },
      clearFallbackTimer: () => this.clearCountdownFallbackTimer(),
    };
  }

  private clearCountdownFadeState(): void {
    this.countdownFadeActive = false;
    this.countdownFadeEndAt = null;
    this.clearCountdownFallbackTimer();
    this.iosFade?.stopActiveFade();
    if (this.countdownMuted) {
      this.countdownMuted = false;
      this.syncAudioMuted();
    }
  }

  private cancelFade(): void {
    this.fader.cancel();
  }

  private clearSkipTimer(): void {
    if (this.skipTimerId !== null) {
      window.clearTimeout(this.skipTimerId);
      this.skipTimerId = null;
    }
  }

  private fadeVolume(from: number, to: number, durationMs: number): Promise<void> {
    const audio = this.audio;
    if (!audio || !this.volumeWritable) {
      this.fader.cancel();
      return Promise.resolve();
    }
    return this.fader.fade(audio, from, to, durationMs);
  }

  private clearAutoplayRecovery(): void {
    this.autoplayRecovery.clear();
  }

  private unlockPlaybackElement(): void {
    const audio = this.audio;
    if (
      !audio ||
      this.audioUnlocked ||
      this.isUnlockingAudio ||
      !audio.paused ||
      this.shouldBePlaying ||
      !this.userPaused
    ) {
      return;
    }

    this.isUnlockingAudio = true;
    const prevMuted = audio.muted;
    const prevSrc = audio.getAttribute('src');
    const prevTrackId = audio.getAttribute('data-track-id');
    const prevPreload = audio.getAttribute('preload');
    const prevCurrentTime = audio.currentTime || 0;
    const replacedSrc = !(prevSrc && audio.readyState >= 2 && !audio.error);

    audio.muted = true;
    if (replacedSrc) {
      audio.removeAttribute('data-track-id');
      audio.src = SILENT_WAV_DATA_URL;
    }

    const finishUnlock = (unlocked: boolean) => {
      if (this.disposed) return;
      if (unlocked) this.audioUnlocked = true;
      if (!this.isUnlockingAudio) return;
      this.isUnlockingAudio = false;

      if (this.shouldBePlaying || !this.userPaused) {
        this.syncAudioMuted();
        return;
      }

      audio.pause();
      if (replacedSrc) {
        if (audio.getAttribute('src') === SILENT_WAV_DATA_URL) {
          if (prevTrackId !== null) {
            audio.setAttribute('data-track-id', prevTrackId);
          } else {
            audio.removeAttribute('data-track-id');
          }
          if (prevPreload !== null) {
            audio.setAttribute('preload', prevPreload);
          } else {
            audio.removeAttribute('preload');
          }
          if (prevSrc !== null) {
            audio.setAttribute('src', prevSrc);
          } else {
            audio.removeAttribute('src');
          }
        }
      } else if (audio.readyState >= 1 && Math.abs((audio.currentTime || 0) - prevCurrentTime) > 0.01) {
        audio.currentTime = prevCurrentTime;
      }
      audio.muted = prevMuted;
      this.syncAudioMuted();
    };

    try {
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise.then(
          () => finishUnlock(true),
          () => finishUnlock(false),
        );
      } else {
        finishUnlock(true);
      }
    } catch {
      finishUnlock(false);
    }
  }

  private pickNextIndex(fromIdx: number, direction: 1 | -1, manual: boolean): number {
    const { nextIndex, nextShuffleBag } = pickNextTrackIndex({
      tracks: this.state.queueTracks,
      failedIds: this.state.failedTrackIds,
      playMode: this.state.playMode,
      shuffleBag: this.shuffleBag,
      fromIdx,
      direction,
      manual,
    });
    this.shuffleBag = nextShuffleBag;
    return nextIndex;
  }

  private syncSelectedTrackState(index: number): Track | null {
    const list = this.state.queueTracks;
    if (index < 0 || index >= list.length) return null;

    const track = list[index];
    this.targetTrackId = track.id;
    if (this.shuffleBag.length > 0) {
      this.shuffleBag = this.shuffleBag.filter((id) => id !== track.id);
    }
    this.pendingSeek = null;
    this.patchState({ currentIndex: index });
    this.setProgress(0, track.duration || 0);
    return track;
  }

  private clearTrackFailedState(trackId: string): void {
    if (!this.state.failedTrackIds.has(trackId)) return;
    const nextSet = new Set(this.state.failedTrackIds);
    nextSet.delete(trackId);
    this.patchState({ failedTrackIds: nextSet });
  }

  private resetFailureCircuit(): void {
    this.consecutiveFailures = 0;
    this.lastFailedAttempt = null;
    this.blobRetriedTrackId = null;
  }

  private abortBlobFetch(): void {
    this.blobFetchAbort?.abort();
    this.blobFetchAbort = null;
  }

  private revokeActiveBlobUrl(): void {
    const prevUrl = this.activeBlobUrl;
    this.activeBlobUrl = null;
    this.activeBlobPlaybackTrackId = null;
    if (prevUrl) {
      URL.revokeObjectURL(prevUrl);
    }
  }

  private loadAudioSource(
    track: Track,
    options?: { forceReload?: boolean; forPlayback?: boolean },
  ): void {
    const audio = this.audio;
    if (!audio) return;

    const forceReload = options?.forceReload ?? false;
    const forPlayback = options?.forPlayback ?? false;
    const isDifferentTrack = audio.getAttribute('data-track-id') !== track.id;
    const needsInitForPlayback =
      forPlayback && (audio.readyState === 0 || audio.preload === 'none');

    if (forceReload || isDifferentTrack || !audio.src || audio.error || needsInitForPlayback) {
      this.abortBlobFetch();
      this.revokeActiveBlobUrl();
      const nextSrc = resolveAsset(track.audio);
      const deferPreload = !forPlayback && isIOSLikeDevice();
      audio.setAttribute('data-track-id', track.id);
      audio.preload = forPlayback ? 'auto' : deferPreload ? 'none' : 'metadata';
      audio.src = nextSrc;
      // iOS/iPadOS 在无用户手势的待命阶段不主动 load()，避免 Safari 预加载节流产生 0 时长僵尸流
      if (!deferPreload) {
        audio.load();
      }
    }
  }

  private prepareTrackSource(index: number): Track | null {
    const track = this.syncSelectedTrackState(index);
    if (!track) return null;
    this.loadAudioSource(track, { forPlayback: false });
    return track;
  }

  private async applyCountdownFade(remainingMs: number, fromVol: number): Promise<void> {
    const audio = this.audio;
    if (!audio) return;

    if (this.volumeWritable) {
      if (remainingMs <= 0) {
        this.cancelFade();
        audio.volume = 0;
        if (audio.volume > 0.05) {
          this.countdownMuted = true;
          this.syncAudioMuted();
        }
        return;
      }
      await this.fadeVolume(fromVol, 0, remainingMs);
      // 兼容 macOS AirPlay 等运行时 audio.volume 突变为只读的场景
      if (this.countdownFadeActive && audio.volume > 0.05) {
        this.countdownMuted = true;
        this.syncAudioMuted();
      }
      return;
    }

    if (remainingMs <= 0) {
      this.countdownMuted = true;
      this.syncAudioMuted();
      return;
    }

    const trackId = this.getActiveTrackId();
    const started = trackId
      ? Boolean(this.iosFade?.startFade(trackId, remainingMs, this.getIOSFadeHooks()))
      : false;
    if (!started) {
      this.clearCountdownFallbackTimer();
      this.countdownFallbackTimerId = window.setTimeout(() => {
        this.countdownFallbackTimerId = null;
        if (!this.countdownFadeActive || this.iosFade?.hasActiveFade()) return;
        this.countdownMuted = true;
        this.syncAudioMuted();
      }, remainingMs);
    }
  }

  private startTrackPlayback(track: Track, token: number, hadFailed: boolean): void {
    const audio = this.audio;
    if (!audio) return;

    this.patchState({ isBuffering: true });
    const isBlobReady =
      this.activeBlobPlaybackTrackId === track.id &&
      Boolean(this.activeBlobUrl) &&
      !audio.error &&
      !hadFailed;

    if (this.preferBlobPlayback && !isBlobReady) {
      this.blobRetriedTrackId = track.id;
      void this.loadAndPlayTrackViaBlob(track, { token, retryOnAutoplayBlock: true });
      return;
    }

    this.loadAudioSource(track, {
      forPlayback: true,
      forceReload: Boolean(audio.error || hadFailed),
    });
    void this.attemptPlayWithFadeIn(token);
  }

  private async attemptPlayWithFadeIn(
    token: number,
    options?: { retryOnAutoplayBlock?: boolean },
  ): Promise<void> {
    const audio = this.audio;
    if (this.disposed || !audio || this.userPaused || !this.shouldBePlaying) return;

    acquirePlaybackAudioSession(RADIO_SESSION_OWNER);

    if (this.isUnlockingAudio) {
      this.isUnlockingAudio = false;
      this.syncAudioMuted();
    }

    this.cancelFade();
    const startVol = audio.paused ? 0 : audio.volume;
    if (this.volumeWritable) {
      if (audio.paused) audio.volume = 0;
    } else {
      audio.volume = 1;
    }

    try {
      this.trackPlayStartedAt = performance.now();
      await audio.play();
      if (this.disposed || this.switchToken !== token || this.userPaused || !this.shouldBePlaying) {
        audio.pause();
        if (this.userPaused || !this.shouldBePlaying) {
          releasePlaybackAudioSession(RADIO_SESSION_OWNER);
        }
        return;
      }
      this.audioUnlocked = true;
      this.clearAutoplayRecovery();
      this.patchState({ isPlaying: true, isBuffering: false });

      if (this.countdownFadeActive) {
        const remainingMs = Math.max(0, (this.countdownFadeEndAt ?? 0) - performance.now());
        const fromVol = startVol > 0.01 ? startVol : this.getTargetVolume();
        await this.applyCountdownFade(remainingMs, fromVol);
        return;
      }

      await this.fadeVolume(startVol, this.getTargetVolume(), FADE_IN_MS);
    } catch (err) {
      if (this.disposed || this.switchToken !== token) return;
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'AbortError') return;

      if (name === 'NotSupportedError' || audio.error) {
        const failedTrackId = audio.getAttribute('data-track-id');
        const failedTrack =
          (failedTrackId ? this.state.queueTracks.find((t) => t.id === failedTrackId) : undefined) ??
          this.state.currentTrack;
        if (failedTrack && (!this.targetTrackId || failedTrack.id === this.targetTrackId)) {
          this.handleTrackFailure(failedTrack);
        }
        return;
      }

      this.shouldBePlaying = false;
      this.userPaused = true;
      releasePlaybackAudioSession(RADIO_SESSION_OWNER);
      this.patchState({ isPlaying: false, isBuffering: false });
      if (name === 'NotAllowedError') {
        if (options?.retryOnAutoplayBlock) {
          this.armAutoplayRecovery();
        } else {
          this.flashNotice(TRANSLATIONS[getLocale()].radio.notices.autoplayBlocked);
        }
      } else {
        this.flashNotice(TRANSLATIONS[getLocale()].radio.notices.playbackFailed);
      }
    }
  }

  private armAutoplayRecovery(): void {
    this.autoplayRecovery.arm(() => {
      const curAudio = this.audio;
      const curTrack = this.state.currentTrack;
      if (!curAudio || !curTrack) return;
      this.resetFailureCircuit();
      this.clearTrackFailedState(curTrack.id);
      if (
        curAudio.getAttribute('data-track-id') !== curTrack.id ||
        curAudio.error ||
        !curAudio.src
      ) {
        this.loadAudioSource(curTrack, { forPlayback: true, forceReload: true });
      }
      this.userPaused = false;
      this.shouldBePlaying = true;
      const retryToken = ++this.switchToken;
      this.patchState({ isBuffering: true });
      void this.attemptPlayWithFadeIn(retryToken, { retryOnAutoplayBlock: true });
    });
  }

  // 通过整包 fetch -> Blob URL 绕过 Safari 流式 Range 分片或损坏缓存导致的 0 秒结束与加载异常
  private async loadAndPlayTrackViaBlob(
    track: Track,
    options?: {
      token?: number;
      retryOnAutoplayBlock?: boolean;
      cacheMode?: RequestCache;
    },
  ): Promise<void> {
    const audio = this.audio;
    if (this.disposed || !audio) return;

    this.abortBlobFetch();
    const controller = new AbortController();
    this.blobFetchAbort = controller;
    const token = options?.token ?? ++this.switchToken;

    this.isSwitching = true;
    this.patchState({ isBuffering: true });

    try {
      const buf = await fetchTrackAudioBuffer(track, {
        signal: controller.signal,
        cacheMode: options?.cacheMode,
      });
      if (
        this.disposed ||
        controller.signal.aborted ||
        this.switchToken !== token ||
        this.userPaused ||
        !this.shouldBePlaying
      ) {
        return;
      }

      const blobUrl = URL.createObjectURL(new Blob([buf], { type: 'audio/mpeg' }));
      this.revokeActiveBlobUrl();
      this.activeBlobUrl = blobUrl;
      this.activeBlobPlaybackTrackId = track.id;

      audio.setAttribute('data-track-id', track.id);
      audio.preload = 'auto';
      audio.src = blobUrl;
      audio.load();

      await this.attemptPlayWithFadeIn(token, {
        retryOnAutoplayBlock: options?.retryOnAutoplayBlock ?? true,
      });
    } catch (err) {
      if (
        this.disposed ||
        controller.signal.aborted ||
        (err instanceof DOMException && err.name === 'AbortError')
      ) {
        return;
      }
      if (this.switchToken === token && this.shouldBePlaying && !this.userPaused) {
        this.handleTrackFailure(track, { skipBlobFallback: true });
      }
    } finally {
      if (this.blobFetchAbort === controller) {
        this.blobFetchAbort = null;
      }
      if (this.switchToken === token) {
        this.isSwitching = false;
      }
    }
  }

  private pushHistory(index: number): void {
    if (index < 0) return;
    if (this.history[this.history.length - 1] === index) return;
    this.history.push(index);
    if (this.history.length > MAX_PLAY_HISTORY) {
      this.history.shift();
    }
  }

  private resolveSequenceTarget(
    trackId: string,
    nextTrackId: string | null,
    startOffsetSec: number,
  ): { index: number; nextTrackId: string | null; startOffsetSec: number } | null {
    const list = this.state.queueTracks;
    const firstIdx = list.findIndex((track) => track.id === trackId);
    if (firstIdx < 0) return null;

    const safeOffset = Number.isFinite(startOffsetSec) && startOffsetSec > 0 ? startOffsetSec : 0;
    const firstDuration = list[firstIdx].duration || 0;
    if (nextTrackId && firstDuration > 0 && safeOffset >= firstDuration) {
      const nextIdx = list.findIndex((track) => track.id === nextTrackId);
      if (nextIdx >= 0) {
        const nextDuration = list[nextIdx].duration || 0;
        const nextOffset =
          nextDuration > 0
            ? Math.min(safeOffset - firstDuration, Math.max(0, nextDuration - 1))
            : safeOffset - firstDuration;
        return { index: nextIdx, nextTrackId: null, startOffsetSec: nextOffset };
      }
    }

    const clampedOffset =
      firstDuration > 0 ? Math.min(safeOffset, Math.max(0, firstDuration - 1)) : safeOffset;
    return { index: firstIdx, nextTrackId, startOffsetSec: clampedOffset };
  }

  private async loadAndPlayIndex(
    index: number,
    options?: {
      skipFadeOut?: boolean;
      recordHistory?: boolean;
      restart?: boolean;
      retryOnAutoplayBlock?: boolean;
      startOffsetSec?: number;
    },
  ): Promise<void> {
    const audio = this.audio;
    const list = this.state.queueTracks;
    if (!audio || index < 0 || index >= list.length) return;

    if (this.isUnlockingAudio) {
      this.isUnlockingAudio = false;
      this.syncAudioMuted();
    }
    this.clearAutoplayRecovery();

    const prevIdx = this.state.currentIndex;
    if (options?.recordHistory !== false && prevIdx >= 0 && prevIdx !== index) {
      this.pushHistory(prevIdx);
    }

    this.clearSkipTimer();
    const token = ++this.switchToken;
    this.shouldBePlaying = true;
    this.userPaused = false;

    const track = this.syncSelectedTrackState(index);
    if (!track) return;
    this.isSwitching = true;
    this.patchState({ isBuffering: true });

    try {
      const isSameLoadedTrack = audio.getAttribute('data-track-id') === track.id;
      if (!options?.skipFadeOut && this.volumeWritable && !audio.paused && audio.volume > 0.01) {
        await this.fadeVolume(audio.volume, 0, SWITCH_FADE_OUT_MS);
        if (this.switchToken !== token || this.userPaused) return;
        audio.pause();
      } else if (!audio.paused && (!options?.skipFadeOut || isSameLoadedTrack)) {
        audio.pause();
      }

      const rawOffset = options?.startOffsetSec;
      const targetOffset =
        typeof rawOffset === 'number' && Number.isFinite(rawOffset) && rawOffset > 0
          ? rawOffset
          : null;
      if (targetOffset !== null) {
        const maxDur =
          Number.isFinite(audio.duration) && audio.duration > 0
            ? audio.duration
            : track.duration || 0;
        const clamped = maxDur > 0 ? clamp(targetOffset, 0, Math.max(0, maxDur - 0.5)) : targetOffset;
        const willReload =
          !isSameLoadedTrack ||
          !audio.src ||
          audio.readyState === 0 ||
          audio.preload === 'none' ||
          Boolean(audio.error) ||
          (this.preferBlobPlayback && !this.activeBlobUrl);
        if (!willReload) {
          audio.currentTime = clamped;
          this.setProgress(clamped);
          this.pendingSeek = null;
        } else {
          this.pendingSeek = clamped;
          this.setProgress(clamped);
        }
      } else if (options?.restart && isSameLoadedTrack) {
        audio.currentTime = 0;
        this.setProgress(0);
      }
      this.blobRetriedTrackId = null;
      if (
        this.preferBlobPlayback &&
        (!isSameLoadedTrack || !this.activeBlobUrl || audio.error)
      ) {
        this.blobRetriedTrackId = track.id;
        await this.loadAndPlayTrackViaBlob(track, {
          token,
          retryOnAutoplayBlock: options?.retryOnAutoplayBlock,
        });
      } else {
        this.loadAudioSource(track, { forPlayback: true });
        await this.attemptPlayWithFadeIn(token, {
          retryOnAutoplayBlock: options?.retryOnAutoplayBlock,
        });
      }
    } finally {
      if (this.switchToken === token) {
        this.isSwitching = false;
      }
    }
  }

  private handleTrackFailure(
    failedTrack: Track,
    options?: { skipBlobFallback?: boolean },
  ): void {
    if (this.disposed) return;
    const currentToken = this.switchToken;
    if (
      this.lastFailedAttempt &&
      this.lastFailedAttempt.token === currentToken &&
      this.lastFailedAttempt.trackId === failedTrack.id
    ) {
      return;
    }
    this.lastFailedAttempt = { token: currentToken, trackId: failedTrack.id };

    if (this.userPaused || !this.shouldBePlaying) {
      releasePlaybackAudioSession(RADIO_SESSION_OWNER);
      const nextSet = new Set(this.state.failedTrackIds);
      nextSet.add(failedTrack.id);
      this.patchState({ failedTrackIds: nextSet, isPlaying: false, isBuffering: false });
      return;
    }

    if (!options?.skipBlobFallback && this.blobRetriedTrackId !== failedTrack.id) {
      this.blobRetriedTrackId = failedTrack.id;
      this.clearSkipTimer();
      void this.loadAndPlayTrackViaBlob(failedTrack, {
        retryOnAutoplayBlock: true,
        cacheMode: 'reload',
      });
      return;
    }

    const nextSet = new Set(this.state.failedTrackIds);
    nextSet.add(failedTrack.id);
    this.patchState({ failedTrackIds: nextSet, isPlaying: false, isBuffering: false });

    this.consecutiveFailures += 1;

    const allFailed =
      this.state.queueTracks.length > 0 && nextSet.size >= this.state.queueTracks.length;
    const circuitBroken = this.consecutiveFailures >= MAX_CONSECUTIVE_FAILURES;

    const locale = getLocale();
    const radioNotices = TRANSLATIONS[locale].radio.notices;

    if (allFailed || circuitBroken) {
      this.clearSkipTimer();
      this.shouldBePlaying = false;
      this.userPaused = true;
      releasePlaybackAudioSession(RADIO_SESSION_OWNER);
      this.flashNotice(
        allFailed ? radioNotices.allTracksFailed : radioNotices.circuitBroken,
        CIRCUIT_BREAK_NOTICE_MS,
      );
      return;
    }

    const localizedTitle = localizeTrack(failedTrack, locale).title;
    this.flashNotice(radioNotices.trackFailedSkipping(localizedTitle), ERROR_SKIP_DELAY_MS);
    this.clearSkipTimer();
    this.skipTimerId = window.setTimeout(() => {
      this.skipTimerId = null;
      if (this.disposed || this.userPaused || !this.shouldBePlaying) return;
      const nextIdx = this.pickNextIndex(this.state.currentIndex, 1, true);
      if (nextIdx >= 0) {
        void this.loadAndPlayIndex(nextIdx, { skipFadeOut: true });
      }
    }, ERROR_SKIP_DELAY_MS);
  }

  // --- 对外 Actions ---

  public setDrawerOpen(open: boolean): void {
    this.patchState({ isDrawerOpen: open });
    if (open && this.audio) {
      const dur =
        Number.isFinite(this.audio.duration) && this.audio.duration > 0
          ? this.audio.duration
          : this.progress.duration;
      this.setProgress(this.audio.currentTime || 0, dur);
    }
  }

  public preloadTrackById(trackId: string): void {
    if (this.preloadedTrackIds.has(trackId)) return;
    const track = this.state.queueTracks.find((item) => item.id === trackId);
    if (!track) return;

    this.preloadedTrackIds.add(trackId);
    void preloadTrackAudio(track)
      .then((ok) => {
        if (!ok) {
          this.preloadedTrackIds.delete(trackId);
        }
      })
      .catch(() => {
        this.preloadedTrackIds.delete(trackId);
      });
  }

  public prepareFadeOut(fromUserGesture = false): void {
    if (fromUserGesture) {
      this.unlockPlaybackElement();
    }
    if (this.volumeWritable) return;
    const trackId = this.getActiveTrackId();
    const track = trackId ? this.state.queueTracks.find((item) => item.id === trackId) : undefined;
    this.iosFade?.prepare(fromUserGesture, track, this.getIOSFadeHooks());
  }

  public releaseFadeOutResources(): void {
    this.iosFade?.release();
  }

  public startPlayback(): void {
    const audio = this.audio;
    if (!audio) return;
    if (this.shouldBePlaying && !this.userPaused && !audio.paused) return;

    this.clearAutoplayRecovery();
    this.clearCountdownFadeState();
    this.clearSkipTimer();
    this.resetFailureCircuit();
    this.userPaused = false;
    this.shouldBePlaying = true;

    if (this.state.queueTracks.length === 0) {
      this.pendingStartOnLoad = true;
      return;
    }

    const targetTrack =
      this.state.currentIndex < 0
        ? this.syncSelectedTrackState(this.pickInitialTrackIndex(this.state.queueTracks))
        : this.state.currentTrack;
    if (!targetTrack) return;

    const hadFailed = this.state.failedTrackIds.has(targetTrack.id);
    if (hadFailed) this.clearTrackFailedState(targetTrack.id);

    const token = ++this.switchToken;
    this.startTrackPlayback(targetTrack, token, hadFailed);
  }

  public togglePlay(fadeOutMs = FADE_OUT_MS): void {
    const audio = this.audio;
    if (!audio || this.state.queueTracks.length === 0) return;

    this.clearAutoplayRecovery();
    this.clearCountdownFadeState();
    this.clearSkipTimer();
    const token = ++this.switchToken;

    if (this.shouldBePlaying) {
      this.abortBlobFetch();
      this.userPaused = true;
      this.shouldBePlaying = false;
      this.patchState({ isPlaying: false, isBuffering: false });

      if (this.volumeWritable && !audio.paused && audio.volume > 0.01) {
        void this.fadeVolume(audio.volume, 0, fadeOutMs).then(() => {
          if (this.switchToken === token) {
            audio.pause();
            releasePlaybackAudioSession(RADIO_SESSION_OWNER);
          }
        });
      } else {
        this.cancelFade();
        audio.pause();
        releasePlaybackAudioSession(RADIO_SESSION_OWNER);
      }
      return;
    }

    if (this.state.currentIndex < 0) {
      this.resetFailureCircuit();
      void this.loadAndPlayIndex(0, { skipFadeOut: true });
      return;
    }

    this.resetFailureCircuit();
    const curTrack = this.state.currentTrack;
    if (!curTrack) return;
    const hadFailed = this.state.failedTrackIds.has(curTrack.id);
    if (hadFailed) this.clearTrackFailedState(curTrack.id);

    this.userPaused = false;
    this.shouldBePlaying = true;
    this.startTrackPlayback(curTrack, token, hadFailed);
  }

  public playTrackById(trackId: string): void {
    const idx = this.state.queueTracks.findIndex((t) => t.id === trackId);
    if (idx < 0) return;

    this.clearAutoplayRecovery();
    this.clearCountdownFadeState();
    this.queuedNextTrackId = null;

    if (idx === this.state.currentIndex && this.targetTrackId === trackId) {
      if (!this.shouldBePlaying && this.audio) recordTrackPlay();
      this.togglePlay();
      return;
    }

    if (this.state.failedTrackIds.has(trackId)) {
      this.clearTrackFailedState(trackId);
    }

    this.resetFailureCircuit();
    recordTrackPlay();
    void this.loadAndPlayIndex(idx);
  }

  public fadeOutForDuration(durationMs: number): void {
    const audio = this.audio;
    if (!audio) return;

    const safeDurationMs = Math.max(0, durationMs);
    this.countdownFadeActive = true;
    this.countdownFadeEndAt = performance.now() + safeDurationMs;
    this.clearCountdownFallbackTimer();
    this.iosFade?.stopActiveFade();

    if (this.userPaused || !this.shouldBePlaying || this.state.isMuted || audio.paused) {
      return;
    }

    void this.applyCountdownFade(safeDurationMs, audio.volume);
  }

  public restoreVolume(): void {
    this.clearAutoplayRecovery();
    this.clearCountdownFadeState();
    const audio = this.audio;
    if (
      !audio ||
      audio.paused ||
      !this.volumeWritable ||
      !this.shouldBePlaying ||
      this.userPaused
    ) {
      return;
    }
    void this.fadeVolume(audio.volume, this.getTargetVolume(), FADE_IN_MS);
  }

  public playTrackSequence(trackId: string, nextTrackId: string, startOffsetSec = 0): void {
    this.clearAutoplayRecovery();
    this.clearCountdownFadeState();
    this.resetFailureCircuit();

    const safeOffset =
      Number.isFinite(startOffsetSec) && startOffsetSec > 0 ? startOffsetSec : 0;

    if (this.state.failedTrackIds.has(trackId) || this.state.failedTrackIds.has(nextTrackId)) {
      const nextSet = new Set(this.state.failedTrackIds);
      nextSet.delete(trackId);
      nextSet.delete(nextTrackId);
      this.patchState({ failedTrackIds: nextSet });
    }
    if (this.state.queueTracks.length === 0) {
      this.queuedNextTrackId = nextTrackId;
      this.pendingTrackId = trackId;
      this.pendingSequenceStartOffsetSec = safeOffset > 0 ? safeOffset : null;
      this.pendingStartOnLoad = true;
      this.userPaused = false;
      this.shouldBePlaying = true;
      return;
    }
    this.pendingSequenceStartOffsetSec = null;
    const resolved = this.resolveSequenceTarget(trackId, nextTrackId, safeOffset);
    if (!resolved) return;
    this.queuedNextTrackId = resolved.nextTrackId;
    const targetTrackId = this.state.queueTracks[resolved.index]?.id;
    const isSameTrack = this.audio?.getAttribute('data-track-id') === targetTrackId;
    void this.loadAndPlayIndex(resolved.index, {
      restart: resolved.startOffsetSec === 0 && isSameTrack,
      skipFadeOut: true,
      retryOnAutoplayBlock: true,
      startOffsetSec: resolved.startOffsetSec > 0 ? resolved.startOffsetSec : undefined,
    });
  }

  public ensureTrackPlaying(trackId: string, options?: { onceKey?: string }): void {
    const audio = this.audio;
    if (!audio) return;

    const onceKey = options?.onceKey;
    if (onceKey && this.onceTriggerKeys.has(onceKey)) return;

    // 圣诞限定曲目正在播放时，切到演出页不自动打断切换为 Brand New Sky
    if (
      onceKey === 'live-page-theme' &&
      this.shouldBePlaying &&
      !this.userPaused &&
      (!audio.paused || this.state.isBuffering) &&
      this.state.currentTrack &&
      CHRISTMAS_TRACK_IDS.has(this.state.currentTrack.id)
    ) {
      return;
    }

    this.clearCountdownFadeState();

    if (this.state.queueTracks.length === 0) {
      if (onceKey) this.onceTriggerKeys.add(onceKey);
      this.pendingTrackId = trackId;
      this.pendingStartOnLoad = true;
      this.userPaused = false;
      this.shouldBePlaying = true;
      return;
    }

    const idx = this.state.queueTracks.findIndex((t) => t.id === trackId);
    if (idx < 0) return;

    if (onceKey) this.onceTriggerKeys.add(onceKey);

    if (
      this.shouldBePlaying &&
      !this.userPaused &&
      this.targetTrackId === trackId &&
      (!audio.paused || this.state.isBuffering)
    ) {
      return;
    }

    const isSameTrackLoaded =
      idx === this.state.currentIndex && audio.getAttribute('data-track-id') === trackId;

    if (isSameTrackLoaded) {
      this.clearSkipTimer();
      this.resetFailureCircuit();
      const hadFailed = this.state.failedTrackIds.has(trackId);
      if (hadFailed) this.clearTrackFailedState(trackId);

      const curTrack = this.state.queueTracks[idx];
      this.userPaused = false;
      this.shouldBePlaying = true;
      const token = ++this.switchToken;
      this.startTrackPlayback(curTrack, token, hadFailed);
      return;
    }

    if (this.state.failedTrackIds.has(trackId)) {
      this.clearTrackFailedState(trackId);
    }

    this.resetFailureCircuit();
    this.queuedNextTrackId = null;
    void this.loadAndPlayIndex(idx);
  }

  public nextTrack(): void {
    const nextIdx = this.pickNextIndex(this.state.currentIndex, 1, true);
    if (nextIdx < 0) return;

    recordTrackSwitch();
    this.clearCountdownFadeState();
    this.queuedNextTrackId = null;

    if (this.userPaused || !this.shouldBePlaying) {
      if (this.state.currentIndex >= 0 && this.state.currentIndex !== nextIdx) {
        this.pushHistory(this.state.currentIndex);
      }
      this.cancelFade();
      this.audio?.pause();
      this.prepareTrackSource(nextIdx);
      return;
    }
    this.resetFailureCircuit();
    void this.loadAndPlayIndex(nextIdx);
  }

  public prevTrack(): void {
    const audio = this.audio;
    this.clearCountdownFadeState();
    if (audio && audio.currentTime > 3) {
      audio.currentTime = 0;
      this.setProgress(0);
      return;
    }

    this.queuedNextTrackId = null;

    let prevIdx = -1;
    if (this.state.playMode === 'shuffle') {
      while (this.history.length > 0) {
        const candidate = this.history.pop();
        if (
          candidate !== undefined &&
          candidate >= 0 &&
          candidate < this.state.queueTracks.length &&
          candidate !== this.state.currentIndex
        ) {
          prevIdx = candidate;
          break;
        }
      }
    }
    if (prevIdx < 0) {
      prevIdx = this.pickNextIndex(this.state.currentIndex, -1, true);
    }
    if (prevIdx < 0) return;

    recordTrackSwitch();
    if (this.userPaused || !this.shouldBePlaying) {
      this.cancelFade();
      this.audio?.pause();
      this.prepareTrackSource(prevIdx);
      return;
    }
    this.resetFailureCircuit();
    void this.loadAndPlayIndex(prevIdx, { recordHistory: false });
  }

  public seekTo(time: number): void {
    const audio = this.audio;
    if (!audio) return;
    const curTrack = this.state.currentTrack;
    if (curTrack && (audio.getAttribute('data-track-id') !== curTrack.id || audio.preload === 'none')) {
      this.loadAudioSource(curTrack, { forPlayback: true });
    }
    const maxDur =
      Number.isFinite(audio.duration) && audio.duration > 0
        ? audio.duration
        : this.progress.duration;
    const clamped = clamp(time, 0, maxDur || 0);
    this.lastUserSeekAt = performance.now();
    this.setProgress(clamped);
    if (audio.readyState >= 1) {
      this.pendingSeek = null;
      audio.currentTime = clamped;
    } else {
      this.pendingSeek = clamped;
    }
  }

  public setVolume(vol: number): void {
    this.clearCountdownFadeState();
    const clamped = clamp(vol, 0, 1);
    if (clamped > 0.01) {
      this.lastNonZeroVolume = clamped;
    }
    const nextMuted = clamped > 0 && this.state.isMuted ? false : this.state.isMuted;
    this.patchState({ volume: clamped, isMuted: nextMuted });

    const audio = this.audio;
    if (audio) {
      this.syncAudioMuted();
      if (this.volumeWritable && !audio.paused && this.shouldBePlaying && !this.userPaused) {
        this.cancelFade();
        audio.volume = clamped * this.duckFactor;
      }
    }
  }

  public toggleMute(): void {
    this.clearCountdownFadeState();
    const isEffectivelyMuted =
      this.state.isMuted || (this.volumeWritable && this.state.volume <= 0.001);
    const nextMuted = !isEffectivelyMuted;
    let nextVol = this.state.volume;

    if (!nextMuted && nextVol <= 0.001) {
      nextVol = this.lastNonZeroVolume > 0.01 ? this.lastNonZeroVolume : DEFAULT_VOLUME;
    }

    this.patchState({ volume: nextVol, isMuted: nextMuted });
    const audio = this.audio;
    if (audio) {
      this.syncAudioMuted();
      if (this.volumeWritable && !audio.paused && this.shouldBePlaying && !this.userPaused) {
        this.cancelFade();
        audio.volume = nextMuted ? 0 : nextVol * this.duckFactor;
      }
    }
  }

  public setDucking(active: boolean, source: RadioDuckingSource = 'phoebe'): void {
    const wasDucked = this.duckingSources.size > 0;
    if (active) {
      this.duckingSources.add(source);
    } else {
      this.duckingSources.delete(source);
    }
    const isDucked = this.duckingSources.size > 0;
    if (wasDucked === isDucked) return;
    this.duckFactor = isDucked ? 0.35 : 1;

    if (!this.volumeWritable || this.countdownFadeActive) return;
    const audio = this.audio;
    if (!audio || audio.paused || this.state.isMuted || !this.shouldBePlaying || this.userPaused) {
      return;
    }
    const target = this.state.volume * this.duckFactor;
    void this.fadeVolume(audio.volume, target, isDucked ? 80 : 320);
  }

  public cyclePlayMode(): void {
    const order: PlayMode[] = ['list', 'shuffle', 'repeat-one'];
    const radioCopy = TRANSLATIONS[getLocale()].radio;
    const next = order[(order.indexOf(this.state.playMode) + 1) % order.length];
    if (next === 'shuffle') {
      this.shuffleBag = [];
    }
    this.patchState({ playMode: next });
    this.flashNotice(radioCopy.notices.playModeChanged(radioCopy.modes[next]), 1800);
  }
}
