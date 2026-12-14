export interface ViewportSize {
  vw: number;
  vh: number;
}

export function getViewportSize(): ViewportSize {
  if (typeof window === 'undefined') {
    return { vw: 1280, vh: 800 };
  }
  const vv = window.visualViewport;
  // 仅在未发生双指缩放时采用 visualViewport，适配移动端地址栏显隐而不受缩放干扰
  if (vv && vv.scale <= 1.05) {
    return {
      vw: Math.round(vv.width),
      vh: Math.round(vv.height),
    };
  }
  return {
    vw: Math.round(window.innerWidth),
    vh: Math.round(window.innerHeight),
  };
}
