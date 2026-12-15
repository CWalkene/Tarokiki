import { getLocale } from '../../i18n/locale';
import { localizeTrack } from '../../i18n/trackTranslations';
import type { Track } from '../../types/music';
import { resolveAsset } from '../../utils/assets';

export function syncMediaSessionMetadata(currentTrack: Track | null, isPlaying: boolean): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  const ms = navigator.mediaSession;
  if (currentTrack && typeof MediaMetadata !== 'undefined') {
    const localized = localizeTrack(currentTrack, getLocale());
    ms.metadata = new MediaMetadata({
      title: localized.title,
      artist: localized.artist,
      album: localized.album,
      artwork: [{ src: resolveAsset(localized.cover) }],
    });
  }
  ms.playbackState = isPlaying ? 'playing' : 'paused';
}

export function bindMediaSessionActions(handlers: {
  onPlay: () => void;
  onPause: () => void;
  onPrev: () => void;
  onNext: () => void;
}): () => void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
    return () => {};
  }
  const ms = navigator.mediaSession;
  const safeSet = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
    try {
      ms.setActionHandler(action, handler);
    } catch {
      // 忽略个别浏览器不支持的 action
    }
  };

  safeSet('play', handlers.onPlay);
  safeSet('pause', handlers.onPause);
  safeSet('previoustrack', handlers.onPrev);
  safeSet('nexttrack', handlers.onNext);

  return () => {
    safeSet('play', null);
    safeSet('pause', null);
    safeSet('previoustrack', null);
    safeSet('nexttrack', null);
  };
}
