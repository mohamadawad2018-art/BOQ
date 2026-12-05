import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import {
  AcUnitType,
  CalculatedHvacRow,
  MechanicsConfig,
  MechanicsHvacRow,
  MechanicsPlaceType,
  MechanicsSummaryTotals,
} from '../../types/mechanics';
import {
  AC_CAPACITY_LADDER,
  AC_TYPES_LIST,
  PLACE_TYPES_LIST,
  capKey,
} from '../../utils/mechanicsDefaults';
import { calculateHvacRow } from '../../utils/mechanicsCalculations';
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
  rows: MechanicsHvacRow[];
  calculatedRows: CalculatedHvacRow[];
  totals: MechanicsSummaryTotals;
  config: MechanicsConfig;
  onChangeRows: (rows: MechanicsHvacRow[]) => void;
  onExportExcel: () => void;
  exportStatus: 'idle' | 'generating' | 'done';
  exportError?: string | null;
}

const EXAMPLE_ROW: MechanicsHvacRow = {
  id: 'example_hvac',
  roomName: 'مثال: مكتب المدير (لا يدخل بالمجموع)',
  placeType: 'مكاتب - غرف - عيادات',
  area: 25,
  manualTon: null,
  manualType: '',
  manualUnitTon: null,
};

export const MechanicsHvacTab: React.FC<Props> = ({
  rows,
  calculatedRows,
  totals,
  config,
  onChangeRows,
  onExportExcel,
  exportStatus,
  exportError,
}) => {
  const exampleCalc = calculateHvacRow(EXAMPLE_ROW, config);

  const handleAddRow = () => {
    const newRow: MechanicsHvacRow = {
      id: createId('mhvac'),
      roomName: '',
      placeType: 'مكاتب - غرف - عيادات',
      area: 0,
      manualTon: null,
      manualType: '',
      manualUnitTon: null,
    };
    onChangeRows([...rows, newRow]);
  };

  const handleUpdate = (id: string, patch: Partial<MechanicsHvacRow>) => {
    onChangeRows(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const handleDelete = (id: string) => {
    onChangeRows(rows.filter((r) => r.id !== id));
  };

  const totalMatrixUnits = Object.values(totals.hvacMatrixColTotals).reduce((a, b) => a + b, 0);

  return (
    <div className="space-y-5">
      {/* Top Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <div className="rounded-xl bg-[#0b0f19] border border-slate-800 p-3.5">
          <div className="text-[11px] text-slate-400">مجموع المساحة</div>
          <div className="mt-1 text-base sm:text-lg font-bold font-num text-slate-100">
            {fmtNum(totals.hvacAreaSum)} م²
          </div>
        </div>
        <div className="rounded-xl bg-[#0b0f19] border border-slate-800 p-3.5">
          <div className="text-[11px] text-slate-400">عدد القطع</div>
          <div className="mt-1 text-base sm:text-lg font-bold font-num text-cyan-300">
            {fmtNum(totals.hvacUnitCountSum)}
          </div>
        </div>
        <div className="rounded-xl bg-[#0b0f19] border border-slate-800 p-3.5">
          <div className="text-[11px] text-slate-400">وزن الدكت</div>
          <div className="mt-1 text-base sm:text-lg font-bold font-num text-slate-200">
            {fmtNum(totals.hvacDuctWeightSum)} كغ
          </div>
        </div>
        <div className="rounded-xl bg-[#0b0f19] border border-slate-800 p-3.5">
          <div className="text-[11px] text-slate-400">الأطنان المطلوبة / المركّبة</div>
          <div className="mt-1 text-base sm:text-lg font-bold font-num text-amber-300">
            {fmtNum(totals.hvacRequiredTonsSum)} / {fmtNum(totals.hvacInstalledTonsSum)}
          </div>
        </div>
        <div className="col-span-2 sm:col-span-1 rounded-xl bg-emerald-500/10 border border-emerald-500/35 p-3.5">
          <div className="text-[11px] text-emerald-300 font-semibold">إجمالي التكييف</div>
          <div className="mt-1 text-base sm:text-lg font-bold font-num text-emerald-300">
            {fmtUsd(totals.hvacTotalCostSum)}
          </div>
        </div>
      </div>

      <IncompleteAlertBanner visible={totals.hvacHasIncomplete} />

      {/* Main Dynamic Table */}
      <div className="rounded-2xl bg-[#111827] border border-slate-800 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-800">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-100">
              جدول حساب التكييف (HVAC)
            </h3>
            <p className="text-[11px] text-slate-400">
              الخانات الصفراء للإدخال، والبقية محسوبة تلقائياً ومقفلة. الصف الرمادي الأول مثال استرشادي فقط.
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
          <table className="w-full min-w-[1400px] border-collapse text-right">
            <thead>
              <tr className="bg-[#0b0f19] border-b border-slate-800 text-[11px] font-bold text-slate-300">
                <th className="px-2.5 py-2.5 w-10 text-center">#</th>
                <th className="px-2.5 py-2.5 min-w-[160px]">الغرفة / الوصف</th>
                <th className="px-2.5 py-2.5 min-w-[165px]">نوع المكان</th>
                <th className="px-2.5 py-2.5 w-[90px] text-center">المساحة م²</th>
                <th className="px-2.5 py-2.5 w-[95px] text-center">(أ) تعديل Ton</th>
                <th className="px-2.5 py-2.5 min-w-[130px] text-center">(ب) تغيير النوع</th>
                <th className="px-2.5 py-2.5 w-[95px] text-center">(ج) استطاعة القطعة</th>
                <th className="px-2.5 py-2.5 w-[85px] text-center">المطلوب Ton</th>
                <th className="px-2.5 py-2.5 w-[90px] text-center">BTU</th>
                <th className="px-2.5 py-2.5 min-w-[190px]">التوزيع المقترح / ملاحظات</th>
                <th className="px-2.5 py-2.5 min-w-[115px] text-center">النوع المعتمد</th>
                <th className="px-2.5 py-2.5 w-[85px] text-center">استطاعة القطعة</th>
                <th className="px-2.5 py-2.5 w-[75px] text-center">عدد القطع</th>
                <th className="px-2.5 py-2.5 w-[85px] text-center">الأطنان المركّبة</th>
                <th className="px-2.5 py-2.5 w-[85px] text-center">سعر القطعة</th>
                <th className="px-2.5 py-2.5 w-[95px] text-center">كلفة الأجهزة</th>
                <th className="px-2.5 py-2.5 w-[85px] text-center">وزن الدكت</th>
                <th className="px-2.5 py-2.5 w-[90px] text-center">كلفة الدكت</th>
                <th className="px-2.5 py-2.5 w-[105px] text-center">الإجمالي</th>
                <th className="px-2 py-2.5 w-11 text-center">حذف</th>
              </tr>
            </thead>
            <tbody>
              {/* Grey non-counted Example Row */}
              <tr className={EXAMPLE_ROW_CLASS}>
                <td className="px-2 py-2 text-center font-bold text-slate-400">مثال</td>
                <td className="px-2.5 py-2">{EXAMPLE_ROW.roomName}</td>
                <td className="px-2.5 py-2">{EXAMPLE_ROW.placeType}</td>
                <td className="px-2 py-2 text-center font-num">{fmtNum(EXAMPLE_ROW.area)}</td>
                <td className="px-2 py-2 text-center font-num">—</td>
                <td className="px-2 py-2 text-center">—</td>
                <td className="px-2 py-2 text-center font-num">—</td>
                <td className="px-2 py-2 text-center font-num">{fmtNum(exampleCalc.requiredTon)}</td>
                <td className="px-2 py-2 text-center font-num">{fmtNum(exampleCalc.btu)}</td>
                <td className="px-2.5 py-2 text-[11px]">{exampleCalc.notes}</td>
                <td className="px-2 py-2 text-center">{exampleCalc.adoptedType}</td>
                <td className="px-2 py-2 text-center font-num">{fmtNum(exampleCalc.unitTon)}</td>
                <td className="px-2 py-2 text-center font-num">{fmtNum(exampleCalc.unitCount)}</td>
                <td className="px-2 py-2 text-center font-num">{fmtNum(exampleCalc.installedTons)}</td>
                <td className="px-2 py-2 text-center font-num">{fmtUsd(exampleCalc.unitPrice)}</td>
                <td className="px-2 py-2 text-center font-num">{fmtUsd(exampleCalc.equipmentCost)}</td>
                <td className="px-2 py-2 text-center font-num">{fmtNum(exampleCalc.ductWeightKg)}</td>
                <td className="px-2 py-2 text-center font-num">{fmtUsd(exampleCalc.ductCost)}</td>
                <td className="px-2 py-2 text-center font-num font-semibold">
                  {fmtUsd(exampleCalc.totalCost)}
                </td>
                <td className="px-2 py-2 text-center text-[10px]">ثابت</td>
              </tr>

              {rows.length === 0 ? (
                <tr>
                  <td colSpan={20} className="px-4 py-8 text-center text-xs text-slate-400">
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
                          value={r.roomName}
                          onChange={(e) => handleUpdate(r.id, { roomName: e.target.value })}
                          placeholder="اسم الغرفة..."
                          className={INPUT_CELL_CLASS}
                        />
                      </td>
                      <td className="p-1.5">
                        <select
                          value={r.placeType}
                          onChange={(e) =>
                            handleUpdate(r.id, {
                              placeType: e.target.value as MechanicsPlaceType,
                            })
                          }
                          className={INPUT_CELL_CLASS}
                        >
                          {PLACE_TYPES_LIST.map((pt) => (
                            <option key={pt} value={pt}>
                              {pt}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="p-1.5">
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={r.area || ''}
                          onChange={(e) =>
                            handleUpdate(r.id, {
                              area: e.target.value === '' ? 0 : Math.max(0, Number(e.target.value)),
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
                          value={r.manualTon ?? ''}
                          onChange={(e) =>
                            handleUpdate(r.id, {
                              manualTon:
                                e.target.value === '' ? null : Math.max(0, Number(e.target.value)),
                            })
                          }
                          placeholder="تلقائي"
                          className={INPUT_NUM_CLASS}
                        />
                      </td>
                      <td className="p-1.5">
                        <select
                          value={r.manualType}
                          onChange={(e) =>
                            handleUpdate(r.id, {
                              manualType: e.target.value as AcUnitType | '',
                            })
                          }
                          className={INPUT_CELL_CLASS}
                        >
                          <option value="">تلقائي</option>
                          {AC_TYPES_LIST.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="p-1.5">
                        <select
                          value={r.manualUnitTon ?? ''}
                          onChange={(e) =>
                            handleUpdate(r.id, {
                              manualUnitTon:
                                e.target.value === '' ? null : Number(e.target.value),
                            })
                          }
                          className={INPUT_NUM_CLASS}
                        >
                          <option value="">تلقائي</option>
                          {AC_CAPACITY_LADDER.map((c) => (
                            <option key={c} value={c}>
                              {c} Ton
                            </option>
                          ))}
                        </select>
                      </td>

                      {/* Calculated Locked Cells */}
                      <td className="px-2 py-2 text-center font-num text-xs text-slate-200 bg-[#0b0f19]/50">
                        {r.area > 0 ? fmtNum(calc.requiredTon) : '—'}
                      </td>
                      <td className="px-2 py-2 text-center font-num text-xs text-slate-300 bg-[#0b0f19]/50">
                        {r.area > 0 ? fmtNum(calc.btu) : '—'}
                      </td>
                      <td className="px-2.5 py-2 text-[11px] text-slate-300 bg-[#0b0f19]/50">
                        {calc.notes}
                      </td>
                      <td className="px-2 py-2 text-center text-xs font-semibold text-cyan-300 bg-[#0b0f19]/50">
                        {r.area > 0 ? calc.adoptedType : '—'}
                      </td>
                      <td className="px-2 py-2 text-center font-num text-xs text-slate-200 bg-[#0b0f19]/50">
                        {calc.unitTon !== null ? fmtNum(calc.unitTon) : '—'}
                      </td>
                      <td className="px-2 py-2 text-center font-num text-xs text-slate-200 bg-[#0b0f19]/50">
                        {calc.unitCount > 0 ? fmtNum(calc.unitCount) : '—'}
                      </td>
                      <td className="px-2 py-2 text-center font-num text-xs text-slate-200 bg-[#0b0f19]/50">
                        {calc.installedTons > 0 ? fmtNum(calc.installedTons) : '—'}
                      </td>
                      <td
                        className={`px-2 py-2 text-center font-num text-xs bg-[#0b0f19]/50 ${
                          r.area > 0 && calc.unitPrice === null
                            ? 'text-rose-400 font-bold'
                            : 'text-slate-200'
                        }`}
                      >
                        {r.area > 0
                          ? calc.unitPrice !== null
                            ? fmtUsd(calc.unitPrice)
                            : 'بلا سعر'
                          : '—'}
                      </td>
                      <td className="px-2 py-2 text-center font-num text-xs text-slate-200 bg-[#0b0f19]/50">
                        {calc.isIncomplete ? '—' : fmtUsd(calc.equipmentCost)}
                      </td>
                      <td className="px-2 py-2 text-center font-num text-xs text-slate-300 bg-[#0b0f19]/50">
                        {r.area > 0 ? fmtNum(calc.ductWeightKg) : '—'}
                      </td>
                      <td className="px-2 py-2 text-center font-num text-xs text-slate-300 bg-[#0b0f19]/50">
                        {r.area > 0 ? fmtUsd(calc.ductCost) : '—'}
                      </td>
                      <td className="px-2 py-2 text-center font-num text-xs font-bold text-emerald-300 bg-[#0b0f19]/50">
                        {calc.isIncomplete ? (
                          <span className="text-rose-400 text-[11px]">{calc.incompleteReason}</span>
                        ) : (
                          fmtUsd(calc.totalCost)
                        )}
                      </td>
                      <td className="p-1.5 text-center">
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

      {/* Bottom 2 Breakdown Tables */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Summary by AC Type */}
        <div className="xl:col-span-5 rounded-2xl bg-[#111827] border border-slate-800 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800">
            <h4 className="text-sm font-bold text-slate-100">ملخص حسب نوع المكيف</h4>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right border-collapse">
              <thead>
                <tr className="bg-[#0b0f19] border-b border-slate-800 text-slate-300">
                  <th className="px-3 py-2.5">النوع</th>
                  <th className="px-3 py-2.5 text-center">عدد القطع</th>
                  <th className="px-3 py-2.5 text-center">الأطنان المركّبة</th>
                  <th className="px-3 py-2.5 text-center">الكلفة مع الدكت</th>
                </tr>
              </thead>
              <tbody>
                {totals.hvacTypeSummaries.map((item) => (
                  <tr key={item.type} className="border-b border-slate-800/70">
                    <td className="px-3 py-2 font-semibold text-slate-200">{item.type}</td>
                    <td className="px-3 py-2 text-center font-num text-slate-200">
                      {fmtNum(item.unitCount)}
                    </td>
                    <td className="px-3 py-2 text-center font-num text-slate-200">
                      {fmtNum(item.installedTons)}
                    </td>
                    <td className="px-3 py-2 text-center font-num font-semibold text-emerald-300">
                      {fmtUsd(item.totalCostWithDuct)}
                    </td>
                  </tr>
                ))}
                <tr className="bg-[#0b0f19] font-bold">
                  <td className="px-3 py-2.5 text-slate-100">المجموع</td>
                  <td className="px-3 py-2.5 text-center font-num text-cyan-300">
                    {fmtNum(totals.hvacUnitCountSum)}
                  </td>
                  <td className="px-3 py-2.5 text-center font-num text-amber-300">
                    {fmtNum(totals.hvacInstalledTonsSum)}
                  </td>
                  <td className="px-3 py-2.5 text-center font-num text-emerald-300">
                    {fmtUsd(totals.hvacTotalCostSum)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Unit Count Matrix (Capacities x 6 Types) */}
        <div className="xl:col-span-7 rounded-2xl bg-[#111827] border border-slate-800 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800">
            <h4 className="text-sm font-bold text-slate-100">
              مصفوفة عدد القطع (الاستطاعة × النوع)
            </h4>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] text-xs text-center border-collapse">
              <thead>
                <tr className="bg-[#0b0f19] border-b border-slate-800 text-slate-300">
                  <th className="px-2.5 py-2.5 text-right">الاستطاعة (Ton)</th>
                  {AC_TYPES_LIST.map((t) => (
                    <th key={t} className="px-2 py-2.5">
                      {t}
                    </th>
                  ))}
                  <th className="px-2.5 py-2.5 text-cyan-300">المجموع</th>
                </tr>
              </thead>
              <tbody>
                {AC_CAPACITY_LADDER.map((cap) => {
                  const k = capKey(cap);
                  return (
                    <tr key={k} className="border-b border-slate-800/70">
                      <td className="px-2.5 py-1.5 text-right font-num font-bold text-slate-200">
                        {cap} Ton
                      </td>
                      {AC_TYPES_LIST.map((t) => {
                        const cnt = totals.hvacMatrix[k]?.[t] || 0;
                        return (
                          <td
                            key={t}
                            className={`px-2 py-1.5 font-num ${
                              cnt > 0 ? 'text-emerald-300 font-bold' : 'text-slate-600'
                            }`}
                          >
                            {cnt}
                          </td>
                        );
                      })}
                      <td className="px-2.5 py-1.5 font-num font-bold text-cyan-300 bg-[#0b0f19]/40">
                        {totals.hvacMatrixRowTotals[k] || 0}
                      </td>
                    </tr>
                  );
                })}
                <tr className="bg-[#0b0f19] font-bold">
                  <td className="px-2.5 py-2 text-right text-slate-100">المجموع</td>
                  {AC_TYPES_LIST.map((t) => (
                    <td key={t} className="px-2 py-2 font-num text-cyan-300">
                      {totals.hvacMatrixColTotals[t] || 0}
                    </td>
                  ))}
                  <td className="px-2.5 py-2 font-num text-emerald-300">{totalMatrixUnits}</td>
                </tr>
              </tbody>
            </table>
          </div>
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
