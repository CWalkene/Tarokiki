import React, { memo, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, Crown, Loader2, Pencil, RefreshCw, Trophy, X } from 'lucide-react';
import { useLocale } from '../../context/LocaleContext';
import {
  useAnimatedMount,
  useModalDialogLightDismiss,
  useModalDialogSync,
} from '../../hooks/useOverlay';
import {
  LEADERBOARD_SELF_BADGE_CLASS,
  buildPlayerTagMap,
  getExternalPinnedRowClass,
  getLeaderboardRowClass,
  getPlayerNameErrorText,
  type LeaderboardViewStatus,
} from '../../services/leaderboard/shared';
import { LeaderboardPlayerTagBadge } from '../../components/ui/LeaderboardPlayerTagBadge';
import { useSiteConfig } from '../../services/siteConfig';
import {
  MAX_PLAYER_NAME_LENGTH,
  formatLeaderboardRank,
  getDevLeaderboardMode,
  normalizePlayerKey,
  setDevLeaderboardMode,
  validatePlayerName,
  type DevLeaderboardMode,
  type PlayerNameInvalidReason,
  type SweeperLeaderboardEntry,
  type SweeperPlayerStanding,
} from './sweeperLeaderboard';
import { SWEEPER_DIFFICULTIES, type SweeperDifficultyId } from './phoebeSweeper';

interface SweeperLeaderboardPanelProps {
  difficulty: SweeperDifficultyId;
  /** 仅在弹窗模式传入，用于竖屏/窄屏下在榜内自由切换查看各难度排行 */
  onSelectDifficulty?: (next: SweeperDifficultyId) => void;
  status: LeaderboardViewStatus;
  entries: SweeperLeaderboardEntry[];
  playerName: string;
  playerStanding: SweeperPlayerStanding | null;
  onSavePlayerName: (nextName: string) => Promise<PlayerNameInvalidReason | null>;
  onRefresh: () => void;
  onClose?: () => void;
  readOnlyNotice?: string;
  className?: string;
}

const SweeperLeaderboardPanelInner: React.FC<SweeperLeaderboardPanelProps> = ({
  difficulty,
  onSelectDifficulty,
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
  const { locale, t } = useLocale();
  const siteConfig = useSiteConfig();
  const nameInputId = useId();
  const nameErrorId = useId();
  const lb = t.phoebeSweeper.leaderboard;
  const nameMessages = t.mergeTarokiki.leaderboard;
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
  const playerTagMap = useMemo(
    () => buildPlayerTagMap(siteConfig.leaderboard.playerTags, locale),
    [locale, siteConfig.leaderboard.playerTags],
  );

  const { renderedEntries, inPreviewList } = useMemo(() => {
    let foundSelf = false;
    const items = entries.map((entry, idx) => {
      const key = normalizePlayerKey(entry.displayName);
      const isSelf = Boolean(playerKey) && key === playerKey;
      const playerTag = playerTagMap.get(key) ?? null;
      if (isSelf) foundSelf = true;
      const rank = idx + 1;
      return {
        entry,
        rank,
        listKey: `${difficulty}-${key}-${rank}`,
        isSelf,
        playerTag,
      };
    });
    return { renderedEntries: items, inPreviewList: foundSelf };
  }, [difficulty, entries, playerKey, playerTagMap]);

  const externalPinnedSelf = useMemo(
    () =>
      !inPreviewList &&
      playerStanding &&
      (!playerKey || normalizePlayerKey(playerStanding.displayName) === playerKey)
        ? playerStanding
        : null,
    [inPreviewList, playerKey, playerStanding],
  );
  const externalPlayerTag = externalPinnedSelf
    ? (playerTagMap.get(normalizePlayerKey(externalPinnedSelf.displayName)) ?? null)
    : null;

  const nameErrorText = getPlayerNameErrorText(nameError, nameMessages);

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
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--color-rose)]/20 px-4 py-3 sm:px-5">
        <div className="flex items-center gap-2">
          <Trophy className="h-4 w-4 text-[#d49a42]" aria-hidden="true" />
          <h2 className="font-display text-base font-semibold text-[var(--color-ink)] sm:text-lg">
            {lb.title}
          </h2>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onRefresh}
            disabled={status === 'loading'}
            aria-label={lb.refresh}
            title={lb.refresh}
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[var(--color-ink-soft)] transition-colors hover:bg-[var(--color-rose)]/15 hover:text-[var(--color-rose-deep)] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${status === 'loading' ? 'animate-spin' : ''}`} />
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label={lb.close}
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[var(--color-ink-soft)] transition-colors hover:bg-[var(--color-rose)]/15 hover:text-[var(--color-ink)]"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {onSelectDifficulty && (
        <div className="shrink-0 border-b border-[var(--color-rose)]/15 px-3.5 py-2">
          <div
            role="tablist"
            aria-label={t.phoebeSweeper.difficultyAriaLabel}
            className="relative grid grid-cols-3 rounded-full border border-[var(--color-line)]/80 bg-white/65 p-0.5 select-none"
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-0.5 bottom-0.5 left-0.5 w-[calc((100%-4px)/3)] rounded-full bg-gradient-to-r from-[var(--color-rose)] to-[var(--color-violet)] shadow-xs transition-transform duration-300 ease-[cubic-bezier(0.22,1.18,0.36,1)] motion-reduce:transition-none"
              style={{
                transform: `translate3d(${Math.max(
                  0,
                  SWEEPER_DIFFICULTIES.findIndex((d) => d.id === difficulty),
                ) * 100}%, 0, 0)`,
              }}
            />
            {SWEEPER_DIFFICULTIES.map((diff) => {
              const active = diff.id === difficulty;
              return (
                <button
                  key={diff.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onSelectDifficulty(diff.id)}
                  className={`relative z-10 cursor-pointer whitespace-nowrap rounded-full px-2 py-1 text-[11px] font-medium transition-colors duration-200 ${
                    active
                      ? 'text-white'
                      : 'text-[var(--color-ink-soft)] hover:text-[var(--color-ink)]'
                  }`}
                >
                  {diff.rows}×{diff.cols}
                </button>
              );
            })}
          </div>
        </div>
      )}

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
                id={nameInputId}
                name="player-name"
                type="text"
                value={draftName}
                maxLength={MAX_PLAYER_NAME_LENGTH}
                disabled={savingName}
                autoFocus
                onChange={(e) => {
                  setDraftName(e.target.value);
                  if (nameError) setNameError(null);
                }}
                placeholder={nameMessages.namePlaceholder}
                aria-label={nameMessages.namePlaceholder}
                aria-invalid={Boolean(nameErrorText)}
                aria-describedby={nameErrorText ? nameErrorId : undefined}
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
                <span>{nameMessages.saveName}</span>
              </button>
            </div>
            {nameErrorText && (
              <p id={nameErrorId} role="alert" className="px-1 text-[11px] text-[#c93f62]">
                {nameErrorText}
              </p>
            )}
          </form>
        ) : (
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="min-w-0 truncate text-[var(--color-ink-soft)]">
              {playerName ? nameMessages.currentPlayer(playerName) : nameMessages.noPlayerYet}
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
              <span>{playerName ? nameMessages.editName : nameMessages.setName}</span>
            </button>
          </div>
        )}
      </div>

      {/* 榜单滚动区 */}
      <div className="min-h-0 flex-1 overflow-y-auto px-3.5">
        {status === 'loading' && entries.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-12 text-xs text-[var(--color-ink-soft)]">
            <Loader2 className="h-5 w-5 animate-spin text-[var(--color-rose-deep)]" />
            <span>{lb.loading}</span>
          </div>
        ) : status === 'unavailable' ? (
          <div className="my-3 rounded-2xl border border-dashed border-[var(--color-rose)]/35 bg-[rgba(255,248,244,0.8)] px-4 py-8 text-center">
            <p className="text-sm font-medium text-[var(--color-ink)]">{lb.unavailableTitle}</p>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--color-ink-soft)]">
              {lb.unavailableDesc}
            </p>
          </div>
        ) : entries.length === 0 ? (
          <div className="my-3 rounded-2xl border border-dashed border-[var(--color-rose)]/35 bg-[rgba(255,248,244,0.8)] px-4 py-8 text-center text-xs text-[var(--color-ink-soft)]">
            {lb.empty}
          </div>
        ) : (
          <ol className="space-y-1.5 py-3">
            {renderedEntries.map(({ entry, rank, listKey, isSelf, playerTag }, idx) => {
              const isOfficial = Boolean(playerTag?.isOfficial);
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
                      : ({
                          '--page-rise-delay': `${40 + Math.min(idx, 12) * 40}ms`,
                        } as React.CSSProperties)
                  }
                  className={`flex items-center gap-2.5 rounded-2xl border px-2.5 py-2 text-sm transition-colors ${getLeaderboardRowClass(
                    { isSelf, isFeatured: isOfficial },
                  )}`}
                >
                  <span
                    className={`font-countdown-num inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full border px-1 text-xs font-semibold tabular-nums whitespace-nowrap ${badgeClass}`}
                  >
                    {rank === 1 ? <Crown className="h-3.5 w-3.5" aria-hidden="true" /> : rank}
                  </span>
                  <bdi className="min-w-0 flex-1 truncate text-[13px] font-medium text-[var(--color-ink)]">
                    {entry.displayName}
                  </bdi>
                  {playerTag && <LeaderboardPlayerTagBadge tag={playerTag} />}
                  {isSelf && (
                    <span className={LEADERBOARD_SELF_BADGE_CLASS}>{nameMessages.youBadge}</span>
                  )}
                  <span className="font-countdown-num shrink-0 text-[15px] font-semibold tabular-nums text-[var(--color-rose-deep)]">
                    {t.phoebeSweeper.secondsShort(entry.elapsedSeconds)}
                  </span>
                </li>
              );
            })}
          </ol>
        )}
      </div>

      {externalPinnedSelf && (
        <div className="shrink-0 border-t border-[var(--color-rose)]/25 bg-[rgba(255,244,248,0.88)] px-3.5 py-2.5">
          <div
            className={`flex items-center gap-2.5 rounded-2xl border px-2.5 py-2 text-sm ${getExternalPinnedRowClass()}`}
          >
            <span className="font-countdown-num inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-[rgba(232,164,189,0.25)] px-1 text-[11px] font-semibold tabular-nums whitespace-nowrap text-[var(--color-rose-deep)]">
              {formatLeaderboardRank(externalPinnedSelf.rank)}
            </span>
            <bdi className="min-w-0 flex-1 truncate text-[13px] font-medium text-[var(--color-ink)]">
              {externalPinnedSelf.displayName}
            </bdi>
            {externalPlayerTag && <LeaderboardPlayerTagBadge tag={externalPlayerTag} />}
            <span className={LEADERBOARD_SELF_BADGE_CLASS}>{nameMessages.youBadge}</span>
            <span className="font-countdown-num shrink-0 text-[15px] font-semibold tabular-nums text-[var(--color-rose-deep)]">
              {t.phoebeSweeper.secondsShort(externalPinnedSelf.elapsedSeconds)}
            </span>
          </div>
        </div>
      )}

      {/* 底部规则提示 */}
      <div className="shrink-0 border-t border-[var(--color-rose)]/15 px-4 py-2 text-center text-[11px] text-[var(--color-ink-soft)]">
        <p>{lb.ruleNote}</p>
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

export const SweeperLeaderboardPanel = memo(SweeperLeaderboardPanelInner);

interface SweeperLeaderboardModalProps extends Omit<SweeperLeaderboardPanelProps, 'className'> {
  open: boolean;
  onClose: () => void;
}

const CLOSE_DURATION_MS = 260;

export const SweeperLeaderboardModal: React.FC<SweeperLeaderboardModalProps> = ({
  open,
  onClose,
  ...panelProps
}) => {
  const { t } = useLocale();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const reduced =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const { mounted, visible } = useAnimatedMount(open, {
    exitMs: reduced ? 120 : CLOSE_DURATION_MS,
    doubleRaf: true,
  });
  const closingByEffectRef = useModalDialogSync(dialogRef, mounted);
  const lightDismissHandlers = useModalDialogLightDismiss(onClose);

  if (!mounted) return null;

  return (
    <dialog
      ref={dialogRef}
      aria-label={t.phoebeSweeper.leaderboard.title}
      data-visible={visible ? 'true' : 'false'}
      {...({ closedby: 'any' } as React.DialogHTMLAttributes<HTMLDialogElement>)}
      {...lightDismissHandlers}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClose={() => {
        if (!closingByEffectRef.current && open) {
          onClose();
        }
      }}
      className={`site-modal-dialog m-auto hidden w-[min(calc(100vw-2rem),392px)] overflow-visible border-0 bg-transparent p-0 text-inherit outline-none open:block ${
        open ? '' : 'pointer-events-none'
      }`}
    >
      <SweeperLeaderboardPanel
        {...panelProps}
        onClose={onClose}
        className="max-h-[min(82dvh,600px)] bg-[rgba(255,251,246,0.97)] shadow-[0_28px_64px_-24px_rgba(74,52,56,0.38)]"
      />
    </dialog>
  );
};
