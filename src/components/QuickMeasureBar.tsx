import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Edit3,
  Plus,
  RefreshCw,
  Ruler,
  Search,
  Sparkles,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import {
  CustomItemUnit,
  Project,
  QuickMeasureCalcMethod,
  QuickMeasureElement,
  QuickMeasureItem,
  QuickMeasureItemKind,
} from '../types/boq';
import {
  calcQuickMeasureElementQty,
  CUSTOM_UNITS,
  formatNum,
  round2,
  safeNum,
} from '../utils/calculations';
import {
  createNewAddedQuickMeasureItem,
  createQuickMeasureElement,
  createQuickMeasureItemFromPreset,
  formatElementDimensionSummary,
  generateQuickMeasureAutoNote,
  getItemKindLabel,
  getQuickMeasureItemTotalQty,
  getQuickMeasurePreset,
  mergeAutoNoteWithUserNote,
  PRIMARY_QUICK_CHIPS,
  type QuickMeasureCatalogPreset,
  searchQuickMeasureCatalog,
} from '../utils/quickMeasure';
import { NumericInput } from './NumericInput';

interface QuickMeasureBarProps {
  open: boolean;
  project: Project;
  effectiveUnitPrices: Record<string, number>;
  onClose?: () => void;
  onUpdateQuickMeasureItems: (nextItems: QuickMeasureItem[]) => void;
  onUpdateBuildingName: (buildingName: string) => void;
  onSetUnitPrice: (itemKey: string, price: number) => void;
  onExportExcel: () => void;
  onNavigateToSummary?: () => void;
  onNotify?: (msg: string) => void;
}

function defaultCalcMethodForUnit(unit: CustomItemUnit): QuickMeasureCalcMethod {
  switch (unit) {
    case 'م³':
      return 'volume';
    case 'م.ط':
      return 'linear';
    case 'عدد':
    case 'مقطوعية':
      return 'count';
    case 'كغ':
      return 'iron_weight';
    case 'م²':
    default:
      return 'area_wh';
  }
}

function kindBadgeClasses(kind: QuickMeasureItemKind): string {
  if (kind === 'added') {
    return 'border-cyan-500/45 bg-cyan-500/15 text-cyan-300';
  }
  if (kind === 'modified_spec') {
    return 'border-amber-500/45 bg-amber-500/15 text-amber-300';
  }
  return 'border-emerald-500/35 bg-emerald-500/12 text-emerald-300';
}

export const QuickMeasureBar: React.FC<QuickMeasureBarProps> = ({
  open,
  project,
  effectiveUnitPrices,
  onUpdateQuickMeasureItems,
  onUpdateBuildingName,
  onSetUnitPrice,
  onExportExcel,
  onNavigateToSummary,
  onNotify,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeItemId, setActiveItemId] = useState<string | null>(null);
  const [expandedSavedId, setExpandedSavedId] = useState<string | null>(null);
  const [openElementId, setOpenElementId] = useState<string | null>(null);
  const [showAddNewForm, setShowAddNewForm] = useState(false);

  const floorAssignOptions = useMemo(() => {
    const out: Array<{
      floorId: string;
      floorName: string;
      displayLabel: string;
      spaces: Array<{ id: string; name: string }>;
    }> = [];
    for (const block of project.blocks) {
      for (const floor of block.floors) {
        const spaces: Array<{ id: string; name: string }> = [
          ...floor.spaces.map((sp) => ({ id: sp.id, name: sp.name })),
          ...(floor.cadPlan?.rooms || []).map((rm) => ({
            id: rm.id,
            name: `${rm.code} - ${rm.label}`,
          })),
        ];
        out.push({
          floorId: floor.id,
          floorName: floor.name,
          displayLabel: project.blocks.length > 1 ? `${block.name} / ${floor.name}` : floor.name,
          spaces,
        });
      }
    }
    return out;
  }, [project.blocks]);
  const [buildingFieldDismissed, setBuildingFieldDismissed] = useState(false);
  const buildingInputRef = useRef<HTMLInputElement | null>(null);

  const buildingName = project.quickMeasureBuildingName || '';
  const showBuildingField = !buildingFieldDismissed || buildingName.trim().length > 0;

  useEffect(() => {
    setBuildingFieldDismissed(false);
    setActiveItemId(null);
    setExpandedSavedId(null);
    setOpenElementId(null);
  }, [project.id]);

  // Add New Custom Item Form State
  const [newName, setNewName] = useState('');
  const [newUnit, setNewUnit] = useState<CustomItemUnit>('م²');
  const [newCalcMode, setNewCalcMode] = useState<'dims' | 'direct'>('dims');
  const [newLength, setNewLength] = useState(0);
  const [newWidth, setNewWidth] = useState(0);
  const [newHeight, setNewHeight] = useState(0);
  const [newCount, setNewCount] = useState(1);
  const [newDirectQty, setNewDirectQty] = useState(0);
  const [newFactor, setNewFactor] = useState(1);
  const [newUnitPrice, setNewUnitPrice] = useState(0);
  const [newSiteNote, setNewSiteNote] = useState('');

  const items = project.quickMeasureItems || [];
  const currency = project.currency || 'USD';

  const searchResults = useMemo(() => {
    if (!searchQuery.trim()) return [];
    return searchQuickMeasureCatalog(searchQuery, items).slice(0, 14);
  }, [searchQuery, items]);

  const activeItemIndex = useMemo(
    () => (activeItemId ? items.findIndex((it) => it.id === activeItemId) : -1),
    [items, activeItemId]
  );

  const activeItem = activeItemIndex >= 0 ? items[activeItemIndex] : null;

  // Recorded items displayed sequentially (#1, #2, #3...) below the active editor
  const recordedItemsWithNumbers = useMemo(() => {
    return items
      .map((item, idx) => ({ item, orderNumber: idx + 1 }))
      .filter(({ item }) => item.id !== activeItem?.id);
  }, [items, activeItem?.id]);

  // Classification totals & Grand Total for the bottom summary
  const summaryStats = useMemo(() => {
    let basicTotal = 0;
    let addedTotal = 0;
    let modifiedTotal = 0;
    let basicCount = 0;
    let addedCount = 0;
    let modifiedCount = 0;

    for (const item of items) {
      const qty = getQuickMeasureItemTotalQty(item);
      const price = safeNum(effectiveUnitPrices[item.boqKey]);
      const cost = qty * price;
      if (item.itemKind === 'added') {
        addedTotal += cost;
        addedCount += 1;
      } else if (item.itemKind === 'modified_spec') {
        modifiedTotal += cost;
        modifiedCount += 1;
      } else {
        basicTotal += cost;
        basicCount += 1;
      }
    }

    return {
      basicTotal: round2(basicTotal),
      addedTotal: round2(addedTotal),
      modifiedTotal: round2(modifiedTotal),
      grandTotal: round2(basicTotal + addedTotal + modifiedTotal),
      basicCount,
      addedCount,
      modifiedCount,
    };
  }, [items, effectiveUnitPrices]);

  if (!open) return null;

  const openOrCreatePresetItem = (preset: QuickMeasureCatalogPreset) => {
    setShowAddNewForm(false);
    const existing = items.find((it) => it.boqKey === preset.boqKey);
    if (existing) {
      // If it is already in the numbered list below, open it inline & scroll cleanly to it
      if (activeItemId && activeItemId !== existing.id) {
        setExpandedSavedId(existing.id);
        setOpenElementId(existing.elements.length === 1 ? existing.elements[0].id : null);
        setSearchQuery('');
        window.setTimeout(() => {
          window.requestAnimationFrame(() => {
            const el = document.getElementById(`qm-saved-${existing.id}`);
            if (el) {
              const scrollContainer = el.closest('.app-scroll-area') as HTMLElement | null;
              if (scrollContainer) {
                const containerRect = scrollContainer.getBoundingClientRect();
                const elRect = el.getBoundingClientRect();
                scrollContainer.scrollTo({
                  top: Math.max(0, elRect.top - containerRect.top + scrollContainer.scrollTop - 12),
                  behavior: 'smooth',
                });
              } else {
                const headerH = document.querySelector('header')?.getBoundingClientRect().height ?? 72;
                window.scrollTo({
                  top: Math.max(0, el.getBoundingClientRect().top + window.scrollY - headerH - 12),
                  behavior: 'smooth',
                });
              }
            }
          });
        }, 40);
      } else {
        setActiveItemId(existing.id);
        setOpenElementId(existing.elements.length === 1 ? existing.elements[0].id : null);
        setSearchQuery('');
      }
      return;
    }

    // Creating a new item: any previous activeItem automatically drops down to the numbered list (#1, #2...)
    const created = createQuickMeasureItemFromPreset(preset, 'basic');
    onUpdateQuickMeasureItems([...items, created]);
    setActiveItemId(created.id);
    setOpenElementId(created.elements[0]?.id || null);
    setSearchQuery('');
  };

  const updateItem = (itemId: string, updater: (prev: QuickMeasureItem) => QuickMeasureItem) => {
    onUpdateQuickMeasureItems(
      items.map((it) =>
        it.id === itemId ? { ...updater(it), updatedAt: new Date().toISOString() } : it
      )
    );
  };

  const updateElement = (
    item: QuickMeasureItem,
    elId: string,
    patch: Partial<QuickMeasureElement>
  ) => {
    updateItem(item.id, (prev) => ({
      ...prev,
      elements: prev.elements.map((el) => {
        if (el.id !== elId) return el;
        const nextEl: QuickMeasureElement = { ...el, ...patch };
        const nextAuto = generateQuickMeasureAutoNote(prev, nextEl);
        const nextSiteNotes =
          patch.siteNotes !== undefined
            ? patch.siteNotes
            : mergeAutoNoteWithUserNote(el.autoNote, el.siteNotes, nextAuto);
        return {
          ...nextEl,
          autoNote: nextAuto,
          siteNotes: nextSiteNotes,
        };
      }),
    }));
  };

  const addElementToItem = (item: QuickMeasureItem, clonePrevious = false) => {
    const preset = getQuickMeasurePreset(item.boqKey);
    const prefix = preset?.elementPrefix || 'عنصر';
    const prevEl =
      clonePrevious && item.elements.length > 0
        ? item.elements[item.elements.length - 1]
        : undefined;
    const newEl = createQuickMeasureElement(item, item.elements.length + 1, prefix, prevEl);
    updateItem(item.id, (prev) => ({
      ...prev,
      elements: [...prev.elements, newEl],
    }));
    setOpenElementId(newEl.id);
  };

  const copyPreviousDimsIntoElement = (item: QuickMeasureItem, elIndex: number) => {
    if (elIndex <= 0 || elIndex >= item.elements.length) return;
    const prevEl = item.elements[elIndex - 1];
    const target = item.elements[elIndex];
    updateElement(item, target.id, {
      calcMode: prevEl.calcMode,
      wallSubMode: prevEl.wallSubMode,
      length: prevEl.length,
      width: prevEl.width,
      height: prevEl.height,
      count: prevEl.count,
      directQty: prevEl.directQty,
      conversionFactor: prevEl.conversionFactor,
      deductionArea: prevEl.deductionArea,
      wastePercent: prevEl.wastePercent,
    });
    onNotify?.(`تم تكرار أبعاد ${prevEl.label} في ${target.label}`);
  };

  const removeElement = (item: QuickMeasureItem, elId: string) => {
    if (openElementId === elId) {
      setOpenElementId(null);
    }
    if (item.elements.length <= 1) {
      const next = items.filter((it) => it.id !== item.id);
      onUpdateQuickMeasureItems(next);
      if (activeItemId === item.id) {
        setActiveItemId(null);
      }
      return;
    }
    updateItem(item.id, (prev) => ({
      ...prev,
      elements: prev.elements.filter((el) => el.id !== elId),
    }));
  };

  const deleteItem = (itemId: string) => {
    const next = items.filter((it) => it.id !== itemId);
    onUpdateQuickMeasureItems(next);
    if (activeItemId === itemId) {
      setActiveItemId(null);
    }
    if (expandedSavedId === itemId) {
      setExpandedSavedId(null);
    }
  };

  const handleCreateNewCustomItem = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      onNotify?.('يرجى إدخال اسم البند الجديد');
      return;
    }

    const calcMethod =
      newCalcMode === 'direct' ? 'direct' : defaultCalcMethodForUnit(newUnit);
    const created = createNewAddedQuickMeasureItem({
      name: trimmed,
      unit: newUnit,
      calcMethod,
      calcMode: newCalcMode,
      length: newLength,
      width: newWidth,
      height: newHeight,
      count: newCount || 1,
      directQty: newDirectQty,
      conversionFactor: newFactor > 0 ? newFactor : 1,
      siteNotes: newSiteNote,
    });

    onUpdateQuickMeasureItems([...items, created]);
    if (newUnitPrice > 0) {
      onSetUnitPrice(created.boqKey, newUnitPrice);
    }
    // Previous active item drops down into the numbered list (#1, #2...), new item opens as active
    setActiveItemId(created.id);
    setOpenElementId(created.elements[0]?.id || null);
    setShowAddNewForm(false);
    setNewName('');
    setNewLength(0);
    setNewWidth(0);
    setNewHeight(0);
    setNewCount(1);
    setNewDirectQty(0);
    setNewFactor(1);
    setNewUnitPrice(0);
    setNewSiteNote('');
    onNotify?.(`تم حفظ البند الجديد "${trimmed}" في الكشف والتخزين المحلي`);
  };

  // Shared editor renderer used for BOTH the active top card AND inline editing in numbered list cards
  const renderItemEditorBody = (item: QuickMeasureItem) => {
    const itemPreset = getQuickMeasurePreset(item.boqKey);
    const unitPrice = safeNum(effectiveUnitPrices[item.boqKey]);

    return (
      <div className="space-y-3 pt-2">
        {/* Controls row: Item Kind + Price + Add Element + Clone Previous */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 border-b border-slate-800/80 pb-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-slate-400">تصنيف البند:</span>
            {(['basic', 'modified_spec', 'added'] as QuickMeasureItemKind[]).map((kind) => (
              <button
                key={kind}
                type="button"
                onClick={() => updateItem(item.id, (prev) => ({ ...prev, itemKind: kind }))}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors ${
                  item.itemKind === kind
                    ? kind === 'added'
                      ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                      : kind === 'modified_spec'
                      ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                      : 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                    : 'border-slate-700/80 bg-[#111827] text-slate-400 hover:text-slate-200'
                }`}
              >
                {getItemKindLabel(kind)}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="w-44">
              <NumericInput
                value={unitPrice}
                onChange={(val) => onSetUnitPrice(item.boqKey, val)}
                unit={currency}
                placeholder="سعر الوحدة"
                accent="emerald"
              />
            </div>

            <button
              type="button"
              onClick={() => addElementToItem(item, false)}
              className="inline-flex items-center gap-1.5 min-h-[40px] rounded-xl border border-emerald-500/40 bg-emerald-500/12 px-3 py-1.5 text-xs font-bold text-emerald-300 hover:bg-emerald-500/20 transition-colors"
            >
              <Plus className="h-4 w-4" />
              <span>إضافة عنصر</span>
            </button>

            <button
              type="button"
              onClick={() => addElementToItem(item, true)}
              className="inline-flex items-center gap-1.5 min-h-[40px] rounded-xl border border-cyan-500/40 bg-cyan-500/12 px-3 py-1.5 text-xs font-bold text-cyan-300 hover:bg-cyan-500/20 transition-colors"
              title="إضافة عنصر جديد بنفس أبعاد العنصر السابق لتسريع القياس"
            >
              <Copy className="h-4 w-4" />
              <span>تكرار أبعاد السابق</span>
            </button>
          </div>
        </div>

        {/* Elements (top-to-bottom #1, #2, #3... single-open collapsible cards) */}
        <div className="space-y-2.5">
          {item.elements.map((el, elIdx) => {
            const elQty = round2(calcQuickMeasureElementQty(item.calcMethod, el));
            const elCost = round2(elQty * unitPrice);
            const showFactorField =
              item.calcMethod === 'iron_weight' ||
              item.boqKey === 'windowsAluminum' ||
              item.itemKind === 'added' ||
              safeNum(el.conversionFactor) !== 1;
            const showDeductionField =
              Boolean(itemPreset?.supportsDeduction) ||
              item.unit === 'م²' ||
              safeNum(el.deductionArea) > 0;
            const showWasteField =
              Boolean(itemPreset?.supportsWaste) ||
              item.boqKey.includes('Ceramic') ||
              item.boqKey.includes('Tiles') ||
              item.boqKey.includes('Granite') ||
              safeNum(el.wastePercent) > 0;
            const isElOpen = openElementId === el.id;

            return (
              <div
                key={el.id}
                className={`rounded-xl border bg-[#111827] transition-colors ${
                  isElOpen ? 'border-emerald-500/45' : 'border-slate-800'
                }`}
              >
                <div className="flex items-center justify-between gap-2 px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      setOpenElementId((prev) => (prev === el.id ? null : el.id))
                    }
                    className="flex flex-1 min-w-0 items-center justify-between gap-2 text-right"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#0b0f19] border border-slate-800 text-emerald-400">
                        {isElOpen ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </span>
                      <span className="font-num text-xs font-bold text-slate-400 shrink-0">
                        #{elIdx + 1}
                      </span>
                      <span className="text-xs sm:text-sm font-bold text-slate-100 truncate">
                        {el.label.trim() || `عنصر ${elIdx + 1}`}
                      </span>
                      <span className="hidden sm:inline font-num text-[11px] text-slate-400 truncate">
                        {formatElementDimensionSummary(item.calcMethod, el)}
                      </span>
                      {el.floorName?.trim() && (
                        <span className="text-[10px] font-semibold text-cyan-300 truncate">
                          · {el.floorName}
                          {el.spaceName?.trim() ? ` / ${el.spaceName}` : ''}
                        </span>
                      )}
                    </div>

                    <div className="font-num text-xs font-bold text-emerald-300 px-2 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 shrink-0">
                      {formatNum(elQty)} {item.unit}
                      {elCost > 0 ? ` · ${formatNum(elCost)} ${currency}` : ''}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => removeElement(item, el.id)}
                    className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20 shrink-0"
                    title="حذف العنصر"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                {isElOpen && (
                  <div className="border-t border-slate-800/80 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-1 min-w-[160px]">
                    <span className="font-num text-xs font-bold text-slate-400">
                      #{elIdx + 1}
                    </span>
                    <input
                      type="text"
                      value={el.label}
                      onChange={(e) => updateElement(item, el.id, { label: e.target.value })}
                      placeholder="اسم العنصر (مثال: شباك 1)"
                      className="w-full max-w-[220px] min-h-[36px] rounded-lg border border-slate-700/80 bg-[#0b0f19] px-2.5 text-xs font-bold text-slate-100 focus:border-emerald-400 outline-none"
                    />

                    {item.calcMethod === 'perimeter_wall' && el.calcMode === 'dims' && (
                      <div className="flex items-center gap-1 rounded-lg border border-slate-700/80 bg-[#0b0f19] p-0.5">
                        <button
                          type="button"
                          onClick={() =>
                            updateElement(item, el.id, { wallSubMode: 'room_perimeter' })
                          }
                          className={`rounded-md px-2 py-1 text-[10px] font-bold ${
                            el.wallSubMode !== 'single_wall'
                              ? 'bg-emerald-600 text-white'
                              : 'text-slate-400'
                          }`}
                        >
                          محيط غرفة
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateElement(item, el.id, { wallSubMode: 'single_wall' })
                          }
                          className={`rounded-md px-2 py-1 text-[10px] font-bold ${
                            el.wallSubMode === 'single_wall'
                              ? 'bg-emerald-600 text-white'
                              : 'text-slate-400'
                          }`}
                        >
                          جدار مفرد
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <div className="flex items-center gap-1 rounded-lg border border-slate-700/80 bg-[#0b0f19] p-0.5">
                      <button
                        type="button"
                        onClick={() => updateElement(item, el.id, { calcMode: 'dims' })}
                        className={`rounded-md px-2 py-1 text-[10px] font-bold ${
                          el.calcMode !== 'direct'
                            ? 'bg-cyan-600 text-white'
                            : 'text-slate-400'
                        }`}
                      >
                        أبعاد
                      </button>
                      <button
                        type="button"
                        onClick={() => updateElement(item, el.id, { calcMode: 'direct' })}
                        className={`rounded-md px-2 py-1 text-[10px] font-bold ${
                          el.calcMode === 'direct'
                            ? 'bg-cyan-600 text-white'
                            : 'text-slate-400'
                        }`}
                      >
                        مباشر
                      </button>
                    </div>

                    {elIdx > 0 && (
                      <button
                        type="button"
                        onClick={() => copyPreviousDimsIntoElement(item, elIdx)}
                        className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-2 py-1 text-[11px] font-bold text-cyan-300 hover:bg-cyan-500/20"
                      >
                        <Copy className="h-3 w-3" />
                        <span>نسخ السابق</span>
                      </button>
                    )}

                    <div className="font-num text-xs font-bold text-emerald-300 px-2 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30">
                      {formatNum(elQty)} {item.unit}
                      {elCost > 0 ? ` · ${formatNum(elCost)} ${currency}` : ''}
                    </div>

                    <button
                      type="button"
                      onClick={() => removeElement(item, el.id)}
                      className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20"
                      title="حذف العنصر"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {floorAssignOptions.length > 0 && (() => {
                  const matchedFloor = floorAssignOptions.find(
                    (f) => f.floorId === el.floorId || (!el.floorId && f.floorName === el.floorName)
                  );
                  return (
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <label className="inline-flex items-center gap-1.5 text-slate-400">
                        <span className="font-semibold">الطابق:</span>
                        <select
                          value={matchedFloor?.floorId || ''}
                          onChange={(e) => {
                            const chosen = floorAssignOptions.find((f) => f.floorId === e.target.value);
                            if (!chosen) {
                              updateElement(item, el.id, {
                                floorId: undefined,
                                floorName: undefined,
                                spaceId: undefined,
                                spaceName: undefined,
                              });
                            } else {
                              updateElement(item, el.id, {
                                floorId: chosen.floorId,
                                floorName: chosen.displayLabel,
                                spaceId: undefined,
                                spaceName: undefined,
                              });
                            }
                          }}
                          className="min-h-[34px] rounded-lg border border-slate-700/80 bg-[#0b0f19] px-2 text-xs font-semibold text-cyan-200 outline-none focus:border-cyan-400"
                        >
                          <option value="">عام / غير محدد</option>
                          {floorAssignOptions.map((f) => (
                            <option key={f.floorId} value={f.floorId}>
                              {f.displayLabel}
                            </option>
                          ))}
                        </select>
                      </label>

                      {matchedFloor && matchedFloor.spaces.length > 0 && (
                        <label className="inline-flex items-center gap-1.5 text-slate-400">
                          <span className="font-semibold">الفراغ:</span>
                          <select
                            value={el.spaceId || ''}
                            onChange={(e) => {
                              const sp = matchedFloor.spaces.find((s) => s.id === e.target.value);
                              updateElement(item, el.id, {
                                spaceId: sp?.id,
                                spaceName: sp?.name,
                              });
                            }}
                            className="min-h-[34px] rounded-lg border border-slate-700/80 bg-[#0b0f19] px-2 text-xs font-semibold text-slate-100 outline-none focus:border-cyan-400"
                          >
                            <option value="">— كل الطابق —</option>
                            {matchedFloor.spaces.map((sp) => (
                              <option key={sp.id} value={sp.id}>
                                {sp.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                    </div>
                  );
                })()}

                {el.calcMode === 'direct' || item.calcMethod === 'direct' ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className="space-y-1">
                      <label className="text-[11px] text-slate-400">
                        الكمية المباشرة ({item.unit})
                      </label>
                      <NumericInput
                        value={el.directQty}
                        onChange={(val) => updateElement(item, el.id, { directQty: val })}
                        unit={item.unit}
                        accent="cyan"
                      />
                    </div>
                    {showFactorField && (
                      <div className="space-y-1">
                        <label className="text-[11px] text-slate-400">
                          {itemPreset?.factorLabel || 'معامل التحويل'}
                        </label>
                        <NumericInput
                          value={el.conversionFactor}
                          onChange={(val) =>
                            updateElement(item, el.id, { conversionFactor: val })
                          }
                          accent="cyan"
                        />
                      </div>
                    )}
                    {showDeductionField && (
                      <div className="space-y-1">
                        <label className="text-[11px] text-slate-400">تنزيلات (م²)</label>
                        <NumericInput
                          value={el.deductionArea}
                          onChange={(val) => updateElement(item, el.id, { deductionArea: val })}
                          unit="م²"
                          accent="cyan"
                        />
                      </div>
                    )}
                    {showWasteField && (
                      <div className="space-y-1">
                        <label className="text-[11px] text-slate-400">نسبة الهدر (%)</label>
                        <NumericInput
                          value={el.wastePercent}
                          onChange={(val) => updateElement(item, el.id, { wastePercent: val })}
                          unit="%"
                          accent="cyan"
                        />
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                    {item.calcMethod !== 'count' && item.calcMethod !== 'stair_skirting' && (
                      <div className="space-y-1">
                        <label className="text-[11px] text-slate-400">
                          {item.calcMethod === 'area_wh' ||
                          item.calcMethod === 'iron_weight' ||
                          item.calcMethod === 'perimeter_linear'
                            ? 'العرض (م)'
                            : item.calcMethod === 'stair_steps'
                            ? 'طول الدرجة (م)'
                            : 'الطول (م)'}
                        </label>
                        <NumericInput
                          value={el.length}
                          onChange={(val) => updateElement(item, el.id, { length: val })}
                          unit="م"
                          accent="cyan"
                        />
                      </div>
                    )}

                    {(item.calcMethod === 'area_wh' ||
                      item.calcMethod === 'area_lw' ||
                      item.calcMethod === 'iron_weight' ||
                      item.calcMethod === 'perimeter_linear' ||
                      item.calcMethod === 'volume' ||
                      (item.calcMethod === 'perimeter_wall' &&
                        el.wallSubMode !== 'single_wall')) && (
                      <div className="space-y-1">
                        <label className="text-[11px] text-slate-400">
                          {item.calcMethod === 'area_wh' ||
                          item.calcMethod === 'iron_weight' ||
                          item.calcMethod === 'perimeter_linear'
                            ? 'الارتفاع (م)'
                            : 'العرض (م)'}
                        </label>
                        <NumericInput
                          value={el.width}
                          onChange={(val) => updateElement(item, el.id, { width: val })}
                          unit="م"
                          accent="cyan"
                        />
                      </div>
                    )}

                    {(item.calcMethod === 'perimeter_wall' || item.calcMethod === 'volume') && (
                      <div className="space-y-1">
                        <label className="text-[11px] text-slate-400">
                          {item.calcMethod === 'volume'
                            ? 'الارتفاع / السماكة (م)'
                            : 'الارتفاع (م)'}
                        </label>
                        <NumericInput
                          value={el.height}
                          onChange={(val) => updateElement(item, el.id, { height: val })}
                          unit="م"
                          accent="cyan"
                        />
                      </div>
                    )}

                    <div className="space-y-1">
                      <label className="text-[11px] text-slate-400">
                        {item.calcMethod === 'stair_steps' || item.calcMethod === 'stair_skirting'
                          ? 'عدد الدرجات'
                          : 'العدد'}
                      </label>
                      <NumericInput
                        value={el.count}
                        onChange={(val) => updateElement(item, el.id, { count: val })}
                        step="1"
                        accent="cyan"
                      />
                    </div>

                    {showFactorField && (
                      <div className="space-y-1">
                        <label className="text-[11px] text-slate-400">
                          {itemPreset?.factorLabel || 'معامل التحويل'}
                        </label>
                        <NumericInput
                          value={el.conversionFactor}
                          onChange={(val) =>
                            updateElement(item, el.id, { conversionFactor: val })
                          }
                          accent="emerald"
                        />
                      </div>
                    )}

                    {showDeductionField && (
                      <div className="space-y-1">
                        <label className="text-[11px] text-slate-400">تنزيلات فتحات (م²)</label>
                        <NumericInput
                          value={el.deductionArea}
                          onChange={(val) => updateElement(item, el.id, { deductionArea: val })}
                          unit="م²"
                          accent="cyan"
                        />
                      </div>
                    )}

                    {showWasteField && (
                      <div className="space-y-1">
                        <label className="text-[11px] text-slate-400">نسبة الهدر (%)</label>
                        <NumericInput
                          value={el.wastePercent}
                          onChange={(val) => updateElement(item, el.id, { wastePercent: val })}
                          unit="%"
                          accent="cyan"
                        />
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px] font-semibold text-slate-300">
                      ملاحظات الموقع والتفاصيل الحسابية (تتولّد تلقائياً وقابلة للتعديل)
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        const regenerated = generateQuickMeasureAutoNote(item, el);
                        updateElement(item, el.id, {
                          autoNote: regenerated,
                          siteNotes: regenerated,
                        });
                      }}
                      className="inline-flex items-center gap-1 text-[10px] font-semibold text-cyan-300 hover:text-cyan-200"
                    >
                      <RefreshCw className="h-3 w-3" />
                      <span>إعادة توليد التوضيح</span>
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    value={el.siteNotes}
                    onChange={(e) => updateElement(item, el.id, { siteNotes: e.target.value })}
                    placeholder="أضف أي ملاحظة ميدانية بجانب الشرح الحسابي التلقائي..."
                    className="w-full rounded-xl border border-slate-700/80 bg-[#0b0f19] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-400 outline-none resize-y"
                  />
                </div>
                  </div>
                )}
              </div>
            );
          })}

          <button
            type="button"
            onClick={() => addElementToItem(item, false)}
            className="w-full inline-flex items-center justify-center gap-1.5 min-h-[38px] rounded-xl border border-dashed border-emerald-500/40 bg-emerald-500/[0.04] hover:bg-emerald-500/12 text-xs font-semibold text-emerald-300 transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>إضافة عنصر آخر</span>
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Top Quick-Measure Control Bar (Search + Chips + Add New Item) */}
      <section
        aria-label="القياس الحر السريع"
        className="rounded-2xl border border-emerald-500/35 bg-[#111827] p-3.5 sm:p-5 space-y-3.5 shadow-[0_0_28px_-14px_rgba(16,185,129,0.45)]"
      >
        <div className="flex flex-col md:flex-row md:items-center gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-500/40 bg-emerald-500/15 text-emerald-300 shadow-[0_0_16px_-4px_rgba(16,185,129,0.5)]">
              <Ruler className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold text-slate-100 truncate">
                القياس الحر السريع ({items.length})
              </h1>
              <p className="text-[11px] text-slate-400 truncate">
                اختر أي بند ليفتح بالأعلى، وعند إضافة بند آخر ينزل السابق مرقّماً في القائمة بالأسفل
              </p>
            </div>
          </div>

          <div className="relative flex-1 min-w-0">
            <Search className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث فوراً عن بند (مثال: دهان، شبابيك ألمنيوم، أبواب حديد، لياسة، درج...)"
              className="w-full min-h-[44px] rounded-xl border border-slate-700/85 bg-[#0b0f19] pr-9 pl-9 text-xs sm:text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-400/75 outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:text-slate-100"
                aria-label="مسح البحث"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap sm:flex-nowrap">
            <button
              type="button"
              onClick={() => {
                setShowAddNewForm((v) => !v);
                if (!showAddNewForm) setActiveItemId(null);
              }}
              className={`inline-flex items-center gap-1.5 min-h-[44px] rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors whitespace-nowrap ${
                showAddNewForm
                  ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                  : 'border-cyan-500/45 bg-cyan-500/12 text-cyan-300 hover:bg-cyan-500/20'
              }`}
            >
              <Plus className="h-4 w-4" />
              <span>إضافة بند جديد</span>
            </button>

            {items.length > 0 && (
              <button
                type="button"
                onClick={onExportExcel}
                className="inline-flex items-center gap-1.5 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3.5 py-2 text-xs font-bold text-white shadow-[0_0_18px_-6px_rgba(16,185,129,0.65)] transition-colors whitespace-nowrap"
              >
                <img src="./excel-logo.png" alt="تصدير Excel" className="h-5 w-5 shrink-0 object-contain" />
                <span>تصدير Excel المفصّل</span>
              </button>
            )}
          </div>
        </div>

        {/* Optional & Removable Building Name Field (prevents mixing up buildings in Quick Measure) */}
        {showBuildingField ? (
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-xl border border-cyan-500/25 bg-[#0b0f19]/90 px-3 py-2">
            <div className="flex items-center gap-2 shrink-0 text-xs font-bold text-cyan-300">
              <Building2 className="h-4 w-4 text-cyan-400 shrink-0" />
              <span>اسم البناء (اختياري):</span>
            </div>
            <div className="relative flex-1 min-w-0">
              <input
                ref={buildingInputRef}
                type="text"
                value={buildingName}
                onChange={(e) => onUpdateBuildingName(e.target.value)}
                placeholder="مثال: مبنى الإدارة / الكتلة الشرقية / الطابق الثاني..."
                className="w-full min-h-[38px] rounded-lg border border-slate-700/80 bg-[#111827] pr-3 pl-8 text-xs sm:text-sm font-semibold text-slate-100 placeholder:text-slate-500 focus:border-cyan-400/75 outline-none"
              />
              {buildingName && (
                <button
                  type="button"
                  onClick={() => onUpdateBuildingName('')}
                  aria-label="مسح النص"
                  title="مسح النص"
                  className="absolute left-1.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:text-slate-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                const hadName = buildingName.trim().length > 0;
                onUpdateBuildingName('');
                setBuildingFieldDismissed(true);
                if (hadName) {
                  onNotify?.('تم حذف اسم البناء من القياس الحر');
                }
              }}
              className="inline-flex items-center justify-center gap-1.5 min-h-[38px] rounded-lg border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 px-3 text-xs font-bold text-rose-300 transition-colors whitespace-nowrap shrink-0"
              title="حذف خانة اسم البناء"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{buildingName.trim() ? 'حذف الاسم' : 'حذف الخانة'}</span>
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-start">
            <button
              type="button"
              onClick={() => {
                setBuildingFieldDismissed(false);
                window.requestAnimationFrame(() => buildingInputRef.current?.focus());
              }}
              className="inline-flex items-center gap-1.5 min-h-[34px] rounded-lg border border-dashed border-cyan-500/35 bg-cyan-500/[0.05] hover:bg-cyan-500/12 px-3 text-[11px] font-bold text-cyan-300 transition-colors"
            >
              <Building2 className="h-3.5 w-3.5" />
              <span>+ إضافة اسم بناء (اختياري)</span>
            </button>
          </div>
        )}

        {/* Instant Search Results */}
        {searchQuery.trim() && (
          <div className="rounded-xl border border-emerald-500/30 bg-[#0b0f19] p-2.5 space-y-2">
            <div className="flex items-center justify-between text-[11px] text-slate-400 px-1">
              <span>نتائج البحث الفوري ({searchResults.length})</span>
              <span>اضغط على أي بند لفتح حاسبته فوراً</span>
            </div>
            {searchResults.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#111827] px-3 py-2.5 text-xs text-slate-400">
                <span>لم يتم العثور على بند مطابق لـ &quot;{searchQuery}&quot;</span>
                <button
                  type="button"
                  onClick={() => {
                    setNewName(searchQuery.trim());
                    setShowAddNewForm(true);
                    setSearchQuery('');
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-cyan-500/15 border border-cyan-500/40 px-2.5 py-1 text-xs font-bold text-cyan-300"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>إضافته كبند جديد</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-56 overflow-y-auto">
                {searchResults.map((preset) => {
                  const alreadyIdx = items.findIndex((it) => it.boqKey === preset.boqKey);
                  const alreadyMeasured = alreadyIdx >= 0 ? items[alreadyIdx] : undefined;
                  const qty = alreadyMeasured ? getQuickMeasureItemTotalQty(alreadyMeasured) : 0;
                  return (
                    <button
                      key={preset.boqKey}
                      type="button"
                      onClick={() => openOrCreatePresetItem(preset)}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-[#111827] hover:border-emerald-500/45 hover:bg-emerald-500/8 px-3 py-2 text-right transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-100 truncate">
                          {alreadyIdx >= 0 ? `#${alreadyIdx + 1} · ` : ''}
                          {preset.name}
                        </div>
                        <div className="text-[10px] text-slate-400 truncate">
                          {preset.category} · {preset.unit}
                          {preset.defaultFactor !== 1 ? ` · معامل ×${preset.defaultFactor}` : ''}
                        </div>
                      </div>
                      {alreadyMeasured ? (
                        <span className="shrink-0 font-num text-xs font-bold text-emerald-300">
                          {formatNum(qty)} {preset.unit}
                        </span>
                      ) : (
                        <Plus className="h-4 w-4 shrink-0 text-cyan-400" />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Ordered Quick Chips (Smaller elements -> Larger elements) */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>تلميحات سريعة (مرتبة من العناصر الأصغر إلى الأكبر):</span>
            {items.length > 0 && (
              <span className="font-num text-emerald-300 font-semibold">
                {items.length} بند مقيّس · الإجمالي: {formatNum(summaryStats.grandTotal)} {currency}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible">
            {PRIMARY_QUICK_CHIPS.map((chip) => {
              const existingIdx = items.findIndex((it) => it.boqKey === chip.boqKey);
              const existing = existingIdx >= 0 ? items[existingIdx] : undefined;
              const qty = existing ? getQuickMeasureItemTotalQty(existing) : 0;
              const isSelected = activeItem?.boqKey === chip.boqKey;
              return (
                <button
                  key={chip.boqKey}
                  type="button"
                  onClick={() => openOrCreatePresetItem(chip)}
                  className={`inline-flex items-center gap-1.5 min-h-[38px] rounded-xl border px-3 py-1.5 text-xs font-bold whitespace-nowrap shrink-0 transition-all ${
                    isSelected
                      ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200 shadow-[0_0_16px_-4px_rgba(16,185,129,0.55)]'
                      : existing
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/18'
                      : 'border-slate-700/80 bg-[#0b0f19] text-slate-300 hover:border-cyan-500/45 hover:text-slate-100'
                  }`}
                >
                  {existing && (
                    <span className="font-num rounded bg-emerald-500/25 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-200">
                      {existingIdx + 1}
                    </span>
                  )}
                  <span>{chip.chipLabel || chip.name}</span>
                  {qty > 0 && (
                    <span className="font-num text-[11px] text-emerald-300">
                      ({formatNum(qty)})
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Add New Custom Item Form */}
        {showAddNewForm && (
          <form
            onSubmit={handleCreateNewCustomItem}
            className="rounded-2xl border border-cyan-500/40 bg-[#0b0f19] p-3.5 sm:p-4 space-y-3 shadow-[0_0_24px_-10px_rgba(6,182,212,0.4)]"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-cyan-400" />
                <h3 className="text-sm font-bold text-cyan-300">
                  إضافة بند جديد غير موجود في البرنامج
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAddNewForm(false)}
                className="rounded-lg p-1 text-slate-400 hover:text-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <div className="space-y-1 sm:col-span-2">
                <label className="text-xs font-semibold text-slate-300">اسم البند</label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="مثال: صب بيتون مسلح للقواعد / توريد وتركيب شبك حماية"
                  className="w-full min-h-[42px] rounded-xl border border-slate-700/80 bg-[#111827] px-3 text-xs sm:text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-300">الوحدة</label>
                <select
                  value={newUnit}
                  onChange={(e) => setNewUnit(e.target.value as CustomItemUnit)}
                  className="w-full min-h-[42px] rounded-xl border border-slate-700/80 bg-[#111827] px-3 text-xs sm:text-sm text-slate-100 focus:border-cyan-400 outline-none"
                >
                  {CUSTOM_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-300">طريقة الإدخال</label>
                <div className="grid grid-cols-2 gap-1 rounded-xl border border-slate-700/80 bg-[#111827] p-1">
                  <button
                    type="button"
                    onClick={() => setNewCalcMode('dims')}
                    className={`min-h-[34px] rounded-lg text-xs font-bold transition-colors ${
                      newCalcMode === 'dims'
                        ? 'bg-cyan-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    أبعاد
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewCalcMode('direct')}
                    className={`min-h-[34px] rounded-lg text-xs font-bold transition-colors ${
                      newCalcMode === 'direct'
                        ? 'bg-cyan-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    كمية مباشرة
                  </button>
                </div>
              </div>
            </div>

            {newCalcMode === 'dims' ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                {newUnit !== 'عدد' && newUnit !== 'مقطوعية' && (
                  <div className="space-y-1">
                    <label className="text-[11px] text-slate-400">الطول / العرض (م)</label>
                    <NumericInput
                      value={newLength}
                      onChange={setNewLength}
                      unit="م"
                      accent="cyan"
                    />
                  </div>
                )}
                {(newUnit === 'م²' || newUnit === 'كغ' || newUnit === 'م³') && (
                  <div className="space-y-1">
                    <label className="text-[11px] text-slate-400">العرض / الارتفاع (م)</label>
                    <NumericInput
                      value={newWidth}
                      onChange={setNewWidth}
                      unit="م"
                      accent="cyan"
                    />
                  </div>
                )}
                {newUnit === 'م³' && (
                  <div className="space-y-1">
                    <label className="text-[11px] text-slate-400">الارتفاع / السماكة (م)</label>
                    <NumericInput
                      value={newHeight}
                      onChange={setNewHeight}
                      unit="م"
                      accent="cyan"
                    />
                  </div>
                )}
                <div className="space-y-1">
                  <label className="text-[11px] text-slate-400">العدد</label>
                  <NumericInput
                    value={newCount}
                    onChange={setNewCount}
                    step="1"
                    accent="cyan"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] text-slate-400">معامل التحويل (إن وجد)</label>
                  <NumericInput
                    value={newFactor}
                    onChange={setNewFactor}
                    placeholder="1"
                    accent="cyan"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] text-slate-400">سعر الوحدة ({currency})</label>
                  <NumericInput
                    value={newUnitPrice}
                    onChange={setNewUnitPrice}
                    unit={currency}
                    accent="emerald"
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[11px] text-slate-400">الكمية المباشرة ({newUnit})</label>
                  <NumericInput
                    value={newDirectQty}
                    onChange={setNewDirectQty}
                    unit={newUnit}
                    accent="cyan"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] text-slate-400">معامل التحويل (إن وجد)</label>
                  <NumericInput
                    value={newFactor}
                    onChange={setNewFactor}
                    placeholder="1"
                    accent="cyan"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] text-slate-400">سعر الوحدة ({currency})</label>
                  <NumericInput
                    value={newUnitPrice}
                    onChange={setNewUnitPrice}
                    unit={currency}
                    accent="emerald"
                  />
                </div>
              </div>
            )}

            <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-2.5">
              <div className="flex-1 space-y-1">
                <label className="text-[11px] text-slate-400">
                  ملاحظات ميدانية إضافية (اختياري — تُضاف تلقائياً بعد شرح المعادلة)
                </label>
                <input
                  type="text"
                  value={newSiteNote}
                  onChange={(e) => setNewSiteNote(e.target.value)}
                  placeholder="مثال: بند إضافي خارج التوصيف الأولي / الجناح الغربي"
                  className="w-full min-h-[40px] rounded-xl border border-slate-700/80 bg-[#111827] px-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 outline-none"
                />
              </div>
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-xs font-bold text-white whitespace-nowrap shadow-[0_0_16px_-4px_rgba(16,185,129,0.6)]"
              >
                <Plus className="h-4 w-4" />
                <span>حفظ وإضافة البند</span>
              </button>
            </div>
          </form>
        )}

        {/* Active Item Calculator Card at Top (current band being entered) */}
        {activeItem && (
          <div className="rounded-2xl border border-emerald-500/50 bg-[#0b0f19] p-3.5 sm:p-4 space-y-2 shadow-[0_0_24px_-10px_rgba(16,185,129,0.4)]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="font-num inline-flex h-7 min-w-[28px] items-center justify-center rounded-lg bg-emerald-500 text-xs font-extrabold text-slate-950 px-2">
                  #{activeItemIndex + 1}
                </span>
                <h2 className="text-sm sm:text-base font-bold text-slate-100">
                  {activeItem.name}
                </h2>
                <span className="text-xs font-semibold text-cyan-300">({activeItem.unit})</span>
                <span className="font-num text-sm font-bold text-emerald-300">
                  الإجمالي: {formatNum(getQuickMeasureItemTotalQty(activeItem))} {activeItem.unit}
                </span>
                {safeNum(effectiveUnitPrices[activeItem.boqKey]) > 0 && (
                  <span className="font-num text-xs font-bold text-amber-300">
                    ({formatNum(
                      getQuickMeasureItemTotalQty(activeItem) *
                        safeNum(effectiveUnitPrices[activeItem.boqKey])
                    )}{' '}
                    {currency})
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveItemId(null)}
                  className="inline-flex items-center gap-1.5 min-h-[38px] rounded-xl border border-emerald-500/45 bg-emerald-500/15 px-3 py-1.5 text-xs font-bold text-emerald-200 hover:bg-emerald-500/25 transition-colors"
                  title="إنزال هذا البند إلى القائمة المرقّمة بالأسفل"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>تم — تثبيت بالقائمة ↓</span>
                </button>
                <button
                  type="button"
                  onClick={() => deleteItem(activeItem.id)}
                  className="inline-flex items-center justify-center min-h-[38px] min-w-[38px] rounded-xl border border-rose-500/35 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 transition-colors"
                  title="حذف البند بالكامل"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>

            {renderItemEditorBody(activeItem)}
          </div>
        )}
      </section>

      {/* Empty State when no items yet */}
      {items.length === 0 && !showAddNewForm && (
        <div className="rounded-2xl bg-[#111827] border border-dashed border-slate-800 py-12 px-6 text-center">
          <Ruler className="mx-auto h-10 w-10 text-emerald-500/60" />
          <p className="mt-3 text-base font-semibold text-slate-200">
            ابدأ القياس الحر باختيار أي بند من التلميحات السريعة أعلاه
          </p>
          <p className="mt-1 text-xs text-slate-400">
            عندما تنتهي من أي بند وتضغط على بند آخر، ينزل البند السابق للأسفل مرقّماً (1، 2، 3...) مع إمكانية التعديل عليه في أي وقت
          </p>
        </div>
      )}

      {/* Recorded Items List (Sequential Numbered Cards #1, #2, #3... directly below) */}
      {recordedItemsWithNumbers.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-2 px-1">
            <h2 className="text-sm sm:text-base font-bold text-slate-100">
              البنود المسجّلة والمرتّبة ({recordedItemsWithNumbers.length})
            </h2>
            <span className="text-[11px] text-slate-400">
              اضغط «تعديل» أمام أي بند لتغيير أبعاده أو عناصره أو ملاحظاته
            </span>
          </div>

          <div className="space-y-2.5">
            {recordedItemsWithNumbers.map(({ item, orderNumber }) => {
              const totalQty = getQuickMeasureItemTotalQty(item);
              const unitPrice = safeNum(effectiveUnitPrices[item.boqKey]);
              const totalCost = round2(totalQty * unitPrice);
              const isExpanded = expandedSavedId === item.id;

              return (
                <article
                  key={item.id}
                  id={`qm-saved-${item.id}`}
                  className={`scroll-mt-24 rounded-2xl border bg-[#111827] transition-all ${
                    isExpanded
                      ? 'border-cyan-400/55 shadow-[0_0_24px_-12px_rgba(6,182,212,0.4)]'
                      : 'border-slate-800 hover:border-emerald-500/35'
                  }`}
                >
                  {/* Numbered Summary Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 sm:px-4 py-3">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span className="font-num inline-flex h-8 min-w-[32px] shrink-0 items-center justify-center rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-2 text-xs font-extrabold text-emerald-300">
                        #{orderNumber}
                      </span>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm sm:text-base font-bold text-slate-100">
                            {item.name}
                          </span>
                          <span
                            className={`rounded-lg border px-2 py-0.5 text-[10px] font-bold ${kindBadgeClasses(
                              item.itemKind
                            )}`}
                          >
                            {getItemKindLabel(item.itemKind)}
                          </span>
                          <span className="font-num text-[11px] text-slate-400">
                            ({item.elements.length} عنصر)
                          </span>
                        </div>

                        {/* Compact breakdown of elements so everything recorded stays visible */}
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-300">
                          {item.elements.map((el) => {
                            const q = round2(calcQuickMeasureElementQty(item.calcMethod, el));
                            return (
                              <span
                                key={el.id}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-[#0b0f19] px-2 py-0.5 text-[11px]"
                              >
                                <span className="text-slate-400">{el.label}:</span>
                                <span className="font-num text-cyan-300">
                                  {formatElementDimensionSummary(item.calcMethod, el)}
                                </span>
                                <span className="text-slate-500">=</span>
                                <span className="font-num font-bold text-emerald-300">
                                  {formatNum(q)} {item.unit}
                                </span>
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <div className="text-left sm:text-right px-2 py-1 rounded-xl border border-slate-800 bg-[#0b0f19]">
                        <div className="font-num text-xs sm:text-sm font-extrabold text-emerald-300">
                          {formatNum(totalQty)} {item.unit}
                        </div>
                        <div className="font-num text-[10px] text-amber-300">
                          {unitPrice > 0
                            ? `${formatNum(totalCost)} ${currency}`
                            : 'بدون سعر وحدة'}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          const nextOpen = isExpanded ? null : item.id;
                          setExpandedSavedId(nextOpen);
                          if (nextOpen) {
                            setOpenElementId(
                              item.elements.length === 1 ? item.elements[0].id : null
                            );
                          }
                        }}
                        className={`inline-flex items-center gap-1.5 min-h-[38px] rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors ${
                          isExpanded
                            ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                            : 'border-cyan-500/40 bg-cyan-500/12 text-cyan-300 hover:bg-cyan-500/20'
                        }`}
                      >
                        {isExpanded ? (
                          <>
                            <ChevronUp className="h-3.5 w-3.5" />
                            <span>إغلاق التعديل</span>
                          </>
                        ) : (
                          <>
                            <Edit3 className="h-3.5 w-3.5" />
                            <span>تعديل</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => deleteItem(item.id)}
                        className="inline-flex items-center justify-center min-h-[38px] min-w-[38px] rounded-xl border border-rose-500/35 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 transition-colors"
                        title="حذف البند"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* Expanded Full Inline Editor */}
                  {isExpanded && (
                    <div className="border-t border-slate-800 bg-[#0b0f19]/75 px-3.5 sm:px-4 pb-4 pt-2 rounded-b-2xl">
                      {renderItemEditorBody(item)}
                      <div className="mt-3 flex justify-end">
                        <button
                          type="button"
                          onClick={() => setExpandedSavedId(null)}
                          className="inline-flex items-center gap-1.5 min-h-[38px] rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-1.5 text-xs font-bold text-emerald-200 hover:bg-emerald-500/25"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>حفظ التعديل وطي البند</span>
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Comprehensive Quick-Measure Summary at Bottom (مثل المسح الميداني بلاخر) */}
      {items.length > 0 && (
        <section className="rounded-2xl bg-[#111827] border border-emerald-500/35 overflow-hidden shadow-[0_0_26px_-14px_rgba(16,185,129,0.45)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-4 py-3 bg-[#0b0f19]/60">
            <div className="flex flex-wrap items-center gap-2">
              <Table2 className="h-4 w-4 text-emerald-400" />
              <h2 className="text-sm sm:text-base font-bold text-slate-100">
                ملخص القياس الحر الشامل
                {buildingName.trim() ? ` — البناء: ${buildingName.trim()}` : ''}
              </h2>
            </div>
            <span className="font-num text-xs font-bold text-emerald-300">
              {items.length} بند · الإجمالي: {formatNum(summaryStats.grandTotal)} {currency}
            </span>
          </div>

          {/* Classification Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-3.5 sm:p-4 border-b border-slate-800/80">
            <div className="rounded-xl border border-emerald-500/30 bg-[#0b0f19] p-3">
              <div className="text-[11px] text-slate-400">
                إجمالي البنود الأساسية ({summaryStats.basicCount})
              </div>
              <div className="mt-1 font-num text-base font-extrabold text-emerald-300">
                {formatNum(summaryStats.basicTotal)} {currency}
              </div>
            </div>

            <div className="rounded-xl border border-amber-500/30 bg-[#0b0f19] p-3">
              <div className="text-[11px] text-slate-400">
                إجمالي تعديل التوصيف ({summaryStats.modifiedCount})
              </div>
              <div className="mt-1 font-num text-base font-extrabold text-amber-300">
                {formatNum(summaryStats.modifiedTotal)} {currency}
              </div>
            </div>

            <div className="rounded-xl border border-cyan-500/30 bg-[#0b0f19] p-3">
              <div className="text-[11px] text-slate-400">
                إجمالي البنود المضافة جديدة ({summaryStats.addedCount})
              </div>
              <div className="mt-1 font-num text-base font-extrabold text-cyan-300">
                {formatNum(summaryStats.addedTotal)} {currency}
              </div>
            </div>
          </div>

          {/* Detailed Summary Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs border-collapse">
              <thead>
                <tr className="bg-[#0b0f19] text-slate-300 border-b border-slate-800">
                  <th className="py-2.5 px-3 font-bold">#</th>
                  <th className="py-2.5 px-3 font-bold">نوع البند</th>
                  <th className="py-2.5 px-3 font-bold">البند</th>
                  <th className="py-2.5 px-3 font-bold text-center">العناصر</th>
                  <th className="py-2.5 px-3 font-bold text-center">الكمية</th>
                  <th className="py-2.5 px-3 font-bold text-center">الوحدة</th>
                  <th className="py-2.5 px-3 font-bold text-center">سعر الوحدة</th>
                  <th className="py-2.5 px-3 font-bold text-center">الإجمالي ({currency})</th>
                  <th className="py-2.5 px-3 font-bold text-center">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {items.map((item, idx) => {
                  const qty = round2(getQuickMeasureItemTotalQty(item));
                  const price = round2(safeNum(effectiveUnitPrices[item.boqKey]));
                  const cost = round2(qty * price);
                  return (
                    <tr
                      key={item.id}
                      className="hover:bg-slate-800/35 transition-colors"
                    >
                      <td className="py-2.5 px-3 font-num font-bold text-emerald-300">
                        {idx + 1}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${kindBadgeClasses(
                            item.itemKind
                          )}`}
                        >
                          {getItemKindLabel(item.itemKind)}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-slate-100">
                        {item.name}
                      </td>
                      <td className="py-2.5 px-3 text-center font-num text-slate-300">
                        {item.elements.length}
                      </td>
                      <td className="py-2.5 px-3 text-center font-num font-bold text-emerald-300">
                        {formatNum(qty)}
                      </td>
                      <td className="py-2.5 px-3 text-center text-cyan-300">{item.unit}</td>
                      <td className="py-2.5 px-3 text-center font-num text-slate-300">
                        {price > 0 ? formatNum(price) : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-center font-num font-bold text-amber-300">
                        {cost > 0 ? formatNum(cost) : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => {
                            if (activeItem?.id === item.id) return;
                            setExpandedSavedId(item.id);
                            setOpenElementId(
                              item.elements.length === 1 ? item.elements[0].id : null
                            );
                            window.setTimeout(() => {
                              window.requestAnimationFrame(() => {
                                const el = document.getElementById(`qm-saved-${item.id}`);
                                if (el) {
                                  const scrollContainer = el.closest('.app-scroll-area') as HTMLElement | null;
                                  if (scrollContainer) {
                                    const containerRect = scrollContainer.getBoundingClientRect();
                                    const elRect = el.getBoundingClientRect();
                                    scrollContainer.scrollTo({
                                      top: Math.max(
                                        0,
                                        elRect.top - containerRect.top + scrollContainer.scrollTop - 12
                                      ),
                                      behavior: 'smooth',
                                    });
                                  } else {
                                    const headerH =
                                      document.querySelector('header')?.getBoundingClientRect().height ?? 72;
                                    window.scrollTo({
                                      top: Math.max(
                                        0,
                                        el.getBoundingClientRect().top + window.scrollY - headerH - 12
                                      ),
                                      behavior: 'smooth',
                                    });
                                  }
                                }
                              });
                            }, 40);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-bold text-cyan-300 hover:bg-cyan-500/20"
                        >
                          <Edit3 className="h-3 w-3" />
                          <span>تعديل</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-[#0b0f19] border-t-2 border-emerald-500/40">
                  <td colSpan={7} className="py-3 px-4 font-bold text-slate-100">
                    الإجمالي العام للقياس الحر
                  </td>
                  <td className="py-3 px-3 text-center font-num text-sm sm:text-base font-extrabold text-emerald-300">
                    {formatNum(summaryStats.grandTotal)} {currency}
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>

          {/* Bottom Summary Action Card (Matching Survey View footer) */}
          <div className="border-t border-slate-800 bg-[#0b0f19]/70 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <h3 className="text-sm font-bold text-slate-100">
                انتهيت من القياس الحر؟
              </h3>
              <p className="text-xs text-slate-400">
                يمكنك تصدير ملف Excel المفصّل فوراً أو الانتقال إلى ملخص الكميات الشامل للمشروع.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={onExportExcel}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs sm:text-sm font-bold text-white shadow-[0_0_20px_-6px_rgba(16,185,129,0.6)] transition-all whitespace-nowrap"
              >
                <img src="./excel-logo.png" alt="تصدير Excel" className="h-5 w-5 shrink-0 object-contain" />
                <span>تصدير Excel المفصّل</span>
              </button>
              {onNavigateToSummary && (
                <button
                  type="button"
                  onClick={onNavigateToSummary}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-xs sm:text-sm font-bold text-white shadow-[0_0_20px_-6px_rgba(6,182,212,0.55)] transition-all whitespace-nowrap"
                >
                  <ChevronDown className="h-4 w-4 rotate-90" />
                  <span>عرض الملخص الشامل للمشروع</span>
                </button>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
