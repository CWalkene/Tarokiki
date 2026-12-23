import type { Track } from '../../types/music';

/**
 * 圣诞主题限定曲目：仅在 christmas 节日期间置顶注入播放器队列，
 * 不写入 public/playlist.json，平时播放器与作品档案页均不展示。
 */
export const CHRISTMAS_TRACKS: readonly Track[] = [
  {
    id: 'we-wish-you-a-merry-christmas-phoebe',
    orderLabel: '01',
    title: 'We Wish You a Merry Christmas',
    subtitle: '菲比啾比圣诞特别版',
    artist: '菲比 Phoebe',
    album: '圣诞限定电台',
    contextLine: '平安夜与圣诞节限定特别曲目',
    roleTag: '圣诞限定',
    category: '圣诞限定',
    categoryKey: 'fleet-snowfluff',
    releaseDate: '2026-12',
    duration: 44,
    description: '圣诞限定期间置顶播放的第一首特别曲目。',
    cover: 'images/phoebe-chibi-xmas.webp',
    audio: 'audio/we-wish-you-a-merry-christmas-phoebe.mp3',
    links: {},
  },
  {
    id: 'all-i-want-for-christmas-is-you-phoebe',
    orderLabel: '02',
    title: 'All I Want for Christmas Is You',
    subtitle: '菲比啾比圣诞特别版',
    artist: '菲比 Phoebe',
    album: '圣诞限定电台',
    contextLine: '平安夜与圣诞节限定特别曲目',
    roleTag: '圣诞限定',
    category: '圣诞限定',
    categoryKey: 'fleet-snowfluff',
    releaseDate: '2026-12',
    duration: 45,
    description: '圣诞限定期间置顶播放的第二首特别曲目。',
    cover: 'images/phoebe-chibi-xmas.webp',
    audio: 'audio/all-i-want-for-christmas-is-you-phoebe.mp3',
    links: {},
  },
];

export const CHRISTMAS_TRACK_IDS = new Set(CHRISTMAS_TRACKS.map((track) => track.id));
