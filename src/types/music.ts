export type TrackCategoryKey = 'fleet-snowfluff' | 'wuthering-waves' | 'pgr';

export interface PlatformLinks {
  bilibili?: string;
  qqmusic?: string;
  netease?: string;
  youtube?: string;
  spotify?: string;
  appleMusic?: string;
}

export interface TrackCredit {
  role: string;
  name: string;
}

export interface Track {
  id: string;
  orderLabel: string;
  title: string;
  subtitle?: string;
  artist: string;
  collaborators?: string;
  credits?: TrackCredit[];
  album: string;
  contextLine: string;
  roleTag?: string;
  category: string;
  categoryKey: TrackCategoryKey;
  releaseDate: string;
  duration: number;
  description: string;
  featured?: boolean;
  cover: string;
  audio: string;
  links: PlatformLinks;
}

export type PlayMode = 'list' | 'shuffle' | 'repeat-one';

export interface ConcertRecord {
  id: string;
  date: string;
  year: string;
  title: string;
  tour: string;
  city: string;
  venue: string;
  status: 'upcoming' | 'past';
  statusLabel: string;
  highlight: string;
  cover: string;
  originalCover?: string;
  setlist?: {
    title: string;
    note?: string;
    trackId?: string;
  }[];
  videoLinks: {
    label: string;
    platform: 'bilibili' | 'youtube';
    url: string;
  }[];
}

export interface ConcertPhotoItem {
  id: string;
  title: string;
  image: string;
  originalImage: string;
  width: number;
  height: number;
  row: 1 | 2 | 3;
}

export interface MilestoneItem {
  date: string;
  title: string;
  detail?: string;
}

export interface ProfileFact {
  label: string;
  value: string;
}

export interface OfficialPlatformItem {
  name: string;
  region: string;
  desc: string;
  url: string;
}
