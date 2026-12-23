import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  DoorOpen,
  Grid2x2,
  Hammer,
  History,
  Layers,
  Minus,
  Package,
  Plus,
  RotateCcw,
  Search,
  Shield,
  SlidersHorizontal,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { VoiceDictationControls } from './VoiceDictationControls';
import {
  CeilingType,
  DoorEntry,
  DoorType,
  MasonryEntry,
  PlasterRepairEntry,
  PrefabSupplySelection,
  Space,
  SpaceType,
  WindowEntry,
  WindowType,
} from '../types/boq';
import {
  applySnapshotToSpace,
  applySpaceTypePreset,
  buildSpaceDimensionSnapshot,
  calcAutoMarbleThresholdLength,
  calcAutoSkirtingLength,
  calcAutoStairSkirtingLength,
  calcMasonryArea,
  calcPlasterRepairEntryArea,
  calculateSpace,
  calculateSpaceBefore,
  calculateSpaceCurrent,
  CEILING_TYPE_LABELS,
  createEmptyMasonry,
  createId,
  DEFAULT_FALSE_CEILING_DROP_M,
  DEFAULT_SUB_WALL_HEIGHT_M,
  DOOR_TYPE_LABELS,
  formatNum,
  getEffectivePlasterRepairSingleArea,
  getMasonryWalls,
  getPrefabSupplyOption,
  getRoomMetrics,
  getSpacePrefabSelections,
  getSpaceWallPerimeter,
  hasSpaceDimensionDiff,
  isBathroomSpaceType,
  isCeramicFloorMandatorySpaceType,
  PREFAB_SUPPLY_CATEGORY_LABELS,
  PREFAB_SUPPLY_OPTIONS,
  PrefabSupplyCategory,
  PrefabSupplyOption,
  resolveDefaultSkirtingEnabled,
  resolveEffectiveSubRooms,
  round2,
  safeNum,
  SPACE_TYPE_META,
  STANDARD_BOQ_COLUMNS,
  syncBathroomAluminumDoors,
  WINDOW_TYPE_LABELS,
} from '../utils/calculations';
import { isSubSpaceRoom } from '../utils/wallMergeEngine';
import { getSpaceUiResume, updateSpaceUiResume } from '../services/sessionResumeService';
import { CustomItemsSection } from './CustomItemsSection';
import { FieldPhotosSection } from './FieldPhotosSection';
import { NumericInput } from './NumericInput';
import { SidesSumHelper } from './SidesSumHelper';
import { SpaceMechanicsPanel } from './SpaceMechanicsPanel';
import { createDefaultMechanicsConfig } from '../utils/mechanicsDefaults';
import { calculateSpaceMechanics } from '../utils/spaceMechanics';
import type { MechanicsConfig } from '../types/mechanics';

interface SpaceEditorCardProps {
  space: Space;
  unitPrices?: Record<string, number>;
  currency?: string;
  defaultExpanded?: boolean;
  expandSignal?: { value: boolean; seq: number } | null;
  activeSpaceSignal?: { targetId: string | null; seq: number } | null;
  autoScroll?: boolean;
  onAutoScrollDone?: () => void;
  onExpandSelf?: () => void;
  onChange: (updated: Space) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  mechanicsConfig?: MechanicsConfig;
  onExportMechanicsExcel?: () => void;
}

const SPACE_TYPE_LIST: SpaceType[] = [
  'office_dorm',
  'bathrooms',
  'prefab_dorm',
  'buffet_kitchen',
  'corridor',
  'staircase',
  'custom',
];

const CEILING_LIST: CeilingType[] = [
  'none',
  'paint',
  'plaster',
  'plaster_and_paint',
  'ceramic',
  'tiles_60x60',
  'gypsum',
  'gypsum_and_paint',
];

export const SpaceEditorCard: React.FC<SpaceEditorCardProps> = ({
  space,
  unitPrices,
  currency = 'USD',
  defaultExpanded = false,
  expandSignal = null,
  activeSpaceSignal = null,
  autoScroll = false,
  onAutoScrollDone,
  onExpandSelf,
  onChange,
  onDuplicate,
  onDelete,
  mechanicsConfig,
  onExportMechanicsExcel,
}) => {
  const [initialUi] = useState(() => getSpaceUiResume(space.id));
  const [expanded, setExpanded] = useState(() =>
    initialUi.expanded !== undefined ? initialUi.expanded : defaultExpanded
  );
  const [activeSection, setActiveSection] = useState<
    'finishes' | 'mechanics' | 'openings' | 'masonry' | 'extra'
  >(() => initialUi.activeSection || 'finishes');
  const [sinkManuallyShown, setSinkManuallyShown] = useState(() =>
    initialUi.sinkManuallyShown !== undefined
      ? initialUi.sinkManuallyShown
      : space.sinkLength > 0
  );
  const [showPrefabOptions, setShowPrefabOptions] = useState(
    () =>
      (space.spaceType === 'prefab_dorm' || space.spaceType === 'prefab_bathrooms') &&
      getSpacePrefabSelections(space).length === 0 &&
      safeNum(space.prefabTransportCost) === 0
  );
  const [prefabCategoryFilter, setPrefabCategoryFilter] = useState<
    'all' | PrefabSupplyCategory
  >('all');
  const [prefabSearch, setPrefabSearch] = useState('');
  const [openSubRoomId, setOpenSubRoomId] = useState<string | null>(null);
  const [openDoorId, setOpenDoorId] = useState<string | null>(null);
  const [openWindowId, setOpenWindowId] = useState<string | null>(null);
  const [subPerimeterManuallyShown, setSubPerimeterManuallyShown] = useState(false);
  const [showApAdvanced, setShowApAdvanced] = useState(() =>
    Boolean(space.plasterAboveFalseCeiling || safeNum(space.subMasonryLengthM) > 0)
  );
  const [showCompareDetails, setShowCompareDetails] = useState(false);
  const cardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    updateSpaceUiResume(space.id, {
      expanded,
      activeSection,
      sinkManuallyShown,
    });
  }, [space.id, expanded, activeSection, sinkManuallyShown]);

  const hasMasonryData =
    getMasonryWalls(space, 'block20').some((w) => calcMasonryArea(w) > 0) ||
    getMasonryWalls(space, 'block15').some((w) => calcMasonryArea(w) > 0) ||
    getMasonryWalls(space, 'block10').some((w) => calcMasonryArea(w) > 0) ||
    calcMasonryArea(space.demolition) > 0 ||
    safeNum(space.extraPlaster) > 0 ||
    safeNum(space.subMasonryLengthM) > 0;
  const openingsCount = space.doors.length + space.windows.length;
  const photosCount = space.photos?.length || 0;
  const extraCount = space.customItems.length + (space.note.trim() ? 1 : 0) + photosCount;

  useEffect(() => {
    if (expandSignal) {
      setExpanded(expandSignal.value);
    }
  }, [expandSignal]);

  useEffect(() => {
    if (activeSpaceSignal) {
      setExpanded(space.id === activeSpaceSignal.targetId);
    }
  }, [activeSpaceSignal, space.id]);

  const onAutoScrollDoneRef = useRef(onAutoScrollDone);
  onAutoScrollDoneRef.current = onAutoScrollDone;

  useEffect(() => {
    if (!autoScroll) return;
    let raf1 = 0;
    let raf2 = 0;
    const timerId = window.setTimeout(() => {
      raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => {
          const el = cardRef.current;
          if (el) {
            const scrollContainer = el.closest('.app-scroll-area') as HTMLElement | null;
            if (scrollContainer) {
              const containerRect = scrollContainer.getBoundingClientRect();
              const elRect = el.getBoundingClientRect();
              const targetTop = Math.max(
                0,
                elRect.top - containerRect.top + scrollContainer.scrollTop - 12
              );
              scrollContainer.scrollTo({ top: targetTop, behavior: 'smooth' });
            } else {
              const headerEl = document.querySelector('header');
              const headerH = headerEl ? headerEl.getBoundingClientRect().height : 72;
              const targetTop = Math.max(
                0,
                el.getBoundingClientRect().top + window.scrollY - headerH - 12
              );
              window.scrollTo({ top: targetTop, behavior: 'smooth' });
            }
          }
          onAutoScrollDoneRef.current?.();
        });
      });
    }, 60);
    return () => {
      window.clearTimeout(timerId);
      if (raf1) window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    };
  }, [autoScroll]);

  const calc = calculateSpace(space);
  const mult = calc.multiplier;
  const effectiveMechanicsConfig = mechanicsConfig || createDefaultMechanicsConfig();
  const mepSummary = calculateSpaceMechanics(
    space,
    calc.singleFloorArea,
    safeNum(space.height) > 0 ? safeNum(space.height) : 3,
    effectiveMechanicsConfig
  );
  const prefabSelections = getSpacePrefabSelections(space);
  const legacyTransportCost = safeNum(space.prefabTransportCost);
  const totalPerUnitTransportSingle = prefabSelections.reduce(
    (sum, sel) => sum + Math.max(0, Math.floor(safeNum(sel.count))) * safeNum(sel.transportCost),
    0
  );
  const totalBatchTransportSingle = totalPerUnitTransportSingle + legacyTransportCost;
  const totalBatchTransportGrand = totalBatchTransportSingle * mult;
  const isPrefabSupply = prefabSelections.length > 0 || totalBatchTransportSingle > 0;
  const isBath = isBathroomSpaceType(space.spaceType);
  const metrics = calc.metrics ?? getRoomMetrics(space);
  const isAreaPerimeter = metrics.isAreaPerimeter && !isPrefabSupply;
  const showSubPerimeterSection =
    isBath ||
    isSubSpaceRoom(space) ||
    safeNum(space.subPerimeterM) > 0 ||
    subPerimeterManuallyShown;
  const resolvedSubRooms =
    isBath && !isPrefabSupply && !isAreaPerimeter ? resolveEffectiveSubRooms(space.subRooms) : [];

  const getPrefabOptionPrice = (opt: PrefabSupplyOption): number => {
    const custom = unitPrices?.[opt.boqKey];
    return typeof custom === 'number' && Number.isFinite(custom) ? custom : opt.defaultPrice;
  };
  const totalPrefabUnitsCount = prefabSelections.reduce(
    (sum, sel) => sum + Math.max(0, Math.floor(safeNum(sel.count))),
    0
  );
  const totalPrefabUnitsPrice = prefabSelections.reduce((sum, sel) => {
    const opt = getPrefabSupplyOption(sel.optionId);
    const cnt = Math.max(0, Math.floor(safeNum(sel.count)));
    return sum + (opt ? getPrefabOptionPrice(opt) * cnt : 0);
  }, 0);
  const totalBatchCostSingle = totalPrefabUnitsPrice + totalBatchTransportSingle;
  const totalBatchCostGrand = totalBatchCostSingle * mult;

  const filteredPrefabOptions = PREFAB_SUPPLY_OPTIONS.filter((opt) => {
    if (prefabCategoryFilter !== 'all' && opt.category !== prefabCategoryFilter) {
      return false;
    }
    const q = prefabSearch.trim().toLowerCase();
    if (!q) return true;
    const dims = `${opt.length}×${opt.width} ${opt.length}*${opt.width} ${opt.length} ${opt.width}`;
    return (
      opt.label.toLowerCase().includes(q) ||
      dims.toLowerCase().includes(q) ||
      String(opt.defaultPrice).includes(q)
    );
  });

  const isSkirtingOn =
    space.skirtingEnabled ?? resolveDefaultSkirtingEnabled(space.spaceType);
  const autoSkirtingVal = round2(calcAutoSkirtingLength(space));
  const displaySkirtingVal =
    space.skirtingMode === 'manual' ? safeNum(space.skirtingLength) : autoSkirtingVal;

  const isThresholdOn = space.marbleThresholdEnabled ?? true;
  const autoThresholdVal = round2(calcAutoMarbleThresholdLength(space));
  const displayThresholdVal =
    space.marbleThresholdMode === 'manual'
      ? safeNum(space.marbleThresholdLength)
      : autoThresholdVal;

  const isStairSkirtingOn =
    space.spaceType === 'staircase' && space.stairSkirtingEnabled !== false;
  const autoStairSkirtingVal = round2(calcAutoStairSkirtingLength(space));
  const displayStairSkirtingVal =
    space.stairSkirtingMode === 'manual'
      ? safeNum(space.stairSkirtingLength)
      : autoStairSkirtingVal;

  const isPlasterRepairOn = Boolean(space.plasterRepairEnabled);
  const plasterRepairEntries: PlasterRepairEntry[] =
    Array.isArray(space.plasterRepairEntries) && space.plasterRepairEntries.length > 0
      ? space.plasterRepairEntries
      : (() => {
          const legacyMode = space.plasterRepairMode || 'percent';
          const out: PlasterRepairEntry[] = [];
          if (legacyMode === 'percent' || legacyMode === 'both') {
            out.push({
              id: 'pr-legacy-pct',
              mode: 'percent',
              percent:
                space.plasterRepairPercent === undefined
                  ? 20
                  : Math.min(100, Math.max(0, safeNum(space.plasterRepairPercent))),
              length: 0,
              height: 0,
              directArea: 0,
            });
          }
          if (legacyMode === 'area' || legacyMode === 'both') {
            out.push({
              id: 'pr-legacy-area',
              mode: 'direct',
              percent: 0,
              length: 0,
              height: 0,
              directArea: safeNum(space.plasterRepairArea),
            });
          }
          return out.length > 0
            ? out
            : [{ id: 'pr-init', mode: 'percent', percent: 20, length: 0, height: 0, directArea: 0 }];
        })();
  const plasterRepairGrandTotal =
    getEffectivePlasterRepairSingleArea(space, calc.singleNetWallArea) * mult;

  const update = (patch: Partial<Space>) => {
    onChange({ ...space, ...patch });
  };

  const handleMeasurementModeChange = (nextMode: 'dimensions' | 'area_perimeter') => {
    if (nextMode === 'dimensions') {
      if (space.measurementMode === 'area_perimeter') {
        update({ measurementMode: 'dimensions' });
      }
      return;
    }
    if (space.measurementMode === 'area_perimeter') return;
    const patch: Partial<Space> = { measurementMode: 'area_perimeter' };
    const curL = safeNum(space.length);
    const curW = safeNum(space.width);
    if (space.areaM2 === undefined && curL > 0 && curW > 0) {
      patch.areaM2 = round2(curL * curW);
    }
    if (
      space.mainPerimeterM === undefined &&
      space.perimeterM === undefined &&
      (curL > 0 || curW > 0)
    ) {
      patch.mainPerimeterM = round2(getSpaceWallPerimeter(space.spaceType, curL, curW));
    }
    if (space.hasFalseCeiling === undefined) {
      patch.hasFalseCeiling = space.ceilingType === 'tiles_60x60';
    }
    if (space.ceilingDropM === undefined) {
      patch.ceilingDropM = DEFAULT_FALSE_CEILING_DROP_M;
    }
    if (space.subWallHeightM === undefined) {
      patch.subWallHeightM = DEFAULT_SUB_WALL_HEIGHT_M;
    }
    if (
      space.subPerimeterM === undefined &&
      isBath &&
      space.subRooms.some((sr) => safeNum(sr.length) > 0 || safeNum(sr.width) > 0)
    ) {
      const resolved = resolveEffectiveSubRooms(space.subRooms);
      const subPerimSum = resolved.reduce((acc, sr) => acc + 2 * (sr.length + sr.width), 0);
      if (subPerimSum > 0) {
        patch.subPerimeterM = round2(subPerimSum);
        patch.subPerimeterMode = 'faces';
      }
    }
    update(patch);
  };

  const handleToggleFalseCeiling = () => {
    const nextOn = !metrics.hasFalseCeiling;
    const patch: Partial<Space> = {
      hasFalseCeiling: nextOn,
      ceilingDropM: space.ceilingDropM ?? DEFAULT_FALSE_CEILING_DROP_M,
    };
    if (nextOn && (space.ceilingType === 'none' || space.ceilingType === 'paint')) {
      patch.ceilingType = 'tiles_60x60';
    } else if (!nextOn && space.ceilingType === 'tiles_60x60') {
      patch.ceilingType = 'none';
    }
    update(patch);
  };

  const isAutoGeneratedPrefabName = (currentName: string): boolean => {
    const trimmed = currentName.trim();
    if (!trimmed) return true;
    if (trimmed === SPACE_TYPE_META.prefab_dorm.label || trimmed === SPACE_TYPE_META.prefab_bathrooms.label) {
      return true;
    }
    if (trimmed.startsWith('دفعة مسبق صنع')) return true;
    return PREFAB_SUPPLY_OPTIONS.some((o) => o.label === trimmed);
  };

  const applyPrefabBatchUpdate = (
    nextSelectionsRaw: PrefabSupplySelection[],
    nextLegacyTransport = legacyTransportCost
  ) => {
    const cleaned = nextSelectionsRaw
      .map((s) => ({
        optionId: s.optionId,
        count: Math.max(0, Math.floor(safeNum(s.count))),
        transportCost: safeNum(s.transportCost),
      }))
      .filter((s) => s.count > 0 && Boolean(getPrefabSupplyOption(s.optionId)));

    const totalUnits = cleaned.reduce((sum, s) => sum + s.count, 0);
    const totalPerUnitTrans = cleaned.reduce(
      (sum, s) => sum + s.count * safeNum(s.transportCost),
      0
    );
    const hasSupply =
      cleaned.length > 0 || totalPerUnitTrans + safeNum(nextLegacyTransport) > 0;
    const singleOpt = cleaned.length === 1 ? getPrefabSupplyOption(cleaned[0].optionId) : undefined;

    let nextName = space.name;
    if (isAutoGeneratedPrefabName(space.name)) {
      if (singleOpt) {
        nextName = singleOpt.label;
      } else if (cleaned.length > 1) {
        nextName = `دفعة مسبق صنع (${totalUnits} وحدة)`;
      } else {
        nextName = SPACE_TYPE_META[space.spaceType].label;
      }
    }

    onChange({
      ...space,
      spaceType: space.spaceType === 'prefab_bathrooms' ? 'prefab_bathrooms' : 'prefab_dorm',
      prefabOptionId: singleOpt ? singleOpt.id : undefined,
      prefabSelections: cleaned,
      prefabTransportCost: safeNum(nextLegacyTransport),
      name: nextName,
      length: singleOpt ? singleOpt.length : 0,
      width: singleOpt ? singleOpt.width : 0,
      height: space.height > 0 ? space.height : 2.6,
      ...(hasSupply
        ? {
            subRooms: [],
            doors: [],
            windows: [],
            floorGrinding: false,
            floorCeramic: false,
            floorTiles: false,
            floorGranite: false,
            wallPaint: false,
            wallCeramic: false,
            wallFullPlaster: false,
            plasterRepairEnabled: false,
            skirtingEnabled: false,
            marbleThresholdEnabled: false,
            ceilingType: 'none' as const,
          }
        : {}),
    });
  };

  const handleSelectSpaceType = (nextType: SpaceType) => {
    const nextSpace = applySpaceTypePreset(space, nextType);
    const autoName = SPACE_TYPE_META[nextType].label;
    const keepExistingName =
      (nextType === 'prefab_dorm' || nextType === 'prefab_bathrooms') &&
      getSpacePrefabSelections(nextSpace).length > 0;
    onChange({
      ...nextSpace,
      name: keepExistingName ? space.name || autoName : autoName,
    });
    if (nextType === 'prefab_dorm' || nextType === 'prefab_bathrooms') {
      setShowPrefabOptions(true);
    } else {
      setShowPrefabOptions(false);
    }
  };

  const handleAddOrIncrementPrefabOption = (opt: PrefabSupplyOption) => {
    const existing = prefabSelections.find((s) => s.optionId === opt.id);
    if (existing) {
      applyPrefabBatchUpdate(
        prefabSelections.map((s) =>
          s.optionId === opt.id ? { ...s, count: s.count + 1 } : s
        )
      );
    } else {
      applyPrefabBatchUpdate([
        ...prefabSelections,
        { optionId: opt.id, count: 1, transportCost: 0 },
      ]);
    }
  };

  const handleSetPrefabItemCount = (optionId: string, nextCount: number) => {
    const safeCnt = Math.max(0, Math.floor(safeNum(nextCount)));
    if (safeCnt <= 0) {
      applyPrefabBatchUpdate(prefabSelections.filter((s) => s.optionId !== optionId));
      return;
    }
    applyPrefabBatchUpdate(
      prefabSelections.map((s) =>
        s.optionId === optionId ? { ...s, count: safeCnt } : s
      )
    );
  };

  const handleSetPrefabItemTransport = (optionId: string, nextTransportCost: number) => {
    const safeTrans = safeNum(nextTransportCost);
    const existing = prefabSelections.find((s) => s.optionId === optionId);
    if (existing) {
      applyPrefabBatchUpdate(
        prefabSelections.map((s) =>
          s.optionId === optionId ? { ...s, transportCost: safeTrans } : s
        ),
        0
      );
    } else {
      applyPrefabBatchUpdate(
        [...prefabSelections, { optionId, count: 1, transportCost: safeTrans }],
        0
      );
    }
  };

  const handleRemovePrefabItem = (optionId: string) => {
    applyPrefabBatchUpdate(prefabSelections.filter((s) => s.optionId !== optionId));
  };

  const handleClearPrefabSupply = () => {
    const restored = applySpaceTypePreset(
      {
        ...space,
        prefabOptionId: undefined,
        prefabSelections: undefined,
        prefabTransportCost: undefined,
      },
      space.spaceType
    );
    onChange({
      ...restored,
      name: SPACE_TYPE_META[space.spaceType].label,
    });
    setShowPrefabOptions(false);
  };

  // Sub-rooms (0 to 6) for bathrooms & prefab bathrooms
  const setSubRoomsCount = (count: number) => {
    const safeCount = Math.max(0, Math.min(6, Math.floor(count)));
    const oldCount = space.subRooms.length;
    if (safeCount === oldCount) return;

    let nextSubRooms = space.subRooms;
    let newlyCreatedSubId: string | null = null;
    if (safeCount < oldCount) {
      nextSubRooms = space.subRooms.slice(0, safeCount);
    } else {
      nextSubRooms = [...space.subRooms];
      for (let i = oldCount + 1; i <= safeCount; i++) {
        const subId = createId('sub');
        newlyCreatedSubId = subId;
        nextSubRooms.push({
          id: subId,
          label: `فراغ فرعي ${i}`,
          length: 0,
          width: 0,
          height: 2,
        });
      }
    }

    if (newlyCreatedSubId) {
      setOpenSubRoomId(newlyCreatedSubId);
    } else if (openSubRoomId && !nextSubRooms.some((sr) => sr.id === openSubRoomId)) {
      setOpenSubRoomId(null);
    }

    update({
      subRooms: nextSubRooms,
      doors: syncBathroomAluminumDoors(space.doors, oldCount, safeCount),
    });
  };

  const addSubRoom = () => {
    setSubRoomsCount(space.subRooms.length + 1);
  };

  const updateSubRoom = (
    id: string,
    patch: Partial<{ label: string; length: number; width: number; height: number }>
  ) => {
    update({
      subRooms: space.subRooms.map((sr) => (sr.id === id ? { ...sr, ...patch } : sr)),
    });
  };

  const removeSubRoom = (id: string) => {
    const oldCount = space.subRooms.length;
    const nextSubRooms = space.subRooms.filter((sr) => sr.id !== id);
    if (openSubRoomId === id) {
      setOpenSubRoomId(null);
    }
    update({
      subRooms: nextSubRooms,
      doors: syncBathroomAluminumDoors(space.doors, oldCount, nextSubRooms.length),
    });
  };

  const bathAlumDoor = isBath
    ? space.doors.find((d) => d.type === 'aluminum') || null
    : null;
  const bathAlumWidth =
    bathAlumDoor && safeNum(bathAlumDoor.width) > 0 ? safeNum(bathAlumDoor.width) : 0.8;
  const bathAlumHeight = bathAlumDoor ? safeNum(bathAlumDoor.height) : 2;
  const bathAlumCount = bathAlumDoor
    ? safeNum(bathAlumDoor.count)
    : space.subRooms.length;

  const handleBathAlumHeightChange = (nextHeight: number) => {
    if (bathAlumDoor) {
      update({
        doors: space.doors.map((d) =>
          d.id === bathAlumDoor.id
            ? {
                ...d,
                width: safeNum(d.width) > 0 ? d.width : 0.8,
                height: nextHeight,
                count: safeNum(d.count) > 0 ? d.count : space.subRooms.length,
              }
            : d
        ),
      });
      return;
    }

    const synced = syncBathroomAluminumDoors(
      space.doors,
      space.subRooms.length,
      space.subRooms.length
    );
    const hasAlum = synced.some((d) => d.type === 'aluminum');
    if (hasAlum) {
      update({
        doors: synced.map((d) =>
          d.type === 'aluminum' ? { ...d, height: nextHeight } : d
        ),
      });
    } else {
      update({
        doors: [
          ...synced,
          {
            id: createId('dr'),
            type: 'aluminum',
            width: 0.8,
            height: nextHeight,
            count: space.subRooms.length,
            hasIronGrille: false,
          },
        ],
      });
    }
  };

  // Doors (ordered sequentially from top to bottom: #1, #2, #3...)
  const addDoor = () => {
    const entry: DoorEntry = {
      id: createId('dr'),
      type: isBath ? 'aluminum' : 'wood',
      width: isBath ? 0.8 : 1.0,
      height: 2.0,
      count: isBath ? Math.max(1, space.subRooms.length) : 1,
      hasIronGrille: false,
    };
    update({ doors: [...space.doors, entry] });
    setOpenDoorId(entry.id);
  };

  const updateDoor = (id: string, patch: Partial<DoorEntry>) => {
    update({
      doors: space.doors.map((d) => {
        if (d.id !== id) return d;
        const next: DoorEntry = { ...d, ...patch };
        // In bathrooms / prefab bathrooms, switching a door to aluminum (supply or maintenance)
        // automatically sets its width (0.8m), height (2m if unset), and count to match sub-rooms
        if (
          isBath &&
          patch.type &&
          patch.type !== d.type &&
          (patch.type === 'aluminum' || patch.type === 'maint_aluminum')
        ) {
          if (space.subRooms.length > 0) {
            next.count = space.subRooms.length;
          }
          if (d.type === 'wood' && safeNum(d.width) === 1) {
            next.width = 0.8;
          }
          if (safeNum(next.height) <= 0) {
            next.height = 2;
          }
        }
        return next;
      }),
    });
  };

  const removeDoor = (id: string) => {
    update({ doors: space.doors.filter((d) => d.id !== id) });
    if (openDoorId === id) {
      setOpenDoorId(null);
    }
  };

  // Windows (ordered sequentially from top to bottom: #1, #2, #3...)
  const addWindow = () => {
    const entry: WindowEntry = {
      id: createId('wn'),
      type: 'aluminum',
      width: 1.5,
      height: 1.2,
      count: 1,
      hasIronGrille: false,
      hasMarbleSill: false,
    };
    update({ windows: [...space.windows, entry] });
    setOpenWindowId(entry.id);
  };

  const addIronGrille = () => {
    const entry: WindowEntry = {
      id: createId('ig'),
      type: 'iron_grille',
      width: 0,
      height: 0,
      count: 1,
      hasIronGrille: false,
      hasMarbleSill: false,
      ironGrilleAreaM2: 0,
    };
    update({ windows: [...space.windows, entry] });
    setOpenWindowId(entry.id);
  };

  const addMaintIronGrille = () => {
    const entry: WindowEntry = {
      id: createId('igm'),
      type: 'maint_iron_grille',
      width: 1.5,
      height: 1.2,
      count: 1,
      hasIronGrille: false,
      hasMarbleSill: false,
    };
    update({ windows: [...space.windows, entry] });
    setOpenWindowId(entry.id);
  };

  const updateWindow = (id: string, patch: Partial<WindowEntry>) => {
    update({ windows: space.windows.map((w) => (w.id === id ? { ...w, ...patch } : w)) });
  };

  const removeWindow = (id: string) => {
    update({ windows: space.windows.filter((w) => w.id !== id) });
    if (openWindowId === id) {
      setOpenWindowId(null);
    }
  };

  // Multi-entry Plaster Repairs helpers
  const savePlasterRepairs = (next: PlasterRepairEntry[]) => {
    update({
      plasterRepairEnabled: true,
      plasterRepairEntries: next,
    });
  };
  const addPlasterRepairEntry = (mode: PlasterRepairEntry['mode'] = 'dims') => {
    const base =
      Array.isArray(space.plasterRepairEntries) && space.plasterRepairEntries.length > 0
        ? space.plasterRepairEntries
        : plasterRepairEntries;
    savePlasterRepairs([
      {
        id: createId('pr'),
        mode,
        percent: mode === 'percent' ? 20 : 0,
        length: 0,
        height: 0,
        directArea: 0,
      },
      ...base,
    ]);
  };
  const updatePlasterRepairEntry = (id: string, patch: Partial<PlasterRepairEntry>) => {
    const base =
      Array.isArray(space.plasterRepairEntries) && space.plasterRepairEntries.length > 0
        ? space.plasterRepairEntries
        : plasterRepairEntries;
    savePlasterRepairs(base.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  };
  const removePlasterRepairEntry = (id: string) => {
    const base =
      Array.isArray(space.plasterRepairEntries) && space.plasterRepairEntries.length > 0
        ? space.plasterRepairEntries
        : plasterRepairEntries;
    const next = base.filter((e) => e.id !== id);
    if (next.length === 0) {
      update({
        plasterRepairEnabled: false,
        plasterRepairEntries: [],
        plasterRepairPercent: 0,
        plasterRepairArea: 0,
      });
    } else {
      savePlasterRepairs(next);
    }
  };

  const renderPlasterRepairsPanel = () => (
    <div className="rounded-xl bg-amber-500/5 border border-amber-500/35 p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0">
          <span className="text-xs font-bold text-amber-300 block">
            إصلاحات طينة ({plasterRepairEntries.length}{' '}
            {plasterRepairEntries.length === 1 ? 'إصلاح' : 'إصلاحات متعددة'})
          </span>
          <span className="text-[11px] text-slate-400">
            مساحة جدران الفراغ الصافية:{' '}
            <strong className="font-num text-slate-200">
              {formatNum(calc.singleNetWallArea * mult)} م²
            </strong>
            {mult > 1 ? ` (${formatNum(calc.singleNetWallArea)} م² × ${mult})` : ''}
          </span>
        </div>

        <button
          type="button"
          onClick={() => addPlasterRepairEntry('both')}
          className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg border border-amber-500/50 bg-amber-500/15 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 transition-colors whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>تفعيل تعدد: إضافة إصلاح رقم {plasterRepairEntries.length + 1}</span>
        </button>
      </div>

      <div className="space-y-2.5">
        {plasterRepairEntries.map((entry, idx) => {
          const pctAreaSingle =
            calc.singleNetWallArea * (Math.min(100, Math.max(0, safeNum(entry.percent))) / 100);
          const dimsAreaSingle = safeNum(entry.length) * safeNum(entry.height);
          const entrySingleArea = calcPlasterRepairEntryArea(entry, calc.singleNetWallArea);
          const entryTotalArea = entrySingleArea * mult;
          const showPercent = entry.mode === 'percent' || entry.mode === 'both';
          const showDims = entry.mode === 'dims' || entry.mode === 'both';

          const repairNum = plasterRepairEntries.length - idx;
          const isNewest = plasterRepairEntries.length > 1 && idx === 0;
          return (
            <div
              key={entry.id}
              className={`rounded-xl bg-[#0b0f19]/90 border p-3 space-y-2.5 transition-colors ${
                isNewest ? 'border-amber-400/60' : 'border-slate-800'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-num text-xs font-bold text-amber-300">
                    إصلاح رقم {repairNum}
                  </span>
                  {isNewest && (
                    <span className="text-[11px] font-semibold text-amber-200/90">· جديد</span>
                  )}
                  <div className="flex flex-wrap items-center gap-0.5 p-0.5 rounded-lg bg-[#111827] border border-slate-800">
                    {(
                      [
                        { id: 'percent', label: 'نسبة %' },
                        { id: 'dims', label: 'طول × عرض' },
                        { id: 'both', label: 'الاثنين معاً' },
                        { id: 'direct', label: 'مباشر م²' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => updatePlasterRepairEntry(entry.id, { mode: m.id })}
                        className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap ${
                          entry.mode === m.id
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-num text-xs font-bold text-amber-300">
                    {formatNum(entryTotalArea)} م²
                  </span>
                  <button
                    type="button"
                    onClick={() => removePlasterRepairEntry(entry.id)}
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-800 text-slate-400 hover:border-rose-500/40 hover:text-rose-400 transition-colors"
                    aria-label="حذف إصلاح الطينة"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {showPercent && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-400 ml-1">نسب سريعة:</span>
                    {[10, 15, 20, 25, 30, 50, 75, 100].map((pct) => {
                      const isPctActive = Math.abs(safeNum(entry.percent) - pct) < 0.01;
                      return (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => updatePlasterRepairEntry(entry.id, { percent: pct })}
                          className={`font-num min-h-[30px] px-2 rounded-lg border text-[11px] font-bold transition-colors ${
                            isPctActive
                              ? 'bg-amber-500/20 border-amber-400/70 text-amber-200'
                              : 'bg-[#111827] border-slate-800 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {pct}%
                        </button>
                      );
                    })}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
                    <NumericInput
                      label="نسبة إصلاح الطينة (% من مساحة الجدران)"
                      value={safeNum(entry.percent)}
                      onChange={(v) =>
                        updatePlasterRepairEntry(entry.id, {
                          percent: Math.min(100, Math.max(0, v)),
                        })
                      }
                      unit="%"
                      min={0}
                    />
                    <div className="min-h-[44px] rounded-xl bg-[#111827] border border-slate-800 px-3 flex items-center justify-between text-xs">
                      <span className="text-slate-400">ناتج النسبة:</span>
                      <span className="font-num font-bold text-amber-300">
                        {formatNum(pctAreaSingle * mult)} م²
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {showDims && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-end">
                  <NumericInput
                    label="طول الجدار / الإصلاح"
                    value={safeNum(entry.length)}
                    onChange={(v) => updatePlasterRepairEntry(entry.id, { length: Math.max(0, v) })}
                    unit="م"
                    accent="cyan"
                  />
                  <NumericInput
                    label="عرض / ارتفاع الجدار"
                    value={safeNum(entry.height)}
                    onChange={(v) => updatePlasterRepairEntry(entry.id, { height: Math.max(0, v) })}
                    unit="م"
                    accent="cyan"
                  />
                  <div className="min-h-[44px] rounded-xl bg-[#111827] border border-slate-800 px-3 flex items-center justify-between text-xs">
                    <span className="text-slate-400">ناتج الأبعاد:</span>
                    <span className="font-num font-bold text-cyan-300">
                      {formatNum(dimsAreaSingle * mult)} م²
                    </span>
                  </div>
                </div>
              )}

              {entry.mode === 'direct' && (
                <NumericInput
                  label={
                    mult > 1
                      ? `المساحة للفراغ الواحد (×${mult})`
                      : 'المساحة المباشرة (م²)'
                  }
                  value={safeNum(entry.directArea)}
                  onChange={(v) =>
                    updatePlasterRepairEntry(entry.id, { directArea: Math.max(0, v) })
                  }
                  unit="م²"
                  accent="cyan"
                />
              )}

              {entry.mode === 'both' && (
                <div className="text-[11px] text-slate-300 rounded-lg bg-[#111827] border border-amber-500/25 px-3 py-1.5 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    نسبة ({formatNum(pctAreaSingle * mult)} م²) + طول×عرض (
                    {formatNum(dimsAreaSingle * mult)} م²)
                  </span>
                  <strong className="font-num text-amber-300">
                    = {formatNum(entryTotalArea)} م²
                  </strong>
                </div>
              )}

              <input
                type="text"
                value={entry.note || ''}
                onChange={(e) => updatePlasterRepairEntry(entry.id, { note: e.target.value })}
                placeholder="ملاحظة لهذا الإصلاح (اختياري)..."
                className="w-full min-h-[38px] rounded-xl bg-[#111827] border border-slate-800 px-3 text-xs text-slate-100 placeholder:text-slate-600 outline-none focus:border-amber-400/60"
              />
            </div>
          );
        })}
      </div>

      <button
        type="button"
        onClick={() => addPlasterRepairEntry('both')}
        className="w-full inline-flex items-center justify-center gap-1.5 min-h-[38px] rounded-xl border border-dashed border-amber-500/45 bg-amber-500/[0.04] hover:bg-amber-500/12 text-xs font-semibold text-amber-300 transition-colors"
      >
        <Plus className="h-3.5 w-3.5" />
        <span>إضافة إصلاح طينة رقم {plasterRepairEntries.length + 1}</span>
      </button>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#0b0f19]/90 border border-amber-500/25 px-3.5 py-2 text-xs">
        <div className="text-slate-300">
          مجموع إصلاحات الطينة ({plasterRepairEntries.length}):{' '}
          <strong className="font-num text-amber-300">
            {formatNum(plasterRepairGrandTotal)} م²
          </strong>
        </div>
        <div className="text-[11px] text-slate-400">
          إجمالي الطينة الكلي للفراغ:{' '}
          <strong className="font-num text-emerald-400">
            {formatNum(calc.boq.plaster)} م²
          </strong>
        </div>
      </div>
    </div>
  );

  // Multi-wall Masonry updaters (keeps legacy single block20/15/10 synced with wall #1)
  const getWallsListKey = (field: 'block20' | 'block15' | 'block10') =>
    field === 'block20' ? 'block20Walls' : field === 'block15' ? 'block15Walls' : 'block10Walls';

  const commitMasonryWalls = (
    field: 'block20' | 'block15' | 'block10',
    walls: MasonryEntry[]
  ) => {
    const safeList = walls.length > 0 ? walls : [createEmptyMasonry()];
    const listKey = getWallsListKey(field);
    update({
      [listKey]: safeList,
      [field]: safeList[0],
    });
  };

  const addMasonryWall = (field: 'block20' | 'block15' | 'block10') => {
    const current = getMasonryWalls(space, field);
    commitMasonryWalls(field, [...current, createEmptyMasonry()]);
  };

  const updateMasonryWall = (
    field: 'block20' | 'block15' | 'block10',
    idx: number,
    patch: Partial<MasonryEntry>
  ) => {
    const current = getMasonryWalls(space, field);
    const next = current.map((w, i) => (i === idx ? { ...w, ...patch } : w));
    commitMasonryWalls(field, next);
  };

  const removeMasonryWall = (field: 'block20' | 'block15' | 'block10', idx: number) => {
    const current = getMasonryWalls(space, field);
    if (current.length <= 1) {
      commitMasonryWalls(field, [createEmptyMasonry()]);
      return;
    }
    commitMasonryWalls(
      field,
      current.filter((_, i) => i !== idx)
    );
  };

  // Non-zero summary items for quick verification strip
  const activeSummaryItems = STANDARD_BOQ_COLUMNS.filter((c) => calc.boq[c.key] > 0).map((c) => ({
    label: c.label,
    val: formatNum(calc.boq[c.key]),
    unit: c.unit,
  }));

  const showSinkInput =
    space.spaceType === 'buffet_kitchen' || sinkManuallyShown || space.sinkLength > 0;

  const hasSnapshot = Boolean(space.preEditSnapshot);
  const isBeforeApproved = hasSnapshot && space.approvedVersion === 'before';
  const currentCalc = hasSnapshot ? calculateSpaceCurrent(space) : calc;
  const beforeCalc = hasSnapshot ? calculateSpaceBefore(space) : null;
  const hasDiff = hasSnapshot ? hasSpaceDimensionDiff(space) : false;
  const deltaFloorTotal = beforeCalc ? round2((currentCalc.singleFloorArea - beforeCalc.singleFloorArea) * mult) : 0;
  const deltaWallTotal = beforeCalc ? round2((currentCalc.singleNetWallArea - beforeCalc.singleNetWallArea) * mult) : 0;
  const formatDelta = (val: number) => `${val > 0 ? '+' : ''}${formatNum(val)}`;

  return (
    <div
      ref={cardRef}
      className={`boq-space-card scroll-mt-24 rounded-2xl bg-[#111827] border transition-colors ${
        isBeforeApproved
          ? 'border-amber-500/45 shadow-[0_0_24px_-12px_rgba(245,158,11,0.22)]'
          : expanded
            ? 'border-emerald-500/35 shadow-[0_0_24px_-12px_rgba(16,185,129,0.28)]'
            : 'border-slate-800/90 hover:border-slate-700'
      }`}
    >
      {/* Space Card Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
        <button
          type="button"
          onClick={() => {
            const next = !expanded;
            setExpanded(next);
            if (next) onExpandSelf?.();
          }}
          className="flex flex-1 min-w-[200px] items-center gap-3 text-right focus-visible:outline-none"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-800/90 text-emerald-400">
            {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="text-base font-semibold text-slate-100 truncate">
                {space.name || 'فراغ بدون اسم'}
              </span>
              {mult > 1 && (
                <span className="font-num text-xs font-semibold text-cyan-400">
                  ×{mult} متماثل
                </span>
              )}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-400">
              <span>{SPACE_TYPE_META[space.spaceType].label}</span>
              <span aria-hidden="true">·</span>
              <span>
                أرضية:{' '}
                <strong className="font-num text-slate-200">
                  {formatNum(calc.singleFloorArea * mult)}
                </strong>{' '}
                م²
              </span>
              <span aria-hidden="true">·</span>
              <span>
                صافي جدران:{' '}
                <strong className="font-num text-slate-200">
                  {formatNum(calc.singleNetWallArea * mult)}
                </strong>{' '}
                م²
              </span>
              {isPrefabSupply && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-emerald-300 font-semibold">
                    توريد ({totalPrefabUnitsCount * mult} وحدة
                    {totalBatchTransportGrand > 0
                      ? ` + نقل ${formatNum(totalBatchTransportGrand)} $`
                      : ''}
                    ) = {formatNum(totalBatchCostGrand)} {currency}
                  </span>
                </>
              )}
              {isAreaPerimeter ? (
                <>
                  {metrics.mainPerimeterM > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        رئيسي:{' '}
                        <strong className="font-num text-slate-200">
                          {formatNum(metrics.mainPerimeterM)}
                        </strong>{' '}
                        م.ط
                      </span>
                    </>
                  )}
                  {metrics.subEffectivePerimeterM > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-cyan-300">
                        فرعي:{' '}
                        <strong className="font-num">
                          {formatNum(metrics.subEffectivePerimeterM)}
                        </strong>{' '}
                        م.ط
                      </span>
                    </>
                  )}
                  {metrics.hasFalseCeiling && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-emerald-300">سقف 60×60</span>
                    </>
                  )}
                </>
              ) : (
                isBath &&
                !isPrefabSupply && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{space.subRooms.length} فراغات فرعية</span>
                  </>
                )
              )}
              {photosCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-cyan-400 font-semibold">{photosCount} صور</span>
                </>
              )}
            </div>
          </div>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          {!hasSnapshot && (
            <button
              type="button"
              onClick={() =>
                onChange({
                  ...space,
                  preEditSnapshot: buildSpaceDimensionSnapshot(space, 'manual'),
                  approvedVersion: 'after',
                })
              }
              title="حفظ الأبعاد الحالية كمرجع للمقارنة قبل التعديل"
              className="inline-flex items-center gap-1.5 min-h-[40px] px-2.5 rounded-xl border border-slate-800 bg-[#0b0f19] text-xs font-medium text-slate-300 hover:border-amber-500/45 hover:text-amber-300 transition-colors whitespace-nowrap"
            >
              <History className="h-3.5 w-3.5" />
              <span className="hidden md:inline">حفظ مرجع</span>
            </button>
          )}
          <button
            type="button"
            onClick={onDuplicate}
            title="تكرار الفراغ"
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl border border-slate-800 bg-[#0b0f19] text-xs font-medium text-slate-300 hover:border-cyan-500/40 hover:text-cyan-300 transition-colors whitespace-nowrap"
          >
            <Copy className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">تكرار الفراغ</span>
          </button>
          <button
            type="button"
            onClick={onDelete}
            title="حذف الفراغ"
            className="flex h-[40px] w-[40px] items-center justify-center rounded-xl border border-slate-800 bg-[#0b0f19] text-slate-400 hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-400 transition-colors"
            aria-label="حذف الفراغ"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Pre-Edit vs Post-Edit Quantity Comparison & Approval Bar (always visible when snapshot exists) */}
      {hasSnapshot && space.preEditSnapshot && beforeCalc && (
        <div
          className={`border-t px-3.5 sm:px-4 py-2.5 ${
            isBeforeApproved
              ? 'border-amber-500/30 bg-amber-950/20'
              : hasDiff
                ? 'border-cyan-500/25 bg-cyan-950/15'
                : 'border-slate-800/80 bg-[#0d1422]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 font-semibold ${
                  isBeforeApproved
                    ? 'bg-amber-500/20 text-amber-200 border border-amber-500/40'
                    : 'bg-emerald-500/15 text-emerald-200 border border-emerald-500/35'
                }`}
              >
                <History className="h-3 w-3" />
                {isBeforeApproved ? 'المعتمد: قبل التعديل' : 'المعتمد: بعد التعديل'}
              </span>
              {hasDiff ? (
                <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-num text-slate-300">
                  <span className={deltaFloorTotal === 0 ? 'text-slate-400' : deltaFloorTotal > 0 ? 'text-emerald-300' : 'text-rose-300'}>
                    فرق الأرضية: {formatDelta(deltaFloorTotal)} م²
                  </span>
                  <span className={deltaWallTotal === 0 ? 'text-slate-400' : deltaWallTotal > 0 ? 'text-emerald-300' : 'text-rose-300'}>
                    فرق الجدران: {formatDelta(deltaWallTotal)} م²
                  </span>
                </span>
              ) : (
                <span className="text-[11px] text-slate-400">مرجع محفوظ (لا يوجد فرق حالياً)</span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <div className="inline-flex rounded-xl border border-slate-700/90 bg-[#0b0f19] p-0.5 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => onChange({ ...space, approvedVersion: 'before' })}
                  className={`min-h-[30px] rounded-lg px-2.5 transition-colors whitespace-nowrap ${
                    isBeforeApproved
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-300 hover:text-amber-200'
                  }`}
                >
                  قبل التعديل
                </button>
                <button
                  type="button"
                  onClick={() => onChange({ ...space, approvedVersion: 'after' })}
                  className={`min-h-[30px] rounded-lg px-2.5 transition-colors whitespace-nowrap ${
                    !isBeforeApproved
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-300 hover:text-emerald-200'
                  }`}
                >
                  بعد التعديل
                </button>
              </div>
              <button
                type="button"
                onClick={() => setShowCompareDetails((v) => !v)}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-700 bg-[#0b0f19] px-2.5 text-[11px] font-semibold text-slate-300 hover:border-cyan-400/50 hover:text-cyan-200 whitespace-nowrap"
              >
                {showCompareDetails ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                <span>التفاصيل</span>
              </button>
            </div>
          </div>

          {showCompareDetails && (
            <div className="mt-2.5 space-y-2 border-t border-slate-800/80 pt-2.5">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[340px] text-[11px] text-right">
                  <thead>
                    <tr className="text-slate-400 border-b border-slate-800">
                      <th className="py-1 font-medium">البند</th>
                      <th className="py-1 font-medium text-amber-300">قبل التعديل</th>
                      <th className="py-1 font-medium text-emerald-300">بعد التعديل</th>
                      <th className="py-1 font-medium text-cyan-300">الفرق</th>
                    </tr>
                  </thead>
                  <tbody className="font-num divide-y divide-slate-800/60">
                    {!isAreaPerimeter && (
                      <>
                        <tr>
                          <td className="py-1 text-slate-300 font-sans">الطول (م)</td>
                          <td className="py-1 text-slate-200">{formatNum(space.preEditSnapshot.length)}</td>
                          <td className="py-1 text-slate-200">{formatNum(space.length)}</td>
                          <td className="py-1 text-slate-400">{formatDelta(round2(space.length - space.preEditSnapshot.length))}</td>
                        </tr>
                        <tr>
                          <td className="py-1 text-slate-300 font-sans">العرض (م)</td>
                          <td className="py-1 text-slate-200">{formatNum(space.preEditSnapshot.width)}</td>
                          <td className="py-1 text-slate-200">{formatNum(space.width)}</td>
                          <td className="py-1 text-slate-400">{formatDelta(round2(space.width - space.preEditSnapshot.width))}</td>
                        </tr>
                      </>
                    )}
                    <tr>
                      <td className="py-1 text-slate-300 font-sans">الارتفاع (م)</td>
                      <td className="py-1 text-slate-200">{formatNum(space.preEditSnapshot.height)}</td>
                      <td className="py-1 text-slate-200">{formatNum(space.height)}</td>
                      <td className="py-1 text-slate-400">{formatDelta(round2(space.height - space.preEditSnapshot.height))}</td>
                    </tr>
                    <tr>
                      <td className="py-1 text-slate-300 font-sans">الأرضية (م²){mult > 1 ? ` ×${mult}` : ''}</td>
                      <td className="py-1 text-amber-200 font-semibold">{formatNum(beforeCalc.singleFloorArea * mult)}</td>
                      <td className="py-1 text-emerald-200 font-semibold">{formatNum(currentCalc.singleFloorArea * mult)}</td>
                      <td className={deltaFloorTotal === 0 ? 'py-1 text-slate-400' : deltaFloorTotal > 0 ? 'py-1 text-emerald-300 font-semibold' : 'py-1 text-rose-300 font-semibold'}>
                        {formatDelta(deltaFloorTotal)}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-1 text-slate-300 font-sans">صافي الجدران (م²){mult > 1 ? ` ×${mult}` : ''}</td>
                      <td className="py-1 text-amber-200 font-semibold">{formatNum(beforeCalc.singleNetWallArea * mult)}</td>
                      <td className="py-1 text-emerald-200 font-semibold">{formatNum(currentCalc.singleNetWallArea * mult)}</td>
                      <td className={deltaWallTotal === 0 ? 'py-1 text-slate-400' : deltaWallTotal > 0 ? 'py-1 text-emerald-300 font-semibold' : 'py-1 text-rose-300 font-semibold'}>
                        {formatDelta(deltaWallTotal)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => onChange(applySnapshotToSpace(space))}
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 font-semibold text-amber-200 hover:bg-amber-500/25"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>تطبيق قيم قبل نهائياً</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onChange({
                      ...space,
                      preEditSnapshot: buildSpaceDimensionSnapshot(space, 'manual'),
                      approvedVersion: 'after',
                    })
                  }
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-700 bg-[#0b0f19] px-2.5 font-semibold text-slate-200 hover:border-cyan-400/50 hover:text-cyan-200"
                >
                  <Check className="h-3 w-3" />
                  <span>تحديث المرجع بالحالي</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowCompareDetails(false);
                    onChange({
                      ...space,
                      preEditSnapshot: undefined,
                      approvedVersion: 'after',
                    });
                  }}
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-800 bg-[#0b0f19] px-2.5 font-semibold text-slate-400 hover:border-rose-500/40 hover:text-rose-300"
                >
                  <X className="h-3 w-3" />
                  <span>مسح المقارنة</span>
                </button>
                <span className="ms-auto text-[10px] text-slate-500">
                  المصدر: {space.preEditSnapshot.source === 'survey' ? 'تعديل المخطط' : 'مرجع يدوي'}
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Expanded Space Form */}
      {expanded && (
        <div className="border-t border-slate-800/80 px-3.5 sm:px-4 py-4 space-y-4">
          {/* 1. Space Name & Identical Multiplier (Compact Mobile Row) */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-7 flex flex-col gap-1">
              <label className="text-xs font-medium text-slate-400">اسم الفراغ</label>
              <input
                type="text"
                value={space.name}
                onChange={(e) => update({ name: e.target.value })}
                placeholder="مثال: مكتب 101، مهجع شمالي..."
                className="w-full min-h-[44px] rounded-xl bg-[#0b0f19] border border-slate-700/80 px-3.5 text-sm font-medium text-slate-100 placeholder:text-slate-600 focus:border-emerald-400/70 focus:ring-2 focus:ring-emerald-500/20 outline-none"
              />
            </div>

            <div className="sm:col-span-5 flex flex-col gap-1">
              <label className="text-xs font-medium text-slate-400">
                العدد المتماثل (المضاعف)
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => update({ multiplier: Math.max(1, mult - 1) })}
                  className="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-xl border border-slate-700/80 bg-[#0b0f19] text-slate-300 hover:border-cyan-500/50 hover:text-cyan-300 transition-colors"
                  aria-label="إنقاص العدد"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <NumericInput
                  value={mult}
                  onChange={(v) => update({ multiplier: Math.max(1, Math.floor(v) || 1) })}
                  min={1}
                  accent="cyan"
                  className="flex-1"
                />
                <button
                  type="button"
                  onClick={() => update({ multiplier: mult + 1 })}
                  className="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-xl border border-slate-700/80 bg-[#0b0f19] text-slate-300 hover:border-cyan-500/50 hover:text-cyan-300 transition-colors"
                  aria-label="زيادة العدد"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          {/* 2. Smart Space Type Quick Selector */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <label className="text-xs font-medium text-slate-400">
                نوعية الفراغ (تفعيل تلقائي للبنود مع إمكانية التعديل اليدوي)
              </label>
              <span className="text-xs text-slate-500 hidden sm:inline">
                {SPACE_TYPE_META[space.spaceType].shortDesc}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {SPACE_TYPE_LIST.map((typeKey) => {
                const active = space.spaceType === typeKey;
                return (
                  <button
                    key={typeKey}
                    type="button"
                    onClick={() => handleSelectSpaceType(typeKey)}
                    className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-semibold transition-all whitespace-nowrap text-center border ${
                      active
                        ? 'bg-emerald-500/15 border-emerald-400/60 text-emerald-300 shadow-[0_0_16px_-6px_rgba(16,185,129,0.5)]'
                        : 'bg-[#0b0f19] border-slate-800 text-slate-300 hover:border-slate-700 hover:text-slate-100'
                    }`}
                  >
                    {SPACE_TYPE_META[typeKey].label}
                  </button>
                );
              })}
            </div>

            {(space.spaceType === 'prefab_dorm' ||
              space.spaceType === 'prefab_bathrooms' ||
              isPrefabSupply) && (
              <div className="mt-3 rounded-xl bg-[#0b0f19]/90 border border-emerald-500/35 overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-3">
                  <button
                    type="button"
                    onClick={() => setShowPrefabOptions((v) => !v)}
                    className="flex flex-1 min-w-[200px] items-center gap-2.5 text-right"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                      <Package className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-emerald-300">
                        خيارات المسبق الصنع للتوريد ({PREFAB_SUPPLY_OPTIONS.length} نموذج + أجور نقل)
                      </div>
                      <div className="text-[11px] text-slate-300 truncate mt-0.5">
                        {isPrefabSupply ? (
                          <span>
                            تم اختيار{' '}
                            <strong className="font-num text-emerald-300">
                              {prefabSelections.length}
                            </strong>{' '}
                            صنف (
                            <strong className="font-num text-cyan-300">
                              {totalPrefabUnitsCount}
                            </strong>{' '}
                            وحدة)
                            {totalBatchTransportGrand > 0 && (
                              <span>
                                {' '}
                                + نقل{' '}
                                <strong className="font-num text-amber-300">
                                  {formatNum(totalBatchTransportGrand)} $
                                </strong>
                              </span>
                            )}{' '}
                            — الإجمالي:{' '}
                            <strong className="font-num text-emerald-300">
                              {formatNum(totalBatchCostGrand)} {currency}
                            </strong>
                          </span>
                        ) : (
                          'اضغط لاختيار وحدة أو عدة وحدات وتحديد العدد وأجور النقل لكل وحدة'
                        )}
                      </div>
                    </div>
                    <span className="text-slate-400 shrink-0">
                      {showPrefabOptions ? (
                        <ChevronUp className="h-4 w-4" />
                      ) : (
                        <ChevronDown className="h-4 w-4" />
                      )}
                    </span>
                  </button>

                  {isPrefabSupply && (
                    <button
                      type="button"
                      onClick={handleClearPrefabSupply}
                      className="inline-flex items-center gap-1 min-h-[36px] px-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/20 transition-colors whitespace-nowrap"
                    >
                      <X className="h-3.5 w-3.5" />
                      <span>العودة للتأهيل</span>
                    </button>
                  )}
                </div>

                {/* Selected Units Batch Summary (per-unit quantity + per-unit transport fee) */}
                {prefabSelections.length > 0 && (
                  <div className="border-t border-slate-800/90 px-3 py-3 space-y-2 bg-[#0d1320]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-cyan-300">
                        الدفعة المحددة (كل وحدة مع العدد وأجور النقل الخاصة بها):
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowPrefabOptions((v) => !v)}
                        className="text-[11px] font-semibold text-emerald-300 hover:text-emerald-200"
                      >
                        {showPrefabOptions ? 'إخفاء قائمة الاختيار' : '+ إضافة وحدة أخرى'}
                      </button>
                    </div>

                    <div className="space-y-2">
                      {prefabSelections.map((sel) => {
                        const opt = getPrefabSupplyOption(sel.optionId);
                        if (!opt) return null;
                        const optPrice = getPrefabOptionPrice(opt);
                        const perUnitTrans = safeNum(sel.transportCost);
                        const lineUnitsTotal = optPrice * sel.count * mult;
                        const lineTransTotal = perUnitTrans * sel.count * mult;
                        return (
                          <div
                            key={sel.optionId}
                            className="flex flex-col gap-2.5 rounded-xl bg-[#111827] border border-emerald-500/30 p-3"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <div className="text-xs font-semibold text-slate-100 leading-snug">
                                  {opt.label}
                                </div>
                                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400">
                                  <span className="font-num">
                                    سعر الوحدة: {formatNum(optPrice)} {currency}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-num font-bold text-emerald-300">
                                    إجمالي الوحدات: {formatNum(lineUnitsTotal)} {currency}
                                  </span>
                                  {lineTransTotal > 0 && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-num font-bold text-amber-300">
                                        نقل الصنف: {formatNum(lineTransTotal)} $
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleRemovePrefabItem(sel.optionId)}
                                className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-lg border border-slate-800 bg-[#0b0f19] text-slate-400 hover:border-rose-500/40 hover:text-rose-400 transition-colors"
                                aria-label="إزالة الصنف"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                              <div className="sm:col-span-6 flex items-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleSetPrefabItemCount(sel.optionId, sel.count - 1)
                                  }
                                  className="flex h-[44px] w-[40px] shrink-0 items-center justify-center rounded-xl border border-slate-700 bg-[#0b0f19] text-slate-300 hover:border-cyan-500/50 hover:text-cyan-300 transition-colors"
                                  aria-label="إنقاص العدد"
                                >
                                  <Minus className="h-3.5 w-3.5" />
                                </button>
                                <div className="flex-1 min-w-0">
                                  <NumericInput
                                    label="العدد"
                                    value={sel.count}
                                    onChange={(v) => handleSetPrefabItemCount(sel.optionId, v)}
                                    min={1}
                                    unit="عدد"
                                    accent="emerald"
                                  />
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleSetPrefabItemCount(sel.optionId, sel.count + 1)
                                  }
                                  className="flex h-[44px] w-[40px] shrink-0 items-center justify-center rounded-xl border border-slate-700 bg-[#0b0f19] text-slate-300 hover:border-cyan-500/50 hover:text-cyan-300 transition-colors"
                                  aria-label="زيادة العدد"
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                </button>
                              </div>

                              <div className="sm:col-span-6">
                                <NumericInput
                                  label="أجور النقل ($ للقطعة)"
                                  value={perUnitTrans}
                                  onChange={(v) => handleSetPrefabItemTransport(sel.optionId, v)}
                                  unit="$"
                                  placeholder="0"
                                  accent="cyan"
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Multi-select Catalog Drawer */}
                {showPrefabOptions && (
                  <div className="border-t border-slate-800/90 p-3 space-y-3 bg-[#090d16]">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                      <span>
                        اضغط على أي وحدة لإضافتها وحدد العدد وأجور النقل لكل قطعة:
                      </span>
                    </div>

                    <div className="relative">
                      <Search className="h-4 w-4 text-slate-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={prefabSearch}
                        onChange={(e) => setPrefabSearch(e.target.value)}
                        placeholder="ابحث بالاسم أو الأبعاد (مثال: 5.4 أو صحية أو ساندوش أو محرس)..."
                        className="w-full min-h-[42px] rounded-xl bg-[#111827] border border-slate-700/80 pr-9 pl-3 text-xs text-slate-100 placeholder:text-slate-500 outline-none focus:border-emerald-400/70"
                      />
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          { key: 'all', label: `الكل (${PREFAB_SUPPLY_OPTIONS.length})` },
                          { key: 'dorms', label: PREFAB_SUPPLY_CATEGORY_LABELS.dorms },
                          { key: 'sanitary', label: PREFAB_SUPPLY_CATEGORY_LABELS.sanitary },
                          { key: 'panels_zinc', label: PREFAB_SUPPLY_CATEGORY_LABELS.panels_zinc },
                          { key: 'guardhouses', label: PREFAB_SUPPLY_CATEGORY_LABELS.guardhouses },
                        ] as const
                      ).map((cat) => {
                        const activeCat = prefabCategoryFilter === cat.key;
                        return (
                          <button
                            key={cat.key}
                            type="button"
                            onClick={() => setPrefabCategoryFilter(cat.key)}
                            className={`min-h-[36px] px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors whitespace-nowrap ${
                              activeCat
                                ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200'
                                : 'bg-[#111827] border-slate-800 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {cat.label}
                          </button>
                        );
                      })}
                    </div>

                    <div className="max-h-[360px] overflow-y-auto space-y-2 pr-0.5">
                      {filteredPrefabOptions.length === 0 ? (
                        <div className="py-6 text-center text-xs text-slate-500">
                          لا توجد نماذج مطابقة للبحث.
                        </div>
                      ) : (
                        filteredPrefabOptions.map((opt) => {
                          const existingSel = prefabSelections.find((s) => s.optionId === opt.id);
                          const selected = Boolean(existingSel);
                          const optPrice = getPrefabOptionPrice(opt);
                          const hasDims = opt.length > 0 && opt.width > 0;
                          return (
                            <div
                              key={opt.id}
                              role="button"
                              tabIndex={0}
                              onClick={() => handleAddOrIncrementPrefabOption(opt)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  handleAddOrIncrementPrefabOption(opt);
                                }
                              }}
                              className={`w-full flex flex-col gap-2.5 min-h-[52px] px-3 py-2.5 rounded-xl border text-right transition-all cursor-pointer select-none ${
                                selected
                                  ? 'bg-emerald-500/15 border-emerald-400/70 text-emerald-100 shadow-[0_0_14px_-6px_rgba(16,185,129,0.5)]'
                                  : 'bg-[#111827] border-slate-800/90 text-slate-200 hover:border-emerald-500/40 hover:bg-slate-800/70'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-3">
                                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                  <span
                                    className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                                      selected
                                        ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                                        : 'border-slate-700 bg-[#0b0f19] text-transparent'
                                    }`}
                                  >
                                    <Check className="h-3.5 w-3.5" />
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    <div className="text-xs font-semibold leading-snug">
                                      {opt.label}
                                    </div>
                                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                                      <span>{PREFAB_SUPPLY_CATEGORY_LABELS[opt.category]}</span>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-num">
                                        {hasDims
                                          ? `${formatNum(opt.length)} × ${formatNum(opt.width)} م`
                                          : 'أبعاد قابلة للإدخال'}
                                      </span>
                                    </div>
                                  </div>
                                </div>

                                <div className="shrink-0 text-left">
                                  <div className="font-num text-sm font-bold text-emerald-300">
                                    {formatNum(optPrice)} {currency}
                                  </div>
                                  <div className="text-[10px] text-slate-400">لكل {opt.unit}</div>
                                </div>
                              </div>

                              {selected && existingSel && (
                                <div
                                  className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-emerald-500/25"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <div className="flex items-center gap-1">
                                    <span className="text-[11px] text-slate-300 ml-1">العدد:</span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleSetPrefabItemCount(opt.id, existingSel.count - 1)
                                      }
                                      className="flex h-[36px] w-[36px] items-center justify-center rounded-lg border border-emerald-500/40 bg-[#0b0f19] text-emerald-200 hover:bg-emerald-500/20"
                                      aria-label="إنقاص"
                                    >
                                      <Minus className="h-3.5 w-3.5" />
                                    </button>
                                    <span className="font-num min-w-[28px] text-center text-xs font-bold text-emerald-200">
                                      {existingSel.count}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleSetPrefabItemCount(opt.id, existingSel.count + 1)
                                      }
                                      className="flex h-[36px] w-[36px] items-center justify-center rounded-lg border border-emerald-500/40 bg-[#0b0f19] text-emerald-200 hover:bg-emerald-500/20"
                                      aria-label="زيادة"
                                    >
                                      <Plus className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleRemovePrefabItem(opt.id)}
                                      className="flex h-[36px] w-[36px] items-center justify-center rounded-lg border border-slate-700 bg-[#0b0f19] text-slate-400 hover:text-rose-400"
                                      aria-label="حذف"
                                    >
                                      <X className="h-3.5 w-3.5" />
                                    </button>
                                  </div>

                                  <div className="flex items-center gap-1.5 min-w-[165px]">
                                    <span className="text-[11px] font-semibold text-amber-300 whitespace-nowrap">
                                      أجور النقل:
                                    </span>
                                    <div className="w-28">
                                      <NumericInput
                                        value={safeNum(existingSel.transportCost)}
                                        onChange={(v) => handleSetPrefabItemTransport(opt.id, v)}
                                        unit="$"
                                        placeholder="0"
                                        accent="cyan"
                                      />
                                    </div>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}

                {/* Total Transport Fees Summary AT THE BOTTOM */}
                {(showPrefabOptions || isPrefabSupply) && (
                  <div className="border-t border-slate-800/90 p-3.5 bg-[#0b101b] space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-300 border border-amber-500/30">
                          <Truck className="h-4 w-4" />
                        </span>
                        <div>
                          <div className="text-xs font-bold text-amber-300">
                            مجموع تكاليف أجور النقل
                          </div>
                          <p className="text-[11px] text-slate-400">
                            مجموع (العدد × أجور نقل القطعة) لجميع الوحدات المختارة بالدولار
                          </p>
                        </div>
                      </div>

                      <div className="font-num text-base font-bold text-amber-300 bg-amber-500/10 border border-amber-500/35 rounded-xl px-3.5 py-1.5">
                        {formatNum(totalBatchTransportGrand)} $
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/70 text-xs">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-300">
                        <span>
                          إجمالي الوحدات:{' '}
                          <strong className="font-num text-emerald-300">
                            {formatNum(totalPrefabUnitsPrice * mult)} {currency}
                          </strong>
                        </span>
                        <span className="text-slate-600">+</span>
                        <span>
                          مجموع أجور النقل:{' '}
                          <strong className="font-num text-amber-300">
                            {formatNum(totalBatchTransportGrand)} $
                          </strong>
                        </span>
                        <span className="text-slate-600">=</span>
                        <span>
                          الإجمالي الكلي:{' '}
                          <strong className="font-num text-cyan-300 text-sm">
                            {formatNum(totalBatchCostGrand)} {currency}
                          </strong>
                        </span>
                      </div>

                      {showPrefabOptions && (
                        <button
                          type="button"
                          onClick={() => setShowPrefabOptions(false)}
                          className="min-h-[36px] px-3 rounded-lg bg-emerald-600/20 border border-emerald-500/40 text-[11px] font-bold text-emerald-200 hover:bg-emerald-600/30 transition-colors"
                        >
                          تم الاختيار
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 3. Dimensions (Main Space First for ALL Types + Bathroom Sub-Rooms + Staircase Calculator) */}
          <div className="space-y-4">
            {space.spaceType === 'staircase' && (
              <div className="rounded-xl bg-[#0b0f19]/80 border border-cyan-500/35 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h5 className="text-sm font-semibold text-cyan-300">
                    حاسبة بيت الدرج (قائمة + نائمة + الاستراحة)
                  </h5>
                  <span className="font-num text-xs text-slate-400">
                    Steps × [(L × 0.30) + (L × 0.15)]
                  </span>
                </div>
                <div className="grid grid-cols-2 lg:grid-cols-6 gap-3 items-end">
                  <NumericInput
                    label="عدد الدرجات"
                    value={space.stairStepsCount}
                    onChange={(v) => update({ stairStepsCount: v })}
                    unit="درجة"
                    accent="cyan"
                  />
                  <NumericInput
                    label="طول الدرجة (L)"
                    value={space.stairStepLength}
                    onChange={(v) => update({ stairStepLength: v })}
                    unit="م"
                    accent="cyan"
                  />
                  <div className="flex flex-col justify-center min-h-[44px] rounded-xl bg-[#111827] border border-slate-800 px-3 py-1.5">
                    <span className="text-[11px] text-slate-500">قائمة + نائمة</span>
                    <span className="font-num text-sm font-semibold text-emerald-400">
                      {formatNum(calc.boq.stairSteps)} م²
                    </span>
                  </div>
                  <NumericInput
                    label="طول الاستراحة"
                    value={space.landingLength}
                    onChange={(v) => update({ landingLength: v })}
                    unit="م"
                    accent="cyan"
                  />
                  <NumericInput
                    label="عرض الاستراحة"
                    value={space.landingWidth}
                    onChange={(v) => update({ landingWidth: v })}
                    unit="م"
                    accent="cyan"
                  />
                  <div className="flex flex-col justify-center min-h-[44px] rounded-xl bg-[#111827] border border-slate-800 px-3 py-1.5">
                    <span className="text-[11px] text-slate-500">استراحة الدرج</span>
                    <span className="font-num text-sm font-semibold text-cyan-300">
                      {formatNum(calc.boq.stairLanding)} م²
                    </span>
                  </div>
                </div>

                {/* Stair Skirting (نعلات أدراج = عدد الدرجات × 2 × 0.30) */}
                <div className="pt-3 border-t border-slate-800/80 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                  <div className="sm:col-span-4 flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-emerald-300">
                        نعلات أدراج (تلقائي: {formatNum(autoStairSkirtingVal)} م.ط)
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          update({ stairSkirtingEnabled: !isStairSkirtingOn })
                        }
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors ${
                          isStairSkirtingOn
                            ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-300'
                            : 'bg-[#111827] border-slate-800 text-slate-400'
                        }`}
                      >
                        {isStairSkirtingOn ? 'مفعّل' : 'متوقف'}
                      </button>
                    </div>
                    <span className="font-num text-[11px] text-slate-400">
                      المعادلة: عدد الدرجات ({safeNum(space.stairStepsCount)}) × 2 × 0.30
                    </span>
                  </div>

                  {isStairSkirtingOn && (
                    <>
                      <NumericInput
                        label="نعلات الأدراج (قابل للتعديل)"
                        value={displayStairSkirtingVal}
                        onChange={(v) =>
                          update({
                            stairSkirtingEnabled: true,
                            stairSkirtingMode: 'manual',
                            stairSkirtingLength: v,
                          })
                        }
                        unit="م.ط"
                        accent="emerald"
                        className="sm:col-span-4"
                      />
                      <div className="sm:col-span-4 flex items-center justify-between gap-2 min-h-[44px] rounded-xl bg-[#111827] border border-slate-800 px-3 py-1.5">
                        <div>
                          <span className="text-[11px] text-slate-500 block">
                            إجمالي نعلات الأدراج
                          </span>
                          <span className="font-num text-sm font-bold text-emerald-400">
                            {formatNum(calc.boq.stairSkirting)} م.ط
                          </span>
                        </div>
                        {space.stairSkirtingMode === 'manual' && (
                          <button
                            type="button"
                            onClick={() => update({ stairSkirtingMode: 'auto' })}
                            className="text-[11px] font-semibold text-cyan-400 hover:text-cyan-300 whitespace-nowrap"
                          >
                            تلقائي
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* Main Room Dimensions (or Area & Perimeter Mode) */}
            <div className="space-y-3">
              {!isPrefabSupply && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-400">طريقة إدخال القياس</span>
                  <div
                    role="group"
                    aria-label="طريقة إدخال قياس الفراغ"
                    className="grid grid-cols-2 gap-1 rounded-xl bg-[#0b0f19] border border-slate-800 p-1 w-full sm:w-auto"
                  >
                    <button
                      type="button"
                      aria-pressed={!isAreaPerimeter}
                      onClick={() => handleMeasurementModeChange('dimensions')}
                      className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                        !isAreaPerimeter
                          ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/50'
                          : 'text-slate-400 hover:text-slate-200 border border-transparent'
                      }`}
                    >
                      طول × عرض (L × W)
                    </button>
                    <button
                      type="button"
                      aria-pressed={isAreaPerimeter}
                      onClick={() => handleMeasurementModeChange('area_perimeter')}
                      className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                        isAreaPerimeter
                          ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/50'
                          : 'text-slate-400 hover:text-slate-200 border border-transparent'
                      }`}
                    >
                      مساحة ومحيط
                    </button>
                  </div>
                </div>
              )}

              {!isAreaPerimeter ? (
                <div className="space-y-2">
                  {isBath && (
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="text-xs font-semibold text-emerald-300">
                        أبعاد الفراغ الكامل ({SPACE_TYPE_META[space.spaceType].label})
                      </span>
                      <span className="text-[11px] text-slate-400">
                        تُحسب الأرضية والسقف والجدران الخارجية على هذه الأبعاد
                      </span>
                    </div>
                  )}
                  <div className="grid grid-cols-3 gap-3">
                    <NumericInput
                      label={
                        space.spaceType === 'staircase'
                          ? 'طول بيت الدرج (L)'
                          : isBath
                          ? 'طول الفراغ الكامل (L)'
                          : 'الطول (L)'
                      }
                      value={space.length}
                      onChange={(v) => update({ length: v })}
                      unit="م"
                    />
                    <NumericInput
                      label={
                        space.spaceType === 'staircase'
                          ? 'عرض بيت الدرج (W)'
                          : isBath
                          ? 'عرض الفراغ الكامل (W)'
                          : 'العرض (W)'
                      }
                      value={space.width}
                      onChange={(v) => update({ width: v })}
                      unit="م"
                    />
                    <NumericInput
                      label={isBath ? 'ارتفاع الفراغ الكامل (H)' : 'الارتفاع (H)'}
                      value={space.height}
                      onChange={(v) => update({ height: v })}
                      unit="م"
                    />
                  </div>
                  {space.spaceType === 'staircase' && (
                    <p className="text-[11px] text-cyan-300/90">
                      محيط جدران بيت الدرج (الدهان والطينة) يُحسب على 3 أضلاع: الضلعان الطويلان + ضلع قصير واحد
                      {safeNum(space.length) > 0 || safeNum(space.width) > 0
                        ? ` = ${formatNum(getSpaceWallPerimeter('staircase', space.length, space.width))} م.ط`
                        : ''}
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-3.5">
                  {/* 1. Unified Net Area & Full Structural Height */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <NumericInput
                      label="صافي المساحة الإجمالية الواحدة"
                      value={safeNum(space.areaM2)}
                      onChange={(v) => update({ areaM2: v })}
                      unit="م²"
                      accent="emerald"
                    />
                    <NumericInput
                      label="الارتفاع الكامل للفراغ (حتى السقف الإنشائي)"
                      value={space.height}
                      onChange={(v) => update({ height: v })}
                      unit="م"
                      accent="emerald"
                    />
                  </div>

                  {/* False Ceiling 60x60 Toggle & Drop + Optional Custom Ceiling Area */}
                  <div className="rounded-xl bg-[#0b0f19]/70 border border-slate-800/90 p-3.5 space-y-3">
                    <button
                      type="button"
                      aria-pressed={metrics.hasFalseCeiling}
                      onClick={handleToggleFalseCeiling}
                      className={`flex w-full items-center justify-between gap-3 min-h-[44px] px-3.5 py-2 rounded-xl border text-right transition-colors ${
                        metrics.hasFalseCeiling
                          ? 'bg-emerald-500/15 border-emerald-400/60 text-emerald-200'
                          : 'bg-[#111827] border-slate-700/80 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      <span className="flex items-center gap-2 text-xs sm:text-sm font-semibold">
                        <Layers
                          className={`h-4 w-4 shrink-0 ${
                            metrics.hasFalseCeiling ? 'text-emerald-400' : 'text-slate-400'
                          }`}
                        />
                        <span>يوجد سقف مستعار (بلاطات 60×60)</span>
                      </span>
                      <span
                        className={`text-xs font-bold shrink-0 ${
                          metrics.hasFalseCeiling ? 'text-emerald-300' : 'text-slate-500'
                        }`}
                      >
                        {metrics.hasFalseCeiling ? 'مفعّل' : 'غير مفعّل'}
                      </span>
                    </button>

                    <div
                      className={`grid gap-3 ${
                        metrics.hasFalseCeiling ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'
                      }`}
                    >
                      {metrics.hasFalseCeiling && (
                        <NumericInput
                          label="مقدار السقوط (افتراضي 0.30 م)"
                          value={space.ceilingDropM ?? DEFAULT_FALSE_CEILING_DROP_M}
                          placeholder="0"
                          onChange={(v) => update({ ceilingDropM: v })}
                          unit="م"
                          accent="emerald"
                        />
                      )}
                      <NumericInput
                        label="مساحة سقف مخصصة (اختياري — افتراضياً تطابق المساحة)"
                        value={space.ceilingAreaM2 ?? 0}
                        placeholder={
                          metrics.areaM2 > 0 ? String(round2(metrics.areaM2)) : 'تلقائي'
                        }
                        onChange={(v) => update({ ceilingAreaM2: v > 0 ? v : undefined })}
                        unit="م²"
                        accent="emerald"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-300">
                      <span>
                        {metrics.hasFalseCeiling
                          ? 'الارتفاع الصافي تحت السقف المستعار: '
                          : 'الارتفاع الصافي للجدران: '}
                        <strong className="font-num text-emerald-300">
                          {formatNum(metrics.clearMainHeightM)}
                        </strong>{' '}
                        م
                      </span>
                      {metrics.hasFalseCeiling && metrics.ceilingAreaM2 > 0 && (
                        <>
                          <span className="text-slate-600" aria-hidden="true">
                            ·
                          </span>
                          <span>
                            العدد التقديري لبلاطات 60×60 ≈{' '}
                            <strong className="font-num text-cyan-300">
                              {metrics.estimatedCeilingTiles60}
                            </strong>{' '}
                            بلاطة{' '}
                            <span className="text-[11px] text-slate-500">(البند بالمتر المربع)</span>
                          </span>
                        </>
                      )}
                      {metrics.hasFalseCeiling && metrics.ceilingPerimeterAngleM > 0 && (
                        <>
                          <span className="text-slate-600" aria-hidden="true">
                            ·
                          </span>
                          <span>
                            زاوية محيطية:{' '}
                            <strong className="font-num text-slate-200">
                              {formatNum(metrics.ceilingPerimeterAngleM)}
                            </strong>{' '}
                            م.ط
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* 2. Main Interior Wall Perimeter */}
                  <div className="rounded-xl bg-[#0b0f19]/70 border border-slate-800/90 p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-emerald-300">
                        محيط الجدران الداخلية الرئيسية (ما عدا الفراغات الفرعية)
                      </span>
                      <SidesSumHelper
                        title="جمع أضلاع المحيط الرئيسي"
                        accent="emerald"
                        onApply={(sum) => update({ mainPerimeterM: sum })}
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <NumericInput
                        label="المحيط الرئيسي"
                        value={space.mainPerimeterM ?? safeNum(space.perimeterM)}
                        onChange={(v) => update({ mainPerimeterM: v })}
                        unit="م.ط"
                        accent="emerald"
                      />
                      <NumericInput
                        label="ارتفاع تشطيب/سيراميك رئيسي مخصص (اختياري)"
                        value={space.mainCeramicHeightM ?? 0}
                        placeholder={
                          metrics.clearMainHeightM > 0
                            ? String(round2(metrics.clearMainHeightM))
                            : 'تلقائي'
                        }
                        onChange={(v) => update({ mainCeramicHeightM: v > 0 ? v : undefined })}
                        unit="م"
                        accent="emerald"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400">
                      <span>
                        {metrics.hasCustomMainCeramicHeight
                          ? `ارتفاع رئيسي مخصص: ${formatNum(metrics.mainFinishHeightM)} م`
                          : `الارتفاع المعتمد تلقائياً: ${formatNum(metrics.clearMainHeightM)} م`}
                      </span>
                      <span className="text-slate-600" aria-hidden="true">
                        ·
                      </span>
                      <span>
                        قبل الخصم:{' '}
                        <strong className="font-num text-slate-200">
                          {formatNum(metrics.mainWallGross)}
                        </strong>{' '}
                        م²
                      </span>
                    </div>
                  </div>

                  {/* 3. Sub-Space Interior Perimeter */}
                  {!showSubPerimeterSection ? (
                    <button
                      type="button"
                      onClick={() => setSubPerimeterManuallyShown(true)}
                      className="w-full inline-flex items-center justify-center gap-1.5 min-h-[42px] rounded-xl border border-dashed border-cyan-500/40 bg-cyan-500/[0.04] hover:bg-cyan-500/10 text-xs font-semibold text-cyan-300 transition-colors"
                    >
                      <Plus className="h-4 w-4" />
                      <span>إضافة فراغات فرعية</span>
                    </button>
                  ) : (
                    <div className="rounded-xl bg-[#0b0f19]/70 border border-cyan-500/30 p-3.5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-cyan-300">
                          محيط جدران الفراغات الفرعية (خلاءات / قواطع داخلية)
                        </span>
                        <SidesSumHelper
                          title="جمع أضلاع المحيط الفرعي"
                          accent="cyan"
                          onApply={(sum) => update({ subPerimeterM: sum })}
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <NumericInput
                          label={
                            metrics.subPerimeterMode === 'centerline_both_sides'
                              ? 'طول القواطع الفرعية (يُضرب ×2 وجهين)'
                              : 'محيط الأوجه للفراغات الفرعية'
                          }
                          value={safeNum(space.subPerimeterM)}
                          onChange={(v) => update({ subPerimeterM: v })}
                          unit="م.ط"
                          accent="cyan"
                        />
                        <NumericInput
                          label="ارتفاع جدران الفراغات الفرعية (افتراضي 2.20 م)"
                          value={space.subWallHeightM ?? DEFAULT_SUB_WALL_HEIGHT_M}
                          placeholder="0"
                          onChange={(v) => update({ subWallHeightM: v })}
                          unit="م"
                          accent="cyan"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div className="space-y-1">
                          <span className="text-[11px] font-medium text-slate-400 block">
                            طريقة احتساب المحيط الفرعي
                          </span>
                          <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#111827] border border-slate-800 p-1">
                            <button
                              type="button"
                              aria-pressed={metrics.subPerimeterMode === 'faces'}
                              onClick={() => update({ subPerimeterMode: 'faces' })}
                              className={`min-h-[38px] px-2 py-1 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap ${
                                metrics.subPerimeterMode === 'faces'
                                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/50'
                                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
                              }`}
                            >
                              محيط الأوجه (×1)
                            </button>
                            <button
                              type="button"
                              aria-pressed={metrics.subPerimeterMode === 'centerline_both_sides'}
                              onClick={() =>
                                update({ subPerimeterMode: 'centerline_both_sides' })
                              }
                              className={`min-h-[38px] px-2 py-1 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap ${
                                metrics.subPerimeterMode === 'centerline_both_sides'
                                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/50'
                                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
                              }`}
                            >
                              طول القاطع (×2 وجهين)
                            </button>
                          </div>
                        </div>

                        <div className="space-y-1">
                          <span className="text-[11px] font-medium text-slate-400 block">
                            أعلى ارتفاع {formatNum(metrics.subWallHeightM)} م
                          </span>
                          <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#111827] border border-slate-800 p-1">
                            <button
                              type="button"
                              aria-pressed={metrics.subAboveWallMode === 'none'}
                              onClick={() => update({ subAboveWallMode: 'none' })}
                              className={`min-h-[38px] px-2 py-1 rounded-lg text-[11px] font-semibold transition-colors truncate ${
                                metrics.subAboveWallMode === 'none'
                                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/50'
                                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
                              }`}
                            >
                              تنتهي عند {formatNum(metrics.subWallHeightM)} م
                            </button>
                            <button
                              type="button"
                              aria-pressed={metrics.subAboveWallMode === 'paint_to_ceiling'}
                              onClick={() => update({ subAboveWallMode: 'paint_to_ceiling' })}
                              className={`min-h-[38px] px-2 py-1 rounded-lg text-[11px] font-semibold transition-colors truncate ${
                                metrics.subAboveWallMode === 'paint_to_ceiling'
                                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/50'
                                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
                              }`}
                            >
                              استكمال دهان/قصارة للسقف
                            </button>
                          </div>
                        </div>
                      </div>

                      {metrics.subEffectivePerimeterM > 0 && (
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400">
                          <span>
                            المحيط الفعلي:{' '}
                            <strong className="font-num text-cyan-300">
                              {formatNum(metrics.subEffectivePerimeterM)}
                            </strong>{' '}
                            م.ط
                          </span>
                          <span className="text-slate-600" aria-hidden="true">
                            ·
                          </span>
                          <span>
                            قبل الخصم:{' '}
                            <strong className="font-num text-slate-200">
                              {formatNum(metrics.subWallGross)}
                            </strong>{' '}
                            م²
                          </span>
                          {metrics.subAboveWallMode === 'paint_to_ceiling' &&
                            metrics.subAboveHeightM > 0 && (
                              <>
                                <span className="text-slate-600" aria-hidden="true">
                                  ·
                                </span>
                                <span className="text-cyan-300">
                                  شريط فوق الفرعي ({formatNum(metrics.subAboveHeightM)} م):{' '}
                                  <strong className="font-num">
                                    +{formatNum(metrics.subAboveNet)}
                                  </strong>{' '}
                                  م² للدهان{space.wallFullPlaster ? ' والقصارة' : ''}
                                </span>
                              </>
                            )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Non-blocking Isoperimetric Sanity Check */}
                  {metrics.isoperimetric.checked && !metrics.isoperimetric.isValid && (
                    <div
                      role="status"
                      className="flex items-start gap-2.5 rounded-xl bg-amber-500/10 border border-amber-500/35 px-3.5 py-2.5 text-xs leading-relaxed text-amber-200"
                    >
                      <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
                      <span>
                        <strong>تنبيه هندسي:</strong> المحيط{' '}
                        {metrics.isoperimetric.includesSubPerimeter
                          ? 'الإجمالي (رئيسي + فرعي)'
                          : 'الرئيسي'}{' '}
                        (
                        <span className="font-num">
                          {formatNum(metrics.isoperimetric.checkedPerimeterM)}
                        </span>{' '}
                        م.ط) أقل من الحد الأدنى الممكن هندسياً لمساحة{' '}
                        <span className="font-num">{formatNum(metrics.areaM2)}</span> م² (≈{' '}
                        <span className="font-num">
                          {formatNum(metrics.isoperimetric.minPossiblePerimeterM)}
                        </span>{' '}
                        م.ط). راجع القيم عند الحاجة (لا يمنع الحفظ).
                      </span>
                    </div>
                  )}

                  {/* Collapsible Optional Settings */}
                  <div className="rounded-xl bg-[#0b0f19]/50 border border-slate-800/80">
                    <button
                      type="button"
                      onClick={() => setShowApAdvanced((prev) => !prev)}
                      className="flex w-full items-center justify-between gap-2 min-h-[42px] px-3.5 py-2 text-xs font-semibold text-slate-300 hover:text-slate-100 transition-colors"
                    >
                      <span className="inline-flex items-center gap-2">
                        <SlidersHorizontal className="h-3.5 w-3.5 text-slate-400" />
                        <span>خيارات إضافية (قصارة فوق السقف / قواطع بلوك 10 سم)</span>
                      </span>
                      {showApAdvanced ? (
                        <ChevronUp className="h-4 w-4 text-slate-400" />
                      ) : (
                        <ChevronDown className="h-4 w-4 text-slate-400" />
                      )}
                    </button>

                    {showApAdvanced && (
                      <div className="border-t border-slate-800/80 p-3.5 space-y-3">
                        {metrics.hasFalseCeiling && (
                          <div className="space-y-1.5">
                            <button
                              type="button"
                              aria-pressed={Boolean(space.plasterAboveFalseCeiling)}
                              onClick={() =>
                                update({
                                  plasterAboveFalseCeiling: !space.plasterAboveFalseCeiling,
                                })
                              }
                              className={`flex w-full items-center justify-between gap-3 min-h-[42px] px-3 rounded-xl border text-xs font-semibold transition-colors ${
                                space.plasterAboveFalseCeiling
                                  ? 'bg-emerald-500/15 border-emerald-400/60 text-emerald-200'
                                  : 'bg-[#111827] border-slate-800 text-slate-300 hover:border-slate-700'
                              }`}
                            >
                              <span>
                                احتساب قصارة فوق السقف المستعار ({formatNum(metrics.ceilingDropM)} م
                                مخفية)
                              </span>
                              <span
                                className={
                                  space.plasterAboveFalseCeiling
                                    ? 'text-emerald-300'
                                    : 'text-slate-500'
                                }
                              >
                                {space.plasterAboveFalseCeiling ? 'نعم' : 'لا'}
                              </span>
                            </button>
                            {metrics.plasterAboveFalseCeiling && (
                              <p className="text-[11px] text-slate-400">
                                يُضاف{' '}
                                <strong className="font-num text-emerald-300">
                                  +{formatNum(metrics.aboveCeilingPlasterNet)}
                                </strong>{' '}
                                م² لبند القصارة فقط (لا يُضاف للسيراميك أو الدهان).
                              </p>
                            )}
                          </div>
                        )}

                        <div className="space-y-1.5">
                          <NumericInput
                            label="طول قواطع بلوك 10 سم للفراغات الفرعية (اختياري)"
                            value={space.subMasonryLengthM ?? 0}
                            placeholder="0"
                            onChange={(v) =>
                              update({ subMasonryLengthM: v > 0 ? v : undefined })
                            }
                            unit="م.ط"
                            accent="cyan"
                          />
                          {metrics.subMasonryAreaM2 > 0 ? (
                            <p className="text-[11px] text-cyan-300">
                              يُضاف{' '}
                              <strong className="font-num">
                                {formatNum(metrics.subMasonryAreaM2)}
                              </strong>{' '}
                              م² ({formatNum(metrics.subMasonryLengthM)} م.ط ×{' '}
                              {formatNum(metrics.subMasonryHeightM)} م) لبند بلوك 10 سم مباشرةً دون
                              مضاعفة السيراميك.
                            </p>
                          ) : (
                            <p className="text-[11px] text-slate-500">
                              اتركه فارغاً عند احتساب البلوك من تبويب «البلوك والطينة» أو من أداة
                              «التخطيط التلقائي».
                            </p>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Sub-Rooms Section specifically for Bathrooms / Prefab Bathrooms (hidden during pure prefab supply or area_perimeter mode) */}
            {isBath && !isPrefabSupply && !isAreaPerimeter && (
              <div className="rounded-xl bg-[#0b0f19]/75 border border-cyan-500/30 p-4 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h5 className="text-sm font-semibold text-cyan-300">
                      الفراغات الفرعية داخل الحمام / الخلاءات
                    </h5>
                    <p className="text-xs text-slate-400 mt-0.5">
                      الارتفاع الافتراضي 2 م (قابل للتعديل). ترك الأبعاد فارغة يأخذ أبعاد الفراغ
                      الفرعي 1 تلقائياً أو 1×1 م افتراضياً.
                    </p>
                  </div>

                  {/* Quick Count Selector (0..6) */}
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-medium text-slate-400 whitespace-nowrap">
                      عدد الفراغات الفرعية:
                    </span>
                    <div className="flex items-center gap-1">
                      {[0, 1, 2, 3, 4, 5, 6].map((cnt) => {
                        const active = space.subRooms.length === cnt;
                        return (
                          <button
                            key={cnt}
                            type="button"
                            onClick={() => setSubRoomsCount(cnt)}
                            className={`font-num min-h-[38px] min-w-[38px] px-2 rounded-lg border text-xs font-bold transition-colors ${
                              active
                                ? 'bg-cyan-500/20 border-cyan-400/70 text-cyan-200'
                                : 'bg-[#111827] border-slate-800 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                            }`}
                          >
                            {cnt}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {space.subRooms.length === 0 ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-slate-800 px-3.5 py-3 text-xs text-slate-400">
                    <span>لا توجد فراغات فرعية مضافة — يتم الحساب على الفراغ الرئيسي فقط.</span>
                    <button
                      type="button"
                      onClick={addSubRoom}
                      className="inline-flex items-center gap-1.5 font-semibold text-cyan-300 hover:text-cyan-200"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>إضافة فراغ فرعي</span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {space.subRooms.map((sr, idx) => {
                      const resolved = resolvedSubRooms[idx];
                      const isInherited =
                        resolved &&
                        (resolved.lengthSource === 'inherited' ||
                          resolved.widthSource === 'inherited');
                      const isDefault =
                        resolved &&
                        !isInherited &&
                        (resolved.lengthSource === 'default' ||
                          resolved.widthSource === 'default');
                      const isSubOpen = openSubRoomId === sr.id;

                      return (
                        <div
                          key={sr.id}
                          className={`rounded-xl bg-[#111827]/70 border transition-colors ${
                            isSubOpen ? 'border-cyan-500/45' : 'border-slate-800/80'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 px-3 py-2.5">
                            <button
                              type="button"
                              onClick={() => setOpenSubRoomId(isSubOpen ? null : sr.id)}
                              className="flex flex-1 min-w-0 items-center justify-between gap-2 text-right"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#0b0f19] border border-slate-800 text-cyan-300">
                                  {isSubOpen ? (
                                    <ChevronUp className="h-3.5 w-3.5" />
                                  ) : (
                                    <ChevronDown className="h-3.5 w-3.5" />
                                  )}
                                </span>
                                <span className="font-num text-xs font-bold text-slate-400 shrink-0">
                                  #{idx + 1}
                                </span>
                                <span className="text-xs sm:text-sm font-bold text-slate-100 truncate">
                                  {sr.label.trim() || `فراغ فرعي ${idx + 1}`}
                                </span>
                              </div>
                              <div className="flex items-center gap-2 shrink-0 text-xs">
                                {resolved && (
                                  <span className="hidden sm:inline font-num text-slate-400">
                                    {formatNum(resolved.length)}×{formatNum(resolved.width)}×
                                    {formatNum(resolved.height)}م
                                  </span>
                                )}
                                <span className="font-num font-semibold text-cyan-300">
                                  {formatNum(resolved?.wallArea || 0)} م²
                                </span>
                              </div>
                            </button>

                            <button
                              type="button"
                              onClick={() => removeSubRoom(sr.id)}
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-800 bg-[#0b0f19] text-slate-400 hover:text-rose-400 hover:border-rose-500/40 transition-colors"
                              aria-label="حذف الفراغ الفرعي"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          {isSubOpen && (
                            <div className="border-t border-slate-800/80 p-3 space-y-2">
                              <div className="grid grid-cols-2 sm:grid-cols-12 gap-2.5 items-end">
                                <div className="col-span-2 sm:col-span-4 flex flex-col gap-1">
                                  <label className="text-[11px] text-slate-400">
                                    تسمية الفراغ الفرعي {idx + 1}
                                  </label>
                                  <input
                                    type="text"
                                    value={sr.label}
                                    onChange={(e) => updateSubRoom(sr.id, { label: e.target.value })}
                                    placeholder={`فراغ فرعي ${idx + 1}`}
                                    className="w-full min-h-[44px] rounded-xl bg-[#0b0f19] border border-slate-700/80 px-3 text-sm text-slate-100 outline-none focus:border-cyan-400/70"
                                  />
                                </div>
                                <NumericInput
                                  label="الطول (L)"
                                  value={sr.length}
                                  placeholder={resolved ? String(resolved.length) : '1'}
                                  onChange={(v) => updateSubRoom(sr.id, { length: v })}
                                  unit="م"
                                  accent="cyan"
                                  className="sm:col-span-2"
                                />
                                <NumericInput
                                  label="العرض (W)"
                                  value={sr.width}
                                  placeholder={resolved ? String(resolved.width) : '1'}
                                  onChange={(v) => updateSubRoom(sr.id, { width: v })}
                                  unit="م"
                                  accent="cyan"
                                  className="sm:col-span-2"
                                />
                                <NumericInput
                                  label="الارتفاع (H)"
                                  value={sr.height}
                                  placeholder={resolved ? String(resolved.height) : '2'}
                                  onChange={(v) => updateSubRoom(sr.id, { height: v })}
                                  unit="م"
                                  accent="cyan"
                                  className="sm:col-span-2"
                                />
                                <div className="col-span-2 sm:col-span-2 flex flex-col justify-center min-h-[44px] px-1.5 text-xs text-slate-400">
                                  <span>
                                    جدران:{' '}
                                    <strong className="font-num text-cyan-300">
                                      {formatNum(resolved?.wallArea || 0)}
                                    </strong>{' '}
                                    م²
                                  </span>
                                  <span className="font-num text-[11px] text-slate-500">
                                    {resolved
                                      ? `${formatNum(resolved.length)}×${formatNum(resolved.width)}×${formatNum(resolved.height)}م`
                                      : ''}
                                  </span>
                                </div>
                              </div>

                              {(isInherited || isDefault) && resolved && (
                                <div className="text-[11px] text-slate-400 flex items-center gap-1.5 pt-0.5">
                                  <span className={isInherited ? 'text-cyan-400' : 'text-amber-400'}>
                                    {isInherited
                                      ? `مطابق تلقائياً لأبعاد الفراغ الفرعي 1 (${formatNum(resolved.length)}×${formatNum(resolved.width)}×${formatNum(resolved.height)} م)`
                                      : `تم اعتماد الأبعاد الافتراضية تلقائياً (${formatNum(resolved.length)}×${formatNum(resolved.width)}×${formatNum(resolved.height)} م)`}
                                  </span>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {space.subRooms.length < 6 && (
                      <button
                        type="button"
                        onClick={addSubRoom}
                        className="w-full inline-flex items-center justify-center gap-1.5 min-h-[38px] rounded-xl border border-dashed border-cyan-500/40 bg-cyan-500/[0.04] hover:bg-cyan-500/12 text-xs font-semibold text-cyan-300 transition-colors"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>إضافة فراغ فرعي آخر</span>
                      </button>
                    )}
                  </div>
                )}

                {/* Automatic Aluminum Doors Calculator Bar */}
                <div className="rounded-xl bg-[#111827]/90 border border-emerald-500/30 p-3 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                      <DoorOpen className="h-4 w-4 text-emerald-400 shrink-0" />
                      <span>أبواب الألمنيوم التلقائية للخلاءات</span>
                    </div>
                    <p className="text-xs text-slate-400 font-num">
                      عدد الفراغات ({bathAlumCount}) × {formatNum(bathAlumWidth)} م × الارتفاع (
                      {formatNum(bathAlumHeight)} م) ={' '}
                      <strong className="text-emerald-300">
                        {formatNum(bathAlumCount * bathAlumWidth * bathAlumHeight)} م²
                      </strong>
                      {mult > 1 && calc.boq.doorsAluminum > 0 && (
                        <span className="text-slate-500">
                          {' '}
                          (الإجمالي مع التكرار: {formatNum(calc.boq.doorsAluminum)} م²)
                        </span>
                      )}
                    </p>
                  </div>
                  <NumericInput
                    label="الارتفاع المطلوب للباب (افتراضي 2 م)"
                    value={bathAlumHeight}
                    onChange={handleBathAlumHeightChange}
                    unit="م"
                    accent="emerald"
                    className="sm:w-52"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Live Geometry Summary Strip */}
          {isAreaPerimeter ? (
            <div className="rounded-xl bg-[#0b0f19] border border-slate-800/90 px-4 py-3 text-xs space-y-2">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>
                  <span className="text-slate-400">الأرضية: </span>
                  <strong className="font-num text-emerald-400">
                    {formatNum(metrics.areaM2)}
                  </strong>{' '}
                  <span className="text-slate-500">م²</span>
                </span>
                <span className="text-slate-700" aria-hidden="true">
                  ·
                </span>
                <span>
                  <span className="text-slate-400">السقف: </span>
                  <strong className="font-num text-slate-200">
                    {formatNum(metrics.ceilingAreaM2)}
                  </strong>{' '}
                  <span className="text-slate-500">م²</span>
                  {metrics.hasFalseCeiling && metrics.estimatedCeilingTiles60 > 0 && (
                    <span className="text-slate-400">
                      {' '}
                      (≈{' '}
                      <span className="font-num text-cyan-300">
                        {metrics.estimatedCeilingTiles60}
                      </span>{' '}
                      بلاطة)
                    </span>
                  )}
                </span>
                <span className="text-slate-700" aria-hidden="true">
                  ·
                </span>
                <span>
                  <span className="text-slate-400">خصم الفتحات: </span>
                  <strong className="font-num text-amber-400">
                    -{formatNum(metrics.totalWallDeduction)}
                  </strong>{' '}
                  <span className="text-slate-500">م²</span>
                </span>
                {mult > 1 && (
                  <>
                    <span className="text-slate-700" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-cyan-300 font-medium">
                      × <span className="font-num font-bold">{mult}</span> متماثل
                    </span>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-2 border-t border-slate-800/80">
                <span>
                  <span className="text-slate-400">
                    رئيسي (<span className="font-num">{formatNum(metrics.mainPerimeterM)}</span> م.ط
                    × <span className="font-num">{formatNum(metrics.mainFinishHeightM)}</span> م):{' '}
                  </span>
                  <strong className="font-num text-slate-100">
                    {formatNum(metrics.mainWallNet)}
                  </strong>{' '}
                  <span className="text-slate-500">م²</span>
                </span>
                {metrics.subEffectivePerimeterM > 0 && (
                  <>
                    <span className="text-slate-700" aria-hidden="true">
                      |
                    </span>
                    <span>
                      <span className="text-slate-400">
                        فرعي (
                        <span className="font-num">
                          {formatNum(metrics.subEffectivePerimeterM)}
                        </span>{' '}
                        م.ط × <span className="font-num">{formatNum(metrics.subWallHeightM)}</span>{' '}
                        م):{' '}
                      </span>
                      <strong className="font-num text-cyan-300">
                        {formatNum(metrics.subWallNet)}
                      </strong>{' '}
                      <span className="text-slate-500">م²</span>
                    </span>
                  </>
                )}
                <span className="text-slate-700" aria-hidden="true">
                  |
                </span>
                <span>
                  <span className="text-slate-300 font-medium">
                    {space.wallCeramic ? 'المجموع الصافي للسيراميك: ' : 'المجموع الصافي للجدران: '}
                  </span>
                  <strong className="font-num text-emerald-400">
                    {formatNum(metrics.totalWallNet)}
                  </strong>{' '}
                  <span className="text-slate-500">م²</span>
                </span>
                {metrics.subAboveNet > 0 && (
                  <>
                    <span className="text-slate-700" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-cyan-300">
                      فوق الفرعي (دهان):{' '}
                      <strong className="font-num">+{formatNum(metrics.subAboveNet)}</strong> م²
                    </span>
                  </>
                )}
                {metrics.aboveCeilingPlasterNet > 0 && (
                  <>
                    <span className="text-slate-700" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-emerald-300">
                      فوق السقف (قصارة):{' '}
                      <strong className="font-num">
                        +{formatNum(metrics.aboveCeilingPlasterNet)}
                      </strong>{' '}
                      م²
                    </span>
                  </>
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl bg-[#0b0f19] border border-slate-800/90 px-4 py-3 text-xs">
              <div>
                <span className="text-slate-400">
                  {isBath ? 'أرضية / سقف: ' : 'مساحة الأرضية: '}
                </span>
                <span className="font-num font-semibold text-emerald-400">
                  {formatNum(calc.singleFloorArea)}
                </span>
                <span className="text-slate-500"> م²</span>
              </div>
              <span className="text-slate-700" aria-hidden="true">
                /
              </span>
              {isBath && calc.singleSubRoomsWallArea > 0 ? (
                <>
                  <div>
                    <span className="text-slate-400">جدران الفراغ الرئيسي: </span>
                    <span className="font-num font-semibold text-slate-200">
                      {formatNum(calc.singleMainWallArea)}
                    </span>
                    <span className="text-slate-500"> م²</span>
                  </div>
                  <span className="text-slate-700" aria-hidden="true">
                    /
                  </span>
                  <div>
                    <span className="text-slate-400">جدران الفراغات الفرعية: </span>
                    <span className="font-num font-semibold text-cyan-300">
                      +{formatNum(calc.singleSubRoomsWallArea)}
                    </span>
                    <span className="text-slate-500"> م²</span>
                  </div>
                </>
              ) : (
                <div>
                  <span className="text-slate-400">إجمالي الجدران: </span>
                  <span className="font-num font-semibold text-slate-200">
                    {formatNum(calc.singleGrossWallArea)}
                  </span>
                  <span className="text-slate-500"> م²</span>
                </div>
              )}
              <span className="text-slate-700" aria-hidden="true">
                /
              </span>
              <div>
                <span className="text-slate-400">خصم الفتحات: </span>
                <span className="font-num font-semibold text-amber-400">
                  -{formatNum(calc.singleOpeningsArea)}
                </span>
                <span className="text-slate-500"> م²</span>
              </div>
              <span className="text-slate-700" aria-hidden="true">
                /
              </span>
              <div>
                <span className="text-slate-400">صافي الجدران: </span>
                <span className="font-num font-semibold text-cyan-300">
                  {formatNum(calc.singleNetWallArea)}
                </span>
                <span className="text-slate-500"> م²</span>
              </div>
              {mult > 1 && (
                <>
                  <span className="text-slate-700" aria-hidden="true">
                    /
                  </span>
                  <div className="text-cyan-300 font-medium">
                    جميع الكميات مضروبة تلقائياً × <span className="font-num font-bold">{mult}</span>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Quick Inner Section Tabs (Fast Mobile Navigation — 1 tap to any section) */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 rounded-xl bg-[#0b0f19] border border-slate-800 p-1">
            <button
              type="button"
              onClick={() => setActiveSection('finishes')}
              className={`min-h-[42px] px-2 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold leading-tight text-center transition-colors ${
                activeSection === 'finishes'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              التشطيبات والأسقف
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('mechanics')}
              className={`min-h-[42px] px-2 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold leading-tight text-center transition-colors ${
                activeSection === 'mechanics'
                  ? 'bg-cyan-500/20 text-cyan-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              الميكانيك والصحية{mepSummary.enabledSystemsCount > 0 ? ` (${mepSummary.enabledSystemsCount})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('openings')}
              className={`min-h-[42px] px-2 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold leading-tight text-center transition-colors ${
                activeSection === 'openings'
                  ? 'bg-cyan-500/20 text-cyan-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              أبواب وشبابيك ({openingsCount})
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('masonry')}
              className={`min-h-[42px] px-2 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold leading-tight text-center transition-colors ${
                activeSection === 'masonry'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              بلوك وطينة{hasMasonryData ? ' ·' : ''}
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('extra')}
              className={`col-span-2 sm:col-span-1 min-h-[42px] px-2 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold leading-tight text-center transition-colors ${
                activeSection === 'extra'
                  ? 'bg-cyan-500/20 text-cyan-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              إضافي وصور وملاحظات{extraCount > 0 ? ` (${extraCount})` : ''}
            </button>
          </div>

          {/* SECTION 1: Finishes, Ceiling & Sink */}
          {activeSection === 'finishes' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-400">
                      تشطيبات الأرضيات والجدران
                    </span>
                    {!isPrefabSupply && isCeramicFloorMandatorySpaceType(space.spaceType) && (
                      <span className="text-[11px] font-semibold text-emerald-300">
                        أرضية الحمامات والخلاءات والبوفيه تُحسب تلقائياً ضمن سيراميك أرضيات
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {[
                      { key: 'floorGrinding' as const, label: 'جلي أرضيات' },
                      { key: 'floorCeramic' as const, label: 'سيراميك أرضيات' },
                      { key: 'floorTiles' as const, label: 'توريد بلاط' },
                      { key: 'floorGranite' as const, label: 'توريد غرانيت' },
                      { key: 'wallPaint' as const, label: 'دهان جدران' },
                      { key: 'wallCeramic' as const, label: 'سيراميك جدران' },
                      { key: 'wallFullPlaster' as const, label: 'طينة كامل الجدران' },
                    ]
                      .filter(
                        (toggle) =>
                          !(
                            !isPrefabSupply &&
                            isCeramicFloorMandatorySpaceType(space.spaceType) &&
                            toggle.key === 'floorTiles'
                          )
                      )
                      .map((toggle) => {
                        const mandatoryCeramic =
                          !isPrefabSupply && isCeramicFloorMandatorySpaceType(space.spaceType);
                        const active =
                          toggle.key === 'floorCeramic' && mandatoryCeramic
                            ? Boolean(space.floorCeramic || space.floorTiles)
                            : Boolean(space[toggle.key]);
                        const handleToggle = () => {
                          if (toggle.key === 'floorCeramic' && mandatoryCeramic) {
                            update({ floorCeramic: !active, floorTiles: false });
                            return;
                          }
                          if (toggle.key === 'floorGranite' && !active) {
                            update({ floorGranite: true, floorGrinding: false, floorTiles: false });
                            return;
                          }
                          if (toggle.key === 'floorTiles' && !active) {
                            update({ floorTiles: true, floorGranite: false });
                            return;
                          }
                          if (toggle.key === 'floorGrinding' && !active) {
                            update({ floorGrinding: true, floorGranite: false });
                            return;
                          }
                          update({ [toggle.key]: !active });
                        };
                        return (
                          <button
                            key={toggle.key}
                            type="button"
                            onClick={handleToggle}
                            className={`min-h-[42px] px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap ${
                              active
                                ? 'bg-emerald-500/15 border-emerald-400/60 text-emerald-300'
                                : 'bg-[#0b0f19] border-slate-800 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                            }`}
                          >
                            {toggle.label}
                          </button>
                        );
                      })}

                    <button
                      type="button"
                      onClick={() => {
                        if (isPlasterRepairOn) {
                          update({ plasterRepairEnabled: false });
                        } else {
                          const existing =
                            Array.isArray(space.plasterRepairEntries) &&
                            space.plasterRepairEntries.length > 0
                              ? space.plasterRepairEntries
                              : plasterRepairEntries;
                          update({
                            plasterRepairEnabled: true,
                            plasterRepairEntries: existing,
                          });
                        }
                      }}
                      className={`min-h-[42px] px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap ${
                        isPlasterRepairOn
                          ? 'bg-amber-500/15 border-amber-400/60 text-amber-300'
                          : 'bg-[#0b0f19] border-slate-800 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                      }`}
                    >
                      إصلاحات طينة
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        update({
                          skirtingEnabled: !isSkirtingOn,
                          skirtingMode: space.skirtingMode || 'auto',
                        })
                      }
                      className={`min-h-[42px] px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap ${
                        isSkirtingOn
                          ? 'bg-emerald-500/15 border-emerald-400/60 text-emerald-300'
                          : 'bg-[#0b0f19] border-slate-800 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                      }`}
                    >
                      نعلات (م.ط)
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        update({
                          marbleThresholdEnabled: !isThresholdOn,
                          marbleThresholdMode: space.marbleThresholdMode || 'auto',
                        })
                      }
                      className={`min-h-[42px] px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap ${
                        isThresholdOn
                          ? 'bg-cyan-500/15 border-cyan-400/60 text-cyan-300'
                          : 'bg-[#0b0f19] border-slate-800 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                      }`}
                    >
                      براطيش رخام (م.ط)
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="text-xs font-medium text-slate-400 block">
                    {isAreaPerimeter
                      ? `نوع السقف (المساحة: ${formatNum(metrics.ceilingAreaM2)} م²)`
                      : 'نوع السقف (يعتمد مساحة الأرضية)'}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {CEILING_LIST.map((ct) => {
                      const active = space.ceilingType === ct;
                      return (
                        <button
                          key={ct}
                          type="button"
                          onClick={() => {
                            if (isAreaPerimeter) {
                              if (ct === 'tiles_60x60') {
                                update({
                                  ceilingType: ct,
                                  hasFalseCeiling: true,
                                  ceilingDropM: space.ceilingDropM ?? DEFAULT_FALSE_CEILING_DROP_M,
                                });
                              } else if (
                                ct === 'none' ||
                                ct === 'paint' ||
                                ct === 'plaster' ||
                                ct === 'plaster_and_paint' ||
                                ct === 'ceramic'
                              ) {
                                update({ ceilingType: ct, hasFalseCeiling: false });
                              } else {
                                update({ ceilingType: ct });
                              }
                            } else {
                              update({ ceilingType: ct });
                            }
                          }}
                          className={`min-h-[42px] px-3 py-2 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap ${
                            active
                              ? 'bg-cyan-500/15 border-cyan-400/60 text-cyan-300'
                              : 'bg-[#0b0f19] border-slate-800 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                          }`}
                        >
                          {CEILING_TYPE_LABELS[ct]}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Floor Tile Repair Percentage (appears when BOTH جلي أرضيات and توريد بلاط are active on non-ceramic-mandatory spaces) */}
              {(isPrefabSupply || !isCeramicFloorMandatorySpaceType(space.spaceType)) &&
                space.floorGrinding &&
                space.floorTiles && (
                <div className="rounded-xl bg-emerald-500/5 border border-emerald-500/35 p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-xs font-bold text-emerald-300 block">
                        نسبة الإصلاح لتوريد البلاط (% من مساحة الغرفة)
                      </span>
                      <span className="text-[11px] text-slate-400">
                        توريد بلاط = مساحة الغرفة ({formatNum(calc.singleFloorArea * mult)} م²) ×{' '}
                        {formatNum(Math.min(100, Math.max(0, space.floorTileRepairPercent ?? 100)))}
                        % ={' '}
                        <strong className="font-num text-emerald-300">
                          {formatNum(calc.boq.floorTiles)} م²
                        </strong>
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {[10, 20, 25, 30, 50, 100].map((pct) => {
                        const currentPct = space.floorTileRepairPercent ?? 100;
                        const isPctActive = Math.abs(currentPct - pct) < 0.01;
                        return (
                          <button
                            key={pct}
                            type="button"
                            onClick={() => update({ floorTileRepairPercent: pct })}
                            className={`font-num min-h-[34px] px-2.5 rounded-lg border text-xs font-bold transition-colors ${
                              isPctActive
                                ? 'bg-emerald-500/20 border-emerald-400/70 text-emerald-200'
                                : 'bg-[#0b0f19] border-slate-800 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {pct}%
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                    <NumericInput
                      label="نسبة الإصلاح المئوية"
                      value={space.floorTileRepairPercent ?? 100}
                      onChange={(v) =>
                        update({ floorTileRepairPercent: Math.min(100, Math.max(0, v)) })
                      }
                      unit="%"
                      min={0}
                    />
                    <div className="min-h-[44px] rounded-xl bg-[#0b0f19] border border-slate-800 px-3.5 py-2 flex items-center justify-between text-xs">
                      <span className="text-slate-400">كمية توريد البلاط المحسوبة:</span>
                      <span className="font-num text-sm font-bold text-emerald-400">
                        {formatNum(calc.boq.floorTiles)} م²
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Plaster Repairs (إصلاحات طينة): % of wall area, dims, both, direct, multi-entry */}
              {isPlasterRepairOn && renderPlasterRepairsPanel()}

              {/* Skirting (نعلات) & Marble Thresholds (براطيش رخام) Editable Cards */}
              {(isSkirtingOn || isThresholdOn) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {isSkirtingOn && (
                    <div className="rounded-xl bg-[#0b0f19]/80 border border-emerald-500/30 p-3.5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="text-xs font-bold text-emerald-300 block">
                            نعلات — طول الجدران التلقائي ({formatNum(autoSkirtingVal)} م.ط)
                          </span>
                          <span className="text-[11px] text-slate-400">
                            {isAreaPerimeter
                              ? 'يحسب محيط الجدران الرئيسي تلقائياً مع إمكانية التعديل اليدوي'
                              : 'يحسب 2 × (الطول + العرض) تلقائياً مع إمكانية التعديل اليدوي'}
                          </span>
                        </div>
                        {space.skirtingMode === 'manual' && (
                          <button
                            type="button"
                            onClick={() => update({ skirtingMode: 'auto' })}
                            className="text-xs font-semibold text-cyan-400 hover:text-cyan-300 whitespace-nowrap"
                          >
                            استعادة التلقائي ({formatNum(autoSkirtingVal)})
                          </button>
                        )}
                      </div>
                      <div className="flex items-end gap-3">
                        <NumericInput
                          label="كمية النعلات للفراغ"
                          value={displaySkirtingVal}
                          onChange={(v) =>
                            update({
                              skirtingEnabled: true,
                              skirtingMode: 'manual',
                              skirtingLength: v,
                            })
                          }
                          unit="م.ط"
                          className="flex-1"
                        />
                        {mult > 1 && (
                          <div className="pb-2 text-xs text-slate-400 whitespace-nowrap">
                            الإجمالي:{' '}
                            <strong className="font-num text-emerald-400">
                              {formatNum(calc.boq.skirting)} م.ط
                            </strong>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {isThresholdOn && (
                    <div className="rounded-xl bg-[#0b0f19]/80 border border-cyan-500/30 p-3.5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="text-xs font-bold text-cyan-300 block">
                            براطيش رخام — التلقائي ({formatNum(autoThresholdVal)} م.ط)
                          </span>
                          <span className="text-[11px] text-slate-400">
                            {isBath
                              ? `${space.subRooms.length} فراغات فرعية × 0.8 + 1 م.ط للباب الخارجي`
                              : '1 م.ط تلقائياً لباب الفراغ (قابل للتعديل)'}
                          </span>
                        </div>
                        {space.marbleThresholdMode === 'manual' && (
                          <button
                            type="button"
                            onClick={() => update({ marbleThresholdMode: 'auto' })}
                            className="text-xs font-semibold text-cyan-400 hover:text-cyan-300 whitespace-nowrap"
                          >
                            استعادة التلقائي ({formatNum(autoThresholdVal)})
                          </button>
                        )}
                      </div>
                      <div className="flex items-end gap-3">
                        <NumericInput
                          label="طول البراطيش للفراغ"
                          value={displayThresholdVal}
                          onChange={(v) =>
                            update({
                              marbleThresholdEnabled: true,
                              marbleThresholdMode: 'manual',
                              marbleThresholdLength: v,
                            })
                          }
                          unit="م.ط"
                          accent="cyan"
                          className="flex-1"
                        />
                        {mult > 1 && (
                          <div className="pb-2 text-xs text-slate-400 whitespace-nowrap">
                            الإجمالي:{' '}
                            <strong className="font-num text-cyan-300">
                              {formatNum(calc.boq.marbleThresholds)} م.ط
                            </strong>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Sink Input (auto-revealed for Buffet/Kitchen, also toggleable) */}
              {showSinkInput ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end rounded-xl bg-cyan-500/5 border border-cyan-500/30 p-3.5">
                  <NumericInput
                    label="طول المجلى (بوفيه / مطبخ)"
                    value={space.sinkLength}
                    onChange={(v) => update({ sinkLength: v })}
                    unit="م.ط"
                    accent="cyan"
                  />
                  <div className="sm:col-span-2 flex items-center justify-between gap-2 text-xs text-slate-400 pb-2">
                    <span>
                      إجمالي المجلى المحسوب:{' '}
                      <strong className="font-num text-cyan-300">{formatNum(calc.boq.sink)}</strong>{' '}
                      م.ط
                    </span>
                    {space.spaceType !== 'buffet_kitchen' && (
                      <button
                        type="button"
                        onClick={() => {
                          setSinkManuallyShown(false);
                          update({ sinkLength: 0 });
                        }}
                        className="text-xs text-slate-500 hover:text-rose-400 transition-colors"
                      >
                        إخفاء المجلى
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setSinkManuallyShown(true)}
                  className="text-xs font-medium text-slate-400 hover:text-cyan-300 transition-colors"
                >
                  + إضافة طول مجلى (م.ط) لهذا الفراغ
                </button>
              )}
            </div>
          )}

          {/* SECTION 1.5: Mechanics & Plumbing (HVAC / VRF / Exhaust / Ventilation / Plumbing) */}
          {activeSection === 'mechanics' && (
            <SpaceMechanicsPanel
              space={space}
              singleFloorArea={calc.singleFloorArea}
              singleHeight={safeNum(space.height) > 0 ? safeNum(space.height) : 3}
              config={effectiveMechanicsConfig}
              currency={currency}
              onChangeSpace={onChange}
              onExportMechanicsExcel={onExportMechanicsExcel}
            />
          )}

          {/* SECTION 2: Openings — Doors & Windows */}
          {activeSection === 'openings' && (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            {/* Doors */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <DoorOpen className="h-4 w-4 text-emerald-400" />
                  <h5 className="text-sm font-semibold text-slate-200">
                    الأبواب ({space.doors.length})
                  </h5>
                </div>
                <button
                  type="button"
                  onClick={addDoor}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 transition-colors whitespace-nowrap"
                >
                  <Plus className="h-4 w-4" />
                  <span>إضافة باب</span>
                </button>
              </div>

              {space.doors.length === 0 ? (
                <p className="text-xs text-slate-500 py-2">
                  لا توجد أبواب مضافة — تُخصم مساحة الأبواب تلقائياً من الجدران عند إضافتها.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {space.doors.map((d, dIdx) => {
                    const area = safeNum(d.width) * safeNum(d.height) * safeNum(d.count);
                    const grilleKg = area * 16 * mult;
                    const isAlumDoor = d.type === 'aluminum' || d.type === 'maint_aluminum';
                    const resultVal =
                      d.type === 'iron_single' || d.type === 'iron_double'
                        ? `${formatNum(area * 40 * mult)} كغ`
                        : d.type === 'maint_single' ||
                          d.type === 'maint_double' ||
                          d.type === 'maint_aluminum'
                        ? `${formatNum(safeNum(d.count) * mult)} عدد`
                        : `${formatNum(area * mult)} م²`;
                    const isDoorOpen = openDoorId === d.id;
                    const doorMetric = isAreaPerimeter
                      ? metrics.openingDetailByKey[`d:${d.id}`]
                      : undefined;
                    const doorZone = doorMetric?.zone ?? 'main';
                    const doorDeduct = doorMetric ? doorMetric.zoneOverlapArea : area;

                    return (
                      <div
                        key={d.id}
                        className={`rounded-xl bg-[#0b0f19]/80 border transition-colors ${
                          isDoorOpen ? 'border-emerald-500/45' : 'border-slate-800'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 px-3 py-2.5">
                          <button
                            type="button"
                            onClick={() => setOpenDoorId(isDoorOpen ? null : d.id)}
                            className="flex flex-1 min-w-0 items-center justify-between gap-2 text-right"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#111827] border border-slate-800 text-emerald-400">
                                {isDoorOpen ? (
                                  <ChevronUp className="h-3.5 w-3.5" />
                                ) : (
                                  <ChevronDown className="h-3.5 w-3.5" />
                                )}
                              </span>
                              <span className="font-num text-xs font-bold text-emerald-300 shrink-0">
                                باب {dIdx + 1}
                              </span>
                              <span className="text-xs text-slate-300 truncate">
                                {DOOR_TYPE_LABELS[d.type].label}
                              </span>
                              {isAreaPerimeter && (
                                <span
                                  className={`text-[11px] shrink-0 ${
                                    doorZone === 'sub' ? 'text-cyan-400' : 'text-slate-400'
                                  }`}
                                >
                                  · {doorZone === 'sub' ? 'فرعي' : 'رئيسي'}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 shrink-0 text-xs">
                              <span className="hidden sm:inline font-num text-slate-400">
                                {formatNum(d.width)}×{formatNum(d.height)}م ×{formatNum(d.count)}
                              </span>
                              <span className="font-num font-bold text-emerald-400">{resultVal}</span>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => removeDoor(d.id)}
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-800 text-slate-400 hover:border-rose-500/40 hover:text-rose-400 transition-colors"
                            aria-label="حذف الباب"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        {!isDoorOpen && (d.note || '').trim() && (
                          <div className="border-t border-slate-800/60 px-3 py-1.5 text-[11px] text-amber-300/90 truncate">
                            ملاحظة: {(d.note || '').trim()}
                          </div>
                        )}

                        {isDoorOpen && (
                          <div className="border-t border-slate-800/80 p-3 space-y-2.5">
                            <select
                              value={d.type}
                              onChange={(e) =>
                                updateDoor(d.id, { type: e.target.value as DoorType })
                              }
                              className="w-full min-h-[42px] rounded-xl bg-[#111827] border border-slate-700/80 px-3 text-xs font-medium text-slate-100 outline-none focus:border-emerald-400/70"
                            >
                              {Object.entries(DOOR_TYPE_LABELS).map(([k, meta]) => (
                                <option key={k} value={k}>
                                  {meta.label} ({meta.unit})
                                </option>
                              ))}
                            </select>

                            <div className="grid grid-cols-3 gap-2">
                              <NumericInput
                                label="العرض (W)"
                                value={d.width}
                                onChange={(v) => updateDoor(d.id, { width: v })}
                                unit="م"
                              />
                              <NumericInput
                                label="الارتفاع (H)"
                                value={d.height}
                                onChange={(v) => updateDoor(d.id, { height: v })}
                                unit="م"
                              />
                              <NumericInput
                                label="العدد (N)"
                                value={d.count}
                                onChange={(v) => updateDoor(d.id, { count: v })}
                              />
                            </div>

                            {isAreaPerimeter && (
                              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                                <span className="text-[11px] font-medium text-slate-400">
                                  نطاق الخصم (من أي محيط)
                                </span>
                                <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#111827] border border-slate-800 p-1">
                                  <button
                                    type="button"
                                    aria-pressed={doorZone === 'main'}
                                    onClick={() => updateDoor(d.id, { wallZone: 'main' })}
                                    className={`min-h-[34px] px-3 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap ${
                                      doorZone === 'main'
                                        ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/50'
                                        : 'text-slate-400 hover:text-slate-200 border border-transparent'
                                    }`}
                                  >
                                    رئيسي
                                  </button>
                                  <button
                                    type="button"
                                    aria-pressed={doorZone === 'sub'}
                                    onClick={() => updateDoor(d.id, { wallZone: 'sub' })}
                                    className={`min-h-[34px] px-3 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap ${
                                      doorZone === 'sub'
                                        ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/50'
                                        : 'text-slate-400 hover:text-slate-200 border border-transparent'
                                    }`}
                                  >
                                    فرعي
                                  </button>
                                </div>
                              </div>
                            )}

                            {isBath &&
                              !isAreaPerimeter &&
                              isAlumDoor &&
                              space.subRooms.length > 0 &&
                              d.count !== space.subRooms.length && (
                                <button
                                  type="button"
                                  onClick={() => updateDoor(d.id, { count: space.subRooms.length })}
                                  className="text-[11px] font-medium text-cyan-400 hover:text-cyan-300 transition-colors"
                                >
                                  تعيين العدد تلقائياً حسب الفراغات الفرعية ({space.subRooms.length})
                                </button>
                              )}

                            {/* Door Iron Security Grille Toggle */}
                            <div className="pt-0.5">
                              <button
                                type="button"
                                onClick={() =>
                                  updateDoor(d.id, { hasIronGrille: !d.hasIronGrille })
                                }
                                className={`flex w-full items-center justify-between min-h-[40px] px-3 rounded-xl border text-xs font-semibold transition-colors ${
                                  d.hasIronGrille
                                    ? 'bg-cyan-500/15 border-cyan-400/60 text-cyan-300'
                                    : 'bg-[#111827] border-slate-800 text-slate-400 hover:text-slate-200'
                                }`}
                              >
                                <span>حماية حديد للباب</span>
                                <span className="font-num text-[11px]">
                                  {d.hasIronGrille ? `+${formatNum(grilleKg)} كغ` : '×16 كغ'}
                                </span>
                              </button>
                            </div>

                            {/* Door Individual Note */}
                            <div className="space-y-1 pt-0.5">
                              <label className="text-[11px] font-medium text-slate-400 block">
                                ملاحظات الباب (اختياري)
                              </label>
                              <input
                                type="text"
                                value={d.note || ''}
                                onChange={(e) => updateDoor(d.id, { note: e.target.value })}
                                placeholder="مثال: باب رئيسي مع قفل، جهة الشرق، صيانة مفصلات..."
                                className="w-full min-h-[40px] rounded-xl bg-[#111827] border border-slate-700/80 px-3 text-xs text-slate-100 placeholder:text-slate-600 outline-none focus:border-emerald-400/70"
                              />
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 pt-1">
                              <span>
                                خصم جدران{isAreaPerimeter ? ` (${doorZone === 'sub' ? 'فرعي' : 'رئيسي'})` : ''}:{' '}
                                <strong className="font-num text-amber-400">
                                  -{formatNum(doorDeduct)} م²
                                </strong>
                                {isAreaPerimeter && Math.abs(doorDeduct - area) > 0.005 && (
                                  <span className="text-[11px] text-slate-500">
                                    {' '}
                                    (من {formatNum(area)} م² — حسب الارتفاع)
                                  </span>
                                )}
                              </span>
                              <span>
                                الباب:{' '}
                                <strong className="font-num text-emerald-400">{resultVal}</strong>
                              </span>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}

                  <button
                    type="button"
                    onClick={addDoor}
                    className="w-full inline-flex items-center justify-center gap-1.5 min-h-[38px] rounded-xl border border-dashed border-emerald-500/40 bg-emerald-500/[0.04] hover:bg-emerald-500/12 text-xs font-semibold text-emerald-300 transition-colors"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>إضافة باب آخر</span>
                  </button>
                </div>
              )}
            </div>

            {/* Windows & Standalone Window Iron Grilles */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Grid2x2 className="h-4 w-4 text-cyan-400" />
                  <h5 className="text-sm font-semibold text-slate-200">
                    الشبابيك وحمايات الحديد ({space.windows.length})
                  </h5>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={addWindow}
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl border border-cyan-500/40 bg-cyan-500/10 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/20 transition-colors whitespace-nowrap"
                  >
                    <Plus className="h-4 w-4" />
                    <span>إضافة شباك</span>
                  </button>
                  <button
                    type="button"
                    onClick={addIronGrille}
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl border border-amber-500/45 bg-amber-500/10 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 transition-colors whitespace-nowrap"
                  >
                    <Shield className="h-3.5 w-3.5" />
                    <span>إضافة حماية حديد</span>
                  </button>
                  <button
                    type="button"
                    onClick={addMaintIronGrille}
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl border border-emerald-500/45 bg-emerald-500/10 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 transition-colors whitespace-nowrap"
                  >
                    <Shield className="h-3.5 w-3.5" />
                    <span>صيانة حمايات حديد</span>
                  </button>
                </div>
              </div>

              {space.windows.length === 0 ? (
                <p className="text-xs text-slate-500 py-2">
                  لا توجد شبابيك أو حمايات مضافة — يمكنك إضافة شباك، حماية حديد (×16 كغ)، أو صيانة حمايات حديد (م²).
                </p>
              ) : (
                <div className="space-y-2.5">
                  {space.windows.map((w, wIdx) => {
                    const isGrilleItem = w.type === 'iron_grille';
                    const isMaintGrilleItem = w.type === 'maint_iron_grille';
                    const isNonOpeningGrille = isGrilleItem || isMaintGrilleItem;
                    const isDirectGrilleArea = isGrilleItem && w.ironGrilleAreaM2 !== undefined;
                    const area = safeNum(w.width) * safeNum(w.height) * safeNum(w.count);
                    const grilleItemArea = isDirectGrilleArea ? safeNum(w.ironGrilleAreaM2) : area;
                    const grilleKg = area * 16 * mult;
                    const marbleMl = 2 * (safeNum(w.width) + safeNum(w.height)) * safeNum(w.count) * mult;
                    const winOut =
                      isGrilleItem
                        ? `${formatNum(grilleItemArea * 16 * mult)} كغ`
                        : isMaintGrilleItem
                        ? `${formatNum(area * mult)} م²`
                        : w.type === 'aluminum'
                        ? `${formatNum(area * 1.3 * mult)} م²`
                        : w.type === 'iron'
                        ? `${formatNum(area * 16 * mult)} كغ`
                        : w.type === 'maint_iron'
                        ? `${formatNum(area * mult)} م²`
                        : `${formatNum(safeNum(w.count) * mult)} عدد`;
                    const isWindowOpen = openWindowId === w.id;
                    const winMetric =
                      isAreaPerimeter && !isNonOpeningGrille
                        ? metrics.openingDetailByKey[`w:${w.id}`]
                        : undefined;
                    const winZone = winMetric?.zone ?? 'main';
                    const winDeduct = winMetric ? winMetric.zoneOverlapArea : area;

                    return (
                      <div
                        key={w.id}
                        className={`rounded-xl bg-[#0b0f19]/80 border transition-colors ${
                          isWindowOpen
                            ? isGrilleItem
                              ? 'border-amber-500/45'
                              : 'border-cyan-500/45'
                            : 'border-slate-800'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 px-3 py-2.5">
                          <button
                            type="button"
                            onClick={() => setOpenWindowId(isWindowOpen ? null : w.id)}
                            className="flex flex-1 min-w-0 items-center justify-between gap-2 text-right"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#111827] border border-slate-800 ${
                                  isGrilleItem ? 'text-amber-400' : 'text-cyan-400'
                                }`}
                              >
                                {isWindowOpen ? (
                                  <ChevronUp className="h-3.5 w-3.5" />
                                ) : (
                                  <ChevronDown className="h-3.5 w-3.5" />
                                )}
                              </span>
                              <span
                                className={`font-num text-xs font-bold shrink-0 ${
                                  isGrilleItem
                                    ? 'text-amber-300'
                                    : isMaintGrilleItem
                                    ? 'text-emerald-300'
                                    : 'text-cyan-300'
                                }`}
                              >
                                {isGrilleItem
                                  ? `حماية ${wIdx + 1}`
                                  : isMaintGrilleItem
                                  ? `صيانة حماية ${wIdx + 1}`
                                  : `شباك ${wIdx + 1}`}
                              </span>
                              <span className="text-xs text-slate-300 truncate">
                                {WINDOW_TYPE_LABELS[w.type].label}
                              </span>
                              {isAreaPerimeter && !isNonOpeningGrille && (
                                <span
                                  className={`text-[11px] shrink-0 ${
                                    winZone === 'sub' ? 'text-cyan-400' : 'text-slate-400'
                                  }`}
                                >
                                  · {winZone === 'sub' ? 'فرعي' : 'رئيسي'}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 shrink-0 text-xs">
                              <span className="hidden sm:inline font-num text-slate-400">
                                {isGrilleItem && isDirectGrilleArea
                                  ? `${formatNum(safeNum(w.ironGrilleAreaM2))} م²`
                                  : `${formatNum(w.width)}×${formatNum(w.height)}م ×${formatNum(w.count)}`}
                              </span>
                              <span
                                className={`font-num font-bold ${
                                  isGrilleItem ? 'text-amber-300' : 'text-cyan-300'
                                }`}
                              >
                                {winOut}
                              </span>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => removeWindow(w.id)}
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-800 text-slate-400 hover:border-rose-500/40 hover:text-rose-400 transition-colors"
                            aria-label={isGrilleItem ? 'حذف الحماية' : 'حذف الشباك'}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        {!isWindowOpen &&
                          ((w.note || '').trim() ||
                            (w.type === 'aluminum' && safeNum(w.ironGrilleAreaM2) > 0)) && (
                            <div className="border-t border-slate-800/60 px-3 py-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px]">
                              {w.type === 'aluminum' && safeNum(w.ironGrilleAreaM2) > 0 && (
                                <span className="font-num font-semibold text-amber-300">
                                  حماية نوافذ: {formatNum(safeNum(w.ironGrilleAreaM2))} م² ={' '}
                                  {formatNum(safeNum(w.ironGrilleAreaM2) * 16 * mult)} كغ
                                </span>
                              )}
                              {(w.note || '').trim() && (
                                <span className="text-amber-300/90 truncate">
                                  ملاحظة: {(w.note || '').trim()}
                                </span>
                              )}
                            </div>
                          )}

                        {isWindowOpen && (
                          <div className="border-t border-slate-800/80 p-3 space-y-2.5">
                            <select
                              value={w.type}
                              onChange={(e) => {
                                const nextType = e.target.value as WindowType;
                                if (nextType === 'iron_grille') {
                                  updateWindow(w.id, {
                                    type: nextType,
                                    hasIronGrille: false,
                                    hasMarbleSill: false,
                                    ironGrilleAreaM2:
                                      w.ironGrilleAreaM2 !== undefined
                                        ? w.ironGrilleAreaM2
                                        : area > 0
                                        ? undefined
                                        : 0,
                                  });
                                } else {
                                  updateWindow(w.id, { type: nextType });
                                }
                              }}
                              className="w-full min-h-[42px] rounded-xl bg-[#111827] border border-slate-700/80 px-3 text-xs font-medium text-slate-100 outline-none focus:border-cyan-400/70"
                            >
                              {Object.entries(WINDOW_TYPE_LABELS).map(([k, meta]) => (
                                <option key={k} value={k}>
                                  {meta.label} ({meta.unit})
                                </option>
                              ))}
                            </select>

                            {isGrilleItem ? (
                              <>
                                <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#111827] border border-slate-800 p-1">
                                  <button
                                    type="button"
                                    aria-pressed={isDirectGrilleArea}
                                    onClick={() =>
                                      updateWindow(w.id, {
                                        ironGrilleAreaM2:
                                          w.ironGrilleAreaM2 !== undefined
                                            ? w.ironGrilleAreaM2
                                            : Math.round(area * 100) / 100,
                                      })
                                    }
                                    className={`min-h-[34px] px-2 rounded-lg text-[11px] font-semibold transition-colors ${
                                      isDirectGrilleArea
                                        ? 'bg-amber-500/20 text-amber-200 border border-amber-400/50'
                                        : 'text-slate-400 hover:text-slate-200 border border-transparent'
                                    }`}
                                  >
                                    مساحة مباشرة (م²)
                                  </button>
                                  <button
                                    type="button"
                                    aria-pressed={!isDirectGrilleArea}
                                    onClick={() =>
                                      updateWindow(w.id, {
                                        ironGrilleAreaM2: undefined,
                                        ...(safeNum(w.width) <= 0 && safeNum(w.height) <= 0
                                          ? { width: 1.5, height: 1.2, count: Math.max(1, safeNum(w.count) || 1) }
                                          : {}),
                                      })
                                    }
                                    className={`min-h-[34px] px-2 rounded-lg text-[11px] font-semibold transition-colors ${
                                      !isDirectGrilleArea
                                        ? 'bg-amber-500/20 text-amber-200 border border-amber-400/50'
                                        : 'text-slate-400 hover:text-slate-200 border border-transparent'
                                    }`}
                                  >
                                    أبعاد (W × H × N)
                                  </button>
                                </div>

                                {isDirectGrilleArea ? (
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
                                    <NumericInput
                                      label="مساحة الحماية الحديدية (م²)"
                                      value={safeNum(w.ironGrilleAreaM2)}
                                      onChange={(v) =>
                                        updateWindow(w.id, { ironGrilleAreaM2: v })
                                      }
                                      unit="م²"
                                      placeholder="0"
                                      accent="cyan"
                                    />
                                    <div className="flex items-center justify-between min-h-[44px] rounded-xl bg-[#111827] border border-slate-800 px-3 text-xs">
                                      <span className="text-slate-400">الكمية بالكيلو (×16):</span>
                                      <span className="font-num text-sm font-bold text-amber-300">
                                        {formatNum(grilleItemArea * 16 * mult)} كغ
                                      </span>
                                    </div>
                                  </div>
                                ) : (
                                  <div className="grid grid-cols-3 gap-2">
                                    <NumericInput
                                      label="العرض (W)"
                                      value={w.width}
                                      onChange={(v) => updateWindow(w.id, { width: v })}
                                      unit="م"
                                      accent="cyan"
                                    />
                                    <NumericInput
                                      label="الارتفاع (H)"
                                      value={w.height}
                                      onChange={(v) => updateWindow(w.id, { height: v })}
                                      unit="م"
                                      accent="cyan"
                                    />
                                    <NumericInput
                                      label="العدد (N)"
                                      value={w.count}
                                      onChange={(v) => updateWindow(w.id, { count: v })}
                                      accent="cyan"
                                    />
                                  </div>
                                )}

                                {mult > 1 && grilleItemArea > 0 && (
                                  <p className="text-[11px] text-slate-400">
                                    شامل التكرار: {formatNum(grilleItemArea)} م² × 16 كغ ×{' '}
                                    {formatNum(mult)} فراغ ={' '}
                                    <strong className="font-num text-amber-300">
                                      {formatNum(grilleItemArea * 16 * mult)} كغ
                                    </strong>
                                  </p>
                                )}

                                <div className="space-y-1">
                                  <label className="text-[11px] font-medium text-slate-400 block">
                                    ملاحظات الحماية (اختياري)
                                  </label>
                                  <input
                                    type="text"
                                    value={w.note || ''}
                                    onChange={(e) => updateWindow(w.id, { note: e.target.value })}
                                    placeholder="مثال: حماية حديد ملبس للشبابيك الشمالية..."
                                    className="w-full min-h-[40px] rounded-xl bg-[#111827] border border-slate-700/80 px-3 text-xs text-slate-100 placeholder:text-slate-600 outline-none focus:border-amber-400/70"
                                  />
                                </div>

                                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                                  <span>لا يُخصم من الجدران</span>
                                  <span>
                                    الحماية:{' '}
                                    <strong className="font-num text-amber-300">{winOut}</strong>
                                  </span>
                                </div>
                              </>
                            ) : isMaintGrilleItem ? (
                              <>
                                <div className="grid grid-cols-3 gap-2">
                                  <NumericInput
                                    label="الطول (W)"
                                    value={w.width}
                                    onChange={(v) => updateWindow(w.id, { width: v })}
                                    unit="م"
                                    accent="emerald"
                                  />
                                  <NumericInput
                                    label="العرض / الارتفاع (H)"
                                    value={w.height}
                                    onChange={(v) => updateWindow(w.id, { height: v })}
                                    unit="م"
                                    accent="emerald"
                                  />
                                  <NumericInput
                                    label="العدد (N)"
                                    value={w.count}
                                    onChange={(v) => updateWindow(w.id, { count: v })}
                                    accent="emerald"
                                  />
                                </div>

                                <div className="space-y-1">
                                  <label className="text-[11px] font-medium text-slate-400 block">
                                    ملاحظات صيانة الحماية (اختياري)
                                  </label>
                                  <input
                                    type="text"
                                    value={w.note || ''}
                                    onChange={(e) => updateWindow(w.id, { note: e.target.value })}
                                    placeholder="مثال: دهان وتثبيت شبك حماية..."
                                    className="w-full min-h-[40px] rounded-xl bg-[#111827] border border-slate-700/80 px-3 text-xs text-slate-100 placeholder:text-slate-600 outline-none focus:border-emerald-400/70"
                                  />
                                </div>

                                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                                  <span>مساحة صافية (بدون ضرب ×16 كغ · لا يُخصم من الجدران)</span>
                                  <span>
                                    الصيانة:{' '}
                                    <strong className="font-num text-emerald-300">{winOut}</strong>
                                  </span>
                                </div>
                              </>
                            ) : (
                              <>
                                <div className="grid grid-cols-3 gap-2">
                                  <NumericInput
                                    label="العرض (W)"
                                    value={w.width}
                                    onChange={(v) => updateWindow(w.id, { width: v })}
                                    unit="م"
                                    accent="cyan"
                                  />
                                  <NumericInput
                                    label="الارتفاع (H)"
                                    value={w.height}
                                    onChange={(v) => updateWindow(w.id, { height: v })}
                                    unit="م"
                                    accent="cyan"
                                  />
                                  <NumericInput
                                    label="العدد (N)"
                                    value={w.count}
                                    onChange={(v) => updateWindow(w.id, { count: v })}
                                    accent="cyan"
                                  />
                                </div>

                                {isAreaPerimeter && (
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end pt-0.5">
                                    <NumericInput
                                      label="ارتفاع الجلسة (اختياري)"
                                      value={w.sillHeight ?? 0}
                                      placeholder="0"
                                      onChange={(v) =>
                                        updateWindow(w.id, { sillHeight: v > 0 ? v : undefined })
                                      }
                                      unit="م"
                                      accent="cyan"
                                    />
                                    <div className="space-y-1.5">
                                      <span className="text-xs font-medium text-slate-400 block">
                                        نطاق الخصم
                                      </span>
                                      <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#111827] border border-slate-800 p-1 min-h-[44px] items-center">
                                        <button
                                          type="button"
                                          aria-pressed={winZone === 'main'}
                                          onClick={() => updateWindow(w.id, { wallZone: 'main' })}
                                          className={`min-h-[34px] px-2 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap ${
                                            winZone === 'main'
                                              ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/50'
                                              : 'text-slate-400 hover:text-slate-200 border border-transparent'
                                          }`}
                                        >
                                          رئيسي
                                        </button>
                                        <button
                                          type="button"
                                          aria-pressed={winZone === 'sub'}
                                          onClick={() => updateWindow(w.id, { wallZone: 'sub' })}
                                          className={`min-h-[34px] px-2 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap ${
                                            winZone === 'sub'
                                              ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/50'
                                              : 'text-slate-400 hover:text-slate-200 border border-transparent'
                                          }`}
                                        >
                                          فرعي
                                        </button>
                                      </div>
                                    </div>
                                  </div>
                                )}

                                {/* Attached Quick Toggles on the SAME window card */}
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateWindow(
                                        w.id,
                                        !w.hasIronGrille
                                          ? { hasIronGrille: true, ironGrilleAreaM2: undefined }
                                          : { hasIronGrille: false }
                                      )
                                    }
                                    className={`flex items-center justify-between min-h-[40px] px-3 rounded-xl border text-xs font-semibold transition-colors ${
                                      w.hasIronGrille &&
                                      !(w.type === 'aluminum' && safeNum(w.ironGrilleAreaM2) > 0)
                                        ? 'bg-cyan-500/15 border-cyan-400/60 text-cyan-300'
                                        : 'bg-[#111827] border-slate-800 text-slate-400 hover:text-slate-200'
                                    }`}
                                  >
                                    <span>حماية حديد (تلقائي)</span>
                                    <span className="font-num text-[11px]">
                                      {w.hasIronGrille &&
                                      !(w.type === 'aluminum' && safeNum(w.ironGrilleAreaM2) > 0)
                                        ? `+${formatNum(grilleKg)} كغ`
                                        : '×16 كغ'}
                                    </span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateWindow(w.id, { hasMarbleSill: !w.hasMarbleSill })
                                    }
                                    className={`flex items-center justify-between min-h-[40px] px-3 rounded-xl border text-xs font-semibold transition-colors ${
                                      w.hasMarbleSill
                                        ? 'bg-emerald-500/15 border-emerald-400/60 text-emerald-300'
                                        : 'bg-[#111827] border-slate-800 text-slate-400 hover:text-slate-200'
                                    }`}
                                  >
                                    <span>ملبن رخام</span>
                                    <span className="font-num text-[11px]">
                                      {w.hasMarbleSill ? `+${formatNum(marbleMl)} م.ط` : 'محيط م.ط'}
                                    </span>
                                  </button>
                                </div>

                                {/* Window Individual Note */}
                                <div className="space-y-1">
                                  <label className="text-[11px] font-medium text-slate-400 block">
                                    ملاحظات الشباك (اختياري)
                                  </label>
                                  <input
                                    type="text"
                                    value={w.note || ''}
                                    onChange={(e) => updateWindow(w.id, { note: e.target.value })}
                                    placeholder="مثال: شباك دبل غلاس مع منخل، الواجهة الشمالية..."
                                    className="w-full min-h-[40px] rounded-xl bg-[#111827] border border-slate-700/80 px-3 text-xs text-slate-100 placeholder:text-slate-600 outline-none focus:border-cyan-400/70"
                                  />
                                </div>

                                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                                  <span>
                                    خصم جدران{isAreaPerimeter ? ` (${winZone === 'sub' ? 'فرعي' : 'رئيسي'})` : ''}:{' '}
                                    <strong className="font-num text-amber-400">
                                      -{formatNum(winDeduct)} م²
                                    </strong>
                                    {isAreaPerimeter && Math.abs(winDeduct - area) > 0.005 && (
                                      <span className="text-[11px] text-slate-500">
                                        {' '}
                                        (من {formatNum(area)} م² — حسب الارتفاع)
                                      </span>
                                    )}
                                  </span>
                                  <span>
                                    الشباك:{' '}
                                    <strong className="font-num text-cyan-300">{winOut}</strong>
                                  </span>
                                </div>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={addWindow}
                      className="w-full inline-flex items-center justify-center gap-1.5 min-h-[38px] rounded-xl border border-dashed border-cyan-500/40 bg-cyan-500/[0.04] hover:bg-cyan-500/12 text-xs font-semibold text-cyan-300 transition-colors"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>إضافة شباك آخر</span>
                    </button>
                    <button
                      type="button"
                      onClick={addIronGrille}
                      className="w-full inline-flex items-center justify-center gap-1.5 min-h-[38px] rounded-xl border border-dashed border-amber-500/40 bg-amber-500/[0.04] hover:bg-amber-500/12 text-xs font-semibold text-amber-300 transition-colors"
                    >
                      <Shield className="h-3.5 w-3.5" />
                      <span>إضافة حماية حديد</span>
                    </button>
                    <button
                      type="button"
                      onClick={addMaintIronGrille}
                      className="w-full inline-flex items-center justify-center gap-1.5 min-h-[38px] rounded-xl border border-dashed border-emerald-500/40 bg-emerald-500/[0.04] hover:bg-emerald-500/12 text-xs font-semibold text-emerald-300 transition-colors"
                    >
                      <Shield className="h-3.5 w-3.5" />
                      <span>صيانة حمايات حديد</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
          )}

          {/* SECTION 3: Masonry, Plastering (Auto 2x Link), & Demolition */}
          {activeSection === 'masonry' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Hammer className="h-4 w-4 text-emerald-400" />
                <span className="text-sm font-semibold text-slate-200">
                  بناء البلوك، الطينة التلقائية (×2)، والهدم
                </span>
              </div>
              {calc.boq.plaster > 0 && (
                <span className="text-xs text-slate-400">
                  إجمالي الطينة:{' '}
                  <strong className="font-num text-emerald-400">
                    {formatNum(calc.boq.plaster)}
                  </strong>{' '}
                  م²
                </span>
              )}
            </div>

            <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3.5">
                  {(
                    [
                      { key: 'block20', title: 'بناء بلوك 20 سم' },
                      { key: 'block15', title: 'بناء بلوك 15 سم' },
                      { key: 'block10', title: 'بناء بلوك 10 سم' },
                    ] as const
                  ).map(({ key, title }) => {
                    const walls = getMasonryWalls(space, key);
                    const totalThicknessArea = walls.reduce((acc, w) => acc + calcMasonryArea(w), 0);
                    return (
                      <div
                        key={key}
                        className="rounded-xl bg-[#0b0f19]/80 border border-slate-800 p-3.5 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-slate-100">{title}</span>
                            <span className="text-[11px] text-slate-400">
                              ({walls.length} {walls.length === 1 ? 'جدار' : 'جدران'})
                            </span>
                            {totalThicknessArea > 0 && (
                              <span className="font-num text-xs font-bold text-emerald-400">
                                {formatNum(totalThicknessArea * mult)} م²
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => addMasonryWall(key)}
                            className="inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/20 transition-colors"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>إضافة جدار</span>
                          </button>
                        </div>

                        <div className="space-y-2.5">
                          {walls.map((m, idx) => {
                            const area = calcMasonryArea(m);
                            const isPlasterOn = m.plasterEnabled !== false;
                            return (
                              <div
                                key={m.id || `${key}-${idx}`}
                                className="rounded-xl bg-[#111827]/75 border border-slate-800/90 p-3 space-y-2.5"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-2">
                                    <span className="font-num text-xs font-bold text-emerald-300">
                                      جدار {idx + 1}
                                    </span>
                                    <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#0b0f19] border border-slate-800">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateMasonryWall(key, idx, { mode: 'dims' })
                                        }
                                        className={`px-2 py-1 rounded-md text-[11px] font-medium ${
                                          m.mode === 'dims'
                                            ? 'bg-emerald-500/20 text-emerald-300'
                                            : 'text-slate-400'
                                        }`}
                                      >
                                        ط × ع
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateMasonryWall(key, idx, { mode: 'direct' })
                                        }
                                        className={`px-2 py-1 rounded-md text-[11px] font-medium ${
                                          m.mode === 'direct'
                                            ? 'bg-emerald-500/20 text-emerald-300'
                                            : 'text-slate-400'
                                        }`}
                                      >
                                        مباشر
                                      </button>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-2">
                                    <span className="font-num text-xs font-semibold text-slate-300">
                                      {formatNum(area * mult)} م²
                                    </span>
                                    {(walls.length > 1 || area > 0) && (
                                      <button
                                        type="button"
                                        onClick={() => removeMasonryWall(key, idx)}
                                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-800 text-slate-400 hover:border-rose-500/40 hover:text-rose-400 transition-colors"
                                        aria-label="حذف الجدار"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                  </div>
                                </div>

                                {m.mode === 'direct' ? (
                                  <NumericInput
                                    label="المساحة المباشرة"
                                    value={m.directArea}
                                    onChange={(v) =>
                                      updateMasonryWall(key, idx, { directArea: v })
                                    }
                                    unit="م²"
                                  />
                                ) : (
                                  <div className="grid grid-cols-2 gap-2">
                                    <NumericInput
                                      label="الطول"
                                      value={m.length}
                                      onChange={(v) => updateMasonryWall(key, idx, { length: v })}
                                      unit="م"
                                    />
                                    <NumericInput
                                      label="الارتفاع"
                                      value={m.height}
                                      onChange={(v) => updateMasonryWall(key, idx, { height: v })}
                                      unit="م"
                                    />
                                  </div>
                                )}

                                {/* Per-wall Plaster / Ceramic / None toggle */}
                                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px]">
                                  <span className="text-slate-400">
                                    {isPlasterOn ? (
                                      <>
                                        الوجهين (×2 ={' '}
                                        <strong className="font-num text-slate-200">
                                          {formatNum(area * 2 * mult)}
                                        </strong>{' '}
                                        م²) ←
                                      </>
                                    ) : (
                                      <span className="text-slate-500">بدون طينة أو سيراميك تلقائي</span>
                                    )}
                                  </span>
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateMasonryWall(key, idx, {
                                          plasterEnabled: true,
                                          targetFinish: 'plaster',
                                        })
                                      }
                                      className={`px-2 py-1 rounded-lg border text-[11px] font-semibold transition-colors ${
                                        isPlasterOn && m.targetFinish === 'plaster'
                                          ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-300'
                                          : 'border-slate-800 text-slate-400 hover:text-slate-200'
                                      }`}
                                    >
                                      طينة
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateMasonryWall(key, idx, {
                                          plasterEnabled: true,
                                          targetFinish: 'ceramic',
                                        })
                                      }
                                      className={`px-2 py-1 rounded-lg border text-[11px] font-semibold transition-colors ${
                                        isPlasterOn && m.targetFinish === 'ceramic'
                                          ? 'bg-cyan-500/15 border-cyan-400/50 text-cyan-300'
                                          : 'border-slate-800 text-slate-400 hover:text-slate-200'
                                      }`}
                                    >
                                      سيراميك
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateMasonryWall(key, idx, { plasterEnabled: false })
                                      }
                                      className={`px-2 py-1 rounded-lg border text-[11px] font-semibold transition-colors ${
                                        !isPlasterOn
                                          ? 'bg-slate-600/30 border-slate-400/60 text-slate-200'
                                          : 'border-slate-800 text-slate-400 hover:text-slate-200'
                                      }`}
                                    >
                                      بدون طينة
                                    </button>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Extra Plaster Repairs (Full Multi-Entry Panel) + Block Demolition */}
                <div className="space-y-3.5">
                  {isPlasterRepairOn ? (
                    <div className="space-y-2.5">
                      {renderPlasterRepairsPanel()}
                      <div className="rounded-xl bg-[#0b0f19]/80 border border-slate-800 p-3 flex flex-col sm:flex-row sm:items-end gap-3">
                        <div className="flex-1">
                          <NumericInput
                            label="طينة إضافية مباشرة أخرى (اختياري — تُضاف تلقائياً لإجمالي الطينة)"
                            value={space.extraPlaster}
                            onChange={(v) => update({ extraPlaster: v })}
                            unit="م²"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => update({ plasterRepairEnabled: false })}
                          className="min-h-[44px] px-3 rounded-xl border border-slate-700 text-xs font-semibold text-slate-300 hover:border-rose-500/50 hover:text-rose-300 transition-colors whitespace-nowrap"
                        >
                          إيقاف إصلاحات الطينة
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl bg-[#0b0f19]/80 border border-amber-500/30 p-3.5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="text-xs font-bold text-amber-300 block">
                            طينة إصلاحات / مساحات إضافية
                          </span>
                          <span className="text-[11px] text-slate-400">
                            يمكنك حسابها بنسبة مئوية من الجدران، أو بطول × عرض، أو بالاثنين معاً، أو إضافة أكثر من إصلاح متعدد.
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const existing =
                              Array.isArray(space.plasterRepairEntries) &&
                              space.plasterRepairEntries.length > 0
                                ? space.plasterRepairEntries
                                : plasterRepairEntries;
                            update({
                              plasterRepairEnabled: true,
                              plasterRepairEntries: existing,
                            });
                          }}
                          className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl border border-amber-500/50 bg-amber-500/15 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 transition-colors whitespace-nowrap"
                        >
                          <Plus className="h-4 w-4" />
                          <span>تفعيل إصلاحات الطينة (نسبة / طول×عرض / متعدد)</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                        <NumericInput
                          label="أو مساحة إضافية مباشرة سريعة (م²)"
                          value={space.extraPlaster}
                          onChange={(v) => update({ extraPlaster: v })}
                          unit="م²"
                        />
                        <div className="min-h-[44px] rounded-xl bg-[#111827] border border-slate-800 px-3.5 flex items-center justify-between text-xs text-slate-400">
                          <span>إجمالي الطينة للفراغ:</span>
                          <strong className="font-num text-sm text-emerald-400">
                            {formatNum(calc.boq.plaster)} م²
                          </strong>
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="rounded-xl bg-[#0b0f19]/80 border border-slate-800 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-200">هدم بلوك</span>
                      <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#111827] border border-slate-800">
                        <button
                          type="button"
                          onClick={() =>
                            update({ demolition: { ...space.demolition, mode: 'dims' } })
                          }
                          className={`px-2 py-1 rounded-md text-[11px] font-medium ${
                            space.demolition.mode === 'dims'
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'text-slate-400'
                          }`}
                        >
                          ط × ع
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            update({ demolition: { ...space.demolition, mode: 'direct' } })
                          }
                          className={`px-2 py-1 rounded-md text-[11px] font-medium ${
                            space.demolition.mode === 'direct'
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'text-slate-400'
                          }`}
                        >
                          مباشر
                        </button>
                      </div>
                    </div>

                    {space.demolition.mode === 'direct' ? (
                      <NumericInput
                        label="مساحة الهدم المباشرة"
                        value={space.demolition.directArea}
                        onChange={(v) =>
                          update({ demolition: { ...space.demolition, directArea: v } })
                        }
                        unit="م²"
                      />
                    ) : (
                      <div className="grid grid-cols-2 gap-2">
                        <NumericInput
                          label="الطول"
                          value={space.demolition.length}
                          onChange={(v) =>
                            update({ demolition: { ...space.demolition, length: v } })
                          }
                          unit="م"
                        />
                        <NumericInput
                          label="الارتفاع"
                          value={space.demolition.height}
                          onChange={(v) =>
                            update({ demolition: { ...space.demolition, height: v } })
                          }
                          unit="م"
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* SECTION 4: Space Note, Quick Contingency Items & Live Space Summary */}
          {activeSection === 'extra' && (
            <div className="space-y-4">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-400">
                  ملاحظة الفراغ (اختياري)
                </label>
                <div className="flex items-start gap-2">
                  <input
                    type="text"
                    value={space.note}
                    onChange={(e) => update({ note: e.target.value })}
                    placeholder="رطوبة بالسقف، جدار متصدع، ملاحظات تنفيذية..."
                    className="flex-1 min-w-0 min-h-[44px] rounded-xl bg-[#0b0f19] border border-slate-700/80 px-3.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-emerald-400/70 outline-none"
                  />
                  <VoiceDictationControls
                    value={space.note}
                    onChange={(nextVal) => update({ note: nextVal })}
                    fieldLabel="ملاحظات الفراغ"
                    size="md"
                  />
                </div>
              </div>

              <CustomItemsSection
                items={space.customItems}
                onChange={(next) => update({ customItems: next })}
                multiplier={mult}
              />

              {activeSummaryItems.length > 0 && (
                <div className="pt-3 border-t border-slate-800/80">
                  <div className="text-xs font-medium text-slate-400 mb-2">
                    ملخص الكميات المحسوبة لهذا الفراغ {mult > 1 ? `(×${mult})` : ''}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                    {activeSummaryItems.map((it) => (
                      <div
                        key={it.label}
                        className="flex items-center justify-between gap-2 rounded-lg bg-[#0b0f19] border border-slate-800/80 px-2.5 py-2 text-xs"
                      >
                        <span className="text-slate-400 truncate">{it.label}</span>
                        <span className="font-num font-semibold text-emerald-300 shrink-0">
                          {it.val} <span className="text-[10px] text-slate-500">{it.unit}</span>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Collapsible Pre-Rehab Photo Documentation Section (Always accessible inside the space card) */}
          <FieldPhotosSection
            photos={space.photos || []}
            onChange={(nextPhotos) => update({ photos: nextPhotos })}
            entityLabel={space.name.trim() || 'الفراغ'}
            title="توثيق الوضع الراهن (صور الكشف)"
            collapsible
            defaultCollapsed={
              (space.photos?.length || 0) === 0 &&
              !(space.photosGeneralNotes || '').trim() &&
              !(space.defectNotes || '').trim() &&
              !space.rehabPriority
            }
            generalNotes={space.photosGeneralNotes || ''}
            onChangeGeneralNotes={(next) => update({ photosGeneralNotes: next })}
            rehabPriority={space.rehabPriority || ''}
            onChangeRehabPriority={(next) => update({ rehabPriority: next })}
            defectNotes={space.defectNotes || ''}
            onChangeDefectNotes={(next) => update({ defectNotes: next })}
          />

          {/* Quick Bottom Bar inside Space Card: Active Count + 1-Tap Fold */}
          <div className="pt-3 border-t border-slate-800/80 flex items-center justify-between gap-2">
            <span className="text-xs text-slate-400">
              <strong className="font-num text-emerald-400">{activeSummaryItems.length}</strong>{' '}
              بنود محسوبة
            </span>
            <button
              type="button"
              onClick={() => setExpanded(false)}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-xl border border-slate-700 bg-[#0b0f19] hover:border-emerald-500/40 hover:text-emerald-300 text-xs font-semibold text-slate-200 transition-colors whitespace-nowrap"
            >
              <ChevronUp className="h-4 w-4" />
              <span>تم — طي الفراغ</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
