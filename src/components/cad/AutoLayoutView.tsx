import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowUpDown,
  Bath,
  BedDouble,
  Check,
  ClipboardList,
  Crosshair,
  DoorOpen,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  FlipHorizontal2,
  Grid3X3,
  GripVertical,
  Hammer,
  Hand,
  History,
  Layers,
  LayoutGrid,
  Lock,
  Magnet,
  Maximize2,
  Minus,
  MoveHorizontal,
  Palette,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Redo2,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Ruler,
  ScanText,
  SlidersHorizontal,
  Square,
  Trash2,
  Triangle,
  Undo2,
  Unlock,
  Utensils,
  X,
  XCircle,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { DoorType, Floor, Space, SpaceType, WindowType } from '../../types/boq';
import type {
  BulkWallTarget,
  CatalogRoom,
  MeasurementMode,
  MeasureOsnapSettings,
  MeasureSnapPoint,
  MergedWallSegment,
  ParametricFloorLayout,
  PinnedMeasurement,
  ResizeHandle,
  SnapGuideLine,
  SolvedAutoLayout,
  SolvedOpening,
  SolvedRoom,
  SubSpaceArrangement,
  WallColorStyle,
  WallEdge,
  WallThicknessSource,
} from '../../types/autoLayout';
import {
  buildSpaceDimensionSnapshot,
  calculateSpaceBefore,
  calculateSpaceCurrent,
  hasSpaceDimensionDiff,
} from '../../utils/calculations';
import {
  addOpeningToFloorAndLayout,
  applyBulkWallThickness,
  applyMeasureOrtho,
  applyRoomDimensionsToFloor,
  applyWallsBatchColor,
  applyWallsBatchNewConstruction,
  clampOpeningOffset,
  clearBulkWallThickness,
  computeMeasurementOffsetFromPointer,
  computeRoomResize,
  computeRoomSnap,
  createEmptyParametricLayout,
  DEFAULT_MEASURE_OSNAP,
  deleteOpeningFromFloor,
  DOOR_LABELS,
  dragBathroomPartition,
  findMeasureSnapPoint,
  flipOpeningSwing,
  parseDecimalInput,
  placeAllRemainingRooms,
  placeRoomInLayout,
  projectPointerToRoomEdgeOpening,
  removeRoomFromLayout,
  restoreAllDeletedWalls,
  rotateRoomPlacement90,
  round2,
  round3,
  sanitizeDecimalDraft,
  sanitizeParametricFloorLayout,
  setRoomSubRoomsCountInFloor,
  setStallDoorOffset,
  solveAutoLayout,
  syncAutoLayoutWithSurvey,
  toggleAllRoomsLock,
  toggleRoomLock,
  toggleWallSegmentDeleted,
  updateOpeningDimensionsInFloor,
  updateRoomSubSpaceLayout,
  updateSubRoomDimensionsInFloor,
  WINDOW_LABELS,
} from '../../utils/wallMergeEngine';
import { applySketchAssemblyToLayout } from '../../utils/sketchLayoutEngine';
import { SketchAutoLayoutModal, type SketchCommitPayload } from './SketchAutoLayoutModal';
import { buildManualMeasurementGeometry } from '../../utils/architecturalGeometry';
import {
  fitAutoLayoutViewport,
  hitTestMeasurement,
  hitTestOpening,
  hitTestResizeHandle,
  hitTestRoom,
  hitTestRoomDimBadge,
  hitTestSketchUnderlayHandle,
  hitTestWallSegment,
  isPointOnExactResizeHandle,
  renderAutoLayout,
  screenToWorld,
  worldToScreen,
  type ActiveMeasurement,
  type AutoLayoutSelection,
  type AutoLayoutViewport,
  type DrawerDragGhost,
  type MeasureMagnifierState,
} from '../../utils/autoLayoutRenderer';

interface AutoLayoutViewProps {
  blockName: string;
  floor: Floor;
  onCommitFloorState: (nextSpaces: Space[], nextLayout: ParametricFloorLayout, markModified?: boolean) => void;
  onExportExcel: () => void;
  onOpenExport?: () => void;
  onNotify: (msg: string) => void;
}

interface HistoryEntry {
  spaces: Space[];
  layout: ParametricFloorLayout;
}

interface ToastBanner {
  message: string;
  canUndo: boolean;
}

const SWING_LABELS = ['يسار · للداخل', 'يمين · للداخل', 'يسار · للخارج', 'يمين · للخارج'] as const;
const TOUCH_MEASURE_OFFSET_Y = -44;

const THICKNESS_SOURCE_LABELS: Record<WallThicknessSource, string> = {
  individual: 'تعديل فردي',
  room_bulk: 'قاعدة الغرفة',
  floor_bulk: 'قاعدة الطابق',
  default: 'افتراضي',
};

const ARRANGEMENT_OPTIONS: Array<{ value: SubSpaceArrangement; label: string }> = [
  { value: 'single_full', label: 'صف كامل' },
  { value: 'single_corridor', label: 'صف + ممر' },
  { value: 'double_corridor', label: 'صفين + ممر' },
];

const WALL_COLOR_PRESETS: Array<{ value: WallColorStyle; label: string; swatch: string }> = [
  { value: 'by_thickness', label: 'حسب السماكة', swatch: '#94a3b8' },
  { value: 'autocad_dark', label: 'أتوكاد', swatch: '#e5e7eb' },
  { value: 'blueprint', label: 'بلوبرينت', swatch: '#38bdf8' },
  { value: 'concrete', label: 'خرساني', swatch: '#a8a29e' },
  { value: 'custom', label: 'مخصّص', swatch: '#10b981' },
];

const WALL_COLOR_SWATCHES = ['#10b981', '#38bdf8', '#f59e0b', '#f43f5e', '#c084fc', '#e2e8f0'];

function safeSetPointerCapture(el: Element, pointerId: number) {
  try {
    if (typeof el.setPointerCapture === 'function') {
      el.setPointerCapture(pointerId);
    }
  } catch {
    // Ignore synthetic or already-released pointer errors on mobile WebViews
  }
}

function safeReleasePointerCapture(el: Element, pointerId: number) {
  try {
    if (typeof el.hasPointerCapture === 'function' && el.hasPointerCapture(pointerId)) {
      el.releasePointerCapture(pointerId);
    }
  } catch {
    // Ignore release errors
  }
}

function RoomTypeIcon({ spaceType, isSubSpace }: { spaceType: SpaceType; isSubSpace: boolean }) {
  if (isSubSpace || spaceType === 'bathrooms' || spaceType === 'prefab_bathrooms') {
    return <Bath className="h-4 w-4 text-cyan-300" />;
  }
  switch (spaceType) {
    case 'office_dorm':
    case 'prefab_dorm':
      return <BedDouble className="h-4 w-4 text-emerald-300" />;
    case 'buffet_kitchen':
      return <Utensils className="h-4 w-4 text-amber-300" />;
    case 'corridor':
      return <MoveHorizontal className="h-4 w-4 text-slate-300" />;
    case 'staircase':
      return <ArrowUpDown className="h-4 w-4 text-indigo-300" />;
    default:
      return <Square className="h-4 w-4 text-slate-300" />;
  }
}

function formatOpeningsCaption(doors: number, windows: number): string {
  const parts: string[] = [];
  if (windows > 0) parts.push(`${windows} ${windows === 1 ? 'نافذة' : windows === 2 ? 'نافذتان' : 'نوافذ'}`);
  if (doors > 0) parts.push(`${doors} ${doors === 1 ? 'باب' : doors === 2 ? 'بابان' : 'أبواب'}`);
  return parts.length > 0 ? parts.join(' • ') : 'بدون فتحات';
}

function createMeasurementId(): string {
  return `pm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function getCursorForResizeHandle(handle: ResizeHandle): string {
  switch (handle) {
    case 'left':
    case 'right':
      return 'cursor-ew-resize';
    case 'top':
    case 'bottom':
      return 'cursor-ns-resize';
    case 'top_left':
    case 'bottom_right':
      return 'cursor-nwse-resize';
    case 'top_right':
    case 'bottom_left':
      return 'cursor-nesw-resize';
  }
}

interface DecimalStepperFieldProps {
  label: string;
  value: string;
  onChange: (next: string) => void;
  onStep: (delta: number) => void;
  step: number;
  ariaLabel: string;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  disabled?: boolean;
  accent?: 'emerald' | 'cyan';
  widthClass?: string;
}

const DecimalStepperField: React.FC<DecimalStepperFieldProps> = ({
  label,
  value,
  onChange,
  onStep,
  step,
  ariaLabel,
  inputRef,
  disabled = false,
  accent = 'emerald',
  widthClass = 'w-14',
}) => {
  const focusBorder = accent === 'cyan' ? 'focus-within:border-cyan-400' : 'focus-within:border-emerald-400';
  return (
    <div className="inline-flex items-center gap-1.5 text-slate-300">
      <span className="text-[11px] font-semibold whitespace-nowrap">{label}</span>
      <div
        className={`inline-flex h-9 items-center overflow-hidden rounded-lg border border-slate-700 bg-[#0b0f19] ${focusBorder}`}
      >
        <button
          type="button"
          disabled={disabled}
          aria-label={`إنقاص ${label}`}
          onClick={() => onStep(-step)}
          className="flex h-full w-8 items-center justify-center text-slate-300 hover:bg-slate-800 hover:text-white active:bg-slate-700 disabled:opacity-35"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <input
          ref={inputRef}
          type="text"
          inputMode="decimal"
          dir="ltr"
          disabled={disabled}
          aria-label={ariaLabel}
          value={value}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => onChange(sanitizeDecimalDraft(e.target.value))}
          className={`h-full ${widthClass} bg-transparent px-1 text-center font-num text-xs font-bold tabular-nums text-slate-100 outline-none disabled:opacity-35`}
        />
        <button
          type="button"
          disabled={disabled}
          aria-label={`زيادة ${label}`}
          onClick={() => onStep(step)}
          className="flex h-full w-8 items-center justify-center text-slate-300 hover:bg-slate-800 hover:text-white active:bg-slate-700 disabled:opacity-35"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};

type ActiveCanvasGesture =
  | {
      mode: 'underlay_drag';
      action: 'move' | 'rotate' | 'scale';
      pointerId: number;
      startX: number;
      startY: number;
      originX: number;
      originY: number;
      centerScreenX: number;
      centerScreenY: number;
      startDist: number;
      originScale: number;
      originW: number;
      originH: number;
      originRotationDeg: number;
      startAngleRad: number;
    }
  | {
      mode: 'pan';
      pointerId: number;
      startX: number;
      startY: number;
      moved: boolean;
      originOffsetX: number;
      originOffsetY: number;
      clearOnTap: boolean;
    }
  | {
      mode: 'locked_hint';
      pointerId: number;
      startX: number;
      startY: number;
      notified: boolean;
    }
  | {
      mode: 'room_drag';
      pointerId: number;
      roomId: string;
      startScreenX: number;
      startScreenY: number;
      grabWorldDx: number;
      grabWorldDy: number;
      moved: boolean;
      baseLayout: ParametricFloorLayout;
    }
  | {
      mode: 'room_resize';
      pointerId: number;
      roomId: string;
      handle: ResizeHandle;
      startScreenX: number;
      startScreenY: number;
      baseRoom: SolvedRoom;
      baseSpaces: Space[];
      baseLayout: ParametricFloorLayout;
      moved: boolean;
      lastX: number;
      lastY: number;
      lastW: number;
      lastH: number;
      pendingTapOpeningId?: string;
    }
  | {
      mode: 'partition_drag';
      pointerId: number;
      roomId: string;
      segment: MergedWallSegment;
      baseRoom: SolvedRoom;
      baseLayout: ParametricFloorLayout;
      startScreenX: number;
      startScreenY: number;
      moved: boolean;
    }
  | {
      mode: 'opening_drag';
      pointerId: number;
      openingId: string;
      roomId: string;
      openingWidth: number;
      currentEdge: WallEdge;
      isStallDoor: boolean;
      subRoomId?: string;
      orientation: 'h' | 'v';
      startScreenX: number;
      startScreenY: number;
      moved: boolean;
      baseLayout: ParametricFloorLayout;
    }
  | {
      mode: 'measure_drag';
      pointerId: number;
      startScreenX: number;
      startScreenY: number;
      anchor: MeasureSnapPoint;
      dragged: boolean;
      isTouch: boolean;
    }
  | {
      mode: 'measure_offset_drag';
      pointerId: number;
      measurementId: string;
      startScreenX: number;
      startScreenY: number;
      baseLayout: ParametricFloorLayout;
      moved: boolean;
    }
  | {
      mode: 'measure_end_drag';
      pointerId: number;
      measurementId: string;
      endpoint: 'start' | 'end';
      startScreenX: number;
      startScreenY: number;
      baseLayout: ParametricFloorLayout;
      moved: boolean;
      isTouch: boolean;
    }
  | {
      mode: 'measure_done';
      pointerId: number;
    }
  | {
      mode: 'marquee_select';
      pointerId: number;
      startX: number;
      startY: number;
      curX: number;
      curY: number;
      baseWalls: string[];
      baseOpenings: string[];
      baseRooms: string[];
    };

export const AutoLayoutView: React.FC<AutoLayoutViewProps> = ({
  blockName,
  floor,
  onCommitFloorState,
  onExportExcel,
  onOpenExport,
  onNotify,
}) => {
  const layout = useMemo(() => sanitizeParametricFloorLayout(floor.autoLayout), [floor.autoLayout]);
  const solved = useMemo(() => solveAutoLayout(floor, layout), [floor, layout]);

  const floorRef = useRef(floor);
  floorRef.current = floor;
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const solvedRef = useRef(solved);
  solvedRef.current = solved;
  const onCommitFloorStateRef = useRef(onCommitFloorState);
  onCommitFloorStateRef.current = onCommitFloorState;
  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;

  // UI controls
  const [drawerOpen, setDrawerOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return window.innerWidth >= 1024 || (floor.autoLayout?.roomPlacements?.length ?? 0) === 0;
  });
  const [activeTool, setActiveTool] = useState<'select' | 'pan' | 'measure'>('select');
  const [wallColorMenuOpen, setWallColorMenuOpen] = useState(false);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [gridEnabled, setGridEnabled] = useState(true);
  const [selection, setSelection] = useState<AutoLayoutSelection>(null);
  const [multiWallKeys, setMultiWallKeys] = useState<string[]>([]);
  const [multiOpeningIds, setMultiOpeningIds] = useState<string[]>([]);
  const [multiRoomIds, setMultiRoomIds] = useState<string[]>([]);
  const [multiSelectWallsMode, setMultiSelectWallsMode] = useState(false);
  const [boqOpen, setBoqOpen] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [confirmDeleteOpening, setConfirmDeleteOpening] = useState<SolvedOpening | null>(null);
  const [customCmDraft, setCustomCmDraft] = useState('15');
  const [editingDims, setEditingDims] = useState(false);
  const [dimWDraft, setDimWDraft] = useState('');
  const [dimHDraft, setDimHDraft] = useState('');
  const [dimHeightDraft, setDimHeightDraft] = useState('');
  const [editingSubRooms, setEditingSubRooms] = useState(false);
  const [subRoomDrafts, setSubRoomDrafts] = useState<
    Record<string, { width: string; length: string; height: string }>
  >({});
  const [editingOpeningDims, setEditingOpeningDims] = useState(false);
  const [opWDraft, setOpWDraft] = useState('');
  const [opHDraft, setOpHDraft] = useState('');
  const [corridorWidthDraft, setCorridorWidthDraft] = useState('1.40');
  const [hoverCursorClass, setHoverCursorClass] = useState('cursor-grab active:cursor-grabbing');
  const hoverCursorRef = useRef('cursor-grab active:cursor-grabbing');
  const dimWInputRef = useRef<HTMLInputElement | null>(null);
  const dimHInputRef = useRef<HTMLInputElement | null>(null);
  const [historyMeta, setHistoryMeta] = useState({ canUndo: false, canRedo: false });
  const [toastBanner, setToastBanner] = useState<ToastBanner | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const lastWallTapWorldRef = useRef<{ x: number; y: number } | null>(null);
  const [addOpeningDraft, setAddOpeningDraft] = useState<{
    segment: MergedWallSegment;
    kind: 'door' | 'window';
    subType: DoorType | WindowType;
    width: string;
    height: string;
    ownerRoomId: string;
  } | null>(null);

  // Bulk wall thickness modal state
  const [wallThicknessModalOpen, setWallThicknessModalOpen] = useState(false);
  const [bulkScope, setBulkScope] = useState<'room' | 'floor'>('floor');
  const [bulkRoomId, setBulkRoomId] = useState<string | undefined>(undefined);
  const [bulkTarget, setBulkTarget] = useState<BulkWallTarget>('all');
  const [bulkCmDraft, setBulkCmDraft] = useState('15');
  const [bulkOverrideIndividual, setBulkOverrideIndividual] = useState(false);

  // Measure UI state (mirrors refs for the floating bar readout)
  const [activeMeasurement, setActiveMeasurement] = useState<ActiveMeasurement | null>(null);
  const [awaitingSecondMeasurePoint, setAwaitingSecondMeasurePoint] = useState(false);
  const [osnap, setOsnap] = useState<MeasureOsnapSettings>(DEFAULT_MEASURE_OSNAP);

  // Offline Sketch-to-AutoLayout modal + strictly in-memory transparent underlay state
  const [sketchModalOpen, setSketchModalOpen] = useState(false);
  const [sketchUnderlay, setSketchUnderlay] = useState<{
    url: string;
    image: HTMLImageElement;
    x: number;
    y: number;
    w: number;
    h: number;
    baseX: number;
    baseY: number;
    baseW: number;
    baseH: number;
    scale: number;
    rotationDeg: number;
    flipX: boolean;
    opacity: number;
    visible: boolean;
  } | null>(null);
  const [moveUnderlayMode, setMoveUnderlayMode] = useState(false);
  const [underlayPanelExpanded, setUnderlayPanelExpanded] = useState(true);
  const sketchUnderlayRef = useRef(sketchUnderlay);
  sketchUnderlayRef.current = sketchUnderlay;
  const moveUnderlayModeRef = useRef(moveUnderlayMode);
  moveUnderlayModeRef.current = moveUnderlayMode;
  const sketchUrlCleanupRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (sketchUrlCleanupRef.current) {
        URL.revokeObjectURL(sketchUrlCleanupRef.current);
        sketchUrlCleanupRef.current = null;
      }
    };
  }, []);

  const gridStep: 0.05 | 0.1 = layout.gridSnapStep === 0.1 ? 0.1 : 0.05;

  const activeToolRef = useRef(activeTool);
  activeToolRef.current = activeTool;
  const osnapRef = useRef(osnap);
  osnapRef.current = osnap;
  const snapEnabledRef = useRef(snapEnabled);
  snapEnabledRef.current = snapEnabled;
  const gridEnabledRef = useRef(gridEnabled);
  gridEnabledRef.current = gridEnabled;
  const gridStepRef = useRef(gridStep);
  gridStepRef.current = gridStep;
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const multiWallKeysRef = useRef(multiWallKeys);
  multiWallKeysRef.current = multiWallKeys;
  const multiOpeningIdsRef = useRef(multiOpeningIds);
  multiOpeningIdsRef.current = multiOpeningIds;
  const multiRoomIdsRef = useRef(multiRoomIds);
  multiRoomIdsRef.current = multiRoomIds;
  const multiSelectWallsModeRef = useRef(multiSelectWallsMode);
  multiSelectWallsModeRef.current = multiSelectWallsMode;

  // Unified Undo / Redo stacks storing both spaces & layout (reset when switching floors)
  const pastRef = useRef<HistoryEntry[]>([]);
  const futureRef = useRef<HistoryEntry[]>([]);
  const lastFloorIdRef = useRef(floor.id);

  // Canvas & 60fps ref-driven interaction state
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasSizeRef = useRef({ width: 0, height: 0 });
  const canvasPixelSizeRef = useRef({ w: 0, h: 0 });
  const viewportRef = useRef<AutoLayoutViewport>({ zoom: 52, offsetX: 300, offsetY: 220 });
  const hasFittedFloorRef = useRef<string>('');
  const rafIdRef = useRef<number | null>(null);

  const draftSpacesRef = useRef<Space[] | null>(null);
  const draftLayoutRef = useRef<ParametricFloorLayout | null>(null);
  const draftSolvedRef = useRef<SolvedAutoLayout | null>(null);
  const resizingRoomRef = useRef<{ roomId: string; w: number; h: number } | null>(null);
  const snapGuidesRef = useRef<SnapGuideLine[]>([]);
  const ghostRef = useRef<DrawerDragGhost | null>(null);
  const activeMeasurementRef = useRef<ActiveMeasurement | null>(null);
  const measureAnchorRef = useRef<MeasureSnapPoint | null>(null);
  const measureHoverSnapRef = useRef<MeasureSnapPoint | null>(null);
  const measureMagnifierRef = useRef<MeasureMagnifierState | null>(null);
  const lastMeasureSigRef = useRef<string>('');
  const activeGestureRef = useRef<ActiveCanvasGesture | null>(null);
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const longPressTimerRef = useRef<number | null>(null);
  const longPressAnimRef = useRef<number | null>(null);
  const longPressStartRef = useRef<{ pointerId: number; x: number; y: number; t0: number } | null>(null);
  const longPressHintRef = useRef<{ x: number; y: number; progress: number } | null>(null);
  const marqueeBoxRef = useRef<{ x1: number; y1: number; x2: number; y2: number; isCrossing: boolean } | null>(null);
  const spacePanRef = useRef(false);
  const cursorScreenRef = useRef<{ x: number; y: number } | null>(null);
  const zoomHudRef = useRef<HTMLSpanElement | null>(null);
  const coordHudRef = useRef<HTMLSpanElement | null>(null);
  const pinchRef = useRef<{
    dist: number;
    zoom: number;
    worldMidX: number;
    worldMidY: number;
  } | null>(null);

  // Drawer pointer drag-and-drop session
  const drawerDragRef = useRef<{
    pointerId: number;
    room: CatalogRoom;
    startX: number;
    startY: number;
    active: boolean;
    fromHandle: boolean;
  } | null>(null);
  const suppressNextClickUntilRef = useRef(0);
  const [draggingDrawerRoomId, setDraggingDrawerRoomId] = useState<string | null>(null);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToastBanner(null);
  }, []);

  const showToast = useCallback((message: string, canUndo = false) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToastBanner({ message, canUndo });
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToastBanner(null);
    }, 5000);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const renderNow = useCallback(() => {
    rafIdRef.current = null;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { width, height } = canvasSizeRef.current;
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;

    const rawDpr = Math.min(window.devicePixelRatio || 1, 2);
    const maxDimScale = Math.min(4096 / width, 4096 / height);
    const areaScale = Math.sqrt(8_000_000 / Math.max(1, width * height));
    const dpr = Math.max(0.5, Math.min(rawDpr, maxDimScale, areaScale));
    const targetW = Math.max(1, Math.floor(width * dpr));
    const targetH = Math.max(1, Math.floor(height * dpr));
    if (canvasPixelSizeRef.current.w !== targetW || canvasPixelSizeRef.current.h !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      canvasPixelSizeRef.current = { w: targetW, h: targetH };
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const activeSolved = draftSolvedRef.current ?? solvedRef.current;
    const vp = viewportRef.current;
    if (
      !Number.isFinite(vp.zoom) ||
      vp.zoom < 6 ||
      vp.zoom > 500 ||
      !Number.isFinite(vp.offsetX) ||
      !Number.isFinite(vp.offsetY)
    ) {
      viewportRef.current = fitAutoLayoutViewport(activeSolved, width, height, 68);
    }

    const gesture = activeGestureRef.current;
    try {
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      renderAutoLayout(ctx, width, height, activeSolved, viewportRef.current, {
        showGrid: gridEnabledRef.current,
        gridStep: gridStepRef.current,
        selection: selectionRef.current,
        selectedWallKeys: multiWallKeysRef.current,
        selectedOpeningIds: multiOpeningIdsRef.current,
        selectedRoomIds: multiRoomIdsRef.current,
        marqueeBox: marqueeBoxRef.current,
        longPressHint: longPressHintRef.current,
        activeTool: activeToolRef.current,
        wallColorStyle: (draftLayoutRef.current ?? layoutRef.current).wallColorStyle ?? 'by_thickness',
        customWallColor: (draftLayoutRef.current ?? layoutRef.current).customWallColor,
        cursorScreen: cursorScreenRef.current,
        draggingRoomId: gesture?.mode === 'room_drag' && gesture.moved ? gesture.roomId : null,
        draggingOpeningId: gesture?.mode === 'opening_drag' && gesture.moved ? gesture.openingId : null,
        draggingPartitionKey:
          gesture?.mode === 'partition_drag' && gesture.moved ? gesture.segment.segmentKey : null,
        resizingRoom: resizingRoomRef.current,
        snapGuides: snapGuidesRef.current,
        ghost: ghostRef.current,
        pinnedMeasurements: (draftLayoutRef.current ?? layoutRef.current).pinnedMeasurements,
        activeMeasurement: activeMeasurementRef.current,
        measureHoverSnap: measureHoverSnapRef.current,
        measureMagnifier: measureMagnifierRef.current,
        sketchUnderlay:
          sketchUnderlayRef.current && sketchUnderlayRef.current.visible
            ? {
                image: sketchUnderlayRef.current.image,
                x: sketchUnderlayRef.current.x,
                y: sketchUnderlayRef.current.y,
                w: sketchUnderlayRef.current.w,
                h: sketchUnderlayRef.current.h,
                opacity: sketchUnderlayRef.current.opacity,
                rotationDeg: sketchUnderlayRef.current.rotationDeg,
                flipX: sketchUnderlayRef.current.flipX,
                editHandles: moveUnderlayModeRef.current,
              }
            : null,
      });
      if (zoomHudRef.current) {
        const pct = Math.round((viewportRef.current.zoom / 52) * 100);
        zoomHudRef.current.textContent = `${pct}%`;
      }
      ctx.restore();
    } catch {
      try {
        ctx.restore();
      } catch {
        // ignore
      }
    }
  }, []);

  const scheduleRender = useCallback(() => {
    if (rafIdRef.current !== null) return;
    rafIdRef.current = window.requestAnimationFrame(renderNow);
  }, [renderNow]);

  const syncActiveMeasurementState = useCallback((m: ActiveMeasurement | null, force = false) => {
    activeMeasurementRef.current = m;
    if (!m) {
      lastMeasureSigRef.current = '';
      setActiveMeasurement(null);
      return;
    }
    const sig = `${Math.round(m.x1 * 200)},${Math.round(m.y1 * 200)}:${Math.round(m.x2 * 200)},${Math.round(m.y2 * 200)}`;
    if (force || sig !== lastMeasureSigRef.current) {
      lastMeasureSigRef.current = sig;
      setActiveMeasurement(m);
    }
  }, []);

  const clearActiveMeasurePreview = useCallback(() => {
    measureAnchorRef.current = null;
    measureHoverSnapRef.current = null;
    measureMagnifierRef.current = null;
    setAwaitingSecondMeasurePoint(false);
    syncActiveMeasurementState(null, true);
    scheduleRender();
  }, [scheduleRender, syncActiveMeasurementState]);

  const commitFloor = useCallback(
    (
      nextSpaces: Space[],
      nextLayout: ParametricFloorLayout,
      opts?: {
        pushHistory?: boolean;
        prevEntry?: HistoryEntry;
        toast?: string;
        markModified?: boolean;
      }
    ) => {
      const pushHistory = opts?.pushHistory !== false;
      if (pushHistory) {
        const prev = opts?.prevEntry ?? {
          spaces: floorRef.current.spaces,
          layout: layoutRef.current,
        };
        pastRef.current = [...pastRef.current.slice(-39), prev];
        futureRef.current = [];
        setHistoryMeta({ canUndo: true, canRedo: false });
      }
      layoutRef.current = nextLayout;
      floorRef.current = { ...floorRef.current, spaces: nextSpaces, autoLayout: nextLayout };
      onCommitFloorStateRef.current(nextSpaces, nextLayout, opts?.markModified !== false);
      if (opts?.toast) {
        showToast(opts.toast, pushHistory);
      }
      scheduleRender();
    },
    [scheduleRender, showToast]
  );

  const commitLayout = useCallback(
    (
      next: ParametricFloorLayout,
      pushHistory = true,
      previousOverride?: ParametricFloorLayout,
      toast?: string
    ) => {
      commitFloor(floorRef.current.spaces, next, {
        pushHistory,
        prevEntry: previousOverride
          ? { spaces: floorRef.current.spaces, layout: previousOverride }
          : undefined,
        toast,
      });
    },
    [commitFloor]
  );

  const clearTransientGestures = useCallback(() => {
    draftSpacesRef.current = null;
    draftLayoutRef.current = null;
    draftSolvedRef.current = null;
    resizingRoomRef.current = null;
    snapGuidesRef.current = [];
    ghostRef.current = null;
    activeGestureRef.current = null;
    activePointersRef.current.clear();
    pinchRef.current = null;
    drawerDragRef.current = null;
    setDraggingDrawerRoomId(null);
    scheduleRender();
  }, [scheduleRender]);

  const toggleMeasureTool = useCallback(
    (nextMode?: 'select' | 'pan' | 'measure') => {
      const target = nextMode ?? (activeToolRef.current === 'measure' ? 'select' : 'measure');
      clearTransientGestures();
      clearActiveMeasurePreview();
      setActiveTool(target);
      if (target !== 'select') {
        setEditingDims(false);
        setEditingSubRooms(false);
        setEditingOpeningDims(false);
      }
      if (target === 'measure' && selectionRef.current?.kind !== 'measurement') {
        setSelection(null);
      }
      scheduleRender();
    },
    [clearActiveMeasurePreview, clearTransientGestures, scheduleRender]
  );

  const togglePanTool = useCallback(() => {
    const target = activeToolRef.current === 'pan' ? 'select' : 'pan';
    toggleMeasureTool(target);
  }, [toggleMeasureTool]);

  // Reset history, selection & fit viewport when switching floor
  useEffect(() => {
    if (lastFloorIdRef.current !== floor.id) {
      lastFloorIdRef.current = floor.id;
      pastRef.current = [];
      futureRef.current = [];
      setHistoryMeta({ canUndo: false, canRedo: false });
      setSelection(null);
      setActiveTool('select');
      setEditingDims(false);
      setEditingSubRooms(false);
      setEditingOpeningDims(false);
      setBoqOpen(false);
      setConfirmResetOpen(false);
      setConfirmDeleteOpening(null);
      setWallThicknessModalOpen(false);
      dismissToast();
      clearTransientGestures();
      clearActiveMeasurePreview();
      hasFittedFloorRef.current = '';
      if (typeof window !== 'undefined' && window.innerWidth < 1024) {
        setDrawerOpen((floor.autoLayout?.roomPlacements?.length ?? 0) === 0);
      }
    }
  }, [
    floor.id,
    floor.autoLayout?.roomPlacements?.length,
    clearTransientGestures,
    clearActiveMeasurePreview,
    dismissToast,
  ]);

  // Derived selected entities
  const selectedWall = useMemo(
    () => (selection?.kind === 'wall' ? solved.walls.find((w) => w.segmentKey === selection.segmentKey) : undefined),
    [selection, solved.walls]
  );
  const selectedRoom = useMemo(
    () => (selection?.kind === 'room' ? solved.roomsById.get(selection.roomId) : undefined),
    [selection, solved.roomsById]
  );
  const selectedOpening = useMemo(
    () =>
      selection?.kind === 'opening'
        ? solved.openings.find((o) => o.catalog.openingId === selection.openingId)
        : undefined,
    [selection, solved.openings]
  );
  const selectedMeasurement = useMemo(
    () =>
      selection?.kind === 'measurement'
        ? (layout.pinnedMeasurements ?? []).find((m) => m.id === selection.measurementId)
        : undefined,
    [selection, layout.pinnedMeasurements]
  );

  useEffect(() => {
    if (selectedWall) {
      setCustomCmDraft(String(selectedWall.thicknessCm));
    }
  }, [selectedWall]);

  // Close inline editors only when switching to a different room or opening
  useEffect(() => {
    setEditingDims(false);
    setEditingSubRooms(false);
  }, [selectedRoom?.catalog.roomId]);

  useEffect(() => {
    setEditingOpeningDims(false);
  }, [selectedOpening?.catalog.openingId]);

  // Keep draft numeric fields synced with current solved dimensions without closing open editors
  useEffect(() => {
    if (selectedRoom) {
      setDimWDraft(selectedRoom.w.toFixed(2));
      setDimHDraft(selectedRoom.h.toFixed(2));
      setDimHeightDraft(selectedRoom.height.toFixed(2));
      if (selectedRoom.resolvedSubSpaceLayout) {
        setCorridorWidthDraft(selectedRoom.resolvedSubSpaceLayout.corridorWidth.toFixed(2));
      }
      const nextSubDrafts: Record<string, { width: string; length: string; height: string }> = {};
      for (const sr of selectedRoom.catalog.subRooms) {
        nextSubDrafts[sr.id] = {
          width: sr.widthSource === 'entered' ? sr.width.toFixed(2) : '',
          length: sr.lengthSource === 'entered' ? sr.length.toFixed(2) : '',
          height: sr.height.toFixed(2),
        };
      }
      setSubRoomDrafts(nextSubDrafts);
    }
  }, [
    selectedRoom?.catalog.roomId,
    selectedRoom?.w,
    selectedRoom?.h,
    selectedRoom?.height,
    selectedRoom?.resolvedSubSpaceLayout?.corridorWidth,
    selectedRoom?.catalog.subRooms,
  ]);

  useEffect(() => {
    if (selectedOpening) {
      setOpWDraft(selectedOpening.catalog.width.toFixed(2));
      setOpHDraft(selectedOpening.catalog.height.toFixed(2));
    }
  }, [selectedOpening?.catalog.openingId, selectedOpening?.catalog.width, selectedOpening?.catalog.height]);

  // Clear stale selection if element disappeared (e.g. after undo/sync)
  useEffect(() => {
    if (!selection) return;
    if (selection.kind === 'room' && !selectedRoom) setSelection(null);
    if (selection.kind === 'opening' && !selectedOpening) setSelection(null);
    if (selection.kind === 'wall' && !selectedWall) setSelection(null);
    if (selection.kind === 'measurement' && !selectedMeasurement) setSelection(null);
  }, [selection, selectedRoom, selectedOpening, selectedWall, selectedMeasurement]);

  // Keep multi-wall selection clean when switching selection type (preserve during mixed marquee multi-select)
  useEffect(() => {
    const totalMulti = multiWallKeys.length + multiOpeningIds.length + multiRoomIds.length;
    if (selection?.kind !== 'wall' && totalMulti <= 1) {
      setMultiWallKeys((prev) => (prev.length > 0 ? [] : prev));
      setMultiOpeningIds((prev) => (prev.length > 0 ? [] : prev));
      setMultiRoomIds((prev) => (prev.length > 0 ? [] : prev));
      setMultiSelectWallsMode(false);
    }
  }, [selection?.kind, multiWallKeys.length, multiOpeningIds.length, multiRoomIds.length]);

  // Cleanup any active long-press timer on unmount
  useEffect(() => {
    return () => {
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
      }
      if (longPressAnimRef.current !== null) {
        window.cancelAnimationFrame(longPressAnimRef.current);
      }
    };
  }, []);

  // Re-render whenever solved state, selection, tool, wall style, or grid changes
  useEffect(() => {
    scheduleRender();
  }, [
    solved,
    selection,
    multiWallKeys,
    multiOpeningIds,
    multiRoomIds,
    activeTool,
    gridEnabled,
    gridStep,
    layout.pinnedMeasurements,
    layout.wallColorStyle,
    layout.customWallColor,
    scheduleRender,
  ]);

  // Observe container resize
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      canvasSizeRef.current = { width: rect.width, height: rect.height };
      if (hasFittedFloorRef.current !== floorRef.current.id) {
        hasFittedFloorRef.current = floorRef.current.id;
        viewportRef.current = fitAutoLayoutViewport(solvedRef.current, rect.width, rect.height, 68);
      }
      scheduleRender();
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => {
      ro.disconnect();
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [scheduleRender]);

  // Non-passive smooth wheel zoom
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const lx = e.clientX - rect.left;
      const ly = e.clientY - rect.top;
      const vp = viewportRef.current;
      const before = screenToWorld(lx, ly, vp);
      const clampedDelta = Math.max(-120, Math.min(120, e.deltaY));
      const factor = Math.exp(-clampedDelta * 0.0018);
      const nextZoom = Math.max(8, Math.min(320, vp.zoom * factor));
      const nextOffsetX = lx - before.x * nextZoom;
      const nextOffsetY = ly - before.y * nextZoom;
      if (Number.isFinite(nextZoom) && Number.isFinite(nextOffsetX) && Number.isFinite(nextOffsetY)) {
        viewportRef.current = { zoom: nextZoom, offsetX: nextOffsetX, offsetY: nextOffsetY };
        scheduleRender();
      }
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [scheduleRender]);

  // Guard against stuck pointers when switching tabs/apps
  useEffect(() => {
    const onBlur = () => {
      spacePanRef.current = false;
      clearTransientGestures();
    };
    const onVis = () => {
      if (document.hidden) {
        spacePanRef.current = false;
        clearTransientGestures();
      }
    };
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [clearTransientGestures]);

  const handleFit = useCallback(() => {
    const { width, height } = canvasSizeRef.current;
    if (width <= 0 || height <= 0) return;
    viewportRef.current = fitAutoLayoutViewport(solvedRef.current, width, height, 68);
    scheduleRender();
  }, [scheduleRender]);

  const handleZoomStep = useCallback(
    (factor: number) => {
      const { width, height } = canvasSizeRef.current;
      const cx = width / 2;
      const cy = height / 2;
      const vp = viewportRef.current;
      const before = screenToWorld(cx, cy, vp);
      const nextZoom = Math.max(8, Math.min(320, vp.zoom * factor));
      viewportRef.current = {
        zoom: nextZoom,
        offsetX: cx - before.x * nextZoom,
        offsetY: cy - before.y * nextZoom,
      };
      scheduleRender();
    },
    [scheduleRender]
  );

  const handleUndo = useCallback(() => {
    if (pastRef.current.length === 0) return;
    const prev = pastRef.current[pastRef.current.length - 1];
    pastRef.current = pastRef.current.slice(0, -1);
    futureRef.current = [
      { spaces: floorRef.current.spaces, layout: layoutRef.current },
      ...futureRef.current.slice(0, 39),
    ];
    setHistoryMeta({ canUndo: pastRef.current.length > 0, canRedo: true });
    clearTransientGestures();
    dismissToast();
    setEditingDims(false);
    setConfirmDeleteOpening(null);
    layoutRef.current = prev.layout;
    floorRef.current = { ...floorRef.current, spaces: prev.spaces, autoLayout: prev.layout };
    onCommitFloorStateRef.current(prev.spaces, prev.layout, true);
  }, [clearTransientGestures, dismissToast]);

  const handleRedo = useCallback(() => {
    if (futureRef.current.length === 0) return;
    const next = futureRef.current[0];
    futureRef.current = futureRef.current.slice(1);
    pastRef.current = [
      ...pastRef.current.slice(-39),
      { spaces: floorRef.current.spaces, layout: layoutRef.current },
    ];
    setHistoryMeta({ canUndo: true, canRedo: futureRef.current.length > 0 });
    clearTransientGestures();
    dismissToast();
    setEditingDims(false);
    setConfirmDeleteOpening(null);
    layoutRef.current = next.layout;
    floorRef.current = { ...floorRef.current, spaces: next.spaces, autoLayout: next.layout };
    onCommitFloorStateRef.current(next.spaces, next.layout, true);
  }, [clearTransientGestures, dismissToast]);

  // AutoCAD-style keyboard shortcuts (Ctrl+Z / Ctrl+Y / Space pan / F / + / - / P / M / Escape)
  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      return Boolean(el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable));
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      const lower = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && lower === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && lower === 'y') {
        e.preventDefault();
        handleRedo();
      } else if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        spacePanRef.current = true;
        if (hoverCursorRef.current !== 'cursor-grab active:cursor-grabbing') {
          hoverCursorRef.current = 'cursor-grab active:cursor-grabbing';
          setHoverCursorClass('cursor-grab active:cursor-grabbing');
        }
      } else if (lower === 'f' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        handleFit();
      } else if ((e.key === '+' || e.key === '=') && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        handleZoomStep(1.22);
      } else if (e.key === '-' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        handleZoomStep(0.82);
      } else if (lower === 'p' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        togglePanTool();
      } else if (lower === 'm' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        toggleMeasureTool();
      } else if (e.key === 'Escape') {
        if (wallColorMenuOpen) {
          setWallColorMenuOpen(false);
        } else if (confirmDeleteOpening) {
          setConfirmDeleteOpening(null);
        } else if (wallThicknessModalOpen) {
          setWallThicknessModalOpen(false);
        } else if (boqOpen) {
          setBoqOpen(false);
        } else if (confirmResetOpen) {
          setConfirmResetOpen(false);
        } else if (activeToolRef.current === 'measure') {
          if (measureAnchorRef.current || activeMeasurementRef.current) {
            clearActiveMeasurePreview();
          } else {
            toggleMeasureTool('select');
          }
        } else if (activeToolRef.current === 'pan') {
          toggleMeasureTool('select');
        } else {
          setSelection(null);
          setEditingDims(false);
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        spacePanRef.current = false;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [
    handleUndo,
    handleRedo,
    handleFit,
    handleZoomStep,
    togglePanTool,
    wallColorMenuOpen,
    confirmDeleteOpening,
    wallThicknessModalOpen,
    boqOpen,
    confirmResetOpen,
    clearActiveMeasurePreview,
    toggleMeasureTool,
  ]);

  // Open bulk wall thickness modal with smart default scope
  const openBulkWallModal = useCallback(
    (preferredScope?: 'room' | 'floor', preferredRoomId?: string, preferredTarget?: BulkWallTarget) => {
      const contextRoomId =
        preferredRoomId ??
        (selectionRef.current?.kind === 'room'
          ? selectionRef.current.roomId
          : selectionRef.current?.kind === 'wall'
            ? solvedRef.current.walls.find((w) => w.segmentKey === (selectionRef.current as { kind: 'wall'; segmentKey: string }).segmentKey)?.roomAId
            : undefined);
      const scope: 'room' | 'floor' = preferredScope
        ? preferredScope === 'room' && contextRoomId
          ? 'room'
          : 'floor'
        : contextRoomId
          ? 'room'
          : 'floor';
      const target: BulkWallTarget = preferredTarget ?? 'all';
      setBulkRoomId(contextRoomId);
      setBulkScope(scope);
      setBulkTarget(target);
      setBulkOverrideIndividual(target === 'partitions_only');
      const curRule =
        scope === 'room' && contextRoomId
          ? layoutRef.current.roomWallRules?.[contextRoomId]
          : layoutRef.current.floorWallRule;
      const initialCm =
        target === 'partitions_only'
          ? (curRule?.partitionCm ?? 10)
          : (curRule?.allCm ?? curRule?.mainCm ?? 15);
      setBulkCmDraft(String(initialCm));
      setWallThicknessModalOpen(true);
    },
    []
  );

  // Tap-to-place room at center of visible viewport (with smart snap or gentle offset)
  const handleTapPlaceRoom = useCallback(
    (room: CatalogRoom) => {
      if (!room.hasValidDims) {
        onNotifyRef.current('أدخل الطول والعرض لهذا الفراغ في المسح الميداني أولاً');
        return;
      }
      if (activeToolRef.current === 'measure') {
        toggleMeasureTool('select');
      }
      if (solvedRef.current.placedRoomIds.has(room.roomId)) {
        const existing = solvedRef.current.roomsById.get(room.roomId);
        if (existing) {
          const { width, height } = canvasSizeRef.current;
          const vp = viewportRef.current;
          viewportRef.current = {
            zoom: vp.zoom,
            offsetX: width / 2 - (existing.x + existing.w / 2) * vp.zoom,
            offsetY: height / 2 - (existing.y + existing.h / 2) * vp.zoom,
          };
          setSelection({ kind: 'room', roomId: room.roomId });
          scheduleRender();
        }
        return;
      }
      const { width, height } = canvasSizeRef.current;
      const centerWorld = screenToWorld(width / 2, height / 2, viewportRef.current);
      let rawX = centerWorld.x - room.length / 2;
      let rawY = centerWorld.y - room.width / 2;

      const others = solvedRef.current.rooms;
      if (others.some((o) => Math.abs(o.x - rawX) < 0.25 && Math.abs(o.y - rawY) < 0.25)) {
        const rightMost = Math.max(...others.map((o) => o.x + o.w));
        const topRef = others[others.length - 1].y;
        const gap = room.isSubSpace || others[others.length - 1].isSubSpace ? 0.1 : 0.15;
        rawX = rightMost + gap;
        rawY = topRef;
      }

      const snapped = computeRoomSnap(
        { roomId: room.roomId, w: room.length, h: room.width, isSubSpace: room.isSubSpace },
        rawX,
        rawY,
        others,
        {
          snapEnabled: snapEnabledRef.current,
          gridEnabled: gridEnabledRef.current,
          gridStep: gridStepRef.current,
          layoutRules: layoutRef.current,
        }
      );

      const existingBoxes = solvedRef.current.rooms.map((r) => ({
        roomId: r.catalog.roomId,
        x: r.x,
        y: r.y,
        w: r.w,
        h: r.h,
      }));
      const next = placeRoomInLayout(layoutRef.current, room, snapped.x, snapped.y, 0, existingBoxes);
      commitLayout(next, true);
      setSelection({ kind: 'room', roomId: room.roomId });

      if (typeof window !== 'undefined' && window.innerWidth < 1024) {
        setDrawerOpen(false);
      }
    },
    [commitLayout, scheduleRender, toggleMeasureTool]
  );

  // Global window pointer listeners for drawer drag-and-drop onto canvas
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const session = drawerDragRef.current;
      if (!session || e.pointerId !== session.pointerId) return;
      const dist = Math.hypot(e.clientX - session.startX, e.clientY - session.startY);
      if (!session.active) {
        if (dist < 8) return;
        session.active = true;
        setDraggingDrawerRoomId(session.room.roomId);
        if (activeToolRef.current === 'measure') {
          toggleMeasureTool('select');
        }
        if (typeof window !== 'undefined' && window.innerWidth < 1024) {
          setDrawerOpen(false);
        }
      }

      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const lx = e.clientX - rect.left;
      const ly = e.clientY - rect.top;
      const world = screenToWorld(lx, ly, viewportRef.current);
      const rawX = world.x - session.room.length / 2;
      const rawY = world.y - session.room.width / 2;
      const snapped = computeRoomSnap(
        {
          roomId: session.room.roomId,
          w: session.room.length,
          h: session.room.width,
          isSubSpace: session.room.isSubSpace,
        },
        rawX,
        rawY,
        solvedRef.current.rooms,
        {
          snapEnabled: snapEnabledRef.current,
          gridEnabled: gridEnabledRef.current,
          gridStep: gridStepRef.current,
          layoutRules: layoutRef.current,
        }
      );
      ghostRef.current = {
        room: session.room,
        x: snapped.x,
        y: snapped.y,
        w: session.room.length,
        h: session.room.width,
      };
      snapGuidesRef.current = snapped.guides;
      scheduleRender();
    };

    const onUp = (e: PointerEvent) => {
      const session = drawerDragRef.current;
      if (!session || e.pointerId !== session.pointerId) return;
      drawerDragRef.current = null;
      suppressNextClickUntilRef.current = Date.now() + 350;
      setDraggingDrawerRoomId(null);

      if (session.active) {
        const ghost = ghostRef.current;
        ghostRef.current = null;
        snapGuidesRef.current = [];
        const canvas = canvasRef.current;
        const rect = canvas?.getBoundingClientRect();
        const insideCanvas =
          Boolean(rect) &&
          e.clientX >= rect!.left &&
          e.clientX <= rect!.right &&
          e.clientY >= rect!.top &&
          e.clientY <= rect!.bottom;

        if (ghost && (insideCanvas || session.fromHandle)) {
          const existingBoxes = solvedRef.current.rooms.map((r) => ({
            roomId: r.catalog.roomId,
            x: r.x,
            y: r.y,
            w: r.w,
            h: r.h,
          }));
          const next = placeRoomInLayout(layoutRef.current, session.room, ghost.x, ghost.y, 0, existingBoxes);
          commitLayout(next, true);
          setSelection({ kind: 'room', roomId: session.room.roomId });
        } else {
          scheduleRender();
        }
      } else {
        handleTapPlaceRoom(session.room);
      }
    };

    const onCancel = (e: PointerEvent) => {
      const session = drawerDragRef.current;
      if (!session || e.pointerId !== session.pointerId) return;
      drawerDragRef.current = null;
      setDraggingDrawerRoomId(null);
      ghostRef.current = null;
      snapGuidesRef.current = [];
      scheduleRender();
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };
  }, [commitLayout, handleTapPlaceRoom, scheduleRender, toggleMeasureTool]);

  const sampleMeasurePoint = (
    lx: number,
    ly: number,
    isTouch: boolean,
    anchor?: { x: number; y: number } | null
  ) => {
    const vp = viewportRef.current;
    const targetSx = lx;
    const targetSy = isTouch ? Math.max(8, ly + TOUCH_MEASURE_OFFSET_Y) : ly;
    const rawWorld = screenToWorld(targetSx, targetSy, vp);
    const tolWorld = (isTouch ? 26 : 16) / Math.max(1e-3, vp.zoom);
    const activeOsnap = osnapRef.current;
    const rawSnap = findMeasureSnapPoint(rawWorld.x, rawWorld.y, solvedRef.current, tolWorld, activeOsnap);
    let snapPt: MeasureSnapPoint = rawSnap;
    if (anchor && activeOsnap.ortho) {
      const orthoPt = applyMeasureOrtho(anchor.x, anchor.y, rawSnap.x, rawSnap.y);
      snapPt = {
        ...rawSnap,
        x: orthoPt.x,
        y: orthoPt.y,
        snapped: rawSnap.snapped && Math.hypot(rawSnap.x - orthoPt.x, rawSnap.y - orthoPt.y) < 0.005,
      };
    }
    const useWorldScreen = snapPt.snapped || Boolean(anchor && activeOsnap.ortho);
    const mapped = useWorldScreen ? worldToScreen(snapPt.x, snapPt.y, vp) : { x: targetSx, y: targetSy };
    return { snapPt, targetScreenX: mapped.x, targetScreenY: mapped.y };
  };

  const finalizeNewMeasurement = (x1: number, y1: number, x2: number, y2: number) => {
    const dist = Math.hypot(x2 - x1, y2 - y1);
    measureAnchorRef.current = null;
    measureHoverSnapRef.current = null;
    measureMagnifierRef.current = null;
    setAwaitingSecondMeasurePoint(false);
    syncActiveMeasurementState(null, true);
    if (dist < 0.01) {
      scheduleRender();
      return;
    }
    const curLayout = layoutRef.current;
    const nextMeas: PinnedMeasurement = {
      id: createMeasurementId(),
      x1: round3(x1),
      y1: round3(y1),
      x2: round3(x2),
      y2: round3(y2),
      offset: 0.45,
      mode: 'aligned',
      pinned: false,
    };
    const nextLayout: ParametricFloorLayout = {
      ...curLayout,
      pinnedMeasurements: [...(curLayout.pinnedMeasurements ?? []), nextMeas],
      updatedAt: new Date().toISOString(),
    };
    commitLayout(nextLayout, true);
    setSelection({ kind: 'measurement', measurementId: nextMeas.id });
  };

  const cancelLongPress = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    if (longPressAnimRef.current !== null) {
      window.cancelAnimationFrame(longPressAnimRef.current);
      longPressAnimRef.current = null;
    }
    longPressStartRef.current = null;
    if (longPressHintRef.current) {
      longPressHintRef.current = null;
      scheduleRender();
    }
  }, [scheduleRender]);

  const computeMarqueeHits = useCallback(
    (x1: number, y1: number, x2: number, y2: number, isCrossing: boolean) => {
      const vp = viewportRef.current;
      const curSolved = solvedRef.current;
      const minX = Math.min(x1, x2);
      const maxX = Math.max(x1, x2);
      const minY = Math.min(y1, y2);
      const maxY = Math.max(y1, y2);

      const matchesRect = (ax1: number, ay1: number, ax2: number, ay2: number) => {
        if (isCrossing) {
          // AutoCAD Crossing (right-to-left, green dashed): touches or overlaps box
          return ax2 >= minX && ax1 <= maxX && ay2 >= minY && ay1 <= maxY;
        }
        // AutoCAD Window (left-to-right, blue solid): fully enclosed inside box
        return ax1 >= minX && ax2 <= maxX && ay1 >= minY && ay2 <= maxY;
      };

      const walls: string[] = [];
      for (const w of curSolved.walls) {
        if (w.isDeleted) continue;
        const sx1 = vp.offsetX + w.rx * vp.zoom;
        const sy1 = vp.offsetY + w.ry * vp.zoom;
        const sx2 = sx1 + w.rw * vp.zoom;
        const sy2 = sy1 + w.rh * vp.zoom;
        if (matchesRect(sx1, sy1, sx2, sy2)) {
          walls.push(w.segmentKey);
        }
      }

      const openings: string[] = [];
      for (const op of curSolved.openings) {
        if (op.isPairedDuplicate || op.isOnDeletedWall) continue;
        const sx1 = vp.offsetX + op.cutX * vp.zoom;
        const sy1 = vp.offsetY + op.cutY * vp.zoom;
        const sx2 = sx1 + op.cutW * vp.zoom;
        const sy2 = sy1 + op.cutH * vp.zoom;
        if (matchesRect(sx1, sy1, sx2, sy2)) {
          openings.push(op.catalog.openingId);
        }
      }

      const rooms: string[] = [];
      for (const r of curSolved.rooms) {
        const sx1 = vp.offsetX + r.x * vp.zoom;
        const sy1 = vp.offsetY + r.y * vp.zoom;
        const sx2 = sx1 + r.w * vp.zoom;
        const sy2 = sy1 + r.h * vp.zoom;
        if (matchesRect(sx1, sy1, sx2, sy2)) {
          rooms.push(r.catalog.roomId);
        }
      }

      return { walls, openings, rooms };
    },
    []
  );

  const startLongPressTimer = useCallback(
    (pointerId: number, lx: number, ly: number) => {
      cancelLongPress();
      if (activeToolRef.current !== 'select') return;
      const LONG_PRESS_MS = 380;
      const t0 = performance.now();
      longPressStartRef.current = { pointerId, x: lx, y: ly, t0 };

      const tickRipple = () => {
        const start = longPressStartRef.current;
        if (!start || start.pointerId !== pointerId) return;
        const elapsed = performance.now() - start.t0;
        if (elapsed >= 90) {
          longPressHintRef.current = {
            x: start.x,
            y: start.y,
            progress: Math.min(1, (elapsed - 90) / (LONG_PRESS_MS - 90)),
          };
          scheduleRender();
        }
        if (elapsed < LONG_PRESS_MS) {
          longPressAnimRef.current = window.requestAnimationFrame(tickRipple);
        }
      };
      longPressAnimRef.current = window.requestAnimationFrame(tickRipple);

      longPressTimerRef.current = window.setTimeout(() => {
        const start = longPressStartRef.current;
        if (!start || start.pointerId !== pointerId) return;
        if (activePointersRef.current.size !== 1) {
          cancelLongPress();
          return;
        }
        cancelLongPress();
        try {
          if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            navigator.vibrate(25);
          }
        } catch {
          // ignore vibration errors
        }
        // Snapshot current selection so long-press box adds cleanly (or starts fresh)
        const baseWalls = [...multiWallKeysRef.current];
        const baseOpenings = [...multiOpeningIdsRef.current];
        const baseRooms = [...multiRoomIdsRef.current];
        if (selectionRef.current?.kind === 'wall' && !baseWalls.includes(selectionRef.current.segmentKey)) {
          baseWalls.push(selectionRef.current.segmentKey);
        } else if (selectionRef.current?.kind === 'opening' && !baseOpenings.includes(selectionRef.current.openingId)) {
          baseOpenings.push(selectionRef.current.openingId);
        } else if (selectionRef.current?.kind === 'room' && !baseRooms.includes(selectionRef.current.roomId)) {
          baseRooms.push(selectionRef.current.roomId);
        }
        // Start clean marquee box from this point
        activeGestureRef.current = {
          mode: 'marquee_select',
          pointerId,
          startX: start.x,
          startY: start.y,
          curX: start.x,
          curY: start.y,
          baseWalls,
          baseOpenings,
          baseRooms,
        };
        marqueeBoxRef.current = {
          x1: start.x,
          y1: start.y,
          x2: start.x,
          y2: start.y,
          isCrossing: false,
        };
        scheduleRender();
      }, LONG_PRESS_MS);
    },
    [cancelLongPress, scheduleRender]
  );

  // Canvas pointer handlers
  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) return;

    const rect = canvas.getBoundingClientRect();
    const lx = e.clientX - rect.left;
    const ly = e.clientY - rect.top;
    safeSetPointerCapture(canvas, e.pointerId);
    activePointersRef.current.set(e.pointerId, { x: lx, y: ly });

    // 2-finger pinch-to-zoom immediately supersedes any single-pointer drag (works in both select & measure)
    if (activePointersRef.current.size >= 2) {
      cancelLongPress();
      marqueeBoxRef.current = null;
      draftSpacesRef.current = null;
      draftLayoutRef.current = null;
      draftSolvedRef.current = null;
      resizingRoomRef.current = null;
      snapGuidesRef.current = [];
      measureMagnifierRef.current = null;
      activeGestureRef.current = null;
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      const worldMid = screenToWorld(midX, midY, viewportRef.current);
      if (dist > 4 && Number.isFinite(worldMid.x) && Number.isFinite(worldMid.y)) {
        pinchRef.current = {
          dist,
          zoom: viewportRef.current.zoom,
          worldMidX: worldMid.x,
          worldMidY: worldMid.y,
        };
      }
      scheduleRender();
      return;
    }

    // Direct drag/rotate/scale mode for aligning the transparent sketch underlay image
    if (
      moveUnderlayModeRef.current &&
      sketchUnderlayRef.current &&
      sketchUnderlayRef.current.visible &&
      !(e.pointerType === 'mouse' && e.button === 1) &&
      !spacePanRef.current
    ) {
      const u = sketchUnderlayRef.current;
      const hit = hitTestSketchUnderlayHandle(lx, ly, u, viewportRef.current);
      if (hit) {
        const vp = viewportRef.current;
        const centerScreenX = vp.offsetX + (u.x + u.w / 2) * vp.zoom;
        const centerScreenY = vp.offsetY + (u.y + u.h / 2) * vp.zoom;
        const action: 'move' | 'rotate' | 'scale' =
          hit === 'rotate' ? 'rotate' : hit === 'body' ? 'move' : 'scale';
        activeGestureRef.current = {
          mode: 'underlay_drag',
          action,
          pointerId: e.pointerId,
          startX: lx,
          startY: ly,
          originX: u.x,
          originY: u.y,
          centerScreenX,
          centerScreenY,
          startDist: Math.max(12, Math.hypot(lx - centerScreenX, ly - centerScreenY)),
          originScale: u.scale,
          originW: u.w,
          originH: u.h,
          originRotationDeg: u.rotationDeg,
          startAngleRad: Math.atan2(ly - centerScreenY, lx - centerScreenX),
        };
        return;
      }
    }

    // Middle mouse button, dedicated pan tool, or Spacebar hold always pans smoothly
    if (
      (e.pointerType === 'mouse' && e.button === 1) ||
      activeToolRef.current === 'pan' ||
      spacePanRef.current
    ) {
      activeGestureRef.current = {
        mode: 'pan',
        pointerId: e.pointerId,
        startX: lx,
        startY: ly,
        moved: false,
        originOffsetX: viewportRef.current.offsetX,
        originOffsetY: viewportRef.current.offsetY,
        clearOnTap: false,
      };
      return;
    }

    const curSolved = solvedRef.current;
    const vp = viewportRef.current;
    const isTouch = e.pointerType === 'touch';

    // Interactive Tape Measure mode (select/drag existing measurement grips, or drag A->B / tap A then tap B)
    if (activeToolRef.current === 'measure') {
      if (!measureAnchorRef.current) {
        const curLayout = layoutRef.current;
        const selMeasId = selectionRef.current?.kind === 'measurement' ? selectionRef.current.measurementId : null;
        const hitM = hitTestMeasurement(lx, ly, curLayout.pinnedMeasurements, vp, selMeasId, isTouch ? 24 : 16);
        if (hitM) {
          setSelection({ kind: 'measurement', measurementId: hitM.measurementId });
          if (hitM.part === 'start_grip' || hitM.part === 'end_grip') {
            activeGestureRef.current = {
              mode: 'measure_end_drag',
              pointerId: e.pointerId,
              measurementId: hitM.measurementId,
              endpoint: hitM.part === 'start_grip' ? 'start' : 'end',
              startScreenX: lx,
              startScreenY: ly,
              baseLayout: curLayout,
              moved: false,
              isTouch,
            };
          } else {
            activeGestureRef.current = {
              mode: 'measure_offset_drag',
              pointerId: e.pointerId,
              measurementId: hitM.measurementId,
              startScreenX: lx,
              startScreenY: ly,
              baseLayout: curLayout,
              moved: false,
            };
          }
          scheduleRender();
          return;
        }
      }

      const sampled = sampleMeasurePoint(lx, ly, isTouch, measureAnchorRef.current);
      const snapPt = sampled.snapPt;
      measureHoverSnapRef.current = snapPt.snapped ? snapPt : null;

      if (measureAnchorRef.current) {
        const anchor = measureAnchorRef.current;
        finalizeNewMeasurement(anchor.x, anchor.y, snapPt.x, snapPt.y);
        activeGestureRef.current = { mode: 'measure_done', pointerId: e.pointerId };
        return;
      }

      if (isTouch) {
        measureMagnifierRef.current = {
          targetScreenX: sampled.targetScreenX,
          targetScreenY: sampled.targetScreenY,
          fingerScreenX: lx,
          fingerScreenY: ly,
          snap: snapPt,
        };
      }
      activeGestureRef.current = {
        mode: 'measure_drag',
        pointerId: e.pointerId,
        startScreenX: lx,
        startScreenY: ly,
        anchor: snapPt,
        dragged: false,
        isTouch,
      };
      syncActiveMeasurementState(
        { x1: snapPt.x, y1: snapPt.y, x2: snapPt.x, y2: snapPt.y, snapA: snapPt, snapB: snapPt },
        true
      );
      scheduleRender();
      return;
    }

    // 0. Clickable outer dimension badges on currently selected unlocked room
    if (selectionRef.current?.kind === 'room') {
      const selRoom = curSolved.roomsById.get(selectionRef.current.roomId);
      if (selRoom && !selRoom.locked && !selRoom.catalog.isAreaPerimeter) {
        const hitAxis = hitTestRoomDimBadge(lx, ly, selRoom, vp, canvasSizeRef.current.width, isTouch ? 10 : 6);
        if (hitAxis) {
          setDimWDraft(selRoom.w.toFixed(2));
          setDimHDraft(selRoom.h.toFixed(2));
          setDimHeightDraft(selRoom.height.toFixed(2));
          setEditingDims(true);
          window.requestAnimationFrame(() => {
            const target = hitAxis === 'w' ? dimWInputRef.current : dimHInputRef.current;
            target?.focus();
            target?.select();
          });
          activeGestureRef.current = null;
          activePointersRef.current.delete(e.pointerId);
          safeReleasePointerCapture(canvas, e.pointerId);
          return;
        }

        // 1. Resize handles (corners, midpoints, or full edge span) on currently selected unlocked room
        const handle = hitTestResizeHandle(lx, ly, selRoom, vp, isTouch ? 24 : 16);
        if (handle) {
          const tightOp = hitTestOpening(lx, ly, curSolved, vp, isTouch ? 18 : 12);
          const onExactHandle = isPointOnExactResizeHandle(lx, ly, selRoom, vp, isTouch ? 20 : 14);
          // Let openings sitting along the wall span be grabbed directly unless pointer is right on a corner/midpoint handle
          if (!tightOp || onExactHandle) {
            activeGestureRef.current = {
              mode: 'room_resize',
              pointerId: e.pointerId,
              roomId: selRoom.catalog.roomId,
              handle,
              startScreenX: lx,
              startScreenY: ly,
              baseRoom: selRoom,
              baseSpaces: floorRef.current.spaces,
              baseLayout: layoutRef.current,
              moved: false,
              lastX: selRoom.x,
              lastY: selRoom.y,
              lastW: selRoom.w,
              lastH: selRoom.h,
              pendingTapOpeningId: tightOp?.catalog.openingId,
            };
            return;
          }
        }
      }
    }

    // 1b. Saved/temporary measurement (select, drag offset, or adjust endpoint grips)
    const selMeasId = selectionRef.current?.kind === 'measurement' ? selectionRef.current.measurementId : null;
    const hitMeas = hitTestMeasurement(lx, ly, layoutRef.current.pinnedMeasurements, vp, selMeasId, isTouch ? 24 : 15);
    if (hitMeas) {
      setSelection({ kind: 'measurement', measurementId: hitMeas.measurementId });
      if (hitMeas.part === 'start_grip' || hitMeas.part === 'end_grip') {
        activeGestureRef.current = {
          mode: 'measure_end_drag',
          pointerId: e.pointerId,
          measurementId: hitMeas.measurementId,
          endpoint: hitMeas.part === 'start_grip' ? 'start' : 'end',
          startScreenX: lx,
          startScreenY: ly,
          baseLayout: layoutRef.current,
          moved: false,
          isTouch,
        };
      } else {
        activeGestureRef.current = {
          mode: 'measure_offset_drag',
          pointerId: e.pointerId,
          measurementId: hitMeas.measurementId,
          startScreenX: lx,
          startScreenY: ly,
          baseLayout: layoutRef.current,
          moved: false,
        };
      }
      scheduleRender();
      return;
    }

    // 2. Opening (generous touch hitbox; supports toggling out of multi-selection)
    const hitOp = hitTestOpening(lx, ly, curSolved, vp, isTouch ? 28 : 20);
    if (hitOp) {
      const hasMixedMulti =
        multiWallKeysRef.current.length + multiOpeningIdsRef.current.length + multiRoomIdsRef.current.length > 1;
      if (hasMixedMulti && multiOpeningIdsRef.current.includes(hitOp.catalog.openingId)) {
        const nextOps = multiOpeningIdsRef.current.filter((id) => id !== hitOp.catalog.openingId);
        setMultiOpeningIds(nextOps);
        if (selectionRef.current?.kind === 'opening' && selectionRef.current.openingId === hitOp.catalog.openingId) {
          setSelection(null);
        }
        showToast('تمت إزالة الفتحة من التحديد', false);
        scheduleRender();
        return;
      }
      setMultiWallKeys([]);
      setMultiOpeningIds([]);
      setMultiRoomIds([]);
      setSelection({ kind: 'opening', openingId: hitOp.catalog.openingId });
      if (hitOp.room.locked) {
        activeGestureRef.current = {
          mode: 'locked_hint',
          pointerId: e.pointerId,
          startX: lx,
          startY: ly,
          notified: false,
        };
        startLongPressTimer(e.pointerId, lx, ly);
        return;
      }
      activeGestureRef.current = {
        mode: 'opening_drag',
        pointerId: e.pointerId,
        openingId: hitOp.catalog.openingId,
        roomId: hitOp.room.catalog.roomId,
        openingWidth: hitOp.catalog.width,
        currentEdge: hitOp.wallEdge,
        isStallDoor: hitOp.isStallDoor,
        subRoomId: hitOp.subRoomId,
        orientation: hitOp.orientation,
        startScreenX: lx,
        startScreenY: ly,
        moved: false,
        baseLayout: layoutRef.current,
      };
      startLongPressTimer(e.pointerId, lx, ly);
      return;
    }

    // 3. Wall segment (supports single-select, Shift/Ctrl multi-select, marquee multi-select, and mobile multi-select mode)
    const hitWall = hitTestWallSegment(lx, ly, curSolved, vp, isTouch ? 18 : 13);
    if (hitWall) {
      lastWallTapWorldRef.current = screenToWorld(lx, ly, vp);
      const hasMixedMulti =
        multiWallKeysRef.current.length + multiOpeningIdsRef.current.length + multiRoomIdsRef.current.length > 1;
      const wantsMulti =
        hasMixedMulti || multiSelectWallsModeRef.current || e.shiftKey || e.ctrlKey || e.metaKey;
      if (wantsMulti) {
        const curKeys = new Set(multiWallKeysRef.current);
        if (selectionRef.current?.kind === 'wall') {
          curKeys.add(selectionRef.current.segmentKey);
        }
        if (curKeys.has(hitWall.segmentKey)) {
          curKeys.delete(hitWall.segmentKey);
          showToast('تمت إزالة الجدار من التحديد', false);
        } else {
          curKeys.add(hitWall.segmentKey);
        }
        const nextArr = Array.from(curKeys);
        setMultiWallKeys(nextArr);
        if (nextArr.length === 0 && multiOpeningIdsRef.current.length === 0 && multiRoomIdsRef.current.length === 0) {
          setSelection(null);
        } else if (nextArr.length > 0 && multiOpeningIdsRef.current.length === 0 && multiRoomIdsRef.current.length === 0) {
          const anchorKey = curKeys.has(hitWall.segmentKey)
            ? hitWall.segmentKey
            : nextArr[nextArr.length - 1];
          setSelection({ kind: 'wall', segmentKey: anchorKey });
        } else {
          setSelection(null);
        }
        scheduleRender();
        return;
      }

      setMultiOpeningIds([]);
      setMultiRoomIds([]);
      setMultiWallKeys([hitWall.segmentKey]);
      setSelection({ kind: 'wall', segmentKey: hitWall.segmentKey });
      if (!hitWall.isDeleted && hitWall.isInternalPartition && hitWall.isDraggablePartition) {
        const ownerRoom = curSolved.roomsById.get(hitWall.roomAId);
        if (ownerRoom && !ownerRoom.locked) {
          activeGestureRef.current = {
            mode: 'partition_drag',
            pointerId: e.pointerId,
            roomId: hitWall.roomAId,
            segment: hitWall,
            baseRoom: ownerRoom,
            baseLayout: layoutRef.current,
            startScreenX: lx,
            startScreenY: ly,
            moved: false,
          };
          startLongPressTimer(e.pointerId, lx, ly);
          return;
        }
        if (ownerRoom?.locked) {
          activeGestureRef.current = {
            mode: 'locked_hint',
            pointerId: e.pointerId,
            startX: lx,
            startY: ly,
            notified: false,
          };
          startLongPressTimer(e.pointerId, lx, ly);
          return;
        }
      }
      activeGestureRef.current = {
        mode: 'pan',
        pointerId: e.pointerId,
        startX: lx,
        startY: ly,
        moved: false,
        originOffsetX: vp.offsetX,
        originOffsetY: vp.offsetY,
        clearOnTap: false,
      };
      startLongPressTimer(e.pointerId, lx, ly);
      return;
    }

    // 4. Room (supports toggling out of multi-selection)
    const hitRoom = hitTestRoom(lx, ly, curSolved, vp);
    if (hitRoom) {
      const hasMixedMulti =
        multiWallKeysRef.current.length + multiOpeningIdsRef.current.length + multiRoomIdsRef.current.length > 1;
      if (hasMixedMulti && multiRoomIdsRef.current.includes(hitRoom.catalog.roomId)) {
        const nextRooms = multiRoomIdsRef.current.filter((id) => id !== hitRoom.catalog.roomId);
        setMultiRoomIds(nextRooms);
        if (selectionRef.current?.kind === 'room' && selectionRef.current.roomId === hitRoom.catalog.roomId) {
          setSelection(null);
        }
        showToast('تمت إزالة الغرفة من التحديد', false);
        scheduleRender();
        return;
      }
      setMultiWallKeys([]);
      setMultiOpeningIds([]);
      setMultiRoomIds([]);
      setSelection({ kind: 'room', roomId: hitRoom.catalog.roomId });
      if (hitRoom.locked) {
        activeGestureRef.current = {
          mode: 'locked_hint',
          pointerId: e.pointerId,
          startX: lx,
          startY: ly,
          notified: false,
        };
        startLongPressTimer(e.pointerId, lx, ly);
        return;
      }
      const worldPt = screenToWorld(lx, ly, vp);
      activeGestureRef.current = {
        mode: 'room_drag',
        pointerId: e.pointerId,
        roomId: hitRoom.catalog.roomId,
        startScreenX: lx,
        startScreenY: ly,
        grabWorldDx: worldPt.x - hitRoom.x,
        grabWorldDy: worldPt.y - hitRoom.y,
        moved: false,
        baseLayout: layoutRef.current,
      };
      startLongPressTimer(e.pointerId, lx, ly);
      return;
    }

    // 5. Empty space -> pan on immediate drag, or AutoCAD marquee box select on long-press (clears selection on clean tap)
    activeGestureRef.current = {
      mode: 'pan',
      pointerId: e.pointerId,
      startX: lx,
      startY: ly,
      moved: false,
      originOffsetX: vp.offsetX,
      originOffsetY: vp.offsetY,
      clearOnTap: true,
    };
    startLongPressTimer(e.pointerId, lx, ly);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const lx = e.clientX - rect.left;
    const ly = e.clientY - rect.top;

    // Update live AutoCAD-style cursor coordinates via DOM ref (zero React re-renders)
    cursorScreenRef.current = { x: lx, y: ly };
    if (coordHudRef.current) {
      const worldCoord = screenToWorld(lx, ly, viewportRef.current);
      coordHudRef.current.textContent = `X ${worldCoord.x.toFixed(2)} · Y ${worldCoord.y.toFixed(2)} م`;
    }

    // Hover snap reticle & tap-A->tap-B rubber-band line in measure mode
    if (!activePointersRef.current.has(e.pointerId)) {
      if (activeToolRef.current === 'measure') {
        const sampled = sampleMeasurePoint(lx, ly, false, measureAnchorRef.current);
        const snapPt = sampled.snapPt;
        measureHoverSnapRef.current = snapPt.snapped ? snapPt : null;
        if (measureAnchorRef.current) {
          const anchor = measureAnchorRef.current;
          syncActiveMeasurementState({
            x1: anchor.x,
            y1: anchor.y,
            x2: snapPt.x,
            y2: snapPt.y,
            snapA: anchor,
            snapB: snapPt,
          });
        }
        scheduleRender();
      } else if (e.pointerType !== 'touch') {
        const vp = viewportRef.current;
        const curSolved = solvedRef.current;
        let nextCursor = 'cursor-grab active:cursor-grabbing';
        if (selectionRef.current?.kind === 'room') {
          const selRoom = curSolved.roomsById.get(selectionRef.current.roomId);
          if (selRoom && !selRoom.locked && !selRoom.catalog.isAreaPerimeter) {
            if (hitTestRoomDimBadge(lx, ly, selRoom, vp, canvasSizeRef.current.width, 6)) {
              nextCursor = 'cursor-pointer';
            } else {
              const h = hitTestResizeHandle(lx, ly, selRoom, vp, 14);
              if (h) {
                nextCursor = getCursorForResizeHandle(h);
              }
            }
          }
        }
        if (nextCursor === 'cursor-grab active:cursor-grabbing') {
          const selMeasId = selectionRef.current?.kind === 'measurement' ? selectionRef.current.measurementId : null;
          const hitM = hitTestMeasurement(lx, ly, layoutRef.current.pinnedMeasurements, vp, selMeasId, 14);
          if (hitM) {
            nextCursor = hitM.part === 'line' ? 'cursor-pointer' : 'cursor-move';
          }
        }
        if (nextCursor === 'cursor-grab active:cursor-grabbing') {
          const hitOp = hitTestOpening(lx, ly, curSolved, vp, 14);
          if (hitOp) {
            nextCursor = 'cursor-pointer';
          } else {
            const hitWall = hitTestWallSegment(lx, ly, curSolved, vp, 10);
            if (hitWall?.isInternalPartition && hitWall.isDraggablePartition) {
              nextCursor = hitWall.orientation === 'h' ? 'cursor-ns-resize' : 'cursor-ew-resize';
            } else if (hitWall) {
              nextCursor = 'cursor-pointer';
            }
          }
        }
        if (hoverCursorRef.current !== nextCursor) {
          hoverCursorRef.current = nextCursor;
          setHoverCursorClass(nextCursor);
        }
      }
      return;
    }

    activePointersRef.current.set(e.pointerId, { x: lx, y: ly });

    // Pinch zoom
    if (activePointersRef.current.size >= 2 && pinchRef.current) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (dist > 4 && pinchRef.current.dist > 4) {
        const midX = (pts[0].x + pts[1].x) / 2;
        const midY = (pts[0].y + pts[1].y) / 2;
        const nextZoom = Math.max(8, Math.min(320, pinchRef.current.zoom * (dist / pinchRef.current.dist)));
        const nextOffsetX = midX - pinchRef.current.worldMidX * nextZoom;
        const nextOffsetY = midY - pinchRef.current.worldMidY * nextZoom;
        if (Number.isFinite(nextZoom) && Number.isFinite(nextOffsetX) && Number.isFinite(nextOffsetY)) {
          viewportRef.current = { zoom: nextZoom, offsetX: nextOffsetX, offsetY: nextOffsetY };
          scheduleRender();
        }
      }
      return;
    }

    const gesture = activeGestureRef.current;
    if (!gesture || gesture.pointerId !== e.pointerId) return;

    // Cancel pending long-press if user starts dragging normally before the hold completes
    if (longPressStartRef.current && longPressStartRef.current.pointerId === e.pointerId) {
      if (Math.hypot(lx - longPressStartRef.current.x, ly - longPressStartRef.current.y) > 8) {
        cancelLongPress();
      }
    }

    if (gesture.mode === 'marquee_select') {
      gesture.curX = lx;
      gesture.curY = ly;
      const isCrossing = lx < gesture.startX;
      marqueeBoxRef.current = {
        x1: gesture.startX,
        y1: gesture.startY,
        x2: lx,
        y2: ly,
        isCrossing,
      };
      const hits = computeMarqueeHits(gesture.startX, gesture.startY, lx, ly, isCrossing);
      multiWallKeysRef.current = hits.walls;
      multiOpeningIdsRef.current = hits.openings;
      multiRoomIdsRef.current = hits.rooms;
      scheduleRender();
      return;
    }

    if (gesture.mode === 'measure_done') return;

    if (gesture.mode === 'measure_drag') {
      if (!gesture.dragged && Math.hypot(lx - gesture.startScreenX, ly - gesture.startScreenY) >= 8) {
        gesture.dragged = true;
      }
      const sampled = sampleMeasurePoint(lx, ly, gesture.isTouch, gesture.dragged ? gesture.anchor : null);
      const snapB = sampled.snapPt;
      measureHoverSnapRef.current = snapB.snapped ? snapB : null;
      if (gesture.isTouch) {
        measureMagnifierRef.current = {
          targetScreenX: sampled.targetScreenX,
          targetScreenY: sampled.targetScreenY,
          fingerScreenX: lx,
          fingerScreenY: ly,
          snap: snapB,
        };
      }
      syncActiveMeasurementState({
        x1: gesture.anchor.x,
        y1: gesture.anchor.y,
        x2: snapB.x,
        y2: snapB.y,
        snapA: gesture.anchor,
        snapB,
      });
      scheduleRender();
      return;
    }

    if (gesture.mode === 'measure_offset_drag') {
      if (!gesture.moved && Math.hypot(lx - gesture.startScreenX, ly - gesture.startScreenY) < 4) return;
      gesture.moved = true;
      const list = gesture.baseLayout.pinnedMeasurements ?? [];
      const orig = list.find((m) => m.id === gesture.measurementId);
      if (!orig) return;
      const worldPt = screenToWorld(lx, ly, viewportRef.current);
      const nextOffset = computeMeasurementOffsetFromPointer(orig, worldPt.x, worldPt.y, gridEnabledRef.current ? 0.05 : 0);
      draftLayoutRef.current = {
        ...gesture.baseLayout,
        pinnedMeasurements: list.map((m) => (m.id === gesture.measurementId ? { ...m, offset: nextOffset } : m)),
      };
      scheduleRender();
      return;
    }

    if (gesture.mode === 'measure_end_drag') {
      if (!gesture.moved && Math.hypot(lx - gesture.startScreenX, ly - gesture.startScreenY) < 3) return;
      gesture.moved = true;
      const list = gesture.baseLayout.pinnedMeasurements ?? [];
      const orig = list.find((m) => m.id === gesture.measurementId);
      if (!orig) return;
      const fixedAnchor = gesture.endpoint === 'start' ? { x: orig.x2, y: orig.y2 } : { x: orig.x1, y: orig.y1 };
      const sampled = sampleMeasurePoint(lx, ly, gesture.isTouch, fixedAnchor);
      const snapPt = sampled.snapPt;
      measureHoverSnapRef.current = snapPt.snapped ? snapPt : null;
      if (gesture.isTouch) {
        measureMagnifierRef.current = {
          targetScreenX: sampled.targetScreenX,
          targetScreenY: sampled.targetScreenY,
          fingerScreenX: lx,
          fingerScreenY: ly,
          snap: snapPt,
        };
      }
      draftLayoutRef.current = {
        ...gesture.baseLayout,
        pinnedMeasurements: list.map((m) =>
          m.id === gesture.measurementId
            ? gesture.endpoint === 'start'
              ? { ...m, x1: round3(snapPt.x), y1: round3(snapPt.y) }
              : { ...m, x2: round3(snapPt.x), y2: round3(snapPt.y) }
            : m
        ),
      };
      scheduleRender();
      return;
    }

    if (gesture.mode === 'locked_hint') {
      if (!gesture.notified && Math.hypot(lx - gesture.startX, ly - gesture.startY) > 8) {
        gesture.notified = true;
        showToast('الغرفة مقفلة — فك القفل للتحريك أو التعديل', false);
      }
      return;
    }

    if (gesture.mode === 'underlay_drag') {
      const cur = sketchUnderlayRef.current;
      if (!cur) return;
      if (gesture.action === 'move') {
        const zoom = Math.max(6, viewportRef.current.zoom);
        const nextX = gesture.originX + (lx - gesture.startX) / zoom;
        const nextY = gesture.originY + (ly - gesture.startY) / zoom;
        sketchUnderlayRef.current = { ...cur, x: nextX, y: nextY };
      } else if (gesture.action === 'rotate') {
        const curAngleRad = Math.atan2(ly - gesture.centerScreenY, lx - gesture.centerScreenX);
        const deltaDeg = ((curAngleRad - gesture.startAngleRad) * 180) / Math.PI;
        let nextDeg = ((gesture.originRotationDeg + deltaDeg + 540) % 360) - 180;
        // Gentle magnetic snap to clean cardinal angles (0, ±90, ±180)
        for (const snapTarget of [-180, -90, 0, 90, 180]) {
          if (Math.abs(nextDeg - snapTarget) <= 4) {
            nextDeg = snapTarget === -180 ? 180 : snapTarget;
            break;
          }
        }
        sketchUnderlayRef.current = { ...cur, rotationDeg: Math.round(nextDeg * 2) / 2 };
      } else if (gesture.action === 'scale') {
        const curDist = Math.max(8, Math.hypot(lx - gesture.centerScreenX, ly - gesture.centerScreenY));
        const ratio = curDist / gesture.startDist;
        const nextScale = Math.max(0.1, Math.min(6, Math.round(gesture.originScale * ratio * 100) / 100));
        const cx = cur.x + cur.w / 2;
        const cy = cur.y + cur.h / 2;
        const nextW = cur.baseW * nextScale;
        const nextH = cur.baseH * nextScale;
        sketchUnderlayRef.current = {
          ...cur,
          scale: nextScale,
          w: nextW,
          h: nextH,
          x: cx - nextW / 2,
          y: cy - nextH / 2,
        };
      }
      scheduleRender();
      return;
    }

    if (gesture.mode === 'pan') {
      const dx = lx - gesture.startX;
      const dy = ly - gesture.startY;
      if (!gesture.moved && Math.hypot(dx, dy) > 5) {
        gesture.moved = true;
      }
      if (gesture.moved) {
        viewportRef.current = {
          ...viewportRef.current,
          offsetX: gesture.originOffsetX + dx,
          offsetY: gesture.originOffsetY + dy,
        };
        scheduleRender();
      }
      return;
    }

    if (gesture.mode === 'room_resize') {
      const distPx = Math.hypot(lx - gesture.startScreenX, ly - gesture.startScreenY);
      if (!gesture.moved && distPx < 3) return;
      gesture.moved = true;

      const worldPt = screenToWorld(lx, ly, viewportRef.current);
      const others = solvedRef.current.rooms.filter((r) => r.catalog.roomId !== gesture.roomId);
      const res = computeRoomResize(gesture.baseRoom, gesture.handle, worldPt.x, worldPt.y, others, {
        snapEnabled: snapEnabledRef.current,
        gridEnabled: gridEnabledRef.current,
        gridStep: gridStepRef.current,
        layoutRules: gesture.baseLayout,
      });
      const baseFloor: Floor = { ...floorRef.current, spaces: gesture.baseSpaces };
      const applied = applyRoomDimensionsToFloor(
        baseFloor,
        gesture.baseLayout,
        gesture.roomId,
        res.w,
        res.h,
        res.x,
        res.y
      );
      gesture.lastX = res.x;
      gesture.lastY = res.y;
      gesture.lastW = res.w;
      gesture.lastH = res.h;
      draftSpacesRef.current = applied.spaces;
      draftLayoutRef.current = applied.layout;
      draftSolvedRef.current = solveAutoLayout({ ...baseFloor, spaces: applied.spaces }, applied.layout);
      resizingRoomRef.current = { roomId: gesture.roomId, w: res.w, h: res.h };
      snapGuidesRef.current = res.guides;
      scheduleRender();
      return;
    }

    if (gesture.mode === 'partition_drag') {
      const distPx = Math.hypot(lx - gesture.startScreenX, ly - gesture.startScreenY);
      if (!gesture.moved && distPx < 4) return;
      gesture.moved = true;

      const worldPt = screenToWorld(lx, ly, viewportRef.current);
      const nextDraft = dragBathroomPartition(
        gesture.baseLayout,
        gesture.baseRoom,
        gesture.segment,
        worldPt.x,
        worldPt.y,
        gridStepRef.current,
        snapEnabledRef.current
      );
      draftLayoutRef.current = nextDraft;
      draftSolvedRef.current = solveAutoLayout(floorRef.current, nextDraft);
      scheduleRender();
      return;
    }

    if (gesture.mode === 'room_drag') {
      const distPx = Math.hypot(lx - gesture.startScreenX, ly - gesture.startScreenY);
      if (!gesture.moved && distPx < 4) return;
      gesture.moved = true;

      const worldPt = screenToWorld(lx, ly, viewportRef.current);
      const rawX = worldPt.x - gesture.grabWorldDx;
      const rawY = worldPt.y - gesture.grabWorldDy;
      const movingRoom = solvedRef.current.roomsById.get(gesture.roomId);
      if (!movingRoom) return;

      const others = solvedRef.current.rooms.filter((r) => r.catalog.roomId !== gesture.roomId);
      const snapped = computeRoomSnap(
        {
          roomId: gesture.roomId,
          w: movingRoom.w,
          h: movingRoom.h,
          isSubSpace: movingRoom.isSubSpace,
        },
        rawX,
        rawY,
        others,
        {
          snapEnabled: snapEnabledRef.current,
          gridEnabled: gridEnabledRef.current,
          gridStep: gridStepRef.current,
          layoutRules: gesture.baseLayout,
        }
      );

      const nextDraft: ParametricFloorLayout = {
        ...gesture.baseLayout,
        roomPlacements: gesture.baseLayout.roomPlacements.map((rp) =>
          rp.roomId === gesture.roomId ? { ...rp, x: snapped.x, y: snapped.y } : rp
        ),
      };
      draftLayoutRef.current = nextDraft;
      draftSolvedRef.current = solveAutoLayout(floorRef.current, nextDraft);
      snapGuidesRef.current = snapped.guides;
      scheduleRender();
      return;
    }

    if (gesture.mode === 'opening_drag') {
      const distPx = Math.hypot(lx - gesture.startScreenX, ly - gesture.startScreenY);
      if (!gesture.moved && distPx < 3) return;
      gesture.moved = true;

      const room = solvedRef.current.roomsById.get(gesture.roomId);
      if (!room) return;
      const worldPt = screenToWorld(lx, ly, viewportRef.current);

      if (gesture.isStallDoor && gesture.subRoomId) {
        const stall = room.subRooms.find((s) => s.id === gesture.subRoomId);
        if (!stall) return;
        const stallSpan = gesture.orientation === 'h' ? stall.w : stall.h;
        const raw =
          (gesture.orientation === 'h' ? worldPt.x - stall.x : worldPt.y - stall.y) -
          gesture.openingWidth / 2;
        const clamped = clampOpeningOffset(stallSpan, gesture.openingWidth, raw, 0.04);
        const finalOffset = gridEnabledRef.current
          ? clampOpeningOffset(stallSpan, gesture.openingWidth, round3(Math.round(clamped / 0.05) * 0.05), 0.04)
          : clamped;
        const nextDraft = setStallDoorOffset(
          gesture.baseLayout,
          gesture.roomId,
          gesture.openingId,
          finalOffset,
          room.resolvedSubSpaceLayout
        );
        draftLayoutRef.current = nextDraft;
        draftSolvedRef.current = solveAutoLayout(floorRef.current, nextDraft);
        scheduleRender();
        return;
      }

      const projected = projectPointerToRoomEdgeOpening(
        worldPt.x,
        worldPt.y,
        room,
        gesture.openingWidth,
        gesture.currentEdge
      );
      gesture.currentEdge = projected.wallEdge;

      const finalOffset = gridEnabledRef.current
        ? round3(Math.round(projected.offsetFromStart / 0.05) * 0.05)
        : projected.offsetFromStart;

      const nextDraft: ParametricFloorLayout = {
        ...gesture.baseLayout,
        openingPlacements: gesture.baseLayout.openingPlacements.map((op) =>
          op.openingId === gesture.openingId
            ? { ...op, wallEdge: projected.wallEdge, offsetFromStart: Math.max(0, finalOffset), manual: true }
            : op
        ),
      };
      draftLayoutRef.current = nextDraft;
      draftSolvedRef.current = solveAutoLayout(floorRef.current, nextDraft);
      scheduleRender();
    }
  };

  const finishCanvasPointer = (e: React.PointerEvent<HTMLCanvasElement>, cancelled: boolean) => {
    const canvas = canvasRef.current;
    if (canvas) safeReleasePointerCapture(canvas, e.pointerId);
    activePointersRef.current.delete(e.pointerId);

    if (activePointersRef.current.size < 2) {
      pinchRef.current = null;
    }

    cancelLongPress();

    const gesture = activeGestureRef.current;
    if (!gesture || gesture.pointerId !== e.pointerId) return;
    activeGestureRef.current = null;

    const hadMagnifier = measureMagnifierRef.current !== null;
    measureMagnifierRef.current = null;
    if (e.pointerType === 'touch') {
      measureHoverSnapRef.current = null;
    }

    if (cancelled) {
      marqueeBoxRef.current = null;
      draftSpacesRef.current = null;
      draftLayoutRef.current = null;
      draftSolvedRef.current = null;
      resizingRoomRef.current = null;
      snapGuidesRef.current = [];
      scheduleRender();
      return;
    }

    if (gesture.mode === 'marquee_select') {
      const box = marqueeBoxRef.current;
      marqueeBoxRef.current = null;
      const dragDist = Math.hypot(gesture.curX - gesture.startX, gesture.curY - gesture.startY);
      if (!box || dragDist < 6) {
        // Pure long-press without drag -> keep previous selection
        multiWallKeysRef.current = multiWallKeys;
        multiOpeningIdsRef.current = multiOpeningIds;
        multiRoomIdsRef.current = multiRoomIds;
        showToast('اسحب بعد الضغط المطوّل لتحديد عدة عناصر (يمين←يسار تقاطع، يسار←يمين نافذة)', false);
        scheduleRender();
        return;
      }
      const hits = computeMarqueeHits(box.x1, box.y1, box.x2, box.y2, box.isCrossing);
      const total = hits.walls.length + hits.openings.length + hits.rooms.length;
      if (total === 0) {
        setMultiWallKeys([]);
        setMultiOpeningIds([]);
        setMultiRoomIds([]);
        setMultiSelectWallsMode(false);
        setSelection(null);
      } else if (total === 1) {
        if (hits.walls.length === 1) {
          setMultiWallKeys([hits.walls[0]]);
          setMultiOpeningIds([]);
          setMultiRoomIds([]);
          setSelection({ kind: 'wall', segmentKey: hits.walls[0] });
        } else if (hits.openings.length === 1) {
          setMultiWallKeys([]);
          setMultiOpeningIds([]);
          setMultiRoomIds([]);
          setSelection({ kind: 'opening', openingId: hits.openings[0] });
        } else {
          setMultiWallKeys([]);
          setMultiOpeningIds([]);
          setMultiRoomIds([]);
          setSelection({ kind: 'room', roomId: hits.rooms[0] });
        }
      } else {
        setMultiWallKeys(hits.walls);
        setMultiOpeningIds(hits.openings);
        setMultiRoomIds(hits.rooms);
        if (hits.openings.length === 0 && hits.rooms.length === 0 && hits.walls.length > 0) {
          setSelection({ kind: 'wall', segmentKey: hits.walls[0] });
          setMultiSelectWallsMode(true);
        } else {
          setSelection(null);
        }
        showToast(`تم تحديد ${total} عناصر — يمكنك إزالة أي عنصر من التحديد بالأسفل`, false);
      }
      scheduleRender();
      return;
    }

    if (gesture.mode === 'measure_done' || gesture.mode === 'locked_hint') {
      if (hadMagnifier) scheduleRender();
      return;
    }

    if (gesture.mode === 'measure_drag') {
      if (gesture.dragged && activeMeasurementRef.current) {
        const am = activeMeasurementRef.current;
        finalizeNewMeasurement(am.x1, am.y1, am.x2, am.y2);
      } else {
        // Clean tap on point A -> wait for tap on point B
        measureAnchorRef.current = gesture.anchor;
        setAwaitingSecondMeasurePoint(true);
        scheduleRender();
      }
      return;
    }

    if (gesture.mode === 'measure_offset_drag' || gesture.mode === 'measure_end_drag') {
      const committed = draftLayoutRef.current;
      draftLayoutRef.current = null;
      if (gesture.moved && committed) {
        commitLayout({ ...committed, updatedAt: new Date().toISOString() }, true, gesture.baseLayout);
      } else {
        scheduleRender();
      }
      return;
    }

    if (gesture.mode === 'underlay_drag') {
      if (sketchUnderlayRef.current) {
        setSketchUnderlay(sketchUnderlayRef.current);
      }
      return;
    }

    if (gesture.mode === 'pan') {
      if (!gesture.moved && gesture.clearOnTap) {
        setSelection(null);
        setMultiWallKeys([]);
        setMultiOpeningIds([]);
        setMultiRoomIds([]);
        setMultiSelectWallsMode(false);
      }
      return;
    }

    if (gesture.mode === 'room_resize') {
      const nextSpaces = draftSpacesRef.current;
      const nextLayout = draftLayoutRef.current;
      draftSpacesRef.current = null;
      draftLayoutRef.current = null;
      draftSolvedRef.current = null;
      resizingRoomRef.current = null;
      snapGuidesRef.current = [];
      const changed =
        Math.abs(gesture.lastW - gesture.baseRoom.w) > 1e-4 ||
        Math.abs(gesture.lastH - gesture.baseRoom.h) > 1e-4 ||
        Math.abs(gesture.lastX - gesture.baseRoom.x) > 1e-4 ||
        Math.abs(gesture.lastY - gesture.baseRoom.y) > 1e-4;
      if (gesture.moved && changed && nextSpaces && nextLayout) {
        commitFloor(nextSpaces, nextLayout, {
          pushHistory: true,
          prevEntry: { spaces: gesture.baseSpaces, layout: gesture.baseLayout },
          toast: `تم تحديث أبعاد الغرفة في المسح: \u2066${gesture.lastW.toFixed(2)} × ${gesture.lastH.toFixed(2)}\u2069 م`,
        });
      } else {
        if (!gesture.moved && gesture.pendingTapOpeningId) {
          setSelection({ kind: 'opening', openingId: gesture.pendingTapOpeningId });
        }
        scheduleRender();
      }
      return;
    }

    if (
      gesture.mode === 'room_drag' ||
      gesture.mode === 'opening_drag' ||
      gesture.mode === 'partition_drag'
    ) {
      const committed = draftLayoutRef.current;
      draftLayoutRef.current = null;
      draftSolvedRef.current = null;
      snapGuidesRef.current = [];
      if (gesture.moved && committed) {
        commitLayout(
          { ...committed, updatedAt: new Date().toISOString() },
          true,
          gesture.baseLayout
        );
      } else {
        scheduleRender();
      }
    }
  };

  // Drawer actions
  const handlePlaceAll = () => {
    const { layout: next, placedCount } = placeAllRemainingRooms(floor, layout);
    if (placedCount === 0) {
      onNotify('جميع الغرف الصالحة موضوعة بالفعل على اللوحة');
      return;
    }
    commitLayout(next, true);
    onNotify(`تم إدراج ${placedCount} ${placedCount === 1 ? 'غرفة' : 'غرف'} مع دمج الجدران تلقائياً`);
    window.requestAnimationFrame(() => {
      const { width, height } = canvasSizeRef.current;
      if (width > 0 && height > 0) {
        viewportRef.current = fitAutoLayoutViewport(solveAutoLayout(floor, next), width, height, 64);
        scheduleRender();
      }
    });
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setDrawerOpen(false);
    }
  };

  const handleSyncSurvey = () => {
    const res = syncAutoLayoutWithSurvey(floor, layout);
    commitLayout(res.layout, true);
    const changes: string[] = [];
    if (res.addedOpenings > 0) changes.push(`+${res.addedOpenings} فتحة`);
    if (res.removedOpenings > 0) changes.push(`-${res.removedOpenings} فتحة`);
    if (res.removedRooms > 0) changes.push(`-${res.removedRooms} غرفة`);
    onNotify(
      changes.length > 0
        ? `تمت مزامنة المسح (${changes.join(' · ')})`
        : 'تمت مزامنة الأبعاد مع المسح الميداني بنجاح'
    );
  };

  const handleConfirmReset = () => {
    const next = createEmptyParametricLayout(layout.useInBoq !== false);
    commitLayout(next, true, undefined, 'تمت إعادة ضبط تخطيط الطابق (بيانات المسح محفوظة)');
    setSelection(null);
    setConfirmResetOpen(false);
  };

  // Selection toolbar actions
  const handleToggleLockRoomById = (roomId: string) => {
    const current = solved.roomsById.get(roomId);
    const willLock = !(current?.locked ?? false);
    const next = toggleRoomLock(layout, roomId);
    commitLayout(next, true, undefined, willLock ? 'تم قفل الغرفة' : 'تم فك قفل الغرفة');
    if (willLock && selectedRoom?.catalog.roomId === roomId) {
      setEditingDims(false);
      setEditingSubRooms(false);
    }
  };

  const handleToggleLockSelectedRoom = () => {
    if (!selectedRoom) return;
    handleToggleLockRoomById(selectedRoom.catalog.roomId);
  };

  const allRoomsLocked =
    layout.roomPlacements.length > 0 && layout.roomPlacements.every((rp) => Boolean(rp.locked));

  const handleToggleLockAllRooms = () => {
    if (layout.roomPlacements.length === 0) return;
    const willLockAll = !allRoomsLocked;
    const next = toggleAllRoomsLock(layout, willLockAll);
    commitLayout(
      next,
      true,
      undefined,
      willLockAll ? 'تم قفل كامل المخطط' : 'تم فك قفل كامل المخطط'
    );
    if (willLockAll) {
      setEditingDims(false);
      setEditingSubRooms(false);
    }
  };

  const handleClearSketchUnderlay = () => {
    if (sketchUrlCleanupRef.current) {
      URL.revokeObjectURL(sketchUrlCleanupRef.current);
      sketchUrlCleanupRef.current = null;
    }
    sketchUnderlayRef.current = null;
    setSketchUnderlay(null);
    setMoveUnderlayMode(false);
    scheduleRender();
  };

  const updateSketchUnderlay = (
    updater: (prev: NonNullable<typeof sketchUnderlay>) => NonNullable<typeof sketchUnderlay>
  ) => {
    setSketchUnderlay((prev) => {
      if (!prev) return null;
      const next = updater(prev);
      sketchUnderlayRef.current = next;
      return next;
    });
    scheduleRender();
  };

  const handleCommitSketchAssembly = (payload: SketchCommitPayload) => {
    const nextLayout = applySketchAssemblyToLayout(layout, payload.assembly.boxes);
    commitLayout(
      nextLayout,
      true,
      undefined,
      `تم تجميع ${payload.assembly.boxes.length} فراغ من السكتش مع دمج الجدران المشتركة`
    );
    setSelection(null);
    setDrawerOpen(false);
    setMoveUnderlayMode(false);

    if (payload.keepUnderlay && payload.imageFile) {
      if (sketchUrlCleanupRef.current) {
        URL.revokeObjectURL(sketchUrlCleanupRef.current);
        sketchUrlCleanupRef.current = null;
      }
      const url = URL.createObjectURL(payload.imageFile);
      sketchUrlCleanupRef.current = url;
      const img = new Image();
      const bounds = payload.assembly.worldBounds;
      const pinBounds = payload.assembly.pinNormBounds;
      const aspect =
        payload.naturalWidth > 0 && payload.naturalHeight > 0
          ? payload.naturalWidth / payload.naturalHeight
          : bounds.w / Math.max(0.1, bounds.h);

      let drawW: number;
      let drawH: number;
      let drawX: number;
      let drawY: number;

      if (
        pinBounds &&
        pinBounds.maxX - pinBounds.minX >= 0.08 &&
        pinBounds.maxY - pinBounds.minY >= 0.08
      ) {
        // Estimate drawn floorplan span (~1.42x of pin-center span) and map it directly to worldBounds
        const pSpanX = pinBounds.maxX - pinBounds.minX;
        const pSpanY = pinBounds.maxY - pinBounds.minY;
        const pCenterX = (pinBounds.minX + pinBounds.maxX) / 2;
        const pCenterY = (pinBounds.minY + pinBounds.maxY) / 2;
        const estDrawFracX = Math.min(1, pSpanX * 1.48);
        const estDrawFracY = Math.min(1, pSpanY * 1.48);
        const wFromX = bounds.w / Math.max(0.18, estDrawFracX);
        const hFromY = bounds.h / Math.max(0.18, estDrawFracY);
        const wFromY = hFromY * aspect;
        drawW = Math.min(bounds.w * 4.5, Math.max(bounds.w * 1.15, (wFromX + wFromY) / 2));
        drawH = drawW / aspect;
        const worldCx = bounds.x + bounds.w / 2;
        const worldCy = bounds.y + bounds.h / 2;
        drawX = worldCx - pCenterX * drawW;
        drawY = worldCy - pCenterY * drawH;
      } else {
        drawW = bounds.w * 1.15;
        drawH = drawW / aspect;
        if (drawH < bounds.h * 1.05) {
          drawH = bounds.h * 1.15;
          drawW = drawH * aspect;
        }
        drawX = bounds.x + (bounds.w - drawW) / 2;
        drawY = bounds.y + (bounds.h - drawH) / 2;
      }

      const nextUnderlay = {
        url,
        image: img,
        x: drawX,
        y: drawY,
        w: drawW,
        h: drawH,
        baseX: drawX,
        baseY: drawY,
        baseW: drawW,
        baseH: drawH,
        scale: 1,
        rotationDeg: 0,
        flipX: false,
        opacity: 0.35,
        visible: true,
      };
      img.onload = () => {
        scheduleRender();
      };
      img.src = url;
      sketchUnderlayRef.current = nextUnderlay;
      setSketchUnderlay(nextUnderlay);
      setUnderlayPanelExpanded(true);
      moveUnderlayModeRef.current = true;
      setMoveUnderlayMode(true);
    } else if (!payload.keepUnderlay) {
      handleClearSketchUnderlay();
    }

    // Smoothly auto-fit viewport to the newly assembled plan
    window.setTimeout(() => {
      handleFit();
    }, 60);
  };

  const handleRotateSelectedRoom = () => {
    if (!selectedRoom || selectedRoom.locked) return;
    const next = rotateRoomPlacement90(layout, selectedRoom.catalog.roomId, solved.catalogById);
    commitLayout(next, true);
  };

  const handleRemoveSelectedRoom = () => {
    if (!selectedRoom) return;
    const name = selectedRoom.catalog.displayName;
    const next = removeRoomFromLayout(layout, selectedRoom.catalog.roomId);
    commitLayout(next, true, undefined, `تمت إعادة «${name}» إلى القائمة (بيانات المسح محفوظة)`);
    setSelection(null);
  };

  const openRoomDimsEditor = (focusAxis?: 'w' | 'h') => {
    if (!selectedRoom || selectedRoom.locked || selectedRoom.catalog.isAreaPerimeter) return;
    setDimWDraft(selectedRoom.w.toFixed(2));
    setDimHDraft(selectedRoom.h.toFixed(2));
    setDimHeightDraft(selectedRoom.height.toFixed(2));
    setEditingDims(true);
    if (focusAxis) {
      window.requestAnimationFrame(() => {
        const el = focusAxis === 'w' ? dimWInputRef.current : dimHInputRef.current;
        el?.focus();
        el?.select();
      });
    }
  };

  const applyRoomDimsValues = (pw: number, ph: number, pHeight?: number, closeAfter = false) => {
    if (!selectedRoom || selectedRoom.locked || selectedRoom.catalog.isAreaPerimeter) return;
    const safeW = Math.max(0.5, Math.min(60, round2(pw)));
    const safeH = Math.max(0.5, Math.min(60, round2(ph)));
    const safeHeight =
      pHeight !== undefined && Number.isFinite(pHeight)
        ? Math.max(0.5, Math.min(25, round2(pHeight)))
        : undefined;
    const applied = applyRoomDimensionsToFloor(
      floor,
      layout,
      selectedRoom.catalog.roomId,
      safeW,
      safeH,
      undefined,
      undefined,
      safeHeight
    );
    commitFloor(applied.spaces, applied.layout, {
      pushHistory: true,
      toast: `تم تحديث الأبعاد: \u2066${safeW.toFixed(2)} × ${safeH.toFixed(2)}\u2069 م${
        safeHeight !== undefined ? ` · ع \u2066${safeHeight.toFixed(2)}\u2069 م` : ''
      }`,
    });
    if (closeAfter) setEditingDims(false);
  };

  const handleSubmitRoomDims = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRoom || selectedRoom.locked) return;
    const pw = parseDecimalInput(dimWDraft);
    const ph = parseDecimalInput(dimHDraft);
    const pHeight = dimHeightDraft.trim() ? parseDecimalInput(dimHeightDraft) : selectedRoom.height;
    if (!Number.isFinite(pw) || !Number.isFinite(ph) || pw < 0.5 || ph < 0.5 || pw > 60 || ph > 60) {
      showToast('أدخل أبعاداً صالحة بين 0.50 و 60.00 م', false);
      return;
    }
    if (!Number.isFinite(pHeight) || pHeight < 0.5 || pHeight > 25) {
      showToast('أدخل ارتفاعاً صالحاً بين 0.50 و 25.00 م', false);
      return;
    }
    applyRoomDimsValues(pw, ph, pHeight, true);
  };

  const handleStepRoomDim = (axis: 'w' | 'h' | 'height', delta: number) => {
    if (!selectedRoom || selectedRoom.locked) return;
    const curW = parseDecimalInput(dimWDraft);
    const curH = parseDecimalInput(dimHDraft);
    const curHeight = parseDecimalInput(dimHeightDraft);
    const baseW = Number.isFinite(curW) && curW >= 0.5 ? curW : selectedRoom.w;
    const baseH = Number.isFinite(curH) && curH >= 0.5 ? curH : selectedRoom.h;
    const baseHeight = Number.isFinite(curHeight) && curHeight >= 0.5 ? curHeight : selectedRoom.height;

    const nextW = axis === 'w' ? Math.max(0.5, Math.min(60, round2(baseW + delta))) : baseW;
    const nextH = axis === 'h' ? Math.max(0.5, Math.min(60, round2(baseH + delta))) : baseH;
    const nextHeight =
      axis === 'height' ? Math.max(0.5, Math.min(25, round2(baseHeight + delta))) : baseHeight;
    setDimWDraft(nextW.toFixed(2));
    setDimHDraft(nextH.toFixed(2));
    setDimHeightDraft(nextHeight.toFixed(2));
    applyRoomDimsValues(nextW, nextH, nextHeight, false);
  };

  const handleSetSubRoomsCount = (nextCount: number) => {
    if (!selectedRoom || selectedRoom.locked) return;
    const clamped = Math.max(0, Math.min(12, Math.floor(nextCount)));
    if (clamped === selectedRoom.catalog.subRooms.length) return;
    const res = setRoomSubRoomsCountInFloor(floor, layout, selectedRoom.catalog.roomId, clamped, true);
    commitFloor(res.spaces, res.layout, {
      pushHistory: true,
      toast:
        clamped === 0
          ? 'تمت إزالة التقسيم الداخلي للفراغات الفرعية'
          : `تم تقسيم الفراغ إلى ${clamped} ${clamped === 1 ? 'خلاء' : clamped === 2 ? 'خلاءين' : clamped <= 10 ? 'خلاءات' : 'خلاء'}`,
    });
    if (clamped === 0) setEditingSubRooms(false);
  };

  const handleSaveSubRoomDims = (subRoomId: string) => {
    if (!selectedRoom || selectedRoom.locked) return;
    const draft = subRoomDrafts[subRoomId];
    if (!draft) return;
    const pw = draft.width.trim() === '' ? 0 : parseDecimalInput(draft.width);
    const pl = draft.length.trim() === '' ? 0 : parseDecimalInput(draft.length);
    const ph = draft.height.trim() === '' ? undefined : parseDecimalInput(draft.height);
    if (!Number.isFinite(pw) || !Number.isFinite(pl) || (ph !== undefined && !Number.isFinite(ph))) {
      return;
    }
    const res = updateSubRoomDimensionsInFloor(floor, layout, selectedRoom.catalog.roomId, subRoomId, {
      width: pw,
      length: pl,
      ...(ph !== undefined && ph >= 0.5 ? { height: ph } : {}),
    });
    if (res.spaces !== floor.spaces || res.layout !== layout) {
      commitFloor(res.spaces, res.layout, { pushHistory: true });
    }
  };

  const handleUpdateCorridorWidth = (rawStr: string) => {
    if (!selectedRoom || selectedRoom.locked) return;
    const parsed = parseDecimalInput(rawStr);
    if (!Number.isFinite(parsed)) return;
    const clamped = Math.max(0.4, Math.min(8, round2(parsed)));
    setCorridorWidthDraft(clamped.toFixed(2));
    const next = updateRoomSubSpaceLayout(layout, selectedRoom, { corridorWidth: clamped });
    commitLayout(next, true);
  };

  const handleStepCorridorWidth = (delta: number) => {
    if (!selectedRoom || selectedRoom.locked || !selectedRoom.resolvedSubSpaceLayout) return;
    const parsed = parseDecimalInput(corridorWidthDraft);
    const base = Number.isFinite(parsed) ? parsed : selectedRoom.resolvedSubSpaceLayout.corridorWidth;
    const next = Math.max(0.4, Math.min(8, round2(base + delta)));
    handleUpdateCorridorWidth(next.toFixed(2));
  };

  const applyOpeningDimsValues = (pw: number, ph: number, closeAfter = false) => {
    if (!selectedOpening) return;
    const safeW = Math.max(0.25, Math.min(12, round2(pw)));
    const safeH = Math.max(0.25, Math.min(8, round2(ph)));
    const res = updateOpeningDimensionsInFloor(floor, layout, selectedOpening.catalog, safeW, safeH);
    commitFloor(res.spaces, res.layout, {
      pushHistory: true,
      toast: `تم تحديث أبعاد الفتحة: \u2066${safeW.toFixed(2)} × ${safeH.toFixed(2)}\u2069 م`,
    });
    if (closeAfter) setEditingOpeningDims(false);
  };

  const handleSubmitOpeningDims = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOpening) return;
    const pw = parseDecimalInput(opWDraft);
    const ph = parseDecimalInput(opHDraft);
    if (!Number.isFinite(pw) || !Number.isFinite(ph) || pw < 0.25 || ph < 0.25 || pw > 12 || ph > 8) {
      showToast('أدخل أبعاداً صالحة للفتحة', false);
      return;
    }
    applyOpeningDimsValues(pw, ph, true);
  };

  const handleStepOpeningDim = (axis: 'w' | 'h', delta: number) => {
    if (!selectedOpening) return;
    const curW = parseDecimalInput(opWDraft);
    const curH = parseDecimalInput(opHDraft);
    const baseW = Number.isFinite(curW) && curW >= 0.25 ? curW : selectedOpening.catalog.width;
    const baseH = Number.isFinite(curH) && curH >= 0.25 ? curH : selectedOpening.catalog.height;
    const nextW = axis === 'w' ? Math.max(0.25, Math.min(12, round2(baseW + delta))) : baseW;
    const nextH = axis === 'h' ? Math.max(0.25, Math.min(8, round2(baseH + delta))) : baseH;
    setOpWDraft(nextW.toFixed(2));
    setOpHDraft(nextH.toFixed(2));
    applyOpeningDimsValues(nextW, nextH, false);
  };

  const handleFlipSelectedDoor = () => {
    if (!selectedOpening || selectedOpening.catalog.kind !== 'door') return;
    const next = flipOpeningSwing(
      layout,
      selectedOpening.catalog.openingId,
      selectedOpening.room.catalog.roomId,
      selectedOpening.room.resolvedSubSpaceLayout
    );
    commitLayout(next, true);
  };

  const handleConfirmDeleteOpening = () => {
    if (!confirmDeleteOpening) return;
    const label = confirmDeleteOpening.catalog.label;
    const res = deleteOpeningFromFloor(floor, layout, confirmDeleteOpening.catalog);
    commitFloor(res.spaces, res.layout, {
      pushHistory: true,
      toast: `تم حذف «${label}» وتحديث الجدار والكميات`,
    });
    setSelection(null);
    setConfirmDeleteOpening(null);
  };

  // Measure toolbar actions
  const handleTogglePinMeasurement = (id: string) => {
    const list = layout.pinnedMeasurements ?? [];
    const target = list.find((m) => m.id === id);
    if (!target) return;
    const nextPinned = target.pinned === false;
    const nextLayout: ParametricFloorLayout = {
      ...layout,
      pinnedMeasurements: list.map((m) => (m.id === id ? { ...m, pinned: nextPinned } : m)),
      updatedAt: new Date().toISOString(),
    };
    commitLayout(nextLayout, true, undefined, nextPinned ? 'تم تثبيت القياس للتصدير' : 'تم تحويل القياس إلى مؤقت');
  };

  const handleSetMeasurementMode = (id: string, mode: MeasurementMode) => {
    const list = layout.pinnedMeasurements ?? [];
    if (!list.some((m) => m.id === id)) return;
    const nextLayout: ParametricFloorLayout = {
      ...layout,
      pinnedMeasurements: list.map((m) => (m.id === id ? { ...m, mode } : m)),
      updatedAt: new Date().toISOString(),
    };
    commitLayout(nextLayout, true);
  };

  const handleDeleteMeasurement = (id: string) => {
    const list = layout.pinnedMeasurements ?? [];
    if (!list.some((m) => m.id === id)) return;
    const nextLayout: ParametricFloorLayout = {
      ...layout,
      pinnedMeasurements: list.filter((m) => m.id !== id),
      updatedAt: new Date().toISOString(),
    };
    if (selection?.kind === 'measurement' && selection.measurementId === id) {
      setSelection(null);
    }
    commitLayout(nextLayout, true, undefined, 'تم حذف القياس');
  };

  const handleClearTempMeasurements = () => {
    const list = layout.pinnedMeasurements ?? [];
    const kept = list.filter((m) => m.pinned !== false);
    if (kept.length === list.length) return;
    if (selection?.kind === 'measurement' && !kept.some((m) => m.id === selection.measurementId)) {
      setSelection(null);
    }
    commitLayout(
      { ...layout, pinnedMeasurements: kept, updatedAt: new Date().toISOString() },
      true,
      undefined,
      'تم مسح القياسات المؤقتة مع إبقاء المثبّتة'
    );
  };

  const handleClearPinnedMeasurements = () => {
    if ((layout.pinnedMeasurements?.length ?? 0) === 0) return;
    if (selection?.kind === 'measurement') setSelection(null);
    const nextLayout: ParametricFloorLayout = {
      ...layout,
      pinnedMeasurements: [],
      updatedAt: new Date().toISOString(),
    };
    commitLayout(nextLayout, true, undefined, 'تم مسح جميع القياسات');
  };

  const activeSelectedWallKeys = useMemo(() => {
    const set = new Set<string>();
    const valid = new Set(solved.walls.map((w) => w.segmentKey));
    for (const k of multiWallKeys) {
      if (valid.has(k)) set.add(k);
    }
    if (selection?.kind === 'wall' && valid.has(selection.segmentKey)) {
      set.add(selection.segmentKey);
    }
    return Array.from(set);
  }, [multiWallKeys, selection, solved.walls]);

  // Individual or multi-wall override actions (preserves existing color & new-construction flags!)
  const applyWallOverride = (segmentKey: string, patch: { thicknessCm?: number; isExterior?: boolean }) => {
    const targetKeys =
      activeSelectedWallKeys.length > 1 && patch.thicknessCm !== undefined
        ? activeSelectedWallKeys
        : [segmentKey];
    const segByKey = new Map(solved.walls.map((w) => [w.segmentKey, w]));
    const nextOverrides = { ...layout.wallOverrides };

    for (const key of targetKeys) {
      const seg = segByKey.get(key);
      if (!seg) continue;
      const prevOv = nextOverrides[key];
      const nextCm =
        patch.thicknessCm !== undefined
          ? Math.max(4, Math.min(80, round2(patch.thicknessCm)))
          : prevOv?.thicknessCm ?? seg.defaultThicknessCm;
      const nextExt =
        patch.isExterior !== undefined
          ? patch.isExterior
          : prevOv?.isExterior ?? seg.isExterior;

      nextOverrides[key] = {
        thicknessCm: nextCm,
        ...(seg.isInternalPartition ? {} : { isExterior: nextExt }),
        ...(prevOv?.deleted ? { deleted: true } : {}),
        ...(prevOv?.color ? { color: prevOv.color } : {}),
        ...(typeof prevOv?.isNewConstruction === 'boolean'
          ? { isNewConstruction: prevOv.isNewConstruction }
          : {}),
      };
    }

    commitLayout(
      { ...layout, wallOverrides: nextOverrides, updatedAt: new Date().toISOString() },
      true,
      undefined,
      targetKeys.length > 1 && patch.thicknessCm !== undefined
        ? `تم تطبيق سماكة ${round2(patch.thicknessCm)} سم على ${targetKeys.length} جدران`
        : undefined
    );
  };

  const handleSetSelectedWallsColor = (colorHex?: string) => {
    if (activeSelectedWallKeys.length === 0) return;
    const next = applyWallsBatchColor(layout, solved, activeSelectedWallKeys, colorHex);
    commitLayout(
      next,
      true,
      undefined,
      colorHex
        ? activeSelectedWallKeys.length > 1
          ? `تم تلوين ${activeSelectedWallKeys.length} جدران معاً`
          : 'تم تغيير لون الجدار المحدد'
        : 'تمت استعادة اللون الافتراضي للجدار'
    );
  };

  const handleToggleSelectedWallsNewConstruction = () => {
    if (activeSelectedWallKeys.length === 0) return;
    const segByKey = new Map(solved.walls.map((w) => [w.segmentKey, w]));
    const allMarkedNew = activeSelectedWallKeys.every((k) => segByKey.get(k)?.isNewConstruction === true);
    const nextVal = !allMarkedNew;
    const next = applyWallsBatchNewConstruction(layout, solved, activeSelectedWallKeys, nextVal);
    commitLayout(
      next,
      true,
      undefined,
      nextVal
        ? `تم تعليم ${activeSelectedWallKeys.length > 1 ? `${activeSelectedWallKeys.length} جدران` : 'الجدار'} كأعمال بناء (أخضر في المخطط وAutoCAD)`
        : 'تم إلغاء تمييز أعمال البناء'
    );
  };

  const handleSelectAllVisibleWalls = () => {
    const keys = solved.walls.filter((w) => !w.isDeleted).map((w) => w.segmentKey);
    if (keys.length === 0) return;
    setMultiWallKeys(keys);
    setSelection({ kind: 'wall', segmentKey: keys[0] });
    setMultiSelectWallsMode(true);
  };

  const resetWallOverride = (segmentKey: string) => {
    const nextOverrides = { ...layout.wallOverrides };
    delete nextOverrides[segmentKey];
    commitLayout({ ...layout, wallOverrides: nextOverrides, updatedAt: new Date().toISOString() }, true);
  };

  const clearAllSelections = () => {
    setSelection(null);
    setMultiWallKeys([]);
    setMultiOpeningIds([]);
    setMultiRoomIds([]);
    setMultiSelectWallsMode(false);
    setEditingDims(false);
    setEditingOpeningDims(false);
    setEditingSubRooms(false);
  };

  const handleRemoveFromSelection = (kind: 'wall' | 'opening' | 'room', id: string) => {
    const nextWalls = kind === 'wall' ? multiWallKeys.filter((k) => k !== id) : multiWallKeys;
    const nextOpenings = kind === 'opening' ? multiOpeningIds.filter((k) => k !== id) : multiOpeningIds;
    const nextRooms = kind === 'room' ? multiRoomIds.filter((k) => k !== id) : multiRoomIds;
    setMultiWallKeys(nextWalls);
    setMultiOpeningIds(nextOpenings);
    setMultiRoomIds(nextRooms);

    const isRemovingActive =
      (kind === 'wall' && selection?.kind === 'wall' && selection.segmentKey === id) ||
      (kind === 'opening' && selection?.kind === 'opening' && selection.openingId === id) ||
      (kind === 'room' && selection?.kind === 'room' && selection.roomId === id);

    if (nextWalls.length === 0 && nextOpenings.length === 0 && nextRooms.length === 0) {
      if (isRemovingActive) setSelection(null);
      setMultiSelectWallsMode(false);
    } else if (nextWalls.length === 1 && nextOpenings.length === 0 && nextRooms.length === 0) {
      setSelection({ kind: 'wall', segmentKey: nextWalls[0] });
    } else if (nextWalls.length === 0 && nextOpenings.length === 1 && nextRooms.length === 0) {
      setSelection({ kind: 'opening', openingId: nextOpenings[0] });
    } else if (nextWalls.length === 0 && nextOpenings.length === 0 && nextRooms.length === 1) {
      setSelection({ kind: 'room', roomId: nextRooms[0] });
    } else if (isRemovingActive) {
      setSelection(null);
    }
  };

  const handleBatchDeleteSelectedWalls = () => {
    if (activeSelectedWallKeys.length === 0) return;
    const segByKey = new Map(solved.walls.map((w) => [w.segmentKey, w]));
    let nextLayout = layout;
    let deletedCount = 0;
    for (const key of activeSelectedWallKeys) {
      const seg = segByKey.get(key);
      if (seg && !seg.isDeleted) {
        nextLayout = toggleWallSegmentDeleted(nextLayout, seg);
        deletedCount++;
      }
    }
    if (deletedCount === 0) return;
    commitLayout(
      nextLayout,
      true,
      layout,
      deletedCount === 1
        ? 'تم حذف الجدار في الرسم فقط دون تعديل بيانات المسح'
        : `تم حذف ${deletedCount} جدران في الرسم فقط دون تعديل بيانات المسح`
    );
    setMultiWallKeys([]);
    if (selection?.kind === 'wall') setSelection(null);
  };

  const handleToggleDeleteWall = (segment: MergedWallSegment) => {
    const wasDeleted = Boolean(segment.isDeleted);
    const next = toggleWallSegmentDeleted(layout, segment);
    commitLayout(
      next,
      true,
      undefined,
      wasDeleted
        ? 'تمت استعادة الجدار في الرسم'
        : 'تم حذف الجدار في الرسم فقط دون تعديل بيانات المسح'
    );
    if (!wasDeleted) {
      setSelection(null);
      setMultiWallKeys((prev) => prev.filter((k) => k !== segment.segmentKey));
    }
  };

  const handleRestoreAllDeletedWalls = () => {
    const { layout: next, restoredCount } = restoreAllDeletedWalls(layout, solved);
    if (restoredCount === 0) return;
    commitLayout(next, true, undefined, `تمت استعادة ${restoredCount} جدار محذوف`);
  };

  const getDefaultOpeningSpec = (kind: 'door' | 'window', roomId: string) => {
    const ownerRoom = solved.roomsById.get(roomId);
    const isStandaloneWet =
      Boolean(ownerRoom?.isBathroom && ownerRoom.catalog.subRooms.length === 0) ||
      Boolean(ownerRoom?.isSubSpace && !ownerRoom?.isBathroom);
    if (kind === 'door') {
      return isStandaloneWet
        ? { subType: 'aluminum' as DoorType, width: '0.80', height: '2.00' }
        : { subType: 'wood' as DoorType, width: '0.90', height: '2.10' };
    }
    return ownerRoom?.isBathroom || ownerRoom?.isSubSpace
      ? { subType: 'aluminum' as WindowType, width: '0.60', height: '0.60' }
      : { subType: 'aluminum' as WindowType, width: '1.20', height: '1.20' };
  };

  const openAddOpeningModal = (segment: MergedWallSegment, kind: 'door' | 'window') => {
    const ownerRoomId = segment.roomAId;
    const spec = getDefaultOpeningSpec(kind, ownerRoomId);
    setAddOpeningDraft({
      segment,
      kind,
      subType: spec.subType,
      width: spec.width,
      height: spec.height,
      ownerRoomId,
    });
  };

  const handleConfirmAddOpening = (e: React.FormEvent) => {
    e.preventDefault();
    if (!addOpeningDraft) return;
    const w = parseDecimalInput(addOpeningDraft.width);
    const h = parseDecimalInput(addOpeningDraft.height);
    if (!Number.isFinite(w) || w < 0.2 || w > 6 || !Number.isFinite(h) || h < 0.2 || h > 6) {
      showToast('أدخل عرضاً وارتفاعاً صالحين بين 0.20 و 6.00 م', false);
      return;
    }
    const tap = lastWallTapWorldRef.current;
    const worldTapCoord = tap
      ? addOpeningDraft.segment.orientation === 'h'
        ? tap.x
        : tap.y
      : undefined;
    const res = addOpeningToFloorAndLayout(floor, layout, solved, {
      segment: addOpeningDraft.segment,
      kind: addOpeningDraft.kind,
      subType: addOpeningDraft.subType,
      width: w,
      height: h,
      ownerRoomId: addOpeningDraft.ownerRoomId,
      worldTapCoord,
    });
    if (!res) {
      showToast('تعذر إضافة الفتحة على هذا الجدار', false);
      return;
    }
    const label =
      addOpeningDraft.kind === 'door'
        ? DOOR_LABELS[addOpeningDraft.subType as DoorType] || 'باب'
        : WINDOW_LABELS[addOpeningDraft.subType as WindowType] || 'شباك';
    commitFloor(res.spaces, res.layout, {
      pushHistory: true,
      toast: `تمت إضافة ${label} ومزامنته مع المسح الميداني والكميات`,
    });
    setSelection({ kind: 'opening', openingId: res.openingId });
    setAddOpeningDraft(null);
  };

  // Bulk wall thickness modal actions
  const handleApplyBulkWallThickness = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseDecimalInput(bulkCmDraft);
    if (!Number.isFinite(parsed) || parsed < 4 || parsed > 80) {
      showToast('أدخل سماكة صالحة بين 4 و 80 سم', false);
      return;
    }
    const next = applyBulkWallThickness(layout, solved, {
      scope: bulkScope,
      roomId: bulkScope === 'room' ? bulkRoomId : undefined,
      target: bulkTarget,
      thicknessCm: parsed,
      overrideIndividual: bulkOverrideIndividual,
    });
    const scopeLabel = bulkScope === 'room' ? 'الغرفة المحددة' : 'كامل الطابق';
    commitLayout(next, true, undefined, `تم تطبيق سماكة ${round2(parsed)} سم على ${scopeLabel}`);
    setWallThicknessModalOpen(false);
  };

  const handleResetBulkWallThickness = () => {
    const next = clearBulkWallThickness(layout, bulkScope, bulkScope === 'room' ? bulkRoomId : undefined);
    const scopeLabel = bulkScope === 'room' ? 'الغرفة المحددة' : 'كامل الطابق';
    commitLayout(next, true, undefined, `تمت استعادة السماكة الافتراضية لـ ${scopeLabel}`);
    setWallThicknessModalOpen(false);
  };

  const handleSetWallColor = (style: WallColorStyle, customHex?: string) => {
    const next: ParametricFloorLayout = {
      ...layout,
      wallColorStyle: style,
      customWallColor: customHex ?? layout.customWallColor ?? '#10b981',
      updatedAt: new Date().toISOString(),
    };
    commitLayout(next, false);
  };

  const handleApplyRoomPartitionThickness = (roomId: string, thicknessCm: number) => {
    const next = applyBulkWallThickness(layout, solved, {
      scope: 'room',
      roomId,
      target: 'partitions_only',
      thicknessCm,
      overrideIndividual: true,
    });
    commitLayout(next, true, undefined, `تم ضبط سماكة قواطع الغرفة على ${thicknessCm} سم`);
  };

  const handleSetSpaceApprovedVersion = (sourceSpaceId: string, version: 'before' | 'after') => {
    const nextSpaces = floorRef.current.spaces.map((s) =>
      s.id === sourceSpaceId ? { ...s, approvedVersion: version } : s
    );
    commitFloor(nextSpaces, layoutRef.current, {
      pushHistory: true,
      toast:
        version === 'before'
          ? 'تم اعتماد كميات ما قبل التعديل لهذا الفراغ'
          : 'تم اعتماد كميات ما بعد التعديل لهذا الفراغ',
    });
  };

  const handleCaptureSpaceSnapshot = (sourceSpaceId: string) => {
    const nextSpaces = floorRef.current.spaces.map((s) =>
      s.id === sourceSpaceId
        ? {
            ...s,
            preEditSnapshot: buildSpaceDimensionSnapshot(s, 'manual'),
            approvedVersion: 'after' as const,
          }
        : s
    );
    commitFloor(nextSpaces, layoutRef.current, {
      pushHistory: true,
      toast: 'تم حفظ مرجع الأبعاد الحالية للمقارنة قبل التعديل',
    });
  };

  const handleCanvasDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (activeToolRef.current === 'measure') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const lx = e.clientX - rect.left;
    const ly = e.clientY - rect.top;
    const hitRoom = hitTestRoom(lx, ly, solvedRef.current, viewportRef.current);
    const hitWall = hitTestWallSegment(lx, ly, solvedRef.current, viewportRef.current, 10);
    const hitOp = hitTestOpening(lx, ly, solvedRef.current, viewportRef.current, 12);
    if (!hitRoom && !hitWall && !hitOp) {
      handleFit();
    }
  };

  const unplacedValidCount = useMemo(
    () => solved.catalog.filter((c) => c.hasValidDims && !solved.placedRoomIds.has(c.roomId)).length,
    [solved.catalog, solved.placedRoomIds]
  );

  const tempMeasureCount = useMemo(
    () => (layout.pinnedMeasurements ?? []).filter((m) => m.pinned === false).length,
    [layout.pinnedMeasurements]
  );
  const pinnedMeasureCount = useMemo(
    () => (layout.pinnedMeasurements ?? []).filter((m) => m.pinned !== false).length,
    [layout.pinnedMeasurements]
  );
  const selectedMeasurementGeom = useMemo(
    () => (selectedMeasurement ? buildManualMeasurementGeometry(selectedMeasurement) : null),
    [selectedMeasurement]
  );

  const activeMeasureStats = useMemo(() => {
    if (!activeMeasurement) return null;
    const dx = Math.abs(activeMeasurement.x2 - activeMeasurement.x1);
    const dy = Math.abs(activeMeasurement.y2 - activeMeasurement.y1);
    const dist = Math.hypot(dx, dy);
    return { dx, dy, dist, isDiagonal: dx > 0.03 && dy > 0.03 };
  }, [activeMeasurement]);

  const bulkTargetRoomName = bulkRoomId ? solved.roomsById.get(bulkRoomId)?.catalog.displayName : undefined;
  const selectedRoomStallWarning = selectedRoom?.subRooms.find((s) => s.hasWarning)?.warningReason;

  const renderRoomDrawerBody = () => (
    <div className="flex h-full min-h-0 flex-col bg-[#0f1626]" dir="rtl">
      {/* Drawer Header */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-800 px-3.5 py-2.5 shrink-0">
        <div className="min-w-0">
          <h3 className="text-xs font-bold text-slate-100 truncate">غرف الطابق ({floor.name})</h3>
          <p className="text-[11px] text-slate-400 font-num tabular-nums">
            موضوع {solved.rooms.length} من {solved.boq.totalValidRoomCount}
            {unplacedValidCount > 0 ? ` · متبقي ${unplacedValidCount}` : ' · مكتمل'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setDrawerOpen(false)}
          aria-label="إغلاق قائمة الغرف"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-800 bg-[#0b0f19] text-slate-300 hover:border-slate-600"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Room List */}
      <div className="flex-1 min-h-0 overflow-y-auto px-2.5 py-2 space-y-1.5">
        {solved.catalog.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-10 px-4 text-center">
            <LayoutGrid className="h-8 w-8 text-slate-600" />
            <p className="text-xs font-semibold text-slate-300">لا توجد غرف مسجّلة في هذا الطابق بعد</p>
            <p className="text-[11px] text-slate-500">
              أضف الغرف وأبعادها من تبويب المسح الميداني ثم عد إلى هنا للترتيب التلقائي.
            </p>
          </div>
        ) : (
          solved.catalog.map((room) => {
            const isPlaced = solved.placedRoomIds.has(room.roomId);
            const isLocked = solved.roomsById.get(room.roomId)?.locked ?? false;
            const isDraggingThis = draggingDrawerRoomId === room.roomId;
            return (
              <div
                key={room.roomId}
                onPointerDown={(e) => {
                  if (isPlaced || !room.hasValidDims) return;
                  if (e.pointerType === 'mouse' && e.button === 0) {
                    drawerDragRef.current = {
                      pointerId: e.pointerId,
                      room,
                      startX: e.clientX,
                      startY: e.clientY,
                      active: false,
                      fromHandle: false,
                    };
                  }
                }}
                onClick={() => {
                  if (isDraggingThis || Date.now() < suppressNextClickUntilRef.current) return;
                  handleTapPlaceRoom(room);
                }}
                className={`group flex items-center gap-2 rounded-xl border px-2.5 py-2 transition-colors select-none ${
                  isDraggingThis
                    ? 'border-emerald-400 bg-emerald-500/15 opacity-70'
                    : isPlaced
                      ? 'border-slate-800/70 bg-[#0b0f19]/50 opacity-55 hover:opacity-85 cursor-pointer'
                      : !room.hasValidDims
                        ? 'border-amber-500/25 bg-[#0b0f19]/40 opacity-65 cursor-not-allowed'
                        : 'border-slate-800 bg-[#111827] hover:border-emerald-500/50 hover:bg-[#151e30] cursor-grab active:cursor-grabbing'
                }`}
              >
                {/* Order index + status */}
                <div
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold font-num tabular-nums ${
                    isPlaced
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : room.isSubSpace
                        ? 'bg-cyan-500/15 text-cyan-300'
                        : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {isPlaced ? <Check className="h-3.5 w-3.5" /> : room.orderIndex}
                </div>

                {/* Room icon */}
                <span className="shrink-0">
                  <RoomTypeIcon spaceType={room.spaceType} isSubSpace={room.isSubSpace} />
                </span>

                {/* Room details */}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="flex items-center gap-1 min-w-0 text-xs font-bold text-slate-100">
                      <span className="truncate">{room.displayName}</span>
                      {isLocked && <Lock className="h-3 w-3 shrink-0 text-amber-400" />}
                    </span>
                    {room.isSubSpace && (
                      <span className="shrink-0 text-[10px] font-semibold text-cyan-300">10 سم</span>
                    )}
                  </div>
                  {room.hasValidDims ? (
                    room.isAreaPerimeter ? (
                      <>
                        <div className="mt-0.5 text-[11px] text-slate-400 truncate">
                          <span className="font-num tabular-nums text-emerald-300 font-semibold">
                            {room.netArea.toFixed(2)}
                          </span>{' '}
                          م² · رئيسي{' '}
                          <span className="font-num tabular-nums text-slate-200">
                            {(room.mainPerimeterM ?? 0).toFixed(2)}
                          </span>{' '}
                          م.ط
                          {(room.subPerimeterM ?? 0) > 0 && (
                            <>
                              {' '}
                              · فرعي{' '}
                              <span className="font-num tabular-nums text-cyan-300">
                                {room.subPerimeterM!.toFixed(2)}
                              </span>{' '}
                              م.ط
                            </>
                          )}{' '}
                          · {formatOpeningsCaption(room.doorCount, room.windowCount)}
                        </div>
                        {room.areaPerimeterBadge && (
                          <div className="mt-0.5 text-[10.5px] text-cyan-300/90 truncate">
                            {room.areaPerimeterBadge}
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="mt-0.5 text-[11px] text-slate-400 truncate">
                        <span className="font-num tabular-nums text-slate-200" dir="ltr">
                          {room.length.toFixed(2)} × {room.width.toFixed(2)}
                        </span>{' '}
                        م · ع:{' '}
                        <span className="font-num tabular-nums">{room.height.toFixed(2)}</span> ·{' '}
                        {formatOpeningsCaption(room.doorCount, room.windowCount)}
                        {room.subRooms.length > 0 && (
                          <span className="font-semibold text-cyan-300">
                            {' '}
                            • {room.subRooms.length} {room.subRooms.length === 1 ? 'خلاء' : room.subRooms.length <= 10 ? 'خلاءات' : 'خلاء'}
                          </span>
                        )}
                      </div>
                    )
                  ) : (
                    <div className="mt-0.5 text-[10.5px] text-amber-300/90">
                      {room.isAreaPerimeter
                        ? 'أدخل صافي المساحة في المسح الميداني'
                        : 'أدخل الطول والعرض في المسح الميداني'}
                    </div>
                  )}
                </div>

                {/* Individual per-room lock button for placed rooms */}
                {isPlaced && (
                  <button
                    type="button"
                    aria-label={isLocked ? `فك قفل ${room.displayName}` : `قفل ${room.displayName}`}
                    title={isLocked ? 'فك قفل الغرفة' : 'قفل الغرفة لحماية موقعها وأبعادها'}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleToggleLockRoomById(room.roomId);
                    }}
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                      isLocked
                        ? 'border-amber-400/80 bg-amber-500/20 text-amber-300 hover:bg-amber-500/30'
                        : 'border-slate-700/80 bg-[#0b0f19] text-slate-400 hover:border-amber-400/60 hover:text-amber-300'
                    }`}
                  >
                    {isLocked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
                  </button>
                )}

                {/* Dedicated touch drag handle for unplaced valid rooms */}
                {!isPlaced && room.hasValidDims && (
                  <button
                    type="button"
                    aria-label={`سحب ${room.displayName} إلى اللوحة`}
                    title="اسحب للوحة أو انقر للإدراج"
                    onClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      drawerDragRef.current = {
                        pointerId: e.pointerId,
                        room,
                        startX: e.clientX,
                        startY: e.clientY,
                        active: false,
                        fromHandle: true,
                      };
                    }}
                    className="touch-none flex h-9 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-emerald-300"
                  >
                    <GripVertical className="h-4 w-4" />
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Pinned Drawer Actions */}
      <div className="shrink-0 border-t border-slate-800 p-2.5 space-y-1.5 bg-[#0b0f19]/90">
        <button
          type="button"
          onClick={handlePlaceAll}
          disabled={unplacedValidCount === 0}
          className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-35 disabled:hover:bg-emerald-600"
        >
          <LayoutGrid className="h-4 w-4" />
          <span>وضع جميع الغرف المتبقية ({unplacedValidCount})</span>
        </button>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={handleSyncSurvey}
            className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-cyan-500/35 bg-cyan-500/10 px-2 text-[11px] font-bold text-cyan-200 hover:bg-cyan-500/20"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>مزامنة المسح</span>
          </button>
          <button
            type="button"
            onClick={() => setConfirmResetOpen(true)}
            disabled={layout.roomPlacements.length === 0}
            className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/10 px-2 text-[11px] font-bold text-rose-200 hover:bg-rose-500/20 disabled:opacity-35"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>إعادة ضبط</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="relative flex flex-1 min-h-0 flex-row overflow-hidden overscroll-none bg-[#0b0f19]" dir="rtl">
      {/* Main Column: Split (Right Room Drawer + Canvas) + Docked Selection Sheet */}
      <div className="relative flex flex-1 min-w-0 min-h-0 flex-col overflow-hidden">
        {/* Main Split Workspace: Side Drawer (Desktop) + Canvas */}
        <div className="relative flex flex-1 min-h-0 overflow-hidden">
          {/* Desktop Collapsible Side Drawer */}
          {drawerOpen && (
            <aside className="hidden lg:flex lg:w-72 xl:w-80 shrink-0 flex-col border-e border-slate-800 overflow-hidden">
              {renderRoomDrawerBody()}
            </aside>
          )}

        {/* Interactive Canvas Area */}
        <div ref={containerRef} className="relative flex-1 min-h-0 overflow-hidden overscroll-none">
          <canvas
            ref={canvasRef}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={(e) => finishCanvasPointer(e, false)}
            onPointerCancel={(e) => finishCanvasPointer(e, true)}
            onLostPointerCapture={(e) => finishCanvasPointer(e, false)}
            onDoubleClick={handleCanvasDoubleClick}
            onPointerLeave={() => {
              cursorScreenRef.current = null;
              if (coordHudRef.current) {
                coordHudRef.current.textContent = 'X — · Y —';
              }
              if (measureHoverSnapRef.current) {
                measureHoverSnapRef.current = null;
              }
              scheduleRender();
              if (hoverCursorRef.current !== 'cursor-grab active:cursor-grabbing') {
                hoverCursorRef.current = 'cursor-grab active:cursor-grabbing';
                setHoverCursorClass('cursor-grab active:cursor-grabbing');
              }
            }}
            className={`block h-full w-full touch-none select-none ${
              activeTool === 'measure'
                ? 'cursor-crosshair'
                : activeTool === 'pan' || spacePanRef.current
                  ? 'cursor-grab active:cursor-grabbing'
                  : hoverCursorClass
            }`}
          />

          {/* Compact Legend (top-start, non-intrusive) */}
          {activeTool === 'select' && !selectedRoom && !selectedOpening && !selectedWall && !selectedMeasurement && solved.rooms.length > 0 && (
            <div className="pointer-events-none absolute top-2.5 start-2.5 z-10 hidden sm:flex items-center gap-3 rounded-xl border border-slate-800/90 bg-[#0f1626]/85 px-3 py-1.5 text-[11px] text-slate-300 backdrop-blur-md">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-slate-500 ring-1 ring-slate-200" />
                15 سم رئيسي/خارجي
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-cyan-900 ring-1 ring-cyan-400" />
                10 سم فرعي/قواطع
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-amber-950 ring-1 ring-amber-400" />
                20 سم/مخصص
              </span>
              <span className="inline-flex items-center gap-1.5 text-green-300">
                <span className="h-2.5 w-2.5 rounded-sm bg-green-700 ring-1 ring-green-400" />
                أعمال بناء (أخضر)
              </span>
            </div>
          )}

          {/* Subtle Warning Counter when any opening/stall has an issue */}
          {solved.warningCount > 0 && !selectedOpening && activeTool === 'select' && (
            <div className="pointer-events-none absolute top-2.5 end-2.5 z-10 flex items-center gap-1.5 rounded-xl border border-amber-400/50 bg-amber-500/15 px-2.5 py-1.5 text-[11px] font-bold text-amber-200 backdrop-blur-md">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
              <span>{solved.warningCount} تنبيه هندسي</span>
            </div>
          )}

          {/* Empty Canvas Prompt */}
          {solved.rooms.length === 0 && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
              <div className="pointer-events-auto max-w-sm rounded-2xl border border-slate-800 bg-[#111827]/90 p-5 text-center backdrop-blur-md space-y-3">
                <LayoutGrid className="mx-auto h-9 w-9 text-emerald-400" />
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-slate-100">وضع التخطيط التلقائي</h3>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    اسحب الغرف من القائمة أو انقر عليها لإدراجها بأبعادها الصافية، وسيتم دمج الجدران المشتركة تلقائياً دون تكرار.
                  </p>
                </div>
                {unplacedValidCount > 0 && (
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => setDrawerOpen(true)}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-700 bg-[#0b0f19] px-3.5 text-xs font-bold text-slate-200 hover:border-emerald-400"
                    >
                      <PanelRightOpen className="h-4 w-4" />
                      <span>قائمة الغرف ({unplacedValidCount})</span>
                    </button>
                    <button
                      type="button"
                      onClick={handlePlaceAll}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-xs font-bold text-white hover:bg-emerald-500"
                    >
                      <LayoutGrid className="h-4 w-4" />
                      <span>وضع الكل تلقائياً</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSketchModalOpen(true)}
                      className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl border border-amber-500/50 bg-amber-500/15 px-3.5 text-xs font-bold text-amber-200 hover:bg-amber-500/25"
                    >
                      <ScanText className="h-4 w-4 text-amber-300" />
                      <span>تخطيط تلقائي من سكتش (صورة)</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Floating Sketch Underlay Control Bar (in-memory only: rotate, flip, scale, move, opacity) */}
          {sketchUnderlay && (
            <div
              className="pointer-events-auto absolute top-2.5 right-2.5 z-20 flex max-w-[min(94vw,430px)] flex-col gap-1.5 rounded-xl border border-amber-500/45 bg-[#0f1626]/95 px-2.5 py-2 text-[11px] text-slate-200 shadow-2xl backdrop-blur-md"
              dir="rtl"
            >
              {/* Header row */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setUnderlayPanelExpanded((v) => !v)}
                  className="font-bold text-amber-300 flex items-center gap-1 hover:text-amber-200"
                >
                  <ScanText className="h-3.5 w-3.5" />
                  <span>خلفية السكتش</span>
                  <span className="text-[10px] text-slate-400">
                    {underlayPanelExpanded ? '(طي)' : '(تحكم)'}
                  </span>
                </button>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      const next = !moveUnderlayMode;
                      moveUnderlayModeRef.current = next;
                      setMoveUnderlayMode(next);
                      scheduleRender();
                    }}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-bold transition-colors ${
                      moveUnderlayMode
                        ? 'border-amber-400 bg-amber-500 text-slate-950'
                        : 'border-slate-700 bg-slate-900 text-slate-200 hover:border-amber-400/70'
                    }`}
                    title="إظهار مقابض التحريك والتدوير وتغيير الحجم مباشرة على الصورة"
                  >
                    <Hand className="h-3.5 w-3.5" />
                    <span>{moveUnderlayMode ? 'إنهاء الضبط' : 'ضبط الصورة'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateSketchUnderlay((prev) => ({ ...prev, visible: !prev.visible }))
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 font-semibold hover:border-slate-500"
                    title={sketchUnderlay.visible ? 'إخفاء خلفية السكتش' : 'إظهار خلفية السكتش'}
                  >
                    {sketchUnderlay.visible ? (
                      <EyeOff className="h-3.5 w-3.5 text-slate-300" />
                    ) : (
                      <Eye className="h-3.5 w-3.5 text-amber-300" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleClearSketchUnderlay}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/15 px-2 py-1 font-semibold text-rose-200 hover:bg-rose-500/25"
                    title="حذف خلفية السكتش"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {underlayPanelExpanded && (
                <div className="flex flex-col gap-1.5 border-t border-slate-800 pt-1.5">
                  {/* Rotate 90 / Flip / Reset buttons */}
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        updateSketchUnderlay((prev) => ({
                          ...prev,
                          rotationDeg: ((prev.rotationDeg - 90 + 540) % 360) - 180,
                        }))
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-2 py-1 font-semibold"
                      title="تدوير الخلفية 90° يسار"
                    >
                      <RotateCcw className="h-3.5 w-3.5 text-amber-300" />
                      <span>-90°</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateSketchUnderlay((prev) => ({
                          ...prev,
                          rotationDeg: ((prev.rotationDeg + 90 + 540) % 360) - 180,
                        }))
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-2 py-1 font-semibold"
                      title="تدوير الخلفية 90° يمين"
                    >
                      <RotateCw className="h-3.5 w-3.5 text-amber-300" />
                      <span>+90°</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateSketchUnderlay((prev) => ({ ...prev, flipX: !prev.flipX }))
                      }
                      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-semibold ${
                        sketchUnderlay.flipX
                          ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                          : 'border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200'
                      }`}
                      title="قلب أفقي للخلفية"
                    >
                      <FlipHorizontal2 className="h-3.5 w-3.5" />
                      <span>قلب</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateSketchUnderlay((prev) => ({
                          ...prev,
                          x: prev.baseX,
                          y: prev.baseY,
                          w: prev.baseW,
                          h: prev.baseH,
                          scale: 1,
                          rotationDeg: 0,
                          flipX: false,
                        }))
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-2 py-1 text-slate-300"
                      title="إعادة ضبط موقع وحجم وزاوية الخلفية"
                    >
                      <span>إعادة ضبط</span>
                    </button>
                  </div>

                  {/* Fine Angle slider */}
                  <label className="flex items-center justify-between gap-2 text-slate-300">
                    <span className="w-12 shrink-0">الزاوية</span>
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      step={1}
                      value={sketchUnderlay.rotationDeg}
                      onChange={(e) => {
                        const deg = Number(e.target.value);
                        updateSketchUnderlay((prev) => ({ ...prev, rotationDeg: deg }));
                      }}
                      className="flex-1 accent-amber-400"
                    />
                    <span className="font-mono w-10 text-center text-amber-300" dir="ltr">
                      {Math.round(sketchUnderlay.rotationDeg)}°
                    </span>
                  </label>

                  {/* Scale slider + quick -/+ buttons (10% to 600%) */}
                  <div className="flex items-center justify-between gap-1.5 text-slate-300">
                    <span className="w-12 shrink-0">المقياس</span>
                    <button
                      type="button"
                      onClick={() =>
                        updateSketchUnderlay((prev) => {
                          const nextScale = Math.max(0.1, Math.round((prev.scale - 0.1) * 100) / 100);
                          const cx = prev.x + prev.w / 2;
                          const cy = prev.y + prev.h / 2;
                          const nextW = prev.baseW * nextScale;
                          const nextH = prev.baseH * nextScale;
                          return {
                            ...prev,
                            scale: nextScale,
                            w: nextW,
                            h: nextH,
                            x: cx - nextW / 2,
                            y: cy - nextH / 2,
                          };
                        })
                      }
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-slate-700 bg-slate-900 text-slate-200 hover:border-sky-400 font-bold"
                      title="تصغير الصورة"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <input
                      type="range"
                      min={0.1}
                      max={6}
                      step={0.05}
                      value={sketchUnderlay.scale}
                      onChange={(e) => {
                        const nextScale = Number(e.target.value);
                        updateSketchUnderlay((prev) => {
                          const cx = prev.x + prev.w / 2;
                          const cy = prev.y + prev.h / 2;
                          const nextW = prev.baseW * nextScale;
                          const nextH = prev.baseH * nextScale;
                          return {
                            ...prev,
                            scale: nextScale,
                            w: nextW,
                            h: nextH,
                            x: cx - nextW / 2,
                            y: cy - nextH / 2,
                          };
                        });
                      }}
                      className="flex-1 accent-sky-400"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        updateSketchUnderlay((prev) => {
                          const nextScale = Math.min(6, Math.round((prev.scale + 0.1) * 100) / 100);
                          const cx = prev.x + prev.w / 2;
                          const cy = prev.y + prev.h / 2;
                          const nextW = prev.baseW * nextScale;
                          const nextH = prev.baseH * nextScale;
                          return {
                            ...prev,
                            scale: nextScale,
                            w: nextW,
                            h: nextH,
                            x: cx - nextW / 2,
                            y: cy - nextH / 2,
                          };
                        })
                      }
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-slate-700 bg-slate-900 text-slate-200 hover:border-sky-400 font-bold"
                      title="تكبير الصورة"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                    <span className="font-mono w-10 text-center text-sky-300">
                      {Math.round(sketchUnderlay.scale * 100)}%
                    </span>
                  </div>

                  {/* Opacity slider */}
                  <label className="flex items-center justify-between gap-2 text-slate-300">
                    <span className="w-12 shrink-0">الشفافية</span>
                    <input
                      type="range"
                      min={0.05}
                      max={0.95}
                      step={0.05}
                      value={sketchUnderlay.opacity}
                      onChange={(e) => {
                        const nextOpacity = Number(e.target.value);
                        updateSketchUnderlay((prev) => ({ ...prev, opacity: nextOpacity }));
                      }}
                      className="flex-1 accent-emerald-400"
                    />
                    <span className="font-mono w-10 text-center text-emerald-300">
                      {Math.round(sketchUnderlay.opacity * 100)}%
                    </span>
                  </label>

                  {moveUnderlayMode && (
                    <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[10px] text-amber-200 text-center font-semibold">
                      اسحب وسط الصورة للتحريك • الزوايا للتكبير والتصغير • الدائرة العليا للتدوير
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Floating Contextual Toolbars: Tape Measure Mode + Selected Measurement */}
          {(activeTool === 'measure' || selectedMeasurement) && (
            <div className="pointer-events-none absolute top-2.5 inset-x-2.5 z-20 flex flex-col items-center gap-2">
              {activeTool === 'measure' && (
                <div className="pointer-events-auto flex max-w-full flex-col items-center gap-1.5 rounded-2xl border border-sky-400/55 bg-[#0f1626]/95 px-3 py-2 shadow-xl backdrop-blur-md">
                  {/* Row 1: Readout & Clear/Exit */}
                  <div className="flex max-w-full flex-wrap items-center justify-center gap-1.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-sky-200 whitespace-nowrap">
                      <Ruler className="h-4 w-4 text-sky-400 shrink-0" />
                      {activeMeasureStats && activeMeasureStats.dist >= 0.005 ? (
                        <span className="font-num tabular-nums text-slate-100">
                          <span dir="ltr">{activeMeasureStats.dist.toFixed(2)}</span> م ·{' '}
                          <span className="text-sky-300">{Math.round(activeMeasureStats.dist * 100)} سم</span>
                          {activeMeasureStats.isDiagonal && (
                            <span className="ms-1.5 text-[10.5px] font-semibold text-slate-400" dir="ltr">
                              (ΔX {activeMeasureStats.dx.toFixed(2)} · ΔY {activeMeasureStats.dy.toFixed(2)})
                            </span>
                          )}
                        </span>
                      ) : awaitingSecondMeasurePoint ? (
                        <span className="text-slate-200">اختر النقطة الثانية</span>
                      ) : (
                        <span className="text-slate-300">اسحب أو انقر نقطتين للقياس</span>
                      )}
                    </div>
                    {(activeMeasurement || awaitingSecondMeasurePoint) && (
                      <button
                        type="button"
                        onClick={clearActiveMeasurePreview}
                        className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-xl border border-slate-700 bg-[#0b0f19] px-2.5 text-[11px] font-bold text-slate-300 whitespace-nowrap hover:border-slate-500"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>إلغاء</span>
                      </button>
                    )}
                    {tempMeasureCount > 0 && (
                      <button
                        type="button"
                        onClick={handleClearTempMeasurements}
                        className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-2.5 text-[11px] font-bold text-cyan-200 whitespace-nowrap hover:bg-cyan-500/20"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>مسح المؤقت ({tempMeasureCount})</span>
                      </button>
                    )}
                    {pinnedMeasureCount > 0 && (
                      <button
                        type="button"
                        onClick={handleClearPinnedMeasurements}
                        className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-xl border border-rose-500/35 bg-rose-500/10 px-2.5 text-[11px] font-bold text-rose-200 whitespace-nowrap hover:bg-rose-500/20"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>مسح الكل</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => toggleMeasureTool('select')}
                      className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-xl bg-slate-800 px-2.5 text-[11px] font-bold text-slate-100 whitespace-nowrap hover:bg-slate-700"
                    >
                      <X className="h-3.5 w-3.5" />
                      <span>إنهاء</span>
                    </button>
                  </div>

                  {/* Row 2: OSNAP & Ortho Lock Controls */}
                  <div className="flex max-w-full items-center gap-1 overflow-x-auto no-scrollbar border-t border-slate-800/80 pt-1.5">
                    {(
                      [
                        { key: 'endpoint', label: 'زاوية', icon: Square, activeCls: 'border-emerald-400/70 bg-emerald-500/20 text-emerald-100' },
                        { key: 'midpoint', label: 'منتصف', icon: Triangle, activeCls: 'border-cyan-400/70 bg-cyan-500/20 text-cyan-100' },
                        { key: 'edge', label: 'وجه/محور', icon: Crosshair, activeCls: 'border-sky-400/70 bg-sky-500/20 text-sky-100' },
                        { key: 'opening', label: 'فتحات', icon: DoorOpen, activeCls: 'border-violet-400/70 bg-violet-500/20 text-violet-100' },
                        { key: 'ortho', label: 'تعامد 90°', icon: MoveHorizontal, activeCls: 'border-amber-400/80 bg-amber-500/25 text-amber-100' },
                      ] as Array<{
                        key: keyof MeasureOsnapSettings;
                        label: string;
                        icon: React.ComponentType<{ className?: string }>;
                        activeCls: string;
                      }>
                    ).map((item) => {
                      const Icon = item.icon;
                      const active = osnap[item.key];
                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => setOsnap((prev) => ({ ...prev, [item.key]: !prev[item.key] }))}
                          aria-pressed={active}
                          className={`inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg border px-2 text-[11px] font-bold whitespace-nowrap transition-colors ${
                            active
                              ? item.activeCls
                              : 'border-slate-800 bg-[#0b0f19] text-slate-500 hover:text-slate-300'
                          }`}
                        >
                          <Icon className="h-3 w-3 shrink-0" />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {selectedMeasurement && (
                <div className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-1.5 rounded-2xl border border-amber-400/50 bg-[#0f1626]/95 px-3 py-1.5 shadow-xl backdrop-blur-md">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-100 font-num tabular-nums whitespace-nowrap">
                    <span dir="ltr">
                      {(
                        selectedMeasurementGeom?.valueM ??
                        Math.hypot(
                          selectedMeasurement.x2 - selectedMeasurement.x1,
                          selectedMeasurement.y2 - selectedMeasurement.y1
                        )
                      ).toFixed(2)}
                    </span>
                    <span>م</span>
                    <span className="text-slate-500">·</span>
                    <span className="text-sky-300">
                      {Math.round(
                        (selectedMeasurementGeom?.valueM ??
                          Math.hypot(
                            selectedMeasurement.x2 - selectedMeasurement.x1,
                            selectedMeasurement.y2 - selectedMeasurement.y1
                          )) * 100
                      )}{' '}
                      سم
                    </span>
                    <span className="text-slate-500">·</span>
                    <span
                      className={`text-[11px] font-semibold ${
                        selectedMeasurement.pinned === false ? 'text-cyan-300' : 'text-amber-300'
                      }`}
                    >
                      {selectedMeasurement.pinned === false ? 'مؤقت' : 'مثبّت'}
                    </span>
                  </div>

                  {/* Mode switcher: aligned | horizontal | vertical */}
                  <div className="flex items-center rounded-xl border border-slate-800 bg-[#0b0f19] p-0.5">
                    {(
                      [
                        { id: 'aligned', label: 'مائل' },
                        { id: 'horizontal', label: 'أفقي' },
                        { id: 'vertical', label: 'عمودي' },
                      ] as Array<{ id: MeasurementMode; label: string }>
                    ).map((m) => {
                      const curMode: MeasurementMode =
                        selectedMeasurement.mode === 'horizontal' || selectedMeasurement.mode === 'vertical'
                          ? selectedMeasurement.mode
                          : 'aligned';
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => handleSetMeasurementMode(selectedMeasurement.id, m.id)}
                          className={`min-h-[30px] rounded-lg px-2 text-[11px] font-bold whitespace-nowrap transition-colors ${
                            curMode === m.id ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {m.label}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => handleTogglePinMeasurement(selectedMeasurement.id)}
                    className={`inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-xl border px-2.5 text-[11px] font-bold whitespace-nowrap ${
                      selectedMeasurement.pinned === false
                        ? 'border-amber-400/55 bg-amber-500/20 text-amber-100 hover:bg-amber-500/30'
                        : 'border-slate-700 bg-slate-800/80 text-slate-200 hover:bg-slate-700'
                    }`}
                  >
                    {selectedMeasurement.pinned === false ? (
                      <>
                        <Pin className="h-3.5 w-3.5" />
                        <span>تثبيت</span>
                      </>
                    ) : (
                      <>
                        <PinOff className="h-3.5 w-3.5" />
                        <span>إلغاء التثبيت</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDeleteMeasurement(selectedMeasurement.id)}
                    className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-xl border border-rose-500/40 bg-rose-500/15 px-2.5 text-[11px] font-bold text-rose-200 whitespace-nowrap hover:bg-rose-500/25"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>حذف</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelection(null)}
                    aria-label="إغلاق شريط القياس"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Floating Toast with instant Undo */}
          {toastBanner && (
            <div className="pointer-events-none absolute bottom-3 inset-x-14 z-30 flex justify-center">
              <div className="pointer-events-auto flex max-w-full items-center gap-2 rounded-xl border border-emerald-500/45 bg-[#0f1626]/95 px-3 py-2 text-xs font-semibold text-slate-100 shadow-2xl backdrop-blur-md">
                <span className="truncate">{toastBanner.message}</span>
                {toastBanner.canUndo && historyMeta.canUndo && (
                  <button
                    type="button"
                    onClick={handleUndo}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-500"
                  >
                    <Undo2 className="h-3 w-3" />
                    <span>تراجع</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={dismissToast}
                  aria-label="إغلاق الإشعار"
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 hover:text-slate-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* AutoCAD-style Live Zoom & Coordinate HUD Badge */}
          <div className="pointer-events-none absolute bottom-3 start-3 z-10 hidden sm:flex items-center gap-2 rounded-xl border border-slate-800/90 bg-[#0f1626]/85 px-2.5 py-1.5 text-[11px] font-num tabular-nums text-slate-300 backdrop-blur-md">
            <span ref={zoomHudRef} className="font-bold text-emerald-300">100%</span>
            <span className="h-3 w-px bg-slate-700" aria-hidden="true" />
            <span ref={coordHudRef} dir="ltr" className="text-slate-300 min-w-[116px] text-center">
              X — · Y —
            </span>
          </div>

          {/* Compact Zoom & Fit Buttons */}
          <div className="absolute bottom-3 end-3 z-10 flex flex-col gap-1.5">
            <button
              type="button"
              onClick={() => handleZoomStep(1.22)}
              aria-label="تكبير"
              title="تكبير (+)"
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-700/90 bg-[#0f1626]/90 text-slate-200 shadow-lg backdrop-blur-md hover:border-emerald-400"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => handleZoomStep(0.82)}
              aria-label="تصغير"
              title="تصغير (-)"
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-700/90 bg-[#0f1626]/90 text-slate-200 shadow-lg backdrop-blur-md hover:border-emerald-400"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleFit}
              aria-label="احتواء الكل"
              title="احتواء الكل (F)"
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-700/90 bg-[#0f1626]/90 text-slate-200 shadow-lg backdrop-blur-md hover:border-emerald-400"
            >
              <Maximize2 className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Mobile Bottom Sheet Room Drawer */}
        {drawerOpen && (
          <div className="lg:hidden absolute inset-0 z-30 flex flex-col justify-end bg-black/50 backdrop-blur-[2px]">
            <button
              type="button"
              aria-label="إغلاق قائمة الغرف"
              onClick={() => setDrawerOpen(false)}
              className="flex-1 w-full cursor-default"
            />
            <div className="flex max-h-[68%] min-h-[260px] flex-col overflow-hidden rounded-t-3xl border-t border-slate-700 bg-[#0f1626] shadow-2xl">
              <div className="flex justify-center pt-2 pb-1 shrink-0">
                <span className="h-1.5 w-10 rounded-full bg-slate-700" />
              </div>
              <div className="flex-1 min-h-0">{renderRoomDrawerBody()}</div>
            </div>
          </div>
        )}
      </div>

      {/* Docked Organized Bottom Command Sheet for Selected Elements (never covers canvas walls) */}
      {activeTool === 'select' && (() => {
        const totalMultiCount = multiWallKeys.length + multiOpeningIds.length + multiRoomIds.length;
        const isMixedMulti =
          totalMultiCount > 1 && (multiOpeningIds.length > 0 || multiRoomIds.length > 0);
        const isMultiWallOnly =
          multiWallKeys.length > 1 && multiOpeningIds.length === 0 && multiRoomIds.length === 0;
        const showWallPanel = !isMixedMulti && (selectedWall || isMultiWallOnly);
        const wallTarget = selectedWall ?? (isMultiWallOnly ? solved.walls.find((w) => w.segmentKey === multiWallKeys[0]) : undefined);
        if (!isMixedMulti && !selectedRoom && !selectedOpening && !showWallPanel) return null;

        return (
          <div className="max-h-[42vh] overflow-y-auto shrink-0 border-t border-slate-700/90 bg-[#0f1626] px-3 py-2.5 shadow-2xl">
            <div className="mx-auto flex w-full max-w-4xl flex-col gap-2">
              {/* 1. Mixed Multi-Selection Panel (AutoCAD Window / Crossing Selection) */}
              {isMixedMulti && (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold text-slate-100">
                        <span className="inline-flex h-2 w-2 rounded-full bg-sky-400" />
                        <span>
                          محدد:{' '}
                          {[
                            multiWallKeys.length > 0 ? `${multiWallKeys.length} جدار` : null,
                            multiOpeningIds.length > 0 ? `${multiOpeningIds.length} فتحة` : null,
                            multiRoomIds.length > 0 ? `${multiRoomIds.length} غرفة` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </div>
                      <p className="text-[10.5px] text-slate-400">
                        اضغط × على أي عنصر أو انقر عليه في المخطط لإزالة تحديده
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={clearAllSelections}
                      className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-xl border border-slate-600 bg-[#0b0f19] px-3 text-[11px] font-bold text-slate-200 hover:border-rose-400/70 hover:text-rose-200 whitespace-nowrap"
                    >
                      <X className="h-3.5 w-3.5" />
                      <span>إزالة التحديد</span>
                    </button>
                  </div>

                  {/* Removable element chips */}
                  <div className="flex max-h-20 flex-wrap gap-1.5 overflow-y-auto">
                    {multiRoomIds.map((rid) => {
                      const rm = solved.roomsById.get(rid);
                      if (!rm) return null;
                      return (
                        <span
                          key={`rm:${rid}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/12 px-2 py-1 text-[11px] font-semibold text-emerald-100"
                        >
                          <span className="truncate max-w-[130px]">{rm.catalog.displayName}</span>
                          <button
                            type="button"
                            aria-label={`إزالة تحديد ${rm.catalog.displayName}`}
                            onClick={() => handleRemoveFromSelection('room', rid)}
                            className="rounded p-0.5 text-emerald-300 hover:bg-emerald-500/30 hover:text-white"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      );
                    })}
                    {multiOpeningIds.map((oid) => {
                      const op = solved.openings.find((o) => o.catalog.openingId === oid);
                      if (!op) return null;
                      return (
                        <span
                          key={`op:${oid}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-500/12 px-2 py-1 text-[11px] font-semibold text-cyan-100"
                        >
                          <span className="truncate max-w-[130px]">{op.catalog.label}</span>
                          <button
                            type="button"
                            aria-label={`إزالة تحديد ${op.catalog.label}`}
                            onClick={() => handleRemoveFromSelection('opening', oid)}
                            className="rounded p-0.5 text-cyan-300 hover:bg-cyan-500/30 hover:text-white"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      );
                    })}
                    {multiWallKeys.map((wk) => {
                      const wl = solved.walls.find((w) => w.segmentKey === wk);
                      if (!wl) return null;
                      const wallName = `${wl.isInternalPartition ? 'قاطع' : wl.isShared ? 'مشترك' : 'خارجي'} ${wl.length.toFixed(2)}م`;
                      return (
                        <span
                          key={`wl:${wk}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/12 px-2 py-1 text-[11px] font-semibold font-num text-sky-100"
                        >
                          <span>{wallName}</span>
                          <button
                            type="button"
                            aria-label={`إزالة تحديد ${wallName}`}
                            onClick={() => handleRemoveFromSelection('wall', wk)}
                            className="rounded p-0.5 text-sky-300 hover:bg-sky-500/30 hover:text-white"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      );
                    })}
                  </div>

                  {/* Quick batch controls for walls inside the selection */}
                  {multiWallKeys.length > 0 && (() => {
                    const allNew = activeSelectedWallKeys.every(
                      (k) => solved.walls.find((w) => w.segmentKey === k)?.isNewConstruction === true
                    );
                    const firstWallKey = multiWallKeys[0];
                    return (
                      <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-800/90 pt-2">
                        <div className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-slate-700/90 bg-[#0b0f19] px-2 py-1">
                          <Palette className="h-3.5 w-3.5 text-cyan-300 shrink-0" />
                          {['#22c55e', '#38bdf8', '#f59e0b', '#f43f5e', '#c084fc', '#e2e8f0'].map((hex) => (
                            <button
                              key={hex}
                              type="button"
                              aria-label={`تلوين الجدران المحددة ${hex}`}
                              onClick={() => handleSetSelectedWallsColor(hex)}
                              className="h-5 w-5 rounded-full ring-1 ring-white/25 transition-transform hover:scale-110"
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                          {activeSelectedWallKeys.some((k) => Boolean(layout.wallOverrides[k]?.color)) && (
                            <button
                              type="button"
                              onClick={() => handleSetSelectedWallsColor(undefined)}
                              className="ms-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                            >
                              افتراضي
                            </button>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={handleToggleSelectedWallsNewConstruction}
                          className={`inline-flex min-h-[34px] items-center gap-1 rounded-xl border px-2.5 text-[11px] font-bold whitespace-nowrap ${
                            allNew
                              ? 'border-green-400 bg-green-600/30 text-green-100'
                              : 'border-slate-700 bg-[#0b0f19] text-green-300 hover:border-green-400/70'
                          }`}
                        >
                          <Hammer className="h-3.5 w-3.5" />
                          <span>{allNew ? 'أعمال بناء ✓' : 'أعمال بناء'}</span>
                        </button>
                        <div className="inline-flex items-center gap-1">
                          {[10, 15, 20].map((cm) => (
                            <button
                              key={cm}
                              type="button"
                              onClick={() => applyWallOverride(firstWallKey, { thicknessCm: cm })}
                              className="min-h-[34px] rounded-xl border border-slate-700 bg-[#0b0f19] px-2.5 text-[11px] font-bold font-num text-slate-200 hover:border-emerald-400 whitespace-nowrap"
                            >
                              {cm} سم
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={handleBatchDeleteSelectedWalls}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-rose-500/45 bg-rose-500/15 px-3 text-[11px] font-bold text-rose-200 hover:bg-rose-500/25 whitespace-nowrap"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>حذف الجدران ({multiWallKeys.length})</span>
                        </button>
                      </div>
                    );
                  })()}
                </>
              )}

              {/* 2. Single Room Panel */}
              {!isMixedMulti && selectedRoom && (
                <>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-sm font-bold text-slate-100">
                        <span className="truncate">{selectedRoom.catalog.displayName}</span>
                        {selectedRoom.locked && <Lock className="h-3.5 w-3.5 shrink-0 text-amber-400" />}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-400 font-num tabular-nums">
                        {selectedRoom.catalog.isAreaPerimeter ? (
                          <>
                            <span className="text-emerald-300 font-semibold">
                              {selectedRoom.netArea.toFixed(2)} م²
                            </span>
                            <span>
                              · رئيسي {(selectedRoom.catalog.mainPerimeterM ?? 0).toFixed(2)} م.ط
                              {(selectedRoom.catalog.subPerimeterM ?? 0) > 0
                                ? ` · فرعي ${selectedRoom.catalog.subPerimeterM!.toFixed(2)} م.ط`
                                : ''}{' '}
                              · ع {selectedRoom.height.toFixed(2)}
                            </span>
                          </>
                        ) : (
                          <>
                            <span dir="ltr" className="text-slate-200">
                              {selectedRoom.w.toFixed(2)} × {selectedRoom.h.toFixed(2)}
                            </span>
                            <span>
                              م · {selectedRoom.netArea.toFixed(2)} م² · ع {selectedRoom.height.toFixed(2)}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={clearAllSelections}
                      className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-xl border border-slate-700 bg-[#0b0f19] px-2.5 text-[11px] font-bold text-slate-300 hover:border-slate-500 hover:text-white whitespace-nowrap"
                    >
                      <X className="h-3.5 w-3.5" />
                      <span>إزالة التحديد</span>
                    </button>
                  </div>

                  {/* Organized wrapped action grid */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {selectedRoom.catalog.isAreaPerimeter ? (
                      <button
                        type="button"
                        disabled
                        title="الأبعاد مقفلة في نمط المساحة والمحيط — عدّلها من بطاقة المسح الميداني"
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 text-xs font-semibold text-amber-200 whitespace-nowrap cursor-not-allowed"
                      >
                        <Lock className="h-3.5 w-3.5 text-amber-400" />
                        <span>مقفلة (مساحة ومحيط)</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={selectedRoom.locked}
                        onClick={() => (editingDims ? setEditingDims(false) : openRoomDimsEditor('w'))}
                        className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold whitespace-nowrap disabled:opacity-35 ${
                          editingDims
                            ? 'border-emerald-400 bg-emerald-600 text-white'
                            : 'border-emerald-500/55 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                        }`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span>تعديل الأبعاد</span>
                      </button>
                    )}

                    {(() => {
                      const selSpace = floor.spaces.find((s) => s.id === selectedRoom.catalog.sourceSpaceId);
                      if (!selSpace) return null;
                      if (!selSpace.preEditSnapshot) {
                        return (
                          <button
                            type="button"
                            onClick={() => handleCaptureSpaceSnapshot(selSpace.id)}
                            title="حفظ الأبعاد الحالية كمرجع قبل التعديل"
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-slate-700 bg-[#0b0f19] px-2.5 text-xs font-semibold text-slate-300 whitespace-nowrap hover:border-amber-400/60 hover:text-amber-200"
                          >
                            <History className="h-3.5 w-3.5" />
                            <span>مرجع قبل</span>
                          </button>
                        );
                      }
                      const isBefore = selSpace.approvedVersion === 'before';
                      const hasDiff = hasSpaceDimensionDiff(selSpace);
                      const curCalc = calculateSpaceCurrent(selSpace);
                      const befCalc = calculateSpaceBefore(selSpace);
                      const areaDiff = befCalc ? round2(curCalc.singleFloorArea - befCalc.singleFloorArea) : 0;
                      return (
                        <div className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-[#0b0f19] p-0.5 text-[11px] font-bold">
                          <button
                            type="button"
                            onClick={() => handleSetSpaceApprovedVersion(selSpace.id, 'before')}
                            className={`min-h-[30px] rounded-lg px-2 whitespace-nowrap transition-colors ${
                              isBefore ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-amber-200'
                            }`}
                          >
                            قبل
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSetSpaceApprovedVersion(selSpace.id, 'after')}
                            className={`min-h-[30px] rounded-lg px-2 whitespace-nowrap transition-colors ${
                              !isBefore ? 'bg-emerald-500 text-slate-950' : 'text-slate-300 hover:text-emerald-200'
                            }`}
                          >
                            بعد
                          </button>
                          {hasDiff && (
                            <span
                              dir="ltr"
                              className={`px-1.5 font-num text-[10.5px] ${
                                areaDiff > 0 ? 'text-emerald-300' : areaDiff < 0 ? 'text-rose-300' : 'text-slate-400'
                              }`}
                            >
                              {areaDiff > 0 ? '+' : ''}
                              {areaDiff.toFixed(2)}m²
                            </span>
                          )}
                        </div>
                      );
                    })()}

                    <button
                      type="button"
                      onClick={handleToggleLockSelectedRoom}
                      className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border px-2.5 text-xs font-bold whitespace-nowrap ${
                        selectedRoom.locked
                          ? 'border-amber-400/60 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                          : 'border-slate-700 bg-[#0b0f19] text-slate-200 hover:border-slate-500'
                      }`}
                    >
                      {selectedRoom.locked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                      <span>{selectedRoom.locked ? 'فك القفل' : 'قفل'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleRotateSelectedRoom}
                      disabled={selectedRoom.locked}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/15 px-2.5 text-xs font-bold text-cyan-200 whitespace-nowrap hover:bg-cyan-500/25 disabled:opacity-35"
                    >
                      <RotateCw className="h-3.5 w-3.5" />
                      <span>تدوير</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => openBulkWallModal('room', selectedRoom.catalog.roomId)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-slate-700 bg-[#0b0f19] px-2.5 text-xs font-bold text-slate-200 whitespace-nowrap hover:border-emerald-400"
                    >
                      <Layers className="h-3.5 w-3.5 text-emerald-400" />
                      <span>السماكة</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleRemoveSelectedRoom}
                      title="يعيد الغرفة لقائمة الغرف دون حذفها من المسح الميداني"
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/10 px-2.5 text-xs font-bold text-rose-200 whitespace-nowrap hover:bg-rose-500/20"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      <span>إزالة</span>
                    </button>
                  </div>

                  {selectedRoom.catalog.isAreaPerimeter && selectedRoom.catalog.areaPerimeterBadge && (
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-t border-slate-800/80 pt-1 text-[10.5px] text-cyan-300/95">
                      <span>{selectedRoom.catalog.areaPerimeterBadge}</span>
                      <span className="text-slate-500">· التعديل من بطاقة المسح الميداني</span>
                    </div>
                  )}

                  {editingDims && !selectedRoom.locked && !selectedRoom.catalog.isAreaPerimeter && (
                    <form
                      noValidate
                      onSubmit={handleSubmitRoomDims}
                      className="flex flex-wrap items-center gap-2 border-t border-slate-800/90 pt-2 text-xs"
                    >
                      <DecimalStepperField
                        label="أفقي"
                        value={dimWDraft}
                        onChange={setDimWDraft}
                        onStep={(d) => handleStepRoomDim('w', d)}
                        step={0.1}
                        ariaLabel="البعد الأفقي بالمتر"
                        inputRef={dimWInputRef}
                      />
                      <DecimalStepperField
                        label="عمودي"
                        value={dimHDraft}
                        onChange={setDimHDraft}
                        onStep={(d) => handleStepRoomDim('h', d)}
                        step={0.1}
                        ariaLabel="البعد العمودي بالمتر"
                        inputRef={dimHInputRef}
                      />
                      <DecimalStepperField
                        label="الارتفاع"
                        value={dimHeightDraft}
                        onChange={setDimHeightDraft}
                        onStep={(d) => handleStepRoomDim('height', d)}
                        step={0.1}
                        ariaLabel="ارتفاع الغرفة بالمتر"
                        widthClass="w-12"
                      />
                      <span className="text-[11px] text-slate-500">م</span>
                      <button
                        type="submit"
                        className="h-9 rounded-lg bg-emerald-600 px-3.5 text-xs font-bold text-white hover:bg-emerald-500 whitespace-nowrap"
                      >
                        حفظ
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingDims(false)}
                        className="h-9 rounded-lg border border-slate-700 px-2.5 text-[11px] font-semibold text-slate-300 hover:border-slate-500 whitespace-nowrap"
                      >
                        إغلاق
                      </button>
                    </form>
                  )}

                  {(selectedRoom.catalog.isBathroom ||
                    selectedRoom.isSubSpace ||
                    selectedRoom.catalog.subRooms.length > 0) && (
                    <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-800/90 pt-1.5">
                      <span className="inline-flex items-center gap-1 pe-0.5 text-[11px] font-bold text-cyan-300 whitespace-nowrap">
                        <Bath className="h-3.5 w-3.5" />
                        <span>الخلاءات:</span>
                      </span>
                      <div className="inline-flex h-[34px] items-center overflow-hidden rounded-lg border border-cyan-500/45 bg-[#0b0f19]">
                        <button
                          type="button"
                          disabled={selectedRoom.locked || selectedRoom.catalog.subRooms.length <= 0}
                          aria-label="إنقاص عدد الخلاءات"
                          onClick={() => handleSetSubRoomsCount(selectedRoom.catalog.subRooms.length - 1)}
                          className="flex h-full w-8 items-center justify-center text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-30"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="min-w-[26px] text-center font-num text-xs font-bold tabular-nums text-cyan-100">
                          {selectedRoom.catalog.subRooms.length}
                        </span>
                        <button
                          type="button"
                          disabled={selectedRoom.locked || selectedRoom.catalog.subRooms.length >= 12}
                          aria-label="زيادة عدد الخلاءات"
                          onClick={() => handleSetSubRoomsCount(selectedRoom.catalog.subRooms.length + 1)}
                          className="flex h-full w-8 items-center justify-center text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-30"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {selectedRoom.catalog.subRooms.length === 0 ? (
                        <>
                          {selectedRoom.catalog.aluminumDoorCount > 0 && (
                            <button
                              type="button"
                              disabled={selectedRoom.locked}
                              onClick={() =>
                                handleSetSubRoomsCount(Math.min(12, selectedRoom.catalog.aluminumDoorCount))
                              }
                              className="min-h-[34px] rounded-lg border border-cyan-400 bg-cyan-500/20 px-2.5 text-[11px] font-bold text-cyan-100 whitespace-nowrap hover:bg-cyan-500/30 disabled:opacity-35"
                            >
                              تقسيم إلى {selectedRoom.catalog.aluminumDoorCount} حسب الأبواب
                            </button>
                          )}
                          {[2, 3, 4].map((cnt) => (
                            <button
                              key={cnt}
                              type="button"
                              disabled={selectedRoom.locked}
                              onClick={() => handleSetSubRoomsCount(cnt)}
                              className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-700 bg-[#0b0f19] px-2 text-[11px] font-bold font-num text-slate-200 hover:border-cyan-400 disabled:opacity-35"
                            >
                              {cnt}
                            </button>
                          ))}
                        </>
                      ) : (
                        selectedRoom.resolvedSubSpaceLayout && (
                          <>
                            {ARRANGEMENT_OPTIONS.map((opt) => {
                              const active = selectedRoom.resolvedSubSpaceLayout!.arrangement === opt.value;
                              const disabled =
                                selectedRoom.locked ||
                                (opt.value === 'double_corridor' && selectedRoom.catalog.subRooms.length < 2);
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  disabled={disabled}
                                  onClick={() => {
                                    const next = updateRoomSubSpaceLayout(layout, selectedRoom, {
                                      arrangement: opt.value,
                                    });
                                    commitLayout(next, true);
                                  }}
                                  className={`min-h-[34px] rounded-lg border px-2 text-[11px] font-bold whitespace-nowrap disabled:opacity-35 ${
                                    active
                                      ? 'border-cyan-400 bg-cyan-500/20 text-cyan-100'
                                      : 'border-slate-700 bg-[#0b0f19] text-slate-300 hover:border-slate-500'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                            <button
                              type="button"
                              disabled={selectedRoom.locked}
                              onClick={() => {
                                const nextDir =
                                  selectedRoom.resolvedSubSpaceLayout!.direction === 'horizontal'
                                    ? 'vertical'
                                    : 'horizontal';
                                const next = updateRoomSubSpaceLayout(layout, selectedRoom, {
                                  direction: nextDir,
                                });
                                commitLayout(next, true);
                              }}
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-700 bg-[#0b0f19] px-2 text-[11px] font-bold text-slate-200 whitespace-nowrap hover:border-cyan-400 disabled:opacity-35"
                            >
                              <ArrowLeftRight className="h-3 w-3 text-cyan-400" />
                              <span>
                                {selectedRoom.resolvedSubSpaceLayout.direction === 'horizontal' ? 'أفقي' : 'عمودي'}
                              </span>
                            </button>
                            {selectedRoom.resolvedSubSpaceLayout.arrangement !== 'single_full' && (
                              <form
                                noValidate
                                className="inline-flex items-center gap-1 text-[11px] text-slate-300"
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  handleUpdateCorridorWidth(corridorWidthDraft);
                                }}
                              >
                                <span className="text-slate-400 whitespace-nowrap">الممر</span>
                                <div className="inline-flex h-[34px] items-center overflow-hidden rounded-lg border border-slate-700 bg-[#0b0f19] focus-within:border-cyan-400">
                                  <button
                                    type="button"
                                    disabled={selectedRoom.locked}
                                    aria-label="إنقاص عرض الممر"
                                    onClick={() => handleStepCorridorWidth(-0.1)}
                                    className="flex h-full w-6 items-center justify-center text-slate-300 hover:bg-slate-800 disabled:opacity-35"
                                  >
                                    <Minus className="h-3 w-3" />
                                  </button>
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    dir="ltr"
                                    disabled={selectedRoom.locked}
                                    aria-label="عرض الممر بالمتر"
                                    value={corridorWidthDraft}
                                    onFocus={(e) => e.currentTarget.select()}
                                    onChange={(e) => setCorridorWidthDraft(sanitizeDecimalDraft(e.target.value))}
                                    onBlur={() => handleUpdateCorridorWidth(corridorWidthDraft)}
                                    className="h-full w-12 bg-transparent px-1 text-center font-num text-[11px] font-bold tabular-nums text-slate-100 outline-none disabled:opacity-35"
                                  />
                                  <button
                                    type="button"
                                    disabled={selectedRoom.locked}
                                    aria-label="زيادة عرض الممر"
                                    onClick={() => handleStepCorridorWidth(0.1)}
                                    className="flex h-full w-6 items-center justify-center text-slate-300 hover:bg-slate-800 disabled:opacity-35"
                                  >
                                    <Plus className="h-3 w-3" />
                                  </button>
                                </div>
                              </form>
                            )}
                            {selectedRoom.resolvedSubSpaceLayout.arrangement === 'single_corridor' && (
                              <button
                                type="button"
                                disabled={selectedRoom.locked}
                                onClick={() => {
                                  const curSide = selectedRoom.resolvedSubSpaceLayout!.corridorSide ?? 'end';
                                  const next = updateRoomSubSpaceLayout(layout, selectedRoom, {
                                    corridorSide: curSide === 'end' ? 'start' : 'end',
                                  });
                                  commitLayout(next, true);
                                }}
                                className="min-h-[34px] rounded-lg border border-slate-700 bg-[#0b0f19] px-2 text-[11px] font-bold text-slate-200 whitespace-nowrap hover:border-cyan-400 disabled:opacity-35"
                              >
                                قلب الجهة
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={selectedRoom.locked}
                              onClick={() => setEditingSubRooms((v) => !v)}
                              className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg border px-2 text-[11px] font-bold whitespace-nowrap disabled:opacity-35 ${
                                editingSubRooms
                                  ? 'border-cyan-400 bg-cyan-600 text-white'
                                  : 'border-slate-700 bg-[#0b0f19] text-cyan-200 hover:border-cyan-400'
                              }`}
                            >
                              <SlidersHorizontal className="h-3 w-3" />
                              <span>أبعاد الخلاءات</span>
                            </button>
                            {(() => {
                              const partWall = solved.walls.find(
                                (w) => w.roomAId === selectedRoom.catalog.roomId && w.isInternalPartition
                              );
                              const currentPartCm = partWall
                                ? Math.round(partWall.thicknessCm * 10) / 10
                                : (layout.roomWallRules?.[selectedRoom.catalog.roomId]?.partitionCm ??
                                  layout.floorWallRule?.partitionCm ??
                                  10);
                              return (
                                <div className="inline-flex items-center gap-1 rounded-lg border border-slate-700/90 bg-[#0b0f19] px-1.5 py-0.5 text-[11px]">
                                  <span className="text-slate-400 font-semibold whitespace-nowrap">القواطع:</span>
                                  {[10, 15, 20].map((cm) => (
                                    <button
                                      key={cm}
                                      type="button"
                                      disabled={selectedRoom.locked}
                                      onClick={() => handleApplyRoomPartitionThickness(selectedRoom.catalog.roomId, cm)}
                                      className={`min-h-[26px] min-w-[28px] rounded-md px-1.5 font-num font-bold transition-colors disabled:opacity-35 ${
                                        Math.abs(currentPartCm - cm) < 0.1
                                          ? 'bg-cyan-500 text-slate-950'
                                          : 'text-slate-300 hover:bg-slate-800 hover:text-cyan-200'
                                      }`}
                                    >
                                      {cm}
                                    </button>
                                  ))}
                                  <button
                                    type="button"
                                    disabled={selectedRoom.locked}
                                    onClick={() =>
                                      openBulkWallModal('room', selectedRoom.catalog.roomId, 'partitions_only')
                                    }
                                    className="min-h-[26px] rounded-md px-1.5 text-[10.5px] font-semibold text-cyan-300 hover:bg-slate-800 disabled:opacity-35 whitespace-nowrap"
                                  >
                                    تخصيص
                                  </button>
                                </div>
                              );
                            })()}
                          </>
                        )
                      )}
                    </div>
                  )}

                  {editingSubRooms && !selectedRoom.locked && selectedRoom.catalog.subRooms.length > 0 && (
                    <div className="max-h-36 overflow-y-auto border-t border-slate-800/90 pt-1.5 space-y-1.5">
                      {selectedRoom.catalog.subRooms.length > 1 && (
                        <p className="px-1 text-[10px] text-slate-400">
                          الحقول الفارغة ترث من الأول وتُوزَّع تلقائياً
                        </p>
                      )}
                      {selectedRoom.catalog.subRooms.map((sr) => {
                        const d = subRoomDrafts[sr.id] ?? {
                          width: sr.widthSource === 'entered' ? sr.width.toFixed(2) : '',
                          length: sr.lengthSource === 'entered' ? sr.length.toFixed(2) : '',
                          height: sr.height.toFixed(2),
                        };
                        const solvedStall = selectedRoom.subRooms.find((s) => s.id === sr.id);
                        const isHorizRow = selectedRoom.resolvedSubSpaceLayout?.direction !== 'vertical';
                        const solvedSpan = solvedStall ? (isHorizRow ? solvedStall.w : solvedStall.h) : undefined;
                        const solvedDepth = solvedStall ? (isHorizRow ? solvedStall.h : solvedStall.w) : undefined;
                        const patchDraft = (key: 'width' | 'length' | 'height', val: string) => {
                          setSubRoomDrafts((prev) => ({
                            ...prev,
                            [sr.id]: { ...d, [key]: sanitizeDecimalDraft(val) },
                          }));
                        };
                        return (
                          <div
                            key={sr.id}
                            className="flex flex-wrap items-center gap-1.5 rounded-lg bg-[#0b0f19]/80 px-2 py-1 text-[11px]"
                          >
                            <span className="min-w-[68px] truncate font-bold text-cyan-200">{sr.label}</span>
                            <label className="inline-flex items-center gap-1 text-slate-400">
                              <span>عرض</span>
                              <input
                                type="text"
                                inputMode="decimal"
                                dir="ltr"
                                placeholder={solvedSpan !== undefined ? solvedSpan.toFixed(2) : 'تلقائي'}
                                aria-label={`عرض ${sr.label}`}
                                value={d.width}
                                onChange={(e) => patchDraft('width', e.target.value)}
                                onBlur={() => handleSaveSubRoomDims(sr.id)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleSaveSubRoomDims(sr.id);
                                  }
                                }}
                                className="h-7 w-12 rounded-md border border-slate-700 bg-[#0f1626] px-1 text-center font-num font-bold tabular-nums text-slate-100 outline-none focus:border-cyan-400"
                              />
                            </label>
                            <label className="inline-flex items-center gap-1 text-slate-400">
                              <span>عمق</span>
                              <input
                                type="text"
                                inputMode="decimal"
                                dir="ltr"
                                placeholder={solvedDepth !== undefined ? solvedDepth.toFixed(2) : 'تلقائي'}
                                aria-label={`عمق ${sr.label}`}
                                value={d.length}
                                onChange={(e) => patchDraft('length', e.target.value)}
                                onBlur={() => handleSaveSubRoomDims(sr.id)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleSaveSubRoomDims(sr.id);
                                  }
                                }}
                                className="h-7 w-12 rounded-md border border-slate-700 bg-[#0f1626] px-1 text-center font-num font-bold tabular-nums text-slate-100 outline-none focus:border-cyan-400"
                              />
                            </label>
                            <label className="inline-flex items-center gap-1 text-slate-400">
                              <span>ع</span>
                              <input
                                type="text"
                                inputMode="decimal"
                                dir="ltr"
                                aria-label={`ارتفاع ${sr.label}`}
                                value={d.height}
                                onChange={(e) => patchDraft('height', e.target.value)}
                                onBlur={() => handleSaveSubRoomDims(sr.id)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleSaveSubRoomDims(sr.id);
                                  }
                                }}
                                className="h-7 w-11 rounded-md border border-slate-700 bg-[#0f1626] px-1 text-center font-num font-bold tabular-nums text-slate-100 outline-none focus:border-cyan-400"
                              />
                            </label>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {selectedRoomStallWarning && (
                    <div className="flex items-center gap-1.5 rounded-lg bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-200">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                      <span>{selectedRoomStallWarning}</span>
                    </div>
                  )}
                </>
              )}

              {/* 3. Single Opening Panel */}
              {!isMixedMulti && selectedOpening && (
                <>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-bold text-slate-100">
                        {selectedOpening.catalog.label}
                      </div>
                      <div className="text-[11px] text-slate-400 font-num tabular-nums">
                        <span dir="ltr">
                          {selectedOpening.catalog.width.toFixed(2)} × {selectedOpening.catalog.height.toFixed(2)}
                        </span>{' '}
                        م ·{' '}
                        {selectedOpening.isStallDoor
                          ? 'قاطع خلاء'
                          : selectedOpening.isOnSharedWall
                            ? 'جدار مشترك'
                            : 'جدار خارجي'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={clearAllSelections}
                      className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-xl border border-slate-700 bg-[#0b0f19] px-2.5 text-[11px] font-bold text-slate-300 hover:border-slate-500 hover:text-white whitespace-nowrap"
                    >
                      <X className="h-3.5 w-3.5" />
                      <span>إزالة التحديد</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setOpWDraft(selectedOpening.catalog.width.toFixed(2));
                        setOpHDraft(selectedOpening.catalog.height.toFixed(2));
                        setEditingOpeningDims((v) => !v);
                      }}
                      className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold whitespace-nowrap ${
                        editingOpeningDims
                          ? 'border-cyan-400 bg-cyan-600 text-white'
                          : 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
                      }`}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      <span>تعديل الأبعاد</span>
                    </button>
                    {selectedOpening.catalog.kind === 'door' && (
                      <button
                        type="button"
                        onClick={handleFlipSelectedDoor}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-emerald-500/45 bg-emerald-500/15 px-3 text-xs font-bold text-emerald-200 whitespace-nowrap hover:bg-emerald-500/25"
                      >
                        <FlipHorizontal2 className="h-3.5 w-3.5" />
                        <span>عكس الفتحة</span>
                        <span className="text-[10px] text-emerald-300/85">
                          ({SWING_LABELS[selectedOpening.placement.swingState]})
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteOpening(selectedOpening)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-rose-500/45 bg-rose-500/15 px-3 text-xs font-bold text-rose-200 whitespace-nowrap hover:bg-rose-500/25"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>حذف</span>
                    </button>
                  </div>

                  {editingOpeningDims && (
                    <form
                      noValidate
                      onSubmit={handleSubmitOpeningDims}
                      className="flex flex-wrap items-center gap-2 border-t border-slate-800/90 pt-2 text-xs"
                    >
                      <DecimalStepperField
                        label="العرض"
                        value={opWDraft}
                        onChange={setOpWDraft}
                        onStep={(d) => handleStepOpeningDim('w', d)}
                        step={0.05}
                        accent="cyan"
                        ariaLabel="عرض الفتحة بالمتر"
                      />
                      <DecimalStepperField
                        label="الارتفاع"
                        value={opHDraft}
                        onChange={setOpHDraft}
                        onStep={(d) => handleStepOpeningDim('h', d)}
                        step={0.05}
                        accent="cyan"
                        ariaLabel="ارتفاع الفتحة بالمتر"
                      />
                      <span className="text-[11px] text-slate-500">م</span>
                      <button
                        type="submit"
                        className="h-9 rounded-lg bg-cyan-600 px-3.5 text-xs font-bold text-white hover:bg-cyan-500 whitespace-nowrap"
                      >
                        حفظ
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingOpeningDims(false)}
                        className="h-9 rounded-lg border border-slate-700 px-2.5 text-[11px] font-semibold text-slate-300 hover:border-slate-500 whitespace-nowrap"
                      >
                        إغلاق
                      </button>
                    </form>
                  )}

                  {selectedOpening.catalog.kind === 'window' && selectedOpening.isOverlappingDoor && (
                    <div className="flex items-center gap-1.5 rounded-lg border border-sky-500/35 bg-sky-500/12 px-2.5 py-1.5 text-[11px] font-semibold text-sky-200">
                      <Square className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                      <span>نافذة عالية فوق باب — تُعرض منقطة بدون خطأ هندسي</span>
                    </div>
                  )}

                  {selectedOpening.hasWarning && selectedOpening.warningReason && (
                    <div className="flex items-center gap-1.5 rounded-lg bg-amber-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-amber-200">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                      <span>{selectedOpening.warningReason}</span>
                    </div>
                  )}
                </>
              )}

              {/* 4. Wall Panel (Single or Multiple Walls) */}
              {showWallPanel && wallTarget && (
                wallTarget.isDeleted && activeSelectedWallKeys.length <= 1 ? (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 leading-tight">
                      <div className="text-sm font-bold text-amber-200">
                        جدار محذوف{' '}
                        <span className="font-num tabular-nums text-slate-300">
                          {wallTarget.length.toFixed(2)} م
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-400">
                        مفتوح في الرسم بدون فراغ — بيانات المسح محفوظة
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleToggleDeleteWall(wallTarget)}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-emerald-600 px-3 text-xs font-bold text-white whitespace-nowrap hover:bg-emerald-500"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>استعادة الجدار</span>
                      </button>
                      <button
                        type="button"
                        onClick={clearAllSelections}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-slate-700 bg-[#0b0f19] px-2.5 text-[11px] font-bold text-slate-300 hover:text-white whitespace-nowrap"
                      >
                        <X className="h-3.5 w-3.5" />
                        <span>إزالة التحديد</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 leading-tight">
                        <div className="text-sm font-bold text-slate-100">
                          {activeSelectedWallKeys.length > 1 ? (
                            <>
                              <span className="text-sky-300">
                                محدد: {activeSelectedWallKeys.length} جدران
                              </span>{' '}
                              <span className="font-num tabular-nums text-emerald-300">
                                (
                                {round2(
                                  solved.walls
                                    .filter((w) => activeSelectedWallKeys.includes(w.segmentKey))
                                    .reduce((acc, w) => acc + w.length, 0)
                                ).toFixed(2)}{' '}
                                م)
                              </span>
                            </>
                          ) : (
                            <>
                              {wallTarget.isInternalPartition
                                ? 'قاطع داخلي'
                                : wallTarget.isShared
                                  ? 'جدار مشترك'
                                  : 'جدار خارجي'}{' '}
                              <span className="font-num tabular-nums text-emerald-300">
                                {wallTarget.length.toFixed(2)} م
                              </span>
                            </>
                          )}
                        </div>
                        <span className="text-[11px] text-slate-400">
                          {multiSelectWallsMode
                            ? 'انقر جدراناً إضافية لإضافتها أو إزالتها'
                            : wallTarget.isNewConstruction
                              ? wallTarget.isAutoNewMasonry
                                ? 'أعمال بناء (تلقائي من الكميات)'
                                : 'أعمال بناء (مخصّص)'
                              : THICKNESS_SOURCE_LABELS[wallTarget.thicknessSource]}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={clearAllSelections}
                        className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-xl border border-slate-700 bg-[#0b0f19] px-2.5 text-[11px] font-bold text-slate-300 hover:border-slate-500 hover:text-white whitespace-nowrap"
                      >
                        <X className="h-3.5 w-3.5" />
                        <span>إزالة التحديد</span>
                      </button>
                    </div>

                    {/* Row 1: Thickness & custom input */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[10, 15, 20].map((cm) => {
                        const active = Math.abs(wallTarget.thicknessCm - cm) < 0.15;
                        return (
                          <button
                            key={cm}
                            type="button"
                            onClick={() => applyWallOverride(wallTarget.segmentKey, { thicknessCm: cm })}
                            className={`min-h-[34px] rounded-xl border px-3 text-xs font-bold font-num whitespace-nowrap ${
                              active
                                ? cm === 10
                                  ? 'border-cyan-400 bg-cyan-500/25 text-cyan-100'
                                  : cm === 20
                                    ? 'border-amber-400 bg-amber-500/25 text-amber-100'
                                    : 'border-emerald-400 bg-emerald-500/25 text-emerald-100'
                                : 'border-slate-700 bg-[#0b0f19] text-slate-300 hover:border-slate-500'
                            }`}
                          >
                            {cm} سم
                          </button>
                        );
                      })}
                      <form
                        noValidate
                        className="inline-flex items-center gap-1"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const parsed = parseDecimalInput(customCmDraft);
                          if (Number.isFinite(parsed) && parsed >= 4 && parsed <= 80) {
                            applyWallOverride(wallTarget.segmentKey, { thicknessCm: parsed });
                          } else {
                            showToast('أدخل سماكة بين 4 و 80 سم', false);
                          }
                        }}
                      >
                        <input
                          type="text"
                          inputMode="decimal"
                          dir="ltr"
                          aria-label="سماكة مخصصة بالسنتيمتر"
                          value={customCmDraft}
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) => setCustomCmDraft(sanitizeDecimalDraft(e.target.value))}
                          className="h-[34px] w-14 rounded-xl border border-slate-700 bg-[#0b0f19] px-1.5 text-center text-xs font-bold font-num tabular-nums text-slate-100 outline-none focus:border-emerald-400"
                        />
                        <button
                          type="submit"
                          className="h-[34px] rounded-xl border border-slate-700 bg-slate-800 px-2.5 text-[11px] font-bold text-slate-200 hover:border-emerald-400 whitespace-nowrap"
                        >
                          مخصص
                        </button>
                      </form>

                      {activeSelectedWallKeys.length === 1 && !wallTarget.isInternalPartition && (
                        <>
                          <button
                            type="button"
                            onClick={() => openAddOpeningModal(wallTarget, 'door')}
                            title="إضافة باب على هذا الجدار ومزامنته مع المسح"
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-amber-400/50 bg-amber-500/15 px-2.5 text-[11px] font-bold text-amber-100 whitespace-nowrap hover:bg-amber-500/25"
                          >
                            <DoorOpen className="h-3.5 w-3.5" />
                            <span>+ باب</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openAddOpeningModal(wallTarget, 'window')}
                            title="إضافة شباك على هذا الجدار ومزامنته مع المسح"
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-sky-400/50 bg-sky-500/15 px-2.5 text-[11px] font-bold text-sky-100 whitespace-nowrap hover:bg-sky-500/25"
                          >
                            <Square className="h-3 w-3" />
                            <span>+ شباك</span>
                          </button>
                        </>
                      )}
                    </div>

                    {/* Row 2: Actions, color picker & multi-select */}
                    <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-800/90 pt-2">
                      <button
                        type="button"
                        onClick={() => setMultiSelectWallsMode((v) => !v)}
                        title="فعّل هذا الوضع للنقر على أكثر من جدار وتلوينها أو تعديلها معاً"
                        className={`inline-flex min-h-[34px] items-center gap-1 rounded-xl border px-2.5 text-[11px] font-bold whitespace-nowrap transition-colors ${
                          multiSelectWallsMode || activeSelectedWallKeys.length > 1
                            ? 'border-sky-400 bg-sky-500/20 text-sky-100'
                            : 'border-slate-700 bg-[#0b0f19] text-slate-300 hover:border-sky-400/60'
                        }`}
                      >
                        <Layers className="h-3.5 w-3.5" />
                        <span>{multiSelectWallsMode ? 'تحديد متعدد ✓' : 'تحديد متعدد'}</span>
                      </button>
                      {multiSelectWallsMode && (
                        <button
                          type="button"
                          onClick={handleSelectAllVisibleWalls}
                          className="min-h-[34px] rounded-xl border border-slate-700 bg-[#0b0f19] px-2.5 text-[11px] font-semibold text-slate-300 hover:border-sky-400 whitespace-nowrap"
                        >
                          الكل
                        </button>
                      )}

                      <div className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-slate-700/90 bg-[#0b0f19] px-2 py-1">
                        <Palette className="h-3.5 w-3.5 shrink-0 text-cyan-300" />
                        {['#22c55e', '#38bdf8', '#f59e0b', '#f43f5e', '#c084fc', '#e2e8f0'].map((hex) => {
                          const isCur = activeSelectedWallKeys.every((k) => {
                            const w = solved.walls.find((x) => x.segmentKey === k);
                            return w?.color === hex;
                          });
                          return (
                            <button
                              key={hex}
                              type="button"
                              aria-label={`تلوين الجدار ${hex}`}
                              onClick={() => handleSetSelectedWallsColor(hex)}
                              className={`h-5 w-5 rounded-full transition-transform hover:scale-110 ${
                                isCur ? 'ring-2 ring-white ring-offset-1 ring-offset-[#0b0f19]' : 'ring-1 ring-white/25'
                              }`}
                              style={{ backgroundColor: hex }}
                            />
                          );
                        })}
                        <label
                          className="flex h-5 w-5 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-slate-600"
                          title="لون مخصّص للجدار/الجدران المحددة"
                        >
                          <input
                            type="color"
                            aria-label="لون مخصص للجدران المحددة"
                            value={wallTarget.color ?? '#22c55e'}
                            onChange={(e) => handleSetSelectedWallsColor(e.target.value)}
                            className="h-7 w-7 cursor-pointer border-0 bg-transparent p-0"
                          />
                        </label>
                        {activeSelectedWallKeys.some((k) => Boolean(layout.wallOverrides[k]?.color)) && (
                          <button
                            type="button"
                            onClick={() => handleSetSelectedWallsColor(undefined)}
                            title="استعادة اللون الافتراضي"
                            className="ms-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                          >
                            افتراضي
                          </button>
                        )}
                      </div>

                      {(() => {
                        const allNew = activeSelectedWallKeys.every(
                          (k) => solved.walls.find((w) => w.segmentKey === k)?.isNewConstruction === true
                        );
                        return (
                          <button
                            type="button"
                            onClick={handleToggleSelectedWallsNewConstruction}
                            title="تمييز كأعمال بناء (يظهر باللون الأخضر في المخطط وتصدير AutoCAD)"
                            className={`inline-flex min-h-[34px] items-center gap-1 rounded-xl border px-2.5 text-[11px] font-bold whitespace-nowrap transition-colors ${
                              allNew
                                ? 'border-green-400 bg-green-600/30 text-green-100'
                                : 'border-slate-700 bg-[#0b0f19] text-green-300 hover:border-green-400/70'
                            }`}
                          >
                            <Hammer className="h-3.5 w-3.5" />
                            <span>{allNew ? 'أعمال بناء ✓' : 'أعمال بناء'}</span>
                          </button>
                        );
                      })()}

                      {activeSelectedWallKeys.length === 1 && !wallTarget.isInternalPartition && (
                        <button
                          type="button"
                          onClick={() =>
                            applyWallOverride(wallTarget.segmentKey, { isExterior: !wallTarget.isExterior })
                          }
                          className={`min-h-[34px] rounded-xl border px-2.5 text-[11px] font-bold whitespace-nowrap ${
                            wallTarget.isExterior
                              ? 'border-sky-400/50 bg-sky-500/15 text-sky-200'
                              : 'border-slate-700 bg-[#0b0f19] text-slate-300'
                          }`}
                        >
                          {wallTarget.isExterior ? 'مصنف: خارجي' : 'مصنف: داخلي'}
                        </button>
                      )}

                      {activeSelectedWallKeys.length === 1 && wallTarget.isManualOverride && (
                        <button
                          type="button"
                          onClick={() => resetWallOverride(wallTarget.segmentKey)}
                          className="min-h-[34px] rounded-xl border border-slate-700 px-2.5 text-[11px] font-semibold text-slate-400 hover:text-slate-100 whitespace-nowrap"
                        >
                          إعادة افتراضي
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          openBulkWallModal(wallTarget.isShared ? 'floor' : 'room', wallTarget.roomAId)
                        }
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-2.5 text-[11px] font-bold text-emerald-200 whitespace-nowrap hover:bg-emerald-500/20"
                      >
                        <Layers className="h-3 w-3" />
                        <span>جماعي</span>
                      </button>

                      {activeSelectedWallKeys.length > 1 ? (
                        <button
                          type="button"
                          onClick={handleBatchDeleteSelectedWalls}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-rose-500/45 bg-rose-500/15 px-3 text-[11px] font-bold text-rose-200 whitespace-nowrap hover:bg-rose-500/25"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>حذف الجدران ({activeSelectedWallKeys.length})</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleToggleDeleteWall(wallTarget)}
                          title="حذف الجدار من الرسم فقط دون التأثير على بيانات المسح"
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-rose-500/45 bg-rose-500/15 px-3 text-[11px] font-bold text-rose-200 whitespace-nowrap hover:bg-rose-500/25"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>حذف الجدار</span>
                        </button>
                      )}
                    </div>

                    {/* Removable chips when multiple walls selected */}
                    {activeSelectedWallKeys.length > 1 && (
                      <div className="flex max-h-16 flex-wrap gap-1 overflow-y-auto border-t border-slate-800/80 pt-1.5">
                        {activeSelectedWallKeys.map((wk) => {
                          const wl = solved.walls.find((w) => w.segmentKey === wk);
                          if (!wl) return null;
                          const wallName = `${wl.isInternalPartition ? 'قاطع' : wl.isShared ? 'مشترك' : 'خارجي'} ${wl.length.toFixed(2)}م`;
                          return (
                            <span
                              key={`chip:${wk}`}
                              className="inline-flex items-center gap-1 rounded-lg border border-sky-500/35 bg-sky-500/10 px-2 py-0.5 text-[10.5px] font-semibold font-num text-sky-100"
                            >
                              <span>{wallName}</span>
                              <button
                                type="button"
                                aria-label={`إزالة تحديد ${wallName}`}
                                onClick={() => handleRemoveFromSelection('wall', wk)}
                                className="rounded p-0.5 text-sky-300 hover:bg-sky-500/30 hover:text-white"
                              >
                                <X className="h-2.5 w-2.5" />
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </>
                )
              )}
            </div>
          </div>
        );
      })()}
      </div>

      {/* Organized Left Tool Sidebar (end edge in RTL = LEFT side of screen) */}
      <aside
        aria-label="أدوات دفتر الرسم"
        className="relative z-20 flex w-[68px] md:w-[178px] lg:w-[196px] shrink-0 flex-col border-s border-slate-800 bg-[#111827] pb-[max(0.5rem,env(safe-area-inset-bottom))]"
      >
        {wallColorMenuOpen && (
          <div className="absolute top-3 start-full ms-2 z-40 w-[256px] max-w-[calc(100vw-84px)] rounded-2xl border border-slate-700 bg-[#0f1626]/95 p-3 shadow-2xl backdrop-blur-md space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-100 inline-flex items-center gap-1.5">
                <Palette className="h-3.5 w-3.5 text-emerald-400" />
                لون الجدران
              </span>
              <button
                type="button"
                onClick={() => setWallColorMenuOpen(false)}
                aria-label="إغلاق قائمة الألوان"
                className="flex h-6 w-6 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {WALL_COLOR_PRESETS.map((preset) => {
                const active = (layout.wallColorStyle ?? 'by_thickness') === preset.value;
                const swatch =
                  preset.value === 'custom'
                    ? (layout.customWallColor ?? preset.swatch)
                    : preset.swatch;
                return (
                  <button
                    key={preset.value}
                    type="button"
                    onClick={() => handleSetWallColor(preset.value)}
                    className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-[11px] font-bold transition-colors ${
                      active
                        ? 'border-emerald-400 bg-emerald-500/15 text-emerald-200'
                        : 'border-slate-700/80 bg-[#0b0f19] text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    <span
                      className="h-3 w-3 shrink-0 rounded-full ring-1 ring-white/25"
                      style={{ backgroundColor: swatch }}
                    />
                    <span className="truncate">{preset.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800">
              <div className="flex items-center gap-1.5">
                {WALL_COLOR_SWATCHES.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`اختيار اللون ${hex}`}
                    onClick={() => handleSetWallColor('custom', hex)}
                    className={`h-5 w-5 rounded-full transition-transform hover:scale-110 ${
                      (layout.wallColorStyle === 'custom' && layout.customWallColor === hex)
                        ? 'ring-2 ring-white ring-offset-1 ring-offset-[#0f1626]'
                        : 'ring-1 ring-white/20'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
              <label
                className="flex h-7 w-7 cursor-pointer items-center justify-center overflow-hidden rounded-lg border border-slate-700 bg-[#0b0f19]"
                title="اختر لوناً مخصصاً"
              >
                <input
                  type="color"
                  aria-label="لون جدران مخصص"
                  value={layout.customWallColor ?? '#10b981'}
                  onChange={(e) => handleSetWallColor('custom', e.target.value)}
                  className="h-9 w-9 cursor-pointer border-0 bg-transparent p-0"
                />
              </label>
            </div>
            <p className="text-[10.5px] leading-relaxed text-slate-400 border-t border-slate-800/80 pt-1.5">
              لتلوين <strong className="text-slate-200">جدار واحد أو أكثر</strong>: انقر على الجدار (وفعّل{' '}
              <strong className="text-sky-300">تحديد متعدد</strong> أو Shift+نقر) ثم اختر اللون.
            </p>
          </div>
        )}

        <div className="flex flex-1 min-h-0 flex-col gap-2 overflow-y-auto no-scrollbar px-1 md:px-2 py-2">
          {/* Group 1: Control Tools */}
          <div className="flex flex-col gap-1">
            <span className="hidden md:block px-1 text-[10px] font-bold text-slate-500">
              أدوات التحكم
            </span>
            <button
              type="button"
              onClick={() => setDrawerOpen((v) => !v)}
              title="قائمة الغرف"
              className={`flex min-h-[44px] md:min-h-[38px] w-full flex-col md:flex-row items-center justify-center md:justify-start gap-0.5 md:gap-2 rounded-xl border px-1 md:px-2.5 py-1 text-[9.5px] md:text-xs font-bold transition-colors ${
                drawerOpen
                  ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                  : 'border-slate-700 bg-[#0b0f19] text-slate-200 hover:border-slate-500'
              }`}
            >
              {drawerOpen ? (
                <PanelRightClose className="h-4 w-4 shrink-0" />
              ) : (
                <PanelRightOpen className="h-4 w-4 shrink-0" />
              )}
              <span className="leading-tight md:truncate">الغرف</span>
              <span className="font-num tabular-nums text-[9px] md:text-[11px] md:ms-auto text-emerald-300">
                {solved.rooms.length}/{solved.boq.totalValidRoomCount}
              </span>
            </button>

            <button
              type="button"
              onClick={togglePanTool}
              title="تحريك اللوحة (P أو الضغط المطوّل على المسافة)"
              className={`flex min-h-[42px] md:min-h-[38px] w-full flex-col md:flex-row items-center justify-center md:justify-start gap-0.5 md:gap-2 rounded-xl border px-1 md:px-2.5 py-1 text-[9.5px] md:text-xs font-bold transition-colors ${
                activeTool === 'pan'
                  ? 'border-amber-400 bg-amber-500/20 text-amber-100'
                  : 'border-slate-700 bg-[#0b0f19] text-slate-200 hover:border-slate-500'
              }`}
            >
              <Hand className="h-4 w-4 shrink-0" />
              <span className="leading-tight">تحريك</span>
            </button>

            <button
              type="button"
              onClick={() => toggleMeasureTool()}
              title="أداة القياس"
              className={`flex min-h-[42px] md:min-h-[38px] w-full flex-col md:flex-row items-center justify-center md:justify-start gap-0.5 md:gap-2 rounded-xl border px-1 md:px-2.5 py-1 text-[9.5px] md:text-xs font-bold transition-colors ${
                activeTool === 'measure'
                  ? 'border-sky-400 bg-sky-500/20 text-sky-100'
                  : 'border-slate-700 bg-[#0b0f19] text-slate-200 hover:border-slate-500'
              }`}
            >
              <Ruler className="h-4 w-4 shrink-0" />
              <span className="leading-tight">قياس</span>
            </button>
          </div>

          {/* Group 2: Walls & Layout */}
          <div className="flex flex-col gap-1 border-t border-slate-800/80 pt-2">
            <span className="hidden md:block px-1 text-[10px] font-bold text-slate-500">
              الجدران والمخطط
            </span>
            <button
              type="button"
              onClick={() => setWallColorMenuOpen((v) => !v)}
              title="لون الجدران"
              className={`flex min-h-[42px] md:min-h-[38px] w-full flex-col md:flex-row items-center justify-center md:justify-start gap-0.5 md:gap-2 rounded-xl border px-1 md:px-2.5 py-1 text-[9.5px] md:text-xs font-bold transition-colors ${
                wallColorMenuOpen || (layout.wallColorStyle && layout.wallColorStyle !== 'by_thickness')
                  ? 'border-cyan-400 bg-cyan-500/20 text-cyan-100'
                  : 'border-slate-700 bg-[#0b0f19] text-slate-200 hover:border-slate-500'
              }`}
            >
              <Palette className="h-4 w-4 shrink-0 text-cyan-300" />
              <span className="leading-tight md:truncate">
                <span className="md:hidden">الألوان</span>
                <span className="hidden md:inline">لون الجدران</span>
              </span>
            </button>

            <button
              type="button"
              onClick={() => openBulkWallModal()}
              title="سماكة الجدران"
              className="flex min-h-[42px] md:min-h-[38px] w-full flex-col md:flex-row items-center justify-center md:justify-start gap-0.5 md:gap-2 rounded-xl border border-slate-700 bg-[#0b0f19] px-1 md:px-2.5 py-1 text-[9.5px] md:text-xs font-bold text-slate-200 transition-colors hover:border-emerald-400"
            >
              <Layers className="h-4 w-4 shrink-0 text-emerald-400" />
              <span className="leading-tight md:truncate">
                <span className="md:hidden">السماكة</span>
                <span className="hidden md:inline">سماكة الجدران</span>
              </span>
            </button>

            <button
              type="button"
              onClick={() => setSnapEnabled((v) => !v)}
              title="تفعيل/إيقاف الالتصاق"
              className={`flex min-h-[42px] md:min-h-[38px] w-full flex-col md:flex-row items-center justify-center md:justify-start gap-0.5 md:gap-2 rounded-xl border px-1 md:px-2.5 py-1 text-[9.5px] md:text-xs font-bold transition-colors ${
                snapEnabled
                  ? 'border-emerald-400/70 bg-emerald-500/15 text-emerald-200'
                  : 'border-slate-700 bg-[#0b0f19] text-slate-400 hover:text-slate-200'
              }`}
            >
              <Magnet className="h-4 w-4 shrink-0" />
              <span className="leading-tight">التصاق</span>
            </button>

            <button
              type="button"
              onClick={() => setSketchModalOpen(true)}
              title="تخطيط تلقائي من سكتش (صورة)"
              className="flex min-h-[44px] md:min-h-[38px] w-full flex-col md:flex-row items-center justify-center md:justify-start gap-0.5 md:gap-2 rounded-xl border border-amber-500/50 bg-amber-500/15 px-1 md:px-2.5 py-1 text-[9.5px] md:text-xs font-bold text-amber-200 transition-colors hover:bg-amber-500/25"
            >
              <ScanText className="h-4 w-4 shrink-0 text-amber-300" />
              <span className="leading-tight text-center md:text-start md:truncate">
                <span className="md:hidden">سكتش</span>
                <span className="hidden md:inline">من سكتش (صورة)</span>
              </span>
            </button>

            <button
              type="button"
              disabled={layout.roomPlacements.length === 0}
              onClick={handleToggleLockAllRooms}
              title={allRoomsLocked ? 'فك قفل كامل المخطط' : 'قفل كامل المخطط'}
              className={`flex min-h-[42px] md:min-h-[38px] w-full flex-col md:flex-row items-center justify-center md:justify-start gap-0.5 md:gap-2 rounded-xl border px-1 md:px-2.5 py-1 text-[9.5px] md:text-xs font-bold transition-colors disabled:opacity-40 ${
                allRoomsLocked
                  ? 'border-amber-400/80 bg-amber-500/20 text-amber-200'
                  : 'border-slate-700 bg-[#0b0f19] text-slate-200 hover:border-amber-400/60'
              }`}
            >
              {allRoomsLocked ? (
                <Unlock className="h-4 w-4 shrink-0" />
              ) : (
                <Lock className="h-4 w-4 shrink-0" />
              )}
              <span className="leading-tight md:truncate">
                {allRoomsLocked ? 'فك القفل' : 'قفل الكل'}
              </span>
            </button>
          </div>

          {/* Group 3: Grid, History & View */}
          <div className="flex flex-col gap-1 border-t border-slate-800/80 pt-2">
            <span className="hidden md:block px-1 text-[10px] font-bold text-slate-500">
              العرض والتراجع
            </span>
            <div className="flex flex-col md:flex-row w-full">
              <button
                type="button"
                onClick={() => setGridEnabled((v) => !v)}
                title="إظهار أو إخفاء الشبكة"
                className={`flex min-h-[38px] flex-1 flex-col md:flex-row items-center justify-center md:justify-start gap-0.5 md:gap-1.5 rounded-t-xl md:rounded-t-none md:rounded-s-xl border border-b-0 md:border-b md:border-e-0 px-1 md:px-2 text-[9.5px] md:text-xs font-bold transition-colors ${
                  gridEnabled
                    ? 'border-cyan-400/70 bg-cyan-500/15 text-cyan-200'
                    : 'border-slate-700 bg-[#0b0f19] text-slate-400'
                }`}
              >
                <Grid3X3 className="h-3.5 w-3.5 shrink-0" />
                <span className="leading-tight">شبكة</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const nextStep: 0.05 | 0.1 = gridStep === 0.05 ? 0.1 : 0.05;
                  commitLayout({ ...layout, gridSnapStep: nextStep }, false);
                }}
                title="تبديل خطوة الشبكة (5 سم / 10 سم)"
                className={`flex min-h-[26px] md:min-h-[38px] items-center justify-center rounded-b-xl md:rounded-b-none md:rounded-e-xl border px-1.5 text-[9.5px] md:text-[11px] font-bold font-num whitespace-nowrap ${
                  gridEnabled
                    ? 'border-cyan-400/70 bg-cyan-500/10 text-cyan-300'
                    : 'border-slate-700 bg-[#0b0f19] text-slate-500'
                }`}
              >
                {gridStep === 0.05 ? '5 سم' : '10 سم'}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-1">
              <button
                type="button"
                onClick={handleUndo}
                disabled={!historyMeta.canUndo}
                aria-label="تراجع"
                title="تراجع"
                className="flex min-h-[36px] items-center justify-center gap-1 rounded-xl border border-slate-700 bg-[#0b0f19] text-[10px] font-bold text-slate-200 hover:border-slate-500 disabled:opacity-35"
              >
                <Undo2 className="h-3.5 w-3.5" />
                <span className="hidden md:inline">تراجع</span>
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={!historyMeta.canRedo}
                aria-label="إعادة"
                title="إعادة"
                className="flex min-h-[36px] items-center justify-center gap-1 rounded-xl border border-slate-700 bg-[#0b0f19] text-[10px] font-bold text-slate-200 hover:border-slate-500 disabled:opacity-35"
              >
                <Redo2 className="h-3.5 w-3.5" />
                <span className="hidden md:inline">إعادة</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleFit}
              title="احتواء كامل المخطط"
              className="flex min-h-[38px] w-full flex-col md:flex-row items-center justify-center md:justify-start gap-0.5 md:gap-2 rounded-xl border border-slate-700 bg-[#0b0f19] px-1 md:px-2.5 py-1 text-[9.5px] md:text-xs font-bold text-slate-200 transition-colors hover:border-slate-500"
            >
              <Maximize2 className="h-4 w-4 shrink-0" />
              <span className="leading-tight">احتواء</span>
            </button>

            {(solved.boq.afterMerge.deletedWallCount ?? 0) > 0 && (
              <button
                type="button"
                onClick={handleRestoreAllDeletedWalls}
                title={`استعادة المحذوف (${solved.boq.afterMerge.deletedWallCount})`}
                className="flex min-h-[40px] w-full flex-col md:flex-row items-center justify-center md:justify-start gap-0.5 md:gap-2 rounded-xl border border-rose-500/45 bg-rose-500/15 px-1 md:px-2.5 py-1 text-[9px] md:text-xs font-bold text-rose-200 hover:bg-rose-500/25"
              >
                <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                <span className="leading-tight md:truncate">
                  <span className="md:hidden">استعادة</span>
                  <span className="hidden md:inline">استعادة المحذوف</span>
                </span>
                <span className="font-num text-[9px] md:text-[11px] md:ms-auto">
                  ({solved.boq.afterMerge.deletedWallCount})
                </span>
              </button>
            )}
          </div>

          {/* Group 4: Export & Summary (anchored cleanly at bottom when space allows) */}
          <div className="mt-auto flex flex-col gap-1 border-t border-slate-800/80 pt-2">
            <span className="hidden md:block px-1 text-[10px] font-bold text-slate-500">
              التصدير والكميات
            </span>
            {onOpenExport && (
              <button
                type="button"
                onClick={onOpenExport}
                title="DXF / تصدير"
                className="flex min-h-[42px] md:min-h-[38px] w-full flex-col md:flex-row items-center justify-center md:justify-start gap-0.5 md:gap-2 rounded-xl border border-emerald-500/45 bg-emerald-500/15 px-1 md:px-2.5 py-1 text-[9.5px] md:text-xs font-bold text-emerald-200 transition-colors hover:bg-emerald-500/25"
              >
                <FileCode2 className="h-4 w-4 shrink-0" />
                <span className="leading-tight md:truncate">
                  <span className="md:hidden">تصدير</span>
                  <span className="hidden md:inline">DXF / تصدير</span>
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setBoqOpen(true)}
              title="ملخص الكميات"
              className="flex min-h-[44px] md:min-h-[40px] w-full flex-col md:flex-row items-center justify-center md:justify-start gap-0.5 md:gap-2 rounded-xl border border-amber-500/45 bg-amber-500/15 px-1 md:px-2.5 py-1 text-[9.5px] md:text-xs font-bold text-amber-200 transition-colors hover:bg-amber-500/25"
            >
              <ClipboardList className="h-4 w-4 shrink-0" />
              <div className="flex flex-col items-center md:items-start leading-tight min-w-0">
                <span className="md:truncate">
                  <span className="md:hidden">الكميات</span>
                  <span className="hidden md:inline">ملخص الكميات</span>
                </span>
                {solved.boq.afterMerge.savedLinear > 0 && (
                  <span className="hidden md:inline font-num tabular-nums text-[10px] text-emerald-300">
                    -{round2(solved.boq.afterMerge.savedLinear)} م.ط
                  </span>
                )}
              </div>
            </button>
          </div>
        </div>
      </aside>

      {/* Bulk Wall Thickness Modal */}
      {wallThicknessModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 p-0 sm:p-4 backdrop-blur-sm">
          <form
            noValidate
            onSubmit={handleApplyBulkWallThickness}
            className="w-full max-w-md overflow-hidden rounded-t-3xl sm:rounded-2xl border border-slate-700 bg-[#0f1626] shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-800 px-4 py-3">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-emerald-400" />
                <h3 className="text-sm font-bold text-slate-100">تعديل سماكة الجدران (جماعي)</h3>
              </div>
              <button
                type="button"
                onClick={() => setWallThicknessModalOpen(false)}
                aria-label="إغلاق نافذة سماكة الجدران"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-4 space-y-4 text-xs">
              {/* Scope */}
              <div className="space-y-1.5">
                <div className="font-bold text-slate-300">نطاق التطبيق</div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={!bulkRoomId}
                    onClick={() => setBulkScope('room')}
                    className={`min-h-[40px] rounded-xl border px-3 font-bold truncate disabled:opacity-35 ${
                      bulkScope === 'room'
                        ? 'border-emerald-400 bg-emerald-500/20 text-emerald-100'
                        : 'border-slate-700 bg-[#0b0f19] text-slate-300'
                    }`}
                  >
                    {bulkTargetRoomName ? `الغرفة: ${bulkTargetRoomName}` : 'الغرفة المحددة'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setBulkScope('floor')}
                    className={`min-h-[40px] rounded-xl border px-3 font-bold ${
                      bulkScope === 'floor'
                        ? 'border-emerald-400 bg-emerald-500/20 text-emerald-100'
                        : 'border-slate-700 bg-[#0b0f19] text-slate-300'
                    }`}
                  >
                    كامل الطابق / البلوك
                  </button>
                </div>
              </div>

              {/* Target filter */}
              <div className="space-y-1.5">
                <div className="font-bold text-slate-300">فئة الجدران</div>
                <div className="grid grid-cols-1 gap-1.5">
                  {(
                    [
                      { value: 'all', label: 'الكل (خارجي + داخلي + قواطع)' },
                      { value: 'main_only', label: 'الرئيسية والخارجية فقط' },
                      { value: 'partitions_only', label: 'القواطع الفرعية فقط (الحمامات/الخلاءات)' },
                    ] as Array<{ value: BulkWallTarget; label: string }>
                  ).map((item) => (
                    <button
                      key={item.value}
                      type="button"
                      onClick={() => setBulkTarget(item.value)}
                      className={`flex min-h-[38px] items-center justify-between rounded-xl border px-3 font-semibold ${
                        bulkTarget === item.value
                          ? 'border-cyan-400 bg-cyan-500/15 text-cyan-100'
                          : 'border-slate-800 bg-[#0b0f19] text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      <span>{item.label}</span>
                      {bulkTarget === item.value && <Check className="h-3.5 w-3.5 text-cyan-300" />}
                    </button>
                  ))}
                </div>
              </div>

              {/* Thickness value */}
              <div className="space-y-1.5">
                <div className="font-bold text-slate-300">السماكة الجديدة (سم)</div>
                <div className="flex items-center gap-2">
                  {[10, 15, 20].map((cm) => {
                    const active = Math.abs(parseDecimalInput(bulkCmDraft) - cm) < 0.15;
                    return (
                      <button
                        key={cm}
                        type="button"
                        onClick={() => setBulkCmDraft(String(cm))}
                        className={`min-h-[40px] flex-1 rounded-xl border font-num font-bold ${
                          active
                            ? 'border-emerald-400 bg-emerald-500/20 text-emerald-100'
                            : 'border-slate-700 bg-[#0b0f19] text-slate-300'
                        }`}
                      >
                        {cm} سم
                      </button>
                    );
                  })}
                  <input
                    type="text"
                    inputMode="decimal"
                    dir="ltr"
                    aria-label="سماكة مخصصة بالسنتيمتر"
                    value={bulkCmDraft}
                    onFocus={(e) => e.currentTarget.select()}
                    onChange={(e) => setBulkCmDraft(sanitizeDecimalDraft(e.target.value))}
                    className="h-[40px] w-20 rounded-xl border border-slate-700 bg-[#0b0f19] px-2 text-center font-num font-bold tabular-nums text-slate-100 outline-none focus:border-emerald-400"
                  />
                </div>
                <p className="text-[11px] text-slate-400">
                  تمتد السماكة للخارج دون إنقاص المساحة الصافية للغرف، وتُحدَّث الكميات فوراً.
                </p>
              </div>

              {/* Override individual */}
              <label className="flex items-center gap-2.5 rounded-xl border border-slate-800 bg-[#0b0f19] px-3 py-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={bulkOverrideIndividual}
                  onChange={(e) => setBulkOverrideIndividual(e.target.checked)}
                  className="h-4 w-4 accent-emerald-500"
                />
                <span className="font-semibold text-slate-200">تجاوز التعديلات اليدوية الفردية</span>
              </label>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-slate-800 bg-[#0b0f19] px-4 py-3">
              <button
                type="button"
                onClick={handleResetBulkWallThickness}
                className="min-h-[40px] rounded-xl border border-slate-700 px-3 text-[11px] font-bold text-slate-300 hover:border-slate-500"
              >
                استعادة الافتراضي
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setWallThicknessModalOpen(false)}
                  className="min-h-[40px] rounded-xl border border-slate-700 px-3.5 text-xs font-bold text-slate-300 hover:border-slate-500"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="min-h-[40px] rounded-xl bg-emerald-600 px-4 text-xs font-bold text-white hover:bg-emerald-500"
                >
                  تطبيق
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Before vs After Merge BOQ Summary Modal */}
      {boqOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 p-0 sm:p-4 backdrop-blur-sm">
          <div className="flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl sm:rounded-2xl border border-slate-700 bg-[#0f1626] shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-4 py-3 shrink-0">
              <div>
                <h3 className="text-sm font-bold text-slate-100">
                  ملخص كميات المخطط المدمج — {blockName} / {floor.name}
                </h3>
                <p className="text-[11px] text-slate-400">
                  مقارنة مباشرة قبل وبعد دمج الجدران المشتركة مع احتساب قواطع الحمامات الداخلية
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBoqOpen(false)}
                aria-label="إغلاق ملخص الكميات"
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-800 bg-[#0b0f19] text-slate-300"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
              {/* Toggle: Include in Floor/Block BOQ */}
              <label className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 cursor-pointer">
                <div>
                  <div className="text-xs font-bold text-emerald-100">
                    اعتماد كميات البلوك المدمجة في جدول الكميات (BOQ)
                  </div>
                  <div className="text-[11px] text-emerald-200/75">
                    يمنع تكرار الجدران المشتركة تلقائياً، وعند الإيقاف يعود التطبيق لحساب المسح الخام.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={layout.useInBoq !== false}
                  onChange={(e) => commitLayout({ ...layout, useInBoq: e.target.checked }, false)}
                  className="h-5 w-5 shrink-0 accent-emerald-500"
                />
              </label>

              {/* Key KPI Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-xl border border-slate-800 bg-[#111827] p-3">
                  <div className="text-[11px] text-slate-400">المساحة الصافية</div>
                  <div className="mt-1 text-lg font-extrabold font-num tabular-nums text-emerald-400">
                    {solved.boq.netFloorArea.toFixed(2)} <span className="text-xs font-semibold">م²</span>
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-[#111827] p-3">
                  <div className="text-[11px] text-slate-400">قبل الدمج</div>
                  <div className="mt-1 text-lg font-extrabold font-num tabular-nums text-slate-300">
                    {solved.boq.beforeMerge.linearTotal.toFixed(2)}{' '}
                    <span className="text-xs font-semibold">م.ط</span>
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-[#111827] p-3">
                  <div className="text-[11px] text-slate-400">بعد الدمج</div>
                  <div className="mt-1 text-lg font-extrabold font-num tabular-nums text-cyan-300">
                    {solved.boq.afterMerge.linearTotal.toFixed(2)}{' '}
                    <span className="text-xs font-semibold">م.ط</span>
                  </div>
                </div>
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3">
                  <div className="text-[11px] text-emerald-200">الوفر (بدون تكرار)</div>
                  <div className="mt-1 text-lg font-extrabold font-num tabular-nums text-emerald-300">
                    {solved.boq.afterMerge.savedLinear.toFixed(2)}{' '}
                    <span className="text-xs font-semibold">م.ط</span>
                  </div>
                </div>
              </div>

              {/* Masonry Breakdown Table */}
              <div className="overflow-hidden rounded-xl border border-slate-800">
                <div className="bg-[#111827] px-3.5 py-2 text-xs font-bold text-slate-200 border-b border-slate-800">
                  جدران البلوك الصافية بعد الدمج وخصم الفتحات
                </div>
                <div className="divide-y divide-slate-800/80 text-xs">
                  <div className="flex items-center justify-between px-3.5 py-2.5">
                    <span className="text-slate-300">بلوك سماكة 15 سم (رئيسي / خارجي)</span>
                    <span className="font-num tabular-nums text-slate-100 font-bold">
                      {solved.boq.afterMerge.linear15.toFixed(2)} م.ط ·{' '}
                      <span className="text-emerald-300">
                        {solved.boq.afterMerge.netBlock15.toFixed(2)} م²
                      </span>
                    </span>
                  </div>
                  <div className="flex items-center justify-between px-3.5 py-2.5">
                    <span className="text-cyan-200">بلوك سماكة 10 سم (حمامات / قواطع فرعية)</span>
                    <span className="font-num tabular-nums text-slate-100 font-bold">
                      {solved.boq.afterMerge.linear10.toFixed(2)} م.ط ·{' '}
                      <span className="text-cyan-300">
                        {solved.boq.afterMerge.netBlock10.toFixed(2)} م²
                      </span>
                    </span>
                  </div>
                  {solved.boq.afterMerge.partitionLinear > 0 && (
                    <div className="flex items-center justify-between bg-cyan-950/20 px-3.5 py-2 text-[11px]">
                      <span className="text-cyan-300/90">
                        منها قواطع الحمامات الداخلية (بعد خصم أبواب الألمنيوم)
                      </span>
                      <span className="font-num tabular-nums font-semibold text-cyan-200">
                        {solved.boq.afterMerge.partitionLinear.toFixed(2)} م.ط ·{' '}
                        {solved.boq.afterMerge.partitionNetArea.toFixed(2)} م² صافي
                      </span>
                    </div>
                  )}
                  {solved.boq.afterMerge.linear20 > 0 && (
                    <div className="flex items-center justify-between px-3.5 py-2.5">
                      <span className="text-amber-200">بلوك سماكة 20 سم (تعديل يدوي/جماعي)</span>
                      <span className="font-num tabular-nums text-slate-100 font-bold">
                        {solved.boq.afterMerge.linear20.toFixed(2)} م.ط ·{' '}
                        <span className="text-amber-300">
                          {solved.boq.afterMerge.netBlock20.toFixed(2)} م²
                        </span>
                      </span>
                    </div>
                  )}
                  {solved.boq.afterMerge.customBuckets.map((b) => (
                    <div key={b.thicknessCm} className="flex items-center justify-between px-3.5 py-2.5">
                      <span className="text-purple-200">بلوك سماكة {b.thicknessCm} سم (مخصص)</span>
                      <span className="font-num tabular-nums text-slate-100 font-bold">
                        {b.linearMeters.toFixed(2)} م.ط ·{' '}
                        <span className="text-purple-300">{b.netArea.toFixed(2)} م²</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Interior Faces vs Exterior Facades */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-xl border border-slate-800 bg-[#111827] p-3 space-y-1">
                  <div className="font-bold text-slate-200">الأوجه الداخلية (لياسة / دهان / سيراميك)</div>
                  <div className="text-slate-400">
                    إجمالي الوجهين للجدران المشتركة والقواطع + الخارجية من الداخل
                  </div>
                  <div className="font-num tabular-nums text-sm font-bold text-emerald-300 pt-1">
                    {solved.boq.afterMerge.interiorFacesNet.toFixed(2)} م² صافي{' '}
                    <span className="text-[11px] font-normal text-slate-400">
                      (قبل الخصم: {solved.boq.afterMerge.interiorFacesGross.toFixed(2)} م²)
                    </span>
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-[#111827] p-3 space-y-1">
                  <div className="font-bold text-slate-200">الواجهات الخارجية المكشوفة</div>
                  <div className="text-slate-400">
                    المحيط الخارجي:{' '}
                    <span className="font-num tabular-nums text-slate-200">
                      {solved.boq.afterMerge.exteriorPerimeter.toFixed(2)} م.ط
                    </span>
                  </div>
                  <div className="font-num tabular-nums text-sm font-bold text-sky-300 pt-1">
                    {solved.boq.afterMerge.exteriorFacadeNet.toFixed(2)} م² صافي{' '}
                    <span className="text-[11px] font-normal text-slate-400">
                      (قبل الخصم: {solved.boq.afterMerge.exteriorFacadeGross.toFixed(2)} م²)
                    </span>
                  </div>
                </div>
              </div>

              {/* Per-room breakdown */}
              {solved.boq.afterMerge.perRoomFaces.length > 0 && (
                <div className="overflow-hidden rounded-xl border border-slate-800">
                  <div className="bg-[#111827] px-3.5 py-2 text-xs font-bold text-slate-200 border-b border-slate-800">
                    تفصيل الأوجه الداخلية حسب الغرفة
                  </div>
                  <div className="divide-y divide-slate-800/70 text-[11.5px]">
                    {solved.boq.afterMerge.perRoomFaces.map((rf) => (
                      <div key={rf.roomId} className="flex items-center justify-between gap-2 px-3.5 py-2">
                        <div className="min-w-0">
                          <span className="font-semibold text-slate-200 truncate">{rf.displayName}</span>
                          {rf.subRoomCount > 0 && (
                            <span className="ms-1.5 text-[10.5px] text-cyan-300/90 font-num tabular-nums">
                              ({rf.subRoomCount} خلاء · قواطع {rf.partitionNetArea.toFixed(2)} م²)
                            </span>
                          )}
                        </div>
                        <span className="font-num tabular-nums text-slate-300 shrink-0">
                          أرضية {rf.netFloorArea.toFixed(2)} م² · جدران صافية{' '}
                          <strong className="text-emerald-300">{rf.netInteriorFaceArea.toFixed(2)} م²</strong>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-800 px-4 py-3 shrink-0 bg-[#0b0f19]">
              <button
                type="button"
                onClick={onExportExcel}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-bold text-white hover:bg-emerald-500"
              >
                <img src="./excel-logo.png" alt="تصدير Excel" className="h-5 w-5 shrink-0 object-contain" />
                <span>تصدير Excel</span>
              </button>
              <button
                type="button"
                onClick={() => setBoqOpen(false)}
                className="inline-flex min-h-[40px] items-center rounded-xl border border-slate-700 px-4 text-xs font-bold text-slate-200 hover:border-slate-500"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}

      {/* In-App Confirmation Modal: Safe Opening Deletion */}
      {confirmDeleteOpening && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-slate-700 bg-[#0f1626] p-5 shadow-2xl space-y-4">
            <div className="space-y-1.5">
              <h3 className="text-sm font-bold text-slate-100">
                حذف {confirmDeleteOpening.catalog.kind === 'door' ? 'الباب' : 'الشباك'}؟
              </h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                حذف «{confirmDeleteOpening.catalog.label}» من المخطط ومن بيانات المسح الميداني والكميات؟
                سيتم إغلاق الفتحة في الجدار تلقائياً مع إمكانية التراجع الفوري.
              </p>
              {confirmDeleteOpening.room.catalog.instanceCount > 1 && (
                <p className="rounded-lg bg-amber-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-amber-200">
                  ملاحظة: هذه الغرفة مكررة ({confirmDeleteOpening.room.catalog.instanceCount} مرات)، وسيتم تقليل عدد هذه الفتحة في سجل المسح المشترك لها.
                </p>
              )}
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteOpening(null)}
                className="min-h-[40px] rounded-xl border border-slate-700 px-4 text-xs font-bold text-slate-200 hover:border-slate-500"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteOpening}
                className="min-h-[40px] rounded-xl bg-rose-600 px-4 text-xs font-bold text-white hover:bg-rose-500"
              >
                تأكيد الحذف
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Door / Window Modal (Directly Synced to Survey Data) */}
      {addOpeningDraft && (() => {
        const roomA = solved.roomsById.get(addOpeningDraft.segment.roomAId);
        const roomB = addOpeningDraft.segment.roomBId
          ? solved.roomsById.get(addOpeningDraft.segment.roomBId)
          : undefined;
        const ownerRoom = solved.roomsById.get(addOpeningDraft.ownerRoomId);
        const typeEntries =
          addOpeningDraft.kind === 'door'
            ? (Object.entries(DOOR_LABELS) as Array<[DoorType, string]>)
            : (Object.entries(WINDOW_LABELS) as Array<[WindowType, string]>).filter(
                ([k]) => k !== 'iron_grille' && k !== 'maint_iron_grille'
              );
        return (
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 p-0 sm:p-4 backdrop-blur-sm"
            dir="rtl"
            onClick={() => setAddOpeningDraft(null)}
          >
            <form
              noValidate
              onSubmit={handleConfirmAddOpening}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl border border-slate-700 bg-[#0f1626] shadow-2xl"
            >
              <div className="flex items-center justify-between gap-2 border-b border-slate-800 px-4 py-3">
                <div className="flex items-center gap-2">
                  {addOpeningDraft.kind === 'door' ? (
                    <DoorOpen className="h-4 w-4 text-amber-400" />
                  ) : (
                    <Square className="h-4 w-4 text-sky-400" />
                  )}
                  <h3 className="text-sm font-bold text-slate-100">
                    {addOpeningDraft.kind === 'door' ? 'إضافة باب جديد على الجدار' : 'إضافة شباك جديد على الجدار'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setAddOpeningDraft(null)}
                  aria-label="إغلاق"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="p-4 space-y-4 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const spec = getDefaultOpeningSpec('door', addOpeningDraft.ownerRoomId);
                      setAddOpeningDraft({ ...addOpeningDraft, kind: 'door', ...spec });
                    }}
                    className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border font-bold ${
                      addOpeningDraft.kind === 'door'
                        ? 'border-amber-400 bg-amber-500/20 text-amber-100'
                        : 'border-slate-700 bg-[#0b0f19] text-slate-300'
                    }`}
                  >
                    <DoorOpen className="h-4 w-4" />
                    <span>باب</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const spec = getDefaultOpeningSpec('window', addOpeningDraft.ownerRoomId);
                      setAddOpeningDraft({ ...addOpeningDraft, kind: 'window', ...spec });
                    }}
                    className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border font-bold ${
                      addOpeningDraft.kind === 'window'
                        ? 'border-sky-400 bg-sky-500/20 text-sky-100'
                        : 'border-slate-700 bg-[#0b0f19] text-slate-300'
                    }`}
                  >
                    <Square className="h-3.5 w-3.5" />
                    <span>شباك</span>
                  </button>
                </div>

                {addOpeningDraft.segment.isShared && roomA && roomB && (
                  <div className="space-y-1.5">
                    <div className="font-bold text-slate-300">الفراغ المسجّل عليه الفتحة (في المسح)</div>
                    <div className="grid grid-cols-2 gap-2">
                      {[roomA, roomB].map((rm) => (
                        <button
                          key={rm.catalog.roomId}
                          type="button"
                          onClick={() =>
                            setAddOpeningDraft({ ...addOpeningDraft, ownerRoomId: rm.catalog.roomId })
                          }
                          className={`min-h-[38px] rounded-xl border px-2.5 font-bold truncate ${
                            addOpeningDraft.ownerRoomId === rm.catalog.roomId
                              ? 'border-emerald-400 bg-emerald-500/20 text-emerald-100'
                              : 'border-slate-700 bg-[#0b0f19] text-slate-300'
                          }`}
                        >
                          {rm.catalog.displayName}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="font-bold text-slate-300">النوع</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {typeEntries.map(([val, lbl]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setAddOpeningDraft({ ...addOpeningDraft, subType: val })}
                        className={`min-h-[38px] rounded-xl border px-2.5 text-[11px] font-bold text-start truncate ${
                          addOpeningDraft.subType === val
                            ? addOpeningDraft.kind === 'door'
                              ? 'border-amber-400 bg-amber-500/20 text-amber-100'
                              : 'border-sky-400 bg-sky-500/20 text-sky-100'
                            : 'border-slate-700 bg-[#0b0f19] text-slate-300 hover:border-slate-500'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label className="space-y-1">
                    <span className="block font-bold text-slate-300">العرض (م)</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      dir="ltr"
                      value={addOpeningDraft.width}
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) =>
                        setAddOpeningDraft({ ...addOpeningDraft, width: sanitizeDecimalDraft(e.target.value) })
                      }
                      className="h-11 w-full rounded-xl border border-slate-700 bg-[#0b0f19] px-3 text-center text-sm font-bold font-num tabular-nums text-slate-100 outline-none focus:border-emerald-400"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="block font-bold text-slate-300">الارتفاع (م)</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      dir="ltr"
                      value={addOpeningDraft.height}
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) =>
                        setAddOpeningDraft({ ...addOpeningDraft, height: sanitizeDecimalDraft(e.target.value) })
                      }
                      className="h-11 w-full rounded-xl border border-slate-700 bg-[#0b0f19] px-3 text-center text-sm font-bold font-num tabular-nums text-slate-100 outline-none focus:border-emerald-400"
                    />
                  </label>
                </div>

                {ownerRoom && ownerRoom.catalog.instanceCount > 1 && (
                  <p className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
                    ملاحظة: الفراغ ({ownerRoom.catalog.name}) مكرر (×{ownerRoom.catalog.instanceCount}) — ستُضاف الفتحة لكامل الفراغ في المسح الميداني.
                  </p>
                )}

                <p className="text-[11px] text-slate-400">
                  تُضاف الفتحة تلقائياً إلى بيانات المسح الميداني وجدول الكميات (BOQ) ويمكنك سحبها أو قلب اتجاه فتحها بعد الإضافة.
                </p>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setAddOpeningDraft(null)}
                    className="min-h-[42px] rounded-xl border border-slate-700 px-4 text-xs font-bold text-slate-200 hover:border-slate-500"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    className="min-h-[42px] rounded-xl bg-emerald-600 px-5 text-xs font-bold text-white hover:bg-emerald-500"
                  >
                    إضافة ومزامنة
                  </button>
                </div>
              </div>
            </form>
          </div>
        );
      })()}

      {/* In-App Confirmation Modal: Reset Floor Layout */}
      {confirmResetOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-slate-700 bg-[#0f1626] p-5 shadow-2xl space-y-4">
            <div className="space-y-1.5">
              <h3 className="text-sm font-bold text-slate-100">إعادة ضبط تخطيط الطابق؟</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                سيتم إزالة جميع الغرف من لوحة التخطيط التلقائي وإعادتها إلى القائمة. لن يتم حذف أو تعديل أي بيانات من المسح الميداني.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmResetOpen(false)}
                className="min-h-[40px] rounded-xl border border-slate-700 px-4 text-xs font-bold text-slate-200 hover:border-slate-500"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleConfirmReset}
                className="min-h-[40px] rounded-xl bg-rose-600 px-4 text-xs font-bold text-white hover:bg-rose-500"
              >
                تأكيد إعادة الضبط
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Offline Sketch-to-AutoLayout Modal (Camera/Gallery + Local Tesseract OCR + Tap-to-Place) */}
      <SketchAutoLayoutModal
        isOpen={sketchModalOpen}
        onClose={() => setSketchModalOpen(false)}
        catalog={solved.catalog}
        floorLabel={`${blockName} / ${floor.name}`}
        onCommitAssembly={handleCommitSketchAssembly}
      />
    </div>
  );
};
