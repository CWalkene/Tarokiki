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
