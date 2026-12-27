const BEST_SCORE_STORAGE_KEY = 'tarokiki-pinball-best-v1';
const MUTED_STORAGE_KEY = 'tarokiki-pinball-muted-v1';

export function loadPinballBestScore(): number {
  try {
    const raw = window.localStorage.getItem(BEST_SCORE_STORAGE_KEY);
    const num = raw ? Number.parseInt(raw, 10) : 0;
    return Number.isFinite(num) && num > 0 ? num : 0;
  } catch {
    return 0;
  }
}

export function savePinballBestScore(score: number): void {
  try {
    window.localStorage.setItem(BEST_SCORE_STORAGE_KEY, String(Math.max(0, Math.floor(score))));
  } catch {
    // 忽略隐私模式或配额限制
  }
}

export function loadPinballMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function savePinballMuted(muted: boolean): void {
  try {
    window.localStorage.setItem(MUTED_STORAGE_KEY, muted ? '1' : '0');
  } catch {
    // 忽略存储限制
  }
}
