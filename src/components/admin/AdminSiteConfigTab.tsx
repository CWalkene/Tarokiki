import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  GripVertical,
  Loader2,
  Megaphone,
  Pin,
  RotateCcw,
  ShieldAlert,
  Snowflake,
  Trophy,
  Wrench,
} from 'lucide-react';
import { adminGetSiteConfig, adminSaveSiteConfig, formatAdminError } from '../../utils/adminApi';
import { AdminCheckbox } from './AdminCheckbox';
import { AnimatedModal } from './AdminMotion';
import {
  DEFAULT_SITE_CONFIG,
  type ManagedToolId,
  type SiteConfig,
  applyLocalSiteConfig,
  sanitizeSiteConfig,
} from '../../utils/siteConfig';

interface AdminSiteConfigTabProps {
  token: string;
  onNotify: (type: 'success' | 'error', text: string) => void;
  onDataChanged: () => void;
}

const TOOL_LABELS: Record<ManagedToolId, string> = {
  'new-year-2027': '2027 新年倒计时',
  'ambient-noise': '氛围白噪音',
  'feiba-pomodoro': '菲八番茄钟',
  'radix-lab': '进制转换',
  'receipt-printer': '热敏小票机',
  'merge-tarokiki': '合成芋圆子',
};

interface DragState {
  id: ManagedToolId;
  pointerId: number;
  startX: number;
  startY: number;
  grabOffsetX: number;
  grabOffsetY: number;
  width: number;
  height: number;
  left: number;
  top: number;
  active: boolean;
  settled: boolean;
}

const DRAG_THRESHOLD_PX = 4;
const SWAP_COOLDOWN_MS = 220;
const SETTLE_DURATION_MS = 190;
const FLIP_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

export const AdminSiteConfigTab: React.FC<AdminSiteConfigTabProps> = ({
  token,
  onNotify,
  onDataChanged,
}) => {
  const [draft, setDraft] = useState<SiteConfig>(DEFAULT_SITE_CONFIG);
  const [tableReady, setTableReady] = useState(true);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedLockdownEnabled, setSavedLockdownEnabled] = useState(false);
  const [confirmLockdownOpen, setConfirmLockdownOpen] = useState(false);
  const [dragState, setDragState] = useState<DragState | null>(null);

  const dragRef = useRef<DragState | null>(null);
  const orderRef = useRef<ManagedToolId[]>(draft.toolOrder);
  const pinnedToolId = draft.toolOrder.find((id) => draft.tools[id]?.pinned) ?? null;
  const pinnedIdRef = useRef<ManagedToolId | null>(pinnedToolId);
  const cardRefs = useRef<Partial<Record<ManagedToolId, HTMLDivElement | null>>>({});
  const handleRefs = useRef<Partial<Record<ManagedToolId, HTMLButtonElement | null>>>({});
  const prevRectsRef = useRef<Map<ManagedToolId, DOMRect>>(new Map());
  const lastSwapRef = useRef<{ targetId: ManagedToolId; time: number } | null>(null);
  const settleTimerRef = useRef<number | null>(null);
  const cleanupListenersRef = useRef<(() => void) | null>(null);

  orderRef.current = draft.toolOrder;
  pinnedIdRef.current = pinnedToolId;

  const snapshotCardRects = useCallback(() => {
    const rects = new Map<ManagedToolId, DOMRect>();
    for (const id of orderRef.current) {
      const el = cardRefs.current[id];
      if (el) rects.set(id, el.getBoundingClientRect());
    }
    prevRectsRef.current = rects;
  }, []);

  const moveToolOrder = useCallback(
    (fromId: ManagedToolId, toId: ManagedToolId) => {
      if (fromId === toId) return;
      const lockedId = pinnedIdRef.current;
      if (lockedId && (fromId === lockedId || toId === lockedId)) return;
      snapshotCardRects();
      setDraft((prev) => {
        const next = [...prev.toolOrder];
        const fromIdx = next.indexOf(fromId);
        const toIdx = next.indexOf(toId);
        if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return prev;
        const [moved] = next.splice(fromIdx, 1);
        next.splice(toIdx, 0, moved);
        return { ...prev, toolOrder: next };
      });
    },
    [snapshotCardRects],
  );

  const toggleToolPinned = useCallback(
    (id: ManagedToolId, nextPinned: boolean) => {
      if (nextPinned) snapshotCardRects();
      setDraft((prev) => {
        const nextTools = { ...prev.tools };
        for (const toolId of prev.toolOrder) {
          if (toolId === id) {
            nextTools[toolId] = { ...prev.tools[toolId], pinned: nextPinned };
          } else if (nextPinned && prev.tools[toolId].pinned) {
            nextTools[toolId] = { ...prev.tools[toolId], pinned: false };
          }
        }
        if (!nextPinned) {
          return { ...prev, tools: nextTools };
        }
        const nextOrder = [id, ...prev.toolOrder.filter((toolId) => toolId !== id)];
        return { ...prev, toolOrder: nextOrder, tools: nextTools };
      });
    },
    [snapshotCardRects],
  );

  // FLIP 动画：重排后让卡片从旧位置平滑滑到新位置
  useLayoutEffect(() => {
    const prevRects = prevRectsRef.current;
    if (prevRects.size === 0) return;
    prevRectsRef.current = new Map();

    const movedEls: HTMLElement[] = [];
    const activeDragId = dragRef.current?.active && !dragRef.current.settled ? dragRef.current.id : null;
    for (const id of draft.toolOrder) {
      if (id === activeDragId) continue;
      const el = cardRefs.current[id];
      const prev = prevRects.get(id);
      if (!el || !prev) continue;
      const next = el.getBoundingClientRect();
      const dx = prev.left - next.left;
      const dy = prev.top - next.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
      el.style.transition = 'none';
      el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
      movedEls.push(el);
    }

    if (movedEls.length === 0) return;
    // 强制读取布局，确保浏览器先提交起始位移再播放过渡
    void movedEls[0].offsetHeight;
    for (const el of movedEls) {
      el.style.transition = `transform 220ms ${FLIP_EASING}`;
      el.style.transform = 'translate3d(0, 0, 0)';
    }
    const timer = window.setTimeout(() => {
      for (const el of movedEls) {
        el.style.transition = '';
        el.style.transform = '';
      }
    }, 240);
    return () => window.clearTimeout(timer);
  }, [draft.toolOrder]);

  const stopGlobalDragTracking = useCallback(() => {
    cleanupListenersRef.current?.();
    cleanupListenersRef.current = null;
    document.body.style.userSelect = '';
    document.body.style.cursor = '';
  }, []);

  useEffect(() => {
    return () => {
      stopGlobalDragTracking();
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
      }
    };
  }, [stopGlobalDragTracking]);

  const handleCardPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    id: ManagedToolId,
  ) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (id === pinnedIdRef.current) return;
    const target = e.target as HTMLElement | null;
    const isHandle = Boolean(target?.closest('[data-drag-handle="true"]'));
    // 触屏端仅从手柄起拖，避免影响页面正常上下滚动
    if (e.pointerType === 'touch' && !isHandle) return;
    // 保护卡片内开关、输入框与标签的原生点击体验
    if (!isHandle && target?.closest('a, input, label, button, textarea, select')) return;

    const cardEl = cardRefs.current[id];
    if (!cardEl) return;

    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    stopGlobalDragTracking();

    const rect = cardEl.getBoundingClientRect();
    const startImmediately = isHandle && e.pointerType === 'touch';
    if (startImmediately) e.preventDefault();

    const initial: DragState = {
      id,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      grabOffsetX: e.clientX - rect.left,
      grabOffsetY: e.clientY - rect.top,
      width: rect.width,
      height: rect.height,
      left: rect.left,
      top: rect.top,
      active: startImmediately,
      settled: false,
    };
    dragRef.current = initial;
    lastSwapRef.current = null;

    if (startImmediately) {
      document.body.style.userSelect = 'none';
      document.body.style.cursor = 'grabbing';
      setDragState(initial);
    }

    const onPointerMove = (ev: PointerEvent) => {
      const current = dragRef.current;
      if (!current || current.pointerId !== ev.pointerId || current.settled) return;

      let nextActive = current.active;
      if (!nextActive) {
        const dist = Math.hypot(ev.clientX - current.startX, ev.clientY - current.startY);
        if (dist < DRAG_THRESHOLD_PX) return;
        nextActive = true;
        document.body.style.userSelect = 'none';
        document.body.style.cursor = 'grabbing';
      }

      ev.preventDefault();
      const left = ev.clientX - current.grabOffsetX;
      const top = ev.clientY - current.grabOffsetY;
      const updated: DragState = { ...current, left, top, active: true };
      dragRef.current = updated;
      setDragState(updated);

      // 以拖起整张卡片的中心点检测落入哪张卡片，松手前实时平滑让位
      const centerX = left + current.width / 2;
      const centerY = top + current.height / 2;
      const now = performance.now();
      let targetId: ManagedToolId | null = null;
      for (const candidateId of orderRef.current) {
        if (candidateId === current.id || candidateId === pinnedIdRef.current) continue;
        const candidateEl = cardRefs.current[candidateId];
        if (!candidateEl) continue;
        const r = candidateEl.getBoundingClientRect();
        if (centerX >= r.left && centerX <= r.right && centerY >= r.top && centerY <= r.bottom) {
          targetId = candidateId;
          break;
        }
      }

      if (targetId) {
        const lastSwap = lastSwapRef.current;
        if (
          lastSwap &&
          lastSwap.targetId === targetId &&
          now - lastSwap.time < SWAP_COOLDOWN_MS
        ) {
          return;
        }
        lastSwapRef.current = { targetId, time: now };
        moveToolOrder(current.id, targetId);
      }
    };

    const endDrag = (ev: PointerEvent, cancel: boolean) => {
      const current = dragRef.current;
      if (!current || current.pointerId !== ev.pointerId) return;
      stopGlobalDragTracking();

      if (!current.active || cancel) {
        dragRef.current = null;
        setDragState(null);
        return;
      }

      const slotEl = cardRefs.current[current.id];
      if (!slotEl) {
        dragRef.current = null;
        setDragState(null);
        return;
      }

      const slotRect = slotEl.getBoundingClientRect();
      const settling: DragState = {
        ...current,
        left: slotRect.left,
        top: slotRect.top,
        settled: true,
      };
      dragRef.current = settling;
      setDragState(settling);

      settleTimerRef.current = window.setTimeout(() => {
        settleTimerRef.current = null;
        if (dragRef.current?.settled && dragRef.current.pointerId === ev.pointerId) {
          dragRef.current = null;
          setDragState(null);
        }
      }, SETTLE_DURATION_MS);
    };

    const onPointerUp = (ev: PointerEvent) => endDrag(ev, false);
    const onPointerCancel = (ev: PointerEvent) => endDrag(ev, true);

    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    cleanupListenersRef.current = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
    };
  };

  const handleDragKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    id: ManagedToolId,
    index: number,
  ) => {
    if (id === pinnedIdRef.current) return;
    const order = draft.toolOrder;
    let targetIndex = -1;
    if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') targetIndex = index - 1;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') targetIndex = index + 1;
    if (targetIndex < 0 || targetIndex >= order.length) return;
    if (order[targetIndex] === pinnedIdRef.current) return;
    e.preventDefault();
    moveToolOrder(id, order[targetIndex]);
    requestAnimationFrame(() => {
      handleRefs.current[id]?.focus();
    });
  };

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminGetSiteConfig(token);
      setDraft(res.config);
      setSavedLockdownEnabled(Boolean(res.config.lockdown.enabled));
      setTableReady(res.tableReady);
      setUpdatedAt(res.updatedAt);
    } catch (err) {
      onNotify('error', formatAdminError(err));
    } finally {
      setLoading(false);
    }
  }, [onNotify, token]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const commitSave = async () => {
    setConfirmLockdownOpen(false);
    setSaving(true);
    try {
      const res = await adminSaveSiteConfig(token, draft);
      setDraft(res.config);
      setSavedLockdownEnabled(Boolean(res.config.lockdown.enabled));
      setUpdatedAt(res.updatedAt);
      applyLocalSiteConfig(res.config);
      onNotify(
        'success',
        res.config.lockdown.enabled
          ? '全站紧急封锁已启用，访客已切换至维护封锁页'
          : '全站动态配置已保存并立即生效',
      );
      onDataChanged();
    } catch (err) {
      onNotify('error', formatAdminError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleSave = () => {
    if (!savedLockdownEnabled && draft.lockdown.enabled) {
      setConfirmLockdownOpen(true);
      return;
    }
    void commitSave();
  };

  const renderToolCardBody = (id: ManagedToolId, index: number, isOverlay: boolean) => {
    const item = draft.tools[id];
    const isPinned = Boolean(item.pinned);
    const isSlot = Boolean(!isOverlay && dragState?.active && dragState.id === id);
    return (
      <>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {isPinned ? (
              <span
                title="已置顶固定在第一位，取消置顶后可拖动"
                aria-label="已置顶固定在第一位"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-xl border border-[var(--color-rose)]/65 bg-[rgba(232,164,189,0.22)] text-[var(--color-rose-deep)]"
              >
                <Pin className="h-3.5 w-3.5 rotate-45" aria-hidden="true" />
              </span>
            ) : (
              <button
                ref={
                  isOverlay
                    ? undefined
                    : (el) => {
                        handleRefs.current[id] = el;
                      }
                }
                type="button"
                data-drag-handle="true"
                tabIndex={isOverlay ? -1 : 0}
                aria-label={`拖拽调整「${TOOL_LABELS[id]}」顺序，当前第 ${index + 1} 位（支持方向键）`}
                title="按住拖动整张卡片，或使用方向键调整顺序"
                onKeyDown={isOverlay ? undefined : (e) => handleDragKeyDown(e, id, index)}
                className={`inline-flex h-7 w-7 shrink-0 touch-none select-none items-center justify-center rounded-xl border transition-colors ${
                  isOverlay
                    ? 'border-[var(--color-rose)] bg-[rgba(232,164,189,0.2)] text-[var(--color-rose-deep)]'
                    : isSlot
                      ? 'cursor-grabbing border-[var(--color-rose)] bg-[rgba(232,164,189,0.2)] text-[var(--color-rose-deep)]'
                      : 'cursor-grab border-[var(--color-line)] bg-white/80 text-[var(--color-ink-mute)] hover:border-[var(--color-rose)]/60 hover:text-[var(--color-rose-deep)] active:cursor-grabbing'
                }`}
              >
                <GripVertical className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
            <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[rgba(232,164,189,0.18)] font-mono text-[10px] font-semibold text-[var(--color-rose-deep)]">
              {index + 1}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <p className="truncate font-semibold text-[var(--color-ink)]">{TOOL_LABELS[id]}</p>
                {isOverlay ? (
                  <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-[var(--color-line)] bg-white/85 px-1.5 py-0.5 text-[10px] font-medium text-[var(--color-ink-soft)]">
                    <span>打开</span>
                    <ArrowUpRight className="h-2.5 w-2.5" aria-hidden="true" />
                  </span>
                ) : (
                  <Link
                    to={`/tools/${id}`}
                    title={`打开测试「${TOOL_LABELS[id]}」`}
                    aria-label={`打开测试「${TOOL_LABELS[id]}」`}
                    className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-[var(--color-line)] bg-white/85 px-1.5 py-0.5 text-[10px] font-medium text-[var(--color-ink-soft)] transition-colors hover:border-[var(--color-rose)]/60 hover:text-[var(--color-rose-deep)]"
                  >
                    <span>打开</span>
                    <ArrowUpRight className="h-2.5 w-2.5" aria-hidden="true" />
                  </Link>
                )}
              </div>
              <p className="truncate font-mono text-[10px] text-[var(--color-ink-mute)]">{id}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <AdminCheckbox
              size="sm"
              checked={isPinned}
              readOnly={isOverlay}
              tabIndex={isOverlay ? -1 : 0}
              onChange={
                isOverlay ? undefined : (e) => toggleToolPinned(id, e.target.checked)
              }
              label="置顶"
              labelClassName={
                isPinned
                  ? 'font-medium text-[var(--color-rose-deep)]'
                  : 'text-[var(--color-ink-soft)]'
              }
            />
            <AdminCheckbox
              size="sm"
              checked={item.visible}
              readOnly={isOverlay}
              tabIndex={isOverlay ? -1 : 0}
              onChange={
                isOverlay
                  ? undefined
                  : (e) =>
                      setDraft((d) => ({
                        ...d,
                        tools: {
                          ...d.tools,
                          [id]: { ...d.tools[id], visible: e.target.checked },
                        },
                      }))
              }
              label="显示"
              labelClassName="text-[var(--color-ink-soft)]"
            />
            <AdminCheckbox
              size="sm"
              tone="amber"
              checked={item.maintenance}
              readOnly={isOverlay}
              tabIndex={isOverlay ? -1 : 0}
              onChange={
                isOverlay
                  ? undefined
                  : (e) =>
                      setDraft((d) => ({
                        ...d,
                        tools: {
                          ...d.tools,
                          [id]: { ...d.tools[id], maintenance: e.target.checked },
                        },
                      }))
              }
              label="维护中"
              labelClassName={
                item.maintenance ? 'font-medium text-[#b5741a]' : 'text-[var(--color-ink-soft)]'
              }
            />
          </div>
        </div>
      </>
    );
  };

  if (loading) {
    return (
      <div className="glass-card flex items-center justify-center gap-2 rounded-3xl py-16 text-xs text-[var(--color-ink-soft)]">
        <Loader2 className="h-4 w-4 animate-spin text-[var(--color-rose-deep)]" />
        <span>正在读取全站配置…</span>
      </div>
    );
  }

  return (
    <div className="page-rise-list space-y-5">
      <div
        className="flex flex-wrap items-center justify-between gap-3"
        style={{ '--page-rise-delay': '40ms' } as React.CSSProperties}
      >
        <div>
          <h2 className="font-display text-xl font-semibold text-[var(--color-ink)]">
            全站动态配置中心
          </h2>
          <p className="mt-0.5 text-xs text-[var(--color-ink-soft)]">
            在线控制全站公告条、节日装饰、排行榜运行状态与工具集显隐/维护模式。
            {updatedAt && ` 上次保存：${new Date(updatedAt).toLocaleString('zh-CN')}`}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setDraft(sanitizeSiteConfig(DEFAULT_SITE_CONFIG))}
            className="glass-card inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium text-[var(--color-ink-soft)] hover:text-[var(--color-ink)]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>恢复默认草稿</span>
          </button>
          <button
            type="button"
            disabled={saving || !tableReady}
            onClick={() => void handleSave()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[linear-gradient(135deg,#e8a4bd_0%,#c97595_100%)] px-4 py-2 text-xs font-semibold text-white shadow-sm disabled:opacity-60"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            <span>保存并生效</span>
          </button>
        </div>
      </div>

      {!tableReady && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-[#e6be73]/60 bg-[#fff8e8] px-4 py-3 text-xs text-[#7c4d10]">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#b5741a]" />
          <p>
            尚未检测到 <code className="font-mono">public.site_config</code> 表，请先在 Supabase SQL Editor
            执行 <code className="font-mono">scripts/supabase-admin-migration.sql</code> 后刷新。
          </p>
        </div>
      )}

      {/* 全站紧急封锁 */}
      <section
        className={`glass-card space-y-4 rounded-3xl border p-5 transition-colors ${
          draft.lockdown.enabled
            ? 'border-[#e08b9a]/85 bg-[rgba(255,244,246,0.92)] ring-1 ring-[#e08b9a]/30'
            : 'border-[var(--color-line)]'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-[var(--color-ink)]">
            <ShieldAlert
              className={`h-4 w-4 ${
                draft.lockdown.enabled || savedLockdownEnabled
                  ? 'text-[#bf354c]'
                  : 'text-[var(--color-ink-soft)]'
              }`}
              aria-hidden="true"
            />
            <span>全站紧急封锁</span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                savedLockdownEnabled && draft.lockdown.enabled
                  ? 'border border-[#e08b9a]/80 bg-[#ffe6ea] text-[#a32c42]'
                  : draft.lockdown.enabled
                    ? 'border border-[#e08b9a]/70 bg-white/90 text-[#bf354c]'
                    : savedLockdownEnabled
                      ? 'border border-[#e6be73]/75 bg-[#fff8e8] text-[#9a6318]'
                      : 'border border-[var(--color-line)] bg-white/80 text-[var(--color-ink-soft)]'
              }`}
            >
              {savedLockdownEnabled && draft.lockdown.enabled
                ? '封锁中（已生效）'
                : draft.lockdown.enabled
                  ? '待保存启用'
                  : savedLockdownEnabled
                    ? '待保存解除'
                    : '未启用'}
            </span>
          </div>
          <AdminCheckbox
            tone="danger"
            checked={draft.lockdown.enabled}
            onChange={(e) =>
              setDraft((d) => ({
                ...d,
                lockdown: { ...d.lockdown, enabled: e.target.checked },
              }))
            }
            label="启用全站紧急封锁"
            className="text-xs"
            labelClassName={
              draft.lockdown.enabled
                ? 'font-semibold text-[#a32c42]'
                : 'font-medium text-[var(--color-ink)]'
            }
          />
        </div>

        <p className="text-xs leading-relaxed text-[var(--color-ink-soft)]">
          开启并点击「保存并生效」后，除 <code className="font-mono">/admin</code>{' '}
          管理面板及当前已登录管理员会话外，全站所有页面（首页、音乐、演出与全部工具）将立即切换为紧急维护封锁页。
        </p>

        <div className="grid gap-3 text-xs md:grid-cols-2">
          <div>
            <label className="mb-1 block text-[var(--color-ink-soft)]">中文封锁说明（可选）</label>
            <input
              type="text"
              maxLength={180}
              value={draft.lockdown.reasonZh}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  lockdown: { ...d.lockdown, reasonZh: e.target.value },
                }))
              }
              placeholder="留空则显示默认紧急维护提示"
              className="w-full rounded-2xl border border-[var(--color-line)] bg-white/95 px-3.5 py-2 outline-none focus:border-[#d65e73]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[var(--color-ink-soft)]">英文封锁说明（可选）</label>
            <input
              type="text"
              maxLength={240}
              value={draft.lockdown.reasonEn}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  lockdown: { ...d.lockdown, reasonEn: e.target.value },
                }))
              }
              placeholder="Optional English message"
              className="w-full rounded-2xl border border-[var(--color-line)] bg-white/95 px-3.5 py-2 outline-none focus:border-[#d65e73]"
            />
          </div>
        </div>
      </section>

      {/* 全站公告条 */}
      <section className="glass-card space-y-4 rounded-3xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--color-ink)]">
            <Megaphone className="h-4 w-4 text-[var(--color-rose-deep)]" />
            <span>全站公告条</span>
          </div>
          <AdminCheckbox
            checked={draft.announcement.enabled}
            onChange={(e) =>
              setDraft((d) => ({
                ...d,
                announcement: { ...d.announcement, enabled: e.target.checked },
              }))
            }
            label="启用公告条"
            className="text-xs"
            labelClassName="font-medium text-[var(--color-ink)]"
          />
        </div>

        <div className="grid gap-3 text-xs md:grid-cols-2">
          <div>
            <label className="mb-1 block text-[var(--color-ink-soft)]">中文文案</label>
            <input
              type="text"
              value={draft.announcement.zh}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  announcement: { ...d.announcement, zh: e.target.value },
                }))
              }
              placeholder="例如：欢迎体验全新小游戏「合成芋圆子」~"
              className="w-full rounded-2xl border border-[var(--color-line)] bg-white/95 px-3.5 py-2 outline-none focus:border-[var(--color-rose)]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[var(--color-ink-soft)]">英文文案（可选）</label>
            <input
              type="text"
              value={draft.announcement.en}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  announcement: { ...d.announcement, en: e.target.value },
                }))
              }
              placeholder="English announcement (optional)"
              className="w-full rounded-2xl border border-[var(--color-line)] bg-white/95 px-3.5 py-2 outline-none focus:border-[var(--color-rose)]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[var(--color-ink-soft)]">跳转链接（支持站内 / 或 https://）</label>
            <input
              type="text"
              value={draft.announcement.link}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  announcement: { ...d.announcement, link: e.target.value },
                }))
              }
              placeholder="/tools/merge-tarokiki"
              className="w-full rounded-2xl border border-[var(--color-line)] bg-white/95 px-3.5 py-2 outline-none focus:border-[var(--color-rose)]"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-[var(--color-ink-soft)]">链接文字（中）</label>
              <input
                type="text"
                value={draft.announcement.linkLabelZh}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    announcement: { ...d.announcement, linkLabelZh: e.target.value },
                  }))
                }
                placeholder="去看看"
                className="w-full rounded-2xl border border-[var(--color-line)] bg-white/95 px-3.5 py-2 outline-none focus:border-[var(--color-rose)]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[var(--color-ink-soft)]">色调</label>
              <select
                value={draft.announcement.tone}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    announcement: {
                      ...d.announcement,
                      tone: e.target.value as 'rose' | 'gold' | 'sky',
                    },
                  }))
                }
                className="w-full rounded-2xl border border-[var(--color-line)] bg-white/95 px-3 py-2 outline-none focus:border-[var(--color-rose)]"
              >
                <option value="rose">玫瑰粉（默认）</option>
                <option value="gold">暖金色</option>
                <option value="sky">海雾蓝</option>
              </select>
            </div>
          </div>
        </div>
      </section>

      {/* 节日装饰与排行榜模式 */}
      <div className="page-rise-list grid gap-4 lg:grid-cols-2">
        <section className="glass-card space-y-3 rounded-3xl p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--color-ink)]">
            <Snowflake className="h-4 w-4 text-[#5e9bb2]" />
            <span>节日装饰覆盖（圣诞雪景 & 菲比）</span>
          </div>
          <div className="grid grid-cols-3 gap-2 text-xs">
            {(
              [
                { value: 'auto', label: '跟随日期自动' },
                { value: 'on', label: '强制开启' },
                { value: 'off', label: '强制关闭' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() =>
                  setDraft((d) => ({ ...d, holidays: { christmas: opt.value } }))
                }
                className={`cursor-pointer rounded-2xl border px-3 py-2.5 font-medium transition-colors ${
                  draft.holidays.christmas === opt.value
                    ? 'border-[var(--color-rose)] bg-[rgba(232,164,189,0.16)] text-[var(--color-rose-deep)]'
                    : 'border-[var(--color-line)] bg-white/75 text-[var(--color-ink-soft)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </section>

        <section className="glass-card space-y-3 rounded-3xl p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--color-ink)]">
            <Trophy className="h-4 w-4 text-[#d49a42]" />
            <span>合成芋圆子排行榜状态</span>
          </div>
          <div className="grid grid-cols-3 gap-2 text-xs">
            {(
              [
                { value: 'open', label: '正常开放' },
                { value: 'readonly', label: '只读暂休' },
                { value: 'hidden', label: '临时隐藏' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() =>
                  setDraft((d) => ({
                    ...d,
                    leaderboard: { ...d.leaderboard, mode: opt.value },
                  }))
                }
                className={`cursor-pointer rounded-2xl border px-3 py-2.5 font-medium transition-colors ${
                  draft.leaderboard.mode === opt.value
                    ? 'border-[var(--color-rose)] bg-[rgba(232,164,189,0.16)] text-[var(--color-rose-deep)]'
                    : 'border-[var(--color-line)] bg-white/75 text-[var(--color-ink-soft)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {draft.leaderboard.mode === 'readonly' && (
            <input
              type="text"
              value={draft.leaderboard.noticeZh}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  leaderboard: { ...d.leaderboard, noticeZh: e.target.value },
                }))
              }
              placeholder="只读提示语（例：排行榜维护中，暂停新成绩提交）"
              className="w-full rounded-2xl border border-[var(--color-line)] bg-white/95 px-3.5 py-2 text-xs outline-none focus:border-[var(--color-rose)]"
            />
          )}
        </section>
      </div>

      {/* 工具集显隐、维护与排序 */}
      <section
        className="glass-card space-y-3 rounded-3xl p-5"
        style={{ '--page-rise-delay': '210ms' } as React.CSSProperties}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--color-ink)]">
            <Wrench className="h-4 w-4 text-[var(--color-violet)]" />
            <span>工具集卡片控制</span>
          </div>
          <span className="text-[11px] text-[var(--color-ink-soft)]">
            勾选「置顶」将固定在第一位；其余卡片可直接拖动调整顺序（触屏请拖动左侧手柄）
          </span>
        </div>
        <div className="page-rise-list grid gap-3 md:grid-cols-2">
          {draft.toolOrder.map((id, index) => {
            const isPinned = Boolean(draft.tools[id]?.pinned);
            const isSlot = Boolean(dragState?.active && dragState.id === id);
            return (
              <div
                key={id}
                ref={(el) => {
                  cardRefs.current[id] = el;
                }}
                onPointerDown={(e) => handleCardPointerDown(e, id)}
                className={`space-y-2 rounded-2xl border p-3.5 text-xs select-none transition-[background-color,border-color,box-shadow,opacity] duration-150 ${
                  isSlot
                    ? 'border-dashed border-[var(--color-rose)]/75 bg-[rgba(232,164,189,0.08)]'
                    : isPinned
                      ? 'border-[var(--color-rose)]/85 bg-[rgba(255,245,249,0.9)] ring-1 ring-[var(--color-rose)]/30'
                      : 'cursor-grab border-[var(--color-line)] bg-white/70 hover:border-[var(--color-rose)]/55 hover:shadow-[0_8px_22px_-12px_rgba(184,110,145,0.28)]'
                }`}
              >
                <div className={isSlot ? 'pointer-events-none space-y-2 opacity-0' : 'space-y-2'}>
                  {renderToolCardBody(id, index, false)}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {dragState?.active &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            aria-hidden="true"
            className="pointer-events-none fixed left-0 top-0 z-50 space-y-2 rounded-2xl border border-[var(--color-rose)] bg-white/95 p-3.5 text-xs backdrop-blur-md"
            style={{
              width: dragState.width,
              minHeight: dragState.height,
              transform: `translate3d(${dragState.left}px, ${dragState.top}px, 0) scale(${dragState.settled ? 1 : 1.035})`,
              boxShadow: dragState.settled
                ? '0 4px 12px -4px rgba(184,110,145,0.2)'
                : '0 22px 44px -14px rgba(164,86,126,0.38), 0 8px 18px -8px rgba(45,32,42,0.14)',
              transition: dragState.settled
                ? `transform ${SETTLE_DURATION_MS}ms ${FLIP_EASING}, box-shadow ${SETTLE_DURATION_MS}ms ease`
                : 'box-shadow 140ms ease',
              willChange: 'transform',
            }}
          >
            {renderToolCardBody(
              dragState.id,
              Math.max(0, draft.toolOrder.indexOf(dragState.id)),
              true,
            )}
          </div>,
          document.body,
        )}

      <AnimatedModal
        value={confirmLockdownOpen ? true : null}
        onClose={() => setConfirmLockdownOpen(false)}
      >
        {() => (
          <div className="w-full max-w-md rounded-3xl border border-[#e8c6cc] bg-[var(--color-cream)] p-6 shadow-2xl">
            <div className="flex items-start gap-3">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#fff0f2] text-[#bf354c]">
                <ShieldAlert className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h3 className="font-display text-lg font-semibold text-[var(--color-ink)]">
                  确认开启全站紧急封锁？
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--color-ink-soft)]">
                  保存后所有普通访客将无法访问首页、音乐、演出及全部工具页面，仅保留{' '}
                  <code className="font-mono">/admin</code> 管理面板与当前已登录管理员会话可进入。
                </p>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmLockdownOpen(false)}
                className="cursor-pointer rounded-full border border-[var(--color-line)] bg-white/90 px-4 py-2 text-xs font-medium text-[var(--color-ink-soft)] hover:text-[var(--color-ink)]"
              >
                取消
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void commitSave()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[linear-gradient(135deg,#e56b7f_0%,#bf354c_100%)] px-4 py-2 text-xs font-semibold text-white shadow-sm disabled:opacity-60"
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ShieldAlert className="h-3.5 w-3.5" />
                )}
                <span>确认封锁并保存</span>
              </button>
            </div>
          </div>
        )}
      </AnimatedModal>
    </div>
  );
};
