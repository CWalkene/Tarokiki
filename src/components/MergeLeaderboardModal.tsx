import React, { memo, useEffect, useMemo, useState } from 'react';
import { Check, Crown, Loader2, Pencil, RefreshCw, Trophy, X } from 'lucide-react';
import { useLocale } from '../context/LocaleContext';
import {
  MAX_PLAYER_NAME_LENGTH,
  formatLeaderboardRank,
  getDevLeaderboardMode,
  normalizePlayerKey,
  setDevLeaderboardMode,
  validatePlayerName,
  type DevLeaderboardMode,
  type LeaderboardEntry,
  type PlayerNameInvalidReason,
  type PlayerStanding,
} from '../utils/mergeLeaderboard';

export type LeaderboardViewStatus = 'idle' | 'loading' | 'ready' | 'unavailable';

interface LeaderboardPanelProps {
  status: LeaderboardViewStatus;
  entries: LeaderboardEntry[];
  playerName: string;
  playerStanding: PlayerStanding | null;
  onSavePlayerName: (nextName: string) => Promise<PlayerNameInvalidReason | null>;
  onRefresh: () => void;
  onClose?: () => void;
  readOnlyNotice?: string;
  className?: string;
}

const LeaderboardPanelInner: React.FC<LeaderboardPanelProps> = ({
  status,
  entries,
  playerName,
  playerStanding,
  onSavePlayerName,
  onRefresh,
  onClose,
  readOnlyNotice,
  className = '',
}) => {
  const { t } = useLocale();
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(playerName);
  const [nameError, setNameError] = useState<PlayerNameInvalidReason | null>(null);
  const [savingName, setSavingName] = useState(false);
  const [devMode, setDevMode] = useState<DevLeaderboardMode>(() =>
    import.meta.env.DEV ? getDevLeaderboardMode() : 'real',
  );

  const handleToggleDevMode = () => {
    const next: DevLeaderboardMode = devMode === 'real' ? 'mock' : 'real';
    setDevLeaderboardMode(next);
    setDevMode(next);
    onRefresh();
  };

  useEffect(() => {
    setDraftName(playerName);
  }, [playerName]);

  const playerKey = useMemo(() => normalizePlayerKey(playerName), [playerName]);

  const { renderedEntries, inPreviewList } = useMemo(() => {
    let foundSelf = false;
    const items = entries.map((entry, idx) => {
      const key = normalizePlayerKey(entry.displayName);
      const isSelf = Boolean(playerKey) && key === playerKey;
      if (isSelf) foundSelf = true;
      const rank = idx + 1;
      return {
        entry,
        rank,
        listKey: `${key}-${rank}`,
        isSelf,
      };
    });
    return { renderedEntries: items, inPreviewList: foundSelf };
  }, [entries, playerKey]);

  // 仅当玩家不在前 100 列表内时，在底部独立固定展示本人站位
  const externalPinnedSelf = useMemo(
    () =>
      !inPreviewList &&
      playerStanding &&
      (!playerKey || normalizePlayerKey(playerStanding.displayName) === playerKey)
        ? playerStanding
        : null,
    [inPreviewList, playerKey, playerStanding],
  );

  const nameErrorText =
    nameError === 'banned-word'
      ? t.mergeTarokiki.leaderboard.nameBanned
      : nameError === 'spam-link'
        ? t.mergeTarokiki.leaderboard.nameSpamLink
        : nameError === 'too-long'
          ? t.mergeTarokiki.leaderboard.nameTooLong
          : nameError === 'empty'
            ? t.mergeTarokiki.leaderboard.nameInvalid
            : '';

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingName) return;
    const check = validatePlayerName(draftName);
    if (!check.ok) {
      setNameError(check.reason);
      return;
    }
    setSavingName(true);
    setNameError(null);
    const errorReason = await onSavePlayerName(check.name);
    setSavingName(false);
    if (errorReason) {
      setNameError(errorReason);
      return;
    }
    setEditing(false);
  };

  return (
    <div
      className={`glass-card-strong flex flex-col overflow-hidden rounded-[1.75rem] border border-[var(--color-rose)]/40 bg-[rgba(255,251,246,0.92)] shadow-[0_22px_50px_-24px_rgba(148,96,118,0.35)] ${className}`}
    >
      {/* 顶栏 */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--color-rose)]/20 px-4 py-3.5 sm:px-5">
        <div className="flex items-center gap-2">
          <Trophy className="h-4 w-4 text-[#d49a42]" aria-hidden="true" />
          <h2 className="font-display text-base font-semibold text-[var(--color-ink)] sm:text-lg">
            {t.mergeTarokiki.leaderboard.title}
          </h2>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onRefresh}
            disabled={status === 'loading'}
            aria-label={t.mergeTarokiki.leaderboard.refresh}
            title={t.mergeTarokiki.leaderboard.refresh}
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[var(--color-ink-soft)] transition-colors hover:bg-[var(--color-rose)]/15 hover:text-[var(--color-rose-deep)] disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${status === 'loading' ? 'animate-spin' : ''}`}
            />
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label={t.mergeTarokiki.leaderboard.close}
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[var(--color-ink-soft)] transition-colors hover:bg-[var(--color-rose)]/15 hover:text-[var(--color-ink)]"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* 排行榜只读提示（由管理面板动态控制） */}
      {readOnlyNotice && (
        <div className="shrink-0 border-b border-[#e6be73]/40 bg-[#fff8e8] px-4 py-1.5 text-center text-[11px] font-medium text-[#9a6318]">
          {readOnlyNotice}
        </div>
      )}

      {/* 当前昵称栏 */}
      <div className="shrink-0 border-b border-[var(--color-rose)]/15 bg-[rgba(255,246,240,0.72)] px-4 py-2 sm:px-5">
        {editing ? (
          <form onSubmit={handleSaveName} className="space-y-1">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={draftName}
                maxLength={MAX_PLAYER_NAME_LENGTH}
                disabled={savingName}
                autoFocus
                onChange={(e) => {
                  setDraftName(e.target.value);
                  if (nameError) setNameError(null);
                }}
                placeholder={t.mergeTarokiki.leaderboard.namePlaceholder}
                aria-label={t.mergeTarokiki.leaderboard.namePlaceholder}
                className={`min-w-0 flex-1 rounded-full border bg-white/90 px-3 py-1 text-xs text-[var(--color-ink)] outline-none transition-colors focus:border-[var(--color-rose)] disabled:opacity-60 ${
                  nameError ? 'border-[#d94a6c]' : 'border-[var(--color-rose)]/35'
                }`}
              />
              <button
                type="submit"
                disabled={savingName}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full bg-[linear-gradient(135deg,#e8a4bd_0%,#c97595_100%)] px-2.5 py-1 text-xs font-medium text-white shadow-sm disabled:opacity-60"
              >
                {savingName ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Check className="h-3 w-3" />
                )}
                <span>{t.mergeTarokiki.leaderboard.saveName}</span>
              </button>
            </div>
            {nameErrorText && (
              <p className="px-1 text-[11px] text-[#c93f62]">{nameErrorText}</p>
            )}
          </form>
        ) : (
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="min-w-0 truncate text-[var(--color-ink-soft)]">
              {playerName
                ? t.mergeTarokiki.leaderboard.currentPlayer(playerName)
                : t.mergeTarokiki.leaderboard.noPlayerYet}
            </span>
            <button
              type="button"
              onClick={() => {
                setDraftName(playerName);
                setNameError(null);
                setEditing(true);
              }}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-[var(--color-rose-deep)] transition-colors hover:bg-[var(--color-rose)]/15"
            >
              <Pencil className="h-3 w-3" />
              <span>
                {playerName
                  ? t.mergeTarokiki.leaderboard.editName
                  : t.mergeTarokiki.leaderboard.setName}
              </span>
            </button>
          </div>
        )}
      </div>

      {/* 榜单预览滚动区 */}
      <div className="min-h-0 flex-1 overflow-y-auto px-3.5">
        {status === 'loading' && entries.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-12 text-xs text-[var(--color-ink-soft)]">
            <Loader2 className="h-5 w-5 animate-spin text-[var(--color-rose-deep)]" />
            <span>{t.mergeTarokiki.leaderboard.loading}</span>
          </div>
        ) : status === 'unavailable' ? (
          <div className="my-3 rounded-2xl border border-dashed border-[var(--color-rose)]/35 bg-[rgba(255,248,244,0.8)] px-4 py-8 text-center">
            <p className="text-sm font-medium text-[var(--color-ink)]">
              {t.mergeTarokiki.leaderboard.unavailableTitle}
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--color-ink-soft)]">
              {t.mergeTarokiki.leaderboard.unavailableDesc}
            </p>
          </div>
        ) : entries.length === 0 ? (
          <div className="my-3 rounded-2xl border border-dashed border-[var(--color-rose)]/35 bg-[rgba(255,248,244,0.8)] px-4 py-8 text-center text-xs text-[var(--color-ink-soft)]">
            {t.mergeTarokiki.leaderboard.empty}
          </div>
        ) : (
          <ol className="space-y-1.5 py-3">
            {renderedEntries.map(({ entry, rank, listKey, isSelf }, idx) => {
              const badgeClass =
                rank === 1
                  ? 'bg-[#fff2cf] text-[#b5741a] border-[#e6be73]/70'
                  : rank === 2
                    ? 'bg-[#f1eff3] text-[#66606b] border-[#d3ced8]'
                    : rank === 3
                      ? 'bg-[#faeadd] text-[#a06238] border-[#e2be9e]'
                      : 'bg-transparent text-[var(--color-ink-soft)] border-transparent';
              return (
                <li
                  key={listKey}
                  style={
                    isSelf
                      ? undefined
                      : ({ '--page-rise-delay': `${40 + Math.min(idx, 12) * 45}ms` } as React.CSSProperties)
                  }
                  className={`flex items-center gap-2.5 rounded-2xl border px-2.5 py-2 text-sm transition-colors ${
                    isSelf
                      ? // 双向原生 sticky 直接复用同一行，滚到原位时逐帧无缝卡回列表；6px 外圈遮住上下边缘避免圆角漏字
                        'sticky top-1.5 bottom-1.5 z-10 border-[var(--color-rose)]/55 bg-[#fdf0f4] shadow-[0_0_0_6px_rgba(255,251,246,0.97),0_8px_18px_-14px_rgba(148,96,118,0.42)]'
                      : 'page-rise border-transparent bg-[rgba(255,255,255,0.62)]'
                  }`}
                >
                  <span
                    className={`font-countdown-num inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full border px-1 text-xs font-semibold tabular-nums whitespace-nowrap ${badgeClass}`}
                  >
                    {rank === 1 ? <Crown className="h-3.5 w-3.5" aria-hidden="true" /> : rank}
                  </span>
                  <bdi className="min-w-0 flex-1 truncate text-[13px] font-medium text-[var(--color-ink)]">
                    {entry.displayName}
                  </bdi>
                  {isSelf && (
                    <span className="shrink-0 rounded-full bg-white/85 px-1.5 py-0.5 text-[10px] font-medium text-[var(--color-rose-deep)]">
                      {t.mergeTarokiki.leaderboard.youBadge}
                    </span>
                  )}
                  <span className="font-countdown-num shrink-0 text-[15px] font-semibold tabular-nums text-[var(--color-rose-deep)]">
                    {entry.score}
                  </span>
                </li>
              );
            })}
          </ol>
        )}
      </div>

      {/* 玩家不在当前榜单窗口内时，固定在底部展示本人名次与分数 */}
      {externalPinnedSelf && (
        <div className="shrink-0 border-t border-[var(--color-rose)]/25 bg-[rgba(255,244,248,0.88)] px-3.5 py-2.5">
          <div className="flex items-center gap-2.5 rounded-2xl border border-[var(--color-rose)]/50 bg-white/75 px-2.5 py-2 text-sm">
            <span className="font-countdown-num inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-[rgba(232,164,189,0.25)] px-1 text-[11px] font-semibold tabular-nums whitespace-nowrap text-[var(--color-rose-deep)]">
              {formatLeaderboardRank(externalPinnedSelf.rank)}
            </span>
            <bdi className="min-w-0 flex-1 truncate text-[13px] font-medium text-[var(--color-ink)]">
              {externalPinnedSelf.displayName}
            </bdi>
            <span className="shrink-0 rounded-full bg-[rgba(232,164,189,0.2)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--color-rose-deep)]">
              {t.mergeTarokiki.leaderboard.youBadge}
            </span>
            <span className="font-countdown-num shrink-0 text-[15px] font-semibold tabular-nums text-[var(--color-rose-deep)]">
              {externalPinnedSelf.score}
            </span>
          </div>
        </div>
      )}

      {/* 底部规则提示 */}
      <div className="shrink-0 border-t border-[var(--color-rose)]/15 px-4 py-2 text-center text-[11px] text-[var(--color-ink-soft)]">
        <p>{t.mergeTarokiki.leaderboard.ruleNote}</p>
        {import.meta.env.DEV && (
          <button
            type="button"
            onClick={handleToggleDevMode}
            className="mt-1.5 inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-dashed border-[var(--color-rose)]/45 bg-white/75 px-2.5 py-0.5 text-[10px] font-medium text-[var(--color-rose-deep)] transition-colors hover:bg-[var(--color-rose)]/12"
          >
            <span>DEV</span>
            <span>{devMode === 'real' ? '当前：真实接口（点此切占位）' : '当前：占位数据（点此切真实）'}</span>
          </button>
        )}
      </div>
    </div>
  );
};

export const LeaderboardPanel = memo(LeaderboardPanelInner);

interface MergeLeaderboardModalProps {
  open: boolean;
  onClose: () => void;
  status: LeaderboardViewStatus;
  entries: LeaderboardEntry[];
  playerName: string;
  playerStanding: PlayerStanding | null;
  onSavePlayerName: (nextName: string) => Promise<PlayerNameInvalidReason | null>;
  onRefresh: () => void;
  readOnlyNotice?: string;
}

const RISE_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';
const OPEN_DURATION_MS = 380;
const CLOSE_DURATION_MS = 260;

export const MergeLeaderboardModal: React.FC<MergeLeaderboardModalProps> = ({
  open,
  onClose,
  status,
  entries,
  playerName,
  playerStanding,
  onSavePlayerName,
  onRefresh,
  readOnlyNotice,
}) => {
  const { t } = useLocale();
  const [mounted, setMounted] = useState(open);
  const overlayRef = React.useRef<HTMLDivElement | null>(null);
  const dialogRef = React.useRef<HTMLDivElement | null>(null);
  const animSeqRef = React.useRef(0);

  useEffect(() => {
    if (open) {
      setMounted(true);
    }
  }, [open]);

  // 复用站点 page-rise 同款淡入上浮 / 下沉淡出动画
  useEffect(() => {
    if (!mounted) return;
    const overlay = overlayRef.current;
    const dialog = dialogRef.current;
    if (!overlay || !dialog) return;

    const seq = ++animSeqRef.current;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || typeof dialog.animate !== 'function') {
      if (!open) setMounted(false);
      return;
    }

    const overlayAnim = overlay.animate(
      open ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0 }],
      {
        duration: open ? 260 : CLOSE_DURATION_MS,
        easing: RISE_EASING,
        fill: 'forwards',
      },
    );

    const dialogAnim = dialog.animate(
      open
        ? [
            { opacity: 0, translate: '0 14px' },
            { opacity: 1, translate: '0 0' },
          ]
        : [
            { opacity: 1, translate: '0 0' },
            { opacity: 0, translate: '0 14px' },
          ],
      {
        duration: open ? OPEN_DURATION_MS : CLOSE_DURATION_MS,
        easing: RISE_EASING,
        fill: 'forwards',
      },
    );

    dialogAnim.finished
      .then(() => {
        if (animSeqRef.current !== seq) return;
        if (open) {
          overlay.style.opacity = '';
          dialog.style.opacity = '';
          dialog.style.translate = '';
        } else {
          setMounted(false);
        }
      })
      .catch(() => {
        // 动画被快速切换打断时忽略
      });

    return () => {
      overlayAnim.cancel();
      dialogAnim.cancel();
    };
  }, [mounted, open]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!mounted) return null;

  return (
    <div
      ref={overlayRef}
      className={`fixed inset-0 z-50 flex items-center justify-center bg-[rgba(74,52,56,0.28)] p-4 backdrop-blur-[4px] ${
        open ? '' : 'pointer-events-none'
      }`}
      onClick={onClose}
      role="presentation"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={t.mergeTarokiki.leaderboard.title}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[392px]"
      >
        <LeaderboardPanel
          status={status}
          entries={entries}
          playerName={playerName}
          playerStanding={playerStanding}
          onSavePlayerName={onSavePlayerName}
          onRefresh={onRefresh}
          onClose={onClose}
          readOnlyNotice={readOnlyNotice}
          className="max-h-[min(82dvh,600px)] bg-[rgba(255,251,246,0.97)] shadow-[0_28px_64px_-24px_rgba(74,52,56,0.38)]"
        />
      </div>
    </div>
  );
};
