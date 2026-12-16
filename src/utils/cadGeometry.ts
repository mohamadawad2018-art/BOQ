import type { Floor } from '../types/boq';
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

export function hasCadContent(plan?: CadFloorPlan | null): boolean {
  if (!plan) return false;
  return (
    plan.walls.length > 0 ||
    plan.columns.length > 0 ||
    plan.rooms.length > 0 ||
    plan.dimensions.length > 0 ||
    plan.sketchLines.length > 0 ||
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
}

export function findSnapPoint(
  worldPt: CadPoint,
  plan: CadFloorPlan,
  zoomPxPerM: number,
  settings: CadSnapSettings,
  options?: FindSnapOptions
): SnapResult | null {
  if (!settings.enabled) return null;
  const radius = Math.max(0.12, Math.min(0.75, 22 / Math.max(12, zoomPxPerM)));
  const excludeWallId = options?.excludeWallId;
  const fromPoint = options?.fromPoint ?? null;

  let best: SnapResult | null = null;
  let bestScore = Infinity;

  const consider = (pt: CadPoint, kind: SnapKind, priorityPenalty: number) => {
    const d = dist(worldPt, pt);
    if (d <= radius) {
      const score = d + priorityPenalty * radius;
      if (score < bestScore) {
        bestScore = score;
        best = {
          point: { x: roundCad(pt.x), y: roundCad(pt.y) },
          kind,
          label: SNAP_LABELS[kind],
        };
      }
    }
  };

  // Collect linear segments once for intersection / perpendicular / nearest checks
  const segments: Array<{ a: CadPoint; b: CadPoint }> = [];
  for (const w of plan.walls) {
    if (w.id === excludeWallId) continue;
    segments.push({ a: { x: w.x1, y: w.y1 }, b: { x: w.x2, y: w.y2 } });
  }
  for (const sl of plan.sketchLines) {
    segments.push({ a: { x: sl.x1, y: sl.y1 }, b: { x: sl.x2, y: sl.y2 } });
  }

  const rects = plan.rectangles ?? [];
  const circles = plan.circles ?? [];
  for (const r of rects) {
    const p0 = { x: r.x, y: r.y };
    const p1 = { x: r.x + r.width, y: r.y };
    const p2 = { x: r.x + r.width, y: r.y + r.height };
    const p3 = { x: r.x, y: r.y + r.height };
    segments.push({ a: p0, b: p1 }, { a: p1, b: p2 }, { a: p2, b: p3 }, { a: p3, b: p0 });
  }

  // 1. Center snaps (column, room, rectangle & circle centers)
  if (settings.center) {
    for (const col of plan.columns) {
      consider({ x: col.x, y: col.y }, 'center', 0.04);
    }
    for (const r of rects) {
      consider({ x: r.x + r.width / 2, y: r.y + r.height / 2 }, 'center', 0.04);
    }
    for (const c of circles) {
      consider({ x: c.cx, y: c.cy }, 'center', 0.04);
    }
    for (const r of plan.rooms) {
      consider({ x: r.labelX, y: r.labelY }, 'center', 0.08);
    }
  }

  // 2. Endpoint snaps (plus rectangle corners & circle quadrants)
  if (settings.endpoint) {
    for (const w of plan.walls) {
      if (w.id === excludeWallId) continue;
      consider({ x: w.x1, y: w.y1 }, 'endpoint', 0.0);
      consider({ x: w.x2, y: w.y2 }, 'endpoint', 0.0);
    }
    for (const sl of plan.sketchLines) {
      consider({ x: sl.x1, y: sl.y1 }, 'endpoint', 0.02);
      consider({ x: sl.x2, y: sl.y2 }, 'endpoint', 0.02);
    }
    for (const r of rects) {
      consider({ x: r.x, y: r.y }, 'endpoint', 0.02);
      consider({ x: r.x + r.width, y: r.y }, 'endpoint', 0.02);
      consider({ x: r.x + r.width, y: r.y + r.height }, 'endpoint', 0.02);
      consider({ x: r.x, y: r.y + r.height }, 'endpoint', 0.02);
    }
    for (const c of circles) {
      consider({ x: c.cx + c.radius, y: c.cy }, 'endpoint', 0.05);
      consider({ x: c.cx - c.radius, y: c.cy }, 'endpoint', 0.05);
      consider({ x: c.cx, y: c.cy + c.radius }, 'endpoint', 0.05);
      consider({ x: c.cx, y: c.cy - c.radius }, 'endpoint', 0.05);
    }
    for (const col of plan.columns) {
      for (const c of getColumnCorners(col)) {
        consider(c, 'endpoint', 0.05);
      }
    }
    for (const r of plan.rooms) {
      for (const v of r.polygon) {
        consider(v, 'endpoint', 0.08);
      }
    }
  }

  // 3. Midpoint snaps
  if (settings.midpoint) {
    for (const w of plan.walls) {
      if (w.id === excludeWallId) continue;
      consider({ x: (w.x1 + w.x2) / 2, y: (w.y1 + w.y2) / 2 }, 'midpoint', 0.1);
    }
    for (const sl of plan.sketchLines) {
      consider({ x: (sl.x1 + sl.x2) / 2, y: (sl.y1 + sl.y2) / 2 }, 'midpoint', 0.12);
    }
    for (const r of rects) {
      consider({ x: r.x + r.width / 2, y: r.y }, 'midpoint', 0.11);
      consider({ x: r.x + r.width / 2, y: r.y + r.height }, 'midpoint', 0.11);
      consider({ x: r.x, y: r.y + r.height / 2 }, 'midpoint', 0.11);
      consider({ x: r.x + r.width, y: r.y + r.height / 2 }, 'midpoint', 0.11);
    }
    for (const dm of plan.dimensions) {
      consider({ x: (dm.x1 + dm.x2) / 2, y: (dm.y1 + dm.y2) / 2 }, 'midpoint', 0.14);
    }
  }

  // 4. Intersection snaps (wall-wall, wall-sketch, sketch-sketch, rect edges)
  if (settings.intersection && segments.length >= 2) {
    for (let i = 0; i < segments.length; i++) {
      const s1 = segments[i];
      for (let j = i + 1; j < segments.length; j++) {
        const s2 = segments[j];
        const hit = segmentIntersection(s1.a, s1.b, s2.a, s2.b);
        if (hit) consider(hit.point, 'intersection', 0.03);
      }
    }
  }

  // 5. Perpendicular snap (from active start point onto any wall, sketch line, or rect edge)
  if (settings.perpendicular && fromPoint) {
    for (const seg of segments) {
      const dx = seg.b.x - seg.a.x;
      const dy = seg.b.y - seg.a.y;
      const lenSq = dx * dx + dy * dy;
      if (lenSq < 1e-8) continue;
      const rawT = ((fromPoint.x - seg.a.x) * dx + (fromPoint.y - seg.a.y) * dy) / lenSq;
      if (rawT < -0.001 || rawT > 1.001) continue;
      const t = Math.max(0, Math.min(1, rawT));
      const foot = { x: seg.a.x + t * dx, y: seg.a.y + t * dy };
      if (dist(fromPoint, foot) < 0.02) continue;
      consider(foot, 'perpendicular', 0.06);
    }
  }

  // 6. Nearest point along wall, sketch line, rect edge, or circle circumference
  if (settings.nearest) {
    for (const seg of segments) {
      const proj = projectPointOnSegment(worldPt, seg.a, seg.b);
      if (proj.t > 0.02 && proj.t < 0.98) {
        consider(proj.point, 'nearest', 0.3);
      }
    }
    for (const c of circles) {
      const dc = Math.hypot(worldPt.x - c.cx, worldPt.y - c.cy);
      if (dc > 1e-5 && c.radius > 1e-4) {
        consider(
          {
            x: c.cx + ((worldPt.x - c.cx) * c.radius) / dc,
            y: c.cy + ((worldPt.y - c.cy) * c.radius) / dc,
          },
          'nearest',
          0.28
        );
      }
    }
  }

  if (best) return best;

  // 7. Object Snap Tracking (OTRACK) — horizontal/vertical alignment guides
  if (settings.tracking) {
    const trackTol = Math.max(0.08, Math.min(0.45, 12 / Math.max(12, zoomPxPerM)));
    const anchors: CadPoint[] = [];
    for (const w of plan.walls) {
      if (w.id === excludeWallId) continue;
      anchors.push(
        { x: w.x1, y: w.y1 },
        { x: w.x2, y: w.y2 },
        { x: (w.x1 + w.x2) / 2, y: (w.y1 + w.y2) / 2 }
      );
    }
    for (const sl of plan.sketchLines) {
      anchors.push({ x: sl.x1, y: sl.y1 }, { x: sl.x2, y: sl.y2 });
    }
    for (const col of plan.columns) {
      anchors.push({ x: col.x, y: col.y });
    }
    for (const r of rects) {
      anchors.push(
        { x: r.x, y: r.y },
        { x: r.x + r.width, y: r.y },
        { x: r.x + r.width, y: r.y + r.height },
        { x: r.x, y: r.y + r.height },
        { x: r.x + r.width / 2, y: r.y + r.height / 2 }
      );
    }
    for (const c of circles) {
      anchors.push({ x: c.cx, y: c.cy });
    }

    let bestX: CadPoint | null = null;
    let bestXErr = Infinity;
    let bestXDist = Infinity;
    let bestY: CadPoint | null = null;
    let bestYErr = Infinity;
    let bestYDist = Infinity;

    for (const a of anchors) {
      if (fromPoint && dist(a, fromPoint) < 0.015) continue;
      const adx = Math.abs(a.x - worldPt.x);
      const ady = Math.abs(a.y - worldPt.y);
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
      const pt = { x: roundCad(bestX.x), y: roundCad(worldPt.y) };
      return {
        point: pt,
        kind: 'tracking',
        label: SNAP_LABELS.tracking,
        guides: [{ from: bestX, to: pt }],
      };
    }
    if (bestY) {
      const pt = { x: roundCad(worldPt.x), y: roundCad(bestY.y) };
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
  const validWalls = walls.filter((w) => wallLength(w) >= 0.15);
  if (validWalls.length < 3) return [];

  const MERGE_EPS = 0.04; // 4 cm tolerance so almost-touching corners still close cleanly
  const splitParams: number[][] = validWalls.map(() => [0, 1]);

  for (let i = 0; i < validWalls.length; i++) {
    const a = validWalls[i];
    const a1 = { x: a.x1, y: a.y1 };
    const a2 = { x: a.x2, y: a.y2 };
    for (let j = i + 1; j < validWalls.length; j++) {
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
          openings: w.openings,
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

  if (edgeMap.size < 3) return [];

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
  for (const r of existingRooms) {
    const m = r.code.match(/(\d+)/);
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

  for (const w of plan.walls) {
    const pad = w.thickness / 2;
    include(w.x1 - pad, w.y1 - pad);
    include(w.x1 + pad, w.y1 + pad);
    include(w.x2 - pad, w.y2 - pad);
    include(w.x2 + pad, w.y2 + pad);
    for (const op of w.openings) {
      if (op.kind === 'door') {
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
  for (const c of plan.columns) {
    for (const pt of getColumnCorners(c)) include(pt.x, pt.y);
  }
  for (const r of plan.rooms) {
    for (const pt of r.polygon) include(pt.x, pt.y);
  }
  for (const d of plan.dimensions) {
    const len = Math.hypot(d.x2 - d.x1, d.y2 - d.y1) || 1;
    const nx = -(d.y2 - d.y1) / len;
    const ny = (d.x2 - d.x1) / len;
    include(d.x1, d.y1);
    include(d.x2, d.y2);
    include(d.x1 + nx * d.offset, d.y1 + ny * d.offset);
    include(d.x2 + nx * d.offset, d.y2 + ny * d.offset);
  }
  for (const s of plan.sketchLines) {
    include(s.x1, s.y1);
    include(s.x2, s.y2);
  }
  for (const r of plan.rectangles ?? []) {
    include(r.x, r.y);
    include(r.x + r.width, r.y + r.height);
  }
  for (const c of plan.circles ?? []) {
    include(c.cx - c.radius, c.cy - c.radius);
    include(c.cx + c.radius, c.cy + c.radius);
  }

  if (!Number.isFinite(minX)) return null;
  return { minX, minY, maxX, maxY };
}

export function cloneCadFloorPlanWithNewIds(plan: CadFloorPlan): CadFloorPlan {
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
  const src = floor.matchInfo.sourceFloorName.trim() || 'الطابق المرجعي';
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
  const nextSpaces = copySpaces
    ? source.spaces.map((sp) => ({
        ...sp,
        id: createCadId('sp'),
        subRooms: sp.subRooms.map((sr) => ({ ...sr, id: createCadId('sr') })),
        doors: sp.doors.map((d) => ({ ...d, id: createCadId('dr') })),
        windows: sp.windows.map((w) => ({ ...w, id: createCadId('wn') })),
        customItems: sp.customItems.map((ci) => ({ ...ci, id: createCadId('ci') })),
        prefabSelections: sp.prefabSelections
          ? sp.prefabSelections.map((ps) => ({ ...ps }))
          : undefined,
        photos: [],
      }))
    : target.spaces;

  return {
    ...target,
    height: getFloorHeight(source),
    cadPlan: nextCad,
    spaces: nextSpaces,
    matchInfo: {
      sourceFloorId: source.id,
      sourceFloorName: source.name,
      isModified: false,
      matchedAt: new Date().toISOString(),
    },
  };
}
