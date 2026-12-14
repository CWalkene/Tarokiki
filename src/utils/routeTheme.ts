export type SiteRouteTheme = 'cream' | 'concert' | 'tools';

export function isLiveRoute(pathname: string): boolean {
  return pathname === '/live' || pathname.startsWith('/live/');
}

export function isNewYearCountdownRoute(pathname: string): boolean {
  return pathname === '/tools/new-year-2027' || pathname.startsWith('/tools/new-year-2027/');
}

export function resolveRouteTheme(pathname: string): SiteRouteTheme {
  if (isLiveRoute(pathname)) return 'concert';
  if (isNewYearCountdownRoute(pathname)) return 'tools';
  return 'cream';
}
