import React, { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';

interface NumericInputProps {
  label?: string;
  value: number;
  onChange: (val: number) => void;
  onCommit?: (val: number) => void;
  unit?: string;
  placeholder?: string;
  min?: number;
  max?: number;
  step?: string;
  className?: string;
  accent?: 'emerald' | 'cyan';
  disabled?: boolean;
}

export const NumericInput: React.FC<NumericInputProps> = ({
  label,
  value,
  onChange,
  onCommit,
  unit,
  placeholder = '0',
  min = 0,
  max,
  className = '',
  accent = 'emerald',
  disabled = false,
}) => {
  const [text, setText] = useState<string>(value === 0 ? '' : String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setText(value === 0 ? '' : String(value));
    }
  }, [value, focused]);

  const parseNormalized = (rawInput: string): number | null => {
    const raw = rawInput.replace(/[\u060C\u066B,]/g, '.').trim();
    const normalized = raw
      .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
      .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
    if (normalized === '') return 0;
    if (!/^\d*\.?\d*$/.test(normalized)) return null;
    const parsed = parseFloat(normalized);
    if (isNaN(parsed)) return 0;
    const clampedMin = Math.max(min, parsed);
    return max !== undefined ? Math.min(max, clampedMin) : clampedMin;
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value.replace(/[\u060C\u066B,]/g, '.');
    const normalized = raw
      .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
      .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
    if (normalized === '' || /^\d*\.?\d*$/.test(normalized)) {
      setText(normalized);
      const nextVal = parseNormalized(normalized);
      if (nextVal !== null) {
        onChange(nextVal);
      }
    }
  };

  const focusRing =
    accent === 'cyan'
      ? 'focus-within:border-cyan-400/70 focus-within:ring-2 focus-within:ring-cyan-500/20'
      : 'focus-within:border-emerald-400/70 focus-within:ring-2 focus-within:ring-emerald-500/20';

  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      {label && (
        <label className="text-xs font-medium text-slate-400 select-none truncate">
          {label}
        </label>
      )}
      <div
        className={`flex items-center gap-2 w-full min-h-[44px] rounded-xl bg-[#0b0f19] border border-slate-700/80 px-3 transition-all ${
          disabled ? 'opacity-50' : ''
        } ${focusRing}`}
      >
        <input
          type="text"
          inputMode="decimal"
          disabled={disabled}
          value={text}
          placeholder={placeholder}
          onFocus={(e) => {
            setFocused(true);
            e.target.select();
          }}
          onBlur={() => {
            setFocused(false);
            const resolved = parseNormalized(text);
            const finalVal = resolved !== null ? resolved : value;
            onChange(finalVal);
            setText(finalVal === 0 ? '' : String(finalVal));
            if (onCommit) onCommit(finalVal);
          }}
          onChange={handleChange}
          className="font-num flex-1 min-w-[60px] w-full min-h-[42px] bg-transparent text-base font-medium text-slate-100 placeholder:text-slate-600 outline-none"
        />
        {unit && (
          <span className="shrink-0 text-xs font-medium text-slate-400 select-none whitespace-nowrap">
            {unit}
          </span>
        )}
      </div>
    </div>
  );
};

interface ConfirmModalProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  open,
  title,
  message,
  confirmLabel = 'تأكيد الحذف',
  cancelLabel = 'إلغاء',
  danger = true,
  onConfirm,
  onCancel,
}) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div
        role="dialog"
        aria-modal="true"
        className="modal-scroll-safe w-full max-w-md rounded-2xl bg-[#111827] border border-slate-700/80 p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                danger ? 'bg-rose-500/15 text-rose-400' : 'bg-emerald-500/15 text-emerald-400'
              }`}
            >
              <AlertTriangle className="h-5 w-5" />
            </div>
            <h3 className="text-base font-semibold text-slate-100">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-slate-200 transition-colors"
            aria-label="إغلاق"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-3 text-sm leading-relaxed text-slate-300">{message}</p>

        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-700 text-sm font-medium text-slate-300 hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`min-h-[44px] px-5 py-2 rounded-xl text-sm font-semibold text-white transition-colors whitespace-nowrap ${
              danger
                ? 'bg-rose-600 hover:bg-rose-500'
                : 'bg-emerald-600 hover:bg-emerald-500'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
