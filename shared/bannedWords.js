import { normalizeForWordFilter, normalizePlayerKey } from './playerNameGuard.js';
import { isMissingTableError, readJsonSafe, supabaseFetch } from './supabaseClient.js';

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

const BANNED_WORDS_PAGE_SIZE = 500;
const MAX_BANNED_WORDS = 10000;
const BANNED_WORDS_CACHE_TTL_MS = 30 * 1000;

const bannedWordsCache = {
  key: '',
  value: null,
  fetchedAt: 0,
  inFlight: null,
  inFlightKey: '',
  version: 0,
};

export function invalidateBannedWordsCache() {
  bannedWordsCache.version += 1;
  bannedWordsCache.key = '';
  bannedWordsCache.value = null;
  bannedWordsCache.fetchedAt = 0;
  bannedWordsCache.inFlight = null;
  bannedWordsCache.inFlightKey = '';
}

export async function fetchAllBannedWordsCached(config) {
  const cacheKey = String(config?.url ?? '');
  const now = Date.now();
  if (
    bannedWordsCache.value &&
    bannedWordsCache.key === cacheKey &&
    now - bannedWordsCache.fetchedAt < BANNED_WORDS_CACHE_TTL_MS
  ) {
    return bannedWordsCache.value;
  }
  if (bannedWordsCache.inFlight && bannedWordsCache.inFlightKey === cacheKey) {
    return bannedWordsCache.inFlight;
  }

  const reqVersion = bannedWordsCache.version;
  const requestPromise = fetchAllBannedWords(config)
    .then((result) => {
      if (bannedWordsCache.version === reqVersion) {
        bannedWordsCache.key = cacheKey;
        bannedWordsCache.value = result;
        bannedWordsCache.fetchedAt = Date.now();
      }
      return result;
    })
    .finally(() => {
      if (bannedWordsCache.inFlight === requestPromise) {
        bannedWordsCache.inFlight = null;
        bannedWordsCache.inFlightKey = '';
      }
    });

  bannedWordsCache.inFlight = requestPromise;
  bannedWordsCache.inFlightKey = cacheKey;
  return requestPromise;
}

export async function fetchAllBannedWords(config) {
  const items = [];
  // 按低于 PostgREST 默认 1000 行上限的页大小分页拉取，避免静默截断
  for (let offset = 0; offset < MAX_BANNED_WORDS; offset += BANNED_WORDS_PAGE_SIZE) {
    const res = await supabaseFetch(
      config,
      `/rest/v1/merge_banned_words?select=word,category,exact_only,created_at&order=created_at.desc,word.asc&limit=${BANNED_WORDS_PAGE_SIZE}&offset=${offset}`,
    );
    if (!res.ok) {
      const errBody = await readJsonSafe(res);
      if (offset === 0 && isMissingTableError(res.status, errBody)) {
        return { tableReady: false, items: [] };
      }
      throw new Error(`Supabase banned words query failed: ${res.status}`);
    }
    const rows = await readJsonSafe(res);
    if (!Array.isArray(rows) || rows.length === 0) {
      break;
    }
    for (const row of rows) {
      items.push(mapBannedWordRow(row));
    }
    if (rows.length < BANNED_WORDS_PAGE_SIZE) {
      break;
    }
  }
  return {
    tableReady: true,
    items,
  };
}
