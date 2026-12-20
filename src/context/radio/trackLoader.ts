import type { Track } from '../../types/music';
import { resolveAsset } from '../../utils/assets';
import { isValidAudioResponse } from '../../utils/sharedAudio';

export async function fetchPlaylistTracks(signal: AbortSignal): Promise<Track[]> {
  const res = await fetch(resolveAsset('playlist.json'), { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as Track[];
}

export async function fetchTrackAudioBuffer(
  track: Track,
  options: { signal: AbortSignal; cacheMode?: RequestCache },
): Promise<ArrayBuffer> {
  const res = await fetch(resolveAsset(track.audio), {
    signal: options.signal,
    cache: options.cacheMode ?? 'default',
  });
  if (!isValidAudioResponse(res)) {
    throw new Error('Invalid audio response');
  }
  const buf = await res.arrayBuffer();
  if (buf.byteLength <= 1024) {
    throw new Error('Truncated audio response');
  }
  return buf;
}

export async function preloadTrackAudio(track: Track): Promise<boolean> {
  const res = await fetch(resolveAsset(track.audio));
  if (!isValidAudioResponse(res)) {
    return false;
  }
  await res.blob();
  return true;
}
