import React, { useEffect, useRef } from 'react';

export interface AdminCheckboxProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'size'> {
  checked: boolean;
  indeterminate?: boolean;
  size?: 'sm' | 'md';
  tone?: 'rose' | 'amber' | 'danger';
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
    focus: 'peer-focus-visible:ring-[var(--color-rose)]/45',
  },
  amber: {
    unchecked:
      'border-[#e5d5bc] bg-white/95 shadow-[inset_0_1px_1.5px_rgba(124,77,16,0.05)] group-hover:border-[#e0ad58] group-hover:bg-[#fffbf2]',
    checked:
      'border-transparent bg-[linear-gradient(135deg,#e8bc6b_0%,#cc8e33_100%)] shadow-[0_2px_7px_-2px_rgba(204,142,51,0.52),inset_0_1px_0_rgba(255,255,255,0.3)] group-hover:brightness-[1.03]',
    focus: 'peer-focus-visible:ring-[#e0ad58]/45',
  },
  danger: {
    unchecked:
      'border-[#e8c6cc] bg-white/95 shadow-[inset_0_1px_1.5px_rgba(154,48,66,0.06)] group-hover:border-[#d65e73] group-hover:bg-[#fff5f6]',
    checked:
      'border-transparent bg-[linear-gradient(135deg,#e56b7f_0%,#bf354c_100%)] shadow-[0_2px_8px_-2px_rgba(191,53,76,0.55),inset_0_1px_0_rgba(255,255,255,0.28)] group-hover:brightness-[1.03]',
    focus: 'peer-focus-visible:ring-[#d65e73]/45',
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
  const interactive = !disabled && !readOnly;

  return (
    <label
      className={`group inline-flex select-none items-center ${sizeStyle.gap} ${
        disabled ? 'cursor-not-allowed opacity-50' : readOnly ? 'cursor-default' : 'cursor-pointer'
      } ${className}`}
    >
      <input
        {...inputProps}
        ref={inputRef}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        readOnly={readOnly}
        className="peer sr-only"
      />
      <span
        aria-hidden="true"
        className={`relative inline-flex shrink-0 items-center justify-center border-[1.5px] transition-[background,border-color,box-shadow,transform,filter] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none peer-focus-visible:ring-2 peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-[#fff9f5] ${sizeStyle.box} ${toneStyle.focus} ${
          active ? toneStyle.checked : toneStyle.unchecked
        } ${interactive ? 'group-active:scale-[0.88]' : ''}`}
      >
        <svg
          viewBox="0 0 16 16"
          fill="none"
          className={`${sizeStyle.icon} text-white drop-shadow-[0_1px_1px_rgba(61,42,77,0.16)]`}
        >
          <path
            d="M3.5 8.4L6.6 11.4L12.5 4.8"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{
              strokeDasharray: 16,
              strokeDashoffset: checked && !indeterminate ? 0 : 16,
              opacity: checked && !indeterminate ? 1 : 0,
              transition:
                'stroke-dashoffset 200ms cubic-bezier(0.22, 1, 0.36, 1) 25ms, opacity 120ms ease',
            }}
            className="motion-reduce:!transition-none"
          />
          <path
            d="M4.2 8H11.8"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            style={{
              opacity: indeterminate ? 1 : 0,
              transform: indeterminate ? 'scaleX(1)' : 'scaleX(0.4)',
              transformOrigin: 'center',
              transition: 'opacity 140ms ease, transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
            className="motion-reduce:!transition-none"
          />
        </svg>
      </span>
      {label !== undefined && <span className={labelClassName}>{label}</span>}
    </label>
  );
};
