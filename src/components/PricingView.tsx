import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookmarkCheck,
  Calculator,
  CheckCircle2,
  FileSpreadsheet,
  History,
  Pin,
  RefreshCw,
  Search,
  Trash2,
  Wrench,
} from 'lucide-react';
import { loadUiResumeState, updateUiResumeState } from '../services/sessionResumeService';
import {
  MasterPriceRegistry,
  PriceChangeLogEntry,
  Project,
} from '../types/boq';
import {
  calculateBlockCostSummary,
  calculateBOQCost,
  calculateProjectBOQ,
  collectProjectCustomColumns,
  formatNum,
  safeNum,
  STANDARD_BOQ_COLUMNS,
} from '../utils/calculations';
import { MechanicsConfig } from '../types/mechanics';
import { createDefaultMechanicsConfig } from '../utils/mechanicsDefaults';
import { MechanicsPricingTab } from './mechanics/MechanicsPricingTab';
import { NumericInput } from './NumericInput';

interface PricingViewProps {
  project: Project;
  effectiveUnitPrices: Record<string, number>;
  priceRegistry: MasterPriceRegistry;
  priceHistory: PriceChangeLogEntry[];
  onSetProjectUnitPriceLive: (key: string, price: number) => void;
  onSetMasterUnitPriceLive: (key: string, price: number) => void;
  onLogPriceChange: (entry: {
    itemKey: string;
    itemLabel: string;
    unit: string;
    oldPrice: number;
    newPrice: number;
    currency: string;
    scope: 'master' | 'project';
    note?: string;
  }) => void;
  onUpdateCurrency: (currency: string) => void;
  onUpdateMasterCurrency: (currency: string) => void;
  onTogglePinMasterPrices: (pinned: boolean) => void;
  onPinMasterPricesToAllProjects: (note?: string) => void;
  onApplyMasterPricesToCurrentProject: () => void;
  onClearPriceHistory: () => void;
  onExportExcel: () => void;
  mechanicsConfig?: MechanicsConfig;
  onChangeMechanicsConfig?: (next: MechanicsConfig) => void;
  onExportMechanicsExcel?: () => void;
}

const CURRENCIES = ['USD', 'SAR', 'AED', 'JOD', 'SYP', 'EGP', 'EUR'];

type PricingTab = 'project' | 'registry' | 'mechanics' | 'history';

interface TrackedPriceInputProps {
  value: number;
  currency: string;
  onChangeLive: (val: number) => void;
  onCommitDelta: (oldVal: number, newVal: number) => void;
  accent?: 'emerald' | 'cyan';
}

const TrackedPriceInput: React.FC<TrackedPriceInputProps> = ({
  value,
  currency,
  onChangeLive,
  onCommitDelta,
  accent = 'emerald',
}) => {
  const baselineRef = useRef<number | null>(null);

  return (
    <div
      onFocusCapture={() => {
        if (baselineRef.current === null) {
          baselineRef.current = value;
        }
      }}
    >
      <NumericInput
        value={value}
        onChange={onChangeLive}
        onCommit={(finalVal) => {
          const oldVal = baselineRef.current !== null ? baselineRef.current : value;
          baselineRef.current = null;
          if (Math.abs(oldVal - finalVal) > 0.0001) {
            onCommitDelta(oldVal, finalVal);
          }
        }}
        unit={currency}
        placeholder="0"
        accent={accent}
      />
    </div>
  );
};

export const PricingView: React.FC<PricingViewProps> = ({
  project,
  effectiveUnitPrices,
  priceRegistry,
  priceHistory,
  onSetProjectUnitPriceLive,
  onSetMasterUnitPriceLive,
  onLogPriceChange,
  onUpdateCurrency,
  onUpdateMasterCurrency,
  onTogglePinMasterPrices,
  onPinMasterPricesToAllProjects,
  onApplyMasterPricesToCurrentProject,
  onClearPriceHistory,
  onExportExcel,
  mechanicsConfig,
  onChangeMechanicsConfig,
  onExportMechanicsExcel,
}) => {
  const [initialPricingResume] = useState(() => loadUiResumeState().pricing || {});
  const [subTab, setSubTab] = useState<PricingTab>(() => {
    const saved = initialPricingResume.subTab;
    return saved === 'registry' || saved === 'mechanics' || saved === 'history'
      ? saved
      : 'project';
  });
  const [onlyActive, setOnlyActive] = useState(() => initialPricingResume.onlyActive ?? true);
  const [search, setSearch] = useState(() => initialPricingResume.search || '');
  const [historySearch, setHistorySearch] = useState(() => initialPricingResume.historySearch || '');
  const [editNote, setEditNote] = useState('');

  React.useEffect(() => {
    updateUiResumeState({
      pricing: {
        subTab,
        onlyActive,
        search,
        historySearch,
      },
    });
  }, [subTab, onlyActive, search, historySearch]);

  const customCols = useMemo(() => collectProjectCustomColumns(project), [project]);
  const projectBOQ = useMemo(() => calculateProjectBOQ(project), [project]);

  const blockCostSummaries = useMemo(
    () =>
      project.blocks.map((block) => ({
        block,
        ...calculateBlockCostSummary(block, effectiveUnitPrices, customCols),
      })),
    [project.blocks, effectiveUnitPrices, customCols]
  );

  const grandTotalCost = useMemo(
    () => calculateBOQCost(projectBOQ, effectiveUnitPrices, customCols),
    [projectBOQ, effectiveUnitPrices, customCols]
  );

  const totalProjectArea = useMemo(
    () => blockCostSummaries.reduce((acc, b) => acc + b.totalFloorArea, 0),
    [blockCostSummaries]
  );
  const avgCostPerSqm = totalProjectArea > 0 ? grandTotalCost / totalProjectArea : 0;

  const projectItems = useMemo(() => {
    const std = STANDARD_BOQ_COLUMNS.map((c) => ({
      key: c.key as string,
      label: c.label,
      unit: c.unit,
      category: c.category,
      qty: projectBOQ[c.key],
    }));
    const cst = customCols.map((c) => ({
      key: c.key,
      label: c.name,
      unit: c.unit as string,
      category: 'بنود الاحتياط السريعة',
      qty: projectBOQ.custom[c.key] || 0,
    }));
    return [...std, ...cst].filter((it) => {
      if (onlyActive && it.qty <= 0) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return it.label.toLowerCase().includes(q) || it.category.toLowerCase().includes(q);
      }
      return true;
    });
  }, [projectBOQ, customCols, onlyActive, search]);

  const masterItems = useMemo(() => {
    const std = STANDARD_BOQ_COLUMNS.map((c) => ({
      key: c.key as string,
      label: c.label,
      unit: c.unit,
      category: c.category,
    }));
    const cst = customCols.map((c) => ({
      key: c.key,
      label: c.name,
      unit: c.unit as string,
      category: 'بنود الاحتياط السريعة',
    }));
    return [...std, ...cst].filter((it) => {
      if (!search.trim()) return true;
      const q = search.trim().toLowerCase();
      return it.label.toLowerCase().includes(q) || it.category.toLowerCase().includes(q);
    });
  }, [customCols, search]);

  const filteredHistory = useMemo(() => {
    if (!historySearch.trim()) return priceHistory;
    const q = historySearch.trim().toLowerCase();
    return priceHistory.filter(
      (h) =>
        h.itemLabel.toLowerCase().includes(q) ||
        (h.projectName || '').toLowerCase().includes(q) ||
        (h.note || '').toLowerCase().includes(q)
    );
  }, [priceHistory, historySearch]);

  const projectCurrency = project.currency || priceRegistry.currency || 'USD';
  const masterCurrency = priceRegistry.currency || 'USD';

  return (
    <div className="space-y-5">
      {/* Sub-navigation Switcher: Project Pricing | Master Price Registry | Mechanics Pricing | Price Change Log */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 rounded-2xl bg-[#111827] border border-slate-800/90 p-2">
        <button
          type="button"
          onClick={() => setSubTab('project')}
          className={`flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl text-xs sm:text-sm font-bold transition-colors ${
            subTab === 'project'
              ? 'bg-emerald-500/20 border border-emerald-400/50 text-emerald-300'
              : 'text-slate-400 hover:text-slate-200 border border-transparent'
          }`}
        >
          <Calculator className="h-4 w-4" />
          <span>تسعير المشروع الحالي</span>
        </button>

        <button
          type="button"
          onClick={() => setSubTab('registry')}
          className={`flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl text-xs sm:text-sm font-bold transition-colors ${
            subTab === 'registry'
              ? 'bg-cyan-500/20 border border-cyan-400/50 text-cyan-300'
              : 'text-slate-400 hover:text-slate-200 border border-transparent'
          }`}
        >
          <BookmarkCheck className="h-4 w-4" />
          <span>سجل الأسعار المثبّت (لكل المشاريع)</span>
        </button>

        <button
          type="button"
          onClick={() => setSubTab('mechanics')}
          className={`flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl text-xs sm:text-sm font-bold transition-colors ${
            subTab === 'mechanics'
              ? 'bg-sky-500/20 border border-sky-400/50 text-sky-300'
              : 'text-slate-400 hover:text-slate-200 border border-transparent'
          }`}
        >
          <Wrench className="h-4 w-4" />
          <span>أسعار الميكانيك والصحية</span>
        </button>

        <button
          type="button"
          onClick={() => setSubTab('history')}
          className={`flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl text-xs sm:text-sm font-bold transition-colors ${
            subTab === 'history'
              ? 'bg-amber-500/20 border border-amber-400/50 text-amber-300'
              : 'text-slate-400 hover:text-slate-200 border border-transparent'
          }`}
        >
          <History className="h-4 w-4" />
          <span>سجل تعديل الأسعار ({priceHistory.length})</span>
        </button>
      </div>

      {/* =================================================================== */}
      {/* TAB 1: CURRENT PROJECT PRICING                                       */}
      {/* =================================================================== */}
      {subTab === 'project' && (
        <div className="space-y-5">
          {/* Header + Total Cost Summary */}
          <div className="rounded-2xl bg-[#111827] border border-emerald-500/35 p-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-400">
                  <Calculator className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-100">
                    تسعير بنود المشروع الحالي
                  </h2>
                  <p className="text-xs text-slate-400">
                    أي تعديل على السعر يحدّث التكلفة الكلية وتكلفة المتر المربع الواحد ويوثّق في سجل التعديلات
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <div className="flex items-center gap-2">
                  <label className="text-xs text-slate-400">العملة:</label>
                  <select
                    value={projectCurrency}
                    onChange={(e) => onUpdateCurrency(e.target.value)}
                    className="min-h-[40px] rounded-xl bg-[#0b0f19] border border-slate-700/80 px-3 text-xs font-semibold text-slate-100 outline-none focus:border-emerald-400/70"
                  >
                    {CURRENCIES.map((cur) => (
                      <option key={cur} value={cur}>
                        {cur}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="text-left">
                  <div className="text-xs text-slate-400">التكلفة الإجمالية للمشروع</div>
                  <div className="font-num text-2xl font-bold text-emerald-400">
                    {formatNum(grandTotalCost)}{' '}
                    <span className="text-xs font-semibold text-slate-400">
                      {projectCurrency}
                    </span>
                  </div>
                  {totalProjectArea > 0 && (
                    <div className="text-[11px] font-num text-cyan-300">
                      متوسط تكلفة المتر المربع: {formatNum(avgCostPerSqm)} {projectCurrency}/م²
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Per-block estimated cost & cost per sqm */}
            {blockCostSummaries.length > 0 && (
              <div className="mt-4 pt-4 border-t border-slate-800/80 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {blockCostSummaries.map(({ block, totalCost, costPerSqm, totalFloorArea }) => (
                  <div
                    key={block.id}
                    className="rounded-xl bg-[#0b0f19] border border-slate-800 px-3.5 py-2.5 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-200 truncate">
                        {block.name}
                      </span>
                      <span className="font-num text-sm font-bold text-cyan-300 shrink-0">
                        {formatNum(totalCost)} {projectCurrency}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>المساحة: {formatNum(totalFloorArea)} م²</span>
                      <span className="font-num text-emerald-400">
                        {formatNum(costPerSqm)} {projectCurrency}/م²
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Search, Edit Note, Sync & Export Bar */}
          <div className="rounded-2xl bg-[#111827] border border-slate-800/90 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[200px] max-w-md">
                <Search className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="بحث في بنود التسعير..."
                  className="w-full min-h-[42px] rounded-xl bg-[#0b0f19] border border-slate-700/80 pr-10 pl-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-400/70 outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onApplyMasterPricesToCurrentProject}
                  className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 rounded-xl border border-cyan-500/40 bg-cyan-500/10 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/20 transition-colors whitespace-nowrap"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>سحب الأسعار المثبّتة للمشروع</span>
                </button>

                <button
                  type="button"
                  onClick={() => setOnlyActive((v) => !v)}
                  className={`min-h-[42px] px-3.5 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap ${
                    onlyActive
                      ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                      : 'bg-[#0b0f19] border-slate-800 text-slate-300'
                  }`}
                >
                  {onlyActive ? 'البنود ذات الكميات فقط' : 'جميع البنود (شامل الصفرية)'}
                </button>

                <button
                  type="button"
                  onClick={onExportExcel}
                  className="inline-flex items-center gap-2 min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white transition-colors whitespace-nowrap"
                >
                  <img src="./excel-logo.png" alt="تصدير Excel" className="h-5 w-5 shrink-0 object-contain" />
                  <span>تصدير ملف Excel</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800/70">
              <label className="text-xs text-slate-400 whitespace-nowrap">
                سبب / ملاحظة التعديل (تُرفق في سجل تعديل الأسعار):
              </label>
              <input
                type="text"
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                placeholder="مثال: تحديث أسعار السوق، عرض مقاول جديد..."
                className="flex-1 min-w-[200px] min-h-[38px] rounded-xl bg-[#0b0f19] border border-slate-800 px-3 text-xs text-slate-100 placeholder:text-slate-600 focus:border-emerald-400/70 outline-none"
              />
            </div>
          </div>

          {/* Project Pricing Table */}
          <div className="rounded-2xl bg-[#111827] border border-slate-800/90 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 bg-[#0b0f19]/80 text-xs font-semibold text-slate-400">
                    <th className="py-3.5 px-4 w-12 min-w-[44px]">م</th>
                    <th className="py-3.5 px-4 min-w-[200px]">البند</th>
                    <th className="py-3.5 px-4 w-20 min-w-[68px]">الوحدة</th>
                    <th className="py-3.5 px-4 w-32 min-w-[110px] text-left">الكمية الكلية</th>
                    <th className="py-3.5 px-4 w-52 min-w-[185px]">السعر الإفرادي</th>
                    <th className="py-3.5 px-4 w-44 min-w-[135px] text-left text-emerald-400">القيمة الإجمالية</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 text-sm">
                  {projectItems.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-slate-400">
                        لا توجد بنود بكميات حالياً — بدّل الفلتر لعرض جميع البنود أو أدخل قياسات في المسح الميداني.
                      </td>
                    </tr>
                  ) : (
                    projectItems.map((item, idx) => {
                      const unitPrice = safeNum(effectiveUnitPrices[item.key]);
                      const hasProjectOverride =
                        typeof project.unitPrices[item.key] === 'number' &&
                        project.unitPrices[item.key] !== safeNum(priceRegistry.unitPrices[item.key]);
                      const lineTotal = item.qty * unitPrice;
                      return (
                        <tr key={item.key} className="hover:bg-slate-800/30 transition-colors">
                          <td className="py-3 px-4 font-num text-xs text-slate-500">{idx + 1}</td>
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2">
                              <span className="font-medium text-slate-100">{item.label}</span>
                              {hasProjectOverride && (
                                <span className="text-[10px] font-semibold text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded px-1.5 py-0.5">
                                  معدّل للمشروع
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500">{item.category}</div>
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-400">{item.unit}</td>
                          <td className="py-3 px-4 text-left font-num font-semibold text-slate-200">
                            {formatNum(item.qty)}
                          </td>
                          <td className="py-2.5 px-4 min-w-[185px]">
                            <TrackedPriceInput
                              value={unitPrice}
                              currency={projectCurrency}
                              onChangeLive={(v) => onSetProjectUnitPriceLive(item.key, v)}
                              onCommitDelta={(oldVal, newVal) =>
                                onLogPriceChange({
                                  itemKey: item.key,
                                  itemLabel: item.label,
                                  unit: item.unit,
                                  oldPrice: oldVal,
                                  newPrice: newVal,
                                  currency: projectCurrency,
                                  scope: 'project',
                                  note: editNote.trim() || undefined,
                                })
                              }
                            />
                          </td>
                          <td className="py-3 px-4 min-w-[135px] text-left font-num font-bold text-emerald-400 whitespace-nowrap">
                            {lineTotal > 0 ? `${formatNum(lineTotal)} ${projectCurrency}` : '—'}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: MASTER GLOBAL PRICE REGISTRY (PINNED ACROSS ALL PROJECTS)     */}
      {/* =================================================================== */}
      {subTab === 'registry' && (
        <div className="space-y-5">
          <div className="rounded-2xl bg-[#111827] border border-cyan-500/35 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-cyan-500/15 border border-cyan-500/35 text-cyan-300">
                  <BookmarkCheck className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-100">
                    سجل الأسعار المرجعي المثبّت لجميع المشاريع
                  </h2>
                  <p className="text-xs text-slate-400">
                    أدخل الأسعار المعتمدة هنا وثبّتها لتُطبق تلقائياً على جميع المشاريع الحالية والجديدة
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2">
                  <label className="text-xs text-slate-400">العملة الافتراضية:</label>
                  <select
                    value={masterCurrency}
                    onChange={(e) => onUpdateMasterCurrency(e.target.value)}
                    className="min-h-[40px] rounded-xl bg-[#0b0f19] border border-slate-700/80 px-3 text-xs font-semibold text-slate-100 outline-none focus:border-cyan-400/70"
                  >
                    {CURRENCIES.map((cur) => (
                      <option key={cur} value={cur}>
                        {cur}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() => onPinMasterPricesToAllProjects(editNote.trim() || undefined)}
                  className="inline-flex items-center gap-2 min-h-[42px] px-4 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-xs font-bold text-white shadow-[0_0_20px_-6px_rgba(6,182,212,0.6)] transition-colors whitespace-nowrap"
                >
                  <Pin className="h-4 w-4" />
                  <span>تثبيت وتطبيق على كل المشاريع</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-800/80">
              <button
                type="button"
                onClick={() => onTogglePinMasterPrices(!priceRegistry.pinnedForAllProjects)}
                className={`inline-flex items-center gap-2 min-h-[40px] px-3.5 rounded-xl border text-xs font-semibold transition-colors ${
                  priceRegistry.pinnedForAllProjects
                    ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-300'
                    : 'bg-[#0b0f19] border-slate-800 text-slate-400'
                }`}
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>
                  {priceRegistry.pinnedForAllProjects
                    ? 'التطبيق التلقائي على المشاريع الجديدة: مفعّل'
                    : 'التطبيق التلقائي على المشاريع الجديدة: متوقف'}
                </span>
              </button>

              <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[220px] max-w-xl">
                <input
                  type="text"
                  value={editNote}
                  onChange={(e) => setEditNote(e.target.value)}
                  placeholder="ملاحظة / سبب تعديل السعر في السجل (اختياري)..."
                  className="flex-1 min-h-[40px] rounded-xl bg-[#0b0f19] border border-slate-800 px-3 text-xs text-slate-100 placeholder:text-slate-600 focus:border-cyan-400/70 outline-none"
                />
                <div className="relative min-w-[180px]">
                  <Search className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-500" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="بحث عن بند..."
                    className="w-full min-h-[40px] rounded-xl bg-[#0b0f19] border border-slate-800 pr-9 pl-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400/70 outline-none"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-2xl bg-[#111827] border border-slate-800/90 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 bg-[#0b0f19]/80 text-xs font-semibold text-slate-400">
                    <th className="py-3.5 px-4 w-12 min-w-[44px]">م</th>
                    <th className="py-3.5 px-4 min-w-[200px]">البند</th>
                    <th className="py-3.5 px-4 w-24 min-w-[68px]">الوحدة</th>
                    <th className="py-3.5 px-4 w-56 min-w-[190px] text-cyan-300">السعر المرجعي المثبّت</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70 text-sm">
                  {masterItems.map((item, idx) => {
                    const price = safeNum(priceRegistry.unitPrices[item.key]);
                    return (
                      <tr key={item.key} className="hover:bg-slate-800/30 transition-colors">
                        <td className="py-3 px-4 font-num text-xs text-slate-500">{idx + 1}</td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-100">{item.label}</div>
                          <div className="text-[11px] text-slate-500">{item.category}</div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-400">{item.unit}</td>
                        <td className="py-2.5 px-4 min-w-[190px]">
                          <TrackedPriceInput
                            value={price}
                            currency={masterCurrency}
                            accent="cyan"
                            onChangeLive={(v) => onSetMasterUnitPriceLive(item.key, v)}
                            onCommitDelta={(oldVal, newVal) =>
                              onLogPriceChange({
                                itemKey: item.key,
                                itemLabel: item.label,
                                unit: item.unit,
                                oldPrice: oldVal,
                                newPrice: newVal,
                                currency: masterCurrency,
                                scope: 'master',
                                note: editNote.trim() || undefined,
                              })
                            }
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3: PRICE CHANGE AUDIT HISTORY LOG                                */}
      {/* =================================================================== */}
      {subTab === 'history' && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-[#111827] border border-amber-500/30 p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-300">
                <History className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-100">
                  سجل تعديل الأسعار ({priceHistory.length})
                </h2>
                <p className="text-xs text-slate-400">
                  توثيق تلقائي لكل تعديل سعر في السجل العام أو في المشاريع مع السعر السابق والجديد والتاريخ
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[200px]">
                <Search className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="بحث في السجل..."
                  className="w-full min-h-[40px] rounded-xl bg-[#0b0f19] border border-slate-700/80 pr-9 pl-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-400/70 outline-none"
                />
              </div>

              {priceHistory.length > 0 && (
                <button
                  type="button"
                  onClick={onClearPriceHistory}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl border border-rose-500/35 bg-rose-500/10 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 transition-colors whitespace-nowrap"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>مسح السجل</span>
                </button>
              )}
            </div>
          </div>

          {filteredHistory.length === 0 ? (
            <div className="rounded-2xl bg-[#111827] border border-dashed border-slate-800 py-12 px-6 text-center text-sm text-slate-400">
              {priceHistory.length === 0
                ? 'لا توجد تعديلات أسعار مسجّلة حتى الآن — أي تعديل على الأسعار سيُحفظ هنا تلقائياً.'
                : 'لا توجد سجلات مطابقة لعبارة البحث.'}
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredHistory.map((entry) => {
                const diff = entry.newPrice - entry.oldPrice;
                const timeText = new Date(entry.changedAt).toLocaleString('ar-EG', {
                  year: 'numeric',
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                });

                return (
                  <div
                    key={entry.id}
                    className="rounded-xl bg-[#111827] border border-slate-800/90 p-4 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-[200px]">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-100">
                          {entry.itemLabel}
                        </span>
                        <span className="text-[11px] text-slate-500">({entry.unit})</span>
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${
                            entry.scope === 'master'
                              ? 'bg-cyan-500/10 border-cyan-500/35 text-cyan-300'
                              : 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300'
                          }`}
                        >
                          {entry.scope === 'master'
                            ? 'سجل الأسعار العام'
                            : `مشروع: ${entry.projectName || 'الحالي'}`}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-2">
                        <span className="font-num">{timeText}</span>
                        {entry.note && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-amber-300">{entry.note}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 font-num text-sm">
                      <span className="text-slate-400 line-through">
                        {formatNum(entry.oldPrice)} {entry.currency}
                      </span>
                      <ArrowLeft className="h-4 w-4 text-slate-500" />
                      <span className="font-bold text-emerald-400">
                        {formatNum(entry.newPrice)} {entry.currency}
                      </span>
                      <span
                        className={`text-xs font-semibold px-2 py-0.5 rounded-md ${
                          diff > 0
                            ? 'bg-amber-500/15 text-amber-300'
                            : 'bg-cyan-500/15 text-cyan-300'
                        }`}
                      >
                        {diff > 0 ? `+${formatNum(diff)}` : formatNum(diff)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
      {/* =================================================================== */}
      {/* TAB 3: DEDICATED MECHANICS & PLUMBING PRICES                         */}
      {/* =================================================================== */}
      {subTab === 'mechanics' && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-[#111827] border border-sky-500/35 p-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-500/15 border border-sky-500/35 text-sky-300">
                  <Wrench className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-100">
                    قائمة أسعار ومعاملات الميكانيك والصحية
                  </h2>
                  <p className="text-xs text-slate-400">
                    قائمة مستقلة للتعديل على أسعار التكييف و VRF والمراوح والتهوية والدكت والأنابيب والتجهيزات الصحية (بما فيها الإضافية)، وتُحفظ أوفلاين وتنعكس مباشرة على حاسبة الفراغات وقسم الميكانيك.
                  </p>
                </div>
              </div>

              {onExportMechanicsExcel && (
                <button
                  type="button"
                  onClick={onExportMechanicsExcel}
                  className="inline-flex items-center gap-2 min-h-[42px] px-4 rounded-xl border border-emerald-500/40 bg-emerald-500/15 text-xs font-bold text-emerald-300 hover:bg-emerald-500/25 transition-colors whitespace-nowrap"
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  <span>تصدير Excel الميكانيك والصحية</span>
                </button>
              )}
            </div>
          </div>

          <MechanicsPricingTab
            config={mechanicsConfig || createDefaultMechanicsConfig()}
            onChangeConfig={(next) => onChangeMechanicsConfig?.(next)}
          />
        </div>
      )}
    </div>
  );
};
