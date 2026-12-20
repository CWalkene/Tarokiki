import { normalizeForWordFilter, normalizePlayerKey } from './playerNameGuard.js';
import { isMissingTableError, supabaseFetch } from './supabaseClient.js';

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

export function matchBannedWords(displayName, bannedWords) {
  const normalizedKey = normalizePlayerKey(displayName);
  const compact = normalizeForWordFilter(displayName);
  const matched = [];
  for (const item of bannedWords) {
    const word = cleanWord(item.word);
    if (!word) continue;
    const compactWord = normalizeForWordFilter(word);
    if (!compactWord) continue;
    if (item.exactOnly) {
      if (compact === compactWord || normalizedKey === word) {
        matched.push({ word: item.word, category: item.category, exactOnly: true });
      }
    } else if (compact.includes(compactWord) || normalizedKey.includes(word)) {
      matched.push({ word: item.word, category: item.category, exactOnly: false });
    }
  }
  return matched;
}

export async function fetchAllBannedWords(config) {
  const res = await supabaseFetch(
    config,
    '/rest/v1/merge_banned_words?select=word,category,exact_only,created_at&order=created_at.desc,word.asc&limit=5000',
  );
  if (!res.ok) {
    let errBody = null;
    try {
      errBody = await res.json();
    } catch {
      errBody = null;
    }
    if (isMissingTableError(res.status, errBody)) {
      return { tableReady: false, items: [] };
    }
    throw new Error(`Supabase banned words query failed: ${res.status}`);
  }
  const rows = await res.json();
  return {
    tableReady: true,
    items: Array.isArray(rows) ? rows.map(mapBannedWordRow) : [],
  };
}
