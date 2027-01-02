import * as OpenCC from 'opencc-js/t2cn';
import { matchBannedWords } from '../domain/bannedWords.js';
import { normalizeForWordFilter } from '../domain/playerNameGuard.js';

const twToCn = OpenCC.Converter({ from: 'tw', to: 'cn' });
const hkToCn = OpenCC.Converter({ from: 'hk', to: 'cn' });

// 仅在服务端边缘函数加载 OpenCC 词典，避免繁简转换表进入前端打包体积
export function normalizeForServerWordFilter(name) {
  const base = normalizeForWordFilter(name);
  if (!base) return '';
  return hkToCn(twToCn(base));
}

export function matchBannedWordsServer(displayName, bannedWords) {
  return matchBannedWords(displayName, bannedWords, normalizeForServerWordFilter);
}
