import React, { useMemo, useState } from 'react';
import { Calculator, Check, Plus, X } from 'lucide-react';
import { formatNum, round2 } from '../utils/calculations';
import { parseSidesExpression } from '../utils/roomMetrics';

interface SidesSumHelperProps {
  /** Label shown inside the tray heading (e.g. "أضلاع المحيط الرئيسي"). */
  title: string;
  /** Called with the rounded summed perimeter length (m). */
  onApply: (sum: number) => void;
  /** Visual accent color matching the parent section. */
  accent?: 'emerald' | 'cyan';
}

export const SidesSumHelper: React.FC<SidesSumHelperProps> = ({
  title,
  onApply,
  accent = 'emerald',
}) => {
  const [open, setOpen] = useState(false);
  const [expr, setExpr] = useState('');
  const [sides, setSides] = useState<number[]>([]);

  const draftValues = useMemo(() => parseSidesExpression(expr), [expr]);
  const allValues = useMemo(() => [...sides, ...draftValues], [sides, draftValues]);
  const total = useMemo(
    () => round2(allValues.reduce((acc, v) => acc + v, 0)),
    [allValues]
  );

  const handleAddDraft = () => {
    if (draftValues.length === 0) return;
    setSides((prev) => [...prev, ...draftValues]);
    setExpr('');
  };

  const handleRemoveSide = (idx: number) => {
    setSides((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleApply = () => {
    if (total <= 0) return;
    onApply(total);
    setSides([]);
    setExpr('');
    setOpen(false);
  };

  const handleClear = () => {
    setSides([]);
    setExpr('');
  };

  const isCyan = accent === 'cyan';

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`inline-flex items-center gap-1.5 min-h-[32px] px-2.5 py-1 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
          isCyan
            ? 'border-cyan-500/35 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20'
            : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
        }`}
      >
        <Calculator className="h-3.5 w-3.5 shrink-0" />
        <span>جمع أضلاع</span>
      </button>
    );
  }

  return (
    <div
      className={`w-full rounded-xl bg-[#0b0f19] border p-3 space-y-2.5 ${
        isCyan ? 'border-cyan-500/40' : 'border-emerald-500/40'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
            isCyan ? 'text-cyan-300' : 'text-emerald-300'
          }`}
        >
          <Calculator className="h-3.5 w-3.5 shrink-0" />
          <span>{title}</span>
        </span>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-slate-200 transition-colors"
          aria-label="إغلاق حاسبة جمع الأضلاع"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex items-center gap-2">
        <input
          type="text"
          inputMode="text"
          dir="ltr"
          value={expr}
          onChange={(e) => setExpr(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleAddDraft();
            }
          }}
          placeholder="4.2 + 3.5 + 1.8"
          className={`font-num flex-1 min-w-0 min-h-[42px] rounded-xl bg-[#111827] border border-slate-700/80 px-3 text-sm text-slate-100 placeholder:text-slate-500 outline-none transition-colors ${
            isCyan ? 'focus:border-cyan-400/70' : 'focus:border-emerald-400/70'
          }`}
        />
        <button
          type="button"
          onClick={handleAddDraft}
          disabled={draftValues.length === 0}
          className="inline-flex items-center gap-1 min-h-[42px] px-3 rounded-xl border border-slate-700 bg-[#111827] text-xs font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>إضافة</span>
        </button>
      </div>

      <p className="text-[11px] text-slate-500">
        اكتب الأضلاع مفصولة بـ (+) أو مسافة (يدعم الأرقام العربية والفاصلة)، ثم اضغط تطبيق.
      </p>

      {sides.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {sides.map((val, idx) => (
            <button
              key={`${val}-${idx}`}
              type="button"
              onClick={() => handleRemoveSide(idx)}
              title="حذف هذا الضلع"
              className="font-num inline-flex items-center gap-1 min-h-[30px] px-2 rounded-lg bg-slate-800/90 border border-slate-700 text-xs font-medium text-slate-200 hover:border-rose-500/50 hover:text-rose-200 transition-colors"
            >
              <span>{formatNum(val)}</span>
              <X className="h-3 w-3 text-slate-400" />
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800/80">
        <div className="text-xs text-slate-300">
          المجموع ({allValues.length} {allValues.length === 1 ? 'ضلع' : 'أضلاع'}):{' '}
          <strong className={`font-num text-sm ${isCyan ? 'text-cyan-300' : 'text-emerald-400'}`}>
            {formatNum(total)}
          </strong>{' '}
          <span className="text-slate-500">م.ط</span>
        </div>

        <div className="flex items-center gap-2">
          {(sides.length > 0 || expr.trim().length > 0) && (
            <button
              type="button"
              onClick={handleClear}
              className="min-h-[38px] px-2.5 rounded-lg text-xs font-medium text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors"
            >
              مسح
            </button>
          )}
          <button
            type="button"
            onClick={handleApply}
            disabled={total <= 0}
            className={`inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl text-xs font-semibold text-white disabled:opacity-40 transition-colors whitespace-nowrap ${
              isCyan ? 'bg-cyan-600 hover:bg-cyan-500' : 'bg-emerald-600 hover:bg-emerald-500'
            }`}
          >
            <Check className="h-3.5 w-3.5" />
            <span>تطبيق المجموع</span>
          </button>
        </div>
      </div>
    </div>
  );
};
