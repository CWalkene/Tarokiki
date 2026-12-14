export interface IdleDeadlineLike {
  timeRemaining: () => number;
}

type WindowWithIdleCallback = Window & {
  requestIdleCallback?: (
    cb: (deadline: IdleDeadlineLike) => void,
    opts?: { timeout: number },
  ) => number;
  cancelIdleCallback?: (id: number) => void;
};

export function scheduleIdleTask(
  task: (deadline?: IdleDeadlineLike) => void,
  options?: { timeout?: number; fallbackDelayMs?: number },
): () => void {
  const win = window as WindowWithIdleCallback;
  if (typeof win.requestIdleCallback === 'function') {
    const id = win.requestIdleCallback((deadline) => task(deadline), {
      timeout: options?.timeout ?? 1200,
    });
    return () => {
      win.cancelIdleCallback?.(id);
    };
  }
  const timerId = window.setTimeout(() => task(), options?.fallbackDelayMs ?? 32);
  return () => {
    window.clearTimeout(timerId);
  };
}
