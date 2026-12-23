import type { Track, TrackCategoryKey, TrackCredit } from '../types/music';
import type { Locale } from './locale';

interface TrackEnglishOverride {
  title: string;
  subtitle?: string;
  artist?: string;
  album: string;
  contextLine: string;
  roleTag?: string;
  category?: string;
  description: string;
  credits?: TrackCredit[];
}

const CATEGORY_EN_MAP: Record<TrackCategoryKey, string> = {
  'fleet-snowfluff': 'Fleet Snowfluff',
  'wuthering-waves': 'Wuthering Waves',
  pgr: 'Punishing: Gray Raven',
};

const ROLE_EN_MAP: Record<string, string> = {
  演唱: 'Vocals',
  作词: 'Lyrics',
  作曲: 'Composition',
  编曲: 'Arrangement',
  '作曲 / 编曲': 'Composition & Arrangement',
  词曲: 'Lyrics & Composition',
  '作词 / 作曲': 'Lyrics & Composition',
  改编编曲: 'Arrangement',
};

const NAME_EN_MAP: Record<string, string> = {
  飞行雪绒: 'Fleet Snowfluff',
  '飞行雪绒 / 星炬学院毕业生': 'Fleet Snowfluff / Startorch Academy Graduates',
  'Tarokiki / 飞行雪绒': 'Tarokiki / Fleet Snowfluff',
  DEN邓杰: 'DEN',
  'DEN邓杰 / GavinRiff': 'DEN / GavinRiff',
  '大黑蔡 / 刘洋': 'Dahei Cai / Liu Yang',
  '胡不熊 / 沐可Linda': 'Hu Buxiong / Muke Linda',
  沐可Linda: 'Muke Linda',
  'jixwang / TLK天翔': 'jixwang / TLK Tianxiang',
  '朱思思 / Ream雨舒': 'Zhu Sisi / Ream Yushu',
  東京真中: 'Tokyo Manaka',
  '東京真中 / Piper Gubman / Adam Gubman': 'Tokyo Manaka / Piper Gubman / Adam Gubman',
};

const TRACK_EN_OVERRIDES: Record<string, TrackEnglishOverride> = {
  'we-wish-you-a-merry-christmas-phoebe': {
    title: 'We Wish You a Merry Christmas',
    subtitle: 'Phoebe Christmas Special',
    artist: 'Phoebe',
    album: 'Christmas Special Radio',
    contextLine: 'Limited Christmas Eve & Christmas Day track',
    roleTag: 'Christmas Special',
    category: 'Christmas Special',
    description: 'First featured special track while the Christmas theme is active.',
  },
  'all-i-want-for-christmas-is-you-phoebe': {
    title: 'All I Want for Christmas Is You',
    subtitle: 'Phoebe Christmas Special',
    artist: 'Phoebe',
    album: 'Christmas Special Radio',
    contextLine: 'Limited Christmas Eve & Christmas Day track',
    roleTag: 'Christmas Special',
    category: 'Christmas Special',
    description: 'Second featured special track while the Christmas theme is active.',
  },
  'voyaging-stars-farewell': {
    title: "Voyaging Star's Farewell",
    subtitle: '远航星的告别',
    artist: 'Tarokiki / Emi Evans',
    album: 'Night of Fading Star Orbits',
    contextLine: "“Maybe there's another way.”",
    roleTag: 'Fleet Snowfluff',
    description:
      "Aemeath's theme performed alongside Emi Evans, weaving crystalline tenderness through nightfall and fading star trails.",
  },
  'brand-new-sky': {
    title: 'Brand New Sky',
    subtitle: 'To the New World Concert Theme',
    artist: 'Tarokiki',
    album: 'Brand New Sky',
    contextLine: 'Wuthering Waves “To the New World” Global Concert Theme',
    roleTag: 'Global Tour Theme',
    description:
      'An uplifting global tour anthem whose soaring, translucent vocals open the curtain onto a brand new world.',
  },
  'a-small-miracle': {
    title: 'A Small Miracle',
    subtitle: '小小奇迹',
    artist: 'Tarokiki / Fleet Snowfluff',
    album: 'Night of Fading Star Orbits',
    contextLine: 'Wuthering Waves · Aemeath / Fleet Snowfluff Signature Track',
    roleTag: 'Aemeath / Fleet Snowfluff',
    description:
      'Gathers fleeting sparks along the journey into a warm melody, gently singing of tiny miracles hidden in everyday life.',
  },
  'the-moored-boat': {
    title: 'The Moored Boat',
    subtitle: '停泊的舟',
    artist: 'Tarokiki / Fleet Snowfluff',
    album: 'Gilded Expectations',
    contextLine: 'Wuthering Waves Ver. 3.2 · Aemeath Hidden Track',
    roleTag: 'Aemeath / Fleet Snowfluff',
    description:
      'Like a lone skiff resting against a midnight shore, its delicate, breathy restraint cradles an unspoken farewell.',
  },
  'paper-plane': {
    title: 'Paper Plane',
    subtitle: '纸飞机',
    artist: 'Tarokiki / Fleet Snowfluff',
    album: 'Fleet Snowfluff',
    contextLine: 'Wuthering Waves · Aemeath / Fleet Snowfluff Feature Track',
    roleTag: 'Aemeath / Fleet Snowfluff',
    description:
      'Quiet wishes folded into the breeze, gliding across clear skies and twilight on a bright, buoyant melody.',
  },
  'a-small-miracle-unreleased': {
    title: 'A Small Miracle (Unreleased (๑•̀ᴗ- )✧✩°｡⋆!)',
    subtitle: '小小奇迹 · Unreleased Demo',
    artist: 'Tarokiki / Fleet Snowfluff',
    album: 'Night of Fading Star Orbits (Special Unreleased Edition)',
    contextLine: 'Aemeath / Fleet Snowfluff · Special Unreleased Cut',
    roleTag: 'Special Cut · Fleet Snowfluff',
    description:
      'A playful, starlit unreleased edition tucked into the radio playlist like a secret keepsake.',
  },
  'scattered-petals': {
    title: 'Scattered Petals',
    subtitle: '碎花',
    artist: 'Tarokiki / Fleet Snowfluff',
    album: 'Fleet Snowfluff',
    contextLine: 'Wuthering Waves Pioneer Podcast · Fleet Snowfluff EP',
    roleTag: 'Fleet Snowfluff EP',
    description:
      'Soft, luminous vocals drifting like petals in a gentle drizzle, sketching the unhurried romance of early spring.',
  },
  'indigo-universe': {
    title: 'Indigo Universe',
    subtitle: '靛青宇宙',
    artist: 'Tarokiki / Fleet Snowfluff',
    album: 'Fleet Snowfluff',
    contextLine: 'Wuthering Waves · Fleet Snowfluff Character Image Song',
    roleTag: 'Aemeath / Fleet Snowfluff',
    description:
      'Where indigo dusk meets starry mist, ethereal vocals drift across a vast, serene dreamscape.',
  },
  'fleet-snowfluff-practice': {
    title: "Fleet-Snowfluff's Practice Time",
    subtitle: '飞行雪绒的练习时间',
    artist: 'Tarokiki / Fleet Snowfluff',
    album: "Fleet-Snowfluff's Practice Time",
    contextLine: 'Fleet Snowfluff · Everyday Vocal Rehearsal Special Track',
    roleTag: 'Fleet Snowfluff',
    description:
      'As if pushing open the rehearsal room door to catch a warm, unhurried vocal practice session.',
  },
  blessing: {
    title: 'Blessing',
    subtitle: '祝福',
    artist: 'Tarokiki',
    album: 'Intertwined Stars Music Special Vol. 3',
    contextLine: 'Wuthering Waves · Lahai-Roi Arc Image Song',
    roleTag: 'Lahai-Roi · Aemeath',
    description:
      'A tender blessing left behind after vigil and parting — quiet yet deeply resonant and comforting.',
  },
  'unfinished-miracle': {
    title: 'Unfinished Miracle',
    subtitle: '未完成的奇迹',
    artist: 'Tarokiki',
    album: 'Fly Toward Spring',
    contextLine: 'Wuthering Waves · Lahai-Roi OST “Fly Toward Spring” Disc 2',
    roleTag: 'Lahai-Roi · Fly Toward Spring',
    description:
      'A brief yet lingering story interlude, like an unfinished final line that stays echoing in the heart.',
  },
  'sing-among-digital-stars': {
    title: 'Sing Among Digital Stars',
    subtitle: '于电子星海轻歌',
    artist: 'Tarokiki',
    album: 'Fly Toward Spring',
    contextLine: 'Wuthering Waves · Lahai-Roi OST Vol. 3 “Fly Toward Spring”',
    roleTag: 'Lahai-Roi · Fly Toward Spring',
    description:
      'A crystalline, weightless vocal miniature shimmering like a soft echo across a digital sea of stars.',
  },
  'unwavering-startorch-cn': {
    title: 'Unwavering Startorch (CN Ver.)',
    subtitle: '星炬不熄',
    artist: 'Tarokiki',
    album: 'Unwavering Startorch',
    contextLine: 'Wuthering Waves · Multilingual Version Theme (Chinese Ver.)',
    roleTag: 'Version Theme · CN Ver.',
    description:
      'Balancing airy tenderness with soaring resonance, igniting an undying spark just before dawn.',
  },
  'deadline-disco': {
    title: 'Deadline Disco',
    subtitle: '极限迪斯科',
    artist: 'Tarokiki',
    album: 'Deadline Disco',
    contextLine: 'Wuthering Waves · Retro Electro-Disco Special Track',
    roleTag: 'Special Project · Disco',
    description:
      "Stepping outside ballads into retro disco and crisp electronic grooves, showcasing Tarokiki's playful jazz-pop flair.",
  },
  'whispers-of-stars': {
    title: 'Whispers of Stars',
    subtitle: '万千星语',
    artist: 'Tarokiki / Gokou',
    album: 'An Untitled Long Poem',
    contextLine: 'Wuthering Waves Pioneer Podcast · Vocals & Lyrics by Tarokiki',
    roleTag: 'Pioneer Podcast',
    description:
      'A wind-chime-light melody cradling soft whispers, like starlight and midnight tides brushing past your ear.',
  },
  'when-blue-falls-into-night': {
    title: 'When Blue Falls into Night',
    subtitle: '当蓝色坠落成夜',
    artist: 'Tarokiki',
    album: 'She Who Defies All Measures',
    contextLine: 'Rinascita OST Vol. 10 “She Who Defies All Measures”',
    roleTag: 'Rinascita · Main OST',
    description:
      'As deep-sea twilight drapes the city rooftops, a jazz-tinged, wistful voice hushes the night.',
  },
  'ode-to-nameless-martyr': {
    title: 'Ode to the Nameless Martyr',
    subtitle: '致以无名的抗争者',
    artist: 'Tarokiki',
    album: 'An Untitled Long Poem',
    contextLine: 'Wuthering Waves Ver. 2.4 · Lupa Story Finale',
    roleTag: 'Lupa',
    description:
      'An epic narrative anthem for Lupa’s Version 2.4 finale, surging from quiet grace to resolute power.',
  },
  'i-answer-to-myself': {
    title: 'I Answer to Myself',
    subtitle: '我做出我的解答',
    artist: 'Tarokiki',
    album: 'An Untitled Long Poem',
    contextLine: 'Wuthering Waves · Rinascita OST Vol. 7 “An Untitled Long Poem”',
    roleTag: 'Rinascita · An Untitled Long Poem',
    description:
      'A steady echo from “An Untitled Long Poem,” answering destiny with composed, unwavering conviction.',
  },
  'monologue-of-a-glimmering-star': {
    title: 'Monologue of a Glimmering Star',
    subtitle: '烁星的独白',
    artist: 'Tarokiki / jixwang',
    album: 'Glory in Revelry',
    contextLine: 'Wuthering Waves · Rinascita OST Vol. 6 “Glory in Revelry”',
    roleTag: 'Rinascita · Glory in Revelry',
    description:
      'A starlit vocal soliloquy — also collectible in-game for the Melody Box.',
  },
  'eversinging-song': {
    title: 'Eversinging Song',
    subtitle: '永不结束的歌',
    artist: 'Tarokiki',
    album: 'Eversinging Song',
    contextLine: 'Wuthering Waves · 1st Anniversary Theme',
    roleTag: '1st Anniversary',
    description:
      'A radiant, comforting anniversary theme turning every encounter along the journey into an endless refrain.',
  },
  'whispered-whims-of-the-wind': {
    title: 'Whispered Whims of the Wind',
    subtitle: '风语的即兴舞宴',
    artist: 'Tarokiki',
    album: 'Melodic Verses',
    contextLine: 'Rinascita Wind Theme OST · “Melodic Verses”',
    roleTag: 'Wind Theme · Debut Official OST',
    description:
      "Where Tarokiki's official Wuthering Waves vocal journey began — light and carefree as a breeze across the piazza.",
  },
};

function localizeCredit(credit: TrackCredit): TrackCredit {
  return {
    role: ROLE_EN_MAP[credit.role] ?? credit.role,
    name: NAME_EN_MAP[credit.name] ?? credit.name,
  };
}

export function localizeTrack(track: Track, locale: Locale): Track {
  if (locale === 'zh') return track;

  const override = TRACK_EN_OVERRIDES[track.id];
  const localizedArtist = override?.artist ?? NAME_EN_MAP[track.artist] ?? track.artist;
  const localizedCredits = override?.credits ?? track.credits?.map(localizeCredit);

  return {
    ...track,
    title: override?.title ?? track.subtitle ?? track.title,
    subtitle: override?.subtitle ?? (track.subtitle ? track.title : undefined),
    artist: localizedArtist,
    album: override?.album ?? track.album,
    contextLine: override?.contextLine ?? track.contextLine,
    roleTag: override?.roleTag ?? track.roleTag,
    category: override?.category ?? CATEGORY_EN_MAP[track.categoryKey] ?? track.category,
    description: override?.description ?? track.description,
    credits: localizedCredits,
  };
}
