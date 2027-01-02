export type ExclusiveAudioOwner = 'radio' | 'ambient-noise';

export interface ExclusiveAudioHandle {
  isPlaying: () => boolean;
  stop: () => void;
}

const handles = new Map<ExclusiveAudioOwner, ExclusiveAudioHandle>();

export function registerExclusiveAudio(
  owner: ExclusiveAudioOwner,
  handle: ExclusiveAudioHandle,
): () => void {
  handles.set(owner, handle);
  return () => {
    if (handles.get(owner) === handle) {
      handles.delete(owner);
    }
  };
}

export function hasActiveExclusiveAudio(excludeOwner?: ExclusiveAudioOwner): boolean {
  for (const [owner, handle] of handles) {
    if (owner === excludeOwner) continue;
    if (handle.isPlaying()) return true;
  }
  return false;
}

export function stopOtherExclusiveAudio(exceptOwner: ExclusiveAudioOwner): void {
  for (const [owner, handle] of handles) {
    if (owner === exceptOwner) continue;
    if (handle.isPlaying()) {
      handle.stop();
    }
  }
}
