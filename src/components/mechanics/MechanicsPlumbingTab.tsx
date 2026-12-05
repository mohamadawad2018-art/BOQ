import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import {
  CalculatedPlumbingRow,
  MechanicsConfig,
  MechanicsPlumbingRow,
  MechanicsSummaryTotals,
} from '../../types/mechanics';
import { calculatePlumbingRow } from '../../utils/mechanicsCalculations';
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
  rows: MechanicsPlumbingRow[];
  calculatedRows: CalculatedPlumbingRow[];
  totals: MechanicsSummaryTotals;
  config: MechanicsConfig;
  onChangeRows: (rows: MechanicsPlumbingRow[]) => void;
  onExportExcel: () => void;
  exportStatus: 'idle' | 'generating' | 'done';
  exportError?: string | null;
}

const EXAMPLE_ROW: MechanicsPlumbingRow = {
  id: 'example_plumb',
  buildingName: 'مثال: حمام قياسي (لا يدخل بالمجموع)',
  squatCount: 1,
  sinkCount: 1,
  showerCount: 1,
};

export const MechanicsPlumbingTab: React.FC<Props> = ({
  rows,
  calculatedRows,
  totals,
  config,
  onChangeRows,
  onExportExcel,
  exportStatus,
  exportError,
}) => {
  const exampleCalc = calculatePlumbingRow(EXAMPLE_ROW, config);

  const handleAddRow = () => {
    onChangeRows([
      ...rows,
      {
        id: createId('mplumb'),
        buildingName: '',
        squatCount: 0,
        sinkCount: 0,
        showerCount: 0,
      },
    ]);
  };

  const handleUpdate = (id: string, patch: Partial<MechanicsPlumbingRow>) => {
    onChangeRows(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const handleDelete = (id: string) => {
    onChangeRows(rows.filter((r) => r.id !== id));
  };

  const pipesTotalCost = totals.plumbingPvcCostSum + totals.plumbingPprCostSum;

  return (
    <div className="space-y-5">
      {/* Top Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-xl bg-[#0b0f19] border border-slate-800 p-3.5">
          <div className="text-[11px] text-slate-400">إجمالي القطع الصحية</div>
          <div className="mt-1 text-xs sm:text-sm font-bold font-num text-slate-100">
            بطة {totals.plumbingSquatSum} · مغسلة {totals.plumbingSinkSum} · دوش{' '}
            {totals.plumbingShowerSum}
          </div>
        </div>
        <div className="rounded-xl bg-[#0b0f19] border border-slate-800 p-3.5">
          <div className="text-[11px] text-slate-400">كلفة القطع الصحية</div>
          <div className="mt-1 text-base sm:text-lg font-bold font-num text-cyan-300">
            {fmtUsd(totals.plumbingFixturesCostSum)}
          </div>
        </div>
        <div className="rounded-xl bg-[#0b0f19] border border-slate-800 p-3.5">
          <div className="text-[11px] text-slate-400">كلفة الأنابيب (PVC + PPR)</div>
          <div className="mt-1 text-base sm:text-lg font-bold font-num text-amber-300">
            {fmtUsd(pipesTotalCost)}
          </div>
        </div>
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/35 p-3.5">
          <div className="text-[11px] text-emerald-300 font-semibold">إجمالي الصحية</div>
          <div className="mt-1 text-base sm:text-lg font-bold font-num text-emerald-300">
            {fmtUsd(totals.plumbingTotalCostSum)}
          </div>
        </div>
      </div>

      <IncompleteAlertBanner visible={totals.plumbingHasIncomplete} />

      {/* Main Table */}
      <div className="rounded-2xl bg-[#111827] border border-slate-800 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-800">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-100">
              جدول الأعمال الصحية (Plumbing)
            </h3>
            <p className="text-[11px] text-slate-400">
              تُحسب أطوال أنابيب الصرف PVC والتغذية PPR تلقائياً حسب أعداد البطات والمغاسل والدوشات من تبويب «الأسعار».
            </p>
          </div>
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
          <table className="w-full min-w-[1150px] border-collapse text-right">
            <thead>
              <tr className="bg-[#0b0f19] border-b border-slate-800 text-[11px] font-bold text-slate-300">
                <th className="px-2 py-2.5 w-10 text-center">#</th>
                <th className="px-2.5 py-2.5 min-w-[165px]">البناء / المجموعة</th>
                <th className="px-2 py-2.5 w-[85px] text-center">عدد البطات</th>
                <th className="px-2 py-2.5 w-[85px] text-center">عدد المغاسل</th>
                <th className="px-2 py-2.5 w-[85px] text-center">عدد الدوشات</th>
                <th className="px-2 py-2.5 w-[80px] text-center">PVC 4" م</th>
                <th className="px-2 py-2.5 w-[80px] text-center">PVC 3" م</th>
                <th className="px-2 py-2.5 w-[80px] text-center">PVC 2" م</th>
                <th className="px-2 py-2.5 w-[80px] text-center">PPR م</th>
                <th className="px-2 py-2.5 w-[95px] text-center">كلفة القطع</th>
                <th className="px-2 py-2.5 w-[90px] text-center">كلفة PVC</th>
                <th className="px-2 py-2.5 w-[90px] text-center">كلفة PPR</th>
                <th className="px-2 py-2.5 w-[105px] text-center">الإجمالي</th>
                <th className="px-2 py-2.5 w-10 text-center">حذف</th>
              </tr>
            </thead>
            <tbody>
              <tr className={EXAMPLE_ROW_CLASS}>
                <td className="px-2 py-2 text-center font-bold">مثال</td>
                <td className="px-2.5 py-2">{EXAMPLE_ROW.buildingName}</td>
                <td className="px-2 py-2 text-center font-num">{EXAMPLE_ROW.squatCount}</td>
                <td className="px-2 py-2 text-center font-num">{EXAMPLE_ROW.sinkCount}</td>
                <td className="px-2 py-2 text-center font-num">{EXAMPLE_ROW.showerCount}</td>
                <td className="px-2 py-2 text-center font-num">{fmtNum(exampleCalc.pvc4Meters)}</td>
                <td className="px-2 py-2 text-center font-num">{fmtNum(exampleCalc.pvc3Meters)}</td>
                <td className="px-2 py-2 text-center font-num">{fmtNum(exampleCalc.pvc2Meters)}</td>
                <td className="px-2 py-2 text-center font-num">{fmtNum(exampleCalc.pprMeters)}</td>
                <td className="px-2 py-2 text-center font-num">
                  {fmtUsd(exampleCalc.fixturesCost)}
                </td>
                <td className="px-2 py-2 text-center font-num">{fmtUsd(exampleCalc.pvcCost)}</td>
                <td className="px-2 py-2 text-center font-num">{fmtUsd(exampleCalc.pprCost)}</td>
                <td className="px-2 py-2 text-center font-num font-semibold">
                  {fmtUsd(exampleCalc.totalCost)}
                </td>
                <td className="px-2 py-2 text-center text-[10px]">ثابت</td>
              </tr>

              {rows.length === 0 ? (
                <tr>
                  <td colSpan={14} className="px-4 py-8 text-center text-xs text-slate-400">
                    لا توجد أسطر مضافة بعد. اضغط «إضافة سطر» للبدء.
                  </td>
                </tr>
              ) : (
                calculatedRows.map((calc, idx) => {
                  const r = calc.row;
                  return (
                    <tr
                      key={r.id}
                      className={`border-b border-slate-800/80 ${
                        calc.isIncomplete ? 'bg-rose-950/20' : 'hover:bg-slate-800/20'
                      }`}
                    >
                      <td className="px-2 py-2 text-center text-xs font-num text-slate-400">
                        {idx + 1}
                      </td>
                      <td className="p-1.5">
                        <input
                          type="text"
                          value={r.buildingName}
                          onChange={(e) => handleUpdate(r.id, { buildingName: e.target.value })}
                          placeholder="اسم البناء / المجموعة..."
                          className={INPUT_CELL_CLASS}
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={r.squatCount || ''}
                          onChange={(e) =>
                            handleUpdate(r.id, {
                              squatCount:
                                e.target.value === ''
                                  ? 0
                                  : Math.max(0, Math.floor(Number(e.target.value))),
                            })
                          }
                          placeholder="0"
                          className={INPUT_NUM_CLASS}
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={r.sinkCount || ''}
                          onChange={(e) =>
                            handleUpdate(r.id, {
                              sinkCount:
                                e.target.value === ''
                                  ? 0
                                  : Math.max(0, Math.floor(Number(e.target.value))),
                            })
                          }
                          placeholder="0"
                          className={INPUT_NUM_CLASS}
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={r.showerCount || ''}
                          onChange={(e) =>
                            handleUpdate(r.id, {
                              showerCount:
                                e.target.value === ''
                                  ? 0
                                  : Math.max(0, Math.floor(Number(e.target.value))),
                            })
                          }
                          placeholder="0"
                          className={INPUT_NUM_CLASS}
                        />
                      </td>

                      {/* Locked Calculated Cells */}
                      <td className="px-2 py-2 text-center font-num text-xs text-slate-200 bg-[#0b0f19]/50">
                        {calc.isIncomplete ? '—' : fmtNum(calc.pvc4Meters)}
                      </td>
                      <td className="px-2 py-2 text-center font-num text-xs text-slate-200 bg-[#0b0f19]/50">
                        {calc.isIncomplete ? '—' : fmtNum(calc.pvc3Meters)}
                      </td>
                      <td className="px-2 py-2 text-center font-num text-xs text-slate-200 bg-[#0b0f19]/50">
                        {calc.isIncomplete ? '—' : fmtNum(calc.pvc2Meters)}
                      </td>
                      <td className="px-2 py-2 text-center font-num text-xs text-slate-200 bg-[#0b0f19]/50">
                        {calc.isIncomplete ? '—' : fmtNum(calc.pprMeters)}
                      </td>
                      <td className="px-2 py-2 text-center font-num text-xs text-slate-200 bg-[#0b0f19]/50">
                        {calc.isIncomplete ? '—' : fmtUsd(calc.fixturesCost)}
                      </td>
                      <td className="px-2 py-2 text-center font-num text-xs text-slate-200 bg-[#0b0f19]/50">
                        {calc.isIncomplete ? '—' : fmtUsd(calc.pvcCost)}
                      </td>
                      <td className="px-2 py-2 text-center font-num text-xs text-slate-200 bg-[#0b0f19]/50">
                        {calc.isIncomplete ? '—' : fmtUsd(calc.pprCost)}
                      </td>
                      <td className="px-2 py-2 text-center font-num text-xs font-bold text-emerald-300 bg-[#0b0f19]/50">
                        {calc.isIncomplete ? (
                          <span className="text-rose-400 text-[11px]">ناقص</span>
                        ) : (
                          fmtUsd(calc.totalCost)
                        )}
                      </td>
                      <td className="p-1 text-center">
                        <button
                          type="button"
                          onClick={() => handleDelete(r.id)}
                          title="حذف السطر"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-rose-400 hover:bg-rose-500/15 transition-colors"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Plumbing Pipe Lengths & Cost Summary */}
      <div className="rounded-2xl bg-[#111827] border border-slate-800 overflow-hidden max-w-2xl">
        <div className="px-4 py-3 border-b border-slate-800">
          <h4 className="text-sm font-bold text-slate-100">ملخص أطوال الأنابيب والتجهيزات الصحية</h4>
        </div>
        <table className="w-full text-xs text-right border-collapse">
          <thead>
            <tr className="bg-[#0b0f19] border-b border-slate-800 text-slate-300">
              <th className="px-3 py-2.5">البند</th>
              <th className="px-3 py-2.5 text-center">الكمية / الطول</th>
              <th className="px-3 py-2.5 text-center">الكلفة ($)</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-slate-800/70">
              <td className="px-3 py-2 text-slate-200 font-semibold">بطات</td>
              <td className="px-3 py-2 text-center font-num">{fmtNum(totals.plumbingSquatSum)}</td>
              <td className="px-3 py-2 text-center font-num text-slate-200">
                {fmtUsd(totals.plumbingSquatSum * config.plumbingFixtures.squat.price)}
              </td>
            </tr>
            <tr className="border-b border-slate-800/70">
              <td className="px-3 py-2 text-slate-200 font-semibold">مغاسل</td>
              <td className="px-3 py-2 text-center font-num">{fmtNum(totals.plumbingSinkSum)}</td>
              <td className="px-3 py-2 text-center font-num text-slate-200">
                {fmtUsd(totals.plumbingSinkSum * config.plumbingFixtures.sink.price)}
              </td>
            </tr>
            <tr className="border-b border-slate-800/70">
              <td className="px-3 py-2 text-slate-200 font-semibold">دوشات</td>
              <td className="px-3 py-2 text-center font-num">{fmtNum(totals.plumbingShowerSum)}</td>
              <td className="px-3 py-2 text-center font-num text-slate-200">
                {fmtUsd(totals.plumbingShowerSum * config.plumbingFixtures.shower.price)}
              </td>
            </tr>
            <tr className="border-b border-slate-800/70">
              <td className="px-3 py-2 text-slate-200 font-semibold">أنابيب صرف PVC 4"</td>
              <td className="px-3 py-2 text-center font-num">
                {fmtNum(totals.plumbingPvc4MetersSum)} م
              </td>
              <td className="px-3 py-2 text-center font-num text-slate-200">
                {fmtUsd(totals.plumbingPvc4MetersSum * config.plumbingPipePrices.pvc4)}
              </td>
            </tr>
            <tr className="border-b border-slate-800/70">
              <td className="px-3 py-2 text-slate-200 font-semibold">أنابيب صرف PVC 3"</td>
              <td className="px-3 py-2 text-center font-num">
                {fmtNum(totals.plumbingPvc3MetersSum)} م
              </td>
              <td className="px-3 py-2 text-center font-num text-slate-200">
                {fmtUsd(totals.plumbingPvc3MetersSum * config.plumbingPipePrices.pvc3)}
              </td>
            </tr>
            <tr className="border-b border-slate-800/70">
              <td className="px-3 py-2 text-slate-200 font-semibold">أنابيب صرف PVC 2"</td>
              <td className="px-3 py-2 text-center font-num">
                {fmtNum(totals.plumbingPvc2MetersSum)} م
              </td>
              <td className="px-3 py-2 text-center font-num text-slate-200">
                {fmtUsd(totals.plumbingPvc2MetersSum * config.plumbingPipePrices.pvc2)}
              </td>
            </tr>
            <tr className="border-b border-slate-800/70">
              <td className="px-3 py-2 text-slate-200 font-semibold">أنابيب تغذية PPR</td>
              <td className="px-3 py-2 text-center font-num">
                {fmtNum(totals.plumbingPprMetersSum)} م
              </td>
              <td className="px-3 py-2 text-center font-num text-slate-200">
                {fmtUsd(totals.plumbingPprCostSum)}
              </td>
            </tr>
            <tr className="bg-[#0b0f19] font-bold">
              <td className="px-3 py-2.5 text-slate-100" colSpan={2}>
                الإجمالي الكلي للصحية
              </td>
              <td className="px-3 py-2.5 text-center font-num text-emerald-300">
                {fmtUsd(totals.plumbingTotalCostSum)}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <MechanicsExportFooter
        onExportExcel={onExportExcel}
        exportStatus={exportStatus}
        exportError={exportError}
      />
    </div>
  );
};
