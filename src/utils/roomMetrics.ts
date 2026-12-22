import type {
  DoorEntry,
  OpeningWallZone,
  Space,
  SpaceMeasurementMode,
  SubAboveWallMode,
  SubPerimeterMode,
  WindowEntry,
} from '../types/boq';

export const DEFAULT_FALSE_CEILING_DROP_M = 0.3;
export const DEFAULT_SUB_WALL_HEIGHT_M = 2.2;
export const CEILING_TILE_60X60_AREA_M2 = 0.36;

export interface OpeningMetricsDetail {
  id: string;
  kind: 'door' | 'window';
  zone: OpeningWallZone;
  isDefaultZone: boolean;
  rawArea: number;
  /** Effective deducted area within [0, zoneFinishHeight] (m²). */
  zoneOverlapArea: number;
  /** Effective deducted area within [subWallHeight, clearMainHeight] for 'sub' openings when paint_to_ceiling. */
  aboveSubOverlapArea: number;
  /** Effective deducted area within [clearMainHeight, fullHeight] for 'main' openings when plasterAboveFalseCeiling. */
  aboveCeilingOverlapArea: number;
}

export interface IsoperimetricCheckResult {
  checked: boolean;
  isValid: boolean;
  /** Perimeter value used for the check (main + sub when sub > 0, else main). */
  checkedPerimeterM: number;
  /** Minimum mathematically possible perimeter 2 * sqrt(pi * A) for the given area. */
  minPossiblePerimeterM: number;
  includesSubPerimeter: boolean;
}

export interface RoomMetrics {
  mode: SpaceMeasurementMode;
  isAreaPerimeter: boolean;

  /** Full structural floor-to-slab height (m). */
  fullHeightM: number;
  hasFalseCeiling: boolean;
  /** Drop below structural slab (m). 0 when hasFalseCeiling is false. */
  ceilingDropM: number;
  /** Net clear height under false ceiling: max(0, fullHeightM - ceilingDropM). */
  clearMainHeightM: number;
  /** Active cladding/finish height for main perimeter walls (manual override or clearMainHeightM). */
  mainFinishHeightM: number;
  hasCustomMainCeramicHeight: boolean;

  /** Single net floor area (m²). */
  areaM2: number;
  /** Single ceiling area (m²); equals areaM2 unless ceilingAreaM2 override is entered. */
  ceilingAreaM2: number;
  hasCustomCeilingArea: boolean;
  /** Informational tile count estimate: ceil(ceilingAreaM2 / 0.36). */
  estimatedCeilingTiles60: number;
  /** Perimeter angle length for suspended 60×60 ceiling (m), when hasFalseCeiling is true. */
  ceilingPerimeterAngleM: number;

  /** Main interior perimeter excluding sub-spaces (m). */
  mainPerimeterM: number;
  /** Raw entered sub-space perimeter (m). */
  subPerimeterM: number;
  subPerimeterMode: SubPerimeterMode;
  subFacesFactor: 1 | 2;
  /** Effective tiled/painted sub-space perimeter: subPerimeterM * subFacesFactor (m). */
  subEffectivePerimeterM: number;
  subWallHeightM: number;
  subAboveWallMode: SubAboveWallMode;
  plasterAboveFalseCeiling: boolean;

  /** Optional separate 10 cm masonry partition length (m) and computed area (m²). */
  subMasonryLengthM: number;
  subMasonryHeightM: number;
  subMasonryAreaM2: number;

  /** Main perimeter wall area (m²). */
  mainWallGross: number;
  mainWallDeduction: number;
  mainWallNet: number;

  /** Sub-space wall area (m²). */
  subWallGross: number;
  subWallDeduction: number;
  subWallNet: number;

  /** Combined main + sub wall area (m²). */
  totalWallGross: number;
  totalWallDeduction: number;
  totalWallNet: number;

  /** Optional band above subWallHeightM up to clearMainHeightM (for paint/plaster only). */
  subAboveHeightM: number;
  subAboveGross: number;
  subAboveDeduction: number;
  subAboveNet: number;

  /** Optional hidden band above false ceiling up to fullHeightM (for rough plaster only). */
  aboveCeilingHeightM: number;
  aboveCeilingPlasterGross: number;
  aboveCeilingPlasterDeduction: number;
  aboveCeilingPlasterNet: number;

  /** Per-opening breakdown keyed by entry id (`d:${id}` or `w:${id}`). */
  openingDetails: OpeningMetricsDetail[];
  openingDetailByKey: Record<string, OpeningMetricsDetail>;

  /** Raw unclipped opening areas (m²). */
  rawDoorsArea: number;
  rawWindowsArea: number;
  rawOpeningsArea: number;

  /** Non-blocking geometric sanity check (area_perimeter only). */
  isoperimetric: IsoperimetricCheckResult;

  /** Schematic rectangle dimensions for Auto-Layout when in area_perimeter mode (m). */
  repLengthM: number;
  repWidthM: number;
  repDerivedFromAreaPerimeter: boolean;

  /** Compact Arabic summary badge for Auto-Layout room cards. */
  autoLayoutBadge: string;
}

function num(v: unknown): number {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function round3(n: number): number {
  return Math.round((n + Number.EPSILON) * 1000) / 1000;
}

function fmt2(n: number): string {
  return round2(n).toFixed(2);
}

function intervalOverlap(a0: number, a1: number, b0: number, b1: number): number {
  const lo = Math.max(a0, b0);
  const hi = Math.min(a1, b1);
  return hi > lo ? hi - lo : 0;
}

/**
 * Resolves which wall zone an opening is deducted from in area_perimeter mode.
 * Aluminum doors default to 'sub' when sub-space perimeter exists; all other openings default to 'main'.
 */
export function resolveOpeningWallZone(
  kind: 'door' | 'window',
  entry: Pick<DoorEntry, 'type' | 'wallZone'> | Pick<WindowEntry, 'type' | 'wallZone'>,
  hasSubPerimeter: boolean
): { zone: OpeningWallZone; isDefault: boolean } {
  if (entry.wallZone === 'main' || entry.wallZone === 'sub') {
    return { zone: entry.wallZone, isDefault: false };
  }
  if (
    kind === 'door' &&
    hasSubPerimeter &&
    (entry.type === 'aluminum' || entry.type === 'maint_aluminum')
  ) {
    return { zone: 'sub', isDefault: true };
  }
  return { zone: 'main', isDefault: true };
}

/**
 * Computes a clean schematic rectangle (L × W) for representing an area_perimeter room
 * inside Auto-Layout without ever mutating its locked area/perimeter values.
 */
function deriveRepresentativeRect(
  space: Space,
  areaM2: number,
  mainPerimeterM: number,
  subPerimeterM: number
): { length: number; width: number; derived: boolean } {
  const rawL = num(space.length);
  const rawW = num(space.width);
  if (rawL > 0.05 && rawW > 0.05) {
    return { length: round3(rawL), width: round3(rawW), derived: false };
  }
  if (areaM2 <= 0.01) {
    return { length: 0, width: 0, derived: false };
  }
  // When main perimeter is a full closed loop (no separate sub perimeter) and isoperimetrically valid,
  // solve L + W = P/2, L * W = A for an intuitive rectangle aspect ratio (capped at 1:4).
  if (subPerimeterM <= 0 && mainPerimeterM > 0) {
    const semi = mainPerimeterM / 2;
    const disc = semi * semi - 4 * areaM2;
    if (disc >= -1e-4) {
      const root = Math.sqrt(Math.max(0, disc));
      const l = (semi + root) / 2;
      const w = (semi - root) / 2;
      if (l >= 0.5 && w >= 0.5 && l / w <= 4) {
        return { length: round3(l), width: round3(w), derived: true };
      }
    }
  }
  const side = Math.max(0.5, Math.sqrt(areaM2));
  return { length: round3(side), width: round3(side), derived: true };
}

/**
 * Parses a quick field-sum string (e.g. "4.2 + 3.5 + 1.8" or "٤،٢ ٣،٥") into side lengths.
 * Supports Arabic-Indic/Persian digits, Arabic/Latin decimal commas, "+", spaces, newlines, and ";".
 */
export function parseSidesExpression(raw: string): number[] {
  const normalized = (raw || '')
    .replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0))
    .replace(/[\u060C\u066B,]/g, '.');
  const tokens = normalized.split(/[\s+;]+/).filter(Boolean);
  const values: number[] = [];
  for (const tok of tokens) {
    const cleaned = tok.replace(/[^0-9.]/g, '');
    if (!cleaned || cleaned === '.') continue;
    const dotIdx = cleaned.indexOf('.');
    const safe =
      dotIdx === -1
        ? cleaned
        : cleaned.slice(0, dotIdx + 1) + cleaned.slice(dotIdx + 1).replace(/\./g, '');
    const parsed = parseFloat(safe);
    if (Number.isFinite(parsed) && parsed > 0) {
      values.push(round3(parsed));
    }
  }
  return values;
}

/**
 * Effective wall perimeter for a rectangular space in dimensions mode.
 * A staircase well has 3 enclosed walls (two long sides + one short side), not 4.
 */
export function getSpaceWallPerimeter(
  spaceType: Space['spaceType'],
  lengthM: number,
  widthM: number
): number {
  const l = num(lengthM);
  const w = num(widthM);
  if (spaceType === 'staircase') {
    if (l <= 0 && w <= 0) return 0;
    return 2 * Math.max(l, w) + Math.min(l, w);
  }
  return 2 * (l + w);
}

/**
 * Single source of truth for room geometry, ceiling drop, split main/sub wall areas,
 * height-clipped opening deductions, and Auto-Layout summary badges.
 * Zero dependency on calculations.ts or wallMergeEngine.ts to avoid circular imports.
 */
export function getRoomMetrics(space: Space, defaultHeightM = 0): RoomMetrics {
  const isAreaPerimeter = space.measurementMode === 'area_perimeter';
  const rawFullH = num(space.height);
  const fullHeightM = rawFullH > 0 ? rawFullH : num(defaultHeightM);

  const hasFalseCeiling = isAreaPerimeter ? Boolean(space.hasFalseCeiling) : false;
  const rawDrop =
    space.ceilingDropM !== undefined && Number.isFinite(space.ceilingDropM)
      ? Math.max(0, space.ceilingDropM)
      : DEFAULT_FALSE_CEILING_DROP_M;
  const ceilingDropM = hasFalseCeiling ? round3(rawDrop) : 0;
  const clearMainHeightM = Math.max(0, round3(fullHeightM - ceilingDropM));

  const hasCustomMainCeramicHeight =
    isAreaPerimeter &&
    space.mainCeramicHeightM !== undefined &&
    Number.isFinite(space.mainCeramicHeightM) &&
    space.mainCeramicHeightM > 0;
  const mainFinishHeightM = hasCustomMainCeramicHeight
    ? round3(space.mainCeramicHeightM!)
    : clearMainHeightM;

  const mainL = num(space.length);
  const mainW = num(space.width);

  const areaM2 = isAreaPerimeter ? num(space.areaM2) : mainL * mainW;
  const hasCustomCeilingArea =
    isAreaPerimeter &&
    space.ceilingAreaM2 !== undefined &&
    Number.isFinite(space.ceilingAreaM2) &&
    space.ceilingAreaM2 > 0;
  const ceilingAreaM2 = hasCustomCeilingArea ? num(space.ceilingAreaM2) : areaM2;
  const estimatedCeilingTiles60 =
    ceilingAreaM2 > 0 ? Math.ceil(ceilingAreaM2 / CEILING_TILE_60X60_AREA_M2 - 1e-9) : 0;

  const mainPerimeterM = isAreaPerimeter
    ? space.mainPerimeterM !== undefined && Number.isFinite(space.mainPerimeterM)
      ? Math.max(0, space.mainPerimeterM)
      : num(space.perimeterM)
    : getSpaceWallPerimeter(space.spaceType, mainL, mainW);

  const subPerimeterM = isAreaPerimeter ? num(space.subPerimeterM) : 0;
  const subPerimeterMode: SubPerimeterMode =
    space.subPerimeterMode === 'centerline_both_sides' ? 'centerline_both_sides' : 'faces';
  const subFacesFactor: 1 | 2 = subPerimeterMode === 'centerline_both_sides' ? 2 : 1;
  const subEffectivePerimeterM = round3(subPerimeterM * subFacesFactor);

  const subWallHeightM = isAreaPerimeter
    ? space.subWallHeightM !== undefined &&
      Number.isFinite(space.subWallHeightM) &&
      space.subWallHeightM >= 0
      ? round3(space.subWallHeightM)
      : DEFAULT_SUB_WALL_HEIGHT_M
    : DEFAULT_SUB_WALL_HEIGHT_M;

  const subAboveWallMode: SubAboveWallMode =
    isAreaPerimeter && space.subAboveWallMode === 'paint_to_ceiling' ? 'paint_to_ceiling' : 'none';
  const plasterAboveFalseCeiling = isAreaPerimeter && hasFalseCeiling && Boolean(space.plasterAboveFalseCeiling);

  const subMasonryLengthM = isAreaPerimeter ? num(space.subMasonryLengthM) : 0;
  const subMasonryHeightM =
    subAboveWallMode === 'paint_to_ceiling'
      ? Math.max(subWallHeightM, clearMainHeightM)
      : subWallHeightM;
  const subMasonryAreaM2 = subMasonryLengthM > 0 ? subMasonryLengthM * subMasonryHeightM : 0;

  const ceilingPerimeterAngleM = hasFalseCeiling
    ? round3(
        mainPerimeterM + (subAboveWallMode === 'paint_to_ceiling' ? subEffectivePerimeterM : 0)
      )
    : 0;

  const subAboveHeightM =
    isAreaPerimeter && subAboveWallMode === 'paint_to_ceiling' && subEffectivePerimeterM > 0
      ? Math.max(0, round3(clearMainHeightM - subWallHeightM))
      : 0;

  const aboveCeilingHeightM = plasterAboveFalseCeiling
    ? Math.max(0, round3(fullHeightM - clearMainHeightM))
    : 0;

  const hasSubPerimeter = subEffectivePerimeterM > 0;
  const openingDetails: OpeningMetricsDetail[] = [];
  const openingDetailByKey: Record<string, OpeningMetricsDetail> = {};

  let rawDoorsArea = 0;
  let rawWindowsArea = 0;
  let mainWallDeduction = 0;
  let subWallDeduction = 0;
  let subAboveDeduction = 0;
  let aboveCeilingPlasterDeduction = 0;

  for (const d of space.doors ?? []) {
    const w = num(d.width);
    const h = num(d.height);
    const n = num(d.count);
    const rawArea = w * h * n;
    rawDoorsArea += rawArea;

    const { zone, isDefault } = resolveOpeningWallZone('door', d, hasSubPerimeter);
    const z0 = 0;
    const z1 = h;

    let zoneOverlapArea = rawArea;
    let aboveSubOverlapArea = 0;
    let aboveCeilingOverlapArea = 0;

    if (isAreaPerimeter) {
      if (zone === 'main') {
        zoneOverlapArea = w * intervalOverlap(z0, z1, 0, mainFinishHeightM) * n;
        if (aboveCeilingHeightM > 0) {
          aboveCeilingOverlapArea =
            w * intervalOverlap(z0, z1, clearMainHeightM, fullHeightM) * n;
        }
        mainWallDeduction += zoneOverlapArea;
        aboveCeilingPlasterDeduction += aboveCeilingOverlapArea;
      } else {
        zoneOverlapArea = w * intervalOverlap(z0, z1, 0, subWallHeightM) * n;
        if (subAboveHeightM > 0) {
          aboveSubOverlapArea = w * intervalOverlap(z0, z1, subWallHeightM, clearMainHeightM) * n;
        }
        subWallDeduction += zoneOverlapArea;
        subAboveDeduction += aboveSubOverlapArea;
      }
    } else {
      mainWallDeduction += rawArea;
    }

    const detail: OpeningMetricsDetail = {
      id: d.id,
      kind: 'door',
      zone,
      isDefaultZone: isDefault,
      rawArea,
      zoneOverlapArea,
      aboveSubOverlapArea,
      aboveCeilingOverlapArea,
    };
    openingDetails.push(detail);
    openingDetailByKey[`d:${d.id}`] = detail;
  }

  for (const win of space.windows ?? []) {
    if (win.type === 'iron_grille' || win.type === 'maint_iron_grille') continue;
    const w = num(win.width);
    const h = num(win.height);
    const n = num(win.count);
    const rawArea = w * h * n;
    rawWindowsArea += rawArea;

    const { zone, isDefault } = resolveOpeningWallZone('window', win, hasSubPerimeter);
    const z0 = num(win.sillHeight);
    const z1 = z0 + h;

    let zoneOverlapArea = rawArea;
    let aboveSubOverlapArea = 0;
    let aboveCeilingOverlapArea = 0;

    if (isAreaPerimeter) {
      if (zone === 'main') {
        zoneOverlapArea = w * intervalOverlap(z0, z1, 0, mainFinishHeightM) * n;
        if (aboveCeilingHeightM > 0) {
          aboveCeilingOverlapArea =
            w * intervalOverlap(z0, z1, clearMainHeightM, fullHeightM) * n;
        }
        mainWallDeduction += zoneOverlapArea;
        aboveCeilingPlasterDeduction += aboveCeilingOverlapArea;
      } else {
        zoneOverlapArea = w * intervalOverlap(z0, z1, 0, subWallHeightM) * n;
        if (subAboveHeightM > 0) {
          aboveSubOverlapArea = w * intervalOverlap(z0, z1, subWallHeightM, clearMainHeightM) * n;
        }
        subWallDeduction += zoneOverlapArea;
        subAboveDeduction += aboveSubOverlapArea;
      }
    } else {
      mainWallDeduction += rawArea;
    }

    const detail: OpeningMetricsDetail = {
      id: win.id,
      kind: 'window',
      zone,
      isDefaultZone: isDefault,
      rawArea,
      zoneOverlapArea,
      aboveSubOverlapArea,
      aboveCeilingOverlapArea,
    };
    openingDetails.push(detail);
    openingDetailByKey[`w:${win.id}`] = detail;
  }

  const rawOpeningsArea = rawDoorsArea + rawWindowsArea;

  const mainWallGross = isAreaPerimeter
    ? mainPerimeterM * mainFinishHeightM
    : getSpaceWallPerimeter(space.spaceType, mainL, mainW) * fullHeightM;
  const mainWallNet = Math.max(0, mainWallGross - mainWallDeduction);

  const subWallGross = isAreaPerimeter ? subEffectivePerimeterM * subWallHeightM : 0;
  const subWallNet = Math.max(0, subWallGross - subWallDeduction);

  const totalWallGross = mainWallGross + subWallGross;
  const totalWallDeduction = mainWallDeduction + subWallDeduction;
  const totalWallNet = mainWallNet + subWallNet;

  const subAboveGross = subEffectivePerimeterM * subAboveHeightM;
  const subAboveNet = Math.max(0, subAboveGross - subAboveDeduction);

  const aboveCeilingPlasterGross = mainPerimeterM * aboveCeilingHeightM;
  const aboveCeilingPlasterNet = Math.max(0, aboveCeilingPlasterGross - aboveCeilingPlasterDeduction);

  // Isoperimetric sanity check: never run on mainPerimeterM alone when subPerimeterM > 0
  const includesSubPerimeter = subPerimeterM > 0;
  const checkedPerimeterM = includesSubPerimeter
    ? mainPerimeterM + subPerimeterM
    : mainPerimeterM;
  const canCheckIso = isAreaPerimeter && areaM2 > 0 && checkedPerimeterM > 0;
  const minPossiblePerimeterM = areaM2 > 0 ? 2 * Math.sqrt(Math.PI * areaM2) : 0;
  const isoValid = !canCheckIso || checkedPerimeterM * checkedPerimeterM >= 4 * Math.PI * areaM2 - 1e-4;

  const rep = isAreaPerimeter
    ? deriveRepresentativeRect(space, areaM2, mainPerimeterM, subPerimeterM)
    : { length: round3(mainL), width: round3(mainW), derived: false };

  const badgeParts: string[] = [];
  if (isAreaPerimeter) {
    if (hasFalseCeiling) badgeParts.push('سقف 60×60');
    if (mainPerimeterM > 0 || mainFinishHeightM > 0) {
      badgeParts.push(`رئيسي: \u2066${fmt2(mainFinishHeightM)}\u2069 م`);
    }
    if (subPerimeterM > 0) {
      badgeParts.push(`فرعي: \u2066${fmt2(subWallHeightM)}\u2069 م`);
    }
  }

  return {
    mode: isAreaPerimeter ? 'area_perimeter' : 'dimensions',
    isAreaPerimeter,
    fullHeightM,
    hasFalseCeiling,
    ceilingDropM,
    clearMainHeightM,
    mainFinishHeightM,
    hasCustomMainCeramicHeight,
    areaM2,
    ceilingAreaM2,
    hasCustomCeilingArea,
    estimatedCeilingTiles60,
    ceilingPerimeterAngleM,
    mainPerimeterM,
    subPerimeterM,
    subPerimeterMode,
    subFacesFactor,
    subEffectivePerimeterM,
    subWallHeightM,
    subAboveWallMode,
    plasterAboveFalseCeiling,
    subMasonryLengthM,
    subMasonryHeightM,
    subMasonryAreaM2,
    mainWallGross,
    mainWallDeduction,
    mainWallNet,
    subWallGross,
    subWallDeduction,
    subWallNet,
    totalWallGross,
    totalWallDeduction,
    totalWallNet,
    subAboveHeightM,
    subAboveGross,
    subAboveDeduction,
    subAboveNet,
    aboveCeilingHeightM,
    aboveCeilingPlasterGross,
    aboveCeilingPlasterDeduction,
    aboveCeilingPlasterNet,
    openingDetails,
    openingDetailByKey,
    rawDoorsArea,
    rawWindowsArea,
    rawOpeningsArea,
    isoperimetric: {
      checked: canCheckIso,
      isValid: isoValid,
      checkedPerimeterM,
      minPossiblePerimeterM,
      includesSubPerimeter,
    },
    repLengthM: rep.length,
    repWidthM: rep.width,
    repDerivedFromAreaPerimeter: rep.derived,
    autoLayoutBadge: badgeParts.join(' | '),
  };
}
