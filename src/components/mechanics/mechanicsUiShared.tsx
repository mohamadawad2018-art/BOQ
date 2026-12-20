import React from 'react';
import { AlertTriangle } from 'lucide-react';

export function fmtNum(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return val.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

export function fmtUsd(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return (
    '$' +
    val.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}

export const INPUT_CELL_CLASS =
  'w-full min-h-[38px] rounded-lg bg-amber-50 border border-amber-300/90 px-2.5 py-1.5 text-xs font-semibold text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-400/70 transition-colors';

export const INPUT_NUM_CLASS = `${INPUT_CELL_CLASS} font-num text-center`;

export const LOCKED_CELL_CLASS =
  'px-2.5 py-2 text-xs font-num text-center text-slate-200 bg-[#0b0f19]/60 border-l border-slate-800/70 select-text';

export const EXAMPLE_ROW_CLASS =
  'bg-slate-800/50 text-slate-400 border-b border-slate-700/80 text-xs';

export const IncompleteAlertBanner: React.FC<{ visible: boolean }> = ({ visible }) => {
  if (!visible) return null;
  return (
    <div className="flex items-center gap-2.5 rounded-xl border border-amber-500/45 bg-amber-500/12 px-4 py-2.5 text-xs sm:text-sm font-bold text-amber-300">
      <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
      <span>⚠ يوجد أسطر ناقصة أو بلا سعر وغير محسوبة</span>
    </div>
  );
};

export const MechanicsExportFooter: React.FC<{
  onExportExcel: () => void;
  exportStatus: 'idle' | 'generating' | 'done';
  exportError?: string | null;
}> = ({ onExportExcel, exportStatus, exportError }) => {
  return (
    <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/80 print:hidden">
      <div className="text-xs text-slate-400">
        {exportError ? (
          <span className="text-rose-400 font-semibold">{exportError}</span>
        ) : exportStatus === 'done' ? (
          <span className="text-emerald-400 font-semibold">تم إنشاء التقرير</span>
        ) : (
          <span>يتم تصدير جميع التبويبات الثمانية بصيغة Excel مع المعادلات الحية</span>
        )}
      </div>
      <button
        type="button"
        onClick={onExportExcel}
        disabled={exportStatus === 'generating'}
        className="inline-flex items-center gap-2 min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 px-4 py-2 text-xs sm:text-sm font-bold text-white shadow-[0_0_20px_-6px_rgba(16,185,129,0.55)] transition-colors whitespace-nowrap"
      >
        <img src="./excel-logo.png" alt="تصدير Excel" className="h-5 w-5 shrink-0 object-contain" />
        <span>
          {exportStatus === 'generating'
            ? 'جاري إنشاء التقرير…'
            : exportStatus === 'done'
            ? 'تم إنشاء التقرير'
            : 'تصدير تقرير Excel'}
        </span>
      </button>
    </div>
  );
};
