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
  Keyboard,
  LayoutGrid,
  Link2,
  Lock,
  Magnet,
  Maximize2,
  Merge,
  MousePointer2,
  Pencil,
  Plus,
  RectangleHorizontal,
  Redo2,
  RotateCw,
  Ruler,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Square,
  Tag,
  Trash2,
  Undo2,
  Unlock,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { Block, Floor, ParametricFloorLayout, Project, Space } from '../../types/boq';
import { parseDecimalInput, sanitizeDecimalDraft } from '../../utils/wallMergeEngine';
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
import {
  exportArchitecturalSheetToPdf,
  exportArchitecturalSheetToPng,
  exportArchitecturalSheetToSvg,
} from '../../utils/architecturalExport';
import {
  exportAutoLayoutFloorToDxf,
  exportCadFloorToDxf,
  exportCombinedFloorToDxf,
} from '../../utils/cadDxfExport';
import {
  applyPolarLock,
  buildSnapIndex,
  cloneFloorToTarget,
  createCadId,
  createEmptyCadFloorPlan,
  detectAllClosedRooms,
  detectEnclosedRoomAtPoint,
  detectWallJoinHint,
  dist,
  findSnapPoint,
  formatFloorMatchLabel,
  getFloorHeight,
  isPointInColumn,
  markFloorModified,
  mergeAndHealWalls,
  nextRoomCode,
  pointInPolygon,
  pointToSegmentDist,
  projectPointOnSegment,
  roundCad,
  roundCad2,
  sanitizeCadFloorPlan,
  splitWallAtIntersectionsOrMidpoint,
  syncRoomsToWalls,
  wallLength,
  type DetectedRoomCandidate,
  type SnapResult,
  type WallJoinHint,
} from '../../utils/cadGeometry';
import {
  fitViewportToPlan,
  renderCadPlan,
  screenToWorld,
  worldToScreen,
  type CadColumnPreview,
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
  type DxfExportRequest,
  type SheetExportFormat,
  type SheetExportRequest,
} from './MiniCadModals';
import { MiniCadQuickLengthModal } from './MiniCadQuickLengthModal';
import { AutoLayoutView } from './AutoLayoutView';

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

function isTargetLocked(base: CadFloorPlan, target: CadSelection): boolean {
  if (!target) return false;
  if (target.kind === 'wall') {
    const w = base.walls.find((item) => item.id === target.id);
    return Boolean(w?.locked || w?.openings.some((o) => o.locked));
  }
  if (target.kind === 'column') {
    return Boolean(base.columns.find((item) => item.id === target.id)?.locked);
  }
  if (target.kind === 'opening') {
    const w = base.walls.find((item) => item.id === target.wallId);
    const o = w?.openings.find((item) => item.id === target.id);
    return Boolean(o?.locked || w?.locked);
  }
  if (target.kind === 'room') {
    return Boolean(base.rooms.find((item) => item.id === target.id)?.locked);
  }
  if (target.kind === 'dimension') {
    return Boolean(base.dimensions.find((item) => item.id === target.id)?.locked);
  }
  if (target.kind === 'rect') {
    return Boolean((base.rectangles ?? []).find((item) => item.id === target.id)?.locked);
  }
  if (target.kind === 'circle') {
    return Boolean((base.circles ?? []).find((item) => item.id === target.id)?.locked);
  }
  return Boolean(base.sketchLines.find((item) => item.id === target.id)?.locked);
}

function toggleTargetLockInPlan(
  base: CadFloorPlan,
  target: NonNullable<CadSelection>
): { nextPlan: CadFloorPlan; locked: boolean } {
  if (target.kind === 'wall') {
    let locked = false;
    const walls = base.walls.map((w) => {
      if (w.id !== target.id) return w;
      locked = !w.locked;
      return { ...w, locked };
    });
    return { nextPlan: { ...base, walls }, locked };
  }
  if (target.kind === 'column') {
    let locked = false;
    const columns = base.columns.map((c) => {
      if (c.id !== target.id) return c;
      locked = !c.locked;
      return { ...c, locked };
    });
    return { nextPlan: { ...base, columns }, locked };
  }
  if (target.kind === 'opening') {
    let locked = false;
    const walls = base.walls.map((w) => {
      if (w.id !== target.wallId) return w;
      return {
        ...w,
        openings: w.openings.map((o) => {
          if (o.id !== target.id) return o;
          locked = !o.locked;
          return { ...o, locked };
        }),
      };
    });
    return { nextPlan: { ...base, walls }, locked };
  }
  if (target.kind === 'room') {
    let locked = false;
    const rooms = base.rooms.map((r) => {
      if (r.id !== target.id) return r;
      locked = !r.locked;
      return { ...r, locked };
    });
    return { nextPlan: { ...base, rooms }, locked };
  }
  if (target.kind === 'dimension') {
    let locked = false;
    const dimensions = base.dimensions.map((d) => {
      if (d.id !== target.id) return d;
      locked = !d.locked;
      return { ...d, locked };
    });
    return { nextPlan: { ...base, dimensions }, locked };
  }
  if (target.kind === 'rect') {
    let locked = false;
    const rectangles = (base.rectangles ?? []).map((r) => {
      if (r.id !== target.id) return r;
      locked = !r.locked;
      return { ...r, locked };
    });
    return { nextPlan: { ...base, rectangles }, locked };
  }
  if (target.kind === 'circle') {
    let locked = false;
    const circles = (base.circles ?? []).map((c) => {
      if (c.id !== target.id) return c;
      locked = !c.locked;
      return { ...c, locked };
    });
    return { nextPlan: { ...base, circles }, locked };
  }
  let locked = false;
  const sketchLines = base.sketchLines.map((s) => {
    if (s.id !== target.id) return s;
    locked = !s.locked;
    return { ...s, locked };
  });
  return { nextPlan: { ...base, sketchLines }, locked };
}

function removeTargetFromPlan(
  base: CadFloorPlan,
  target: CadSelection
): { nextPlan: CadFloorPlan; removed: boolean } {
  if (!target || isTargetLocked(base, target)) return { nextPlan: base, removed: false };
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
  /** When set, resizes an existing wall instead of creating a new segment */
  editWallId?: string;
}

type DragHandleKind =
  | 'wall-start'
  | 'wall-end'
  | 'wall-mid'
  | 'wall-body'
  | 'sketch-start'
  | 'sketch-end'
  | 'sketch-body'
  | 'rect-nw'
  | 'rect-ne'
  | 'rect-se'
  | 'rect-sw'
  | 'rect-body'
  | 'circle-r'
  | 'circle-body'
  | 'column-body'
  | 'opening-body'
  | 'dim-mid';

interface LinkedEndpoint {
  wallId: string;
  end: 'start' | 'end';
}

interface ActiveDragSession {
  selection: NonNullable<CadSelection>;
  handle: DragHandleKind;
  startLocal: { x: number; y: number };
  startWorld: CadPoint;
  basePlan: CadFloorPlan;
  activated: boolean;
  dirty: boolean;
  linkedStart: LinkedEndpoint[];
  linkedEnd: LinkedEndpoint[];
  excludeWallIds: Set<string>;
}

function findLinkedWallEndpoints(
  walls: CadWall[],
  pt: CadPoint,
  excludeWallId: string,
  tol = 0.045
): LinkedEndpoint[] {
  const out: LinkedEndpoint[] = [];
  for (const w of walls) {
    if (w.id === excludeWallId) continue;
    if (Math.hypot(w.x1 - pt.x, w.y1 - pt.y) <= tol) {
      out.push({ wallId: w.id, end: 'start' });
    } else if (Math.hypot(w.x2 - pt.x, w.y2 - pt.y) <= tol) {
      out.push({ wallId: w.id, end: 'end' });
    }
  }
  return out;
}

function hitTestSelectionHandle(
  local: { x: number; y: number },
  targetPlan: CadFloorPlan,
  sel: CadSelection,
  vp: CadViewport,
  tolPx = 22
): DragHandleKind | null {
  if (!sel) return null;
  const check = (wx: number, wy: number) => {
    const s = worldToScreen({ x: wx, y: wy }, vp);
    return Math.hypot(local.x - s.x, local.y - s.y) <= tolPx;
  };
  if (sel.kind === 'wall') {
    const w = targetPlan.walls.find((i) => i.id === sel.id);
    if (!w) return null;
    if (check(w.x1, w.y1)) return 'wall-start';
    if (check(w.x2, w.y2)) return 'wall-end';
    if (check((w.x1 + w.x2) * 0.5, (w.y1 + w.y2) * 0.5)) return 'wall-mid';
  } else if (sel.kind === 'sketch') {
    const sl = targetPlan.sketchLines.find((i) => i.id === sel.id);
    if (!sl) return null;
    if (check(sl.x1, sl.y1)) return 'sketch-start';
    if (check(sl.x2, sl.y2)) return 'sketch-end';
  } else if (sel.kind === 'rect') {
    const r = (targetPlan.rectangles ?? []).find((i) => i.id === sel.id);
    if (!r) return null;
    if (check(r.x, r.y + r.height)) return 'rect-nw';
    if (check(r.x + r.width, r.y + r.height)) return 'rect-ne';
    if (check(r.x + r.width, r.y)) return 'rect-se';
    if (check(r.x, r.y)) return 'rect-sw';
  } else if (sel.kind === 'circle') {
    const c = (targetPlan.circles ?? []).find((i) => i.id === sel.id);
    if (!c) return null;
    if (check(c.cx + c.radius, c.cy)) return 'circle-r';
    if (check(c.cx, c.cy)) return 'circle-body';
  } else if (sel.kind === 'column') {
    const col = targetPlan.columns.find((i) => i.id === sel.id);
    if (!col) return null;
    if (check(col.x, col.y)) return 'column-body';
  } else if (sel.kind === 'opening') {
    const w = targetPlan.walls.find((i) => i.id === sel.wallId);
    const op = w?.openings.find((i) => i.id === sel.id);
    if (!w || !op) return null;
    const len = wallLength(w);
    if (len < 0.05) return null;
    const px = w.x1 + ((w.x2 - w.x1) * op.offsetFromStart) / len;
    const py = w.y1 + ((w.y2 - w.y1) * op.offsetFromStart) / len;
    if (check(px, py)) return 'opening-body';
  } else if (sel.kind === 'dimension') {
    const d = targetPlan.dimensions.find((i) => i.id === sel.id);
    if (!d) return null;
    const len = Math.hypot(d.x2 - d.x1, d.y2 - d.y1) || 1;
    const nx = -(d.y2 - d.y1) / len;
    const ny = (d.x2 - d.x1) / len;
    const off = d.offset || 0.45;
    if (check((d.x1 + d.x2) * 0.5 + nx * off, (d.y1 + d.y2) * 0.5 + ny * off)) return 'dim-mid';
  }
  return null;
}

function defaultBodyHandle(sel: NonNullable<CadSelection>): DragHandleKind | null {
  switch (sel.kind) {
    case 'wall':
      return 'wall-body';
    case 'sketch':
      return 'sketch-body';
    case 'rect':
      return 'rect-body';
    case 'circle':
      return 'circle-body';
    case 'column':
      return 'column-body';
    case 'opening':
      return 'opening-body';
    case 'dimension':
      return 'dim-mid';
    default:
      return null;
  }
}

function remapWallOpeningsAfterMove(origWall: CadWall, nextWall: CadWall): CadOpening[] {
  if (origWall.openings.length === 0) return [];
  const oldLen = wallLength(origWall);
  const newLen = wallLength(nextWall);
  if (oldLen < 0.04 || newLen < 0.04) return [];
  const oux = (origWall.x2 - origWall.x1) / oldLen;
  const ouy = (origWall.y2 - origWall.y1) / oldLen;
  const nux = (nextWall.x2 - nextWall.x1) / newLen;
  const nuy = (nextWall.y2 - nextWall.y1) / newLen;
  return origWall.openings
    .map((op) => {
      const cx = origWall.x1 + oux * op.offsetFromStart;
      const cy = origWall.y1 + ouy * op.offsetFromStart;
      const proj = (cx - nextWall.x1) * nux + (cy - nextWall.y1) * nuy;
      const safeW = Math.min(op.width, Math.max(0.25, newLen - 0.04));
      const off = Math.max(safeW / 2 + 0.02, Math.min(newLen - safeW / 2 - 0.02, proj));
      return { ...op, width: roundCad2(safeW), offsetFromStart: roundCad(off) };
    })
    .filter((op) => newLen >= op.width + 0.04);
}

/**
 * Decimal-safe inline numeric input that avoids stripping trailing dots (e.g. "3.")
 * or spamming Undo history while typing; commits cleanly on Enter or blur.
 */
const NumericInlineInput: React.FC<{
  value: number;
  min?: number;
  max?: number;
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
  onCommit: (next: number) => void;
}> = ({ value, min = 0.05, max = 500, ariaLabel, className, disabled, onCommit }) => {
  const formatVal = (n: number) =>
    Number.isFinite(n) ? (Math.round(n * 100) / 100).toFixed(2).replace(/\.?0+$/, '') : '0';
  const [focused, setFocused] = useState(false);
  const [text, setText] = useState(() => formatVal(value));
  const skipNextBlurRef = useRef(false);

  useEffect(() => {
    if (!focused) setText(formatVal(value));
  }, [value, focused]);

  const commit = (raw = text) => {
    const parsed = parseDecimalInput(raw);
    if (Number.isFinite(parsed)) {
      const safeMax = Math.max(min, max);
      const clamped = Math.min(safeMax, Math.max(min, parsed));
      if (Math.abs(clamped - value) > 1e-4) onCommit(clamped);
      setText(formatVal(clamped));
    } else {
      setText(formatVal(value));
    }
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      dir="ltr"
      disabled={disabled}
      aria-label={ariaLabel}
      value={text}
      onFocus={(e) => {
        skipNextBlurRef.current = false;
        setFocused(true);
        e.currentTarget.select();
      }}
      onChange={(e) => {
        setText(sanitizeDecimalDraft(e.target.value));
      }}
      onBlur={() => {
        setFocused(false);
        if (skipNextBlurRef.current) {
          skipNextBlurRef.current = false;
          return;
        }
        commit();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          skipNextBlurRef.current = true;
          commit(e.currentTarget.value);
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          skipNextBlurRef.current = true;
          setText(formatVal(value));
          e.currentTarget.blur();
        }
      }}
      className={className}
    />
  );
};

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

  const hasActiveFloor = Boolean(activeBlock && activeFloor);

  const plan: CadFloorPlan = useMemo(
    () => sanitizeCadFloorPlan(activeFloor?.cadPlan),
    [activeFloor?.cadPlan]
  );

  const onUpdateBlockRef = useRef(onUpdateBlock);
  onUpdateBlockRef.current = onUpdateBlock;
  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;

  // Drawing mode: Parametric Auto-Layout vs Manual 2D CAD
  const [cadMode, setCadMode] = useState<'auto' | 'manual'>(() => {
    const firstFloor = project.blocks[0]?.floors[0];
    if (!firstFloor) return 'manual';
    if ((firstFloor.autoLayout?.roomPlacements?.length ?? 0) > 0) return 'auto';
    const hasManual =
      (firstFloor.cadPlan?.walls?.length ?? 0) > 0 ||
      (firstFloor.cadPlan?.columns?.length ?? 0) > 0 ||
      (firstFloor.cadPlan?.sketchLines?.length ?? 0) > 0;
    if (!hasManual && (firstFloor.spaces?.length ?? 0) > 0) return 'auto';
    return 'manual';
  });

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
  const [chainMode, setChainMode] = useState(true);
  const [autoMergeWalls, setAutoMergeWalls] = useState(true);
  const [chainAnchor, setChainAnchor] = useState<CadPoint | null>(null);
  const [showGrid, setShowGrid] = useState(true);
  const [autoNumericInput, setAutoNumericInput] = useState(false);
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

  const [shapeFilled, setShapeFilled] = useState(false);
  const [rectAsWalls, setRectAsWalls] = useState(false);

  // Eraser state & synchronous drag-sweep refs (batched into 1 commit on pointerup)
  const [eraseFilter, setEraseFilter] = useState<CadEraseFilter>('all');
  const [eraserSizePx, setEraserSizePx] = useState<number>(24);
  const [confirmClearFloor, setConfirmClearFloor] = useState(false);
  const eraseDraggingRef = useRef(false);
  const eraseSnapshotRef = useRef<CadFloorPlan | null>(null);
  const eraseLastWorldRef = useRef<CadPoint | null>(null);
  const eraseCountRef = useRef(0);
  const eraseTouchedWallsRef = useRef(false);

  // Synchronous plan & block/floor refs so commits and 60fps renders never read stale closures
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
  const pastRef = useRef<CadFloorPlan[]>(past);
  pastRef.current = past;
  const futureRef = useRef<CadFloorPlan[]>(future);
  futureRef.current = future;

  // Modals, Drawers & non-blocking newly-closed room suggestion banner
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
  const [suggestedRoom, setSuggestedRoom] = useState<{
    candidate: DetectedRoomCandidate;
    code: string;
  } | null>(null);

  // =========================================================================
  // 60fps Ref-Driven Canvas State (zero React re-renders during pointer moves)
  // =========================================================================
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasSizeRef = useRef({ width: 800, height: 500 });
  const canvasPixelSizeRef = useRef({ w: 0, h: 0 });
  const canvasRectRef = useRef({ left: 0, top: 0 });
  const viewportRef = useRef<CadViewport>({ offsetX: 400, offsetY: 250, zoom: 56 });
  const fittedFloorKeyRef = useRef<string>('');

  const livePlanRef = useRef<CadFloorPlan | null>(null);
  const draftRef = useRef<CadDraftOverlay | null>(null);
  const draftSnapKindRef = useRef<SnapResult['kind'] | null>(null);
  const snapRef = useRef<SnapResult | null>(null);
  const joinHintRef = useRef<WallJoinHint | null>(null);
  const eraserCursorRef = useRef<{ x: number; y: number } | null>(null);
  const eraseHoverRef = useRef<CadSelection>(null);
  const openingPreviewRef = useRef<CadOpeningPreview | null>(null);
  const columnPreviewRef = useRef<CadColumnPreview | null>(null);
  const typedLengthRef = useRef<string>('');
  const hoverHandleRef = useRef<string | null>(null);
  const activeDragRef = useRef<ActiveDragSession | null>(null);
  const chainLoopStartRef = useRef<CadPoint | null>(null);
  const pointerDownLocalRef = useRef<{ x: number; y: number } | null>(null);
  const pointerMovedEnoughRef = useRef(false);
  const rafIdRef = useRef<number | null>(null);

  // Read-only synced refs for rAF renderer & native listeners
  const toolRef = useRef(tool);
  toolRef.current = tool;
  const showGridRef = useRef(showGrid);
  showGridRef.current = showGrid;
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const chainAnchorRef = useRef(chainAnchor);
  chainAnchorRef.current = chainAnchor;
  const eraserSizePxRef = useRef(eraserSizePx);
  eraserSizePxRef.current = eraserSizePx;
  const suggestedRoomRef = useRef(suggestedRoom);
  suggestedRoomRef.current = suggestedRoom;
  const autoMergeWallsRef = useRef(autoMergeWalls);
  autoMergeWallsRef.current = autoMergeWalls;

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

  const renderNow = useCallback(() => {
    rafIdRef.current = null;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { width, height } = canvasSizeRef.current;
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;

    // Clamp pixel backing store to safe mobile GPU/WebView limits (<= 4096px edge, <= 8M pixels)
    const rawDpr = Math.min(window.devicePixelRatio || 1, 2);
    const maxDimScale = Math.min(4096 / width, 4096 / height);
    const areaScale = Math.sqrt(8_000_000 / Math.max(1, width * height));
    const dpr = Math.max(0.5, Math.min(rawDpr, maxDimScale, areaScale));
    const targetW = Math.max(1, Math.floor(width * dpr));
    const targetH = Math.max(1, Math.floor(height * dpr));
    // Avoid reallocating the GPU/CPU backing store on every frame!
    if (canvasPixelSizeRef.current.w !== targetW || canvasPixelSizeRef.current.h !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      canvasPixelSizeRef.current.w = targetW;
      canvasPixelSizeRef.current.h = targetH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Self-heal viewport if it ever became NaN/Infinity after an interrupted gesture
    const vp = viewportRef.current;
    if (
      !Number.isFinite(vp.zoom) ||
      vp.zoom < 4 ||
      vp.zoom > 1000 ||
      !Number.isFinite(vp.offsetX) ||
      !Number.isFinite(vp.offsetY)
    ) {
      viewportRef.current = fitViewportToPlan(planRef.current, width, height, 76);
    }

    const activeTool = toolRef.current;
    const ec = eraserCursorRef.current;
    try {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.save();
      renderCadPlan(
        ctx,
        width,
        height,
        livePlanRef.current ?? planRef.current,
        viewportRef.current,
        {
          theme: 'dark',
          showGrid: showGridRef.current,
          selection: selectionRef.current,
          showHandles: activeTool === 'select' && !panOriginRef.current,
          activeHandle: activeDragRef.current?.handle ?? hoverHandleRef.current,
          eraseHover: eraseHoverRef.current,
          openingPreview: openingPreviewRef.current,
          columnPreview: columnPreviewRef.current,
          closedRoomPreview: suggestedRoomRef.current?.candidate.polygon ?? null,
          chainAnchor: chainAnchorRef.current,
          eraserCursor: activeTool === 'erase' && ec ? { x: ec.x, y: ec.y, radiusPx: eraserSizePxRef.current } : null,
          draft: draftRef.current,
          snap: snapRef.current,
          joinHint: joinHintRef.current,
          typedLength: typedLengthRef.current || null,
        }
      );
    } catch (err) {
      console.error('CAD render frame skipped:', err);
    } finally {
      try {
        ctx.restore();
      } catch {
        // ignore restore error
      }
    }
  }, []);

  const scheduleRender = useCallback(() => {
    if (rafIdRef.current !== null) return;
    rafIdRef.current = window.requestAnimationFrame(renderNow);
  }, [renderNow]);

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
      }
    };
  }, []);

  // Re-paint once whenever discrete committed state changes
  useEffect(() => {
    scheduleRender();
  }, [plan, showGrid, selection, tool, chainAnchor, eraserSizePx, suggestedRoom, scheduleRender]);

  const clearTransientOverlays = useCallback(() => {
    draftRef.current = null;
    draftSnapKindRef.current = null;
    snapRef.current = null;
    joinHintRef.current = null;
    eraseHoverRef.current = null;
    eraserCursorRef.current = null;
    openingPreviewRef.current = null;
    columnPreviewRef.current = null;
    typedLengthRef.current = '';
    hoverHandleRef.current = null;
    draftStartRef.current = null;
    activeDragRef.current = null;
    livePlanRef.current = null;
  }, []);

  const selectTool = useCallback(
    (next: CadTool) => {
      setTool(next);
      if (next !== 'select') setSelection(null);
      if (next !== 'wall' && next !== 'sketch') {
        setChainAnchor(null);
        chainLoopStartRef.current = null;
      }
      setConfirmClearFloor(false);
      clearTransientOverlays();
      scheduleRender();
    },
    [clearTransientOverlays, scheduleRender]
  );

  // Reset history & fit viewport when switching floor
  const floorKey = `${activeBlock?.id ?? ''}:${activeFloor?.id ?? ''}`;
  const prevFloorKeyRef = useRef<string>('');
  useEffect(() => {
    if (!activeFloor || floorKey === prevFloorKeyRef.current) return;
    prevFloorKeyRef.current = floorKey;
    pastRef.current = [];
    futureRef.current = [];
    setPast([]);
    setFuture([]);
    setSelection(null);
    setChainAnchor(null);
    chainLoopStartRef.current = null;
    setConfirmClearFloor(false);
    setPendingLength(null);
    setPendingRoom(null);
    setSuggestedRoom(null);
    clearTransientOverlays();
    const { width, height } = canvasSizeRef.current;
    if (width > 100 && height > 100) {
      viewportRef.current = fitViewportToPlan(planRef.current, width, height, 76);
      fittedFloorKeyRef.current = floorKey;
    } else {
      fittedFloorKeyRef.current = '';
    }
    scheduleRender();
  }, [floorKey, activeFloor, clearTransientOverlays, scheduleRender]);

  // Observe container resize & cache canvas bounding rect (avoids layout reflow during pointermove)
  useEffect(() => {
    if (!hasActiveFloor || cadMode !== 'manual') return;
    const el = containerRef.current;
    if (!el) return;
    canvasPixelSizeRef.current = { w: 0, h: 0 };
    let scrollRaf: number | null = null;
    const updateSize = (forceRender: boolean) => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const w = Math.floor(rect.width);
        const h = Math.floor(rect.height);
        const sizeChanged = canvasSizeRef.current.width !== w || canvasSizeRef.current.height !== h;
        canvasSizeRef.current = { width: w, height: h };
        canvasRectRef.current = { left: rect.left, top: rect.top };
        let fitted = false;
        if (fittedFloorKeyRef.current !== prevFloorKeyRef.current && prevFloorKeyRef.current) {
          viewportRef.current = fitViewportToPlan(planRef.current, w, h, 76);
          fittedFloorKeyRef.current = prevFloorKeyRef.current;
          fitted = true;
        }
        if (forceRender || sizeChanged || fitted) {
          scheduleRender();
        }
      }
    };
    const updateRectOnScroll = () => {
      if (scrollRaf !== null) return;
      scrollRaf = window.requestAnimationFrame(() => {
        scrollRaf = null;
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          canvasRectRef.current = { left: rect.left, top: rect.top };
        }
      });
    };
    updateSize(true);
    const ro = new ResizeObserver(() => updateSize(false));
    ro.observe(el);
    window.addEventListener('scroll', updateRectOnScroll, { capture: true, passive: true });
    return () => {
      if (scrollRaf !== null) window.cancelAnimationFrame(scrollRaf);
      ro.disconnect();
      window.removeEventListener('scroll', updateRectOnScroll, true);
    };
  }, [hasActiveFloor, cadMode, scheduleRender]);

  // Native non-passive wheel zoom (prevents passive event listener warnings & page scroll)
  useEffect(() => {
    if (!hasActiveFloor || cadMode !== 'manual') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      canvasRectRef.current = { left: rect.left, top: rect.top };
      const lx = e.clientX - rect.left;
      const ly = e.clientY - rect.top;
      const vp = viewportRef.current;
      const before = screenToWorld(lx, ly, vp);
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      const nextZoom = Math.max(14, Math.min(260, vp.zoom * factor));
      const nextOffsetX = lx - before.x * nextZoom;
      const nextOffsetY = ly + before.y * nextZoom;
      if (Number.isFinite(nextZoom) && Number.isFinite(nextOffsetX) && Number.isFinite(nextOffsetY)) {
        viewportRef.current = { zoom: nextZoom, offsetX: nextOffsetX, offsetY: nextOffsetY };
        scheduleRender();
      }
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [hasActiveFloor, cadMode, scheduleRender]);

  // Mutate active floor helper (reads latest refs so rapid commits never clobber)
  const updateActiveFloor = useCallback((updater: (floor: Floor) => Floor) => {
    const blk = activeBlockRef.current;
    const fl = activeFloorRef.current;
    if (!blk || !fl) return;
    const nextFloor = updater(fl);
    const nextBlock: Block = {
      ...blk,
      floors: blk.floors.map((f) => (f.id === fl.id ? nextFloor : f)),
      updatedAt: new Date().toISOString(),
    };
    activeFloorRef.current = nextFloor;
    activeBlockRef.current = nextBlock;
    onUpdateBlockRef.current(nextBlock);
  }, []);

  const handleCommitAutoLayoutFloor = useCallback(
    (nextSpaces: Space[], nextLayout: ParametricFloorLayout, markModified = true) => {
      updateActiveFloor((fl) => {
        const updated: Floor = { ...fl, spaces: nextSpaces, autoLayout: nextLayout };
        return markModified ? markFloorModified(updated) : updated;
      });
    },
    [updateActiveFloor]
  );

  // Commit CAD plan with Undo history + mark matched floor modified
  const commitPlan = useCallback(
    (nextPlan: CadFloorPlan, pushHistory = true) => {
      const prevPlan = planRef.current;
      if (pushHistory) {
        const nextPast = [...pastRef.current.slice(-39), prevPlan];
        pastRef.current = nextPast;
        futureRef.current = [];
        setPast(nextPast);
        setFuture([]);
      }
      const stamped: CadFloorPlan = {
        ...nextPlan,
        includeInBoq: nextPlan.includeInBoq ?? true,
        updatedAt: new Date().toISOString(),
      };
      planRef.current = stamped;
      livePlanRef.current = null;
      updateActiveFloor((f) => markFloorModified({ ...f, cadPlan: stamped }));
    },
    [updateActiveFloor]
  );

  // Smart wall pipeline: merge/heal walls + keep tagged rooms synced + detect newly closed untagged room
  const applyWallsAndSync = useCallback(
    (
      basePlan: CadFloorPlan,
      candidateWalls: CadWall[],
      activeWallIds?: string[],
      options?: { forceMerge?: boolean; checkNewRoom?: boolean; selectedWallId?: string }
    ) => {
      let finalWalls = candidateWalls;
      let mergedCount = 0;
      let weldedCount = 0;
      let idMap: Map<string, string> | undefined;

      if (autoMergeWallsRef.current || options?.forceMerge) {
        try {
          const res = mergeAndHealWalls(
            candidateWalls,
            activeWallIds && activeWallIds.length > 0 ? { activeWallIds } : undefined
          );
          finalWalls = res.walls;
          mergedCount = res.mergedCount;
          weldedCount = res.weldedCount;
          idMap = res.idMap;
        } catch (err) {
          console.error('Wall auto-merge fallback:', err);
          finalWalls = candidateWalls;
        }
      }

      let syncedRooms = basePlan.rooms;
      let candidates: DetectedRoomCandidate[] = [];
      try {
        const synced = syncRoomsToWalls(basePlan.rooms, finalWalls, idMap);
        syncedRooms = synced.rooms;
        candidates = synced.candidates;
      } catch (err) {
        console.error('Room sync fallback:', err);
      }
      const nextPlan: CadFloorPlan = {
        ...basePlan,
        walls: finalWalls,
        rooms: syncedRooms,
      };

      let closedNewRoom = false;
      if (options?.checkNewRoom) {
        const untagged = candidates.find((cand) => {
          const center = { x: cand.labelX, y: cand.labelY };
          return !syncedRooms.some((r) => pointInPolygon(center, r.polygon));
        });
        if (untagged) {
          closedNewRoom = true;
          setSuggestedRoom({
            candidate: untagged,
            code: nextRoomCode(syncedRooms),
          });
        }
      }

      const selId = options?.selectedWallId;
      const resolvedWallId = selId ? (idMap?.get(selId) ?? selId) : undefined;
      return { nextPlan, mergedCount, weldedCount, resolvedWallId, closedNewRoom };
    },
    []
  );

  const handleUndo = useCallback(() => {
    const prev = pastRef.current;
    if (prev.length === 0) return;
    const previous = prev[prev.length - 1];
    const current = planRef.current;
    const nextPast = prev.slice(0, -1);
    const nextFuture = [current, ...futureRef.current.slice(0, 39)];
    pastRef.current = nextPast;
    futureRef.current = nextFuture;
    setPast(nextPast);
    setFuture(nextFuture);
    setSelection(null);
    setSuggestedRoom(null);
    clearTransientOverlays();
    planRef.current = previous;
    updateActiveFloor((fl) => markFloorModified({ ...fl, cadPlan: previous }));
  }, [clearTransientOverlays, updateActiveFloor]);

  const handleRedo = useCallback(() => {
    const prev = futureRef.current;
    if (prev.length === 0) return;
    const next = prev[0];
    const current = planRef.current;
    const nextPast = [...pastRef.current.slice(-39), current];
    const nextFuture = prev.slice(1);
    pastRef.current = nextPast;
    futureRef.current = nextFuture;
    setPast(nextPast);
    setFuture(nextFuture);
    setSelection(null);
    setSuggestedRoom(null);
    clearTransientOverlays();
    planRef.current = next;
    updateActiveFloor((fl) => markFloorModified({ ...fl, cadPlan: next }));
  }, [clearTransientOverlays, updateActiveFloor]);

  // Delete currently selected element (protected when individually locked)
  const deleteSelection = useCallback(() => {
    const sel = selectionRef.current;
    if (!sel) return;
    if (isTargetLocked(planRef.current, sel)) {
      onNotifyRef.current('الشكل مقفل — فك القفل أولاً لحذفه');
      return;
    }
    const { nextPlan, removed } = removeTargetFromPlan(planRef.current, sel);
    if (removed) {
      if (sel.kind === 'wall') {
        const { rooms } = syncRoomsToWalls(nextPlan.rooms, nextPlan.walls);
        commitPlan({ ...nextPlan, rooms });
      } else {
        commitPlan(nextPlan);
      }
    }
    setSelection(null);
    setSuggestedRoom(null);
  }, [commitPlan]);

  // Toggle individual lock on currently selected shape
  const toggleLockSelection = useCallback(() => {
    const sel = selectionRef.current;
    if (!sel) return;
    const { nextPlan, locked } = toggleTargetLockInPlan(planRef.current, sel);
    commitPlan(nextPlan);
    onNotifyRef.current(
      locked
        ? 'تم قفل الشكل — محمي من التحريك والتعديل والحذف'
        : 'تم فك قفل الشكل — جاهز للتعديل'
    );
  }, [commitPlan]);

  // Fast local coordinate lookup using cached rect (refresh on pointerdown/resize/scroll)
  const getLocalPoint = (clientX: number, clientY: number) => ({
    x: clientX - canvasRectRef.current.left,
    y: clientY - canvasRectRef.current.top,
  });

  // Finalize wall / sketch / dimension after drag, tap-to-tap, keyboard length, or quick modal
  const finalizeSegment = useCallback(
    (mode: 'wall' | 'sketch' | 'dimension', start: CadPoint, end: CadPoint) => {
      const len = dist(start, end);
      if (len < 0.05) return;
      const sx = roundCad(start.x);
      const sy = roundCad(start.y);
      const ex = roundCad(end.x);
      const ey = roundCad(end.y);
      const currentPlan = planRef.current;
      const fl = activeFloorRef.current;

      if (mode === 'wall') {
        const newWall: CadWall = {
          id: createCadId('wall'),
          x1: sx,
          y1: sy,
          x2: ex,
          y2: ey,
          thickness: wallThickness,
          height: getFloorHeight(fl),
          color: strokeColor,
          lineWeight,
          openings: [],
          includePlaster: true,
          includePaint: true,
        };
        const { nextPlan, mergedCount, resolvedWallId, closedNewRoom } = applyWallsAndSync(
          currentPlan,
          [...currentPlan.walls, newWall],
          [newWall.id],
          { checkNewRoom: true, selectedWallId: newWall.id }
        );
        commitPlan(nextPlan);
        if (resolvedWallId && nextPlan.walls.some((w) => w.id === resolvedWallId)) {
          setSelection({ kind: 'wall', id: resolvedWallId });
        }
        if (mergedCount > 0) {
          onNotifyRef.current('تم دمج الجدار تلقائياً مع الجدار المجاور');
        }
        if (chainMode) {
          const loopStart = chainLoopStartRef.current;
          const closedLoop =
            closedNewRoom || (loopStart !== null && Math.hypot(ex - loopStart.x, ey - loopStart.y) <= 0.08);
          if (closedLoop) {
            setChainAnchor(null);
            chainLoopStartRef.current = null;
          } else {
            if (!loopStart) chainLoopStartRef.current = { x: sx, y: sy };
            setChainAnchor({ x: ex, y: ey });
          }
        }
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
        commitPlan({ ...currentPlan, sketchLines: [...currentPlan.sketchLines, newLine] });
        setSelection({ kind: 'sketch', id: newLine.id });
        if (chainMode) {
          if (!chainLoopStartRef.current) chainLoopStartRef.current = { x: sx, y: sy };
          setChainAnchor({ x: ex, y: ey });
        }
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
        commitPlan({ ...currentPlan, dimensions: [...currentPlan.dimensions, newDim] });
        setSelection({ kind: 'dimension', id: newDim.id });
      }
    },
    [applyWallsAndSync, chainMode, commitPlan, lineWeight, strokeColor, wallThickness]
  );

  // Keyboard shortcuts + AutoCAD-style direct numeric length entry while drawing
  useEffect(() => {
    if (cadMode !== 'manual') return;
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
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }

      // Direct numeric input while a wall/sketch/dimension draft is active
      const curDraft = draftRef.current;
      if (
        curDraft &&
        (curDraft.kind === 'wall' || curDraft.kind === 'sketch' || curDraft.kind === 'dimension')
      ) {
        if (/^[0-9]$/.test(e.key) || e.key === '.' || e.key === ',') {
          e.preventDefault();
          const ch = e.key === ',' ? '.' : e.key;
          const prev = typedLengthRef.current;
          if (ch === '.' && prev.includes('.')) return;
          if (prev.length >= 6) return;
          const nextBuf = ch === '.' && prev === '' ? '0.' : prev + ch;
          typedLengthRef.current = nextBuf;
          const val = parseFloat(nextBuf);
          const dx = curDraft.end.x - curDraft.start.x;
          const dy = curDraft.end.y - curDraft.start.y;
          const curLen = Math.hypot(dx, dy);
          if (Number.isFinite(val) && val >= 0.05 && val <= 500 && curLen > 1e-4) {
            draftRef.current = {
              ...curDraft,
              end: {
                x: roundCad(curDraft.start.x + (dx / curLen) * val),
                y: roundCad(curDraft.start.y + (dy / curLen) * val),
              },
            };
          }
          scheduleRender();
          return;
        }
        if (e.key === 'Backspace' && typedLengthRef.current.length > 0) {
          e.preventDefault();
          typedLengthRef.current = typedLengthRef.current.slice(0, -1);
          scheduleRender();
          return;
        }
        if (e.key === 'Enter' && typedLengthRef.current.length > 0) {
          e.preventDefault();
          const val = parseFloat(typedLengthRef.current);
          const dx = curDraft.end.x - curDraft.start.x;
          const dy = curDraft.end.y - curDraft.start.y;
          const curLen = Math.hypot(dx, dy);
          if (Number.isFinite(val) && val >= 0.05 && val <= 500 && curLen > 1e-4) {
            const end = {
              x: curDraft.start.x + (dx / curLen) * val,
              y: curDraft.start.y + (dy / curLen) * val,
            };
            const { kind, start } = curDraft;
            typedLengthRef.current = '';
            draftRef.current = null;
            draftStartRef.current = null;
            joinHintRef.current = null;
            finalizeSegment(kind, start, end);
            scheduleRender();
          }
          return;
        }
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectionRef.current) {
          e.preventDefault();
          deleteSelection();
        }
      } else if (e.key === 'Escape') {
        clearTransientOverlays();
        setSelection(null);
        setChainAnchor(null);
        chainLoopStartRef.current = null;
        setConfirmClearFloor(false);
        setSuggestedRoom(null);
        scheduleRender();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cadMode, clearTransientOverlays, deleteSelection, finalizeSegment, handleRedo, handleUndo, scheduleRender]);

  // Hit-testing with optional erase filter against an arbitrary plan snapshot
  const hitTestPlan = useCallback(
    (
      worldPt: CadPoint,
      targetPlan: CadFloorPlan,
      filter: CadEraseFilter = 'all',
      tolPx = 18
    ): CadSelection => {
      const tol = Math.max(0.18, tolPx / viewportRef.current.zoom);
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
    []
  );

  // Swept eraser (interpolates between points so fast swipes never skip thin lines; commits ONCE on pointerup)
  const eraseAlongSegment = useCallback(
    (fromW: CadPoint, toW: CadPoint) => {
      const tolWorld = Math.max(0.18, eraserSizePxRef.current / viewportRef.current.zoom);
      const segLen = Math.hypot(toW.x - fromW.x, toW.y - fromW.y);
      const steps = Math.max(1, Math.min(12, Math.ceil(segLen / (tolWorld * 0.5))));
      let working = livePlanRef.current ?? planRef.current;
      let changed = false;

      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const pt = { x: fromW.x + (toW.x - fromW.x) * t, y: fromW.y + (toW.y - fromW.y) * t };
        // Drain up to 3 overlapping items at this spot
        for (let k = 0; k < 3; k++) {
          const hit = hitTestPlan(pt, working, eraseFilter, eraserSizePxRef.current);
          if (!hit || isTargetLocked(working, hit)) break;
          const { nextPlan, removed } = removeTargetFromPlan(working, hit);
          if (!removed) break;
          if (hit.kind === 'wall') eraseTouchedWallsRef.current = true;
          working = nextPlan;
          eraseCountRef.current += 1;
          changed = true;
        }
      }

      if (changed) {
        livePlanRef.current = working;
        eraseHoverRef.current = null;
        scheduleRender();
      }
    },
    [eraseFilter, hitTestPlan, scheduleRender]
  );

  // Compute snapped opening preview & live distances to both wall corners
  const computeOpeningPlacement = useCallback(
    (rawWorld: CadPoint): CadOpeningPreview | null => {
      const vpZoom = viewportRef.current.zoom;
      const walls = planRef.current.walls;
      let nearestWall: CadWall | null = null;
      let nearestDist = Math.max(0.55, 36 / vpZoom);
      let nearestOffset = 0;

      for (const w of walls) {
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
        Math.abs(offset - len / 2) <= Math.max(0.08, 12 / vpZoom)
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
      snapSettings.enabled,
      snapSettings.midpoint,
    ]
  );

  // Resolve end point using cached SnapIndex OSNAP + Polar Angle Tracking + optional magnetic wall-edge snap
  const resolveSegmentEnd = useCallback(
    (
      start: CadPoint,
      rawWorld: CadPoint,
      preferWallEdges = false,
      excludeWallIds?: Set<string>,
      basePlanOverride?: CadFloorPlan
    ) => {
      const targetPlan = basePlanOverride ?? planRef.current;
      const snapIndex = buildSnapIndex(targetPlan);
      const vpZoom = viewportRef.current.zoom;
      const directSnap = findSnapPoint(rawWorld, targetPlan, vpZoom, snapSettings, {
        fromPoint: start,
        preferWallEdges,
        excludeWallIds,
        snapIndex,
      });
      if (directSnap && directSnap.kind !== 'grid' && directSnap.kind !== 'tracking') {
        return { endPt: directSnap.point, snapHit: directSnap };
      }
      if (!polarStep) {
        if (directSnap) return { endPt: directSnap.point, snapHit: directSnap };
        return { endPt: { x: roundCad(rawWorld.x), y: roundCad(rawWorld.y) }, snapHit: null };
      }
      const polarPt = applyPolarLock(start, rawWorld, polarStep);
      const polarSnap = findSnapPoint(polarPt, targetPlan, vpZoom, snapSettings, {
        fromPoint: start,
        preferWallEdges,
        excludeWallIds,
        snapIndex,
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
    [polarStep, snapSettings]
  );

  // Compute updated live plan during direct handle/body drag (runs at 60fps with zero React re-renders)
  const updateActiveDrag = useCallback(
    (session: ActiveDragSession, rawWorld: CadPoint) => {
      const base = session.basePlan;
      const snapIndex = buildSnapIndex(base);
      const vpZoom = viewportRef.current.zoom;
      const { handle, selection: sel } = session;
      let nextPlan: CadFloorPlan | null = null;
      snapRef.current = null;
      joinHintRef.current = null;

      if (sel.kind === 'wall') {
        const orig = base.walls.find((w) => w.id === sel.id);
        if (!orig) return;

        if (handle === 'wall-start' || handle === 'wall-end') {
          const isStart = handle === 'wall-start';
          const anchor = isStart ? { x: orig.x2, y: orig.y2 } : { x: orig.x1, y: orig.y1 };
          const { endPt, snapHit } = resolveSegmentEnd(
            anchor,
            rawWorld,
            true,
            session.excludeWallIds,
            base
          );
          if (dist(anchor, endPt) < 0.08) return;
          snapRef.current = snapHit;
          if (autoMergeWallsRef.current) {
            joinHintRef.current = detectWallJoinHint(endPt, base.walls, {
              fromPoint: anchor,
              thickness: orig.thickness,
              excludeWallIds: session.excludeWallIds,
            });
          }
          const linked = isStart ? session.linkedStart : session.linkedEnd;
          nextPlan = {
            ...base,
            walls: base.walls.map((w) => {
              if (w.id === orig.id) {
                const moved: CadWall = isStart
                  ? { ...w, x1: endPt.x, y1: endPt.y }
                  : { ...w, x2: endPt.x, y2: endPt.y };
                return { ...moved, openings: remapWallOpeningsAfterMove(w, moved) };
              }
              const link = linked.find((l) => l.wallId === w.id);
              if (link) {
                const moved: CadWall =
                  link.end === 'start'
                    ? { ...w, x1: endPt.x, y1: endPt.y }
                    : { ...w, x2: endPt.x, y2: endPt.y };
                if (wallLength(moved) < 0.06) return w;
                return { ...moved, openings: remapWallOpeningsAfterMove(w, moved) };
              }
              return w;
            }),
          };
        } else {
          // Slide whole wall (perpendicular if connected to side walls, free if detached)
          let dx = rawWorld.x - session.startWorld.x;
          let dy = rawWorld.y - session.startWorld.y;
          const step = snapSettings.enabled && snapSettings.grid ? Math.max(0.05, snapSettings.gridStep) : 0.05;
          const hasLinks = session.linkedStart.length > 0 || session.linkedEnd.length > 0;
          if (hasLinks) {
            const len = wallLength(orig) || 1;
            const nx = -(orig.y2 - orig.y1) / len;
            const ny = (orig.x2 - orig.x1) / len;
            const alongN = Math.round((dx * nx + dy * ny) / step) * step;
            dx = nx * alongN;
            dy = ny * alongN;
          } else {
            dx = Math.round(dx / step) * step;
            dy = Math.round(dy / step) * step;
          }
          const nx1 = roundCad(orig.x1 + dx);
          const ny1 = roundCad(orig.y1 + dy);
          const nx2 = roundCad(orig.x2 + dx);
          const ny2 = roundCad(orig.y2 + dy);
          nextPlan = {
            ...base,
            walls: base.walls.map((w) => {
              if (w.id === orig.id) return { ...w, x1: nx1, y1: ny1, x2: nx2, y2: ny2 };
              const ls = session.linkedStart.find((l) => l.wallId === w.id);
              if (ls) {
                const moved = ls.end === 'start' ? { ...w, x1: nx1, y1: ny1 } : { ...w, x2: nx1, y2: ny1 };
                return wallLength(moved) >= 0.06
                  ? { ...moved, openings: remapWallOpeningsAfterMove(w, moved) }
                  : w;
              }
              const le = session.linkedEnd.find((l) => l.wallId === w.id);
              if (le) {
                const moved = le.end === 'start' ? { ...w, x1: nx2, y1: ny2 } : { ...w, x2: nx2, y2: ny2 };
                return wallLength(moved) >= 0.06
                  ? { ...moved, openings: remapWallOpeningsAfterMove(w, moved) }
                  : w;
              }
              return w;
            }),
          };
        }
      } else if (sel.kind === 'opening') {
        const wall = base.walls.find((w) => w.id === sel.wallId);
        const origOp = wall?.openings.find((o) => o.id === sel.id);
        if (!wall || !origOp) return;
        const len = wallLength(wall);
        if (len < 0.3) return;
        const proj = projectPointOnSegment(rawWorld, { x: wall.x1, y: wall.y1 }, { x: wall.x2, y: wall.y2 });
        let offset = proj.t * len;
        if (
          snapSettings.enabled &&
          snapSettings.midpoint &&
          Math.abs(offset - len / 2) <= Math.max(0.08, 12 / vpZoom)
        ) {
          offset = len / 2;
        } else {
          offset = Math.round(offset * 20) / 20;
        }
        const clamped = Math.max(origOp.width / 2 + 0.04, Math.min(len - origOp.width / 2 - 0.04, offset));
        const nx = -(wall.y2 - wall.y1) / len;
        const ny = (wall.x2 - wall.x1) / len;
        const signedSide = (rawWorld.x - wall.x1) * nx + (rawWorld.y - wall.y1) * ny;
        const flipThresh = wall.thickness * 0.6 + 0.18;
        const nextSwing: 1 | -1 =
          Math.abs(signedSide) > flipThresh ? (signedSide < 0 ? -1 : 1) : origOp.swingDir === -1 ? -1 : 1;
        nextPlan = {
          ...base,
          walls: base.walls.map((w) =>
            w.id === wall.id
              ? {
                  ...w,
                  openings: w.openings.map((o) =>
                    o.id === origOp.id ? { ...o, offsetFromStart: roundCad(clamped), swingDir: nextSwing } : o
                  ),
                }
              : w
          ),
        };
      } else if (sel.kind === 'column') {
        const orig = base.columns.find((c) => c.id === sel.id);
        if (!orig) return;
        const snapHit = findSnapPoint(rawWorld, base, vpZoom, snapSettings, { snapIndex });
        const pt = snapHit ? snapHit.point : { x: roundCad(rawWorld.x), y: roundCad(rawWorld.y) };
        snapRef.current = snapHit;
        nextPlan = {
          ...base,
          columns: base.columns.map((c) => (c.id === orig.id ? { ...c, x: pt.x, y: pt.y } : c)),
        };
      } else if (sel.kind === 'rect') {
        const orig = (base.rectangles ?? []).find((r) => r.id === sel.id);
        if (!orig) return;
        const snapHit = findSnapPoint(rawWorld, base, vpZoom, snapSettings, { snapIndex });
        const pt = snapHit ? snapHit.point : { x: roundCad(rawWorld.x), y: roundCad(rawWorld.y) };
        snapRef.current = snapHit;
        let { x, y, width, height } = orig;
        if (handle === 'rect-body') {
          const step = snapSettings.enabled && snapSettings.grid ? Math.max(0.05, snapSettings.gridStep) : 0.05;
          const dx = Math.round((rawWorld.x - session.startWorld.x) / step) * step;
          const dy = Math.round((rawWorld.y - session.startWorld.y) / step) * step;
          x = roundCad(orig.x + dx);
          y = roundCad(orig.y + dy);
          snapRef.current = null;
        } else {
          const left = handle === 'rect-nw' || handle === 'rect-sw' ? pt.x : orig.x;
          const right = handle === 'rect-ne' || handle === 'rect-se' ? pt.x : orig.x + orig.width;
          const bottom = handle === 'rect-sw' || handle === 'rect-se' ? pt.y : orig.y;
          const top = handle === 'rect-nw' || handle === 'rect-ne' ? pt.y : orig.y + orig.height;
          x = roundCad(Math.min(left, right));
          y = roundCad(Math.min(bottom, top));
          width = roundCad2(Math.max(0.1, Math.abs(right - left)));
          height = roundCad2(Math.max(0.1, Math.abs(top - bottom)));
        }
        nextPlan = {
          ...base,
          rectangles: (base.rectangles ?? []).map((r) =>
            r.id === orig.id ? { ...r, x, y, width, height } : r
          ),
        };
      } else if (sel.kind === 'circle') {
        const orig = (base.circles ?? []).find((c) => c.id === sel.id);
        if (!orig) return;
        const snapHit = findSnapPoint(rawWorld, base, vpZoom, snapSettings, { snapIndex });
        const pt = snapHit ? snapHit.point : { x: roundCad(rawWorld.x), y: roundCad(rawWorld.y) };
        snapRef.current = snapHit;
        nextPlan = {
          ...base,
          circles: (base.circles ?? []).map((c) =>
            c.id === orig.id
              ? handle === 'circle-r'
                ? { ...c, radius: roundCad2(Math.max(0.1, Math.hypot(pt.x - orig.cx, pt.y - orig.cy))) }
                : { ...c, cx: pt.x, cy: pt.y }
              : c
          ),
        };
      } else if (sel.kind === 'sketch') {
        const orig = base.sketchLines.find((s) => s.id === sel.id);
        if (!orig) return;
        if (handle === 'sketch-start' || handle === 'sketch-end') {
          const isStart = handle === 'sketch-start';
          const anchor = isStart ? { x: orig.x2, y: orig.y2 } : { x: orig.x1, y: orig.y1 };
          const { endPt, snapHit } = resolveSegmentEnd(anchor, rawWorld, false, undefined, base);
          snapRef.current = snapHit;
          nextPlan = {
            ...base,
            sketchLines: base.sketchLines.map((s) =>
              s.id === orig.id
                ? isStart
                  ? { ...s, x1: endPt.x, y1: endPt.y }
                  : { ...s, x2: endPt.x, y2: endPt.y }
                : s
            ),
          };
        } else {
          const step = snapSettings.enabled && snapSettings.grid ? Math.max(0.05, snapSettings.gridStep) : 0.05;
          const dx = Math.round((rawWorld.x - session.startWorld.x) / step) * step;
          const dy = Math.round((rawWorld.y - session.startWorld.y) / step) * step;
          nextPlan = {
            ...base,
            sketchLines: base.sketchLines.map((s) =>
              s.id === orig.id
                ? { ...s, x1: roundCad(orig.x1 + dx), y1: roundCad(orig.y1 + dy), x2: roundCad(orig.x2 + dx), y2: roundCad(orig.y2 + dy) }
                : s
            ),
          };
        }
      } else if (sel.kind === 'dimension') {
        const orig = base.dimensions.find((d) => d.id === sel.id);
        if (!orig) return;
        const len = Math.hypot(orig.x2 - orig.x1, orig.y2 - orig.y1) || 1;
        const nx = -(orig.y2 - orig.y1) / len;
        const ny = (orig.x2 - orig.x1) / len;
        const off = roundCad2((rawWorld.x - orig.x1) * nx + (rawWorld.y - orig.y1) * ny);
        const safeOff = Math.abs(off) < 0.15 ? (off < 0 ? -0.15 : 0.15) : off;
        nextPlan = {
          ...base,
          dimensions: base.dimensions.map((d) => (d.id === orig.id ? { ...d, offset: safeOff } : d)),
        };
      }

      if (nextPlan) {
        session.dirty = true;
        livePlanRef.current = nextPlan;
        scheduleRender();
      }
    },
    [resolveSegmentEnd, scheduleRender, snapSettings]
  );

  const safeSetPointerCapture = (el: HTMLCanvasElement, pointerId: number) => {
    try {
      if (typeof el.setPointerCapture === 'function') {
        el.setPointerCapture(pointerId);
      }
    } catch {
      // Some mobile browsers throw NotFoundError/InvalidStateError during rapid touch or palm rejection
    }
  };

  const safeReleasePointerCapture = (el: HTMLCanvasElement, pointerId: number) => {
    try {
      if (typeof el.hasPointerCapture === 'function' && el.hasPointerCapture(pointerId)) {
        el.releasePointerCapture(pointerId);
      }
    } catch {
      // Ignore if pointer capture was already lost
    }
  };

  const flushPendingErase = useCallback(
    (hideCursor: boolean) => {
      if (!eraseDraggingRef.current) return false;
      eraseDraggingRef.current = false;
      eraseLastWorldRef.current = null;
      if (hideCursor) eraserCursorRef.current = null;
      const count = eraseCountRef.current;
      const touchedWalls = eraseTouchedWallsRef.current;
      const snapshot = eraseSnapshotRef.current;
      const finalPlan = livePlanRef.current;
      eraseCountRef.current = 0;
      eraseTouchedWallsRef.current = false;
      eraseSnapshotRef.current = null;
      livePlanRef.current = null;

      if (count > 0 && snapshot && finalPlan) {
        const nextPast = [...pastRef.current.slice(-39), snapshot];
        pastRef.current = nextPast;
        futureRef.current = [];
        setPast(nextPast);
        setFuture([]);
        let syncedRooms = finalPlan.rooms;
        if (touchedWalls) {
          try {
            syncedRooms = syncRoomsToWalls(finalPlan.rooms, finalPlan.walls).rooms;
          } catch (err) {
            console.error('Erase room sync fallback:', err);
          }
        }
        const stamped: CadFloorPlan = {
          ...finalPlan,
          rooms: syncedRooms,
          includeInBoq: finalPlan.includeInBoq ?? true,
          updatedAt: new Date().toISOString(),
        };
        planRef.current = stamped;
        updateActiveFloor((f) => markFloorModified({ ...f, cadPlan: stamped }));
        if (count > 1) {
          onNotifyRef.current(`تم مسح ${count} عناصر (يمكنك التراجع بنقرة واحدة)`);
        }
      }
      return true;
    },
    [updateActiveFloor]
  );

  // Cleanly release stuck pointers/gestures if the user switches apps, locks the screen, or loses focus
  useEffect(() => {
    const resetGestures = () => {
      if (
        activePointersRef.current.size === 0 &&
        !pinchOriginRef.current &&
        !panOriginRef.current &&
        !draftStartRef.current &&
        !activeDragRef.current &&
        !eraseDraggingRef.current
      ) {
        return;
      }
      flushPendingErase(true);
      activePointersRef.current.clear();
      pinchOriginRef.current = null;
      panOriginRef.current = null;
      pointerDownLocalRef.current = null;
      pointerMovedEnoughRef.current = false;
      clearTransientOverlays();
      scheduleRender();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') resetGestures();
    };
    window.addEventListener('blur', resetGestures);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('blur', resetGestures);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [clearTransientOverlays, flushPendingErase, scheduleRender]);

  // Pointer events
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    canvasRectRef.current = { left: rect.left, top: rect.top };
    const local = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    if (!Number.isFinite(local.x) || !Number.isFinite(local.y)) return;
    safeSetPointerCapture(e.currentTarget, e.pointerId);
    activePointersRef.current.set(e.pointerId, local);

    const vp = viewportRef.current;
    const currentPlan = planRef.current;

    // Two-or-more finger pinch zoom / pan (prevents a 3rd finger or palm touch from falling through to draw)
    if (activePointersRef.current.size >= 2) {
      flushPendingErase(true);
      const pts = Array.from(activePointersRef.current.values());
      const d = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      const worldMid = screenToWorld(midX, midY, vp);
      pinchOriginRef.current =
        Number.isFinite(worldMid.x) && Number.isFinite(worldMid.y)
          ? {
              dist: Math.max(10, d),
              midX,
              midY,
              zoom: Number.isFinite(vp.zoom) && vp.zoom > 0 ? vp.zoom : 56,
              worldMid,
            }
          : null;
      draftStartRef.current = null;
      panOriginRef.current = null;
      activeDragRef.current = null;
      livePlanRef.current = null;
      draftRef.current = null;
      joinHintRef.current = null;
      pointerDownLocalRef.current = null;
      pointerMovedEnoughRef.current = false;
      scheduleRender();
      return;
    }

    if (tool === 'pan' || e.button === 1 || e.button === 2) {
      panOriginRef.current = {
        sx: local.x,
        sy: local.y,
        offsetX: vp.offsetX,
        offsetY: vp.offsetY,
      };
      return;
    }

    const rawWorld = screenToWorld(local.x, local.y, vp);
    if (!Number.isFinite(rawWorld.x) || !Number.isFinite(rawWorld.y)) return;

    if (tool === 'erase') {
      eraseDraggingRef.current = true;
      eraseSnapshotRef.current = currentPlan;
      eraseLastWorldRef.current = rawWorld;
      eraseCountRef.current = 0;
      eraseTouchedWallsRef.current = false;
      livePlanRef.current = currentPlan;
      eraserCursorRef.current = local;
      setSelection(null);
      eraseAlongSegment(rawWorld, rawWorld);
      scheduleRender();
      return;
    }

    if (tool === 'select') {
      // 1. Check grip handles of currently selected element first
      const curSel = selectionRef.current;
      const hitHandle = hitTestSelectionHandle(local, currentPlan, curSel, vp, 22);
      if (curSel && hitHandle) {
        if (isTargetLocked(currentPlan, curSel)) {
          onNotifyRef.current('الشكل مقفل — فك القفل لتحريكه أو تعديله');
          return;
        }
        const isWall = curSel.kind === 'wall';
        const origWall = isWall ? currentPlan.walls.find((w) => w.id === curSel.id) : undefined;
        const detach = e.altKey;
        const linkedStart =
          origWall && !detach
            ? findLinkedWallEndpoints(currentPlan.walls, { x: origWall.x1, y: origWall.y1 }, origWall.id)
            : [];
        const linkedEnd =
          origWall && !detach
            ? findLinkedWallEndpoints(currentPlan.walls, { x: origWall.x2, y: origWall.y2 }, origWall.id)
            : [];
        const excludeWallIds = new Set<string>();
        if (origWall) excludeWallIds.add(origWall.id);
        for (const l of [...linkedStart, ...linkedEnd]) excludeWallIds.add(l.wallId);
        activeDragRef.current = {
          selection: curSel,
          handle: hitHandle,
          startLocal: local,
          startWorld: rawWorld,
          basePlan: currentPlan,
          activated: true,
          dirty: false,
          linkedStart,
          linkedEnd,
          excludeWallIds,
        };
        scheduleRender();
        return;
      }

      // 2. Otherwise select hit element & arm pending body drag (activates after >4px move)
      const hit = hitTestPlan(rawWorld, currentPlan, 'all');
      setSelection(hit);
      if (hit) {
        if (isTargetLocked(currentPlan, hit)) {
          scheduleRender();
          return;
        }
        const bodyHandle = defaultBodyHandle(hit);
        if (bodyHandle) {
          const origWall = hit.kind === 'wall' ? currentPlan.walls.find((w) => w.id === hit.id) : undefined;
          const linkedStart = origWall
            ? findLinkedWallEndpoints(currentPlan.walls, { x: origWall.x1, y: origWall.y1 }, origWall.id)
            : [];
          const linkedEnd = origWall
            ? findLinkedWallEndpoints(currentPlan.walls, { x: origWall.x2, y: origWall.y2 }, origWall.id)
            : [];
          const excludeWallIds = new Set<string>();
          if (origWall) excludeWallIds.add(origWall.id);
          for (const l of [...linkedStart, ...linkedEnd]) excludeWallIds.add(l.wallId);
          activeDragRef.current = {
            selection: hit,
            handle: bodyHandle,
            startLocal: local,
            startWorld: rawWorld,
            basePlan: currentPlan,
            activated: false,
            dirty: false,
            linkedStart,
            linkedEnd,
            excludeWallIds,
          };
        }
      } else {
        panOriginRef.current = {
          sx: local.x,
          sy: local.y,
          offsetX: vp.offsetX,
          offsetY: vp.offsetY,
        };
      }
      scheduleRender();
      return;
    }

    const preferWalls = tool === 'wall' || (tool === 'rect' && rectAsWalls);
    const snapHit = findSnapPoint(rawWorld, currentPlan, vp.zoom, snapSettings, {
      fromPoint: chainMode ? chainAnchorRef.current : null,
      preferWallEdges: preferWalls,
      snapIndex: buildSnapIndex(currentPlan),
    });
    const worldPt = snapHit ? snapHit.point : { x: roundCad(rawWorld.x), y: roundCad(rawWorld.y) };
    snapRef.current = snapHit;

    if (tool === 'column') {
      const newCol: CadColumn = {
        id: createCadId('col'),
        x: worldPt.x,
        y: worldPt.y,
        width: colWidth,
        depth: colDepth,
        height: getFloorHeight(activeFloorRef.current),
        rotationDeg: colRotation,
        color: '#f87171',
        lineWeight: 2,
        label: `عمود C${currentPlan.columns.length + 1}`,
      };
      commitPlan({ ...currentPlan, columns: [...currentPlan.columns, newCol] });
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
      const nextWalls = currentPlan.walls.map((w) =>
        w.id === placement.wall.id ? { ...w, openings: [...w.openings, newOp] } : w
      );
      commitPlan({ ...currentPlan, walls: nextWalls });
      setSelection({ kind: 'opening', wallId: placement.wall.id, id: newOp.id });
      openingPreviewRef.current = null;
      scheduleRender();
      onNotify(
        `تمت إضافة ${getCadOpeningLabel(newOp.kind, newOp.subtype)} — ${getCadOpeningStyleLabel(
          newOp.kind,
          newOp.style
        )} (${newOp.width.toFixed(2)}×${newOp.height.toFixed(2)} م)`
      );
      return;
    }

    if (tool === 'room') {
      const existing = currentPlan.rooms.find((r) => pointInPolygon(rawWorld, r.polygon));
      if (existing) {
        setSelection({ kind: 'room', id: existing.id });
        setTool('select');
        return;
      }
      const cand = detectEnclosedRoomAtPoint(rawWorld, currentPlan.walls);
      if (!cand) {
        onNotify('يرجى إغلاق الحيز بالجدران أولاً أو التأكد من تلاقي الزوايا');
        return;
      }
      setSuggestedRoom(null);
      setPendingRoom({ candidate: cand, code: nextRoomCode(currentPlan.rooms) });
      return;
    }

    // Wall / Sketch / Dimension / Rectangle / Circle drag start
    pointerDownLocalRef.current = local;
    pointerMovedEnoughRef.current = false;
    typedLengthRef.current = '';
    draftStartRef.current = worldPt;
    draftSnapKindRef.current = null;
    draftRef.current = {
      kind: tool,
      start: worldPt,
      end: worldPt,
      thickness: wallThickness,
      filled: shapeFilled,
      asWalls: tool === 'rect' && rectAsWalls,
      color: strokeColor,
      lineWeight,
    };
    scheduleRender();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const local = getLocalPoint(e.clientX, e.clientY);
    if (!Number.isFinite(local.x) || !Number.isFinite(local.y)) return;
    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, local);
    }

    if (activePointersRef.current.size >= 2) {
      if (pinchOriginRef.current) {
        const pts = Array.from(activePointersRef.current.values());
        const d = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const midX = (pts[0].x + pts[1].x) / 2;
        const midY = (pts[0].y + pts[1].y) / 2;
        const scale = d / Math.max(10, pinchOriginRef.current.dist);
        const nextZoom = Math.max(14, Math.min(260, pinchOriginRef.current.zoom * scale));
        const wm = pinchOriginRef.current.worldMid;
        const nextOffsetX = midX - wm.x * nextZoom;
        const nextOffsetY = midY + wm.y * nextZoom;
        if (Number.isFinite(nextZoom) && Number.isFinite(nextOffsetX) && Number.isFinite(nextOffsetY)) {
          viewportRef.current = { zoom: nextZoom, offsetX: nextOffsetX, offsetY: nextOffsetY };
          scheduleRender();
        }
      }
      return;
    }

    if (panOriginRef.current) {
      const nextOffsetX = panOriginRef.current.offsetX + (local.x - panOriginRef.current.sx);
      const nextOffsetY = panOriginRef.current.offsetY + (local.y - panOriginRef.current.sy);
      if (Number.isFinite(nextOffsetX) && Number.isFinite(nextOffsetY)) {
        viewportRef.current = { ...viewportRef.current, offsetX: nextOffsetX, offsetY: nextOffsetY };
        scheduleRender();
      }
      return;
    }

    const vp = viewportRef.current;
    const rawWorld = screenToWorld(local.x, local.y, vp);
    if (!Number.isFinite(rawWorld.x) || !Number.isFinite(rawWorld.y)) return;
    const currentPlan = planRef.current;

    if (tool === 'erase') {
      eraserCursorRef.current = local;
      if (eraseDraggingRef.current) {
        const last = eraseLastWorldRef.current ?? rawWorld;
        eraseAlongSegment(last, rawWorld);
        eraseLastWorldRef.current = rawWorld;
      } else {
        eraseHoverRef.current = hitTestPlan(rawWorld, currentPlan, eraseFilter, eraserSizePxRef.current);
      }
      scheduleRender();
      return;
    }

    // Active direct drag in select mode
    if (tool === 'select') {
      const session = activeDragRef.current;
      if (session) {
        if (!session.activated) {
          if (Math.hypot(local.x - session.startLocal.x, local.y - session.startLocal.y) >= 5) {
            session.activated = true;
          } else {
            return;
          }
        }
        updateActiveDrag(session, rawWorld);
        return;
      }
      if (e.pointerType === 'mouse' && selectionRef.current) {
        const hh = hitTestSelectionHandle(local, currentPlan, selectionRef.current, vp, 20);
        if (hh !== hoverHandleRef.current) {
          hoverHandleRef.current = hh;
          scheduleRender();
        }
      }
      return;
    }

    if (tool === 'opening') {
      openingPreviewRef.current = computeOpeningPlacement(rawWorld);
      snapRef.current = null;
      joinHintRef.current = null;
      scheduleRender();
      return;
    }

    if (pointerDownLocalRef.current && !pointerMovedEnoughRef.current) {
      if (Math.hypot(local.x - pointerDownLocalRef.current.x, local.y - pointerDownLocalRef.current.y) > 6) {
        pointerMovedEnoughRef.current = true;
      }
    }

    const preferWalls = tool === 'wall' || (tool === 'rect' && rectAsWalls);

    if (draftStartRef.current && (tool === 'rect' || tool === 'circle')) {
      const snapHit = findSnapPoint(rawWorld, currentPlan, vp.zoom, snapSettings, {
        fromPoint: draftStartRef.current,
        preferWallEdges: tool === 'rect' && rectAsWalls,
        snapIndex: buildSnapIndex(currentPlan),
      });
      const endPt = snapHit ? snapHit.point : { x: roundCad(rawWorld.x), y: roundCad(rawWorld.y) };
      snapRef.current = snapHit;
      joinHintRef.current =
        tool === 'rect' && rectAsWalls && autoMergeWallsRef.current
          ? detectWallJoinHint(endPt, currentPlan.walls, { thickness: wallThickness })
          : null;
      draftRef.current = {
        kind: tool,
        start: draftStartRef.current,
        end: endPt,
        thickness: wallThickness,
        filled: shapeFilled,
        asWalls: tool === 'rect' && rectAsWalls,
        color: strokeColor,
        lineWeight,
      };
      scheduleRender();
    } else if (
      draftStartRef.current &&
      (tool === 'wall' || tool === 'sketch' || tool === 'dimension')
    ) {
      const { endPt, snapHit } = resolveSegmentEnd(draftStartRef.current, rawWorld, tool === 'wall');
      snapRef.current = snapHit;
      draftSnapKindRef.current = snapHit?.kind ?? null;
      joinHintRef.current =
        tool === 'wall' && autoMergeWallsRef.current
          ? detectWallJoinHint(endPt, currentPlan.walls, {
              fromPoint: draftStartRef.current,
              thickness: wallThickness,
            })
          : null;
      draftRef.current = {
        kind: tool,
        start: draftStartRef.current,
        end: { x: roundCad(endPt.x), y: roundCad(endPt.y) },
        thickness: wallThickness,
        color: strokeColor,
        lineWeight,
      };
      typedLengthRef.current = '';
      scheduleRender();
    } else if (
      chainMode &&
      chainAnchorRef.current &&
      e.pointerType !== 'touch' &&
      (tool === 'wall' || tool === 'sketch')
    ) {
      const anchor = chainAnchorRef.current;
      const { endPt, snapHit } = resolveSegmentEnd(anchor, rawWorld, tool === 'wall');
      snapRef.current = snapHit;
      draftSnapKindRef.current = snapHit?.kind ?? null;
      joinHintRef.current =
        tool === 'wall' && autoMergeWallsRef.current
          ? detectWallJoinHint(endPt, currentPlan.walls, {
              fromPoint: anchor,
              thickness: wallThickness,
            })
          : null;
      draftRef.current = {
        kind: tool,
        start: anchor,
        end: { x: roundCad(endPt.x), y: roundCad(endPt.y) },
        thickness: wallThickness,
        color: strokeColor,
        lineWeight,
      };
      scheduleRender();
    } else if (
      tool === 'wall' ||
      tool === 'column' ||
      tool === 'sketch' ||
      tool === 'rect' ||
      tool === 'circle' ||
      tool === 'dimension'
    ) {
      const snapHit = findSnapPoint(rawWorld, currentPlan, vp.zoom, snapSettings, {
        fromPoint: chainMode ? chainAnchorRef.current : null,
        preferWallEdges: preferWalls,
        snapIndex: buildSnapIndex(currentPlan),
      });
      snapRef.current = snapHit;
      const previewPt = snapHit ? snapHit.point : rawWorld;
      columnPreviewRef.current =
        tool === 'column'
          ? { x: previewPt.x, y: previewPt.y, width: colWidth, depth: colDepth, rotationDeg: colRotation }
          : null;
      joinHintRef.current =
        tool === 'wall' && autoMergeWallsRef.current
          ? detectWallJoinHint(previewPt, currentPlan.walls, { thickness: wallThickness })
          : null;
      scheduleRender();
    } else {
      if (snapRef.current || columnPreviewRef.current || joinHintRef.current) {
        snapRef.current = null;
        columnPreviewRef.current = null;
        joinHintRef.current = null;
        scheduleRender();
      }
    }
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLCanvasElement>) => {
    safeReleasePointerCapture(e.currentTarget, e.pointerId);
    activePointersRef.current.delete(e.pointerId);
    if (activePointersRef.current.size < 2) {
      pinchOriginRef.current = null;
    }
    panOriginRef.current = null;
    pointerDownLocalRef.current = null;
    pointerMovedEnoughRef.current = false;
    flushPendingErase(true);
    clearTransientOverlays();
    scheduleRender();
  };

  const handleLostPointerCapture = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.delete(e.pointerId);
      if (activePointersRef.current.size < 2) {
        pinchOriginRef.current = null;
      }
      if (activePointersRef.current.size === 0) {
        panOriginRef.current = null;
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    safeReleasePointerCapture(e.currentTarget, e.pointerId);
    const wasPinching = pinchOriginRef.current !== null || activePointersRef.current.size >= 2;
    activePointersRef.current.delete(e.pointerId);
    if (activePointersRef.current.size < 2) {
      pinchOriginRef.current = null;
    }
    if (wasPinching) {
      panOriginRef.current = null;
      scheduleRender();
      return;
    }
    if (panOriginRef.current) {
      panOriginRef.current = null;
      scheduleRender();
      return;
    }

    // Flush batched swept erase once
    if (flushPendingErase(e.pointerType === 'touch')) {
      scheduleRender();
      return;
    }

    // Commit direct drag session once (with auto-merge & room sync for walls)
    if (activeDragRef.current) {
      const session = activeDragRef.current;
      activeDragRef.current = null;
      const draggedPlan = livePlanRef.current;
      livePlanRef.current = null;
      snapRef.current = null;
      joinHintRef.current = null;

      if (session.dirty && draggedPlan) {
        if (session.selection.kind === 'wall') {
          const activeIds = [
            session.selection.id,
            ...session.linkedStart.map((l) => l.wallId),
            ...session.linkedEnd.map((l) => l.wallId),
          ];
          const { nextPlan, mergedCount, resolvedWallId } = applyWallsAndSync(
            draggedPlan,
            draggedPlan.walls,
            activeIds,
            { checkNewRoom: true, selectedWallId: session.selection.id }
          );
          commitPlan(nextPlan);
          if (resolvedWallId && nextPlan.walls.some((w) => w.id === resolvedWallId)) {
            setSelection({ kind: 'wall', id: resolvedWallId });
          } else {
            setSelection(null);
          }
          if (mergedCount > 0) onNotify('تم دمج الجدران المتصلة تلقائياً');
        } else {
          commitPlan(draggedPlan);
        }
      }
      scheduleRender();
      return;
    }

    if (draftStartRef.current && draftRef.current) {
      let start = draftStartRef.current;
      let end = draftRef.current.end;
      const kind = draftRef.current.kind;
      const moved = pointerMovedEnoughRef.current;
      const snapKind = draftSnapKindRef.current;
      let len = dist(start, end);
      draftStartRef.current = null;
      pointerDownLocalRef.current = null;
      pointerMovedEnoughRef.current = false;
      draftRef.current = null;
      draftSnapKindRef.current = null;
      snapRef.current = null;
      joinHintRef.current = null;
      typedLengthRef.current = '';

      const currentPlan = planRef.current;

      if (kind === 'rect') {
        const rx = roundCad(Math.min(start.x, end.x));
        const ry = roundCad(Math.min(start.y, end.y));
        const rw = roundCad2(Math.abs(end.x - start.x));
        const rh = roundCad2(Math.abs(end.y - start.y));
        if (rw >= 0.05 && rh >= 0.05) {
          if (rectAsWalls) {
            const h = getFloorHeight(activeFloorRef.current);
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
            const { nextPlan, mergedCount, resolvedWallId } = applyWallsAndSync(
              currentPlan,
              [...currentPlan.walls, ...newWalls],
              newWalls.map((w) => w.id),
              { checkNewRoom: true, selectedWallId: newWalls[0].id }
            );
            commitPlan(nextPlan);
            if (resolvedWallId && nextPlan.walls.some((w) => w.id === resolvedWallId)) {
              setSelection({ kind: 'wall', id: resolvedWallId });
            }
            if (mergedCount > 0) {
              onNotify(`تم رسم الغرفة ودمج ${mergedCount} جدار مشترك تلقائياً`);
            }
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
            commitPlan({ ...currentPlan, rectangles: [...(currentPlan.rectangles ?? []), newRect] });
            setSelection({ kind: 'rect', id: newRect.id });
          }
        }
        scheduleRender();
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
          commitPlan({ ...currentPlan, circles: [...(currentPlan.circles ?? []), newCircle] });
          setSelection({ kind: 'circle', id: newCircle.id });
        }
        scheduleRender();
        return;
      }

      // Tap-to-tap support in chain mode (start chain on first tap, extend on next tap, end on tapping anchor)
      let resolvedSnapKind = snapKind;
      if ((!moved || len < 0.12) && chainMode && (kind === 'wall' || kind === 'sketch')) {
        const anchor = chainAnchorRef.current;
        if (!anchor) {
          setChainAnchor(start);
          chainLoopStartRef.current = start;
          scheduleRender();
          return;
        }
        if (dist(start, anchor) < 0.12) {
          setChainAnchor(null);
          chainLoopStartRef.current = null;
          scheduleRender();
          return;
        }
        const local = getLocalPoint(e.clientX, e.clientY);
        const rawWorld = screenToWorld(local.x, local.y, viewportRef.current);
        const { endPt, snapHit } = resolveSegmentEnd(anchor, rawWorld, kind === 'wall');
        start = anchor;
        end = endPt;
        len = dist(start, end);
        resolvedSnapKind = snapHit?.kind ?? null;
      }

      const snappedToObject =
        resolvedSnapKind === 'endpoint' ||
        resolvedSnapKind === 'midpoint' ||
        resolvedSnapKind === 'intersection' ||
        resolvedSnapKind === 'perpendicular' ||
        resolvedSnapKind === 'center' ||
        resolvedSnapKind === 'nearest';

      if (len >= 0.12) {
        if (autoNumericInput && !snappedToObject) {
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
      scheduleRender();
    }
  };

  // Zoom controls
  const zoomBy = (factor: number) => {
    const { width, height } = canvasSizeRef.current;
    const cx = width / 2;
    const cy = height / 2;
    const vp = viewportRef.current;
    const before = screenToWorld(cx, cy, vp);
    const nextZoom = Math.max(14, Math.min(260, vp.zoom * factor));
    viewportRef.current = {
      zoom: nextZoom,
      offsetX: cx - before.x * nextZoom,
      offsetY: cy + before.y * nextZoom,
    };
    scheduleRender();
  };

  const handleFit = () => {
    const { width, height } = canvasSizeRef.current;
    viewportRef.current = fitViewportToPlan(planRef.current, width, height, 76);
    scheduleRender();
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

  const handleMergeAllWalls = () => {
    if (plan.walls.length < 2) return;
    const { nextPlan, mergedCount, weldedCount, resolvedWallId } = applyWallsAndSync(
      plan,
      plan.walls,
      undefined,
      {
        forceMerge: true,
        checkNewRoom: true,
        selectedWallId: selection?.kind === 'wall' ? selection.id : undefined,
      }
    );
    if (mergedCount === 0 && weldedCount === 0) {
      onNotify('جميع الجدران مدمجة والزوايا متصلة بشكل سليم');
      return;
    }
    commitPlan(nextPlan);
    if (selection?.kind === 'wall') {
      if (resolvedWallId && nextPlan.walls.some((w) => w.id === resolvedWallId)) {
        setSelection({ kind: 'wall', id: resolvedWallId });
      } else {
        setSelection(null);
      }
    }
    onNotify(
      mergedCount > 0
        ? `تم دمج ${mergedCount} جدار${weldedCount > 0 ? ` وتلحيم ${weldedCount} زاوية` : ''}`
        : `تم تلحيم ${weldedCount} زاوية وتقاطع`
    );
  };

  const handleSplitSelectedWall = () => {
    if (selection?.kind !== 'wall') return;
    if (isTargetLocked(plan, selection)) {
      onNotify('الجدار مقفل — فك القفل أولاً لتقسيمه');
      return;
    }
    const nextWalls = splitWallAtIntersectionsOrMidpoint(selection.id, plan.walls);
    if (!nextWalls) {
      onNotify('الجدار قصير جداً للتقسيم');
      return;
    }
    const { rooms } = syncRoomsToWalls(plan.rooms, nextWalls);
    commitPlan({ ...plan, walls: nextWalls, rooms });
    const added = nextWalls.length - plan.walls.length + 1;
    onNotify(`تم تقسيم الجدار إلى ${added} أجزاء`);
  };

  const handleClearFloor = () => {
    commitPlan(createEmptyCadFloorPlan(plan.includeInBoq !== false));
    setSelection(null);
    setChainAnchor(null);
    chainLoopStartRef.current = null;
    setSuggestedRoom(null);
    setConfirmClearFloor(false);
    clearTransientOverlays();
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
      pastRef.current = [];
      futureRef.current = [];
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
  const hasExportableSource = (chosenSource: 'auto' | 'manual' | 'combined'): boolean => {
    if (!activeFloor) return false;
    const autoHasRooms = (activeFloor.autoLayout?.roomPlacements?.length ?? 0) > 0;
    const manualHasGeom =
      plan.walls.length > 0 ||
      plan.columns.length > 0 ||
      plan.rooms.length > 0 ||
      plan.dimensions.length > 0 ||
      plan.sketchLines.length > 0 ||
      (plan.rectangles?.length ?? 0) > 0 ||
      (plan.circles?.length ?? 0) > 0;

    if (chosenSource === 'auto' && !autoHasRooms) {
      onNotify('لا توجد غرف موضوعة في التخطيط التلقائي لهذا الطابق');
      return false;
    }
    if (chosenSource === 'manual' && !manualHasGeom) {
      onNotify('لا توجد عناصر مرسومة في الرسم اليدوي لهذا الطابق');
      return false;
    }
    if (chosenSource === 'combined' && !autoHasRooms && !manualHasGeom) {
      onNotify('لا توجد رسومات لتصديرها في هذا الطابق');
      return false;
    }
    return true;
  };

  const handleExportSheet = async (format: SheetExportFormat, req: SheetExportRequest) => {
    if (!activeBlock || !activeFloor) return;
    if (!hasExportableSource(req.source)) return;
    try {
      setExportBusy(true);
      const opts = {
        projectName: project.name,
        buildingName: activeBlock.name,
        floor: { ...activeFloor, cadPlan: plan },
        source: req.source,
        plotStyle: req.plotStyle,
        sheetSize: req.sheetSize,
        scaleMode: req.scaleMode,
        includePinnedMeasurements: req.includePinnedMeasurements,
        includeSanitaryFixtures: req.includeSanitaryFixtures,
        includeRoomSchedule: req.includeRoomSchedule,
        includeOpeningSchedules: req.includeOpeningSchedules,
        openingScheduleOptions: req.openingScheduleOptions,
        ownerSignature,
      };
      if (format === 'pdf') {
        const pages = await exportArchitecturalSheetToPdf(opts);
        onNotify(
          `تم تصدير اللوحة المعمارية (${req.sheetSize}) بصيغة PDF${pages > 1 ? ' (صفحتان: المخطط + الجداول)' : ''}`
        );
      } else if (format === 'svg') {
        const pages = await exportArchitecturalSheetToSvg(opts);
        onNotify(
          `تم تصدير المخطط المتجه (${req.sheetSize}) بصيغة SVG${pages > 1 ? ' (ملفان: المخطط + الجداول)' : ''}`
        );
      } else {
        const pages = await exportArchitecturalSheetToPng(opts);
        onNotify(
          `تم حفظ اللوحة المعمارية بدقة عالية (${req.sheetSize}) بصيغة PNG${pages > 1 ? ' (صورتان: المخطط + الجداول)' : ''}`
        );
      }
      setExportOpen(false);
    } catch {
      onNotify('تعذر تصدير اللوحة المعمارية، حاول مرة أخرى');
    } finally {
      setExportBusy(false);
    }
  };

  const handleExportDxf = async (req: DxfExportRequest) => {
    if (!activeBlock || !activeFloor) return;
    if (!hasExportableSource(req.source)) return;
    try {
      setExportBusy(true);
      const activeFloorIndex = Math.max(
        0,
        activeBlock.floors.findIndex((f) => f.id === activeFloor.id)
      );
      const opts = {
        projectName: project.name,
        buildingName: activeBlock.name,
        floor: { ...activeFloor, cadPlan: plan },
        floorIndex: activeFloorIndex,
        allFloors: activeBlock.floors.map((f) =>
          f.id === activeFloor.id ? { ...f, cadPlan: plan } : f
        ),
        unit: req.unit,
        version: req.version,
        plotStyle: req.plotStyle,
        sheetSize: req.sheetSize,
        scaleMode: req.scaleMode,
        reshapeArabicForLegacyViewers: req.reshapeArabicForLegacyViewers,
        includePinnedMeasurements: req.includePinnedMeasurements,
        includeSanitaryFixtures: req.includeSanitaryFixtures,
        includeSheetFrame: req.includeSheetFrame,
        includeOpeningSchedules: req.includeOpeningSchedules,
        includeFinishesSchedule: req.includeFinishesSchedule,
        openingScheduleOptions: req.openingScheduleOptions,
        ownerSignature,
      };
      if (req.source === 'auto') {
        await exportAutoLayoutFloorToDxf(opts);
      } else if (req.source === 'combined') {
        await exportCombinedFloorToDxf(opts);
      } else {
        await exportCadFloorToDxf(opts);
      }
      const sourceLabel =
        req.source === 'auto'
          ? 'التخطيط التلقائي'
          : req.source === 'combined'
            ? 'المخطط المدمج'
            : 'الرسم اليدوي';
      onNotify(`تم تصدير ${sourceLabel} إلى AutoCAD (.dxf) بمقياس 1:1 بوحدة ${req.unit === 'cm' ? 'السنتيمتر' : 'المتر'}`);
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

  const exportFloor = useMemo(() => {
    if (!activeFloor) return undefined;
    return { ...activeFloor, cadPlan: plan };
  }, [activeFloor, plan]);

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
      data-no-edge-back
      className="flex h-full min-h-0 flex-col overflow-hidden overscroll-none bg-[#0b0f19]"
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

          {/* Mode Switcher + Precision & Action icons */}
          <div className="flex items-center gap-1.5 shrink-0">
            <div
              role="tablist"
              aria-label="وضع الرسم"
              className="inline-flex h-8 shrink-0 items-center rounded-lg border border-slate-700 bg-[#0b0f19] p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={cadMode === 'auto'}
                onClick={() => setCadMode('auto')}
                className={`inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-bold whitespace-nowrap transition-colors ${
                  cadMode === 'auto'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                <span>التخطيط التلقائي</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={cadMode === 'manual'}
                onClick={() => setCadMode('manual')}
                className={`inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-bold whitespace-nowrap transition-colors ${
                  cadMode === 'manual'
                    ? 'bg-cyan-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Pencil className="h-3 w-3" />
                <span>الرسم اليدوي</span>
              </button>
            </div>

            {cadMode === 'manual' ? (
              <>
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
              </>
            ) : (
              <button
                type="button"
                onClick={() => setExportOpen(true)}
                title="تصدير AutoCAD DXF / Excel"
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-400/60 bg-emerald-600 px-2.5 text-[11px] font-bold text-white whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>تصدير</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenQuickMeasure}
              title="القياس الحر"
              className="hidden sm:inline-flex h-8 items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-2.5 text-[11px] font-bold text-cyan-200 whitespace-nowrap"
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
            <NumericInlineInput
              ariaLabel="ارتفاع الطابق بالمتر"
              value={getFloorHeight(activeFloor)}
              min={0.5}
              max={25}
              onCommit={(v) =>
                updateActiveFloor((fl) => markFloorModified({ ...fl, height: roundCad2(v) }))
              }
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
            {cadMode === 'manual' && (
              <span className="font-num text-slate-400 tabular-nums">
                {boqSummary.wallCount} جدار · {boqSummary.columnCount} عمود · {boqSummary.openingCount} فتحة · {boqSummary.roomCount} فراغ
              </span>
            )}
          </div>
        )}
      </div>

      {cadMode === 'auto' ? (
        <AutoLayoutView
          blockName={activeBlock.name}
          floor={activeFloor}
          onCommitFloorState={handleCommitAutoLayoutFloor}
          onExportExcel={onExportExcel}
          onOpenExport={() => setExportOpen(true)}
          onNotify={onNotify}
        />
      ) : (
        <div className="flex flex-1 min-h-0 flex-row overflow-hidden">
          {/* Main Interactive Canvas */}
          <div ref={containerRef} className="relative flex-1 min-w-0 min-h-0 overflow-hidden overscroll-none">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          onLostPointerCapture={handleLostPointerCapture}
          onPointerLeave={() => {
            if (!eraseDraggingRef.current) {
              eraseHoverRef.current = null;
              eraserCursorRef.current = null;
            }
            openingPreviewRef.current = null;
            columnPreviewRef.current = null;
            hoverHandleRef.current = null;
            if (!draftStartRef.current && !activeDragRef.current) {
              snapRef.current = null;
              joinHintRef.current = null;
              if (chainMode && chainAnchorRef.current) draftRef.current = null;
            }
            scheduleRender();
          }}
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
              اسحب أو انقر نقطتين لرسم جدار متّصل — تندمج الزوايا والتقاطعات تلقائياً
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
                    <div className="mx-0.5 h-5 w-px bg-slate-700 shrink-0" />
                    <button
                      type="button"
                      onClick={() => setAutoMergeWalls((v) => !v)}
                      title="دمج الجدران المتصلة وتلحيم الزوايا والتقاطعات تلقائياً"
                      className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border px-2 text-[10px] font-bold whitespace-nowrap ${
                        autoMergeWalls
                          ? 'border-emerald-400/75 bg-emerald-500/20 text-emerald-200'
                          : 'border-slate-700 bg-[#0b0f19] text-slate-400'
                      }`}
                    >
                      <Merge className="h-3 w-3" />
                      <span>دمج تلقائي</span>
                    </button>
                    {plan.walls.length >= 2 && (
                      <button
                        type="button"
                        onClick={handleMergeAllWalls}
                        title="تنظيف ودمج جميع الجدران المتصلة في الطابق"
                        className="h-7 shrink-0 rounded-lg border border-cyan-500/40 bg-cyan-500/12 px-2 text-[10px] font-bold text-cyan-200 whitespace-nowrap"
                      >
                        دمج الكل
                      </button>
                    )}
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
                        <NumericInlineInput
                          value={openingWidth}
                          min={0.3}
                          max={6}
                          ariaLabel="عرض الفتحة الجديدة"
                          onCommit={(v) => setOpeningWidth(roundCad2(v))}
                          className="font-num w-11 bg-transparent text-center font-bold text-cyan-300 outline-none"
                        />
                      </label>
                      <label className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-slate-700 bg-[#0b0f19] px-1.5 text-[10px] text-slate-300">
                        <span>ارتفاع</span>
                        <NumericInlineInput
                          value={openingHeight}
                          min={0.3}
                          max={4}
                          ariaLabel="ارتفاع الفتحة الجديدة"
                          onCommit={(v) => setOpeningHeight(roundCad2(v))}
                          className="font-num w-11 bg-transparent text-center font-bold text-cyan-300 outline-none"
                        />
                      </label>
                      {openingKind === 'window' && (
                        <label className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-slate-700 bg-[#0b0f19] px-1.5 text-[10px] text-slate-300">
                          <span>جلسة</span>
                          <NumericInlineInput
                            value={openingSill}
                            min={0}
                            max={2.5}
                            ariaLabel="ارتفاع جلسة النافذة"
                            onCommit={(v) => setOpeningSill(roundCad2(v))}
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
                          eraseHoverRef.current = null;
                          scheduleRender();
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
                              if (!next) {
                                setChainAnchor(null);
                                chainLoopStartRef.current = null;
                                draftRef.current = null;
                                scheduleRender();
                              }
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
                              chainLoopStartRef.current = null;
                              draftRef.current = null;
                              scheduleRender();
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
                    title="فتح لوحة الأرقام تلقائياً بعد كل جدار أو خط غير ملتقط بزاوية"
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
                      ? 'انقر لتحديد أي عنصر — اسحب النقاط لتعديل الجدار أو حرّك الفتحات مباشرة'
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

        {/* Non-blocking Quick-Tag Banner when a newly enclosed room is detected */}
        {suggestedRoom && (
          <div
            className={`absolute right-2.5 left-14 max-w-lg rounded-2xl border border-cyan-400/55 bg-[#0f172a]/95 px-2.5 py-2 shadow-2xl backdrop-blur-xs space-y-1.5 ${
              selection ? 'bottom-[68px]' : 'bottom-3'
            }`}
          >
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-1.5 min-w-0">
                <Sparkles className="h-3.5 w-3.5 text-cyan-300 shrink-0" />
                <span className="font-bold text-slate-100 truncate">
                  فراغ مغلق ({suggestedRoom.code})
                </span>
                <span className="font-num font-bold text-emerald-300 tabular-nums shrink-0">
                  {suggestedRoom.candidate.area.toFixed(2)} م²
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSuggestedRoom(null)}
                aria-label="إغلاق اقتراح الفراغ"
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
              {CAD_ROOM_FUNCTIONS.slice(0, 6).map((preset) => (
                <button
                  key={preset.key}
                  type="button"
                  onClick={() => {
                    const c = suggestedRoom.candidate;
                    const newRoom: CadRoom = {
                      id: createCadId('room'),
                      code: suggestedRoom.code,
                      label: preset.label,
                      functionKey: preset.key,
                      polygon: c.polygon,
                      area: c.area,
                      perimeter: c.perimeter,
                      wallIds: c.wallIds,
                      openingIds: c.openingIds,
                      color: preset.color,
                      labelX: c.labelX,
                      labelY: c.labelY,
                    };
                    commitPlan({ ...planRef.current, rooms: [...planRef.current.rooms, newRoom] });
                    setSuggestedRoom(null);
                    onNotify(`تم حفظ ${newRoom.code} (${preset.label}) — ${newRoom.area.toFixed(2)} م²`);
                  }}
                  className="h-7 shrink-0 rounded-lg border border-cyan-500/35 bg-[#0b0f19] px-2 text-[10.5px] font-bold text-slate-200 hover:border-cyan-400 hover:bg-cyan-500/15 whitespace-nowrap"
                >
                  {preset.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setPendingRoom(suggestedRoom);
                  setSuggestedRoom(null);
                }}
                className="h-7 shrink-0 rounded-lg border border-slate-700 bg-slate-800/80 px-2 text-[10.5px] font-bold text-cyan-200 whitespace-nowrap"
              >
                مخصص...
              </button>
            </div>
          </div>
        )}

        {/* Selected Element Compact Inspector (bottom-right above toolbar) */}
        {selection && (
          <div className="absolute bottom-3 right-2.5 left-14 max-w-lg rounded-2xl border border-cyan-500/45 bg-[#111827]/95 p-2.5 shadow-2xl backdrop-blur-xs">
            {selectedWall && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="font-bold text-cyan-300">جدار</span>
                <div className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-[#0b0f19] px-2 py-0.5">
                  <span className="text-[10px] text-slate-400">طول</span>
                  <NumericInlineInput
                    ariaLabel="طول الجدار بالمتر"
                    value={roundCad2(wallLength(selectedWall))}
                    min={0.1}
                    max={500}
                    disabled={Boolean(selectedWall.locked)}
                    onCommit={(nextL) => {
                      if (selectedWall.locked) return;
                      const curL = wallLength(selectedWall) || 1;
                      const ux = (selectedWall.x2 - selectedWall.x1) / curL;
                      const uy = (selectedWall.y2 - selectedWall.y1) / curL;
                      const updatedWalls = plan.walls.map((w) => {
                        if (w.id !== selectedWall.id) return w;
                        const moved = {
                          ...w,
                          x2: roundCad(w.x1 + ux * nextL),
                          y2: roundCad(w.y1 + uy * nextL),
                        };
                        return { ...moved, openings: remapWallOpeningsAfterMove(w, moved) };
                      });
                      const { nextPlan, resolvedWallId } = applyWallsAndSync(
                        plan,
                        updatedWalls,
                        [selectedWall.id],
                        { checkNewRoom: true, selectedWallId: selectedWall.id }
                      );
                      commitPlan(nextPlan);
                      if (resolvedWallId && nextPlan.walls.some((w) => w.id === resolvedWallId)) {
                        setSelection({ kind: 'wall', id: resolvedWallId });
                      }
                    }}
                    className="font-num h-6 w-14 bg-transparent text-center font-bold text-emerald-300 outline-none disabled:opacity-45"
                  />
                  <span className="text-[10px] text-slate-400">م</span>
                  <button
                    type="button"
                    disabled={Boolean(selectedWall.locked)}
                    title="فتح لوحة الأرقام السريعة"
                    aria-label="لوحة الأرقام لطول الجدار"
                    onClick={() => {
                      if (selectedWall.locked) return;
                      const curL = wallLength(selectedWall) || 1;
                      setWallThickness(selectedWall.thickness);
                      setPendingLength({
                        mode: 'wall',
                        start: { x: selectedWall.x1, y: selectedWall.y1 },
                        dirX: (selectedWall.x2 - selectedWall.x1) / curL,
                        dirY: (selectedWall.y2 - selectedWall.y1) / curL,
                        initialLength: roundCad2(curL),
                        editWallId: selectedWall.id,
                      });
                    }}
                    className="flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-slate-800 hover:text-cyan-300 disabled:opacity-35"
                  >
                    <Keyboard className="h-3 w-3" />
                  </button>
                </div>
                {([0.1, 0.15, 0.2] as CadWallThickness[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    disabled={Boolean(selectedWall.locked)}
                    onClick={() => {
                      if (selectedWall.locked) return;
                      const updatedWalls = plan.walls.map((w) =>
                        w.id === selectedWall.id ? { ...w, thickness: t } : w
                      );
                      const { nextPlan, resolvedWallId } = applyWallsAndSync(
                        plan,
                        updatedWalls,
                        [selectedWall.id],
                        { selectedWallId: selectedWall.id }
                      );
                      commitPlan(nextPlan);
                      if (resolvedWallId && nextPlan.walls.some((w) => w.id === resolvedWallId)) {
                        setSelection({ kind: 'wall', id: resolvedWallId });
                      }
                    }}
                    className={`font-num h-7 rounded-lg border px-2 text-[11px] font-bold disabled:opacity-40 ${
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
                  disabled={Boolean(selectedWall.locked)}
                  onClick={handleSplitSelectedWall}
                  title="تقسيم الجدار عند التقاطعات أو في المنتصف"
                  className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-700 bg-[#0b0f19] px-2 text-[10.5px] font-bold text-slate-200 hover:border-cyan-400 disabled:opacity-40"
                >
                  <Scissors className="h-3 w-3" />
                  <span>تقسيم</span>
                </button>
                <div className="ms-auto flex items-center gap-1">
                  <button
                    type="button"
                    onClick={toggleLockSelection}
                    className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-[10.5px] font-bold transition-colors ${
                      selectedWall.locked
                        ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                        : 'border-slate-700 bg-[#0b0f19] text-slate-300 hover:border-amber-400/70'
                    }`}
                    aria-label={selectedWall.locked ? 'فك قفل الجدار' : 'قفل الجدار'}
                  >
                    {selectedWall.locked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                    <span>{selectedWall.locked ? 'فك القفل' : 'قفل'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(selectedWall.locked)}
                    onClick={deleteSelection}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-rose-500/40 bg-rose-500/15 text-rose-300 disabled:opacity-35"
                    aria-label="حذف الجدار"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}

            {selectedColumn && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-bold text-rose-300">{selectedColumn.label || 'عمود'}</span>
                <div className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-[#0b0f19] px-2 py-0.5">
                  <NumericInlineInput
                    ariaLabel="عرض العمود بالسنتيمتر"
                    value={Math.round(selectedColumn.width * 100)}
                    min={10}
                    max={250}
                    disabled={Boolean(selectedColumn.locked)}
                    onCommit={(cm) =>
                      !selectedColumn.locked &&
                      commitPlan({
                        ...plan,
                        columns: plan.columns.map((c) =>
                          c.id === selectedColumn.id ? { ...c, width: roundCad(cm / 100) } : c
                        ),
                      })
                    }
                    className="font-num h-6 w-11 bg-transparent text-center font-bold text-slate-100 outline-none disabled:opacity-45"
                  />
                  <span className="text-slate-500">×</span>
                  <NumericInlineInput
                    ariaLabel="عمق العمود بالسنتيمتر"
                    value={Math.round(selectedColumn.depth * 100)}
                    min={10}
                    max={250}
                    disabled={Boolean(selectedColumn.locked)}
                    onCommit={(cm) =>
                      !selectedColumn.locked &&
                      commitPlan({
                        ...plan,
                        columns: plan.columns.map((c) =>
                          c.id === selectedColumn.id ? { ...c, depth: roundCad(cm / 100) } : c
                        ),
                      })
                    }
                    className="font-num h-6 w-11 bg-transparent text-center font-bold text-slate-100 outline-none disabled:opacity-45"
                  />
                  <span className="text-[10px] text-slate-400">سم</span>
                </div>
                <button
                  type="button"
                  disabled={Boolean(selectedColumn.locked)}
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
                  className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-700 bg-[#0b0f19] px-2 text-[11px] font-bold text-slate-200 disabled:opacity-40"
                >
                  <RotateCw className="h-3 w-3" />
                  <span>تدوير</span>
                </button>
                <div className="ms-auto flex items-center gap-1">
                  <button
                    type="button"
                    onClick={toggleLockSelection}
                    className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-[10.5px] font-bold transition-colors ${
                      selectedColumn.locked
                        ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                        : 'border-slate-700 bg-[#0b0f19] text-slate-300 hover:border-amber-400/70'
                    }`}
                    aria-label={selectedColumn.locked ? 'فك قفل العمود' : 'قفل العمود'}
                  >
                    {selectedColumn.locked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                    <span>{selectedColumn.locked ? 'فك القفل' : 'قفل'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(selectedColumn.locked)}
                    onClick={deleteSelection}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-rose-500/40 bg-rose-500/15 text-rose-300 disabled:opacity-35"
                    aria-label="حذف العمود"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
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

                const opLocked = Boolean(op.locked || opWall.locked);
                const patchOpening = (patch: Partial<CadOpening>) => {
                  if (opLocked) return;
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
                      disabled={opLocked}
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
                      className="h-7 rounded-lg border border-slate-700 bg-[#0b0f19] px-1.5 text-[11px] font-bold text-slate-100 disabled:opacity-40"
                    >
                      {(op.kind === 'door' ? CAD_DOOR_STYLES : CAD_WINDOW_STYLES).map((st) => (
                        <option key={st.value} value={st.value}>
                          {st.label}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="مادة الفتحة"
                      disabled={opLocked}
                      value={op.subtype}
                      onChange={(e) => patchOpening({ subtype: e.target.value as CadOpeningSubtype })}
                      className="h-7 rounded-lg border border-slate-700 bg-[#0b0f19] px-1.5 text-[11px] font-bold text-slate-100 disabled:opacity-40"
                    >
                      {CAD_OPENING_SUBTYPE_LABELS[op.kind].map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <div className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-700 bg-[#0b0f19] px-1.5 text-[10px]">
                      <NumericInlineInput
                        value={op.width}
                        min={0.3}
                        max={Math.max(0.3, opWallLen - 0.04)}
                        disabled={opLocked}
                        ariaLabel="عرض الفتحة"
                        onCommit={(v) => {
                          const clampedW = Math.min(roundCad2(v), Math.max(0.3, opWallLen - 0.04));
                          const clampedOff = Math.max(
                            clampedW / 2 + 0.02,
                            Math.min(opWallLen - clampedW / 2 - 0.02, op.offsetFromStart)
                          );
                          patchOpening({ width: clampedW, offsetFromStart: roundCad(clampedOff) });
                        }}
                        className="font-num w-11 bg-transparent text-center font-bold text-cyan-300 outline-none disabled:opacity-45"
                      />
                      <span>×</span>
                      <NumericInlineInput
                        value={op.height}
                        min={0.3}
                        max={8}
                        disabled={opLocked}
                        ariaLabel="ارتفاع الفتحة"
                        onCommit={(v) => patchOpening({ height: roundCad2(v) })}
                        className="font-num w-11 bg-transparent text-center font-bold text-cyan-300 outline-none disabled:opacity-45"
                      />
                    </div>
                    {op.kind === 'window' && (
                      <label className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-700 bg-[#0b0f19] px-1.5 text-[10px] text-slate-300">
                        <span>جلسة</span>
                        <NumericInlineInput
                          value={op.sillHeight}
                          min={0}
                          max={2.5}
                          disabled={opLocked}
                          ariaLabel="ارتفاع الجلسة"
                          onCommit={(v) => patchOpening({ sillHeight: roundCad2(v) })}
                          className="font-num w-10 bg-transparent text-center font-bold text-cyan-300 outline-none disabled:opacity-45"
                        />
                      </label>
                    )}
                    <label className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-700 bg-[#0b0f19] px-1.5 text-[10px] text-slate-300">
                      <span>عن الزاوية</span>
                      <NumericInlineInput
                        value={distFromStart}
                        min={0}
                        max={Math.max(0.02, opWallLen - op.width - 0.02)}
                        disabled={opLocked}
                        ariaLabel="المسافة عن الزاوية"
                        onCommit={(dStart) => {
                          const nextOff = Math.max(
                            op.width / 2 + 0.02,
                            Math.min(opWallLen - op.width / 2 - 0.02, dStart + op.width / 2)
                          );
                          patchOpening({ offsetFromStart: roundCad(nextOff) });
                        }}
                        className="font-num w-12 bg-transparent text-center font-bold text-emerald-300 outline-none disabled:opacity-45"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={opLocked}
                      title="توسيط الفتحة في منتصف الجدار"
                      onClick={() => patchOpening({ offsetFromStart: roundCad(opWallLen / 2) })}
                      className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-700 bg-[#0b0f19] px-2 text-[10.5px] font-bold text-slate-200 disabled:opacity-40"
                    >
                      <AlignHorizontalJustifyCenter className="h-3 w-3" />
                      <span>توسيط</span>
                    </button>
                    {canFlipSwing && (
                      <button
                        type="button"
                        disabled={opLocked}
                        title="عكس جهة الفتح"
                        onClick={() => patchOpening({ swingDir: op.swingDir === -1 ? 1 : -1 })}
                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-700 bg-[#0b0f19] text-slate-200 disabled:opacity-40"
                      >
                        <FlipHorizontal2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {canFlipHinge && (
                      <button
                        type="button"
                        disabled={opLocked}
                        title="عكس المفصلة / الاتجاه"
                        onClick={() => patchOpening({ hingeSide: op.hingeSide === -1 ? 1 : -1 })}
                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-700 bg-[#0b0f19] text-slate-200 disabled:opacity-40"
                      >
                        <ArrowLeftRight className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <div className="ms-auto flex items-center gap-1">
                      <button
                        type="button"
                        onClick={toggleLockSelection}
                        className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-[10.5px] font-bold transition-colors ${
                          op.locked
                            ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                            : 'border-slate-700 bg-[#0b0f19] text-slate-300 hover:border-amber-400/70'
                        }`}
                        aria-label={op.locked ? 'فك قفل الفتحة' : 'قفل الفتحة'}
                      >
                        {op.locked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                        <span>{op.locked ? 'فك القفل' : 'قفل'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(op.locked || opWall.locked)}
                        onClick={deleteSelection}
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-rose-500/40 bg-rose-500/15 text-rose-300 disabled:opacity-35"
                        aria-label="حذف الفتحة"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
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
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={toggleLockSelection}
                      className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[10.5px] font-bold transition-colors ${
                        selectedRoom.locked
                          ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                          : 'border-slate-700 bg-[#0b0f19] text-slate-300 hover:border-amber-400/70'
                      }`}
                      aria-label={selectedRoom.locked ? 'فك قفل الفراغ' : 'قفل الفراغ'}
                    >
                      {selectedRoom.locked ? <Unlock className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
                      <span>{selectedRoom.locked ? 'فك القفل' : 'قفل'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(selectedRoom.locked)}
                      onClick={deleteSelection}
                      className="flex h-7 w-7 items-center justify-center rounded-lg border border-rose-500/40 bg-rose-500/15 text-rose-300 disabled:opacity-35"
                      aria-label="حذف تسمية الفراغ"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                  {CAD_ROOM_FUNCTIONS.filter((p) => p.key !== 'custom').map((preset) => (
                    <button
                      key={preset.key}
                      type="button"
                      disabled={Boolean(selectedRoom.locked)}
                      onClick={() =>
                        !selectedRoom.locked &&
                        commitPlan({
                          ...plan,
                          rooms: plan.rooms.map((r) =>
                            r.id === selectedRoom.id
                              ? { ...r, functionKey: preset.key, label: preset.label, color: preset.color }
                              : r
                          ),
                        })
                      }
                      className={`h-7 shrink-0 rounded-lg border px-2 text-[11px] font-bold disabled:opacity-40 ${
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
                    disabled={Boolean(selectedRoom.locked)}
                    value={selectedRoom.label}
                    onChange={(e) =>
                      !selectedRoom.locked &&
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
                    className="h-7 w-24 shrink-0 rounded-lg border border-slate-700 bg-[#0b0f19] px-2 text-[11px] font-bold text-slate-100 outline-none disabled:opacity-40"
                  />
                </div>
              </div>
            )}

            {selectedDim && (
              <div className="flex items-center gap-2 text-xs">
                <span className="font-bold text-emerald-300">خط بُعد</span>
                <input
                  type="text"
                  disabled={Boolean(selectedDim.locked)}
                  value={selectedDim.overrideText ?? ''}
                  onChange={(e) =>
                    !selectedDim.locked &&
                    commitPlan({
                      ...plan,
                      dimensions: plan.dimensions.map((d) =>
                        d.id === selectedDim.id ? { ...d, overrideText: e.target.value } : d
                      ),
                    })
                  }
                  placeholder={`${Math.hypot(selectedDim.x2 - selectedDim.x1, selectedDim.y2 - selectedDim.y1).toFixed(2)} م`}
                  className="font-num h-7 w-24 rounded-lg border border-slate-700 bg-[#0b0f19] px-2 text-center text-[11px] font-bold text-emerald-300 outline-none disabled:opacity-40"
                />
                <button
                  type="button"
                  disabled={Boolean(selectedDim.locked)}
                  onClick={() =>
                    !selectedDim.locked &&
                    commitPlan({
                      ...plan,
                      dimensions: plan.dimensions.map((d) =>
                        d.id === selectedDim.id ? { ...d, offset: -(d.offset || 0.45) } : d
                      ),
                    })
                  }
                  className="h-7 rounded-lg border border-slate-700 bg-[#0b0f19] px-2 text-[11px] font-bold text-slate-200 disabled:opacity-40"
                >
                  عكس الجهة
                </button>
                <div className="ms-auto flex items-center gap-1">
                  <button
                    type="button"
                    onClick={toggleLockSelection}
                    className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-[10.5px] font-bold transition-colors ${
                      selectedDim.locked
                        ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                        : 'border-slate-700 bg-[#0b0f19] text-slate-300 hover:border-amber-400/70'
                    }`}
                    aria-label={selectedDim.locked ? 'فك قفل البعد' : 'قفل البعد'}
                  >
                    {selectedDim.locked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                    <span>{selectedDim.locked ? 'فك القفل' : 'قفل'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(selectedDim.locked)}
                    onClick={deleteSelection}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-rose-500/40 bg-rose-500/15 text-rose-300 disabled:opacity-35"
                    aria-label="حذف خط البعد"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}

            {selectedSketch && (
              <div className="flex items-center gap-2 text-xs">
                <span className="font-bold text-purple-300">خط حر</span>
                <span className="font-num text-[11px] text-slate-300 tabular-nums">
                  {Math.hypot(selectedSketch.x2 - selectedSketch.x1, selectedSketch.y2 - selectedSketch.y1).toFixed(2)} م
                </span>
                <div className="ms-auto flex items-center gap-1">
                  <button
                    type="button"
                    onClick={toggleLockSelection}
                    className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-[10.5px] font-bold transition-colors ${
                      selectedSketch.locked
                        ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                        : 'border-slate-700 bg-[#0b0f19] text-slate-300 hover:border-amber-400/70'
                    }`}
                    aria-label={selectedSketch.locked ? 'فك قفل الخط' : 'قفل الخط'}
                  >
                    {selectedSketch.locked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                    <span>{selectedSketch.locked ? 'فك القفل' : 'قفل'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(selectedSketch.locked)}
                    onClick={deleteSelection}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-rose-500/40 bg-rose-500/15 text-rose-300 disabled:opacity-35"
                    aria-label="حذف الخط"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}

            {selectedRect && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="font-bold text-sky-300">مستطيل</span>
                <div className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-700 bg-[#0b0f19] px-1.5 text-[10px]">
                  <span className="text-slate-400">عرض</span>
                  <NumericInlineInput
                    ariaLabel="عرض المستطيل"
                    value={selectedRect.width}
                    min={0.05}
                    max={500}
                    disabled={Boolean(selectedRect.locked)}
                    onCommit={(v) =>
                      !selectedRect.locked &&
                      commitPlan({
                        ...plan,
                        rectangles: (plan.rectangles ?? []).map((r) =>
                          r.id === selectedRect.id ? { ...r, width: roundCad2(v) } : r
                        ),
                      })
                    }
                    className="font-num w-12 bg-transparent text-center font-bold text-cyan-300 outline-none disabled:opacity-45"
                  />
                  <span>×</span>
                  <NumericInlineInput
                    ariaLabel="ارتفاع المستطيل"
                    value={selectedRect.height}
                    min={0.05}
                    max={500}
                    disabled={Boolean(selectedRect.locked)}
                    onCommit={(v) =>
                      !selectedRect.locked &&
                      commitPlan({
                        ...plan,
                        rectangles: (plan.rectangles ?? []).map((r) =>
                          r.id === selectedRect.id ? { ...r, height: roundCad2(v) } : r
                        ),
                      })
                    }
                    className="font-num w-12 bg-transparent text-center font-bold text-cyan-300 outline-none disabled:opacity-45"
                  />
                  <span className="text-slate-400">م</span>
                </div>
                <span className="font-num text-[11px] font-semibold text-emerald-300 tabular-nums">
                  {(selectedRect.width * selectedRect.height).toFixed(2)} م²
                </span>
                <button
                  type="button"
                  disabled={Boolean(selectedRect.locked)}
                  onClick={() =>
                    !selectedRect.locked &&
                    commitPlan({
                      ...plan,
                      rectangles: (plan.rectangles ?? []).map((r) =>
                        r.id === selectedRect.id ? { ...r, filled: !r.filled } : r
                      ),
                    })
                  }
                  className={`h-7 rounded-lg border px-2 text-[10.5px] font-bold disabled:opacity-40 ${
                    selectedRect.filled
                      ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                      : 'border-slate-700 bg-[#0b0f19] text-slate-300'
                  }`}
                >
                  {selectedRect.filled ? 'معبأ' : 'مفرغ'}
                </button>
                <button
                  type="button"
                  disabled={Boolean(selectedRect.locked)}
                  onClick={() => {
                    if (selectedRect.locked) return;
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
                    const baseWithoutRect: CadFloorPlan = {
                      ...plan,
                      rectangles: (plan.rectangles ?? []).filter((r) => r.id !== selectedRect.id),
                    };
                    const { nextPlan, mergedCount, resolvedWallId } = applyWallsAndSync(
                      baseWithoutRect,
                      [...plan.walls, ...newWalls],
                      newWalls.map((w) => w.id),
                      { checkNewRoom: true, selectedWallId: newWalls[0].id }
                    );
                    commitPlan(nextPlan);
                    if (resolvedWallId && nextPlan.walls.some((w) => w.id === resolvedWallId)) {
                      setSelection({ kind: 'wall', id: resolvedWallId });
                    }
                    onNotify(
                      mergedCount > 0
                        ? `تم تحويل المستطيل لجدران ودمج ${mergedCount} جدار مشترك`
                        : 'تم تحويل المستطيل إلى 4 جدران'
                    );
                  }}
                  className="h-7 rounded-lg border border-emerald-500/45 bg-emerald-500/15 px-2 text-[10.5px] font-bold text-emerald-200 disabled:opacity-40"
                >
                  تحويل لجدران
                </button>
                <div className="ms-auto flex items-center gap-1">
                  <button
                    type="button"
                    onClick={toggleLockSelection}
                    className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-[10.5px] font-bold transition-colors ${
                      selectedRect.locked
                        ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                        : 'border-slate-700 bg-[#0b0f19] text-slate-300 hover:border-amber-400/70'
                    }`}
                    aria-label={selectedRect.locked ? 'فك قفل المستطيل' : 'قفل المستطيل'}
                  >
                    {selectedRect.locked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                    <span>{selectedRect.locked ? 'فك القفل' : 'قفل'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(selectedRect.locked)}
                    onClick={deleteSelection}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-rose-500/40 bg-rose-500/15 text-rose-300 disabled:opacity-35"
                    aria-label="حذف المستطيل"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}

            {selectedCircle && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="font-bold text-sky-300">دائرة</span>
                <div className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-700 bg-[#0b0f19] px-1.5 text-[10px]">
                  <span className="text-slate-400">نق</span>
                  <NumericInlineInput
                    ariaLabel="نصف قطر الدائرة"
                    value={selectedCircle.radius}
                    min={0.05}
                    max={500}
                    disabled={Boolean(selectedCircle.locked)}
                    onCommit={(v) =>
                      !selectedCircle.locked &&
                      commitPlan({
                        ...plan,
                        circles: (plan.circles ?? []).map((c) =>
                          c.id === selectedCircle.id ? { ...c, radius: roundCad2(v) } : c
                        ),
                      })
                    }
                    className="font-num w-12 bg-transparent text-center font-bold text-cyan-300 outline-none disabled:opacity-45"
                  />
                  <span className="text-slate-400">م</span>
                </div>
                <div className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-700 bg-[#0b0f19] px-1.5 text-[10px]">
                  <span className="text-slate-400">قطر</span>
                  <NumericInlineInput
                    ariaLabel="قطر الدائرة"
                    value={roundCad2(selectedCircle.radius * 2)}
                    min={0.1}
                    max={1000}
                    disabled={Boolean(selectedCircle.locked)}
                    onCommit={(d) =>
                      !selectedCircle.locked &&
                      commitPlan({
                        ...plan,
                        circles: (plan.circles ?? []).map((c) =>
                          c.id === selectedCircle.id ? { ...c, radius: roundCad2(d / 2) } : c
                        ),
                      })
                    }
                    className="font-num w-12 bg-transparent text-center font-bold text-cyan-300 outline-none disabled:opacity-45"
                  />
                  <span className="text-slate-400">م</span>
                </div>
                <span className="font-num text-[11px] font-semibold text-emerald-300 tabular-nums">
                  {(Math.PI * selectedCircle.radius * selectedCircle.radius).toFixed(2)} م²
                </span>
                <button
                  type="button"
                  disabled={Boolean(selectedCircle.locked)}
                  onClick={() =>
                    !selectedCircle.locked &&
                    commitPlan({
                      ...plan,
                      circles: (plan.circles ?? []).map((c) =>
                        c.id === selectedCircle.id ? { ...c, filled: !c.filled } : c
                      ),
                    })
                  }
                  className={`h-7 rounded-lg border px-2 text-[10.5px] font-bold disabled:opacity-40 ${
                    selectedCircle.filled
                      ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                      : 'border-slate-700 bg-[#0b0f19] text-slate-300'
                  }`}
                >
                  {selectedCircle.filled ? 'معبأ' : 'مفرغ'}
                </button>
                <div className="ms-auto flex items-center gap-1">
                  <button
                    type="button"
                    onClick={toggleLockSelection}
                    className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-[10.5px] font-bold transition-colors ${
                      selectedCircle.locked
                        ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                        : 'border-slate-700 bg-[#0b0f19] text-slate-300 hover:border-amber-400/70'
                    }`}
                    aria-label={selectedCircle.locked ? 'فك قفل الدائرة' : 'قفل الدائرة'}
                  >
                    {selectedCircle.locked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                    <span>{selectedCircle.locked ? 'فك القفل' : 'قفل'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(selectedCircle.locked)}
                    onClick={deleteSelection}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-rose-500/40 bg-rose-500/15 text-rose-300 disabled:opacity-35"
                    aria-label="حذف الدائرة"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Organized Left Vertical Drawing Tools Sidebar (end edge in RTL = LEFT side of screen) */}
      <aside
        aria-label="أدوات الرسم اليدوي"
        className="flex w-[64px] md:w-[88px] shrink-0 flex-col border-s border-emerald-500/30 bg-[#111827] px-1 md:px-1.5 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] overflow-y-auto no-scrollbar"
      >
        <div className="flex flex-1 min-h-0 flex-col gap-1.5">
          {[
            { title: 'تحكم', ids: ['select', 'pan'] as CadTool[] },
            { title: 'عناصر', ids: ['wall', 'column', 'opening', 'room'] as CadTool[] },
            { title: 'رسم وبُعد', ids: ['sketch', 'rect', 'circle', 'dimension'] as CadTool[] },
          ].map((group, groupIdx) => (
            <div
              key={group.title}
              className={`flex flex-col gap-1 ${
                groupIdx > 0 ? 'border-t border-slate-800/80 pt-1.5' : ''
              }`}
            >
              <span className="hidden md:block text-center text-[9.5px] font-bold text-slate-500">
                {group.title}
              </span>
              {group.ids.map((id) => {
                const item = TOOL_ITEMS.find((t) => t.id === id);
                if (!item) return null;
                const Icon = item.icon;
                const active = tool === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectTool(item.id)}
                    title={item.label}
                    className={`flex min-h-[42px] md:min-h-[46px] w-full flex-col items-center justify-center gap-0.5 rounded-xl border px-1 text-[9.5px] md:text-[10.5px] font-bold whitespace-nowrap transition active:scale-95 ${
                      active
                        ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200 shadow-[0_0_16px_-6px_rgba(16,185,129,0.7)]'
                        : 'border-slate-800 bg-[#0b0f19] text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 md:h-[18px] md:w-[18px] ${
                        active ? 'text-emerald-300' : 'text-slate-400'
                      }`}
                    />
                    <span className="leading-none">{item.label}</span>
                  </button>
                );
              })}
            </div>
          ))}

          {/* Eraser anchored cleanly at bottom of the left rail */}
          {(() => {
            const eraseItem = TOOL_ITEMS.find((t) => t.id === 'erase');
            if (!eraseItem) return null;
            const EraseIcon = eraseItem.icon;
            const active = tool === 'erase';
            return (
              <div className="mt-auto border-t border-slate-800/80 pt-1.5">
                <button
                  type="button"
                  onClick={() => selectTool('erase')}
                  title={eraseItem.label}
                  className={`flex min-h-[44px] md:min-h-[48px] w-full flex-col items-center justify-center gap-0.5 rounded-xl border px-1 text-[9.5px] md:text-[10.5px] font-bold whitespace-nowrap transition active:scale-95 ${
                    active
                      ? 'border-rose-400 bg-rose-500/25 text-rose-100 shadow-[0_0_16px_-6px_rgba(244,63,94,0.75)]'
                      : 'border-rose-500/35 bg-rose-500/10 text-rose-200 hover:border-rose-400/70'
                  }`}
                >
                  <EraseIcon
                    className={`h-4 w-4 md:h-[18px] md:w-[18px] ${
                      active ? 'text-rose-200' : 'text-rose-300'
                    }`}
                  />
                  <span className="leading-none">{eraseItem.label}</span>
                </button>
              </div>
            );
          })()}
        </div>
      </aside>
        </div>
      )}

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
          const { mode, start, editWallId } = pendingLength;
          setPendingLength(null);
          if (editWallId) {
            const cur = planRef.current;
            const updatedWalls = cur.walls.map((w) => {
              if (w.id !== editWallId) return w;
              const moved = {
                ...w,
                x2: roundCad(end.x),
                y2: roundCad(end.y),
                thickness: wallThickness,
              };
              return { ...moved, openings: remapWallOpeningsAfterMove(w, moved) };
            });
            const { nextPlan, resolvedWallId } = applyWallsAndSync(
              cur,
              updatedWalls,
              [editWallId],
              { checkNewRoom: true, selectedWallId: editWallId }
            );
            commitPlan(nextPlan);
            if (resolvedWallId && nextPlan.walls.some((w) => w.id === resolvedWallId)) {
              setSelection({ kind: 'wall', id: resolvedWallId });
            }
          } else {
            finalizeSegment(mode, start, end);
          }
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
          const cur = planRef.current;
          commitPlan({ ...cur, rooms: [...cur.rooms, newRoom] });
          setPendingRoom(null);
          onNotify(`تم حفظ ${newRoom.code} (${label}) — ${newRoom.area.toFixed(2)} م²`);
        }}
      />

      {/* Export Architectural Sheets & DXF Modal */}
      <CadExportModal
        open={exportOpen}
        floorName={activeFloor.name}
        buildingName={activeBlock.name}
        projectName={project.name}
        floor={exportFloor}
        floorIndex={Math.max(
          0,
          activeBlock.floors.findIndex((f) => f.id === activeFloor.id)
        )}
        allFloors={activeBlock.floors.map((f) =>
          f.id === activeFloor.id ? exportFloor ?? f : f
        )}
        busy={exportBusy}
        activeMode={cadMode}
        hasAutoLayout={(activeFloor.autoLayout?.roomPlacements?.length ?? 0) > 0}
        hasManualCad={hasAnyGeometry}
        pinnedMeasureCount={(activeFloor.autoLayout?.pinnedMeasurements ?? []).filter((m) => m.pinned !== false).length}
        onClose={() => setExportOpen(false)}
        onExportSheet={handleExportSheet}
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
