import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Droplets,
  Fan,
  FileSpreadsheet,
  Snowflake,
  Wind,
  Wrench,
} from 'lucide-react';
import type { Space } from '../types/boq';
import type {
  AcUnitType,
  MechanicsConfig,
  MechanicsPlaceType,
  SpaceMechanicsData,
  SpaceMechanicsExhaustData,
  SpaceMechanicsHvacData,
  SpaceMechanicsPlumbingData,
  SpaceMechanicsVentilationData,
} from '../types/mechanics';
import {
  AC_CAPACITY_LADDER,
  AC_TYPES_LIST,
  PLACE_TYPES_LIST,
  sortFansAscending,
} from '../utils/mechanicsDefaults';
import {
  calculateSpaceMechanics,
  createDefaultSpaceExhaust,
  createDefaultSpaceHvac,
  createDefaultSpacePlumbing,
  createDefaultSpaceVentilation,
  getSpaceMepVisibility,
  type SpaceMepSystemKey,
} from '../utils/spaceMechanics';
import { formatNum } from '../utils/calculations';
import { NumericInput } from './NumericInput';

interface SpaceMechanicsPanelProps {
  space: Space;
  singleFloorArea: number;
  singleHeight: number;
  config: MechanicsConfig;
  currency?: string;
  onChangeSpace: (updated: Space) => void;
  onExportMechanicsExcel?: () => void;
}

const fmtUsd = (val: number) => `$${formatNum(val)}`;

export const SpaceMechanicsPanel: React.FC<SpaceMechanicsPanelProps> = ({
  space,
  singleFloorArea,
  singleHeight,
  config,
  onChangeSpace,
  onExportMechanicsExcel,
}) => {
  const [showOtherSystems, setShowOtherSystems] = useState(false);

  const mep: SpaceMechanicsData = space.mechanics || {};
  const visibility = useMemo(() => getSpaceMepVisibility(space.spaceType), [space.spaceType]);
  const sortedFans = useMemo(() => sortFansAscending(config.fans), [config.fans]);
  const extraFixtures = config.extraPlumbingFixtures || [];

  const calc = useMemo(
    () => calculateSpaceMechanics(space, singleFloorArea, singleHeight, config),
    [space, singleFloorArea, singleHeight, config]
  );

  const updateMep = (patch: Partial<SpaceMechanicsData>) => {
    onChangeSpace({
      ...space,
      mechanics: {
        ...mep,
        ...patch,
      },
    });
  };

  const updatePlumbing = (patch: Partial<SpaceMechanicsPlumbingData>) => {
    const base = mep.plumbing || createDefaultSpacePlumbing();
    updateMep({ plumbing: { ...base, ...patch } });
  };

  const updateHvac = (patch: Partial<SpaceMechanicsHvacData>) => {
    const base = mep.hvac || createDefaultSpaceHvac();
    updateMep({ hvac: { ...base, ...patch } });
  };

  const updateExhaust = (patch: Partial<SpaceMechanicsExhaustData>) => {
    const base = mep.exhaust || createDefaultSpaceExhaust();
    updateMep({ exhaust: { ...base, ...patch } });
  };

  const updateVentilation = (patch: Partial<SpaceMechanicsVentilationData>) => {
    const base = mep.ventilation || createDefaultSpaceVentilation();
    updateMep({ ventilation: { ...base, ...patch } });
  };

  const isSystemEnabled = (key: SpaceMepSystemKey): boolean => Boolean(mep[key]?.enabled);

  // Automatically include any enabled "other" system even when collapsed
  const visibleSystems = useMemo(() => {
    const set = new Set<SpaceMepSystemKey>(visibility.recommended);
    for (const k of visibility.others) {
      if (showOtherSystems || mep[k]?.enabled) {
        set.add(k);
      }
    }
    return Array.from(set);
  }, [visibility, showOtherSystems, mep]);

  const hiddenOthersCount = visibility.others.filter(
    (k) => !visibleSystems.includes(k)
  ).length;

  const toggleButtonClass = (enabled: boolean, accent: 'emerald' | 'cyan' | 'amber' | 'sky') => {
    const activeMap = {
      emerald: 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200',
      cyan: 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200',
      amber: 'bg-amber-500/20 border-amber-400/60 text-amber-200',
      sky: 'bg-sky-500/20 border-sky-400/60 text-sky-200',
    };
    return `inline-flex items-center gap-2 min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-bold transition-all ${
      enabled
        ? activeMap[accent]
        : 'bg-[#0b0f19] border-slate-800 text-slate-400 hover:border-slate-600 hover:text-slate-200'
    }`;
  };

  const renderPlumbingCard = () => {
    const data = mep.plumbing || createDefaultSpacePlumbing();
    const res = calc.plumbing;
    return (
      <div
        key="plumbing"
        className={`rounded-2xl border p-3.5 space-y-3 transition-colors ${
          data.enabled
            ? 'bg-[#0d1320] border-emerald-500/40'
            : 'bg-[#0b0f19]/70 border-slate-800/80'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => updatePlumbing({ enabled: !data.enabled })}
            className={toggleButtonClass(data.enabled, 'emerald')}
          >
            <Droplets className="h-4 w-4 shrink-0" />
            <span>حساب السواد والبياض (الصحية)</span>
            <span className="text-[10px] opacity-80">{data.enabled ? 'مفعّل' : 'إيقاف'}</span>
          </button>
          {data.enabled && res && (
            <span className="font-num text-sm font-extrabold text-emerald-300">
              {fmtUsd(res.totalCost)}
            </span>
          )}
        </div>

        {data.enabled && res && (
          <div className="space-y-3 pt-2 border-t border-slate-800/80">
            {/* البياض (التجهيزات الأساسية + الإضافية) */}
            <div className="space-y-2">
              <div className="text-[11px] font-bold text-slate-300">
                البياض (التجهيزات الصحية)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <NumericInput
                  label={`${config.plumbingFixtures.squat.label} / مرحاض عربي ($${config.plumbingFixtures.squat.price})`}
                  value={data.squatCount}
                  onChange={(v) => updatePlumbing({ squatCount: Math.max(0, Math.floor(v)) })}
                  min={0}
                  unit="عدد"
                  accent="emerald"
                />
                <NumericInput
                  label={`${config.plumbingFixtures.sink.label} ($${config.plumbingFixtures.sink.price})`}
                  value={data.sinkCount}
                  onChange={(v) => updatePlumbing({ sinkCount: Math.max(0, Math.floor(v)) })}
                  min={0}
                  unit="عدد"
                  accent="emerald"
                />
                <NumericInput
                  label={`${config.plumbingFixtures.shower.label} ($${config.plumbingFixtures.shower.price})`}
                  value={data.showerCount}
                  onChange={(v) => updatePlumbing({ showerCount: Math.max(0, Math.floor(v)) })}
                  min={0}
                  unit="عدد"
                  accent="emerald"
                />
              </div>

              {extraFixtures.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <div className="text-[11px] font-semibold text-cyan-300">
                    تجهيزات إضافية (من شاشة الأسعار)
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {extraFixtures.map((fx) => (
                      <NumericInput
                        key={fx.id}
                        label={`${fx.label} ($${fx.price})`}
                        value={data.extraCounts?.[fx.id] || 0}
                        onChange={(v) =>
                          updatePlumbing({
                            extraCounts: {
                              ...(data.extraCounts || {}),
                              [fx.id]: Math.max(0, Math.floor(v)),
                            },
                          })
                        }
                        min={0}
                        unit="عدد"
                        accent="cyan"
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* السواد (التأسيس والأنابيب) */}
            <div className="space-y-2 rounded-xl bg-[#0b0f19] border border-slate-800 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[11px] font-bold text-slate-300">
                  السواد (أنابيب الصرف والتغذية)
                </div>
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(data.manualPipeLengths)}
                    onChange={(e) => {
                      const manual = e.target.checked;
                      updatePlumbing({
                        manualPipeLengths: manual,
                        ...(manual
                          ? {
                              manualPvc4Meters: data.manualPvc4Meters ?? res.autoPvc4Meters,
                              manualPvc3Meters: data.manualPvc3Meters ?? res.autoPvc3Meters,
                              manualPvc2Meters: data.manualPvc2Meters ?? res.autoPvc2Meters,
                              manualPprMeters: data.manualPprMeters ?? res.autoPprMeters,
                            }
                          : {}),
                      });
                    }}
                    className="h-4 w-4 accent-amber-400"
                  />
                  <span>تعديل الأطوال يدوياً</span>
                </label>
              </div>

              {data.manualPipeLengths ? (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <NumericInput
                    label={`PVC 4" ($${config.plumbingPipePrices.pvc4}/م)`}
                    value={res.pvc4Meters}
                    onChange={(v) => updatePlumbing({ manualPvc4Meters: Math.max(0, v) })}
                    min={0}
                    unit="م"
                    accent="cyan"
                  />
                  <NumericInput
                    label={`PVC 3" ($${config.plumbingPipePrices.pvc3}/م)`}
                    value={res.pvc3Meters}
                    onChange={(v) => updatePlumbing({ manualPvc3Meters: Math.max(0, v) })}
                    min={0}
                    unit="م"
                    accent="cyan"
                  />
                  <NumericInput
                    label={`PVC 2" ($${config.plumbingPipePrices.pvc2}/م)`}
                    value={res.pvc2Meters}
                    onChange={(v) => updatePlumbing({ manualPvc2Meters: Math.max(0, v) })}
                    min={0}
                    unit="م"
                    accent="cyan"
                  />
                  <NumericInput
                    label={`PPR ($${config.plumbingPipePrices.ppr}/م)`}
                    value={res.pprMeters}
                    onChange={(v) => updatePlumbing({ manualPprMeters: Math.max(0, v) })}
                    min={0}
                    unit="م"
                    accent="cyan"
                  />
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                  <div className="rounded-lg bg-[#111827] border border-slate-800/80 px-2.5 py-1.5">
                    <div className="text-slate-400">PVC 4&quot;</div>
                    <div className="font-num font-bold text-slate-100">{formatNum(res.pvc4Meters)} م</div>
                  </div>
                  <div className="rounded-lg bg-[#111827] border border-slate-800/80 px-2.5 py-1.5">
                    <div className="text-slate-400">PVC 3&quot;</div>
                    <div className="font-num font-bold text-slate-100">{formatNum(res.pvc3Meters)} م</div>
                  </div>
                  <div className="rounded-lg bg-[#111827] border border-slate-800/80 px-2.5 py-1.5">
                    <div className="text-slate-400">PVC 2&quot;</div>
                    <div className="font-num font-bold text-slate-100">{formatNum(res.pvc2Meters)} م</div>
                  </div>
                  <div className="rounded-lg bg-[#111827] border border-slate-800/80 px-2.5 py-1.5">
                    <div className="text-slate-400">PPR (بارد + ساخن)</div>
                    <div className="font-num font-bold text-slate-100">{formatNum(res.pprMeters)} م</div>
                  </div>
                </div>
              )}
            </div>

            {/* ملخص الصحية الفوري */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-xs">
              <span className="text-slate-300">
                البياض: <strong className="font-num text-emerald-300">{fmtUsd(res.fixturesCost)}</strong>
              </span>
              <span className="text-slate-600">+</span>
              <span className="text-slate-300">
                PVC: <strong className="font-num text-cyan-300">{fmtUsd(res.pvcCost)}</strong>
              </span>
              <span className="text-slate-600">+</span>
              <span className="text-slate-300">
                PPR: <strong className="font-num text-amber-300">{fmtUsd(res.pprCost)}</strong>
              </span>
              <span className="text-slate-600">=</span>
              <span className="font-bold text-emerald-200">
                إجمالي الصحية: <strong className="font-num">{fmtUsd(res.totalCost)}</strong>
              </span>
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderHvacCard = () => {
    const data = mep.hvac || createDefaultSpaceHvac();
    const acRes = calc.hvacAc;
    const vrfRes = calc.hvacVrf;
    const total = data.mode === 'vrf' ? vrfRes?.cost || 0 : acRes?.totalCost || 0;
    return (
      <div
        key="hvac"
        className={`rounded-2xl border p-3.5 space-y-3 transition-colors ${
          data.enabled
            ? 'bg-[#0d1320] border-cyan-500/40'
            : 'bg-[#0b0f19]/70 border-slate-800/80'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => updateHvac({ enabled: !data.enabled })}
            className={toggleButtonClass(data.enabled, 'cyan')}
          >
            <Snowflake className="h-4 w-4 shrink-0" />
            <span>حساب التكييف / VRF</span>
            <span className="text-[10px] opacity-80">{data.enabled ? 'مفعّل' : 'إيقاف'}</span>
          </button>
          <div className="flex items-center gap-3">
            <span className="text-[11px] text-slate-400">
              المساحة التلقائية: <strong className="font-num text-cyan-300">{formatNum(singleFloorArea)} م²</strong>
            </span>
            {data.enabled && (
              <span className="font-num text-sm font-extrabold text-cyan-300">
                {fmtUsd(total)}
              </span>
            )}
          </div>
        </div>

        {data.enabled && (
          <div className="space-y-3 pt-2 border-t border-slate-800/80">
            {/* Exclusive Switch: AC vs VRF */}
            <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-[#0b0f19] border border-slate-800 p-1">
              <button
                type="button"
                onClick={() => updateHvac({ mode: 'ac' })}
                className={`min-h-[38px] rounded-lg text-xs font-bold transition-colors ${
                  data.mode === 'ac'
                    ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                مكيفات (منفصلة / مركزية)
              </button>
              <button
                type="button"
                onClick={() => updateHvac({ mode: 'vrf' })}
                className={`min-h-[38px] rounded-lg text-xs font-bold transition-colors ${
                  data.mode === 'vrf'
                    ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                نظام VRF (بديل حصري)
              </button>
            </div>

            {data.mode === 'vrf' && vrfRes ? (
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="text-slate-200">
                  VRF: <strong className="font-num">{formatNum(singleFloorArea)} م²</strong> ×{' '}
                  <strong className="font-num">${config.vrfPricePerSqm}/م²</strong>
                  <div className="text-[10px] text-emerald-300 mt-0.5">
                    يمنع احتساب المكيفات المنفصلة لنفس الفراغ تلقائياً
                  </div>
                </div>
                <div className="font-num text-base font-extrabold text-emerald-300">
                  {fmtUsd(vrfRes.cost)}
                </div>
              </div>
            ) : (
              acRes && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    <div className="space-y-1">
                      <label className="block text-[11px] font-semibold text-slate-300">
                        نوع المكان
                      </label>
                      <select
                        value={data.placeType}
                        onChange={(e) =>
                          updateHvac({ placeType: e.target.value as MechanicsPlaceType })
                        }
                        className="w-full min-h-[42px] rounded-xl bg-[#0b0f19] border border-slate-700/80 px-2.5 text-xs text-slate-100 outline-none focus:border-cyan-400"
                      >
                        {PLACE_TYPES_LIST.map((pt) => (
                          <option key={pt} value={pt}>
                            {pt} (1 Ton / {config.areaPerTon[pt]} م²)
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="block text-[11px] font-semibold text-slate-300">
                        تعديل الاستطاعة Ton (اختياري)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.25"
                        value={data.manualTon ?? ''}
                        onChange={(e) => {
                          const raw = e.target.value.trim();
                          updateHvac({ manualTon: raw === '' ? null : Math.max(0, Number(raw) || 0) });
                        }}
                        placeholder={`تلقائي (${formatNum(acRes.requiredTon)})`}
                        className="w-full min-h-[42px] rounded-xl bg-[#0b0f19] border border-slate-700/80 px-3 text-xs font-num text-slate-100 placeholder:text-slate-500 outline-none focus:border-cyan-400"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="block text-[11px] font-semibold text-slate-300">
                        تغيير نوع المكيف (اختياري)
                      </label>
                      <select
                        value={data.manualType}
                        onChange={(e) =>
                          updateHvac({ manualType: e.target.value as AcUnitType | '' })
                        }
                        className="w-full min-h-[42px] rounded-xl bg-[#0b0f19] border border-slate-700/80 px-2.5 text-xs text-slate-100 outline-none focus:border-cyan-400"
                      >
                        <option value="">تلقائي ({acRes.adoptedType})</option>
                        {AC_TYPES_LIST.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="block text-[11px] font-semibold text-slate-300">
                        استطاعة القطعة (اختياري)
                      </label>
                      <select
                        value={data.manualUnitTon ?? ''}
                        onChange={(e) => {
                          const v = e.target.value;
                          updateHvac({ manualUnitTon: v === '' ? null : Number(v) });
                        }}
                        className="w-full min-h-[42px] rounded-xl bg-[#0b0f19] border border-slate-700/80 px-2.5 text-xs font-num text-slate-100 outline-none focus:border-cyan-400"
                      >
                        <option value="">
                          تلقائي (أقل سعر: {acRes.unitTon ?? '-'} Ton)
                        </option>
                        {AC_CAPACITY_LADDER.map((cap) => (
                          <option key={cap} value={cap}>
                            {cap} Ton
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* AC Results Summary */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px]">
                    <div className="rounded-lg bg-[#0b0f19] border border-slate-800 px-2.5 py-1.5">
                      <div className="text-slate-400">الاستطاعة المطلوبة</div>
                      <div className="font-num font-bold text-slate-100">
                        {formatNum(acRes.requiredTon)} Ton
                      </div>
                    </div>
                    <div className="rounded-lg bg-[#0b0f19] border border-slate-800 px-2.5 py-1.5">
                      <div className="text-slate-400">BTU</div>
                      <div className="font-num font-bold text-cyan-300">
                        {formatNum(acRes.btu)}
                      </div>
                    </div>
                    <div className="rounded-lg bg-[#0b0f19] border border-slate-800 px-2.5 py-1.5">
                      <div className="text-slate-400">القطع المعتمدة</div>
                      <div className="font-num font-bold text-emerald-300">
                        {acRes.unitCount} × {acRes.unitTon ?? '-'} Ton ({acRes.adoptedType})
                      </div>
                    </div>
                    <div className="rounded-lg bg-[#0b0f19] border border-slate-800 px-2.5 py-1.5">
                      <div className="text-slate-400">الدكت</div>
                      <div className="font-num font-bold text-amber-300">
                        {acRes.ductWeightKg > 0
                          ? `${formatNum(acRes.ductWeightKg)} كغ (${fmtUsd(acRes.ductCost)})`
                          : 'لا يلزم'}
                      </div>
                    </div>
                    <div className="rounded-lg bg-cyan-500/10 border border-cyan-500/30 px-2.5 py-1.5">
                      <div className="text-cyan-200">إجمالي التكييف</div>
                      <div className="font-num font-extrabold text-cyan-300">
                        {acRes.isIncomplete ? acRes.incompleteReason : fmtUsd(acRes.totalCost)}
                      </div>
                    </div>
                  </div>
                </div>
              )
            )}
          </div>
        )}
      </div>
    );
  };

  const renderExhaustCard = () => {
    const data = mep.exhaust || createDefaultSpaceExhaust();
    const res = calc.exhaust;
    return (
      <div
        key="exhaust"
        className={`rounded-2xl border p-3.5 space-y-3 transition-colors ${
          data.enabled
            ? 'bg-[#0d1320] border-amber-500/40'
            : 'bg-[#0b0f19]/70 border-slate-800/80'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => updateExhaust({ enabled: !data.enabled })}
            className={toggleButtonClass(data.enabled, 'amber')}
          >
            <Fan className="h-4 w-4 shrink-0" />
            <span>مراوح سحب الخلاءات</span>
            <span className="text-[10px] opacity-80">{data.enabled ? 'مفعّل' : 'إيقاف'}</span>
          </button>
          {data.enabled && res && (
            <span className="font-num text-sm font-extrabold text-amber-300">
              {fmtUsd(res.totalCost)}
            </span>
          )}
        </div>

        {data.enabled && res && (
          <div className="space-y-2.5 pt-2 border-t border-slate-800/80">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <NumericInput
                label={`عدد الخلاءات (${config.exhaustFlowPerBathroom} م³/سا لكل خلاء)`}
                value={data.bathroomsCount}
                onChange={(v) => updateExhaust({ bathroomsCount: Math.max(0, Math.floor(v)) })}
                min={0}
                unit="عدد"
                accent="cyan"
              />
              <div className="space-y-1">
                <label className="block text-[11px] font-semibold text-slate-300">
                  المروحة (الشفاط الجداري يدوي فقط)
                </label>
                <select
                  value={data.manualFanId}
                  onChange={(e) => updateExhaust({ manualFanId: e.target.value })}
                  className="w-full min-h-[42px] rounded-xl bg-[#0b0f19] border border-slate-700/80 px-2.5 text-xs text-slate-100 outline-none focus:border-amber-400"
                >
                  <option value="">
                    تلقائي (بدءاً من Inline{res.selectedFan ? `: ${res.selectedFan.name}` : ''})
                  </option>
                  {sortedFans.map((fan) => (
                    <option key={fan.id} value={fan.id}>
                      {fan.name} — {fan.airflow} م³/سا (${fan.price})
                      {fan.isWallExhaust ? ' [يدوي]' : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
              <div className="rounded-lg bg-[#0b0f19] border border-slate-800 px-2.5 py-1.5">
                <div className="text-slate-400">السحب المطلوب</div>
                <div className="font-num font-bold text-slate-100">{formatNum(res.requiredFlow)} م³/سا</div>
              </div>
              <div className="rounded-lg bg-[#0b0f19] border border-slate-800 px-2.5 py-1.5">
                <div className="text-slate-400">عدد المراوح</div>
                <div className="font-num font-bold text-amber-300">
                  {res.fanCount} ({fmtUsd(res.fansCost)})
                </div>
              </div>
              <div className="rounded-lg bg-[#0b0f19] border border-slate-800 px-2.5 py-1.5">
                <div className="text-slate-400">فتحات السحب EAV</div>
                <div className="font-num font-bold text-cyan-300">
                  {res.eavCount} ({fmtUsd(res.eavCost)})
                </div>
              </div>
              <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 px-2.5 py-1.5">
                <div className="text-amber-200">إجمالي السحب</div>
                <div className="font-num font-extrabold text-amber-300">{fmtUsd(res.totalCost)}</div>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderVentilationCard = () => {
    const data = mep.ventilation || createDefaultSpaceVentilation();
    const res = calc.ventilation;
    const isWallFan = Boolean(res?.selectedFan?.isWallExhaust);
    return (
      <div
        key="ventilation"
        className={`rounded-2xl border p-3.5 space-y-3 transition-colors ${
          data.enabled
            ? 'bg-[#0d1320] border-sky-500/40'
            : 'bg-[#0b0f19]/70 border-slate-800/80'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => updateVentilation({ enabled: !data.enabled })}
            className={toggleButtonClass(data.enabled, 'sky')}
          >
            <Wind className="h-4 w-4 shrink-0" />
            <span>التهوية (للمساجد والصالات الكبيرة)</span>
            <span className="text-[10px] opacity-80">{data.enabled ? 'مفعّل' : 'إيقاف'}</span>
          </button>
          <div className="flex items-center gap-3">
            <span className="text-[11px] text-slate-400">
              الحجم:{' '}
              <strong className="font-num text-sky-300">
                {formatNum(singleFloorArea * singleHeight)} م³
              </strong>
            </span>
            {data.enabled && res && (
              <span className="font-num text-sm font-extrabold text-sky-300">
                {fmtUsd(res.totalCost)}
              </span>
            )}
          </div>
        </div>

        {data.enabled && res && (
          <div className="space-y-3 pt-2 border-t border-slate-800/80">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <NumericInput
                label="مرات تبديل الهواء (ACH)"
                value={data.ach}
                onChange={(v) => updateVentilation({ ach: Math.max(0, v) })}
                min={0}
                unit="مرة/سا"
                accent="cyan"
              />
              <div className="space-y-1">
                <label className="block text-[11px] font-semibold text-slate-300">
                  المروحة المعتمدة
                </label>
                <select
                  value={data.manualFanId}
                  onChange={(e) => updateVentilation({ manualFanId: e.target.value })}
                  className="w-full min-h-[42px] rounded-xl bg-[#0b0f19] border border-slate-700/80 px-2.5 text-xs text-slate-100 outline-none focus:border-sky-400"
                >
                  <option value="">
                    تلقائي{res.selectedFan ? ` (${res.selectedFan.name})` : ''}
                  </option>
                  {sortedFans.map((fan) => (
                    <option key={fan.id} value={fan.id}>
                      {fan.name} — {fan.airflow} م³/سا (${fan.price})
                      {fan.isWallExhaust ? ' [يدوي]' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="block text-[11px] font-semibold text-slate-300">
                  دكت الصاج ({config.ventDuctWeightPerSqm} كغ/م² × ${config.ventDuctPricePerKg})
                </label>
                <select
                  value={isWallFan ? 'لا' : data.withDuct}
                  disabled={isWallFan}
                  onChange={(e) =>
                    updateVentilation({ withDuct: e.target.value as 'نعم' | 'لا' })
                  }
                  className="w-full min-h-[42px] rounded-xl bg-[#0b0f19] border border-slate-700/80 px-2.5 text-xs text-slate-100 outline-none focus:border-sky-400 disabled:opacity-60"
                >
                  <option value="نعم">نعم (مع دكت صاج)</option>
                  <option value="لا">لا (بدون دكت)</option>
                </select>
              </div>
            </div>

            {/* الدفيوزرات (فتحات التهوية) */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <NumericInput
                label={`دفيوزر 15×15 ($${config.diffuserPrices.d15})`}
                value={data.diffuser15}
                onChange={(v) => updateVentilation({ diffuser15: Math.max(0, Math.floor(v)) })}
                min={0}
                unit="عدد"
                accent="cyan"
              />
              <NumericInput
                label={`دفيوزر 30×30 ($${config.diffuserPrices.d30})`}
                value={data.diffuser30}
                onChange={(v) => updateVentilation({ diffuser30: Math.max(0, Math.floor(v)) })}
                min={0}
                unit="عدد"
                accent="cyan"
              />
              <NumericInput
                label={`دفيوزر 45×45 ($${config.diffuserPrices.d45})`}
                value={data.diffuser45}
                onChange={(v) => updateVentilation({ diffuser45: Math.max(0, Math.floor(v)) })}
                min={0}
                unit="عدد"
                accent="cyan"
              />
              <NumericInput
                label={`دفيوزر 60×60 ($${config.diffuserPrices.d60})`}
                value={data.diffuser60}
                onChange={(v) => updateVentilation({ diffuser60: Math.max(0, Math.floor(v)) })}
                min={0}
                unit="عدد"
                accent="cyan"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
              <div className="rounded-lg bg-[#0b0f19] border border-slate-800 px-2.5 py-1.5">
                <div className="text-slate-400">الغزارة المطلوبة</div>
                <div className="font-num font-bold text-slate-100">{formatNum(res.requiredFlow)} م³/سا</div>
              </div>
              <div className="rounded-lg bg-[#0b0f19] border border-slate-800 px-2.5 py-1.5">
                <div className="text-slate-400">المراوح</div>
                <div className="font-num font-bold text-sky-300">
                  {res.fanCount} ({fmtUsd(res.fansCost)})
                </div>
              </div>
              <div className="rounded-lg bg-[#0b0f19] border border-slate-800 px-2.5 py-1.5">
                <div className="text-slate-400">دكت الصاج</div>
                <div className="font-num font-bold text-amber-300">
                  {res.ductWeightKg > 0 ? `${formatNum(res.ductWeightKg)} كغ (${fmtUsd(res.ductCost)})` : '0'}
                </div>
              </div>
              <div className="rounded-lg bg-sky-500/10 border border-sky-500/30 px-2.5 py-1.5">
                <div className="text-sky-200">إجمالي التهوية</div>
                <div className="font-num font-extrabold text-sky-300">{fmtUsd(res.totalCost)}</div>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderByKey = (key: SpaceMepSystemKey) => {
    if (key === 'plumbing') return renderPlumbingCard();
    if (key === 'hvac') return renderHvacCard();
    if (key === 'exhaust') return renderExhaustCard();
    return renderVentilationCard();
  };

  return (
    <div className="space-y-3">
      {/* Compact header bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#0b0f19] border border-slate-800 px-3 py-2.5">
        <div className="flex items-center gap-2">
          <Wrench className="h-4 w-4 text-cyan-400" />
          <div>
            <div className="text-xs font-bold text-slate-100">
              الميكانيك والصحية (تكييف / تهوية / صحية)
            </div>
            <div className="text-[10px] text-slate-400">
              محفوظ محلياً داخل الفراغ ومربوط تلقائياً بجدول الأسعار والمساحات
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {onExportMechanicsExcel && (
            <button
              type="button"
              onClick={onExportMechanicsExcel}
              className="inline-flex items-center gap-1.5 min-h-[34px] rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 text-[11px] font-bold text-emerald-300 hover:bg-emerald-500/20 transition-colors"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>تصدير Excel الميكانيك</span>
            </button>
          )}
          <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-1 text-xs font-num font-extrabold text-emerald-300">
            {fmtUsd(calc.totalCost)}
          </div>
        </div>
      </div>

      {/* System cards (smart per-space-type visibility) */}
      <div className="space-y-2.5">{visibleSystems.map((k) => renderByKey(k))}</div>

      {/* Expand/hide remaining systems so all 4 MEP calculators remain 1 tap away on mobile */}
      {(hiddenOthersCount > 0 || showOtherSystems) && (
        <button
          type="button"
          onClick={() => setShowOtherSystems((v) => !v)}
          className="inline-flex w-full items-center justify-center gap-2 min-h-[42px] px-3 py-2 rounded-xl border border-dashed border-cyan-500/45 bg-cyan-500/10 hover:bg-cyan-500/15 text-xs font-bold text-cyan-200 transition-colors"
        >
          {showOtherSystems ? (
            <>
              <ChevronUp className="h-4 w-4 shrink-0" />
              <span>إخفاء الأنظمة الإضافية غير المفعّلة</span>
            </>
          ) : (
            <>
              <ChevronDown className="h-4 w-4 shrink-0" />
              <span>
                إظهار باقي الأنظمة (
                {visibility.others
                  .filter((k) => !visibleSystems.includes(k))
                  .map((k) =>
                    k === 'plumbing'
                      ? 'الصحية'
                      : k === 'hvac'
                      ? 'التكييف / VRF'
                      : k === 'exhaust'
                      ? 'مراوح السحب'
                      : 'التهوية'
                  )
                  .join('، ')}
                )
              </span>
            </>
          )}
        </button>
      )}

      {/* Space MEP Summary Footer */}
      {calc.enabledSystemsCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-500/10 border border-emerald-500/35 px-3.5 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-200">
            {isSystemEnabled('plumbing') && calc.plumbing && (
              <span>
                الصحية: <strong className="font-num text-emerald-300">{fmtUsd(calc.plumbing.totalCost)}</strong>
              </span>
            )}
            {isSystemEnabled('hvac') && (calc.hvacAc || calc.hvacVrf) && (
              <span>
                {calc.hvacVrf ? 'VRF' : 'التكييف'}:{' '}
                <strong className="font-num text-cyan-300">
                  {fmtUsd(calc.hvacVrf ? calc.hvacVrf.cost : calc.hvacAc?.totalCost || 0)}
                </strong>
              </span>
            )}
            {isSystemEnabled('exhaust') && calc.exhaust && (
              <span>
                السحب: <strong className="font-num text-amber-300">{fmtUsd(calc.exhaust.totalCost)}</strong>
              </span>
            )}
            {isSystemEnabled('ventilation') && calc.ventilation && (
              <span>
                التهوية: <strong className="font-num text-sky-300">{fmtUsd(calc.ventilation.totalCost)}</strong>
              </span>
            )}
          </div>
          <div className="font-bold text-emerald-200">
            إجمالي الفراغ{calc.multiplier > 1 ? ` (×${calc.multiplier})` : ''}:{' '}
            <strong className="font-num text-sm">{fmtUsd(calc.totalCost)}</strong>
          </div>
        </div>
      )}
    </div>
  );
};
