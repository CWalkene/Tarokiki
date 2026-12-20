import React, { useEffect, useRef } from 'react';
import { Check, Minus } from 'lucide-react';

export interface AdminCheckboxProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'size'> {
  checked: boolean;
  indeterminate?: boolean;
  size?: 'sm' | 'md';
  tone?: 'rose' | 'amber';
  label?: React.ReactNode;
  labelClassName?: string;
}

const SIZE_CLASSES = {
  sm: {
    box: 'h-4 w-4 rounded-[5px]',
    icon: 'h-3 w-3',
    gap: 'gap-1.5',
  },
  md: {
    box: 'h-[18px] w-[18px] rounded-[6px]',
    icon: 'h-3.5 w-3.5',
    gap: 'gap-2',
  },
} as const;

const TONE_CLASSES = {
  rose: {
    unchecked:
      'border-[#dfd0da] bg-white/95 shadow-[inset_0_1px_1.5px_rgba(61,42,77,0.05)] group-hover:border-[var(--color-rose)] group-hover:bg-[#fff9fb]',
    checked:
      'border-transparent bg-[linear-gradient(135deg,#e8a4bd_0%,#c97595_100%)] shadow-[0_2px_7px_-2px_rgba(201,117,149,0.58),inset_0_1px_0_rgba(255,255,255,0.28)] group-hover:brightness-[1.03]',
    focus: 'focus-visible:ring-[var(--color-rose)]/45',
  },
  amber: {
    unchecked:
      'border-[#e5d5bc] bg-white/95 shadow-[inset_0_1px_1.5px_rgba(124,77,16,0.05)] group-hover:border-[#e0ad58] group-hover:bg-[#fffbf2]',
    checked:
      'border-transparent bg-[linear-gradient(135deg,#e8bc6b_0%,#cc8e33_100%)] shadow-[0_2px_7px_-2px_rgba(204,142,51,0.52),inset_0_1px_0_rgba(255,255,255,0.3)] group-hover:brightness-[1.03]',
    focus: 'focus-visible:ring-[#e0ad58]/45',
  },
} as const;

export const AdminCheckbox: React.FC<AdminCheckboxProps> = ({
  checked,
  indeterminate = false,
  size = 'md',
  tone = 'rose',
  label,
  labelClassName = '',
  className = '',
  disabled = false,
  readOnly = false,
  ...inputProps
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.indeterminate = indeterminate;
    }
  }, [indeterminate]);

  const active = checked || indeterminate;
  const sizeStyle = SIZE_CLASSES[size];
  const toneStyle = TONE_CLASSES[tone];
  const cursorClass = disabled
    ? 'cursor-not-allowed'
    : readOnly
      ? 'cursor-default'
      : 'cursor-pointer';

  return (
    <label
      className={`group inline-flex select-none items-center ${sizeStyle.gap} ${cursorClass} ${
        disabled ? 'opacity-50' : ''
      } ${className}`}
    >
      <span className={`relative inline-flex shrink-0 ${sizeStyle.box}`}>
        <input
          {...inputProps}
          ref={inputRef}
          type="checkbox"
          checked={checked}
          disabled={disabled}
          readOnly={readOnly}
          className={`m-0 h-full w-full appearance-none border-[1.5px] transition-[background,border-color,box-shadow,transform,filter] duration-150 ease-out motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-[#fff9f5] ${sizeStyle.box} ${cursorClass} ${toneStyle.focus} ${
            active ? toneStyle.checked : toneStyle.unchecked
          } ${!disabled && !readOnly ? 'active:scale-[0.9]' : ''}`}
        />
        {active && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center text-white drop-shadow-[0_1px_1px_rgba(61,42,77,0.16)]"
          >
            {indeterminate ? (
              <Minus className={sizeStyle.icon} strokeWidth={3} />
            ) : (
              <Check className={sizeStyle.icon} strokeWidth={3} />
            )}
          </span>
        )}
      </span>
      {label !== undefined && <span className={labelClassName}>{label}</span>}
    </label>
  );
};
