import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  CopyPlus,
  Edit3,
  Layers,
  Minimize2,
  MoreVertical,
  Plus,
  ShieldCheck,
  Table2,
  Trash2,
} from 'lucide-react';
import { Block, FieldPhoto, Floor, Space, SpaceType } from '../types/boq';
import {
  calculateBlockCostSummary,
  calculateBlockSummary,
  calculateSpace,
  collectProjectCustomColumns,
  createId,
  createNewSpace,
  formatNum,
  getRoofWaterproofingOption,
  ROOF_WATERPROOFING_OPTIONS,
  SPACE_TYPE_META,
  STANDARD_BOQ_COLUMNS,
} from '../utils/calculations';
import { getBlockUiResume, updateBlockUiResume } from '../services/sessionResumeService';
import { CustomItemsSection } from './CustomItemsSection';
import { FieldPhotosSection } from './FieldPhotosSection';
import { NumericInput } from './NumericInput';
import { SpaceEditorCard } from './SpaceEditorCard';
import { VoiceDictationControls } from './VoiceDictationControls';
import {
  cloneFloorToTarget,
  formatFloorMatchLabel,
  getFloorHeight,
  markFloorModified,
} from '../utils/cadGeometry';

interface BlockCardProps {
  block: Block;
  blockIndex: number;
  projectName?: string;
  unitPrices?: Record<string, number>;
  currency?: string;
  onExportBlockExcel?: (block: Block) => void;
  onChange: (updated: Block) => void;
  onFinishAndAddNew: () => void;
  onCloseOnly: () => void;
  onCloseProjectAndViewSummary?: () => void;
  onReopen: () => void;
  onDuplicateBlock: () => void;
  onRequestDeleteBlock: () => void;
  onDeleteFloorToTrash: (floor: Floor) => void;
  onDeleteSpaceToTrash: (floorId: string, floorName: string, space: Space) => void;
  mechanicsConfig?: import('../types/mechanics').MechanicsConfig;
  onExportMechanicsExcel?: () => void;
}

interface FloorPresetOption {
  name: string;
  order: number;
}

const ORDERED_FLOOR_PRESETS: FloorPresetOption[] = [
  { name: 'طابق القبو الثالث', order: -3 },
  { name: 'طابق القبو الثاني', order: -2 },
  { name: 'طابق القبو الأول', order: -1 },
  { name: 'طابق أرضي', order: 0 },
  { name: 'طابق أول', order: 1 },
  { name: 'طابق ثاني', order: 2 },
  { name: 'طابق ثالث', order: 3 },
  { name: 'طابق رابع', order: 4 },
  { name: 'طابق خامس', order: 5 },
  { name: 'طابق سادس', order: 6 },
  { name: 'طابق سابع', order: 7 },
  { name: 'طابق ثامن', order: 8 },
  { name: 'سطح / ملحق', order: 99 },
];

const ABOVE_GROUND_SEQUENCE = ORDERED_FLOOR_PRESETS.filter((p) => p.order >= 0 && p.order < 99);
const BASEMENT_SEQUENCE = ORDERED_FLOOR_PRESETS.filter((p) => p.order < 0).sort(
  (a, b) => b.order - a.order
); // القبو الأول -> الثاني -> الثالث

function getFloorOrderRank(name: string, fallbackIndex: number): number {
  const clean = name.trim();
  const exact = ORDERED_FLOOR_PRESETS.find((p) => p.name === clean || clean.startsWith(p.name));
  if (exact) return exact.order;
  if (clean.includes('قبو')) {
    const matchNum = clean.match(/\d+/);
    if (matchNum) return -Math.abs(Number(matchNum[0]));
    return -1;
  }
  if (clean.includes('أرضي') || clean.includes('ارضي')) return 0;
  if (clean.includes('سطح') || clean.includes('ملحق')) return 99;
  const matchNum = clean.match(/\d+/);
  if (matchNum) return Number(matchNum[0]);
  return 50 + fallbackIndex;
}

function sortFloorsArchitecturally(floors: Floor[]): Floor[] {
  return floors
    .map((f, idx) => ({ floor: f, idx, rank: getFloorOrderRank(f.name, idx) }))
    .sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : a.idx - b.idx))
    .map((item) => item.floor);
}

function suggestNextAboveGroundFloorName(existingFloors: Floor[]): string {
  const usedNames = new Set(existingFloors.map((f) => f.name.trim()));
  for (const opt of ABOVE_GROUND_SEQUENCE) {
    if (!usedNames.has(opt.name)) return opt.name;
  }
  const maxRank = existingFloors.reduce(
    (max, f, idx) => Math.max(max, getFloorOrderRank(f.name, idx)),
    0
  );
  return `طابق ${maxRank >= 99 ? existingFloors.length + 1 : maxRank + 1}`;
}

function suggestNextBasementFloorName(existingFloors: Floor[]): string {
  const usedNames = new Set(existingFloors.map((f) => f.name.trim()));
  for (const opt of BASEMENT_SEQUENCE) {
    if (!usedNames.has(opt.name)) return opt.name;
  }
  const basementCount = existingFloors.filter((f) => f.name.includes('قبو')).length;
  return `طابق القبو ${basementCount + 1}`;
}

const SPACE_PRESETS: SpaceType[] = [
  'office_dorm',
  'bathrooms',
  'prefab_dorm',
  'buffet_kitchen',
  'corridor',
  'staircase',
  'custom',
];

export const BlockCard: React.FC<BlockCardProps> = ({
  block,
  blockIndex,
  projectName,
  unitPrices,
  currency = 'USD',
  onExportBlockExcel,
  onChange,
  onFinishAndAddNew,
  onCloseOnly,
  onCloseProjectAndViewSummary,
  onReopen,
  onDuplicateBlock,
  onRequestDeleteBlock,
  onDeleteFloorToTrash,
  onDeleteSpaceToTrash,
  mechanicsConfig,
  onExportMechanicsExcel,
}) => {
  const [initialUi] = useState(() => getBlockUiResume(block.id));
  const [activeFloorId, setActiveFloorId] = useState<string>(() => {
    if (initialUi.activeFloorId && block.floors.some((f) => f.id === initialUi.activeFloorId)) {
      return initialUi.activeFloorId;
    }
    return block.floors[0]?.id || '';
  });
  const [newlyAddedSpaceId, setNewlyAddedSpaceId] = useState<string | null>(null);
  const [expandSignal, setExpandSignal] = useState<{ value: boolean; seq: number } | null>(null);
  const [activeSpaceSignal, setActiveSpaceSignal] = useState<{
    targetId: string | null;
    seq: number;
  } | null>(null);
  const [openFacadeId, setOpenFacadeId] = useState<string | null>(null);
  const [showBlockSummary, setShowBlockSummary] = useState(Boolean(initialUi.showBlockSummary));
  const [showGeneralWorks, setShowGeneralWorks] = useState(Boolean(initialUi.showGeneralWorks));
  const [showFloorEdit, setShowFloorEdit] = useState(Boolean(initialUi.showFloorEdit));
  const [showAddFloorMenu, setShowAddFloorMenu] = useState(false);
  const [showFloorPhotos, setShowFloorPhotos] = useState(Boolean(initialUi.showFloorPhotos));
  const [showRoofOptions, setShowRoofOptions] = useState(false);
  const [floorHeightDraft, setFloorHeightDraft] = useState<string>('');
  const [floorHeightFocused, setFloorHeightFocused] = useState(false);
  const [showNotes, setShowNotes] = useState(() =>
    initialUi.showNotes !== undefined ? initialUi.showNotes : true
  );
  const [blockMenuOpen, setBlockMenuOpen] = useState(false);
  const blockMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setBlockMenuOpen(false);
  }, [block.isClosed]);

  useEffect(() => {
    if (!blockMenuOpen) return;
    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      if (blockMenuRef.current && !blockMenuRef.current.contains(e.target as Node)) {
        setBlockMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setBlockMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [blockMenuOpen]);

  useEffect(() => {
    updateBlockUiResume(block.id, {
      activeFloorId,
      showBlockSummary,
      showGeneralWorks,
      showFloorEdit,
      showFloorPhotos,
      showNotes,
    });
  }, [
    block.id,
    activeFloorId,
    showBlockSummary,
    showGeneralWorks,
    showFloorEdit,
    showFloorPhotos,
    showNotes,
  ]);

  const blockCustomCols = useMemo(
    () =>
      collectProjectCustomColumns({
        id: 'tmp',
        name: '',
        location: '',
        date: '',
        generalNotes: '',
        blocks: [block],
        unitPrices: {},
        currency,
        updatedAt: '',
      }),
    [block, currency]
  );

  const blockCostSummary = useMemo(
    () => calculateBlockCostSummary(block, unitPrices || {}, blockCustomCols),
    [block, unitPrices, blockCustomCols]
  );
  const summary = blockCostSummary.summary;
  const gw = block.generalWorks;
  const gwCalc = summary.generalWorks;
  const selectedRoofOpt = getRoofWaterproofingOption(gw.roofWaterproofingType);
  const activeRoofUnitPrice = selectedRoofOpt
    ? typeof unitPrices?.[selectedRoofOpt.boqKey] === 'number'
      ? unitPrices[selectedRoofOpt.boqKey]
      : selectedRoofOpt.defaultPrice
    : typeof unitPrices?.roofWaterproofing === 'number'
    ? unitPrices.roofWaterproofing
    : 0;

  const generalWorksSummaryText = useMemo(() => {
    const parts: string[] = [];
    if (gwCalc.roofWaterproofing > 0) {
      const wpName = selectedRoofOpt ? selectedRoofOpt.label : 'عزل';
      parts.push(`${wpName}: ${formatNum(gwCalc.roofWaterproofing)} م²`);
    }
    if (gwCalc.roofTiles > 0) parts.push(`قرميد: ${formatNum(gwCalc.roofTiles)} م²`);
    if (gwCalc.tyroleanNet > 0) parts.push(`رشة: ${formatNum(gwCalc.tyroleanNet)} م²`);
    if (gw.customItems.length > 0) parts.push(`${gw.customItems.length} بنود إضافية`);
    return parts.join(' · ');
  }, [gwCalc, gw.customItems.length, selectedRoofOpt]);

  const effectiveActiveFloor: Floor | undefined =
    block.floors.find((f) => f.id === activeFloorId) || block.floors[0];

  const activeFloorArea = useMemo(() => {
    if (!effectiveActiveFloor) return 0;
    return effectiveActiveFloor.spaces.reduce((acc, sp) => {
      const c = calculateSpace(sp);
      return acc + c.singleFloorArea * c.multiplier;
    }, 0);
  }, [effectiveActiveFloor]);

  const activeBlockBOQItems = useMemo(() => {
    return STANDARD_BOQ_COLUMNS.filter((c) => summary.boq[c.key] > 0).map((c) => ({
      key: c.key,
      label: c.label,
      val: formatNum(summary.boq[c.key]),
      unit: c.unit,
    }));
  }, [summary.boq]);

  const updateBlock = (patch: Partial<Block>) => {
    onChange({
      ...block,
      ...patch,
      updatedAt: new Date().toISOString(),
    });
  };

  const updateGeneralWorks = (patch: Partial<Block['generalWorks']>) => {
    updateBlock({
      generalWorks: { ...block.generalWorks, ...patch },
    });
  };

  const addFloorWithName = (chosenName?: string) => {
    const baseName = (chosenName || suggestNextAboveGroundFloorName(block.floors)).trim();
    const existingSet = new Set(block.floors.map((f) => f.name.trim()));
    let finalName = baseName;
    if (existingSet.has(finalName)) {
      let n = 2;
      while (existingSet.has(`${baseName} (${n})`)) n++;
      finalName = `${baseName} (${n})`;
    }
    const newFloor: Floor = {
      id: createId('flr'),
      name: finalName,
      height: 3.0,
      spaces: [],
    };
    const sortedFloors = sortFloorsArchitecturally([...block.floors, newFloor]);
    updateBlock({ floors: sortedFloors });
    setActiveFloorId(newFloor.id);
    setShowAddFloorMenu(false);
  };

  const renameFloor = (floorId: string, name: string) => {
    updateBlock({
      floors: block.floors.map((f) => (f.id === floorId ? { ...f, name } : f)),
    });
  };

  const updateFloorHeight = (floorId: string, height: number) => {
    const safeH = Number.isFinite(height) && height > 0 ? Math.round(height * 100) / 100 : 3.0;
    updateBlock({
      floors: block.floors.map((f) =>
        f.id === floorId ? markFloorModified({ ...f, height: safeH }) : f
      ),
    });
  };

  const matchFloorFromSource = (targetFloorId: string, sourceFloorId: string) => {
    if (!sourceFloorId || sourceFloorId === targetFloorId) return;
    const source = block.floors.find((f) => f.id === sourceFloorId);
    const target = block.floors.find((f) => f.id === targetFloorId);
    if (!source || !target) return;
    const matched = cloneFloorToTarget(source, target, { copySpaces: true, copyCad: true });
    updateBlock({
      floors: block.floors.map((f) => (f.id === targetFloorId ? matched : f)),
    });
  };

  const updateFloorPhotos = (floorId: string, photos: FieldPhoto[]) => {
    updateBlock({
      floors: block.floors.map((f) => (f.id === floorId ? { ...f, photos } : f)),
    });
  };

  /**
   * Guaranteed working Add Space inside the Block (auto-creates ground floor if empty,
   * reopens closed block if invoked from closed state, opens the new space expanded and scrolls to it).
   */
  const addSpaceInsideBlock = (presetType: SpaceType = 'office_dorm', targetFloorId?: string) => {
    let floors = block.floors;
    let floorToUse =
      floors.find((f) => f.id === (targetFloorId || effectiveActiveFloor?.id)) || floors[0];

    if (!floorToUse) {
      floorToUse = {
        id: createId('flr'),
        name: 'طابق أرضي',
        height: 3.0,
        spaces: [],
      };
      floors = [floorToUse];
    }

    const defaultLabel = SPACE_TYPE_META[presetType].label;
    const newSpace = createNewSpace(defaultLabel, presetType);

    setActiveFloorId(floorToUse.id);
    setNewlyAddedSpaceId(newSpace.id);
    setActiveSpaceSignal((prev) => ({ targetId: newSpace.id, seq: (prev?.seq || 0) + 1 }));

    updateBlock({
      isClosed: false,
      floors: floors.map((f) =>
        f.id === floorToUse.id ? markFloorModified({ ...f, spaces: [...f.spaces, newSpace] }) : f
      ),
    });
  };

  const updateSpace = (floorId: string, updatedSpace: Space) => {
    updateBlock({
      floors: block.floors.map((f) =>
        f.id === floorId
          ? markFloorModified({
              ...f,
              spaces: f.spaces.map((s) => (s.id === updatedSpace.id ? updatedSpace : s)),
            })
          : f
      ),
    });
  };

  const duplicateSpace = (floorId: string, source: Space) => {
    const cloned: Space = {
      ...JSON.parse(JSON.stringify(source)),
      id: createId('sp'),
      name: `${source.name} (نسخة)`,
      subRooms: (source.subRooms || []).map((sr) => ({ ...sr, id: createId('sr') })),
      doors: (source.doors || []).map((d) => ({ ...d, id: createId('dr') })),
      windows: (source.windows || []).map((w) => ({ ...w, id: createId('wn') })),
      customItems: (source.customItems || []).map((ci) => ({ ...ci, id: createId('ci') })),
      photos: [],
    };
    setNewlyAddedSpaceId(cloned.id);
    setActiveSpaceSignal((prev) => ({ targetId: cloned.id, seq: (prev?.seq || 0) + 1 }));
    updateBlock({
      floors: block.floors.map((f) => {
        if (f.id !== floorId) return f;
        const idx = f.spaces.findIndex((s) => s.id === source.id);
        const nextSpaces = [...f.spaces];
        nextSpaces.splice(idx + 1, 0, cloned);
        return markFloorModified({ ...f, spaces: nextSpaces });
      }),
    });
  };

  const addFacade = () => {
    const idx = gw.facades.length + 1;
    const newId = createId('fac');
    updateGeneralWorks({
      facades: [
        ...gw.facades,
        { id: newId, label: `واجهة ${idx}`, length: 0, height: 0 },
      ],
    });
    setOpenFacadeId(newId);
  };

  const updateFacade = (
    id: string,
    patch: Partial<{ label: string; length: number; height: number }>
  ) => {
    updateGeneralWorks({
      facades: gw.facades.map((f) => (f.id === id ? { ...f, ...patch } : f)),
    });
  };

  const removeFacade = (id: string) => {
    updateGeneralWorks({
      facades: gw.facades.filter((f) => f.id !== id),
    });
    if (openFacadeId === id) {
      setOpenFacadeId(null);
    }
  };

  const renderBlockActionsMenu = () => (
    <div ref={blockMenuRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setBlockMenuOpen((prev) => !prev)}
        aria-expanded={blockMenuOpen}
        aria-haspopup="menu"
        aria-label={`خيارات البناء ${block.name || blockIndex + 1}`}
        title="خيارات البناء"
        className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border transition-colors ${
          blockMenuOpen
            ? 'border-emerald-400/70 bg-emerald-500/15 text-emerald-300'
            : 'border-slate-700/80 bg-[#0b0f19] text-slate-300 hover:border-slate-500 hover:text-white'
        }`}
      >
        <MoreVertical className="h-5 w-5" />
      </button>

      {blockMenuOpen && (
        <div
          role="menu"
          className="absolute left-0 top-full mt-1.5 z-40 w-52 rounded-2xl border border-slate-700/90 bg-[#0b0f19] p-1.5 shadow-[0_18px_40px_-10px_rgba(0,0,0,0.85)] space-y-0.5"
        >
          {block.isClosed && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setBlockMenuOpen(false);
                onReopen();
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-bold text-emerald-300 hover:bg-emerald-500/15 transition-colors whitespace-nowrap"
            >
              <Edit3 className="h-4 w-4 shrink-0" />
              <span>فتح وتعديل البناء</span>
            </button>
          )}

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setBlockMenuOpen(false);
              addSpaceInsideBlock('office_dorm');
            }}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-bold text-emerald-200 hover:bg-emerald-500/12 transition-colors whitespace-nowrap"
          >
            <Plus className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>إضافة فراغ</span>
          </button>

          {onExportBlockExcel && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setBlockMenuOpen(false);
                onExportBlockExcel(block);
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/12 transition-colors whitespace-nowrap"
            >
              <img src="./excel-logo.png" alt="تصدير Excel" className="h-4 w-4 shrink-0 object-contain" />
              <span>تصدير Excel للكتلة</span>
            </button>
          )}

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setBlockMenuOpen(false);
              onDuplicateBlock();
            }}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-800/80 transition-colors whitespace-nowrap"
          >
            <Copy className="h-4 w-4 shrink-0 text-slate-400" />
            <span>تكرار البناء</span>
          </button>

          {!block.isClosed && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setBlockMenuOpen(false);
                onCloseOnly();
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-800/80 transition-colors whitespace-nowrap"
            >
              <ChevronUp className="h-4 w-4 shrink-0 text-emerald-400" />
              <span>طي البناء</span>
            </button>
          )}

          <div className="my-1 border-t border-slate-800/80" />

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setBlockMenuOpen(false);
              onRequestDeleteBlock();
            }}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/15 transition-colors whitespace-nowrap"
          >
            <Trash2 className="h-4 w-4 shrink-0" />
            <span>حذف البناء</span>
          </button>
        </div>
      )}
    </div>
  );

  // =========================================================================
  // CLOSED / COLLAPSED SUMMARY CARD (minimal: name, floors count, area + ⋮ menu)
  // =========================================================================
  if (block.isClosed) {
    return (
      <section className="rounded-2xl bg-[#111827] border border-slate-800/90 hover:border-emerald-500/40 transition-all px-4 py-4 sm:px-5">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onReopen}
            className="flex flex-1 min-w-0 items-center gap-3 text-right group"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400">
              <CheckCircle2 className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-base font-bold text-slate-100 group-hover:text-emerald-300 transition-colors truncate">
                {blockIndex + 1}. {block.name || 'بناء بدون اسم'}
              </h3>
              <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-400">
                <span>
                  <strong className="font-num text-slate-200">{block.floors.length}</strong>{' '}
                  {block.floors.length === 1 ? 'طابق' : block.floors.length === 2 ? 'طابقان' : 'طوابق'}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  المساحة:{' '}
                  <strong className="font-num text-emerald-400">
                    {formatNum(summary.totalFloorArea)}
                  </strong>{' '}
                  م²
                </span>
              </div>
            </div>
          </button>

          {renderBlockActionsMenu()}
        </div>
      </section>
    );
  }

  // =========================================================================
  // OPEN / ACTIVE BLOCK WORKSPACE
  // =========================================================================
  return (
    <section className="rounded-2xl bg-[#111827] border border-emerald-500/40 shadow-[0_0_32px_-16px_rgba(16,185,129,0.35)]">
      {/* Block Header: name, floor count, area + three-dots menu */}
      <div className="rounded-t-2xl border-b border-slate-800/90 bg-slate-900/50 px-4 py-4 sm:px-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-1 min-w-0 items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-400">
              <Building2 className="h-5 w-5" />
            </div>
            <div className="flex-1 min-w-0">
              <label className="text-[11px] font-medium text-emerald-400 block mb-1">
                الكتلة / البناء رقم {blockIndex + 1}
              </label>
              <input
                type="text"
                value={block.name}
                onChange={(e) => updateBlock({ name: e.target.value })}
                placeholder="مثال: مكاتب + مهاجع، مهجع حراسات..."
                className="w-full min-h-[42px] rounded-xl bg-[#0b0f19] border border-slate-700/80 px-3.5 text-base font-bold text-slate-100 placeholder:text-slate-600 focus:border-emerald-400/70 focus:ring-2 focus:ring-emerald-500/20 outline-none"
              />
            </div>
          </div>

          <div className="pt-5 shrink-0">{renderBlockActionsMenu()}</div>
        </div>

        {/* Minimal Block Stats Line: floors count & area only */}
        <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-400">
          <span>
            <strong className="font-num text-slate-200">{block.floors.length}</strong>{' '}
            {block.floors.length === 1 ? 'طابق' : block.floors.length === 2 ? 'طابقان' : 'طوابق'}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            المساحة:{' '}
            <strong className="font-num text-emerald-400">
              {formatNum(summary.totalFloorArea)}
            </strong>{' '}
            م²
          </span>
        </div>

        {/* Dedicated Per-Block Notes Field (always accessible right under block header) */}
        <div className="mt-3 rounded-xl bg-[#0b0f19]/75 border border-slate-800/90 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowNotes((v) => !v)}
            className="flex w-full items-center justify-between gap-2 px-3.5 py-2 text-right hover:bg-slate-800/30 transition-colors"
          >
            <span className="text-xs font-semibold text-cyan-300">
              ملاحظات البناء ({block.name || `البناء ${blockIndex + 1}`})
              {block.generalNotes.trim() ? ' · مسجّلة' : ' (اختياري)'}
            </span>
            <span className="text-slate-400">
              {showNotes ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </span>
          </button>
          {showNotes && (
            <div className="border-t border-slate-800/80 p-3 space-y-2">
              <div className="flex items-start gap-2">
                <textarea
                  rows={2}
                  value={block.generalNotes}
                  onChange={(e) => updateBlock({ generalNotes: e.target.value })}
                  placeholder="اكتب ملاحظات هندسية أو تنفيذية خاصة بهذا البناء فقط..."
                  className="flex-1 min-w-0 rounded-xl bg-[#111827] border border-slate-700/80 px-3 py-2 text-xs sm:text-sm text-slate-100 placeholder:text-slate-600 focus:border-cyan-400/70 outline-none resize-y"
                />
                <VoiceDictationControls
                  value={block.generalNotes}
                  onChange={(nextVal) => updateBlock({ generalNotes: nextVal })}
                  fieldLabel="ملاحظات البناء"
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Floors Selector Bar (Clean 1-Row Mobile Strip) */}
      <div className="border-b border-slate-800/80 px-4 sm:px-5 py-3 bg-[#0b0f19]/40 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 flex-1">
            <Layers className="h-4 w-4 text-cyan-400 shrink-0" />
            {block.floors.map((floor) => {
              const isSelected = effectiveActiveFloor?.id === floor.id;
              const matchTxt = formatFloorMatchLabel(floor);
              return (
                <button
                  key={floor.id}
                  type="button"
                  title={matchTxt || undefined}
                  onClick={() => setActiveFloorId(floor.id)}
                  className={`inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                    isSelected
                      ? 'bg-cyan-500/15 border-cyan-400/60 text-cyan-300'
                      : 'bg-[#111827] border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span>{floor.name} ({floor.spaces.length})</span>
                  {matchTxt && (
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        floor.matchInfo?.isModified ? 'bg-amber-400' : 'bg-emerald-400'
                      }`}
                    />
                  )}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setShowAddFloorMenu((v) => !v)}
              className={`inline-flex items-center gap-1 min-h-[38px] px-2.5 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                showAddFloorMenu
                  ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300'
                  : 'border-dashed border-slate-700 text-slate-300 hover:border-cyan-400/60 hover:text-cyan-300'
              }`}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>إضافة طابق</span>
            </button>
          </div>

          {effectiveActiveFloor && (
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setShowFloorPhotos((v) => !v)}
                title="صور الطابق الميدانية"
                className={`inline-flex items-center gap-1.5 min-h-[38px] px-2.5 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap ${
                  showFloorPhotos || (effectiveActiveFloor.photos?.length || 0) > 0
                    ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-300'
                    : 'border-slate-800 bg-[#111827] text-slate-400 hover:text-slate-200'
                }`}
              >
                <Camera className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">صور الطابق</span>
                <span className="font-num">({effectiveActiveFloor.photos?.length || 0})</span>
              </button>

              <button
                type="button"
                onClick={() => setShowFloorEdit((v) => !v)}
                title="تعديل اسم أو حذف الطابق"
                aria-label="تعديل اسم أو حذف الطابق"
                className={`inline-flex items-center gap-1 min-h-[38px] px-2.5 shrink-0 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap ${
                  showFloorEdit
                    ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-300'
                    : 'border-slate-800 bg-[#111827] text-slate-300 hover:text-slate-100'
                }`}
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">تعديل الطابق</span>
              </button>
            </div>
          )}
        </div>

        {/* Ordered Floor Picker Tray (Basements 3/2/1 -> Ground -> 1st -> 2nd ... + Auto Next) */}
        {showAddFloorMenu && (
          <div className="rounded-xl border border-cyan-500/35 bg-[#111827] p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-cyan-300">
                اختر الطابق لإضافته بالترتيب المعماري الصحيح:
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => addFloorWithName(suggestNextAboveGroundFloorName(block.floors))}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-white transition-colors"
                >
                  <Plus className="h-3 w-3" />
                  <span>التالي تلقائياً ({suggestNextAboveGroundFloorName(block.floors)})</span>
                </button>
                <button
                  type="button"
                  onClick={() => addFloorWithName(suggestNextBasementFloorName(block.floors))}
                  className="inline-flex items-center gap-1 rounded-lg bg-cyan-600 hover:bg-cyan-500 px-2.5 py-1 text-[11px] font-bold text-white transition-colors"
                >
                  <Plus className="h-3 w-3" />
                  <span>قبو تالي ({suggestNextBasementFloorName(block.floors)})</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {ORDERED_FLOOR_PRESETS.map((opt) => {
                const alreadyExists = block.floors.some((f) => f.name.trim() === opt.name);
                return (
                  <button
                    key={opt.name}
                    type="button"
                    onClick={() => addFloorWithName(opt.name)}
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                      alreadyExists
                        ? 'border-slate-700/80 bg-[#0b0f19]/60 text-slate-400 hover:border-cyan-500/50 hover:text-cyan-300'
                        : 'border-slate-700 bg-[#0b0f19] text-slate-200 hover:border-emerald-400 hover:text-emerald-300'
                    }`}
                  >
                    {opt.name}
                    {alreadyExists ? ' ✓' : ''}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {effectiveActiveFloor?.matchInfo && (
          <div className="flex flex-wrap items-center gap-x-2 text-[11px] font-semibold">
            <span
              className={
                effectiveActiveFloor.matchInfo.isModified ? 'text-amber-300' : 'text-emerald-300'
              }
            >
              {formatFloorMatchLabel(effectiveActiveFloor)}
            </span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span className="font-num text-slate-400">
              الارتفاع: {formatNum(getFloorHeight(effectiveActiveFloor))} م
            </span>
          </div>
        )}

        {showFloorEdit && effectiveActiveFloor && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/70">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[200px]">
              <span className="text-[11px] font-semibold text-cyan-300 whitespace-nowrap">
                اسم الطابق:
              </span>
              <input
                type="text"
                value={effectiveActiveFloor.name}
                onChange={(e) => renameFloor(effectiveActiveFloor.id, e.target.value)}
                aria-label="تعديل اسم الطابق"
                placeholder="اكتب اسم الطابق..."
                className="flex-1 min-w-[130px] min-h-[38px] rounded-lg bg-[#0b0f19] border border-slate-700 px-3 text-xs font-medium text-slate-200 focus:border-cyan-400/60 outline-none"
              />
              <label className="inline-flex items-center gap-1.5 min-h-[38px] rounded-lg bg-[#0b0f19] border border-slate-700 px-2.5 text-[11px] font-semibold text-slate-300">
                <span>الارتفاع:</span>
                <input
                  type="text"
                  inputMode="decimal"
                  aria-label="ارتفاع الطابق بالمتر"
                  value={
                    floorHeightFocused
                      ? floorHeightDraft
                      : String(getFloorHeight(effectiveActiveFloor))
                  }
                  onFocus={(e) => {
                    setFloorHeightFocused(true);
                    setFloorHeightDraft(String(getFloorHeight(effectiveActiveFloor)));
                    e.target.select();
                  }}
                  onChange={(e) => {
                    const normalized = e.target.value
                      .replace(/[\u060C\u066B,]/g, '.')
                      .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
                      .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
                    if (normalized === '' || /^\d*\.?\d*$/.test(normalized)) {
                      setFloorHeightDraft(normalized);
                      const parsed = parseFloat(normalized);
                      if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 20) {
                        updateFloorHeight(effectiveActiveFloor.id, parsed);
                      }
                    }
                  }}
                  onBlur={() => {
                    setFloorHeightFocused(false);
                    const parsed = parseFloat(floorHeightDraft);
                    if (Number.isFinite(parsed) && parsed > 0) {
                      updateFloorHeight(
                        effectiveActiveFloor.id,
                        Math.min(20, Math.max(1, parsed))
                      );
                    }
                  }}
                  className="font-num w-14 bg-transparent text-center font-bold text-emerald-300 outline-none"
                />
                <span className="text-slate-500">م</span>
              </label>
              {block.floors.length > 1 && (
                <label className="inline-flex items-center gap-1.5 min-h-[38px] rounded-lg bg-cyan-500/10 border border-cyan-500/35 px-2.5 text-[11px] font-bold text-cyan-200">
                  <CopyPlus className="h-3.5 w-3.5 shrink-0" />
                  <select
                    aria-label="مطابقة من طابق آخر"
                    defaultValue=""
                    onChange={(e) => {
                      if (e.target.value) {
                        matchFloorFromSource(effectiveActiveFloor.id, e.target.value);
                        e.target.value = '';
                      }
                    }}
                    className="bg-transparent text-[11px] font-bold text-cyan-200 outline-none"
                  >
                    <option value="" className="bg-[#0b0f19] text-slate-300">
                      مطابقة من طابق...
                    </option>
                    {block.floors
                      .filter((f) => f.id !== effectiveActiveFloor.id)
                      .map((f) => (
                        <option key={f.id} value={f.id} className="bg-[#0b0f19] text-slate-100">
                          نسخ من {f.name}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              <span className="text-xs text-slate-400 whitespace-nowrap">
                <strong className="font-num text-cyan-300">{formatNum(activeFloorArea)}</strong> م²
              </span>
            </div>
            {block.floors.length > 1 && (
              <button
                type="button"
                onClick={() => onDeleteFloorToTrash(effectiveActiveFloor)}
                className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-lg border border-rose-500/30 bg-rose-500/10 text-xs font-medium text-rose-300 hover:bg-rose-500/20 transition-colors whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>حذف الطابق</span>
              </button>
            )}
          </div>
        )}

        {showFloorPhotos && effectiveActiveFloor && (
          <div className="pt-2 border-t border-slate-800/70">
            <FieldPhotosSection
              photos={effectiveActiveFloor.photos || []}
              onChange={(nextPhotos) => updateFloorPhotos(effectiveActiveFloor.id, nextPhotos)}
              entityLabel={effectiveActiveFloor.name}
              compact
            />
          </div>
        )}
      </div>

      {/* Active Floor Spaces Section */}
      <div className="p-3.5 sm:p-5 space-y-4">
        <div className="space-y-3">
          {/* Single Swipeable Row for Fast Space Creation + Expand/Collapse */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 flex-1">
              {SPACE_PRESETS.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => addSpaceInsideBlock(t)}
                  className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-xl bg-[#0b0f19] border border-slate-800 text-xs font-medium text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300 transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="h-3.5 w-3.5 text-emerald-400" />
                  <span>{SPACE_TYPE_META[t].label}</span>
                </button>
              ))}
            </div>

            {effectiveActiveFloor && effectiveActiveFloor.spaces.length > 1 && (
              <div className="hidden sm:flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    setExpandSignal((prev) => ({ value: true, seq: (prev?.seq || 0) + 1 }))
                  }
                  className="inline-flex items-center gap-1 min-h-[36px] px-2.5 rounded-lg border border-slate-800 text-[11px] font-medium text-slate-400 hover:text-slate-200 transition-colors whitespace-nowrap"
                >
                  <ChevronsUpDown className="h-3.5 w-3.5" />
                  <span>فتح</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setExpandSignal((prev) => ({ value: false, seq: (prev?.seq || 0) + 1 }))
                  }
                  className="inline-flex items-center gap-1 min-h-[36px] px-2.5 rounded-lg border border-slate-800 text-[11px] font-medium text-slate-400 hover:text-slate-200 transition-colors whitespace-nowrap"
                >
                  <ChevronsDownUp className="h-3.5 w-3.5" />
                  <span>طي</span>
                </button>
              </div>
            )}
          </div>

          {!effectiveActiveFloor || effectiveActiveFloor.spaces.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-800 bg-[#0b0f19]/50 py-8 px-4 text-center">
              <p className="text-sm font-medium text-slate-300">
                لا توجد فراغات في {effectiveActiveFloor?.name || 'هذا البناء'} بعد
              </p>
              <button
                type="button"
                onClick={() => addSpaceInsideBlock('office_dorm')}
                className="mt-3 inline-flex items-center gap-2 min-h-[44px] px-5 rounded-xl bg-emerald-600 text-sm font-bold text-white hover:bg-emerald-500 transition-colors"
              >
                <Plus className="h-4 w-4" />
                <span>إضافة أول فراغ</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {effectiveActiveFloor.spaces.map((sp) => (
                <SpaceEditorCard
                  key={sp.id}
                  space={sp}
                  unitPrices={unitPrices}
                  currency={currency}
                  defaultExpanded={sp.id === newlyAddedSpaceId}
                  autoScroll={sp.id === newlyAddedSpaceId}
                  onAutoScrollDone={() =>
                    setNewlyAddedSpaceId((cur) => (cur === sp.id ? null : cur))
                  }
                  expandSignal={expandSignal}
                  activeSpaceSignal={activeSpaceSignal}
                  onExpandSelf={() =>
                    setActiveSpaceSignal((prev) => ({ targetId: sp.id, seq: (prev?.seq || 0) + 1 }))
                  }
                  onChange={(next) => updateSpace(effectiveActiveFloor.id, next)}
                  onDuplicate={() => duplicateSpace(effectiveActiveFloor.id, sp)}
                  onDelete={() =>
                    onDeleteSpaceToTrash(effectiveActiveFloor.id, effectiveActiveFloor.name, sp)
                  }
                  mechanicsConfig={mechanicsConfig}
                  onExportMechanicsExcel={onExportMechanicsExcel}
                />
              ))}

              {/* Clean Single Bottom Add-Space Button */}
              <button
                type="button"
                onClick={() => addSpaceInsideBlock('office_dorm')}
                className="w-full inline-flex items-center justify-center gap-2 min-h-[46px] px-4 rounded-xl border border-dashed border-emerald-500/45 bg-emerald-500/[0.06] hover:bg-emerald-500/15 text-sm font-bold text-emerald-300 transition-colors"
              >
                <Plus className="h-4 w-4" />
                <span>إضافة فراغ جديد في {effectiveActiveFloor.name}</span>
              </button>
            </div>
          )}
        </div>

        {/* Collapsible Block-Level General Works Panel (Roof, Tiles, Tyrolean, Extra Items) */}
        <div className="rounded-xl bg-[#0b0f19]/60 border border-slate-800/90 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowGeneralWorks((v) => !v)}
            className="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-right hover:bg-slate-800/30 transition-colors"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <ShieldCheck className="h-4 w-4 text-cyan-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-sm font-bold text-slate-200">
                  أعمال السطح والواجهات وبنود الكتلة
                </div>
                <div className="text-[11px] text-slate-400 truncate mt-0.5">
                  {generalWorksSummaryText || 'عزل أسطح، قرميد، رشة تيرولية، وبنود إضافية (اختياري)'}
                </div>
              </div>
            </div>
            <span className="text-slate-400 shrink-0">
              {showGeneralWorks ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </span>
          </button>

          {showGeneralWorks && (
            <div className="border-t border-slate-800/80 p-3.5 sm:p-4 space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Roof Waterproofing (Optional: None / Auto / Manual + 4 Types) */}
            <div className="rounded-xl bg-[#0b0f19]/80 border border-slate-800 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold text-slate-200">
                  عزل أسطح{' '}
                  <span className="text-xs font-normal text-slate-500">(بالمتر المربع م²)</span>
                </span>
                <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#111827] border border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      updateGeneralWorks({
                        roofWaterproofingMode: 'none',
                        roofWaterproofingManual: 0,
                      });
                      setShowRoofOptions(false);
                    }}
                    className={`min-h-[34px] px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      gw.roofWaterproofingMode === 'none'
                        ? 'bg-rose-500/20 text-rose-300'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    بدون عزل
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      updateGeneralWorks({ roofWaterproofingMode: 'auto' });
                      if (!selectedRoofOpt) setShowRoofOptions(true);
                    }}
                    className={`min-h-[34px] px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      gw.roofWaterproofingMode === 'auto'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    تلقائي
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      updateGeneralWorks({
                        roofWaterproofingMode: 'manual',
                        roofWaterproofingManual:
                          gw.roofWaterproofingManual || gwCalc.autoRoofArea,
                      });
                      if (!selectedRoofOpt) setShowRoofOptions(true);
                    }}
                    className={`min-h-[34px] px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      gw.roofWaterproofingMode === 'manual'
                        ? 'bg-cyan-500/20 text-cyan-300'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    يدوي
                  </button>
                </div>
              </div>

              {/* Roof Waterproofing Options Trigger & Expandable List */}
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setShowRoofOptions((v) => !v)}
                  className={`w-full flex items-center justify-between gap-2.5 min-h-[46px] rounded-xl border px-3.5 py-2.5 text-right transition-colors ${
                    showRoofOptions
                      ? 'bg-emerald-500/10 border-emerald-500/50 text-slate-100'
                      : selectedRoofOpt && gw.roofWaterproofingMode !== 'none'
                      ? 'bg-[#111827] border-emerald-500/35 hover:border-emerald-400/60 text-slate-100'
                      : 'bg-[#111827] border-slate-700/80 hover:border-slate-600 text-slate-200'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-400">
                      <span>خيارات عزل السطح</span>
                    </div>
                    <div className="text-xs sm:text-sm font-medium text-slate-100 leading-snug break-words">
                      {selectedRoofOpt
                        ? selectedRoofOpt.label
                        : 'اضغط لاختيار نوع العزل المطلوب (4 أنواع متوفرة)'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {selectedRoofOpt && (
                      <span className="font-num rounded-lg bg-emerald-500/15 border border-emerald-500/30 px-2 py-1 text-[11px] font-bold text-emerald-300 whitespace-nowrap">
                        {formatNum(activeRoofUnitPrice)} {currency}/م²
                      </span>
                    )}
                    <span className="text-slate-400">
                      {showRoofOptions ? (
                        <ChevronUp className="h-4 w-4" />
                      ) : (
                        <ChevronDown className="h-4 w-4" />
                      )}
                    </span>
                  </div>
                </button>

                {showRoofOptions && (
                  <div className="rounded-xl bg-[#111827]/95 border border-emerald-500/30 p-2 space-y-1.5">
                    <div className="flex items-center justify-between px-1.5 py-1 text-[11px] text-slate-400">
                      <span>اختر نوع العزل (الحساب بالمتر المربع م²):</span>
                      <span className="font-num text-emerald-400">
                        {formatNum(
                          gw.roofWaterproofingMode === 'manual'
                            ? gw.roofWaterproofingManual
                            : gwCalc.autoRoofArea
                        )}{' '}
                        م²
                      </span>
                    </div>
                    {ROOF_WATERPROOFING_OPTIONS.map((opt) => {
                      const isSelected =
                        gw.roofWaterproofingType === opt.type &&
                        gw.roofWaterproofingMode !== 'none';
                      const optPrice =
                        typeof unitPrices?.[opt.boqKey] === 'number'
                          ? unitPrices[opt.boqKey]
                          : opt.defaultPrice;
                      return (
                        <button
                          key={opt.type}
                          type="button"
                          onClick={() => {
                            updateGeneralWorks({
                              roofWaterproofingType: opt.type,
                              roofWaterproofingMode:
                                gw.roofWaterproofingMode === 'none'
                                  ? 'auto'
                                  : gw.roofWaterproofingMode,
                            });
                            setShowRoofOptions(false);
                          }}
                          className={`w-full flex items-center justify-between gap-2.5 min-h-[48px] rounded-xl border px-3 py-2 text-right transition-colors ${
                            isSelected
                              ? 'bg-emerald-500/15 border-emerald-400/60 text-emerald-100'
                              : 'bg-[#0b0f19]/90 border-slate-800 hover:border-slate-600 text-slate-200'
                          }`}
                        >
                          <div className="flex items-start gap-2 min-w-0 flex-1">
                            <span
                              className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                                isSelected
                                  ? 'border-emerald-400 bg-emerald-500 text-slate-950'
                                  : 'border-slate-600 bg-transparent'
                              }`}
                            >
                              {isSelected && <CheckCircle2 className="h-3 w-3" />}
                            </span>
                            <span className="text-xs sm:text-sm font-medium leading-snug break-words">
                              {opt.label}
                            </span>
                          </div>
                          <span
                            className={`font-num shrink-0 rounded-lg px-2 py-1 text-xs font-bold whitespace-nowrap ${
                              isSelected
                                ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-400/40'
                                : 'bg-slate-800/90 text-cyan-300 border border-slate-700'
                            }`}
                          >
                            {formatNum(optPrice)} {currency} / م²
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {gw.roofWaterproofingMode === 'none' ? (
                <div className="flex flex-wrap items-center justify-between gap-2 min-h-[44px] rounded-xl bg-[#111827]/70 border border-dashed border-slate-800 px-3.5 py-2">
                  <span className="text-xs text-slate-500">
                    تم حذف / إلغاء عزل الأسطح لهذا البناء (0 م²)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      updateGeneralWorks({ roofWaterproofingMode: 'auto' });
                      if (!selectedRoofOpt) setShowRoofOptions(true);
                    }}
                    className="min-h-[34px] text-xs font-semibold text-emerald-400 hover:text-emerald-300 transition-colors"
                  >
                    تفعيل تلقائي
                  </button>
                </div>
              ) : gw.roofWaterproofingMode === 'auto' ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 min-h-[44px] rounded-xl bg-[#111827] border border-slate-800 px-3.5 py-2">
                    <span className="text-xs text-slate-400">مجموع أرضيات أعلى طابق بالكتلة</span>
                    <span className="font-num text-base font-bold text-emerald-400 shrink-0">
                      {formatNum(gwCalc.autoRoofArea)} م²
                    </span>
                  </div>
                  {gwCalc.roofWaterproofing > 0 && activeRoofUnitPrice > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-emerald-500/5 border border-emerald-500/20 px-3 py-1.5 text-[11px]">
                      <span className="text-slate-300">
                        التكلفة التقديرية ({formatNum(gwCalc.roofWaterproofing)} م² ×{' '}
                        {formatNum(activeRoofUnitPrice)} {currency})
                      </span>
                      <span className="font-num font-bold text-emerald-300">
                        {formatNum(gwCalc.roofWaterproofing * activeRoofUnitPrice)} {currency}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-end gap-3 text-xs">
                    <button
                      type="button"
                      onClick={() =>
                        updateGeneralWorks({
                          roofWaterproofingMode: 'manual',
                          roofWaterproofingManual: gwCalc.autoRoofArea,
                        })
                      }
                      className="min-h-[32px] text-cyan-400 hover:text-cyan-300 font-medium transition-colors"
                    >
                      تعديل القيمة يدوياً
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        updateGeneralWorks({
                          roofWaterproofingMode: 'none',
                          roofWaterproofingManual: 0,
                        });
                        setShowRoofOptions(false);
                      }}
                      className="min-h-[32px] inline-flex items-center gap-1 text-rose-400 hover:text-rose-300 font-medium transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>حذف العزل</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <NumericInput
                    label="مساحة عزل الأسطح (يدوي)"
                    value={gw.roofWaterproofingManual}
                    onChange={(v) => updateGeneralWorks({ roofWaterproofingManual: v })}
                    unit="م²"
                  />
                  {gwCalc.roofWaterproofing > 0 && activeRoofUnitPrice > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-cyan-500/5 border border-cyan-500/20 px-3 py-1.5 text-[11px]">
                      <span className="text-slate-300">
                        التكلفة التقديرية ({formatNum(gwCalc.roofWaterproofing)} م² ×{' '}
                        {formatNum(activeRoofUnitPrice)} {currency})
                      </span>
                      <span className="font-num font-bold text-cyan-300">
                        {formatNum(gwCalc.roofWaterproofing * activeRoofUnitPrice)} {currency}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        updateGeneralWorks({
                          roofWaterproofingMode: 'none',
                          roofWaterproofingManual: 0,
                        });
                        setShowRoofOptions(false);
                      }}
                      className="min-h-[32px] inline-flex items-center gap-1 text-xs text-rose-400 hover:text-rose-300 font-medium transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>حذف عزل الأسطح</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Roof Tiles */}
            <div className="rounded-xl bg-[#0b0f19]/80 border border-slate-800 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold text-slate-200">قرميد</span>
                <button
                  type="button"
                  onClick={() =>
                    updateGeneralWorks({
                      roofTilesArea:
                        gwCalc.roofWaterproofing > 0
                          ? gwCalc.roofWaterproofing
                          : gwCalc.autoRoofArea,
                    })
                  }
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-cyan-300 hover:text-cyan-200 transition-colors"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>
                    نسخ من مساحة السطح (
                    {formatNum(
                      gwCalc.roofWaterproofing > 0
                        ? gwCalc.roofWaterproofing
                        : gwCalc.autoRoofArea
                    )}{' '}
                    م²)
                  </span>
                </button>
              </div>
              <NumericInput
                label="مساحة القرميد"
                value={gw.roofTilesArea}
                onChange={(v) => updateGeneralWorks({ roofTilesArea: v })}
                unit="م²"
                accent="cyan"
              />
            </div>
          </div>

          {/* Tyrolean Exterior Plaster */}
          <div className="rounded-xl bg-[#0b0f19]/80 border border-slate-800 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h5 className="text-sm font-semibold text-slate-200">
                  رشة تيرولية (واجهات خارجية)
                </h5>
                <p className="text-xs text-slate-500">
                  أدخل الواجهات بشكل منفصل أو محيط البناء × مجموع ارتفاعات الطوابق
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 p-1 rounded-xl bg-[#111827] border border-slate-800">
                  <button
                    type="button"
                    onClick={() => updateGeneralWorks({ tyroleanMode: 'facades' })}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      gw.tyroleanMode === 'facades'
                        ? 'bg-cyan-500/20 text-cyan-300'
                        : 'text-slate-400'
                    }`}
                  >
                    واجهات منفصلة
                  </button>
                  <button
                    type="button"
                    onClick={() => updateGeneralWorks({ tyroleanMode: 'perimeter' })}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      gw.tyroleanMode === 'perimeter'
                        ? 'bg-cyan-500/20 text-cyan-300'
                        : 'text-slate-400'
                    }`}
                  >
                    محيط × ارتفاع
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    updateGeneralWorks({
                      deductExteriorOpenings: !gw.deductExteriorOpenings,
                    })
                  }
                  title="يخصم مجموع مساحات الشبابيك والأبواب الحديدية الخارجية في هذا البناء"
                  className={`min-h-[38px] px-3 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap ${
                    gw.deductExteriorOpenings
                      ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                      : 'bg-[#111827] border-slate-800 text-slate-400'
                  }`}
                >
                  خصم الفتحات الخارجية (-{formatNum(gwCalc.exteriorOpeningsArea)} م²)
                </button>
              </div>
            </div>

            {gw.tyroleanMode === 'facades' ? (
              <div className="space-y-2.5">
                {gw.facades.map((f, fIdx) => {
                  const isFacadeOpen = openFacadeId === f.id;
                  return (
                    <div
                      key={f.id}
                      className={`rounded-xl bg-[#0b0f19]/75 border transition-colors ${
                        isFacadeOpen ? 'border-cyan-500/45' : 'border-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 px-3 py-2">
                        <button
                          type="button"
                          onClick={() => setOpenFacadeId(isFacadeOpen ? null : f.id)}
                          className="flex flex-1 min-w-0 items-center justify-between gap-2 text-right"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#111827] border border-slate-800 text-cyan-300">
                              {isFacadeOpen ? (
                                <ChevronUp className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronDown className="h-3.5 w-3.5" />
                              )}
                            </span>
                            <span className="font-num text-xs font-bold text-slate-400 shrink-0">
                              #{fIdx + 1}
                            </span>
                            <span className="text-xs sm:text-sm font-bold text-slate-100 truncate">
                              {f.label.trim() || `واجهة ${fIdx + 1}`}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0 text-xs">
                            <span className="hidden sm:inline font-num text-slate-400">
                              {formatNum(f.length)}×{formatNum(f.height)}م
                            </span>
                            <span className="font-num font-semibold text-cyan-300">
                              {formatNum(f.length * f.height)} م²
                            </span>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => removeFacade(f.id)}
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-800 text-slate-400 hover:border-rose-500/40 hover:text-rose-400 transition-colors"
                          aria-label="حذف الواجهة"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {isFacadeOpen && (
                        <div className="border-t border-slate-800/80 p-3 grid grid-cols-2 sm:grid-cols-12 gap-2.5 items-end">
                          <div className="col-span-2 sm:col-span-6 flex flex-col gap-1">
                            <label className="text-[11px] text-slate-400">اسم الواجهة</label>
                            <input
                              type="text"
                              value={f.label}
                              onChange={(e) => updateFacade(f.id, { label: e.target.value })}
                              className="w-full min-h-[44px] rounded-xl bg-[#111827] border border-slate-700/80 px-3 text-sm text-slate-100 outline-none focus:border-cyan-400/70"
                            />
                          </div>
                          <NumericInput
                            label="طول الواجهة"
                            value={f.length}
                            onChange={(v) => updateFacade(f.id, { length: v })}
                            unit="م"
                            accent="cyan"
                            className="sm:col-span-3"
                          />
                          <NumericInput
                            label="الارتفاع"
                            value={f.height}
                            onChange={(v) => updateFacade(f.id, { height: v })}
                            unit="م"
                            accent="cyan"
                            className="sm:col-span-3"
                          />
                        </div>
                      )}
                    </div>
                  );
                })}

                <button
                  type="button"
                  onClick={addFacade}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl border border-dashed border-slate-700 text-xs font-semibold text-cyan-300 hover:border-cyan-400/60 transition-colors"
                >
                  <Plus className="h-4 w-4" />
                  <span>إضافة واجهة</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <NumericInput
                  label="محيط البناء الخارجي"
                  value={gw.perimeterLength}
                  onChange={(v) => updateGeneralWorks({ perimeterLength: v })}
                  unit="م"
                  accent="cyan"
                />
                <NumericInput
                  label="مجموع ارتفاعات الطوابق"
                  value={gw.totalFloorsHeight}
                  onChange={(v) => updateGeneralWorks({ totalFloorsHeight: v })}
                  unit="م"
                  accent="cyan"
                />
              </div>
            )}

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs pt-2 border-t border-slate-800/70">
              <span className="text-slate-400">
                الإجمالي:{' '}
                <strong className="font-num text-slate-200">
                  {formatNum(gwCalc.tyroleanGross)} م²
                </strong>
              </span>
              {gw.deductExteriorOpenings && (
                <span className="text-amber-400">
                  الخصم:{' '}
                  <strong className="font-num">-{formatNum(gwCalc.exteriorOpeningsArea)} م²</strong>
                </span>
              )}
              <span className="text-emerald-400 font-semibold">
                صافي الرشة التيرولية:{' '}
                <strong className="font-num text-sm">{formatNum(gwCalc.tyroleanNet)} م²</strong>
              </span>
            </div>
          </div>

          {/* Block-level Quick Contingency Items */}
          <CustomItemsSection
            items={gw.customItems}
            onChange={(next) => updateGeneralWorks({ customItems: next })}
            title="بنود سريعة للاحتياط على مستوى الكتلة"
          />
            </div>
          )}
        </div>

        {/* Live Collapsible Block Totals Summary */}
        {activeBlockBOQItems.length > 0 && (
          <div className="rounded-xl bg-[#0b0f19]/60 border border-slate-800/90 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowBlockSummary((v) => !v)}
              className="flex w-full items-center justify-between gap-2 px-4 py-3 text-right hover:bg-slate-800/30 transition-colors"
            >
              <div className="flex items-center gap-2">
                <Table2 className="h-4 w-4 text-emerald-400" />
                <span className="text-sm font-semibold text-slate-200">
                  ملخص كميات هذا البناء ({activeBlockBOQItems.length} بند)
                </span>
              </div>
              <span className="text-slate-400">
                {showBlockSummary ? (
                  <ChevronUp className="h-4 w-4" />
                ) : (
                  <ChevronDown className="h-4 w-4" />
                )}
              </span>
            </button>

            {showBlockSummary && (
              <div className="border-t border-slate-800/80 p-3.5 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2">
                {activeBlockBOQItems.map((it) => (
                  <div
                    key={it.key}
                    className="flex items-center justify-between gap-2 rounded-xl bg-[#111827] border border-slate-800 px-3 py-2 text-xs"
                  >
                    <span className="text-slate-400 truncate">{it.label}</span>
                    <span className="font-num font-bold text-emerald-400 shrink-0">
                      {it.val} <span className="text-[10px] text-slate-500">{it.unit}</span>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}



        {/* Block Engineering Cost & Works Recap + Per-Block Excel Export */}
        {activeBlockBOQItems.length > 0 && (
          <div className="rounded-xl bg-[#0b0f19]/70 border border-cyan-500/25 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs sm:text-sm font-bold text-cyan-300">
                خلاصة الكتلة الهندسية والتكلفة — {block.name || `البناء ${blockIndex + 1}`}
              </div>
              {onExportBlockExcel && (
                <button
                  type="button"
                  onClick={() => onExportBlockExcel(block)}
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-xs font-bold text-white transition-colors whitespace-nowrap"
                >
                  <img src="./excel-logo.png" alt="تصدير Excel" className="h-5 w-5 shrink-0 object-contain" />
                  <span>تصدير Excel لهذه الكتلة</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 text-xs">
              <div className="rounded-lg bg-[#111827] border border-slate-800 px-3 py-2">
                <span className="text-slate-400 block">عدد الطوابق</span>
                <span className="font-num text-sm font-bold text-slate-100">
                  {blockCostSummary.floorsCount}
                </span>
              </div>
              <div className="rounded-lg bg-[#111827] border border-slate-800 px-3 py-2">
                <span className="text-slate-400 block">مساحة الطابق</span>
                <span className="font-num text-sm font-bold text-slate-100">
                  {formatNum(blockCostSummary.singleFloorArea)} م²
                </span>
              </div>
              <div className="rounded-lg bg-[#111827] border border-slate-800 px-3 py-2">
                <span className="text-slate-400 block">المساحة الإجمالية</span>
                <span className="font-num text-sm font-bold text-emerald-400">
                  {formatNum(blockCostSummary.totalFloorArea)} م²
                </span>
              </div>
              <div className="rounded-lg bg-[#111827] border border-slate-800 px-3 py-2">
                <span className="text-slate-400 block">التكلفة الكلية</span>
                <span className="font-num text-sm font-bold text-cyan-300">
                  {formatNum(blockCostSummary.totalCost)} {currency}
                </span>
              </div>
              <div className="col-span-2 sm:col-span-1 rounded-lg bg-[#111827] border border-emerald-500/30 px-3 py-2">
                <span className="text-slate-400 block">تكلفة المتر المربع الواحد</span>
                <span className="font-num text-sm font-bold text-emerald-300">
                  {formatNum(blockCostSummary.costPerSqm)} {currency}/م²
                </span>
              </div>
            </div>

            <div className="rounded-lg bg-[#111827]/90 border border-slate-800/90 px-3 py-2.5 text-xs text-slate-300 leading-relaxed">
              <span className="font-bold text-emerald-400">الأعمال: </span>
              <span>{blockCostSummary.worksDescription}</span>
            </div>
          </div>
        )}

        {/* Clean Mobile-Friendly Block Action Footer */}
        <div className="pt-2 grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-center lg:justify-end gap-2.5">
          {onExportBlockExcel && (
            <button
              type="button"
              onClick={() => onExportBlockExcel(block)}
              className="inline-flex items-center justify-center gap-2 min-h-[46px] px-4 py-2.5 rounded-xl border border-cyan-500/45 bg-cyan-500/15 hover:bg-cyan-500/25 text-xs sm:text-sm font-bold text-cyan-200 transition-colors whitespace-nowrap"
            >
              <img src="./excel-logo.png" alt="تصدير Excel" className="h-5 w-5 shrink-0 object-contain" />
              <span>تصدير Excel للكتلة</span>
            </button>
          )}
          <button
            type="button"
            onClick={onCloseOnly}
            className="inline-flex items-center justify-center gap-1.5 min-h-[46px] px-4 py-2.5 rounded-xl border border-slate-700 bg-[#0b0f19] hover:border-emerald-500/40 hover:text-emerald-300 text-xs sm:text-sm font-semibold text-slate-300 transition-colors whitespace-nowrap"
          >
            <Minimize2 className="h-4 w-4" />
            <span>إغلاق وطي البناء</span>
          </button>
          <button
            type="button"
            onClick={onFinishAndAddNew}
            className="inline-flex items-center justify-center gap-2 min-h-[46px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs sm:text-sm font-bold text-white shadow-[0_0_20px_-6px_rgba(16,185,129,0.6)] transition-all active:scale-[0.99] whitespace-nowrap"
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>إغلاق البناء وفتح بناء جديد</span>
          </button>
          {onCloseProjectAndViewSummary && (
            <button
              type="button"
              onClick={onCloseProjectAndViewSummary}
              className="sm:col-span-2 lg:col-span-1 inline-flex items-center justify-center gap-2 min-h-[46px] px-4 py-2.5 rounded-xl border border-cyan-400/50 bg-cyan-500/15 hover:bg-cyan-500/25 text-xs sm:text-sm font-bold text-cyan-200 transition-colors whitespace-nowrap"
            >
              <Table2 className="h-4 w-4" />
              <span>
                إغلاق المشروع{projectName?.trim() ? `: ${projectName.trim()}` : ''} وعرض الملخص
              </span>
            </button>
          )}
        </div>
      </div>
    </section>
  );
};
