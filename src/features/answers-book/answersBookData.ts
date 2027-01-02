import { shuffleWithoutRepeat } from '../../lib/random';

export type AnswerTone = 'affirm' | 'pause' | 'action' | 'special';

export interface AnswerEntry {
  id: string;
  page: number;
  zh: string;
  en: string;
  noteZh?: string;
  noteEn?: string;
  tone: AnswerTone;
}

export const ANSWER_ENTRIES: readonly AnswerEntry[] = [
  // ── 肯定（26 页） ──
  { id: 'a01', page: 7, zh: '当然', en: 'Of course', tone: 'affirm' },
  { id: 'a02', page: 14, zh: '毫无疑问', en: 'Without a doubt', tone: 'affirm' },
  { id: 'a03', page: 21, zh: '绝对可以', en: 'Definitely', tone: 'affirm' },
  { id: 'a04', page: 28, zh: '去做吧', en: 'Go for it', tone: 'affirm' },
  { id: 'a05', page: 35, zh: '就是现在', en: 'Now is the time', tone: 'affirm' },
  { id: 'a06', page: 42, zh: '值得', en: 'It is worth it', tone: 'affirm' },
  { id: 'a07', page: 49, zh: '一定会', en: 'Count on it', tone: 'affirm' },
  { id: 'a08', page: 56, zh: '没问题', en: 'No problem', tone: 'affirm' },
  { id: 'a09', page: 63, zh: '你是对的', en: 'You are right', tone: 'affirm' },
  { id: 'a10', page: 70, zh: '非常有可能', en: 'Most likely', tone: 'affirm' },
  { id: 'a11', page: 77, zh: '时机成熟', en: 'The timing is right', tone: 'affirm' },
  { id: 'a12', page: 84, zh: '会有好消息', en: 'Good news ahead', tone: 'affirm' },
  { id: 'a13', page: 91, zh: '如你所愿', en: 'As you wish', tone: 'affirm' },
  { id: 'a14', page: 98, zh: '结果会很好', en: 'The outcome looks good', tone: 'affirm' },
  { id: 'a15', page: 105, zh: '放心吧', en: 'Relax, it is fine', tone: 'affirm' },
  { id: 'a16', page: 112, zh: '就这么定', en: 'Settle on this', tone: 'affirm' },
  { id: 'a17', page: 119, zh: '肯定的', en: 'Yes', tone: 'affirm' },
  { id: 'a18', page: 126, zh: '放手去做', en: 'Do it boldly', tone: 'affirm' },
  { id: 'a19', page: 133, zh: '很快会实现', en: 'Sooner than you think', tone: 'affirm' },
  { id: 'a20', page: 140, zh: '这是个好主意', en: 'That is a good idea', tone: 'affirm' },
  { id: 'a21', page: 147, zh: '你已经准备好了', en: 'You are ready', tone: 'affirm' },
  { id: 'a22', page: 154, zh: '会有转机的', en: 'Things will turn around', tone: 'affirm' },
  { id: 'a23', page: 161, zh: '比你想的顺利', en: 'Easier than you expect', tone: 'affirm' },
  { id: 'a24', page: 168, zh: '幸运在你这边', en: 'Luck is on your side', tone: 'affirm' },
  { id: 'a25', page: 175, zh: '绝对值得期待', en: 'Worth waiting for', tone: 'affirm' },
  { id: 'a26', page: 182, zh: '会有惊喜', en: 'Expect a surprise', tone: 'affirm' },

  // ── 否定 / 劝退（22 页：保留适量干脆否定，软化偏冲表达） ──
  { id: 'n01', page: 11, zh: '不行', en: 'No', tone: 'action' },
  { id: 'n02', page: 19, zh: '绝对不要', en: 'Absolutely not', tone: 'action' },
  { id: 'n03', page: 27, zh: '算了吧', en: 'Forget it', tone: 'action' },
  { id: 'n04', page: 36, zh: '别抱太大指望', en: 'Do not count on it', tone: 'action' },
  { id: 'n05', page: 45, zh: '别这么做', en: 'Do not do it', tone: 'action' },
  { id: 'n06', page: 54, zh: '别冲动', en: 'Do not rush into it', tone: 'action' },
  { id: 'n07', page: 62, zh: '不值得', en: 'Not worth it', tone: 'action' },
  { id: 'n08', page: 71, zh: '没必要', en: 'No need', tone: 'action' },
  { id: 'n09', page: 80, zh: '别在这上面押注', en: 'Do not bet on it', tone: 'action' },
  { id: 'n10', page: 89, zh: '暂时别考虑', en: 'Keep it off the table', tone: 'action' },
  { id: 'n11', page: 96, zh: '最好别', en: 'Better not', tone: 'action' },
  { id: 'n12', page: 109, zh: '可能不太稳', en: 'Might not hold up', tone: 'action' },
  { id: 'n13', page: 117, zh: '未必如愿', en: 'Not necessarily', tone: 'action' },
  { id: 'n14', page: 129, zh: '到这里就够了', en: 'Enough for now', tone: 'action' },
  { id: 'n15', page: 138, zh: '多半不会', en: 'Unlikely', tone: 'action' },
  { id: 'n16', page: 146, zh: '试着说不', en: 'Try saying no', tone: 'action' },
  { id: 'n17', page: 157, zh: '以后可能会后悔', en: 'You may regret it', tone: 'action' },
  { id: 'n18', page: 166, zh: '松一松手', en: 'Loosen your grip', tone: 'action' },
  { id: 'n19', page: 179, zh: '别耗在这里', en: 'Save your time', tone: 'action' },
  { id: 'n20', page: 191, zh: '让它过去吧', en: 'Let it pass', tone: 'action' },
  { id: 'n21', page: 204, zh: '还不到时候', en: 'Not yet', tone: 'action' },
  { id: 'n22', page: 216, zh: '换一个', en: 'Pick another one', tone: 'action' },

  // ── 观望 / 留白（22 页） ──
  { id: 'p01', page: 16, zh: '再等等', en: 'Wait a little', tone: 'pause' },
  { id: 'p02', page: 24, zh: '先别急', en: 'Do not rush', tone: 'pause' },
  { id: 'p03', page: 33, zh: '顺其自然', en: 'Let it be', tone: 'pause' },
  { id: 'p04', page: 44, zh: '看情况', en: 'It depends', tone: 'pause' },
  { id: 'p05', page: 53, zh: '晚点再看', en: 'Check again later', tone: 'pause' },
  { id: 'p06', page: 66, zh: '也许吧', en: 'Maybe', tone: 'pause' },
  { id: 'p07', page: 75, zh: '五五开', en: 'Fifty-fifty', tone: 'pause' },
  { id: 'p08', page: 86, zh: '还太早', en: 'Too soon to tell', tone: 'pause' },
  { id: 'p09', page: 94, zh: '再问一次', en: 'Ask again', tone: 'pause' },
  { id: 'p10', page: 103, zh: '保持现状', en: 'Stay put', tone: 'pause' },
  { id: 'p11', page: 114, zh: '先放一放', en: 'Set it aside', tone: 'pause' },
  { id: 'p12', page: 123, zh: '睡一觉再说', en: 'Sleep on it', tone: 'pause' },
  { id: 'p13', page: 135, zh: '明天再决定', en: 'Decide tomorrow', tone: 'pause' },
  { id: 'p14', page: 144, zh: '时间会说明', en: 'Time will tell', tone: 'pause' },
  { id: 'p15', page: 152, zh: '别强求', en: 'Do not force it', tone: 'pause' },
  { id: 'p16', page: 164, zh: '未定', en: 'Undecided', tone: 'pause' },
  { id: 'p17', page: 173, zh: '按兵不动', en: 'Hold your ground', tone: 'pause' },
  { id: 'p18', page: 186, zh: '等等看', en: 'Wait and see', tone: 'pause' },
  { id: 'p19', page: 198, zh: '保持耐心', en: 'Be patient', tone: 'pause' },
  { id: 'p20', page: 209, zh: '现在不是时候', en: 'Not the right moment', tone: 'pause' },
  { id: 'p21', page: 221, zh: '暂且搁置', en: 'Put it on hold', tone: 'pause' },
  { id: 'p22', page: 234, zh: '别问了', en: 'Stop asking', tone: 'pause' },

  // ── 提示 / 行动（20 页） ──
  { id: 'c01', page: 239, zh: '换个方向', en: 'Try another way', tone: 'action' },
  { id: 'c02', page: 246, zh: '直接去问', en: 'Just ask', tone: 'action' },
  { id: 'c03', page: 253, zh: '相信直觉', en: 'Trust your gut', tone: 'action' },
  { id: 'c04', page: 260, zh: '别犹豫', en: 'Do not hesitate', tone: 'action' },
  { id: 'c05', page: 267, zh: '先试试', en: 'Give it a try', tone: 'action' },
  { id: 'c06', page: 274, zh: '小心一点', en: 'Be careful', tone: 'action' },
  { id: 'c07', page: 281, zh: '退一步', en: 'Step back', tone: 'action' },
  { id: 'c08', page: 288, zh: '放轻松', en: 'Take it easy', tone: 'action' },
  { id: 'c09', page: 295, zh: '别回头', en: 'Do not look back', tone: 'action' },
  { id: 'c10', page: 302, zh: '重新开始', en: 'Start over', tone: 'action' },
  { id: 'c11', page: 309, zh: '简化它', en: 'Keep it simple', tone: 'action' },
  { id: 'c12', page: 316, zh: '先休息', en: 'Rest first', tone: 'action' },
  { id: 'c13', page: 323, zh: '找人聊聊', en: 'Talk to someone', tone: 'action' },
  { id: 'c14', page: 330, zh: '看清事实', en: 'Face the facts', tone: 'action' },
  { id: 'c15', page: 337, zh: '注意细节', en: 'Watch the details', tone: 'action' },
  { id: 'c16', page: 344, zh: '保留退路', en: 'Keep an exit open', tone: 'action' },
  { id: 'c17', page: 351, zh: '别太认真', en: 'Do not take it too seriously', tone: 'action' },
  { id: 'c18', page: 358, zh: '放慢脚步', en: 'Slow down', tone: 'action' },
  { id: 'c19', page: 365, zh: '专注当下', en: 'Stay in the moment', tone: 'action' },
  { id: 'c20', page: 372, zh: '接受现实', en: 'Accept it', tone: 'action' },

  // ── ki站限定藏书彩蛋（10 页） ──
  {
    id: 's01',
    page: 13,
    zh: '让温柔归还天地，让终章化作序曲',
    en: 'Let gentleness return to the sky; let the finale become a prelude',
    noteZh: 'ki站藏书页 · 愿星炬不熄',
    noteEn: 'Hidden leaf · May the startorch burn',
    tone: 'special',
  },
  {
    id: 's02',
    page: 52,
    zh: '把烦恼折成纸飞机',
    en: 'Fold worries into a paper plane',
    noteZh: 'ki站藏书页 · 飞行雪绒',
    noteEn: 'Hidden leaf · Fleet Snowfluff',
    tone: 'special',
  },
  {
    id: 's03',
    page: 101,
    zh: '先听首歌再决定',
    en: 'Listen to a song first',
    noteZh: 'ki站藏书页 · 晚安电台插页',
    noteEn: 'Hidden leaf · Night Radio bookmark',
    tone: 'special',
  },
  {
    id: 's04',
    page: 143,
    zh: '菲比啾比',
    en: 'Phoebe Chupi',
    noteZh: 'ki站藏书页 · 菲比便笺',
    noteEn: 'Hidden leaf · Phoebe note',
    tone: 'special',
  },
  {
    id: 's05',
    page: 188,
    zh: '你不会独自一人，笑一笑吧',
    en: 'Smile a little—you won’t be alone',
    noteZh: 'ki站藏书页 · 远航星的告别',
    noteEn: 'Hidden leaf · Voyaging Star’s Farewell',
    tone: 'special',
  },
  {
    id: 's06',
    page: 211,
    zh: '吃',
    en: 'Eat',
    noteZh: 'ki站藏书页 · 芋圆子提醒',
    noteEn: 'Hidden leaf · Tarokiki reminder',
    tone: 'special',
  },
  {
    id: 's08',
    page: 277,
    zh: '像夜里不熄的星炬',
    en: 'Like a steady startorch',
    noteZh: 'ki站藏书页 · 愿星炬不熄',
    noteEn: 'Hidden leaf · May the startorch burn',
    tone: 'special',
  },
  {
    id: 's10',
    page: 333,
    zh: '遇见就是小小奇迹',
    en: 'Meeting is a small miracle',
    noteZh: 'ki站藏书页 · 小小奇迹',
    noteEn: 'Hidden leaf · A Small Miracle',
    tone: 'special',
  },
  {
    id: 's11',
    page: 88,
    zh: '菲八',
    en: 'Feiba',
    noteZh: 'ki站藏书页 · 菲八便笺',
    noteEn: 'Hidden leaf · Feiba note',
    tone: 'special',
  },
  {
    id: 's12',
    page: 252,
    zh: '旅途愉快',
    en: 'Bon voyage',
    noteZh: 'ki站藏书页 · 远航星的告别',
    noteEn: 'Hidden leaf · Voyaging Star’s Farewell',
    tone: 'special',
  },
];

export class AnswerDeck {
  private queue: AnswerEntry[] = [];
  private lastId: string | undefined;

  draw(): AnswerEntry {
    if (this.queue.length === 0) {
      const avoid = this.lastId
        ? ANSWER_ENTRIES.find((entry) => entry.id === this.lastId)
        : undefined;
      this.queue = shuffleWithoutRepeat(ANSWER_ENTRIES, avoid);
    }
    const next = this.queue.pop() ?? ANSWER_ENTRIES[0];
    this.lastId = next.id;
    return next;
  }
}

export function formatBookPage(page: number): string {
  return String(page).padStart(3, '0');
}
