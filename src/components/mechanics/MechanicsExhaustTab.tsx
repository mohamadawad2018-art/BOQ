import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import {
  CalculatedExhaustRow,
  MechanicsConfig,
  MechanicsExhaustRow,
  MechanicsSummaryTotals,
} from '../../types/mechanics';
import { sortFansAscending } from '../../utils/mechanicsDefaults';
import { calculateExhaustRow } from '../../utils/mechanicsCalculations';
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
  rows: MechanicsExhaustRow[];
  calculatedRows: CalculatedExhaustRow[];
  totals: MechanicsSummaryTotals;
  config: MechanicsConfig;
  onChangeRows: (rows: MechanicsExhaustRow[]) => void;
  onExportExcel: () => void;
  exportStatus: 'idle' | 'generating' | 'done';
  exportError?: string | null;
}

const EXAMPLE_ROW: MechanicsExhaustRow = {
  id: 'example_exhaust',
  buildingName: 'مثال: كتلة خلاءات 6 حمامات (لا يدخل بالمجموع)',
  bathroomsCount: 6,
  manualFanId: '',
};

export const MechanicsExhaustTab: React.FC<Props> = ({
  rows,
  calculatedRows,
  totals,
  config,
  onChangeRows,
  onExportExcel,
  exportStatus,
  exportError,
}) => {
  const sortedFans = sortFansAscending(config.fans);
  const exampleCalc = calculateExhaustRow(EXAMPLE_ROW, config);

  const handleAddRow = () => {
    onChangeRows([
      ...rows,
      {
        id: createId('mexh'),
        buildingName: '',
        bathroomsCount: 0,
        manualFanId: '',
      },
    ]);
  };

  const handleUpdate = (id: string, patch: Partial<MechanicsExhaustRow>) => {
    onChangeRows(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const handleDelete = (id: string) => {
    onChangeRows(rows.filter((r) => r.id !== id));
  };

  return (
    <div className="space-y-5">
      {/* Top Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-xl bg-[#0b0f19] border border-slate-800 p-3.5">
          <div className="text-[11px] text-slate-400">إجمالي عدد المراوح</div>
          <div className="mt-1 text-base sm:text-lg font-bold font-num text-cyan-300">
            {fmtNum(totals.exhaustFansCountSum)}
          </div>
        </div>
        <div className="rounded-xl bg-[#0b0f19] border border-slate-800 p-3.5">
          <div className="text-[11px] text-slate-400">كلفة المراوح</div>
          <div className="mt-1 text-base sm:text-lg font-bold font-num text-slate-100">
            {fmtUsd(totals.exhaustFansCostSum)}
          </div>
        </div>
        <div className="rounded-xl bg-[#0b0f19] border border-slate-800 p-3.5">
          <div className="text-[11px] text-slate-400">فتحات EAV ({fmtNum(totals.exhaustEavCountSum)})</div>
          <div className="mt-1 text-base sm:text-lg font-bold font-num text-amber-300">
            {fmtUsd(totals.exhaustEavCostSum)}
          </div>
        </div>
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/35 p-3.5">
          <div className="text-[11px] text-emerald-300 font-semibold">إجمالي مراوح الخلاءات</div>
          <div className="mt-1 text-base sm:text-lg font-bold font-num text-emerald-300">
            {fmtUsd(totals.exhaustTotalCostSum)}
          </div>
        </div>
      </div>

      <IncompleteAlertBanner visible={totals.exhaustHasIncomplete} />

      {/* Main Table */}
      <div className="rounded-2xl bg-[#111827] border border-slate-800 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-800">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-100">
              جدول مراوح سحب الخلاءات
            </h3>
            <p className="text-[11px] text-slate-400">
              التدفق لكل خلاء = {fmtNum(config.exhaustFlowPerBathroom)} م³/سا · الشفاط الجداري لا يُختار تلقائياً أبداً وعند اختياره تصبح فتحات EAV = 0.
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
          <table className="w-full min-w-[1000px] border-collapse text-right">
            <thead>
              <tr className="bg-[#0b0f19] border-b border-slate-800 text-[11px] font-bold text-slate-300">
                <th className="px-2.5 py-2.5 w-10 text-center">#</th>
                <th className="px-2.5 py-2.5 min-w-[170px]">البناء / كتلة الخلاءات</th>
                <th className="px-2.5 py-2.5 w-[100px] text-center">عدد الخلاءات</th>
                <th className="px-2.5 py-2.5 min-w-[170px] text-center">تغيير المروحة (اختياري)</th>
                <th className="px-2.5 py-2.5 w-[110px] text-center">السحب م³/سا</th>
                <th className="px-2.5 py-2.5 min-w-[150px] text-center">المروحة المختارة</th>
                <th className="px-2.5 py-2.5 w-[80px] text-center">العدد</th>
                <th className="px-2.5 py-2.5 w-[90px] text-center">سعر المروحة</th>
                <th className="px-2.5 py-2.5 w-[95px] text-center">كلفة المراوح</th>
                <th className="px-2.5 py-2.5 w-[80px] text-center">فتحات EAV</th>
                <th className="px-2.5 py-2.5 w-[90px] text-center">كلفة EAV</th>
                <th className="px-2.5 py-2.5 w-[105px] text-center">الإجمالي</th>
                <th className="px-2 py-2.5 w-11 text-center">حذف</th>
              </tr>
            </thead>
            <tbody>
              <tr className={EXAMPLE_ROW_CLASS}>
                <td className="px-2 py-2 text-center font-bold">مثال</td>
                <td className="px-2.5 py-2">{EXAMPLE_ROW.buildingName}</td>
                <td className="px-2 py-2 text-center font-num">
                  {fmtNum(EXAMPLE_ROW.bathroomsCount)}
                </td>
                <td className="px-2 py-2 text-center">تلقائي</td>
                <td className="px-2 py-2 text-center font-num">
                  {fmtNum(exampleCalc.requiredFlow)}
                </td>
                <td className="px-2 py-2 text-center">
                  {exampleCalc.selectedFan?.name || '—'}
                </td>
                <td className="px-2 py-2 text-center font-num">{fmtNum(exampleCalc.fanCount)}</td>
                <td className="px-2 py-2 text-center font-num">
                  {fmtUsd(exampleCalc.fanUnitPrice)}
                </td>
                <td className="px-2 py-2 text-center font-num">{fmtUsd(exampleCalc.fansCost)}</td>
                <td className="px-2 py-2 text-center font-num">{fmtNum(exampleCalc.eavCount)}</td>
                <td className="px-2 py-2 text-center font-num">{fmtUsd(exampleCalc.eavCost)}</td>
                <td className="px-2 py-2 text-center font-num font-semibold">
                  {fmtUsd(exampleCalc.totalCost)}
                </td>
                <td className="px-2 py-2 text-center text-[10px]">ثابت</td>
              </tr>

              {rows.length === 0 ? (
                <tr>
                  <td colSpan={13} className="px-4 py-8 text-center text-xs text-slate-400">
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
                    <td className="px-2 py-2 text-center text-xs font-num text-slate-400">
                      {idx + 1}
                    </td>
                    <td className="p-1.5">
                      <input
                        type="text"
                        value={calc.row.buildingName}
                        onChange={(e) =>
                          handleUpdate(calc.row.id, { buildingName: e.target.value })
                        }
                        placeholder="اسم البناء / كتلة الخلاءات..."
                        className={INPUT_CELL_CLASS}
                      />
                    </td>
                    <td className="p-1.5">
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={calc.row.bathroomsCount || ''}
                        onChange={(e) =>
                          handleUpdate(calc.row.id, {
                            bathroomsCount:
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
                      <select
                        value={calc.row.manualFanId}
                        onChange={(e) =>
                          handleUpdate(calc.row.id, { manualFanId: e.target.value })
                        }
                        className={INPUT_CELL_CLASS}
                      >
                        <option value="">تلقائي (بدون شفاط جداري)</option>
                        {sortedFans.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.name} ({f.airflow} م³/سا - ${f.price})
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-2 text-center font-num text-xs text-slate-200 bg-[#0b0f19]/50">
                      {calc.isIncomplete ? '—' : fmtNum(calc.requiredFlow)}
                    </td>
                    <td className="px-2 py-2 text-center text-xs font-semibold text-cyan-300 bg-[#0b0f19]/50">
                      {calc.isIncomplete || !calc.selectedFan ? '—' : calc.selectedFan.name}
                    </td>
                    <td className="px-2 py-2 text-center font-num text-xs text-slate-200 bg-[#0b0f19]/50">
                      {calc.isIncomplete ? '—' : fmtNum(calc.fanCount)}
                    </td>
                    <td className="px-2 py-2 text-center font-num text-xs text-slate-200 bg-[#0b0f19]/50">
                      {calc.isIncomplete ? '—' : fmtUsd(calc.fanUnitPrice)}
                    </td>
                    <td className="px-2 py-2 text-center font-num text-xs text-slate-200 bg-[#0b0f19]/50">
                      {calc.isIncomplete ? '—' : fmtUsd(calc.fansCost)}
                    </td>
                    <td className="px-2 py-2 text-center font-num text-xs text-slate-200 bg-[#0b0f19]/50">
                      {calc.isIncomplete ? '—' : fmtNum(calc.eavCount)}
                    </td>
                    <td className="px-2 py-2 text-center font-num text-xs text-slate-200 bg-[#0b0f19]/50">
                      {calc.isIncomplete ? '—' : fmtUsd(calc.eavCost)}
                    </td>
                    <td className="px-2 py-2 text-center font-num text-xs font-bold text-emerald-300 bg-[#0b0f19]/50">
                      {calc.isIncomplete ? (
                        <span className="text-rose-400 text-[11px]">ناقص</span>
                      ) : (
                        fmtUsd(calc.totalCost)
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

      {/* Summary by Fan + EAV */}
      <div className="rounded-2xl bg-[#111827] border border-slate-800 overflow-hidden max-w-xl">
        <div className="px-4 py-3 border-b border-slate-800">
          <h4 className="text-sm font-bold text-slate-100">ملخص مراوح الخلاءات وفتحات EAV</h4>
        </div>
        <table className="w-full text-xs text-right border-collapse">
          <thead>
            <tr className="bg-[#0b0f19] border-b border-slate-800 text-slate-300">
              <th className="px-3 py-2.5">البند</th>
              <th className="px-3 py-2.5 text-center">العدد</th>
              <th className="px-3 py-2.5 text-center">الكلفة ($)</th>
            </tr>
          </thead>
          <tbody>
            {totals.exhaustByFan.map((fb) => (
              <tr key={fb.fanName} className="border-b border-slate-800/70">
                <td className="px-3 py-2 font-semibold text-slate-200">{fb.fanName}</td>
                <td className="px-3 py-2 text-center font-num text-slate-200">
                  {fmtNum(fb.count)}
                </td>
                <td className="px-3 py-2 text-center font-num text-emerald-300">
                  {fmtUsd(fb.cost)}
                </td>
              </tr>
            ))}
            <tr className="border-b border-slate-800/70">
              <td className="px-3 py-2 font-semibold text-slate-200">
                فتحات تهوية EAV ({fmtUsd(config.eavUnitPrice)} / فتحة)
              </td>
              <td className="px-3 py-2 text-center font-num text-slate-200">
                {fmtNum(totals.exhaustEavCountSum)}
              </td>
              <td className="px-3 py-2 text-center font-num text-emerald-300">
                {fmtUsd(totals.exhaustEavCostSum)}
              </td>
            </tr>
            <tr className="bg-[#0b0f19] font-bold">
              <td className="px-3 py-2.5 text-slate-100">المجموع الكلي</td>
              <td className="px-3 py-2.5 text-center font-num text-cyan-300">
                {fmtNum(totals.exhaustFansCountSum)} مروحة / {fmtNum(totals.exhaustEavCountSum)} EAV
              </td>
              <td className="px-3 py-2.5 text-center font-num text-emerald-300">
                {fmtUsd(totals.exhaustTotalCostSum)}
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
