import type React from 'react';
import { scheduleIdleTask, type IdleDeadlineLike } from '../../../lib/idle';
import { clamp } from '../../../lib/random';
import {
  computeMessageSchedule,
  filterGlyphPointsForSpan,
  layoutMessageRows,
  loadMessages,
  sampleGlyph,
  sampleMottoGlyph,
  usesLatinFont,
} from './typography';
import {
  FINALE_FLIGHT_SEC,
  FINALE_QUIET_LEAD_SEC,
  FINALE_TRIGGER_SEC,
  MESSAGE_FLIGHT_SEC,
  MIN_JOIN_MESSAGE_REMAINING_SEC,
  type FireworkAuthor,
  type FireworkMessage,
  type GlyphSample,
  type MessageGlyphItem,
  type ScheduledMessageSlot,
  type SpawnRocketOptions,
} from './types';

export interface MessagePlayerViewport {
  width: number;
  height: number;
  isPortrait: boolean;
  isMobilePortrait: boolean;
}

export interface MessagePlayerDeps {
  activeRef: React.MutableRefObject<boolean>;
  onMessagesFinishedRef: React.MutableRefObject<((alreadyFinished?: boolean) => void) | undefined>;
  onFinaleTrigger?: () => void;
  getMessageBounds: () => { left: number; right: number; top: number; bottom: number } | null;
  getViewport: () => MessagePlayerViewport;
  getSimTime: () => number;
  hollowHeartPoints: { x: number; y: number }[];
  spawnRocket: (options?: SpawnRocketOptions) => void;
  schedule: (fn: () => void, delayMs: number) => void;
  setAuthor: React.Dispatch<React.SetStateAction<FireworkAuthor | null>>;
}

export interface MessagePlayer {
  getMessageSparkReserve: () => number;
  getCenterClearUntil: () => number;
  getMessageTopY: () => number;
  getMessageBottomY: () => number;
  isMessagesFinished: () => boolean;
  isInFinaleQuietWindow: () => boolean;
  resetOnActivate: (shouldPlayMessages: boolean) => void;
  resetOnDeactivate: () => void;
  handleVisibilityResume: (timelineSec: number) => void;
  step: (timelineSec: number, onEnsureOpeningShow: () => void) => void;
  dispose: () => void;
}

export function createMessagePlayer(deps: MessagePlayerDeps): MessagePlayer {
  const {
    activeRef,
    onMessagesFinishedRef,
    onFinaleTrigger,
    getMessageBounds,
    getViewport,
    getSimTime,
    hollowHeartPoints,
    spawnRocket,
    schedule,
    setAuthor,
  } = deps;

  const glyphCache = new Map<string, GlyphSample>();
  const getGlyph = (char: string, latin: boolean) => {
    const cacheKey = `${latin ? 'L' : 'H'}:${char}`;
    const cached = glyphCache.get(cacheKey);
    if (cached) return cached;
    const glyph = !char.trim()
      ? { advance: 0.32, points: [] }
      : latin
        ? sampleGlyph(char)
        : sampleMottoGlyph(char);
    glyphCache.set(cacheKey, glyph);
    return glyph;
  };

  const configRequest = new AbortController();
  let scheduleSlots: ScheduledMessageSlot[] = [];
  let messagesLoadFailed = false;
  let cancelGlyphPrewarm: (() => void) | null = null;
  let messageSparkReserve = 0;
  let lastDispatchedSlotIndex = -1;
  let activeSlotEndSec = -Infinity;
  let activeSlotIsLast = false;
  let syncedInitialSlot = false;
  let activeMessageRunId = 0;
  let messagesFinished = false;
  let finaleTriggered = false;
  let inFinaleQuietWindow = false;
  let centerClearUntil = 0;
  let messageTopY = 0;
  let messageBottomY = 0;
  let authorSeq = 0;
  let authorClearTimer: number | null = null;

  const clearAuthorTimer = () => {
    if (authorClearTimer !== null) {
      window.clearTimeout(authorClearTimer);
      authorClearTimer = null;
    }
  };

  const scheduleGlyphPrewarm = (loadedMessages: FireworkMessage[]) => {
    const uniqueChars = Array.from(
      new Set(loadedMessages.flatMap(({ text }) => Array.from(text))),
    ).filter((char) => char.trim());
    let cursor = 0;

    const runSlice = (deadline?: IdleDeadlineLike) => {
      if (configRequest.signal.aborted) return;
      let sampled = 0;
      while (cursor < uniqueChars.length) {
        const char = uniqueChars[cursor++];
        const latin = usesLatinFont(char);
        const cacheKey = `${latin ? 'L' : 'H'}:${char}`;
        if (!glyphCache.has(cacheKey)) {
          getGlyph(char, latin);
          sampled++;
        }
        if (deadline ? deadline.timeRemaining() < 4 : sampled >= 3) break;
      }
      if (cursor < uniqueChars.length) {
        cancelGlyphPrewarm = scheduleIdleTask(runSlice, { timeout: 1200, fallbackDelayMs: 32 });
      } else {
        cancelGlyphPrewarm = null;
      }
    };

    if (uniqueChars.length > 0) {
      cancelGlyphPrewarm = scheduleIdleTask(runSlice, { timeout: 1200, fallbackDelayMs: 32 });
    }
  };

  void loadMessages(configRequest.signal)
    .then((config) => {
      if (configRequest.signal.aborted) return;
      scheduleSlots = computeMessageSchedule(config);
      scheduleGlyphPrewarm(config);
    })
    .catch((error: unknown) => {
      if (!configRequest.signal.aborted) {
        messagesLoadFailed = true;
        console.warn('无法加载文字烟花配置', error);
      }
    });

  const launchMessage = (slot: ScheduledMessageSlot, elapsedOffsetSec = 0): void => {
    const { width, height, isPortrait, isMobilePortrait } = getViewport();
    const { message, slotRevealMs, holdSec } = slot;
    const runId = ++activeMessageRunId;
    const compact = width < 640;
    const portraitCompact = isMobilePortrait;
    const chars = Array.from(message.text.replace(/[ \t]+/gu, ' '));
    const hasHandwriting = chars.some((char) => char !== ' ' && !usesLatinFont(char));
    const glyphs: MessageGlyphItem[] = chars.map((char) => {
      if (char === '\n') {
        return { char, advance: 0, points: [], latin: false, space: false, lineBreak: true };
      }
      const latin = usesLatinFont(char);
      const glyph = getGlyph(char, latin);
      return {
        char,
        ...glyph,
        latin,
        space: char === ' ',
        lineBreak: false,
      };
    });

    const maxRowWidth = portraitCompact
      ? width * (hasHandwriting ? 0.9 : 0.88)
      : compact
        ? width * (hasHandwriting ? 0.94 : 0.88)
        : Math.min(width * (hasHandwriting ? 0.9 : 0.8), hasHandwriting ? 1120 : 900);
    const heartWidth = portraitCompact ? 0.94 : 1.02;
    const heartGap = portraitCompact ? 0.24 : 0.34;
    const heartSpanScale = portraitCompact ? 1.04 : 1.12;
    const sideUnits = message.heart ? heartGap + heartWidth / 2 + 0.52 * heartSpanScale : 0;
    const maxRowUnits = portraitCompact
      ? clamp(maxRowWidth / 33, 7.2, hasHandwriting ? 10.2 : 11.5) - 2 * sideUnits
      : maxRowWidth / (compact ? 19 : 34) - 2 * sideUnits;

    const rows = layoutMessageRows(glyphs, maxRowUnits, portraitCompact || isPortrait);

    const maxUnitPx = portraitCompact
      ? hasHandwriting
        ? 52
        : 72
      : hasHandwriting
        ? compact
          ? 38
          : 78
        : compact
          ? 66
          : 118;
    const widestRow = Math.max(1, ...rows.map(({ units }) => units));
    const rowStepRatio = portraitCompact ? 1.24 : 1.18;
    const maxBlockHeight = height * (portraitCompact ? 0.35 : 0.24);
    const rowSpacingUnits = Math.max(0, rows.length - 1) * rowStepRatio;
    const verticalUnitCap = maxBlockHeight / (rowSpacingUnits + 1);
    const totalWidthUnits = widestRow + 2 * sideUnits;
    let unitPx = Math.min(maxRowWidth / totalWidthUnits, verticalUnitCap, maxUnitPx);
    let textCenterX = width / 2;
    let textCenterY = portraitCompact
      ? height * (rows.length >= 4 ? 0.28 : message.author ? 0.295 : 0.31)
      : height * (compact ? 0.28 : 0.31);
    const bounds = rows.length === 4 ? getMessageBounds() : null;
    let authorBounds: { left: number; right: number; bottom: number } | null = null;
    if (bounds) {
      const left = Math.max(0, bounds.left) + 12;
      const right = Math.min(width, bounds.right) - 12;
      const top = Math.max(0, bounds.top) + 12;
      const bottom = Math.min(height, bounds.bottom) - 12;
      const authorSpace = message.author ? (portraitCompact ? 32 : 44) : 0;
      // 署名单独占一行，字号和中心点都要为它留出空间。
      const heightUnits = rowSpacingUnits + 1.3;
      unitPx = Math.min(
        unitPx * 1.25,
        maxRowWidth / totalWidthUnits,
        (right - left) / totalWidthUnits,
        (bottom - top - authorSpace) / heightUnits,
      );
      if (unitPx <= 0) return;

      const halfWidth = (totalWidthUnits * unitPx) / 2;
      const halfHeight = (heightUnits * unitPx) / 2;
      textCenterX = clamp(textCenterX, left + halfWidth, right - halfWidth);
      textCenterY = clamp(textCenterY, top + halfHeight, bottom - authorSpace - halfHeight);
      authorBounds = { left, right, bottom };
    }
    const rowStep = unitPx * rowStepRatio;
    const firstRowY = textCenterY - ((rows.length - 1) * rowStep) / 2;
    const lastIndex = rows.reduce((count, line) => count + line.glyphs.length, 0) - 1;
    const heartDelayMs = message.heart ? 310 : 0;
    const textRevealBudgetMs = Math.max(600, slotRevealMs - heartDelayMs);
    const lineRevealMs = textRevealBudgetMs / Math.max(1, rows.length);
    const revealMs = slotRevealMs;
    const elapsedOffsetMs = Math.max(0, elapsedOffsetSec * 1000);
    const totalSlotMs = revealMs + (MESSAGE_FLIGHT_SEC + holdSec + 0.35) * 1000;
    const remainingSlotMs = Math.max(0, totalSlotMs - elapsedOffsetMs);
    const authorHoldSec = Math.max(
      0.5,
      (revealMs + holdSec * 1000 - Math.max(elapsedOffsetMs, revealMs)) / 1000,
    );

    const heartPoints = message.heart
      ? filterGlyphPointsForSpan(hollowHeartPoints, unitPx * heartSpanScale, true)
      : [];
    const preparedRows = rows.map((line) => ({
      ...line,
      glyphs: line.glyphs.map((entry) => ({
        ...entry,
        points: filterGlyphPointsForSpan(entry.glyph.points, unitPx, false),
      })),
    }));

    messageSparkReserve =
      preparedRows.reduce(
        (sum, line) => sum + line.glyphs.reduce((acc, entry) => acc + entry.points.length, 0),
        0,
      ) +
      heartPoints.length * 2;
    schedule(() => {
      if (runId !== activeMessageRunId) return;
      messageSparkReserve = 0;
    }, remainingSlotMs);
    centerClearUntil =
      getSimTime() +
      Math.max(0, MESSAGE_FLIGHT_SEC + revealMs / 1000 + holdSec + 0.25 - elapsedOffsetSec);
    messageTopY = firstRowY - unitPx * 0.65;
    messageBottomY =
      firstRowY + (rows.length - 1) * rowStep + unitPx * 0.65 + (message.author ? 28 : 0);
    clearAuthorTimer();
    setAuthor(null);

    const lastRow = rows[rows.length - 1];
    const showAuthor = message.author
      ? () => {
          if (runId !== activeMessageRunId || !activeRef.current) return;
          clearAuthorTimer();
          const id = ++authorSeq;
          const authorMaxFont = portraitCompact ? clamp(unitPx * 0.56, 15, 22) : 32;
          const authorLen = Array.from(`——${message.author}`).length;
          const rawAuthorX = textCenterX + (lastRow.units * unitPx) / 2;
          const preferredAuthorX = portraitCompact
            ? clamp(rawAuthorX, width * 0.58, width * 0.94)
            : rawAuthorX;
          const authorX = authorBounds ? Math.min(authorBounds.right, preferredAuthorX) : preferredAuthorX;
          const authorWidth = authorBounds ? authorX - authorBounds.left : width * 0.88;
          const authorFontSize = Math.min(authorMaxFont, authorWidth / authorLen);
          const rawAuthorY = firstRowY + (rows.length - 1) * rowStep + unitPx * 0.58 + 5;
          const authorY = authorBounds
            ? Math.min(rawAuthorY, authorBounds.bottom - authorFontSize * 1.2)
            : portraitCompact
              ? Math.min(rawAuthorY, height * 0.51)
              : rawAuthorY;

          setAuthor({
            id,
            name: message.author,
            x: authorX,
            y: authorY,
            holdSec: authorHoldSec,
            fontSize: authorFontSize,
          });
          authorClearTimer = window.setTimeout(() => {
            authorClearTimer = null;
            setAuthor((current) => (current?.id === id ? null : current));
          }, authorHoldSec * 1000 + 200);
        }
      : undefined;

    const totalGlyphCount = lastIndex + 1;
    let catchupCount = 0;
    let index = 0;
    preparedRows.forEach((line, lineIndex) => {
      const rowLeft = textCenterX - (line.units * unitPx) / 2;
      const rowY = firstRowY + lineIndex * rowStep;
      const lineStepMs = line.glyphs.length > 1 ? lineRevealMs / (line.glyphs.length - 1) : 0;
      line.glyphs.forEach(({ glyph, center, points }, glyphIndex) => {
        const targetX = rowLeft + center * unitPx;
        const offsetMs = lineIndex * lineRevealMs + glyphIndex * lineStepMs;
        const isLast = index === lastIndex;
        const silentLaunch = glyph.latin ? index % 2 === 1 : index % 3 !== 0;
        const ramp = glyph.latin ? 8 : 9;

        const rawDelayMs = offsetMs - elapsedOffsetMs;
        const launchDelayMs =
          rawDelayMs >= 0
            ? rawDelayMs
            : Math.min(180, (catchupCount++ * 180) / Math.max(1, totalGlyphCount));
        const glyphHoldSec =
          rawDelayMs >= 0
            ? (revealMs - offsetMs) / 1000 + holdSec
            : (revealMs + holdSec * 1000 - elapsedOffsetMs - launchDelayMs) / 1000;

        if (glyphHoldSec >= 0.45) {
          schedule(() => {
            if (!activeRef.current || runId !== activeMessageRunId) return;
            spawnRocket({
              startX: targetX,
              targetX,
              targetY: rowY,
              kind: 'glyph',
              outerRamp: ramp,
              innerRamp: ramp,
              flightDurationOverride: MESSAGE_FLIGHT_SEC,
              glyphPoints: points,
              glyphSpanPx: unitPx,
              glyphHoldSec,
              silentLaunch,
              silentBurst: !glyph.latin && !isLast && silentLaunch,
              isMotto: !glyph.latin,
              onBurst: isLast && !message.heart ? showAuthor : undefined,
            });
          }, launchDelayMs);
        }
        index++;
      });
    });

    if (message.heart) {
      const heartOffsetX = (widestRow / 2 + heartGap + heartWidth / 2) * unitPx;
      const heartDelayAdjustedMs = Math.max(0, revealMs - elapsedOffsetMs);
      const heartHoldSec =
        (revealMs + holdSec * 1000 - Math.max(elapsedOffsetMs, revealMs)) / 1000;
      if (heartHoldSec >= 0.45) {
        schedule(() => {
          if (!activeRef.current || runId !== activeMessageRunId) return;
          for (const side of [-1, 1]) {
            const targetX = textCenterX + side * heartOffsetX;
            spawnRocket({
              startX: targetX,
              targetX,
              targetY: textCenterY - unitPx * 0.04,
              kind: 'hollowHeart',
              outerRamp: 7,
              innerRamp: 7,
              flightDurationOverride: MESSAGE_FLIGHT_SEC,
              glyphPoints: heartPoints,
              glyphSpanPx: unitPx * heartSpanScale,
              glyphHoldSec: heartHoldSec,
              silentLaunch: side === 1,
              silentBurst: side === 1,
              onBurst: side === 1 ? showAuthor : undefined,
            });
          }
        }, heartDelayAdjustedMs);
      }
    }
  };

  const resetOnActivate = (shouldPlayMessages: boolean) => {
    centerClearUntil = 0;
    lastDispatchedSlotIndex = -1;
    activeSlotEndSec = -Infinity;
    activeSlotIsLast = false;
    syncedInitialSlot = false;
    activeMessageRunId++;
    messagesFinished = !shouldPlayMessages;
    finaleTriggered = !shouldPlayMessages;
    inFinaleQuietWindow = false;
  };

  const resetOnDeactivate = () => {
    centerClearUntil = 0;
    syncedInitialSlot = false;
    activeMessageRunId++;
    finaleTriggered = false;
    inFinaleQuietWindow = false;
    messageSparkReserve = 0;
    clearAuthorTimer();
    setAuthor(null);
  };

  const handleVisibilityResume = (timelineSec: number) => {
    if (timelineSec >= activeSlotEndSec) {
      activeMessageRunId++;
      messageSparkReserve = 0;
      centerClearUntil = 0;
      clearAuthorTimer();
      setAuthor(null);
    }
  };

  const step = (timelineSec: number, onEnsureOpeningShow: () => void) => {
    if (messagesLoadFailed && !messagesFinished) {
      messagesFinished = true;
      onMessagesFinishedRef.current?.(true);
      onEnsureOpeningShow();
      return;
    }

    if (scheduleSlots.length === 0) return;
    const lastSlot = scheduleSlots[scheduleSlots.length - 1];

    if (!syncedInitialSlot) {
      syncedInitialSlot = true;
      if (timelineSec >= lastSlot.endSec) {
        lastDispatchedSlotIndex = scheduleSlots.length - 1;
        activeSlotEndSec = lastSlot.endSec;
        activeSlotIsLast = true;
        messagesFinished = true;
        finaleTriggered = true;
        inFinaleQuietWindow = false;
        onMessagesFinishedRef.current?.(true);
        onEnsureOpeningShow();
      } else {
        const currentIdx = scheduleSlots.findIndex((slot) => slot.endSec > timelineSec);
        if (currentIdx !== -1) {
          const slot = scheduleSlots[currentIdx];
          if (timelineSec < slot.startSec) {
            lastDispatchedSlotIndex = currentIdx - 1;
            if (currentIdx === 0) {
              onEnsureOpeningShow();
            }
          } else {
            lastDispatchedSlotIndex = currentIdx;
            activeSlotEndSec = slot.endSec;
            activeSlotIsLast = slot.isLast;
            const remainingSec = slot.endSec - timelineSec;
            if (remainingSec >= MIN_JOIN_MESSAGE_REMAINING_SEC) {
              launchMessage(slot, timelineSec - slot.startSec);
            }
          }
        }
      }
      return;
    }

    const finaleBurstSec = Math.min(FINALE_TRIGGER_SEC, lastSlot.endSec);
    const quietStartSec = finaleBurstSec - FINALE_QUIET_LEAD_SEC;
    const launchStartSec = finaleBurstSec - FINALE_FLIGHT_SEC;
    inFinaleQuietWindow = !finaleTriggered && timelineSec >= quietStartSec;
    if (!finaleTriggered && timelineSec >= launchStartSec) {
      finaleTriggered = true;
      inFinaleQuietWindow = false;
      onFinaleTrigger?.();
    }

    if (activeSlotIsLast && !messagesFinished && timelineSec >= activeSlotEndSec) {
      messagesFinished = true;
      if (!onFinaleTrigger) {
        onMessagesFinishedRef.current?.(false);
      }
    }

    while (lastDispatchedSlotIndex + 1 < scheduleSlots.length) {
      const nextSlot = scheduleSlots[lastDispatchedSlotIndex + 1];
      if (timelineSec < nextSlot.startSec) break;

      lastDispatchedSlotIndex = nextSlot.index;
      activeSlotEndSec = nextSlot.endSec;
      activeSlotIsLast = nextSlot.isLast;

      if (timelineSec >= nextSlot.endSec) {
        if (nextSlot.isLast && !messagesFinished) {
          messagesFinished = true;
          onMessagesFinishedRef.current?.(true);
        }
        continue;
      }

      const elapsedInSlot = Math.max(0, timelineSec - nextSlot.startSec);
      const remainingSec = nextSlot.endSec - timelineSec;
      if (elapsedInSlot <= 0.5) {
        launchMessage(nextSlot, 0);
      } else if (remainingSec >= MIN_JOIN_MESSAGE_REMAINING_SEC) {
        launchMessage(nextSlot, elapsedInSlot);
      }
      break;
    }
  };

  const dispose = () => {
    configRequest.abort();
    cancelGlyphPrewarm?.();
    clearAuthorTimer();
  };

  return {
    getMessageSparkReserve: () => messageSparkReserve,
    getCenterClearUntil: () => centerClearUntil,
    getMessageTopY: () => messageTopY,
    getMessageBottomY: () => messageBottomY,
    isMessagesFinished: () => messagesFinished,
    isInFinaleQuietWindow: () => inFinaleQuietWindow,
    resetOnActivate,
    resetOnDeactivate,
    handleVisibilityResume,
    step,
    dispose,
  };
}
