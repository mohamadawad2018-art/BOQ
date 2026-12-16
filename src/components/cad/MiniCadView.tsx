import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignHorizontalJustifyCenter,
  ArrowLeftRight,
  Building2,
  ChevronDown,
  Circle,
  ClipboardList,
  Columns3,
  CopyPlus,
  Crosshair,
  DoorOpen,
  Download,
  Edit3,
  Eraser,
  FlipHorizontal2,
  Grid3X3,
  Hand,
  Link2,
  Magnet,
  Maximize2,
  MousePointer2,
  Pencil,
  Plus,
  RectangleHorizontal,
  Redo2,
  RotateCw,
  Ruler,
  SlidersHorizontal,
  Sparkles,
  Square,
  Tag,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { Block, Floor, Project } from '../../types/boq';
import {
  CAD_COLOR_SWATCHES,
  CAD_DOOR_SIZE_PRESETS,
  CAD_DOOR_STYLES,
  CAD_LINEWEIGHTS,
  CAD_OPENING_SUBTYPE_LABELS,
  CAD_ROOM_FUNCTIONS,
  CAD_WINDOW_SIZE_PRESETS,
  CAD_WINDOW_STYLES,
  DEFAULT_CAD_SNAP_SETTINGS,
  getCadOpeningLabel,
  getCadOpeningStyleLabel,
  resolveOpeningStyle,
  type CadCircle,
  type CadColumn,
  type CadDimension,
  type CadDoorStyle,
  type CadEraseFilter,
  type CadFloorPlan,
  type CadOpening,
  type CadOpeningKind,
  type CadOpeningStyle,
  type CadOpeningSubtype,
  type CadPoint,
  type CadRectangle,
  type CadRoom,
  type CadSketchLine,
  type CadSnapSettings,
  type CadTool,
  type CadWall,
  type CadWallThickness,
  type CadWindowStyle,
  type PolarAngleStep,
} from '../../types/cad';
import { computeCadFloorQuantities } from '../../utils/cadBoq';
import { exportCadFloorToDxf, type DxfUnit } from '../../utils/cadDxfExport';
import {
  applyPolarLock,
  cloneFloorToTarget,
  createCadId,
  createEmptyCadFloorPlan,
  detectAllClosedRooms,
  detectEnclosedRoomAtPoint,
  dist,
  findSnapPoint,
  formatFloorMatchLabel,
  getFloorHeight,
  isPointInColumn,
  markFloorModified,
  nextRoomCode,
  pointInPolygon,
  pointToSegmentDist,
  projectPointOnSegment,
  roundCad,
  roundCad2,
  wallLength,
  type DetectedRoomCandidate,
  type SnapResult,
} from '../../utils/cadGeometry';
import {
  exportCadFloorToPng,
  fitViewportToPlan,
  renderCadPlan,
  screenToWorld,
  type CadDraftOverlay,
  type CadOpeningPreview,
  type CadSelection,
  type CadViewport,
} from '../../utils/cadRenderer';
import {
  CadAddFloorModal,
  CadExportModal,
  CadFloorMatchModal,
  CadOsnapModal,
  CadQuantitiesDrawer,
  CadRoomPickerModal,
  OpeningStyleIcon,
} from './MiniCadModals';
import { MiniCadQuickLengthModal } from './MiniCadQuickLengthModal';

export interface MiniCadViewProps {
  project: Project;
  ownerSignature?: string;
  onUpdateBlock: (block: Block) => void;
  onAddBlock: (initialName?: string) => string | void;
  onOpenQuickMeasure: () => void;
  onExportExcel: () => void;
  onNotify: (msg: string) => void;
}

const TOOL_ITEMS: Array<{
  id: CadTool;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'select', label: 'تحديد', icon: MousePointer2 },
  { id: 'pan', label: 'تحريك', icon: Hand },
  { id: 'wall', label: 'جدار', icon: RectangleHorizontal },
  { id: 'column', label: 'عمود', icon: Columns3 },
  { id: 'opening', label: 'فتحة', icon: DoorOpen },
  { id: 'room', label: 'فراغ', icon: Tag },
  { id: 'sketch', label: 'خط', icon: Pencil },
  { id: 'rect', label: 'مستطيل', icon: Square },
  { id: 'circle', label: 'دائرة', icon: Circle },
  { id: 'dimension', label: 'بُعد', icon: Ruler },
  { id: 'erase', label: 'محاية', icon: Eraser },
];

const ERASE_FILTERS: Array<{ id: CadEraseFilter; label: string }> = [
  { id: 'all', label: 'الكل' },
  { id: 'sketch', label: 'خطوط' },
  { id: 'rect', label: 'مستطيلات' },
  { id: 'circle', label: 'دوائر' },
  { id: 'wall', label: 'جدران' },
  { id: 'dimension', label: 'أبعاد' },
  { id: 'opening', label: 'فتحات' },
  { id: 'column', label: 'أعمدة' },
  { id: 'room', label: 'فراغات' },
];

const ERASER_SIZES = [
  { px: 14, label: 'صغير' },
  { px: 24, label: 'وسط' },
  { px: 38, label: 'كبير' },
];

const POLAR_CYCLE: PolarAngleStep[] = [90, 45, 30, 0];

const COLUMN_PRESETS = [
  { w: 0.3, d: 0.3, label: '30×30' },
  { w: 0.3, d: 0.5, label: '30×50' },
  { w: 0.3, d: 0.6, label: '30×60' },
  { w: 0.4, d: 0.4, label: '40×40' },
];

function removeTargetFromPlan(
  base: CadFloorPlan,
  target: CadSelection
): { nextPlan: CadFloorPlan; removed: boolean } {
  if (!target) return { nextPlan: base, removed: false };
  if (target.kind === 'wall') {
    const walls = base.walls.filter((w) => w.id !== target.id);
    return { nextPlan: { ...base, walls }, removed: walls.length !== base.walls.length };
  }
  if (target.kind === 'column') {
    const columns = base.columns.filter((c) => c.id !== target.id);
    return { nextPlan: { ...base, columns }, removed: columns.length !== base.columns.length };
  }
  if (target.kind === 'opening') {
    let removed = false;
    const walls = base.walls.map((w) => {
      if (w.id !== target.wallId) return w;
      const openings = w.openings.filter((o) => o.id !== target.id);
      if (openings.length !== w.openings.length) removed = true;
      return { ...w, openings };
    });
    return { nextPlan: { ...base, walls }, removed };
  }
  if (target.kind === 'room') {
    const rooms = base.rooms.filter((r) => r.id !== target.id);
    return { nextPlan: { ...base, rooms }, removed: rooms.length !== base.rooms.length };
  }
  if (target.kind === 'dimension') {
    const dimensions = base.dimensions.filter((d) => d.id !== target.id);
    return {
      nextPlan: { ...base, dimensions },
      removed: dimensions.length !== base.dimensions.length,
    };
  }
  if (target.kind === 'rect') {
    const prev = base.rectangles ?? [];
    const rectangles = prev.filter((r) => r.id !== target.id);
    return { nextPlan: { ...base, rectangles }, removed: rectangles.length !== prev.length };
  }
  if (target.kind === 'circle') {
    const prev = base.circles ?? [];
    const circles = prev.filter((c) => c.id !== target.id);
    return { nextPlan: { ...base, circles }, removed: circles.length !== prev.length };
  }
  const sketchLines = base.sketchLines.filter((s) => s.id !== target.id);
  return {
    nextPlan: { ...base, sketchLines },
    removed: sketchLines.length !== base.sketchLines.length,
  };
}

interface PendingLengthCommit {
  mode: 'wall' | 'sketch' | 'dimension';
  start: CadPoint;
  dirX: number;
  dirY: number;
  initialLength: number;
}

export const MiniCadView: React.FC<MiniCadViewProps> = ({
  project,
  ownerSignature,
  onUpdateBlock,
  onAddBlock,
  onOpenQuickMeasure,
  onExportExcel,
  onNotify,
}) => {
  const [selectedBlockId, setSelectedBlockId] = useState<string>(project.blocks[0]?.id ?? '');
  const [selectedFloorId, setSelectedFloorId] = useState<string>(
    project.blocks[0]?.floors[0]?.id ?? ''
  );

  // Sync active block & floor cleanly if project blocks/floors change
  const activeBlock: Block | undefined = useMemo(
    () => project.blocks.find((b) => b.id === selectedBlockId) ?? project.blocks[0],
    [project.blocks, selectedBlockId]
  );

  const activeFloor: Floor | undefined = useMemo(
    () => activeBlock?.floors.find((f) => f.id === selectedFloorId) ?? activeBlock?.floors[0],
    [activeBlock, selectedFloorId]
  );

  const plan: CadFloorPlan = useMemo(
    () => activeFloor?.cadPlan ?? createEmptyCadFloorPlan(true),
    [activeFloor?.cadPlan]
  );

  // Building rename state
  const [editingBuilding, setEditingBuilding] = useState(false);
  const [buildingNameDraft, setBuildingNameDraft] = useState('');

  // Drawing tool & precision toggles
  const [tool, setTool] = useState<CadTool>('wall');
  const [snapSettings, setSnapSettings] = useState<CadSnapSettings>(() => ({
    ...DEFAULT_CAD_SNAP_SETTINGS,
  }));
  const [osnapOpen, setOsnapOpen] = useState(false);
  const [polarStep, setPolarStep] = useState<PolarAngleStep>(90);
  const [chainMode, setChainMode] = useState(false);
  const [chainAnchor, setChainAnchor] = useState<CadPoint | null>(null);
  const [showGrid, setShowGrid] = useState(true);
  const [autoNumericInput, setAutoNumericInput] = useState(true);
  const [showToolOptions, setShowToolOptions] = useState(true);

  // Active style defaults
  const [strokeColor, setStrokeColor] = useState<string>(CAD_COLOR_SWATCHES[0].hex);
  const [lineWeight, setLineWeight] = useState<number>(2);
  const [wallThickness, setWallThickness] = useState<CadWallThickness>(0.2);
  const [colWidth, setColWidth] = useState<number>(0.3);
  const [colDepth, setColDepth] = useState<number>(0.6);
  const [colRotation, setColRotation] = useState<number>(0);
  const [openingKind, setOpeningKind] = useState<CadOpeningKind>('window');
  const [openingStyle, setOpeningStyle] = useState<CadOpeningStyle>('fixed');
  const [openingSubtype, setOpeningSubtype] = useState<CadOpeningSubtype>('aluminum');
  const [openingWidth, setOpeningWidth] = useState<number>(1.2);
  const [openingHeight, setOpeningHeight] = useState<number>(1.2);
  const [openingSill, setOpeningSill] = useState<number>(1.0);
  const [openingPreview, setOpeningPreview] = useState<CadOpeningPreview | null>(null);

  const [shapeFilled, setShapeFilled] = useState(false);
  const [rectAsWalls, setRectAsWalls] = useState(false);

  // Eraser state & synchronous drag-sweep refs
  const [eraseFilter, setEraseFilter] = useState<CadEraseFilter>('all');
  const [eraserSizePx, setEraserSizePx] = useState<number>(24);
  const [eraserCursor, setEraserCursor] = useState<{ x: number; y: number } | null>(null);
  const [eraseHover, setEraseHover] = useState<CadSelection>(null);
  const [confirmClearFloor, setConfirmClearFloor] = useState(false);
  const eraseDraggingRef = useRef(false);
  const eraseBatchPushedRef = useRef(false);
  const eraseCountRef = useRef(0);

  // Synchronous refs so fast drag-sweep erases never lose prior deletions
  const planRef = useRef<CadFloorPlan>(plan);
  planRef.current = plan;
  const activeBlockRef = useRef<Block | undefined>(activeBlock);
  activeBlockRef.current = activeBlock;
  const activeFloorRef = useRef<Floor | undefined>(activeFloor);
  activeFloorRef.current = activeFloor;

  // Selection, Undo/Redo
  const [selection, setSelection] = useState<CadSelection>(null);
  const [past, setPast] = useState<CadFloorPlan[]>([]);
  const [future, setFuture] = useState<CadFloorPlan[]>([]);

  // Modals & Drawers
  const [exportOpen, setExportOpen] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [matchOpen, setMatchOpen] = useState(false);
  const [addFloorOpen, setAddFloorOpen] = useState(false);
  const [boqOpen, setBoqOpen] = useState(false);
  const [pendingLength, setPendingLength] = useState<PendingLengthCommit | null>(null);
  const [pendingRoom, setPendingRoom] = useState<{
    candidate: DetectedRoomCandidate;
    code: string;
  } | null>(null);

  // Canvas & Viewport refs
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 800, height: 500 });
  const [viewport, setViewport] = useState<CadViewport>({ offsetX: 400, offsetY: 250, zoom: 56 });
  const [draft, setDraft] = useState<CadDraftOverlay | null>(null);
  const [snap, setSnap] = useState<SnapResult | null>(null);

  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const panOriginRef = useRef<{
    sx: number;
    sy: number;
    offsetX: number;
    offsetY: number;
  } | null>(null);
  const pinchOriginRef = useRef<{
    dist: number;
    midX: number;
    midY: number;
    zoom: number;
    worldMid: CadPoint;
  } | null>(null);
  const draftStartRef = useRef<CadPoint | null>(null);

  const selectTool = useCallback((next: CadTool) => {
    setTool(next);
    if (next !== 'select') setSelection(null);
    if (next !== 'wall' && next !== 'sketch') setChainAnchor(null);
    setEraseHover(null);
    setEraserCursor(null);
    setOpeningPreview(null);
    setConfirmClearFloor(false);
    setDraft(null);
    setSnap(null);
    draftStartRef.current = null;
  }, []);

  // Reset history & fit viewport when switching floor
  const floorKey = `${activeBlock?.id ?? ''}:${activeFloor?.id ?? ''}`;
  const prevFloorKeyRef = useRef<string>('');
  useEffect(() => {
    if (!activeFloor || floorKey === prevFloorKeyRef.current) return;
    prevFloorKeyRef.current = floorKey;
    setPast([]);
    setFuture([]);
    setSelection(null);
    setDraft(null);
    setSnap(null);
    setChainAnchor(null);
    setEraseHover(null);
    setEraserCursor(null);
    setOpeningPreview(null);
    setConfirmClearFloor(false);
    setPendingLength(null);
    setPendingRoom(null);
    if (canvasSize.width > 100 && canvasSize.height > 100) {
      setViewport(fitViewportToPlan(plan, canvasSize.width, canvasSize.height, 76));
    }
  }, [floorKey, activeFloor, canvasSize.width, canvasSize.height, plan]);

  // Observe container resize
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setCanvasSize({ width: Math.floor(rect.width), height: Math.floor(rect.height) });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Render canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    canvas.width = Math.max(1, Math.floor(canvasSize.width * dpr));
    canvas.height = Math.max(1, Math.floor(canvasSize.height * dpr));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderCadPlan(ctx, canvasSize.width, canvasSize.height, plan, viewport, {
      theme: 'dark',
      showGrid,
      selection,
      eraseHover,
      openingPreview,
      chainAnchor,
      eraserCursor: tool === 'erase' && eraserCursor ? { ...eraserCursor, radiusPx: eraserSizePx } : null,
      draft,
      snap,
    });
  }, [
    canvasSize,
    plan,
    viewport,
    showGrid,
    selection,
    eraseHover,
    openingPreview,
    chainAnchor,
    eraserCursor,
    eraserSizePx,
    tool,
    draft,
    snap,
  ]);

  // Mutate active floor helper
  const updateActiveFloor = useCallback(
    (updater: (floor: Floor) => Floor) => {
      if (!activeBlock || !activeFloor) return;
      const nextFloors = activeBlock.floors.map((f) =>
        f.id === activeFloor.id ? updater(f) : f
      );
      onUpdateBlock({
        ...activeBlock,
        floors: nextFloors,
        updatedAt: new Date().toISOString(),
      });
    },
    [activeBlock, activeFloor, onUpdateBlock]
  );

  // Commit CAD plan with Undo history + mark matched floor modified
  const commitPlan = useCallback(
    (nextPlan: CadFloorPlan, pushHistory = true) => {
      if (pushHistory) {
        setPast((prev) => [...prev.slice(-39), plan]);
        setFuture([]);
      }
      const stamped: CadFloorPlan = {
        ...nextPlan,
        includeInBoq: nextPlan.includeInBoq ?? true,
        updatedAt: new Date().toISOString(),
      };
      updateActiveFloor((f) => markFloorModified({ ...f, cadPlan: stamped }));
    },
    [plan, updateActiveFloor]
  );

  const handleUndo = useCallback(() => {
    if (past.length === 0) return;
    const previous = past[past.length - 1];
    setPast((p) => p.slice(0, -1));
    setFuture((f) => [plan, ...f.slice(0, 39)]);
    setSelection(null);
    updateActiveFloor((fl) => markFloorModified({ ...fl, cadPlan: previous }));
  }, [past, plan, updateActiveFloor]);

  const handleRedo = useCallback(() => {
    if (future.length === 0) return;
    const next = future[0];
    setFuture((f) => f.slice(1));
    setPast((p) => [...p.slice(-39), plan]);
    setSelection(null);
    updateActiveFloor((fl) => markFloorModified({ ...fl, cadPlan: next }));
  }, [future, plan, updateActiveFloor]);

  // Delete currently selected element
  const deleteSelection = useCallback(() => {
    if (!selection) return;
    const { nextPlan, removed } = removeTargetFromPlan(plan, selection);
    if (removed) commitPlan(nextPlan);
    setSelection(null);
  }, [commitPlan, plan, selection]);

  // Keyboard shortcuts on tablet/desktop
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selection) {
          e.preventDefault();
          deleteSelection();
        }
      } else if (e.key === 'Escape') {
        setDraft(null);
        setSelection(null);
        setChainAnchor(null);
        setConfirmClearFloor(false);
        draftStartRef.current = null;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [deleteSelection, handleUndo, handleRedo, selection]);

  const getLocalPoint = (clientX: number, clientY: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return { x: clientX - rect.left, y: clientY - rect.top };
  };

  // Detect if a newly drawn wall closed a brand-new untagged room
  const maybePromptNewlyClosedRoom = useCallback(
    (nextPlan: CadFloorPlan) => {
      const candidates = detectAllClosedRooms(nextPlan.walls);
      const untagged = candidates.find((cand) => {
        const center = { x: cand.labelX, y: cand.labelY };
        return !nextPlan.rooms.some((r) => pointInPolygon(center, r.polygon));
      });
      if (untagged) {
        setPendingRoom({
          candidate: untagged,
          code: nextRoomCode(nextPlan.rooms),
        });
      }
    },
    []
  );

  // Finalize wall / sketch / dimension after drag or quick length modal
  const finalizeSegment = useCallback(
    (mode: 'wall' | 'sketch' | 'dimension', start: CadPoint, end: CadPoint) => {
      const len = dist(start, end);
      if (len < 0.05) return;
      const sx = roundCad(start.x);
      const sy = roundCad(start.y);
      const ex = roundCad(end.x);
      const ey = roundCad(end.y);

      if (mode === 'wall') {
        const newWall: CadWall = {
          id: createCadId('wall'),
          x1: sx,
          y1: sy,
          x2: ex,
          y2: ey,
          thickness: wallThickness,
          height: getFloorHeight(activeFloor),
          color: strokeColor,
          lineWeight,
          openings: [],
          includePlaster: true,
          includePaint: true,
        };
        const nextPlan: CadFloorPlan = { ...plan, walls: [...plan.walls, newWall] };
        commitPlan(nextPlan);
        setSelection({ kind: 'wall', id: newWall.id });
        if (chainMode) setChainAnchor({ x: ex, y: ey });
        maybePromptNewlyClosedRoom(nextPlan);
      } else if (mode === 'sketch') {
        const newLine: CadSketchLine = {
          id: createCadId('line'),
          x1: sx,
          y1: sy,
          x2: ex,
          y2: ey,
          color: strokeColor,
          lineWeight,
        };
        const nextPlan: CadFloorPlan = { ...plan, sketchLines: [...plan.sketchLines, newLine] };
        commitPlan(nextPlan);
        setSelection({ kind: 'sketch', id: newLine.id });
        if (chainMode) setChainAnchor({ x: ex, y: ey });
      } else {
        const newDim: CadDimension = {
          id: createCadId('dim'),
          x1: sx,
          y1: sy,
          x2: ex,
          y2: ey,
          offset: 0.45,
          color: '#34d399',
          lineWeight: 1.5,
        };
        const nextPlan: CadFloorPlan = { ...plan, dimensions: [...plan.dimensions, newDim] };
        commitPlan(nextPlan);
        setSelection({ kind: 'dimension', id: newDim.id });
      }
    },
    [
      activeFloor,
      chainMode,
      commitPlan,
      lineWeight,
      maybePromptNewlyClosedRoom,
      plan,
      strokeColor,
      wallThickness,
    ]
  );

  // Hit-testing with optional erase filter against an arbitrary plan snapshot
  const hitTestPlan = useCallback(
    (
      worldPt: CadPoint,
      targetPlan: CadFloorPlan,
      filter: CadEraseFilter = 'all',
      tolPx = 18
    ): CadSelection => {
      const tol = Math.max(0.18, tolPx / viewport.zoom);
      const allow = (kind: Exclude<CadEraseFilter, 'all'>) => filter === 'all' || filter === kind;

      // 1. Openings
      if (allow('opening')) {
        for (const w of targetPlan.walls) {
          const len = wallLength(w);
          if (len < 0.05) continue;
          const proj = projectPointOnSegment(worldPt, { x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 });
          if (proj.distance <= Math.max(tol, w.thickness + 0.15)) {
            const along = proj.t * len;
            for (const op of w.openings) {
              if (Math.abs(along - op.offsetFromStart) <= op.width / 2 + 0.1) {
                return { kind: 'opening', wallId: w.id, id: op.id };
              }
            }
          }
        }
      }

      // 2. Columns
      if (allow('column')) {
        for (let i = targetPlan.columns.length - 1; i >= 0; i--) {
          if (isPointInColumn(worldPt, targetPlan.columns[i], tol * 0.5)) {
            return { kind: 'column', id: targetPlan.columns[i].id };
          }
        }
      }

      // 3. Walls
      if (allow('wall')) {
        for (let i = targetPlan.walls.length - 1; i >= 0; i--) {
          const w = targetPlan.walls[i];
          const d = pointToSegmentDist(worldPt, { x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 });
          if (d <= Math.max(tol, w.thickness / 2 + 0.12)) {
            return { kind: 'wall', id: w.id };
          }
        }
      }

      // 4. Dimensions
      if (allow('dimension')) {
        for (let i = targetPlan.dimensions.length - 1; i >= 0; i--) {
          const dm = targetPlan.dimensions[i];
          const len = Math.hypot(dm.x2 - dm.x1, dm.y2 - dm.y1) || 1;
          const nx = -(dm.y2 - dm.y1) / len;
          const ny = (dm.x2 - dm.x1) / len;
          const off = dm.offset || 0.45;
          const d = pointToSegmentDist(
            worldPt,
            { x: dm.x1 + nx * off, y: dm.y1 + ny * off },
            { x: dm.x2 + nx * off, y: dm.y2 + ny * off }
          );
          if (d <= tol) return { kind: 'dimension', id: dm.id };
        }
      }

      // 5. Sketch lines
      if (allow('sketch')) {
        for (let i = targetPlan.sketchLines.length - 1; i >= 0; i--) {
          const sl = targetPlan.sketchLines[i];
          if (pointToSegmentDist(worldPt, { x: sl.x1, y: sl.y1 }, { x: sl.x2, y: sl.y2 }) <= tol) {
            return { kind: 'sketch', id: sl.id };
          }
        }
      }

      // 5b. Rectangles
      if (allow('rect')) {
        const rects = targetPlan.rectangles ?? [];
        for (let i = rects.length - 1; i >= 0; i--) {
          const r = rects[i];
          const p0 = { x: r.x, y: r.y };
          const p1 = { x: r.x + r.width, y: r.y };
          const p2 = { x: r.x + r.width, y: r.y + r.height };
          const p3 = { x: r.x, y: r.y + r.height };
          if (r.filled) {
            if (
              worldPt.x >= r.x - tol &&
              worldPt.x <= r.x + r.width + tol &&
              worldPt.y >= r.y - tol &&
              worldPt.y <= r.y + r.height + tol
            ) {
              return { kind: 'rect', id: r.id };
            }
          } else {
            const minD = Math.min(
              pointToSegmentDist(worldPt, p0, p1),
              pointToSegmentDist(worldPt, p1, p2),
              pointToSegmentDist(worldPt, p2, p3),
              pointToSegmentDist(worldPt, p3, p0)
            );
            if (minD <= tol) return { kind: 'rect', id: r.id };
          }
        }
      }

      // 5c. Circles
      if (allow('circle')) {
        const circles = targetPlan.circles ?? [];
        for (let i = circles.length - 1; i >= 0; i--) {
          const c = circles[i];
          const dc = Math.hypot(worldPt.x - c.cx, worldPt.y - c.cy);
          if (c.filled ? dc <= c.radius + tol : Math.abs(dc - c.radius) <= tol) {
            return { kind: 'circle', id: c.id };
          }
        }
      }

      // 6. Rooms (smallest first)
      if (allow('room')) {
        const sortedRooms = [...targetPlan.rooms].sort((a, b) => a.area - b.area);
        for (const r of sortedRooms) {
          if (pointInPolygon(worldPt, r.polygon)) {
            return { kind: 'room', id: r.id };
          }
        }
      }

      return null;
    },
    [viewport.zoom]
  );

  // Synchronous erase helper (batches an entire drag-sweep into 1 Undo step)
  const eraseAtPoint = useCallback(
    (worldPt: CadPoint) => {
      const currentPlan = planRef.current;
      const hit = hitTestPlan(worldPt, currentPlan, eraseFilter, eraserSizePx);
      if (!hit) return;
      const { nextPlan, removed } = removeTargetFromPlan(currentPlan, hit);
      if (!removed) return;

      const blk = activeBlockRef.current;
      const fl = activeFloorRef.current;
      if (!blk || !fl) return;

      if (!eraseBatchPushedRef.current) {
        eraseBatchPushedRef.current = true;
        setPast((prev) => [...prev.slice(-39), currentPlan]);
        setFuture([]);
      }
      eraseCountRef.current += 1;
      const stamped: CadFloorPlan = {
        ...nextPlan,
        includeInBoq: nextPlan.includeInBoq ?? true,
        updatedAt: new Date().toISOString(),
      };
      planRef.current = stamped;
      const nextBlock: Block = {
        ...blk,
        floors: blk.floors.map((f) =>
          f.id === fl.id ? markFloorModified({ ...f, cadPlan: stamped }) : f
        ),
        updatedAt: new Date().toISOString(),
      };
      activeBlockRef.current = nextBlock;
      onUpdateBlock(nextBlock);
      setEraseHover(null);
    },
    [eraseFilter, eraserSizePx, hitTestPlan, onUpdateBlock]
  );

  // Compute snapped opening preview & live distances to both wall corners
  const computeOpeningPlacement = useCallback(
    (rawWorld: CadPoint): CadOpeningPreview | null => {
      let nearestWall: CadWall | null = null;
      let nearestDist = Math.max(0.55, 36 / viewport.zoom);
      let nearestOffset = 0;

      for (const w of plan.walls) {
        const len = wallLength(w);
        if (len < 0.3) continue;
        const proj = projectPointOnSegment(rawWorld, { x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 });
        if (proj.distance < nearestDist) {
          nearestDist = proj.distance;
          nearestWall = w;
          nearestOffset = proj.t * len;
        }
      }
      if (!nearestWall) return null;

      const len = wallLength(nearestWall);
      const safeW = Math.min(Math.max(0.3, openingWidth), Math.max(0.3, len - 0.1));
      let offset = nearestOffset;
      if (
        snapSettings.enabled &&
        snapSettings.midpoint &&
        Math.abs(offset - len / 2) <= Math.max(0.08, 12 / viewport.zoom)
      ) {
        offset = len / 2;
      } else {
        offset = Math.round(offset * 20) / 20;
      }
      const clampedOffset = Math.max(safeW / 2 + 0.05, Math.min(len - safeW / 2 - 0.05, offset));
      const nx = -(nearestWall.y2 - nearestWall.y1) / len;
      const ny = (nearestWall.x2 - nearestWall.x1) / len;
      const signedSide = (rawWorld.x - nearestWall.x1) * nx + (rawWorld.y - nearestWall.y1) * ny;
      const swingDir: 1 | -1 = signedSide < -0.04 ? -1 : 1;

      const opening: CadOpening = {
        id: 'preview',
        kind: openingKind,
        style: openingStyle,
        subtype: openingSubtype,
        offsetFromStart: roundCad(clampedOffset),
        width: roundCad2(safeW),
        height: roundCad2(Math.max(0.3, openingHeight)),
        sillHeight: openingKind === 'window' ? roundCad2(Math.max(0, openingSill)) : 0,
        swingDir,
        hingeSide: 1,
      };
      return {
        wall: nearestWall,
        opening,
        distStart: roundCad2(Math.max(0, clampedOffset - safeW / 2)),
        distEnd: roundCad2(Math.max(0, len - (clampedOffset + safeW / 2))),
      };
    },
    [
      openingHeight,
      openingKind,
      openingSill,
      openingStyle,
      openingSubtype,
      openingWidth,
      plan.walls,
      snapSettings.enabled,
      snapSettings.midpoint,
      viewport.zoom,
    ]
  );

  // Resolve end point using OSNAP + Polar Angle Tracking
  const resolveSegmentEnd = useCallback(
    (start: CadPoint, rawWorld: CadPoint) => {
      const directSnap = findSnapPoint(rawWorld, plan, viewport.zoom, snapSettings, {
        fromPoint: start,
      });
      if (directSnap && directSnap.kind !== 'grid' && directSnap.kind !== 'tracking') {
        return { endPt: directSnap.point, snapHit: directSnap };
      }
      const polarPt = applyPolarLock(start, rawWorld, polarStep);
      const polarSnap = findSnapPoint(polarPt, plan, viewport.zoom, snapSettings, {
        fromPoint: start,
      });
      if (!polarSnap) {
        return { endPt: { x: roundCad(polarPt.x), y: roundCad(polarPt.y) }, snapHit: null };
      }
      if (polarSnap.kind === 'grid') {
        const lockedGrid = applyPolarLock(start, polarSnap.point, polarStep);
        return {
          endPt: { x: roundCad(lockedGrid.x), y: roundCad(lockedGrid.y) },
          snapHit: { ...polarSnap, point: { x: roundCad(lockedGrid.x), y: roundCad(lockedGrid.y) } },
        };
      }
      return { endPt: polarSnap.point, snapHit: polarSnap };
    },
    [plan, polarStep, snapSettings, viewport.zoom]
  );

  // Pointer events
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const local = getLocalPoint(e.clientX, e.clientY);
    e.currentTarget.setPointerCapture(e.pointerId);
    activePointersRef.current.set(e.pointerId, local);

    // Two-finger pinch zoom / pan
    if (activePointersRef.current.size === 2) {
      const pts = Array.from(activePointersRef.current.values());
      const d = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      pinchOriginRef.current = {
        dist: Math.max(10, d),
        midX,
        midY,
        zoom: viewport.zoom,
        worldMid: screenToWorld(midX, midY, viewport),
      };
      draftStartRef.current = null;
      panOriginRef.current = null;
      eraseDraggingRef.current = false;
      setDraft(null);
      return;
    }

    if (tool === 'pan' || e.button === 1 || e.button === 2) {
      panOriginRef.current = {
        sx: local.x,
        sy: local.y,
        offsetX: viewport.offsetX,
        offsetY: viewport.offsetY,
      };
      return;
    }

    const rawWorld = screenToWorld(local.x, local.y, viewport);

    if (tool === 'erase') {
      eraseDraggingRef.current = true;
      eraseBatchPushedRef.current = false;
      eraseCountRef.current = 0;
      setEraserCursor(local);
      setSelection(null);
      eraseAtPoint(rawWorld);
      return;
    }

    const snapHit = findSnapPoint(rawWorld, plan, viewport.zoom, snapSettings, {
      fromPoint: chainMode ? chainAnchor : null,
    });
    const worldPt = snapHit ? snapHit.point : { x: roundCad(rawWorld.x), y: roundCad(rawWorld.y) };
    setSnap(snapHit);

    if (tool === 'select') {
      const hit = hitTestPlan(rawWorld, plan, 'all');
      setSelection(hit);
      if (!hit) {
        panOriginRef.current = {
          sx: local.x,
          sy: local.y,
          offsetX: viewport.offsetX,
          offsetY: viewport.offsetY,
        };
      }
      return;
    }

    if (tool === 'column') {
      const newCol: CadColumn = {
        id: createCadId('col'),
        x: worldPt.x,
        y: worldPt.y,
        width: colWidth,
        depth: colDepth,
        height: getFloorHeight(activeFloor),
        rotationDeg: colRotation,
        color: '#f87171',
        lineWeight: 2,
        label: `عمود C${plan.columns.length + 1}`,
      };
      commitPlan({ ...plan, columns: [...plan.columns, newCol] });
      setSelection({ kind: 'column', id: newCol.id });
      onNotify(
        `تم وضع ${newCol.label} (${Math.round(colWidth * 100)}×${Math.round(colDepth * 100)} سم)`
      );
      return;
    }

    if (tool === 'opening') {
      const placement = computeOpeningPlacement(rawWorld);
      if (!placement) {
        onNotify('انقر مباشرة فوق أحد الجدران لإضافة شباك أو باب');
        return;
      }
      const newOp: CadOpening = {
        ...placement.opening,
        id: createCadId('op'),
      };
      const nextWalls = plan.walls.map((w) =>
        w.id === placement.wall.id ? { ...w, openings: [...w.openings, newOp] } : w
      );
      commitPlan({ ...plan, walls: nextWalls });
      setSelection({ kind: 'opening', wallId: placement.wall.id, id: newOp.id });
      setOpeningPreview(null);
      onNotify(
        `تمت إضافة ${getCadOpeningLabel(newOp.kind, newOp.subtype)} — ${getCadOpeningStyleLabel(
          newOp.kind,
          newOp.style
        )} (${newOp.width.toFixed(2)}×${newOp.height.toFixed(2)} م)`
      );
      return;
    }

    if (tool === 'room') {
      const existing = plan.rooms.find((r) => pointInPolygon(rawWorld, r.polygon));
      if (existing) {
        setSelection({ kind: 'room', id: existing.id });
        setTool('select');
        return;
      }
      const cand = detectEnclosedRoomAtPoint(rawWorld, plan.walls);
      if (!cand) {
        onNotify('يرجى إغلاق الحيز بالجدران أولاً أو التأكد من تلاقي الزوايا');
        return;
      }
      setPendingRoom({ candidate: cand, code: nextRoomCode(plan.rooms) });
      return;
    }

    // Wall / Sketch / Dimension / Rectangle / Circle drag start
    draftStartRef.current = worldPt;
    setDraft({
      kind: tool,
      start: worldPt,
      end: worldPt,
      thickness: wallThickness,
      filled: shapeFilled,
      color: strokeColor,
      lineWeight,
    });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const local = getLocalPoint(e.clientX, e.clientY);
    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, local);
    }

    if (activePointersRef.current.size === 2 && pinchOriginRef.current) {
      const pts = Array.from(activePointersRef.current.values());
      const d = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      const scale = d / pinchOriginRef.current.dist;
      const nextZoom = Math.max(14, Math.min(260, pinchOriginRef.current.zoom * scale));
      const wm = pinchOriginRef.current.worldMid;
      setViewport({
        zoom: nextZoom,
        offsetX: midX - wm.x * nextZoom,
        offsetY: midY + wm.y * nextZoom,
      });
      return;
    }

    if (panOriginRef.current) {
      setViewport((prev) => ({
        ...prev,
        offsetX: panOriginRef.current!.offsetX + (local.x - panOriginRef.current!.sx),
        offsetY: panOriginRef.current!.offsetY + (local.y - panOriginRef.current!.sy),
      }));
      return;
    }

    const rawWorld = screenToWorld(local.x, local.y, viewport);

    if (tool === 'erase') {
      setEraserCursor(local);
      if (eraseDraggingRef.current) {
        eraseAtPoint(rawWorld);
      } else {
        setEraseHover(hitTestPlan(rawWorld, plan, eraseFilter, eraserSizePx));
      }
      return;
    }

    if (tool === 'opening') {
      setOpeningPreview(computeOpeningPlacement(rawWorld));
      if (snap !== null) setSnap(null);
      return;
    }

    if (draftStartRef.current && (tool === 'rect' || tool === 'circle')) {
      const snapHit = findSnapPoint(rawWorld, plan, viewport.zoom, snapSettings, {
        fromPoint: draftStartRef.current,
      });
      const endPt = snapHit ? snapHit.point : { x: roundCad(rawWorld.x), y: roundCad(rawWorld.y) };
      setSnap(snapHit);
      setDraft({
        kind: tool,
        start: draftStartRef.current,
        end: endPt,
        filled: shapeFilled,
        color: strokeColor,
        lineWeight,
      });
    } else if (
      draftStartRef.current &&
      (tool === 'wall' || tool === 'sketch' || tool === 'dimension')
    ) {
      const { endPt, snapHit } = resolveSegmentEnd(draftStartRef.current, rawWorld);
      setSnap(snapHit);
      setDraft({
        kind: tool,
        start: draftStartRef.current,
        end: { x: roundCad(endPt.x), y: roundCad(endPt.y) },
        thickness: wallThickness,
        color: strokeColor,
        lineWeight,
      });
    } else if (
      chainMode &&
      chainAnchor &&
      e.pointerType === 'mouse' &&
      (tool === 'wall' || tool === 'sketch')
    ) {
      const { endPt, snapHit } = resolveSegmentEnd(chainAnchor, rawWorld);
      setSnap(snapHit);
      setDraft({
        kind: tool,
        start: chainAnchor,
        end: { x: roundCad(endPt.x), y: roundCad(endPt.y) },
        thickness: wallThickness,
        color: strokeColor,
        lineWeight,
      });
    } else if (
      tool === 'wall' ||
      tool === 'column' ||
      tool === 'sketch' ||
      tool === 'rect' ||
      tool === 'circle' ||
      tool === 'dimension'
    ) {
      const snapHit = findSnapPoint(rawWorld, plan, viewport.zoom, snapSettings, {
        fromPoint: chainMode ? chainAnchor : null,
      });
      setSnap(snapHit);
    } else if (snap !== null) {
      setSnap(null);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (activePointersRef.current.size < 2) {
      pinchOriginRef.current = null;
    }
    if (panOriginRef.current) {
      panOriginRef.current = null;
      return;
    }
    if (eraseDraggingRef.current) {
      eraseDraggingRef.current = false;
      eraseBatchPushedRef.current = false;
      if (e.pointerType === 'touch') setEraserCursor(null);
      const count = eraseCountRef.current;
      eraseCountRef.current = 0;
      if (count > 1) {
        onNotify(`تم مسح ${count} عناصر (يمكنك التراجع بنقرة واحدة)`);
      }
      return;
    }

    if (draftStartRef.current && draft) {
      let start = draftStartRef.current;
      let end = draft.end;
      const kind = draft.kind;
      let len = dist(start, end);
      draftStartRef.current = null;
      setDraft(null);
      setSnap(null);

      if (kind === 'rect') {
        const rx = roundCad(Math.min(start.x, end.x));
        const ry = roundCad(Math.min(start.y, end.y));
        const rw = roundCad2(Math.abs(end.x - start.x));
        const rh = roundCad2(Math.abs(end.y - start.y));
        if (rw >= 0.05 && rh >= 0.05) {
          if (rectAsWalls) {
            const h = getFloorHeight(activeFloor);
            const mk = (x1: number, y1: number, x2: number, y2: number): CadWall => ({
              id: createCadId('wall'),
              x1,
              y1,
              x2,
              y2,
              thickness: wallThickness,
              height: h,
              color: strokeColor,
              lineWeight,
              openings: [],
              includePlaster: true,
              includePaint: true,
            });
            const newWalls = [
              mk(rx, ry, roundCad(rx + rw), ry),
              mk(roundCad(rx + rw), ry, roundCad(rx + rw), roundCad(ry + rh)),
              mk(roundCad(rx + rw), roundCad(ry + rh), rx, roundCad(ry + rh)),
              mk(rx, roundCad(ry + rh), rx, ry),
            ];
            const nextPlan: CadFloorPlan = { ...plan, walls: [...plan.walls, ...newWalls] };
            commitPlan(nextPlan);
            setSelection({ kind: 'wall', id: newWalls[0].id });
            maybePromptNewlyClosedRoom(nextPlan);
          } else {
            const newRect: CadRectangle = {
              id: createCadId('rect'),
              x: rx,
              y: ry,
              width: rw,
              height: rh,
              color: strokeColor,
              lineWeight,
              filled: shapeFilled,
            };
            commitPlan({ ...plan, rectangles: [...(plan.rectangles ?? []), newRect] });
            setSelection({ kind: 'rect', id: newRect.id });
          }
        }
        return;
      }

      if (kind === 'circle') {
        const radius = roundCad2(len);
        if (radius >= 0.05) {
          const newCircle: CadCircle = {
            id: createCadId('circ'),
            cx: roundCad(start.x),
            cy: roundCad(start.y),
            radius,
            color: strokeColor,
            lineWeight,
            filled: shapeFilled,
          };
          commitPlan({ ...plan, circles: [...(plan.circles ?? []), newCircle] });
          setSelection({ kind: 'circle', id: newCircle.id });
        }
        return;
      }

      // In chain mode, a quick tap extends directly from the active chain anchor
      if (len < 0.15 && chainMode && chainAnchor && (kind === 'wall' || kind === 'sketch')) {
        const local = getLocalPoint(e.clientX, e.clientY);
        const rawWorld = screenToWorld(local.x, local.y, viewport);
        const { endPt } = resolveSegmentEnd(chainAnchor, rawWorld);
        start = chainAnchor;
        end = endPt;
        len = dist(start, end);
      }

      if (len >= 0.15) {
        if (autoNumericInput) {
          setPendingLength({
            mode: kind,
            start,
            dirX: (end.x - start.x) / len,
            dirY: (end.y - start.y) / len,
            initialLength: roundCad2(len),
          });
        } else {
          finalizeSegment(kind, start, end);
        }
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const local = getLocalPoint(e.clientX, e.clientY);
    const before = screenToWorld(local.x, local.y, viewport);
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    const nextZoom = Math.max(14, Math.min(260, viewport.zoom * factor));
    setViewport({
      zoom: nextZoom,
      offsetX: local.x - before.x * nextZoom,
      offsetY: local.y + before.y * nextZoom,
    });
  };

  // Zoom controls
  const zoomBy = (factor: number) => {
    const cx = canvasSize.width / 2;
    const cy = canvasSize.height / 2;
    const before = screenToWorld(cx, cy, viewport);
    const nextZoom = Math.max(14, Math.min(260, viewport.zoom * factor));
    setViewport({
      zoom: nextZoom,
      offsetX: cx - before.x * nextZoom,
      offsetY: cy + before.y * nextZoom,
    });
  };

  const handleFit = () => {
    setViewport(fitViewportToPlan(plan, canvasSize.width, canvasSize.height, 76));
  };

  // Auto-detect all untagged rooms at once
  const handleAutoDetectAllRooms = () => {
    const candidates = detectAllClosedRooms(plan.walls);
    if (candidates.length === 0) {
      onNotify('لم يتم العثور على فراغات مغلقة بالجدران بعد');
      return;
    }
    const nextRooms = [...plan.rooms];
    let added = 0;
    for (const cand of candidates) {
      const center = { x: cand.labelX, y: cand.labelY };
      if (nextRooms.some((r) => pointInPolygon(center, r.polygon))) continue;
      const code = nextRoomCode(nextRooms);
      const preset = CAD_ROOM_FUNCTIONS[added % CAD_ROOM_FUNCTIONS.length];
      nextRooms.push({
        id: createCadId('room'),
        code,
        label: 'غير مسمى',
        functionKey: 'custom',
        polygon: cand.polygon,
        area: cand.area,
        perimeter: cand.perimeter,
        wallIds: cand.wallIds,
        openingIds: cand.openingIds,
        color: preset.color,
        labelX: cand.labelX,
        labelY: cand.labelY,
      });
      added++;
    }
    if (added === 0) {
      onNotify('جميع الفراغات المغلقة مرقّمة مسبقاً');
      return;
    }
    commitPlan({ ...plan, rooms: nextRooms });
    onNotify(`تم ترقيم ${added} فراغ تلقائياً — انقر على أي فراغ لتسميته`);
  };

  // Quick erase helpers (all sketch lines / full floor clear)
  const handleClearSketchLines = () => {
    if (plan.sketchLines.length === 0) return;
    commitPlan({ ...plan, sketchLines: [] });
    if (selection?.kind === 'sketch') setSelection(null);
    onNotify('تم مسح جميع الخطوط الحرة');
  };

  const handleClearShapes = () => {
    const rLen = plan.rectangles?.length ?? 0;
    const cLen = plan.circles?.length ?? 0;
    if (rLen === 0 && cLen === 0) return;
    commitPlan({ ...plan, rectangles: [], circles: [] });
    if (selection?.kind === 'rect' || selection?.kind === 'circle') setSelection(null);
    onNotify('تم مسح جميع المستطيلات والدوائر');
  };

  const handleClearFloor = () => {
    commitPlan(createEmptyCadFloorPlan(plan.includeInBoq !== false));
    setSelection(null);
    setChainAnchor(null);
    setConfirmClearFloor(false);
    onNotify('تم تنظيف رسم الطابق بالكامل (يمكنك التراجع)');
  };

  // Floor operations
  const handleAddFloor = (name: string, height: number) => {
    if (!activeBlock) return;
    const newFloor: Floor = {
      id: createCadId('fl'),
      name,
      height,
      cadPlan: createEmptyCadFloorPlan(true),
      spaces: [],
      photos: [],
    };
    onUpdateBlock({
      ...activeBlock,
      floors: [...activeBlock.floors, newFloor],
      updatedAt: new Date().toISOString(),
    });
    setSelectedFloorId(newFloor.id);
    onNotify(`تمت إضافة الطابق: ${name} (ارتفاع ${height} م)`);
  };

  const handleApplyFloorMatch = (params: {
    sourceFloor: Floor;
    mode: 'replace_current' | 'create_new';
    newFloorName?: string;
    copySpaces: boolean;
  }) => {
    if (!activeBlock || !activeFloor) return;
    if (params.mode === 'replace_current') {
      const matched = cloneFloorToTarget(params.sourceFloor, activeFloor, {
        copySpaces: params.copySpaces,
        copyCad: true,
      });
      updateActiveFloor(() => matched);
      setPast([]);
      setFuture([]);
      setSelection(null);
      onNotify(`تمت مطابقة (${activeFloor.name}) مع (${params.sourceFloor.name})`);
    } else {
      const blank: Floor = {
        id: createCadId('fl'),
        name: params.newFloorName || `مطابق - ${params.sourceFloor.name}`,
        spaces: [],
        photos: [],
      };
      const matched = cloneFloorToTarget(params.sourceFloor, blank, {
        copySpaces: params.copySpaces,
        copyCad: true,
      });
      onUpdateBlock({
        ...activeBlock,
        floors: [...activeBlock.floors, matched],
        updatedAt: new Date().toISOString(),
      });
      setSelectedFloorId(matched.id);
      onNotify(`تم إنشاء الطابق (${matched.name}) مطابقاً لـ (${params.sourceFloor.name})`);
    }
  };

  // Exporters
  const handleExportPng = async (bg: 'dark' | 'light') => {
    if (!activeBlock || !activeFloor) return;
    try {
      setExportBusy(true);
      await exportCadFloorToPng({
        projectName: project.name,
        buildingName: activeBlock.name,
        floor: activeFloor,
        background: bg,
        ownerSignature,
      });
      onNotify('تم حفظ صورة المخطط بدقة عالية (PNG)');
      setExportOpen(false);
    } catch {
      onNotify('تعذر تصدير الصورة، حاول مرة أخرى');
    } finally {
      setExportBusy(false);
    }
  };

  const handleExportDxf = async (unit: DxfUnit) => {
    if (!activeBlock || !activeFloor) return;
    try {
      setExportBusy(true);
      await exportCadFloorToDxf({
        projectName: project.name,
        buildingName: activeBlock.name,
        floor: activeFloor,
        unit,
        ownerSignature,
      });
      onNotify(`تم تصدير ملف AutoCAD (.dxf) بوحدة ${unit === 'cm' ? 'السنتيمتر' : 'المتر'}`);
      setExportOpen(false);
    } catch {
      onNotify('تعذر تصدير ملف DXF، حاول مرة أخرى');
    } finally {
      setExportBusy(false);
    }
  };

  const boqSummary = useMemo(() => {
    if (!activeBlock || !activeFloor) return computeCadFloorQuantities('', { id: '', name: '', spaces: [] });
    return computeCadFloorQuantities(activeBlock.name, activeFloor, plan);
  }, [activeBlock, activeFloor, plan]);

  // Empty project fallback (no buildings yet)
  if (!activeBlock || !activeFloor) {
    return (
      <div className="flex min-h-[60dvh] flex-col items-center justify-center gap-4 p-6 text-center">
        <Building2 className="h-12 w-12 text-cyan-400" />
        <h2 className="text-base font-bold text-slate-100">أضف بناءً للبدء بالرسم الهندسي</h2>
        <button
          type="button"
          onClick={() => {
            const newId = onAddBlock('بناء 1');
            if (typeof newId === 'string') setSelectedBlockId(newId);
          }}
          className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-emerald-600 px-5 text-sm font-bold text-white"
        >
          <Plus className="h-4 w-4" />
          <span>إنشاء بناء 1</span>
        </button>
      </div>
    );
  }

  const matchLabel = formatFloorMatchLabel(activeFloor);
  const selectedWall =
    selection?.kind === 'wall' ? plan.walls.find((w) => w.id === selection.id) : undefined;
  const selectedColumn =
    selection?.kind === 'column' ? plan.columns.find((c) => c.id === selection.id) : undefined;
  const selectedOpeningPair =
    selection?.kind === 'opening'
      ? (() => {
          const w = plan.walls.find((ww) => ww.id === selection.wallId);
          const o = w?.openings.find((oo) => oo.id === selection.id);
          return w && o ? { wall: w, opening: o } : undefined;
        })()
      : undefined;
  const selectedRoom =
    selection?.kind === 'room' ? plan.rooms.find((r) => r.id === selection.id) : undefined;
  const selectedDim =
    selection?.kind === 'dimension'
      ? plan.dimensions.find((d) => d.id === selection.id)
      : undefined;
  const selectedSketch =
    selection?.kind === 'sketch'
      ? plan.sketchLines.find((s) => s.id === selection.id)
      : undefined;
  const selectedRect =
    selection?.kind === 'rect'
      ? (plan.rectangles ?? []).find((r) => r.id === selection.id)
      : undefined;
  const selectedCircle =
    selection?.kind === 'circle'
      ? (plan.circles ?? []).find((c) => c.id === selection.id)
      : undefined;

  const hasAnyGeometry =
    plan.walls.length > 0 ||
    plan.columns.length > 0 ||
    plan.sketchLines.length > 0 ||
    (plan.rectangles?.length ?? 0) > 0 ||
    (plan.circles?.length ?? 0) > 0 ||
    plan.dimensions.length > 0;

  return (
    <section
      className="flex h-full min-h-0 flex-col overflow-hidden bg-[#0b0f19]"
      dir="rtl"
    >
      {/* Compact Top Building, Floor & Precision Strip */}
      <div className="shrink-0 border-b border-emerald-500/25 bg-[#111827] px-2.5 py-2 space-y-1.5">
        {/* Row 1: Building picker/rename + Quick Actions */}
        <div className="flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
          <div className="flex items-center gap-1.5 shrink-0">
            <Building2 className="h-4 w-4 text-emerald-400 shrink-0" />
            {editingBuilding ? (
              <form
                className="flex items-center gap-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  const trimmed = buildingNameDraft.trim();
                  if (trimmed) {
                    onUpdateBlock({ ...activeBlock, name: trimmed, updatedAt: new Date().toISOString() });
                  }
                  setEditingBuilding(false);
                }}
              >
                <input
                  type="text"
                  autoFocus
                  value={buildingNameDraft}
                  onChange={(e) => setBuildingNameDraft(e.target.value)}
                  onBlur={() => setEditingBuilding(false)}
                  className="h-8 w-32 rounded-lg border border-emerald-400 bg-[#0b0f19] px-2 text-xs font-bold text-slate-100 outline-none"
                />
              </form>
            ) : (
              <>
                <select
                  aria-label="اختيار البناء"
                  value={activeBlock.id}
                  onChange={(e) => {
                    const nextB = project.blocks.find((b) => b.id === e.target.value);
                    if (nextB) {
                      setSelectedBlockId(nextB.id);
                      setSelectedFloorId(nextB.floors[0]?.id ?? '');
                    }
                  }}
                  className="h-8 max-w-[140px] rounded-lg border border-slate-700 bg-[#0b0f19] px-2 text-xs font-bold text-slate-100 outline-none focus:border-emerald-400"
                >
                  {project.blocks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => {
                    setBuildingNameDraft(activeBlock.name);
                    setEditingBuilding(true);
                  }}
                  aria-label="تسمية البناء"
                  title="إعادة تسمية البناء"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 bg-[#0b0f19] text-slate-300 hover:border-emerald-400"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const nextNum = project.blocks.length + 1;
                    const createdId = onAddBlock(`بناء ${nextNum}`);
                    if (typeof createdId === 'string') setSelectedBlockId(createdId);
                  }}
                  aria-label="إضافة بناء جديد"
                  title="إضافة بناء جديد"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>

          {/* Precision & Action icons */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleUndo}
              disabled={past.length === 0}
              aria-label="تراجع"
              title="تراجع"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 bg-[#0b0f19] text-slate-200 disabled:opacity-35"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={future.length === 0}
              aria-label="إعادة"
              title="إعادة"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 bg-[#0b0f19] text-slate-200 disabled:opacity-35"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => selectTool(tool === 'erase' ? 'select' : 'erase')}
              aria-label="محاية"
              title="المحاية (مسح العناصر بالسحب)"
              className={`flex h-8 w-8 items-center justify-center rounded-lg border ${
                tool === 'erase'
                  ? 'border-rose-400 bg-rose-500/25 text-rose-200'
                  : 'border-slate-700 bg-[#0b0f19] text-rose-300/85 hover:border-rose-400/60'
              }`}
            >
              <Eraser className="h-3.5 w-3.5" />
            </button>
            <div className="inline-flex h-8 shrink-0 items-center">
              <button
                type="button"
                onClick={() => setSnapSettings((s) => ({ ...s, enabled: !s.enabled }))}
                title="تفعيل / إيقاف الالتقاط الذكي (OSNAP)"
                className={`inline-flex h-8 items-center gap-1 rounded-s-lg border border-e-0 px-2 text-[11px] font-bold ${
                  snapSettings.enabled
                    ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
                    : 'border-slate-700 bg-[#0b0f19] text-slate-400'
                }`}
              >
                <Magnet className="h-3.5 w-3.5" />
                <span className="font-num text-[10px]">SNAP</span>
              </button>
              <button
                type="button"
                onClick={() => setOsnapOpen(true)}
                aria-label="إعدادات OSNAP"
                title="خيارات الالتقاط الذكي (OSNAP)"
                className={`inline-flex h-8 w-6 items-center justify-center rounded-e-lg border text-[11px] font-bold ${
                  snapSettings.enabled
                    ? 'border-emerald-400/70 bg-emerald-500/12 text-emerald-200 hover:bg-emerald-500/25'
                    : 'border-slate-700 bg-[#0b0f19] text-slate-400 hover:text-slate-200'
                }`}
              >
                <ChevronDown className="h-3 w-3" />
              </button>
            </div>
            <button
              type="button"
              onClick={() =>
                setPolarStep((cur) => POLAR_CYCLE[(POLAR_CYCLE.indexOf(cur) + 1) % POLAR_CYCLE.length])
              }
              title="قفل الزوايا القطبية (Polar: 90° / 45° / 30° / حر)"
              className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-[11px] font-bold ${
                polarStep > 0
                  ? 'border-cyan-400/70 bg-cyan-500/20 text-cyan-200'
                  : 'border-slate-700 bg-[#0b0f19] text-slate-400'
              }`}
            >
              <Crosshair className="h-3.5 w-3.5" />
              <span className="font-num">{polarStep > 0 ? `${polarStep}°` : 'حر'}</span>
            </button>
            <button
              type="button"
              onClick={() => setBoqOpen(true)}
              title="كميات الرسم"
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2 text-[11px] font-bold text-amber-200"
            >
              <ClipboardList className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">الكميات</span>
            </button>
            <button
              type="button"
              onClick={() => setExportOpen(true)}
              title="تصدير PNG / DXF"
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-400/60 bg-emerald-600 px-2.5 text-[11px] font-bold text-white"
            >
              <Download className="h-3.5 w-3.5" />
              <span>تصدير</span>
            </button>
            <button
              type="button"
              onClick={onOpenQuickMeasure}
              title="القياس الحر"
              className="hidden sm:inline-flex h-8 items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-2.5 text-[11px] font-bold text-cyan-200"
            >
              <Ruler className="h-3.5 w-3.5" />
              <span>القياس الحر</span>
            </button>
          </div>
        </div>

        {/* Row 2: Floor tabs + Height + Match Floor */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {activeBlock.floors.map((fl) => {
            const isSel = fl.id === activeFloor.id;
            const isMatched = Boolean(fl.matchInfo);
            const isMod = Boolean(fl.matchInfo?.isModified);
            return (
              <button
                key={fl.id}
                type="button"
                onClick={() => setSelectedFloorId(fl.id)}
                className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold whitespace-nowrap ${
                  isSel
                    ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                    : 'border-slate-800 bg-[#0b0f19] text-slate-400'
                }`}
              >
                <span>{fl.name}</span>
                {isMatched && (
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${isMod ? 'bg-amber-400' : 'bg-emerald-400'}`}
                    title={formatFloorMatchLabel(fl)}
                  />
                )}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setAddFloorOpen(true)}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-dashed border-slate-600 px-2 text-[11px] font-bold text-slate-300"
          >
            <Plus className="h-3 w-3" />
            <span>طابق</span>
          </button>
          <button
            type="button"
            onClick={() => setMatchOpen(true)}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-cyan-500/45 bg-cyan-500/12 px-2 text-[11px] font-bold text-cyan-200"
          >
            <CopyPlus className="h-3.5 w-3.5" />
            <span>مطابقة طابق</span>
          </button>
          <label className="ms-auto inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-slate-800 bg-[#0b0f19] px-2 text-[11px] font-semibold text-slate-300">
            <span>ع:</span>
            <input
              type="text"
              inputMode="decimal"
              dir="ltr"
              aria-label="ارتفاع الطابق بالمتر"
              value={String(getFloorHeight(activeFloor))}
              onChange={(e) => {
                const v = parseFloat(e.target.value.replace(/[^0-9.,]/g, '').replace(',', '.'));
                if (Number.isFinite(v) && v >= 0.5 && v <= 25) {
                  updateActiveFloor((fl) => markFloorModified({ ...fl, height: roundCad2(v) }));
                }
              }}
              className="font-num w-10 bg-transparent text-center font-bold text-emerald-300 tabular-nums outline-none"
            />
            <span className="text-slate-500">م</span>
          </label>
        </div>

        {matchLabel && (
          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold">
            <span className={activeFloor.matchInfo?.isModified ? 'text-amber-300' : 'text-emerald-300'}>
              {matchLabel}
            </span>
            <span className="font-num text-slate-400 tabular-nums">
              {boqSummary.wallCount} جدار · {boqSummary.columnCount} عمود · {boqSummary.openingCount} فتحة · {boqSummary.roomCount} فراغ
            </span>
          </div>
        )}
      </div>

      {/* Main Interactive Canvas */}
      <div ref={containerRef} className="relative flex-1 min-h-[260px] overflow-hidden">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onPointerLeave={() => {
            if (!eraseDraggingRef.current) {
              setEraseHover(null);
              setEraserCursor(null);
            }
            setOpeningPreview(null);
            if (!draftStartRef.current) {
              setSnap(null);
              if (chainMode && chainAnchor) setDraft(null);
            }
          }}
          onWheel={handleWheel}
          onContextMenu={(e) => e.preventDefault()}
          className={`block h-full w-full touch-none select-none ${
            tool === 'pan'
              ? 'cursor-grab active:cursor-grabbing'
              : tool === 'select'
                ? 'cursor-default'
                : 'cursor-crosshair'
          }`}
        />

        {/* Subtle empty hint */}
        {!hasAnyGeometry && (
          <div className="pointer-events-none absolute inset-x-4 top-1/2 -translate-y-1/2 flex justify-center">
            <div className="rounded-2xl border border-slate-800 bg-[#111827]/85 px-4 py-3 text-center text-xs font-semibold text-slate-300 backdrop-blur-xs">
              اسحب بإصبعك لتحديد اتجاه أول جدار — ستظهر نافذة إدخال الطول الدقيق فوراً
            </div>
          </div>
        )}

        {/* Contextual Tool Options Strip (top of canvas) */}
        <div className="pointer-events-none absolute inset-x-2 top-2 flex items-start justify-between gap-2">
          <div
            className={`pointer-events-auto flex max-w-[calc(100%-48px)] rounded-xl border bg-[#111827]/94 px-2 py-1.5 backdrop-blur-xs ${
              tool === 'opening' && showToolOptions
                ? 'flex-col gap-1.5 border-slate-700/80 overflow-hidden'
                : tool === 'erase'
                  ? 'items-center gap-1.5 overflow-x-auto border-rose-500/40 no-scrollbar'
                  : 'items-center gap-1.5 overflow-x-auto border-slate-700/80 no-scrollbar'
            }`}
          >
            {showToolOptions ? (
              <>
                {tool === 'wall' && (
                  <>
                    <span className="text-[10px] font-bold text-slate-400 shrink-0">سماكة:</span>
                    {([0.1, 0.15, 0.2] as CadWallThickness[]).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setWallThickness(t)}
                        className={`font-num h-7 shrink-0 rounded-lg border px-2 text-[11px] font-bold ${
                          wallThickness === t
                            ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                            : 'border-slate-700 bg-[#0b0f19] text-slate-300'
                        }`}
                      >
                        {Math.round(t * 100)}
                      </button>
                    ))}
                  </>
                )}

                {tool === 'column' && (
                  <>
                    <span className="text-[10px] font-bold text-slate-400 shrink-0">مقطع سم:</span>
                    {COLUMN_PRESETS.map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => {
                          setColWidth(p.w);
                          setColDepth(p.d);
                        }}
                        className={`font-num h-7 shrink-0 rounded-lg border px-2 text-[11px] font-bold ${
                          colWidth === p.w && colDepth === p.d
                            ? 'border-rose-400 bg-rose-500/20 text-rose-200'
                            : 'border-slate-700 bg-[#0b0f19] text-slate-300'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setColRotation((r) => (r + 90) % 180)}
                      className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-slate-700 bg-[#0b0f19] px-2 text-[11px] font-bold text-slate-200"
                    >
                      <RotateCw className="h-3 w-3" />
                      <span className="font-num">{colRotation}°</span>
                    </button>
                  </>
                )}

                {tool === 'opening' && (
                  <>
                    {/* Row A: Window/Door switch + 6 AutoCAD-style visual icons */}
                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                      <button
                        type="button"
                        onClick={() => {
                          setOpeningKind('window');
                          setOpeningStyle('fixed');
                          setOpeningSubtype('aluminum');
                          setOpeningWidth(1.2);
                          setOpeningHeight(1.2);
                          setOpeningSill(1.0);
                        }}
                        className={`h-8 shrink-0 rounded-lg border px-2.5 text-[11px] font-bold ${
                          openingKind === 'window'
                            ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                            : 'border-slate-700 bg-[#0b0f19] text-slate-300'
                        }`}
                      >
                        شباك
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setOpeningKind('door');
                          setOpeningStyle('single');
                          setOpeningSubtype('wood');
                          setOpeningWidth(0.9);
                          setOpeningHeight(2.1);
                          setOpeningSill(0);
                        }}
                        className={`h-8 shrink-0 rounded-lg border px-2.5 text-[11px] font-bold ${
                          openingKind === 'door'
                            ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                            : 'border-slate-700 bg-[#0b0f19] text-slate-300'
                        }`}
                      >
                        باب
                      </button>
                      <div className="mx-0.5 h-5 w-px bg-slate-700 shrink-0" />
                      {openingKind === 'window'
                        ? CAD_WINDOW_STYLES.map((st) => {
                            const active = openingStyle === st.value;
                            return (
                              <button
                                key={st.value}
                                type="button"
                                onClick={() => {
                                  setOpeningStyle(st.value);
                                  setOpeningWidth(st.defaultWidth);
                                  setOpeningHeight(st.defaultHeight);
                                  setOpeningSill(st.defaultSill);
                                }}
                                className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2 text-[10.5px] font-bold whitespace-nowrap ${
                                  active
                                    ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                                    : 'border-slate-700 bg-[#0b0f19] text-slate-300'
                                }`}
                              >
                                <OpeningStyleIcon kind="window" style={st.value} className="h-4 w-6" />
                                <span>{st.label}</span>
                              </button>
                            );
                          })
                        : CAD_DOOR_STYLES.map((st) => {
                            const active = openingStyle === st.value;
                            return (
                              <button
                                key={st.value}
                                type="button"
                                onClick={() => {
                                  setOpeningStyle(st.value);
                                  setOpeningWidth(st.defaultWidth);
                                  setOpeningHeight(st.defaultHeight);
                                }}
                                className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2 text-[10.5px] font-bold whitespace-nowrap ${
                                  active
                                    ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                                    : 'border-slate-700 bg-[#0b0f19] text-slate-300'
                                }`}
                              >
                                <OpeningStyleIcon kind="door" style={st.value} className="h-4 w-6" />
                                <span>{st.label}</span>
                              </button>
                            );
                          })}
                    </div>

                    {/* Row B: Material subtype, standard size presets, and exact dims */}
                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                      <select
                        aria-label="مادة الفتحة"
                        value={openingSubtype}
                        onChange={(e) => setOpeningSubtype(e.target.value as CadOpeningSubtype)}
                        className="h-7 shrink-0 rounded-lg border border-slate-700 bg-[#0b0f19] px-1.5 text-[10.5px] font-bold text-slate-100"
                      >
                        {CAD_OPENING_SUBTYPE_LABELS[openingKind].map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      <label className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-slate-700 bg-[#0b0f19] px-1.5 text-[10px] text-slate-300">
                        <span>عرض</span>
                        <input
                          type="number"
                          step="0.05"
                          min="0.3"
                          max="6"
                          value={openingWidth}
                          onChange={(e) =>
                            setOpeningWidth(Math.max(0.3, parseFloat(e.target.value) || 0.9))
                          }
                          className="font-num w-11 bg-transparent text-center font-bold text-cyan-300 outline-none"
                        />
                      </label>
                      <label className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-slate-700 bg-[#0b0f19] px-1.5 text-[10px] text-slate-300">
                        <span>ارتفاع</span>
                        <input
                          type="number"
                          step="0.05"
                          min="0.3"
                          max="4"
                          value={openingHeight}
                          onChange={(e) =>
                            setOpeningHeight(Math.max(0.3, parseFloat(e.target.value) || 1.2))
                          }
                          className="font-num w-11 bg-transparent text-center font-bold text-cyan-300 outline-none"
                        />
                      </label>
                      {openingKind === 'window' && (
                        <label className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-slate-700 bg-[#0b0f19] px-1.5 text-[10px] text-slate-300">
                          <span>جلسة</span>
                          <input
                            type="number"
                            step="0.05"
                            min="0"
                            max="2.5"
                            value={openingSill}
                            onChange={(e) =>
                              setOpeningSill(Math.max(0, parseFloat(e.target.value) || 0))
                            }
                            className="font-num w-10 bg-transparent text-center font-bold text-cyan-300 outline-none"
                          />
                        </label>
                      )}
                      <div className="mx-0.5 h-4 w-px bg-slate-700 shrink-0" />
                      {openingKind === 'window'
                        ? CAD_WINDOW_SIZE_PRESETS.map((pr) => (
                            <button
                              key={pr.label}
                              type="button"
                              onClick={() => {
                                setOpeningWidth(pr.w);
                                setOpeningHeight(pr.h);
                                setOpeningSill(pr.sill);
                              }}
                              className={`font-num h-7 shrink-0 rounded-md border px-1.5 text-[10px] font-bold tabular-nums ${
                                Math.abs(openingWidth - pr.w) < 0.01 &&
                                Math.abs(openingHeight - pr.h) < 0.01
                                  ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                                  : 'border-slate-700 bg-[#0b0f19] text-slate-400'
                              }`}
                            >
                              {pr.label}
                            </button>
                          ))
                        : CAD_DOOR_SIZE_PRESETS.map((pr) => (
                            <button
                              key={pr.label}
                              type="button"
                              onClick={() => {
                                setOpeningWidth(pr.w);
                                setOpeningHeight(pr.h);
                              }}
                              className={`font-num h-7 shrink-0 rounded-md border px-1.5 text-[10px] font-bold tabular-nums ${
                                Math.abs(openingWidth - pr.w) < 0.01
                                  ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                                  : 'border-slate-700 bg-[#0b0f19] text-slate-400'
                              }`}
                            >
                              {pr.label}
                            </button>
                          ))}
                    </div>
                  </>
                )}

                {tool === 'erase' && (
                  <>
                    <span className="text-[10px] font-bold text-rose-300 shrink-0">حجم المحاية:</span>
                    {ERASER_SIZES.map((sz) => (
                      <button
                        key={sz.px}
                        type="button"
                        onClick={() => setEraserSizePx(sz.px)}
                        className={`h-7 shrink-0 rounded-lg border px-2 text-[10.5px] font-bold whitespace-nowrap ${
                          eraserSizePx === sz.px
                            ? 'border-rose-400 bg-rose-500/25 text-rose-200'
                            : 'border-slate-700 bg-[#0b0f19] text-slate-300'
                        }`}
                      >
                        {sz.label}
                      </button>
                    ))}
                    <div className="mx-0.5 h-4 w-px bg-slate-700 shrink-0" />
                    <span className="text-[10px] font-bold text-slate-400 shrink-0">مسح:</span>
                    {ERASE_FILTERS.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => {
                          setEraseFilter(f.id);
                          setEraseHover(null);
                        }}
                        className={`h-7 shrink-0 rounded-lg border px-2 text-[10.5px] font-bold whitespace-nowrap ${
                          eraseFilter === f.id
                            ? 'border-rose-400 bg-rose-500/25 text-rose-200'
                            : 'border-slate-700 bg-[#0b0f19] text-slate-300'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                    {plan.sketchLines.length > 0 && (
                      <>
                        <div className="mx-0.5 h-4 w-px bg-slate-700 shrink-0" />
                        <button
                          type="button"
                          onClick={handleClearSketchLines}
                          className="h-7 shrink-0 rounded-lg border border-amber-500/45 bg-amber-500/15 px-2 text-[10.5px] font-bold text-amber-200 whitespace-nowrap"
                        >
                          مسح الخطوط ({plan.sketchLines.length})
                        </button>
                      </>
                    )}
                    {(plan.rectangles?.length ?? 0) + (plan.circles?.length ?? 0) > 0 && (
                      <button
                        type="button"
                        onClick={handleClearShapes}
                        className="h-7 shrink-0 rounded-lg border border-amber-500/45 bg-amber-500/15 px-2 text-[10.5px] font-bold text-amber-200 whitespace-nowrap"
                      >
                        مسح الأشكال ({(plan.rectangles?.length ?? 0) + (plan.circles?.length ?? 0)})
                      </button>
                    )}
                    {(hasAnyGeometry || plan.rooms.length > 0) && (
                      <>
                        <div className="mx-0.5 h-4 w-px bg-slate-700 shrink-0" />
                        {confirmClearFloor ? (
                          <div className="inline-flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={handleClearFloor}
                              className="h-7 rounded-lg bg-rose-600 px-2 text-[10.5px] font-bold text-white whitespace-nowrap"
                            >
                              تأكيد المسح
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmClearFloor(false)}
                              className="h-7 rounded-lg border border-slate-700 bg-[#0b0f19] px-2 text-[10.5px] font-bold text-slate-300"
                            >
                              إلغاء
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmClearFloor(true)}
                            className="h-7 shrink-0 rounded-lg border border-rose-500/45 bg-rose-500/15 px-2 text-[10.5px] font-bold text-rose-200 whitespace-nowrap"
                          >
                            تنظيف الطابق
                          </button>
                        )}
                      </>
                    )}
                  </>
                )}

                {tool === 'rect' && (
                  <>
                    <button
                      type="button"
                      onClick={() => setRectAsWalls(false)}
                      className={`h-7 shrink-0 rounded-lg border px-2 text-[10.5px] font-bold whitespace-nowrap ${
                        !rectAsWalls
                          ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                          : 'border-slate-700 bg-[#0b0f19] text-slate-300'
                      }`}
                    >
                      شكل هندسي
                    </button>
                    <button
                      type="button"
                      onClick={() => setRectAsWalls(true)}
                      className={`h-7 shrink-0 rounded-lg border px-2 text-[10.5px] font-bold whitespace-nowrap ${
                        rectAsWalls
                          ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                          : 'border-slate-700 bg-[#0b0f19] text-slate-300'
                      }`}
                    >
                      غرفة (4 جدران)
                    </button>
                    {rectAsWalls ? (
                      <>
                        <div className="mx-0.5 h-4 w-px bg-slate-700 shrink-0" />
                        {([0.1, 0.15, 0.2] as CadWallThickness[]).map((t) => (
                          <button
                            key={t}
                            type="button"
                            onClick={() => setWallThickness(t)}
                            className={`font-num h-7 shrink-0 rounded-lg border px-2 text-[11px] font-bold ${
                              wallThickness === t
                                ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                                : 'border-slate-700 bg-[#0b0f19] text-slate-300'
                            }`}
                          >
                            {Math.round(t * 100)}
                          </button>
                        ))}
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setShapeFilled((v) => !v)}
                        className={`h-7 shrink-0 rounded-lg border px-2 text-[10.5px] font-bold whitespace-nowrap ${
                          shapeFilled
                            ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                            : 'border-slate-700 bg-[#0b0f19] text-slate-300'
                        }`}
                      >
                        {shapeFilled ? 'معبأ' : 'مفرغ'}
                      </button>
                    )}
                  </>
                )}

                {tool === 'circle' && (
                  <>
                    <span className="text-[10.5px] font-bold text-slate-300 shrink-0 whitespace-nowrap">
                      اسحب من المركز لتحديد نصف القطر
                    </span>
                    <button
                      type="button"
                      onClick={() => setShapeFilled((v) => !v)}
                      className={`h-7 shrink-0 rounded-lg border px-2 text-[10.5px] font-bold whitespace-nowrap ${
                        shapeFilled
                          ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                          : 'border-slate-700 bg-[#0b0f19] text-slate-300'
                      }`}
                    >
                      {shapeFilled ? 'معبأ' : 'مفرغ'}
                    </button>
                  </>
                )}

                {tool === 'room' && (
                  <button
                    type="button"
                    onClick={handleAutoDetectAllRooms}
                    className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-cyan-600 px-2.5 text-[11px] font-bold text-white"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>كشف وترقيم جميع الفراغات</span>
                  </button>
                )}

                {(tool === 'wall' || tool === 'sketch' || tool === 'rect' || tool === 'circle') && (
                  <>
                    <div className="mx-0.5 h-5 w-px bg-slate-700 shrink-0" />
                    {CAD_COLOR_SWATCHES.map((sw) => (
                      <button
                        key={sw.hex}
                        type="button"
                        aria-label={sw.label}
                        onClick={() => setStrokeColor(sw.hex)}
                        className={`h-5 w-5 shrink-0 rounded-full ${sw.bgClass} ${
                          strokeColor === sw.hex
                            ? `ring-2 ring-offset-1 ring-offset-[#111827] ${sw.ringClass}`
                            : 'opacity-70'
                        }`}
                      />
                    ))}
                    <div className="mx-0.5 h-5 w-px bg-slate-700 shrink-0" />
                    {CAD_LINEWEIGHTS.map((lw) => (
                      <button
                        key={lw}
                        type="button"
                        onClick={() => setLineWeight(lw)}
                        className={`font-num h-6 w-6 shrink-0 rounded-md border text-[10px] font-bold ${
                          lineWeight === lw
                            ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                            : 'border-slate-700 bg-[#0b0f19] text-slate-400'
                        }`}
                      >
                        {lw}
                      </button>
                    ))}
                    {(tool === 'wall' || tool === 'sketch') && (
                      <>
                        <div className="mx-0.5 h-5 w-px bg-slate-700 shrink-0" />
                        <button
                          type="button"
                          onClick={() => {
                            setChainMode((v) => {
                              const next = !v;
                              if (!next) setChainAnchor(null);
                              return next;
                            });
                          }}
                          title="رسم متصل (متابعة تلقائية من آخر نقطة)"
                          className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border px-2 text-[10px] font-bold whitespace-nowrap ${
                            chainMode
                              ? 'border-cyan-400/75 bg-cyan-500/20 text-cyan-200'
                              : 'border-slate-700 bg-[#0b0f19] text-slate-400'
                          }`}
                        >
                          <Link2 className="h-3 w-3" />
                          <span>متصل</span>
                        </button>
                        {chainAnchor && (
                          <button
                            type="button"
                            onClick={() => {
                              setChainAnchor(null);
                              setDraft(null);
                            }}
                            className="h-7 shrink-0 rounded-lg border border-amber-400/70 bg-amber-500/20 px-2 text-[10px] font-bold text-amber-200 whitespace-nowrap"
                          >
                            إنهاء
                          </button>
                        )}
                      </>
                    )}
                  </>
                )}

                {(tool === 'wall' || tool === 'sketch' || tool === 'dimension') && (
                  <button
                    type="button"
                    onClick={() => setAutoNumericInput((v) => !v)}
                    className={`h-7 shrink-0 rounded-lg border px-2 text-[10px] font-bold whitespace-nowrap ${
                      autoNumericInput
                        ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
                        : 'border-slate-700 bg-[#0b0f19] text-slate-400'
                    }`}
                  >
                    إدخال رقمي
                  </button>
                )}

                {(tool === 'select' || tool === 'pan') && (
                  <span className="text-[11px] font-semibold text-slate-300 px-1 whitespace-nowrap">
                    {tool === 'select'
                      ? 'انقر على أي عنصر لتعديله أو حذفه'
                      : 'اسحب للتحريك — استخدم إصبعين للتكبير والتصغير'}
                  </span>
                )}
              </>
            ) : (
              <span className="text-[11px] font-bold text-slate-300 px-1">خيارات</span>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowToolOptions((v) => !v)}
            aria-label="إظهار أو إخفاء خيارات الأداة"
            className="pointer-events-auto flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-700 bg-[#111827]/92 text-slate-300"
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>
        </div>

        {/* Floating Zoom & Grid Controls (bottom-left of canvas) */}
        <div className="absolute bottom-3 left-2.5 flex flex-col gap-1.5">
          <button
            type="button"
            onClick={() => zoomBy(1.25)}
            aria-label="تكبير"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-700 bg-[#111827]/90 text-slate-200 shadow-lg active:scale-95"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => zoomBy(0.8)}
            aria-label="تصغير"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-700 bg-[#111827]/90 text-slate-200 shadow-lg active:scale-95"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleFit}
            aria-label="ملء الشاشة"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-700 bg-[#111827]/90 text-emerald-300 shadow-lg active:scale-95"
          >
            <Maximize2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setShowGrid((v) => !v)}
            aria-label="إظهار الشبكة"
            className={`flex h-10 w-10 items-center justify-center rounded-xl border shadow-lg active:scale-95 ${
              showGrid
                ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-300'
                : 'border-slate-700 bg-[#111827]/90 text-slate-400'
            }`}
          >
            <Grid3X3 className="h-4 w-4" />
          </button>
        </div>

        {/* Selected Element Compact Inspector (bottom-right above toolbar) */}
        {selection && (
          <div className="absolute bottom-3 right-2.5 left-14 max-w-lg rounded-2xl border border-cyan-500/45 bg-[#111827]/95 p-2.5 shadow-2xl backdrop-blur-xs">
            {selectedWall && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-bold text-cyan-300">جدار</span>
                <label className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-[#0b0f19] px-2 py-1">
                  <span className="text-[10px] text-slate-400">طول</span>
                  <input
                    type="number"
                    step="0.05"
                    min="0.1"
                    value={roundCad2(wallLength(selectedWall))}
                    onChange={(e) => {
                      const nextL = parseFloat(e.target.value);
                      if (!Number.isFinite(nextL) || nextL < 0.1) return;
                      const curL = wallLength(selectedWall) || 1;
                      const ux = (selectedWall.x2 - selectedWall.x1) / curL;
                      const uy = (selectedWall.y2 - selectedWall.y1) / curL;
                      commitPlan({
                        ...plan,
                        walls: plan.walls.map((w) =>
                          w.id === selectedWall.id
                            ? { ...w, x2: roundCad(w.x1 + ux * nextL), y2: roundCad(w.y1 + uy * nextL) }
                            : w
                        ),
                      });
                    }}
                    className="font-num w-14 bg-transparent text-center font-bold text-emerald-300 outline-none"
                  />
                  <span className="text-[10px] text-slate-400">م</span>
                </label>
                {([0.1, 0.15, 0.2] as CadWallThickness[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() =>
                      commitPlan({
                        ...plan,
                        walls: plan.walls.map((w) =>
                          w.id === selectedWall.id ? { ...w, thickness: t } : w
                        ),
                      })
                    }
                    className={`font-num h-7 rounded-lg border px-2 text-[11px] font-bold ${
                      selectedWall.thickness === t
                        ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                        : 'border-slate-700 bg-[#0b0f19] text-slate-300'
                    }`}
                  >
                    {Math.round(t * 100)}سم
                  </button>
                ))}
                <button
                  type="button"
                  onClick={deleteSelection}
                  className="ms-auto flex h-8 w-8 items-center justify-center rounded-lg border border-rose-500/40 bg-rose-500/15 text-rose-300"
                  aria-label="حذف الجدار"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {selectedColumn && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-bold text-rose-300">{selectedColumn.label || 'عمود'}</span>
                <label className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-[#0b0f19] px-2 py-1">
                  <input
                    type="number"
                    min="15"
                    max="200"
                    step="5"
                    value={Math.round(selectedColumn.width * 100)}
                    onChange={(e) => {
                      const cm = parseFloat(e.target.value);
                      if (!Number.isFinite(cm) || cm < 10) return;
                      commitPlan({
                        ...plan,
                        columns: plan.columns.map((c) =>
                          c.id === selectedColumn.id ? { ...c, width: roundCad(cm / 100) } : c
                        ),
                      });
                    }}
                    className="font-num w-11 bg-transparent text-center font-bold text-slate-100 outline-none"
                  />
                  <span className="text-slate-500">×</span>
                  <input
                    type="number"
                    min="15"
                    max="200"
                    step="5"
                    value={Math.round(selectedColumn.depth * 100)}
                    onChange={(e) => {
                      const cm = parseFloat(e.target.value);
                      if (!Number.isFinite(cm) || cm < 10) return;
                      commitPlan({
                        ...plan,
                        columns: plan.columns.map((c) =>
                          c.id === selectedColumn.id ? { ...c, depth: roundCad(cm / 100) } : c
                        ),
                      });
                    }}
                    className="font-num w-11 bg-transparent text-center font-bold text-slate-100 outline-none"
                  />
                  <span className="text-[10px] text-slate-400">سم</span>
                </label>
                <button
                  type="button"
                  onClick={() =>
                    commitPlan({
                      ...plan,
                      columns: plan.columns.map((c) =>
                        c.id === selectedColumn.id
                          ? { ...c, rotationDeg: ((c.rotationDeg || 0) + 90) % 180 }
                          : c
                      ),
                    })
                  }
                  className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-700 bg-[#0b0f19] px-2 text-[11px] font-bold text-slate-200"
                >
                  <RotateCw className="h-3 w-3" />
                  <span>تدوير</span>
                </button>
                <button
                  type="button"
                  onClick={deleteSelection}
                  className="ms-auto flex h-8 w-8 items-center justify-center rounded-lg border border-rose-500/40 bg-rose-500/15 text-rose-300"
                  aria-label="حذف العمود"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {selectedOpeningPair &&
              (() => {
                const { wall: opWall, opening: op } = selectedOpeningPair;
                const opWallLen = wallLength(opWall);
                const opStyle = resolveOpeningStyle(op);
                const distFromStart = roundCad2(Math.max(0, op.offsetFromStart - op.width / 2));
                const canFlipSwing =
                  op.kind === 'door'
                    ? opStyle === 'single' || opStyle === 'double' || opStyle === 'folding'
                    : opStyle === 'casement_single' ||
                      opStyle === 'casement_double' ||
                      opStyle === 'awning' ||
                      opStyle === 'bay';
                const canFlipHinge =
                  op.kind === 'door'
                    ? opStyle === 'single' || opStyle === 'folding' || opStyle === 'pocket'
                    : opStyle === 'casement_single';

                const patchOpening = (patch: Partial<CadOpening>) => {
                  commitPlan({
                    ...plan,
                    walls: plan.walls.map((w) =>
                      w.id === opWall.id
                        ? {
                            ...w,
                            openings: w.openings.map((o) => (o.id === op.id ? { ...o, ...patch } : o)),
                          }
                        : w
                    ),
                  });
                };

                return (
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span
                      className={`font-bold ${
                        op.kind === 'window' ? 'text-sky-300' : 'text-amber-300'
                      }`}
                    >
                      {getCadOpeningLabel(op.kind, op.subtype)}
                    </span>
                    <select
                      aria-label="نمط الفتحة"
                      value={opStyle}
                      onChange={(e) => {
                        const nextStyle = e.target.value as CadOpeningStyle;
                        if (op.kind === 'door') {
                          const meta = CAD_DOOR_STYLES.find((d) => d.value === (nextStyle as CadDoorStyle));
                          patchOpening({
                            style: nextStyle,
                            width: meta
                              ? roundCad2(Math.min(meta.defaultWidth, Math.max(0.3, opWallLen - 0.1)))
                              : op.width,
                          });
                        } else {
                          const meta = CAD_WINDOW_STYLES.find((w) => w.value === (nextStyle as CadWindowStyle));
                          patchOpening({
                            style: nextStyle,
                            width: meta
                              ? roundCad2(Math.min(meta.defaultWidth, Math.max(0.3, opWallLen - 0.1)))
                              : op.width,
                          });
                        }
                      }}
                      className="h-7 rounded-lg border border-slate-700 bg-[#0b0f19] px-1.5 text-[11px] font-bold text-slate-100"
                    >
                      {(op.kind === 'door' ? CAD_DOOR_STYLES : CAD_WINDOW_STYLES).map((st) => (
                        <option key={st.value} value={st.value}>
                          {st.label}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="مادة الفتحة"
                      value={op.subtype}
                      onChange={(e) => patchOpening({ subtype: e.target.value as CadOpeningSubtype })}
                      className="h-7 rounded-lg border border-slate-700 bg-[#0b0f19] px-1.5 text-[11px] font-bold text-slate-100"
                    >
                      {CAD_OPENING_SUBTYPE_LABELS[op.kind].map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <label className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-700 bg-[#0b0f19] px-1.5 text-[10px]">
                      <input
                        type="number"
                        step="0.05"
                        min="0.3"
                        aria-label="عرض الفتحة"
                        value={op.width}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          if (!Number.isFinite(v) || v < 0.3) return;
                          const clampedW = Math.min(roundCad2(v), Math.max(0.3, opWallLen - 0.04));
                          const clampedOff = Math.max(
                            clampedW / 2 + 0.02,
                            Math.min(opWallLen - clampedW / 2 - 0.02, op.offsetFromStart)
                          );
                          patchOpening({ width: clampedW, offsetFromStart: roundCad(clampedOff) });
                        }}
                        className="font-num w-11 bg-transparent text-center font-bold text-cyan-300 outline-none"
                      />
                      <span>×</span>
                      <input
                        type="number"
                        step="0.05"
                        min="0.3"
                        aria-label="ارتفاع الفتحة"
                        value={op.height}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          if (!Number.isFinite(v) || v < 0.3) return;
                          patchOpening({ height: roundCad2(v) });
                        }}
                        className="font-num w-11 bg-transparent text-center font-bold text-cyan-300 outline-none"
                      />
                    </label>
                    {op.kind === 'window' && (
                      <label className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-700 bg-[#0b0f19] px-1.5 text-[10px] text-slate-300">
                        <span>جلسة</span>
                        <input
                          type="number"
                          step="0.05"
                          min="0"
                          max="2.5"
                          value={op.sillHeight}
                          onChange={(e) => {
                            const v = parseFloat(e.target.value);
                            if (!Number.isFinite(v) || v < 0) return;
                            patchOpening({ sillHeight: roundCad2(v) });
                          }}
                          className="font-num w-10 bg-transparent text-center font-bold text-cyan-300 outline-none"
                        />
                      </label>
                    )}
                    <label className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-700 bg-[#0b0f19] px-1.5 text-[10px] text-slate-300">
                      <span>عن الزاوية</span>
                      <input
                        type="number"
                        step="0.05"
                        min="0.02"
                        value={distFromStart}
                        onChange={(e) => {
                          const dStart = parseFloat(e.target.value);
                          if (!Number.isFinite(dStart) || dStart < 0) return;
                          const nextOff = Math.max(
                            op.width / 2 + 0.02,
                            Math.min(opWallLen - op.width / 2 - 0.02, dStart + op.width / 2)
                          );
                          patchOpening({ offsetFromStart: roundCad(nextOff) });
                        }}
                        className="font-num w-12 bg-transparent text-center font-bold text-emerald-300 outline-none"
                      />
                    </label>
                    <button
                      type="button"
                      title="توسيط الفتحة في منتصف الجدار"
                      onClick={() => patchOpening({ offsetFromStart: roundCad(opWallLen / 2) })}
                      className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-700 bg-[#0b0f19] px-2 text-[10.5px] font-bold text-slate-200"
                    >
                      <AlignHorizontalJustifyCenter className="h-3 w-3" />
                      <span>توسيط</span>
                    </button>
                    {canFlipSwing && (
                      <button
                        type="button"
                        title="عكس جهة الفتح"
                        onClick={() => patchOpening({ swingDir: op.swingDir === -1 ? 1 : -1 })}
                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-700 bg-[#0b0f19] text-slate-200"
                      >
                        <FlipHorizontal2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {canFlipHinge && (
                      <button
                        type="button"
                        title="عكس المفصلة / الاتجاه"
                        onClick={() => patchOpening({ hingeSide: op.hingeSide === -1 ? 1 : -1 })}
                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-700 bg-[#0b0f19] text-slate-200"
                      >
                        <ArrowLeftRight className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={deleteSelection}
                      className="ms-auto flex h-8 w-8 items-center justify-center rounded-lg border border-rose-500/40 bg-rose-500/15 text-rose-300"
                      aria-label="حذف الفتحة"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })()}

            {selectedRoom && (
              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="truncate">
                    <span className="font-bold text-cyan-300">{selectedRoom.code}</span>
                    <span className="font-num ms-2 text-[11px] text-slate-300 tabular-nums">
                      {selectedRoom.area.toFixed(2)} م² · محيط {selectedRoom.perimeter.toFixed(2)} م
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={deleteSelection}
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-rose-500/40 bg-rose-500/15 text-rose-300"
                    aria-label="حذف تسمية الفراغ"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                  {CAD_ROOM_FUNCTIONS.filter((p) => p.key !== 'custom').map((preset) => (
                    <button
                      key={preset.key}
                      type="button"
                      onClick={() =>
                        commitPlan({
                          ...plan,
                          rooms: plan.rooms.map((r) =>
                            r.id === selectedRoom.id
                              ? { ...r, functionKey: preset.key, label: preset.label, color: preset.color }
                              : r
                          ),
                        })
                      }
                      className={`h-7 shrink-0 rounded-lg border px-2 text-[11px] font-bold ${
                        selectedRoom.label === preset.label
                          ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                          : 'border-slate-700 bg-[#0b0f19] text-slate-300'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                  <input
                    type="text"
                    value={selectedRoom.label}
                    onChange={(e) =>
                      commitPlan({
                        ...plan,
                        rooms: plan.rooms.map((r) =>
                          r.id === selectedRoom.id
                            ? { ...r, functionKey: 'custom', label: e.target.value }
                            : r
                        ),
                      })
                    }
                    placeholder="اسم مخصص"
                    className="h-7 w-24 shrink-0 rounded-lg border border-slate-700 bg-[#0b0f19] px-2 text-[11px] font-bold text-slate-100 outline-none"
                  />
                </div>
              </div>
            )}

            {selectedDim && (
              <div className="flex items-center gap-2 text-xs">
                <span className="font-bold text-emerald-300">خط بُعد</span>
                <input
                  type="text"
                  value={selectedDim.overrideText ?? ''}
                  onChange={(e) =>
                    commitPlan({
                      ...plan,
                      dimensions: plan.dimensions.map((d) =>
                        d.id === selectedDim.id ? { ...d, overrideText: e.target.value } : d
                      ),
                    })
                  }
                  placeholder={`${Math.hypot(selectedDim.x2 - selectedDim.x1, selectedDim.y2 - selectedDim.y1).toFixed(2)} م`}
                  className="font-num h-7 w-24 rounded-lg border border-slate-700 bg-[#0b0f19] px-2 text-center text-[11px] font-bold text-emerald-300 outline-none"
                />
                <button
                  type="button"
                  onClick={() =>
                    commitPlan({
                      ...plan,
                      dimensions: plan.dimensions.map((d) =>
                        d.id === selectedDim.id ? { ...d, offset: -(d.offset || 0.45) } : d
                      ),
                    })
                  }
                  className="h-7 rounded-lg border border-slate-700 bg-[#0b0f19] px-2 text-[11px] font-bold text-slate-200"
                >
                  عكس الجهة
                </button>
                <button
                  type="button"
                  onClick={deleteSelection}
                  className="ms-auto flex h-8 w-8 items-center justify-center rounded-lg border border-rose-500/40 bg-rose-500/15 text-rose-300"
                  aria-label="حذف خط البعد"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {selectedSketch && (
              <div className="flex items-center gap-2 text-xs">
                <span className="font-bold text-purple-300">خط حر</span>
                <span className="font-num text-[11px] text-slate-300 tabular-nums">
                  {Math.hypot(selectedSketch.x2 - selectedSketch.x1, selectedSketch.y2 - selectedSketch.y1).toFixed(2)} م
                </span>
                <button
                  type="button"
                  onClick={deleteSelection}
                  className="ms-auto flex h-8 w-8 items-center justify-center rounded-lg border border-rose-500/40 bg-rose-500/15 text-rose-300"
                  aria-label="حذف الخط"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {selectedRect && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="font-bold text-sky-300">مستطيل</span>
                <label className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-700 bg-[#0b0f19] px-1.5 text-[10px]">
                  <span className="text-slate-400">عرض</span>
                  <input
                    type="number"
                    step="0.05"
                    min="0.05"
                    value={selectedRect.width}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      if (!Number.isFinite(v) || v < 0.05) return;
                      commitPlan({
                        ...plan,
                        rectangles: (plan.rectangles ?? []).map((r) =>
                          r.id === selectedRect.id ? { ...r, width: roundCad2(v) } : r
                        ),
                      });
                    }}
                    className="font-num w-12 bg-transparent text-center font-bold text-cyan-300 outline-none"
                  />
                  <span>×</span>
                  <input
                    type="number"
                    step="0.05"
                    min="0.05"
                    value={selectedRect.height}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      if (!Number.isFinite(v) || v < 0.05) return;
                      commitPlan({
                        ...plan,
                        rectangles: (plan.rectangles ?? []).map((r) =>
                          r.id === selectedRect.id ? { ...r, height: roundCad2(v) } : r
                        ),
                      });
                    }}
                    className="font-num w-12 bg-transparent text-center font-bold text-cyan-300 outline-none"
                  />
                  <span className="text-slate-400">م</span>
                </label>
                <span className="font-num text-[11px] font-semibold text-emerald-300 tabular-nums">
                  {(selectedRect.width * selectedRect.height).toFixed(2)} م²
                </span>
                <button
                  type="button"
                  onClick={() =>
                    commitPlan({
                      ...plan,
                      rectangles: (plan.rectangles ?? []).map((r) =>
                        r.id === selectedRect.id ? { ...r, filled: !r.filled } : r
                      ),
                    })
                  }
                  className={`h-7 rounded-lg border px-2 text-[10.5px] font-bold ${
                    selectedRect.filled
                      ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                      : 'border-slate-700 bg-[#0b0f19] text-slate-300'
                  }`}
                >
                  {selectedRect.filled ? 'معبأ' : 'مفرغ'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const { x: rx, y: ry, width: rw, height: rh } = selectedRect;
                    const h = getFloorHeight(activeFloor);
                    const mk = (x1: number, y1: number, x2: number, y2: number): CadWall => ({
                      id: createCadId('wall'),
                      x1,
                      y1,
                      x2,
                      y2,
                      thickness: wallThickness,
                      height: h,
                      color: strokeColor,
                      lineWeight,
                      openings: [],
                      includePlaster: true,
                      includePaint: true,
                    });
                    const newWalls = [
                      mk(rx, ry, roundCad(rx + rw), ry),
                      mk(roundCad(rx + rw), ry, roundCad(rx + rw), roundCad(ry + rh)),
                      mk(roundCad(rx + rw), roundCad(ry + rh), rx, roundCad(ry + rh)),
                      mk(rx, roundCad(ry + rh), rx, ry),
                    ];
                    const nextPlan: CadFloorPlan = {
                      ...plan,
                      walls: [...plan.walls, ...newWalls],
                      rectangles: (plan.rectangles ?? []).filter((r) => r.id !== selectedRect.id),
                    };
                    commitPlan(nextPlan);
                    setSelection({ kind: 'wall', id: newWalls[0].id });
                    maybePromptNewlyClosedRoom(nextPlan);
                    onNotify('تم تحويل المستطيل إلى 4 جدران');
                  }}
                  className="h-7 rounded-lg border border-emerald-500/45 bg-emerald-500/15 px-2 text-[10.5px] font-bold text-emerald-200"
                >
                  تحويل لجدران
                </button>
                <button
                  type="button"
                  onClick={deleteSelection}
                  className="ms-auto flex h-8 w-8 items-center justify-center rounded-lg border border-rose-500/40 bg-rose-500/15 text-rose-300"
                  aria-label="حذف المستطيل"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {selectedCircle && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="font-bold text-sky-300">دائرة</span>
                <label className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-700 bg-[#0b0f19] px-1.5 text-[10px]">
                  <span className="text-slate-400">نق</span>
                  <input
                    type="number"
                    step="0.05"
                    min="0.05"
                    value={selectedCircle.radius}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      if (!Number.isFinite(v) || v < 0.05) return;
                      commitPlan({
                        ...plan,
                        circles: (plan.circles ?? []).map((c) =>
                          c.id === selectedCircle.id ? { ...c, radius: roundCad2(v) } : c
                        ),
                      });
                    }}
                    className="font-num w-12 bg-transparent text-center font-bold text-cyan-300 outline-none"
                  />
                  <span className="text-slate-400">م</span>
                </label>
                <label className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-700 bg-[#0b0f19] px-1.5 text-[10px]">
                  <span className="text-slate-400">قطر</span>
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    value={roundCad2(selectedCircle.radius * 2)}
                    onChange={(e) => {
                      const d = parseFloat(e.target.value);
                      if (!Number.isFinite(d) || d < 0.1) return;
                      commitPlan({
                        ...plan,
                        circles: (plan.circles ?? []).map((c) =>
                          c.id === selectedCircle.id ? { ...c, radius: roundCad2(d / 2) } : c
                        ),
                      });
                    }}
                    className="font-num w-12 bg-transparent text-center font-bold text-cyan-300 outline-none"
                  />
                  <span className="text-slate-400">م</span>
                </label>
                <span className="font-num text-[11px] font-semibold text-emerald-300 tabular-nums">
                  {(Math.PI * selectedCircle.radius * selectedCircle.radius).toFixed(2)} م²
                </span>
                <button
                  type="button"
                  onClick={() =>
                    commitPlan({
                      ...plan,
                      circles: (plan.circles ?? []).map((c) =>
                        c.id === selectedCircle.id ? { ...c, filled: !c.filled } : c
                      ),
                    })
                  }
                  className={`h-7 rounded-lg border px-2 text-[10.5px] font-bold ${
                    selectedCircle.filled
                      ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                      : 'border-slate-700 bg-[#0b0f19] text-slate-300'
                  }`}
                >
                  {selectedCircle.filled ? 'معبأ' : 'مفرغ'}
                </button>
                <button
                  type="button"
                  onClick={deleteSelection}
                  className="ms-auto flex h-8 w-8 items-center justify-center rounded-lg border border-rose-500/40 bg-rose-500/15 text-rose-300"
                  aria-label="حذف الدائرة"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Ergonomic Bottom Drawing Toolbar (All tools visible: 2 balanced rows on mobile, 1 row on desktop) */}
      <div className="shrink-0 border-t border-emerald-500/35 bg-[#111827] px-1.5 py-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))]">
        <div className="grid grid-cols-6 gap-1 md:flex md:flex-nowrap md:items-center md:justify-center md:overflow-x-auto md:no-scrollbar">
          {TOOL_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = tool === item.id;
            const isErase = item.id === 'erase';
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTool(item.id)}
                className={`flex min-h-[46px] md:min-h-[52px] md:flex-1 md:min-w-[56px] md:max-w-[82px] items-center justify-center rounded-xl border px-1 text-[10.5px] md:text-[11px] font-bold whitespace-nowrap transition active:scale-95 ${
                  isErase
                    ? 'col-span-2 flex-row gap-1.5 md:col-span-1 md:flex-col md:gap-1'
                    : 'flex-col gap-0.5 md:gap-1'
                } ${
                  active
                    ? isErase
                      ? 'border-rose-400 bg-rose-500/25 text-rose-100 shadow-[0_0_16px_-6px_rgba(244,63,94,0.75)]'
                      : 'border-emerald-400 bg-emerald-500/20 text-emerald-200 shadow-[0_0_16px_-6px_rgba(16,185,129,0.7)]'
                    : isErase
                      ? 'border-rose-500/35 bg-rose-500/10 text-rose-200 hover:border-rose-400/70'
                      : 'border-slate-800 bg-[#0b0f19] text-slate-300 hover:border-slate-600'
                }`}
              >
                <Icon
                  className={`h-4 w-4 md:h-5 md:w-5 ${
                    active
                      ? isErase
                        ? 'text-rose-200'
                        : 'text-emerald-300'
                      : isErase
                        ? 'text-rose-300'
                        : 'text-slate-400'
                  }`}
                />
                <span className="leading-none">{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Quick Numeric Length Input Modal */}
      <MiniCadQuickLengthModal
        open={Boolean(pendingLength)}
        mode={pendingLength?.mode ?? 'wall'}
        initialLength={pendingLength?.initialLength ?? 3}
        wallThickness={wallThickness}
        onChangeWallThickness={setWallThickness}
        onCancel={() => setPendingLength(null)}
        onConfirm={(lengthMeters) => {
          if (!pendingLength) return;
          const end: CadPoint = {
            x: pendingLength.start.x + pendingLength.dirX * lengthMeters,
            y: pendingLength.start.y + pendingLength.dirY * lengthMeters,
          };
          const { mode, start } = pendingLength;
          setPendingLength(null);
          finalizeSegment(mode, start, end);
        }}
      />

      {/* 1-Tap Auto Room Function Picker */}
      <CadRoomPickerModal
        open={Boolean(pendingRoom)}
        code={pendingRoom?.code ?? 'فراغ 01'}
        area={pendingRoom?.candidate.area ?? 0}
        perimeter={pendingRoom?.candidate.perimeter ?? 0}
        onCancel={() => setPendingRoom(null)}
        onConfirm={(functionKey, label, color) => {
          if (!pendingRoom) return;
          const c = pendingRoom.candidate;
          const newRoom: CadRoom = {
            id: createCadId('room'),
            code: pendingRoom.code,
            label,
            functionKey,
            polygon: c.polygon,
            area: c.area,
            perimeter: c.perimeter,
            wallIds: c.wallIds,
            openingIds: c.openingIds,
            color,
            labelX: c.labelX,
            labelY: c.labelY,
          };
          commitPlan({ ...plan, rooms: [...plan.rooms, newRoom] });
          setPendingRoom(null);
          onNotify(`تم حفظ ${newRoom.code} (${label}) — ${newRoom.area.toFixed(2)} م²`);
        }}
      />

      {/* Export PNG & DXF Modal */}
      <CadExportModal
        open={exportOpen}
        floorName={activeFloor.name}
        buildingName={activeBlock.name}
        busy={exportBusy}
        onClose={() => setExportOpen(false)}
        onExportPng={handleExportPng}
        onExportDxf={handleExportDxf}
        onExportExcel={onExportExcel}
      />

      {/* Floor Matching Modal */}
      <CadFloorMatchModal
        open={matchOpen}
        blocks={project.blocks}
        activeBlock={activeBlock}
        activeFloor={activeFloor}
        onClose={() => setMatchOpen(false)}
        onApplyMatch={handleApplyFloorMatch}
      />

      {/* Add Floor Modal */}
      <CadAddFloorModal
        open={addFloorOpen}
        buildingName={activeBlock.name}
        defaultHeight={getFloorHeight(activeFloor)}
        onClose={() => setAddFloorOpen(false)}
        onAdd={handleAddFloor}
      />

      {/* OSNAP Precision Settings Modal */}
      <CadOsnapModal
        open={osnapOpen}
        settings={snapSettings}
        onChange={setSnapSettings}
        onClose={() => setOsnapOpen(false)}
      />

      {/* Live CAD Quantities Drawer */}
      <CadQuantitiesDrawer
        open={boqOpen}
        floor={activeFloor}
        buildingName={activeBlock.name}
        summary={boqSummary}
        includeInBoq={plan.includeInBoq !== false}
        onToggleIncludeInBoq={(next) => commitPlan({ ...plan, includeInBoq: next }, false)}
        onClose={() => setBoqOpen(false)}
        onExportExcel={onExportExcel}
      />
    </section>
  );
};
