export interface BannedWordRow {
  word?: unknown;
  category?: unknown;
  exact_only?: unknown;
  created_at?: unknown;
}

export interface BannedWordItem {
  word: string;
  category: string;
  exactOnly: boolean;
  createdAt?: string;
}

export interface MatchedBannedWord {
  word: string;
  category: string;
  exactOnly: boolean;
}

export function cleanWord(raw: string): string;
export function mapBannedWordRow(row: BannedWordRow): Required<BannedWordItem>;
export function matchBannedWords(
  displayName: string,
  bannedWords: readonly BannedWordItem[],
  normalizeFn?: (name: string) => string,
): MatchedBannedWord[];
