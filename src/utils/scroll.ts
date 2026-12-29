export function forceScrollToTop(): void {
  const root = document.documentElement;
  try {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
  } catch {
    // 兼容 Safari < 15.4 及部分旧版移动端 WebView 不支持 behavior: 'instant'
    const prevBehavior = root.style.scrollBehavior;
    root.style.scrollBehavior = 'auto';
    window.scrollTo(0, 0);
    root.style.scrollBehavior = prevBehavior;
  }
  root.scrollTop = 0;
  document.body.scrollTop = 0;
}

export function scrollByInstant(deltaY: number): void {
  if (deltaY === 0) return;
  try {
    window.scrollBy({ top: deltaY, left: 0, behavior: 'instant' as ScrollBehavior });
  } catch {
    const root = document.documentElement;
    const prevBehavior = root.style.scrollBehavior;
    root.style.scrollBehavior = 'auto';
    window.scrollBy(0, deltaY);
    root.style.scrollBehavior = prevBehavior;
  }
}
