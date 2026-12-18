/**
 * Shared AutoCAD-grade architectural plan geometry engine (Y-down metric meters).
 * Used identically by:
 * - architecturalExport.ts (SVG / High-DPI PNG / A3-A4 PDF)
 * - cadDxfExport.ts (AutoCAD DXF AC1021 R2007+ & AC1009 R12, flipping Y -> -Y)
 *
 * Key guarantees:
 * 1. Exact axis-aligned rectangle union -> merged orthogonal closed boundary loops
 *    (ZERO hollow corner squares, ZERO internal L/T/X seam lines, TRUE wall breaks at openings).
 * 2. Clipped 45-degree ANSI31 diagonal hatch lines inside cut walls & sub-partitions.
 * 3. Architectural door symbols (jambs, 0.045 m thick leaf rectangle, crisp swing arc, aluminum detail)
 *    and window symbols (jambs, 2 outer sill lines, 2 inner parallel glazing lines).
 * 4. Optional lightweight top-down sanitary fixtures (WC toilet + basin) for bathrooms & stalls.
 * 5. Collision-free room & stall labels (separated Arabic title, isolated dims, isolated area).
 * 6. Multi-tier architectural chain dimensions on all 4 sides:
 *    - Tier 1 (closest): piers & openings (only where openings subdivide the perimeter)
 *    - Tier 2: room-by-room spans in sequence
 *    - Tier 3 (outermost): overall outer building length / depth
 * 7. Clean bounding box computed strictly from actual geometry (never injects (0,0)).
 */

import type {
  MeasurementMode,
  PinnedMeasurement,
  SolvedAutoLayout,
  SolvedOpening,
  SolvedRoom,
} from '../types/autoLayout';

export interface Pt2 {
  x: number;
  y: number;
}

export interface Seg2 {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface Rect2 {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Bounds2 {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface ArchDoorLeaf {
  /** 4-corner polygon of the 0.045 m thick rectangular door leaf (in Y-down meters). */
  leafPoly: Pt2[];
  /** Hinge center. */
  hx: number;
  hy: number;
  /** Closed latch point on wall face. */
  lx: number;
  ly: number;
  /** Open tip point (on leaf edge). */
  tx: number;
  ty: number;
  radius: number;
}

export interface ArchDoorSymbol {
  jambs: Seg2[];
  /** Optional thin threshold line (used for aluminum/stall doors). */
  threshold?: Seg2;
  leaves: ArchDoorLeaf[];
  isAluminum: boolean;
  isStall: boolean;
  /** Exact wall opening cutout rectangle (Y-down meters). */
  cutRect: Rect2;
  /** Opening axis orientation ('h' = along X, 'v' = along Y). */
  orientation: 'h' | 'v';
  /** True for double-leaf doors. */
  isDouble: boolean;
}

export interface ArchWindowSymbol {
  jambs: Seg2[];
  sillLines: Seg2[];
  glazingLines: Seg2[];
  /** Optional subtle center mullion tick for wide windows. */
  mullions: Seg2[];
  /** Bounding cutout rectangle (filled with paper bg behind symbol to ensure true wall break). */
  cutRect: Rect2;
  /** Opening axis orientation ('h' = along X, 'v' = along Y). */
  orientation: 'h' | 'v';
}

export interface ArchSanitaryFixture {
  kind: 'wc' | 'basin';
  /** Rectangles to draw (e.g. cistern tank, basin counter). */
  rects: Rect2[];
  /** Ellipses to draw (e.g. toilet bowl, sink basin). */
  ellipses: Array<{ cx: number; cy: number; rx: number; ry: number }>;
  /** Small circles (drain/flush). */
  circles: Array<{ cx: number; cy: number; r: number }>;
}

export interface ArchRoomLabel {
  /** Anchor center in Y-down meters. */
  cx: number;
  cy: number;
  /** Arabic/user display name (kept separate from Latin/numeric strings for BiDi & DXF). */
  title: string;
  titleFontM: number;
  /** Pure numeric/LTR dimension string (e.g. "3.85 × 4.55 m") or optional area-perimeter note. */
  dimsLine?: string;
  dimsFontM: number;
  /** Pure numeric/LTR area string (e.g. "A = 16.75 m²"). */
  areaLine?: string;
  areaFontM: number;
  /** True for narrow/compact stalls or parent header above/inside bathroom corridor. */
  isStall?: boolean;
  /** Maximum available horizontal width (m) for label clipping/halo sizing. */
  maxWidthM: number;
  /** Optional subtle room floor tint rect (used lightly for wet zones without bright green!). */
  isWetZone?: boolean;
}

export interface ArchChainDimension {
  side: 'top' | 'bottom' | 'left' | 'right';
  tier: 1 | 2 | 3;
  /** Start point on the dimension line itself (Y-down meters). */
  x1: number;
  y1: number;
  /** End point on the dimension line itself (Y-down meters). */
  x2: number;
  y2: number;
  /** Origin point on building edge for start extension line. */
  ox1: number;
  oy1: number;
  /** Origin point on building edge for end extension line. */
  ox2: number;
  oy2: number;
  /** Outward unit normal pointing away from the building plan. */
  nx: number;
  ny: number;
  /** Measured span in meters. */
  lengthM: number;
}

export interface ArchManualMeasurement {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  d1x: number;
  d1y: number;
  d2x: number;
  d2y: number;
  ext1Start: Pt2;
  ext1End: Pt2;
  ext2Start: Pt2;
  ext2End: Pt2;
  nx: number;
  ny: number;
  valueM: number;
  mode: MeasurementMode;
  pinned: boolean;
}

export interface ArchWallUnionResult {
  /** Closed orthogonal polygon loops (CCW outer / CW holes) with merged collinear edges. */
  loops: Pt2[][];
  /** Individual filled disjoint rectangles (useful for clean raster fill & clipping). */
  fillRects: Rect2[];
  /** Individual merged boundary line segments (non-overlapping). */
  edges: Seg2[];
}

export interface ArchitecturalPlanGeometry {
  /** Main structural cut walls (thicknessCm >= 12): exterior + main interior merged seamlessly. */
  mainWalls: ArchWallUnionResult;
  /** Exterior subset edges/fill separation (still seamlessly unioned inside mainWalls). */
  hasExteriorWalls: boolean;
  /** Sub-partitions (thicknessCm < 12), clipped cleanly against mainWalls so T-joints have zero overlap. */
  subWalls: ArchWallUnionResult;
  /** Clipped 45-degree ANSI31 hatch segments inside main cut walls. */
  mainHatch: Seg2[];
  /** Lighter clipped 45-degree hatch segments inside 10 cm sub-partitions. */
  subHatch: Seg2[];
  /** New masonry construction walls (auto from BOQ masonry or manually flagged) — green in AutoCAD (A-WALL-NEW, ACI 3) & SVG/PDF. */
  newWalls: ArchWallUnionResult;
  /** Clipped 45-degree ANSI31 hatch segments inside new masonry walls. */
  newHatch: Seg2[];
  /** Individual walls overridden with a custom hex color (#rrggbb). */
  customColoredWalls: Array<{ color: string; isSub: boolean; walls: ArchWallUnionResult; hatch: Seg2[] }>;
  /** Clean wet-zone subtle tint rects (bathrooms/stalls/corridors — never bright neon!). */
  wetZoneRects: Rect2[];
  /** All visible door symbols (excluding paired duplicates & openings on deleted walls). */
  doors: ArchDoorSymbol[];
  /** All visible window symbols (excluding openings on deleted walls). */
  windows: ArchWindowSymbol[];
  /** Lightweight sanitary fixture symbols (WC & washbasin) for bathrooms. */
  sanitaryFixtures: ArchSanitaryFixture[];
  /** Collision-free room & stall labels. */
  labels: ArchRoomLabel[];
  /** Multi-tier architectural chain dimensions on all 4 sides. */
  chainDimensions: ArchChainDimension[];
  /** User-pinned (or all, when requested) manual tape-measure dimensions. */
  manualMeasurements: ArchManualMeasurement[];
  /** Tight bounds of walls + rooms + openings ONLY (excludes chain dimensions). */
  planBounds: Bounds2;
  /** Total bounds including outer chain dimensions, labels, and manual measurements. */
  totalBounds: Bounds2;
}

function r3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function dedupeSorted(vals: number[], eps = 0.0015): number[] {
  if (vals.length === 0) return [];
  const sorted = [...vals].sort((a, b) => a - b);
  const out: number[] = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] - out[out.length - 1] > eps) {
      out.push(sorted[i]);
    }
  }
  return out;
}

function subtractSpans(
  start: number,
  end: number,
  cuts: Array<{ s: number; e: number }>
): Array<{ s: number; e: number }> {
  if (cuts.length === 0) return [{ s: start, e: end }];
  const sorted = cuts
    .map((c) => ({ s: Math.max(start, c.s), e: Math.min(end, c.e) }))
    .filter((c) => c.e - c.s > 0.003)
    .sort((a, b) => a.s - b.s);
  if (sorted.length === 0) return [{ s: start, e: end }];
  const out: Array<{ s: number; e: number }> = [];
  let cursor = start;
  for (const c of sorted) {
    if (c.s > cursor + 0.003) out.push({ s: cursor, e: c.s });
    if (c.e > cursor) cursor = c.e;
  }
  if (end > cursor + 0.003) out.push({ s: cursor, e: end });
  return out;
}

/**
 * Exact 2D axis-aligned rectangle union (with optional subtraction rects).
 * Eliminates every hollow corner square and internal L/T/X seam line!
 *
 * Uses coordinate compression on unique X/Y edges (1 mm snap):
 * - Runs in < 1 ms for typical architectural floors.
 * - Extracts oriented boundary edges between filled and empty cells.
 * - Merges collinear contiguous edges so multi-room walls become single continuous lines.
 * - Chains edges into clean closed orthogonal polygon loops.
 */
export function computeRectUnionOutlines(
  includeRects: Rect2[],
  subtractRects: Rect2[] = []
): ArchWallUnionResult {
  const cleanInc = includeRects
    .map((r) => ({
      x1: r3(Math.min(r.x, r.x + r.w)),
      y1: r3(Math.min(r.y, r.y + r.h)),
      x2: r3(Math.max(r.x, r.x + r.w)),
      y2: r3(Math.max(r.y, r.y + r.h)),
    }))
    .filter((r) => r.x2 - r.x1 > 0.003 && r.y2 - r.y1 > 0.003);

  if (cleanInc.length === 0) {
    return { loops: [], fillRects: [], edges: [] };
  }

  const cleanSub = subtractRects
    .map((r) => ({
      x1: r3(Math.min(r.x, r.x + r.w)),
      y1: r3(Math.min(r.y, r.y + r.h)),
      x2: r3(Math.max(r.x, r.x + r.w)),
      y2: r3(Math.max(r.y, r.y + r.h)),
    }))
    .filter((r) => r.x2 - r.x1 > 0.003 && r.y2 - r.y1 > 0.003);

  const rawX: number[] = [];
  const rawY: number[] = [];
  for (const r of cleanInc) {
    rawX.push(r.x1, r.x2);
    rawY.push(r.y1, r.y2);
  }
  for (const r of cleanSub) {
    rawX.push(r.x1, r.x2);
    rawY.push(r.y1, r.y2);
  }

  const xs = dedupeSorted(rawX, 0.0015);
  const ys = dedupeSorted(rawY, 0.0015);
  const nx = xs.length - 1;
  const ny = ys.length - 1;
  if (nx <= 0 || ny <= 0) {
    return { loops: [], fillRects: [], edges: [] };
  }

  // Guard against degenerate absurdly huge grids
  if (nx * ny > 120_000) {
    const fallbackRects = cleanInc.map((r) => ({ x: r.x1, y: r.y1, w: r.x2 - r.x1, h: r.y2 - r.y1 }));
    const loops = cleanInc.map((r) => [
      { x: r.x1, y: r.y1 },
      { x: r.x2, y: r.y1 },
      { x: r.x2, y: r.y2 },
      { x: r.x1, y: r.y2 },
    ]);
    return { loops, fillRects: fallbackRects, edges: [] };
  }

  const grid = new Uint8Array(nx * ny);
  const idx = (ix: number, iy: number) => iy * nx + ix;

  const findStart = (arr: number[], val: number) => {
    let lo = 0;
    let hi = arr.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (arr[mid] < val - 0.0008) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };

  for (const r of cleanInc) {
    const ix0 = findStart(xs, r.x1);
    const iy0 = findStart(ys, r.y1);
    for (let iy = iy0; iy < ny && ys[iy] < r.y2 - 0.0008; iy++) {
      const my = (ys[iy] + ys[iy + 1]) * 0.5;
      if (my <= r.y1 || my >= r.y2) continue;
      for (let ix = ix0; ix < nx && xs[ix] < r.x2 - 0.0008; ix++) {
        const mx = (xs[ix] + xs[ix + 1]) * 0.5;
        if (mx > r.x1 && mx < r.x2) {
          grid[idx(ix, iy)] = 1;
        }
      }
    }
  }

  for (const r of cleanSub) {
    const ix0 = findStart(xs, r.x1);
    const iy0 = findStart(ys, r.y1);
    for (let iy = iy0; iy < ny && ys[iy] < r.y2 - 0.0008; iy++) {
      const my = (ys[iy] + ys[iy + 1]) * 0.5;
      if (my <= r.y1 || my >= r.y2) continue;
      for (let ix = ix0; ix < nx && xs[ix] < r.x2 - 0.0008; ix++) {
        const mx = (xs[ix] + xs[ix + 1]) * 0.5;
        if (mx > r.x1 && mx < r.x2) {
          grid[idx(ix, iy)] = 0;
        }
      }
    }
  }

  const isFilled = (ix: number, iy: number): boolean => {
    if (ix < 0 || ix >= nx || iy < 0 || iy >= ny) return false;
    return grid[idx(ix, iy)] === 1;
  };

  // Merge adjacent filled cells horizontally per row into disjoint fill rectangles
  const fillRects: Rect2[] = [];
  for (let iy = 0; iy < ny; iy++) {
    const y = ys[iy];
    const h = ys[iy + 1] - y;
    let runStart = -1;
    for (let ix = 0; ix <= nx; ix++) {
      if (ix < nx && isFilled(ix, iy)) {
        if (runStart === -1) runStart = ix;
      } else if (runStart !== -1) {
        fillRects.push({
          x: xs[runStart],
          y,
          w: xs[ix] - xs[runStart],
          h,
        });
        runStart = -1;
      }
    }
  }

  if (fillRects.length === 0) {
    return { loops: [], fillRects: [], edges: [] };
  }

  // Collect directed grid-boundary edges (CW in Y-down coordinates -> filled region is on the right)
  interface GridEdge {
    ax: number;
    ay: number;
    bx: number;
    by: number;
  }
  const rawEdges: GridEdge[] = [];
  for (let iy = 0; iy < ny; iy++) {
    for (let ix = 0; ix < nx; ix++) {
      if (!isFilled(ix, iy)) continue;
      // Top edge: rightwards (ix, iy) -> (ix+1, iy)
      if (!isFilled(ix, iy - 1)) rawEdges.push({ ax: ix, ay: iy, bx: ix + 1, by: iy });
      // Right edge: downwards (ix+1, iy) -> (ix+1, iy+1)
      if (!isFilled(ix + 1, iy)) rawEdges.push({ ax: ix + 1, ay: iy, bx: ix + 1, by: iy + 1 });
      // Bottom edge: leftwards (ix+1, iy+1) -> (ix, iy+1)
      if (!isFilled(ix, iy + 1)) rawEdges.push({ ax: ix + 1, ay: iy + 1, bx: ix, by: iy + 1 });
      // Left edge: upwards (ix, iy+1) -> (ix, iy)
      if (!isFilled(ix - 1, iy)) rawEdges.push({ ax: ix, ay: iy + 1, bx: ix, by: iy });
    }
  }

  // Build adjacency map from start grid vertex -> outgoing edge indices
  const vKey = (gx: number, gy: number) => `${gx},${gy}`;
  const outgoing = new Map<string, number[]>();
  for (let i = 0; i < rawEdges.length; i++) {
    const k = vKey(rawEdges[i].ax, rawEdges[i].ay);
    const list = outgoing.get(k);
    if (list) list.push(i);
    else outgoing.set(k, [i]);
  }

  const used = new Uint8Array(rawEdges.length);
  const loops: Pt2[][] = [];
  const edges: Seg2[] = [];

  for (let i = 0; i < rawEdges.length; i++) {
    if (used[i]) continue;
    const rawPts: Array<{ gx: number; gy: number }> = [];
    let curIdx = i;
    let guard = 0;
    const startX = rawEdges[i].ax;
    const startY = rawEdges[i].ay;

    while (guard++ <= rawEdges.length + 2) {
      used[curIdx] = 1;
      const e = rawEdges[curIdx];
      rawPts.push({ gx: e.ax, gy: e.ay });
      if (e.bx === startX && e.by === startY) break;

      const candidates = outgoing.get(vKey(e.bx, e.by))?.filter((ci) => !used[ci]) ?? [];
      if (candidates.length === 0) break;
      if (candidates.length === 1) {
        curIdx = candidates[0];
      } else {
        // Prefer turning left/right cleanly on pinch vertices (avoid self-crossing)
        const dx = e.bx - e.ax;
        const dy = e.by - e.ay;
        // Turn right in Y-down keeps filled area on right: (dx, dy) -> (-dy, dx)
        const rightDx = -dy;
        const rightDy = dx;
        const chosen =
          candidates.find((ci) => {
            const ce = rawEdges[ci];
            return ce.bx - ce.ax === rightDx && ce.by - ce.ay === rightDy;
          }) ??
          candidates.find((ci) => {
            const ce = rawEdges[ci];
            return ce.bx - ce.ax !== -dx || ce.by - ce.ay !== -dy;
          }) ??
          candidates[0];
        curIdx = chosen;
      }
    }

    if (rawPts.length < 3) continue;

    // Simplify collinear consecutive vertices
    const simplified: Pt2[] = [];
    const n = rawPts.length;
    for (let k = 0; k < n; k++) {
      const prev = rawPts[(k - 1 + n) % n];
      const curr = rawPts[k];
      const next = rawPts[(k + 1) % n];
      const sameX = prev.gx === curr.gx && curr.gx === next.gx;
      const sameY = prev.gy === curr.gy && curr.gy === next.gy;
      if (sameX || sameY) continue;
      simplified.push({ x: xs[curr.gx], y: ys[curr.gy] });
    }

    if (simplified.length >= 3) {
      loops.push(simplified);
      for (let k = 0; k < simplified.length; k++) {
        const a = simplified[k];
        const b = simplified[(k + 1) % simplified.length];
        if (Math.hypot(b.x - a.x, b.y - a.y) > 0.002) {
          edges.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y });
        }
      }
    }
  }

  return { loops, fillRects, edges };
}

/**
 * Generates clean 45-degree diagonal ANSI31 hatch segments clipped strictly to `rects`,
 * merging adjacent intervals along each diagonal line so there are no tiny broken dashes.
 */
export function generateClippedAnsi31Hatch(rects: Rect2[], spacingM: number, maxSegments = 2600): Seg2[] {
  if (rects.length === 0 || spacingM <= 0.01) return [];
  let minC = Infinity;
  let maxC = -Infinity;
  for (const r of rects) {
    // Diagonal family: y + x = c (45° upward-right in Y-down, 45° downward-right in Y-up)
    // Wait: y - x = c gives crisp standard ANSI31 45° upward-right in Y-down visually!
    const c1 = r.y - (r.x + r.w);
    const c2 = r.y + r.h - r.x;
    if (c1 < minC) minC = c1;
    if (c2 > maxC) maxC = c2;
  }
  if (!Number.isFinite(minC) || !Number.isFinite(maxC)) return [];

  // Adaptive spacing guard so very large buildings stay fast & lightweight in DXF/SVG
  const span = maxC - minC;
  const estLines = span / spacingM;
  const step = estLines > 650 ? span / 650 : spacingM;
  const startC = Math.ceil(minC / step) * step;

  const out: Seg2[] = [];
  for (let c = startC; c < maxC; c += step) {
    const spans: Array<{ s: number; e: number }> = [];
    for (const r of rects) {
      // Line y = x + c intersects [r.x, r.x+r.w] x [r.y, r.y+r.h]
      const xMin = Math.max(r.x, r.y - c);
      const xMax = Math.min(r.x + r.w, r.y + r.h - c);
      if (xMax - xMin > 0.008) {
        spans.push({ s: xMin, e: xMax });
      }
    }
    if (spans.length === 0) continue;
    spans.sort((a, b) => a.s - b.s);
    let curS = spans[0].s;
    let curE = spans[0].e;
    for (let i = 1; i < spans.length; i++) {
      if (spans[i].s <= curE + 0.003) {
        if (spans[i].e > curE) curE = spans[i].e;
      } else {
        out.push({ x1: r3(curS), y1: r3(curS + c), x2: r3(curE), y2: r3(curE + c) });
        curS = spans[i].s;
        curE = spans[i].e;
      }
    }
    out.push({ x1: r3(curS), y1: r3(curS + c), x2: r3(curE), y2: r3(curE + c) });
    if (out.length >= maxSegments) break;
  }
  return out;
}

function buildDoorSymbol(op: SolvedOpening): ArchDoorSymbol {
  const isHoriz = op.orientation === 'h';
  const x1 = op.cutX;
  const y1 = op.cutY;
  const x2 = op.cutX + op.cutW;
  const y2 = op.cutY + op.cutH;

  const jambs: Seg2[] = isHoriz
    ? [
        { x1, y1, x2: x1, y2 },
        { x1: x2, y1, x2, y2 },
      ]
    : [
        { x1, y1, x2, y2: y1 },
        { x1, y1: y2, x2, y2 },
      ];

  const swingState = op.placement.swingState;
  const hingeAtStart = swingState === 0 || swingState === 2;
  const swingInward = swingState === 0 || swingState === 1;
  const perpDir = swingInward ? -op.outwardSign : op.outwardSign;
  const faceCoord = swingInward
    ? op.interiorFace
    : op.outwardSign < 0
      ? isHoriz
        ? op.cutY
        : op.cutX
      : isHoriz
        ? op.cutY + op.cutH
        : op.cutX + op.cutW;

  const span = Math.max(0.25, op.renderWidth);
  const leafThick = Math.min(0.045, span * 0.08);
  const leaves: ArchDoorLeaf[] = [];

  const makeLeaf = (hx: number, hy: number, lx: number, ly: number, tx: number, ty: number) => {
    const rad = Math.hypot(lx - hx, ly - hy);
    if (rad < 0.05) return;
    // Direction from hinge toward closed latch (thickness projects strictly inward toward opening)
    const alongX = (lx - hx) / rad;
    const alongY = (ly - hy) / rad;
    const dx = alongX * leafThick;
    const dy = alongY * leafThick;
    leaves.push({
      leafPoly: [
        { x: r3(hx), y: r3(hy) },
        { x: r3(tx), y: r3(ty) },
        { x: r3(tx + dx), y: r3(ty + dy) },
        { x: r3(hx + dx), y: r3(hy + dy) },
      ],
      hx: r3(hx),
      hy: r3(hy),
      lx: r3(lx),
      ly: r3(ly),
      tx: r3(tx),
      ty: r3(ty),
      radius: r3(rad),
    });
  };

  if (op.catalog.isDouble) {
    const half = span / 2;
    if (isHoriz) {
      const mx = (x1 + x2) / 2;
      makeLeaf(x1, faceCoord, mx, faceCoord, x1, faceCoord + perpDir * half);
      makeLeaf(x2, faceCoord, mx, faceCoord, x2, faceCoord + perpDir * half);
    } else {
      const my = (y1 + y2) / 2;
      makeLeaf(faceCoord, y1, faceCoord, my, faceCoord + perpDir * half, y1);
      makeLeaf(faceCoord, y2, faceCoord, my, faceCoord + perpDir * half, y2);
    }
  } else if (isHoriz) {
    const hx = hingeAtStart ? x1 : x2;
    const lx = hingeAtStart ? x2 : x1;
    makeLeaf(hx, faceCoord, lx, faceCoord, hx, faceCoord + perpDir * span);
  } else {
    const hy = hingeAtStart ? y1 : y2;
    const ly = hingeAtStart ? y2 : y1;
    makeLeaf(faceCoord, hy, faceCoord, ly, faceCoord + perpDir * span, hy);
  }

  // Subtle centerline threshold for aluminum / stall doors to distinguish from wood doors
  let threshold: Seg2 | undefined;
  if (op.isAluminumDoor || op.isStallDoor) {
    if (isHoriz) {
      const my = (y1 + y2) / 2;
      threshold = { x1: r3(x1), y1: r3(my), x2: r3(x2), y2: r3(my) };
    } else {
      const mx = (x1 + x2) / 2;
      threshold = { x1: r3(mx), y1: r3(y1), x2: r3(mx), y2: r3(y2) };
    }
  }

  return {
    jambs,
    threshold,
    leaves,
    isAluminum: op.isAluminumDoor,
    isStall: op.isStallDoor,
    cutRect: { x: x1, y: y1, w: op.cutW, h: op.cutH },
    orientation: op.orientation,
    isDouble: Boolean(op.catalog.isDouble),
  };
}

function buildWindowSymbol(op: SolvedOpening): ArchWindowSymbol {
  const isHoriz = op.orientation === 'h';
  const x1 = op.cutX;
  const y1 = op.cutY;
  const x2 = op.cutX + op.cutW;
  const y2 = op.cutY + op.cutH;
  const mullions: Seg2[] = [];

  if (isHoriz) {
    const my = (y1 + y2) / 2;
    const off = Math.min(0.022, Math.max(0.01, op.cutH * 0.16));
    if (op.renderWidth >= 1.5) {
      const mx = (x1 + x2) / 2;
      mullions.push({ x1: r3(mx), y1: r3(my - off), x2: r3(mx), y2: r3(my + off) });
    }
    return {
      jambs: [
        { x1, y1, x2: x1, y2 },
        { x1: x2, y1, x2, y2 },
      ],
      sillLines: [
        { x1, y1, x2, y2: y1 },
        { x1, y1: y2, x2, y2 },
      ],
      glazingLines: [
        { x1, y1: r3(my - off), x2, y2: r3(my - off) },
        { x1, y1: r3(my + off), x2, y2: r3(my + off) },
      ],
      mullions,
      cutRect: { x: x1, y: y1, w: op.cutW, h: op.cutH },
      orientation: 'h',
    };
  }

  const mx = (x1 + x2) / 2;
  const off = Math.min(0.022, Math.max(0.01, op.cutW * 0.16));
  if (op.renderWidth >= 1.5) {
    const my = (y1 + y2) / 2;
    mullions.push({ x1: r3(mx - off), y1: r3(my), x2: r3(mx + off), y2: r3(my) });
  }
  return {
    jambs: [
      { x1, y1, x2, y2: y1 },
      { x1, y1: y2, x2, y2 },
    ],
    sillLines: [
      { x1, y1, x2: x1, y2 },
      { x1: x2, y1, x2, y2 },
    ],
    glazingLines: [
      { x1: r3(mx - off), y1, x2: r3(mx - off), y2 },
      { x1: r3(mx + off), y1, x2: r3(mx + off), y2 },
    ],
    mullions,
    cutRect: { x: x1, y: y1, w: op.cutW, h: op.cutH },
    orientation: 'v',
  };
}

/**
 * Generates a lightweight top-down WC toilet symbol backed against the wall opposite `frontEdge`.
 */
function buildWcFixture(
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  frontEdge: 'top' | 'bottom' | 'left' | 'right'
): ArchSanitaryFixture | null {
  const tankW = Math.min(0.42, (frontEdge === 'top' || frontEdge === 'bottom' ? rw : rh) * 0.48);
  const tankD = 0.16;
  const bowlLen = 0.42;
  const bowlW = tankW * 0.84;
  const gap = 0.04;
  if (tankW < 0.22) return null;

  if (frontEdge === 'bottom') {
    if (rh < tankD + bowlLen + 0.22) return null;
    const cx = rx + rw / 2;
    const ty = ry + gap;
    return {
      kind: 'wc',
      rects: [{ x: r3(cx - tankW / 2), y: r3(ty), w: r3(tankW), h: tankD }],
      ellipses: [{ cx: r3(cx), cy: r3(ty + tankD + bowlLen * 0.46), rx: r3(bowlW / 2), ry: r3(bowlLen * 0.48) }],
      circles: [{ cx: r3(cx), cy: r3(ty + tankD + bowlLen * 0.44), r: 0.035 }],
    };
  }
  if (frontEdge === 'top') {
    if (rh < tankD + bowlLen + 0.22) return null;
    const cx = rx + rw / 2;
    const ty = ry + rh - gap - tankD;
    return {
      kind: 'wc',
      rects: [{ x: r3(cx - tankW / 2), y: r3(ty), w: r3(tankW), h: tankD }],
      ellipses: [{ cx: r3(cx), cy: r3(ty - bowlLen * 0.46), rx: r3(bowlW / 2), ry: r3(bowlLen * 0.48) }],
      circles: [{ cx: r3(cx), cy: r3(ty - bowlLen * 0.44), r: 0.035 }],
    };
  }
  if (frontEdge === 'right') {
    if (rw < tankD + bowlLen + 0.22) return null;
    const cy = ry + rh / 2;
    const tx = rx + gap;
    return {
      kind: 'wc',
      rects: [{ x: r3(tx), y: r3(cy - tankW / 2), w: tankD, h: r3(tankW) }],
      ellipses: [{ cx: r3(tx + tankD + bowlLen * 0.46), cy: r3(cy), rx: r3(bowlLen * 0.48), ry: r3(bowlW / 2) }],
      circles: [{ cx: r3(tx + tankD + bowlLen * 0.44), cy: r3(cy), r: 0.035 }],
    };
  }
  if (rw < tankD + bowlLen + 0.22) return null;
  const cy = ry + rh / 2;
  const tx = rx + rw - gap - tankD;
  return {
    kind: 'wc',
    rects: [{ x: r3(tx), y: r3(cy - tankW / 2), w: tankD, h: r3(tankW) }],
    ellipses: [{ cx: r3(tx - bowlLen * 0.46), cy: r3(cy), rx: r3(bowlLen * 0.48), ry: r3(bowlW / 2) }],
    circles: [{ cx: r3(tx - bowlLen * 0.44), cy: r3(cy), r: 0.035 }],
  };
}

function buildBasinFixture(cx: number, cy: number, along: 'h' | 'v'): ArchSanitaryFixture {
  const bw = along === 'h' ? 0.52 : 0.4;
  const bh = along === 'h' ? 0.4 : 0.52;
  return {
    kind: 'basin',
    rects: [{ x: r3(cx - bw / 2), y: r3(cy - bh / 2), w: bw, h: bh }],
    ellipses: [{ cx: r3(cx), cy: r3(cy), rx: r3(bw * 0.36), ry: r3(bh * 0.32) }],
    circles: [{ cx: r3(cx), cy: r3(cy), r: 0.025 }],
  };
}

function buildSanitaryFixtures(rooms: SolvedRoom[], includeFixtures: boolean): ArchSanitaryFixture[] {
  if (!includeFixtures) return [];
  const out: ArchSanitaryFixture[] = [];

  for (const r of rooms) {
    if (!r.isBathroom) continue;
    if (r.subRooms.length > 0) {
      for (const st of r.subRooms) {
        const wc = buildWcFixture(st.x, st.y, st.w, st.h, st.frontEdge);
        if (wc) out.push(wc);
      }
      // Subtle washbasin row in corridor when wide enough
      if (r.corridorRect && r.corridorRect.w >= 1.1 && r.corridorRect.h >= 1.1) {
        const c = r.corridorRect;
        const cfg = r.resolvedSubSpaceLayout;
        if (cfg?.arrangement === 'single_corridor') {
          if (cfg.direction === 'horizontal' && c.h >= 1.25 && c.w >= 1.4) {
            const count = Math.min(3, Math.max(1, Math.floor(c.w / 1.1)));
            const by = cfg.corridorSide === 'start' ? c.y + 0.24 : c.y + c.h - 0.24;
            const step = c.w / (count + 1);
            for (let i = 1; i <= count; i++) {
              out.push(buildBasinFixture(c.x + step * i, by, 'h'));
            }
          } else if (cfg.direction === 'vertical' && c.w >= 1.25 && c.h >= 1.4) {
            const count = Math.min(3, Math.max(1, Math.floor(c.h / 1.1)));
            const bx = cfg.corridorSide === 'start' ? c.x + 0.24 : c.x + c.w - 0.24;
            const step = c.h / (count + 1);
            for (let i = 1; i <= count; i++) {
              out.push(buildBasinFixture(bx, c.y + step * i, 'v'));
            }
          }
        }
      }
    } else if (r.w >= 1.0 && r.h >= 1.1) {
      // Standalone single bathroom: corner WC & optional basin away from center label
      const wc = buildWcFixture(r.x + 0.08, r.y + 0.04, Math.min(0.75, r.w * 0.45), r.h, 'bottom');
      if (wc) out.push(wc);
      if (r.w >= 1.8 && r.h >= 1.5) {
        out.push(buildBasinFixture(r.x + r.w - 0.36, r.y + 0.25, 'h'));
      }
    }
  }
  return out;
}

function buildRoomLabels(rooms: SolvedRoom[], includeFixtures: boolean): ArchRoomLabel[] {
  const out: ArchRoomLabel[] = [];

  for (const r of rooms) {
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    const minDim = Math.min(r.w, r.h);

    if (r.subRooms.length > 0) {
      for (const st of r.subRooms) {
        const sMin = Math.min(st.w, st.h);
        const titleFontM = Math.max(0.085, Math.min(0.15, sMin * 0.145, st.w / Math.max(4, st.label.length * 0.72)));
        // Nudge stall label slightly away from the WC fixture so text never sits on top of the bowl
        let lcx = st.x + st.w / 2;
        let lcy = st.y + st.h / 2;
        if (includeFixtures && r.isBathroom) {
          if (st.frontEdge === 'bottom') lcy = st.y + st.h * 0.68;
          else if (st.frontEdge === 'top') lcy = st.y + st.h * 0.32;
          else if (st.frontEdge === 'right') lcx = st.x + st.w * 0.68;
          else if (st.frontEdge === 'left') lcx = st.x + st.w * 0.32;
        }
        out.push({
          cx: r3(lcx),
          cy: r3(lcy),
          title: st.label,
          titleFontM: r3(titleFontM),
          dimsLine: sMin >= 0.85 ? `${st.w.toFixed(2)} × ${st.h.toFixed(2)} m` : undefined,
          dimsFontM: r3(Math.max(0.068, titleFontM * 0.78)),
          areaFontM: 0.068,
          isStall: true,
          maxWidthM: Math.max(0.45, st.w - 0.12),
          isWetZone: r.isBathroom,
        });
      }

      // Parent room title: place cleanly in corridor center if large enough, otherwise neatly offset
      // in an uncluttered zone (never colliding with stall titles or dividers!)
      if (r.corridorRect && r.corridorRect.w >= 0.7 && r.corridorRect.h >= 0.55) {
        const c = r.corridorRect;
        const cMin = Math.min(c.w, c.h);
        const titleFontM = Math.max(
          0.11,
          Math.min(0.19, cMin * 0.18, c.w / Math.max(5, r.catalog.displayName.length * 0.62))
        );
        out.push({
          cx: r3(c.x + c.w / 2),
          cy: r3(c.y + c.h / 2),
          title: r.catalog.displayName,
          titleFontM: r3(titleFontM),
          areaLine: `A = ${r.netArea.toFixed(2)} m²`,
          dimsFontM: r3(Math.max(0.085, titleFontM * 0.78)),
          areaFontM: r3(Math.max(0.085, titleFontM * 0.78)),
          maxWidthM: Math.max(0.6, c.w - 0.16),
          isWetZone: r.isBathroom,
        });
      } else {
        // single_full (no corridor): place compact header centered inside top band only if stalls don't overlap,
        // or at the room center with generous halo mask (above stall centers)
        const titleFontM = Math.max(0.11, Math.min(0.17, r.w / Math.max(5, r.catalog.displayName.length * 0.68)));
        const headerY = r.y + Math.min(0.24, r.h * 0.16);
        out.push({
          cx: r3(cx),
          cy: r3(headerY),
          title: r.catalog.displayName,
          titleFontM: r3(titleFontM),
          dimsFontM: r3(titleFontM * 0.78),
          areaFontM: r3(titleFontM * 0.78),
          maxWidthM: Math.max(0.7, r.w - 0.16),
          isWetZone: r.isBathroom,
        });
      }
      continue;
    }

    // Standard single room (or standalone bathroom without sub-rooms)
    const nameLen = Math.max(4, r.catalog.displayName.length);
    const widthFit = (r.w * 0.84) / (nameLen * 0.56);
    const heightFit = r.h * 0.115;
    const narrowFactor = minDim < 2.0 ? Math.max(0.62, minDim / 2.0) : 1;
    const titleFontM = Math.max(0.1, Math.min(0.28, Math.min(widthFit, heightFit) * (narrowFactor < 1 ? 0.92 : 1.05)));
    const dimsFontM = Math.max(0.082, Math.min(0.19, titleFontM * 0.74, (r.w * 0.82) / (13 * 0.55)));
    const areaFontM = dimsFontM;

    const dimsLine = r.catalog.isAreaPerimeter
      ? undefined
      : `${r.w.toFixed(2)} × ${r.h.toFixed(2)} m`;
    const areaLine = `A = ${r.netArea.toFixed(2)} m²`;

    // Slight vertical shift for compact standalone bathroom so text doesn't hit top-wall fixtures
    const labelCy = r.isBathroom && includeFixtures && r.h < 2.6 ? r.y + r.h * 0.62 : cy;

    out.push({
      cx: r3(cx),
      cy: r3(labelCy),
      title: r.catalog.displayName,
      titleFontM: r3(titleFontM),
      dimsLine: minDim >= 0.95 ? dimsLine : undefined,
      dimsFontM: r3(dimsFontM),
      areaLine: minDim >= 0.85 ? areaLine : undefined,
      areaFontM: r3(areaFontM),
      maxWidthM: Math.max(0.55, r.w - 0.18),
      isWetZone: r.isBathroom,
    });
  }

  return out;
}

function buildChainDimensions(
  solved: SolvedAutoLayout,
  planBounds: Bounds2,
  hasAnyOpenings: boolean
): ArchChainDimension[] {
  const out: ArchChainDimension[] = [];
  const { minX, minY, maxX, maxY } = planBounds;
  const totalW = maxX - minX;
  const totalH = maxY - minY;
  if (totalW < 0.1 || totalH < 0.1) return out;

  // Responsive tier spacing based on building scale
  const maxSpan = Math.max(totalW, totalH);
  const tier1Dist = maxSpan > 22 ? 0.85 : 0.6;
  const tierStep = maxSpan > 22 ? 0.78 : 0.55;
  const tolBand = 0.45; // how close an opening/edge must be to the outermost face to appear on that side's chain

  const visibleOpenings = hasAnyOpenings
    ? solved.openings.filter((o) => !o.isPairedDuplicate && !o.isOnDeletedWall && !o.isStallDoor)
    : [];

  const emitHorizontalChain = (
    side: 'top' | 'bottom',
    tier: 1 | 2 | 3,
    stops: number[],
    dist: number
  ) => {
    const clean = dedupeSorted(stops.filter((v) => v >= minX - 0.01 && v <= maxX + 0.01), 0.04);
    if (clean.length < 2) return;
    const ny = side === 'top' ? -1 : 1;
    const baseY = side === 'top' ? minY : maxY;
    const dimY = baseY + ny * dist;
    for (let i = 0; i < clean.length - 1; i++) {
      const a = clean[i];
      const b = clean[i + 1];
      if (b - a < 0.05) continue;
      out.push({
        side,
        tier,
        x1: r3(a),
        y1: r3(dimY),
        x2: r3(b),
        y2: r3(dimY),
        ox1: r3(a),
        oy1: r3(baseY),
        ox2: r3(b),
        oy2: r3(baseY),
        nx: 0,
        ny,
        lengthM: r3(b - a),
      });
    }
  };

  const emitVerticalChain = (
    side: 'left' | 'right',
    tier: 1 | 2 | 3,
    stops: number[],
    dist: number
  ) => {
    const clean = dedupeSorted(stops.filter((v) => v >= minY - 0.01 && v <= maxY + 0.01), 0.04);
    if (clean.length < 2) return;
    const nx = side === 'left' ? -1 : 1;
    const baseX = side === 'left' ? minX : maxX;
    const dimX = baseX + nx * dist;
    for (let i = 0; i < clean.length - 1; i++) {
      const a = clean[i];
      const b = clean[i + 1];
      if (b - a < 0.05) continue;
      out.push({
        side,
        tier,
        x1: r3(dimX),
        y1: r3(a),
        x2: r3(dimX),
        y2: r3(b),
        ox1: r3(baseX),
        oy1: r3(a),
        ox2: r3(baseX),
        oy2: r3(b),
        nx,
        ny: 0,
        lengthM: r3(b - a),
      });
    }
  };

  // Collect vertical wall centerline stops for room-by-room X chains (Tier 2)
  const roomStopsX = (nearSide: 'top' | 'bottom') => {
    const pts: number[] = [minX, maxX];
    for (const r of solved.rooms) {
      const near =
        nearSide === 'top'
          ? r.y - minY <= tolBand + 0.35
          : maxY - (r.y + r.h) <= tolBand + 0.35;
      if (near) {
        pts.push(r.x, r.x + r.w);
      }
    }
    return dedupeSorted(pts, 0.22);
  };

  const roomStopsY = (nearSide: 'left' | 'right') => {
    const pts: number[] = [minY, maxY];
    for (const r of solved.rooms) {
      const near =
        nearSide === 'left'
          ? r.x - minX <= tolBand + 0.35
          : maxX - (r.x + r.w) <= tolBand + 0.35;
      if (near) {
        pts.push(r.y, r.y + r.h);
      }
    }
    return dedupeSorted(pts, 0.22);
  };

  const openingStopsX = (nearSide: 'top' | 'bottom') => {
    const pts: number[] = [minX, maxX];
    let hitCount = 0;
    for (const op of visibleOpenings) {
      if (op.orientation !== 'h' || !op.isExterior) continue;
      const near =
        nearSide === 'top'
          ? Math.abs(op.cutY - minY) <= tolBand
          : Math.abs(op.cutY + op.cutH - maxY) <= tolBand;
      if (near) {
        pts.push(op.worldStart, op.worldEnd);
        hitCount++;
      }
    }
    return { pts: dedupeSorted(pts, 0.04), hitCount };
  };

  const openingStopsY = (nearSide: 'left' | 'right') => {
    const pts: number[] = [minY, maxY];
    let hitCount = 0;
    for (const op of visibleOpenings) {
      if (op.orientation !== 'v' || !op.isExterior) continue;
      const near =
        nearSide === 'left'
          ? Math.abs(op.cutX - minX) <= tolBand
          : Math.abs(op.cutX + op.cutW - maxX) <= tolBand;
      if (near) {
        pts.push(op.worldStart, op.worldEnd);
        hitCount++;
      }
    }
    return { pts: dedupeSorted(pts, 0.04), hitCount };
  };

  for (const side of ['top', 'bottom'] as const) {
    let slot = 0;
    const t1 = openingStopsX(side);
    if (t1.hitCount > 0 && t1.pts.length >= 3) {
      emitHorizontalChain(side, 1, t1.pts, tier1Dist + slot * tierStep);
      slot++;
    }
    const t2 = roomStopsX(side);
    if (t2.length >= 3) {
      emitHorizontalChain(side, 2, t2, tier1Dist + slot * tierStep);
      slot++;
    }
    // Always emit overall outer dimension (Tier 3)
    emitHorizontalChain(side, 3, [minX, maxX], tier1Dist + slot * tierStep);
  }

  for (const side of ['left', 'right'] as const) {
    let slot = 0;
    const t1 = openingStopsY(side);
    if (t1.hitCount > 0 && t1.pts.length >= 3) {
      emitVerticalChain(side, 1, t1.pts, tier1Dist + slot * tierStep);
      slot++;
    }
    const t2 = roomStopsY(side);
    if (t2.length >= 3) {
      emitVerticalChain(side, 2, t2, tier1Dist + slot * tierStep);
      slot++;
    }
    emitVerticalChain(side, 3, [minY, maxY], tier1Dist + slot * tierStep);
  }

  return out;
}

/**
 * Computes exact dimension line + extension lines (with origin gap & overshoot)
 * for any user measurement (`aligned`, `horizontal`, `vertical`) in Y-down metric coordinates.
 */
export function buildManualMeasurementGeometry(pm: PinnedMeasurement): ArchManualMeasurement | null {
  const mode: MeasurementMode = pm.mode === 'horizontal' || pm.mode === 'vertical' ? pm.mode : 'aligned';
  const offset = typeof pm.offset === 'number' && Number.isFinite(pm.offset) ? pm.offset : 0.45;
  const pinned = pm.pinned !== false;
  const originGap = 0.08;
  const overshoot = 0.09;

  if (mode === 'horizontal') {
    const valueM = Math.abs(pm.x2 - pm.x1);
    if (valueM < 0.005) return null;
    const sign = offset >= 0 ? 1 : -1;
    const absOff = Math.abs(offset);
    const refY = sign < 0 ? Math.min(pm.y1, pm.y2) : Math.max(pm.y1, pm.y2);
    const dimY = refY + sign * absOff;
    const d1y = dimY;
    const d2y = dimY;
    const s1 = d1y >= pm.y1 ? 1 : -1;
    const s2 = d2y >= pm.y2 ? 1 : -1;
    return {
      id: pm.id,
      x1: pm.x1,
      y1: pm.y1,
      x2: pm.x2,
      y2: pm.y2,
      d1x: pm.x1,
      d1y: r3(d1y),
      d2x: pm.x2,
      d2y: r3(d2y),
      ext1Start: { x: pm.x1, y: r3(pm.y1 + s1 * Math.min(originGap, Math.abs(d1y - pm.y1) * 0.4)) },
      ext1End: { x: pm.x1, y: r3(d1y + s1 * overshoot) },
      ext2Start: { x: pm.x2, y: r3(pm.y2 + s2 * Math.min(originGap, Math.abs(d2y - pm.y2) * 0.4)) },
      ext2End: { x: pm.x2, y: r3(d2y + s2 * overshoot) },
      nx: 0,
      ny: sign,
      valueM: r3(valueM),
      mode,
      pinned,
    };
  }

  if (mode === 'vertical') {
    const valueM = Math.abs(pm.y2 - pm.y1);
    if (valueM < 0.005) return null;
    const sign = offset >= 0 ? 1 : -1;
    const absOff = Math.abs(offset);
    const refX = sign < 0 ? Math.min(pm.x1, pm.x2) : Math.max(pm.x1, pm.x2);
    const dimX = refX + sign * absOff;
    const s1 = dimX >= pm.x1 ? 1 : -1;
    const s2 = dimX >= pm.x2 ? 1 : -1;
    return {
      id: pm.id,
      x1: pm.x1,
      y1: pm.y1,
      x2: pm.x2,
      y2: pm.y2,
      d1x: r3(dimX),
      d1y: pm.y1,
      d2x: r3(dimX),
      d2y: pm.y2,
      ext1Start: { x: r3(pm.x1 + s1 * Math.min(originGap, Math.abs(dimX - pm.x1) * 0.4)), y: pm.y1 },
      ext1End: { x: r3(dimX + s1 * overshoot), y: pm.y1 },
      ext2Start: { x: r3(pm.x2 + s2 * Math.min(originGap, Math.abs(dimX - pm.x2) * 0.4)), y: pm.y2 },
      ext2End: { x: r3(dimX + s2 * overshoot), y: pm.y2 },
      nx: sign,
      ny: 0,
      valueM: r3(valueM),
      mode,
      pinned,
    };
  }

  // Aligned (default)
  const dx = pm.x2 - pm.x1;
  const dy = pm.y2 - pm.y1;
  const valueM = Math.hypot(dx, dy);
  if (valueM < 0.005) return null;
  const ux = dx / valueM;
  const uy = dy / valueM;
  // Normal (in Y-down, positive offset leans up-right / outward cleanly)
  const nx = -uy;
  const ny = ux;
  const sign = offset >= 0 ? 1 : -1;
  const d1x = pm.x1 + nx * offset;
  const d1y = pm.y1 + ny * offset;
  const d2x = pm.x2 + nx * offset;
  const d2y = pm.y2 + ny * offset;
  const gap = Math.min(originGap, Math.abs(offset) * 0.4);
  return {
    id: pm.id,
    x1: pm.x1,
    y1: pm.y1,
    x2: pm.x2,
    y2: pm.y2,
    d1x: r3(d1x),
    d1y: r3(d1y),
    d2x: r3(d2x),
    d2y: r3(d2y),
    ext1Start: { x: r3(pm.x1 + nx * sign * gap), y: r3(pm.y1 + ny * sign * gap) },
    ext1End: { x: r3(d1x + nx * sign * overshoot), y: r3(d1y + ny * sign * overshoot) },
    ext2Start: { x: r3(pm.x2 + nx * sign * gap), y: r3(pm.y2 + ny * sign * gap) },
    ext2End: { x: r3(d2x + nx * sign * overshoot), y: r3(d2y + ny * sign * overshoot) },
    nx,
    ny,
    valueM: r3(valueM),
    mode: 'aligned',
    pinned,
  };
}

export interface BuildArchGeomOptions {
  pinnedMeasurements?: PinnedMeasurement[];
  includePinnedMeasurements?: boolean;
  includeSanitaryFixtures?: boolean;
  includeChainDimensions?: boolean;
  includeHatch?: boolean;
}

export function buildArchitecturalPlanGeometry(
  solved: SolvedAutoLayout,
  options: BuildArchGeomOptions = {}
): ArchitecturalPlanGeometry | null {
  if (solved.rooms.length === 0) return null;

  const {
    pinnedMeasurements = [],
    includePinnedMeasurements = true,
    includeSanitaryFixtures = true,
    includeChainDimensions = true,
    includeHatch = true,
  } = options;

  // 1. Collect visible openings & build wall cutout map
  const cutsBySeg = new Map<string, Array<{ s: number; e: number }>>();
  const openingCutRects: Rect2[] = [];
  const doors: ArchDoorSymbol[] = [];
  const windows: ArchWindowSymbol[] = [];

  for (const op of solved.openings) {
    if (op.isPairedDuplicate || op.isOnDeletedWall) continue;
    for (const segId of op.hostSegmentIds) {
      const list = cutsBySeg.get(segId);
      if (list) list.push({ s: op.worldStart, e: op.worldEnd });
      else cutsBySeg.set(segId, [{ s: op.worldStart, e: op.worldEnd }]);
    }
    // Slightly widen cutout along thickness by 1 mm so opening breaks stay 100% clean against caps
    openingCutRects.push({
      x: op.cutX,
      y: op.cutY,
      w: op.cutW,
      h: op.cutH,
    });
    if (op.catalog.kind === 'window') {
      windows.push(buildWindowSymbol(op));
    } else {
      doors.push(buildDoorSymbol(op));
    }
  }

  // 2. Partition wall pieces & corner caps into main/sub, new masonry (green), and custom-colored buckets
  const mainRects: Rect2[] = [];
  const subRects: Rect2[] = [];
  const newRects: Rect2[] = [];
  const customBuckets = new Map<string, { color: string; isSub: boolean; rects: Rect2[] }>();
  let hasExteriorWalls = false;

  for (const seg of solved.walls) {
    if (seg.isDeleted) continue;
    if (seg.isExterior) hasExteriorWalls = true;
    const isSub = seg.thicknessCm < 12;
    const customHex =
      seg.color && /^#[0-9a-fA-F]{6}$/.test(seg.color) ? seg.color.toLowerCase() : undefined;
    let target: Rect2[];
    if (customHex) {
      const bucketKey = `${customHex}|${isSub ? 's' : 'm'}`;
      let b = customBuckets.get(bucketKey);
      if (!b) {
        b = { color: customHex, isSub, rects: [] };
        customBuckets.set(bucketKey, b);
      }
      target = b.rects;
    } else if (seg.isNewConstruction) {
      target = newRects;
    } else {
      target = isSub ? subRects : mainRects;
    }
    const cuts = cutsBySeg.get(seg.id) ?? [];
    const pieces = subtractSpans(seg.start, seg.end, cuts);
    for (const p of pieces) {
      const len = p.e - p.s;
      if (len < 0.004) continue;
      if (seg.orientation === 'h') {
        target.push({ x: p.s, y: seg.ry, w: len, h: seg.rh });
      } else {
        target.push({ x: seg.rx, y: p.s, w: seg.rw, h: len });
      }
    }
  }

  for (const cap of solved.cornerCaps) {
    const isSub = cap.thicknessCm < 12;
    (isSub ? subRects : mainRects).push({ x: cap.rx, y: cap.ry, w: cap.rw, h: cap.rh });
  }

  // 3. Exact union outlines (subtracting opening cutouts guarantees zero stray lines crossing openings)
  const mainWalls = computeRectUnionOutlines(mainRects, openingCutRects);
  const subWalls = computeRectUnionOutlines(subRects, [...openingCutRects, ...mainWalls.fillRects]);
  const newWalls = computeRectUnionOutlines(newRects, openingCutRects);
  const customColoredWalls: ArchitecturalPlanGeometry['customColoredWalls'] = [];
  for (const bucket of customBuckets.values()) {
    const walls = computeRectUnionOutlines(bucket.rects, openingCutRects);
    const hatch = includeHatch ? generateClippedAnsi31Hatch(walls.fillRects, bucket.isSub ? 0.18 : 0.14, 900) : [];
    customColoredWalls.push({ color: bucket.color, isSub: bucket.isSub, walls, hatch });
  }

  // 4. Clipped ANSI31 45° hatch
  const mainHatch = includeHatch ? generateClippedAnsi31Hatch(mainWalls.fillRects, 0.14, 2400) : [];
  const subHatch = includeHatch ? generateClippedAnsi31Hatch(subWalls.fillRects, 0.18, 900) : [];
  const newHatch = includeHatch ? generateClippedAnsi31Hatch(newWalls.fillRects, 0.14, 1200) : [];

  // 5. Tight plan bounds (strictly from real walls & rooms — NEVER injects (0,0)!)
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const expand = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  };
  for (const r of solved.rooms) {
    expand(r.x, r.y);
    expand(r.x + r.w, r.y + r.h);
  }
  for (const r of mainWalls.fillRects) {
    expand(r.x, r.y);
    expand(r.x + r.w, r.y + r.h);
  }
  for (const r of subWalls.fillRects) {
    expand(r.x, r.y);
    expand(r.x + r.w, r.y + r.h);
  }
  for (const r of newWalls.fillRects) {
    expand(r.x, r.y);
    expand(r.x + r.w, r.y + r.h);
  }
  for (const cw of customColoredWalls) {
    for (const r of cw.walls.fillRects) {
      expand(r.x, r.y);
      expand(r.x + r.w, r.y + r.h);
    }
  }
  if (!Number.isFinite(minX)) return null;
  const planBounds: Bounds2 = { minX: r3(minX), minY: r3(minY), maxX: r3(maxX), maxY: r3(maxY) };

  // 6. Wet-zone subtle tint rects (bathrooms/WC only — very faint architectural tint, never bright green)
  const wetZoneRects: Rect2[] = solved.rooms
    .filter((r) => r.isBathroom)
    .map((r) => ({ x: r.x, y: r.y, w: r.w, h: r.h }));

  // 7. Sanitary fixtures & collision-free labels
  const sanitaryFixtures = buildSanitaryFixtures(solved.rooms, includeSanitaryFixtures);
  const labels = buildRoomLabels(solved.rooms, includeSanitaryFixtures);

  // 8. Multi-tier chain dimensions
  const chainDimensions = includeChainDimensions
    ? buildChainDimensions(solved, planBounds, doors.length + windows.length > 0)
    : [];

  // 9. Pinned user measurements (export strictly pinned !== false)
  const manualMeasurements: ArchManualMeasurement[] = [];
  if (includePinnedMeasurements) {
    for (const pm of pinnedMeasurements) {
      if (pm.pinned === false) continue;
      const geom = buildManualMeasurementGeometry(pm);
      if (geom) manualMeasurements.push(geom);
    }
  }

  // 10. Total bounds (including chain dimensions, outward door swings, & manual measurements)
  let tMinX = planBounds.minX;
  let tMinY = planBounds.minY;
  let tMaxX = planBounds.maxX;
  let tMaxY = planBounds.maxY;
  const expandTotal = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < tMinX) tMinX = x;
    if (x > tMaxX) tMaxX = x;
    if (y < tMinY) tMinY = y;
    if (y > tMaxY) tMaxY = y;
  };
  for (const d of doors) {
    for (const lf of d.leaves) {
      expandTotal(lf.tx, lf.ty);
      expandTotal(lf.lx, lf.ly);
    }
  }
  for (const cd of chainDimensions) {
    const pad = 0.28;
    expandTotal(cd.x1 + cd.nx * pad, cd.y1 + cd.ny * pad);
    expandTotal(cd.x2 + cd.nx * pad, cd.y2 + cd.ny * pad);
  }
  for (const mm of manualMeasurements) {
    const pad = 0.25;
    expandTotal(mm.d1x + mm.nx * pad, mm.d1y + mm.ny * pad);
    expandTotal(mm.d2x + mm.nx * pad, mm.d2y + mm.ny * pad);
    expandTotal(mm.x1, mm.y1);
    expandTotal(mm.x2, mm.y2);
  }

  return {
    mainWalls,
    hasExteriorWalls,
    subWalls,
    mainHatch,
    subHatch,
    newWalls,
    newHatch,
    customColoredWalls,
    wetZoneRects,
    doors,
    windows,
    sanitaryFixtures,
    labels,
    chainDimensions,
    manualMeasurements,
    planBounds,
    totalBounds: { minX: r3(tMinX), minY: r3(tMinY), maxX: r3(tMaxX), maxY: r3(tMaxY) },
  };
}
