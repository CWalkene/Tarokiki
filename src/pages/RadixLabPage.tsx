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
  type ParsedRadixNumber,
  type StandardBase,
  clampRadix,
  detectPrefixedRadix,
  extractHexColorPreview,
  formatParsedNumber,
  getAllowedCharsetDescription,
  getRadixPrefix,
  parseRadixString,
} from '../utils/radixConverter';

type CardId = 'bin' | 'oct' | 'dec' | 'hex' | 'custom';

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
  onCopy: (cardId: CardId, raw: string) => void;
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

export const RadixLabPage: React.FC = () => {
  const { t } = useLocale();

  const [sourceBase, setSourceBase] = useState<number>(10);
  const [customBase, setCustomBase] = useState<number>(36);
  const [rawInput, setRawInput] = useState<string>('');

  const [copiedId, setCopiedId] = useState<CardId | null>(null);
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
    () => parseRadixString(rawInput, sourceBase),
    [rawInput, sourceBase],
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
    if (detected && detected.radix !== sourceBase) {
      setSourceBase(detected.radix);
      setRawInput(detected.stripped);
      showAutoNotice(t.radix.autoDetectedPrefix(detected.radix));
      return;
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
      setSourceBase(safe);
      inputRef.current?.focus();
    },
    [parsedValue],
  );

  const handleCustomBaseChange = useCallback(
    (nextCustom: number) => {
      const safe = clampRadix(nextCustom);
      const wasUsingCustom =
        sourceBase === customBase && !STANDARD_BASES.includes(sourceBase as StandardBase);
      setCustomBase(safe);
      if (wasUsingCustom) {
        if (parsedValue) {
          const formatted = formatParsedNumber(parsedValue, safe, {
            group: false,
            uppercase: true,
          });
          setRawInput(formatted.raw);
        }
        setSourceBase(safe);
      }
    },
    [sourceBase, customBase, parsedValue],
  );

  const handleNegate = () => {
    if (parsedValue) {
      if (parsedValue.integer === 0n && parsedValue.fracNum === 0n) return;
      const toggled: ParsedRadixNumber = {
        ...parsedValue,
        negative: !parsedValue.negative,
      };
      const formatted = formatParsedNumber(toggled, sourceBase, {
        group: false,
        uppercase: true,
      });
      setRawInput(formatted.raw);
      return;
    }

    const trimmed = rawInput.trim();
    if (!trimmed) return;
    setRawInput(trimmed.startsWith('-') ? trimmed.slice(1) : `-${trimmed}`);
  };

  const handleClear = () => {
    setRawInput('');
    inputRef.current?.focus();
  };

  const handleCopy = useCallback(async (cardId: CardId, raw: string) => {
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
        <div className="flex items-center">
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
        <header className="fade-up mt-7 max-w-3xl md:mt-10">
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
          className="mt-7 flex flex-col gap-5 lg:mt-9 lg:gap-6"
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
                  const active = sourceBase === base;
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
                    !STANDARD_BASES.includes(sourceBase as StandardBase)
                      ? 'border-emerald-300/60 bg-emerald-400/20 text-emerald-100 shadow-[0_0_16px_-4px_rgba(110,231,183,0.55)]'
                      : 'border-white/12 bg-white/[0.04] text-[var(--color-ink-soft)] hover:border-emerald-300/35 hover:text-emerald-100'
                  }`}
                >
                  {t.radix.customBaseShort(customBase)}
                </button>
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
                {getRadixPrefix(sourceBase) || `B${sourceBase}`}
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
                  <p className="text-[var(--color-ink-mute)]">
                    Base {sourceBase} · {getAllowedCharsetDescription(sourceBase)}
                  </p>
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
                  isSource={sourceBase === meta.base}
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
              isSource={sourceBase === customBase}
              isCopied={copiedId === 'custom'}
              parsedValue={parsedValue}
              hexColorPreview={null}
              digitCountLabel={t.radix.digitCount}
              onCopy={handleCopy}
              onCustomBaseChange={handleCustomBaseChange}
            />
          </section>
        </div>
      </div>
    </>
  );
};
