import React, { useEffect, useRef, useState } from 'react';
import { Check, Delete, X } from 'lucide-react';
import type { CadWallThickness } from '../../types/cad';
import { parseDecimalInput, sanitizeDecimalDraft } from '../../utils/wallMergeEngine';

export interface MiniCadQuickLengthModalProps {
  open: boolean;
  mode: 'wall' | 'sketch' | 'dimension';
  initialLength: number;
  wallThickness: CadWallThickness;
  onChangeWallThickness?: (t: CadWallThickness) => void;
  onConfirm: (lengthMeters: number) => void;
  onCancel: () => void;
}

const QUICK_LENGTH_PRESETS = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 6];
const WALL_THICKNESS_OPTIONS: Array<{ value: CadWallThickness; label: string }> = [
  { value: 0.1, label: '10 سم' },
  { value: 0.15, label: '15 سم' },
  { value: 0.2, label: '20 سم' },
];

export const MiniCadQuickLengthModal: React.FC<MiniCadQuickLengthModalProps> = ({
  open,
  mode,
  initialLength,
  wallThickness,
  onChangeWallThickness,
  onConfirm,
  onCancel,
}) => {
  const [value, setValue] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const rounded = Math.max(0.1, Math.round(initialLength * 100) / 100);
    setValue(rounded.toFixed(2).replace(/\.?0+$/, ''));
    const timer = window.setTimeout(() => {
      inputRef.current?.select();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [open, initialLength]);

  if (!open) return null;

  const title =
    mode === 'wall'
      ? 'الطول الدقيق للجدار (متر)'
      : mode === 'dimension'
        ? 'تأكيد طول خط البُعد (متر)'
        : 'الطول الدقيق للخط (متر)';

  const parsed = parseDecimalInput(value);
  const isValid = Number.isFinite(parsed) && parsed >= 0.05 && parsed <= 500;

  const handleDigit = (d: string) => {
    setValue((prev) => {
      if (d === '.') {
        if (prev.includes('.')) return prev;
        return prev === '' ? '0.' : `${prev}.`;
      }
      if (prev === '0') return d;
      if (prev.length >= 6) return prev;
      return prev + d;
    });
  };

  const handleBackspace = () => {
    setValue((prev) => prev.slice(0, -1));
  };

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!isValid) return;
    onConfirm(Math.round(parsed * 1000) / 1000);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/70 p-2 backdrop-blur-xs sm:items-center sm:p-4"
      dir="rtl"
      onClick={onCancel}
    >
      <form
        noValidate
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-2xl border border-cyan-500/40 bg-[#111827] p-4 shadow-2xl shadow-cyan-950/50"
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-100">{title}</h3>
          <button
            type="button"
            onClick={onCancel}
            aria-label="إغلاق"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-700/80 bg-slate-800/80 text-slate-300 active:scale-95"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Numeric input display */}
        <div className="mb-3 flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-[#0b0f19] px-3 py-2">
          <input
            ref={inputRef}
            type="text"
            inputMode="decimal"
            dir="ltr"
            value={value}
            onChange={(e) => {
              setValue(sanitizeDecimalDraft(e.target.value));
            }}
            placeholder="4.25"
            className="font-num w-full bg-transparent text-left text-2xl font-bold tracking-tight text-emerald-300 tabular-nums outline-none"
          />
          <span className="shrink-0 text-sm font-semibold text-slate-400">متر</span>
        </div>

        {/* Wall thickness quick selector */}
        {mode === 'wall' && onChangeWallThickness && (
          <div className="mb-3">
            <div className="mb-1.5 text-[11px] font-semibold text-slate-400">سماكة الجدار</div>
            <div className="grid grid-cols-3 gap-1.5">
              {WALL_THICKNESS_OPTIONS.map((opt) => {
                const active = wallThickness === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => onChangeWallThickness(opt.value)}
                    className={`min-h-[40px] rounded-xl border text-xs font-bold transition ${
                      active
                        ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                        : 'border-slate-700/70 bg-slate-800/60 text-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Quick preset chips */}
        <div className="mb-3 flex flex-wrap gap-1.5">
          {QUICK_LENGTH_PRESETS.map((len) => (
            <button
              key={len}
              type="button"
              onClick={() => {
                setValue(String(len));
              }}
              className="font-num min-h-[34px] min-w-[44px] flex-1 rounded-lg border border-slate-700/80 bg-slate-800/70 px-2 text-xs font-bold text-slate-200 tabular-nums active:border-cyan-400 active:bg-cyan-500/20"
            >
              {len}م
            </button>
          ))}
        </div>

        {/* Compact thumb keypad */}
        <div className="mb-3 grid grid-cols-3 gap-1.5" dir="ltr">
          {['7', '8', '9', '4', '5', '6', '1', '2', '3', '.', '0'].map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => handleDigit(key)}
              className="font-num flex min-h-[44px] items-center justify-center rounded-xl border border-slate-700/70 bg-slate-900/90 text-base font-bold text-slate-100 tabular-nums active:scale-95 active:bg-slate-800"
            >
              {key}
            </button>
          ))}
          <button
            type="button"
            onClick={handleBackspace}
            aria-label="مسح"
            className="flex min-h-[44px] items-center justify-center rounded-xl border border-slate-700/70 bg-slate-800/90 text-amber-300 active:scale-95"
          >
            <Delete className="h-4 w-4" />
          </button>
        </div>

        {/* Actions */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[46px] rounded-xl border border-slate-700 bg-slate-800/80 text-sm font-bold text-slate-300 active:scale-95"
          >
            إلغاء
          </button>
          <button
            type="submit"
            disabled={!isValid}
            className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-emerald-400/60 bg-emerald-600 text-sm font-bold text-white shadow-lg shadow-emerald-950/50 active:scale-95 disabled:opacity-40"
          >
            <Check className="h-4 w-4" />
            <span>اعتماد الطول</span>
          </button>
        </div>
      </form>
    </div>
  );
};
