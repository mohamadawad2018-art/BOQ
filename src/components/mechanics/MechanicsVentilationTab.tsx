import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import {
  CalculatedVentilationRow,
  MechanicsConfig,
  MechanicsSummaryTotals,
  MechanicsVentilationRow,
} from '../../types/mechanics';
import { sortFansAscending } from '../../utils/mechanicsDefaults';
import { calculateVentilationRow } from '../../utils/mechanicsCalculations';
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
  rows: MechanicsVentilationRow[];
  calculatedRows: CalculatedVentilationRow[];
  totals: MechanicsSummaryTotals;
  config: MechanicsConfig;
  onChangeRows: (rows: MechanicsVentilationRow[]) => void;
  onExportExcel: () => void;
  exportStatus: 'idle' | 'generating' | 'done';
  exportError?: string | null;
}

const EXAMPLE_ROW: MechanicsVentilationRow = {
  id: 'example_vent',
  place: 'مثال: مسجد كبير (لا يدخل بالمجموع)',
  area: 200,
  height: 4,
  ach: 6,
  manualFanId: '',
  withDuct: 'نعم',
  diffuser15: 0,
  diffuser30: 0,
  diffuser45: 0,
  diffuser60: 4,
};

export const MechanicsVentilationTab: React.FC<Props> = ({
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
  const exampleCalc = calculateVentilationRow(EXAMPLE_ROW, config);

  const handleAddRow = () => {
    onChangeRows([
      ...rows,
      {
        id: createId('mvent'),
        place: '',
        area: 0,
        height: 3.5,
        ach: 6,
        manualFanId: '',
        withDuct: 'نعم',
        diffuser15: 0,
        diffuser30: 0,
        diffuser45: 0,
        diffuser60: 0,
      },
    ]);
  };

  const handleUpdate = (id: string, patch: Partial<MechanicsVentilationRow>) => {
    onChangeRows(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const handleDelete = (id: string) => {
    onChangeRows(rows.filter((r) => r.id !== id));
  };

  return (
    <div className="space-y-5">
      {/* Top Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <div className="rounded-xl bg-[#0b0f19] border border-slate-800 p-3.5">
          <div className="text-[11px] text-slate-400">الغزارة المطلوبة</div>
          <div className="mt-1 text-base sm:text-lg font-bold font-num text-slate-100">
            {fmtNum(totals.ventRequiredFlowSum)} م³/سا
          </div>
        </div>
        <div className="rounded-xl bg-[#0b0f19] border border-slate-800 p-3.5">
          <div className="text-[11px] text-slate-400">عدد المراوح</div>
          <div className="mt-1 text-base sm:text-lg font-bold font-num text-cyan-300">
            {fmtNum(totals.ventFansCountSum)} ({fmtUsd(totals.ventFansCostSum)})
          </div>
        </div>
        <div className="rounded-xl bg-[#0b0f19] border border-slate-800 p-3.5">
          <div className="text-[11px] text-slate-400">وزن الصاج</div>
          <div className="mt-1 text-base sm:text-lg font-bold font-num text-slate-200">
            {fmtNum(totals.ventDuctWeightSum)} كغ ({fmtUsd(totals.ventDuctCostSum)})
          </div>
        </div>
        <div className="rounded-xl bg-[#0b0f19] border border-slate-800 p-3.5">
          <div className="text-[11px] text-slate-400">كلفة الدفيوزرات</div>
          <div className="mt-1 text-base sm:text-lg font-bold font-num text-amber-300">
            {fmtUsd(totals.ventDiffusersCostSum)}
          </div>
        </div>
        <div className="col-span-2 sm:col-span-1 rounded-xl bg-emerald-500/10 border border-emerald-500/35 p-3.5">
          <div className="text-[11px] text-emerald-300 font-semibold">إجمالي التهوية</div>
          <div className="mt-1 text-base sm:text-lg font-bold font-num text-emerald-300">
            {fmtUsd(totals.ventTotalCostSum)}
          </div>
        </div>
      </div>

      <IncompleteAlertBanner visible={totals.ventHasIncomplete} />

      {/* Main Table */}
      <div className="rounded-2xl bg-[#111827] border border-slate-800 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-800">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-100">
              جدول التهوية (مساجد وصالات)
            </h3>
            <p className="text-[11px] text-slate-400">
              وزن الصاج = المساحة × {fmtNum(config.ventDuctWeightPerSqm)} كغ/م² بسعر {fmtUsd(config.ventDuctPricePerKg)}/كغ (ويصبح 0 عند «بدون دكت صاج» أو اختيار شفاط جداري).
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
          <table className="w-full min-w-[1550px] border-collapse text-right">
            <thead>
              <tr className="bg-[#0b0f19] border-b border-slate-800 text-[11px] font-bold text-slate-300">
                <th className="px-2 py-2.5 w-10 text-center">#</th>
                <th className="px-2.5 py-2.5 min-w-[150px]">المكان</th>
                <th className="px-2 py-2.5 w-[80px] text-center">المساحة م²</th>
                <th className="px-2 py-2.5 w-[75px] text-center">الارتفاع م</th>
                <th className="px-2 py-2.5 w-[85px] text-center">مرات التبديل</th>
                <th className="px-2 py-2.5 min-w-[150px] text-center">تغيير المروحة</th>
                <th className="px-2 py-2.5 w-[95px] text-center">مع دكت صاج؟</th>
                <th className="px-1.5 py-2.5 w-[68px] text-center">15×15</th>
                <th className="px-1.5 py-2.5 w-[68px] text-center">30×30</th>
                <th className="px-1.5 py-2.5 w-[68px] text-center">45×45</th>
                <th className="px-1.5 py-2.5 w-[68px] text-center">60×60</th>
                <th className="px-2 py-2.5 w-[85px] text-center">الحجم م³</th>
                <th className="px-2 py-2.5 w-[95px] text-center">الغزارة المطلوبة</th>
                <th className="px-2 py-2.5 min-w-[130px] text-center">المروحة المختارة</th>
                <th className="px-2 py-2.5 w-[65px] text-center">العدد</th>
                <th className="px-2 py-2.5 w-[95px] text-center">الغزارة الفعلية</th>
                <th className="px-2 py-2.5 w-[85px] text-center">كلفة المراوح</th>
                <th className="px-2 py-2.5 w-[80px] text-center">وزن الصاج</th>
                <th className="px-2 py-2.5 w-[85px] text-center">كلفة الصاج</th>
                <th className="px-2 py-2.5 w-[85px] text-center">الدفيوزرات</th>
                <th className="px-2 py-2.5 w-[95px] text-center">الإجمالي</th>
                <th className="px-2 py-2.5 w-10 text-center">حذف</th>
              </tr>
            </thead>
            <tbody>
              <tr className={EXAMPLE_ROW_CLASS}>
                <td className="px-2 py-2 text-center font-bold">مثال</td>
                <td className="px-2.5 py-2">{EXAMPLE_ROW.place}</td>
                <td className="px-2 py-2 text-center font-num">{fmtNum(EXAMPLE_ROW.area)}</td>
                <td className="px-2 py-2 text-center font-num">{fmtNum(EXAMPLE_ROW.height)}</td>
                <td className="px-2 py-2 text-center font-num">{fmtNum(EXAMPLE_ROW.ach)}</td>
                <td className="px-2 py-2 text-center">تلقائي</td>
                <td className="px-2 py-2 text-center">{EXAMPLE_ROW.withDuct}</td>
                <td className="px-1.5 py-2 text-center font-num">0</td>
                <td className="px-1.5 py-2 text-center font-num">0</td>
                <td className="px-1.5 py-2 text-center font-num">0</td>
                <td className="px-1.5 py-2 text-center font-num">4</td>
                <td className="px-2 py-2 text-center font-num">{fmtNum(exampleCalc.volume)}</td>
                <td className="px-2 py-2 text-center font-num">
                  {fmtNum(exampleCalc.requiredFlow)}
                </td>
                <td className="px-2 py-2 text-center">
                  {exampleCalc.selectedFan?.name || '—'}
                </td>
                <td className="px-2 py-2 text-center font-num">{fmtNum(exampleCalc.fanCount)}</td>
                <td className="px-2 py-2 text-center font-num">{fmtNum(exampleCalc.actualFlow)}</td>
                <td className="px-2 py-2 text-center font-num">{fmtUsd(exampleCalc.fansCost)}</td>
                <td className="px-2 py-2 text-center font-num">
                  {fmtNum(exampleCalc.ductWeightKg)}
                </td>
                <td className="px-2 py-2 text-center font-num">{fmtUsd(exampleCalc.ductCost)}</td>
                <td className="px-2 py-2 text-center font-num">
                  {fmtUsd(exampleCalc.diffusersCost)}
                </td>
                <td className="px-2 py-2 text-center font-num font-semibold">
                  {fmtUsd(exampleCalc.totalCost)}
                </td>
                <td className="px-2 py-2 text-center text-[10px]">ثابت</td>
              </tr>

              {rows.length === 0 ? (
                <tr>
                  <td colSpan={22} className="px-4 py-8 text-center text-xs text-slate-400">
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
                          value={r.place}
                          onChange={(e) => handleUpdate(r.id, { place: e.target.value })}
                          placeholder="اسم المكان..."
                          className={INPUT_CELL_CLASS}
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={r.area || ''}
                          onChange={(e) =>
                            handleUpdate(r.id, {
                              area:
                                e.target.value === '' ? 0 : Math.max(0, Number(e.target.value)),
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
                          step="any"
                          value={r.height || ''}
                          onChange={(e) =>
                            handleUpdate(r.id, {
                              height:
                                e.target.value === '' ? 0 : Math.max(0, Number(e.target.value)),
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
                          step="any"
                          value={r.ach || ''}
                          onChange={(e) =>
                            handleUpdate(r.id, {
                              ach:
                                e.target.value === '' ? 0 : Math.max(0, Number(e.target.value)),
                            })
                          }
                          placeholder="6"
                          className={INPUT_NUM_CLASS}
                        />
                      </td>
                      <td className="p-1.5">
                        <select
                          value={r.manualFanId}
                          onChange={(e) => handleUpdate(r.id, { manualFanId: e.target.value })}
                          className={INPUT_CELL_CLASS}
                        >
                          <option value="">تلقائي</option>
                          {sortedFans.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.name} ({f.airflow})
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="p-1.5">
                        <select
                          value={r.withDuct}
                          onChange={(e) =>
                            handleUpdate(r.id, {
                              withDuct: e.target.value === 'لا' ? 'لا' : 'نعم',
                            })
                          }
                          className={INPUT_CELL_CLASS}
                        >
                          <option value="نعم">نعم</option>
                          <option value="لا">لا</option>
                        </select>
                      </td>
                      <td className="p-1">
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={r.diffuser15 || ''}
                          onChange={(e) =>
                            handleUpdate(r.id, {
                              diffuser15:
                                e.target.value === ''
                                  ? 0
                                  : Math.max(0, Math.floor(Number(e.target.value))),
                            })
                          }
                          placeholder="0"
                          className={INPUT_NUM_CLASS}
                        />
                      </td>
                      <td className="p-1">
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={r.diffuser30 || ''}
                          onChange={(e) =>
                            handleUpdate(r.id, {
                              diffuser30:
                                e.target.value === ''
                                  ? 0
                                  : Math.max(0, Math.floor(Number(e.target.value))),
                            })
                          }
                          placeholder="0"
                          className={INPUT_NUM_CLASS}
                        />
                      </td>
                      <td className="p-1">
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={r.diffuser45 || ''}
                          onChange={(e) =>
                            handleUpdate(r.id, {
                              diffuser45:
                                e.target.value === ''
                                  ? 0
                                  : Math.max(0, Math.floor(Number(e.target.value))),
                            })
                          }
                          placeholder="0"
                          className={INPUT_NUM_CLASS}
                        />
                      </td>
                      <td className="p-1">
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={r.diffuser60 || ''}
                          onChange={(e) =>
                            handleUpdate(r.id, {
                              diffuser60:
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
                        {calc.isIncomplete ? '—' : fmtNum(calc.volume)}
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
                        {calc.isIncomplete ? '—' : fmtNum(calc.actualFlow)}
                      </td>
                      <td className="px-2 py-2 text-center font-num text-xs text-slate-200 bg-[#0b0f19]/50">
                        {calc.isIncomplete ? '—' : fmtUsd(calc.fansCost)}
                      </td>
                      <td className="px-2 py-2 text-center font-num text-xs text-slate-300 bg-[#0b0f19]/50">
                        {calc.isIncomplete ? '—' : fmtNum(calc.ductWeightKg)}
                      </td>
                      <td className="px-2 py-2 text-center font-num text-xs text-slate-300 bg-[#0b0f19]/50">
                        {calc.isIncomplete ? '—' : fmtUsd(calc.ductCost)}
                      </td>
                      <td className="px-2 py-2 text-center font-num text-xs text-amber-300 bg-[#0b0f19]/50">
                        {calc.isIncomplete ? '—' : fmtUsd(calc.diffusersCost)}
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

      {/* Bottom Summary Tables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-[#111827] border border-slate-800 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800">
            <h4 className="text-sm font-bold text-slate-100">ملخص المراوح والصاج</h4>
          </div>
          <table className="w-full text-xs text-right border-collapse">
            <thead>
              <tr className="bg-[#0b0f19] border-b border-slate-800 text-slate-300">
                <th className="px-3 py-2.5">البند</th>
                <th className="px-3 py-2.5 text-center">الكمية / العدد</th>
                <th className="px-3 py-2.5 text-center">الكلفة ($)</th>
              </tr>
            </thead>
            <tbody>
              {totals.ventByFan.map((fb) => (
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
                <td className="px-3 py-2 font-semibold text-slate-200">دكت الصاج</td>
                <td className="px-3 py-2 text-center font-num text-slate-200">
                  {fmtNum(totals.ventDuctWeightSum)} كغ
                </td>
                <td className="px-3 py-2 text-center font-num text-emerald-300">
                  {fmtUsd(totals.ventDuctCostSum)}
                </td>
              </tr>
              <tr className="bg-[#0b0f19] font-bold">
                <td className="px-3 py-2.5 text-slate-100">مجموع المراوح والصاج</td>
                <td className="px-3 py-2.5 text-center font-num text-cyan-300">
                  {fmtNum(totals.ventFansCountSum)} مروحة
                </td>
                <td className="px-3 py-2.5 text-center font-num text-emerald-300">
                  {fmtUsd(totals.ventFansCostSum + totals.ventDuctCostSum)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="rounded-2xl bg-[#111827] border border-slate-800 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800">
            <h4 className="text-sm font-bold text-slate-100">ملخص الدفيوزرات</h4>
          </div>
          <table className="w-full text-xs text-right border-collapse">
            <thead>
              <tr className="bg-[#0b0f19] border-b border-slate-800 text-slate-300">
                <th className="px-3 py-2.5">القياس</th>
                <th className="px-3 py-2.5 text-center">العدد</th>
                <th className="px-3 py-2.5 text-center">سعر القطعة</th>
                <th className="px-3 py-2.5 text-center">الكلفة ($)</th>
              </tr>
            </thead>
            <tbody>
              {totals.ventDiffuserCounts.map((df) => (
                <tr key={df.key} className="border-b border-slate-800/70">
                  <td className="px-3 py-2 font-semibold text-slate-200">{df.label}</td>
                  <td className="px-3 py-2 text-center font-num text-slate-200">
                    {fmtNum(df.count)}
                  </td>
                  <td className="px-3 py-2 text-center font-num text-slate-300">
                    {fmtUsd(df.unitPrice)}
                  </td>
                  <td className="px-3 py-2 text-center font-num text-emerald-300">
                    {fmtUsd(df.cost)}
                  </td>
                </tr>
              ))}
              <tr className="bg-[#0b0f19] font-bold">
                <td className="px-3 py-2.5 text-slate-100" colSpan={3}>
                  مجموع الدفيوزرات
                </td>
                <td className="px-3 py-2.5 text-center font-num text-emerald-300">
                  {fmtUsd(totals.ventDiffusersCostSum)}
                </td>
              </tr>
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
