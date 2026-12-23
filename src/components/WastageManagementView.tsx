import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Percent,
  RotateCcw,
  Search,
  Sparkles,
} from 'lucide-react';
import type { Project } from '../types/boq';
import {
  clampWastagePercent,
  getAllWastageCatalogItems,
  type WastageSettings,
} from '../services/wastageService';

interface WastageManagementViewProps {
  project: Project;
  settings: WastageSettings;
  onChangeSettings: (next: WastageSettings) => void;
  onNotify: (message: string) => void;
}

export const WastageManagementView: React.FC<WastageManagementViewProps> = ({
  project,
  settings,
  onChangeSettings,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('الكل');
  const [uniformPercent, setUniformPercent] = useState<string>('5');

  const catalogItems = useMemo(() => getAllWastageCatalogItems(project), [project]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const it of catalogItems) set.add(it.category);
    return ['الكل', ...Array.from(set)];
  }, [catalogItems]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return catalogItems.filter((item) => {
      if (selectedCategory !== 'الكل' && item.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.unit.toLowerCase().includes(q)
      );
    });
  }, [catalogItems, search, selectedCategory]);

  const activeCount = useMemo(
    () =>
      Object.values(settings.percentages).filter((v) => Number.isFinite(v) && v > 0).length,
    [settings.percentages]
  );

  const handleUpdateItem = (key: string, rawVal: string) => {
    const cleaned = rawVal.replace(/[^\d.]/g, '');
    const parsed = cleaned === '' ? 0 : clampWastagePercent(parseFloat(cleaned));
    const nextPercentages = { ...settings.percentages };
    if (parsed > 0) {
      nextPercentages[key] = parsed;
    } else {
      delete nextPercentages[key];
    }
    onChangeSettings({
      ...settings,
      percentages: nextPercentages,
    });
  };

  const handleApplyUniform = (scope: 'all' | 'filtered') => {
    const parsed = clampWastagePercent(parseFloat(uniformPercent));
    const targetItems = scope === 'all' ? catalogItems : filteredItems;
    const nextPercentages = { ...settings.percentages };
    for (const item of targetItems) {
      if (parsed > 0) {
        nextPercentages[item.key] = parsed;
      } else {
        delete nextPercentages[item.key];
      }
    }
    onChangeSettings({
      ...settings,
      percentages: nextPercentages,
    });
    onNotify(
      scope === 'all'
        ? `تم تطبيق نسبة هدر موحدة (${parsed}%) على جميع البنود (${targetItems.length})`
        : `تم تطبيق نسبة هدر (${parsed}%) على بنود "${selectedCategory}" (${targetItems.length})`
    );
  };

  const handleResetAll = () => {
    onChangeSettings({
      ...settings,
      percentages: {},
    });
    onNotify('تم تصفير جميع نسب الهدر إلى 0%');
  };

  const groupedFiltered = useMemo(() => {
    const map = new Map<string, typeof filteredItems>();
    for (const it of filteredItems) {
      const list = map.get(it.category) || [];
      list.push(it);
      map.set(it.category, list);
    }
    return Array.from(map.entries());
  }, [filteredItems]);

  return (
    <section dir="rtl" className="space-y-4">
      {/* Header Card */}
      <div className="rounded-2xl border border-slate-800 bg-[#111827] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-amber-500/35 bg-amber-500/15 text-amber-300">
              <Percent className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-100">
                إدارة نسب الهدر
              </h2>
              <p className="text-xs text-slate-400">
                حدّد نسبة الهدر (%) لكل بند في جدول الكميات أوفلاين. لا تؤثر على الحسابات الصافية إلا عند تفعيل خيار التضمين أثناء تصدير الإكسل.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 font-bold text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span className="font-num">{activeCount}</span>
              <span>بند بنسة مخصصة</span>
            </span>
            <button
              type="button"
              onClick={handleResetAll}
              disabled={activeCount === 0}
              className="inline-flex items-center gap-1.5 min-h-[36px] rounded-xl border border-slate-700 bg-[#0b0f19] px-3 font-semibold text-slate-300 hover:border-rose-400/60 hover:text-rose-300 transition-colors disabled:opacity-40"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>تصفير الكل</span>
            </button>
          </div>
        </div>

        {/* Excel Export Default Toggle */}
        <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#0b0f19]/75 px-3.5 py-2.5 cursor-pointer select-none">
          <div>
            <div className="text-xs sm:text-sm font-bold text-slate-100">
              تضمين نسب الهدر في جدول الإكسل افتراضياً
            </div>
            <div className="text-[11px] text-slate-400">
              يمكنك أيضاً تشغيل هذا الخيار أو إيقافه مباشرة قبل كل عملية تصدير Excel (.xlsx).
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.includeInExcelExport}
            onChange={(e) =>
              onChangeSettings({ ...settings, includeInExcelExport: e.target.checked })
            }
            className="h-5 w-5 shrink-0 accent-emerald-500 cursor-pointer"
          />
        </label>

        {/* Uniform Percentage Helper */}
        <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/5 p-3 flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-cyan-300">
            <Sparkles className="h-3.5 w-3.5" />
            <span>تطبيق نسبة موحدة على الكل:</span>
          </span>
          <div className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-[#0b0f19] px-2.5 h-10">
            <input
              type="text"
              inputMode="decimal"
              dir="ltr"
              value={uniformPercent}
              onChange={(e) => setUniformPercent(e.target.value.replace(/[^\d.]/g, ''))}
              aria-label="النسبة الموحدة للهدر"
              className="font-num w-14 bg-transparent text-center text-sm font-bold text-amber-300 outline-none"
            />
            <span className="text-xs font-bold text-slate-400">%</span>
          </div>
          <button
            type="button"
            onClick={() => handleApplyUniform('all')}
            className="min-h-[40px] rounded-xl bg-cyan-600 hover:bg-cyan-500 px-3.5 text-xs font-bold text-white transition-colors"
          >
            تطبيق على الكل ({catalogItems.length})
          </button>
          {selectedCategory !== 'الكل' && (
            <button
              type="button"
              onClick={() => handleApplyUniform('filtered')}
              className="min-h-[40px] rounded-xl border border-cyan-500/45 bg-cyan-500/12 hover:bg-cyan-500/20 px-3.5 text-xs font-bold text-cyan-200 transition-colors"
            >
              تطبيق على الفئة الحالية ({filteredItems.length})
            </button>
          )}
        </div>

        {/* Search & Category Filters */}
        <div className="space-y-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ابحث عن بند (سيراميك، دهان، نعلات، أسقف 60×60، سواد الصحية، تكييف...)"
              className="w-full min-h-[42px] rounded-xl border border-slate-700 bg-[#0b0f19] pr-9 pl-3 text-xs sm:text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-400 outline-none"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`shrink-0 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                  selectedCategory === cat
                    ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                    : 'border-slate-700 bg-[#0b0f19] text-slate-300 hover:border-slate-500'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Grouped Items List */}
      {groupedFiltered.length === 0 ? (
        <div className="rounded-2xl border border-slate-800 bg-[#111827] py-12 text-center text-sm text-slate-500">
          لا توجد بنود مطابقة للبحث الحالي
        </div>
      ) : (
        <div className="space-y-3">
          {groupedFiltered.map(([category, items]) => (
            <div
              key={category}
              className="rounded-2xl border border-slate-800 bg-[#111827] overflow-hidden"
            >
              <div className="flex items-center justify-between gap-2 border-b border-slate-800 bg-[#0b0f19]/65 px-4 py-2.5">
                <h3 className="text-xs sm:text-sm font-bold text-cyan-300">{category}</h3>
                <span className="font-num text-[11px] text-slate-400">{items.length} بند</span>
              </div>

              <div className="divide-y divide-slate-800/70">
                {items.map((item) => {
                  const pct = settings.percentages[item.key] ?? 0;
                  const hasCustom = pct > 0;
                  return (
                    <div
                      key={item.key}
                      className={`flex items-center justify-between gap-3 px-4 py-2.5 transition-colors ${
                        hasCustom ? 'bg-amber-500/[0.04]' : ''
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-xs sm:text-sm font-semibold text-slate-100 leading-snug">
                          {item.label}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          الوحدة: <span className="text-slate-300">{item.unit}</span>
                          {hasCustom && (
                            <span className="ms-2 text-amber-300 font-semibold">
                              · معامل الضرب ×{(1 + pct / 100).toFixed(2)}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <div
                          className={`inline-flex items-center gap-1 rounded-xl border px-2.5 h-10 transition-colors ${
                            hasCustom
                              ? 'border-amber-400/70 bg-amber-500/12'
                              : 'border-slate-700 bg-[#0b0f19]'
                          }`}
                        >
                          <input
                            type="text"
                            inputMode="decimal"
                            dir="ltr"
                            value={pct === 0 ? '0' : String(pct)}
                            onChange={(e) => handleUpdateItem(item.key, e.target.value)}
                            onFocus={(e) => e.currentTarget.select()}
                            aria-label={`نسبة الهدر لبند ${item.label}`}
                            className={`font-num w-14 bg-transparent text-center text-sm font-bold outline-none ${
                              hasCustom ? 'text-amber-300' : 'text-slate-300'
                            }`}
                          />
                          <span className="text-xs font-bold text-slate-400">%</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
