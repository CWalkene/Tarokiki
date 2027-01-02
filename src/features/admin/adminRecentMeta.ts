import type { AdminLeaderboardBoardId } from '../../services/adminApi';

export interface RecentBoardMeta {
  label: string;
  badgeClass: string;
  isSweeper: boolean;
}

export const RECENT_BOARD_META: Record<AdminLeaderboardBoardId, RecentBoardMeta> = {
  merge: {
    label: '芋圆子',
    badgeClass: 'bg-[#fdf0f4] text-[#a94d6f]',
    isSweeper: false,
  },
  'sweeper:easy': {
    label: '扫雷 9×9',
    badgeClass: 'bg-[#eef6fb] text-[#2f6682]',
    isSweeper: true,
  },
  'sweeper:medium': {
    label: '扫雷 12×12',
    badgeClass: 'bg-[#f1effa] text-[#5c4f8f]',
    isSweeper: true,
  },
  'sweeper:hard': {
    label: '扫雷 16×16',
    badgeClass: 'bg-[#fff4ea] text-[#9b5b22]',
    isSweeper: true,
  },
  pinball: {
    label: 'ki维弹球',
    badgeClass: 'bg-[#fef6e4] text-[#9a6318]',
    isSweeper: false,
  },
};

export function formatRecentScore(board: AdminLeaderboardBoardId, score: number): string {
  const meta = RECENT_BOARD_META[board] ?? RECENT_BOARD_META.merge;
  return meta.isSweeper ? `${score}s` : `${score.toLocaleString('zh-CN')} 分`;
}

export function formatRelativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '—';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return '刚刚';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
  if (diffSec < 7 * 86400) return `${Math.floor(diffSec / 86400)} 天前`;
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export function formatActivityRelativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '—';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return '刚刚';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
  const diffDays = Math.floor(diffSec / 86400);
  if (diffDays < 30) return `${diffDays} 天前`;
  if (diffDays < 365) return `${Math.floor(diffDays / 30)} 个月前`;
  return `${Math.floor(diffDays / 365)} 年前`;
}

export function formatCompactDateTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '—';
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  const time = `${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return d.getFullYear() === new Date().getFullYear() ? time : `${d.getFullYear()}/${time}`;
}

export function formatFullDateTime(iso: string): string | undefined {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return undefined;
  return new Date(ts).toLocaleString('zh-CN');
}
