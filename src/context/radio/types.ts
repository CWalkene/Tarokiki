import type { PlayMode, Track } from '../../types/music';

export const DEFAULT_VOLUME = 0.45;
export const FADE_IN_MS = 480;
export const FADE_OUT_MS = 320;
export const SWITCH_FADE_OUT_MS = 140;
export const SHORT_FADE_COMMIT_THRESHOLD_MS = 600;
export const ERROR_SKIP_DELAY_MS = 2500;
export const MAX_CONSECUTIVE_FAILURES = 3;
export const CIRCUIT_BREAK_NOTICE_MS = 5600;
export const STABLE_PLAYBACK_SEC = 2;
export const MAX_PLAY_HISTORY = 50;

export type RadioDuckingSource = 'phoebe' | 'receipt-printer';

export interface RadioActionsValue {
  setDrawerOpen: (open: boolean) => void;
  startPlayback: () => void;
  togglePlay: (fadeOutMs?: number) => void;
  playTrackById: (trackId: string) => void;
  prepareFadeOut: (fromUserGesture?: boolean) => void;
  preloadTrackById: (trackId: string) => void;
  releaseFadeOutResources: () => void;
  fadeOutForDuration: (durationMs: number) => void;
  restoreVolume: () => void;
  playTrackSequence: (trackId: string, nextTrackId: string, startOffsetSec?: number) => void;
  ensureTrackPlaying: (trackId: string, options?: { onceKey?: string }) => void;
  nextTrack: () => void;
  prevTrack: () => void;
  seekTo: (time: number) => void;
  setVolume: (vol: number) => void;
  toggleMute: () => void;
  setDucking: (active: boolean, source?: RadioDuckingSource) => void;
  cyclePlayMode: () => void;
}

export interface RadioPlaybackValue {
  tracks: Track[];
  queueTracks: Track[];
  isLoadingList: boolean;
  currentTrack: Track | null;
  currentIndex: number;
  isPlaying: boolean;
}

export interface RadioContextValue extends RadioActionsValue, RadioPlaybackValue {
  isBuffering: boolean;
  volume: number;
  isMuted: boolean;
  isVolumeControllable: boolean;
  playMode: PlayMode;
  failedTrackIds: Set<string>;
  statusNotice: string | null;
  isDrawerOpen: boolean;
}

export interface RadioProgressValue {
  currentTime: number;
  duration: number;
}
