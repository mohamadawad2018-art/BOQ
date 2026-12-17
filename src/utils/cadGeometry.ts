import type { Floor } from '../types/boq';
import { cloneAutoLayoutWithIdMap } from './wallMergeEngine';
import type {
  CadCircle,
  CadColumn,
  CadFloorPlan,
  CadOpening,
  CadPoint,
  CadRectangle,
  CadRoom,
  CadSnapSettings,
  CadWall,
  PolarAngleStep,
} from '../types/cad';

export const DEFAULT_FLOOR_HEIGHT_M = 3.0;

export function createCadId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function createEmptyCadFloorPlan(includeInBoq = true): CadFloorPlan {
  return {
    walls: [],
    columns: [],
    rooms: [],
    dimensions: [],
    sketchLines: [],
    rectangles: [],
    circles: [],
    includeInBoq,
    updatedAt: new Date().toISOString(),
  };
}

const isFiniteNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

const safeNum = (v: unknown, fallback: number): number => (isFiniteNum(v) ? v : fallback);

const safeStr = (v: unknown, fallback: string): string =>
  typeof v === 'string' && v.length > 0 ? v : fallback;

const safeWallThickness = (v: unknown): 0.1 | 0.15 | 0.2 => {
  if (v === 0.1 || v === 0.15 || v === 0.2) return v;
  const n = safeNum(v, 0.2);
  if (n <= 0.125) return 0.1;
  if (n <= 0.175) return 0.15;
  return 0.2;
};

/**
 * Normalizes any persisted or legacy CadFloorPlan so every collection is a valid array
 * and all coordinates/dimensions are finite numbers (preventing runtime crashes on draw/render).
 */
export function sanitizeCadFloorPlan(raw?: Partial<CadFloorPlan> | null): CadFloorPlan {
  if (!raw || typeof raw !== 'object') return createEmptyCadFloorPlan(true);

  const walls: CadWall[] = Array.isArray(raw.walls)
    ? raw.walls
        .filter(
          (w): w is CadWall =>
            Boolean(w) &&
            typeof w === 'object' &&
            isFiniteNum(w.x1) &&
            isFiniteNum(w.y1) &&
            isFiniteNum(w.x2) &&
            isFiniteNum(w.y2)
        )
        .map((w) => ({
          ...w,
          id: safeStr(w.id, createCadId('wall')),
          thickness: safeWallThickness(w.thickness),
          height: Math.max(0.2, Math.min(50, safeNum(w.height, DEFAULT_FLOOR_HEIGHT_M))),
          color: safeStr(w.color, '#e2e8f0'),
          lineWeight: Math.max(1, Math.min(8, safeNum(w.lineWeight, 2))),
          openings: Array.isArray(w.openings)
            ? w.openings
                .filter(
                  (op): op is CadOpening =>
                    Boolean(op) &&
                    typeof op === 'object' &&
                    isFiniteNum(op.offsetFromStart) &&
                    isFiniteNum(op.width) &&
                    op.width > 0
                )
                .map((op) => ({
                  ...op,
                  id: safeStr(op.id, createCadId('op')),
                  kind: op.kind === 'door' ? 'door' : 'window',
                  subtype: safeStr(op.subtype, op.kind === 'door' ? 'wood' : 'aluminum') as CadOpening['subtype'],
                  width: Math.max(0.15, Math.min(20, op.width)),
                  height: Math.max(0.2, Math.min(10, safeNum(op.height, op.kind === 'door' ? 2.1 : 1.2))),
                  sillHeight: Math.max(0, Math.min(10, safeNum(op.sillHeight, op.kind === 'door' ? 0 : 1.0))),
                  swingDir: op.swingDir === -1 ? -1 : 1,
                  hingeSide: op.hingeSide === -1 ? -1 : 1,
                }))
            : [],
        }))
    : [];

  const columns: CadColumn[] = Array.isArray(raw.columns)
    ? raw.columns
        .filter(
          (c): c is CadColumn =>
            Boolean(c) && typeof c === 'object' && isFiniteNum(c.x) && isFiniteNum(c.y)
        )
        .map((c) => ({
          ...c,
          id: safeStr(c.id, createCadId('col')),
          width: Math.max(0.1, Math.min(20, safeNum(c.width, 0.3))),
          depth: Math.max(0.1, Math.min(20, safeNum(c.depth, 0.3))),
          height: Math.max(0.2, Math.min(50, safeNum(c.height, DEFAULT_FLOOR_HEIGHT_M))),
          rotationDeg: safeNum(c.rotationDeg, 0),
          color: safeStr(c.color, '#f87171'),
          lineWeight: Math.max(1, Math.min(8, safeNum(c.lineWeight, 2))),
        }))
    : [];

  const rooms: CadRoom[] = Array.isArray(raw.rooms)
    ? raw.rooms
        .filter((r): r is CadRoom => Boolean(r) && typeof r === 'object' && Array.isArray(r.polygon))
        .map((r) => {
          const polygon = r.polygon.filter(
            (p): p is CadPoint => Boolean(p) && isFiniteNum(p.x) && isFiniteNum(p.y)
          );
          const fallbackPt = polygon[0] ?? { x: 0, y: 0 };
          return {
            ...r,
            id: safeStr(r.id, createCadId('room')),
            code: safeStr(r.code, 'فراغ'),
            label: safeStr(r.label, 'فراغ'),
            functionKey: safeStr(r.functionKey, 'custom') as CadRoom['functionKey'],
            polygon,
            area: Math.max(0, safeNum(r.area, 0)),
            perimeter: Math.max(0, safeNum(r.perimeter, 0)),
            wallIds: Array.isArray(r.wallIds) ? r.wallIds.filter((id) => typeof id === 'string') : [],
            openingIds: Array.isArray(r.openingIds)
              ? r.openingIds.filter((id) => typeof id === 'string')
              : [],
            color: safeStr(r.color, '#38bdf8'),
            labelX: safeNum(r.labelX, fallbackPt.x),
            labelY: safeNum(r.labelY, fallbackPt.y),
          };
        })
        .filter((r) => r.polygon.length >= 3)
    : [];

  const dimensions = Array.isArray(raw.dimensions)
    ? raw.dimensions
        .filter(
          (d) =>
            Boolean(d) &&
            typeof d === 'object' &&
            isFiniteNum(d.x1) &&
            isFiniteNum(d.y1) &&
            isFiniteNum(d.x2) &&
            isFiniteNum(d.y2)
        )
        .map((d) => ({
          ...d,
          id: safeStr(d.id, createCadId('dim')),
          offset: safeNum(d.offset, 0.45),
          color: safeStr(d.color, '#34d399'),
          lineWeight: Math.max(1, Math.min(8, safeNum(d.lineWeight, 1.5))),
        }))
    : [];

  const sketchLines = Array.isArray(raw.sketchLines)
    ? raw.sketchLines
        .filter(
          (s) =>
            Boolean(s) &&
            typeof s === 'object' &&
            isFiniteNum(s.x1) &&
            isFiniteNum(s.y1) &&
            isFiniteNum(s.x2) &&
            isFiniteNum(s.y2)
        )
        .map((s) => ({
          ...s,
          id: safeStr(s.id, createCadId('line')),
          color: safeStr(s.color, '#c084fc'),
          lineWeight: Math.max(1, Math.min(8, safeNum(s.lineWeight, 2))),
        }))
    : [];

  const rectangles: CadRectangle[] = Array.isArray(raw.rectangles)
    ? raw.rectangles
        .filter(
          (r): r is CadRectangle =>
            Boolean(r) &&
            typeof r === 'object' &&
            isFiniteNum(r.x) &&
            isFiniteNum(r.y) &&
            isFiniteNum(r.width) &&
            isFiniteNum(r.height) &&
            r.width > 0 &&
            r.height > 0
        )
        .map((r) => ({
          ...r,
          id: safeStr(r.id, createCadId('rect')),
          color: safeStr(r.color, '#38bdf8'),
          lineWeight: Math.max(1, Math.min(8, safeNum(r.lineWeight, 2))),
        }))
    : [];

  const circles: CadCircle[] = Array.isArray(raw.circles)
    ? raw.circles
        .filter(
          (c): c is CadCircle =>
            Boolean(c) &&
            typeof c === 'object' &&
            isFiniteNum(c.cx) &&
            isFiniteNum(c.cy) &&
            isFiniteNum(c.radius) &&
            c.radius > 0
        )
        .map((c) => ({
          ...c,
          id: safeStr(c.id, createCadId('circ')),
          color: safeStr(c.color, '#38bdf8'),
          lineWeight: Math.max(1, Math.min(8, safeNum(c.lineWeight, 2))),
        }))
    : [];

  return {
    walls,
    columns,
    rooms,
    dimensions,
    sketchLines,
    rectangles,
    circles,
    includeInBoq: raw.includeInBoq ?? true,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
  };
}

export function hasCadContent(plan?: CadFloorPlan | null): boolean {
  if (!plan) return false;
  return (
    (plan.walls?.length ?? 0) > 0 ||
    (plan.columns?.length ?? 0) > 0 ||
    (plan.rooms?.length ?? 0) > 0 ||
    (plan.dimensions?.length ?? 0) > 0 ||
    (plan.sketchLines?.length ?? 0) > 0 ||
    (plan.rectangles?.length ?? 0) > 0 ||
    (plan.circles?.length ?? 0) > 0
  );
}

export function dist(a: CadPoint, b: CadPoint): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function wallLength(w: Pick<CadWall, 'x1' | 'y1' | 'x2' | 'y2'>): number {
  return Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
}

export function roundCad(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 1000) / 1000;
}

export function roundCad2(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

export function projectPointOnSegment(
  p: CadPoint,
  a: CadPoint,
  b: CadPoint
): { point: CadPoint; t: number; distance: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-10) {
    return { point: { x: a.x, y: a.y }, t: 0, distance: dist(p, a) };
  }
  const rawT = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
  const t = Math.max(0, Math.min(1, rawT));
  const point = { x: a.x + t * dx, y: a.y + t * dy };
  return { point, t, distance: dist(p, point) };
}

export function pointToSegmentDist(p: CadPoint, a: CadPoint, b: CadPoint): number {
  return projectPointOnSegment(p, a, b).distance;
}

export function segmentIntersection(
  a: CadPoint,
  b: CadPoint,
  c: CadPoint,
  d: CadPoint,
  eps = 1e-6
): { point: CadPoint; t: number; u: number } | null {
  const rX = b.x - a.x;
  const rY = b.y - a.y;
  const sX = d.x - c.x;
  const sY = d.y - c.y;
  const denom = rX * sY - rY * sX;
  if (Math.abs(denom) < 1e-9) return null;
  const qpx = c.x - a.x;
  const qpy = c.y - a.y;
  const t = (qpx * sY - qpy * sX) / denom;
  const u = (qpx * rY - qpy * rX) / denom;
  if (t >= -eps && t <= 1 + eps && u >= -eps && u <= 1 + eps) {
    return {
      point: { x: a.x + t * rX, y: a.y + t * rY },
      t: Math.max(0, Math.min(1, t)),
      u: Math.max(0, Math.min(1, u)),
    };
  }
  return null;
}

export function applyPolarLock(
  start: CadPoint,
  current: CadPoint,
  stepDeg: PolarAngleStep
): CadPoint {
  if (!stepDeg) return current;
  const dx = current.x - start.x;
  const dy = current.y - start.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return current;
  const stepRad = (stepDeg * Math.PI) / 180;
  const snapped = Math.round(Math.atan2(dy, dx) / stepRad) * stepRad;
  const cos = Math.cos(snapped);
  const sin = Math.sin(snapped);
  const proj = Math.max(0, dx * cos + dy * sin);
  return {
    x: roundCad(start.x + cos * proj),
    y: roundCad(start.y + sin * proj),
  };
}

export function applyOrtho(start: CadPoint, current: CadPoint, orthoEnabled: boolean): CadPoint {
  return applyPolarLock(start, current, orthoEnabled ? 90 : 0);
}

export function getColumnCorners(col: Pick<CadColumn, 'x' | 'y' | 'width' | 'depth' | 'rotationDeg'>): CadPoint[] {
  const rad = ((col.rotationDeg || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const hw = col.width / 2;
  const hd = col.depth / 2;
  const local: CadPoint[] = [
    { x: -hw, y: -hd },
    { x: hw, y: -hd },
    { x: hw, y: hd },
    { x: -hw, y: hd },
  ];
  return local.map((pt) => ({
    x: col.x + pt.x * cos - pt.y * sin,
    y: col.y + pt.x * sin + pt.y * cos,
  }));
}

export function isPointInColumn(pt: CadPoint, col: CadColumn, padding = 0): boolean {
  const rad = -((col.rotationDeg || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = pt.x - col.x;
  const dy = pt.y - col.y;
  const lx = dx * cos - dy * sin;
  const ly = dx * sin + dy * cos;
  return Math.abs(lx) <= col.width / 2 + padding && Math.abs(ly) <= col.depth / 2 + padding;
}

function clipSegmentToAABB(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  hw: number,
  hd: number
): [number, number] | null {
  let t0 = 0;
  let t1 = 1;
  const dx = bx - ax;
  const dy = by - ay;
  const checks: Array<[number, number]> = [
    [-dx, ax + hw],
    [dx, hw - ax],
    [-dy, ay + hd],
    [dy, hd - ay],
  ];
  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-10) {
      if (q < 0) return null;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return null;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return null;
        if (r < t1) t1 = r;
      }
    }
  }
  return t1 > t0 ? [t0, t1] : null;
}

/**
 * Computes the effective contact length (in meters) between a wall and all concrete columns,
 * merging overlapping intervals along the wall so two touching columns never double-deduct.
 */
export function computeWallColumnOverlapLength(wall: CadWall, columns: CadColumn[]): number {
  const len = wallLength(wall);
  if (len < 1e-5 || columns.length === 0) return 0;

  const ux = (wall.x2 - wall.x1) / len;
  const uy = (wall.y2 - wall.y1) / len;
  const nx = -uy;
  const ny = ux;
  const offsets = [-wall.thickness / 3, 0, wall.thickness / 3];

  let totalRayLength = 0;
  for (const off of offsets) {
    const sx = wall.x1 + nx * off;
    const sy = wall.y1 + ny * off;
    const ex = wall.x2 + nx * off;
    const ey = wall.y2 + ny * off;
    const intervals: Array<[number, number]> = [];

    for (const col of columns) {
      if (col.width <= 0 || col.depth <= 0) continue;
      const rad = -((col.rotationDeg || 0) * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const ax = (sx - col.x) * cos - (sy - col.y) * sin;
      const ay = (sx - col.x) * sin + (sy - col.y) * cos;
      const bx = (ex - col.x) * cos - (ey - col.y) * sin;
      const by = (ex - col.x) * sin + (ey - col.y) * cos;
      const clipped = clipSegmentToAABB(ax, ay, bx, by, col.width / 2, col.depth / 2);
      if (clipped) intervals.push(clipped);
    }

    if (intervals.length === 0) continue;
    intervals.sort((a, b) => a[0] - b[0]);
    let [curS, curE] = intervals[0];
    let raySum = 0;
    for (let i = 1; i < intervals.length; i++) {
      const [s, e] = intervals[i];
      if (s <= curE) {
        curE = Math.max(curE, e);
      } else {
        raySum += (curE - curS) * len;
        curS = s;
        curE = e;
      }
    }
    raySum += (curE - curS) * len;
    totalRayLength += raySum;
  }

  return Math.min(len, totalRayLength / offsets.length);
}

export function getWallOpeningSegments(wall: CadWall): Array<{
  start: number;
  end: number;
  opening?: CadOpening;
}> {
  const len = wallLength(wall);
  if (len <= 1e-4) return [];
  const valid = wall.openings
    .map((op) => {
      const half = Math.max(0.05, op.width / 2);
      const s = Math.max(0.02, Math.min(len - 0.02, op.offsetFromStart - half));
      const e = Math.max(0.02, Math.min(len - 0.02, op.offsetFromStart + half));
      return { start: s, end: e, opening: op };
    })
    .filter((o) => o.end - o.start > 0.05)
    .sort((a, b) => a.start - b.start);

  const out: Array<{ start: number; end: number; opening?: CadOpening }> = [];
  let cursor = 0;
  for (const seg of valid) {
    if (seg.start > cursor + 0.01) {
      out.push({ start: cursor, end: seg.start });
    }
    const clampedStart = Math.max(cursor, seg.start);
    if (seg.end > clampedStart) {
      out.push({ start: clampedStart, end: seg.end, opening: seg.opening });
      cursor = seg.end;
    }
  }
  if (cursor < len - 0.01) {
    out.push({ start: cursor, end: len });
  }
  return out;
}

export type SnapKind =
  | 'endpoint'
  | 'midpoint'
  | 'intersection'
  | 'perpendicular'
  | 'nearest'
  | 'center'
  | 'tracking'
  | 'grid';

export const SNAP_LABELS: Record<SnapKind, string> = {
  endpoint: 'نهاية',
  midpoint: 'منتصف',
  intersection: 'تقاطع',
  perpendicular: 'عمودي',
  nearest: 'أقرب نقطة',
  center: 'مركز',
  tracking: 'محاذاة',
  grid: 'شبكة',
};

export interface SnapGuide {
  from: CadPoint;
  to: CadPoint;
}

export interface SnapResult {
  point: CadPoint;
  kind: SnapKind;
  label: string;
  guides?: SnapGuide[];
}

export interface FindSnapOptions {
  fromPoint?: CadPoint | null;
  excludeWallId?: string;
  excludeWallIds?: Set<string>;
  snapIndex?: SnapIndex | null;
  /** When true (e.g. wall tool), magnetically snaps onto existing wall centerlines even if nearest is off */
  preferWallEdges?: boolean;
}

export interface SnapSegment {
  a: CadPoint;
  b: CadPoint;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  wallId?: string;
  isWall?: boolean;
}

export interface SnapIntersection {
  point: CadPoint;
  wallIdA?: string;
  wallIdB?: string;
}

export interface SnapAnchor {
  x: number;
  y: number;
  wallId?: string;
}

export interface SnapIndex {
  segments: SnapSegment[];
  intersections: SnapIntersection[];
  anchors: SnapAnchor[];
  columnCorners: Map<string, CadPoint[]>;
  columnRadii: Map<string, number>;
}

const snapIndexCache = new WeakMap<CadFloorPlan, SnapIndex>();

/**
 * Builds (and caches by plan identity) a lightweight spatial index for instant 60fps OSNAP/OTRACK.
 */
export function buildSnapIndex(plan: CadFloorPlan): SnapIndex {
  const cached = snapIndexCache.get(plan);
  if (cached) return cached;

  const segments: SnapSegment[] = [];
  const anchors: SnapAnchor[] = [];
  const pushSeg = (a: CadPoint, b: CadPoint, wallId?: string, isWall?: boolean) => {
    if (!Number.isFinite(a.x) || !Number.isFinite(a.y) || !Number.isFinite(b.x) || !Number.isFinite(b.y)) {
      return;
    }
    segments.push({
      a,
      b,
      minX: a.x < b.x ? a.x : b.x,
      maxX: a.x > b.x ? a.x : b.x,
      minY: a.y < b.y ? a.y : b.y,
      maxY: a.y > b.y ? a.y : b.y,
      wallId,
      isWall,
    });
  };

  for (const w of plan.walls ?? []) {
    if (!Number.isFinite(w.x1) || !Number.isFinite(w.y1) || !Number.isFinite(w.x2) || !Number.isFinite(w.y2)) {
      continue;
    }
    const a = { x: w.x1, y: w.y1 };
    const b = { x: w.x2, y: w.y2 };
    pushSeg(a, b, w.id, true);
    anchors.push(
      { x: w.x1, y: w.y1, wallId: w.id },
      { x: w.x2, y: w.y2, wallId: w.id },
      { x: (w.x1 + w.x2) * 0.5, y: (w.y1 + w.y2) * 0.5, wallId: w.id }
    );
  }
  for (const sl of plan.sketchLines ?? []) {
    if (!Number.isFinite(sl.x1) || !Number.isFinite(sl.y1) || !Number.isFinite(sl.x2) || !Number.isFinite(sl.y2)) {
      continue;
    }
    const a = { x: sl.x1, y: sl.y1 };
    const b = { x: sl.x2, y: sl.y2 };
    pushSeg(a, b);
    anchors.push({ x: sl.x1, y: sl.y1 }, { x: sl.x2, y: sl.y2 });
  }
  const rects = plan.rectangles ?? [];
  for (const r of rects) {
    if (!Number.isFinite(r.x) || !Number.isFinite(r.y) || !Number.isFinite(r.width) || !Number.isFinite(r.height)) {
      continue;
    }
    const p0 = { x: r.x, y: r.y };
    const p1 = { x: r.x + r.width, y: r.y };
    const p2 = { x: r.x + r.width, y: r.y + r.height };
    const p3 = { x: r.x, y: r.y + r.height };
    pushSeg(p0, p1);
    pushSeg(p1, p2);
    pushSeg(p2, p3);
    pushSeg(p3, p0);
    anchors.push(p0, p1, p2, p3, { x: r.x + r.width * 0.5, y: r.y + r.height * 0.5 });
  }

  const columnCorners = new Map<string, CadPoint[]>();
  const columnRadii = new Map<string, number>();
  for (const col of plan.columns ?? []) {
    if (!Number.isFinite(col.x) || !Number.isFinite(col.y)) continue;
    columnCorners.set(col.id, getColumnCorners(col));
    columnRadii.set(col.id, Math.hypot(col.width, col.depth) * 0.5);
    anchors.push({ x: col.x, y: col.y });
  }
  for (const c of plan.circles ?? []) {
    if (!Number.isFinite(c.cx) || !Number.isFinite(c.cy)) continue;
    anchors.push({ x: c.cx, y: c.cy });
  }

  // Precompute pairwise intersections with AABB pruning
  const intersections: SnapIntersection[] = [];
  const segCount = segments.length;
  const maxPairs = 12000;
  let checked = 0;
  for (let i = 0; i < segCount && checked < maxPairs; i++) {
    const s1 = segments[i];
    for (let j = i + 1; j < segCount && checked < maxPairs; j++) {
      checked++;
      const s2 = segments[j];
      if (
        s1.maxX + 1e-4 < s2.minX ||
        s2.maxX + 1e-4 < s1.minX ||
        s1.maxY + 1e-4 < s2.minY ||
        s2.maxY + 1e-4 < s1.minY
      ) {
        continue;
      }
      const hit = segmentIntersection(s1.a, s1.b, s2.a, s2.b);
      if (hit) {
        intersections.push({
          point: hit.point,
          wallIdA: s1.wallId,
          wallIdB: s2.wallId,
        });
      }
    }
  }

  const index: SnapIndex = { segments, intersections, anchors, columnCorners, columnRadii };
  snapIndexCache.set(plan, index);
  return index;
}

export function findSnapPoint(
  worldPt: CadPoint,
  plan: CadFloorPlan,
  zoomPxPerM: number,
  settings: CadSnapSettings,
  options?: FindSnapOptions
): SnapResult | null {
  if (!settings.enabled || !Number.isFinite(worldPt.x) || !Number.isFinite(worldPt.y)) return null;
  const safeZoom = Number.isFinite(zoomPxPerM) && zoomPxPerM > 0 ? zoomPxPerM : 56;
  const radius = Math.max(0.12, Math.min(0.75, 22 / Math.max(12, safeZoom)));
  const radiusSq = radius * radius;
  const wx = worldPt.x;
  const wy = worldPt.y;
  const excludeWallId = options?.excludeWallId;
  const excludeWallIds = options?.excludeWallIds;
  const fromPoint = options?.fromPoint ?? null;
  const preferWallEdges = Boolean(options?.preferWallEdges);

  const isWallExcluded = (id?: string) =>
    Boolean(id && (id === excludeWallId || (excludeWallIds && excludeWallIds.has(id))));

  let best: SnapResult | null = null;
  let bestScore = Infinity;

  const considerXY = (px: number, py: number, kind: SnapKind, priorityPenalty: number) => {
    const dx = wx - px;
    const dy = wy - py;
    if (dx > radius || dx < -radius || dy > radius || dy < -radius) return;
    const dSq = dx * dx + dy * dy;
    if (dSq > radiusSq) return;
    const score = Math.sqrt(dSq) + priorityPenalty * radius;
    if (score < bestScore) {
      bestScore = score;
      best = {
        point: { x: roundCad(px), y: roundCad(py) },
        kind,
        label: SNAP_LABELS[kind],
      };
    }
  };

  const index = options?.snapIndex ?? buildSnapIndex(plan);
  const segments = index.segments;
  const rects = plan.rectangles ?? [];
  const circles = plan.circles ?? [];

  // 1. Center snaps (column, room, rectangle & circle centers)
  if (settings.center) {
    for (const col of plan.columns) {
      considerXY(col.x, col.y, 'center', 0.04);
    }
    for (const r of rects) {
      considerXY(r.x + r.width * 0.5, r.y + r.height * 0.5, 'center', 0.04);
    }
    for (const c of circles) {
      considerXY(c.cx, c.cy, 'center', 0.04);
    }
    for (const r of plan.rooms) {
      considerXY(r.labelX, r.labelY, 'center', 0.08);
    }
  }

  // 2. Endpoint snaps (plus rectangle corners & circle quadrants)
  if (settings.endpoint) {
    for (const w of plan.walls) {
      if (isWallExcluded(w.id)) continue;
      considerXY(w.x1, w.y1, 'endpoint', 0.0);
      considerXY(w.x2, w.y2, 'endpoint', 0.0);
    }
    for (const sl of plan.sketchLines) {
      considerXY(sl.x1, sl.y1, 'endpoint', 0.02);
      considerXY(sl.x2, sl.y2, 'endpoint', 0.02);
    }
    for (const r of rects) {
      considerXY(r.x, r.y, 'endpoint', 0.02);
      considerXY(r.x + r.width, r.y, 'endpoint', 0.02);
      considerXY(r.x + r.width, r.y + r.height, 'endpoint', 0.02);
      considerXY(r.x, r.y + r.height, 'endpoint', 0.02);
    }
    for (const c of circles) {
      considerXY(c.cx + c.radius, c.cy, 'endpoint', 0.05);
      considerXY(c.cx - c.radius, c.cy, 'endpoint', 0.05);
      considerXY(c.cx, c.cy + c.radius, 'endpoint', 0.05);
      considerXY(c.cx, c.cy - c.radius, 'endpoint', 0.05);
    }
    for (const col of plan.columns) {
      const boundR = (index.columnRadii.get(col.id) ?? 0.5) + radius;
      if (Math.abs(wx - col.x) > boundR || Math.abs(wy - col.y) > boundR) continue;
      const corners = index.columnCorners.get(col.id) ?? getColumnCorners(col);
      for (const c of corners) {
        considerXY(c.x, c.y, 'endpoint', 0.05);
      }
    }
    for (const r of plan.rooms) {
      for (const v of r.polygon) {
        considerXY(v.x, v.y, 'endpoint', 0.08);
      }
    }
  }

  // 3. Midpoint snaps
  if (settings.midpoint) {
    for (const w of plan.walls) {
      if (isWallExcluded(w.id)) continue;
      considerXY((w.x1 + w.x2) * 0.5, (w.y1 + w.y2) * 0.5, 'midpoint', 0.1);
    }
    for (const sl of plan.sketchLines) {
      considerXY((sl.x1 + sl.x2) * 0.5, (sl.y1 + sl.y2) * 0.5, 'midpoint', 0.12);
    }
    for (const r of rects) {
      considerXY(r.x + r.width * 0.5, r.y, 'midpoint', 0.11);
      considerXY(r.x + r.width * 0.5, r.y + r.height, 'midpoint', 0.11);
      considerXY(r.x, r.y + r.height * 0.5, 'midpoint', 0.11);
      considerXY(r.x + r.width, r.y + r.height * 0.5, 'midpoint', 0.11);
    }
    for (const dm of plan.dimensions) {
      considerXY((dm.x1 + dm.x2) * 0.5, (dm.y1 + dm.y2) * 0.5, 'midpoint', 0.14);
    }
  }

  // 4. Intersection snaps (precomputed in SnapIndex)
  if (settings.intersection && index.intersections.length > 0) {
    for (const hit of index.intersections) {
      if (isWallExcluded(hit.wallIdA) || isWallExcluded(hit.wallIdB)) continue;
      considerXY(hit.point.x, hit.point.y, 'intersection', 0.03);
    }
  }

  // 5. Perpendicular snap (from active start point onto any wall, sketch line, or rect edge)
  if (settings.perpendicular && fromPoint) {
    for (const seg of segments) {
      if (isWallExcluded(seg.wallId)) continue;
      if (
        wx < seg.minX - radius ||
        wx > seg.maxX + radius ||
        wy < seg.minY - radius ||
        wy > seg.maxY + radius
      ) {
        continue;
      }
      const dx = seg.b.x - seg.a.x;
      const dy = seg.b.y - seg.a.y;
      const lenSq = dx * dx + dy * dy;
      if (lenSq < 1e-8) continue;
      const rawT = ((fromPoint.x - seg.a.x) * dx + (fromPoint.y - seg.a.y) * dy) / lenSq;
      if (rawT < -0.001 || rawT > 1.001) continue;
      const t = rawT < 0 ? 0 : rawT > 1 ? 1 : rawT;
      const fx = seg.a.x + t * dx;
      const fy = seg.a.y + t * dy;
      if (Math.hypot(fromPoint.x - fx, fromPoint.y - fy) < 0.02) continue;
      considerXY(fx, fy, 'perpendicular', 0.06);
    }
  }

  // 6. Nearest point along wall (always on for wall tool), sketch line, rect edge, or circle circumference
  if (settings.nearest || preferWallEdges) {
    for (const seg of segments) {
      if (isWallExcluded(seg.wallId)) continue;
      if (!settings.nearest && !seg.isWall) continue;
      if (
        wx < seg.minX - radius ||
        wx > seg.maxX + radius ||
        wy < seg.minY - radius ||
        wy > seg.maxY + radius
      ) {
        continue;
      }
      const dx = seg.b.x - seg.a.x;
      const dy = seg.b.y - seg.a.y;
      const lenSq = dx * dx + dy * dy;
      if (lenSq < 1e-10) continue;
      const t = ((wx - seg.a.x) * dx + (wy - seg.a.y) * dy) / lenSq;
      if (t > 0.015 && t < 0.985) {
        considerXY(seg.a.x + t * dx, seg.a.y + t * dy, 'nearest', seg.isWall ? 0.22 : 0.3);
      }
    }
    if (settings.nearest) {
      for (const c of circles) {
        const boundR = c.radius + radius;
        if (Math.abs(wx - c.cx) > boundR || Math.abs(wy - c.cy) > boundR) continue;
        const dc = Math.hypot(wx - c.cx, wy - c.cy);
        if (dc > 1e-5 && c.radius > 1e-4) {
          considerXY(
            c.cx + ((wx - c.cx) * c.radius) / dc,
            c.cy + ((wy - c.cy) * c.radius) / dc,
            'nearest',
            0.28
          );
        }
      }
    }
  }

  if (best) return best;

  // 7. Object Snap Tracking (OTRACK) — horizontal/vertical alignment guides
  if (settings.tracking) {
    const trackTol = Math.max(0.08, Math.min(0.45, 12 / Math.max(12, zoomPxPerM)));
    let bestX: CadPoint | null = null;
    let bestXErr = Infinity;
    let bestXDist = Infinity;
    let bestY: CadPoint | null = null;
    let bestYErr = Infinity;
    let bestYDist = Infinity;

    for (const a of index.anchors) {
      if (isWallExcluded(a.wallId)) continue;
      if (fromPoint && Math.hypot(a.x - fromPoint.x, a.y - fromPoint.y) < 0.015) continue;
      const adx = Math.abs(a.x - wx);
      const ady = Math.abs(a.y - wy);
      if (adx <= trackTol && ady >= 0.04) {
        if (adx < bestXErr - 1e-4 || (Math.abs(adx - bestXErr) <= 1e-4 && ady < bestXDist)) {
          bestX = a;
          bestXErr = adx;
          bestXDist = ady;
        }
      }
      if (ady <= trackTol && adx >= 0.04) {
        if (ady < bestYErr - 1e-4 || (Math.abs(ady - bestYErr) <= 1e-4 && adx < bestYDist)) {
          bestY = a;
          bestYErr = ady;
          bestYDist = adx;
        }
      }
    }

    if (bestX && bestY) {
      const pt = { x: roundCad(bestX.x), y: roundCad(bestY.y) };
      return {
        point: pt,
        kind: 'tracking',
        label: SNAP_LABELS.tracking,
        guides: [
          { from: bestX, to: pt },
          { from: bestY, to: pt },
        ],
      };
    }
    if (bestX) {
      const pt = { x: roundCad(bestX.x), y: roundCad(wy) };
      return {
        point: pt,
        kind: 'tracking',
        label: SNAP_LABELS.tracking,
        guides: [{ from: bestX, to: pt }],
      };
    }
    if (bestY) {
      const pt = { x: roundCad(wx), y: roundCad(bestY.y) };
      return {
        point: pt,
        kind: 'tracking',
        label: SNAP_LABELS.tracking,
        guides: [{ from: bestY, to: pt }],
      };
    }
  }

  // 8. Grid snap
  if (settings.grid && settings.gridStep > 0) {
    const step = settings.gridStep;
    const gx = Math.round(worldPt.x / step) * step;
    const gy = Math.round(worldPt.y / step) * step;
    const gd = Math.hypot(gx - worldPt.x, gy - worldPt.y);
    if (gd <= Math.min(radius, step * 0.65)) {
      return {
        point: { x: roundCad(gx), y: roundCad(gy) },
        kind: 'grid',
        label: SNAP_LABELS.grid,
      };
    }
  }

  return null;
}

export function polygonSignedArea(poly: CadPoint[]): number {
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

export function polygonPerimeter(poly: CadPoint[]): number {
  let p = 0;
  for (let i = 0; i < poly.length; i++) {
    p += dist(poly[i], poly[(i + 1) % poly.length]);
  }
  return p;
}

export function pointInPolygon(pt: CadPoint, poly: CadPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function polygonLabelPoint(poly: CadPoint[]): CadPoint {
  if (poly.length === 0) return { x: 0, y: 0 };
  const area = polygonSignedArea(poly);
  let cx = 0;
  let cy = 0;
  if (Math.abs(area) > 1e-6) {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const f = a.x * b.y - b.x * a.y;
      cx += (a.x + b.x) * f;
      cy += (a.y + b.y) * f;
    }
    cx /= 6 * area;
    cy /= 6 * area;
  } else {
    cx = poly.reduce((s, p) => s + p.x, 0) / poly.length;
    cy = poly.reduce((s, p) => s + p.y, 0) / poly.length;
  }
  if (pointInPolygon({ x: cx, y: cy }, poly)) {
    return { x: roundCad(cx), y: roundCad(cy) };
  }
  // Scanline fallback for concave / L-shaped rooms
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of poly) {
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const midY = (minY + maxY) / 2;
  const xs: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    if ((a.y <= midY && b.y > midY) || (b.y <= midY && a.y > midY)) {
      xs.push(a.x + ((midY - a.y) * (b.x - a.x)) / (b.y - a.y));
    }
  }
  xs.sort((a, b) => a - b);
  if (xs.length >= 2) {
    return { x: roundCad((xs[0] + xs[1]) / 2), y: roundCad(midY) };
  }
  return { x: roundCad(poly[0].x), y: roundCad(poly[0].y) };
}

export interface DetectedRoomCandidate {
  polygon: CadPoint[];
  grossArea: number;
  area: number;
  perimeter: number;
  wallIds: string[];
  openingIds: string[];
  labelX: number;
  labelY: number;
  signature: string;
}

/**
 * Finds all bounded interior regions enclosed by wall centerlines using a planar graph face walk.
 */
export function detectAllClosedRooms(walls: CadWall[]): DetectedRoomCandidate[] {
  if (!Array.isArray(walls)) return [];
  const validWalls = walls.filter(
    (w) =>
      w &&
      Number.isFinite(w.x1) &&
      Number.isFinite(w.y1) &&
      Number.isFinite(w.x2) &&
      Number.isFinite(w.y2) &&
      wallLength(w) >= 0.15
  );
  if (validWalls.length < 3 || validWalls.length > 180) return [];

  const MERGE_EPS = 0.04; // 4 cm tolerance so almost-touching corners still close cleanly
  const splitParams: number[][] = validWalls.map(() => [0, 1]);

  const pad = MERGE_EPS + 0.06;
  const bboxes = validWalls.map((w) => ({
    minX: Math.min(w.x1, w.x2) - pad,
    maxX: Math.max(w.x1, w.x2) + pad,
    minY: Math.min(w.y1, w.y2) - pad,
    maxY: Math.max(w.y1, w.y2) + pad,
  }));

  for (let i = 0; i < validWalls.length; i++) {
    const a = validWalls[i];
    const ba = bboxes[i];
    const a1 = { x: a.x1, y: a.y1 };
    const a2 = { x: a.x2, y: a.y2 };
    for (let j = i + 1; j < validWalls.length; j++) {
      const bb = bboxes[j];
      if (ba.maxX < bb.minX || bb.maxX < ba.minX || ba.maxY < bb.minY || bb.maxY < ba.minY) {
        continue;
      }
      const b = validWalls[j];
      const b1 = { x: b.x1, y: b.y1 };
      const b2 = { x: b.x2, y: b.y2 };

      const hit = segmentIntersection(a1, a2, b1, b2, 0.015);
      if (hit) {
        splitParams[i].push(hit.t);
        splitParams[j].push(hit.u);
      }

      // Check T-junctions where an endpoint of one wall is within MERGE_EPS of another
      const checks: Array<{ pt: CadPoint; segIdx: number; s1: CadPoint; s2: CadPoint }> = [
        { pt: b1, segIdx: i, s1: a1, s2: a2 },
        { pt: b2, segIdx: i, s1: a1, s2: a2 },
        { pt: a1, segIdx: j, s1: b1, s2: b2 },
        { pt: a2, segIdx: j, s1: b1, s2: b2 },
      ];
      for (const ch of checks) {
        const proj = projectPointOnSegment(ch.pt, ch.s1, ch.s2);
        if (proj.distance <= MERGE_EPS && proj.t > 0.005 && proj.t < 0.995) {
          splitParams[ch.segIdx].push(proj.t);
        }
      }
    }
  }

  const vertices: CadPoint[] = [];
  const getOrAddVertex = (pt: CadPoint): number => {
    for (let i = 0; i < vertices.length; i++) {
      if (Math.hypot(vertices[i].x - pt.x, vertices[i].y - pt.y) <= MERGE_EPS) {
        return i;
      }
    }
    vertices.push({ x: pt.x, y: pt.y });
    return vertices.length - 1;
  };

  interface EdgeMeta {
    u: number;
    v: number;
    wallId: string;
    thickness: number;
    tStart: number;
    tEnd: number;
    wallLen: number;
    openings: CadOpening[];
  }

  const undirectedKey = (u: number, v: number) => (u < v ? `${u}_${v}` : `${v}_${u}`);
  const edgeMap = new Map<string, EdgeMeta>();

  for (let i = 0; i < validWalls.length; i++) {
    const w = validWalls[i];
    const wLen = wallLength(w);
    const ts = splitParams[i]
      .map((t) => Math.max(0, Math.min(1, t)))
      .sort((x, y) => x - y);
    const uniqueTs: number[] = [];
    for (const t of ts) {
      if (uniqueTs.length === 0 || (t - uniqueTs[uniqueTs.length - 1]) * wLen > MERGE_EPS * 0.6) {
        uniqueTs.push(t);
      }
    }
    if (uniqueTs.length < 2) continue;

    for (let k = 0; k < uniqueTs.length - 1; k++) {
      const t0 = uniqueTs[k];
      const t1 = uniqueTs[k + 1];
      const p0 = { x: w.x1 + (w.x2 - w.x1) * t0, y: w.y1 + (w.y2 - w.y1) * t0 };
      const p1 = { x: w.x1 + (w.x2 - w.x1) * t1, y: w.y1 + (w.y2 - w.y1) * t1 };
      const u = getOrAddVertex(p0);
      const v = getOrAddVertex(p1);
      if (u === v) continue;
      const key = undirectedKey(u, v);
      if (!edgeMap.has(key)) {
        edgeMap.set(key, {
          u,
          v,
          wallId: w.id,
          thickness: w.thickness,
          tStart: t0,
          tEnd: t1,
          wallLen: wLen,
          openings: Array.isArray(w.openings) ? w.openings : [],
        });
      }
    }
  }

  // Iteratively prune degree-1 dangling vertices (they cannot bound a closed region)
  let changed = true;
  while (changed) {
    changed = false;
    const deg = new Map<number, number>();
    for (const e of edgeMap.values()) {
      deg.set(e.u, (deg.get(e.u) || 0) + 1);
      deg.set(e.v, (deg.get(e.v) || 0) + 1);
    }
    for (const [key, e] of edgeMap.entries()) {
      if ((deg.get(e.u) || 0) < 2 || (deg.get(e.v) || 0) < 2) {
        edgeMap.delete(key);
        changed = true;
      }
    }
  }

  if (edgeMap.size < 3 || edgeMap.size > 600) return [];

  interface HalfEdge {
    id: string;
    from: number;
    to: number;
    angle: number;
    meta: EdgeMeta;
  }

  const adj = new Map<number, HalfEdge[]>();
  const allHalfEdges: HalfEdge[] = [];

  for (const meta of edgeMap.values()) {
    const pu = vertices[meta.u];
    const pv = vertices[meta.v];
    const he1: HalfEdge = {
      id: `${meta.u}->${meta.v}`,
      from: meta.u,
      to: meta.v,
      angle: Math.atan2(pv.y - pu.y, pv.x - pu.x),
      meta,
    };
    const he2: HalfEdge = {
      id: `${meta.v}->${meta.u}`,
      from: meta.v,
      to: meta.u,
      angle: Math.atan2(pu.y - pv.y, pu.x - pv.x),
      meta,
    };
    allHalfEdges.push(he1, he2);
    if (!adj.has(meta.u)) adj.set(meta.u, []);
    if (!adj.has(meta.v)) adj.set(meta.v, []);
    adj.get(meta.u)!.push(he1);
    adj.get(meta.v)!.push(he2);
  }

  for (const list of adj.values()) {
    list.sort((a, b) => a.angle - b.angle);
  }

  const visited = new Set<string>();
  const seenSignatures = new Set<string>();
  const rooms: DetectedRoomCandidate[] = [];

  for (const startHe of allHalfEdges) {
    if (visited.has(startHe.id)) continue;

    const cycle: HalfEdge[] = [];
    let curr: HalfEdge | undefined = startHe;
    let guard = 0;

    while (curr && !visited.has(curr.id) && guard < 200) {
      guard++;
      visited.add(curr.id);
      cycle.push(curr);

      const outgoing = adj.get(curr.to);
      if (!outgoing || outgoing.length === 0) {
        curr = undefined;
        break;
      }
      const revIdx = outgoing.findIndex((h) => h.to === curr!.from);
      if (revIdx < 0) {
        curr = undefined;
        break;
      }
      // Next clockwise edge from reverse = minimal left-hand (CCW) interior face
      const nextIdx = (revIdx - 1 + outgoing.length) % outgoing.length;
      curr = outgoing[nextIdx];
      if (curr.id === startHe.id) break;
    }

    if (!curr || curr.id !== startHe.id || cycle.length < 3) continue;

    const vertexIds = cycle.map((h) => h.from);
    const poly = vertexIds.map((id) => ({ x: roundCad(vertices[id].x), y: roundCad(vertices[id].y) }));
    const signedArea = polygonSignedArea(poly);
    // In Y-up coordinates, CCW bounded faces have positive signed area
    if (signedArea < 0.2) continue;

    const sig = [...vertexIds].sort((a, b) => a - b).join(',');
    if (seenSignatures.has(sig)) continue;
    seenSignatures.add(sig);

    let perim = 0;
    let weightedHalfT = 0;
    const wallIdSet = new Set<string>();
    const openingIdSet = new Set<string>();

    for (const he of cycle) {
      const segLen = dist(vertices[he.from], vertices[he.to]);
      perim += segLen;
      weightedHalfT += segLen * (he.meta.thickness / 2);
      wallIdSet.add(he.meta.wallId);
      const minDist = he.meta.tStart * he.meta.wallLen - 0.05;
      const maxDist = he.meta.tEnd * he.meta.wallLen + 0.05;
      for (const op of he.meta.openings) {
        if (op.offsetFromStart >= minDist && op.offsetFromStart <= maxDist) {
          openingIdSet.add(op.id);
        }
      }
    }

    const avgHalfT = perim > 0 ? weightedHalfT / perim : 0.075;
    const rawNetArea = signedArea - perim * avgHalfT + 4 * avgHalfT * avgHalfT;
    const netArea = roundCad2(Math.max(0.05, Math.min(signedArea, rawNetArea)));
    const netPerim = roundCad2(Math.max(0.4, perim - 8 * avgHalfT));
    const labelPt = polygonLabelPoint(poly);

    rooms.push({
      polygon: poly,
      grossArea: roundCad2(signedArea),
      area: netArea,
      perimeter: netPerim,
      wallIds: Array.from(wallIdSet),
      openingIds: Array.from(openingIdSet),
      labelX: labelPt.x,
      labelY: labelPt.y,
      signature: sig,
    });
  }

  rooms.sort((a, b) => a.grossArea - b.grossArea);
  return rooms;
}

export function detectEnclosedRoomAtPoint(
  pt: CadPoint,
  walls: CadWall[]
): DetectedRoomCandidate | null {
  const candidates = detectAllClosedRooms(walls);
  for (const cand of candidates) {
    if (pointInPolygon(pt, cand.polygon)) {
      return cand;
    }
  }
  return null;
}

export function nextRoomCode(existingRooms: CadRoom[]): string {
  let maxNum = 0;
  for (const r of existingRooms ?? []) {
    const m = (r?.code || '').match(/(\d+)/);
    if (m) {
      const n = parseInt(m[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }
  const next = maxNum + 1;
  return `فراغ ${String(next).padStart(2, '0')}`;
}

export function computePlanBounds(plan: CadFloorPlan): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const include = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  if (!plan || typeof plan !== 'object') return null;

  for (const w of plan.walls ?? []) {
    if (!w) continue;
    const pad = (w.thickness || 0.2) / 2;
    include(w.x1 - pad, w.y1 - pad);
    include(w.x1 + pad, w.y1 + pad);
    include(w.x2 - pad, w.y2 - pad);
    include(w.x2 + pad, w.y2 + pad);
    for (const op of w.openings ?? []) {
      if (op && op.kind === 'door') {
        const len = wallLength(w);
        if (len > 0) {
          const cx = w.x1 + ((w.x2 - w.x1) * op.offsetFromStart) / len;
          const cy = w.y1 + ((w.y2 - w.y1) * op.offsetFromStart) / len;
          include(cx - op.width, cy - op.width);
          include(cx + op.width, cy + op.width);
        }
      }
    }
  }
  for (const c of plan.columns ?? []) {
    if (!c) continue;
    for (const pt of getColumnCorners(c)) include(pt.x, pt.y);
  }
  for (const r of plan.rooms ?? []) {
    if (!r) continue;
    for (const pt of r.polygon ?? []) if (pt) include(pt.x, pt.y);
  }
  for (const d of plan.dimensions ?? []) {
    if (!d) continue;
    const len = Math.hypot(d.x2 - d.x1, d.y2 - d.y1) || 1;
    const nx = -(d.y2 - d.y1) / len;
    const ny = (d.x2 - d.x1) / len;
    include(d.x1, d.y1);
    include(d.x2, d.y2);
    include(d.x1 + nx * d.offset, d.y1 + ny * d.offset);
    include(d.x2 + nx * d.offset, d.y2 + ny * d.offset);
  }
  for (const s of plan.sketchLines ?? []) {
    if (!s) continue;
    include(s.x1, s.y1);
    include(s.x2, s.y2);
  }
  for (const r of plan.rectangles ?? []) {
    if (!r) continue;
    include(r.x, r.y);
    include(r.x + r.width, r.y + r.height);
  }
  for (const c of plan.circles ?? []) {
    if (!c) continue;
    include(c.cx - c.radius, c.cy - c.radius);
    include(c.cx + c.radius, c.cy + c.radius);
  }

  if (!Number.isFinite(minX)) return null;
  return { minX, minY, maxX, maxY };
}

export function cloneCadFloorPlanWithNewIds(rawPlan: CadFloorPlan): CadFloorPlan {
  const plan = sanitizeCadFloorPlan(rawPlan);
  const wallIdMap = new Map<string, string>();
  const openingIdMap = new Map<string, string>();

  const walls: CadWall[] = plan.walls.map((w) => {
    const newWId = createCadId('wall');
    wallIdMap.set(w.id, newWId);
    const openings: CadOpening[] = w.openings.map((op) => {
      const newOId = createCadId('op');
      openingIdMap.set(op.id, newOId);
      return { ...op, id: newOId };
    });
    return { ...w, id: newWId, openings };
  });

  const columns: CadColumn[] = plan.columns.map((c) => ({
    ...c,
    id: createCadId('col'),
  }));

  const rooms: CadRoom[] = plan.rooms.map((r) => ({
    ...r,
    id: createCadId('room'),
    polygon: r.polygon.map((p) => ({ x: p.x, y: p.y })),
    wallIds: r.wallIds.map((id) => wallIdMap.get(id) ?? id),
    openingIds: r.openingIds.map((id) => openingIdMap.get(id) ?? id),
  }));

  const dimensions = plan.dimensions.map((d) => ({
    ...d,
    id: createCadId('dim'),
  }));

  const sketchLines = plan.sketchLines.map((s) => ({
    ...s,
    id: createCadId('line'),
  }));

  const rectangles: CadRectangle[] = (plan.rectangles ?? []).map((r) => ({
    ...r,
    id: createCadId('rect'),
  }));

  const circles: CadCircle[] = (plan.circles ?? []).map((c) => ({
    ...c,
    id: createCadId('circ'),
  }));

  return {
    walls,
    columns,
    rooms,
    dimensions,
    sketchLines,
    rectangles,
    circles,
    includeInBoq: plan.includeInBoq ?? true,
    updatedAt: new Date().toISOString(),
  };
}

export function formatFloorMatchLabel(floor: Pick<Floor, 'matchInfo'>): string {
  if (!floor.matchInfo) return '';
  const src = (floor.matchInfo.sourceFloorName || '').trim() || 'الطابق المرجعي';
  return floor.matchInfo.isModified
    ? `مطابق لـ ${src} مع تعديلات`
    : `مطابق لـ ${src}`;
}

export function getFloorHeight(floor?: Pick<Floor, 'height'> | null): number {
  const h = floor?.height;
  return typeof h === 'number' && Number.isFinite(h) && h > 0 ? h : DEFAULT_FLOOR_HEIGHT_M;
}

export function markFloorModified(floor: Floor): Floor {
  if (!floor.matchInfo || floor.matchInfo.isModified) return floor;
  return {
    ...floor,
    matchInfo: {
      ...floor.matchInfo,
      isModified: true,
    },
  };
}

export function cloneFloorToTarget(
  source: Floor,
  target: Floor,
  options: { copySpaces?: boolean; copyCad?: boolean } = {}
): Floor {
  const { copySpaces = true, copyCad = true } = options;
  const nextCad =
    copyCad && source.cadPlan ? cloneCadFloorPlanWithNewIds(source.cadPlan) : target.cadPlan;
  const spaceIdMap = new Map<string, string>();
  const entryIdMap = new Map<string, string>();
  const nextSpaces = copySpaces
    ? (source.spaces ?? []).map((sp) => {
        const newSpaceId = createCadId('sp');
        spaceIdMap.set(sp.id, newSpaceId);
        return {
          ...sp,
          id: newSpaceId,
          subRooms: (sp.subRooms ?? []).map((sr) => ({ ...sr, id: createCadId('sr') })),
          doors: (sp.doors ?? []).map((d) => {
            const newId = createCadId('dr');
            entryIdMap.set(d.id, newId);
            return { ...d, id: newId };
          }),
          windows: (sp.windows ?? []).map((w) => {
            const newId = createCadId('wn');
            entryIdMap.set(w.id, newId);
            return { ...w, id: newId };
          }),
          customItems: (sp.customItems ?? []).map((ci) => ({ ...ci, id: createCadId('ci') })),
          prefabSelections: sp.prefabSelections
            ? sp.prefabSelections.map((ps) => ({ ...ps }))
            : undefined,
          photos: [],
        };
      })
    : target.spaces;

  const nextAutoLayout =
    copyCad && copySpaces && source.autoLayout
      ? cloneAutoLayoutWithIdMap(source.autoLayout, spaceIdMap, entryIdMap)
      : target.autoLayout;

  return {
    ...target,
    height: getFloorHeight(source),
    cadPlan: nextCad,
    autoLayout: nextAutoLayout,
    spaces: nextSpaces,
    matchInfo: {
      sourceFloorId: source.id,
      sourceFloorName: source.name,
      isModified: false,
      matchedAt: new Date().toISOString(),
    },
  };
}

// =============================================================================
// Smart Wall Joining, Auto-Healing, Splitting, Room Sync & Miter Join Geometry
// =============================================================================

export interface WallJoinHint {
  point: CadPoint;
  kind: 'corner' | 'tee' | 'merge';
  label: string;
}

const JOIN_HINT_LABELS: Record<WallJoinHint['kind'], string> = {
  corner: 'دمج زاوية',
  tee: 'دمج تقاطع T',
  merge: 'دمج امتداد',
};

/**
 * Inspects whether placing a wall endpoint at `pt` will auto-join or merge with an existing wall.
 */
export function detectWallJoinHint(
  pt: CadPoint,
  walls: CadWall[],
  options?: { fromPoint?: CadPoint | null; thickness?: number; excludeWallIds?: Set<string> }
): WallJoinHint | null {
  if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y) || !Array.isArray(walls)) return null;
  const from = options?.fromPoint ?? null;
  const thickness = options?.thickness;
  const exclude = options?.excludeWallIds;
  const dirLen = from ? Math.hypot(pt.x - from.x, pt.y - from.y) : 0;
  const dux = dirLen > 1e-4 ? (pt.x - from!.x) / dirLen : 0;
  const duy = dirLen > 1e-4 ? (pt.y - from!.y) / dirLen : 0;

  // 1. Endpoint match (corner or collinear merge)
  for (const w of walls) {
    if (exclude?.has(w.id)) continue;
    const tol = Math.max(0.06, ((thickness ?? w.thickness) + w.thickness) * 0.3);
    const d1 = Math.hypot(pt.x - w.x1, pt.y - w.y1);
    const d2 = Math.hypot(pt.x - w.x2, pt.y - w.y2);
    if (d1 <= tol || d2 <= tol) {
      const anchor = d1 <= d2 ? { x: w.x1, y: w.y1 } : { x: w.x2, y: w.y2 };
      const wLen = wallLength(w);
      if (
        dirLen > 0.05 &&
        wLen > 0.04 &&
        (thickness === undefined || Math.abs(thickness - w.thickness) <= 0.002)
      ) {
        const wux = (w.x2 - w.x1) / wLen;
        const wuy = (w.y2 - w.y1) / wLen;
        if (Math.abs(dux * wuy - duy * wux) <= 0.052) {
          return { point: anchor, kind: 'merge', label: JOIN_HINT_LABELS.merge };
        }
      }
      return { point: anchor, kind: 'corner', label: JOIN_HINT_LABELS.corner };
    }
  }

  // 2. Interior T-junction match
  for (const w of walls) {
    if (exclude?.has(w.id)) continue;
    const wLen = wallLength(w);
    if (wLen < 0.08) continue;
    const tol = Math.max(0.06, w.thickness * 0.55);
    const proj = projectPointOnSegment(pt, { x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 });
    if (proj.distance <= tol && proj.t * wLen >= 0.04 && (1 - proj.t) * wLen >= 0.04) {
      return {
        point: { x: roundCad(proj.point.x), y: roundCad(proj.point.y) },
        kind: 'tee',
        label: JOIN_HINT_LABELS.tee,
      };
    }
  }

  return null;
}

export interface MergeWallsOptions {
  /** Only actively weld endpoints of these walls (prevents nudging untouched walls) */
  activeWallIds?: Set<string> | string[];
  weldTol?: number;
  collinearTol?: number;
  trimOvershootTol?: number;
}

export interface MergeWallsResult {
  walls: CadWall[];
  mergedCount: number;
  weldedCount: number;
  removedCount: number;
  idMap: Map<string, string>;
}

function shiftAndClampWallOpenings(
  wall: CadWall,
  oldX1: number,
  oldY1: number,
  oldUx: number,
  oldUy: number
): CadOpening[] {
  const openings = Array.isArray(wall.openings) ? wall.openings : [];
  const newLen = wallLength(wall);
  if (!Number.isFinite(newLen) || newLen < 0.04 || openings.length === 0) {
    return openings.map((o) => ({ ...o }));
  }
  const nux = (wall.x2 - wall.x1) / newLen;
  const nuy = (wall.y2 - wall.y1) / newLen;
  return openings
    .filter((op) => Number.isFinite(op.width) && Number.isFinite(op.offsetFromStart) && op.width > 0)
    .map((op) => {
      const cx = oldX1 + oldUx * op.offsetFromStart;
      const cy = oldY1 + oldUy * op.offsetFromStart;
      const proj = (cx - wall.x1) * nux + (cy - wall.y1) * nuy;
      const safeW = Math.min(op.width, Math.max(0.25, newLen - 0.04));
      const minOff = safeW / 2 + 0.02;
      const maxOff = Math.max(minOff, newLen - safeW / 2 - 0.02);
      const off = Math.max(minOff, Math.min(maxOff, proj));
      return { ...op, width: roundCad2(safeW), offsetFromStart: roundCad(off) };
    })
    .filter((op) => op.width >= 0.25 && newLen >= op.width + 0.04);
}

/**
 * Automatically heals near-touching L-corners and T-junctions, trims tiny overshoots,
 * and merges collinear touching/overlapping walls of matching thickness/height/color
 * while faithfully remapping (and flipping if anti-parallel) all doors and windows.
 */
export function mergeAndHealWalls(
  inputWalls: CadWall[],
  options?: MergeWallsOptions
): MergeWallsResult {
  const activeSet =
    options?.activeWallIds instanceof Set
      ? options.activeWallIds
      : Array.isArray(options?.activeWallIds)
        ? new Set(options.activeWallIds)
        : null;
  const hasActiveFilter = activeSet !== null && activeSet.size > 0;
  const weldTol = options?.weldTol ?? (hasActiveFilter ? 0.08 : 0.035);
  const collinearTol = options?.collinearTol ?? 0.045;
  const trimOvershootTol = options?.trimOvershootTol ?? (hasActiveFilter ? 0.08 : 0.03);

  const idMap = new Map<string, string>();
  const recordRedirect = (fromId: string, toId: string) => {
    idMap.set(fromId, toId);
    for (const [k, v] of idMap.entries()) {
      if (v === fromId) idMap.set(k, toId);
    }
  };

  const safeInput = Array.isArray(inputWalls) ? inputWalls : [];
  let list: CadWall[] = safeInput
    .filter(
      (w) =>
        w &&
        Number.isFinite(w.x1) &&
        Number.isFinite(w.y1) &&
        Number.isFinite(w.x2) &&
        Number.isFinite(w.y2) &&
        wallLength(w) >= 0.04
    )
    .map((w) => ({
      ...w,
      x1: roundCad(w.x1),
      y1: roundCad(w.y1),
      x2: roundCad(w.x2),
      y2: roundCad(w.y2),
      thickness: safeWallThickness(w.thickness),
      height: Math.max(0.2, Math.min(50, safeNum(w.height, DEFAULT_FLOOR_HEIGHT_M))),
      openings: Array.isArray(w.openings) ? w.openings.map((o) => ({ ...o })) : [],
    }));
  const initialCount = safeInput.length;
  let removedCount = initialCount - list.length;
  let weldedCount = 0;
  let mergedCount = 0;

  // Helper to weld one wall's endpoint against all other walls
  const weldEndpoint = (idx: number, isStart: boolean, tolOverride?: number) => {
    const w = list[idx];
    const wLen = wallLength(w);
    if (wLen < 0.04) return;
    const oldX1 = w.x1;
    const oldY1 = w.y1;
    const oldUx = (w.x2 - w.x1) / wLen;
    const oldUy = (w.y2 - w.y1) / wLen;
    const px = isStart ? w.x1 : w.x2;
    const py = isStart ? w.y1 : w.y2;
    const ox = isStart ? w.x2 : w.x1;
    const oy = isStart ? w.y2 : w.y1;
    const baseTol = tolOverride ?? weldTol;

    // 1. Prefer snapping to an existing wall endpoint
    let bestPt: CadPoint | null = null;
    let bestD = Infinity;
    for (let j = 0; j < list.length; j++) {
      if (j === idx) continue;
      const o = list[j];
      const epTol = Math.max(baseTol, (w.thickness + o.thickness) * 0.35);
      const d1 = Math.hypot(px - o.x1, py - o.y1);
      if (d1 <= epTol && d1 < bestD && Math.hypot(o.x1 - ox, o.y1 - oy) >= 0.05) {
        bestD = d1;
        bestPt = { x: o.x1, y: o.y1 };
      }
      const d2 = Math.hypot(px - o.x2, py - o.y2);
      if (d2 <= epTol && d2 < bestD && Math.hypot(o.x2 - ox, o.y2 - oy) >= 0.05) {
        bestD = d2;
        bestPt = { x: o.x2, y: o.y2 };
      }
    }

    // 2. Otherwise snap onto a non-parallel wall's interior (T-junction)
    if (!bestPt) {
      for (let j = 0; j < list.length; j++) {
        if (j === idx) continue;
        const o = list[j];
        const oLen = wallLength(o);
        if (oLen < 0.08) continue;
        const oux = (o.x2 - o.x1) / oLen;
        const ouy = (o.y2 - o.y1) / oLen;
        if (Math.abs(oldUx * ouy - oldUy * oux) < 0.14) continue; // nearly parallel -> handled by collinear merge
        const tTol = Math.max(baseTol, o.thickness * 0.52);
        const proj = projectPointOnSegment({ x: px, y: py }, { x: o.x1, y: o.y1 }, { x: o.x2, y: o.y2 });
        if (
          proj.distance <= tTol &&
          proj.distance < bestD &&
          proj.t * oLen >= 0.03 &&
          (1 - proj.t) * oLen >= 0.03 &&
          Math.hypot(proj.point.x - ox, proj.point.y - oy) >= 0.05
        ) {
          bestD = proj.distance;
          bestPt = { x: roundCad(proj.point.x), y: roundCad(proj.point.y) };
        }
      }
    }

    if (bestPt && bestD > 1e-4) {
      if (isStart) {
        w.x1 = bestPt.x;
        w.y1 = bestPt.y;
      } else {
        w.x2 = bestPt.x;
        w.y2 = bestPt.y;
      }
      if (w.openings.length > 0) {
        w.openings = shiftAndClampWallOpenings(w, oldX1, oldY1, oldUx, oldUy);
      }
      weldedCount++;
    }
  };

  // Phase 1: Weld active walls (or all walls in conservative full-plan pass)
  for (let i = 0; i < list.length; i++) {
    if (hasActiveFilter && !activeSet!.has(list[i].id)) continue;
    weldEndpoint(i, true);
    weldEndpoint(i, false);
  }

  // Phase 1b: If an active wall passes right past an existing free wall endpoint, snap that endpoint onto it
  if (hasActiveFilter) {
    for (let i = 0; i < list.length; i++) {
      if (activeSet!.has(list[i].id)) continue;
      const o = list[i];
      const oLen = wallLength(o);
      if (oLen < 0.05) continue;
      const oux = (o.x2 - o.x1) / oLen;
      const ouy = (o.y2 - o.y1) / oLen;
      for (const isStart of [true, false]) {
        const px = isStart ? o.x1 : o.x2;
        const py = isStart ? o.y1 : o.y2;
        const ox = isStart ? o.x2 : o.x1;
        const oy = isStart ? o.y2 : o.y1;
        // Skip if already touching another existing wall
        const alreadyJoined = list.some((other, k) => {
          if (k === i || activeSet!.has(other.id)) return false;
          return (
            Math.hypot(px - other.x1, py - other.y1) <= 0.02 ||
            Math.hypot(px - other.x2, py - other.y2) <= 0.02
          );
        });
        if (alreadyJoined) continue;
        for (const aw of list) {
          if (!activeSet!.has(aw.id)) continue;
          const aLen = wallLength(aw);
          if (aLen < 0.06) continue;
          const aux = (aw.x2 - aw.x1) / aLen;
          const auy = (aw.y2 - aw.y1) / aLen;
          if (Math.abs(oux * auy - ouy * aux) < 0.14) continue;
          const proj = projectPointOnSegment({ x: px, y: py }, { x: aw.x1, y: aw.y1 }, { x: aw.x2, y: aw.y2 });
          const tol = Math.max(0.05, aw.thickness * 0.45);
          if (proj.distance <= tol && proj.distance > 1e-4 && Math.hypot(proj.point.x - ox, proj.point.y - oy) >= 0.05) {
            const oldX1 = o.x1;
            const oldY1 = o.y1;
            if (isStart) {
              o.x1 = roundCad(proj.point.x);
              o.y1 = roundCad(proj.point.y);
            } else {
              o.x2 = roundCad(proj.point.x);
              o.y2 = roundCad(proj.point.y);
            }
            if (o.openings.length > 0) {
              o.openings = shiftAndClampWallOpenings(o, oldX1, oldY1, oux, ouy);
            }
            weldedCount++;
            break;
          }
        }
      }
    }
  }

  // Phase 2: Trim tiny stub overshoots past an intersecting wall
  if (trimOvershootTol > 0) {
    for (let i = 0; i < list.length; i++) {
      const w = list[i];
      if (hasActiveFilter && !activeSet!.has(w.id)) continue;
      if (w.openings.length > 0) continue;
      const wLen = wallLength(w);
      if (wLen < trimOvershootTol * 2 + 0.1) continue;
      for (let j = 0; j < list.length; j++) {
        if (j === i) continue;
        const o = list[j];
        const hit = segmentIntersection(
          { x: w.x1, y: w.y1 },
          { x: w.x2, y: w.y2 },
          { x: o.x1, y: o.y1 },
          { x: o.x2, y: o.y2 },
          1e-5
        );
        if (!hit) continue;
        const dStart = hit.t * wLen;
        const dEnd = (1 - hit.t) * wLen;
        if (dStart > 1e-3 && dStart <= trimOvershootTol) {
          w.x1 = roundCad(hit.point.x);
          w.y1 = roundCad(hit.point.y);
          weldedCount++;
        } else if (dEnd > 1e-3 && dEnd <= trimOvershootTol) {
          w.x2 = roundCad(hit.point.x);
          w.y2 = roundCad(hit.point.y);
          weldedCount++;
        }
      }
    }
  }

  // Phase 3: Iteratively merge collinear touching or overlapping walls
  const sinAngleTol = 0.032; // ~1.83 degrees
  let mergedAny = true;
  let guard = 0;
  const maxGuard = Math.max(10, list.length * 3);

  while (mergedAny && guard < maxGuard) {
    mergedAny = false;
    guard++;

    outer: for (let i = 0; i < list.length; i++) {
      const a = list[i];
      const lenA = wallLength(a);
      if (lenA < 0.04) continue;
      const uxA = (a.x2 - a.x1) / lenA;
      const uyA = (a.y2 - a.y1) / lenA;
      const colorA = (a.color || '#e2e8f0').toLowerCase();

      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (Math.abs(a.thickness - b.thickness) > 0.002) continue;
        if (Math.abs((a.height || 0) - (b.height || 0)) > 0.03) continue;
        if ((b.color || '#e2e8f0').toLowerCase() !== colorA) continue;
        if ((a.includePlaster ?? true) !== (b.includePlaster ?? true)) continue;
        if ((a.includePaint ?? true) !== (b.includePaint ?? true)) continue;

        const lenB = wallLength(b);
        if (lenB < 0.04) continue;
        const uxB = (b.x2 - b.x1) / lenB;
        const uyB = (b.y2 - b.y1) / lenB;
        if (Math.abs(uxA * uyB - uyA * uxB) > sinAngleTol) continue;

        // Use longer wall as stable reference axis
        const ref = lenA >= lenB ? a : b;
        const ux = lenA >= lenB ? uxA : uxB;
        const uy = lenA >= lenB ? uyA : uyB;
        const nx = -uy;
        const ny = ux;
        const ox = ref.x1;
        const oy = ref.y1;

        const perpA1 = Math.abs((a.x1 - ox) * nx + (a.y1 - oy) * ny);
        const perpA2 = Math.abs((a.x2 - ox) * nx + (a.y2 - oy) * ny);
        const perpB1 = Math.abs((b.x1 - ox) * nx + (b.y1 - oy) * ny);
        const perpB2 = Math.abs((b.x2 - ox) * nx + (b.y2 - oy) * ny);
        if (Math.max(perpA1, perpA2, perpB1, perpB2) > collinearTol) continue;

        const tA1 = (a.x1 - ox) * ux + (a.y1 - oy) * uy;
        const tA2 = (a.x2 - ox) * ux + (a.y2 - oy) * uy;
        const tB1 = (b.x1 - ox) * ux + (b.y1 - oy) * uy;
        const tB2 = (b.x2 - ox) * ux + (b.y2 - oy) * uy;
        const aMin = Math.min(tA1, tA2);
        const aMax = Math.max(tA1, tA2);
        const bMin = Math.min(tB1, tB2);
        const bMax = Math.max(tB1, tB2);
        const gap = Math.max(aMin, bMin) - Math.min(aMax, bMax);
        if (gap > collinearTol) continue;

        const uMin = Math.min(aMin, bMin);
        const uMax = Math.max(aMax, bMax);
        const newLen = uMax - uMin;
        if (newLen < 0.04) continue;

        const nx1 = roundCad(ox + ux * uMin);
        const ny1 = roundCad(oy + uy * uMin);
        const nx2 = roundCad(ox + ux * uMax);
        const ny2 = roundCad(oy + uy * uMax);

        // Prefer keeping the older (non-active) wall's ID as survivor
        const aIsActive = Boolean(activeSet?.has(a.id));
        const bIsActive = Boolean(activeSet?.has(b.id));
        const survivor = aIsActive && !bIsActive ? b : a;
        const dropped = survivor === a ? b : a;

        const remapOpenings = (src: CadWall, sux: number, suy: number): CadOpening[] => {
          const flipped = sux * ux + suy * uy < 0;
          return (src.openings ?? [])
            .filter((op) => Number.isFinite(op.width) && Number.isFinite(op.offsetFromStart) && op.width > 0)
            .map((op) => {
              const cx = src.x1 + sux * op.offsetFromStart;
              const cy = src.y1 + suy * op.offsetFromStart;
              const off = (cx - nx1) * ux + (cy - ny1) * uy;
              const minOff = op.width / 2 + 0.02;
              const maxOff = Math.max(minOff, newLen - op.width / 2 - 0.02);
              const clampedOff = Math.max(minOff, Math.min(maxOff, off));
              return {
                ...op,
                offsetFromStart: roundCad(clampedOff),
                swingDir: flipped ? ((op.swingDir === -1 ? 1 : -1) as 1 | -1) : op.swingDir,
                hingeSide: flipped ? ((op.hingeSide === -1 ? 1 : -1) as 1 | -1) : op.hingeSide,
              };
            });
        };

        const combinedOps = [
          ...remapOpenings(survivor, survivor === a ? uxA : uxB, survivor === a ? uyA : uyB),
          ...remapOpenings(dropped, dropped === a ? uxA : uxB, dropped === a ? uyA : uyB),
        ].sort((o1, o2) => o1.offsetFromStart - o2.offsetFromStart);

        const dedupedOps: CadOpening[] = [];
        for (const op of combinedOps) {
          const overlaps = dedupedOps.some(
            (ex) =>
              Math.abs(ex.offsetFromStart - op.offsetFromStart) <
              Math.min(ex.width, op.width) * 0.45
          );
          if (!overlaps) dedupedOps.push(op);
        }

        const noteA = survivor.note?.trim() || '';
        const noteB = dropped.note?.trim() || '';
        const mergedNote =
          noteA && noteB && noteA !== noteB ? `${noteA} | ${noteB}` : noteA || noteB || undefined;

        list[i] = {
          ...survivor,
          x1: nx1,
          y1: ny1,
          x2: nx2,
          y2: ny2,
          lineWeight: Math.max(survivor.lineWeight || 2, dropped.lineWeight || 2),
          openings: dedupedOps,
          note: mergedNote,
        };
        list.splice(j, 1);
        recordRedirect(dropped.id, survivor.id);
        mergedCount++;
        mergedAny = true;
        break outer;
      }
    }
  }

  const beforeFilter = list.length;
  list = list.filter((w) => wallLength(w) >= 0.04);
  removedCount += beforeFilter - list.length;

  return { walls: list, mergedCount, weldedCount, removedCount, idMap };
}

/**
 * Splits a wall at every intersecting wall T/X junction (or at its midpoint if none),
 * distributing all openings cleanly to the resulting segments.
 */
export function splitWallAtIntersectionsOrMidpoint(
  wallId: string,
  walls: CadWall[]
): CadWall[] | null {
  if (!Array.isArray(walls)) return null;
  const idx = walls.findIndex((w) => w && w.id === wallId);
  if (idx < 0) return null;
  const target = walls[idx];
  const len = wallLength(target);
  if (!Number.isFinite(len) || len < 0.25) return null;

  const ts: number[] = [];
  const margin = Math.max(0.08, target.thickness * 0.5);
  const a1 = { x: target.x1, y: target.y1 };
  const a2 = { x: target.x2, y: target.y2 };

  for (let i = 0; i < walls.length; i++) {
    if (i === idx) continue;
    const o = walls[i];
    const hit = segmentIntersection(a1, a2, { x: o.x1, y: o.y1 }, { x: o.x2, y: o.y2 }, 0.01);
    if (hit && hit.t * len > margin && (1 - hit.t) * len > margin) {
      ts.push(hit.t);
    }
    for (const ep of [
      { x: o.x1, y: o.y1 },
      { x: o.x2, y: o.y2 },
    ]) {
      const proj = projectPointOnSegment(ep, a1, a2);
      if (proj.distance <= 0.06 && proj.t * len > margin && (1 - proj.t) * len > margin) {
        ts.push(proj.t);
      }
    }
  }

  ts.sort((x, y) => x - y);
  const uniqueSplits: number[] = [];
  for (const t of ts) {
    if (uniqueSplits.length === 0 || (t - uniqueSplits[uniqueSplits.length - 1]) * len >= 0.1) {
      uniqueSplits.push(t);
    }
  }
  if (uniqueSplits.length === 0) uniqueSplits.push(0.5);

  const knots = [0, ...uniqueSplits, 1];
  const pieces: CadWall[] = [];
  for (let k = 0; k < knots.length - 1; k++) {
    const t0 = knots[k];
    const t1 = knots[k + 1];
    const startM = t0 * len;
    const endM = t1 * len;
    const pieceLen = endM - startM;
    if (pieceLen < 0.05) continue;
    const pieceOps = target.openings
      .filter((op) =>
        k === knots.length - 2
          ? op.offsetFromStart >= startM - 1e-4 && op.offsetFromStart <= endM + 1e-4
          : op.offsetFromStart >= startM - 1e-4 && op.offsetFromStart < endM - 1e-4
      )
      .map((op) => {
        const localOff = op.offsetFromStart - startM;
        const safeW = Math.min(op.width, Math.max(0.25, pieceLen - 0.04));
        return {
          ...op,
          width: roundCad2(safeW),
          offsetFromStart: roundCad(
            Math.max(safeW / 2 + 0.02, Math.min(pieceLen - safeW / 2 - 0.02, localOff))
          ),
        };
      })
      .filter((op) => pieceLen >= op.width + 0.04);

    pieces.push({
      ...target,
      id: k === 0 ? target.id : createCadId('wall'),
      x1: roundCad(target.x1 + (target.x2 - target.x1) * t0),
      y1: roundCad(target.y1 + (target.y2 - target.y1) * t0),
      x2: roundCad(target.x1 + (target.x2 - target.x1) * t1),
      y2: roundCad(target.y1 + (target.y2 - target.y1) * t1),
      openings: pieceOps,
    });
  }

  if (pieces.length < 2) return null;
  const next = [...walls];
  next.splice(idx, 1, ...pieces);
  return next;
}

/**
 * Keeps tagged rooms' polygons, areas, perimeters, and wall references in sync after
 * walls are stretched, moved, merged, or split. Never deletes a room if temporarily opened.
 */
export function syncRoomsToWalls(
  rooms: CadRoom[],
  walls: CadWall[],
  idMap?: Map<string, string>
): { rooms: CadRoom[]; candidates: DetectedRoomCandidate[] } {
  const safeRooms = Array.isArray(rooms) ? rooms : [];
  const safeWalls = Array.isArray(walls) ? walls : [];
  const candidates = detectAllClosedRooms(safeWalls);
  if (safeRooms.length === 0) return { rooms: safeRooms, candidates };

  const used = new Set<number>();
  const nextRooms = safeRooms.map((room) => {
    const remappedWallIds = idMap
      ? Array.from(new Set((room.wallIds ?? []).map((id) => idMap.get(id) ?? id)))
      : room.wallIds ?? [];

    // 1. Match smallest unused candidate containing the room's label point
    let matchIdx = -1;
    const lp = { x: room.labelX, y: room.labelY };
    for (let i = 0; i < candidates.length; i++) {
      if (used.has(i)) continue;
      if (pointInPolygon(lp, candidates[i].polygon)) {
        matchIdx = i;
        break;
      }
    }

    // 2. Fallback: nearest candidate centroid within 1.0m sharing >= 2 wallIds
    if (matchIdx < 0) {
      const wSet = new Set(remappedWallIds);
      let bestDist = 1.0;
      for (let i = 0; i < candidates.length; i++) {
        if (used.has(i)) continue;
        const c = candidates[i];
        const shared = c.wallIds.reduce((acc, id) => acc + (wSet.has(id) ? 1 : 0), 0);
        if (shared < 2) continue;
        const d = Math.hypot(c.labelX - room.labelX, c.labelY - room.labelY);
        if (d < bestDist) {
          bestDist = d;
          matchIdx = i;
        }
      }
    }

    if (matchIdx < 0) {
      return idMap ? { ...room, wallIds: remappedWallIds } : room;
    }

    used.add(matchIdx);
    const cand = candidates[matchIdx];
    return {
      ...room,
      polygon: cand.polygon,
      area: cand.area,
      perimeter: cand.perimeter,
      wallIds: cand.wallIds,
      openingIds: cand.openingIds,
      labelX: cand.labelX,
      labelY: cand.labelY,
    };
  });

  return { rooms: nextRooms, candidates };
}

export interface WallEndJoin {
  /** Corner point on the +n (left of x1->x2) face of the wall */
  left: CadPoint;
  /** Corner point on the -n (right of x1->x2) face of the wall */
  right: CadPoint;
  /** Whether to draw an exterior butt cap stroke across left->right */
  cap: boolean;
  /** True when joined to another wall (omit butt cap & include anchor P in core fill) */
  joined: boolean;
}

export interface WallJoinGeometry {
  ends: Map<string, { start: WallEndJoin; end: WallEndJoin }>;
  /** Small closed miter-cap polygons around each multi-wall vertex to seal any hairline AA seam */
  hubPolygons: Array<{ points: CadPoint[]; color: string }>;
}

function intersectInfiniteLines(
  p1x: number,
  p1y: number,
  d1x: number,
  d1y: number,
  p2x: number,
  p2y: number,
  d2x: number,
  d2y: number
): CadPoint | null {
  const denom = d1x * d2y - d1y * d2x;
  if (Math.abs(denom) < 0.03) return null;
  const rx = p2x - p1x;
  const ry = p2y - p1y;
  const t = (rx * d2y - ry * d2x) / denom;
  return { x: p1x + t * d1x, y: p1y + t * d1y };
}

const wallJoinCache = new WeakMap<CadWall[], WallJoinGeometry>();

/**
 * Computes exact architectural miter/L/T-junction corner points for every wall endpoint.
 * Cached per `walls` array reference so pan/zoom/draft renders incur zero recomputation.
 */
export function computeWallJoinGeometry(walls: CadWall[]): WallJoinGeometry {
  if (!Array.isArray(walls)) return { ends: new Map(), hubPolygons: [] };
  const cached = wallJoinCache.get(walls);
  if (cached) return cached;

  const ends = new Map<string, { start: WallEndJoin; end: WallEndJoin }>();
  const hubPolygons: Array<{ points: CadPoint[]; color: string }> = [];
  const JOIN_EPS = 0.055;

  const meta = walls
    .filter(
      (w) =>
        w &&
        Number.isFinite(w.x1) &&
        Number.isFinite(w.y1) &&
        Number.isFinite(w.x2) &&
        Number.isFinite(w.y2)
    )
    .map((w) => {
      const len = wallLength(w);
      const ux = len > 1e-5 ? (w.x2 - w.x1) / len : 1;
      const uy = len > 1e-5 ? (w.y2 - w.y1) / len : 0;
      return { w, len, ux, uy, nx: -uy, ny: ux, ht: (w.thickness || 0.2) * 0.5 };
    });

  // Group coincident wall endpoints into junction hubs for clean miter seam sealing
  const visitedHubs: Array<{ x: number; y: number }> = [];

  const solveEnd = (
    idx: number,
    isStart: boolean
  ): { join: WallEndJoin; miterPair?: [CadPoint, CadPoint]; hubPt?: CadPoint } => {
    const m = meta[idx];
    const px = isStart ? m.w.x1 : m.w.x2;
    const py = isStart ? m.w.y1 : m.w.y2;
    // Direction pointing INTO wall `m` away from endpoint P
    const inX = isStart ? m.ux : -m.ux;
    const inY = isStart ? m.uy : -m.uy;
    // CCW and CW normals relative to inDir
    const lnX = -inY;
    const lnY = inX;
    const rnX = inY;
    const rnY = -inX;

    const toWallLeftRight = (ccwPt: CadPoint, cwPt: CadPoint) =>
      isStart ? { left: ccwPt, right: cwPt } : { left: cwPt, right: ccwPt };

    const defaultCcw = { x: px + lnX * m.ht, y: py + lnY * m.ht };
    const defaultCw = { x: px + rnX * m.ht, y: py + rnY * m.ht };

    if (m.len < 0.01) {
      return { join: { ...toWallLeftRight(defaultCcw, defaultCw), cap: true, joined: false } };
    }

    interface Ray {
      dirX: number;
      dirY: number;
      ht: number;
      angle: number;
      isSelf: boolean;
      color: string;
    }

    const rays: Ray[] = [
      {
        dirX: inX,
        dirY: inY,
        ht: m.ht,
        angle: Math.atan2(inY, inX),
        isSelf: true,
        color: m.w.color,
      },
    ];

    let teeHost: (typeof meta)[number] | null = null;

    for (let j = 0; j < meta.length; j++) {
      if (j === idx) continue;
      const o = meta[j];
      if (o.len < 0.01) continue;
      const d1 = Math.hypot(px - o.w.x1, py - o.w.y1);
      const d2 = Math.hypot(px - o.w.x2, py - o.w.y2);
      const epTol = Math.max(JOIN_EPS, (m.ht + o.ht) * 0.45);
      if (d1 <= epTol || d2 <= epTol) {
        const dx = d1 <= d2 ? o.ux : -o.ux;
        const dy = d1 <= d2 ? o.uy : -o.uy;
        rays.push({ dirX: dx, dirY: dy, ht: o.ht, angle: Math.atan2(dy, dx), isSelf: false, color: o.w.color });
        continue;
      }
      // Interior T-junction check
      const tTol = Math.max(JOIN_EPS, o.ht * 1.05);
      const proj = projectPointOnSegment({ x: px, y: py }, { x: o.w.x1, y: o.w.y1 }, { x: o.w.x2, y: o.w.y2 });
      if (proj.distance <= tTol && proj.t * o.len >= 0.025 && (1 - proj.t) * o.len >= 0.025) {
        if (!teeHost) teeHost = o;
        rays.push(
          { dirX: o.ux, dirY: o.uy, ht: o.ht, angle: Math.atan2(o.uy, o.ux), isSelf: false, color: o.w.color },
          { dirX: -o.ux, dirY: -o.uy, ht: o.ht, angle: Math.atan2(-o.uy, -o.ux), isSelf: false, color: o.w.color }
        );
      }
    }

    if (rays.length === 1) {
      return { join: { ...toWallLeftRight(defaultCcw, defaultCw), cap: true, joined: false } };
    }

    // Pure interior T-junction (no shared endpoint, hits middle of a continuous wall)
    if (teeHost && rays.length === 3) {
      const maxShift = Math.max(m.ht, teeHost.ht) * 1.25;
      const clipToHostCenter = (sideX: number, sideY: number): CadPoint => {
        const hit = intersectInfiniteLines(
          px + sideX * m.ht,
          py + sideY * m.ht,
          inX,
          inY,
          teeHost!.w.x1,
          teeHost!.w.y1,
          teeHost!.ux,
          teeHost!.uy
        );
        if (!hit) return { x: px + sideX * m.ht, y: py + sideY * m.ht };
        const alongIn = (hit.x - px) * inX + (hit.y - py) * inY;
        if (alongIn < -maxShift || alongIn > Math.min(m.len * 0.45, maxShift)) {
          return { x: px + sideX * m.ht, y: py + sideY * m.ht };
        }
        return hit;
      };
      const ccwPt = clipToHostCenter(lnX, lnY);
      const cwPt = clipToHostCenter(rnX, rnY);
      return { join: { ...toWallLeftRight(ccwPt, cwPt), cap: false, joined: true } };
    }

    // Sort incident rays CCW around P
    rays.sort((a, b) => a.angle - b.angle);
    const selfIdx = rays.findIndex((r) => r.isSelf);
    const nbL = rays[(selfIdx + 1) % rays.length];
    const nbR = rays[(selfIdx - 1 + rays.length) % rays.length];

    const miterWith = (
      selfSideX: number,
      selfSideY: number,
      nb: Ray,
      nbSideX: number,
      nbSideY: number
    ): CadPoint => {
      const hit = intersectInfiniteLines(
        px + selfSideX * m.ht,
        py + selfSideY * m.ht,
        inX,
        inY,
        px + nbSideX * nb.ht,
        py + nbSideY * nb.ht,
        nb.dirX,
        nb.dirY
      );
      if (!hit) return { x: px + selfSideX * m.ht, y: py + selfSideY * m.ht };
      const limit = Math.max(m.ht, nb.ht) * 2.2;
      const d = Math.hypot(hit.x - px, hit.y - py);
      if (d > limit) {
        const s = limit / d;
        return { x: px + (hit.x - px) * s, y: py + (hit.y - py) * s };
      }
      const alongIn = (hit.x - px) * inX + (hit.y - py) * inY;
      if (alongIn > m.len * 0.48) {
        return { x: px + selfSideX * m.ht + inX * (m.len * 0.48), y: py + selfSideY * m.ht + inY * (m.len * 0.48) };
      }
      return hit;
    };

    // nbL's facing edge is its CW normal; nbR's facing edge is its CCW normal
    const ccwPt = miterWith(lnX, lnY, nbL, nbL.dirY, -nbL.dirX);
    const cwPt = miterWith(rnX, rnY, nbR, -nbR.dirY, nbR.dirX);

    // Emit one miter hub polygon per unique multi-wall vertex (eliminates sub-pixel seams & center gaps)
    if (!visitedHubs.some((h) => Math.hypot(h.x - px, h.y - py) <= 0.03)) {
      visitedHubs.push({ x: px, y: py });
      const hubPts: CadPoint[] = [];
      for (let k = 0; k < rays.length; k++) {
        const rA = rays[k];
        const rB = rays[(k + 1) % rays.length];
        const aLnX = -rA.dirY;
        const aLnY = rA.dirX;
        const bRnX = rB.dirY;
        const bRnY = -rB.dirX;
        const hit = intersectInfiniteLines(
          px + aLnX * rA.ht,
          py + aLnY * rA.ht,
          rA.dirX,
          rA.dirY,
          px + bRnX * rB.ht,
          py + bRnY * rB.ht,
          rB.dirX,
          rB.dirY
        );
        if (hit) {
          const lim = Math.max(rA.ht, rB.ht) * 2.2;
          const d = Math.hypot(hit.x - px, hit.y - py);
          hubPts.push(d > lim ? { x: px + ((hit.x - px) * lim) / d, y: py + ((hit.y - py) * lim) / d } : hit);
        } else {
          hubPts.push({ x: px + aLnX * Math.max(rA.ht, rB.ht), y: py + aLnY * Math.max(rA.ht, rB.ht) });
        }
      }
      if (hubPts.length >= 3) {
        hubPolygons.push({ points: hubPts, color: m.w.color });
      }
    }

    // If two walls are collinear with different thickness, cap the exposed step on the thicker wall
    const maxNbHt = rays.reduce((acc, r) => (r.isSelf ? acc : Math.max(acc, r.ht)), 0);
    const allCollinear = rays.every(
      (r) => r.isSelf || Math.abs(inX * r.dirY - inY * r.dirX) <= 0.035
    );
    const needStepCap = allCollinear && m.ht > maxNbHt + 0.002;

    return {
      join: { ...toWallLeftRight(ccwPt, cwPt), cap: needStepCap, joined: true },
    };
  };

  for (let i = 0; i < meta.length; i++) {
    const start = solveEnd(i, true).join;
    const end = solveEnd(i, false).join;
    ends.set(meta[i].w.id, { start, end });
  }

  const result: WallJoinGeometry = { ends, hubPolygons };
  wallJoinCache.set(walls, result);
  return result;
}
