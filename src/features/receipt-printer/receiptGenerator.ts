import type { Locale } from '../../i18n/locale';
import type { Track } from '../../types/music';
import { pick } from '../../lib/random';
import type { ReceiptData, ReceiptLineItem, ReceiptMode } from '../../lib/receiptCanvas';
import type { SiteTelemetrySnapshot } from '../../services/siteTelemetry';

export type { ReceiptData, ReceiptMode };

interface LyricPrescription {
  trackTitleZh: string;
  trackTitleEn: string;
  quote: string;
  dosageZh: string;
  dosageEn: string;
}

const LYRIC_PRESCRIPTIONS: readonly LyricPrescription[] = [
  {
    trackTitleZh: '远航星的告别',
    trackTitleEn: "Voyaging Star's Farewell",
    quote: "May your path be clear. Please crack a little smile, you won't be alone.",
    dosageZh: '医嘱：深夜戴耳机单曲循环，别硬撑着不哭。',
    dosageEn: 'Rx: Loop with headphones after midnight. Tears permitted.',
  },
  {
    trackTitleZh: '远航星的告别',
    trackTitleEn: "Voyaging Star's Farewell",
    quote: "So I'll dance flamboyantly into that good night. Bon voyage...",
    dosageZh: '医嘱：适合一个人的夜晚，把思绪交给星轨。',
    dosageEn: 'Rx: Best taken on a quiet night under the stars.',
  },
  {
    trackTitleZh: '星炬不熄',
    trackTitleEn: 'Unwavering Startorch',
    quote: '让温柔归还天地，让终章化作序曲，延续广阔的意义，让星炬不熄。',
    dosageZh: '医嘱：情绪低谷或毕业季服用，音量调到 70% 效果最佳。',
    dosageEn: 'Rx: Set volume to 70% whenever you need a spark to move forward.',
  },
  {
    trackTitleZh: '碎花',
    trackTitleEn: 'Fallen Petals',
    quote: "I paint the sky with yesterday's light, whispering wishes to satellites—",
    dosageZh: '医嘱：黄昏散步时播放，适合边走边发呆。',
    dosageEn: 'Rx: Play during an evening walk and let your mind drift.',
  },
  {
    trackTitleZh: '纸飞机',
    trackTitleEn: 'Paper Plane',
    quote: "Soaring like the paper plane we dreamed, fly 'til frost turns to spring.",
    dosageZh: '医嘱：通勤路上提神专用，屏蔽早高峰低气压。',
    dosageEn: 'Rx: Morning commute booster. Clears gloomy air.',
  },
  {
    trackTitleZh: '永不结束的歌',
    trackTitleEn: 'Eversinging Song',
    quote: "All the troubles seem so far away, everytime you're near.",
    dosageZh: '医嘱：放假或心情不错时循环播放，快乐加倍。',
    dosageEn: 'Rx: Loop on weekends or good days for double the joy.',
  },
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatTrackTitle(title: string): string {
  return title.startsWith('《') && title.endsWith('》') ? title : `《${title}》`;
}

function formatClock(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(
    date.getHours(),
  )}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

function makeSerialNo(date: Date): string {
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `TRK-${pad2(date.getHours())}${pad2(date.getMinutes())}-${rand}`;
}

function createLineId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

interface GenerateReceiptInput {
  mode: ReceiptMode;
  locale: Locale;
  telemetry: SiteTelemetrySnapshot;
  currentTrack: Track | null;
  isPlaying: boolean;
  customName: string;
}

export function generateReceiptData(input: GenerateReceiptInput): ReceiptData {
  const { mode, locale, telemetry, currentTrack, isPlaying, customName } = input;
  const now = new Date();
  const hour = now.getHours();
  const isLateNight = hour >= 0 && hour < 5;
  const isZh = locale === 'zh';
  const serialNo = makeSerialNo(now);
  const printedAt = formatClock(now);
  const customer = customName.trim() || (isZh ? '匿名听歌人' : 'ANONYMOUS LISTENER');
  const tiltDeg = Number(((Math.random() - 0.5) * 4.4).toFixed(2));

  const phoebeAbuseCount = telemetry.phoebeThrows + telemetry.phoebeTaps;

  if (mode === 'summons') {
    const summonsItems: ReceiptLineItem[] = [];
    let fineAmount = 0;

    if (telemetry.phoebeThrows > 0) {
      const amt = telemetry.phoebeThrows * 30;
      fineAmount += amt;
      summonsItems.push({
        label: isZh ? '高空抛掷菲比啾比' : 'High-altitude Phoebe Yeet',
        qty: `×${telemetry.phoebeThrows}`,
        amount: `￥${amt.toFixed(2)}`,
      });
    }

    if (telemetry.phoebeTaps > 0) {
      const amt = telemetry.phoebeTaps * 20;
      fineAmount += amt;
      summonsItems.push({
        label: isZh ? '连续拍打头顶欺凌' : 'Repeated Head Booping',
        qty: `×${telemetry.phoebeTaps}`,
        amount: `￥${amt.toFixed(2)}`,
      });
    }

    if (telemetry.phoebeMaxCombo > 0) {
      const amt = telemetry.phoebeMaxCombo * 15;
      fineAmount += amt;
      summonsItems.push({
        label: isZh ? '最高连击加重情节' : 'Max Combo Aggravation',
        qty: `${telemetry.phoebeMaxCombo} HIT`,
        amount: `￥${amt.toFixed(2)}`,
      });
    }

    if (summonsItems.length === 0) {
      fineAmount = 10;
      summonsItems.push({
        label: isZh ? '企图骚扰菲比未遂' : 'Attempted Phoebe Teasing',
        qty: '×1',
        amount: '￥10.00',
      });
    }

    return {
      id: createLineId(),
      variant: 'summons',
      storeTitle: isZh ? '菲比啾比维权小法庭' : 'PHOEBE RIGHTS TRIBUNAL',
      storeSubtitle: isZh ? 'TAROKIKI 菲比保护协会 · 传票' : 'TAROKIKI PHOEBE PROTECTION DEPT.',
      serialNo,
      printedAt,
      customerName: customer,
      items: summonsItems,
      highlightTitle: isZh ? '⚠ 裁决结果' : '⚠ VERDICT',
      highlightBody: isZh
        ? '现判处嫌疑人立即停止甩飞菲比，并乖乖听完当前播放列表。'
        : 'Ordered to stop yeeting Phoebe immediately and finish the playlist.',
      noteLines: [
        isZh ? '执行人：菲比啾比（气鼓鼓版）' : 'Bailiff: Phoebe (Puffed Cheeks)',
        isZh ? '附注：再扔一次罚款翻倍' : 'Note: Next throw doubles the fine.',
      ],
      totalLabel: isZh ? '精神损失索赔' : 'TOTAL DAMAGES',
      totalValue: `￥${fineAmount.toFixed(2)}`,
      stampText: isZh ? '菲比通缉令' : 'WANTED BY PHOEBE',
      stampTone: 'crimson',
      barcodeValue: `PHOEBE-${telemetry.phoebeThrows}-${telemetry.phoebeTaps}`,
      footerText: isZh ? '请把菲比放回地上 · 谢谢配合' : 'PLEASE PUT PHOEBE DOWN GENTLY',
      tiltDeg,
    };
  }

  if (mode === 'lyric') {
    const rx = pick(LYRIC_PRESCRIPTIONS);
    return {
      id: createLineId(),
      variant: 'lyric',
      storeTitle: isZh ? 'TAROKIKI 声音药房' : 'TAROKIKI SOUND PHARMACY',
      storeSubtitle: isZh ? '旋律调剂室 · 歌词处方签' : 'MELODY DISPENSARY · LYRIC RX',
      serialNo,
      printedAt,
      customerName: customer,
      items: [
        {
          label: isZh ? '情绪配方曲目' : 'Prescribed Track',
          detail: formatTrackTitle(isZh ? rx.trackTitleZh : rx.trackTitleEn),
        },
        {
          label: isZh ? '当前电台状态' : 'Radio Status',
          amount: isPlaying
            ? isZh
              ? '正在输液'
              : 'STREAMING'
            : isZh
              ? '待机备用'
              : 'STANDBY',
        },
      ],
      highlightTitle: isZh ? '今日歌词切片' : 'LYRIC FRAGMENT',
      highlightBody: isZh ? `「${rx.quote}」` : `"${rx.quote}"`,
      noteLines: [isZh ? rx.dosageZh : rx.dosageEn],
      totalLabel: isZh ? '处方金额' : 'RX CHARGE',
      totalValue: isZh ? '免单 (心跳抵扣)' : 'FREE (HEARTBEAT)',
      stampText: isZh ? '准予单曲循环' : 'LOOP APPROVED',
      stampTone: 'rose',
      barcodeValue: `RX-${serialNo}`,
      footerText: isZh ? '按时听歌 · 保持好心情' : 'TAKE DAILY WITH GOOD HEADPHONES',
      tiltDeg,
    };
  }

  if (mode === 'pass') {
    const seats = isZh
      ? ['前排栏杆 VIP-01', '调音台旁神仙位', '二楼看台发光区', '后排跟唱大声区']
      : ['FRONT RAIL VIP-01', 'BY THE MIXER', 'BALCONY GLOW ZONE', 'CHORUS ROW'];
    const perks = isZh
      ? ['附赠：虚拟荧光棒无限挥舞权', '附赠：菲比啾比摸头一次']
      : ['PERK: UNLIMITED LIGHTSTICK', 'PERK: 1x PHOEBE HEAD PAT'];
    const trackLabel = currentTrack
      ? formatTrackTitle(currentTrack.title)
      : isZh
        ? '开场前试音中'
        : 'SOUNDCHECK';

    return {
      id: createLineId(),
      variant: 'pass',
      storeTitle: 'TAROKIKI LIVEHOUSE',
      storeSubtitle: isZh ? '纪念入场券 · 现场凭证' : 'ADMIT ONE · LIVE VOUCHER',
      serialNo,
      printedAt,
      customerName: customer,
      items: [
        {
          label: isZh ? '随机分配席位' : 'ASSIGNED SPOT',
          amount: pick(seats),
        },
        {
          label: isZh ? '入场 BGM' : 'ENTRY BGM',
          detail: trackLabel,
        },
      ],
      noteLines: perks,
      totalLabel: isZh ? '票面价值' : 'TICKET VALUE',
      totalValue: isZh ? '无价 / PRICELESS' : 'PRICELESS',
      stampText: isZh ? '已检票入场' : 'ADMITTED',
      stampTone: 'ink',
      barcodeValue: `LIVE-${serialNo}`,
      footerText: isZh ? '请保管好您的纸质票根 · 演出现场见' : 'KEEP THIS STUB · SEE YOU AT THE SHOW',
      tiltDeg,
    };
  }

  // 默认模式：bill（听歌精神账单）
  const items: ReceiptLineItem[] = [];
  let totalCents = 1;

  if (isLateNight) {
    items.push({
      label: isZh ? '深夜不睡硬听歌税' : 'Late-Night Listening Tax',
      qty: `${hour}AM`,
      amount: '￥18.00',
    });
    totalCents += 1800;
  }

  if (telemetry.trackSwitches > 0) {
    const cost = telemetry.trackSwitches * 3.5;
    items.push({
      label: isZh ? '无情切歌折旧费' : 'Heartless Skip Fee',
      qty: `×${telemetry.trackSwitches}`,
      amount: `￥${cost.toFixed(2)}`,
    });
    totalCents += Math.round(cost * 100);
  }

  if (phoebeAbuseCount > 0) {
    const cost = phoebeAbuseCount * 12;
    items.push({
      label: isZh ? '揉捏抛掷菲比啾比' : 'Phoebe Squish & Yeet',
      qty: `×${phoebeAbuseCount}`,
      amount: `￥${cost.toFixed(2)}`,
    });
    totalCents += cost * 100;
  }

  items.push({
    label: currentTrack
      ? isZh
        ? '电台曲目'
        : 'Radio Track'
      : isZh
        ? '暖奶油电台待机氛围'
        : 'Warm Cream Radio Ambience',
    qty: isPlaying ? 'LIVE' : 'IDLE',
    amount: 'FREE',
    detail: currentTrack ? formatTrackTitle(currentTrack.title) : undefined,
  });

  items.push({
    label: isZh ? 'Tarokiki 耳朵按摩费' : 'Tarokiki Ear Massage',
    qty: '×1',
    amount: '￥0.01',
  });

  let stampText = isZh ? '纯爱听歌人' : 'PURE LISTENER';
  let stampTone: ReceiptData['stampTone'] = 'rose';
  if (phoebeAbuseCount >= 4) {
    stampText = isZh ? '菲比重点关注' : 'PHOEBE WATCHLIST';
    stampTone = 'crimson';
  } else if (telemetry.trackSwitches >= 6) {
    stampText = isZh ? '无情切歌机器' : 'SKIP MACHINE';
    stampTone = 'ink';
  } else if (isLateNight) {
    stampText = isZh ? '凌晨修仙党' : 'NIGHT OWL';
    stampTone = 'ink';
  }

  const stayMin = Math.max(1, Math.round((Date.now() - telemetry.sessionStartAt) / 60000));
  return {
    id: createLineId(),
    variant: 'bill',
    storeTitle: 'TAROKIKI STORE',
    storeSubtitle: isZh ? '精神状态便利店 · 消费明细' : 'MENTAL STATE MART · RECEIPT',
    serialNo,
    printedAt,
    customerName: customer,
    items,
    noteLines: [
      isZh
        ? `本次驻留约 ${stayMin} 分钟 · 已点播 ${telemetry.tracksPlayed} 次`
        : `Stay ~${stayMin} min · Played ${telemetry.tracksPlayed}x`,
    ],
    totalLabel: isZh ? '精神结算总计' : 'TOTAL DUE',
    totalValue: `￥${(totalCents / 100).toFixed(2)}`,
    stampText,
    stampTone,
    barcodeValue: `TRK-${telemetry.trackSwitches}-${phoebeAbuseCount}-${telemetry.receiptsPrinted + 1}`,
    footerText: isZh ? '感谢光临 · 欢迎再来折腾菲比' : 'THANK YOU · COME PAT PHOEBE AGAIN',
    tiltDeg,
  };
}

