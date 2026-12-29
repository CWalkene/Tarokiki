export const MAX_PLAYER_NAME_LENGTH = 16;

// 去掉不可见控制字符、零宽空格与双向文本控制符，保留 ZWJ（\u200d）避免拆分复合 Emoji
const INVISIBLE_CHAR_RE =
  /[\u0000-\u001f\u007f-\u009f\u00ad\u034f\u115f\u1160\u180e\u200b\u200c\u200e\u200f\u202a-\u202e\u2060-\u206f\u2800\u3164\ufeff\uffa0]/g;
// 匹配规范化时移除 ZWJ 与变体选择符，防止拆分字符或混入不可见选择符绕过检测与去重
const FILTER_ZERO_WIDTH_RE = /[\u200d\ufe0e\ufe0f]/g;

// 规范化匹配时移除常见分隔符号，便于服务端词库拦截拆分变体
const OBFUSCATION_STRIP_RE =
  /[\s._\-*~`!@#$%^&()+=[\]{}|\\;:'",<>/?·，。！？、；：（）【】「」『』《》—…]+/g;

// 拦截明显外链、域名引流与联系方式广告（兼容全角/中文句号与常见谐音）
const SPAM_LINK_RE =
  /(https?:\/\/|www[.。]|\b[a-z0-9-]+\s*[.。]\s*(com|cn|net|org|top|vip|xyz|cc|tv|me|io|app)(?![a-z0-9])|t[.。]me\/|(?:qq|扣扣|企鹅|球球)\s*群|(?:^|[^a-z])(?:qq|q|扣扣|企鹅|球球)\s*群?\s*[:：]?\s*\d{5,}|(?:加|进)\s*群\s*[:：]?\s*\d{5,}|群\s*号\s*[:：]?\s*\d{5,}|加\s*vx|加\s*v\s*[:：]?|加\s*微|vx\s*[:：]|wx\s*[:：]|微\s*[:：]|微信号|微信\s*[:：]|v\s*[信芯]|威\s*信|围\s*信|徽\s*信|扣扣群)/i;

const KEYCAP_MARK_RE = /\u20e3/g;
const DIGIT_SEPARATOR_RE = /(\d)[\s._\-*~+|/\\·,，、。；：()（）【】「」『』\[\]{}<>《》]+(?=\d)/g;

// 中文数字与圆圈数字转阿拉伯数字，拦截 "一二三四五六七八九" / "①②③④⑤⑥⑦⑧⑨" 类群号变体
const DIGIT_CHAR_MAP = {
  零: '0',
  〇: '0',
  壹: '1',
  一: '1',
  贰: '2',
  二: '2',
  叁: '3',
  三: '3',
  肆: '4',
  四: '4',
  伍: '5',
  五: '5',
  陆: '6',
  六: '6',
  柒: '7',
  七: '7',
  捌: '8',
  八: '8',
  玖: '9',
  九: '9',
  '⓪': '0',
  '①': '1',
  '②': '2',
  '③': '3',
  '④': '4',
  '⑤': '5',
  '⑥': '6',
  '⑦': '7',
  '⑧': '8',
  '⑨': '9',
};

const VALID_DATE_RE = /^(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$/;
const SAFE_NUMERIC_MEMES = new Set(['5201314', '1314520']);
const CN_MOBILE_RE = /^1[3-9]\d{9}$/;

function mapDigitsForContactCheck(normalizedKey) {
  let mapped = '';
  for (const ch of normalizedKey.replace(KEYCAP_MARK_RE, '')) {
    mapped += DIGIT_CHAR_MAP[ch] ?? ch;
  }
  // 去掉数字间的常见分隔符号，防止 "123 456 789" / "846*914*128" / "(123)456789" 拆分绕过
  return mapped.replace(DIGIT_SEPARATOR_RE, '$1');
}

function hasContactNumber(compactDigits) {
  const runs = compactDigits.match(/\d{6,}/g);
  if (!runs) return false;

  for (const run of runs) {
    if (CN_MOBILE_RE.test(run)) return true;
    // 放行纯重复数字（如 666666 / 888888）、常见数字梗及合法 YYYYMMDD 日期
    if (/^(\d)\1+$/.test(run)) continue;
    if (SAFE_NUMERIC_MEMES.has(run)) continue;
    if (VALID_DATE_RE.test(run)) continue;
    return true;
  }
  return false;
}

// 展示名保留原始全角/颜文字字符（不做 NFKC），避免破坏 (｡•ㅅ•｡)、(*￣3) 等可爱符号
export function sanitizePlayerName(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw
    .replace(INVISIBLE_CHAR_RE, '')
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(cleaned).slice(0, MAX_PLAYER_NAME_LENGTH).join('');
}

export function normalizePlayerKey(name) {
  return sanitizePlayerName(name)
    .normalize('NFKC')
    .replace(FILTER_ZERO_WIDTH_RE, '')
    .toLowerCase();
}

// 同形字母（西里尔/希腊小写） -> 拉丁字母映射，仅用于敏感词匹配归一化，不修改展示名与排行榜主键；完整繁简转换在服务端 serverWordFilter.js 执行
const FILTER_CHAR_MAP = {
  а: 'a', в: 'b', с: 'c', е: 'e', н: 'h', і: 'i', ј: 'j', к: 'k',
  м: 'm', о: 'o', р: 'p', ѕ: 's', т: 't', у: 'y', х: 'x', ӏ: 'l',
  ԁ: 'd', ɡ: 'g',
  α: 'a', β: 'b', ε: 'e', ι: 'i', κ: 'k', μ: 'm', ν: 'v', ο: 'o',
  ρ: 'p', τ: 't', υ: 'u', χ: 'x',
};

function mapFilterChars(str) {
  let out = '';
  for (const ch of str) {
    out += FILTER_CHAR_MAP[ch] ?? ch;
  }
  return out;
}

export function normalizeForWordFilter(name) {
  return mapFilterChars(normalizePlayerKey(name).replace(OBFUSCATION_STRIP_RE, ''));
}

/**
 * 校验昵称是否可用（前后端共用，仅执行轻量格式与外链校验；敏感词过滤由服务端数据库词表负责）。
 */
export function validatePlayerName(raw) {
  if (typeof raw === 'string' && raw.length > 512) {
    return { ok: false, reason: 'too-long' };
  }

  const name = sanitizePlayerName(raw);
  if (!name) {
    return { ok: false, reason: 'empty' };
  }

  if (
    typeof raw === 'string' &&
    Array.from(raw.replace(INVISIBLE_CHAR_RE, '').replace(/\s+/g, ' ').trim()).length >
      MAX_PLAYER_NAME_LENGTH
  ) {
    return { ok: false, reason: 'too-long' };
  }

  const normalizedKey = normalizePlayerKey(name);
  if (!normalizedKey) {
    return { ok: false, reason: 'empty' };
  }
  const compactDigits = mapDigitsForContactCheck(normalizedKey);
  if (
    SPAM_LINK_RE.test(normalizedKey) ||
    SPAM_LINK_RE.test(compactDigits) ||
    hasContactNumber(compactDigits)
  ) {
    return { ok: false, reason: 'spam-link' };
  }

  return {
    ok: true,
    name,
    normalizedKey,
  };
}
