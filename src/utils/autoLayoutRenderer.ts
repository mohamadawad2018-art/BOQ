import type {
  CatalogRoom,
  MeasureSnapPoint,
  MergedWallSegment,
  PinnedMeasurement,
  ResizeHandle,
  SnapGuideLine,
  SolvedAutoLayout,
  SolvedOpening,
  SolvedRoom,
  WallColorStyle,
} from '../types/autoLayout';
import { buildManualMeasurementGeometry } from './architecturalGeometry';

export interface AutoLayoutViewport {
  /** Pixels per meter. */
  zoom: number;
  /** Screen X of world origin (0, 0). */
  offsetX: number;
  /** Screen Y of world origin (0, 0). */
  offsetY: number;
}

export type AutoLayoutSelection =
  | { kind: 'room'; roomId: string }
  | { kind: 'opening'; openingId: string }
  | { kind: 'wall'; segmentKey: string }
  | { kind: 'measurement'; measurementId: string }
  | null;

export interface DrawerDragGhost {
  room: CatalogRoom;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ActiveMeasurement {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  snapA?: MeasureSnapPoint;
  snapB?: MeasureSnapPoint;
}

export interface MeasureMagnifierState {
  /** Target world-mapped screen X (after finger offset) */
  targetScreenX: number;
  /** Target world-mapped screen Y (after finger offset) */
  targetScreenY: number;
  /** Raw finger touch screen X (for positioning loupe clear of the finger) */
  fingerScreenX: number;
  /** Raw finger touch screen Y */
  fingerScreenY: number;
  snap?: MeasureSnapPoint | null;
}

export interface AutoLayoutRenderOptions {
  showGrid: boolean;
  gridStep: 0.05 | 0.1;
  selection: AutoLayoutSelection;
  /** Additional selected wall segment keys for multi-wall batch editing/coloring. */
  selectedWallKeys?: string[];
  /** Additional selected opening IDs for multi-element marquee selection. */
  selectedOpeningIds?: string[];
  /** Additional selected room IDs for multi-element marquee selection. */
  selectedRoomIds?: string[];
  /** AutoCAD-style marquee box drawn after long-press + drag. */
  marqueeBox?: { x1: number; y1: number; x2: number; y2: number; isCrossing: boolean } | null;
  /** Expanding touch-hold ripple ring shown briefly while long-press locks in. */
  longPressHint?: { x: number; y: number; progress: number } | null;
  activeTool?: 'select' | 'pan' | 'measure';
  wallColorStyle?: WallColorStyle;
  customWallColor?: string;
  cursorScreen?: { x: number; y: number } | null;
  draggingRoomId?: string | null;
  draggingOpeningId?: string | null;
  draggingPartitionKey?: string | null;
  resizingRoom?: { roomId: string; w: number; h: number } | null;
  snapGuides: SnapGuideLine[];
  ghost?: DrawerDragGhost | null;
  pinnedMeasurements?: PinnedMeasurement[];
  activeMeasurement?: ActiveMeasurement | null;
  measureHoverSnap?: MeasureSnapPoint | null;
  measureMagnifier?: MeasureMagnifierState | null;
  /** Optional in-memory sketch background image aligned to world bounds for visual verification. */
  sketchUnderlay?: {
    image: HTMLImageElement;
    x: number;
    y: number;
    w: number;
    h: number;
    opacity: number;
    rotationDeg?: number;
    flipX?: boolean;
    editHandles?: boolean;
  } | null;
}

export type SketchUnderlayHit =
  | 'rotate'
  | 'corner_tl'
  | 'corner_tr'
  | 'corner_br'
  | 'corner_bl'
  | 'body'
  | null;

const SKETCH_ROTATE_STEM_PX = 34;

export function hitTestSketchUnderlayHandle(
  screenX: number,
  screenY: number,
  underlay: { x: number; y: number; w: number; h: number; rotationDeg?: number },
  vp: AutoLayoutViewport
): SketchUnderlayHit {
  const ux = vp.offsetX + underlay.x * vp.zoom;
  const uy = vp.offsetY + underlay.y * vp.zoom;
  const uw = underlay.w * vp.zoom;
  const uh = underlay.h * vp.zoom;
  const cx = ux + uw / 2;
  const cy = uy + uh / 2;
  const rad = ((underlay.rotationDeg ?? 0) * Math.PI) / 180;
  const cos = Math.cos(-rad);
  const sin = Math.sin(-rad);
  const dx = screenX - cx;
  const dy = screenY - cy;
  const lx = dx * cos - dy * sin;
  const ly = dx * sin + dy * cos;

  const hw = uw / 2;
  const hh = uh / 2;

  // Top rotation knob above top-center edge
  if (Math.hypot(lx, ly - (-hh - SKETCH_ROTATE_STEM_PX)) <= 24) {
    return 'rotate';
  }
  // 4 corner resize handles (generous touch radius)
  const cornerHit = 22;
  if (Math.hypot(lx - -hw, ly - -hh) <= cornerHit) return 'corner_tl';
  if (Math.hypot(lx - hw, ly - -hh) <= cornerHit) return 'corner_tr';
  if (Math.hypot(lx - hw, ly - hh) <= cornerHit) return 'corner_br';
  if (Math.hypot(lx - -hw, ly - hh) <= cornerHit) return 'corner_bl';

  // Image body
  if (Math.abs(lx) <= hw + 6 && Math.abs(ly) <= hh + 6) {
    return 'body';
  }
  return null;
}

export function worldToScreen(wx: number, wy: number, vp: AutoLayoutViewport): { x: number; y: number } {
  return {
    x: vp.offsetX + wx * vp.zoom,
    y: vp.offsetY + wy * vp.zoom,
  };
}

export function screenToWorld(sx: number, sy: number, vp: AutoLayoutViewport): { x: number; y: number } {
  const z = Math.max(1e-3, vp.zoom);
  return {
    x: (sx - vp.offsetX) / z,
    y: (sy - vp.offsetY) / z,
  };
}

export function fitAutoLayoutViewport(
  solved: SolvedAutoLayout,
  width: number,
  height: number,
  paddingPx = 68
): AutoLayoutViewport {
  const safeW = Math.max(120, width);
  const safeH = Math.max(120, height);
  if (solved.rooms.length === 0) {
    return {
      zoom: 52,
      offsetX: safeW / 2,
      offsetY: safeH / 2,
    };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of solved.rooms) {
    if (r.x - 0.3 < minX) minX = r.x - 0.3;
    if (r.y - 0.3 < minY) minY = r.y - 0.3;
    if (r.x + r.w + 0.3 > maxX) maxX = r.x + r.w + 0.3;
    if (r.y + r.h + 0.3 > maxY) maxY = r.y + r.h + 0.3;
  }
  const spanX = Math.max(1.5, maxX - minX);
  const spanY = Math.max(1.5, maxY - minY);
  const availW = Math.max(60, safeW - paddingPx * 2);
  const availH = Math.max(60, safeH - paddingPx * 2);
  const zoom = Math.max(14, Math.min(180, Math.min(availW / spanX, availH / spanY)));
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  return {
    zoom,
    offsetX: safeW / 2 - cx * zoom,
    offsetY: safeH / 2 - cy * zoom,
  };
}

function adjustHexBrightness(hex: string, factor: number): string {
  const clean = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#3b82f6';
  const r = Math.min(255, Math.max(0, Math.round(parseInt(clean.slice(1, 3), 16) * factor)));
  const g = Math.min(255, Math.max(0, Math.round(parseInt(clean.slice(3, 5), 16) * factor)));
  const b = Math.min(255, Math.max(0, Math.round(parseInt(clean.slice(5, 7), 16) * factor)));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

function getWallPalette(
  thicknessCm: number,
  isManualOverride: boolean,
  wallColorStyle: WallColorStyle = 'by_thickness',
  customWallColor?: string,
  perWallColor?: string,
  isNewConstruction?: boolean
): {
  outline: string;
  fill: string;
  badgeText: string;
  tier: number;
} {
  if (perWallColor && /^#[0-9a-fA-F]{6}$/.test(perWallColor)) {
    return {
      outline: adjustHexBrightness(perWallColor, 1.38),
      fill: adjustHexBrightness(perWallColor, 0.8),
      badgeText: '#f8fafc',
      tier: Math.abs(thicknessCm - 10) < 0.15 ? 1 : 0,
    };
  }
  if (isNewConstruction) {
    return {
      outline: '#4ade80',
      fill: '#15803d',
      badgeText: '#bbf7d0',
      tier: Math.abs(thicknessCm - 10) < 0.15 ? 1 : 0,
    };
  }
  if (wallColorStyle === 'autocad_dark') {
    return {
      outline: isManualOverride ? '#fde68a' : '#f1f5f9',
      fill: Math.abs(thicknessCm - 10) < 0.15 ? '#334155' : '#1e293b',
      badgeText: '#f8fafc',
      tier: Math.abs(thicknessCm - 10) < 0.15 ? 1 : 0,
    };
  }
  if (wallColorStyle === 'blueprint') {
    return {
      outline: Math.abs(thicknessCm - 10) < 0.15 ? '#7dd3fc' : '#e0f2fe',
      fill: Math.abs(thicknessCm - 10) < 0.15 ? '#0369a1' : '#0c4a6e',
      badgeText: '#bae6fd',
      tier: Math.abs(thicknessCm - 10) < 0.15 ? 1 : 0,
    };
  }
  if (wallColorStyle === 'concrete') {
    return {
      outline: isManualOverride ? '#fcd34d' : '#e7e5e4',
      fill: Math.abs(thicknessCm - 10) < 0.15 ? '#57534e' : '#44403c',
      badgeText: '#f5f5f4',
      tier: Math.abs(thicknessCm - 10) < 0.15 ? 1 : 0,
    };
  }
  if (wallColorStyle === 'custom' && customWallColor && /^#[0-9a-fA-F]{6}$/.test(customWallColor)) {
    return {
      outline: adjustHexBrightness(customWallColor, 1.45),
      fill: adjustHexBrightness(customWallColor, 0.72),
      badgeText: '#f8fafc',
      tier: Math.abs(thicknessCm - 10) < 0.15 ? 1 : 0,
    };
  }
  if (Math.abs(thicknessCm - 10) < 0.15) {
    return {
      outline: '#38bdf8',
      fill: '#164e63',
      badgeText: '#67e8f9',
      tier: 1,
    };
  }
  if (Math.abs(thicknessCm - 15) < 0.15) {
    return {
      outline: isManualOverride ? '#a7f3d0' : '#cbd5e1',
      fill: '#334155',
      badgeText: '#e2e8f0',
      tier: 0,
    };
  }
  if (Math.abs(thicknessCm - 20) < 0.15) {
    return {
      outline: '#fbbf24',
      fill: '#451a03',
      badgeText: '#fcd34d',
      tier: 2,
    };
  }
  return {
    outline: '#c084fc',
    fill: '#3b0764',
    badgeText: '#e9d5ff',
    tier: 3,
  };
}

function formatOffsetLabel(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0.005) return '0';
  if (meters < 1) return `${Math.round(meters * 100)} سم`;
  return `${meters.toFixed(2)} م`;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, r);
  } else {
    ctx.rect(x, y, w, h);
  }
}

/**
 * Computes screen-space rectangle for a wall segment, enforcing a crisp minimum
 * visual thickness for 10 cm internal bathroom partitions so they never vanish
 * when zoomed out on mobile screens.
 */
function getWallScreenRect(
  w: MergedWallSegment,
  vp: AutoLayoutViewport
): { sx: number; sy: number; sw: number; sh: number } {
  let sx = vp.offsetX + w.rx * vp.zoom;
  let sy = vp.offsetY + w.ry * vp.zoom;
  let sw = w.rw * vp.zoom;
  let sh = w.rh * vp.zoom;
  if (w.isInternalPartition) {
    const minPartPx = 3.5;
    if (w.orientation === 'h' && sh < minPartPx) {
      sy -= (minPartPx - sh) / 2;
      sh = minPartPx;
    } else if (w.orientation === 'v' && sw < minPartPx) {
      sx -= (minPartPx - sw) / 2;
      sw = minPartPx;
    }
  }
  return { sx, sy, sw, sh };
}

function formatStallCountAr(count: number): string {
  if (count === 1) return 'خلاء واحد';
  if (count === 2) return 'خلاءان';
  if (count >= 3 && count <= 10) return `${count} خلاءات`;
  return `${count} خلاء`;
}

interface RoomDimBadgeRect {
  axis: 'w' | 'h';
  cx: number;
  cy: number;
  w: number;
  h: number;
  label: string;
}

function getRoomDimBadgeRects(
  room: SolvedRoom,
  vp: AutoLayoutViewport,
  canvasWidth?: number
): RoomDimBadgeRect[] {
  const sx = vp.offsetX + room.x * vp.zoom;
  const sy = vp.offsetY + room.y * vp.zoom;
  const sw = room.w * vp.zoom;
  const sh = room.h * vp.zoom;
  const out: RoomDimBadgeRect[] = [];
  const wallOffset = Math.min(20, Math.max(11, 0.16 * vp.zoom));

  if (sw >= 36) {
    const label = `\u2066${room.w.toFixed(2)}\u2069 م`;
    const bw = Math.max(52, label.length * 6.5 + 14);
    const bh = 20;
    const topY = sy - wallOffset - 13;
    const cy = topY < 66 ? sy + sh + wallOffset + 13 : topY;
    out.push({ axis: 'w', cx: sx + sw / 2, cy, w: bw, h: bh, label });
  }
  if (sh >= 34) {
    const label = `\u2066${room.h.toFixed(2)}\u2069 م`;
    const bw = Math.max(52, label.length * 6.5 + 14);
    const bh = 20;
    const leftX = sx - wallOffset - bw / 2 - 4;
    const rightX = sx + sw + wallOffset + bw / 2 + 4;
    const useRight = leftX - bw / 2 < 8 && (canvasWidth === undefined || rightX + bw / 2 <= canvasWidth - 8);
    out.push({ axis: 'h', cx: useRight ? rightX : leftX, cy: sy + sh / 2, w: bw, h: bh, label });
  }
  return out;
}

function drawDimTag(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  text: string,
  color: string,
  bg = 'rgba(11, 15, 25, 0.92)',
  fontSize = 10.5
) {
  ctx.save();
  ctx.font = `600 ${fontSize}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const metrics = ctx.measureText(text);
  const padX = 5;
  const boxW = metrics.width + padX * 2;
  const boxH = fontSize + 6;
  ctx.fillStyle = bg;
  drawRoundedRectPath(ctx, sx - boxW / 2, sy - boxH / 2, boxW, boxH, 4);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 0.85;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.fillText(text, sx, sy + 0.5);
  ctx.restore();
}

function drawGrid(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  vp: AutoLayoutViewport
) {
  const minorStepM = vp.zoom >= 110 ? 0.1 : vp.zoom >= 55 ? 0.25 : vp.zoom >= 24 ? 0.5 : 1;
  const majorStepM = vp.zoom >= 24 ? 1 : 5;

  const topLeft = screenToWorld(0, 0, vp);
  const botRight = screenToWorld(width, height, vp);

  const startX = Math.floor(topLeft.x / minorStepM) * minorStepM;
  const endX = Math.ceil(botRight.x / minorStepM) * minorStepM;
  const startY = Math.floor(topLeft.y / minorStepM) * minorStepM;
  const endY = Math.ceil(botRight.y / minorStepM) * minorStepM;

  // Guard maximum loop count so corrupted zoom can never hang the frame
  const countX = Math.min(400, Math.ceil((endX - startX) / minorStepM) + 1);
  const countY = Math.min(400, Math.ceil((endY - startY) / minorStepM) + 1);
  if (countX <= 0 || countY <= 0) return;

  ctx.save();
  ctx.lineWidth = 1;

  // Minor grid
  ctx.beginPath();
  for (let i = 0; i <= countX; i++) {
    const wx = startX + i * minorStepM;
    const isMajor = Math.abs(Math.round(wx / majorStepM) * majorStepM - wx) < 1e-4;
    if (isMajor) continue;
    const sx = Math.round(vp.offsetX + wx * vp.zoom) + 0.5;
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx, height);
  }
  for (let j = 0; j <= countY; j++) {
    const wy = startY + j * minorStepM;
    const isMajor = Math.abs(Math.round(wy / majorStepM) * majorStepM - wy) < 1e-4;
    if (isMajor) continue;
    const sy = Math.round(vp.offsetY + wy * vp.zoom) + 0.5;
    ctx.moveTo(0, sy);
    ctx.lineTo(width, sy);
  }
  ctx.strokeStyle = 'rgba(30, 41, 59, 0.45)';
  ctx.stroke();

  // Major grid
  ctx.beginPath();
  for (let i = 0; i <= countX; i++) {
    const wx = startX + i * minorStepM;
    const isMajor = Math.abs(Math.round(wx / majorStepM) * majorStepM - wx) < 1e-4;
    if (!isMajor) continue;
    const sx = Math.round(vp.offsetX + wx * vp.zoom) + 0.5;
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx, height);
  }
  for (let j = 0; j <= countY; j++) {
    const wy = startY + j * minorStepM;
    const isMajor = Math.abs(Math.round(wy / majorStepM) * majorStepM - wy) < 1e-4;
    if (!isMajor) continue;
    const sy = Math.round(vp.offsetY + wy * vp.zoom) + 0.5;
    ctx.moveTo(0, sy);
    ctx.lineTo(width, sy);
  }
  ctx.strokeStyle = 'rgba(51, 65, 85, 0.55)';
  ctx.stroke();

  // AutoCAD-style subtle WCS origin axis lines (red X / green Y)
  const ox = Math.round(vp.offsetX) + 0.5;
  const oy = Math.round(vp.offsetY) + 0.5;
  if (ox >= -2 && ox <= width + 2) {
    ctx.beginPath();
    ctx.moveTo(ox, 0);
    ctx.lineTo(ox, height);
    ctx.strokeStyle = 'rgba(34, 197, 94, 0.28)';
    ctx.stroke();
  }
  if (oy >= -2 && oy <= height + 2) {
    ctx.beginPath();
    ctx.moveTo(0, oy);
    ctx.lineTo(width, oy);
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.28)';
    ctx.stroke();
  }
  if (ox >= -12 && ox <= width + 12 && oy >= -12 && oy <= height + 12) {
    ctx.beginPath();
    ctx.arc(ox, oy, 3, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.fill();
  }
  ctx.restore();
}

function drawDoorLeafAndArc(
  ctx: CanvasRenderingContext2D,
  hx: number,
  hy: number,
  closedDx: number,
  closedDy: number,
  openDx: number,
  openDy: number,
  radiusPx: number,
  leafColor: string,
  arcColor: string,
  isAluminum: boolean
) {
  if (radiusPx < 2 || !Number.isFinite(radiusPx)) return;
  const startAngle = Math.atan2(closedDy, closedDx);
  const endAngle = Math.atan2(openDy, openDx);
  // In screen Y-down coordinates, positive cross product corresponds to clockwise angle sweep
  const cross = closedDx * openDy - closedDy * openDx;
  const anticlockwise = cross < 0;

  ctx.save();
  // Quarter-circle swing arc
  ctx.beginPath();
  ctx.setLineDash(isAluminum ? [3, 2.5] : [4, 3]);
  ctx.arc(hx, hy, radiusPx, startAngle, endAngle, anticlockwise);
  ctx.strokeStyle = arcColor;
  ctx.lineWidth = isAluminum ? 1.15 : 1.1;
  ctx.stroke();
  ctx.setLineDash([]);

  const ox = hx + openDx * radiusPx;
  const oy = hy + openDy * radiusPx;

  if (isAluminum) {
    // Slimmer crisp metallic aluminum double-rail leaf profile
    const nx = -openDy;
    const ny = openDx;
    const offset = 1.25;
    ctx.beginPath();
    ctx.moveTo(hx + nx * offset, hy + ny * offset);
    ctx.lineTo(ox + nx * offset, oy + ny * offset);
    ctx.moveTo(hx - nx * offset, hy - ny * offset);
    ctx.lineTo(ox - nx * offset, oy - ny * offset);
    ctx.moveTo(ox + nx * offset, oy + ny * offset);
    ctx.lineTo(ox - nx * offset, oy - ny * offset);
    ctx.strokeStyle = leafColor;
    ctx.lineWidth = 1.3;
    ctx.lineCap = 'round';
    ctx.stroke();
  } else {
    // Solid architectural wood/iron leaf
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(ox, oy);
    ctx.strokeStyle = leafColor;
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  // Hinge pivot dot
  ctx.beginPath();
  ctx.arc(hx, hy, isAluminum ? 1.9 : 2.2, 0, Math.PI * 2);
  ctx.fillStyle = leafColor;
  ctx.fill();
  ctx.restore();
}

function drawOpening(
  ctx: CanvasRenderingContext2D,
  op: SolvedOpening,
  vp: AutoLayoutViewport,
  isSelected: boolean,
  isDragging: boolean
) {
  if ((op.isPairedDuplicate || op.isOnDeletedWall) && !isSelected && !isDragging) return;

  const sx = vp.offsetX + op.cutX * vp.zoom;
  const sy = vp.offsetY + op.cutY * vp.zoom;
  const sw = Math.max(2, op.cutW * vp.zoom);
  const sh = Math.max(2, op.cutH * vp.zoom);
  const isHoriz = op.orientation === 'h';

  const padPerp = 1.8;
  ctx.save();

  const isDashedHighWindow = op.catalog.kind === 'window' && Boolean(op.isOverlappingDoor);

  // 1. Mask/pierce the full wall band thickness (skip for dashed high windows so the door beneath remains clearly visible)
  if (!isDashedHighWindow) {
    ctx.fillStyle = op.isStallDoor
      ? '#0d2233'
      : op.isOnSharedWall
        ? '#0f172a'
        : '#0b0f19';
    if (isHoriz) {
      ctx.fillRect(sx, sy - padPerp, sw, sh + padPerp * 2);
    } else {
      ctx.fillRect(sx - padPerp, sy, sw + padPerp * 2, sh);
    }

    // Subtle shared-wall or aluminum threshold band
    if (op.isAluminumDoor && !isSelected && !isDragging) {
      ctx.fillStyle = 'rgba(125, 211, 252, 0.14)';
      ctx.fillRect(sx, sy, sw, sh);
    } else if (op.isOnSharedWall) {
      ctx.fillStyle = 'rgba(148, 163, 184, 0.12)';
      ctx.fillRect(sx, sy, sw, sh);
    }
  }

  const accent = isSelected || isDragging
    ? '#34d399'
    : op.hasWarning
      ? '#fbbf24'
      : op.catalog.kind === 'window'
        ? '#38bdf8'
        : op.isAluminumDoor
          ? '#7dd3fc'
          : '#f8fafc';

  // 2. Jamb end-caps at both sides of the wall cutout
  if (isDashedHighWindow) {
    ctx.setLineDash([4, 3]);
  }
  ctx.strokeStyle = op.isAluminumDoor && !isSelected && !isDragging && !op.hasWarning ? '#bae6fd' : accent;
  ctx.lineWidth = isSelected ? 2.4 : isDashedHighWindow ? 1.8 : op.isAluminumDoor ? 2 : 1.8;
  ctx.beginPath();
  if (isHoriz) {
    ctx.moveTo(sx, sy - 0.5);
    ctx.lineTo(sx, sy + sh + 0.5);
    ctx.moveTo(sx + sw, sy - 0.5);
    ctx.lineTo(sx + sw, sy + sh + 0.5);
  } else {
    ctx.moveTo(sx - 0.5, sy);
    ctx.lineTo(sx + sw + 0.5, sy);
    ctx.moveTo(sx - 0.5, sy + sh);
    ctx.lineTo(sx + sw + 0.5, sy + sh);
  }
  ctx.stroke();

  // 3. Architectural symbol
  if (op.catalog.kind === 'window') {
    const glassFill = isSelected
      ? 'rgba(52, 211, 153, 0.25)'
      : isDashedHighWindow
        ? 'rgba(56, 189, 248, 0.12)'
        : op.hasWarning
          ? 'rgba(251, 191, 36, 0.22)'
          : 'rgba(56, 189, 248, 0.22)';
    ctx.fillStyle = glassFill;
    ctx.fillRect(sx, sy, sw, sh);

    // Outer sill hairlines
    ctx.strokeStyle = isSelected ? '#6ee7b7' : isDashedHighWindow ? '#38bdf8' : '#94a3b8';
    ctx.lineWidth = isDashedHighWindow ? 1.2 : 1;
    if (isDashedHighWindow) {
      ctx.setLineDash([5, 3]);
    }
    ctx.beginPath();
    if (isHoriz) {
      ctx.moveTo(sx, sy + 0.8);
      ctx.lineTo(sx + sw, sy + 0.8);
      ctx.moveTo(sx, sy + sh - 0.8);
      ctx.lineTo(sx + sw, sy + sh - 0.8);
    } else {
      ctx.moveTo(sx + 0.8, sy);
      ctx.lineTo(sx + 0.8, sy + sh);
      ctx.moveTo(sx + sw - 0.8, sy);
      ctx.lineTo(sx + sw - 0.8, sy + sh);
    }
    ctx.stroke();

    // Double center glass panes (dashed when high window overlaps a door)
    ctx.strokeStyle = accent;
    ctx.lineWidth = isDashedHighWindow ? 1.6 : 1.4;
    if (isDashedHighWindow) {
      ctx.setLineDash([4, 3]);
    }
    ctx.beginPath();
    if (isHoriz) {
      const midY = sy + sh / 2;
      const off = Math.min(2.2, sh * 0.22);
      ctx.moveTo(sx + 1, midY - off);
      ctx.lineTo(sx + sw - 1, midY - off);
      ctx.moveTo(sx + 1, midY + off);
      ctx.lineTo(sx + sw - 1, midY + off);
    } else {
      const midX = sx + sw / 2;
      const off = Math.min(2.2, sw * 0.22);
      ctx.moveTo(midX - off, sy + 1);
      ctx.lineTo(midX - off, sy + sh - 1);
      ctx.moveTo(midX + off, sy + 1);
      ctx.lineTo(midX + off, sy + sh - 1);
    }
    ctx.stroke();
    if (isDashedHighWindow) {
      ctx.setLineDash([]);
    }
  } else {
    // Door symbol with 4-state swing
    const swingState = op.placement.swingState;
    const hingeAtStart = swingState === 0 || swingState === 2;
    const swingInward = swingState === 0 || swingState === 1;
    const perpDir = swingInward ? -op.outwardSign : op.outwardSign;
    const leafColor =
      isSelected || isDragging
        ? '#34d399'
        : op.hasWarning
          ? '#fbbf24'
          : op.isAluminumDoor
            ? '#bae6fd'
            : '#f8fafc';
    const arcColor =
      isSelected || isDragging
        ? 'rgba(52, 211, 153, 0.88)'
        : op.hasWarning
          ? 'rgba(251, 191, 36, 0.8)'
          : op.isAluminumDoor
            ? 'rgba(125, 211, 252, 0.72)'
            : 'rgba(226, 232, 240, 0.56)';

    // Faint aluminum threshold hairline
    if (op.isAluminumDoor) {
      ctx.strokeStyle = isSelected ? 'rgba(52, 211, 153, 0.45)' : 'rgba(186, 230, 253, 0.42)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      if (isHoriz) {
        const my = sy + sh / 2;
        ctx.moveTo(sx + 1, my);
        ctx.lineTo(sx + sw - 1, my);
      } else {
        const mx = sx + sw / 2;
        ctx.moveTo(mx, sy + 1);
        ctx.lineTo(mx, sy + sh - 1);
      }
      ctx.stroke();
    }

    // Anchor pivot on the wall face toward the swing side
    const faceCoord = swingInward
      ? op.interiorFace
      : op.outwardSign < 0
        ? (isHoriz ? op.cutY : op.cutX)
        : (isHoriz ? op.cutY + op.cutH : op.cutX + op.cutW);

    const spanPx = op.renderWidth * vp.zoom;
    if (op.catalog.isDouble) {
      const halfPx = spanPx / 2;
      if (isHoriz) {
        const py = vp.offsetY + faceCoord * vp.zoom;
        drawDoorLeafAndArc(ctx, sx, py, 1, 0, 0, perpDir, halfPx, leafColor, arcColor, op.isAluminumDoor);
        drawDoorLeafAndArc(ctx, sx + sw, py, -1, 0, 0, perpDir, halfPx, leafColor, arcColor, op.isAluminumDoor);
      } else {
        const px = vp.offsetX + faceCoord * vp.zoom;
        drawDoorLeafAndArc(ctx, px, sy, 0, 1, perpDir, 0, halfPx, leafColor, arcColor, op.isAluminumDoor);
        drawDoorLeafAndArc(ctx, px, sy + sh, 0, -1, perpDir, 0, halfPx, leafColor, arcColor, op.isAluminumDoor);
      }
    } else if (isHoriz) {
      const py = vp.offsetY + faceCoord * vp.zoom;
      const hx = hingeAtStart ? sx : sx + sw;
      const closedDx = hingeAtStart ? 1 : -1;
      drawDoorLeafAndArc(ctx, hx, py, closedDx, 0, 0, perpDir, spanPx, leafColor, arcColor, op.isAluminumDoor);
    } else {
      const px = vp.offsetX + faceCoord * vp.zoom;
      const hy = hingeAtStart ? sy : sy + sh;
      const closedDy = hingeAtStart ? 1 : -1;
      drawDoorLeafAndArc(ctx, px, hy, 0, closedDy, perpDir, 0, spanPx, leafColor, arcColor, op.isAluminumDoor);
    }
  }

  // 4. Selection or amber warning highlight box
  if (isSelected || isDragging || op.hasWarning) {
    ctx.strokeStyle = isSelected || isDragging ? '#10b981' : '#fbbf24';
    ctx.lineWidth = isSelected || isDragging ? 2 : 1.5;
    ctx.setLineDash(isSelected || isDragging ? [] : [4, 3]);
    ctx.strokeRect(sx - 3, sy - 3, sw + 6, sh + 6);
    ctx.setLineDash([]);
  }

  if (op.hasWarning && vp.zoom >= 24) {
    const bx = sx + sw / 2;
    const by = sy + sh / 2;
    ctx.beginPath();
    ctx.arc(bx, by, 7, 0, Math.PI * 2);
    ctx.fillStyle = '#f59e0b';
    ctx.fill();
    ctx.fillStyle = '#0b0f19';
    ctx.font = '800 10px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('!', bx, by + 0.5);
  }

  // 5. Live corner offset dimensions (uses dimSpanStart/dimSpanEnd so stall doors measure against their own dividers!)
  if (isDragging || isSelected) {
    const insetPx = op.isStallDoor ? 16 : 18;
    const inwardSign = -op.outwardSign;
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    if (isHoriz) {
      const dy = vp.offsetY + op.interiorFace * vp.zoom + inwardSign * insetPx;
      const x0 = vp.offsetX + op.dimSpanStart * vp.zoom;
      const x1 = vp.offsetX + op.worldStart * vp.zoom;
      const x2 = vp.offsetX + op.worldEnd * vp.zoom;
      const x3 = vp.offsetX + op.dimSpanEnd * vp.zoom;

      if (op.distanceFromStartCorner > 0.01) {
        ctx.beginPath();
        ctx.moveTo(x0, dy);
        ctx.lineTo(x1, dy);
        ctx.stroke();
        ctx.setLineDash([]);
        if (Math.abs(x1 - x0) >= 18) {
          drawDimTag(ctx, (x0 + x1) / 2, dy, formatOffsetLabel(op.distanceFromStartCorner), '#7dd3fc', 'rgba(11, 15, 25, 0.92)', 9.5);
        }
        ctx.setLineDash([3, 3]);
      }
      if (op.distanceFromEndCorner > 0.01) {
        ctx.beginPath();
        ctx.moveTo(x2, dy);
        ctx.lineTo(x3, dy);
        ctx.stroke();
        ctx.setLineDash([]);
        if (Math.abs(x3 - x2) >= 18) {
          drawDimTag(ctx, (x2 + x3) / 2, dy, formatOffsetLabel(op.distanceFromEndCorner), '#7dd3fc', 'rgba(11, 15, 25, 0.92)', 9.5);
        }
      }
    } else {
      const dx = vp.offsetX + op.interiorFace * vp.zoom + inwardSign * insetPx;
      const y0 = vp.offsetY + op.dimSpanStart * vp.zoom;
      const y1 = vp.offsetY + op.worldStart * vp.zoom;
      const y2 = vp.offsetY + op.worldEnd * vp.zoom;
      const y3 = vp.offsetY + op.dimSpanEnd * vp.zoom;

      if (op.distanceFromStartCorner > 0.01) {
        ctx.beginPath();
        ctx.moveTo(dx, y0);
        ctx.lineTo(dx, y1);
        ctx.stroke();
        ctx.setLineDash([]);
        if (Math.abs(y1 - y0) >= 18) {
          drawDimTag(ctx, dx, (y0 + y1) / 2, formatOffsetLabel(op.distanceFromStartCorner), '#7dd3fc', 'rgba(11, 15, 25, 0.92)', 9.5);
        }
        ctx.setLineDash([3, 3]);
      }
      if (op.distanceFromEndCorner > 0.01) {
        ctx.beginPath();
        ctx.moveTo(dx, y2);
        ctx.lineTo(dx, y3);
        ctx.stroke();
        ctx.setLineDash([]);
        if (Math.abs(y3 - y2) >= 18) {
          drawDimTag(ctx, dx, (y2 + y3) / 2, formatOffsetLabel(op.distanceFromEndCorner), '#7dd3fc', 'rgba(11, 15, 25, 0.92)', 9.5);
        }
      }
    }
    ctx.setLineDash([]);
  }

  ctx.restore();
}

function drawSubSpaceDropletIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number) {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx, cy - size);
  ctx.quadraticCurveTo(cx + size * 0.9, cy + size * 0.1, cx, cy + size * 0.85);
  ctx.quadraticCurveTo(cx - size * 0.9, cy + size * 0.1, cx, cy - size);
  ctx.closePath();
  ctx.fillStyle = 'rgba(56, 189, 248, 0.72)';
  ctx.fill();
  ctx.restore();
}

function drawLockBadge(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
  ctx.save();
  const s = 17;
  ctx.fillStyle = 'rgba(11, 15, 25, 0.88)';
  drawRoundedRectPath(ctx, cx - s / 2, cy - s / 2, s, s, 4);
  ctx.fill();
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.75)';
  ctx.lineWidth = 1.1;
  ctx.stroke();

  // Padlock shackle
  ctx.beginPath();
  ctx.arc(cx, cy - 1.4, 2.5, Math.PI, 0, false);
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 1.3;
  ctx.stroke();

  // Padlock body
  ctx.fillStyle = '#fbbf24';
  drawRoundedRectPath(ctx, cx - 3.6, cy - 1.2, 7.2, 5.2, 1.2);
  ctx.fill();
  ctx.restore();
}

function drawOsnapGlyph(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  kind: MeasureSnapPoint['kind']
) {
  const r = 6;
  ctx.save();
  if (kind === 'corner') {
    // Endpoint / Corner: crisp green/amber square (classic AutoCAD OSNAP)
    ctx.strokeStyle = '#34d399';
    ctx.fillStyle = 'rgba(52, 211, 153, 0.22)';
    ctx.lineWidth = 1.9;
    ctx.fillRect(sx - r, sy - r, r * 2, r * 2);
    ctx.strokeRect(sx - r, sy - r, r * 2, r * 2);
  } else if (kind === 'midpoint') {
    // Midpoint: crisp triangle
    ctx.strokeStyle = '#fbbf24';
    ctx.fillStyle = 'rgba(251, 191, 36, 0.22)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(sx, sy - r - 1.5);
    ctx.lineTo(sx + r + 1, sy + r);
    ctx.lineTo(sx - r - 1, sy + r);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (kind === 'centerline') {
    // Centerline: circle with vertical/horizontal cross
    ctx.strokeStyle = '#a78bfa';
    ctx.fillStyle = 'rgba(167, 139, 250, 0.2)';
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.arc(sx, sy, r - 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(sx - r - 3, sy);
    ctx.lineTo(sx + r + 3, sy);
    ctx.moveTo(sx, sy - r - 3);
    ctx.lineTo(sx, sy + r + 3);
    ctx.stroke();
  } else if (kind === 'opening') {
    // Opening jamb/center: bright cyan diamond + center dot
    ctx.strokeStyle = '#38bdf8';
    ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(sx, sy - r - 1);
    ctx.lineTo(sx + r + 1, sy);
    ctx.lineTo(sx, sy + r + 1);
    ctx.lineTo(sx - r - 1, sy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (kind === 'partition') {
    // Partition corner/edge: rotated small square (teal)
    ctx.strokeStyle = '#2dd4bf';
    ctx.fillStyle = 'rgba(45, 212, 191, 0.22)';
    ctx.lineWidth = 1.7;
    ctx.fillRect(sx - r + 0.5, sy - r + 0.5, (r - 0.5) * 2, (r - 0.5) * 2);
    ctx.strokeRect(sx - r + 0.5, sy - r + 0.5, (r - 0.5) * 2, (r - 0.5) * 2);
  } else {
    // Nearest wall face / edge: hourglass X-bar symbol
    ctx.strokeStyle = '#22d3ee';
    ctx.fillStyle = 'rgba(34, 211, 238, 0.2)';
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.moveTo(sx - r, sy - r);
    ctx.lineTo(sx + r, sy - r);
    ctx.lineTo(sx - r, sy + r);
    ctx.lineTo(sx + r, sy + r);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

function drawSnapReticle(
  ctx: CanvasRenderingContext2D,
  pt: MeasureSnapPoint,
  vp: AutoLayoutViewport,
  showLabel = true
) {
  if (!pt.snapped) return;
  const sx = vp.offsetX + pt.x * vp.zoom;
  const sy = vp.offsetY + pt.y * vp.zoom;
  ctx.save();
  drawOsnapGlyph(ctx, sx, sy, pt.kind);

  // Subtle outer crosshair ticks
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.65)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(sx - 12, sy);
  ctx.lineTo(sx - 8, sy);
  ctx.moveTo(sx + 8, sy);
  ctx.lineTo(sx + 12, sy);
  ctx.moveTo(sx, sy - 12);
  ctx.lineTo(sx, sy - 8);
  ctx.moveTo(sx, sy + 8);
  ctx.lineTo(sx, sy + 12);
  ctx.stroke();

  if (showLabel && pt.label) {
    drawDimTag(ctx, sx, sy - 20, pt.label, '#f8fafc', 'rgba(11, 15, 25, 0.94)', 10);
  }
  ctx.restore();
}

function drawGripHandle(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  variant: 'endpoint' | 'offset',
  accent: string
) {
  ctx.save();
  if (variant === 'endpoint') {
    const r = 6;
    ctx.fillStyle = '#0b0f19';
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(sx, sy, 2.3, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Diamond drag grip for perpendicular offset adjustment
    const r = 6.5;
    ctx.fillStyle = accent;
    ctx.strokeStyle = '#0b0f19';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(sx, sy - r);
    ctx.lineTo(sx + r, sy);
    ctx.lineTo(sx, sy + r);
    ctx.lineTo(sx - r, sy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

function drawSavedMeasurement(
  ctx: CanvasRenderingContext2D,
  pm: PinnedMeasurement,
  vp: AutoLayoutViewport,
  isSelected: boolean
) {
  const geom = buildManualMeasurementGeometry(pm);
  if (!geom) return;

  const isPinned = geom.pinned;
  const color = isSelected
    ? '#38bdf8'
    : isPinned
      ? '#fbbf24'
      : '#22d3ee';
  const extColor = isSelected
    ? 'rgba(56, 189, 248, 0.8)'
    : isPinned
      ? 'rgba(251, 191, 36, 0.65)'
      : 'rgba(34, 211, 238, 0.62)';

  const d1 = worldToScreen(geom.d1x, geom.d1y, vp);
  const d2 = worldToScreen(geom.d2x, geom.d2y, vp);
  const e1s = worldToScreen(geom.ext1Start.x, geom.ext1Start.y, vp);
  const e1e = worldToScreen(geom.ext1End.x, geom.ext1End.y, vp);
  const e2s = worldToScreen(geom.ext2Start.x, geom.ext2Start.y, vp);
  const e2e = worldToScreen(geom.ext2End.x, geom.ext2End.y, vp);
  const p1 = worldToScreen(geom.x1, geom.y1, vp);
  const p2 = worldToScreen(geom.x2, geom.y2, vp);
  const screenDist = Math.hypot(d2.x - d1.x, d2.y - d1.y);

  ctx.save();

  // Extension lines (with origin gap & overshoot)
  ctx.strokeStyle = extColor;
  ctx.lineWidth = isSelected ? 1.25 : 1;
  ctx.setLineDash(isPinned ? [] : [3, 3]);
  ctx.beginPath();
  ctx.moveTo(e1s.x, e1s.y);
  ctx.lineTo(e1e.x, e1e.y);
  ctx.moveTo(e2s.x, e2s.y);
  ctx.lineTo(e2e.x, e2e.y);
  ctx.stroke();

  // Main dimension line
  if (screenDist > 0.5) {
    ctx.strokeStyle = color;
    ctx.lineWidth = isSelected ? 2.1 : 1.5;
    ctx.setLineDash(isPinned ? [] : [6, 4]);
    ctx.beginPath();
    ctx.moveTo(d1.x, d1.y);
    ctx.lineTo(d2.x, d2.y);
    ctx.stroke();
    ctx.setLineDash([]);

    // 45° architectural ticks
    const tickHalf = isSelected ? 6.5 : 5;
    const angle = Math.atan2(d2.y - d1.y, d2.x - d1.x) + Math.PI / 4;
    const tx = Math.cos(angle) * tickHalf;
    const ty = Math.sin(angle) * tickHalf;
    ctx.lineWidth = isSelected ? 2 : 1.6;
    ctx.beginPath();
    ctx.moveTo(d1.x - tx, d1.y - ty);
    ctx.lineTo(d1.x + tx, d1.y + ty);
    ctx.moveTo(d2.x - tx, d2.y - ty);
    ctx.lineTo(d2.x + tx, d2.y + ty);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Small origin dots at A and B
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(p1.x, p1.y, isSelected ? 2.8 : 2.3, 0, Math.PI * 2);
  ctx.arc(p2.x, p2.y, isSelected ? 2.8 : 2.3, 0, Math.PI * 2);
  ctx.fill();

  // Readout tag positioned neatly offset from dimension line midpoint
  const mx = (d1.x + d2.x) / 2;
  const my = (d1.y + d2.y) / 2;
  let tagNx = 0;
  let tagNy = -14;
  if (screenDist > 2) {
    tagNx = (-(d2.y - d1.y) / screenDist) * 15;
    tagNy = ((d2.x - d1.x) / screenDist) * 15;
    if (tagNy > 0) {
      tagNx = -tagNx;
      tagNy = -tagNy;
    }
  }
  const modePrefix = geom.mode === 'horizontal' ? 'ΔX ' : geom.mode === 'vertical' ? 'ΔY ' : '';
  const suffix = isPinned ? '' : ' (مؤقت)';
  const label = isSelected
    ? `${modePrefix}\u2066${geom.valueM.toFixed(2)}\u2069 م · \u2066${Math.round(geom.valueM * 100)}\u2069 سم${suffix}`
    : `${modePrefix}\u2066${geom.valueM.toFixed(2)}\u2069 م`;

  drawDimTag(
    ctx,
    mx + tagNx,
    my + tagNy,
    label,
    color,
    isSelected ? 'rgba(11, 15, 25, 0.96)' : 'rgba(11, 15, 25, 0.9)',
    isSelected ? 10.5 : 9.8
  );

  // Interactive grips when selected (Offset diamond at midpoint + Endpoint circles at A and B)
  if (isSelected) {
    drawGripHandle(ctx, p1.x, p1.y, 'endpoint', '#38bdf8');
    drawGripHandle(ctx, p2.x, p2.y, 'endpoint', '#38bdf8');
    if (screenDist >= 10) {
      drawGripHandle(ctx, mx, my, 'offset', '#fbbf24');
    }
  }

  ctx.restore();
}

function drawArchitecturalDimensionLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  vp: AutoLayoutViewport,
  options: {
    color: string;
    bg: string;
    lineWidth: number;
    tickHalf: number;
    showCm: boolean;
    showDeltas: boolean;
    snapA?: MeasureSnapPoint;
    snapB?: MeasureSnapPoint;
  }
) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  const p1 = worldToScreen(x1, y1, vp);
  const p2 = worldToScreen(x2, y2, vp);
  const screenDist = Math.hypot(p2.x - p1.x, p2.y - p1.y);

  ctx.save();

  // Faint dashed right-triangle projection lines when diagonal
  if (options.showDeltas && Math.abs(dx) > 0.03 && Math.abs(dy) > 0.03) {
    const corner = worldToScreen(x2, y1, vp);
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.5)';
    ctx.lineWidth = 1.05;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(corner.x, corner.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
    ctx.setLineDash([]);

    const legXPx = Math.abs(corner.x - p1.x);
    const legYPx = Math.abs(p2.y - corner.y);
    if (legXPx >= 44) {
      const offY = p2.y >= p1.y ? -12 : 12;
      drawDimTag(
        ctx,
        (p1.x + corner.x) / 2,
        corner.y + offY,
        `ΔX \u2066${Math.abs(dx).toFixed(2)}\u2069 م`,
        '#bae6fd',
        'rgba(11, 15, 25, 0.85)',
        9.5
      );
    }
    if (legYPx >= 40) {
      const offX = p2.x >= p1.x ? 28 : -28;
      drawDimTag(
        ctx,
        corner.x + offX,
        (corner.y + p2.y) / 2,
        `ΔY \u2066${Math.abs(dy).toFixed(2)}\u2069 م`,
        '#bae6fd',
        'rgba(11, 15, 25, 0.85)',
        9.5
      );
    }
  }

  // Main live dimension line
  if (screenDist > 0.5) {
    ctx.strokeStyle = options.color;
    ctx.lineWidth = options.lineWidth;
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();

    // 45° architectural end ticks
    const angle = Math.atan2(p2.y - p1.y, p2.x - p1.x) + Math.PI / 4;
    const tx = Math.cos(angle) * options.tickHalf;
    const ty = Math.sin(angle) * options.tickHalf;
    ctx.lineWidth = Math.max(1.4, options.lineWidth);
    ctx.beginPath();
    ctx.moveTo(p1.x - tx, p1.y - ty);
    ctx.lineTo(p1.x + tx, p1.y + ty);
    ctx.moveTo(p2.x - tx, p2.y - ty);
    ctx.lineTo(p2.x + tx, p2.y + ty);
    ctx.stroke();
  }

  // Endpoint dots
  ctx.fillStyle = options.color;
  ctx.beginPath();
  ctx.arc(p1.x, p1.y, 3.2, 0, Math.PI * 2);
  ctx.arc(p2.x, p2.y, 3.2, 0, Math.PI * 2);
  ctx.fill();

  // Center readout tag
  if (dist >= 0.005) {
    const mx = (p1.x + p2.x) / 2;
    const my = (p1.y + p2.y) / 2;
    let nx = 0;
    let ny = -14;
    if (screenDist > 2) {
      nx = (-(p2.y - p1.y) / screenDist) * 14;
      ny = ((p2.x - p1.x) / screenDist) * 14;
      if (ny > 0) {
        nx = -nx;
        ny = -ny;
      }
    }
    const text = options.showCm
      ? `\u2066${dist.toFixed(2)}\u2069 م · \u2066${Math.round(dist * 100)}\u2069 سم`
      : `\u2066${dist.toFixed(2)}\u2069 م`;
    drawDimTag(ctx, mx + nx, my + ny, text, options.color, options.bg, options.showCm ? 11 : 10);
  }

  if (options.snapA) drawSnapReticle(ctx, options.snapA, vp, false);
  if (options.snapB) drawSnapReticle(ctx, options.snapB, vp, true);

  ctx.restore();
}

function drawMeasureMagnifierLoupe(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  mag: MeasureMagnifierState
) {
  const canvas = ctx.canvas;
  if (!canvas || canvas.width <= 0 || canvas.height <= 0 || width <= 0 || height <= 0) return;
  const dprX = canvas.width / width;
  const dprY = canvas.height / height;

  const radius = 54;
  const zoomFactor = 2.25;
  const srcR = radius / zoomFactor;

  // Position loupe comfortably clear of the user's finger (default above, flip below near top edge)
  let cx = mag.fingerScreenX;
  let cy = mag.fingerScreenY - 122;
  if (cy - radius < 68) {
    cy = mag.fingerScreenY + 116;
  }
  if (cy + radius > height - 16) {
    cy = Math.max(radius + 16, height - radius - 16);
  }
  cx = Math.max(radius + 14, Math.min(width - radius - 14, cx));

  // Avoid drawing if target is completely outside canvas
  if (
    mag.targetScreenX < -srcR ||
    mag.targetScreenX > width + srcR ||
    mag.targetScreenY < -srcR ||
    mag.targetScreenY > height + srcR
  ) {
    return;
  }

  const sx = Math.max(0, Math.min(canvas.width - 2 * srcR * dprX, (mag.targetScreenX - srcR) * dprX));
  const sy = Math.max(0, Math.min(canvas.height - 2 * srcR * dprY, (mag.targetScreenY - srcR) * dprY));
  const sw = Math.max(1, 2 * srcR * dprX);
  const sh = Math.max(1, 2 * srcR * dprY);

  ctx.save();
  // Subtle drop shadow ring
  ctx.beginPath();
  ctx.arc(cx, cy, radius + 2, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(2, 6, 23, 0.72)';
  ctx.fill();

  // Clip circle & blit magnified bitmap
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = '#0b0f19';
  ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
  try {
    ctx.drawImage(canvas, sx, sy, sw, sh, cx - radius, cy - radius, radius * 2, radius * 2);
  } catch {
    // ignore WebView self-blit errors
  }

  // Fine center crosshair
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.55)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx - radius, cy);
  ctx.lineTo(cx - 8, cy);
  ctx.moveTo(cx + 8, cy);
  ctx.lineTo(cx + radius, cy);
  ctx.moveTo(cx, cy - radius);
  ctx.lineTo(cx, cy - 8);
  ctx.moveTo(cx, cy + 8);
  ctx.lineTo(cx, cy + radius);
  ctx.stroke();

  if (mag.snap?.snapped) {
    drawOsnapGlyph(ctx, cx, cy, mag.snap.kind);
  } else {
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(cx, cy, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Outer bezel
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = mag.snap?.snapped ? '#34d399' : '#38bdf8';
  ctx.lineWidth = 2.4;
  ctx.stroke();

  // Short OSNAP tag anchored at bottom of loupe
  if (mag.snap?.snapped && mag.snap.label) {
    drawDimTag(ctx, cx, cy + radius - 10, mag.snap.label, '#f8fafc', 'rgba(11, 15, 25, 0.94)', 9.5);
  }
  ctx.restore();
}

function truncateToWidth(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (maxW <= 12) return '';
  if (ctx.measureText(text).width <= maxW) return text;
  let s = text;
  while (s.length > 1 && ctx.measureText(`${s}…`).width > maxW) {
    s = s.slice(0, -1);
  }
  return `${s}…`;
}

export function renderAutoLayout(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  solved: SolvedAutoLayout,
  vp: AutoLayoutViewport,
  options: AutoLayoutRenderOptions
) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;

  const activeTool = options.activeTool ?? 'select';

  // 1. Background
  ctx.fillStyle = '#0b0f19';
  ctx.fillRect(0, 0, width, height);

  // 1b. Optional in-memory transparent sketch underlay
  const underlay = options.sketchUnderlay;
  if (underlay && underlay.opacity > 0 && underlay.image.complete && underlay.image.naturalWidth > 0) {
    const ux = vp.offsetX + underlay.x * vp.zoom;
    const uy = vp.offsetY + underlay.y * vp.zoom;
    const uw = underlay.w * vp.zoom;
    const uh = underlay.h * vp.zoom;
    if (uw > 4 && uh > 4) {
      const cx = ux + uw / 2;
      const cy = uy + uh / 2;
      const deg = underlay.rotationDeg ?? 0;
      const rad = (deg * Math.PI) / 180;
      const fx = underlay.flipX ? -1 : 1;
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, underlay.opacity));
      ctx.translate(cx, cy);
      if (rad !== 0) ctx.rotate(rad);
      if (fx !== 1) ctx.scale(fx, 1);
      ctx.drawImage(underlay.image, -uw / 2, -uh / 2, uw, uh);
      ctx.restore();

      // Interactive direct-manipulation frame + 4 corner scale handles + top rotation knob
      if (underlay.editHandles) {
        const hw = uw / 2;
        const hh = uh / 2;
        ctx.save();
        ctx.translate(cx, cy);
        if (rad !== 0) ctx.rotate(rad);

        // Dashed amber outline around the image
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 2;
        ctx.setLineDash([7, 5]);
        ctx.strokeRect(-hw, -hh, uw, uh);
        ctx.setLineDash([]);

        // Stem + top rotation handle
        ctx.beginPath();
        ctx.moveTo(0, -hh);
        ctx.lineTo(0, -hh - SKETCH_ROTATE_STEM_PX);
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(0, -hh - SKETCH_ROTATE_STEM_PX, 13, 0, Math.PI * 2);
        ctx.fillStyle = '#0f172a';
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = '#fbbf24';
        ctx.stroke();

        // Crisp circular arrow glyph inside knob
        ctx.beginPath();
        ctx.arc(0, -hh - SKETCH_ROTATE_STEM_PX, 5.5, -Math.PI * 0.75, Math.PI * 0.85);
        ctx.strokeStyle = '#fde68a';
        ctx.lineWidth = 1.8;
        ctx.stroke();

        // Live angle readout badge right next to rotation knob when rotated
        if (Math.abs(Math.round(deg)) > 0) {
          const angleLabel = `${Math.round(deg)}°`;
          ctx.font = 'bold 11px monospace';
          const tw = ctx.measureText(angleLabel).width;
          ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
          ctx.fillRect(18, -hh - SKETCH_ROTATE_STEM_PX - 10, tw + 10, 20);
          ctx.strokeStyle = '#fbbf24';
          ctx.lineWidth = 1;
          ctx.strokeRect(18, -hh - SKETCH_ROTATE_STEM_PX - 10, tw + 10, 20);
          ctx.fillStyle = '#fde68a';
          ctx.textBaseline = 'middle';
          ctx.textAlign = 'left';
          ctx.fillText(angleLabel, 23, -hh - SKETCH_ROTATE_STEM_PX);
        }

        // 4 corner resize handles
        const corners: Array<[number, number]> = [
          [-hw, -hh],
          [hw, -hh],
          [hw, hh],
          [-hw, hh],
        ];
        for (const [kx, ky] of corners) {
          ctx.beginPath();
          ctx.arc(kx, ky, 9, 0, Math.PI * 2);
          ctx.fillStyle = '#fbbf24';
          ctx.fill();
          ctx.lineWidth = 2.5;
          ctx.strokeStyle = '#0f172a';
          ctx.stroke();
        }

        ctx.restore();
      }
    }
  }

  // 2. Grid
  if (options.showGrid) {
    drawGrid(ctx, width, height, vp);
  }

  // 3. Room clear net interior fills (drawn beneath wall fills, with crisp borders)
  const selectedRoomSet = new Set<string>(options.selectedRoomIds ?? []);
  if (options.selection?.kind === 'room') selectedRoomSet.add(options.selection.roomId);

  for (const r of solved.rooms) {
    const sx = vp.offsetX + r.x * vp.zoom;
    const sy = vp.offsetY + r.y * vp.zoom;
    const sw = r.w * vp.zoom;
    const sh = r.h * vp.zoom;
    if (sx + sw < -80 || sy + sh < -80 || sx > width + 80 || sy > height + 80) continue;

    const isSelected = selectedRoomSet.has(r.catalog.roomId);
    const isDragging = options.draggingRoomId === r.catalog.roomId;

    if (isDragging) {
      ctx.fillStyle = 'rgba(16, 185, 129, 0.24)';
    } else if (isSelected) {
      ctx.fillStyle = r.isSubSpace ? 'rgba(34, 211, 238, 0.24)' : 'rgba(16, 185, 129, 0.16)';
    } else if (r.isSubSpace) {
      ctx.fillStyle = 'rgba(8, 145, 178, 0.14)';
    } else {
      ctx.fillStyle = 'rgba(30, 41, 59, 0.44)';
    }
    ctx.fillRect(sx, sy, sw, sh);

    // Subtle tile cross-hatch inside bathrooms/sub-spaces when zoomed in
    if (r.isSubSpace && vp.zoom >= 38 && sw > 36 && sh > 36) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(sx, sy, sw, sh);
      ctx.clip();
      const tilePx = Math.max(12, 0.4 * vp.zoom);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let tx = sx + tilePx; tx < sx + sw; tx += tilePx) {
        ctx.moveTo(tx, sy);
        ctx.lineTo(tx, sy + sh);
      }
      for (let ty = sy + tilePx; ty < sy + sh; ty += tilePx) {
        ctx.moveTo(sx, ty);
        ctx.lineTo(sx + sw, ty);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Bathroom corridor & individual stall floor tints
    if (r.corridorRect) {
      const cx = vp.offsetX + r.corridorRect.x * vp.zoom;
      const cy = vp.offsetY + r.corridorRect.y * vp.zoom;
      const cw = r.corridorRect.w * vp.zoom;
      const ch = r.corridorRect.h * vp.zoom;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.4)';
      ctx.fillRect(cx, cy, cw, ch);
    }

    if (r.subRooms.length > 0) {
      for (const stall of r.subRooms) {
        const stX = vp.offsetX + stall.x * vp.zoom;
        const stY = vp.offsetY + stall.y * vp.zoom;
        const stW = stall.w * vp.zoom;
        const stH = stall.h * vp.zoom;
        if (stall.hasWarning) {
          ctx.fillStyle = 'rgba(245, 158, 11, 0.22)';
          ctx.fillRect(stX, stY, stW, stH);
          ctx.save();
          ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
          ctx.lineWidth = 1.25;
          ctx.setLineDash([4, 3]);
          ctx.strokeRect(stX + 1, stY + 1, Math.max(0, stW - 2), Math.max(0, stH - 2));
          ctx.setLineDash([]);
          ctx.restore();
        } else {
          ctx.fillStyle = 'rgba(6, 182, 212, 0.14)';
          ctx.fillRect(stX, stY, stW, stH);
        }
      }
    }
  }

  // 3b. Seamlessly bridge deleted shared/internal walls with continuous room floor fill (no empty dark gap/void)
  for (const w of solved.walls) {
    if (!w.isDeleted) continue;
    if (!w.isShared && !w.isInternalPartition) continue;
    const { sx, sy, sw, sh } = getWallScreenRect(w, vp);
    const roomA = solved.roomsById.get(w.roomAId);
    const roomB = w.roomBId ? solved.roomsById.get(w.roomBId) : undefined;
    const bothSubSpace = Boolean(roomA?.isSubSpace && (!roomB || roomB.isSubSpace));
    ctx.fillStyle = bothSubSpace ? 'rgba(8, 145, 178, 0.14)' : 'rgba(30, 41, 59, 0.44)';
    // Expand by 1px along the band thickness to avoid sub-pixel hairline seams
    ctx.fillRect(sx - 0.5, sy - 0.5, sw + 1, sh + 1);
  }

  // 4. Merged Walls & Corner Caps — 2-pass silhouette-then-fill for seamless L/T/X joints
  const wallStyle = options.wallColorStyle ?? 'by_thickness';
  const customColor = options.customWallColor;
  const strokeExpand = Math.max(1.1, Math.min(1.8, vp.zoom * 0.025));

  // Pass 4a: Outer outline silhouette
  const selectedWallSet = new Set<string>(options.selectedWallKeys ?? []);
  if (options.selection?.kind === 'wall') selectedWallSet.add(options.selection.segmentKey);

  for (const cap of solved.cornerCaps) {
    const pal = getWallPalette(cap.thicknessCm, false, wallStyle, customColor);
    const sx = vp.offsetX + cap.rx * vp.zoom;
    const sy = vp.offsetY + cap.ry * vp.zoom;
    const sw = cap.rw * vp.zoom;
    const sh = cap.rh * vp.zoom;
    ctx.fillStyle = pal.outline;
    ctx.fillRect(sx - strokeExpand, sy - strokeExpand, sw + strokeExpand * 2, sh + strokeExpand * 2);
  }
  for (const w of solved.walls) {
    if (w.isDeleted) continue;
    const pal = getWallPalette(w.thicknessCm, w.isManualOverride, wallStyle, customColor, w.color, w.isNewConstruction);
    const { sx, sy, sw, sh } = getWallScreenRect(w, vp);
    const exp = w.isInternalPartition ? Math.max(1.25, strokeExpand) : strokeExpand;
    ctx.fillStyle = pal.outline;
    ctx.fillRect(sx - exp, sy - exp, sw + exp * 2, sh + exp * 2);
  }

  // Pass 4b: Solid interior fill (erases internal seam lines between adjacent segments & caps)
  for (const cap of solved.cornerCaps) {
    const pal = getWallPalette(cap.thicknessCm, false, wallStyle, customColor);
    const sx = vp.offsetX + cap.rx * vp.zoom;
    const sy = vp.offsetY + cap.ry * vp.zoom;
    const sw = cap.rw * vp.zoom;
    const sh = cap.rh * vp.zoom;
    ctx.fillStyle = pal.fill;
    ctx.fillRect(sx, sy, sw, sh);
  }
  for (const w of solved.walls) {
    if (w.isDeleted) continue;
    const pal = getWallPalette(w.thicknessCm, w.isManualOverride, wallStyle, customColor, w.color, w.isNewConstruction);
    const { sx, sy, sw, sh } = getWallScreenRect(w, vp);
    ctx.fillStyle =
      !w.color &&
      !w.isNewConstruction &&
      wallStyle === 'by_thickness' &&
      w.isInternalPartition &&
      Math.abs(w.thicknessCm - 10) < 0.15
        ? '#0e7490'
        : pal.fill;
    ctx.fillRect(sx, sy, sw, sh);
  }

  // Pass 4c: Selected/dragging wall highlight, draggable partition affordance, manual override dash & labels
  for (const w of solved.walls) {
    const isSel = selectedWallSet.has(w.segmentKey);
    const isDragPart = options.draggingPartitionKey === w.segmentKey;
    const { sx, sy, sw, sh } = getWallScreenRect(w, vp);
    const segPx = w.orientation === 'h' ? sw : sh;
    const cx = sx + sw / 2;
    const cy = sy + sh / 2;

    if (w.isDeleted) {
      // Only show dashed restore indicator when user explicitly selects the deleted wall;
      // otherwise keep the opened passage completely clean with zero empty gap or dashed clutter.
      if (isSel) {
        ctx.save();
        ctx.fillStyle = 'rgba(16, 185, 129, 0.18)';
        ctx.fillRect(sx, sy, sw, sh);
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(sx + 0.5, sy + 0.5, Math.max(1, sw - 1), Math.max(1, sh - 1));
        ctx.setLineDash([]);
        drawDimTag(ctx, cx, cy, 'جدار محذوف · استعادة', '#6ee7b7');
        ctx.restore();
      }
      continue;
    }

    if (isSel || isDragPart) {
      ctx.save();
      // Cyan selection ring clearly stands out even on green new-construction walls!
      ctx.strokeStyle = isDragPart ? '#34d399' : '#38bdf8';
      ctx.lineWidth = isDragPart ? 3 : 2.6;
      ctx.strokeRect(sx - 2, sy - 2, sw + 4, sh + 4);
      ctx.fillStyle = isDragPart ? 'rgba(16, 185, 129, 0.36)' : 'rgba(56, 189, 248, 0.2)';
      ctx.fillRect(sx, sy, sw, sh);
      ctx.restore();
    } else if (w.isNewConstruction && !w.color && segPx >= 18) {
      // Subtle diagonal architectural hatch indicator so green masonry walls are unmistakable on screen
      ctx.save();
      ctx.beginPath();
      ctx.rect(sx, sy, sw, sh);
      ctx.clip();
      ctx.strokeStyle = 'rgba(187, 247, 208, 0.38)';
      ctx.lineWidth = 1;
      const step = 8;
      const maxDim = sw + sh;
      ctx.beginPath();
      for (let d = -sh; d < maxDim; d += step) {
        ctx.moveTo(sx + d, sy + sh);
        ctx.lineTo(sx + d + sh, sy);
      }
      ctx.stroke();
      ctx.restore();
    } else if (w.isManualOverride && segPx >= 18) {
      ctx.save();
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.72)';
      ctx.lineWidth = 1.1;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(sx + 0.5, sy + 0.5, Math.max(0, sw - 1), Math.max(0, sh - 1));
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Subtle 3-dot drag affordance on unlocked draggable internal bathroom partitions
    if (w.isInternalPartition && w.isDraggablePartition && activeTool === 'select' && segPx >= 26) {
      const ownerRoom = solved.roomsById.get(w.roomAId);
      const ownerSelected =
        options.selection?.kind === 'room' && options.selection.roomId === w.roomAId;
      if (ownerRoom && !ownerRoom.locked && (ownerSelected || vp.zoom >= 40 || isSel || isDragPart)) {
        ctx.save();
        ctx.fillStyle = ownerSelected || isSel || isDragPart ? '#6ee7b7' : 'rgba(103, 232, 249, 0.65)';
        const spacing = 5;
        const dotR = ownerSelected || isSel || isDragPart ? 1.55 : 1.15;
        for (const step of [-1, 0, 1]) {
          const dx = w.orientation === 'h' ? step * spacing : 0;
          const dy = w.orientation === 'v' ? step * spacing : 0;
          ctx.beginPath();
          ctx.arc(cx + dx, cy + dy, dotR, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    // Compact thickness readout when zoomed in or selected
    if (isSel || isDragPart || (!w.isInternalPartition && vp.zoom >= 54 && segPx >= 56)) {
      const pal = getWallPalette(w.thicknessCm, w.isManualOverride);
      const label =
        isSel || isDragPart
          ? `${w.thicknessCm} سم · ${w.length.toFixed(2)} م`
          : `${w.thicknessCm}`;
      if (isSel || isDragPart) {
        drawDimTag(ctx, cx, cy, label, '#6ee7b7');
      } else {
        ctx.save();
        ctx.font = '700 9px ui-sans-serif, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = pal.badgeText;
        ctx.globalAlpha = 0.78;
        ctx.fillText(label, cx, cy + 0.5);
        ctx.restore();
      }
    }
  }

  // 5. Openings (cutouts piercing full wall band + CAD door/window symbols)
  // Order: doors & regular windows -> dashed high windows over doors -> selected/dragging opening
  const selectedOpeningSet = new Set<string>(options.selectedOpeningIds ?? []);
  if (options.selection?.kind === 'opening') selectedOpeningSet.add(options.selection.openingId);

  for (const op of solved.openings) {
    const isSel = selectedOpeningSet.has(op.catalog.openingId);
    const isDrag = options.draggingOpeningId === op.catalog.openingId;
    if (isSel || isDrag || op.isOverlappingDoor) continue;
    drawOpening(ctx, op, vp, false, false);
  }
  for (const op of solved.openings) {
    const isSel = selectedOpeningSet.has(op.catalog.openingId);
    const isDrag = options.draggingOpeningId === op.catalog.openingId;
    if (isSel || isDrag || !op.isOverlappingDoor) continue;
    drawOpening(ctx, op, vp, false, false);
  }
  for (const op of solved.openings) {
    const isSel = selectedOpeningSet.has(op.catalog.openingId);
    const isDrag = options.draggingOpeningId === op.catalog.openingId;
    if (!isSel && !isDrag) continue;
    drawOpening(ctx, op, vp, isSel, isDrag);
  }

  // 6. Selected room inner highlight, stall labels, room labels & lock badge
  for (const r of solved.rooms) {
    const sx = vp.offsetX + r.x * vp.zoom;
    const sy = vp.offsetY + r.y * vp.zoom;
    const sw = r.w * vp.zoom;
    const sh = r.h * vp.zoom;
    if (sx + sw < -80 || sy + sh < -80 || sx > width + 80 || sy > height + 80) continue;

    const isSelected = selectedRoomSet.has(r.catalog.roomId);
    if (isSelected) {
      ctx.save();
      ctx.strokeStyle = r.locked ? '#fbbf24' : '#10b981';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(sx + 1, sy + 1, Math.max(0, sw - 2), Math.max(0, sh - 2));
      ctx.setLineDash([]);
      ctx.restore();
    }

    if (r.subRooms.length > 0) {
      // Draw each stall's label & net dimensions centered inside the stall
      for (const stall of r.subRooms) {
        const stX = vp.offsetX + stall.x * vp.zoom;
        const stY = vp.offsetY + stall.y * vp.zoom;
        const stW = stall.w * vp.zoom;
        const stH = stall.h * vp.zoom;
        const stCx = stX + stW / 2;
        const stCy = stY + stH / 2;

        if (stW >= 24 && stH >= 16) {
          ctx.save();
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const showStallDims = stW >= 42 && stH >= 32;
          const labelSize = stW >= 72 ? 10.5 : 9;
          ctx.font = `700 ${labelSize}px ui-sans-serif, system-ui, -apple-system, sans-serif`;
          ctx.fillStyle = stall.hasWarning ? '#fde68a' : '#ecfeff';
          const clippedLabel = truncateToWidth(ctx, stall.label, stW - 6);
          if (clippedLabel) {
            ctx.fillText(clippedLabel, stCx, showStallDims ? stCy - 5.5 : stCy + 0.5);
          }
          if (showStallDims) {
            ctx.font = '600 8.5px ui-sans-serif, system-ui, -apple-system, sans-serif';
            ctx.fillStyle = stall.hasWarning ? '#fcd34d' : '#a5f3fc';
            const dimText = `\u2066${stall.w.toFixed(2)} × ${stall.h.toFixed(2)}\u2069`;
            const clippedDim = truncateToWidth(ctx, dimText, stW - 6);
            if (clippedDim) {
              ctx.fillText(clippedDim, stCx, stCy + 6.5);
            }
          }
          ctx.restore();
        } else if (stW >= 12 && stH >= 12) {
          ctx.save();
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.font = '700 8px ui-sans-serif, system-ui, sans-serif';
          ctx.fillStyle = stall.hasWarning ? '#fde68a' : '#a5f3fc';
          ctx.fillText(String(stall.index + 1), stCx, stCy + 0.5);
          ctx.restore();
        }

        if (stall.hasWarning && stW >= 18 && stH >= 18) {
          ctx.save();
          ctx.beginPath();
          ctx.arc(stX + 9, stY + 9, 5.5, 0, Math.PI * 2);
          ctx.fillStyle = '#f59e0b';
          ctx.fill();
          ctx.fillStyle = '#0b0f19';
          ctx.font = '800 8.5px ui-sans-serif, system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('!', stX + 9, stY + 9.5);
          ctx.restore();
        }
      }

      // Draw bathroom room header cleanly inside the corridor (never overlapping stalls) or above the outer top wall
      let drewHeaderInCorridor = false;
      if (r.corridorRect) {
        const cX = vp.offsetX + r.corridorRect.x * vp.zoom;
        const cY = vp.offsetY + r.corridorRect.y * vp.zoom;
        const cW = r.corridorRect.w * vp.zoom;
        const cH = r.corridorRect.h * vp.zoom;
        const cCx = cX + cW / 2;
        const cCy = cY + cH / 2;

        if (cW >= 68 && cH >= 24) {
          drewHeaderInCorridor = true;
          ctx.save();
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const showTwoLines = cH >= 38;
          ctx.font = '700 10.5px ui-sans-serif, system-ui, -apple-system, sans-serif';
          ctx.fillStyle = '#f8fafc';
          const headerText = showTwoLines
            ? r.catalog.displayName
            : `${r.catalog.displayName} · \u2066${r.w.toFixed(2)}×${r.h.toFixed(2)}\u2069`;
          const clipped = truncateToWidth(ctx, headerText, cW - 10);
          if (clipped) {
            ctx.fillText(clipped, cCx, showTwoLines ? cCy - 5.5 : cCy + 0.5);
          }
          if (showTwoLines) {
            ctx.font = '600 9.5px ui-sans-serif, system-ui, -apple-system, sans-serif';
            ctx.fillStyle = '#94a3b8';
            const sub = truncateToWidth(
              ctx,
              `${formatStallCountAr(r.subRooms.length)} · \u2066${r.w.toFixed(2)} × ${r.h.toFixed(2)}\u2069 م`,
              cW - 10
            );
            if (sub) ctx.fillText(sub, cCx, cCy + 7);
          }
          ctx.restore();
        } else if (cW >= 24 && cH >= 16) {
          ctx.save();
          ctx.font = '600 8.5px ui-sans-serif, system-ui, sans-serif';
          ctx.fillStyle = 'rgba(148, 163, 184, 0.72)';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('ممر', cCx, cCy + 0.5);
          ctx.restore();
        }
      }

      if (!drewHeaderInCorridor && sw >= 42 && !isSelected) {
        const tagText = `${r.catalog.displayName} (${r.subRooms.length}) · \u2066${r.w.toFixed(2)}×${r.h.toFixed(2)}\u2069 م`;
        const tagY = sy - 14 - Math.min(14, 0.15 * vp.zoom);
        drawDimTag(ctx, sx + sw / 2, tagY, tagText, '#e2e8f0', 'rgba(11, 15, 25, 0.88)', 9.5);
      }
    } else {
      // Standard centered label block for regular rooms
      const maxTextW = sw - 12;
      if (maxTextW >= 28 && sh >= 22) {
        const cx = sx + sw / 2;
        const cy = sy + sh / 2;
        const isAp = Boolean(r.catalog.isAreaPerimeter);
        const showBadge = isAp && Boolean(r.catalog.areaPerimeterBadge) && sh >= 62 && sw >= 64;
        const showArea = sh >= 40 && vp.zoom >= 20;
        const showDims = sh >= 36 && vp.zoom >= 20;
        const showHeight = !isAp && sh >= 78 && vp.zoom >= 40;
        const showIcon = r.isSubSpace && sh >= 68 && sw >= 56;

        const lines: Array<{ text: string; font: string; color: string; lh: number }> = [];
        const nameSize = sw >= 130 ? 13 : sw >= 84 ? 11.5 : 10;
        lines.push({
          text: r.catalog.displayName,
          font: `700 ${nameSize}px ui-sans-serif, system-ui, -apple-system, sans-serif`,
          color: '#f8fafc',
          lh: nameSize + 4,
        });
        if (isAp) {
          if (showArea) {
            lines.push({
              text: `\u2066${r.netArea.toFixed(2)}\u2069 م²`,
              font: '700 11.5px ui-sans-serif, system-ui, -apple-system, sans-serif',
              color: r.isSubSpace ? '#67e8f9' : '#34d399',
              lh: 14,
            });
          }
          if (showBadge) {
            lines.push({
              text: r.catalog.areaPerimeterBadge!,
              font: '600 9.5px ui-sans-serif, system-ui, -apple-system, sans-serif',
              color: '#a5f3fc',
              lh: 13,
            });
          } else if (showDims && (r.catalog.mainPerimeterM ?? 0) > 0) {
            lines.push({
              text: `محيط: \u2066${(r.catalog.mainPerimeterM ?? 0).toFixed(2)}\u2069 م.ط`,
              font: '600 9.5px ui-sans-serif, system-ui, -apple-system, sans-serif',
              color: '#cbd5e1',
              lh: 13,
            });
          }
          if (sh >= 84 && sw >= 74) {
            lines.push({
              text: 'تخطيطي · مقفل',
              font: '500 9px ui-sans-serif, system-ui, -apple-system, sans-serif',
              color: '#fbbf24',
              lh: 12,
            });
          }
        } else {
          if (showDims) {
            const dimSize = sw >= 110 ? 11 : 9.5;
            lines.push({
              text: `\u2066${r.w.toFixed(2)} × ${r.h.toFixed(2)}\u2069 م`,
              font: `600 ${dimSize}px ui-sans-serif, system-ui, -apple-system, sans-serif`,
              color: '#cbd5e1',
              lh: dimSize + 3,
            });
          }
          if (showArea && sh >= 48 && vp.zoom >= 24) {
            lines.push({
              text: `\u2066${r.netArea.toFixed(2)}\u2069 م²`,
              font: '700 11px ui-sans-serif, system-ui, -apple-system, sans-serif',
              color: r.isSubSpace ? '#67e8f9' : '#34d399',
              lh: 14,
            });
          }
          if (showHeight) {
            lines.push({
              text: `ع: \u2066${r.height.toFixed(2)}\u2069 م`,
              font: '500 10px ui-sans-serif, system-ui, -apple-system, sans-serif',
              color: '#94a3b8',
              lh: 13,
            });
          }
        }

        const iconH = showIcon ? 14 : 0;
        const totalH = iconH + lines.reduce((acc, l) => acc + l.lh, 0);
        let cursorY = cy - totalH / 2;

        if (showIcon) {
          drawSubSpaceDropletIcon(ctx, cx, cursorY + 5, 4.8);
          cursorY += iconH;
        }

        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const line of lines) {
          ctx.font = line.font;
          const clipped = truncateToWidth(ctx, line.text, maxTextW);
          if (clipped) {
            ctx.fillStyle = line.color;
            ctx.fillText(clipped, cx, cursorY + line.lh / 2);
          }
          cursorY += line.lh;
        }
        ctx.restore();
      }
    }

    // Subtle padlock badge on locked rooms
    if (r.locked && sw >= 34 && sh >= 26) {
      drawLockBadge(ctx, sx + sw - 13, sy + 13);
    }
  }

  // 6b. Edge & Corner Resize Handles (selected unlocked room in select mode)
  if (activeTool === 'select' && options.selection?.kind === 'room') {
    const r = solved.roomsById.get(options.selection.roomId);
    if (r && !r.locked && !r.catalog.isAreaPerimeter) {
      const sx = vp.offsetX + r.x * vp.zoom;
      const sy = vp.offsetY + r.y * vp.zoom;
      const sw = r.w * vp.zoom;
      const sh = r.h * vp.zoom;

      ctx.save();
      // 4 generous edge midpoint grab bars (with crisp inner grip lines)
      const capLH = Math.min(34, Math.max(14, sw * 0.42));
      const capLV = Math.min(34, Math.max(14, sh * 0.42));
      const capT = 10;

      const edges = [
        { x: sx + sw / 2 - capLH / 2, y: sy - capT / 2, w: capLH, h: capT, horiz: true }, // top
        { x: sx + sw / 2 - capLH / 2, y: sy + sh - capT / 2, w: capLH, h: capT, horiz: true }, // bottom
        { x: sx - capT / 2, y: sy + sh / 2 - capLV / 2, w: capT, h: capLV, horiz: false }, // left
        { x: sx + sw - capT / 2, y: sy + sh / 2 - capLV / 2, w: capT, h: capLV, horiz: false }, // right
      ];
      for (const e of edges) {
        ctx.fillStyle = '#10b981';
        ctx.strokeStyle = '#ecfdf5';
        ctx.lineWidth = 1.6;
        drawRoundedRectPath(ctx, e.x, e.y, e.w, e.h, 5);
        ctx.fill();
        ctx.stroke();

        // Double white grip ticks
        const ecx = e.x + e.w / 2;
        const ecy = e.y + e.h / 2;
        ctx.strokeStyle = 'rgba(11, 15, 25, 0.85)';
        ctx.lineWidth = 1.3;
        ctx.lineCap = 'round';
        ctx.beginPath();
        if (e.horiz) {
          ctx.moveTo(ecx - 3, ecy - 2.2);
          ctx.lineTo(ecx - 3, ecy + 2.2);
          ctx.moveTo(ecx + 3, ecy - 2.2);
          ctx.lineTo(ecx + 3, ecy + 2.2);
        } else {
          ctx.moveTo(ecx - 2.2, ecy - 3);
          ctx.lineTo(ecx + 2.2, ecy - 3);
          ctx.moveTo(ecx - 2.2, ecy + 3);
          ctx.lineTo(ecx + 2.2, ecy + 3);
        }
        ctx.stroke();
      }

      // 4 corner circular handles
      const corners = [
        { x: sx, y: sy },
        { x: sx + sw, y: sy },
        { x: sx, y: sy + sh },
        { x: sx + sw, y: sy + sh },
      ];
      ctx.fillStyle = '#0b0f19';
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 2.4;
      for (const c of corners) {
        ctx.beginPath();
        ctx.arc(c.x, c.y, 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Live resize readout badge OR clickable exact-edit dimension tags
      if (options.resizingRoom && options.resizingRoom.roomId === r.catalog.roomId) {
        const rr = options.resizingRoom;
        const tagY = sy - 26;
        drawDimTag(
          ctx,
          sx + sw / 2,
          tagY < 66 ? sy + sh + 26 : tagY,
          `\u2066${rr.w.toFixed(2)} × ${rr.h.toFixed(2)}\u2069 م`,
          '#6ee7b7',
          'rgba(11, 15, 25, 0.96)',
          12
        );
      } else {
        const badges = getRoomDimBadgeRects(r, vp, width);
        for (const b of badges) {
          ctx.fillStyle = 'rgba(11, 15, 25, 0.94)';
          drawRoundedRectPath(ctx, b.cx - b.w / 2, b.cy - b.h / 2, b.w, b.h, 5);
          ctx.fill();
          ctx.strokeStyle = 'rgba(52, 211, 153, 0.85)';
          ctx.lineWidth = 1.2;
          ctx.stroke();
          ctx.font = '700 10.5px ui-sans-serif, system-ui, -apple-system, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#a7f3d0';
          ctx.fillText(b.label, b.cx, b.cy + 0.5);
        }
      }
      ctx.restore();
    }
  }

  // 7. Drawer Drag-and-Drop Ghost Room Preview
  if (options.ghost) {
    const g = options.ghost;
    const sx = vp.offsetX + g.x * vp.zoom;
    const sy = vp.offsetY + g.y * vp.zoom;
    const sw = g.w * vp.zoom;
    const sh = g.h * vp.zoom;
    const envPx = 0.15 * vp.zoom;

    ctx.save();
    ctx.fillStyle = 'rgba(16, 185, 129, 0.14)';
    ctx.fillRect(sx - envPx, sy - envPx, sw + envPx * 2, sh + envPx * 2);
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.75)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    ctx.strokeRect(sx - envPx, sy - envPx, sw + envPx * 2, sh + envPx * 2);

    ctx.fillStyle = g.room.isSubSpace ? 'rgba(6, 182, 212, 0.25)' : 'rgba(16, 185, 129, 0.22)';
    ctx.fillRect(sx, sy, sw, sh);
    ctx.setLineDash([]);
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 2;
    ctx.strokeRect(sx, sy, sw, sh);

    if (sw > 44 && sh > 28) {
      ctx.font = '700 12px ui-sans-serif, system-ui, sans-serif';
      ctx.fillStyle = '#ecfdf5';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(truncateToWidth(ctx, g.room.displayName, sw - 12), sx + sw / 2, sy + sh / 2 - 7);
      ctx.font = '600 10.5px ui-sans-serif, system-ui, sans-serif';
      ctx.fillStyle = '#a7f3d0';
      ctx.fillText(`\u2066${g.w.toFixed(2)} × ${g.h.toFixed(2)}\u2069 م`, sx + sw / 2, sy + sh / 2 + 8);
    }
    ctx.restore();
  }

  // 8. Temporary Magnetic Snap Guide Lines
  for (const guide of options.snapGuides) {
    const isMerge = guide.kind === 'wall_merge';
    const color = isMerge ? '#10b981' : '#38bdf8';
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = isMerge ? 1.8 : 1.15;
    ctx.setLineDash(isMerge ? [6, 3] : [4, 4]);
    ctx.beginPath();
    if (guide.orientation === 'v') {
      const sx = vp.offsetX + guide.coord * vp.zoom;
      const y1 = vp.offsetY + guide.from * vp.zoom;
      const y2 = vp.offsetY + guide.to * vp.zoom;
      ctx.moveTo(sx, y1);
      ctx.lineTo(sx, y2);
      ctx.stroke();
      ctx.setLineDash([]);
      if (isMerge && guide.thicknessCm) {
        drawDimTag(ctx, sx, (y1 + y2) / 2, `دمج ${guide.thicknessCm} سم`, '#6ee7b7');
      }
    } else {
      const sy = vp.offsetY + guide.coord * vp.zoom;
      const x1 = vp.offsetX + guide.from * vp.zoom;
      const x2 = vp.offsetX + guide.to * vp.zoom;
      ctx.moveTo(x1, sy);
      ctx.lineTo(x2, sy);
      ctx.stroke();
      ctx.setLineDash([]);
      if (isMerge && guide.thicknessCm) {
        drawDimTag(ctx, (x1 + x2) / 2, sy, `دمج ${guide.thicknessCm} سم`, '#6ee7b7');
      }
    }
    ctx.restore();
  }

  // 9. Pinned & Temporary Tape Measure Lines + Snap Reticle + Touch Magnifier Loupe
  if (options.pinnedMeasurements && options.pinnedMeasurements.length > 0) {
    const selectedMeasId = options.selection?.kind === 'measurement' ? options.selection.measurementId : null;
    for (const pm of options.pinnedMeasurements) {
      if (pm.id === selectedMeasId) continue;
      drawSavedMeasurement(ctx, pm, vp, false);
    }
    if (selectedMeasId) {
      const selPm = options.pinnedMeasurements.find((m) => m.id === selectedMeasId);
      if (selPm) drawSavedMeasurement(ctx, selPm, vp, true);
    }
  }

  // Subtle AutoCAD-style pointer crosshair (measure mode or zoomed desktop navigation)
  if (
    options.cursorScreen &&
    activeTool === 'measure' &&
    options.cursorScreen.x >= 0 &&
    options.cursorScreen.y >= 0 &&
    options.cursorScreen.x <= width &&
    options.cursorScreen.y <= height
  ) {
    const cx = Math.round(options.cursorScreen.x) + 0.5;
    const cy = Math.round(options.cursorScreen.y) + 0.5;
    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, height);
    ctx.moveTo(0, cy);
    ctx.lineTo(width, cy);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  if (options.activeMeasurement) {
    const am = options.activeMeasurement;
    drawArchitecturalDimensionLine(ctx, am.x1, am.y1, am.x2, am.y2, vp, {
      color: '#38bdf8',
      bg: 'rgba(11, 15, 25, 0.96)',
      lineWidth: 2,
      tickHalf: 6,
      showCm: true,
      showDeltas: true,
      snapA: am.snapA,
      snapB: am.snapB,
    });
  }

  if (options.measureHoverSnap && (activeTool === 'measure' || options.measureMagnifier)) {
    drawSnapReticle(ctx, options.measureHoverSnap, vp, true);
  }

  if (options.measureMagnifier) {
    drawMeasureMagnifierLoupe(ctx, width, height, options.measureMagnifier);
  }

  // Expanding ripple ring while user is holding to trigger AutoCAD box selection
  if (options.longPressHint) {
    const { x, y, progress } = options.longPressHint;
    const r = 10 + progress * 24;
    ctx.save();
    ctx.strokeStyle = `rgba(56, 189, 248, ${Math.max(0.25, 0.9 - progress * 0.45)})`;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = '#38bdf8';
    ctx.fill();
    ctx.restore();
  }

  // AutoCAD-style Marquee / Window & Crossing Selection Box
  if (options.marqueeBox) {
    const { x1, y1, x2, y2, isCrossing } = options.marqueeBox;
    const rx = Math.min(x1, x2);
    const ry = Math.min(y1, y2);
    const rw = Math.abs(x2 - x1);
    const rh = Math.abs(y2 - y1);
    ctx.save();
    if (isCrossing) {
      // Right-to-left: Green dashed Crossing selection (touches or inside)
      ctx.fillStyle = 'rgba(34, 197, 94, 0.16)';
      ctx.strokeStyle = '#22c55e';
      ctx.setLineDash([6, 4]);
    } else {
      // Left-to-right: Blue solid Window selection (fully enclosed)
      ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.strokeStyle = '#38bdf8';
      ctx.setLineDash([]);
    }
    ctx.lineWidth = 1.8;
    ctx.fillRect(rx, ry, rw, rh);
    ctx.strokeRect(rx, ry, rw, rh);
    ctx.setLineDash([]);

    if (rw >= 48 || rh >= 24) {
      const tag = isCrossing ? 'تقاطع (يلمس المربع)' : 'نافذة (داخل المربع)';
      drawDimTag(
        ctx,
        rx + rw / 2,
        Math.max(18, ry - 12),
        tag,
        isCrossing ? '#86efac' : '#7dd3fc',
        'rgba(11, 15, 25, 0.92)',
        10
      );
    }
    ctx.restore();
  }
}

// =============================================================================
// Touch-Friendly Hit-Testing (Resize Handle -> Opening -> Wall -> Room)
// =============================================================================

export function hitTestRoomDimBadge(
  sx: number,
  sy: number,
  room: SolvedRoom,
  vp: AutoLayoutViewport,
  canvasWidth?: number,
  padPx = 6
): 'w' | 'h' | null {
  if (room.locked) return null;
  const badges = getRoomDimBadgeRects(room, vp, canvasWidth);
  for (const b of badges) {
    if (
      sx >= b.cx - b.w / 2 - padPx &&
      sx <= b.cx + b.w / 2 + padPx &&
      sy >= b.cy - b.h / 2 - padPx &&
      sy <= b.cy + b.h / 2 + padPx
    ) {
      return b.axis;
    }
  }
  return null;
}

export function isPointOnExactResizeHandle(
  sx: number,
  sy: number,
  room: SolvedRoom,
  vp: AutoLayoutViewport,
  padPx = 18
): boolean {
  if (room.locked) return false;
  const x1 = vp.offsetX + room.x * vp.zoom;
  const y1 = vp.offsetY + room.y * vp.zoom;
  const x2 = x1 + room.w * vp.zoom;
  const y2 = y1 + room.h * vp.zoom;
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const r = padPx + 2;
  const pts = [
    [x1, y1],
    [x2, y1],
    [x1, y2],
    [x2, y2],
    [mx, y1],
    [mx, y2],
    [x1, my],
    [x2, my],
  ];
  return pts.some(([px, py]) => Math.hypot(sx - px, sy - py) <= r);
}

/**
 * Hit-tests a selected unlocked room's resize handles.
 * Corners win first, then edge midpoint capsules, then ANYWHERE along the 4 edges
 * so users can drag any part of a selected room's boundary to resize effortlessly.
 */
export function hitTestResizeHandle(
  sx: number,
  sy: number,
  room: SolvedRoom,
  vp: AutoLayoutViewport,
  padPx = 18
): ResizeHandle | null {
  if (room.locked) return null;
  const x1 = vp.offsetX + room.x * vp.zoom;
  const y1 = vp.offsetY + room.y * vp.zoom;
  const x2 = x1 + room.w * vp.zoom;
  const y2 = y1 + room.h * vp.zoom;
  const sw = x2 - x1;
  const sh = y2 - y1;
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;

  // 1. Corners always take priority
  const cornerPad = padPx + 4;
  const corners: Array<{ handle: ResizeHandle; x: number; y: number }> = [
    { handle: 'top_left', x: x1, y: y1 },
    { handle: 'top_right', x: x2, y: y1 },
    { handle: 'bottom_left', x: x1, y: y2 },
    { handle: 'bottom_right', x: x2, y: y2 },
  ];
  let bestCorner: ResizeHandle | null = null;
  let bestCornerDist = Infinity;
  for (const c of corners) {
    const d = Math.hypot(sx - c.x, sy - c.y);
    if (d <= cornerPad && d < bestCornerDist) {
      bestCornerDist = d;
      bestCorner = c.handle;
    }
  }
  if (bestCorner) return bestCorner;

  // 2. Edge midpoint grab bars (slightly larger pill hitbox)
  const capHalfH = Math.min(20, Math.max(10, sw * 0.25)) + padPx * 0.45;
  const capHalfV = Math.min(20, Math.max(10, sh * 0.25)) + padPx * 0.45;
  const midPad = padPx + 3;
  const mids: Array<{ handle: ResizeHandle; dx: number; dy: number }> = [
    { handle: 'top', dx: Math.max(0, Math.abs(sx - mx) - capHalfH), dy: Math.abs(sy - y1) },
    { handle: 'bottom', dx: Math.max(0, Math.abs(sx - mx) - capHalfH), dy: Math.abs(sy - y2) },
    { handle: 'left', dx: Math.abs(sx - x1), dy: Math.max(0, Math.abs(sy - my) - capHalfV) },
    { handle: 'right', dx: Math.abs(sx - x2), dy: Math.max(0, Math.abs(sy - my) - capHalfV) },
  ];
  let bestMid: ResizeHandle | null = null;
  let bestMidDist = Infinity;
  for (const m of mids) {
    const d = Math.hypot(m.dx, m.dy);
    if (d <= midPad && d < bestMidDist) {
      bestMidDist = d;
      bestMid = m.handle;
    }
  }
  if (bestMid) return bestMid;

  // 3. Full edge span (keep center interior free for room dragging)
  const edgePad = Math.max(10, padPx * 0.8);
  const insideX = sx >= x1 - edgePad * 0.4 && sx <= x2 + edgePad * 0.4;
  const insideY = sy >= y1 - edgePad * 0.4 && sy <= y2 + edgePad * 0.4;
  const edges: Array<{ handle: ResizeHandle; d: number }> = [];
  if (insideX && sw >= 20) {
    edges.push({ handle: 'top', d: Math.abs(sy - y1) });
    edges.push({ handle: 'bottom', d: Math.abs(sy - y2) });
  }
  if (insideY && sh >= 20) {
    edges.push({ handle: 'left', d: Math.abs(sx - x1) });
    edges.push({ handle: 'right', d: Math.abs(sx - x2) });
  }
  let bestEdge: ResizeHandle | null = null;
  let bestEdgeDist = Infinity;
  for (const e of edges) {
    if (e.d <= edgePad && e.d < bestEdgeDist) {
      bestEdgeDist = e.d;
      bestEdge = e.handle;
    }
  }
  return bestEdge;
}

export function hitTestOpening(
  sx: number,
  sy: number,
  solved: SolvedAutoLayout,
  vp: AutoLayoutViewport,
  padPx = 22
): SolvedOpening | null {
  let best: SolvedOpening | null = null;
  let bestDist = Infinity;

  for (const op of solved.openings) {
    if (op.isPairedDuplicate || op.isOnDeletedWall) continue;
    const x1 = vp.offsetX + op.cutX * vp.zoom;
    const y1 = vp.offsetY + op.cutY * vp.zoom;
    const x2 = x1 + op.cutW * vp.zoom;
    const y2 = y1 + op.cutH * vp.zoom;

    const dx = sx < x1 ? x1 - sx : sx > x2 ? sx - x2 : 0;
    const dy = sy < y1 ? y1 - sy : sy > y2 ? sy - y2 : 0;
    const d = Math.hypot(dx, dy);
    if (d <= padPx && d < bestDist) {
      bestDist = d;
      best = op;
    }
  }
  return best;
}

export function hitTestWallSegment(
  sx: number,
  sy: number,
  solved: SolvedAutoLayout,
  vp: AutoLayoutViewport,
  padPx = 15
): MergedWallSegment | null {
  let best: MergedWallSegment | null = null;
  let bestScore = Infinity;

  for (const w of solved.walls) {
    const x1 = vp.offsetX + w.rx * vp.zoom;
    const y1 = vp.offsetY + w.ry * vp.zoom;
    const x2 = x1 + w.rw * vp.zoom;
    const y2 = y1 + w.rh * vp.zoom;

    const dx = sx < x1 ? x1 - sx : sx > x2 ? sx - x2 : 0;
    const dy = sy < y1 ? y1 - sy : sy > y2 ? sy - y2 : 0;
    const d = Math.hypot(dx, dy);
    const bonus = w.isInternalPartition ? 1.5 : 0;
    const deletedPenalty = w.isDeleted ? 2 : 0;
    const score = d - bonus + deletedPenalty;
    if (d <= padPx && score < bestScore) {
      bestScore = score;
      best = w;
    }
  }
  return best;
}

export function hitTestRoom(
  sx: number,
  sy: number,
  solved: SolvedAutoLayout,
  vp: AutoLayoutViewport
): SolvedRoom | null {
  const pt = screenToWorld(sx, sy, vp);
  for (let i = solved.rooms.length - 1; i >= 0; i--) {
    const r = solved.rooms[i];
    if (pt.x >= r.x && pt.x <= r.x + r.w && pt.y >= r.y && pt.y <= r.y + r.h) {
      return r;
    }
  }
  return null;
}

export interface MeasurementHitResult {
  measurementId: string;
  part: 'offset_grip' | 'start_grip' | 'end_grip' | 'line';
}

function pointToSegDistPx(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * Hit-tests saved/temporary measurements. If a measurement is currently selected,
 * its interactive grips (offset diamond, endpoint A/B circles) get first priority.
 */
export function hitTestMeasurement(
  sx: number,
  sy: number,
  measurements: PinnedMeasurement[] | undefined,
  vp: AutoLayoutViewport,
  selectedId: string | null,
  padPx = 16
): MeasurementHitResult | null {
  if (!measurements || measurements.length === 0) return null;
  const gripPad = padPx + 6;

  // 1. Selected measurement grips take highest priority
  if (selectedId) {
    const sel = measurements.find((m) => m.id === selectedId);
    if (sel) {
      const g = buildManualMeasurementGeometry(sel);
      if (g) {
        const p1 = worldToScreen(g.x1, g.y1, vp);
        const p2 = worldToScreen(g.x2, g.y2, vp);
        const d1 = worldToScreen(g.d1x, g.d1y, vp);
        const d2 = worldToScreen(g.d2x, g.d2y, vp);
        const mx = (d1.x + d2.x) / 2;
        const my = (d1.y + d2.y) / 2;
        if (Math.hypot(sx - mx, sy - my) <= gripPad) {
          return { measurementId: sel.id, part: 'offset_grip' };
        }
        if (Math.hypot(sx - p1.x, sy - p1.y) <= gripPad) {
          return { measurementId: sel.id, part: 'start_grip' };
        }
        if (Math.hypot(sx - p2.x, sy - p2.y) <= gripPad) {
          return { measurementId: sel.id, part: 'end_grip' };
        }
      }
    }
  }

  // 2. Dimension line & label area of any measurement
  let best: MeasurementHitResult | null = null;
  let bestDist = Infinity;
  for (let i = measurements.length - 1; i >= 0; i--) {
    const pm = measurements[i];
    const g = buildManualMeasurementGeometry(pm);
    if (!g) continue;
    const d1 = worldToScreen(g.d1x, g.d1y, vp);
    const d2 = worldToScreen(g.d2x, g.d2y, vp);
    const distLine = pointToSegDistPx(sx, sy, d1.x, d1.y, d2.x, d2.y);

    // Also include readout tag area slightly above the dimension line midpoint
    const screenDist = Math.hypot(d2.x - d1.x, d2.y - d1.y);
    let tagNx = 0;
    let tagNy = -14;
    if (screenDist > 2) {
      tagNx = (-(d2.y - d1.y) / screenDist) * 15;
      tagNy = ((d2.x - d1.x) / screenDist) * 15;
      if (tagNy > 0) {
        tagNx = -tagNx;
        tagNy = -tagNy;
      }
    }
    const tx = (d1.x + d2.x) / 2 + tagNx;
    const ty = (d1.y + d2.y) / 2 + tagNy;
    const distTag = Math.hypot(Math.max(0, Math.abs(sx - tx) - 26), Math.max(0, Math.abs(sy - ty) - 9));
    const d = Math.min(distLine, distTag);
    if (d <= padPx && d < bestDist) {
      bestDist = d;
      best = { measurementId: pm.id, part: 'line' };
    }
  }
  return best;
}
