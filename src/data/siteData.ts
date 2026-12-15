import type { Locale } from '../i18n/locale';
import type {
  ConcertPhotoItem,
  ConcertRecord,
  MilestoneItem,
  OfficialPlatformItem,
  ProfileFact,
} from '../types/music';

export const ARTIST_LINKS = {
  bilibili: 'https://space.bilibili.com/16497690',
  qqmusic: 'https://y.qq.com/n/ryqq/singer/002oRxJi1k07DD',
  netease: 'https://music.163.com/#/artist?id=52813264',
  youtube: 'https://www.youtube.com/@tarokiki_music',
  spotify: 'https://open.spotify.com/search/Tarokiki',
  appleMusic: 'https://music.apple.com/search?term=Tarokiki',
};

const PROFILE_FACTS_BY_LOCALE: Record<Locale, ProfileFact[]> = {
  zh: [
    { label: '常驻地', value: '日本东京（中国籍音乐人）' },
    { label: '学院履历', value: '沈阳音乐学院 → 洗足学园音乐大学爵士科研究生' },
    { label: '圈内头衔', value: '“库洛御用歌手” · 飞行雪绒幕后声带' },
    { label: '曲风与语言', value: '流行 · 爵士 · 游戏 OST / 中英日韩四语全包办' },
    { label: '现场口碑', value: '“行走的 CD 机”，无修音清唱照样稳如录音棚' },
  ],
  en: [
    { label: 'Based In', value: 'Tokyo, Japan (Chinese independent musician)' },
    {
      label: 'Education',
      value: 'Shenyang Conservatory of Music → Senzoku Gakuen College of Music (M.M. in Jazz)',
    },
    { label: 'Known For', value: '“Kuro Games’ Go-To Vocalist” · Voice behind Fleet Snowfluff' },
    {
      label: 'Genres & Languages',
      value: 'Pop · Jazz · Game OSTs / Fluent across CN, EN, JP & KR vocals',
    },
    {
      label: 'Live Reputation',
      value: 'A “walking CD player” — studio-grade precision even in unedited a cappella',
    },
  ],
};

const MILESTONES_BY_LOCALE: Record<Locale, MilestoneItem[]> = {
  zh: [
    {
      date: '2025.05',
      title: '初啼黎那汐塔：《风语的即兴舞宴》与一周年《永不结束的歌》',
      detail:
        '以《鸣潮》黎那汐塔风主题《风语的即兴舞宴》开启官方 OST 之路；同月搭档 xTR33x 献唱一周年主题曲《永不结束的歌》，清亮声线迅速被漂泊者们记住。',
    },
    {
      date: '2025.07 - 09',
      title: '能唱也能写：《致以无名的抗争者》与黎那汐塔夜色',
      detail:
        '2.4 版本露帕剧情终曲《致以无名的抗争者》拉满史诗张力；在《无名长诗》《不可度量的独一》中接连交出亲自参与作词的《万千星语》与爵士味十足的《当蓝色坠落成夜》。',
    },
    {
      date: '2025',
      title: '跨厂串门 & 四语出击：《战双帕弥什》与《星炬不熄》',
      detail:
        '一边现声《战双帕弥什》原声《Night\'s Bright（夜之明）》并参与相关曲目作词，一边独挑中、英、日、韩四语版本演绎《星炬不熄》，跨语言与跨风格同样游刃有余。',
    },
    {
      date: '2026.02',
      title: '“飞行雪绒”降临：《远航星的告别》唱哭深夜耳机',
      detail:
        '担任《鸣潮》3.1 版本虚拟偶像“飞行雪绒”的幕后歌姬，并一人包办所有四语版本歌曲：从轻快的《纸飞机》《碎花》《小小奇迹》，到与 Emi Evans 联袂合唱的催泪核弹《远航星的告别》及 3.2 隐藏曲《停泊的舟》，精准刀穿无数玩家。',
    },
    {
      date: '2026.07 - 09',
      title: '五城连唱封神：《鸣潮》“致予新世界”全球巡演亚洲段',
      detail:
        '携巡演主题曲《Brand New Sky》一路唱响上海、东京、首尔、台北、新加坡五城。无修音 Live 的稳健度与穿透力直接拉满，“爵士科宝藏唱将”凭硬实力现场圈粉。',
    },
    {
      date: '2026.10',
      title: '巡演收官番外：洛杉矶站“跨海云登台”',
      detail:
        '全球巡演最终站落地洛杉矶孔雀剧院前夕，因美签突发状况遗憾未能亲赴现场；Tarokiki 仍以特别录制的影像与歌声跨越大洋亮相大屏，留下巡演史上一抹既遗憾又好笑的独家记忆。',
    },
  ],
  en: [
    {
      date: '2025.05',
      title: 'First Note in Rinascita: “Whispered Whims of the Wind” & “Eversinging Song”',
      detail:
        'Debuted on the official Wuthering Waves soundtrack with Rinascita’s wind theme “Whispered Whims of the Wind,” then teamed up with xTR33x the same month for the 1st Anniversary theme “Eversinging Song,” immediately capturing Rovers’ ears with her luminous timbre.',
    },
    {
      date: '2025.07 - 09',
      title: 'Singer & Lyricist: “Ode to the Nameless Martyr” and Rinascita Nights',
      detail:
        'Delivered soaring epic power in Lupa’s Version 2.4 finale “Ode to the Nameless Martyr,” followed by “Whispers of Stars” (co-written by Tarokiki) and the jazz-infused “When Blue Falls into Night” across “An Untitled Long Poem” and “She Who Defies All Measures.”',
    },
    {
      date: '2025',
      title: 'Cross-Title & Quadrilingual: Punishing: Gray Raven & “Unwavering Startorch”',
      detail:
        'Lent her vocals and songwriting to Punishing: Gray Raven’s “Night’s Bright” while single-handedly recording Chinese, English, Japanese, and Korean versions of “Unwavering Startorch” — effortless across languages and genres alike.',
    },
    {
      date: '2026.02',
      title: 'Enter Fleet Snowfluff: “Voyaging Star’s Farewell” Breaks Late-Night Headphones',
      detail:
        'Stepped in as the voice of Version 3.1 virtual idol Fleet Snowfluff, performing every multilingual track across all four languages: from breezy favorites “Paper Plane,” “Scattered Petals,” and “A Small Miracle” to the devastating duet “Voyaging Star’s Farewell” with Emi Evans and Ver. 3.2’s hidden track “The Moored Boat.”',
    },
    {
      date: '2026.07 - 09',
      title: 'Five-City Triumph: “To the New World” Global Tour (Asia Leg)',
      detail:
        'Carried tour theme “Brand New Sky” across Shanghai, Tokyo, Seoul, Taipei, and Singapore. Her unedited live poise and resonance won over every hall, cementing her reputation as a jazz-trained vocal powerhouse.',
    },
    {
      date: '2026.10',
      title: 'Tour Finale Encore: Joining Los Angeles Across the Pacific',
      detail:
        'When a sudden U.S. visa snag kept her from stepping onstage at Peacock Theater for the tour finale, Tarokiki still crossed the ocean via a specially recorded big-screen performance — an unforgettable, bittersweet footnote to the global tour.',
    },
  ],
};

const CONCERTS_BY_LOCALE: Record<Locale, ConcertRecord[]> = {
  zh: [
    {
      id: 'ww-new-world-shanghai',
      date: '2026.07.16 - 07.18',
      year: '2026',
      title: '《鸣潮》“致予新世界”全球巡回演唱会 上海站',
      tour: 'To the New World Global Tour',
      city: '中国 · 上海',
      venue: '上海浦发银行东方体育中心',
      status: 'past',
      statusLabel: '巡演首站',
      highlight:
        '作为《鸣潮》首度全球巡回演唱会的开幕首站连开三场，在浦发银行东方体育中心的湛蓝星海中拉开序幕，清澈声线与现场乐队交织出令人难忘的启程之夜。',
      cover: 'images/concerts/shanghai.webp',
      originalCover: 'images/concerts/originals/shanghai.png',
      videoLinks: [
        {
          label: 'B站上海站官方录像',
          platform: 'bilibili',
          url: 'https://www.bilibili.com/video/BV1XhKr69EDd/',
        },
        {
          label: 'YouTube 现场切片',
          platform: 'youtube',
          url: 'https://www.youtube.com/results?search_query=Tarokiki+Wuthering+Waves+Shanghai+Concert+2026',
        },
      ],
    },
    {
      id: 'ww-new-world-tokyo',
      date: '2026.08.22',
      year: '2026',
      title: '《鸣潮》“致予新世界”全球巡回演唱会 东京站',
      tour: 'To the New World Global Tour',
      city: '日本 · 东京',
      venue: '东京花园剧院 (Tokyo Garden Theater)',
      status: 'past',
      statusLabel: '海外首站',
      highlight:
        '海外巡演第一站落地东京花园剧院，与交响编制同台演绎多首高人气作品，通透空灵的现场声线让整座剧场安静如夜空，安可时灯光汇成温柔星海。',
      cover: 'images/concerts/tokyo.webp',
      originalCover: 'images/concerts/originals/tokyo.jpg',
      videoLinks: [
        {
          label: 'B站搜索东京站实录',
          platform: 'bilibili',
          url: 'https://search.bilibili.com/all?keyword=Tarokiki+%E9%B8%A3%E6%BD%AE+%E4%B8%9C%E4%BA%AC+%E6%BC%94%E5%94%B1%E4%BC%9A',
        },
        {
          label: 'YouTube 现场切片',
          platform: 'youtube',
          url: 'https://www.youtube.com/results?search_query=Tarokiki+Wuthering+Waves+Tokyo+Concert+2026',
        },
      ],
    },
    {
      id: 'ww-new-world-seoul',
      date: '2026.08.29',
      year: '2026',
      title: '《鸣潮》“致予新世界”全球巡回演唱会 首尔站',
      tour: 'To the New World Global Tour',
      city: '韩国 · 首尔',
      venue: '高丽大学化汀体育馆',
      status: 'past',
      statusLabel: '亚洲巡演',
      highlight:
        '巡演接棒登陆首尔高丽大学化汀体育馆，现场气氛炽热真挚，在乐队张力与细腻人声之间将角色故事与旅途记忆娓娓道来。',
      cover: 'images/concerts/seoul.webp',
      originalCover: 'images/concerts/originals/seoul.jpg',
      videoLinks: [
        {
          label: 'B站搜索首尔站实录',
          platform: 'bilibili',
          url: 'https://search.bilibili.com/all?keyword=Tarokiki+%E9%B8%A3%E6%BD%AE+%E9%A6%96%E5%B0%94+%E6%BC%94%E5%94%B1%E4%BC%9A',
        },
        {
          label: 'YouTube 现场切片',
          platform: 'youtube',
          url: 'https://www.youtube.com/results?search_query=Tarokiki+Wuthering+Waves+Seoul+Concert+2026',
        },
      ],
    },
    {
      id: 'ww-new-world-taipei',
      date: '2026.09.05',
      year: '2026',
      title: '《鸣潮》“致予新世界”全球巡回演唱会 台北站',
      tour: 'To the New World Global Tour',
      city: '中国台湾 · 桃园',
      venue: '桃园会展中心北馆',
      status: 'past',
      statusLabel: '往期高光',
      highlight:
        '在桃园会展中心北馆展现气声与弱混声的丝滑过渡，无修音 Live 稳健度引爆全场欢呼与合唱，定格温暖而震撼的舞台夜晚。',
      cover: 'images/concerts/taipei.webp',
      originalCover: 'images/concerts/originals/taipei.jpg',
      videoLinks: [
        {
          label: 'B站搜索台北站实录',
          platform: 'bilibili',
          url: 'https://search.bilibili.com/all?keyword=Tarokiki+%E9%B8%A3%E6%BD%AE+%E5%8F%B0%E5%8C%97+%E6%BC%94%E5%94%B1%E4%BC%9A',
        },
        {
          label: 'YouTube 现场切片',
          platform: 'youtube',
          url: 'https://www.youtube.com/results?search_query=Tarokiki+Wuthering+Waves+Taipei+Concert+2026',
        },
      ],
    },
    {
      id: 'ww-new-world-singapore',
      date: '2026.09.26',
      year: '2026',
      title: '《鸣潮》“致予新世界”全球巡回演唱会 新加坡站',
      tour: 'To the New World Global Tour',
      city: '新加坡',
      venue: '滨海艺术中心剧院 (Esplanade Theatre)',
      status: 'past',
      statusLabel: '东南亚专场',
      highlight:
        '走进新加坡滨海艺术中心剧院，在清澈通透的剧院声场中细腻诠释每一段旋律起伏，与东南亚漂泊者共赴夏末的音乐之约。',
      cover: 'images/concerts/singapore.webp',
      originalCover: 'images/concerts/originals/singapore.jpg',
      videoLinks: [
        {
          label: 'B站搜索新加坡站实录',
          platform: 'bilibili',
          url: 'https://search.bilibili.com/all?keyword=Tarokiki+%E9%B8%A3%E6%BD%AE+%E6%96%B0%E5%8A%A0%E5%9D%A1+%E6%BC%94%E5%94%B1%E4%BC%9A',
        },
        {
          label: 'YouTube 现场切片',
          platform: 'youtube',
          url: 'https://www.youtube.com/results?search_query=Tarokiki+Wuthering+Waves+Singapore+Concert+2026',
        },
      ],
    },
    {
      id: 'ww-new-world-los-angeles',
      date: '2026.10.17',
      year: '2026',
      title: '《鸣潮》“致予新世界”全球巡回演唱会 洛杉矶站',
      tour: 'To the New World Global Tour',
      city: '美国 · 洛杉矶',
      venue: '孔雀剧院 (Peacock Theater)',
      status: 'past',
      statusLabel: '巡演收官',
      highlight:
        '全球巡演最终站落地洛杉矶孔雀剧院。虽在演出前夕因美签突发状况遗憾未能亲临现场，Tarokiki 仍以特别录制的影像与歌声跨越山海亮相舞台，为整场巡演画下动人句点。',
      cover: 'images/concerts/los-angeles.webp',
      originalCover: 'images/concerts/originals/los-angeles.jpg',
      videoLinks: [
        {
          label: 'B站搜索洛杉矶站实录',
          platform: 'bilibili',
          url: 'https://search.bilibili.com/all?keyword=Tarokiki+%E9%B8%A3%E6%BD%AE+%E6%B4%9B%E6%9D%89%E7%9F%B6+%E6%BC%94%E5%94%B1%E4%BC%9A',
        },
        {
          label: 'YouTube 现场切片',
          platform: 'youtube',
          url: 'https://www.youtube.com/results?search_query=Tarokiki+Wuthering+Waves+Los+Angeles+Concert+2026',
        },
      ],
    },
  ],
  en: [
    {
      id: 'ww-new-world-shanghai',
      date: '2026.07.16 - 07.18',
      year: '2026',
      title: 'Wuthering Waves “To the New World” Global Concert — Shanghai',
      tour: 'To the New World Global Tour',
      city: 'Shanghai, China',
      venue: 'SPD Bank Oriental Sports Center',
      status: 'past',
      statusLabel: 'Tour Opening',
      highlight:
        'Opened Wuthering Waves’ first global concert tour with three consecutive shows beneath a sea of azure lightsticks, pairing crystalline live vocals with a full band for an unforgettable launch night.',
      cover: 'images/concerts/shanghai.webp',
      originalCover: 'images/concerts/originals/shanghai.png',
      videoLinks: [
        {
          label: 'Official Shanghai Recording (Bilibili)',
          platform: 'bilibili',
          url: 'https://www.bilibili.com/video/BV1XhKr69EDd/',
        },
        {
          label: 'YouTube Live Clips',
          platform: 'youtube',
          url: 'https://www.youtube.com/results?search_query=Tarokiki+Wuthering+Waves+Shanghai+Concert+2026',
        },
      ],
    },
    {
      id: 'ww-new-world-tokyo',
      date: '2026.08.22',
      year: '2026',
      title: 'Wuthering Waves “To the New World” Global Concert — Tokyo',
      tour: 'To the New World Global Tour',
      city: 'Tokyo, Japan',
      venue: 'Tokyo Garden Theater',
      status: 'past',
      statusLabel: 'First Overseas Stop',
      highlight:
        'The tour’s first overseas stop arrived at Tokyo Garden Theater. Joined by an orchestral ensemble, her ethereal vocals hushed the entire hall like a clear night sky before glowing lightsticks filled the encore.',
      cover: 'images/concerts/tokyo.webp',
      originalCover: 'images/concerts/originals/tokyo.jpg',
      videoLinks: [
        {
          label: 'Search Tokyo Live on Bilibili',
          platform: 'bilibili',
          url: 'https://search.bilibili.com/all?keyword=Tarokiki+%E9%B8%A3%E6%BD%AE+%E4%B8%9C%E4%BA%AC+%E6%BC%94%E5%94%B1%E4%BC%9A',
        },
        {
          label: 'YouTube Live Clips',
          platform: 'youtube',
          url: 'https://www.youtube.com/results?search_query=Tarokiki+Wuthering+Waves+Tokyo+Concert+2026',
        },
      ],
    },
    {
      id: 'ww-new-world-seoul',
      date: '2026.08.29',
      year: '2026',
      title: 'Wuthering Waves “To the New World” Global Concert — Seoul',
      tour: 'To the New World Global Tour',
      city: 'Seoul, South Korea',
      venue: 'Korea University Hwajeong Gymnasium',
      status: 'past',
      statusLabel: 'Asia Leg',
      highlight:
        'Carried the tour’s momentum to Seoul with heartfelt energy, weaving character stories and journey memories between dynamic live arrangements and nuanced vocal storytelling.',
      cover: 'images/concerts/seoul.webp',
      originalCover: 'images/concerts/originals/seoul.jpg',
      videoLinks: [
        {
          label: 'Search Seoul Live on Bilibili',
          platform: 'bilibili',
          url: 'https://search.bilibili.com/all?keyword=Tarokiki+%E9%B8%A3%E6%BD%AE+%E9%A6%96%E5%B0%94+%E6%BC%94%E5%94%B1%E4%BC%9A',
        },
        {
          label: 'YouTube Live Clips',
          platform: 'youtube',
          url: 'https://www.youtube.com/results?search_query=Tarokiki+Wuthering+Waves+Seoul+Concert+2026',
        },
      ],
    },
    {
      id: 'ww-new-world-taipei',
      date: '2026.09.05',
      year: '2026',
      title: 'Wuthering Waves “To the New World” Global Concert — Taipei',
      tour: 'To the New World Global Tour',
      city: 'Taoyuan, Taiwan (China)',
      venue: 'Messe Taoyuan North Hall',
      status: 'past',
      statusLabel: 'Tour Highlight',
      highlight:
        'Showcased effortless transitions between airy head voice and delicate mix at Messe Taoyuan, sparking roaring cheers and sing-alongs with unedited live stability.',
      cover: 'images/concerts/taipei.webp',
      originalCover: 'images/concerts/originals/taipei.jpg',
      videoLinks: [
        {
          label: 'Search Taipei Live on Bilibili',
          platform: 'bilibili',
          url: 'https://search.bilibili.com/all?keyword=Tarokiki+%E9%B8%A3%E6%BD%AE+%E5%8F%B0%E5%8C%97+%E6%BC%94%E5%94%B1%E4%BC%9A',
        },
        {
          label: 'YouTube Live Clips',
          platform: 'youtube',
          url: 'https://www.youtube.com/results?search_query=Tarokiki+Wuthering+Waves+Taipei+Concert+2026',
        },
      ],
    },
    {
      id: 'ww-new-world-singapore',
      date: '2026.09.26',
      year: '2026',
      title: 'Wuthering Waves “To the New World” Global Concert — Singapore',
      tour: 'To the New World Global Tour',
      city: 'Singapore',
      venue: 'Esplanade Theatre',
      status: 'past',
      statusLabel: 'SEA Special',
      highlight:
        'Stepped into the crisp acoustics of Singapore’s Esplanade Theatre, tracing every melodic rise and fall for Rovers across Southeast Asia in a luminous late-summer rendezvous.',
      cover: 'images/concerts/singapore.webp',
      originalCover: 'images/concerts/originals/singapore.jpg',
      videoLinks: [
        {
          label: 'Search Singapore Live on Bilibili',
          platform: 'bilibili',
          url: 'https://search.bilibili.com/all?keyword=Tarokiki+%E9%B8%A3%E6%BD%AE+%E6%96%B0%E5%8A%A0%E5%9D%A1+%E6%BC%94%E5%94%B1%E4%BC%9A',
        },
        {
          label: 'YouTube Live Clips',
          platform: 'youtube',
          url: 'https://www.youtube.com/results?search_query=Tarokiki+Wuthering+Waves+Singapore+Concert+2026',
        },
      ],
    },
    {
      id: 'ww-new-world-los-angeles',
      date: '2026.10.17',
      year: '2026',
      title: 'Wuthering Waves “To the New World” Global Concert — Los Angeles',
      tour: 'To the New World Global Tour',
      city: 'Los Angeles, USA',
      venue: 'Peacock Theater',
      status: 'past',
      statusLabel: 'Tour Finale',
      highlight:
        'The global tour concluded at Peacock Theater in Los Angeles. Though an unexpected U.S. visa issue prevented her from attending in person, Tarokiki bridged the ocean with a specially recorded performance on the main screen, closing the tour on a deeply moving note.',
      cover: 'images/concerts/los-angeles.webp',
      originalCover: 'images/concerts/originals/los-angeles.jpg',
      videoLinks: [
        {
          label: 'Search LA Live on Bilibili',
          platform: 'bilibili',
          url: 'https://search.bilibili.com/all?keyword=Tarokiki+%E9%B8%A3%E6%BD%AE+%E6%B4%9B%E6%9D%89%E7%9F%B6+%E6%BC%94%E5%94%B1%E4%BC%9A',
        },
        {
          label: 'YouTube Live Clips',
          platform: 'youtube',
          url: 'https://www.youtube.com/results?search_query=Tarokiki+Wuthering+Waves+Los+Angeles+Concert+2026',
        },
      ],
    },
  ],
};

const CONCERT_PHOTO_WALL_BY_LOCALE: Record<Locale, ConcertPhotoItem[]> = {
  zh: [
    {
      id: 'stage-blue-beams',
      title: '湛蓝光束 · 粉裙登场',
      image: 'images/concerts/tarokiki/stage-blue-beams.webp',
      originalImage: 'images/concerts/tarokiki/originals/stage-blue-beams.jpg',
      width: 1200,
      height: 800,
      row: 1,
    },
    {
      id: 'stage-singing-closeup',
      title: '追光特写 · 璀璨声线',
      image: 'images/concerts/tarokiki/stage-singing-closeup.webp',
      originalImage: 'images/concerts/tarokiki/originals/stage-singing-closeup.jpg',
      width: 800,
      height: 1200,
      row: 1,
    },
    {
      id: 'stage-pink-dress-full',
      title: '粉羽蓬裙 · 舞台全貌',
      image: 'images/concerts/tarokiki/stage-pink-dress-full.webp',
      originalImage: 'images/concerts/tarokiki/originals/stage-pink-dress-full.jpg',
      width: 800,
      height: 1200,
      row: 2,
    },
    {
      id: 'stage-singing-smile',
      title: '闭眼高歌 · 沉浸瞬间',
      image: 'images/concerts/tarokiki/stage-singing-smile.webp',
      originalImage: 'images/concerts/tarokiki/originals/stage-singing-smile.png',
      width: 1200,
      height: 802,
      row: 2,
    },
    {
      id: 'stage-radiant-gaze',
      title: '望向星海 · 温柔笑颜',
      image: 'images/concerts/tarokiki/stage-radiant-gaze.webp',
      originalImage: 'images/concerts/tarokiki/originals/stage-radiant-gaze.jpg',
      width: 800,
      height: 1200,
      row: 2,
    },
    {
      id: 'stage-wide-backdrop',
      title: '巨幕流光 · 舞台全景',
      image: 'images/concerts/tarokiki/stage-wide-backdrop.webp',
      originalImage: 'images/concerts/tarokiki/originals/stage-wide-backdrop.jpg',
      width: 1200,
      height: 804,
      row: 3,
    },
    {
      id: 'backstage-floral-gown',
      title: '侧台花纱 · 幕后留影',
      image: 'images/concerts/tarokiki/backstage-floral-gown.webp',
      originalImage: 'images/concerts/tarokiki/originals/backstage-floral-gown.jpg',
      width: 800,
      height: 1200,
      row: 3,
    },
    {
      id: 'backstage-flower-bouquet',
      title: '粉白花束 · 签名贺卡',
      image: 'images/concerts/tarokiki/backstage-flower-bouquet.webp',
      originalImage: 'images/concerts/tarokiki/originals/backstage-flower-bouquet.jpg',
      width: 900,
      height: 1200,
      row: 3,
    },
  ],
  en: [
    {
      id: 'stage-blue-beams',
      title: 'Azure Beams · Pink Gown Entrance',
      image: 'images/concerts/tarokiki/stage-blue-beams.webp',
      originalImage: 'images/concerts/tarokiki/originals/stage-blue-beams.jpg',
      width: 1200,
      height: 800,
      row: 1,
    },
    {
      id: 'stage-singing-closeup',
      title: 'Spotlight Close-up · Radiant Vocals',
      image: 'images/concerts/tarokiki/stage-singing-closeup.webp',
      originalImage: 'images/concerts/tarokiki/originals/stage-singing-closeup.jpg',
      width: 800,
      height: 1200,
      row: 1,
    },
    {
      id: 'stage-pink-dress-full',
      title: 'Pink Feathered Gown · Full Stage',
      image: 'images/concerts/tarokiki/stage-pink-dress-full.webp',
      originalImage: 'images/concerts/tarokiki/originals/stage-pink-dress-full.jpg',
      width: 800,
      height: 1200,
      row: 2,
    },
    {
      id: 'stage-singing-smile',
      title: 'Lost in Song · Eyes Closed',
      image: 'images/concerts/tarokiki/stage-singing-smile.webp',
      originalImage: 'images/concerts/tarokiki/originals/stage-singing-smile.png',
      width: 1200,
      height: 802,
      row: 2,
    },
    {
      id: 'stage-radiant-gaze',
      title: 'Gazing at the Starlight · Warm Smile',
      image: 'images/concerts/tarokiki/stage-radiant-gaze.webp',
      originalImage: 'images/concerts/tarokiki/originals/stage-radiant-gaze.jpg',
      width: 800,
      height: 1200,
      row: 2,
    },
    {
      id: 'stage-wide-backdrop',
      title: 'Luminous Backdrop · Panoramic Stage',
      image: 'images/concerts/tarokiki/stage-wide-backdrop.webp',
      originalImage: 'images/concerts/tarokiki/originals/stage-wide-backdrop.jpg',
      width: 1200,
      height: 804,
      row: 3,
    },
    {
      id: 'backstage-floral-gown',
      title: 'Floral Tulle · Backstage Portrait',
      image: 'images/concerts/tarokiki/backstage-floral-gown.webp',
      originalImage: 'images/concerts/tarokiki/originals/backstage-floral-gown.jpg',
      width: 800,
      height: 1200,
      row: 3,
    },
    {
      id: 'backstage-flower-bouquet',
      title: 'Blush Bouquet · Signed Card',
      image: 'images/concerts/tarokiki/backstage-flower-bouquet.webp',
      originalImage: 'images/concerts/tarokiki/originals/backstage-flower-bouquet.jpg',
      width: 900,
      height: 1200,
      row: 3,
    },
  ],
};

const OFFICIAL_PLATFORMS_BY_LOCALE: Record<Locale, OfficialPlatformItem[]> = {
  zh: [
    {
      name: 'Bilibili 哔哩哔哩',
      region: '国内直连',
      desc: '创作者主页 @Tarokiki_music，含无修音清唱、翻唱日常与音乐会幕后直拍',
      url: ARTIST_LINKS.bilibili,
    },
    {
      name: 'QQ 音乐',
      region: '国内直连',
      desc: '歌手认证主页、原声专辑与听众乐评集散地',
      url: ARTIST_LINKS.qqmusic,
    },
    {
      name: '网易云音乐',
      region: '国内直连',
      desc: '歌手认证主页、原声专辑与听众乐评集散地',
      url: ARTIST_LINKS.netease,
    },
    {
      name: 'YouTube',
      region: '海外平台',
      desc: '频道主页 @tarokiki_music，多语种翻唱、原声作品与巡演现场足迹',
      url: ARTIST_LINKS.youtube,
    },
    {
      name: 'Spotify',
      region: '海外平台',
      desc: '全球流媒体原声带合辑与艺人歌单搜索入口',
      url: ARTIST_LINKS.spotify,
    },
    {
      name: 'Apple Music',
      region: '海外平台',
      desc: '无损与高解析度流媒体曲库检索入口',
      url: ARTIST_LINKS.appleMusic,
    },
  ],
  en: [
    {
      name: 'Bilibili',
      region: 'Mainland China',
      desc: 'Creator channel @Tarokiki_music — unedited a cappella sessions, covers, and concert backstage clips.',
      url: ARTIST_LINKS.bilibili,
    },
    {
      name: 'QQ Music',
      region: 'Mainland China',
      desc: 'Verified artist page featuring official soundtrack albums and listener reviews.',
      url: ARTIST_LINKS.qqmusic,
    },
    {
      name: 'NetEase Cloud Music',
      region: 'Mainland China',
      desc: 'Verified artist page with OST collections, singles, and community comments.',
      url: ARTIST_LINKS.netease,
    },
    {
      name: 'YouTube',
      region: 'Global',
      desc: 'Official channel @tarokiki_music — multilingual covers, soundtrack features, and live highlights.',
      url: ARTIST_LINKS.youtube,
    },
    {
      name: 'Spotify',
      region: 'Global',
      desc: 'Global streaming search for official soundtracks and artist playlists.',
      url: ARTIST_LINKS.spotify,
    },
    {
      name: 'Apple Music',
      region: 'Global',
      desc: 'Lossless and high-resolution streaming catalog search.',
      url: ARTIST_LINKS.appleMusic,
    },
  ],
};

export const getProfileFacts = (locale: Locale): ProfileFact[] => PROFILE_FACTS_BY_LOCALE[locale];
export const getMilestones = (locale: Locale): MilestoneItem[] => MILESTONES_BY_LOCALE[locale];
export const getConcerts = (locale: Locale): ConcertRecord[] => CONCERTS_BY_LOCALE[locale];
export const getConcertPhotoWall = (locale: Locale): ConcertPhotoItem[] =>
  CONCERT_PHOTO_WALL_BY_LOCALE[locale];
export const getOfficialPlatforms = (locale: Locale): OfficialPlatformItem[] =>
  OFFICIAL_PLATFORMS_BY_LOCALE[locale];
