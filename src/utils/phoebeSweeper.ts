export type SweeperDifficultyId = 'easy' | 'medium' | 'hard';

export interface SweeperDifficulty {
  id: SweeperDifficultyId;
  rows: number;
  cols: number;
  mines: number;
}

export const SWEEPER_DIFFICULTIES: readonly SweeperDifficulty[] = [
  { id: 'easy', rows: 9, cols: 9, mines: 10 },
  { id: 'medium', rows: 12, cols: 12, mines: 22 },
  { id: 'hard', rows: 16, cols: 16, mines: 40 },
] as const;

export const DEFAULT_DIFFICULTY: SweeperDifficulty = SWEEPER_DIFFICULTIES[0];

export function getSweeperDifficulty(id: SweeperDifficultyId): SweeperDifficulty {
  return SWEEPER_DIFFICULTIES.find((item) => item.id === id) ?? DEFAULT_DIFFICULTY;
}

export type SweeperGameStatus = 'idle' | 'playing' | 'won' | 'lost';

export interface SweeperCell {
  index: number;
  row: number;
  col: number;
  isMine: boolean;
  adjacent: number;
  revealed: boolean;
  flagged: boolean;
  /** 踩到并触发失败的那只菲比 */
  triggered: boolean;
  /** 游戏结束时被错误标旗的普通格 */
  wrongFlag: boolean;
  /** 用于连锁展开或失败揭晓时的轻错峰动画序号 */
  revealOrder: number;
}

export interface SweeperBoard {
  difficulty: SweeperDifficulty;
  cells: SweeperCell[];
  status: SweeperGameStatus;
  minesPlaced: boolean;
  revealedSafeCount: number;
  flaggedCount: number;
  triggeredIndex: number | null;
}

export interface SweeperActionResult {
  board: SweeperBoard;
  changed: boolean;
  revealedCount: number;
  hitMine: boolean;
  won: boolean;
  toggledFlag: boolean;
  chordTriggered: boolean;
}

const NEIGHBOR_OFFSETS: readonly (readonly [number, number])[] = [
  [-1, -1],
  [-1, 0],
  [-1, 1],
  [0, -1],
  [0, 1],
  [1, -1],
  [1, 0],
  [1, 1],
];

export function getNeighborIndices(board: SweeperBoard, index: number): number[] {
  const { rows, cols } = board.difficulty;
  const row = Math.floor(index / cols);
  const col = index % cols;
  const neighbors: number[] = [];

  for (const [dr, dc] of NEIGHBOR_OFFSETS) {
    const nr = row + dr;
    const nc = col + dc;
    if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) {
      neighbors.push(nr * cols + nc);
    }
  }
  return neighbors;
}

export function createSweeperBoard(difficulty: SweeperDifficulty): SweeperBoard {
  const total = difficulty.rows * difficulty.cols;
  const cells: SweeperCell[] = Array.from({ length: total }, (_, index) => ({
    index,
    row: Math.floor(index / difficulty.cols),
    col: index % difficulty.cols,
    isMine: false,
    adjacent: 0,
    revealed: false,
    flagged: false,
    triggered: false,
    wrongFlag: false,
    revealOrder: 0,
  }));

  return {
    difficulty,
    cells,
    status: 'idle',
    minesPlaced: false,
    revealedSafeCount: 0,
    flaggedCount: 0,
    triggeredIndex: null,
  };
}

function cloneBoard(board: SweeperBoard): SweeperBoard {
  return {
    ...board,
    cells: board.cells.map((cell) => ({ ...cell })),
  };
}

/** 首次点击后布雷，确保点击格及周围 3×3 区域安全（雷过密时退回为仅首格安全） */
function placeMinesSafely(board: SweeperBoard, firstIndex: number): void {
  const total = board.cells.length;
  const safeSet = new Set<number>([firstIndex]);
  const neighbors = getNeighborIndices(board, firstIndex);
  if (total - (neighbors.length + 1) >= board.difficulty.mines) {
    for (const n of neighbors) {
      safeSet.add(n);
    }
  }

  const candidates: number[] = [];
  for (let i = 0; i < total; i += 1) {
    if (!safeSet.has(i)) {
      candidates.push(i);
    }
  }

  // Fisher-Yates 洗牌选取雷位
  const mineCount = Math.min(board.difficulty.mines, candidates.length);
  for (let i = 0; i < mineCount; i += 1) {
    const swapIdx = i + Math.floor(Math.random() * (candidates.length - i));
    const tmp = candidates[i];
    candidates[i] = candidates[swapIdx];
    candidates[swapIdx] = tmp;
    board.cells[candidates[i]].isMine = true;
  }

  for (let i = 0; i < total; i += 1) {
    if (board.cells[i].isMine) continue;
    let count = 0;
    for (const n of getNeighborIndices(board, i)) {
      if (board.cells[n].isMine) count += 1;
    }
    board.cells[i].adjacent = count;
  }

  board.minesPlaced = true;
}

function finishLost(board: SweeperBoard, hitIndex: number): void {
  board.status = 'lost';
  board.triggeredIndex = hitIndex;
  const hitRow = board.cells[hitIndex].row;
  const hitCol = board.cells[hitIndex].col;

  for (const cell of board.cells) {
    if (cell.index === hitIndex) {
      cell.revealed = true;
      cell.triggered = true;
      cell.revealOrder = 0;
      continue;
    }
    if (cell.isMine && !cell.flagged) {
      cell.revealed = true;
      const dist = Math.hypot(cell.row - hitRow, cell.col - hitCol);
      cell.revealOrder = Math.min(18, Math.round(dist * 1.4));
    } else if (!cell.isMine && cell.flagged) {
      cell.wrongFlag = true;
    }
  }
}

function checkWin(board: SweeperBoard): boolean {
  const safeTotal = board.cells.length - board.difficulty.mines;
  if (board.revealedSafeCount < safeTotal) return false;

  board.status = 'won';
  let flagged = 0;
  for (const cell of board.cells) {
    if (cell.isMine) {
      cell.flagged = true;
      flagged += 1;
    }
  }
  board.flaggedCount = flagged;
  return true;
}

function floodReveal(board: SweeperBoard, startIndices: number[]): number {
  const queue: Array<{ index: number; depth: number }> = [];
  const visited = new Set<number>();

  for (const idx of startIndices) {
    const cell = board.cells[idx];
    if (!cell || cell.revealed || cell.flagged || cell.isMine) continue;
    visited.add(idx);
    queue.push({ index: idx, depth: 0 });
  }

  let revealedCount = 0;
  let head = 0;
  while (head < queue.length) {
    const { index, depth } = queue[head++];
    const cell = board.cells[index];
    if (cell.revealed || cell.flagged) continue;

    cell.revealed = true;
    cell.revealOrder = Math.min(10, depth);
    board.revealedSafeCount += 1;
    revealedCount += 1;

    if (cell.adjacent === 0) {
      for (const n of getNeighborIndices(board, index)) {
        const nextCell = board.cells[n];
        if (!visited.has(n) && !nextCell.revealed && !nextCell.flagged && !nextCell.isMine) {
          visited.add(n);
          queue.push({ index: n, depth: depth + 1 });
        }
      }
    }
  }

  return revealedCount;
}

function unchangedResult(board: SweeperBoard): SweeperActionResult {
  return {
    board,
    changed: false,
    revealedCount: 0,
    hitMine: false,
    won: false,
    toggledFlag: false,
    chordTriggered: false,
  };
}

export function revealSweeperCell(prev: SweeperBoard, index: number): SweeperActionResult {
  if (prev.status === 'won' || prev.status === 'lost') return unchangedResult(prev);
  const target = prev.cells[index];
  if (!target || target.revealed || target.flagged) return unchangedResult(prev);

  const board = cloneBoard(prev);
  if (!board.minesPlaced) {
    placeMinesSafely(board, index);
    board.status = 'playing';
  }

  const cell = board.cells[index];
  if (cell.isMine) {
    finishLost(board, index);
    return {
      board,
      changed: true,
      revealedCount: 1,
      hitMine: true,
      won: false,
      toggledFlag: false,
      chordTriggered: false,
    };
  }

  const revealedCount = floodReveal(board, [index]);
  const won = checkWin(board);
  return {
    board,
    changed: revealedCount > 0 || won,
    revealedCount,
    hitMine: false,
    won,
    toggledFlag: false,
    chordTriggered: false,
  };
}

export function chordSweeperCell(prev: SweeperBoard, index: number): SweeperActionResult {
  if (prev.status !== 'playing') return unchangedResult(prev);
  const target = prev.cells[index];
  if (!target || !target.revealed || target.adjacent <= 0) return unchangedResult(prev);

  const neighbors = getNeighborIndices(prev, index);
  const flaggedNeighbors = neighbors.reduce((sum, n) => sum + (prev.cells[n].flagged ? 1 : 0), 0);
  if (flaggedNeighbors !== target.adjacent) return unchangedResult(prev);

  const unrevealedTargets = neighbors.filter((n) => {
    const c = prev.cells[n];
    return !c.revealed && !c.flagged;
  });
  if (unrevealedTargets.length === 0) return unchangedResult(prev);

  const board = cloneBoard(prev);
  const mineHit = unrevealedTargets.find((n) => board.cells[n].isMine);
  if (mineHit !== undefined) {
    finishLost(board, mineHit);
    return {
      board,
      changed: true,
      revealedCount: 1,
      hitMine: true,
      won: false,
      toggledFlag: false,
      chordTriggered: true,
    };
  }

  const revealedCount = floodReveal(board, unrevealedTargets);
  const won = checkWin(board);
  return {
    board,
    changed: revealedCount > 0 || won,
    revealedCount,
    hitMine: false,
    won,
    toggledFlag: false,
    chordTriggered: true,
  };
}

export function toggleSweeperFlag(prev: SweeperBoard, index: number): SweeperActionResult {
  if (prev.status === 'won' || prev.status === 'lost') return unchangedResult(prev);
  const target = prev.cells[index];
  if (!target || target.revealed) return unchangedResult(prev);

  const board = cloneBoard(prev);
  const cell = board.cells[index];
  cell.flagged = !cell.flagged;
  board.flaggedCount += cell.flagged ? 1 : -1;

  return {
    board,
    changed: true,
    revealedCount: 0,
    hitMine: false,
    won: false,
    toggledFlag: true,
    chordTriggered: false,
  };
}

const BEST_TIMES_STORAGE_KEY = 'tarokiki-phoebe-sweeper-best-v1';
const MUTE_STORAGE_KEY = 'tarokiki-phoebe-sweeper-muted-v1';

export type SweeperBestTimes = Partial<Record<SweeperDifficultyId, number>>;

export function loadSweeperBestTimes(): SweeperBestTimes {
  try {
    const raw = window.localStorage.getItem(BEST_TIMES_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const record = parsed as Record<string, unknown>;
    const result: SweeperBestTimes = {};
    for (const diff of SWEEPER_DIFFICULTIES) {
      const value = record[diff.id];
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 999) {
        result[diff.id] = Math.floor(value);
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function saveSweeperBestTime(difficultyId: SweeperDifficultyId, seconds: number): SweeperBestTimes {
  const current = loadSweeperBestTimes();
  const clamped = Math.max(0, Math.min(999, Math.floor(seconds)));
  const prev = current[difficultyId];
  if (prev !== undefined && prev <= clamped) return current;

  const next: SweeperBestTimes = { ...current, [difficultyId]: clamped };
  try {
    window.localStorage.setItem(BEST_TIMES_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // 忽略隐私模式或配额导致的存储异常
  }
  return next;
}

export function loadSweeperMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveSweeperMuted(muted: boolean): void {
  try {
    window.localStorage.setItem(MUTE_STORAGE_KEY, muted ? '1' : '0');
  } catch {
    // 忽略隐私模式或配额导致的存储异常
  }
}
