import { normalizeForWordFilter, normalizePlayerKey } from './playerNameGuard.js';

export function cleanWord(raw) {
  if (typeof raw !== 'string') return '';
  return raw.normalize('NFKC').trim().toLowerCase().slice(0, 64);
}

export function mapBannedWordRow(row) {
  return {
    word: String(row.word ?? ''),
    category: String(row.category ?? 'general'),
    exactOnly: Boolean(row.exact_only),
    createdAt: row.created_at ? String(row.created_at) : '',
  };
}

export function matchBannedWords(displayName, bannedWords, normalizeFn = normalizeForWordFilter) {
  const normalizedKey = normalizePlayerKey(displayName);
  const compact = normalizeFn(displayName);
  const matched = [];
  for (const item of bannedWords) {
    const word = cleanWord(item.word);
    if (!word) continue;
    const compactWord = normalizeFn(word);
    if (item.exactOnly) {
      if ((compactWord && compact === compactWord) || normalizedKey === word) {
        matched.push({ word: item.word, category: item.category, exactOnly: true });
      }
    } else if ((compactWord && compact.includes(compactWord)) || normalizedKey.includes(word)) {
      matched.push({ word: item.word, category: item.category, exactOnly: false });
    }
  }
  return matched;
}
