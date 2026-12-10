import type {
  ConcertPhotoItem,
  ConcertRecord,
  GalleryItem,
  MilestoneItem,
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

export const PROFILE_FACTS: ProfileFact[] = [
  { label: '常驻地', value: '日本东京（中国籍音乐人）' },
  { label: '学院履历', value: '沈阳音乐学院 → 洗足学园音乐大学爵士科研究生' },
  { label: '圈内头衔', value: '“库洛御用歌手” · 飞行雪绒幕后声带' },
  { label: '曲风与语言', value: '流行 · 爵士 · 游戏 OST / 中英日韩四语全包办' },
  { label: '现场口碑', value: '“行走的 CD 机”，无修音清唱照样稳如录音棚' },
];

export const MILESTONES: MilestoneItem[] = [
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
];

export const CONCERTS: ConcertRecord[] = [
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
    highlight: '作为《鸣潮》首度全球巡回演唱会的开幕首站连开三场，在浦发银行东方体育中心的湛蓝星海中拉开序幕，清澈声线与现场乐队交织出令人难忘的启程之夜。',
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
    highlight: '海外巡演第一站落地东京花园剧院，与交响编制同台演绎多首高人气作品，通透空灵的现场声线让整座剧场安静如夜空，安可时灯光汇成温柔星海。',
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
    highlight: '巡演接棒登陆首尔高丽大学化汀体育馆，现场气氛炽热真挚，在乐队张力与细腻人声之间将角色故事与旅途记忆娓娓道来。',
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
    highlight: '在桃园会展中心北馆展现气声与弱混声的丝滑过渡，无修音 Live 稳健度引爆全场欢呼与合唱，定格温暖而震撼的舞台夜晚。',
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
    highlight: '走进新加坡滨海艺术中心剧院，在清澈通透的剧院声场中细腻诠释每一段旋律起伏，与东南亚漂泊者共赴夏末的音乐之约。',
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
    highlight: '全球巡演最终站落地洛杉矶孔雀剧院。虽在演出前夕因美签突发状况遗憾未能亲临现场，Tarokiki 仍以特别录制的影像与歌声跨越山海亮相舞台，为整场巡演画下动人句点。',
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
];

export const CONCERT_PHOTO_WALL: ConcertPhotoItem[] = [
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
];

export const GALLERY_ITEMS: GalleryItem[] = [
  { id: 'frame-01', image: 'images/gallery/frame-01.webp' },
  { id: 'frame-02', image: 'images/gallery/frame-02.webp' },
  { id: 'frame-03', image: 'images/gallery/frame-03.webp' },
  { id: 'frame-04', image: 'images/gallery/frame-04.webp' },
  { id: 'frame-05', image: 'images/gallery/frame-05.webp' },
  { id: 'frame-06', image: 'images/gallery/frame-06.webp' },
];

export const OFFICIAL_PLATFORMS = [
  {
    name: 'Bilibili 哔哩哔哩',
    region: '国内直连',
    desc: '官方账号 @Tarokiki_music，含无修音清唱、翻唱日常与音乐会幕后直拍',
    url: ARTIST_LINKS.bilibili,
  },
  {
    name: 'QQ 音乐',
    region: '国内直连',
    desc: '歌手官方艺人页，完整收录《鸣潮》《战双帕弥什》正版单曲与原声带',
    url: ARTIST_LINKS.qqmusic,
  },
  {
    name: '网易云音乐',
    region: '国内直连',
    desc: '官方认证歌手主页、先约电台专辑与深夜乐评集散地',
    url: ARTIST_LINKS.netease,
  },
  {
    name: 'YouTube',
    region: '海外平台',
    desc: '官方频道 @tarokiki_music，多语种翻唱、原声作品与巡演现场足迹',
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
];
