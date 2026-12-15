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

export function resolveRouteTheme(pathname: string): SiteRouteTheme {
  if (isLiveRoute(pathname)) return 'concert';
  if (isNewYearCountdownRoute(pathname)) return 'tools';
  if (isAmbientDarkRoute(pathname)) return 'ambient';
  return 'cream';
}
