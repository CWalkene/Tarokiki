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
export function matchBannedWords(
  displayName: string,
  bannedWords: readonly BannedWordItem[],
  normalizeFn?: (name: string) => string,
): MatchedBannedWord[];
