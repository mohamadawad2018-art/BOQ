import React from 'react';
import { Printer } from 'lucide-react';
import { MechanicsState, MechanicsSummaryTotals } from '../../types/mechanics';
import {
  IncompleteAlertBanner,
  fmtNum,
  fmtUsd,
} from './mechanicsUiShared';

interface Props {
  state: MechanicsState;
  totals: MechanicsSummaryTotals;
  onExportExcel: () => void;
  exportStatus: 'idle' | 'generating' | 'done';
  exportError?: string | null;
}

export const MechanicsFinalTotalTab: React.FC<Props> = ({
  state,
  totals,
  onExportExcel,
  exportStatus,
  exportError,
}) => {
  const grand = totals.grandTotalCost;
  const pct = (val: number) => (grand > 0 ? ((val / grand) * 100).toFixed(1) + '%' : '0.0%');

  const sections = [
    {
      label: '1. أعمال التكييف (HVAC)',
      summary: `${fmtNum(totals.hvacAreaSum)} م² · ${fmtNum(totals.hvacUnitCountSum)} قطعة · ${fmtNum(totals.hvacInstalledTonsSum)} Ton مركّب`,
      cost: totals.hvacTotalCostSum,
      incomplete: totals.hvacHasIncomplete,
    },
    {
      label: '2. نظام VRF',
      summary: `${fmtNum(totals.vrfAreaSum)} م²`,
      cost: totals.vrfTotalCostSum,
      incomplete: totals.vrfHasIncomplete,
    },
    {
      label: '3. مراوح الخلاءات وفتحات EAV',
      summary: `${fmtNum(totals.exhaustFansCountSum)} مروحة · ${fmtNum(totals.exhaustEavCountSum)} فتحة EAV`,
      cost: totals.exhaustTotalCostSum,
      incomplete: totals.exhaustHasIncomplete,
    },
    {
      label: '4. أعمال التهوية (مساجد وصالات)',
      summary: `${fmtNum(totals.ventFansCountSum)} مروحة · ${fmtNum(totals.ventDuctWeightSum)} كغ صاج`,
      cost: totals.ventTotalCostSum,
      incomplete: totals.ventHasIncomplete,
    },
    {
      label: '5. الأعمال الصحية (قطع وأنابيب)',
      summary: `بطة ${totals.plumbingSquatSum} · مغسلة ${totals.plumbingSinkSum} · دوش ${totals.plumbingShowerSum}`,
      cost: totals.plumbingTotalCostSum,
      incomplete: totals.plumbingHasIncomplete,
    },
  ];

  return (
    <div className="space-y-5 mechanics-print-area">
      {/* Header Card with Building Name & Inspection Date + Action Buttons */}
      <div className="rounded-2xl bg-[#111827] border border-slate-800 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs text-cyan-400 font-semibold">ملخص الكلفة التقديرية لأعمال الميكانيك</div>
          <h3 className="text-lg sm:text-xl font-bold text-slate-100">
            {state.buildingName.trim() || 'اسم البناء غير محدد'}
          </h3>
          <div className="text-xs text-slate-400">
            تاريخ الكشف:{' '}
            <span className="font-num text-slate-200 font-semibold">
              {state.inspectionDate || '—'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 print:hidden">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 min-h-[44px] rounded-xl border border-slate-700 bg-[#0b0f19] hover:border-cyan-400/60 px-4 py-2 text-xs sm:text-sm font-bold text-slate-100 transition-colors"
          >
            <Printer className="h-4 w-4 text-cyan-400" />
            <span>طباعة / حفظ PDF</span>
          </button>

          <button
            type="button"
            onClick={onExportExcel}
            disabled={exportStatus === 'generating'}
            className="inline-flex items-center gap-2 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 px-5 py-2 text-xs sm:text-sm font-bold text-white shadow-[0_0_24px_-6px_rgba(16,185,129,0.75)] transition-colors"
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
      </div>

      {exportError && (
        <div className="rounded-xl border border-rose-500/45 bg-rose-500/12 px-4 py-2.5 text-xs sm:text-sm font-bold text-rose-300">
          {exportError}
        </div>
      )}

      <IncompleteAlertBanner visible={totals.anyIncompleteInMainTabs} />

      {/* Main Grand Summary Table */}
      <div className="rounded-2xl bg-[#111827] border border-slate-800 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800">
          <h4 className="text-sm sm:text-base font-bold text-slate-100">
            جدول المجموع النهائي للأقسام الميكانيكية
          </h4>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-xs sm:text-sm text-right border-collapse">
            <thead>
              <tr className="bg-[#0b0f19] border-b border-slate-800 text-slate-300">
                <th className="px-4 py-3">القسم</th>
                <th className="px-4 py-3">الكميات والملخص</th>
                <th className="px-4 py-3 text-center w-28">النسبة</th>
                <th className="px-4 py-3 text-center w-40">التكلفة ($)</th>
              </tr>
            </thead>
            <tbody>
              {sections.map((sec) => (
                <tr key={sec.label} className="border-b border-slate-800/80">
                  <td className="px-4 py-3 font-bold text-slate-100">
                    {sec.label}
                    {sec.incomplete && (
                      <span className="mr-2 inline-block rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300">
                        يحوي أسطر ناقصة
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-300">{sec.summary}</td>
                  <td className="px-4 py-3 text-center font-num text-slate-300">
                    {pct(sec.cost)}
                  </td>
                  <td className="px-4 py-3 text-center font-num font-bold text-emerald-300">
                    {fmtUsd(sec.cost)}
                  </td>
                </tr>
              ))}
              <tr className="bg-emerald-500/15 border-t-2 border-emerald-500/40">
                <td className="px-4 py-4 text-base font-bold text-slate-100" colSpan={2}>
                  الإجمالي العام لأعمال الميكانيك
                </td>
                <td className="px-4 py-4 text-center font-num font-bold text-emerald-200">
                  {grand > 0 ? '100.0%' : '0.0%'}
                </td>
                <td className="px-4 py-4 text-center font-num text-lg font-extrabold text-emerald-300">
                  {fmtUsd(grand)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Quick Detail Breakdown Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-[#111827] border border-slate-800 p-4 space-y-2.5">
          <h4 className="text-sm font-bold text-cyan-300">تفصيل كلفة التكييف والتهوية</h4>
          <div className="flex justify-between text-xs border-b border-slate-800/70 pb-1.5">
            <span className="text-slate-300">أجهزة التكييف</span>
            <span className="font-num font-semibold text-slate-100">
              {fmtUsd(totals.hvacEquipmentCostSum)}
            </span>
          </div>
          <div className="flex justify-between text-xs border-b border-slate-800/70 pb-1.5">
            <span className="text-slate-300">
              دكت التكييف ({fmtNum(totals.hvacDuctWeightSum)} كغ)
            </span>
            <span className="font-num font-semibold text-slate-100">
              {fmtUsd(totals.hvacDuctCostSum)}
            </span>
          </div>
          <div className="flex justify-between text-xs border-b border-slate-800/70 pb-1.5">
            <span className="text-slate-300">
              مراوح التهوية ({fmtNum(totals.ventFansCountSum)})
            </span>
            <span className="font-num font-semibold text-slate-100">
              {fmtUsd(totals.ventFansCostSum)}
            </span>
          </div>
          <div className="flex justify-between text-xs border-b border-slate-800/70 pb-1.5">
            <span className="text-slate-300">
              صاج التهوية ({fmtNum(totals.ventDuctWeightSum)} كغ) + الدفيوزرات
            </span>
            <span className="font-num font-semibold text-slate-100">
              {fmtUsd(totals.ventDuctCostSum + totals.ventDiffusersCostSum)}
            </span>
          </div>
        </div>

        <div className="rounded-2xl bg-[#111827] border border-slate-800 p-4 space-y-2.5">
          <h4 className="text-sm font-bold text-amber-300">تفصيل الصحية ومراوح الخلاءات</h4>
          <div className="flex justify-between text-xs border-b border-slate-800/70 pb-1.5">
            <span className="text-slate-300">مراوح الخلاءات + فتحات EAV</span>
            <span className="font-num font-semibold text-slate-100">
              {fmtUsd(totals.exhaustTotalCostSum)}
            </span>
          </div>
          <div className="flex justify-between text-xs border-b border-slate-800/70 pb-1.5">
            <span className="text-slate-300">القطع الصحية (بطات / مغاسل / دوشات)</span>
            <span className="font-num font-semibold text-slate-100">
              {fmtUsd(totals.plumbingFixturesCostSum)}
            </span>
          </div>
          <div className="flex justify-between text-xs border-b border-slate-800/70 pb-1.5">
            <span className="text-slate-300">
              أنابيب الصرف PVC (4": {fmtNum(totals.plumbingPvc4MetersSum)}م · 3":{' '}
              {fmtNum(totals.plumbingPvc3MetersSum)}م · 2": {fmtNum(totals.plumbingPvc2MetersSum)}م)
            </span>
            <span className="font-num font-semibold text-slate-100">
              {fmtUsd(totals.plumbingPvcCostSum)}
            </span>
          </div>
          <div className="flex justify-between text-xs border-b border-slate-800/70 pb-1.5">
            <span className="text-slate-300">
              أنابيب التغذية PPR ({fmtNum(totals.plumbingPprMetersSum)} م)
            </span>
            <span className="font-num font-semibold text-slate-100">
              {fmtUsd(totals.plumbingPprCostSum)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
