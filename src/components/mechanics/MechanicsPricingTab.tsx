import React, { useState } from 'react';
import { Plus, RotateCcw, Trash2 } from 'lucide-react';
import {
  AcSelectionTableRow,
  AcUnitType,
  ExtraPlumbingFixtureConfig,
  FanSpec,
  MechanicsConfig,
  MechanicsPlaceType,
} from '../../types/mechanics';
import {
  AC_CAPACITY_LADDER,
  AC_TYPES_LIST,
  PLACE_TYPES_LIST,
  capKey,
  createDefaultMechanicsConfig,
  sortFansAscending,
} from '../../utils/mechanicsDefaults';
import { createId } from '../../utils/calculations';
import {
  INPUT_CELL_CLASS,
  INPUT_NUM_CLASS,
  MechanicsExportFooter,
} from './mechanicsUiShared';

interface Props {
  config: MechanicsConfig;
  onChangeConfig: (next: MechanicsConfig) => void;
  onExportExcel?: () => void;
  exportStatus?: 'idle' | 'generating' | 'done';
  exportError?: string | null;
}

export const MechanicsPricingTab: React.FC<Props> = ({
  config,
  onChangeConfig,
  onExportExcel,
  exportStatus,
  exportError,
}) => {
  const [confirmReset, setConfirmReset] = useState(false);

  const updateAcPrice = (type: AcUnitType, cap: number, raw: string) => {
    const k = capKey(cap);
    const val = raw.trim() === '' ? null : Math.max(0, Number(raw));
    onChangeConfig({
      ...config,
      acPrices: {
        ...config.acPrices,
        [type]: {
          ...config.acPrices[type],
          [k]: val !== null && Number.isFinite(val) ? val : null,
        },
      },
    });
  };

  const updateAcDuctWeight = (type: AcUnitType, raw: string) => {
    const val = raw === '' ? 0 : Math.max(0, Number(raw));
    onChangeConfig({
      ...config,
      acDuctWeightPerSqm: {
        ...config.acDuctWeightPerSqm,
        [type]: val,
      },
    });
  };

  const updateAreaPerTon = (pt: MechanicsPlaceType, raw: string) => {
    const val = raw === '' ? 1 : Math.max(1, Number(raw));
    onChangeConfig({
      ...config,
      areaPerTon: {
        ...config.areaPerTon,
        [pt]: val,
      },
    });
  };

  const updateSelectionRow = (
    pt: MechanicsPlaceType,
    rowId: string,
    patch: Partial<AcSelectionTableRow>
  ) => {
    onChangeConfig({
      ...config,
      selectionTables: {
        ...config.selectionTables,
        [pt]: config.selectionTables[pt].map((r) => (r.id === rowId ? { ...r, ...patch } : r)),
      },
    });
  };

  const addSelectionRow = (pt: MechanicsPlaceType) => {
    const list = config.selectionTables[pt];
    const last = list[list.length - 1];
    onChangeConfig({
      ...config,
      selectionTables: {
        ...config.selectionTables,
        [pt]: [
          ...list,
          {
            id: createId('msel'),
            fromSqm: last ? last.toSqm + 1 : 0,
            toSqm: last ? last.toSqm + 20 : 20,
            ton: last ? last.ton + 1 : 1,
            suggestedType: last?.suggestedType || 'Wall Mounted',
            note: '',
          },
        ],
      },
    });
  };

  const deleteSelectionRow = (pt: MechanicsPlaceType, rowId: string) => {
    if (config.selectionTables[pt].length <= 1) return;
    onChangeConfig({
      ...config,
      selectionTables: {
        ...config.selectionTables,
        [pt]: config.selectionTables[pt].filter((r) => r.id !== rowId),
      },
    });
  };

  const updateFan = (fanId: string, patch: Partial<FanSpec>) => {
    const updated = config.fans.map((f) => (f.id === fanId ? { ...f, ...patch } : f));
    onChangeConfig({
      ...config,
      fans: patch.airflow !== undefined ? sortFansAscending(updated) : updated,
    });
  };

  const addFan = () => {
    const next = sortFansAscending([
      ...config.fans,
      {
        id: createId('mfan'),
        name: 'مروحة جديدة',
        airflow: 1000,
        price: 200,
        isWallExhaust: false,
      },
    ]);
    onChangeConfig({ ...config, fans: next });
  };

  const deleteFan = (fanId: string) => {
    if (config.fans.length <= 1) return;
    onChangeConfig({
      ...config,
      fans: config.fans.filter((f) => f.id !== fanId),
    });
  };

  return (
    <div className="space-y-6">
      {/* Header & Reset */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#111827] border border-slate-800 px-4 py-3.5">
        <div>
          <h3 className="text-sm sm:text-base font-bold text-slate-100">
            إعدادات الأسعار والجداول المرجعية (Config)
          </h3>
          <p className="text-[11px] text-slate-400">
            أي تعديل في الأسعار أو الثوابت أو جداول الاختيار ينعكس فوراً على جميع التبويبات والمجموع النهائي.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {confirmReset ? (
            <div className="flex items-center gap-2 bg-rose-500/15 border border-rose-500/40 rounded-xl px-3 py-1.5">
              <span className="text-xs text-rose-200 font-semibold">تأكيد الاستعادة؟</span>
              <button
                type="button"
                onClick={() => {
                  onChangeConfig(createDefaultMechanicsConfig());
                  setConfirmReset(false);
                }}
                className="rounded-lg bg-rose-600 hover:bg-rose-500 px-2.5 py-1 text-xs font-bold text-white"
              >
                نعم
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="rounded-lg bg-slate-700 hover:bg-slate-600 px-2.5 py-1 text-xs text-slate-200"
              >
                إلغاء
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex items-center gap-1.5 min-h-[38px] rounded-xl border border-slate-700 bg-[#0b0f19] hover:border-amber-400/60 px-3 text-xs font-semibold text-slate-200 transition-colors"
            >
              <RotateCcw className="h-3.5 w-3.5 text-amber-400" />
              <span>استعادة الافتراضي</span>
            </button>
          )}
        </div>
      </div>

      {/* أ) أسعار المكيفات ($/قطعة) */}
      <section className="rounded-2xl bg-[#111827] border border-slate-800 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800">
          <h4 className="text-sm font-bold text-slate-100">
            أ) أسعار المكيفات ($ / قطعة) — اترك الخانة فارغة إذا كانت غير مسعرة
          </h4>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-xs text-center border-collapse">
            <thead>
              <tr className="bg-[#0b0f19] border-b border-slate-800 text-slate-300">
                <th className="px-3 py-2.5 text-right">الاستطاعة (Ton)</th>
                {AC_TYPES_LIST.map((t) => (
                  <th key={t} className="px-2 py-2.5">
                    {t}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {AC_CAPACITY_LADDER.map((cap) => {
                const k = capKey(cap);
                return (
                  <tr key={k} className="border-b border-slate-800/70">
                    <td className="px-3 py-1.5 text-right font-num font-bold text-slate-200">
                      {cap} Ton
                    </td>
                    {AC_TYPES_LIST.map((t) => {
                      const val = config.acPrices[t]?.[k];
                      return (
                        <td key={t} className="p-1.5">
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={val === null || val === undefined ? '' : val}
                            onChange={(e) => updateAcPrice(t, cap, e.target.value)}
                            placeholder="بلا سعر"
                            className={INPUT_NUM_CLASS}
                          />
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* ب) و ج) دكت التكييف + م² لكل طن + ثوابت VRF والخلاءات والتهوية */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* ب) دكت التكييف */}
        <section className="rounded-2xl bg-[#111827] border border-slate-800 p-4 space-y-3">
          <h4 className="text-sm font-bold text-slate-100">
            ب) وزن الدكت (كغ/م²) وسعر الدكت للتكييف
          </h4>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {AC_TYPES_LIST.map((t) => (
              <div key={t} className="space-y-1">
                <label className="block text-[11px] text-slate-400">{t} (كغ/م²)</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={config.acDuctWeightPerSqm[t] ?? 0}
                  onChange={(e) => updateAcDuctWeight(t, e.target.value)}
                  className={INPUT_NUM_CLASS}
                />
              </div>
            ))}
            <div className="space-y-1 col-span-2 sm:col-span-3 pt-1">
              <label className="block text-xs font-semibold text-cyan-300">
                سعر كغ دكت التكييف ($)
              </label>
              <input
                type="number"
                min="0"
                step="any"
                value={config.acDuctPricePerKg}
                onChange={(e) =>
                  onChangeConfig({
                    ...config,
                    acDuctPricePerKg: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className={INPUT_NUM_CLASS}
              />
            </div>
          </div>
        </section>

        {/* ج + و + ط) م²/طن وثوابت VRF والخلاءات والتهوية */}
        <section className="rounded-2xl bg-[#111827] border border-slate-800 p-4 space-y-3">
          <h4 className="text-sm font-bold text-slate-100">
            ج) م² لكل طن وثوابت VRF والخلاءات والتهوية
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {PLACE_TYPES_LIST.map((pt) => (
              <div key={pt} className="space-y-1">
                <label className="block text-[11px] text-slate-400">{pt} (م²/Ton)</label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  value={config.areaPerTon[pt] ?? 18}
                  onChange={(e) => updateAreaPerTon(pt, e.target.value)}
                  className={INPUT_NUM_CLASS}
                />
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-2 border-t border-slate-800">
            <div className="space-y-1">
              <label className="block text-[11px] text-slate-400">سعر VRF ($/م²)</label>
              <input
                type="number"
                min="0"
                step="any"
                value={config.vrfPricePerSqm}
                onChange={(e) =>
                  onChangeConfig({
                    ...config,
                    vrfPricePerSqm: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className={INPUT_NUM_CLASS}
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[11px] text-slate-400">تدفق الخلاء (م³/سا)</label>
              <input
                type="number"
                min="1"
                step="any"
                value={config.exhaustFlowPerBathroom}
                onChange={(e) =>
                  onChangeConfig({
                    ...config,
                    exhaustFlowPerBathroom: Math.max(1, Number(e.target.value) || 90),
                  })
                }
                className={INPUT_NUM_CLASS}
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[11px] text-slate-400">سعر فتحة EAV ($)</label>
              <input
                type="number"
                min="0"
                step="any"
                value={config.eavUnitPrice}
                onChange={(e) =>
                  onChangeConfig({
                    ...config,
                    eavUnitPrice: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className={INPUT_NUM_CLASS}
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[11px] text-slate-400">صاج التهوية (كغ/م²)</label>
              <input
                type="number"
                min="0"
                step="any"
                value={config.ventDuctWeightPerSqm}
                onChange={(e) =>
                  onChangeConfig({
                    ...config,
                    ventDuctWeightPerSqm: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className={INPUT_NUM_CLASS}
              />
            </div>
            <div className="space-y-1">
              <label className="block text-[11px] text-slate-400">سعر كغ صاج التهوية ($)</label>
              <input
                type="number"
                min="0"
                step="any"
                value={config.ventDuctPricePerKg}
                onChange={(e) =>
                  onChangeConfig({
                    ...config,
                    ventDuctPricePerKg: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className={INPUT_NUM_CLASS}
              />
            </div>
          </div>
        </section>
      </div>

      {/* ز) الدفيوزرات و ح) الصحية */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="rounded-2xl bg-[#111827] border border-slate-800 p-4 space-y-3">
          <h4 className="text-sm font-bold text-slate-100">ز) أسعار الدفيوزرات ($)</h4>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {(
              [
                ['d15', '15×15'],
                ['d30', '30×30'],
                ['d45', '45×45'],
                ['d60', '60×60'],
              ] as const
            ).map(([k, lbl]) => (
              <div key={k} className="space-y-1">
                <label className="block text-[11px] text-slate-400">{lbl}</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={config.diffuserPrices[k]}
                  onChange={(e) =>
                    onChangeConfig({
                      ...config,
                      diffuserPrices: {
                        ...config.diffuserPrices,
                        [k]: Math.max(0, Number(e.target.value) || 0),
                      },
                    })
                  }
                  className={INPUT_NUM_CLASS}
                />
              </div>
            ))}
          </div>

          <h4 className="text-sm font-bold text-slate-100 pt-2 border-t border-slate-800">
            ح-1) أسعار أنابيب الصحية ($ / متر)
          </h4>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {(
              [
                ['pvc4', 'PVC 4"'],
                ['pvc3', 'PVC 3"'],
                ['pvc2', 'PVC 2"'],
                ['ppr', 'PPR'],
              ] as const
            ).map(([k, lbl]) => (
              <div key={k} className="space-y-1">
                <label className="block text-[11px] text-slate-400">{lbl}</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={config.plumbingPipePrices[k]}
                  onChange={(e) =>
                    onChangeConfig({
                      ...config,
                      plumbingPipePrices: {
                        ...config.plumbingPipePrices,
                        [k]: Math.max(0, Number(e.target.value) || 0),
                      },
                    })
                  }
                  className={INPUT_NUM_CLASS}
                />
              </div>
            ))}
          </div>
        </section>

        {/* ح-2) القطع الصحية وأطوالها */}
        <section className="rounded-2xl bg-[#111827] border border-slate-800 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800">
            <h4 className="text-sm font-bold text-slate-100">ح-2) القطع الصحية وأطوال أنابيبها</h4>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-center border-collapse">
              <thead>
                <tr className="bg-[#0b0f19] border-b border-slate-800 text-slate-300">
                  <th className="px-3 py-2 text-right">القطعة</th>
                  <th className="px-2 py-2">السعر ($)</th>
                  <th className="px-2 py-2">قطر الصرف</th>
                  <th className="px-2 py-2">متر PVC</th>
                  <th className="px-2 py-2">متر PPR</th>
                </tr>
              </thead>
              <tbody>
                {(['squat', 'sink', 'shower'] as const).map((key) => {
                  const fix = config.plumbingFixtures[key];
                  return (
                    <tr key={key} className="border-b border-slate-800/70">
                      <td className="px-3 py-2 text-right font-bold text-slate-200">
                        {fix.label}
                      </td>
                      <td className="p-1.5">
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={fix.price}
                          onChange={(e) =>
                            onChangeConfig({
                              ...config,
                              plumbingFixtures: {
                                ...config.plumbingFixtures,
                                [key]: {
                                  ...fix,
                                  price: Math.max(0, Number(e.target.value) || 0),
                                },
                              },
                            })
                          }
                          className={INPUT_NUM_CLASS}
                        />
                      </td>
                      <td className="px-2 py-2 font-num text-cyan-300">{fix.drainDiameter}</td>
                      <td className="p-1.5">
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={fix.pvcMeters}
                          onChange={(e) =>
                            onChangeConfig({
                              ...config,
                              plumbingFixtures: {
                                ...config.plumbingFixtures,
                                [key]: {
                                  ...fix,
                                  pvcMeters: Math.max(0, Number(e.target.value) || 0),
                                },
                              },
                            })
                          }
                          className={INPUT_NUM_CLASS}
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={fix.pprMeters}
                          onChange={(e) =>
                            onChangeConfig({
                              ...config,
                              plumbingFixtures: {
                                ...config.plumbingFixtures,
                                [key]: {
                                  ...fix,
                                  pprMeters: Math.max(0, Number(e.target.value) || 0),
                                },
                              },
                            })
                          }
                          className={INPUT_NUM_CLASS}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* ح-3) تجهيزات صحية إضافية تظهر تلقائياً داخل كل فراغ */}
          <div className="border-t border-slate-800 px-4 py-3 space-y-3 bg-[#0d1320]/60">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h5 className="text-xs font-bold text-cyan-300">
                  ح-3) تجهيزات صحية إضافية (تظهر تلقائياً داخل بطاقة كل فراغ)
                </h5>
                <p className="text-[10px] text-slate-400">
                  أضف كرسي إفرنجي، شطاف، خلاط، مبولة، بانيو أو طقم إكسسوارات مع تحديد أطوال الأنابيب إن وجدت
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const nextExtra: ExtraPlumbingFixtureConfig = {
                    id: createId('pfx'),
                    label: 'تجهيز صحي إضافي',
                    price: 50,
                    drainDiameter: 'none',
                    pvcMeters: 0,
                    pprMeters: 0,
                  };
                  onChangeConfig({
                    ...config,
                    extraPlumbingFixtures: [...(config.extraPlumbingFixtures || []), nextExtra],
                  });
                }}
                className="inline-flex items-center gap-1 min-h-[32px] rounded-xl bg-emerald-600 hover:bg-emerald-500 px-2.5 text-[11px] font-bold text-white"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>إضافة تجهيز</span>
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { label: 'كرسي إفرنجي', price: 120, drainDiameter: '4"' as const, pvcMeters: 4, pprMeters: 4 },
                  { label: 'شطاف', price: 18, drainDiameter: 'none' as const, pvcMeters: 0, pprMeters: 2 },
                  { label: 'خلاط', price: 45, drainDiameter: 'none' as const, pvcMeters: 0, pprMeters: 0 },
                  { label: 'مبولة', price: 95, drainDiameter: '2"' as const, pvcMeters: 2, pprMeters: 3 },
                  { label: 'بانيو', price: 220, drainDiameter: '3"' as const, pvcMeters: 4, pprMeters: 9 },
                  { label: 'طقم إكسسوارات', price: 35, drainDiameter: 'none' as const, pvcMeters: 0, pprMeters: 0 },
                ] as const
              ).map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    const existing = config.extraPlumbingFixtures || [];
                    if (existing.some((x) => x.label === preset.label)) return;
                    onChangeConfig({
                      ...config,
                      extraPlumbingFixtures: [
                        ...existing,
                        { id: createId('pfx'), ...preset },
                      ],
                    });
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-[#0b0f19] px-2.5 py-1 text-[11px] font-semibold text-slate-300 hover:border-cyan-500/50 hover:text-cyan-200 transition-colors"
                >
                  <Plus className="h-3 w-3" />
                  <span>{preset.label}</span>
                </button>
              ))}
            </div>

            {(config.extraPlumbingFixtures || []).length > 0 && (
              <div className="overflow-x-auto rounded-xl border border-slate-800">
                <table className="w-full min-w-[560px] text-xs text-center border-collapse">
                  <thead>
                    <tr className="bg-[#0b0f19] border-b border-slate-800 text-slate-300">
                      <th className="px-2.5 py-2 text-right">اسم التجهيز</th>
                      <th className="px-2 py-2 w-24">السعر ($)</th>
                      <th className="px-2 py-2 w-24">قطر الصرف</th>
                      <th className="px-2 py-2 w-20">متر PVC</th>
                      <th className="px-2 py-2 w-20">متر PPR</th>
                      <th className="px-2 py-2 w-10">حذف</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(config.extraPlumbingFixtures || []).map((fx) => {
                      const updateFx = (patch: Partial<ExtraPlumbingFixtureConfig>) => {
                        onChangeConfig({
                          ...config,
                          extraPlumbingFixtures: (config.extraPlumbingFixtures || []).map((it) =>
                            it.id === fx.id ? { ...it, ...patch } : it
                          ),
                        });
                      };
                      return (
                        <tr key={fx.id} className="border-b border-slate-800/70">
                          <td className="p-1.5">
                            <input
                              type="text"
                              value={fx.label}
                              onChange={(e) => updateFx({ label: e.target.value })}
                              className={INPUT_CELL_CLASS}
                            />
                          </td>
                          <td className="p-1.5">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={fx.price}
                              onChange={(e) =>
                                updateFx({ price: Math.max(0, Number(e.target.value) || 0) })
                              }
                              className={INPUT_NUM_CLASS}
                            />
                          </td>
                          <td className="p-1.5">
                            <select
                              value={fx.drainDiameter}
                              onChange={(e) =>
                                updateFx({
                                  drainDiameter: e.target.value as ExtraPlumbingFixtureConfig['drainDiameter'],
                                })
                              }
                              className={INPUT_CELL_CLASS}
                            >
                              <option value="none">بلا صرف</option>
                              <option value='4"'>4&quot;</option>
                              <option value='3"'>3&quot;</option>
                              <option value='2"'>2&quot;</option>
                            </select>
                          </td>
                          <td className="p-1.5">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={fx.pvcMeters}
                              onChange={(e) =>
                                updateFx({ pvcMeters: Math.max(0, Number(e.target.value) || 0) })
                              }
                              className={INPUT_NUM_CLASS}
                            />
                          </td>
                          <td className="p-1.5">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={fx.pprMeters}
                              onChange={(e) =>
                                updateFx({ pprMeters: Math.max(0, Number(e.target.value) || 0) })
                              }
                              className={INPUT_NUM_CLASS}
                            />
                          </td>
                          <td className="p-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                onChangeConfig({
                                  ...config,
                                  extraPlumbingFixtures: (config.extraPlumbingFixtures || []).filter(
                                    (it) => it.id !== fx.id
                                  ),
                                })
                              }
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-800 bg-[#0b0f19] text-slate-400 hover:border-rose-500/40 hover:text-rose-400"
                              aria-label="حذف التجهيز"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* هـ) جدول المراوح */}
      <section className="rounded-2xl bg-[#111827] border border-slate-800 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-800">
          <div>
            <h4 className="text-sm font-bold text-slate-100">هـ) جدول المراوح (مرتب تصاعدياً بالغزارة)</h4>
          </div>
          <button
            type="button"
            onClick={addFan}
            className="inline-flex items-center gap-1 min-h-[34px] rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3 text-xs font-bold text-white"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>إضافة مروحة</span>
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] text-xs text-right border-collapse">
            <thead>
              <tr className="bg-[#0b0f19] border-b border-slate-800 text-slate-300">
                <th className="px-3 py-2.5">اسم المروحة</th>
                <th className="px-3 py-2.5 w-32 text-center">الغزارة (م³/سا)</th>
                <th className="px-3 py-2.5 w-32 text-center">السعر ($)</th>
                <th className="px-3 py-2.5 w-36 text-center">شفاط جداري؟</th>
                <th className="px-2 py-2.5 w-12 text-center">حذف</th>
              </tr>
            </thead>
            <tbody>
              {sortFansAscending(config.fans).map((fan) => (
                <tr key={fan.id} className="border-b border-slate-800/70">
                  <td className="p-1.5">
                    <input
                      type="text"
                      value={fan.name}
                      onChange={(e) => updateFan(fan.id, { name: e.target.value })}
                      className={INPUT_CELL_CLASS}
                    />
                  </td>
                  <td className="p-1.5">
                    <input
                      type="number"
                      min="1"
                      step="any"
                      value={fan.airflow}
                      onChange={(e) =>
                        updateFan(fan.id, {
                          airflow: Math.max(1, Number(e.target.value) || 0),
                        })
                      }
                      className={INPUT_NUM_CLASS}
                    />
                  </td>
                  <td className="p-1.5">
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={fan.price}
                      onChange={(e) =>
                        updateFan(fan.id, {
                          price: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className={INPUT_NUM_CLASS}
                    />
                  </td>
                  <td className="p-1.5 text-center">
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(fan.isWallExhaust)}
                        onChange={(e) =>
                          updateFan(fan.id, { isWallExhaust: e.target.checked })
                        }
                        className="h-4 w-4 accent-amber-400"
                      />
                      <span>جداري (يدوي فقط)</span>
                    </label>
                  </td>
                  <td className="p-1.5 text-center">
                    <button
                      type="button"
                      onClick={() => deleteFan(fan.id)}
                      disabled={config.fans.length <= 1}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-rose-400 hover:bg-rose-500/15 disabled:opacity-30"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* د) جداول اختيار الاستطاعة لثلاثة أنواع الأماكن */}
      <section className="space-y-4">
        <h4 className="text-sm font-bold text-slate-100">
          د) جداول اختيار الاستطاعة والنوع المقترح حسب نوع المكان
        </h4>
        {PLACE_TYPES_LIST.map((pt) => (
          <div
            key={pt}
            className="rounded-2xl bg-[#111827] border border-slate-800 overflow-hidden"
          >
            <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-800 bg-[#0b0f19]/60">
              <span className="text-xs sm:text-sm font-bold text-cyan-300">{pt}</span>
              <button
                type="button"
                onClick={() => addSelectionRow(pt)}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-white"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>سطر</span>
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] text-xs text-right border-collapse">
                <thead>
                  <tr className="bg-[#0b0f19] border-b border-slate-800 text-slate-300">
                    <th className="px-2.5 py-2 w-24 text-center">من م²</th>
                    <th className="px-2.5 py-2 w-24 text-center">إلى م²</th>
                    <th className="px-2.5 py-2 w-24 text-center">Ton</th>
                    <th className="px-2.5 py-2 w-40 text-center">النوع المقترح</th>
                    <th className="px-2.5 py-2">ملاحظة التوزيع</th>
                    <th className="px-2 py-2 w-11 text-center">حذف</th>
                  </tr>
                </thead>
                <tbody>
                  {config.selectionTables[pt].map((sr) => (
                    <tr key={sr.id} className="border-b border-slate-800/70">
                      <td className="p-1.5">
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={sr.fromSqm}
                          onChange={(e) =>
                            updateSelectionRow(pt, sr.id, {
                              fromSqm: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className={INPUT_NUM_CLASS}
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={sr.toSqm}
                          onChange={(e) =>
                            updateSelectionRow(pt, sr.id, {
                              toSqm: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className={INPUT_NUM_CLASS}
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          type="number"
                          min="0.5"
                          step="0.5"
                          value={sr.ton}
                          onChange={(e) =>
                            updateSelectionRow(pt, sr.id, {
                              ton: Math.max(0.5, Number(e.target.value) || 1),
                            })
                          }
                          className={INPUT_NUM_CLASS}
                        />
                      </td>
                      <td className="p-1.5">
                        <select
                          value={sr.suggestedType}
                          onChange={(e) =>
                            updateSelectionRow(pt, sr.id, {
                              suggestedType: e.target.value as AcUnitType,
                            })
                          }
                          className={INPUT_CELL_CLASS}
                        >
                          {AC_TYPES_LIST.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="p-1.5">
                        <input
                          type="text"
                          value={sr.note}
                          onChange={(e) =>
                            updateSelectionRow(pt, sr.id, { note: e.target.value })
                          }
                          className={INPUT_CELL_CLASS}
                        />
                      </td>
                      <td className="p-1.5 text-center">
                        <button
                          type="button"
                          onClick={() => deleteSelectionRow(pt, sr.id)}
                          disabled={config.selectionTables[pt].length <= 1}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-rose-400 hover:bg-rose-500/15 disabled:opacity-30"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </section>

      {onExportExcel && (
        <MechanicsExportFooter
          onExportExcel={onExportExcel}
          exportStatus={exportStatus ?? 'idle'}
          exportError={exportError}
        />
      )}
    </div>
  );
};
