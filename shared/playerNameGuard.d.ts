export const MAX_PLAYER_NAME_LENGTH: number;

export type PlayerNameInvalidReason = 'empty' | 'too-long' | 'banned-word' | 'spam-link';

export type PlayerNameValidationResult =
  | { ok: true; name: string; normalizedKey: string }
  | { ok: false; reason: PlayerNameInvalidReason };

export interface ValidatePlayerNameOptions {
  hasBannedWord?: (compact: string, lower: string) => boolean;
}

export function sanitizePlayerName(raw: string): string;
export function normalizePlayerKey(name: string): string;
export function normalizeForWordFilter(name: string): string;
export function validatePlayerName(
  raw: string,
  options?: ValidatePlayerNameOptions,
): PlayerNameValidationResult;
