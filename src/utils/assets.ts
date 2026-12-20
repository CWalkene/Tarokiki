/**
 * 统一解析本地静态资源路径，兼容 GitHub Pages 根路径 '/' 与子路径 '/repo/' 部署。
 */
export function resolveAsset(path: string): string {
  if (!path) return '';
  if (/^(https?:)?\/\//i.test(path) || path.startsWith('data:') || path.startsWith('blob:')) {
    return path;
  }
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const normalizedPath = path.replace(/^\/+/, '');
  return `${normalizedBase}${normalizedPath}`;
}

export function formatTime(seconds: number, options?: { padMinutes?: boolean }): string {
  const padMinutes = options?.padMinutes ?? false;
  if (!Number.isFinite(seconds) || seconds < 0) return padMinutes ? '00:00' : '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  const minText = padMinutes ? String(mins).padStart(2, '0') : String(mins);
  return `${minText}:${secs.toString().padStart(2, '0')}`;
}
