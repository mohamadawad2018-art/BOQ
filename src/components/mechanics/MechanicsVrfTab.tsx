import React from 'react';
import { Info, Plus, Trash2 } from 'lucide-react';
import {
  CalculatedVrfRow,
  MechanicsConfig,
  MechanicsSummaryTotals,
  MechanicsVrfRow,
} from '../../types/mechanics';
import { calculateVrfRow } from '../../utils/mechanicsCalculations';
import { createId } from '../../utils/calculations';
import {
  EXAMPLE_ROW_CLASS,
  IncompleteAlertBanner,
  INPUT_CELL_CLASS,
  INPUT_NUM_CLASS,
  MechanicsExportFooter,
  fmtNum,
  fmtUsd,
} from './mechanicsUiShared';

interface Props {
  rows: MechanicsVrfRow[];
  calculatedRows: CalculatedVrfRow[];
  totals: MechanicsSummaryTotals;
  config: MechanicsConfig;
  onChangeRows: (rows: MechanicsVrfRow[]) => void;
  onExportExcel: () => void;
  exportStatus: 'idle' | 'generating' | 'done';
  exportError?: string | null;
}

const EXAMPLE_ROW: MechanicsVrfRow = {
  id: 'example_vrf',
  place: 'مثال: الطابق الإداري (لا يدخل بالمجموع)',
  area: 200,
};

export const MechanicsVrfTab: React.FC<Props> = ({
  rows,
  calculatedRows,
  totals,
  config,
  onChangeRows,
  onExportExcel,
  exportStatus,
  exportError,
}) => {
  const exampleCalc = calculateVrfRow(EXAMPLE_ROW, config);

  const handleAddRow = () => {
    onChangeRows([
      ...rows,
      {
        id: createId('mvrf'),
        place: '',
        area: 0,
      },
    ]);
  };

  const handleUpdate = (id: string, patch: Partial<MechanicsVrfRow>) => {
    onChangeRows(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const handleDelete = (id: string) => {
    onChangeRows(rows.filter((r) => r.id !== id));
  };

  return (
    <div className="space-y-5">
      {/* Visible Rule Notice */}
      <div className="flex items-center gap-2.5 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-4 py-3 text-xs sm:text-sm font-bold text-cyan-200">
        <Info className="h-4 w-4 shrink-0 text-cyan-400" />
        <span>لا تُدخل نفس المكان في التكييف وVRF معاً</span>
      </div>

      {/* Top Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-xl bg-[#0b0f19] border border-slate-800 p-3.5">
          <div className="text-[11px] text-slate-400">مجموع المساحة (VRF)</div>
          <div className="mt-1 text-base sm:text-lg font-bold font-num text-slate-100">
            {fmtNum(totals.vrfAreaSum)} م²
          </div>
        </div>
        <div className="rounded-xl bg-[#0b0f19] border border-slate-800 p-3.5">
          <div className="text-[11px] text-slate-400">سعر المتر المعتمد</div>
          <div className="mt-1 text-base sm:text-lg font-bold font-num text-cyan-300">
            {fmtUsd(config.vrfPricePerSqm)} / م²
          </div>
        </div>
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/35 p-3.5">
          <div className="text-[11px] text-emerald-300 font-semibold">إجمالي VRF</div>
          <div className="mt-1 text-base sm:text-lg font-bold font-num text-emerald-300">
            {fmtUsd(totals.vrfTotalCostSum)}
          </div>
        </div>
      </div>

      <IncompleteAlertBanner visible={totals.vrfHasIncomplete} />

      {/* Table */}
      <div className="rounded-2xl bg-[#111827] border border-slate-800 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-800">
          <h3 className="text-sm sm:text-base font-bold text-slate-100">
            جدول حساب نظام VRF
          </h3>
          <button
            type="button"
            onClick={handleAddRow}
            className="inline-flex items-center gap-1.5 min-h-[38px] rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3.5 text-xs font-bold text-white transition-colors"
          >
            <Plus className="h-4 w-4" />
            <span>إضافة سطر</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] border-collapse text-right">
            <thead>
              <tr className="bg-[#0b0f19] border-b border-slate-800 text-[11px] font-bold text-slate-300">
                <th className="px-3 py-2.5 w-12 text-center">#</th>
                <th className="px-3 py-2.5">المكان</th>
                <th className="px-3 py-2.5 w-36 text-center">المساحة م²</th>
                <th className="px-3 py-2.5 w-36 text-center">سعر المتر ($)</th>
                <th className="px-3 py-2.5 w-40 text-center">الكلفة ($)</th>
                <th className="px-2 py-2.5 w-12 text-center">حذف</th>
              </tr>
            </thead>
            <tbody>
              <tr className={EXAMPLE_ROW_CLASS}>
                <td className="px-3 py-2 text-center font-bold">مثال</td>
                <td className="px-3 py-2">{EXAMPLE_ROW.place}</td>
                <td className="px-3 py-2 text-center font-num">{fmtNum(EXAMPLE_ROW.area)}</td>
                <td className="px-3 py-2 text-center font-num">{fmtUsd(exampleCalc.unitPrice)}</td>
                <td className="px-3 py-2 text-center font-num font-semibold">
                  {fmtUsd(exampleCalc.cost)}
                </td>
                <td className="px-2 py-2 text-center text-[10px]">ثابت</td>
              </tr>

              {rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-400">
                    لا توجد أسطر مضافة بعد. اضغط «إضافة سطر» للبدء.
                  </td>
                </tr>
              ) : (
                calculatedRows.map((calc, idx) => (
                  <tr
                    key={calc.row.id}
                    className={`border-b border-slate-800/80 ${
                      calc.isIncomplete ? 'bg-rose-950/20' : 'hover:bg-slate-800/20'
                    }`}
                  >
                    <td className="px-3 py-2 text-center text-xs font-num text-slate-400">
                      {idx + 1}
                    </td>
                    <td className="p-1.5">
                      <input
                        type="text"
                        value={calc.row.place}
                        onChange={(e) => handleUpdate(calc.row.id, { place: e.target.value })}
                        placeholder="اسم المكان / الطابق..."
                        className={INPUT_CELL_CLASS}
                      />
                    </td>
                    <td className="p-1.5">
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={calc.row.area || ''}
                        onChange={(e) =>
                          handleUpdate(calc.row.id, {
                            area:
                              e.target.value === '' ? 0 : Math.max(0, Number(e.target.value)),
                          })
                        }
                        placeholder="0"
                        className={INPUT_NUM_CLASS}
                      />
                    </td>
                    <td className="px-3 py-2 text-center font-num text-xs text-slate-300 bg-[#0b0f19]/50">
                      {fmtUsd(calc.unitPrice)}
                    </td>
                    <td className="px-3 py-2 text-center font-num text-xs font-bold text-emerald-300 bg-[#0b0f19]/50">
                      {calc.isIncomplete ? (
                        <span className="text-rose-400 text-[11px]">ناقص</span>
                      ) : (
                        fmtUsd(calc.cost)
                      )}
                    </td>
                    <td className="p-1.5 text-center">
                      <button
                        type="button"
                        onClick={() => handleDelete(calc.row.id)}
                        title="حذف السطر"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-rose-400 hover:bg-rose-500/15 transition-colors"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <MechanicsExportFooter
        onExportExcel={onExportExcel}
        exportStatus={exportStatus}
        exportError={exportError}
      />
    </div>
  );
};
