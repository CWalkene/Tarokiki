import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  Diff,
  Eraser,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { StarSparkle } from '../components/EditorialOrnaments';
import { useLocale } from '../context/LocaleContext';
import {
  MAX_RADIX,
  MIN_RADIX,
  SIGNED_BIT_WIDTHS,
  type ParsedRadixNumber,
  type SignedBitWidth,
  type SignedCodeKind,
  type StandardBase,
  clampRadix,
  detectPrefixedRadix,
  extractHexColorPreview,
  formatParsedNumber,
  formatSignedBinary,
  formatSignedRangeLabel,
  getAllowedCharsetDescription,
  getRadixPrefix,
  parseRadixString,
  parseSignedBinaryString,
} from '../utils/radixConverter';

type CardId = 'bin' | 'oct' | 'dec' | 'hex' | 'custom';
type CopyTargetId = CardId | SignedCodeKind;
type SourceMode =
  | { kind: 'radix'; base: number }
  | { kind: 'signed'; code: SignedCodeKind };

interface RadixCardMeta {
  id: CardId;
  base: number;
  accentText: string;
  accentBadge: string;
  activeBorder: string;
  glowShadow: string;
}

const STANDARD_BASES: readonly StandardBase[] = [2, 8, 10, 16];
const QUICK_CUSTOM_BASES = [3, 6, 12, 24, 32, 36] as const;

const STANDARD_CARD_METAS: readonly RadixCardMeta[] = [
  {
    id: 'bin',
    base: 2,
    accentText: 'text-cyan-200',
    accentBadge: 'border-cyan-300/35 bg-cyan-300/12 text-cyan-200',
    activeBorder: 'border-cyan-300/55',
    glowShadow: 'shadow-[0_18px_44px_-20px_rgba(103,232,249,0.48)]',
  },
  {
    id: 'oct',
    base: 8,
    accentText: 'text-amber-200',
    accentBadge: 'border-amber-300/35 bg-amber-300/12 text-amber-200',
    activeBorder: 'border-amber-300/55',
    glowShadow: 'shadow-[0_18px_44px_-20px_rgba(245,211,155,0.44)]',
  },
  {
    id: 'dec',
    base: 10,
    accentText: 'text-rose-200',
    accentBadge: 'border-rose-300/35 bg-rose-300/12 text-rose-200',
    activeBorder: 'border-rose-300/55',
    glowShadow: 'shadow-[0_18px_44px_-20px_rgba(239,177,201,0.48)]',
  },
  {
    id: 'hex',
    base: 16,
    accentText: 'text-violet-200',
    accentBadge: 'border-violet-300/35 bg-violet-300/12 text-violet-200',
    activeBorder: 'border-violet-300/55',
    glowShadow: 'shadow-[0_18px_44px_-20px_rgba(197,165,223,0.48)]',
  },
];

const CUSTOM_CARD_META: Omit<RadixCardMeta, 'base'> = {
  id: 'custom',
  accentText: 'text-emerald-200',
  accentBadge: 'border-emerald-300/35 bg-emerald-300/12 text-emerald-200',
  activeBorder: 'border-emerald-300/55',
  glowShadow: 'shadow-[0_18px_44px_-20px_rgba(110,231,183,0.44)]',
};

interface SignedCardMeta {
  kind: SignedCodeKind;
  accentText: string;
  accentBadge: string;
  activeBorder: string;
  glowShadow: string;
  signBitHighlight: string;
}

const SIGNED_CARD_METAS: readonly SignedCardMeta[] = [
  {
    kind: 'signMagnitude',
    accentText: 'text-sky-200',
    accentBadge: 'border-sky-300/35 bg-sky-300/12 text-sky-200',
    activeBorder: 'border-sky-300/55',
    glowShadow: 'shadow-[0_18px_44px_-20px_rgba(125,211,252,0.46)]',
    signBitHighlight: 'bg-sky-300/20 text-sky-100',
  },
  {
    kind: 'onesComplement',
    accentText: 'text-teal-200',
    accentBadge: 'border-teal-300/35 bg-teal-300/12 text-teal-200',
    activeBorder: 'border-teal-300/55',
    glowShadow: 'shadow-[0_18px_44px_-20px_rgba(94,234,212,0.44)]',
    signBitHighlight: 'bg-teal-300/20 text-teal-100',
  },
  {
    kind: 'twosComplement',
    accentText: 'text-pink-200',
    accentBadge: 'border-pink-300/35 bg-pink-300/12 text-pink-200',
    activeBorder: 'border-pink-300/55',
    glowShadow: 'shadow-[0_18px_44px_-20px_rgba(244,114,182,0.46)]',
    signBitHighlight: 'bg-pink-300/20 text-pink-100',
  },
];

interface RadixResultCardProps {
  meta: RadixCardMeta;
  tag: string;
  name: string;
  activeSourceLabel: string;
  copyLabel: string;
  copiedLabel: string;
  truncatedHint: string;
  customBaseLabel: string;
  isSource: boolean;
  isCopied: boolean;
  parsedValue: ParsedRadixNumber | null;
  hexColorPreview: string | null;
  digitCountLabel: (digits: number) => string;
  onCopy: (cardId: CopyTargetId, raw: string) => void;
  onCustomBaseChange?: (nextBase: number) => void;
}

const RadixResultCard = memo<RadixResultCardProps>(
  ({
    meta,
    tag,
    name,
    activeSourceLabel,
    copyLabel,
    copiedLabel,
    truncatedHint,
    customBaseLabel,
    isSource,
    isCopied,
    parsedValue,
    hexColorPreview,
    digitCountLabel,
    onCopy,
    onCustomBaseChange,
  }) => {
    const isCustom = meta.id === 'custom';

    const formatted = useMemo(() => {
      if (!parsedValue) return null;
      return formatParsedNumber(parsedValue, meta.base, {
        group: true,
        uppercase: true,
        fractionPrecision: 12,
      });
    }, [parsedValue, meta.base]);

    const digitLen = formatted ? formatted.raw.replace(/[-.]/g, '').length : 0;

    return (
      <article
        className={`glass-card radix-card flex flex-col justify-between rounded-[1.5rem] p-5 ${
          isCustom ? 'sm:col-span-2' : ''
        } ${isSource ? `${meta.activeBorder} ${meta.glowShadow}` : 'hover:border-white/25'}`}
      >
        {/* 卡片顶部标签与操作 */}
        <div className="flex min-h-[26px] flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              className={`radix-mono rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-wider ${meta.accentBadge}`}
            >
              {tag}
            </span>
            <span className="text-sm font-medium text-[var(--color-ink)]">{name}</span>
            {isSource && (
              <span className="rounded-full bg-white/12 px-2 py-0.5 text-[10px] font-medium text-white/90">
                {activeSourceLabel}
              </span>
            )}
          </div>

          {isCopied && (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300/50 bg-emerald-400/20 px-2.5 py-0.5 text-[11px] font-medium text-emerald-100">
              <Check className="h-3 w-3" aria-hidden="true" />
              <span>{copiedLabel}</span>
            </span>
          )}
        </div>

        {/* 自定义进制专属滑块与常用基底快捷胶囊 */}
        {isCustom && onCustomBaseChange && (
          <div className="mt-3.5 flex flex-col gap-2.5 rounded-2xl border border-white/8 bg-black/25 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-1 items-center gap-3">
              <SlidersHorizontal
                className="h-3.5 w-3.5 shrink-0 text-emerald-200"
                aria-hidden="true"
              />
              <input
                type="range"
                min={MIN_RADIX}
                max={MAX_RADIX}
                value={meta.base}
                onChange={(e) => onCustomBaseChange(Number(e.target.value))}
                aria-label={customBaseLabel}
                className="radix-slider w-full max-w-[260px]"
              />
              <span className="radix-mono w-14 shrink-0 text-xs font-semibold text-emerald-200">
                Base {meta.base}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {QUICK_CUSTOM_BASES.map((presetBase) => (
                <button
                  key={presetBase}
                  type="button"
                  onClick={() => onCustomBaseChange(presetBase)}
                  className={`radix-mono rounded-full px-2 py-0.5 text-[11px] transition-colors ${
                    meta.base === presetBase
                      ? 'bg-emerald-300/25 font-semibold text-emerald-100'
                      : 'bg-white/[0.04] text-[var(--color-ink-soft)] hover:bg-white/10 hover:text-white'
                  }`}
                >
                  B{presetBase}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* 主结果数值：点击直接复制无空格、无前缀的大写数值 */}
        <button
          type="button"
          disabled={!formatted}
          onClick={() => formatted && onCopy(meta.id, formatted.raw)}
          title={formatted ? copyLabel : undefined}
          className={`mt-4 block w-full rounded-xl border border-white/6 bg-black/25 px-3.5 py-3 text-left transition-colors ${
            formatted
              ? 'cursor-pointer hover:border-white/20 hover:bg-black/35'
              : 'cursor-default'
          }`}
        >
          {formatted ? (
            <p
              className={`radix-mono break-all text-lg leading-relaxed font-semibold tracking-wider sm:text-xl ${meta.accentText}`}
            >
              {formatted.display}
            </p>
          ) : (
            <p className="radix-mono text-lg leading-relaxed font-semibold tracking-wider text-[var(--color-ink-mute)] sm:text-xl">
              NaN
            </p>
          )}
        </button>

        {/* 底部元信息 */}
        <div className="mt-2.5 flex items-center justify-between text-[11px] text-[var(--color-ink-mute)]">
          <span className="radix-mono">{formatted ? digitCountLabel(digitLen) : 'NaN'}</span>
          <div className="flex items-center gap-2">
            {meta.id === 'hex' && hexColorPreview && (
              <span className="inline-flex items-center gap-1.5 text-white/80">
                <span
                  className="h-2.5 w-2.5 rounded-full border border-white/40"
                  style={{ backgroundColor: hexColorPreview }}
                />
                <span className="radix-mono">{hexColorPreview}</span>
              </span>
            )}
            {formatted?.truncatedFraction && (
              <span className="text-amber-200/80">{truncatedHint}</span>
            )}
          </div>
        </div>
      </article>
    );
  },
);

RadixResultCard.displayName = 'RadixResultCard';

interface SignedBinaryCardProps {
  meta: SignedCardMeta;
  tag: string;
  name: string;
  bitWidth: SignedBitWidth;
  parsedValue: ParsedRadixNumber | null;
  isSource: boolean;
  isCopied: boolean;
  activeSourceLabel: string;
  copyLabel: string;
  copiedLabel: string;
  signBitBadge: (bit: '0' | '1') => string;
  integerOnlyLabel: string;
  overflowLabel: string;
  overflowRangeLabel: (bits: number) => string;
  switchToBitsLabel: (bits: number) => string;
  maxRangeExceededLabel: string;
  onCopy: (targetId: CopyTargetId, raw: string) => void;
  onSwitchBitWidth: (bits: SignedBitWidth) => void;
}

const SignedBinaryCard = memo<SignedBinaryCardProps>(
  ({
    meta,
    tag,
    name,
    bitWidth,
    parsedValue,
    isSource,
    isCopied,
    activeSourceLabel,
    copyLabel,
    copiedLabel,
    signBitBadge,
    integerOnlyLabel,
    overflowLabel,
    overflowRangeLabel,
    switchToBitsLabel,
    maxRangeExceededLabel,
    onCopy,
    onSwitchBitWidth,
  }) => {
    const result = useMemo(
      () => formatSignedBinary(parsedValue, meta.kind, bitWidth),
      [parsedValue, meta.kind, bitWidth],
    );

    const rangeLabel = useMemo(
      () => formatSignedRangeLabel(meta.kind, bitWidth),
      [meta.kind, bitWidth],
    );

    const valueSizeClass =
      bitWidth >= 32
        ? 'text-sm leading-relaxed tracking-wide sm:text-[15px]'
        : 'text-lg leading-relaxed tracking-wider sm:text-xl';

    return (
      <article
        className={`glass-card radix-card flex flex-col justify-between rounded-[1.5rem] p-5 ${
          isSource ? `${meta.activeBorder} ${meta.glowShadow}` : 'hover:border-white/25'
        }`}
      >
        {/* 卡片顶部标签与复制状态 */}
        <div className="flex min-h-[26px] flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              className={`radix-mono rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-wider ${meta.accentBadge}`}
            >
              {tag}
            </span>
            <span className="text-sm font-medium text-[var(--color-ink)]">{name}</span>
            {isSource && (
              <span className="rounded-full bg-white/12 px-2 py-0.5 text-[10px] font-medium text-white/90">
                {activeSourceLabel}
              </span>
            )}
          </div>

          {isCopied && (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300/50 bg-emerald-400/20 px-2.5 py-0.5 text-[11px] font-medium text-emerald-100">
              <Check className="h-3 w-3" aria-hidden="true" />
              <span>{copiedLabel}</span>
            </span>
          )}
        </div>

        {/* 主结果位串：点击复制无空格二进制串 */}
        <button
          type="button"
          disabled={!result.ok}
          onClick={() => result.ok && onCopy(meta.kind, result.raw)}
          title={result.ok ? copyLabel : undefined}
          className={`mt-4 block w-full rounded-xl border border-white/6 bg-black/25 px-3.5 py-3 text-left transition-colors ${
            result.ok ? 'cursor-pointer hover:border-white/20 hover:bg-black/35' : 'cursor-default'
          }`}
        >
          {result.ok ? (
            <p className={`radix-mono break-all font-semibold ${valueSizeClass} ${meta.accentText}`}>
              <span className={`rounded px-1 py-0.5 ${meta.signBitHighlight}`}>
                {result.display[0]}
              </span>
              <span>{result.display.slice(1)}</span>
            </p>
          ) : (
            <p className="radix-mono text-lg leading-relaxed font-semibold tracking-wider text-[var(--color-ink-mute)] sm:text-xl">
              {result.reason === 'overflow' ? overflowLabel : 'NaN'}
            </p>
          )}
        </button>

        {/* 底部元信息 / 溢出切换提示 */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--color-ink-mute)]">
          {result.ok ? (
            <>
              <span className="radix-mono text-white/75">{result.hex}</span>
              <span className="radix-mono rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] text-[var(--color-ink-soft)]">
                {signBitBadge(result.signBit)}
              </span>
            </>
          ) : result.reason === 'overflow' ? (
            <>
              <span className="text-amber-200/85">{overflowRangeLabel(bitWidth)}</span>
              {result.suggestedWidth ? (
                <button
                  type="button"
                  onClick={() => onSwitchBitWidth(result.suggestedWidth!)}
                  className="radix-mono rounded-full border border-amber-300/35 bg-amber-300/12 px-2 py-0.5 text-[10px] font-medium text-amber-100 transition-colors hover:border-amber-300/60 hover:bg-amber-300/20"
                >
                  {switchToBitsLabel(result.suggestedWidth)}
                </button>
              ) : (
                <span className="text-rose-200/80">{maxRangeExceededLabel}</span>
              )}
            </>
          ) : result.reason === 'fraction' ? (
            <>
              <span className="text-amber-200/80">{integerOnlyLabel}</span>
              <span className="radix-mono">{rangeLabel}</span>
            </>
          ) : (
            <>
              <span className="radix-mono">NaN</span>
              <span className="radix-mono">{rangeLabel}</span>
            </>
          )}
        </div>
      </article>
    );
  },
);

SignedBinaryCard.displayName = 'SignedBinaryCard';

export const RadixLabPage: React.FC = () => {
  const { t } = useLocale();

  const [sourceMode, setSourceMode] = useState<SourceMode>({ kind: 'radix', base: 10 });
  const [customBase, setCustomBase] = useState<number>(36);
  const [bitWidth, setBitWidth] = useState<SignedBitWidth>(8);
  const [rawInput, setRawInput] = useState<string>('');

  const [copiedId, setCopiedId] = useState<CopyTargetId | null>(null);
  const [autoNotice, setAutoNotice] = useState<string | null>(null);

  const copyTimerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  const parseOutcome = useMemo(
    () =>
      sourceMode.kind === 'radix'
        ? parseRadixString(rawInput, sourceMode.base)
        : parseSignedBinaryString(rawInput, sourceMode.code, bitWidth),
    [rawInput, sourceMode, bitWidth],
  );

  const parsedValue = parseOutcome.ok ? parseOutcome.value : null;

  const showAutoNotice = useCallback((msg: string) => {
    setAutoNotice(msg);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setAutoNotice(null);
      noticeTimerRef.current = null;
    }, 2400);
  }, []);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = e.target.value;

    // 粘贴或输入带明确进制前缀（如 0x / 0b / 0o / #RRGGBB）时自动识别并切换源进制
    const detected = detectPrefixedRadix(next);
    if (detected) {
      if (sourceMode.kind === 'signed' && detected.radix === 2) {
        setRawInput(detected.stripped);
        return;
      }
      if (sourceMode.kind !== 'radix' || detected.radix !== sourceMode.base) {
        setSourceMode({ kind: 'radix', base: detected.radix });
        setRawInput(detected.stripped);
        showAutoNotice(t.radix.autoDetectedPrefix(detected.radix));
        return;
      }
    }

    setRawInput(next);
  };

  const handleSwitchSourceBase = useCallback(
    (nextBase: number) => {
      const safe = clampRadix(nextBase);
      if (parsedValue) {
        const formatted = formatParsedNumber(parsedValue, safe, {
          group: false,
          uppercase: true,
        });
        setRawInput(formatted.raw);
      }
      setSourceMode({ kind: 'radix', base: safe });
      inputRef.current?.focus();
    },
    [parsedValue],
  );

  const handleSwitchSignedSource = useCallback(
    (code: SignedCodeKind) => {
      if (parsedValue) {
        const direct = formatSignedBinary(parsedValue, code, bitWidth);
        if (direct.ok) {
          setRawInput(direct.raw);
        } else if (direct.reason === 'overflow' && direct.suggestedWidth) {
          const nextWidth = direct.suggestedWidth;
          const expanded = formatSignedBinary(parsedValue, code, nextWidth);
          setBitWidth(nextWidth);
          setRawInput(expanded.ok ? expanded.raw : '');
        } else {
          setRawInput('');
        }
      }
      setSourceMode({ kind: 'signed', code });
      inputRef.current?.focus();
    },
    [parsedValue, bitWidth],
  );

  const handleBitWidthChange = useCallback(
    (nextWidth: SignedBitWidth) => {
      setBitWidth(nextWidth);
      if (sourceMode.kind === 'signed' && parsedValue) {
        const formatted = formatSignedBinary(parsedValue, sourceMode.code, nextWidth);
        if (formatted.ok) {
          setRawInput(formatted.raw);
        }
      }
    },
    [sourceMode, parsedValue],
  );

  const handleCustomBaseChange = useCallback(
    (nextCustom: number) => {
      const safe = clampRadix(nextCustom);
      const wasUsingCustom =
        sourceMode.kind === 'radix' &&
        sourceMode.base === customBase &&
        !STANDARD_BASES.includes(sourceMode.base as StandardBase);
      setCustomBase(safe);
      if (wasUsingCustom) {
        if (parsedValue) {
          const formatted = formatParsedNumber(parsedValue, safe, {
            group: false,
            uppercase: true,
          });
          setRawInput(formatted.raw);
        }
        setSourceMode({ kind: 'radix', base: safe });
      }
    },
    [sourceMode, customBase, parsedValue],
  );

  const handleNegate = () => {
    if (parsedValue) {
      if (parsedValue.integer === 0n && parsedValue.fracNum === 0n) return;
      const toggled: ParsedRadixNumber = {
        ...parsedValue,
        negative: !parsedValue.negative,
      };
      if (sourceMode.kind === 'radix') {
        const formatted = formatParsedNumber(toggled, sourceMode.base, {
          group: false,
          uppercase: true,
        });
        setRawInput(formatted.raw);
      } else {
        const formatted = formatSignedBinary(toggled, sourceMode.code, bitWidth);
        if (formatted.ok) {
          setRawInput(formatted.raw);
        } else if (formatted.reason === 'overflow' && formatted.suggestedWidth) {
          const nextWidth = formatted.suggestedWidth;
          const expanded = formatSignedBinary(toggled, sourceMode.code, nextWidth);
          if (expanded.ok) {
            setBitWidth(nextWidth);
            setRawInput(expanded.raw);
          }
        }
      }
      return;
    }

    if (sourceMode.kind === 'radix') {
      const trimmed = rawInput.trim();
      if (!trimmed) return;
      setRawInput(trimmed.startsWith('-') ? trimmed.slice(1) : `-${trimmed}`);
    }
  };

  const handleClear = () => {
    setRawInput('');
    inputRef.current?.focus();
  };

  const handleCopy = useCallback(async (cardId: CopyTargetId, raw: string) => {
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(raw);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied) {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = raw;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        copied = document.execCommand('copy');
        document.body.removeChild(textarea);
      } catch {
        copied = false;
      }
    }

    if (copied) {
      setCopiedId(cardId);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedId(null);
        copyTimerRef.current = null;
      }, 1500);
    }
  }, []);

  const customCardMeta = useMemo<RadixCardMeta>(
    () => ({ ...CUSTOM_CARD_META, base: customBase }),
    [customBase],
  );

  const hexColorPreview = useMemo(
    () => (parsedValue ? extractHexColorPreview(parsedValue) : null),
    [parsedValue],
  );

  const integerBitLength = parsedValue
    ? parsedValue.integer === 0n
      ? 1
      : parsedValue.integer.toString(2).length
    : null;

  const activeSourceBadge =
    sourceMode.kind === 'radix'
      ? getRadixPrefix(sourceMode.base) || `B${sourceMode.base}`
      : `${t.radix.signed.codes[sourceMode.code].prefix} ${bitWidth}b`;

  const sourceHelperText =
    sourceMode.kind === 'radix'
      ? `Base ${sourceMode.base} · ${getAllowedCharsetDescription(sourceMode.base)}`
      : t.radix.signed.inputHint(bitWidth, t.radix.signed.codes[sourceMode.code].name);

  return (
    <>
      {/* 静态纯渐变星轨暗夜背景：无 blur 滤镜、无每帧动画，零 GPU 持续合成负担 */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#070611] [contain:strict]"
        style={{
          backgroundImage: [
            'radial-gradient(62% 48% at 18% 8%, rgba(103, 232, 249, 0.14), transparent 70%)',
            'radial-gradient(58% 50% at 86% 36%, rgba(239, 177, 201, 0.14), transparent 72%)',
            'radial-gradient(54% 46% at 46% 96%, rgba(167, 139, 250, 0.11), transparent 72%)',
          ].join(', '),
        }}
      >
        <div className="radix-grid-bg absolute inset-0" />
      </div>

      <div className="relative z-10 flex flex-1 flex-col pt-4 pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))] md:pt-8 md:pb-16">
        {/* 顶部返回按钮 */}
        <div className="page-rise flex items-center">
          <Link
            to="/tools"
            data-portal-to="/tools"
            className="glass-card inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-2 text-xs font-medium text-[var(--color-ink-soft)] transition-all hover:-translate-x-0.5 hover:text-[var(--color-ink)] sm:px-4 sm:text-[13px]"
          >
            <ArrowLeft className="h-3.5 w-3.5 shrink-0 text-[var(--color-rose)]" />
            <span>{t.common.backToTools}</span>
          </Link>
        </div>

        {/* 刊物风暗夜页眉 */}
        <header className="page-rise mt-7 max-w-3xl [--page-rise-delay:70ms] md:mt-10">
          <p className="eyebrow inline-flex items-center gap-2">
            <StarSparkle size={12} className="text-[var(--color-rose)]" />
            <span>{t.radix.eyebrow}</span>
          </p>
          <h1 className="font-display page-title mt-2.5 text-3xl font-medium text-[var(--color-ink)] md:text-5xl">
            <span className="text-dream">{t.radix.title}</span>
          </h1>
          <p className="mt-2.5 text-sm leading-relaxed text-[var(--color-ink-soft)] md:text-[15px]">
            {t.radix.subtitle}
          </p>
        </header>

        {/* 主交互区 */}
        <div
          aria-label={t.radix.sectionAriaLabel}
          className="page-rise-list mt-7 flex flex-col gap-5 lg:mt-9 lg:gap-6"
        >
          {/* 核心星轨输入控制台 */}
          <section className="glass-card-strong relative overflow-hidden rounded-[1.85rem] p-5 sm:p-6 md:p-7">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-[1.5px] bg-gradient-to-r from-transparent via-cyan-300/60 via-40% to-transparent"
            />

            {/* 源进制选择条 */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-xs font-medium text-[var(--color-ink-mute)]">
                  {t.radix.sourceBaseLabel}
                </span>
                {STANDARD_BASES.map((base) => {
                  const active = sourceMode.kind === 'radix' && sourceMode.base === base;
                  const shortTag =
                    base === 2 ? 'BIN 2' : base === 8 ? 'OCT 8' : base === 10 ? 'DEC 10' : 'HEX 16';
                  return (
                    <button
                      key={base}
                      type="button"
                      onClick={() => handleSwitchSourceBase(base)}
                      className={`radix-mono rounded-full border px-3 py-1 text-xs font-medium transition-all ${
                        active
                          ? 'border-rose-300/60 bg-gradient-to-r from-cyan-400/25 via-violet-400/25 to-rose-300/30 text-white shadow-[0_0_18px_-4px_rgba(239,177,201,0.65)]'
                          : 'border-white/12 bg-white/[0.04] text-[var(--color-ink-soft)] hover:border-white/25 hover:text-white'
                      }`}
                    >
                      {shortTag}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => handleSwitchSourceBase(customBase)}
                  className={`radix-mono rounded-full border px-3 py-1 text-xs font-medium transition-all ${
                    sourceMode.kind === 'radix' &&
                    !STANDARD_BASES.includes(sourceMode.base as StandardBase)
                      ? 'border-emerald-300/60 bg-emerald-400/20 text-emerald-100 shadow-[0_0_16px_-4px_rgba(110,231,183,0.55)]'
                      : 'border-white/12 bg-white/[0.04] text-[var(--color-ink-soft)] hover:border-emerald-300/35 hover:text-emerald-100'
                  }`}
                >
                  {t.radix.customBaseShort(customBase)}
                </button>

                <span
                  aria-hidden="true"
                  className="mx-1 hidden h-4 w-px bg-white/15 sm:inline-block"
                />

                {SIGNED_CARD_METAS.map((signedMeta) => {
                  const active =
                    sourceMode.kind === 'signed' && sourceMode.code === signedMeta.kind;
                  const label = t.radix.signed.codes[signedMeta.kind].short;
                  return (
                    <button
                      key={signedMeta.kind}
                      type="button"
                      onClick={() => handleSwitchSignedSource(signedMeta.kind)}
                      className={`rounded-full border px-3 py-1 text-xs font-medium transition-all ${
                        active
                          ? `${signedMeta.activeBorder} bg-white/14 text-white ${signedMeta.glowShadow}`
                          : 'border-white/12 bg-white/[0.04] text-[var(--color-ink-soft)] hover:border-white/25 hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              {/* 快捷操作按钮 */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleNegate}
                  title={t.radix.negate}
                  aria-label={t.radix.negate}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-white/12 bg-white/[0.05] text-[var(--color-ink-soft)] transition-all hover:border-white/30 hover:text-white active:scale-95"
                >
                  <Diff className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleClear}
                  title={t.radix.clear}
                  aria-label={t.radix.clear}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-white/12 bg-white/[0.05] text-[var(--color-ink-soft)] transition-all hover:border-rose-300/40 hover:text-rose-200 active:scale-95"
                >
                  <Eraser className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* 核心等宽输入槽：永久保持稳定挂载，绝不阻止编辑 */}
            <div className="mt-4 flex items-center gap-3 rounded-2xl border border-white/14 bg-black/35 px-4 py-3.5 transition-colors focus-within:border-cyan-300/55 focus-within:shadow-[0_0_24px_-10px_rgba(103,232,249,0.4)] sm:px-5 sm:py-4">
              <span className="radix-mono shrink-0 rounded-lg border border-white/12 bg-white/[0.06] px-2 py-1 text-xs font-semibold text-cyan-200">
                {activeSourceBadge}
              </span>
              <input
                ref={inputRef}
                type="text"
                value={rawInput}
                onChange={handleInputChange}
                spellCheck={false}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="characters"
                aria-label={t.radix.inputLabel}
                className="radix-mono radix-source-input w-full min-w-0 bg-transparent text-xl font-semibold tracking-wider text-white sm:text-2xl md:text-3xl"
              />
              {integerBitLength !== null && (
                <span className="radix-mono hidden shrink-0 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] text-[var(--color-ink-soft)] sm:inline-flex">
                  {t.radix.bitCount(integerBitLength)}
                </span>
              )}
            </div>

            {/* 合法字符提示 / 前缀识别提示 / RGB 色卡彩蛋 */}
            <div className="mt-2.5 flex min-h-[20px] flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                {autoNotice ? (
                  <p className="inline-flex items-center gap-1.5 text-cyan-200">
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{autoNotice}</span>
                  </p>
                ) : (
                  <p className="text-[var(--color-ink-mute)]">{sourceHelperText}</p>
                )}
              </div>

              {hexColorPreview && (
                <div
                  title={t.radix.colorSwatchHint}
                  className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-black/35 px-2.5 py-0.5 text-[11px] text-white/90"
                >
                  <span
                    className="h-3 w-3 rounded-full border border-white/40 shadow-sm"
                    style={{ backgroundColor: hexColorPreview }}
                  />
                  <span className="radix-mono">{hexColorPreview}</span>
                  <span className="hidden text-[var(--color-ink-mute)] sm:inline">
                    · {t.radix.colorSwatchHint}
                  </span>
                </div>
              )}
            </div>
          </section>

          {/* 全进制棱镜矩阵卡片（BIN / OCT / DEC / HEX + 自定义 2–36 进制） */}
          <section className="grid gap-3.5 sm:grid-cols-2 lg:gap-4">
            {STANDARD_CARD_METAS.map((meta) => {
              const baseMeta = t.radix.bases[meta.id];
              return (
                <RadixResultCard
                  key={meta.id}
                  meta={meta}
                  tag={baseMeta.tag}
                  name={baseMeta.name}
                  activeSourceLabel={t.radix.activeSource}
                  copyLabel={t.radix.copy}
                  copiedLabel={t.radix.copied}
                  truncatedHint={t.radix.truncatedHint}
                  customBaseLabel={t.radix.customBaseLabel}
                  isSource={sourceMode.kind === 'radix' && sourceMode.base === meta.base}
                  isCopied={copiedId === meta.id}
                  parsedValue={parsedValue}
                  hexColorPreview={meta.id === 'hex' ? hexColorPreview : null}
                  digitCountLabel={t.radix.digitCount}
                  onCopy={handleCopy}
                />
              );
            })}

            <RadixResultCard
              meta={customCardMeta}
              tag={`BASE ${customBase}`}
              name={t.radix.bases.custom.name}
              activeSourceLabel={t.radix.activeSource}
              copyLabel={t.radix.copy}
              copiedLabel={t.radix.copied}
              truncatedHint={t.radix.truncatedHint}
              customBaseLabel={t.radix.customBaseLabel}
              isSource={sourceMode.kind === 'radix' && sourceMode.base === customBase}
              isCopied={copiedId === 'custom'}
              parsedValue={parsedValue}
              hexColorPreview={null}
              digitCountLabel={t.radix.digitCount}
              onCopy={handleCopy}
              onCustomBaseChange={handleCustomBaseChange}
            />
          </section>

          {/* 原码 / 反码 / 补码定长有符号编码矩阵 */}
          <section className="flex flex-col gap-3.5 lg:gap-4">
            <div className="glass-card flex flex-wrap items-center justify-between gap-3 rounded-[1.5rem] px-5 py-3.5">
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                <h2 className="text-sm font-semibold text-[var(--color-ink)]">
                  {t.radix.signed.sectionTitle}
                </h2>
                <span className="text-xs text-[var(--color-ink-mute)]">
                  {t.radix.signed.sectionEyebrow}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-xs font-medium text-[var(--color-ink-mute)]">
                  {t.radix.signed.bitWidthLabel}
                </span>
                {SIGNED_BIT_WIDTHS.map((width) => {
                  const active = bitWidth === width;
                  return (
                    <button
                      key={width}
                      type="button"
                      onClick={() => handleBitWidthChange(width)}
                      className={`radix-mono rounded-full border px-2.5 py-0.5 text-xs font-medium transition-all ${
                        active
                          ? 'border-pink-300/60 bg-pink-300/20 text-white shadow-[0_0_14px_-4px_rgba(244,114,182,0.55)]'
                          : 'border-white/12 bg-white/[0.04] text-[var(--color-ink-soft)] hover:border-white/25 hover:text-white'
                      }`}
                    >
                      {t.radix.signed.bitWidthOption(width)}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-3.5 md:grid-cols-3 lg:gap-4">
              {SIGNED_CARD_METAS.map((meta) => {
                const codeMeta = t.radix.signed.codes[meta.kind];
                return (
                  <SignedBinaryCard
                    key={meta.kind}
                    meta={meta}
                    tag={codeMeta.tag}
                    name={codeMeta.name}
                    bitWidth={bitWidth}
                    parsedValue={parsedValue}
                    isSource={sourceMode.kind === 'signed' && sourceMode.code === meta.kind}
                    isCopied={copiedId === meta.kind}
                    activeSourceLabel={t.radix.activeSource}
                    copyLabel={t.radix.copy}
                    copiedLabel={t.radix.copied}
                    signBitBadge={t.radix.signed.signBitBadge}
                    integerOnlyLabel={t.radix.signed.integerOnly}
                    overflowLabel={t.radix.signed.overflowLabel}
                    overflowRangeLabel={t.radix.signed.overflowRange}
                    switchToBitsLabel={t.radix.signed.switchToBits}
                    maxRangeExceededLabel={t.radix.signed.maxRangeExceeded}
                    onCopy={handleCopy}
                    onSwitchBitWidth={handleBitWidthChange}
                  />
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </>
  );
};
