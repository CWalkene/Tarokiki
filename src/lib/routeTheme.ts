export type SiteRouteTheme = 'cream' | 'concert' | 'tools' | 'ambient';

export function isLiveRoute(pathname: string): boolean {
  return pathname === '/live' || pathname.startsWith('/live/');
}

export function isNewYearCountdownRoute(pathname: string): boolean {
  return pathname === '/tools/new-year-2027' || pathname.startsWith('/tools/new-year-2027/');
}

export function isAmbientNoiseRoute(pathname: string): boolean {
  return pathname === '/tools/ambient-noise' || pathname.startsWith('/tools/ambient-noise/');
}

export function isRadixLabRoute(pathname: string): boolean {
  return pathname === '/tools/radix-lab' || pathname.startsWith('/tools/radix-lab/');
}

export function isAmbientDarkRoute(pathname: string): boolean {
  return isAmbientNoiseRoute(pathname) || isRadixLabRoute(pathname);
}

export function isPomodoroRoute(pathname: string): boolean {
  return pathname === '/tools/feiba-pomodoro' || pathname.startsWith('/tools/feiba-pomodoro/');
}

export function isPinballRoute(pathname: string): boolean {
  return pathname === '/tools/phoebe-pinball' || pathname.startsWith('/tools/phoebe-pinball/');
}

export function isGameRoute(pathname: string): boolean {
  return (
    pathname === '/tools/merge-tarokiki' ||
    pathname.startsWith('/tools/merge-tarokiki/') ||
    pathname === '/tools/phoebe-sweeper' ||
    pathname.startsWith('/tools/phoebe-sweeper/') ||
    isPinballRoute(pathname)
  );
}

export function resolveRouteTheme(pathname: string): SiteRouteTheme {
  if (isLiveRoute(pathname)) return 'concert';
  if (isNewYearCountdownRoute(pathname)) return 'tools';
  if (isAmbientDarkRoute(pathname)) return 'ambient';
  return 'cream';
}

const DARK_ROUTE_THEME_CLASSES = ['theme-concert', 'theme-tools', 'theme-ambient'] as const;

export function applyRouteThemeClass(theme: SiteRouteTheme): void {
  const { classList } = document.documentElement;
  classList.toggle('theme-concert', theme === 'concert');
  classList.toggle('theme-tools', theme === 'tools');
  classList.toggle('theme-ambient', theme === 'ambient');
}

export function clearRouteThemeClasses(): void {
  document.documentElement.classList.remove(...DARK_ROUTE_THEME_CLASSES);
}

export function hasDarkRouteThemeClass(): boolean {
  const { classList } = document.documentElement;
  return DARK_ROUTE_THEME_CLASSES.some((name) => classList.contains(name));
}
