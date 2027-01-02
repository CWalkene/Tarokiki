import type { Locale } from './locale';

// 保持内联以避免首屏词典反向引入排行榜工具链及 playerNameGuard，防止增大主包体积
const MAX_EXACT_RANK = 999;

function formatLeaderboardRank(rank: number | null | undefined): string {
  if (typeof rank !== 'number' || !Number.isFinite(rank) || rank <= 0) return '—';
  const normalized = Math.floor(rank);
  return normalized > MAX_EXACT_RANK ? `${MAX_EXACT_RANK}+` : String(normalized);
}

export interface TranslationDictionary {
  common: {
    skipToContent: string;
    homeAriaLabel: string;
    primaryNavAriaLabel: string;
    langSwitchAriaLabel: string;
    switchToZh: string;
    switchToEn: string;
    backToTools: string;
    loading: string;
    leaderboardReadOnlyNotice: string;
  };
  nav: {
    home: string;
    music: string;
    live: string;
    tools: string;
    games: string;
    about: string;
  };
  motto: {
    openQuote: string;
    closeQuote: string;
    part1Prefix: string;
    part1Highlight: string;
    part1Suffix: string;
    separator: string;
    part2Prefix: string;
    part2Highlight: string;
    part2Suffix: string;
    fullLine: string;
  };
  gate: {
    enterCta: string;
  };
  footer: {
    listenElsewhere: string;
    bilibiliProfile: string;
    qqmusicArtist: string;
    neteaseArtist: string;
    copyrightNotice: string;
  };
  home: {
    liveCta: string;
    aboutCta: string;
    featuredTrackLabel: string;
    pauseTrackAria: (title: string) => string;
    playTrackAria: (title: string) => string;
    bgmPlaying: string;
    setAsBgm: string;
    viewAllTracks: (count: number) => string;
    closingQuote: string;
  };
  music: {
    eyebrow: string;
    title: string;
    filterGroupAria: string;
    filters: {
      all: string;
      fleetSnowfluff: string;
      wutheringWaves: string;
    };
    loading: string;
    emptyTitle: (label: string) => string;
    emptyDesc: string;
    browseAll: (count: number) => string;
    nowPlaying: string;
    playInSite: (duration: string) => string;
    pauseTrackAria: (title: string) => string;
    playBgmAria: (title: string) => string;
    vocalsFallbackRole: string;
    creditColon: string;
  };
  platforms: {
    bilibili: string;
    qqmusic: string;
    netease: string;
    youtube: string;
    spotify: string;
    appleMusic: string;
  };
  live: {
    heroEyebrow: string;
    heroAriaLabel: string;
    heroSubtitle: string;
    relivingTheme: string;
    startRelivingTheme: string;
    browseTourStops: string;
    stageGalleryCta: string;
    tourChronicleEyebrow: string;
    viewStopPhotoAria: (city: string) => string;
    stopPrefix: string;
    stageMomentsEyebrow: string;
    stageMomentsDesc: string;
    viewOriginalPhotoAria: (title: string) => string;
    photoAlt: (title: string) => string;
    nextEncoreEyebrow: string;
    nextEncoreHeadline: string;
    lightboxOriginalAria: (alt: string) => string;
    closeLightboxAria: string;
    prevSlideAria: string;
    nextSlideAria: string;
    downloadOriginal: string;
    openInNewTab: string;
  };
  tools: {
    eyebrow: string;
    title: string;
    listAriaLabel: string;
    featuredBadge: string;
    enterCta: string;
    cards: {
      newYear: {
        title: string;
        subtitle: string;
      };
      ambientNoise: {
        title: string;
        subtitle: string;
      };
      feibaPomodoro: {
        title: string;
        subtitle: string;
      };
      radixLab: {
        title: string;
        subtitle: string;
      };
      receiptPrinter: {
        title: string;
        subtitle: string;
      };
      mergeTarokiki: {
        title: string;
        subtitle: string;
      };
      phoebeSweeper: {
        title: string;
        subtitle: string;
      };
      phoebePinball: {
        title: string;
        subtitle: string;
      };
      answersBook: {
        title: string;
        subtitle: string;
      };
    };
  };
  answersBook: {
    backToTools: string;
    eyebrow: string;
    title: string;
    subtitle: string;
    stageAria: string;
    coverAria: string;
    coverTitle: string;
    holdHint: string;
    focusingHint: string;
    rightPageLabel: string;
    pageTurnAria: string;
    keyboardHint: string;
    openHint: string;
    muteAria: string;
    unmuteAria: string;
    tones: {
      affirm: string;
      pause: string;
      action: string;
      special: string;
    };
  };
  phoebeSweeper: {
    eyebrow: string;
    title: string;
    subtitle: string;
    difficultyAriaLabel: string;
    difficulties: {
      easy: string;
      medium: string;
      hard: string;
    };
    bestLabel: string;
    secondsShort: (seconds: number) => string;
    boardAriaLabel: string;
    minesLeftAria: (count: number) => string;
    timerAria: (seconds: number) => string;
    resetAvatarAria: string;
    restart: string;
    mute: string;
    unmute: string;
    shoutBubble: string;
    statusIdle: string;
    statusPlaying: string;
    statusWon: string;
    statusWonRecord: string;
    statusLost: string;
    modeAriaLabel: string;
    modeDig: string;
    modeFlag: string;
    cellHiddenAria: (row: number, col: number) => string;
    cellFlaggedAria: (row: number, col: number) => string;
    cellWrongFlagAria: (row: number, col: number) => string;
    cellPhoebeAria: (row: number, col: number) => string;
    cellRevealedAria: (row: number, col: number, adjacent: number) => string;
    leaderboard: {
      button: string;
      title: string;
      topLabel: (rows: number, cols: number) => string;
      refresh: string;
      close: string;
      loading: string;
      empty: string;
      topEmpty: string;
      topUnavailable: string;
      unavailableTitle: string;
      unavailableDesc: string;
      ruleNote: string;
      promptTitle: string;
      promptSubmit: string;
      submitting: string;
      submittedUpdated: (rank: number | null) => string;
      submittedKept: (bestSeconds: number) => string;
      submitUnavailable: string;
    };
  };
  phoebePinball: {
    eyebrow: string;
    title: string;
    subtitle: string;
    scoreLabel: string;
    bestLabel: string;
    topLabel: string;
    ballsLabel: string;
    restart: string;
    playAgain: string;
    mute: string;
    unmute: string;
    multiballBadge: string;
    comboBadge: (combo: number) => string;
    pullHint: string;
    gameOverEyebrow: string;
    gameOverTitle: string;
    newRecord: string;
    statsSummary: (maxCombo: number, clearedSets: number) => string;
    tipText: string;
    controls: {
      leftFlipper: string;
      rightFlipper: string;
      launch: string;
      nudge: string;
    };
    banners: {
      ballSave: string;
      multiball: string;
      multiplierUp: (mult: number) => string;
      targetsCleared: string;
      tilt: string;
    };
    leaderboard: {
      button: string;
      title: string;
      empty: string;
      ruleNote: string;
      promptTitle: string;
      promptSubmit: string;
      submitting: string;
      submittedUpdated: (rank: number | null) => string;
      submittedKept: (bestScore: number) => string;
      submitUnavailable: string;
    };
  };
  mergeTarokiki: {
    eyebrow: string;
    title: string;
    scoreLabel: string;
    bestLabel: string;
    topLabel: string;
    nextLabel: string;
    restart: string;
    mute: string;
    unmute: string;
    gameOverTitle: string;
    newRecord: string;
    finalScore: string;
    maxMergeCount: (count: number) => string;
    playAgain: string;
    canvasAriaLabel: string;
    tierAlt: (tier: number) => string;
    leaderboard: {
      button: string;
      title: string;
      refresh: string;
      close: string;
      loading: string;
      empty: string;
      topEmpty: string;
      topUnavailable: string;
      unavailableTitle: string;
      unavailableDesc: string;
      ruleNote: string;
      currentPlayer: (name: string) => string;
      noPlayerYet: string;
      editName: string;
      setName: string;
      saveName: string;
      namePlaceholder: string;
      youBadge: string;
      promptTitle: string;
      promptSubmit: string;
      submitting: string;
      submittedUpdated: (rank: number | null) => string;
      submittedKept: (bestScore: number) => string;
      submitUnavailable: string;
      nameInvalid: string;
      nameTooLong: string;
      nameBanned: string;
      nameSpamLink: string;
    };
  };
  receiptPrinter: {
    backToTools: string;
    eyebrow: string;
    title: string;
    subtitle: string;
    lcdSkips: (count: number) => string;
    lcdReady: string;
    lcdPrinting: string;
    lcdHanging: string;
    lcdTearing: string;
    modes: {
      bill: string;
      lyric: string;
      pass: string;
      summons: string;
    };
    modeLabel: string;
    nameLabel: string;
    namePlaceholder: string;
    printBtn: string;
    printingBtn: string;
    tearCta: string;
    tearContinueCta: string;
    deskTitle: string;
    deskCount: (count: number) => string;
    clearDesk: string;
    deskEmpty: string;
    savePng: string;
    discardOne: string;
    relaxBtn: string;
    relaxCombo: (count: number) => string;
  };
  radix: {
    eyebrow: string;
    title: string;
    subtitle: string;
    sectionAriaLabel: string;
    inputLabel: string;
    sourceBaseLabel: string;
    customBaseLabel: string;
    customBaseShort: (base: number) => string;
    clear: string;
    negate: string;
    copied: string;
    copy: string;
    activeSource: string;
    bitCount: (bits: number) => string;
    digitCount: (digits: number) => string;
    truncatedHint: string;
    autoDetectedPrefix: (base: number) => string;
    bases: {
      bin: { name: string; tag: string };
      oct: { name: string; tag: string };
      dec: { name: string; tag: string };
      hex: { name: string; tag: string };
      custom: { name: string; tag: string };
    };
    colorSwatchHint: string;
    signed: {
      sectionTitle: string;
      sectionEyebrow: string;
      bitWidthLabel: string;
      bitWidthOption: (bits: number) => string;
      inputHint: (bits: number, name: string) => string;
      signBitBadge: (bit: '0' | '1') => string;
      integerOnly: string;
      overflowRange: (bits: number) => string;
      overflowLabel: string;
      switchToBits: (bits: number) => string;
      maxRangeExceeded: string;
      codes: {
        signMagnitude: { name: string; tag: string; short: string; prefix: string };
        onesComplement: { name: string; tag: string; short: string; prefix: string };
        twosComplement: { name: string; tag: string; short: string; prefix: string };
      };
    };
  };
  pomodoro: {
    eyebrow: string;
    title: string;
    sectionAriaLabel: string;
    shoutBubble: string;
    pokeBubble: string;
    statusIdle: string;
    statusDragging: (minutes: number) => string;
    statusRunning: string;
    statusPaused: string;
    statusRinging: string;
    dialAriaLabel: string;
    dialValueText: (minutes: number) => string;
    phoebeAriaRinging: string;
    imgAlt: string;
    presetsAriaLabel: string;
    presetMinutes: (minutes: number) => string;
    start: string;
    pause: string;
    resume: string;
    reset: string;
    acknowledge: string;
    tabTitleRunning: (time: string) => string;
    tabTitleRinging: string;
  };
  ambient: {
    eyebrow: string;
    title: string;
    subtitle: string;
    sectionAriaLabel: string;
    timerOff: string;
    timerMinutes: (minutes: number) => string;
    loading: string;
    playing: string;
    clickToPlay: string;
    scenes: {
      campfire: { title: string; subtitle: string; description: string };
      forest: { title: string; subtitle: string; description: string };
      ocean: { title: string; subtitle: string; description: string };
      vinyl: { title: string; subtitle: string; description: string };
    };
  };
  countdown: {
    sectionAriaLabel: string;
    welcomeEyebrow: string;
    countingEyebrow: string;
    scheduledEyebrow: string;
    waitingEyebrow: string;
    elapsedTitle: string;
    remainingTitle: string;
    scheduledTitle: string;
    waitingTitle: string;
    waitingTitleSegments: readonly string[];
    readyTitle: string;
    readyTitleSegments: readonly string[];
    unitHours: string;
    unitMinutes: string;
    unitSeconds: string;
    clockUnavailable: string;
    clockSyncing: string;
    skyTapHint: string;
    backToClock: string;
    replayShow: string;
    presenceManyPrefix: string;
    presenceManySuffix: string;
    presenceAfterManyPrefix: string;
    presenceAfterManySuffix: string;
    debug: {
      resumeAuto: string;
      pauseAuto: string;
      soundLabel: (enabled: boolean) => string;
      replayPreview: string;
      restoreRealCountdown: string;
      previewFinale: string;
      finaleSoundLabel: (enabled: boolean) => string;
      syncNow: string;
      restoreRealTime: string;
      launchPaperPlane: string;
      previewTicket: string;
    };
    ticket: {
      openCta: string;
      modalTitle: string;
      closeAria: string;
      guestLabel: string;
      guestPlaceholder: string;
      defaultGuest: string;
      downloadBtn: string;
      downloadedHint: string;
      storeTitle: string;
      storeSubtitle: string;
      sessionLabel: string;
      sessionLive: string;
      sessionReplay: string;
      tracksLabel: string;
      tracksValue: string;
      togetherTitle: string;
      togetherMany: (count: number) => string;
      togetherSolo: string;
      statusLabel: string;
      statusLive: string;
      statusReplay: string;
      noteNewYear: string;
      noteAnytime: string;
      noteKeep: string;
      totalLabel: string;
      totalValue: string;
      stampText: string;
      footerText: string;
    };
  };
  about: {
    eyebrow: string;
    title: string;
    tagline: string;
    storyEyebrow: string;
    storyTitle: string;
    storyParagraphs: [string, string, string, string];
    factsEyebrow: string;
    factsTitle: string;
    timelineEyebrow: string;
    timelineTitle: string;
    channelsEyebrow: string;
    channelsTitle: string;
    channelsDesc: string;
    visitProfile: string;
  };
  radio: {
    loadingBgm: string;
    loadingPlaylist: string;
    progressAria: string;
    volumeAria: string;
    modes: {
      list: string;
      shuffle: string;
      'repeat-one': string;
    };
    orbExpandAria: string;
    orbPauseAria: string;
    orbPlayAria: string;
    playlistRegionAria: string;
    statusPlaying: string;
    statusBuffering: string;
    statusPaused: string;
    closePlaylistAria: string;
    playModeTitle: (label: string) => string;
    playModeAria: (label: string) => string;
    prevTrack: string;
    nextTrack: string;
    unmuteAria: string;
    muteAria: string;
    trackListHeader: (count: number) => string;
    clickToPlay: string;
    copyrightNotice: string;
    openPlaylistTitle: string;
    closePlaylistTitle: string;
    openPlaylistAria: string;
    notices: {
      networkResumed: string;
      playlistLoadFailed: string;
      autoplayBlocked: string;
      playbackFailed: string;
      allTracksFailed: string;
      circuitBroken: string;
      trackFailedSkipping: (title: string) => string;
      playModeChanged: (label: string) => string;
    };
  };
  phoebe: {
    layerAria: string;
    peekingAria: string;
    activeAria: string;
    imgAlt: string;
    menuAria: string;
    dismissLabel: string;
  };
  errorBoundary: {
    title: string;
    description: string;
    reloadCta: string;
  };
  announcement: {
    learnMore: string;
    openLink: string;
    dismissAria: string;
  };
  lockdown: {
    eyebrow: string;
    title: string;
    description: string;
    adminNotice: string;
    adminConsoleLink: string;
  };
  toolMaintenance: {
    eyebrow: string;
    title: string;
    description: string;
  };
}

export const TRANSLATIONS: Record<Locale, TranslationDictionary> = {
  zh: {
    common: {
      skipToContent: '跳转到主要内容',
      homeAriaLabel: 'Tarokiki — 首页',
      primaryNavAriaLabel: '主导航',
      langSwitchAriaLabel: '切换站点语言',
      switchToZh: '切换为中文',
      switchToEn: 'Switch to English',
      backToTools: '返回工具集',
      loading: '正在加载…',
      leaderboardReadOnlyNotice: '排行榜暂休中，当前暂不支持提交成绩。',
    },
    nav: {
      home: '首页',
      music: '音乐',
      live: '演出',
      tools: '工具',
      games: '游乐园',
      about: '关于',
    },
    motto: {
      openQuote: '「',
      closeQuote: '」',
      part1Prefix: '德才兼顾',
      part1Highlight: '芋头琦',
      part1Suffix: '',
      separator: '，',
      part2Prefix: '你看又唱',
      part2Highlight: '暖人心',
      part2Suffix: '',
      fullLine: '德才兼顾芋头琦，你看又唱暖人心',
    },
    gate: {
      enterCta: '点击进入',
    },
    footer: {
      listenElsewhere: '外部收听导航',
      bilibiliProfile: 'Bilibili 个人空间',
      qqmusicArtist: 'QQ 音乐艺人页',
      neteaseArtist: '网易云音乐艺人页',
      copyrightNotice: '音乐与影像等物料版权归原版权方所有',
    },
    home: {
      liveCta: '演出',
      aboutCta: '关于 Tarokiki',
      featuredTrackLabel: 'Featured Track',
      pauseTrackAria: (title) => `暂停 ${title}`,
      playTrackAria: (title) => `播放 ${title}`,
      bgmPlaying: 'BGM 播放中',
      setAsBgm: '设为背景 BGM',
      viewAllTracks: (count) => `查看全部 ${count} 首作品`,
      closingQuote:
        '“I wish that I were a star\nglowing brightly in space\nSo I could light the dark\nand guide all the steps you take”',
    },
    music: {
      eyebrow: 'Discography · 作品',
      title: '声乐档案',
      filterGroupAria: '声乐档案分类',
      filters: {
        all: '全部作品',
        fleetSnowfluff: '飞行雪绒',
        wutheringWaves: '《鸣潮》',
      },
      loading: '正在载入声乐档案…',
      emptyTitle: (label) => `${label} · 待收录`,
      emptyDesc: '该分类下的站内曲目仍在整理收录中，后续补充音频后将第一时间在此呈现。',
      browseAll: (count) => `浏览全部 ${count} 首作品`,
      nowPlaying: '正在播放',
      playInSite: (duration) => `站内播放 · ${duration}`,
      pauseTrackAria: (title) => `暂停 ${title}`,
      playBgmAria: (title) => `作为背景音乐播放 ${title}`,
      vocalsFallbackRole: '演唱',
      creditColon: '：',
    },
    platforms: {
      bilibili: 'Bilibili',
      qqmusic: 'QQ 音乐',
      netease: '网易云音乐',
      youtube: 'YouTube',
      spotify: 'Spotify',
      appleMusic: 'Apple Music',
    },
    live: {
      heroEyebrow: 'Wuthering Waves Concert',
      heroAriaLabel: '鸣潮演唱会',
      heroSubtitle: 'To the New World · Global Tour',
      relivingTheme: '正在重温 · Brand New Sky',
      startRelivingTheme: '开始重温 · Brand New Sky',
      browseTourStops: '浏览巡演足迹',
      stageGalleryCta: '演出照片墙',
      tourChronicleEyebrow: 'Tour Chronicle · 巡演足迹',
      viewStopPhotoAria: (city) => `查看${city}站原图`,
      stopPrefix: 'STOP',
      stageMomentsEyebrow: 'Stage Moments · 演出照片墙',
      stageMomentsDesc: '定格追光下的粉羽舞台与侧台花束，点击任意照片可查看并下载高清原图。',
      viewOriginalPhotoAria: (title) => `查看原图：${title}`,
      photoAlt: (title) => `Tarokiki 演唱会现场 — ${title}`,
      nextEncoreEyebrow: 'Next Encore · 近期排期',
      nextEncoreHeadline: '鸣潮往复 文明不屈',
      lightboxOriginalAria: (alt) => `${alt} 原图`,
      closeLightboxAria: '关闭原图',
      prevSlideAria: '上一张',
      nextSlideAria: '下一张',
      downloadOriginal: '下载原图',
      openInNewTab: '新窗口查看',
    },
    tools: {
      eyebrow: 'Tools · 工具',
      title: '工具集',
      listAriaLabel: '工具列表',
      featuredBadge: 'Featured',
      enterCta: '进入',
      cards: {
        newYear: {
          title: '2027 · 新年礼物',
          subtitle: 'New Year',
        },
        ambientNoise: {
          title: '氛围白噪音',
          subtitle: 'Ambient Soundscape',
        },
        feibaPomodoro: {
          title: '菲八番茄钟',
          subtitle: 'Feiba Pomodoro',
        },
        radixLab: {
          title: '进制转换',
          subtitle: 'Radix Converter',
        },
        receiptPrinter: {
          title: '热敏小票机',
          subtitle: 'Thermal Receipt',
        },
        mergeTarokiki: {
          title: '合成芋圆子',
          subtitle: 'Merge Tarokiki',
        },
        phoebeSweeper: {
          title: '菲比扫雷',
          subtitle: 'Phoebe Sweeper',
        },
        phoebePinball: {
          title: 'ki维弹球',
          subtitle: 'Ki-D Pinball',
        },
        answersBook: {
          title: '答案之书',
          subtitle: 'Book of Answers',
        },
      },
    },
    answersBook: {
      backToTools: '返回工具集',
      eyebrow: 'Tarokiki Press · 答案之书',
      title: '答案之书',
      subtitle: '在心里默念，按住或划开书封，让停下的那一页给你回音。',
      stageAria: '答案之书交互区',
      coverAria: '按住或向左划动翻开答案之书',
      coverTitle: '答案之书',
      holdHint: '按住或左划 · 翻开',
      focusingHint: '继续按住或左划…',
      rightPageLabel: 'Answer · 答案',
      pageTurnAria: '按住或向左划动继续翻页',
      keyboardHint: '按住或左划翻开 · 也可按空格键',
      openHint: '按住或左划继续翻页 · 空格翻页 · Esc 合上',
      muteAria: '静音翻书音效',
      unmuteAria: '开启翻书音效',
      tones: {
        affirm: '笃定',
        pause: '留白',
        action: '行动',
        special: '藏书彩蛋',
      },
    },
    phoebeSweeper: {
      eyebrow: 'Phoebe Sweeper',
      title: '菲比扫雷',
      subtitle: '小心藏在格子里的菲比啾比，右键或长按可标旗。',
      difficultyAriaLabel: '选择扫雷难度',
      difficulties: {
        easy: '9×9',
        medium: '12×12',
        hard: '16×16',
      },
      bestLabel: '最佳',
      secondsShort: (seconds) => `${seconds}s`,
      boardAriaLabel: '菲比扫雷棋盘',
      minesLeftAria: (count) => `剩余 ${count} 只菲比未标记`,
      timerAria: (seconds) => `已用时 ${seconds} 秒`,
      resetAvatarAria: '点击重新开始一局',
      restart: '重开',
      mute: '静音',
      unmute: '开启声音',
      shoutBubble: '哇菲比啾比！',
      statusIdle: '点开任意格子开始，首格保证安全',
      statusPlaying: '点数字格可快速展开周围未标旗区域',
      statusWon: '全部避开啦！安全通关',
      statusWonRecord: '全部避开啦！刷新最佳纪录',
      statusLost: '踩到菲比啦！点气泡或她可再听一遍',
      modeAriaLabel: '点击操作模式',
      modeDig: '翻开',
      modeFlag: '标旗',
      cellHiddenAria: (row, col) => `第 ${row} 行第 ${col} 列，未翻开`,
      cellFlaggedAria: (row, col) => `第 ${row} 行第 ${col} 列，已标旗`,
      cellWrongFlagAria: (row, col) => `第 ${row} 行第 ${col} 列，标错旗`,
      cellPhoebeAria: (row, col) => `第 ${row} 行第 ${col} 列，菲比`,
      cellRevealedAria: (row, col, adjacent) =>
        adjacent > 0
          ? `第 ${row} 行第 ${col} 列，周围有 ${adjacent} 只菲比`
          : `第 ${row} 行第 ${col} 列，空白`,
      leaderboard: {
        button: '排行榜',
        title: '全网排行榜',
        topLabel: (rows, cols) => `榜首(${rows}x${cols})：`,
        refresh: '刷新排行榜',
        close: '关闭排行榜',
        loading: '正在同步榜单…',
        empty: '该难度还没有人上榜，来抢占第一名吧！',
        topEmpty: '虚位以待，等你登顶',
        topUnavailable: '榜单暂未连接',
        unavailableTitle: '排行榜服务尚未就绪',
        unavailableDesc: '本地最佳用时仍会正常保存，稍后刷新即可同步全网榜单。',
        ruleNote: '各难度仅保留最快用时，慢成绩不覆盖快纪录',
        promptTitle: '留下昵称，将本局用时记入全网排行榜',
        promptSubmit: '提交上榜',
        submitting: '正在同步成绩…',
        submittedUpdated: (rank) =>
          rank ? `已刷新榜单纪录 · 当前第 ${formatLeaderboardRank(rank)} 名` : '已刷新榜单纪录',
        submittedKept: (bestSeconds) => `已保留更快纪录（${bestSeconds}s）`,
        submitUnavailable: '云端暂未连接，本局用时已保存在本地',
      },
    },
    phoebePinball: {
      eyebrow: 'Ki-D Pinball',
      title: 'ki维弹球',
      subtitle: '弹一下菲比比，撞亮芋圆子开启双球狂欢',
      scoreLabel: '得分',
      bestLabel: '我的最高分',
      topLabel: '榜首',
      ballsLabel: '剩余球数',
      restart: '重开',
      playAgain: '再来一局',
      mute: '静音',
      unmute: '开启音效',
      multiballBadge: '双球狂欢',
      comboBadge: (combo) => `${combo} 连击`,
      pullHint: '长按发球 · SPACE',
      gameOverEyebrow: 'GAME OVER',
      gameOverTitle: '本局结算',
      newRecord: '刷新本地纪录',
      statsSummary: (maxCombo, clearedSets) =>
        `最高 ${maxCombo} 连击 · 集齐 ${clearedSets} 套芋圆子`,
      tipText: 'Z / ← 左挡板 · C / → 右挡板 · Space 蓄力发球 · X / ↑ 脱离卡死',
      controls: {
        leftFlipper: '左挡板',
        rightFlipper: '右挡板',
        launch: '蓄力发球',
        nudge: '脱离卡死',
      },
      banners: {
        ballSave: 'BALL SAVE · 免费重发',
        multiball: '✦ 双球狂欢 MULTIBALL!',
        multiplierUp: (mult) => `倍率提升 ×${mult}!`,
        targetsCleared: '★ 芋圆全亮奖励!',
        tilt: 'TILT · 摇太狠啦',
      },
      leaderboard: {
        button: '排行榜',
        title: '全网弹球榜',
        empty: '还没有人上榜，来打出第一颗高分球吧！',
        ruleNote: '每个昵称仅保留最高得分，低分不覆盖纪录',
        promptTitle: '留下昵称，将本局分数记入全网排行榜',
        promptSubmit: '提交上榜',
        submitting: '正在同步成绩…',
        submittedUpdated: (rank) =>
          rank ? `已刷新榜单纪录 · 当前第 ${formatLeaderboardRank(rank)} 名` : '已刷新榜单纪录',
        submittedKept: (bestScore) => `已保留更高纪录（${bestScore} 分）`,
        submitUnavailable: '云端暂未连接，本局分数已保存在本地',
      },
    },
    mergeTarokiki: {
      eyebrow: 'Merge-Tarokiki',
      title: '合成芋圆子',
      scoreLabel: '得分',
      bestLabel: '我的最高分',
      topLabel: '榜首',
      nextLabel: '下一个',
      restart: '重开',
      mute: '静音',
      unmute: '开启音效',
      gameOverTitle: '罐子满啦',
      newRecord: '新纪录',
      finalScore: '本局得分',
      maxMergeCount: (count) => `已合成大芋圆子 ×${count}`,
      playAgain: '再来一局',
      canvasAriaLabel: '合成芋圆子游戏画布，支持鼠标、触屏滑动落球或键盘方向键与空格操作',
      tierAlt: (tier) => `等级 ${tier} 芋圆子`,
      leaderboard: {
        button: '排行榜',
        title: '全网排行榜',
        refresh: '刷新排行榜',
        close: '关闭排行榜',
        loading: '正在同步榜单…',
        empty: '还没有人上榜，来抢占第一名吧！',
        topEmpty: '虚位以待，等你登顶',
        topUnavailable: '榜单暂未连接',
        unavailableTitle: '排行榜服务尚未就绪',
        unavailableDesc: '本地最高分仍会正常保存，后端数据库接入后将自动同步全网榜单。',
        ruleNote: '仅保留每位昵称的历史最高分，低分不会覆盖高分',
        currentPlayer: (name) => `当前昵称：${name}`,
        noPlayerYet: '尚未设置上榜昵称',
        editName: '修改昵称',
        setName: '设置昵称',
        saveName: '保存',
        namePlaceholder: '输入昵称（1–16字）',
        youBadge: '我',
        promptTitle: '留下昵称，将本局最高分记入排行榜',
        promptSubmit: '提交上榜',
        submitting: '正在同步分数…',
        submittedUpdated: (rank) =>
          rank ? `已刷新榜单纪录 · 当前第 ${formatLeaderboardRank(rank)} 名` : '已刷新榜单纪录',
        submittedKept: (bestScore) => `已保留更高纪录（${bestScore} 分）`,
        submitUnavailable: '云端暂未连接，本局分数已保存在本地',
        nameInvalid: '请输入有效的昵称',
        nameTooLong: '昵称最多 16 个字符',
        nameBanned: '昵称包含不适宜词汇，请换一个吧',
        nameSpamLink: '昵称不能包含链接或联系方式',
      },
    },
    receiptPrinter: {
      backToTools: '返回工具集',
      eyebrow: 'POS-88 · 复古热敏打印机',
      title: '热敏小票机',
      subtitle: '实时记录你在站内的听歌、切歌与揉捏菲比行为，打出一张能一点一点亲手扯下的专属热敏小票。',
      lcdSkips: (count) => `切歌 ${count}`,
      lcdReady: '就绪',
      lcdPrinting: '正在出纸',
      lcdHanging: '可撕票',
      lcdTearing: '撕纸中',
      modes: {
        bill: '精神账单',
        lyric: '歌词处方',
        pass: 'Live 凭证',
        summons: '菲比传票',
      },
      modeLabel: '票种',
      nameLabel: '署名',
      namePlaceholder: '（可选）',
      printBtn: '打印小票',
      printingBtn: '正在出纸…',
      tearCta: '沿锯齿一点点撕下',
      tearContinueCta: '继续撕完剩余部分',
      deskTitle: '桌面票据堆',
      deskCount: (count) => (count === 0 ? '桌面上还没有撕下的小票' : `已收集 ${count} 张小票`),
      clearDesk: '清空桌面',
      deskEmpty: '点击「打印小票」，出纸后按住斜向拖拽，就能一点一点把小票扯到这里。',
      savePng: '保存 PNG',
      discardOne: '丢弃这张小票',
      relaxBtn: '连撕',
      relaxCombo: (count) => `连撕 ×${count}`,
    },
    radix: {
      eyebrow: 'Radix Converter · 进制转换',
      title: '进制转换',
      subtitle: '支持 2–36 任意进制超大整数与小数实时互转，自动识别常见前缀并一键复制。',
      sectionAriaLabel: '进制转换工作台',
      inputLabel: '源数值输入',
      sourceBaseLabel: '源进制',
      customBaseLabel: '自定义进制',
      customBaseShort: (base) => `${base} 进制`,
      clear: '清空',
      negate: '正负切换',
      copied: '已复制',
      copy: '复制',
      activeSource: '当前源',
      bitCount: (bits) => `${bits} bit`,
      digitCount: (digits) => `${digits} 位`,
      truncatedHint: '小数已精确截断至 12 位',
      autoDetectedPrefix: (base) => `已自动识别前缀并切换至 ${base} 进制`,
      bases: {
        bin: { name: '二进制', tag: 'BIN · BASE 2' },
        oct: { name: '八进制', tag: 'OCT · BASE 8' },
        dec: { name: '十进制', tag: 'DEC · BASE 10' },
        hex: { name: '十六进制', tag: 'HEX · BASE 16' },
        custom: { name: '自定义进制', tag: 'CUSTOM' },
      },
      colorSwatchHint: '6 位 RGB 色值彩蛋',
      signed: {
        sectionTitle: '原码 · 反码 · 补码',
        sectionEyebrow: 'Signed Binary · 定长有符号编码',
        bitWidthLabel: '位宽',
        bitWidthOption: (bits) => `${bits} bit`,
        inputHint: (bits, name) => `${bits} bit ${name} · 0–1（高位不足自动补 0）`,
        signBitBadge: (bit) => `符号位 ${bit}`,
        integerOnly: '仅支持整数',
        overflowRange: (bits) => `超出 ${bits} bit 表示范围`,
        overflowLabel: 'Overflow',
        switchToBits: (bits) => `切换至 ${bits} bit`,
        maxRangeExceeded: '超出 64 bit 有符号范围',
        codes: {
          signMagnitude: { name: '原码', tag: 'SIGN-MAG', short: '原码', prefix: '原码' },
          onesComplement: { name: '反码', tag: "1'S COMP", short: '反码', prefix: '反码' },
          twosComplement: { name: '补码', tag: "2'S COMP", short: '补码', prefix: '补码' },
        },
      },
    },
    pomodoro: {
      eyebrow: 'Feiba Pomodoro',
      title: '菲八番茄钟',
      sectionAriaLabel: '菲八番茄钟计时器',
      shoutBubble: '菲八！！',
      pokeBubble: '菲八！',
      statusIdle: '顺时针转动菲八设定时长，轻点她会喊菲八',
      statusDragging: (minutes) => `正在拧菲八发条 · ${minutes} 分钟`,
      statusRunning: '菲八正在缓缓转回零点，陪你专注中…',
      statusPaused: '暂时停住啦，继续转动菲八也能重新调时',
      statusRinging: '转回零点啦！菲八——！',
      dialAriaLabel: '旋转菲八设定番茄时长（0 到 180 分钟），轻点可互动',
      dialValueText: (minutes) => `${minutes} 分钟`,
      phoebeAriaRinging: '点一下菲八停止提醒',
      imgAlt: '菲八',
      presetsAriaLabel: '常用番茄时长',
      presetMinutes: (minutes) => `${minutes} 分钟`,
      start: '开始专注',
      pause: '暂停',
      resume: '继续专注',
      reset: '重置',
      acknowledge: '收到啦！',
      tabTitleRunning: (time) => `${time} · 菲八番茄钟`,
      tabTitleRinging: '菲八！！时间到！',
    },
    ambient: {
      eyebrow: 'Ambient Soundscape · 氛围白噪音',
      title: '声景氛围',
      subtitle: '点击任意卡片即刻进入对应的夜晚与声景，再次点击可暂停。',
      sectionAriaLabel: '白噪音场景选择',
      timerOff: '不定时',
      timerMinutes: (minutes) => `${minutes} 分钟`,
      loading: '加载中…',
      playing: '播放中',
      clickToPlay: '点击播放',
      scenes: {
        campfire: {
          title: '柴火',
          subtitle: 'Campfire',
          description: '木柴轻响与暖意余烬，适合深夜阅读与放空',
        },
        forest: {
          title: '森林',
          subtitle: 'Forest',
          description: '松风拂过林梢与远处的萤火微光',
        },
        ocean: {
          title: '潮鸣',
          subtitle: 'WAVES WUTHERING',
          description: '欢迎回到黑海岸，漂泊者',
        },
        vinyl: {
          title: '黑胶',
          subtitle: 'Vinyl Player',
          description: '唱针落下的细腻底噪与复古胶片温度',
        },
      },
    },
    countdown: {
      sectionAriaLabel: '2027 · 新年',
      welcomeEyebrow: 'Welcome to 2027',
      countingEyebrow: 'Counting down to 2027',
      scheduledEyebrow: 'Get Ready',
      waitingEyebrow: 'Standby',
      elapsedTitle: '2027年已过去',
      remainingTitle: '距离 2027 年还有',
      scheduledTitle: '特别时刻即将开启',
      waitingTitle: '留一片夜空，等某人到场',
      waitingTitleSegments: ['留一片夜空', '等某人到场'],
      readyTitle: '请在此稍等片刻，活动马上开始....',
      readyTitleSegments: ['请在此稍等片刻', '活动马上开始....'],
      unitHours: '小时',
      unitMinutes: '分钟',
      unitSeconds: '秒',
      clockUnavailable: '暂时无法校准网络时间，请检查网络连接',
      clockSyncing: '正在校准网络时间…',
      skyTapHint: '点击夜空点亮专属烟花，按住滑动用仙女棒写字画画',
      backToClock: '返回正计时',
      replayShow: '重温烟花秀',
      presenceManyPrefix: '此刻有',
      presenceManySuffix: '人正陪着你一起等待倒计时',
      presenceAfterManyPrefix: '此刻有',
      presenceAfterManySuffix: '人与你同望这片夜空',
      debug: {
        resumeAuto: '继续自动燃放',
        pauseAuto: '暂停自动燃放',
        soundLabel: (enabled) => `烟花音效 ${enabled ? '开' : '关'}`,
        replayPreview: '再看 15 秒跨年',
        restoreRealCountdown: '恢复真实倒计时',
        previewFinale: '预演跨年时刻（15秒倒数）',
        finaleSoundLabel: (enabled) => `到点烟花音效 ${enabled ? '开' : '关'}`,
        syncNow: '立即校时',
        restoreRealTime: '恢复真实时间',
        launchPaperPlane: '发射纸飞机烟花',
        previewTicket: '预览纪念票根',
      },
      ticket: {
        openCta: '领取纪念票根',
        modalTitle: '限定观演纪念票根',
        closeAria: '关闭纪念票根',
        guestLabel: '票根署名',
        guestPlaceholder: '输入你的昵称（可选）',
        defaultGuest: '匿名观演人',
        downloadBtn: '保存高清票根',
        downloadedHint: '已保存为 PNG，快去留念吧',
        storeTitle: 'TAROKIKI SPECIAL NIGHT',
        storeSubtitle: '特别时刻 · 限定观演纪念票根',
        sessionLabel: '演出场次',
        sessionLive: '全网同步专场',
        sessionReplay: '珍藏夜空回放',
        tracksLabel: '演出曲目',
        tracksValue: '《小小奇迹》→《星炬不熄》',
        togetherTitle: '当时一起看的人',
        togetherMany: (count) => `共有 ${count} 人与你同望这一片夜空`,
        togetherSolo: '这一片夜空，此刻正为你而亮',
        statusLabel: '票面状态',
        statusLive: '同步燃放',
        statusReplay: '随时重温',
        noteNewYear: '零点已至，愿 2027 一切温柔如期。',
        noteAnytime: '哪怕不是零点，这一场也为你点亮。',
        noteKeep: '请保存这张纸质感的星光。',
        totalLabel: '票面价值',
        totalValue: '无价 / PRICELESS',
        stampText: '已观演 · 珍藏',
        footerText: '这一片夜空 · 永远替你留着',
      },
    },
    about: {
      eyebrow: 'Profile · 关于',
      title: '关于 Tarokiki',
      tagline: '“Singer, songwriter, sometimes a jazz cat.”',
      storyEyebrow: 'Story',
      storyTitle: '故事 ✦',
      storyParagraphs: [
        'Tarokiki，常驻东京的中国籍独立歌手与词曲创作者，现正在日本洗足学园音乐大学研究生院攻读爵士乐专业。扎实的学院派功底赋予了她游刃有余的音乐掌控力，而她本人却始终保持着一份谦逊与轻盈；每当歌声响起，清澈灵动的音色与丰沛的情感便瞬间抓住听众的耳朵，也让无数玩家由衷感叹——她真是“库洛挖来的宝藏女孩”。',
        '自 2025 年起，她与库洛游戏结下不解之缘，几乎承包了玩家耳机里的全部情绪开关：从《鸣潮》黎那汐塔篇《风语的即兴舞宴》和一周年主题曲《永不结束的歌》起步，到 2.4 版本露帕终章燃到起鸡皮疙瘩的《致以无名的抗争者》、爵士微醺的《当蓝色坠落成夜》，再到自己提笔作词的《万千星语》；年末又为库洛旗下《战双帕弥什》献唱英文印象曲《Night\'s Bright》，展现出游刃有余的多风格驾驭力。',
        '真正让无数漂泊者一边单曲循环、一边疯狂找纸巾的，是 2026 年《鸣潮》拉海洛篇——她成为了虚拟偶像“飞行雪绒”的幕后灵魂声带。前脚还在《飞行雪绒的练习时间》《纸飞机》《碎花》《小小奇迹》里轻快地陪你吹风散步，后脚就在联袂传奇歌姬 Emi Evans 献唱的《远航星的告别》与四语版本齐发的《星炬不熄》中直击泪点，紧接着又在 3.2 版本悄悄放下隐藏曲《停泊的舟》，温柔又精准地刀穿每一个深夜。',
        '如果以为这副清亮又富有叙事感的嗓子只活在录音棚里，那就太小看 Tarokiki 了。2026 年《鸣潮》“致予新世界”全球巡回演唱会连经上海、东京、首尔、台北、新加坡五城，她凭借极稳的气声控制与无修音清唱实力，喜提观众认证的“行走的 CD 机”。即便 10 月洛杉矶收官站因美签突发状况未能亲赴现场，她仍以特别录制的影像跨海亮相大屏，与全场观众完成了一场隔空合唱。',
      ],
      factsEyebrow: 'Facts',
      factsTitle: '档案',
      timelineEyebrow: 'Timeline',
      timelineTitle: '时间线',
      channelsEyebrow: 'Listen & Follow',
      channelsTitle: '外部收听导航',
      channelsDesc: '可前往 Bilibili、QQ 音乐、网易云音乐及 YouTube、Spotify、Apple Music 等平台主页收听完整作品。',
      visitProfile: '前往主页 →',
    },
    radio: {
      loadingBgm: '背景音乐载入中…',
      loadingPlaylist: '正在载入歌单…',
      progressAria: '播放进度',
      volumeAria: '音量',
      modes: {
        list: '列表循环',
        shuffle: '随机漫游',
        'repeat-one': '单曲循环',
      },
      orbExpandAria: '展开 BGM 控制或播放暂停',
      orbPauseAria: '暂停播放',
      orbPlayAria: '开始播放',
      playlistRegionAria: '背景音乐播放列表',
      statusPlaying: '轻柔放送中 · 切换页面不断播',
      statusBuffering: '正在缓冲音频…',
      statusPaused: '已暂停 · 点击右下主控球即可聆听',
      closePlaylistAria: '收起播放列表',
      playModeTitle: (label) => `播放模式：${label}`,
      playModeAria: (label) => `切换播放模式，当前${label}`,
      prevTrack: '上一首',
      nextTrack: '下一首',
      unmuteAria: '取消静音',
      muteAria: '静音',
      trackListHeader: (count) => `曲目列表（共 ${count} 首）`,
      clickToPlay: '点击即播',
      copyrightNotice: '音乐版权归原作者及版权方所有',
      openPlaylistTitle: '展开悬浮播放列表',
      closePlaylistTitle: '收起播放列表',
      openPlaylistAria: '打开播放列表',
      notices: {
        networkResumed: '网络已恢复，正在续播…',
        playlistLoadFailed: '歌单配置加载失败，请稍后刷新页面重试',
        autoplayBlocked: '浏览器拦截了本次播放，请再次点击播放按钮',
        playbackFailed: '播放未能启动，请再次点击播放按钮',
        allTracksFailed: '当前音频暂无法加载，请检查网络后刷新重试',
        circuitBroken: '当前网络或浏览器暂无法加载音频，已暂停自动切歌，请稍后重试',
        trackFailedSkipping: (title) => `《${title}》加载失败，2.5 秒后自动切换下一首`,
        playModeChanged: (label) => `播放模式：${label}`,
      },
    },
    phoebe: {
      layerAria: '菲比啾比',
      peekingAria: '点一下把菲比啾比叫出来',
      activeAria: '菲比啾比，可拖拽或点击互动，右键或长按可移除',
      imgAlt: '菲比啾比',
      menuAria: '菲比啾比操作',
      dismissLabel: '移除菲比',
    },
    errorBoundary: {
      title: '页面资源已更新',
      description: '当前页面分包加载中断或站点已发布新版本，刷新页面即可恢复正常浏览。',
      reloadCta: '刷新页面',
    },
    announcement: {
      learnMore: '查看详情',
      openLink: '前往查看',
      dismissAria: '关闭公告',
    },
    lockdown: {
      eyebrow: '紧急维护中',
      title: '站点暂时封锁维护中',
      description: '当前已临时关闭对外访问，请稍后再来。',
      adminNotice: '全站紧急封锁中（仅管理员可见）',
      adminConsoleLink: '管理面板',
    },
    toolMaintenance: {
      eyebrow: '维护中',
      title: '该工具正在维护中',
      description: '当前功能正在临时维护调整，暂不对外开放，请稍后再来。',
    },
  },

  en: {
    common: {
      skipToContent: 'Skip to main content',
      homeAriaLabel: 'Tarokiki — Home',
      primaryNavAriaLabel: 'Primary navigation',
      langSwitchAriaLabel: 'Switch language',
      switchToZh: '切换为中文',
      switchToEn: 'Switch to English',
      backToTools: 'Back to Tools',
      loading: 'Loading…',
      leaderboardReadOnlyNotice: 'Leaderboard is temporarily read-only; submissions are paused.',
    },
    nav: {
      home: 'Home',
      music: 'Music',
      live: 'Live',
      tools: 'Tools',
      games: 'Games',
      about: 'About',
    },
    motto: {
      openQuote: '“',
      closeQuote: '”',
      part1Prefix: '',
      part1Highlight: 'Tarokiki',
      part1Suffix: ', pure of grace and art',
      separator: ' — ',
      part2Prefix: '‘Bon Voyage’ again, yet she ',
      part2Highlight: 'warms the heart',
      part2Suffix: '.',
      fullLine: 'Tarokiki, pure of grace and art — ‘Bon Voyage’ again, yet she warms the heart.',
    },
    gate: {
      enterCta: 'Step Inside',
    },
    footer: {
      listenElsewhere: 'Listen Elsewhere',
      bilibiliProfile: 'Bilibili Profile',
      qqmusicArtist: 'QQ Music Artist Page',
      neteaseArtist: 'NetEase Cloud Music',
      copyrightNotice:
        'All music, video, and visual copyrights belong to their respective owners',
    },
    home: {
      liveCta: 'Live',
      aboutCta: 'About Tarokiki',
      featuredTrackLabel: 'Featured Track',
      pauseTrackAria: (title) => `Pause ${title}`,
      playTrackAria: (title) => `Play ${title}`,
      bgmPlaying: 'Playing BGM',
      setAsBgm: 'Play as BGM',
      viewAllTracks: (count) => `Explore all ${count} tracks`,
      closingQuote:
        '“I wish that I were a star\nglowing brightly in space\nSo I could light the dark\nand guide all the steps you take”',
    },
    music: {
      eyebrow: 'Discography',
      title: 'Vocal Archive',
      filterGroupAria: 'Filter vocal archive by category',
      filters: {
        all: 'All Tracks',
        fleetSnowfluff: 'Fleet Snowfluff',
        wutheringWaves: 'Wuthering Waves',
      },
      loading: 'Loading vocal archive…',
      emptyTitle: (label) => `${label} · Coming Soon`,
      emptyDesc:
        'Tracks in this category are still being archived and will appear here once audio is added.',
      browseAll: (count) => `Browse all ${count} tracks`,
      nowPlaying: 'Now Playing',
      playInSite: (duration) => `Play · ${duration}`,
      pauseTrackAria: (title) => `Pause ${title}`,
      playBgmAria: (title) => `Play ${title} as background music`,
      vocalsFallbackRole: 'Vocals',
      creditColon: ': ',
    },
    platforms: {
      bilibili: 'Bilibili',
      qqmusic: 'QQ Music',
      netease: 'NetEase Cloud Music',
      youtube: 'YouTube',
      spotify: 'Spotify',
      appleMusic: 'Apple Music',
    },
    live: {
      heroEyebrow: 'Wuthering Waves Concert',
      heroAriaLabel: 'Wuthering Waves Concert',
      heroSubtitle: 'To the New World · Global Tour',
      relivingTheme: 'Now Playing · Brand New Sky',
      startRelivingTheme: 'Relive · Brand New Sky',
      browseTourStops: 'Tour Chronicle',
      stageGalleryCta: 'Stage Gallery',
      tourChronicleEyebrow: 'Tour Chronicle',
      viewStopPhotoAria: (city) => `View full-size photo for ${city}`,
      stopPrefix: 'STOP',
      stageMomentsEyebrow: 'Stage Moments',
      stageMomentsDesc:
        'Pink feathers under the spotlight and backstage bouquets — click any photo to view or download in full resolution.',
      viewOriginalPhotoAria: (title) => `View full-size photo: ${title}`,
      photoAlt: (title) => `Tarokiki Live Concert — ${title}`,
      nextEncoreEyebrow: 'Next Encore',
      nextEncoreHeadline: 'Wuthering Waves ebb and flow, civilization never yields',
      lightboxOriginalAria: (alt) => `${alt} full-size`,
      closeLightboxAria: 'Close full-size view',
      prevSlideAria: 'Previous photo',
      nextSlideAria: 'Next photo',
      downloadOriginal: 'Download Original',
      openInNewTab: 'Open Original',
    },
    tools: {
      eyebrow: 'Tools',
      title: 'Toolkit',
      listAriaLabel: 'Tool list',
      featuredBadge: 'Featured',
      enterCta: 'Open',
      cards: {
        newYear: {
          title: '2027 · New Year Gift',
          subtitle: 'New Year',
        },
        ambientNoise: {
          title: 'Ambient Soundscape',
          subtitle: 'Focus & Unwind',
        },
        feibaPomodoro: {
          title: 'Feiba Pomodoro',
          subtitle: 'Focus with Feiba',
        },
        radixLab: {
          title: 'Radix Converter',
          subtitle: 'Base 2–36 Converter',
        },
        receiptPrinter: {
          title: 'Thermal Receipt',
          subtitle: 'POS-88 Printer',
        },
        mergeTarokiki: {
          title: 'Merge Tarokiki',
          subtitle: 'Suika Mini Game',
        },
        phoebeSweeper: {
          title: 'Phoebe Sweeper',
          subtitle: 'Watch Out for Phoebe',
        },
        phoebePinball: {
          title: 'Ki-D Pinball',
          subtitle: 'Chibi Arcade Table',
        },
        answersBook: {
          title: 'Book of Answers',
          subtitle: 'Flip for a Sign',
        },
      },
    },
    answersBook: {
      backToTools: 'Back to Tools',
      eyebrow: 'Tarokiki Press · Oracle',
      title: 'The Book of Answers',
      subtitle: 'Pause for a moment, hold or swipe open the cover, and read whichever page stays open.',
      stageAria: 'Book of Answers stage',
      coverAria: 'Press and hold, or swipe left to open the Book of Answers',
      coverTitle: 'Answers',
      holdHint: 'Hold or swipe left to open',
      focusingHint: 'Keep holding or swipe left…',
      rightPageLabel: 'Answer',
      pageTurnAria: 'Press and hold, or swipe left to turn again',
      keyboardHint: 'Hold or swipe left to open · or press Space',
      openHint: 'Hold or swipe left to turn again · Space to flip · Esc to close',
      muteAria: 'Mute book sounds',
      unmuteAria: 'Unmute book sounds',
      tones: {
        affirm: 'Affirming',
        pause: 'Pause',
        action: 'Action',
        special: 'Hidden Leaf',
      },
    },
    phoebeSweeper: {
      eyebrow: 'Phoebe Sweeper',
      title: 'Phoebe Sweeper',
      subtitle: 'Watch out for hidden Phoebes. Right-click or long-press to flag.',
      difficultyAriaLabel: 'Select difficulty',
      difficulties: {
        easy: '9×9',
        medium: '12×12',
        hard: '16×16',
      },
      bestLabel: 'Best',
      secondsShort: (seconds) => `${seconds}s`,
      boardAriaLabel: 'Phoebe Sweeper board',
      minesLeftAria: (count) => `${count} Phoebes remaining`,
      timerAria: (seconds) => `Elapsed time ${seconds} seconds`,
      resetAvatarAria: 'Start a new game',
      restart: 'Restart',
      mute: 'Mute',
      unmute: 'Unmute',
      shoutBubble: 'Wa Phoebe Chupi!',
      statusIdle: 'Click any tile to start — first click is safe',
      statusPlaying: 'Click a revealed number to chord around flags',
      statusWon: 'All Phoebes spotted! You cleared the board',
      statusWonRecord: 'All Phoebes spotted! New best time',
      statusLost: 'Caught a Phoebe! Tap her or the bubble to replay',
      modeAriaLabel: 'Tap action mode',
      modeDig: 'Reveal',
      modeFlag: 'Flag',
      cellHiddenAria: (row, col) => `Row ${row}, column ${col}, hidden`,
      cellFlaggedAria: (row, col) => `Row ${row}, column ${col}, flagged`,
      cellWrongFlagAria: (row, col) => `Row ${row}, column ${col}, wrong flag`,
      cellPhoebeAria: (row, col) => `Row ${row}, column ${col}, Phoebe`,
      cellRevealedAria: (row, col, adjacent) =>
        adjacent > 0
          ? `Row ${row}, column ${col}, ${adjacent} adjacent Phoebes`
          : `Row ${row}, column ${col}, empty`,
      leaderboard: {
        button: 'Board',
        title: 'Global Leaderboard',
        topLabel: (rows, cols) => `Top (${rows}x${cols}):`,
        refresh: 'Refresh leaderboard',
        close: 'Close leaderboard',
        loading: 'Syncing times…',
        empty: 'No times for this difficulty yet. Claim #1!',
        topEmpty: 'Claim the #1 spot',
        topUnavailable: 'Board offline',
        unavailableTitle: 'Leaderboard unavailable',
        unavailableDesc:
          'Your local best time is still saved. Global rankings will sync once available.',
        ruleNote: 'Best time per nickname is kept for each size.',
        promptTitle: 'Enter a nickname to post your clear time',
        promptSubmit: 'Submit',
        submitting: 'Submitting…',
        submittedUpdated: (rank) =>
          rank ? `New board record · Rank #${formatLeaderboardRank(rank)}` : 'New board record!',
        submittedKept: (bestSeconds) => `Faster record kept (${bestSeconds}s)`,
        submitUnavailable: 'Cloud offline — time saved locally',
      },
    },
    phoebePinball: {
      eyebrow: 'Ki-D Pinball',
      title: 'Ki-D Pinball',
      subtitle: 'Launch Phoebe, hit taro bumpers, and unlock multiball',
      scoreLabel: 'Score',
      bestLabel: 'My Best',
      topLabel: 'Top',
      ballsLabel: 'Balls',
      restart: 'Restart',
      playAgain: 'Play Again',
      mute: 'Mute',
      unmute: 'Unmute',
      multiballBadge: 'Multiball',
      comboBadge: (combo) => `${combo} Combo`,
      pullHint: 'HOLD TO LAUNCH · SPACE',
      gameOverEyebrow: 'GAME OVER',
      gameOverTitle: 'Round Summary',
      newRecord: 'New Local Best',
      statsSummary: (maxCombo, clearedSets) =>
        `Max ${maxCombo} combo · ${clearedSets} target sets cleared`,
      tipText: 'Z / ← Left flipper · C / → Right flipper · Space Plunge · X / ↑ Unstuck',
      controls: {
        leftFlipper: 'Left',
        rightFlipper: 'Right',
        launch: 'Launch',
        nudge: 'Unstuck',
      },
      banners: {
        ballSave: 'BALL SAVE · FREE RELAUNCH',
        multiball: '✦ MULTIBALL!',
        multiplierUp: (mult) => `Multiplier ×${mult}!`,
        targetsCleared: '★ Target Bonus!',
        tilt: 'TILT · Easy there!',
      },
      leaderboard: {
        button: 'Board',
        title: 'Pinball Leaderboard',
        empty: 'No scores yet. Launch the first high score!',
        ruleNote: 'Highest score per nickname is kept.',
        promptTitle: 'Enter a nickname to post your score',
        promptSubmit: 'Submit',
        submitting: 'Submitting…',
        submittedUpdated: (rank) =>
          rank ? `New board record · Rank #${formatLeaderboardRank(rank)}` : 'New board record!',
        submittedKept: (bestScore) => `Higher record kept (${bestScore})`,
        submitUnavailable: 'Cloud offline — score saved locally',
      },
    },
    mergeTarokiki: {
      eyebrow: 'Merge-Tarokiki',
      title: 'Merge Tarokiki',
      scoreLabel: 'Score',
      bestLabel: 'My Best',
      topLabel: 'Top',
      nextLabel: 'Next',
      restart: 'Restart',
      mute: 'Mute',
      unmute: 'Unmute',
      gameOverTitle: 'Jar Is Full',
      newRecord: 'New Best',
      finalScore: 'Final Score',
      maxMergeCount: (count) => `Max merges ×${count}`,
      playAgain: 'Play Again',
      canvasAriaLabel: 'Merge Tarokiki game canvas. Supports mouse, touch drag-and-release, or arrow keys and space.',
      tierAlt: (tier) => `Tarokiki tier ${tier}`,
      leaderboard: {
        button: 'Board',
        title: 'Global Leaderboard',
        refresh: 'Refresh leaderboard',
        close: 'Close leaderboard',
        loading: 'Syncing scores…',
        empty: 'No scores yet. Claim the #1 spot!',
        topEmpty: 'Claim the #1 spot',
        topUnavailable: 'Board offline',
        unavailableTitle: 'Leaderboard not connected yet',
        unavailableDesc:
          'Your local best score is still saved. Global rankings will sync once the database is connected.',
        ruleNote: 'Only each nickname’s highest score is kept; lower scores never overwrite.',
        currentPlayer: (name) => `Player: ${name}`,
        noPlayerYet: 'No nickname set yet',
        editName: 'Edit',
        setName: 'Set Name',
        saveName: 'Save',
        namePlaceholder: 'Nickname (1–16 chars)',
        youBadge: 'You',
        promptTitle: 'Enter a nickname to post your score',
        promptSubmit: 'Submit',
        submitting: 'Submitting…',
        submittedUpdated: (rank) =>
          rank ? `New board record · Rank #${formatLeaderboardRank(rank)}` : 'New board record!',
        submittedKept: (bestScore) => `Higher record kept (${bestScore})`,
        submitUnavailable: 'Cloud offline — score saved locally',
        nameInvalid: 'Please enter a valid nickname',
        nameTooLong: 'Nickname must be 16 characters or fewer',
        nameBanned: 'Nickname contains inappropriate words',
        nameSpamLink: 'Links and contact info are not allowed',
      },
    },
    receiptPrinter: {
      backToTools: 'Back to Toolkit',
      eyebrow: 'POS-88 · Thermal Printer',
      title: 'Thermal Receipt Printer',
      subtitle:
        'Tracks your radio skips, late-night visits, and Phoebe yeets into a progressively tearable receipt.',
      lcdSkips: (count) => `SKIPS ${count}`,
      lcdReady: 'READY',
      lcdPrinting: 'PRINTING',
      lcdHanging: 'READY TO TEAR',
      lcdTearing: 'TEARING',
      modes: {
        bill: 'Mental Bill',
        lyric: 'Lyric Rx',
        pass: 'Live Pass',
        summons: 'Summons',
      },
      modeLabel: 'Receipt type',
      nameLabel: 'Guest',
      namePlaceholder: '(optional)',
      printBtn: 'Print Receipt',
      printingBtn: 'Printing…',
      tearCta: 'Tear Along Perforation',
      tearContinueCta: 'Finish Tearing',
      deskTitle: 'Receipt Desk',
      deskCount: (count) =>
        count === 0 ? 'No torn receipts on the desk yet' : `${count} receipt(s) collected`,
      clearDesk: 'Clear Desk',
      deskEmpty: 'Hit "Print Receipt", then drag across bit by bit to tear it onto the desk.',
      savePng: 'Save PNG',
      discardOne: 'Discard receipt',
      relaxBtn: 'Auto-feed',
      relaxCombo: (count) => `STREAK ×${count}`,
    },
    radix: {
      eyebrow: 'Radix Converter',
      title: 'Radix Converter',
      subtitle:
        'Arbitrary Base 2–36 precision converter with BigInt & fractions, automatic prefix detection, and instant copy.',
      sectionAriaLabel: 'Radix converter workspace',
      inputLabel: 'Source Value',
      sourceBaseLabel: 'Source Base',
      customBaseLabel: 'Custom Base',
      customBaseShort: (base) => `Base ${base}`,
      clear: 'Clear',
      negate: 'Toggle Sign',
      copied: 'Copied',
      copy: 'Copy',
      activeSource: 'Source',
      bitCount: (bits) => `${bits} bit`,
      digitCount: (digits) => `${digits} digits`,
      truncatedHint: 'Fraction rounded to 12 digits',
      autoDetectedPrefix: (base) => `Detected prefix and switched to Base ${base}`,
      bases: {
        bin: { name: 'Binary', tag: 'BIN · BASE 2' },
        oct: { name: 'Octal', tag: 'OCT · BASE 8' },
        dec: { name: 'Decimal', tag: 'DEC · BASE 10' },
        hex: { name: 'Hexadecimal', tag: 'HEX · BASE 16' },
        custom: { name: 'Custom Radix', tag: 'CUSTOM' },
      },
      colorSwatchHint: '6-digit RGB Hex Easter Egg',
      signed: {
        sectionTitle: "Sign-Magnitude · 1's & 2's Complement",
        sectionEyebrow: 'Signed Binary · Fixed-Width Integer Codes',
        bitWidthLabel: 'Width',
        bitWidthOption: (bits) => `${bits} bit`,
        inputHint: (bits, name) => `${bits}-bit ${name} · 0–1 (left-padded with 0)`,
        signBitBadge: (bit) => `Sign ${bit}`,
        integerOnly: 'Integers only',
        overflowRange: (bits) => `Exceeds ${bits}-bit range`,
        overflowLabel: 'Overflow',
        switchToBits: (bits) => `Switch to ${bits} bit`,
        maxRangeExceeded: 'Exceeds 64-bit signed range',
        codes: {
          signMagnitude: {
            name: 'Sign-Magnitude',
            tag: 'SIGN-MAG',
            short: 'Sign-Mag',
            prefix: 'SM',
          },
          onesComplement: {
            name: "One's Complement",
            tag: "1'S COMP",
            short: "1's Comp",
            prefix: "1's",
          },
          twosComplement: {
            name: "Two's Complement",
            tag: "2'S COMP",
            short: "2's Comp",
            prefix: "2's",
          },
        },
      },
    },
    pomodoro: {
      eyebrow: 'Feiba Pomodoro',
      title: 'Feiba Pomodoro',
      sectionAriaLabel: 'Feiba Pomodoro timer',
      shoutBubble: 'Feiba!!',
      pokeBubble: 'Feiba!',
      statusIdle: 'Spin Feiba clockwise from zero to set time · Tap for a Feiba',
      statusDragging: (minutes) => `Winding Feiba · ${minutes} min`,
      statusRunning: 'Feiba is unwinding back to zero with you…',
      statusPaused: 'Paused — spin Feiba to adjust or hit resume',
      statusRinging: 'Back to zero! Feiba——!',
      dialAriaLabel: 'Rotate Feiba to set focus duration from 0 to 180 minutes, or tap to interact',
      dialValueText: (minutes) => `${minutes} minutes`,
      phoebeAriaRinging: 'Tap Feiba to stop the alarm',
      imgAlt: 'Feiba',
      presetsAriaLabel: 'Quick presets',
      presetMinutes: (minutes) => `${minutes}m`,
      start: 'Start Focus',
      pause: 'Pause',
      resume: 'Resume',
      reset: 'Reset',
      acknowledge: 'Got it!',
      tabTitleRunning: (time) => `${time} · Feiba Pomodoro`,
      tabTitleRinging: 'Feiba!! Time is up!',
    },
    ambient: {
      eyebrow: 'Ambient Soundscape',
      title: 'Soundscapes',
      subtitle: 'Click any card to step into its night and atmosphere; click again to pause.',
      sectionAriaLabel: 'Choose an ambient soundscape',
      timerOff: 'Off',
      timerMinutes: (minutes) => `${minutes}m`,
      loading: 'Loading…',
      playing: 'Playing',
      clickToPlay: 'Play',
      scenes: {
        campfire: {
          title: 'Campfire',
          subtitle: 'Hearth',
          description: 'Crackling firewood and warm embers for late-night reading and unwinding.',
        },
        forest: {
          title: 'Forest',
          subtitle: 'Woodland',
          description: 'Pine breeze swaying through treetops with a faint glimmer of distant fireflies.',
        },
        ocean: {
          title: 'Wuthering Waves',
          subtitle: 'WAVES WUTHERING',
          description: 'Welcome back to the Black Shores, Rover.',
        },
        vinyl: {
          title: 'Vinyl Player',
          subtitle: 'Analog',
          description: 'Gentle needle crackle and the warm, nostalgic glow of vintage records.',
        },
      },
    },
    countdown: {
      sectionAriaLabel: '2027 · New Year',
      welcomeEyebrow: 'Happy New Year',
      countingEyebrow: 'New Year’s Eve',
      scheduledEyebrow: 'Get Ready',
      waitingEyebrow: 'Standby',
      elapsedTitle: 'Time Into 2027',
      remainingTitle: 'Countdown to 2027',
      scheduledTitle: 'Something Special Soon',
      waitingTitle: 'Keeping a quiet sky, waiting for someone to arrive',
      waitingTitleSegments: ['Keeping a quiet sky', 'waiting for someone to arrive'],
      readyTitle: 'Please wait right here, the event is about to begin....',
      readyTitleSegments: ['Please wait right here', 'the event is about to begin....'],
      unitHours: ' hours',
      unitMinutes: ' minutes',
      unitSeconds: ' seconds',
      clockUnavailable: 'Unable to sync network time. Please check your connection.',
      clockSyncing: 'Syncing network clock…',
      skyTapHint: 'Tap the sky to launch a firework, or drag to draw with a sparkler',
      backToClock: 'Back to Clock',
      replayShow: 'Replay Fireworks',
      presenceManyPrefix: '',
      presenceManySuffix: 'people are waiting for the countdown with you',
      presenceAfterManyPrefix: '',
      presenceAfterManySuffix: 'people are sharing this night sky with you',
      debug: {
        resumeAuto: 'Resume Auto',
        pauseAuto: 'Pause Auto',
        soundLabel: (enabled) => `Firework SFX ${enabled ? 'On' : 'Off'}`,
        replayPreview: 'Replay 15s Finale',
        restoreRealCountdown: 'Restore Real Countdown',
        previewFinale: 'Preview Finale (15s)',
        finaleSoundLabel: (enabled) => `Finale SFX ${enabled ? 'On' : 'Off'}`,
        syncNow: 'Sync Clock',
        restoreRealTime: 'Restore Real Time',
        launchPaperPlane: 'Launch Paper Plane',
        previewTicket: 'Preview Stub',
      },
      ticket: {
        openCta: 'Claim Show Stub',
        modalTitle: 'Limited Show Stub',
        closeAria: 'Close show stub',
        guestLabel: 'Your Name',
        guestPlaceholder: 'Add a nickname (optional)',
        defaultGuest: 'GUEST VIEWER',
        downloadBtn: 'Save PNG Stub',
        downloadedHint: 'Saved as PNG — keep it close',
        storeTitle: 'TAROKIKI SPECIAL NIGHT',
        storeSubtitle: 'SPECIAL MOMENT · LIMITED SHOW STUB',
        sessionLabel: 'SESSION',
        sessionLive: 'LIVE SYNC SHOW',
        sessionReplay: 'ARCHIVED REPLAY',
        tracksLabel: 'SETLIST',
        tracksValue: 'A Small Miracle → Unwavering Startorch',
        togetherTitle: 'WATCHING TOGETHER',
        togetherMany: (count) => `${count} people shared this night sky with you`,
        togetherSolo: 'This night sky was lit just for you',
        statusLabel: 'TICKET STATUS',
        statusLive: 'SYNCED LIVE',
        statusReplay: 'KEEPSAKE COPY',
        noteNewYear: 'Midnight arrived — may 2027 be gentle with you.',
        noteAnytime: 'Even past midnight, this sky was lit for you.',
        noteKeep: 'Save this little piece of starlight.',
        totalLabel: 'VALUE',
        totalValue: 'PRICELESS',
        stampText: 'SEEN & KEPT',
        footerText: 'THIS SKY · ALWAYS SAVED FOR YOU',
      },
    },
    about: {
      eyebrow: 'Profile',
      title: 'About Tarokiki',
      tagline: '“Singer, songwriter, sometimes a jazz cat.”',
      storyEyebrow: 'Biography',
      storyTitle: 'The Story ✦',
      storyParagraphs: [
        'Tarokiki is a Tokyo-based Chinese independent vocalist and songwriter currently pursuing graduate studies in jazz at Senzoku Gakuen College of Music in Japan. Rigorous conservatory training gave her effortless command over her craft, yet she carries herself with disarming warmth and humility. The moment she begins to sing, her crystalline tone and vivid emotion captivate listeners — earning her affectionate praise from players as “Kuro Games’ hidden gem.”',
        'Since 2025, her collaboration with Kuro Games has practically governed the emotional spectrum of players’ playlists: starting with Rinascita’s breezy “Whispered Whims of the Wind” and the Wuthering Waves 1st Anniversary theme “Eversinging Song,” moving into the spine-tingling Version 2.4 Lupa finale “Ode to the Nameless Martyr,” the jazz-tinged “When Blue Falls into Night,” and “Whispers of Stars” — for which she also penned the lyrics. By the end of the year, she also lent her voice to Punishing: Gray Raven’s cool nocturnal track “Night’s Bright,” proving how effortlessly she moves across styles.',
        'What truly sent countless Rovers looping tracks while frantically reaching for tissues was Wuthering Waves’ 2026 Lahai-Roi arc, where she became the voice behind virtual idol Fleet Snowfluff. One moment she is strolling beside you through breezy melodies like “Fleet-Snowfluff’s Practice Time,” “Paper Plane,” “Scattered Petals,” and “A Small Miracle”; the next, she joins legendary vocalist Emi Evans on the tearjerker “Voyaging Star’s Farewell” and delivers the quadrilingual “Unwavering Startorch,” followed by the hidden Version 3.2 track “The Moored Boat,” breaking hearts with quiet precision late into the night.',
        'Anyone who thinks that luminous, storytelling voice belongs only in the studio has underestimated Tarokiki. Across Shanghai, Tokyo, Seoul, Taipei, and Singapore on the 2026 Wuthering Waves “To the New World” Global Tour, her rock-solid breath control and unedited live vocals earned her the title of a “walking CD player.” Even when an unexpected U.S. visa snag kept her from taking the stage in person at October’s Los Angeles finale, she still crossed the ocean via a specially recorded big-screen performance to join the crowd in a heartfelt sing-along.',
      ],
      factsEyebrow: 'Facts',
      factsTitle: 'At a Glance',
      timelineEyebrow: 'Timeline',
      timelineTitle: 'Milestones',
      channelsEyebrow: 'Listen & Follow',
      channelsTitle: 'Official Channels',
      channelsDesc:
        'Listen to her full discography on Bilibili, QQ Music, and NetEase Cloud Music, or browse international streaming platforms below.',
      visitProfile: 'Visit Profile →',
    },
    radio: {
      loadingBgm: 'Loading background music…',
      loadingPlaylist: 'Loading playlist…',
      progressAria: 'Playback progress',
      volumeAria: 'Volume',
      modes: {
        list: 'Loop All',
        shuffle: 'Shuffle',
        'repeat-one': 'Repeat One',
      },
      orbExpandAria: 'Expand BGM controls or toggle playback',
      orbPauseAria: 'Pause playback',
      orbPlayAria: 'Start playback',
      playlistRegionAria: 'Background music playlist',
      statusPlaying: 'Now playing · Continues across pages',
      statusBuffering: 'Buffering audio…',
      statusPaused: 'Paused · Click the orb to listen',
      closePlaylistAria: 'Collapse playlist',
      playModeTitle: (label) => `Play mode: ${label}`,
      playModeAria: (label) => `Switch play mode, current: ${label}`,
      prevTrack: 'Previous',
      nextTrack: 'Next',
      unmuteAria: 'Unmute',
      muteAria: 'Mute',
      trackListHeader: (count) => `Playlist (${count} tracks)`,
      clickToPlay: 'Click to play',
      copyrightNotice: 'All music copyrights belong to their respective creators and rights holders.',
      openPlaylistTitle: 'Open floating playlist',
      closePlaylistTitle: 'Collapse playlist',
      openPlaylistAria: 'Open playlist',
      notices: {
        networkResumed: 'Connection restored — resuming playback…',
        playlistLoadFailed: 'Failed to load playlist. Please refresh and try again.',
        autoplayBlocked: 'Playback was blocked by your browser. Please click Play again.',
        playbackFailed: 'Unable to start playback. Please click Play again.',
        allTracksFailed: 'Unable to load audio right now. Check your network and refresh.',
        circuitBroken: 'Audio could not be loaded. Auto-skip paused — please try again later.',
        trackFailedSkipping: (title) => `Failed to load “${title}”. Skipping in 2.5s…`,
        playModeChanged: (label) => `Play mode: ${label}`,
      },
    },
    phoebe: {
      layerAria: 'Phoebe Chupi desktop pet',
      peekingAria: 'Tap to summon Phoebe Chupi',
      activeAria: 'Phoebe Chupi — drag or tap to interact, right-click or long-press to dismiss',
      imgAlt: 'Phoebe Chupi',
      menuAria: 'Phoebe Chupi actions',
      dismissLabel: 'Dismiss Phoebe',
    },
    errorBoundary: {
      title: 'Page Assets Updated',
      description:
        'A page bundle was interrupted or a new version of the site was just deployed. Reload to continue.',
      reloadCta: 'Reload Page',
    },
    announcement: {
      learnMore: 'Learn more',
      openLink: 'Open link',
      dismissAria: 'Dismiss announcement',
    },
    lockdown: {
      eyebrow: 'Emergency Maintenance',
      title: 'Site Temporarily Locked',
      description: 'Public access is temporarily paused. Please check back later.',
      adminNotice: 'Site lockdown active (visible to admins only)',
      adminConsoleLink: 'Admin Console',
    },
    toolMaintenance: {
      eyebrow: 'Maintenance',
      title: 'Tool Under Maintenance',
      description:
        'This tool is temporarily unavailable while we make updates. Please check back later.',
    },
  },
};
