export const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

export const rand = (min: number, max: number): number => min + Math.random() * (max - min);

export const pick = <T,>(items: readonly T[]): T =>
  items[Math.floor(Math.random() * items.length)];

// Fisher-Yates 洗牌，并尽量避免新队列首项与上一项连续重复
export function shuffleWithoutRepeat<T>(items: readonly T[], avoidFirst?: T): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  if (arr.length > 1 && avoidFirst !== undefined && arr[0] === avoidFirst) {
    const swapIdx = 1 + Math.floor(Math.random() * (arr.length - 1));
    [arr[0], arr[swapIdx]] = [arr[swapIdx], arr[0]];
  }
  return arr;
}
