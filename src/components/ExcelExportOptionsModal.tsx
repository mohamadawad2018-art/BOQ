import React from 'react';
import { FileSpreadsheet, Percent, Settings2, X } from 'lucide-react';

interface ExcelExportOptionsModalProps {
  open: boolean;
  targetTitle: string;
  includeWastage: boolean;
  configuredWastageCount: number;
  onToggleIncludeWastage: (next: boolean) => void;
  onOpenWastageManager: () => void;
  onConfirmExport: () => void;
  onClose: () => void;
}

export const ExcelExportOptionsModal: React.FC<ExcelExportOptionsModalProps> = ({
  open,
  targetTitle,
  includeWastage,
  configuredWastageCount,
  onToggleIncludeWastage,
  onOpenWastageManager,
  onConfirmExport,
  onClose,
}) => {
  if (!open) return null;

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="خيارات تصدير ملف Excel"
        className="w-full max-w-md rounded-2xl border border-slate-700 bg-[#111827] p-5 shadow-2xl space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-500/35 bg-emerald-500/15 text-emerald-300">
              <FileSpreadsheet className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-slate-100 truncate">
                تصدير إلى Excel (.xlsx)
              </h3>
              <p className="text-[11px] text-slate-400 truncate">{targetTitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-700 bg-[#0b0f19] text-slate-400 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Wastage Toggle */}
        <label className="flex items-start gap-3 rounded-xl border border-slate-700 bg-[#0b0f19]/85 p-3.5 cursor-pointer select-none hover:border-amber-400/50 transition-colors">
          <input
            type="checkbox"
            checked={includeWastage}
            onChange={(e) => onToggleIncludeWastage(e.target.checked)}
            className="mt-0.5 h-5 w-5 shrink-0 accent-amber-500 cursor-pointer"
          />
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 text-xs sm:text-sm font-bold text-slate-100">
              <Percent className="h-3.5 w-3.5 text-amber-300" />
              <span>تضمين نسب الهدر في جدول الإكسل</span>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              {includeWastage
                ? 'سيُضاف عمودا «نسبة الهدر (%)» و«الكمية الإجمالية (بعد الهدر)» بمعادلات إكسل حية، وتُحدّث الإجماليات الفرعية والعامة تلقائياً.'
                : 'سيتم تصدير ملف الإكسل كما هو تماماً بالكميات الصافية فقط دون أي تعديل.'}
            </p>
          </div>
        </label>

        {/* Link to Wastage Manager */}
        <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-[#0b0f19]/50 px-3 py-2 text-[11px]">
          <span className="text-slate-400">
            البنود ذات نسبة هدر مخصصة:{' '}
            <strong className="font-num text-amber-300">{configuredWastageCount}</strong>
          </span>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenWastageManager();
            }}
            className="inline-flex items-center gap-1 font-bold text-cyan-300 hover:text-cyan-200"
          >
            <Settings2 className="h-3.5 w-3.5" />
            <span>إدارة نسب الهدر</span>
          </button>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] rounded-xl border border-slate-700 bg-[#0b0f19] px-4 text-xs sm:text-sm font-semibold text-slate-300 hover:bg-slate-800 transition-colors"
          >
            إلغاء
          </button>
          <button
            type="button"
            onClick={onConfirmExport}
            className="inline-flex items-center gap-1.5 min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-500 px-5 text-xs sm:text-sm font-bold text-white transition-colors"
          >
            <FileSpreadsheet className="h-4 w-4" />
            <span>تصدير Excel</span>
          </button>
        </div>
      </div>
    </div>
  );
};
