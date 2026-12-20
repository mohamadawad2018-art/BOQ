import type { DoorEntry, DoorType, Floor, Space, SubRoom, WindowEntry, WindowType } from '../types/boq';
import type {
  AutoLayoutBoqDetailRow,
  AutoLayoutBoqSummary,
  BulkWallTarget,
  BulkWallThicknessRule,
  CatalogOpening,
  CatalogRoom,
  CatalogSubRoom,
  CornerJointCap,
  CustomThicknessBucket,
  MeasurementMode,
  MeasureOsnapSettings,
  MeasureSnapPoint,
  MergedWallSegment,
  OpeningPlacement,
  ParametricFloorLayout,
  PerRoomFaceSummary,
  PinnedMeasurement,
  ResizeHandle,
  RoomPlacement,
  RoomRotation,
  SnapGuideLine,
  SnapMoveResult,
  SolvedAutoLayout,
  SolvedOpening,
  SolvedRoom,
  SolvedSubRoom,
  SubSpaceArrangement,
  SubSpaceDirection,
  SubSpaceLayoutConfig,
  SwingState,
  WallEdge,
  WallColorStyle,
  WallOverride,
  WallThicknessSource,
} from '../types/autoLayout';
import { buildSpaceDimensionSnapshot, calcMasonryArea } from './calculations';
import { getRoomMetrics } from './roomMetrics';

/**
 * Coordinate System: Metric Y-down (meters).
 * - Room (x, y) is the top-left corner of the CLEAR NET INTERIOR rectangle.
 * - 'top' runs left->right at y; 'bottom' runs left->right at y + h.
 * - 'left' runs top->bottom at x; 'right' runs top->bottom at x + w.
 * - Exterior/shared perimeter walls ALWAYS extrude strictly outwards from clear net interior faces.
 */

export const DEFAULT_EXTERIOR_WALL_M = 0.15;
export const DEFAULT_MAIN_WALL_M = 0.15;
export const DEFAULT_SUBSPACE_WALL_M = 0.1;
export const DEFAULT_PARTITION_WALL_M = 0.1;
export const DEFAULT_SNAP_TOLERANCE_M = 0.35;
export const MIN_OPENING_CORNER_CLEARANCE_M = 0.1;
export const PREFERRED_OPENING_CORNER_CLEARANCE_M = 0.18;
export const PREFERRED_OPENING_GAP_M = 0.25;
export const MIN_STALL_PRACTICAL_WIDTH_M = 0.75;
export const MIN_ROOM_DIM_M = 0.5;
export const MAX_ROOM_DIM_M = 60;

const MIN_SHARED_OVERLAP_M = 0.04;
const MIN_EXTERIOR_SEGMENT_M = 0.03;
const MAX_MERGE_GAP_BASE_M = 0.22;
const WALL_EDGES_ORDER: WallEdge[] = ['bottom', 'right', 'top', 'left'];

export const DOOR_LABELS: Record<DoorType, string> = {
  wood: 'باب خشب',
  aluminum: 'باب ألمنيوم',
  iron_single: 'باب حديد فردي',
  iron_double: 'باب حديد دبل',
  maint_single: 'صيانة باب فردي',
  maint_double: 'صيانة باب دبل',
  maint_aluminum: 'صيانة باب ألمنيوم',
};

export const WINDOW_LABELS: Record<WindowType, string> = {
  aluminum: 'شباك ألمنيوم',
  iron: 'شباك حديد',
  maint: 'صيانة شباك ألمنيوم',
  maint_iron: 'صيانة شباك حديد',
  iron_grille: 'حمايات حديد للنوافذ',
  maint_iron_grille: 'صيانة حمايات حديد',
};

const BATHROOM_KEYWORDS = [
  'حمام',
  'تواليت',
  'مرحاض',
  'دورة مياه',
  'دورات مياه',
  'خلاء',
  'موضئ',
  'wc',
  'w.c',
  'toilet',
  'bath',
  'bathroom',
  'restroom',
  'washroom',
  'lavatory',
];

const SUBSPACE_KEYWORDS = [
  ...BATHROOM_KEYWORDS,
  'مغسل',
  'مغاسل',
  'منور',
  'مخزن',
  'مستودع',
  'فرعي',
  'فرعية',
  'غسيل',
  'خدمات',
  'storage',
  'utility',
  'laundry',
  'shaft',
  'duct',
  'sub-space',
  'subspace',
  'closet',
  'pantry',
];

const SUB_KITCHEN_KEYWORDS = [
  'فرعي',
  'فرعية',
  'تحضير',
  'صغير',
  'sub',
  'pantry',
  'kitchenette',
  'utility',
  'service',
];

function safeNum(v: unknown, fallback = 0): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function round2(v: number): number {
  return Number.isFinite(v) ? Math.round(v * 100) / 100 : 0;
}

export function round3(v: number): number {
  return Number.isFinite(v) ? Math.round(v * 1000) / 1000 : 0;
}

/**
 * Normalizes Eastern Arabic-Indic (٠-٩) and Persian (۰-۹) digits plus Arabic/Latin
 * decimal separators (، ٫ ,) into a standard ASCII decimal string.
 */
export function sanitizeDecimalDraft(raw: string): string {
  const normalized = (raw || '')
    .replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0))
    .replace(/[\u060C\u066B,]/g, '.')
    .replace(/[^0-9.]/g, '');
  const dotIdx = normalized.indexOf('.');
  if (dotIdx === -1) return normalized;
  return normalized.slice(0, dotIdx + 1) + normalized.slice(dotIdx + 1).replace(/\./g, '');
}

/**
 * Parses a numeric input that may contain Arabic-Indic digits or commas.
 * Returns NaN when empty or invalid.
 */
export function parseDecimalInput(raw: string | number): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : NaN;
  const cleaned = sanitizeDecimalDraft(raw).trim();
  if (!cleaned || cleaned === '.') return NaN;
  return parseFloat(cleaned);
}

function makeLocalId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function normalizeText(s: string): string {
  return (s || '')
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .trim();
}

export function isAluminumDoorType(type: DoorType): boolean {
  return type === 'aluminum' || type === 'maint_aluminum';
}

export function isBathroomLikeRoom(space: Pick<Space, 'spaceType' | 'name'>): boolean {
  if (space.spaceType === 'bathrooms' || space.spaceType === 'prefab_bathrooms') {
    return true;
  }
  const norm = normalizeText(space.name);
  return BATHROOM_KEYWORDS.some((kw) => norm.includes(normalizeText(kw)));
}

export function isSubSpaceRoom(space: Pick<Space, 'spaceType' | 'name'>): boolean {
  if (space.spaceType === 'bathrooms' || space.spaceType === 'prefab_bathrooms') {
    return true;
  }
  const norm = normalizeText(space.name);
  if (space.spaceType === 'buffet_kitchen') {
    return SUB_KITCHEN_KEYWORDS.some((kw) => norm.includes(normalizeText(kw)));
  }
  return SUBSPACE_KEYWORDS.some((kw) => norm.includes(normalizeText(kw)));
}

export function sharedWallThicknessM(isSubA: boolean, isSubB: boolean): number {
  return isSubA || isSubB ? DEFAULT_SUBSPACE_WALL_M : DEFAULT_MAIN_WALL_M;
}

export function makeSharedSegmentKey(
  roomAId: string,
  edgeA: WallEdge,
  roomBId: string,
  edgeB: WallEdge
): string {
  const p1 = `${roomAId}:${edgeA}`;
  const p2 = `${roomBId}:${edgeB}`;
  return p1 <= p2 ? `shared:${p1}|${p2}` : `shared:${p2}|${p1}`;
}

export function makeExteriorSegmentKey(
  roomId: string,
  edge: WallEdge,
  splitIndex: number,
  splitCount: number
): string {
  return splitCount <= 1 ? `ext:${roomId}:${edge}` : `ext:${roomId}:${edge}#${splitIndex}`;
}

export function makePartitionSegmentKey(roomId: string, partId: string): string {
  return `part:${roomId}:${partId}`;
}

export function createEmptyParametricLayout(useInBoq = true): ParametricFloorLayout {
  return {
    roomPlacements: [],
    openingPlacements: [],
    wallOverrides: {},
    roomWallRules: {},
    pinnedMeasurements: [],
    useInBoq,
    gridSnapStep: 0.05,
    updatedAt: new Date().toISOString(),
  };
}

function sanitizeBulkRule(raw: unknown): BulkWallThicknessRule | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const out: BulkWallThicknessRule = {};
  if (typeof r.allCm === 'number' && Number.isFinite(r.allCm) && r.allCm >= 4) {
    out.allCm = clamp(round2(r.allCm), 4, 80);
  }
  if (typeof r.mainCm === 'number' && Number.isFinite(r.mainCm) && r.mainCm >= 4) {
    out.mainCm = clamp(round2(r.mainCm), 4, 80);
  }
  if (typeof r.partitionCm === 'number' && Number.isFinite(r.partitionCm) && r.partitionCm >= 4) {
    out.partitionCm = clamp(round2(r.partitionCm), 4, 80);
  }
  return out.allCm !== undefined || out.mainCm !== undefined || out.partitionCm !== undefined
    ? out
    : undefined;
}

function sanitizeSubSpaceLayout(raw: unknown): SubSpaceLayoutConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const validArr = new Set<SubSpaceArrangement>(['single_full', 'single_corridor', 'double_corridor']);
  const validSwing = new Set<SwingState>([0, 1, 2, 3]);
  const arrangement: SubSpaceArrangement = validArr.has(r.arrangement as SubSpaceArrangement)
    ? (r.arrangement as SubSpaceArrangement)
    : 'single_corridor';
  const direction: SubSpaceDirection = r.direction === 'vertical' ? 'vertical' : 'horizontal';
  const corridorWidth = clamp(round3(safeNum(r.corridorWidth, 1.2)), 0.35, 15);
  const corridorSide: 'start' | 'end' = r.corridorSide === 'start' ? 'start' : 'end';

  const cleanRatios = (arr: unknown): number[] | undefined => {
    if (!Array.isArray(arr) || arr.length === 0) return undefined;
    const nums = arr
      .map((v) => safeNum(v, -1))
      .filter((n) => n > 0.02 && n < 0.98)
      .map((n) => round3(n));
    return nums.length === arr.length ? nums : undefined;
  };

  const stallDoorSwings: Record<string, SwingState> = {};
  if (r.stallDoorSwings && typeof r.stallDoorSwings === 'object') {
    for (const [k, v] of Object.entries(r.stallDoorSwings as Record<string, unknown>)) {
      if (k && validSwing.has(v as SwingState)) stallDoorSwings[k] = v as SwingState;
    }
  }

  const stallDoorOffsets: Record<string, number> = {};
  if (r.stallDoorOffsets && typeof r.stallDoorOffsets === 'object') {
    for (const [k, v] of Object.entries(r.stallDoorOffsets as Record<string, unknown>)) {
      if (k && typeof v === 'number' && Number.isFinite(v) && v >= 0) {
        stallDoorOffsets[k] = round3(v);
      }
    }
  }

  return {
    arrangement,
    direction,
    corridorWidth,
    corridorSide,
    ...(cleanRatios(r.dividerPositions) ? { dividerPositions: cleanRatios(r.dividerPositions) } : {}),
    ...(cleanRatios(r.dividerPositionsRow2)
      ? { dividerPositionsRow2: cleanRatios(r.dividerPositionsRow2) }
      : {}),
    ...(Object.keys(stallDoorSwings).length > 0 ? { stallDoorSwings } : {}),
    ...(Object.keys(stallDoorOffsets).length > 0 ? { stallDoorOffsets } : {}),
  };
}

export function sanitizeParametricFloorLayout(raw?: ParametricFloorLayout | null): ParametricFloorLayout {
  if (!raw || typeof raw !== 'object') {
    return createEmptyParametricLayout(true);
  }
  const validEdges = new Set<WallEdge>(['top', 'right', 'bottom', 'left']);
  const validRot = new Set<RoomRotation>([0, 90, 180, 270]);
  const validSwing = new Set<SwingState>([0, 1, 2, 3]);

  const seenRooms = new Set<string>();
  const roomPlacements: RoomPlacement[] = [];
  if (Array.isArray(raw.roomPlacements)) {
    for (const rp of raw.roomPlacements) {
      if (!rp || typeof rp !== 'object' || typeof rp.roomId !== 'string' || !rp.roomId) continue;
      if (seenRooms.has(rp.roomId)) continue;
      seenRooms.add(rp.roomId);
      const rot = validRot.has(rp.rotation) ? rp.rotation : 0;
      const subLayout = sanitizeSubSpaceLayout(rp.subSpaceLayout);
      roomPlacements.push({
        roomId: rp.roomId,
        sourceSpaceId:
          typeof rp.sourceSpaceId === 'string' && rp.sourceSpaceId
            ? rp.sourceSpaceId
            : rp.roomId.split('__')[0],
        instanceIndex:
          typeof rp.instanceIndex === 'number' && Number.isFinite(rp.instanceIndex)
            ? rp.instanceIndex
            : undefined,
        x: round3(safeNum(rp.x, 0)),
        y: round3(safeNum(rp.y, 0)),
        rotation: rot,
        ...(rp.locked === true ? { locked: true } : {}),
        ...(subLayout ? { subSpaceLayout: subLayout } : {}),
      });
    }
  }

  const seenOpenings = new Set<string>();
  const openingPlacements: OpeningPlacement[] = [];
  if (Array.isArray(raw.openingPlacements)) {
    for (const op of raw.openingPlacements) {
      if (!op || typeof op !== 'object' || typeof op.openingId !== 'string' || !op.openingId) continue;
      if (typeof op.roomId !== 'string' || !op.roomId) continue;
      if (seenOpenings.has(op.openingId)) continue;
      seenOpenings.add(op.openingId);
      openingPlacements.push({
        openingId: op.openingId,
        sourceEntryId: typeof op.sourceEntryId === 'string' ? op.sourceEntryId : '',
        kind: op.kind === 'door' ? 'door' : 'window',
        roomId: op.roomId,
        wallEdge: validEdges.has(op.wallEdge) ? op.wallEdge : 'top',
        offsetFromStart: Math.max(0, round3(safeNum(op.offsetFromStart, 0))),
        swingState: validSwing.has(op.swingState) ? op.swingState : 0,
        ...(op.manual === true ? { manual: true } : {}),
      });
    }
  }

  const wallOverrides: Record<string, WallOverride> = {};
  if (raw.wallOverrides && typeof raw.wallOverrides === 'object') {
    for (const [k, v] of Object.entries(raw.wallOverrides)) {
      if (!k || !v || typeof v !== 'object') continue;
      const cm = clamp(round2(safeNum(v.thicknessCm, 15)), 4, 80);
      const validColor =
        typeof v.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.color.trim())
          ? v.color.trim().toLowerCase()
          : undefined;
      wallOverrides[k] = {
        thicknessCm: cm,
        ...(typeof v.isExterior === 'boolean' ? { isExterior: v.isExterior } : {}),
        ...(v.deleted === true ? { deleted: true } : {}),
        ...(validColor ? { color: validColor } : {}),
        ...(typeof v.isNewConstruction === 'boolean' ? { isNewConstruction: v.isNewConstruction } : {}),
      };
    }
  }

  const roomWallRules: Record<string, BulkWallThicknessRule> = {};
  if (raw.roomWallRules && typeof raw.roomWallRules === 'object') {
    for (const [k, v] of Object.entries(raw.roomWallRules)) {
      if (!k) continue;
      const cleaned = sanitizeBulkRule(v);
      if (cleaned) roomWallRules[k] = cleaned;
    }
  }

  const floorWallRule = sanitizeBulkRule(raw.floorWallRule);

  const pinnedMeasurements: PinnedMeasurement[] = [];
  if (Array.isArray(raw.pinnedMeasurements)) {
    for (const pm of raw.pinnedMeasurements) {
      if (!pm || typeof pm !== 'object' || typeof pm.id !== 'string' || !pm.id) continue;
      const x1 = safeNum(pm.x1, NaN);
      const y1 = safeNum(pm.y1, NaN);
      const x2 = safeNum(pm.x2, NaN);
      const y2 = safeNum(pm.y2, NaN);
      if ([x1, y1, x2, y2].every(Number.isFinite) && Math.hypot(x2 - x1, y2 - y1) > 0.005) {
        const rawOff = typeof pm.offset === 'number' && Number.isFinite(pm.offset) ? pm.offset : 0.45;
        const mode: MeasurementMode =
          pm.mode === 'horizontal' || pm.mode === 'vertical' ? pm.mode : 'aligned';
        // Legacy records saved before `pinned` was introduced default to pinned: true
        const pinned = pm.pinned !== false;
        pinnedMeasurements.push({
          id: pm.id,
          x1: round3(x1),
          y1: round3(y1),
          x2: round3(x2),
          y2: round3(y2),
          offset: clamp(round3(rawOff), -25, 25),
          mode,
          pinned,
        });
      }
    }
  }

  const validWallColorStyles = new Set<WallColorStyle>([
    'by_thickness',
    'autocad_dark',
    'blueprint',
    'concrete',
    'custom',
  ]);
  const wallColorStyle: WallColorStyle =
    raw.wallColorStyle && validWallColorStyles.has(raw.wallColorStyle)
      ? raw.wallColorStyle
      : 'by_thickness';
  const customWallColor =
    typeof raw.customWallColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.customWallColor)
      ? raw.customWallColor
      : undefined;

  return {
    roomPlacements,
    openingPlacements,
    wallOverrides,
    roomWallRules,
    ...(floorWallRule ? { floorWallRule } : {}),
    pinnedMeasurements,
    useInBoq: raw.useInBoq !== false,
    gridSnapStep: raw.gridSnapStep === 0.1 ? 0.1 : 0.05,
    wallColorStyle,
    ...(customWallColor ? { customWallColor } : {}),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
  };
}

export function getEdgeOrientation(edge: WallEdge): 'h' | 'v' {
  return edge === 'top' || edge === 'bottom' ? 'h' : 'v';
}

export function getEdgeLength(w: number, h: number, edge: WallEdge): number {
  return edge === 'top' || edge === 'bottom' ? w : h;
}

export function getRotatedDims(
  catalog: Pick<CatalogRoom, 'length' | 'width'>,
  rotation: RoomRotation
): { w: number; h: number } {
  if (rotation === 90 || rotation === 270) {
    return { w: catalog.width, h: catalog.length };
  }
  return { w: catalog.length, h: catalog.width };
}

export function mapActiveDimsToSurvey(
  w: number,
  h: number,
  rotation: RoomRotation
): { length: number; width: number } {
  if (rotation === 90 || rotation === 270) {
    return { length: round2(h), width: round2(w) };
  }
  return { length: round2(w), width: round2(h) };
}

function resolveCatalogSubRooms(subRooms: SubRoom[] | undefined, roomHeight: number): CatalogSubRoom[] {
  if (!Array.isArray(subRooms) || subRooms.length === 0) return [];
  const first = subRooms[0];
  const firstL = safeNum(first?.length, 0);
  const firstW = safeNum(first?.width, 0);
  const firstH = safeNum(first?.height, 0);

  return subRooms.map((sr, idx) => {
    const rawL = safeNum(sr?.length, 0);
    const rawW = safeNum(sr?.width, 0);
    const rawH = safeNum(sr?.height, 0);

    let length: number;
    let lengthSource: 'entered' | 'inherited' | 'default';
    if (rawL > 0) {
      length = rawL;
      lengthSource = 'entered';
    } else if (idx > 0 && firstL > 0) {
      length = firstL;
      lengthSource = 'inherited';
    } else {
      length = 1;
      lengthSource = 'default';
    }

    let width: number;
    let widthSource: 'entered' | 'inherited' | 'default';
    if (rawW > 0) {
      width = rawW;
      widthSource = 'entered';
    } else if (idx > 0 && firstW > 0) {
      width = firstW;
      widthSource = 'inherited';
    } else {
      width = 1;
      widthSource = 'default';
    }

    const effH = rawH > 0 ? rawH : firstH > 0 ? firstH : Math.min(2.0, roomHeight);
    return {
      id: sr?.id || `sub_${idx + 1}`,
      index: idx,
      label: (sr?.label || '').trim() || `خلاء ${idx + 1}`,
      length: round3(length),
      width: round3(width),
      height: round3(clamp(effH, 0.5, roomHeight)),
      lengthSource,
      widthSource,
    };
  });
}

/**
 * Reads all Field Survey spaces for a floor in their exact original entry order.
 * Expands `multiplier > 1` into distinct placeable room instances, expands
 * `door.count` / `window.count` into individual openings, and resolves bathroom sub-rooms.
 */
export function buildFloorSurveyCatalog(floor: Floor): CatalogRoom[] {
  const defaultFloorHeight = Math.max(0.5, safeNum(floor.height, 3));
  const result: CatalogRoom[] = [];
  let orderIndex = 1;

  for (const sp of floor.spaces ?? []) {
    const mult = Math.max(1, Math.min(50, Math.floor(safeNum(sp.multiplier, 1))));
    const metrics = getRoomMetrics(sp, defaultFloorHeight);
    const isAreaPerimeter = metrics.isAreaPerimeter;
    let length = isAreaPerimeter ? metrics.repLengthM : Math.max(0, round3(safeNum(sp.length, 0)));
    let width = isAreaPerimeter ? metrics.repWidthM : Math.max(0, round3(safeNum(sp.width, 0)));
    const height = Math.max(
      0.5,
      round3(safeNum(sp.height, 0) > 0 ? safeNum(sp.height, 0) : defaultFloorHeight)
    );
    const isBathroom =
      sp.spaceType === 'bathrooms' ||
      sp.spaceType === 'prefab_bathrooms' ||
      (Array.isArray(sp.subRooms) && sp.subRooms.length > 0);
    const subRooms = isAreaPerimeter
      ? []
      : isBathroom
        ? resolveCatalogSubRooms(sp.subRooms, height)
        : [];
    const hasActiveSubRooms = isAreaPerimeter
      ? metrics.subEffectivePerimeterM > 0
      : subRooms.length > 0;
    const isWetBathroom = isBathroom || isBathroomLikeRoom(sp);
    // Bathrooms/toilets with NO sub-rooms retain 15 cm walls instead of dropping to 10 cm
    const isSub = isWetBathroom ? hasActiveSubRooms : isSubSpaceRoom(sp);

    let hasDerivedOuterDims = isAreaPerimeter && metrics.repDerivedFromAreaPerimeter;
    if (!isAreaPerimeter && (length <= 0.05 || width <= 0.05) && subRooms.length > 0) {
      // Derive practical outer envelope when survey left outer L/W empty on a multi-stall bathroom
      const sumW = subRooms.reduce((a, s) => a + s.width, 0);
      const maxL = Math.max(...subRooms.map((s) => s.length));
      const divT = Math.max(0, subRooms.length - 1) * DEFAULT_PARTITION_WALL_M;
      length = round3(Math.max(1.2, sumW + divT));
      width = round3(Math.max(1.8, maxL + DEFAULT_PARTITION_WALL_M + 1.2));
      hasDerivedOuterDims = true;
    }

    const hasValidDims = isAreaPerimeter
      ? metrics.areaM2 > 0.01 && length > 0.05 && width > 0.05
      : length > 0.05 && width > 0.05;
    const baseName = (sp.name || '').trim() || `فراغ ${orderIndex}`;

    for (let inst = 1; inst <= mult; inst++) {
      const roomId = mult === 1 ? sp.id : `${sp.id}__${inst}`;
      const displayName = mult === 1 ? baseName : `${baseName} (${inst}/${mult})`;
      const openings: CatalogOpening[] = [];
      let doorCount = 0;
      let windowCount = 0;
      let aluminumDoorCount = 0;

      for (const d of sp.doors ?? []) {
        const cnt = Math.max(0, Math.min(50, Math.floor(safeNum(d.count, 0))));
        const dw = Math.max(0.2, round3(safeNum(d.width, 0.9)));
        const dh = Math.max(0.5, round3(safeNum(d.height, 2.1)));
        const isDouble = d.type === 'iron_double' || d.type === 'maint_double';
        const isAlum = isAluminumDoorType(d.type);
        for (let i = 1; i <= cnt; i++) {
          doorCount++;
          if (isAlum) aluminumDoorCount++;
          openings.push({
            openingId: `${roomId}::d::${d.id}#${i}`,
            sourceEntryId: d.id,
            roomId,
            kind: 'door',
            subType: d.type,
            label: DOOR_LABELS[d.type] || 'باب',
            width: dw,
            height: dh,
            isDouble,
            isAluminumDoor: isAlum,
          });
        }
      }

      for (const win of sp.windows ?? []) {
        if (win.type === 'iron_grille' || win.type === 'maint_iron_grille') continue;
        const cnt = Math.max(0, Math.min(50, Math.floor(safeNum(win.count, 0))));
        const ww = Math.max(0.2, round3(safeNum(win.width, 1.2)));
        const wh = Math.max(0.2, round3(safeNum(win.height, 1.2)));
        for (let i = 1; i <= cnt; i++) {
          windowCount++;
          openings.push({
            openingId: `${roomId}::w::${win.id}#${i}`,
            sourceEntryId: win.id,
            roomId,
            kind: 'window',
            subType: win.type,
            label: WINDOW_LABELS[win.type] || 'شباك',
            width: ww,
            height: wh,
            isDouble: false,
            isAluminumDoor: false,
          });
        }
      }

      result.push({
        orderIndex,
        roomId,
        sourceSpaceId: sp.id,
        instanceIndex: inst,
        instanceCount: mult,
        name: baseName,
        displayName,
        spaceType: sp.spaceType,
        isBathroom,
        isSubSpace: isSub,
        length,
        width,
        height,
        netArea: isAreaPerimeter ? round2(metrics.areaM2) : round2(length * width),
        hasValidDims,
        ...(hasDerivedOuterDims ? { hasDerivedOuterDims: true } : {}),
        ...(isAreaPerimeter
          ? {
              isAreaPerimeter: true,
              areaPerimeterBadge: metrics.autoLayoutBadge,
              mainPerimeterM: metrics.mainPerimeterM,
              subPerimeterM: metrics.subEffectivePerimeterM,
            }
          : {}),
        doorCount,
        windowCount,
        aluminumDoorCount,
        ...(calcMasonryArea(sp.block20) > 0 ||
        calcMasonryArea(sp.block15) > 0 ||
        calcMasonryArea(sp.block10) > 0 ||
        (sp.block20Walls || []).some((w) => calcMasonryArea(w) > 0) ||
        (sp.block15Walls || []).some((w) => calcMasonryArea(w) > 0) ||
        (sp.block10Walls || []).some((w) => calcMasonryArea(w) > 0) ||
        safeNum(sp.subMasonryLengthM, 0) > 0
          ? { hasNewMasonry: true }
          : {}),
        openings,
        subRooms,
      });
      orderIndex++;
    }
  }

  return result;
}

/**
 * Separates aluminum stall doors (1 per bathroom sub-room) from perimeter openings
 * (main entrance door like wood/iron or extra aluminum door + all windows).
 */
export function partitionBathroomOpenings(room: CatalogRoom): {
  stallDoorBySubIndex: Map<number, CatalogOpening>;
  stallDoorIds: Set<string>;
  perimeterOpenings: CatalogOpening[];
} {
  const stallDoorBySubIndex = new Map<number, CatalogOpening>();
  const stallDoorIds = new Set<string>();
  if (room.subRooms.length === 0) {
    return { stallDoorBySubIndex, stallDoorIds, perimeterOpenings: room.openings };
  }

  const aluminumDoors = room.openings.filter((o) => o.isAluminumDoor);
  const assignCount = Math.min(aluminumDoors.length, room.subRooms.length);
  for (let i = 0; i < assignCount; i++) {
    stallDoorBySubIndex.set(i, aluminumDoors[i]);
    stallDoorIds.add(aluminumDoors[i].openingId);
  }

  const perimeterOpenings = room.openings.filter((o) => !stallDoorIds.has(o.openingId));
  return { stallDoorBySubIndex, stallDoorIds, perimeterOpenings };
}

export function getDefaultSubSpaceLayout(
  room: Pick<CatalogRoom, 'subRooms'>,
  activeW: number,
  activeH: number
): SubSpaceLayoutConfig {
  const direction: SubSpaceDirection = activeW >= activeH ? 'horizontal' : 'vertical';
  const spanV = direction === 'horizontal' ? activeH : activeW;
  const n = room.subRooms.length;
  const firstDepth = room.subRooms[0]?.length ?? 1.4;

  let arrangement: SubSpaceArrangement;
  if (n >= 4 && spanV >= 3.0) {
    arrangement = 'double_corridor';
  } else if (spanV >= 1.75) {
    arrangement = 'single_corridor';
  } else {
    arrangement = 'single_full';
  }

  let corridorWidth = 1.2;
  if (arrangement === 'single_corridor') {
    const remaining = spanV - firstDepth - DEFAULT_PARTITION_WALL_M;
    corridorWidth = clamp(round2(remaining >= 0.75 ? remaining : spanV * 0.42), 0.55, Math.max(0.55, spanV - 0.65));
  } else if (arrangement === 'double_corridor') {
    const remaining = spanV - 2 * firstDepth - 2 * DEFAULT_PARTITION_WALL_M;
    corridorWidth = clamp(round2(remaining >= 0.8 ? remaining : spanV * 0.34), 0.55, Math.max(0.55, spanV - 1.2));
  }

  return {
    arrangement,
    direction,
    corridorWidth,
    corridorSide: 'end',
  };
}

// =============================================================================
// Bulk & Individual Wall Thickness Precedence Engine
// Precedence: Individual > Room Bulk > Floor Bulk > Automatic Default
// =============================================================================

function pickBulkCm(rule: BulkWallThicknessRule | undefined, isPartition: boolean): number | undefined {
  if (!rule) return undefined;
  return isPartition ? (rule.partitionCm ?? rule.allCm) : (rule.mainCm ?? rule.allCm);
}

export function resolveWallThicknessCm(
  segmentKey: string,
  roomAId: string,
  roomBId: string | undefined,
  isPartition: boolean,
  defaultCm: number,
  layout: Pick<ParametricFloorLayout, 'wallOverrides' | 'roomWallRules' | 'floorWallRule'>,
  fallbackOverrideKey?: string
): { cm: number; source: WallThicknessSource; isManualOverride: boolean } {
  const ov =
    layout.wallOverrides[segmentKey] ??
    (fallbackOverrideKey ? layout.wallOverrides[fallbackOverrideKey] : undefined);
  if (ov && Number.isFinite(ov.thicknessCm) && ov.thicknessCm >= 4) {
    return { cm: round2(ov.thicknessCm), source: 'individual', isManualOverride: true };
  }

  const ruleA = pickBulkCm(layout.roomWallRules?.[roomAId], isPartition);
  const ruleB = roomBId ? pickBulkCm(layout.roomWallRules?.[roomBId], isPartition) : undefined;
  if (ruleA !== undefined || ruleB !== undefined) {
    const cm =
      ruleA !== undefined && ruleB !== undefined
        ? Math.max(ruleA, ruleB)
        : (ruleA ?? ruleB)!;
    return { cm: round2(cm), source: 'room_bulk', isManualOverride: false };
  }

  const floorCm = pickBulkCm(layout.floorWallRule, isPartition);
  if (floorCm !== undefined) {
    return { cm: round2(floorCm), source: 'floor_bulk', isManualOverride: false };
  }

  return { cm: round2(defaultCm), source: 'default', isManualOverride: false };
}

function segmentMatchesTarget(isPartition: boolean, target: BulkWallTarget): boolean {
  if (target === 'all') return true;
  if (target === 'main_only') return !isPartition;
  return isPartition;
}

export function applyBulkWallThickness(
  layout: ParametricFloorLayout,
  solved: SolvedAutoLayout,
  options: {
    scope: 'room' | 'floor';
    roomId?: string;
    target: BulkWallTarget;
    thicknessCm: number;
    overrideIndividual: boolean;
  }
): ParametricFloorLayout {
  const cm = clamp(round2(options.thicknessCm), 4, 80);
  const mergeRule = (prev?: BulkWallThicknessRule): BulkWallThicknessRule => {
    const next: BulkWallThicknessRule = { ...(prev ?? {}) };
    if (options.target === 'all') {
      next.allCm = cm;
      delete next.mainCm;
      delete next.partitionCm;
    } else if (options.target === 'main_only') {
      next.mainCm = cm;
    } else {
      next.partitionCm = cm;
    }
    return next;
  };

  let nextFloorRule = layout.floorWallRule;
  const nextRoomRules: Record<string, BulkWallThicknessRule> = { ...(layout.roomWallRules ?? {}) };

  if (options.scope === 'floor') {
    nextFloorRule = mergeRule(layout.floorWallRule);
    // Also clear lower-level room rules that conflict with the same target when user overrides floor-wide
    if (options.overrideIndividual) {
      for (const [rid, rr] of Object.entries(nextRoomRules)) {
        const updated = { ...rr };
        if (options.target === 'all') {
          delete nextRoomRules[rid];
          continue;
        } else if (options.target === 'main_only') {
          delete updated.mainCm;
          if (updated.allCm !== undefined && updated.partitionCm === undefined) delete updated.allCm;
        } else {
          delete updated.partitionCm;
          if (updated.allCm !== undefined && updated.mainCm === undefined) delete updated.allCm;
        }
        if (updated.allCm === undefined && updated.mainCm === undefined && updated.partitionCm === undefined) {
          delete nextRoomRules[rid];
        } else {
          nextRoomRules[rid] = updated;
        }
      }
    }
  } else if (options.roomId) {
    nextRoomRules[options.roomId] = mergeRule(nextRoomRules[options.roomId]);
  }

  const nextOverrides: Record<string, WallOverride> = { ...layout.wallOverrides };
  if (options.overrideIndividual) {
    const wallByKey = new Map(solved.walls.map((w) => [w.segmentKey, w]));
    const clearThicknessOverride = (k: string) => {
      const ov = nextOverrides[k];
      if (ov?.deleted || ov?.color || typeof ov?.isNewConstruction === 'boolean') {
        nextOverrides[k] = {
          thicknessCm: cm,
          ...(typeof ov.isExterior === 'boolean' ? { isExterior: ov.isExterior } : {}),
          ...(ov.deleted ? { deleted: true } : {}),
          ...(ov.color ? { color: ov.color } : {}),
          ...(typeof ov.isNewConstruction === 'boolean' ? { isNewConstruction: ov.isNewConstruction } : {}),
        };
      } else {
        delete nextOverrides[k];
      }
    };
    for (const key of Object.keys(nextOverrides)) {
      const seg = wallByKey.get(key);
      if (seg) {
        if (
          options.scope === 'room' &&
          options.roomId &&
          seg.roomAId !== options.roomId &&
          seg.roomBId !== options.roomId
        ) {
          continue;
        }
        if (!segmentMatchesTarget(seg.isPartition, options.target)) continue;
        clearThicknessOverride(key);
      } else if (options.scope === 'floor' && options.target === 'all') {
        clearThicknessOverride(key);
      } else if (options.scope === 'room' && options.roomId && overrideMentionsRoom(key, options.roomId)) {
        const isPartKey = key.startsWith('part:');
        if (segmentMatchesTarget(isPartKey, options.target)) {
          clearThicknessOverride(key);
        }
      }
    }
  }

  return {
    ...layout,
    floorWallRule: nextFloorRule,
    roomWallRules: nextRoomRules,
    wallOverrides: nextOverrides,
    updatedAt: new Date().toISOString(),
  };
}

export function clearBulkWallThickness(
  layout: ParametricFloorLayout,
  scope: 'room' | 'floor',
  roomId?: string
): ParametricFloorLayout {
  if (scope === 'floor') {
    const next = { ...layout, updatedAt: new Date().toISOString() };
    delete next.floorWallRule;
    return next;
  }
  if (!roomId) return layout;
  const nextRoomRules = { ...(layout.roomWallRules ?? {}) };
  delete nextRoomRules[roomId];
  return {
    ...layout,
    roomWallRules: nextRoomRules,
    updatedAt: new Date().toISOString(),
  };
}

// =============================================================================
// Opening Distribution, Clamping & Cross-Wall Sliding
// =============================================================================

interface PlacedSpan {
  start: number;
  end: number;
}

function findAvailableSlotOnEdge(
  edgeLen: number,
  openingW: number,
  existing: PlacedSpan[],
  clearance: number,
  gap: number
): number | null {
  const usableStart = clearance;
  const usableEnd = edgeLen - clearance;
  if (openingW > usableEnd - usableStart + 1e-6) return null;

  const sorted = [...existing].sort((a, b) => a.start - b.start);
  const candidates: Array<{ start: number; end: number }> = [];
  let cursor = usableStart;
  for (const span of sorted) {
    const segEnd = span.start - gap;
    if (segEnd - cursor >= openingW - 1e-6) {
      candidates.push({ start: cursor, end: segEnd });
    }
    cursor = Math.max(cursor, span.end + gap);
  }
  if (usableEnd - cursor >= openingW - 1e-6) {
    candidates.push({ start: cursor, end: usableEnd });
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.end - b.start - (a.end - a.start));
  const best = candidates[0];
  return round3(best.start + (best.end - best.start - openingW) / 2);
}

/**
 * Detects which of a room box's 4 edges directly abut an already-placed neighboring room
 * (within typical shared wall merge thickness). Used so auto-placed windows strictly avoid
 * shared interior walls between two rooms.
 */
export function computeAdjacentEdgesForBox(
  box: { roomId?: string; x: number; y: number; w: number; h: number },
  others: ReadonlyArray<{ roomId?: string; x: number; y: number; w: number; h: number }>,
  maxGap = MAX_MERGE_GAP_BASE_M + 0.14
): Set<WallEdge> {
  const shared = new Set<WallEdge>();
  const minOverlap = 0.25;
  for (const o of others) {
    if (box.roomId && o.roomId && o.roomId === box.roomId) continue;
    const overlapX = Math.min(box.x + box.w, o.x + o.w) - Math.max(box.x, o.x);
    if (overlapX >= minOverlap) {
      const gapTop = box.y - (o.y + o.h);
      if (gapTop >= -0.02 && gapTop <= maxGap) shared.add('top');
      const gapBottom = o.y - (box.y + box.h);
      if (gapBottom >= -0.02 && gapBottom <= maxGap) shared.add('bottom');
    }
    const overlapY = Math.min(box.y + box.h, o.y + o.h) - Math.max(box.y, o.y);
    if (overlapY >= minOverlap) {
      const gapLeft = box.x - (o.x + o.w);
      if (gapLeft >= -0.02 && gapLeft <= maxGap) shared.add('left');
      const gapRight = o.x - (box.x + box.w);
      if (gapRight >= -0.02 && gapRight <= maxGap) shared.add('right');
    }
  }
  return shared;
}

/**
 * Evenly distributes a room's perimeter doors and windows across its 4 walls,
 * skipping aluminum stall doors assigned to bathroom sub-rooms.
 * When `sharedEdges` is provided, windows are given absolute priority on exposed
 * exterior walls (never auto-placed on a shared interior wall when any exterior wall exists).
 */
export function distributeOpeningsForRoom(
  room: CatalogRoom,
  w: number,
  h: number,
  existingOnRoom: OpeningPlacement[] = [],
  subSpaceCfg?: SubSpaceLayoutConfig,
  sharedEdges?: ReadonlySet<WallEdge>
): OpeningPlacement[] {
  const { perimeterOpenings } = partitionBathroomOpenings(room);
  const edgeSpans: Record<WallEdge, PlacedSpan[]> = {
    bottom: [],
    right: [],
    top: [],
    left: [],
  };

  const catalogById = new Map(perimeterOpenings.map((o) => [o.openingId, o]));
  const existingIds = new Set(existingOnRoom.map((e) => e.openingId));
  for (const ex of existingOnRoom) {
    const cat = catalogById.get(ex.openingId);
    if (!cat) continue;
    edgeSpans[ex.wallEdge].push({
      start: ex.offsetFromStart,
      end: ex.offsetFromStart + cat.width,
    });
  }

  const toPlace = perimeterOpenings.filter((o) => !existingIds.has(o.openingId));
  if (toPlace.length === 0) return [];

  const doors = toPlace.filter((o) => o.kind === 'door').sort((a, b) => b.width - a.width);
  const windows = toPlace.filter((o) => o.kind === 'window').sort((a, b) => b.width - a.width);

  const created: OpeningPlacement[] = [];
  const usedCounts: Record<WallEdge, number> = {
    bottom: edgeSpans.bottom.length,
    right: edgeSpans.right.length,
    top: edgeSpans.top.length,
    left: edgeSpans.left.length,
  };

  // Prefer placing a bathroom's main entrance door on the corridor outer edge when applicable
  let doorPref: WallEdge[] = ['bottom', 'left', 'right', 'top'];
  let winPref: WallEdge[] = ['top', 'right', 'left', 'bottom'];
  if (room.subRooms.length > 0) {
    const cfg = subSpaceCfg ?? getDefaultSubSpaceLayout(room, w, h);
    if (cfg.arrangement === 'single_corridor') {
      if (cfg.direction === 'horizontal') {
        doorPref = cfg.corridorSide === 'start'
          ? ['top', 'left', 'right', 'bottom']
          : ['bottom', 'left', 'right', 'top'];
        winPref = cfg.corridorSide === 'start'
          ? ['bottom', 'right', 'left', 'top']
          : ['top', 'right', 'left', 'bottom'];
      } else {
        doorPref = cfg.corridorSide === 'start'
          ? ['left', 'bottom', 'top', 'right']
          : ['right', 'bottom', 'top', 'left'];
        winPref = cfg.corridorSide === 'start'
          ? ['right', 'top', 'bottom', 'left']
          : ['left', 'top', 'bottom', 'right'];
      }
    } else if (cfg.arrangement === 'double_corridor') {
      doorPref = cfg.direction === 'horizontal'
        ? ['left', 'right', 'bottom', 'top']
        : ['bottom', 'top', 'left', 'right'];
    }
  }

  // Strictly prioritize exposed exterior walls for windows
  const exteriorWinPref = sharedEdges && sharedEdges.size > 0
    ? winPref.filter((e) => !sharedEdges.has(e))
    : winPref;
  const effectiveWinPref = exteriorWinPref.length > 0 ? exteriorWinPref : winPref;
  const fallbackWinEdges =
    sharedEdges && sharedEdges.size > 0 && exteriorWinPref.length > 0
      ? winPref.filter((e) => sharedEdges.has(e))
      : [];

  const tryPlaceItem = (
    item: CatalogOpening,
    preferredOrder: WallEdge[],
    strictAvoidFallback?: WallEdge[]
  ) => {
    const ranked = [...preferredOrder].sort((a, b) => {
      const ca = usedCounts[a];
      const cb = usedCounts[b];
      if (ca !== cb) return ca - cb;
      return preferredOrder.indexOf(a) - preferredOrder.indexOf(b);
    });

    const passes: Array<{ clearance: number; gap: number }> = [
      { clearance: PREFERRED_OPENING_CORNER_CLEARANCE_M, gap: PREFERRED_OPENING_GAP_M },
      { clearance: MIN_OPENING_CORNER_CLEARANCE_M, gap: 0.1 },
      { clearance: 0.02, gap: 0.02 },
    ];

    const attempt = (edges: WallEdge[]): boolean => {
      for (const pass of passes) {
        for (const edge of edges) {
          const edgeLen = getEdgeLength(w, h, edge);
          const offset = findAvailableSlotOnEdge(edgeLen, item.width, edgeSpans[edge], pass.clearance, pass.gap);
          if (offset !== null) {
            edgeSpans[edge].push({ start: offset, end: offset + item.width });
            usedCounts[edge]++;
            created.push({
              openingId: item.openingId,
              sourceEntryId: item.sourceEntryId,
              kind: item.kind,
              roomId: room.roomId,
              wallEdge: edge,
              offsetFromStart: offset,
              swingState: 0,
            });
            return true;
          }
        }
      }
      return false;
    };

    if (attempt(ranked)) return;
    if (strictAvoidFallback && strictAvoidFallback.length > 0 && attempt(strictAvoidFallback)) return;

    const pool = preferredOrder.length > 0 ? preferredOrder : WALL_EDGES_ORDER;
    const longest = [...pool].sort(
      (a, b) => getEdgeLength(w, h, b) - getEdgeLength(w, h, a)
    )[0];
    const edgeLen = getEdgeLength(w, h, longest);
    const offset = round3(Math.max(0, (edgeLen - item.width) / 2));
    edgeSpans[longest].push({ start: offset, end: offset + Math.min(item.width, edgeLen) });
    usedCounts[longest]++;
    created.push({
      openingId: item.openingId,
      sourceEntryId: item.sourceEntryId,
      kind: item.kind,
      roomId: room.roomId,
      wallEdge: longest,
      offsetFromStart: offset,
      swingState: 0,
    });
  };

  for (const d of doors) tryPlaceItem(d, doorPref);
  for (const win of windows) tryPlaceItem(win, effectiveWinPref, fallbackWinEdges);

  for (const edge of WALL_EDGES_ORDER) {
    if (existingOnRoom.some((e) => e.wallEdge === edge)) continue;
    const batch = created.filter((c) => c.wallEdge === edge);
    if (batch.length < 2) continue;
    const edgeLen = getEdgeLength(w, h, edge);
    const totalW = batch.reduce((acc, b) => acc + (catalogById.get(b.openingId)?.width ?? 0), 0);
    const free = edgeLen - totalW;
    if (free > 0.05) {
      const step = free / (batch.length + 1);
      let cursor = step;
      for (const b of batch) {
        const ow = catalogById.get(b.openingId)?.width ?? 0;
        b.offsetFromStart = round3(cursor);
        cursor += ow + step;
      }
    }
  }

  return created;
}

export function clampOpeningOffset(
  edgeLen: number,
  openingW: number,
  rawOffset: number,
  minClearance = MIN_OPENING_CORNER_CLEARANCE_M
): number {
  if (openingW >= edgeLen) return 0;
  const maxClear = Math.max(0, (edgeLen - openingW) / 2);
  const clearance = Math.min(minClearance, maxClear);
  return round3(clamp(rawOffset, clearance, edgeLen - openingW - clearance));
}

export function projectPointerToRoomEdgeOpening(
  worldX: number,
  worldY: number,
  room: SolvedRoom,
  openingWidth: number,
  currentEdge: WallEdge
): { wallEdge: WallEdge; offsetFromStart: number } {
  const { x, y, w, h } = room;
  const distances: Array<{ edge: WallEdge; dist: number; along: number; len: number }> = [
    { edge: 'top', dist: Math.abs(worldY - y), along: worldX - x, len: w },
    { edge: 'bottom', dist: Math.abs(worldY - (y + h)), along: worldX - x, len: w },
    { edge: 'left', dist: Math.abs(worldX - x), along: worldY - y, len: h },
    { edge: 'right', dist: Math.abs(worldX - (x + w)), along: worldY - y, len: h },
  ];

  const cur = distances.find((d) => d.edge === currentEdge)!;
  const nearCorner =
    cur.along < Math.min(0.35, cur.len * 0.25) ||
    cur.along > cur.len - Math.min(0.35, cur.len * 0.25);

  let chosen = cur;
  if (nearCorner || cur.dist > 0.35) {
    let bestScore = Infinity;
    for (const d of distances) {
      const overshoot = d.along < 0 ? -d.along : d.along > d.len ? d.along - d.len : 0;
      const edgeHysteresis = d.edge === currentEdge ? -0.1 : 0;
      const score = d.dist + overshoot * 0.9 + edgeHysteresis;
      if (score < bestScore) {
        bestScore = score;
        chosen = d;
      }
    }
  }

  const offsetFromStart = clampOpeningOffset(chosen.len, openingWidth, chosen.along - openingWidth / 2);
  return { wallEdge: chosen.edge, offsetFromStart };
}

// =============================================================================
// Magnetic Snapping (Move & Resize)
// =============================================================================

function resolveSharedTargetGap(
  roomAId: string,
  edgeA: WallEdge,
  isSubA: boolean,
  roomBId: string,
  edgeB: WallEdge,
  isSubB: boolean,
  layout: Pick<ParametricFloorLayout, 'wallOverrides' | 'roomWallRules' | 'floorWallRule'>
): number {
  const key = makeSharedSegmentKey(roomAId, edgeA, roomBId, edgeB);
  const isPartition = isSubA || isSubB;
  const defaultCm = round2(sharedWallThicknessM(isSubA, isSubB) * 100);
  const { cm } = resolveWallThicknessCm(key, roomAId, roomBId, isPartition, defaultCm, layout);
  return round3(cm / 100);
}

export function computeRoomSnap(
  moving: { roomId: string; w: number; h: number; isSubSpace: boolean },
  rawX: number,
  rawY: number,
  others: SolvedRoom[],
  options: {
    snapEnabled: boolean;
    gridEnabled: boolean;
    gridStep: 0.05 | 0.1;
    tolerance?: number;
    layoutRules: Pick<ParametricFloorLayout, 'wallOverrides' | 'roomWallRules' | 'floorWallRule'>;
  }
): SnapMoveResult {
  const tol = options.tolerance ?? DEFAULT_SNAP_TOLERANCE_M;
  let bestX = rawX;
  let bestDx = tol + 1;
  let guideX: SnapGuideLine | null = null;
  let snappedWallX = false;

  let bestY = rawY;
  let bestDy = tol + 1;
  let guideY: SnapGuideLine | null = null;
  let snappedWallY = false;

  const tryX = (candidateX: number, dist: number, guide: SnapGuideLine, isWallMerge: boolean) => {
    if (dist > tol) return;
    const priorityBonus = isWallMerge ? -0.045 : 0;
    const prevBonus = snappedWallX ? -0.045 : 0;
    if (dist + priorityBonus < bestDx + prevBonus - 1e-6) {
      bestDx = dist;
      bestX = candidateX;
      guideX = guide;
      snappedWallX = isWallMerge;
    }
  };

  const tryY = (candidateY: number, dist: number, guide: SnapGuideLine, isWallMerge: boolean) => {
    if (dist > tol) return;
    const priorityBonus = isWallMerge ? -0.045 : 0;
    const prevBonus = snappedWallY ? -0.045 : 0;
    if (dist + priorityBonus < bestDy + prevBonus - 1e-6) {
      bestDy = dist;
      bestY = candidateY;
      guideY = guide;
      snappedWallY = isWallMerge;
    }
  };

  if (options.snapEnabled) {
    for (const other of others) {
      if (other.catalog.roomId === moving.roomId) continue;

      const hasYOverlap = Math.min(rawY + moving.h, other.y + other.h) - Math.max(rawY, other.y) > -0.55;
      const hasXOverlap = Math.min(rawX + moving.w, other.x + other.w) - Math.max(rawX, other.x) > -0.55;

      if (hasYOverlap) {
        const tLeft = resolveSharedTargetGap(
          moving.roomId, 'left', moving.isSubSpace,
          other.catalog.roomId, 'right', other.isSubSpace,
          options.layoutRules
        );
        const candLeft = other.x + other.w + tLeft;
        tryX(candLeft, Math.abs(rawX - candLeft), {
          orientation: 'v',
          coord: other.x + other.w + tLeft / 2,
          from: Math.min(rawY, other.y) - 0.3,
          to: Math.max(rawY + moving.h, other.y + other.h) + 0.3,
          kind: 'wall_merge',
          thicknessCm: round2(tLeft * 100),
        }, true);

        const tRight = resolveSharedTargetGap(
          moving.roomId, 'right', moving.isSubSpace,
          other.catalog.roomId, 'left', other.isSubSpace,
          options.layoutRules
        );
        const candRight = other.x - tRight - moving.w;
        tryX(candRight, Math.abs(rawX - candRight), {
          orientation: 'v',
          coord: other.x - tRight / 2,
          from: Math.min(rawY, other.y) - 0.3,
          to: Math.max(rawY + moving.h, other.y + other.h) + 0.3,
          kind: 'wall_merge',
          thicknessCm: round2(tRight * 100),
        }, true);
      }

      if (hasXOverlap) {
        const tTop = resolveSharedTargetGap(
          moving.roomId, 'top', moving.isSubSpace,
          other.catalog.roomId, 'bottom', other.isSubSpace,
          options.layoutRules
        );
        const candTop = other.y + other.h + tTop;
        tryY(candTop, Math.abs(rawY - candTop), {
          orientation: 'h',
          coord: other.y + other.h + tTop / 2,
          from: Math.min(rawX, other.x) - 0.3,
          to: Math.max(rawX + moving.w, other.x + other.w) + 0.3,
          kind: 'wall_merge',
          thicknessCm: round2(tTop * 100),
        }, true);

        const tBottom = resolveSharedTargetGap(
          moving.roomId, 'bottom', moving.isSubSpace,
          other.catalog.roomId, 'top', other.isSubSpace,
          options.layoutRules
        );
        const candBottom = other.y - tBottom - moving.h;
        tryY(candBottom, Math.abs(rawY - candBottom), {
          orientation: 'h',
          coord: other.y - tBottom / 2,
          from: Math.min(rawX, other.x) - 0.3,
          to: Math.max(rawX + moving.w, other.x + other.w) + 0.3,
          kind: 'wall_merge',
          thicknessCm: round2(tBottom * 100),
        }, true);
      }

      const alignXCoords = [
        { cand: other.x, line: other.x },
        { cand: other.x + other.w - moving.w, line: other.x + other.w },
        { cand: other.x + other.w, line: other.x + other.w }, // outer corner to inner corner X
        { cand: other.x - moving.w, line: other.x }, // inner corner to outer corner X
        { cand: other.x + (other.w - moving.w) / 2, line: other.x + other.w / 2 },
      ];
      for (const a of alignXCoords) {
        tryX(a.cand, Math.abs(rawX - a.cand), {
          orientation: 'v',
          coord: a.line,
          from: Math.min(rawY, other.y) - 0.45,
          to: Math.max(rawY + moving.h, other.y + other.h) + 0.45,
          kind: 'align',
        }, false);
      }

      const alignYCoords = [
        { cand: other.y, line: other.y },
        { cand: other.y + other.h - moving.h, line: other.y + other.h },
        { cand: other.y + other.h, line: other.y + other.h }, // corner-to-corner Y
        { cand: other.y - moving.h, line: other.y }, // corner-to-corner Y
        { cand: other.y + (other.h - moving.h) / 2, line: other.y + other.h / 2 },
      ];
      for (const a of alignYCoords) {
        tryY(a.cand, Math.abs(rawY - a.cand), {
          orientation: 'h',
          coord: a.line,
          from: Math.min(rawX, other.x) - 0.45,
          to: Math.max(rawX + moving.w, other.x + other.w) + 0.45,
          kind: 'align',
        }, false);
      }
    }
  }

  const guides: SnapGuideLine[] = [];
  if (guideX) {
    guides.push(guideX);
  } else if (options.gridEnabled && options.gridStep > 0) {
    bestX = Math.round(rawX / options.gridStep) * options.gridStep;
  }

  if (guideY) {
    guides.push(guideY);
  } else if (options.gridEnabled && options.gridStep > 0) {
    bestY = Math.round(rawY / options.gridStep) * options.gridStep;
  }

  return { x: round3(bestX), y: round3(bestY), guides };
}

/**
 * Computes snapped room resize dimensions when dragging an edge or corner handle,
 * automatically snapping to neighbor room walls (with exact shared thickness T) or flush alignment.
 */
export function computeRoomResize(
  room: SolvedRoom,
  handle: ResizeHandle,
  worldX: number,
  worldY: number,
  others: SolvedRoom[],
  options: {
    snapEnabled: boolean;
    gridEnabled: boolean;
    gridStep: 0.05 | 0.1;
    layoutRules: Pick<ParametricFloorLayout, 'wallOverrides' | 'roomWallRules' | 'floorWallRule'>;
  }
): {
  x: number;
  y: number;
  w: number;
  h: number;
  surveyLength: number;
  surveyWidth: number;
  guides: SnapGuideLine[];
} {
  const tol = 0.18;
  const moveLeft = handle === 'left' || handle === 'top_left' || handle === 'bottom_left';
  const moveRight = handle === 'right' || handle === 'top_right' || handle === 'bottom_right';
  const moveTop = handle === 'top' || handle === 'top_left' || handle === 'top_right';
  const moveBottom = handle === 'bottom' || handle === 'bottom_left' || handle === 'bottom_right';

  let left = room.x;
  let right = room.x + room.w;
  let top = room.y;
  let bottom = room.y + room.h;
  const guides: SnapGuideLine[] = [];

  const snapEdgeCoord = (
    raw: number,
    edge: WallEdge,
    spanStart: number,
    spanEnd: number
  ): { val: number; guide: SnapGuideLine | null } => {
    let best = raw;
    let bestDist = tol + 1;
    let bestGuide: SnapGuideLine | null = null;
    let bestIsMerge = false;
    const isH = edge === 'top' || edge === 'bottom';

    if (options.snapEnabled) {
      for (const other of others) {
        if (other.catalog.roomId === room.catalog.roomId) continue;
        const oStart = isH ? other.x : other.y;
        const oEnd = isH ? other.x + other.w : other.y + other.h;
        const hasOverlap = Math.min(spanEnd, oEnd) - Math.max(spanStart, oStart) > -0.35;

        const check = (cand: number, lineCoord: number, isMerge: boolean, tCm?: number) => {
          const d = Math.abs(raw - cand);
          if (d > tol) return;
          const score = d + (isMerge ? -0.025 : 0);
          const prev = bestDist + (bestIsMerge ? -0.025 : 0);
          if (score < prev - 1e-6) {
            best = cand;
            bestDist = d;
            bestIsMerge = isMerge;
            bestGuide = {
              orientation: isH ? 'h' : 'v',
              coord: lineCoord,
              from: Math.min(spanStart, oStart) - 0.3,
              to: Math.max(spanEnd, oEnd) + 0.3,
              kind: isMerge ? 'wall_merge' : 'align',
              thicknessCm: tCm,
            };
          }
        };

        if (hasOverlap) {
          if (edge === 'right') {
            const t = resolveSharedTargetGap(room.catalog.roomId, 'right', room.isSubSpace, other.catalog.roomId, 'left', other.isSubSpace, options.layoutRules);
            check(other.x - t, other.x - t / 2, true, round2(t * 100));
          } else if (edge === 'left') {
            const t = resolveSharedTargetGap(room.catalog.roomId, 'left', room.isSubSpace, other.catalog.roomId, 'right', other.isSubSpace, options.layoutRules);
            check(other.x + other.w + t, other.x + other.w + t / 2, true, round2(t * 100));
          } else if (edge === 'bottom') {
            const t = resolveSharedTargetGap(room.catalog.roomId, 'bottom', room.isSubSpace, other.catalog.roomId, 'top', other.isSubSpace, options.layoutRules);
            check(other.y - t, other.y - t / 2, true, round2(t * 100));
          } else {
            const t = resolveSharedTargetGap(room.catalog.roomId, 'top', room.isSubSpace, other.catalog.roomId, 'bottom', other.isSubSpace, options.layoutRules);
            check(other.y + other.h + t, other.y + other.h + t / 2, true, round2(t * 100));
          }
        }

        // Flush alignment with other room edges
        if (isH) {
          check(other.y, other.y, false);
          check(other.y + other.h, other.y + other.h, false);
        } else {
          check(other.x, other.x, false);
          check(other.x + other.w, other.x + other.w, false);
        }
      }
    }

    if (!bestGuide && options.gridStep > 0) {
      best = Math.round(raw / options.gridStep) * options.gridStep;
    }
    return { val: round3(best), guide: bestGuide };
  };

  if (moveRight) {
    const s = snapEdgeCoord(worldX, 'right', top, bottom);
    right = clamp(s.val, left + MIN_ROOM_DIM_M, left + MAX_ROOM_DIM_M);
    if (s.guide) guides.push(s.guide);
  }
  if (moveLeft) {
    const s = snapEdgeCoord(worldX, 'left', top, bottom);
    left = clamp(s.val, right - MAX_ROOM_DIM_M, right - MIN_ROOM_DIM_M);
    if (s.guide) guides.push(s.guide);
  }
  if (moveBottom) {
    const s = snapEdgeCoord(worldY, 'bottom', left, right);
    bottom = clamp(s.val, top + MIN_ROOM_DIM_M, top + MAX_ROOM_DIM_M);
    if (s.guide) guides.push(s.guide);
  }
  if (moveTop) {
    const s = snapEdgeCoord(worldY, 'top', left, right);
    top = clamp(s.val, bottom - MAX_ROOM_DIM_M, bottom - MIN_ROOM_DIM_M);
    if (s.guide) guides.push(s.guide);
  }

  const w = round2(Math.max(MIN_ROOM_DIM_M, right - left));
  const h = round2(Math.max(MIN_ROOM_DIM_M, bottom - top));
  if (moveLeft) left = round3(right - w);
  if (moveTop) top = round3(bottom - h);

  const { length: surveyLength, width: surveyWidth } = mapActiveDimsToSurvey(w, h, room.placement.rotation);
  return { x: round3(left), y: round3(top), w, h, surveyLength, surveyWidth, guides };
}

/**
 * Reverse two-way sync: applies resized active dimensions (w, h) to the Field Survey Space
 * and updates placement coordinates + clamps all openings on affected room instances.
 */
export function applyRoomDimensionsToFloor(
  floor: Floor,
  layout: ParametricFloorLayout,
  roomId: string,
  newW: number,
  newH: number,
  nextX?: number,
  nextY?: number,
  newHeight?: number
): { spaces: Space[]; layout: ParametricFloorLayout; surveyLength: number; surveyWidth: number } {
  const rp = layout.roomPlacements.find((r) => r.roomId === roomId);
  if (!rp) {
    return { spaces: floor.spaces, layout, surveyLength: round2(newW), surveyWidth: round2(newH) };
  }
  const targetSpace = floor.spaces.find((sp) => sp.id === rp.sourceSpaceId);
  if (targetSpace?.measurementMode === 'area_perimeter') {
    return {
      spaces: floor.spaces,
      layout,
      surveyLength: safeNum(targetSpace.length, round2(newW)),
      surveyWidth: safeNum(targetSpace.width, round2(newH)),
    };
  }
  const safeW = clamp(round2(newW), MIN_ROOM_DIM_M, MAX_ROOM_DIM_M);
  const safeH = clamp(round2(newH), MIN_ROOM_DIM_M, MAX_ROOM_DIM_M);
  const safeHeight =
    newHeight !== undefined && Number.isFinite(newHeight)
      ? clamp(round2(newHeight), 0.5, 25)
      : undefined;
  const { length: surveyLength, width: surveyWidth } = mapActiveDimsToSurvey(safeW, safeH, rp.rotation);

  const nextSpaces = floor.spaces.map((sp) => {
    if (sp.id !== rp.sourceSpaceId) return sp;
    const dimChanged =
      Math.abs(safeNum(sp.length, 0) - surveyLength) > 0.005 ||
      Math.abs(safeNum(sp.width, 0) - surveyWidth) > 0.005 ||
      (safeHeight !== undefined && Math.abs(safeNum(sp.height, 0) - safeHeight) > 0.005);
    const snapshot =
      dimChanged && !sp.preEditSnapshot ? buildSpaceDimensionSnapshot(sp, 'survey') : sp.preEditSnapshot;
    return {
      ...sp,
      length: surveyLength,
      width: surveyWidth,
      ...(safeHeight !== undefined ? { height: safeHeight } : {}),
      ...(snapshot ? { preEditSnapshot: snapshot } : {}),
    };
  });

  const nextRooms = layout.roomPlacements.map((r) => {
    if (r.roomId !== roomId) return r;
    let nextSub = r.subSpaceLayout;
    if (nextSub) {
      const spanV = nextSub.direction === 'horizontal' ? safeH : safeW;
      const maxCorridor = Math.max(0.4, spanV - (nextSub.arrangement === 'double_corridor' ? 0.95 : 0.55));
      nextSub = { ...nextSub, corridorWidth: clamp(nextSub.corridorWidth, 0.35, round3(maxCorridor)) };
    }
    return {
      ...r,
      x: nextX !== undefined ? round3(nextX) : r.x,
      y: nextY !== undefined ? round3(nextY) : r.y,
      ...(nextSub ? { subSpaceLayout: nextSub } : {}),
    };
  });

  // Clamp openings on all placed instances of sourceSpaceId
  const nextCatalog = buildFloorSurveyCatalog({ ...floor, spaces: nextSpaces });
  const catById = new Map(nextCatalog.map((c) => [c.roomId, c]));
  const roomRotById = new Map(nextRooms.map((r) => [r.roomId, r.rotation]));

  const nextOpenings = layout.openingPlacements.map((op) => {
    const cat = catById.get(op.roomId);
    if (!cat || cat.sourceSpaceId !== rp.sourceSpaceId) return op;
    const catOp = cat.openings.find((o) => o.openingId === op.openingId);
    if (!catOp) return op;
    const rot = roomRotById.get(op.roomId) ?? 0;
    const { w, h } = getRotatedDims(cat, rot);
    const edgeLen = getEdgeLength(w, h, op.wallEdge);
    return {
      ...op,
      offsetFromStart: clampOpeningOffset(edgeLen, catOp.width, op.offsetFromStart),
    };
  });

  return {
    spaces: nextSpaces,
    layout: {
      ...layout,
      roomPlacements: nextRooms,
      openingPlacements: nextOpenings,
      updatedAt: new Date().toISOString(),
    },
    surveyLength,
    surveyWidth,
  };
}

// =============================================================================
// Interval & Union Deduction Helpers
// =============================================================================

interface Interval {
  start: number;
  end: number;
}

function mergeIntervals(intervals: Interval[]): Interval[] {
  if (intervals.length <= 1) return intervals.map((i) => ({ ...i }));
  const sorted = [...intervals].sort((a, b) => a.start - b.start);
  const out: Interval[] = [{ ...sorted[0] }];
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i];
    const last = out[out.length - 1];
    if (cur.start <= last.end + 1e-4) {
      last.end = Math.max(last.end, cur.end);
    } else {
      out.push({ ...cur });
    }
  }
  return out;
}

function subtractIntervals(start: number, end: number, cutouts: Interval[]): Interval[] {
  if (cutouts.length === 0) return [{ start, end }];
  const merged = mergeIntervals(cutouts);
  const out: Interval[] = [];
  let cursor = start;
  for (const c of merged) {
    const cs = Math.max(start, c.start);
    const ce = Math.min(end, c.end);
    if (cs > cursor + MIN_EXTERIOR_SEGMENT_M) {
      out.push({ start: cursor, end: cs });
    }
    cursor = Math.max(cursor, ce);
  }
  if (end > cursor + MIN_EXTERIOR_SEGMENT_M) {
    out.push({ start: cursor, end });
  }
  return out;
}

function computeUnionOpeningArea(
  spans: Array<{ s: number; e: number; h: number }>,
  segStart: number,
  segEnd: number,
  segHeight: number
): number {
  const clipped = spans
    .map((sp) => ({
      s: Math.max(segStart, sp.s),
      e: Math.min(segEnd, sp.e),
      h: Math.min(segHeight, Math.max(0, sp.h)),
    }))
    .filter((sp) => sp.e - sp.s > 1e-4 && sp.h > 1e-4);

  if (clipped.length === 0) return 0;
  if (clipped.length === 1) return (clipped[0].e - clipped[0].s) * clipped[0].h;

  const coords = new Set<number>();
  for (const sp of clipped) {
    coords.add(sp.s);
    coords.add(sp.e);
  }
  const sorted = Array.from(coords).sort((a, b) => a - b);
  let area = 0;
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    const mid = (a + b) / 2;
    let maxH = 0;
    for (const sp of clipped) {
      if (sp.s <= mid && mid <= sp.e && sp.h > maxH) maxH = sp.h;
    }
    area += (b - a) * maxH;
  }
  return area;
}

// =============================================================================
// Bathroom / Sub-space Internal Partition Solver
// =============================================================================

function solveRoomSubSpaces(
  room: SolvedRoom,
  layout: ParametricFloorLayout
): {
  config: SubSpaceLayoutConfig;
  subRooms: SolvedSubRoom[];
  partitions: MergedWallSegment[];
  corridorRect?: { x: number; y: number; w: number; h: number };
  frontPartitionByRow: Map<0 | 1, MergedWallSegment>;
} {
  const catSubs = room.catalog.subRooms;
  const fallback = getDefaultSubSpaceLayout(room.catalog, room.w, room.h);
  const rawCfg = room.placement.subSpaceLayout;
  const cfg: SubSpaceLayoutConfig = rawCfg
    ? {
        ...fallback,
        ...rawCfg,
        corridorSide: rawCfg.corridorSide ?? 'end',
      }
    : fallback;

  const isHoriz = cfg.direction === 'horizontal';
  const spanU = isHoriz ? room.w : room.h;
  const spanV = isHoriz ? room.h : room.w;
  const originU = isHoriz ? room.x : room.y;
  const originV = isHoriz ? room.y : room.x;
  const roomId = room.catalog.roomId;

  const partThickness = (partId: string) => {
    const key = makePartitionSegmentKey(roomId, partId);
    const res = resolveWallThicknessCm(
      key,
      roomId,
      undefined,
      true,
      round2(DEFAULT_PARTITION_WALL_M * 100),
      layout
    );
    return { key, ...res, t: round3(res.cm / 100) };
  };

  const partHeight = (subs: CatalogSubRoom[]) => {
    if (subs.length === 0) return Math.min(2.0, room.height);
    return round3(Math.max(...subs.map((s) => s.height)));
  };

  const toWorldRect = (u: number, v: number, du: number, dv: number) =>
    isHoriz
      ? { x: round3(originU + u), y: round3(originV + v), w: round3(du), h: round3(dv) }
      : { x: round3(originU + v), y: round3(originV + u), w: round3(dv), h: round3(du) };

  const n = catSubs.length;
  const useDouble = cfg.arrangement === 'double_corridor' && n >= 2;
  const row0Count = useDouble ? Math.ceil(n / 2) : n;
  const row0Subs = catSubs.slice(0, row0Count);
  const row1Subs = useDouble ? catSubs.slice(row0Count) : [];

  const partitions: MergedWallSegment[] = [];
  const frontPartitionByRow = new Map<0 | 1, MergedWallSegment>();
  let corridorRect: { x: number; y: number; w: number; h: number } | undefined;

  const makePartSeg = (
    partId: string,
    uStart: number,
    vStart: number,
    uLen: number,
    vLen: number,
    isAlongU: boolean,
    height: number,
    meta: {
      kind: 'divider' | 'corridor_front';
      rowIndex: 0 | 1;
      dividerIndex?: number;
      edgeA: WallEdge;
    }
  ): MergedWallSegment => {
    const info = partThickness(partId);
    const partOv = layout.wallOverrides[info.key];
    const isDeleted = partOv?.deleted === true;
    const isAutoNewMasonry = Boolean(room.catalog.hasNewMasonry);
    const isNewConstruction =
      typeof partOv?.isNewConstruction === 'boolean' ? partOv.isNewConstruction : isAutoNewMasonry;
    const wallColor = partOv?.color;
    const wr = toWorldRect(uStart, vStart, uLen, vLen);
    const orientation: 'h' | 'v' = isAlongU ? (isHoriz ? 'h' : 'v') : isHoriz ? 'v' : 'h';
    const start = orientation === 'h' ? wr.x : wr.y;
    const length = orientation === 'h' ? wr.w : wr.h;
    const grossArea = isDeleted ? 0 : length * height;
    return {
      id: info.key,
      segmentKey: info.key,
      orientation,
      start: round3(start),
      end: round3(start + length),
      length: round3(length),
      thickness: info.t,
      thicknessCm: info.cm,
      defaultThicknessCm: round2(DEFAULT_PARTITION_WALL_M * 100),
      thicknessSource: info.source,
      height,
      isShared: false,
      isExterior: false,
      isPartition: true,
      isInternalPartition: true,
      partitionKind: meta.kind,
      partitionRowIndex: meta.rowIndex,
      partitionDividerIndex: meta.dividerIndex,
      isDraggablePartition: !room.locked && !isDeleted,
      isManualOverride: info.isManualOverride,
      ...(isDeleted ? { isDeleted: true } : {}),
      ...(wallColor ? { color: wallColor } : {}),
      ...(isNewConstruction ? { isNewConstruction: true } : {}),
      ...(isAutoNewMasonry ? { isAutoNewMasonry: true } : {}),
      roomAId: roomId,
      edgeA: meta.edgeA,
      rx: wr.x,
      ry: wr.y,
      rw: wr.w,
      rh: wr.h,
      grossArea: round3(grossArea),
      openingDeductionArea: 0,
      netArea: round3(grossArea),
      hostedOpeningIds: [],
    };
  };

  interface RowBand {
    rowIndex: 0 | 1;
    subs: CatalogSubRoom[];
    vStart: number;
    vDepth: number;
    frontEdge: WallEdge;
    savedRatios?: number[];
  }
  const bands: RowBand[] = [];
  let effectiveCorridorW = cfg.corridorWidth;

  if (cfg.arrangement === 'single_full') {
    const frontEdge: WallEdge = isHoriz
      ? cfg.corridorSide === 'start'
        ? 'top'
        : 'bottom'
      : cfg.corridorSide === 'start'
        ? 'left'
        : 'right';
    bands.push({
      rowIndex: 0,
      subs: row0Subs,
      vStart: 0,
      vDepth: spanV,
      frontEdge,
      savedRatios: cfg.dividerPositions,
    });
  } else if (cfg.arrangement === 'single_corridor' || !useDouble) {
    const fInfo = partThickness('front_0');
    const maxCorr = Math.max(0.35, spanV - fInfo.t - 0.35);
    effectiveCorridorW = clamp(round3(cfg.corridorWidth), 0.35, maxCorr);
    const stallDepth = Math.max(0.25, spanV - effectiveCorridorW - fInfo.t);
    const h0 = partHeight(row0Subs);

    if (cfg.corridorSide === 'start') {
      const corr = toWorldRect(0, 0, spanU, effectiveCorridorW);
      corridorRect = corr;
      const frontEdge: WallEdge = isHoriz ? 'top' : 'left';
      const frontSeg = makePartSeg('front_0', 0, effectiveCorridorW, spanU, fInfo.t, true, h0, {
        kind: 'corridor_front',
        rowIndex: 0,
        edgeA: frontEdge,
      });
      partitions.push(frontSeg);
      frontPartitionByRow.set(0, frontSeg);
      bands.push({
        rowIndex: 0,
        subs: row0Subs,
        vStart: effectiveCorridorW + fInfo.t,
        vDepth: stallDepth,
        frontEdge,
        savedRatios: cfg.dividerPositions,
      });
    } else {
      const frontEdge: WallEdge = isHoriz ? 'bottom' : 'right';
      const frontSeg = makePartSeg('front_0', 0, stallDepth, spanU, fInfo.t, true, h0, {
        kind: 'corridor_front',
        rowIndex: 0,
        edgeA: frontEdge,
      });
      partitions.push(frontSeg);
      frontPartitionByRow.set(0, frontSeg);
      corridorRect = toWorldRect(0, stallDepth + fInfo.t, spanU, effectiveCorridorW);
      bands.push({
        rowIndex: 0,
        subs: row0Subs,
        vStart: 0,
        vDepth: stallDepth,
        frontEdge,
        savedRatios: cfg.dividerPositions,
      });
    }
  } else {
    // double_corridor
    const f0 = partThickness('front_0');
    const f1 = partThickness('front_1');
    const maxCorr = Math.max(0.35, spanV - f0.t - f1.t - 0.7);
    effectiveCorridorW = clamp(round3(cfg.corridorWidth), 0.35, maxCorr);
    const availDepth = Math.max(0.5, spanV - effectiveCorridorW - f0.t - f1.t);
    const depth0 = availDepth / 2;
    const depth1 = availDepth - depth0;

    const fe0: WallEdge = isHoriz ? 'bottom' : 'right';
    const fe1: WallEdge = isHoriz ? 'top' : 'left';

    const seg0 = makePartSeg('front_0', 0, depth0, spanU, f0.t, true, partHeight(row0Subs), {
      kind: 'corridor_front',
      rowIndex: 0,
      edgeA: fe0,
    });
    const seg1 = makePartSeg(
      'front_1',
      0,
      depth0 + f0.t + effectiveCorridorW,
      spanU,
      f1.t,
      true,
      partHeight(row1Subs),
      {
        kind: 'corridor_front',
        rowIndex: 1,
        edgeA: fe1,
      }
    );
    partitions.push(seg0, seg1);
    frontPartitionByRow.set(0, seg0);
    frontPartitionByRow.set(1, seg1);
    corridorRect = toWorldRect(0, depth0 + f0.t, spanU, effectiveCorridorW);

    bands.push({
      rowIndex: 0,
      subs: row0Subs,
      vStart: 0,
      vDepth: depth0,
      frontEdge: fe0,
      savedRatios: cfg.dividerPositions,
    });
    bands.push({
      rowIndex: 1,
      subs: row1Subs,
      vStart: depth0 + f0.t + effectiveCorridorW + f1.t,
      vDepth: depth1,
      frontEdge: fe1,
      savedRatios: cfg.dividerPositionsRow2,
    });
  }

  const solvedSubs: SolvedSubRoom[] = [];
  const { stallDoorBySubIndex } = partitionBathroomOpenings(room.catalog);
  const resolvedRatiosByRow: Record<0 | 1, number[] | undefined> = { 0: undefined, 1: undefined };

  for (const band of bands) {
    const m = band.subs.length;
    if (m === 0) continue;

    if (m === 1) {
      const sub = band.subs[0];
      const wr = toWorldRect(0, band.vStart, spanU, band.vDepth);
      const door = stallDoorBySubIndex.get(sub.index);
      const stallW = spanU;
      const stallD = band.vDepth;
      let hasWarning = false;
      let warningReason: string | undefined;
      if (door && stallW < door.width + 0.04) {
        hasWarning = true;
        warningReason = `عرض ${sub.label} (${round2(stallW)} م) أقل من عرض الباب (${round2(door.width)} م)`;
      } else if (stallW < MIN_STALL_PRACTICAL_WIDTH_M || stallD < MIN_STALL_PRACTICAL_WIDTH_M) {
        hasWarning = true;
        warningReason = `أبعاد ${sub.label} أقل من الحد العملي (0.75 م)`;
      }
      solvedSubs.push({
        id: sub.id,
        roomId,
        index: sub.index,
        rowIndex: band.rowIndex,
        label: sub.label,
        x: wr.x,
        y: wr.y,
        w: wr.w,
        h: wr.h,
        height: sub.height,
        netArea: round2(wr.w * wr.h),
        frontEdge: band.frontEdge,
        hasWarning,
        warningReason,
      });
      continue;
    }

    const divInfos = Array.from({ length: m - 1 }, (_, k) =>
      partThickness(`div_${band.rowIndex}_${k}`)
    );
    const totalDivT = divInfos.reduce((a, d) => a + d.t, 0);

    // Compute divider centerlines along U
    let centers: number[];
    const minStallU = Math.min(0.3, Math.max(0.15, (spanU - totalDivT) / (m * 2)));
    if (band.savedRatios && band.savedRatios.length === m - 1) {
      centers = band.savedRatios.map((r) => r * spanU);
      // Enforce monotonic non-overlapping spacing
      for (let k = 0; k < centers.length; k++) {
        const leftLimit =
          k === 0
            ? minStallU + divInfos[k].t / 2
            : centers[k - 1] + divInfos[k - 1].t / 2 + minStallU + divInfos[k].t / 2;
        centers[k] = Math.max(centers[k], leftLimit);
      }
      for (let k = centers.length - 1; k >= 0; k--) {
        const rightLimit =
          k === centers.length - 1
            ? spanU - minStallU - divInfos[k].t / 2
            : centers[k + 1] - divInfos[k + 1].t / 2 - minStallU - divInfos[k].t / 2;
        centers[k] = Math.min(centers[k], rightLimit);
      }
    } else {
      const weights = band.subs.map((s) => (s.width > 0 ? s.width : 1));
      const sumW = weights.reduce((a, b) => a + b, 0);
      const availU = Math.max(0.1 * m, spanU - totalDivT);
      centers = [];
      let cursor = 0;
      for (let k = 0; k < m - 1; k++) {
        cursor += availU * (weights[k] / sumW);
        centers.push(cursor + divInfos[k].t / 2);
        cursor += divInfos[k].t;
      }
    }

    resolvedRatiosByRow[band.rowIndex] = centers.map((c) => round3(c / Math.max(0.01, spanU)));

    // Emit divider partitions & sub-room rects
    for (let k = 0; k < m - 1; k++) {
      const dInfo = divInfos[k];
      const uStart = centers[k] - dInfo.t / 2;
      const dh = Math.max(band.subs[k].height, band.subs[k + 1].height);
      const divSeg = makePartSeg(
        `div_${band.rowIndex}_${k}`,
        uStart,
        band.vStart,
        dInfo.t,
        band.vDepth,
        false,
        dh,
        {
          kind: 'divider',
          rowIndex: band.rowIndex,
          dividerIndex: k,
          edgeA: band.frontEdge,
        }
      );
      partitions.push(divSeg);
    }

    for (let i = 0; i < m; i++) {
      const u0 = i === 0 ? 0 : centers[i - 1] + divInfos[i - 1].t / 2;
      const u1 = i === m - 1 ? spanU : centers[i] - divInfos[i].t / 2;
      const stallW = Math.max(0.05, u1 - u0);
      const stallD = band.vDepth;
      const sub = band.subs[i];
      const wr = toWorldRect(u0, band.vStart, stallW, stallD);
      const door = stallDoorBySubIndex.get(sub.index);
      let hasWarning = false;
      let warningReason: string | undefined;
      if (door && stallW < door.width + 0.04) {
        hasWarning = true;
        warningReason = `عرض ${sub.label} (${round2(stallW)} م) أقل من عرض الباب (${round2(door.width)} م)`;
      } else if (stallW < MIN_STALL_PRACTICAL_WIDTH_M || stallD < MIN_STALL_PRACTICAL_WIDTH_M) {
        hasWarning = true;
        warningReason = `أبعاد ${sub.label} أقل من الحد العملي (0.75 م)`;
      }
      solvedSubs.push({
        id: sub.id,
        roomId,
        index: sub.index,
        rowIndex: band.rowIndex,
        label: sub.label,
        x: wr.x,
        y: wr.y,
        w: wr.w,
        h: wr.h,
        height: sub.height,
        netArea: round2(wr.w * wr.h),
        frontEdge: band.frontEdge,
        hasWarning,
        warningReason,
      });
    }
  }

  return {
    config: {
      ...cfg,
      corridorWidth: round2(effectiveCorridorW),
      ...(resolvedRatiosByRow[0] ? { dividerPositions: resolvedRatiosByRow[0] } : {}),
      ...(resolvedRatiosByRow[1] ? { dividerPositionsRow2: resolvedRatiosByRow[1] } : {}),
    },
    subRooms: solvedSubs,
    partitions,
    corridorRect,
    frontPartitionByRow,
  };
}

/**
 * Updates a bathroom's `subSpaceLayout` when dragging a divider or corridor-front partition wall.
 */
export function dragBathroomPartition(
  layout: ParametricFloorLayout,
  room: SolvedRoom,
  segment: MergedWallSegment,
  worldX: number,
  worldY: number,
  gridStep: 0.05 | 0.1,
  snapEnabled: boolean
): ParametricFloorLayout {
  if (room.locked || !segment.isInternalPartition || !room.resolvedSubSpaceLayout) return layout;
  const cfg = room.resolvedSubSpaceLayout;
  const isHoriz = cfg.direction === 'horizontal';
  const spanU = isHoriz ? room.w : room.h;
  const spanV = isHoriz ? room.h : room.w;
  const originU = isHoriz ? room.x : room.y;
  const originV = isHoriz ? room.y : room.x;

  let nextCfg: SubSpaceLayoutConfig = { ...cfg };

  if (segment.partitionKind === 'divider' && segment.partitionDividerIndex !== undefined) {
    const rowIdx = segment.partitionRowIndex ?? 0;
    const rawU = (isHoriz ? worldX : worldY) - originU;
    const snappedU = snapEnabled ? Math.round(rawU / gridStep) * gridStep : rawU;
    const existing = [
      ...(rowIdx === 0 ? cfg.dividerPositions ?? [] : cfg.dividerPositionsRow2 ?? []),
    ];
    const k = segment.partitionDividerIndex;
    if (k < 0 || k >= existing.length) return layout;

    const minClear = 0.35;
    const loU = k === 0 ? minClear + segment.thickness / 2 : existing[k - 1] * spanU + minClear + segment.thickness;
    const hiU =
      k === existing.length - 1
        ? spanU - minClear - segment.thickness / 2
        : existing[k + 1] * spanU - minClear - segment.thickness;
    const clampedU = clamp(snappedU, Math.min(loU, hiU), Math.max(loU, hiU));
    existing[k] = round3(clampedU / Math.max(0.01, spanU));

    if (rowIdx === 0) nextCfg.dividerPositions = existing;
    else nextCfg.dividerPositionsRow2 = existing;
  } else if (segment.partitionKind === 'corridor_front') {
    const rawV = (isHoriz ? worldY : worldX) - originV;
    const snappedV = snapEnabled ? Math.round(rawV / gridStep) * gridStep : rawV;
    let nextCorr: number;
    if (cfg.arrangement === 'double_corridor') {
      const distFromMid = Math.abs(snappedV - spanV / 2);
      nextCorr = clamp(round2(distFromMid * 2 - segment.thickness), 0.4, Math.max(0.4, spanV - 0.95));
    } else if (cfg.corridorSide === 'start') {
      nextCorr = clamp(round2(snappedV - segment.thickness / 2), 0.4, Math.max(0.4, spanV - segment.thickness - 0.4));
    } else {
      nextCorr = clamp(
        round2(spanV - snappedV - segment.thickness / 2),
        0.4,
        Math.max(0.4, spanV - segment.thickness - 0.4)
      );
    }
    nextCfg.corridorWidth = nextCorr;
  }

  return {
    ...layout,
    roomPlacements: layout.roomPlacements.map((rp) =>
      rp.roomId === room.catalog.roomId ? { ...rp, subSpaceLayout: nextCfg } : rp
    ),
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Updates a bathroom room's sub-space configuration (arrangement, direction, corridorWidth, corridorSide).
 */
export function updateRoomSubSpaceLayout(
  layout: ParametricFloorLayout,
  room: SolvedRoom,
  patch: Partial<Pick<SubSpaceLayoutConfig, 'arrangement' | 'direction' | 'corridorWidth' | 'corridorSide'>>,
  resetDividers = false
): ParametricFloorLayout {
  if (room.catalog.subRooms.length === 0) return layout;
  const base = room.resolvedSubSpaceLayout ?? getDefaultSubSpaceLayout(room.catalog, room.w, room.h);
  const next: SubSpaceLayoutConfig = {
    ...base,
    ...patch,
  };
  if (resetDividers || patch.arrangement !== undefined || patch.direction !== undefined) {
    delete next.dividerPositions;
    delete next.dividerPositionsRow2;
    delete next.stallDoorOffsets;
  }
  return {
    ...layout,
    roomPlacements: layout.roomPlacements.map((rp) =>
      rp.roomId === room.catalog.roomId ? { ...rp, subSpaceLayout: next } : rp
    ),
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Mirrors bathroom aluminum-door count syncing from calculations.ts without
 * introducing a circular import between calculations.ts and wallMergeEngine.ts.
 */
function syncStallAluminumDoorsLocal(
  doors: Space['doors'],
  oldSubCount: number,
  newSubCount: number
): Space['doors'] {
  const safeNewCount = Math.max(0, Math.floor(newSubCount));
  const list = Array.isArray(doors) ? doors : [];

  const isDefaultWood =
    list.length === 1 &&
    list[0].type === 'wood' &&
    safeNum(list[0].width) === 1 &&
    safeNum(list[0].height) === 2 &&
    safeNum(list[0].count) === 1 &&
    !list[0].hasIronGrille;

  if (isDefaultWood) {
    return safeNewCount > 0
      ? [{ ...list[0], type: 'aluminum', width: 0.8, height: 2, count: safeNewCount }]
      : list;
  }

  const alumDoors = list.filter((d) => isAluminumDoorType(d.type));
  if (alumDoors.length === 0) {
    if (safeNewCount <= 0) return list;
    return [
      {
        id: makeLocalId('dr'),
        type: 'aluminum',
        width: 0.8,
        height: 2,
        count: safeNewCount,
        hasIronGrille: false,
      },
      ...list,
    ];
  }

  return list.map((d) => {
    if (!isAluminumDoorType(d.type)) return d;
    const curCnt = safeNum(d.count, 0);
    const matchesOld = curCnt === oldSubCount || (oldSubCount === 0 && curCnt === 0);
    return matchesOld ? { ...d, count: safeNewCount } : d;
  });
}

/**
 * Sets the number of recorded sub-rooms (stalls) on a room directly from the canvas,
 * syncing `space.subRooms` and aluminum stall doors in the Field Survey and refreshing
 * the room's internal partitioning layout cleanly.
 */
export function setRoomSubRoomsCountInFloor(
  floor: Floor,
  layout: ParametricFloorLayout,
  roomId: string,
  count: number,
  syncDoors = true
): { spaces: Space[]; layout: ParametricFloorLayout } {
  const rp = layout.roomPlacements.find((r) => r.roomId === roomId);
  const sourceSpaceId = rp?.sourceSpaceId ?? roomId.split('__')[0];
  const safeCount = clamp(Math.floor(safeNum(count, 0)), 0, 12);

  let changed = false;
  const nextSpaces = floor.spaces.map((sp) => {
    if (sp.id !== sourceSpaceId) return sp;
    const existing = Array.isArray(sp.subRooms) ? sp.subRooms : [];
    const oldCount = existing.length;
    if (oldCount === safeCount) return sp;
    changed = true;

    let nextSubRooms: SubRoom[];
    if (safeCount < oldCount) {
      nextSubRooms = existing.slice(0, safeCount);
    } else {
      nextSubRooms = [...existing];
      const defaultH = Math.min(2.0, safeNum(sp.height, 0) > 0 ? safeNum(sp.height, 2.0) : 2.0);
      for (let i = oldCount + 1; i <= safeCount; i++) {
        nextSubRooms.push({
          id: makeLocalId('sub'),
          label: `فراغ فرعي ${i}`,
          length: 0,
          width: 0,
          height: round2(defaultH),
        });
      }
    }

    const shouldSyncDoors =
      syncDoors &&
      (sp.spaceType === 'bathrooms' || sp.spaceType === 'prefab_bathrooms' || isSubSpaceRoom(sp));

    const snapshot = !sp.preEditSnapshot ? buildSpaceDimensionSnapshot(sp, 'survey') : sp.preEditSnapshot;
    return {
      ...sp,
      subRooms: nextSubRooms,
      ...(shouldSyncDoors
        ? { doors: syncStallAluminumDoorsLocal(sp.doors, oldCount, safeCount) }
        : {}),
      ...(snapshot ? { preEditSnapshot: snapshot } : {}),
    };
  });

  if (!changed) return { spaces: floor.spaces, layout };

  const nextFloor: Floor = { ...floor, spaces: nextSpaces };
  const nextCatalog = buildFloorSurveyCatalog(nextFloor);
  const catById = new Map(nextCatalog.map((c) => [c.roomId, c]));

  const nextRooms = layout.roomPlacements.map((r) => {
    if (r.sourceSpaceId !== sourceSpaceId) return r;
    const cat = catById.get(r.roomId);
    if (!cat || cat.subRooms.length === 0) {
      const copy = { ...r };
      delete copy.subSpaceLayout;
      return copy;
    }
    const { w, h } = getRotatedDims(cat, r.rotation);
    const fresh = getDefaultSubSpaceLayout(cat, w, h);
    const prev = r.subSpaceLayout;
    // Preserve corridor side and user direction when updating count, refresh arrangement & dividers
    return {
      ...r,
      subSpaceLayout: {
        ...fresh,
        ...(prev?.corridorSide ? { corridorSide: prev.corridorSide } : {}),
        ...(prev?.stallDoorSwings ? { stallDoorSwings: prev.stallDoorSwings } : {}),
      },
    };
  });

  // Remove any stall doors that used to live in perimeter openingPlacements and add any freed perimeter ones
  const nextOpenings: OpeningPlacement[] = [];
  for (const r of nextRooms) {
    const cat = catById.get(r.roomId);
    const existingForRoom = layout.openingPlacements.filter((op) => op.roomId === r.roomId);
    if (!cat || r.sourceSpaceId !== sourceSpaceId) {
      nextOpenings.push(...existingForRoom);
      continue;
    }
    const { w, h } = getRotatedDims(cat, r.rotation);
    const { perimeterOpenings } = partitionBathroomOpenings(cat);
    const validPerim = new Map(perimeterOpenings.map((o) => [o.openingId, o]));
    const kept = existingForRoom
      .filter((op) => validPerim.has(op.openingId))
      .map((op) => ({
        ...op,
        offsetFromStart: clampOpeningOffset(
          getEdgeLength(w, h, op.wallEdge),
          validPerim.get(op.openingId)!.width,
          op.offsetFromStart
        ),
      }));
    const added = distributeOpeningsForRoom(cat, w, h, kept, r.subSpaceLayout);
    nextOpenings.push(...kept, ...added);
  }

  const pruned = pruneOrphanLayoutRefs(nextFloor, {
    ...layout,
    roomPlacements: nextRooms,
    openingPlacements: nextOpenings,
    updatedAt: new Date().toISOString(),
  });
  return { spaces: nextSpaces, layout: pruned };
}

/**
 * Updates an individual bathroom sub-room's dimensions (length, width, height) in the
 * Field Survey and clears stale manual divider ratios so partition walls recalculate cleanly.
 */
export function updateSubRoomDimensionsInFloor(
  floor: Floor,
  layout: ParametricFloorLayout,
  roomId: string,
  subRoomId: string,
  patch: { length?: number; width?: number; height?: number }
): { spaces: Space[]; layout: ParametricFloorLayout } {
  const rp = layout.roomPlacements.find((r) => r.roomId === roomId);
  const sourceSpaceId = rp?.sourceSpaceId ?? roomId.split('__')[0];

  let changed = false;
  let widthChanged = false;
  let updatedCorridorDepth: number | undefined;
  const nextSpaces = floor.spaces.map((sp) => {
    if (sp.id !== sourceSpaceId) return sp;
    const existing = Array.isArray(sp.subRooms) ? sp.subRooms : [];
    const maxH = safeNum(sp.height, 0) > 0 ? safeNum(sp.height, 3) : 10;
    const nextSubs = existing.map((sr, idx) => {
      const matchId = sr.id || `sub_${idx + 1}`;
      if (matchId !== subRoomId) return sr;
      const prevL = safeNum(sr.length, 0);
      const prevW = safeNum(sr.width, 0);
      const prevH = safeNum(sr.height, 0);
      const nextL =
        patch.length !== undefined && Number.isFinite(patch.length)
          ? clamp(round2(patch.length), 0, 20)
          : sr.length;
      const nextW =
        patch.width !== undefined && Number.isFinite(patch.width)
          ? clamp(round2(patch.width), 0, 20)
          : sr.width;
      const nextH =
        patch.height !== undefined && Number.isFinite(patch.height)
          ? clamp(round2(patch.height), 0.5, maxH)
          : sr.height;
      const lDiff = Math.abs(safeNum(nextL, 0) - prevL) > 1e-4;
      const wDiff = Math.abs(safeNum(nextW, 0) - prevW) > 1e-4;
      const hDiff = Math.abs(safeNum(nextH, 0) - prevH) > 1e-4;
      if (!lDiff && !wDiff && !hDiff) return sr;
      changed = true;
      if (wDiff) widthChanged = true;
      if (idx === 0 && lDiff && safeNum(nextL, 0) > 0) {
        updatedCorridorDepth = safeNum(nextL, 0);
      }
      return { ...sr, length: nextL, width: nextW, height: nextH };
    });
    const snapshot =
      changed && !sp.preEditSnapshot ? buildSpaceDimensionSnapshot(sp, 'survey') : sp.preEditSnapshot;
    return {
      ...sp,
      subRooms: nextSubs,
      ...(snapshot ? { preEditSnapshot: snapshot } : {}),
    };
  });

  if (!changed) return { spaces: floor.spaces, layout };

  const nextCatalog = buildFloorSurveyCatalog({ ...floor, spaces: nextSpaces });
  const catById = new Map(nextCatalog.map((c) => [c.roomId, c]));

  const nextRooms = layout.roomPlacements.map((r) => {
    if (r.sourceSpaceId !== sourceSpaceId || !r.subSpaceLayout) return r;
    const nextSub: SubSpaceLayoutConfig = { ...r.subSpaceLayout };
    if (widthChanged) {
      delete nextSub.dividerPositions;
      delete nextSub.dividerPositionsRow2;
      delete nextSub.stallDoorOffsets;
    }
    if (updatedCorridorDepth !== undefined && nextSub.arrangement !== 'single_full') {
      const cat = catById.get(r.roomId);
      if (cat) {
        const { w, h } = getRotatedDims(cat, r.rotation);
        const spanV = nextSub.direction === 'horizontal' ? h : w;
        if (nextSub.arrangement === 'single_corridor') {
          const rem = spanV - updatedCorridorDepth - DEFAULT_PARTITION_WALL_M;
          if (rem >= 0.4) nextSub.corridorWidth = round2(rem);
        } else if (nextSub.arrangement === 'double_corridor') {
          const rem = spanV - 2 * updatedCorridorDepth - 2 * DEFAULT_PARTITION_WALL_M;
          if (rem >= 0.4) nextSub.corridorWidth = round2(rem);
        }
      }
    }
    return { ...r, subSpaceLayout: nextSub };
  });

  return {
    spaces: nextSpaces,
    layout: {
      ...layout,
      roomPlacements: nextRooms,
      updatedAt: new Date().toISOString(),
    },
  };
}

/**
 * Updates a door or window's width and height directly in the Field Survey Space
 * and clamps all affected opening offsets on the canvas.
 */
export function updateOpeningDimensionsInFloor(
  floor: Floor,
  layout: ParametricFloorLayout,
  opening: Pick<CatalogOpening, 'openingId' | 'sourceEntryId' | 'roomId' | 'kind'>,
  newWidth: number,
  newHeight: number
): { spaces: Space[]; layout: ParametricFloorLayout } {
  const rp = layout.roomPlacements.find((r) => r.roomId === opening.roomId);
  const sourceSpaceId = rp?.sourceSpaceId ?? opening.roomId.split('__')[0];
  const safeW = clamp(round2(newWidth), 0.25, 12);
  const safeH = clamp(round2(newHeight), 0.25, 8);

  const nextSpaces = floor.spaces.map((sp) => {
    if (sp.id !== sourceSpaceId) return sp;
    if (opening.kind === 'door') {
      return {
        ...sp,
        doors: sp.doors.map((d) =>
          d.id === opening.sourceEntryId ? { ...d, width: safeW, height: safeH } : d
        ),
      };
    }
    return {
      ...sp,
      windows: sp.windows.map((w) =>
        w.id === opening.sourceEntryId ? { ...w, width: safeW, height: safeH } : w
      ),
    };
  });

  const nextCatalog = buildFloorSurveyCatalog({ ...floor, spaces: nextSpaces });
  const catById = new Map(nextCatalog.map((c) => [c.roomId, c]));
  const roomRotById = new Map(layout.roomPlacements.map((r) => [r.roomId, r.rotation]));

  const nextOpenings = layout.openingPlacements.map((op) => {
    if (op.sourceEntryId !== opening.sourceEntryId || op.kind !== opening.kind) return op;
    const cat = catById.get(op.roomId);
    if (!cat) return op;
    const rot = roomRotById.get(op.roomId) ?? 0;
    const { w, h } = getRotatedDims(cat, rot);
    const edgeLen = getEdgeLength(w, h, op.wallEdge);
    return {
      ...op,
      offsetFromStart: clampOpeningOffset(edgeLen, safeW, op.offsetFromStart),
    };
  });

  return {
    spaces: nextSpaces,
    layout: {
      ...layout,
      openingPlacements: nextOpenings,
      updatedAt: new Date().toISOString(),
    },
  };
}

// =============================================================================
// Core Parametric Solver
// =============================================================================

export function solveAutoLayout(
  floor: Floor,
  rawLayout?: ParametricFloorLayout | null
): SolvedAutoLayout {
  const layout = sanitizeParametricFloorLayout(rawLayout ?? floor.autoLayout);
  const catalog = buildFloorSurveyCatalog(floor);
  const catalogById = new Map<string, CatalogRoom>();
  for (const c of catalog) catalogById.set(c.roomId, c);

  const rooms: SolvedRoom[] = [];
  const roomsById = new Map<string, SolvedRoom>();
  const placedRoomIds = new Set<string>();

  for (const rp of layout.roomPlacements) {
    const cat = catalogById.get(rp.roomId);
    if (!cat || !cat.hasValidDims) continue;
    const { w, h } = getRotatedDims(cat, rp.rotation);
    const solved: SolvedRoom = {
      catalog: cat,
      placement: rp,
      x: rp.x,
      y: rp.y,
      w,
      h,
      height: cat.height,
      netArea: cat.isAreaPerimeter ? cat.netArea : round2(w * h),
      isSubSpace: cat.isSubSpace,
      isBathroom: cat.isBathroom,
      locked: Boolean(rp.locked),
      subRooms: [],
    };
    rooms.push(solved);
    roomsById.set(cat.roomId, solved);
    placedRoomIds.add(cat.roomId);
  }

  const sharedIntervalsByEdge = new Map<string, Interval[]>();
  const edgeKey = (roomId: string, edge: WallEdge) => `${roomId}::${edge}`;
  const pushSharedInterval = (roomId: string, edge: WallEdge, start: number, end: number) => {
    const k = edgeKey(roomId, edge);
    const list = sharedIntervalsByEdge.get(k);
    if (list) list.push({ start, end });
    else sharedIntervalsByEdge.set(k, [{ start, end }]);
  };

  const walls: MergedWallSegment[] = [];
  const overrides = layout.wallOverrides;

  // 1. Detect shared parallel opposing perimeter edges
  for (let i = 0; i < rooms.length; i++) {
    const a = rooms[i];
    for (let j = i + 1; j < rooms.length; j++) {
      const b = rooms[j];

      const checkPair = (
        room1: SolvedRoom,
        e1: WallEdge,
        face1: number,
        room2: SolvedRoom,
        e2: WallEdge,
        face2: number,
        orientation: 'h' | 'v',
        span1Start: number,
        span1End: number,
        span2Start: number,
        span2End: number
      ) => {
        const gap = face2 - face1;
        if (gap < -0.02) return;
        const ovStart = Math.max(span1Start, span2Start);
        const ovEnd = Math.min(span1End, span2End);
        const ovLen = ovEnd - ovStart;
        if (ovLen <= MIN_SHARED_OVERLAP_M) return;

        const isPartition = room1.isSubSpace || room2.isSubSpace;
        const defaultT = sharedWallThicknessM(room1.isSubSpace, room2.isSubSpace);
        const defaultThicknessCm = round2(defaultT * 100);
        const segKey = makeSharedSegmentKey(room1.catalog.roomId, e1, room2.catalog.roomId, e2);
        const resolvedT = resolveWallThicknessCm(
          segKey,
          room1.catalog.roomId,
          room2.catalog.roomId,
          isPartition,
          defaultThicknessCm,
          layout
        );
        const thickness = round3(resolvedT.cm / 100);
        const maxGap = Math.max(MAX_MERGE_GAP_BASE_M, thickness + 0.06, defaultT + 0.06);
        if (gap > maxGap) return;

        const ov = overrides[segKey];
        const isExterior = ov && typeof ov.isExterior === 'boolean' ? ov.isExterior : false;
        const isDeleted = ov?.deleted === true;
        const mid = (face1 + face2) / 2;
        const renderT = Math.max(thickness, Math.max(0.02, gap));
        const height = Math.max(room1.height, room2.height);

        pushSharedInterval(room1.catalog.roomId, e1, ovStart, ovEnd);
        pushSharedInterval(room2.catalog.roomId, e2, ovStart, ovEnd);

        const rx = orientation === 'h' ? ovStart : mid - renderT / 2;
        const ry = orientation === 'h' ? mid - renderT / 2 : ovStart;
        const rw = orientation === 'h' ? ovLen : renderT;
        const rh = orientation === 'h' ? renderT : ovLen;
        const grossArea = isDeleted ? 0 : ovLen * height;

        const isAutoNewMasonry = Boolean(room1.catalog.hasNewMasonry || room2.catalog.hasNewMasonry);
        const isNewConstruction =
          typeof ov?.isNewConstruction === 'boolean' ? ov.isNewConstruction : isAutoNewMasonry;
        const wallColor = ov?.color;

        walls.push({
          id: segKey,
          segmentKey: segKey,
          orientation,
          start: round3(ovStart),
          end: round3(ovEnd),
          length: round3(ovLen),
          thickness,
          thicknessCm: resolvedT.cm,
          defaultThicknessCm,
          thicknessSource: resolvedT.source,
          height,
          isShared: true,
          isExterior,
          isPartition,
          isManualOverride: resolvedT.isManualOverride,
          ...(isDeleted ? { isDeleted: true } : {}),
          ...(wallColor ? { color: wallColor } : {}),
          ...(isNewConstruction ? { isNewConstruction: true } : {}),
          ...(isAutoNewMasonry ? { isAutoNewMasonry: true } : {}),
          roomAId: room1.catalog.roomId,
          edgeA: e1,
          roomBId: room2.catalog.roomId,
          edgeB: e2,
          rx: round3(rx),
          ry: round3(ry),
          rw: round3(rw),
          rh: round3(rh),
          grossArea: round3(grossArea),
          openingDeductionArea: 0,
          netArea: round3(grossArea),
          hostedOpeningIds: [],
        });
      };

      checkPair(a, 'right', a.x + a.w, b, 'left', b.x, 'v', a.y, a.y + a.h, b.y, b.y + b.h);
      checkPair(b, 'right', b.x + b.w, a, 'left', a.x, 'v', b.y, b.y + b.h, a.y, a.y + a.h);
      checkPair(a, 'bottom', a.y + a.h, b, 'top', b.y, 'h', a.x, a.x + a.w, b.x, b.x + b.w);
      checkPair(b, 'bottom', b.y + b.h, a, 'top', a.y, 'h', b.x, b.x + b.w, a.x, a.x + a.w);
    }
  }

  // 2. Subtract shared intervals from each room's 4 edges to emit exterior segments
  const roomEdgeSegments = new Map<string, MergedWallSegment[]>();
  const registerEdgeSeg = (roomId: string, edge: WallEdge, seg: MergedWallSegment) => {
    const k = edgeKey(roomId, edge);
    const list = roomEdgeSegments.get(k);
    if (list) list.push(seg);
    else roomEdgeSegments.set(k, [seg]);
  };
  for (const w of walls) {
    registerEdgeSeg(w.roomAId, w.edgeA, w);
    if (w.roomBId && w.edgeB) registerEdgeSeg(w.roomBId, w.edgeB, w);
  }

  for (const r of rooms) {
    const edges: Array<{
      edge: WallEdge;
      orientation: 'h' | 'v';
      start: number;
      end: number;
      face: number;
      outSign: -1 | 1;
    }> = [
      { edge: 'top', orientation: 'h', start: r.x, end: r.x + r.w, face: r.y, outSign: -1 },
      { edge: 'bottom', orientation: 'h', start: r.x, end: r.x + r.w, face: r.y + r.h, outSign: 1 },
      { edge: 'left', orientation: 'v', start: r.y, end: r.y + r.h, face: r.x, outSign: -1 },
      { edge: 'right', orientation: 'v', start: r.y, end: r.y + r.h, face: r.x + r.w, outSign: 1 },
    ];

    for (const e of edges) {
      const cutouts = sharedIntervalsByEdge.get(edgeKey(r.catalog.roomId, e.edge)) ?? [];
      const remaining = subtractIntervals(e.start, e.end, cutouts);
      const baseExtKey = `ext:${r.catalog.roomId}:${e.edge}`;

      remaining.forEach((seg, idx) => {
        const len = seg.end - seg.start;
        if (len <= MIN_EXTERIOR_SEGMENT_M) return;
        const segKey = makeExteriorSegmentKey(r.catalog.roomId, e.edge, idx, remaining.length);
        const ov = overrides[segKey] ?? (idx === 0 ? overrides[baseExtKey] : undefined);
        const defaultThicknessCm = round2(DEFAULT_EXTERIOR_WALL_M * 100);
        const resolvedT = resolveWallThicknessCm(
          segKey,
          r.catalog.roomId,
          undefined,
          false,
          defaultThicknessCm,
          layout,
          idx === 0 ? baseExtKey : undefined
        );
        const thickness = round3(resolvedT.cm / 100);
        const isExterior = ov && typeof ov.isExterior === 'boolean' ? ov.isExterior : true;
        const isDeleted = ov?.deleted === true;

        const rx = e.orientation === 'h' ? seg.start : e.outSign < 0 ? e.face - thickness : e.face;
        const ry = e.orientation === 'h' ? (e.outSign < 0 ? e.face - thickness : e.face) : seg.start;
        const rw = e.orientation === 'h' ? len : thickness;
        const rh = e.orientation === 'h' ? thickness : len;
        const grossArea = isDeleted ? 0 : len * r.height;

        const isAutoNewMasonry = Boolean(r.catalog.hasNewMasonry);
        const isNewConstruction =
          typeof ov?.isNewConstruction === 'boolean' ? ov.isNewConstruction : isAutoNewMasonry;
        const wallColor = ov?.color;

        const wallSeg: MergedWallSegment = {
          id: segKey,
          segmentKey: segKey,
          orientation: e.orientation,
          start: round3(seg.start),
          end: round3(seg.end),
          length: round3(len),
          thickness,
          thicknessCm: resolvedT.cm,
          defaultThicknessCm,
          thicknessSource: resolvedT.source,
          height: r.height,
          isShared: false,
          isExterior,
          isPartition: false,
          isManualOverride: resolvedT.isManualOverride,
          ...(isDeleted ? { isDeleted: true } : {}),
          ...(wallColor ? { color: wallColor } : {}),
          ...(isNewConstruction ? { isNewConstruction: true } : {}),
          ...(isAutoNewMasonry ? { isAutoNewMasonry: true } : {}),
          roomAId: r.catalog.roomId,
          edgeA: e.edge,
          rx: round3(rx),
          ry: round3(ry),
          rw: round3(rw),
          rh: round3(rh),
          grossArea: round3(grossArea),
          openingDeductionArea: 0,
          netArea: round3(grossArea),
          hostedOpeningIds: [],
        };
        walls.push(wallSeg);
        registerEdgeSeg(r.catalog.roomId, e.edge, wallSeg);
      });
    }
  }

  // 2b. Solve internal bathroom/sub-space partitions (stalls + corridors)
  const frontPartitionByRoomRow = new Map<string, MergedWallSegment>();
  for (const r of rooms) {
    if (r.catalog.subRooms.length === 0) continue;
    const subRes = solveRoomSubSpaces(r, layout);
    r.resolvedSubSpaceLayout = subRes.config;
    r.subRooms = subRes.subRooms;
    r.corridorRect = subRes.corridorRect;
    for (const p of subRes.partitions) walls.push(p);
    for (const [rowIdx, seg] of subRes.frontPartitionByRow.entries()) {
      frontPartitionByRoomRow.set(`${r.catalog.roomId}::${rowIdx}`, seg);
    }
  }

  // 3. Build solid corner joint caps (L/T/X joints without notches or gaps)
  const cornerCaps: CornerJointCap[] = [];
  const getEdgeProtrusionAt = (
    roomId: string,
    edge: WallEdge,
    coord: number,
    fallback: number
  ): { t: number; cm: number; deleted: boolean } => {
    const segs = roomEdgeSegments.get(edgeKey(roomId, edge)) ?? [];
    for (const s of segs) {
      if (coord >= s.start - 0.02 && coord <= s.end + 0.02) {
        const room = roomsById.get(roomId)!;
        const deleted = s.isDeleted === true;
        if (edge === 'top') return { t: Math.max(0.02, room.y - s.ry), cm: s.thicknessCm, deleted };
        if (edge === 'bottom') return { t: Math.max(0.02, s.ry + s.rh - (room.y + room.h)), cm: s.thicknessCm, deleted };
        if (edge === 'left') return { t: Math.max(0.02, room.x - s.rx), cm: s.thicknessCm, deleted };
        return { t: Math.max(0.02, s.rx + s.rw - (room.x + room.w)), cm: s.thicknessCm, deleted };
      }
    }
    return { t: fallback, cm: round2(fallback * 100), deleted: false };
  };

  for (const r of rooms) {
    const corners: Array<{
      tag: string;
      hEdge: 'top' | 'bottom';
      vEdge: 'left' | 'right';
      hCoord: number;
      vCoord: number;
      cx: number;
      cy: number;
      sx: -1 | 1;
      sy: -1 | 1;
    }> = [
      { tag: 'tl', hEdge: 'top', vEdge: 'left', hCoord: r.x, vCoord: r.y, cx: r.x, cy: r.y, sx: -1, sy: -1 },
      { tag: 'tr', hEdge: 'top', vEdge: 'right', hCoord: r.x + r.w, vCoord: r.y, cx: r.x + r.w, cy: r.y, sx: 1, sy: -1 },
      { tag: 'bl', hEdge: 'bottom', vEdge: 'left', hCoord: r.x, vCoord: r.y + r.h, cx: r.x, cy: r.y + r.h, sx: -1, sy: 1 },
      { tag: 'br', hEdge: 'bottom', vEdge: 'right', hCoord: r.x + r.w, vCoord: r.y + r.h, cx: r.x + r.w, cy: r.y + r.h, sx: 1, sy: 1 },
    ];
    for (const c of corners) {
      const hInfo = getEdgeProtrusionAt(r.catalog.roomId, c.hEdge, c.hCoord, DEFAULT_EXTERIOR_WALL_M);
      const vInfo = getEdgeProtrusionAt(r.catalog.roomId, c.vEdge, c.vCoord, DEFAULT_EXTERIOR_WALL_M);
      // Only skip the corner cap when BOTH meeting walls are deleted.
      // If only one wall is deleted (e.g. a shared partition between two rooms), keep the cap
      // so the perpendicular surviving walls stay 100% continuous with zero gap/hole.
      if (hInfo.deleted && vInfo.deleted) continue;
      const rw = vInfo.t;
      const rh = hInfo.t;
      cornerCaps.push({
        id: `cap:${r.catalog.roomId}:${c.tag}`,
        rx: round3(c.sx < 0 ? c.cx - rw : c.cx),
        ry: round3(c.sy < 0 ? c.cy - rh : c.cy),
        rw: round3(rw),
        rh: round3(rh),
        thicknessCm: hInfo.deleted ? vInfo.cm : vInfo.deleted ? hInfo.cm : Math.max(hInfo.cm, vInfo.cm),
      });
    }
  }

  // 4. Resolve openings (perimeter openings + bathroom aluminum stall doors)
  const openings: SolvedOpening[] = [];
  const openingPlacementMap = new Map<string, OpeningPlacement>();
  for (const op of layout.openingPlacements) openingPlacementMap.set(op.openingId, op);

  const segOpeningSpans = new Map<string, Array<{ s: number; e: number; h: number }>>();
  const roomEdgeOpeningSpans = new Map<string, Array<{ s: number; e: number; h: number }>>();
  const pushSpan = (
    map: Map<string, Array<{ s: number; e: number; h: number }>>,
    key: string,
    s: number,
    e: number,
    h: number
  ) => {
    const list = map.get(key);
    if (list) list.push({ s, e, h });
    else map.set(key, [{ s, e, h }]);
  };

  for (const r of rooms) {
    const { stallDoorBySubIndex, perimeterOpenings } = partitionBathroomOpenings(r.catalog);

    // 4a. Perimeter openings (main doors & windows)
    for (const catOp of perimeterOpenings) {
      const existing = openingPlacementMap.get(catOp.openingId);
      const placement: OpeningPlacement = existing ?? {
        openingId: catOp.openingId,
        sourceEntryId: catOp.sourceEntryId,
        kind: catOp.kind,
        roomId: r.catalog.roomId,
        wallEdge: catOp.kind === 'door' ? 'bottom' : 'top',
        offsetFromStart: 0.2,
        swingState: 0,
      };
      const edge = placement.wallEdge;
      const orientation = getEdgeOrientation(edge);
      const edgeLen = getEdgeLength(r.w, r.h, edge);
      const edgeOrigin = orientation === 'h' ? r.x : r.y;
      const interiorFace =
        edge === 'top' ? r.y : edge === 'bottom' ? r.y + r.h : edge === 'left' ? r.x : r.x + r.w;
      const outwardSign: -1 | 1 = edge === 'top' || edge === 'left' ? -1 : 1;

      const isOversized = catOp.width > edgeLen - 0.02;
      const clampedOffset = clampOpeningOffset(edgeLen, catOp.width, placement.offsetFromStart);
      const renderWidth = Math.min(catOp.width, edgeLen);
      const worldStart = round3(edgeOrigin + clampedOffset);
      const worldEnd = round3(worldStart + renderWidth);

      const segs = roomEdgeSegments.get(edgeKey(r.catalog.roomId, edge)) ?? [];
      const hostSegs = segs.filter((s) => Math.min(s.end, worldEnd) - Math.max(s.start, worldStart) > 0.01);

      let isOnSharedWall = false;
      let isExterior = true;
      let bandMin = outwardSign < 0 ? interiorFace - DEFAULT_EXTERIOR_WALL_M : interiorFace;
      let bandMax = outwardSign < 0 ? interiorFace : interiorFace + DEFAULT_EXTERIOR_WALL_M;

      if (hostSegs.length > 0) {
        isOnSharedWall = hostSegs.some((s) => s.isShared);
        isExterior = hostSegs.some((s) => s.isExterior);
        bandMin = Math.min(...hostSegs.map((s) => (orientation === 'h' ? s.ry : s.rx)));
        bandMax = Math.max(...hostSegs.map((s) => (orientation === 'h' ? s.ry + s.rh : s.rx + s.rw)));
      }

      const hostThickness = round3(Math.max(0.06, bandMax - bandMin));
      const cutX = orientation === 'h' ? worldStart : bandMin;
      const cutY = orientation === 'h' ? bandMin : worldStart;
      const cutW = orientation === 'h' ? renderWidth : hostThickness;
      const cutH = orientation === 'h' ? hostThickness : renderWidth;

      let hasWarning = false;
      let warningReason: string | undefined;
      if (isOversized) {
        hasWarning = true;
        warningReason = `عرض الفتحة (${round2(catOp.width)} م) أكبر من طول الجدار (${round2(edgeLen)} م)`;
      } else if (catOp.kind === 'window' && isOnSharedWall) {
        hasWarning = true;
        warningReason = 'النافذة موضوعة على جدار داخلي مشترك بين غرفتين';
      } else if (catOp.width > edgeLen - 2 * MIN_OPENING_CORNER_CLEARANCE_M) {
        hasWarning = true;
        warningReason = 'مسافة الزاوية أقل من 10 سم';
      }

      openings.push({
        catalog: catOp,
        placement: { ...placement, offsetFromStart: clampedOffset },
        room: r,
        wallEdge: edge,
        orientation,
        offsetFromStart: clampedOffset,
        worldStart,
        worldEnd,
        renderWidth,
        cutX: round3(cutX),
        cutY: round3(cutY),
        cutW: round3(cutW),
        cutH: round3(cutH),
        interiorFace,
        outwardSign,
        hostThickness,
        isOnSharedWall,
        isExterior,
        isStallDoor: false,
        isAluminumDoor: catOp.isAluminumDoor,
        hostSegmentIds: hostSegs.map((s) => s.id),
        distanceFromStartCorner: round3(Math.max(0, clampedOffset)),
        distanceFromEndCorner: round3(Math.max(0, edgeLen - clampedOffset - renderWidth)),
        dimSpanStart: edgeOrigin,
        dimSpanEnd: round3(edgeOrigin + edgeLen),
        hasWarning,
        warningReason,
      });

      pushSpan(roomEdgeOpeningSpans, edgeKey(r.catalog.roomId, edge), worldStart, worldEnd, catOp.height);
      for (const s of hostSegs) {
        s.hostedOpeningIds.push(catOp.openingId);
        pushSpan(segOpeningSpans, s.id, worldStart, worldEnd, catOp.height);
        if (s.isShared && s.roomBId && s.edgeB) {
          const otherRoomId = s.roomAId === r.catalog.roomId ? s.roomBId : s.roomAId;
          const otherEdge = s.roomAId === r.catalog.roomId ? s.edgeB : s.edgeA;
          const clipS = Math.max(s.start, worldStart);
          const clipE = Math.min(s.end, worldEnd);
          if (clipE > clipS + 0.01) {
            pushSpan(roomEdgeOpeningSpans, edgeKey(otherRoomId, otherEdge), clipS, clipE, catOp.height);
          }
        }
      }
    }

    // 4b. Bathroom aluminum stall doors (placed automatically on each stall's front wall)
    const cfg = r.resolvedSubSpaceLayout;
    for (const stall of r.subRooms) {
      const catOp = stallDoorBySubIndex.get(stall.index);
      if (!catOp) continue;

      const edge = stall.frontEdge;
      const orientation = getEdgeOrientation(edge);
      const stallOrigin = orientation === 'h' ? stall.x : stall.y;
      const stallSpan = orientation === 'h' ? stall.w : stall.h;
      const interiorFace =
        edge === 'top'
          ? stall.y
          : edge === 'bottom'
            ? stall.y + stall.h
            : edge === 'left'
              ? stall.x
              : stall.x + stall.w;
      const outwardSign: -1 | 1 = edge === 'top' || edge === 'left' ? -1 : 1;

      const defaultCentered = Math.max(0, (stallSpan - catOp.width) / 2);
      const savedOffset = cfg?.stallDoorOffsets?.[catOp.openingId];
      const clampedOffset = clampOpeningOffset(
        stallSpan,
        catOp.width,
        savedOffset !== undefined ? savedOffset : defaultCentered,
        0.04
      );
      const renderWidth = Math.min(catOp.width, stallSpan);
      const worldStart = round3(stallOrigin + clampedOffset);
      const worldEnd = round3(worldStart + renderWidth);
      const swingState: SwingState = cfg?.stallDoorSwings?.[catOp.openingId] ?? 0;

      const frontPart = frontPartitionByRoomRow.get(`${r.catalog.roomId}::${stall.rowIndex}`);
      let hostSegs: MergedWallSegment[];
      let isOnSharedWall = false;
      let isExterior = false;
      let bandMin: number;
      let bandMax: number;

      if (frontPart) {
        hostSegs = [frontPart];
        bandMin = orientation === 'h' ? frontPart.ry : frontPart.rx;
        bandMax = orientation === 'h' ? frontPart.ry + frontPart.rh : frontPart.rx + frontPart.rw;
      } else {
        // single_full: stall door sits on the outer/shared perimeter wall
        const perimSegs = roomEdgeSegments.get(edgeKey(r.catalog.roomId, edge)) ?? [];
        hostSegs = perimSegs.filter(
          (s) => Math.min(s.end, worldEnd) - Math.max(s.start, worldStart) > 0.01
        );
        isOnSharedWall = hostSegs.some((s) => s.isShared);
        isExterior = hostSegs.some((s) => s.isExterior);
        bandMin =
          hostSegs.length > 0
            ? Math.min(...hostSegs.map((s) => (orientation === 'h' ? s.ry : s.rx)))
            : outwardSign < 0
              ? interiorFace - DEFAULT_EXTERIOR_WALL_M
              : interiorFace;
        bandMax =
          hostSegs.length > 0
            ? Math.max(...hostSegs.map((s) => (orientation === 'h' ? s.ry + s.rh : s.rx + s.rw)))
            : outwardSign < 0
              ? interiorFace
              : interiorFace + DEFAULT_EXTERIOR_WALL_M;
      }

      const hostThickness = round3(Math.max(0.05, bandMax - bandMin));
      const cutX = orientation === 'h' ? worldStart : bandMin;
      const cutY = orientation === 'h' ? bandMin : worldStart;
      const cutW = orientation === 'h' ? renderWidth : hostThickness;
      const cutH = orientation === 'h' ? hostThickness : renderWidth;

      let hasWarning = false;
      let warningReason: string | undefined;
      if (catOp.width > stallSpan - 0.02) {
        hasWarning = true;
        warningReason = `عرض باب ${stall.label} (${round2(catOp.width)} م) أكبر من عرض الخلاء (${round2(stallSpan)} م)`;
      }

      openings.push({
        catalog: catOp,
        placement: {
          openingId: catOp.openingId,
          sourceEntryId: catOp.sourceEntryId,
          kind: 'door',
          roomId: r.catalog.roomId,
          wallEdge: edge,
          offsetFromStart: clampedOffset,
          swingState,
        },
        room: r,
        wallEdge: edge,
        orientation,
        offsetFromStart: clampedOffset,
        worldStart,
        worldEnd,
        renderWidth,
        cutX: round3(cutX),
        cutY: round3(cutY),
        cutW: round3(cutW),
        cutH: round3(cutH),
        interiorFace,
        outwardSign,
        hostThickness,
        isOnSharedWall,
        isExterior,
        isStallDoor: true,
        isAluminumDoor: true,
        subRoomId: stall.id,
        hostPartitionId: frontPart?.id,
        hostSegmentIds: hostSegs.map((s) => s.id),
        distanceFromStartCorner: round3(Math.max(0, clampedOffset)),
        distanceFromEndCorner: round3(Math.max(0, stallSpan - clampedOffset - renderWidth)),
        dimSpanStart: stallOrigin,
        dimSpanEnd: round3(stallOrigin + stallSpan),
        hasWarning,
        warningReason,
      });

      for (const s of hostSegs) {
        s.hostedOpeningIds.push(catOp.openingId);
        pushSpan(segOpeningSpans, s.id, worldStart, worldEnd, catOp.height);
        if (!s.isInternalPartition && s.isShared && s.roomBId && s.edgeB) {
          const otherRoomId = s.roomAId === r.catalog.roomId ? s.roomBId : s.roomAId;
          const otherEdge = s.roomAId === r.catalog.roomId ? s.edgeB : s.edgeA;
          const clipS = Math.max(s.start, worldStart);
          const clipE = Math.min(s.end, worldEnd);
          if (clipE > clipS + 0.01) {
            pushSpan(roomEdgeOpeningSpans, edgeKey(otherRoomId, otherEdge), clipS, clipE, catOp.height);
          }
        }
      }
      if (!frontPart) {
        pushSpan(roomEdgeOpeningSpans, edgeKey(r.catalog.roomId, edge), worldStart, worldEnd, catOp.height);
      }
    }
  }

  // Mark openings hosted solely on deleted walls so they stay hidden without touching survey data
  const wallById = new Map(walls.map((w) => [w.id, w]));
  for (const op of openings) {
    if (op.hostSegmentIds.length > 0 && op.hostSegmentIds.every((id) => wallById.get(id)?.isDeleted)) {
      op.isOnDeletedWall = true;
    }
  }

  // 4c. Detect overlapping openings on the same perimeter room edge
  // Note: A window overlapping a door is treated as a valid high/transom window above the door
  // (never a geometric error) and flagged with `isOverlappingDoor` so the renderer draws it dashed.
  const SHARED_WALL_WIN_WARNING = 'النافذة موضوعة على جدار داخلي مشترك بين غرفتين';
  const markHighWindowOverDoor = (winOp: SolvedOpening) => {
    winOp.isOverlappingDoor = true;
    if (winOp.hasWarning && winOp.warningReason === SHARED_WALL_WIN_WARNING) {
      winOp.hasWarning = false;
      winOp.warningReason = undefined;
    }
  };

  const opsByEdge = new Map<string, SolvedOpening[]>();
  for (const op of openings) {
    if (op.isOnDeletedWall) continue;
    if (op.isStallDoor && op.hostPartitionId) continue;
    const k = edgeKey(op.room.catalog.roomId, op.wallEdge);
    const list = opsByEdge.get(k);
    if (list) list.push(op);
    else opsByEdge.set(k, [op]);
  }
  for (const list of opsByEdge.values()) {
    list.sort((a, b) => a.worldStart - b.worldStart);
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (b.worldStart >= a.worldEnd - 0.01) break;
        const aIsWin = a.catalog.kind === 'window';
        const bIsWin = b.catalog.kind === 'window';
        if (aIsWin !== bIsWin) {
          // Valid high/transom window above door: no warning, render window dashed
          markHighWindowOverDoor(aIsWin ? a : b);
        } else {
          a.hasWarning = true;
          b.hasWarning = true;
          a.warningReason = a.warningReason ?? 'تداخل مع فتحة مجاورة على نفس الجدار';
          b.warningReason = b.warningReason ?? 'تداخل مع فتحة مجاورة على نفس الجدار';
        }
      }
    }
  }

  // Check overlapping opposing openings across shared walls
  const opsById = new Map(openings.map((o) => [o.catalog.openingId, o]));
  for (const seg of walls) {
    if (!seg.isShared || seg.isDeleted || seg.hostedOpeningIds.length < 2) continue;
    const hosted = seg.hostedOpeningIds
      .map((id) => opsById.get(id))
      .filter((o): o is SolvedOpening => Boolean(o));
    for (let i = 0; i < hosted.length; i++) {
      for (let j = i + 1; j < hosted.length; j++) {
        const a = hosted[i];
        const b = hosted[j];
        if (a.room.catalog.roomId === b.room.catalog.roomId) continue;
        const ov = Math.min(a.worldEnd, b.worldEnd) - Math.max(a.worldStart, b.worldStart);
        if (ov > 0.02) {
          const aIsWin = a.catalog.kind === 'window';
          const bIsWin = b.catalog.kind === 'window';
          if (aIsWin !== bIsWin) {
            // High/transom window opposite/above a door on a shared wall: no warning, draw dashed
            markHighWindowOverDoor(aIsWin ? a : b);
            continue;
          }
          const sameSlot =
            Math.abs(a.worldStart - b.worldStart) <= 0.15 &&
            Math.abs(a.worldEnd - b.worldEnd) <= 0.15;
          if (sameSlot) {
            b.isPairedDuplicate = true;
          } else {
            a.hasWarning = true;
            b.hasWarning = true;
            a.warningReason = a.warningReason ?? 'تداخل جزئي مع فتحة في الغرفة المجاورة';
            b.warningReason = b.warningReason ?? 'تداخل جزئي مع فتحة في الغرفة المجاورة';
          }
        }
      }
    }
  }

  // 5. Finalize deduplicated wall opening deductions
  for (const seg of walls) {
    if (seg.isDeleted) {
      seg.grossArea = 0;
      seg.openingDeductionArea = 0;
      seg.netArea = 0;
      continue;
    }
    const spans = segOpeningSpans.get(seg.id) ?? [];
    const ded = computeUnionOpeningArea(spans, seg.start, seg.end, seg.height);
    seg.openingDeductionArea = round3(Math.min(seg.grossArea, ded));
    seg.netArea = round3(Math.max(0, seg.grossArea - seg.openingDeductionArea));
  }

  // 6. Compute Before vs After Merge BOQ summary (including internal bathroom partitions)
  let netFloorArea = 0;
  let beforeLinear10 = 0;
  let beforeLinear15 = 0;
  let beforeGrossArea = 0;

  for (const r of rooms) {
    netFloorArea += r.w * r.h;
    const perim = 2 * (r.w + r.h);
    if (r.isSubSpace) beforeLinear10 += perim;
    else beforeLinear15 += perim;
    beforeGrossArea += perim * r.height;
  }

  let linear10 = 0;
  let linear15 = 0;
  let linear20 = 0;
  let linearOther = 0;
  let partitionLinear = 0;
  let partitionNetArea = 0;
  let partitionGrossArea = 0;
  let sharedLinear = 0;
  let netBlock10 = 0;
  let netBlock15 = 0;
  let netBlock20 = 0;
  let netBlockOther = 0;
  let exteriorPerimeter = 0;
  let exteriorFacadeGross = 0;
  let exteriorFacadeNet = 0;
  let deletedWallCount = 0;
  let deletedWallLinear = 0;
  const customMap = new Map<number, CustomThicknessBucket>();
  const partitionNetByRoom = new Map<string, number>();

  for (const seg of walls) {
    if (seg.isDeleted) {
      deletedWallCount++;
      deletedWallLinear += seg.length;
      continue;
    }
    if (seg.isShared) sharedLinear += seg.length;
    if (seg.isInternalPartition) {
      partitionLinear += seg.length;
      partitionNetArea += seg.netArea;
      partitionGrossArea += seg.grossArea;
      partitionNetByRoom.set(seg.roomAId, (partitionNetByRoom.get(seg.roomAId) ?? 0) + seg.netArea);
    }
    if (seg.isExterior) {
      exteriorPerimeter += seg.length;
      exteriorFacadeGross += seg.grossArea;
      exteriorFacadeNet += seg.netArea;
    }

    const cm = Math.round(seg.thicknessCm * 10) / 10;
    if (Math.abs(cm - 10) < 0.15) {
      linear10 += seg.length;
      netBlock10 += seg.netArea;
    } else if (Math.abs(cm - 15) < 0.15) {
      linear15 += seg.length;
      netBlock15 += seg.netArea;
    } else if (Math.abs(cm - 20) < 0.15) {
      linear20 += seg.length;
      netBlock20 += seg.netArea;
    } else {
      linearOther += seg.length;
      netBlockOther += seg.netArea;
      const bucketKey = round2(cm);
      const existing = customMap.get(bucketKey);
      if (existing) {
        existing.linearMeters += seg.length;
        existing.netArea += seg.netArea;
      } else {
        customMap.set(bucketKey, {
          thicknessCm: bucketKey,
          linearMeters: seg.length,
          netArea: seg.netArea,
        });
      }
    }
  }

  const perRoomFaces: PerRoomFaceSummary[] = [];
  let interiorFacesGross = 0;
  let interiorFacesNet = 0;
  for (const r of rooms) {
    const gross = 2 * (r.w + r.h) * r.height;
    const edgeSpecs: Array<{ edge: WallEdge; s: number; e: number }> = [
      { edge: 'top', s: r.x, e: r.x + r.w },
      { edge: 'bottom', s: r.x, e: r.x + r.w },
      { edge: 'left', s: r.y, e: r.y + r.h },
      { edge: 'right', s: r.y, e: r.y + r.h },
    ];
    let ded = 0;
    for (const es of edgeSpecs) {
      const spans = roomEdgeOpeningSpans.get(edgeKey(r.catalog.roomId, es.edge)) ?? [];
      ded += computeUnionOpeningArea(spans, es.s, es.e, r.height);
    }
    const net = Math.max(0, gross - ded);
    interiorFacesGross += gross;
    interiorFacesNet += net;
    perRoomFaces.push({
      roomId: r.catalog.roomId,
      displayName: r.catalog.displayName,
      netFloorArea: round2(r.w * r.h),
      grossInteriorFaceArea: round2(gross),
      openingDeductionArea: round2(ded),
      netInteriorFaceArea: round2(net),
      subRoomCount: r.subRooms.length,
      partitionNetArea: round2(partitionNetByRoom.get(r.catalog.roomId) ?? 0),
    });
  }

  // Both sides of internal bathroom partitions count as interior finish faces (ceramic/plaster/paint)
  interiorFacesGross += 2 * partitionGrossArea;
  interiorFacesNet += 2 * partitionNetArea;

  const beforeLinearTotal = beforeLinear10 + beforeLinear15 + partitionLinear;
  const afterLinearTotal = linear10 + linear15 + linear20 + linearOther;
  const savedLinear = round2(sharedLinear);
  const customBuckets = Array.from(customMap.values())
    .map((b) => ({
      thicknessCm: b.thicknessCm,
      linearMeters: round2(b.linearMeters),
      netArea: round2(b.netArea),
    }))
    .sort((a, b) => a.thicknessCm - b.thicknessCm);

  const warningCount =
    openings.filter((o) => o.hasWarning && !o.isOnDeletedWall).length +
    rooms.reduce((acc, r) => acc + r.subRooms.filter((s) => s.hasWarning).length, 0);

  return {
    catalog,
    catalogById,
    rooms,
    roomsById,
    placedRoomIds,
    walls,
    cornerCaps,
    openings,
    boq: {
      placedRoomCount: rooms.length,
      totalValidRoomCount: catalog.filter((c) => c.hasValidDims).length,
      netFloorArea: round2(netFloorArea),
      beforeMerge: {
        linear10: round2(beforeLinear10 + partitionLinear),
        linear15: round2(beforeLinear15),
        linearTotal: round2(beforeLinearTotal),
        grossAreaTotal: round2(beforeGrossArea + partitionGrossArea),
      },
      afterMerge: {
        linear10: round2(linear10),
        linear15: round2(linear15),
        linear20: round2(linear20),
        linearOther: round2(linearOther),
        linearTotal: round2(afterLinearTotal),
        partitionLinear: round2(partitionLinear),
        partitionNetArea: round2(partitionNetArea),
        savedLinear,
        sharedLinear: round2(sharedLinear),
        netBlock10: round2(netBlock10),
        netBlock15: round2(netBlock15),
        netBlock20: round2(netBlock20),
        netBlockOther: round2(netBlockOther),
        customBuckets,
        exteriorPerimeter: round2(exteriorPerimeter),
        exteriorFacadeGross: round2(exteriorFacadeGross),
        exteriorFacadeNet: round2(exteriorFacadeNet),
        interiorFacesGross: round2(interiorFacesGross),
        interiorFacesNet: round2(interiorFacesNet),
        perRoomFaces,
        ...(deletedWallCount > 0
          ? { deletedWallCount, deletedWallLinear: round2(deletedWallLinear) }
          : {}),
      },
    },
    warningCount,
  };
}

// =============================================================================
// Interactive Tape Measure Smart Snap
// =============================================================================

export const DEFAULT_MEASURE_OSNAP: MeasureOsnapSettings = {
  endpoint: true,
  midpoint: true,
  edge: true,
  opening: true,
  ortho: false,
};

/**
 * Constrains `target` to be strictly horizontal (0°) or vertical (90°) from `anchor`.
 */
export function applyMeasureOrtho(
  anchorX: number,
  anchorY: number,
  targetX: number,
  targetY: number
): { x: number; y: number } {
  const dx = Math.abs(targetX - anchorX);
  const dy = Math.abs(targetY - anchorY);
  if (dx >= dy) {
    return { x: round3(targetX), y: round3(anchorY) };
  }
  return { x: round3(anchorX), y: round3(targetY) };
}

/**
 * Computes the signed perpendicular offset (meters) for dragging a measurement's offset grip.
 */
export function computeMeasurementOffsetFromPointer(
  pm: PinnedMeasurement,
  worldX: number,
  worldY: number,
  snapStep = 0.05
): number {
  const mode: MeasurementMode = pm.mode === 'horizontal' || pm.mode === 'vertical' ? pm.mode : 'aligned';
  let raw = 0.45;
  if (mode === 'horizontal') {
    const minY = Math.min(pm.y1, pm.y2);
    const maxY = Math.max(pm.y1, pm.y2);
    const midY = (minY + maxY) / 2;
    if (worldY <= midY) {
      raw = Math.min(-0.1, worldY - minY);
    } else {
      raw = Math.max(0.1, worldY - maxY);
    }
  } else if (mode === 'vertical') {
    const minX = Math.min(pm.x1, pm.x2);
    const maxX = Math.max(pm.x1, pm.x2);
    const midX = (minX + maxX) / 2;
    if (worldX <= midX) {
      raw = Math.min(-0.1, worldX - minX);
    } else {
      raw = Math.max(0.1, worldX - maxX);
    }
  } else {
    const dx = pm.x2 - pm.x1;
    const dy = pm.y2 - pm.y1;
    const len = Math.hypot(dx, dy);
    if (len < 1e-4) return 0.45;
    const nx = -dy / len;
    const ny = dx / len;
    raw = (worldX - pm.x1) * nx + (worldY - pm.y1) * ny;
    if (Math.abs(raw) < 0.08) raw = raw >= 0 ? 0.08 : -0.08;
  }
  const snapped = snapStep > 0 ? Math.round(raw / snapStep) * snapStep : raw;
  return clamp(round3(snapped), -25, 25);
}

export function findMeasureSnapPoint(
  worldX: number,
  worldY: number,
  solved: SolvedAutoLayout,
  tolWorld: number,
  osnap: MeasureOsnapSettings = DEFAULT_MEASURE_OSNAP
): MeasureSnapPoint {
  let bestX = worldX;
  let bestY = worldY;
  let bestScore = tolWorld;
  let snapped = false;
  let kind: MeasureSnapPoint['kind'];
  let label: string | undefined;

  const considerPoint = (
    px: number,
    py: number,
    bonus: number,
    k: MeasureSnapPoint['kind'],
    lbl: string
  ) => {
    const d = Math.hypot(worldX - px, worldY - py);
    if (d <= tolWorld && d - bonus < bestScore) {
      bestScore = d - bonus;
      bestX = px;
      bestY = py;
      snapped = true;
      kind = k;
      label = lbl;
    }
  };

  // 1. Room interior corners & edge midpoints (highest priority)
  if (osnap.endpoint || osnap.midpoint || osnap.opening) {
    for (const r of solved.rooms) {
      if (osnap.endpoint) {
        considerPoint(r.x, r.y, tolWorld * 0.38, 'corner', 'زاوية');
        considerPoint(r.x + r.w, r.y, tolWorld * 0.38, 'corner', 'زاوية');
        considerPoint(r.x, r.y + r.h, tolWorld * 0.38, 'corner', 'زاوية');
        considerPoint(r.x + r.w, r.y + r.h, tolWorld * 0.38, 'corner', 'زاوية');
      }
      if (osnap.midpoint) {
        considerPoint(r.x + r.w / 2, r.y, tolWorld * 0.28, 'midpoint', 'منتصف');
        considerPoint(r.x + r.w / 2, r.y + r.h, tolWorld * 0.28, 'midpoint', 'منتصف');
        considerPoint(r.x, r.y + r.h / 2, tolWorld * 0.28, 'midpoint', 'منتصف');
        considerPoint(r.x + r.w, r.y + r.h / 2, tolWorld * 0.28, 'midpoint', 'منتصف');
      }
      if (osnap.opening || osnap.endpoint) {
        for (const s of r.subRooms) {
          if (osnap.endpoint || osnap.opening) {
            considerPoint(s.x, s.y, tolWorld * 0.32, 'partition', 'قاطع');
            considerPoint(s.x + s.w, s.y, tolWorld * 0.32, 'partition', 'قاطع');
            considerPoint(s.x, s.y + s.h, tolWorld * 0.32, 'partition', 'قاطع');
            considerPoint(s.x + s.w, s.y + s.h, tolWorld * 0.32, 'partition', 'قاطع');
          }
          if (osnap.midpoint) {
            considerPoint(s.x + s.w / 2, s.y, tolWorld * 0.2, 'midpoint', 'منتصف');
            considerPoint(s.x + s.w / 2, s.y + s.h, tolWorld * 0.2, 'midpoint', 'منتصف');
            considerPoint(s.x, s.y + s.h / 2, tolWorld * 0.2, 'midpoint', 'منتصف');
            considerPoint(s.x + s.w, s.y + s.h / 2, tolWorld * 0.2, 'midpoint', 'منتصف');
          }
        }
      }
    }
  }

  // 2. Wall & partition outer corners, midpoints, nearest faces, and centerlines
  for (const w of solved.walls) {
    if (w.isDeleted) continue;
    const isPart = Boolean(w.isInternalPartition);
    if (isPart && !osnap.opening && !osnap.edge && !osnap.endpoint) continue;

    if (osnap.endpoint || (isPart && osnap.opening)) {
      const k: MeasureSnapPoint['kind'] = isPart ? 'partition' : 'corner';
      const lbl = isPart ? 'قاطع' : 'نهاية';
      considerPoint(w.rx, w.ry, tolWorld * 0.26, k, lbl);
      considerPoint(w.rx + w.rw, w.ry, tolWorld * 0.26, k, lbl);
      considerPoint(w.rx, w.ry + w.rh, tolWorld * 0.26, k, lbl);
      considerPoint(w.rx + w.rw, w.ry + w.rh, tolWorld * 0.26, k, lbl);
    }

    if (osnap.midpoint && w.length >= 0.2) {
      const mx = w.rx + w.rw / 2;
      const my = w.ry + w.rh / 2;
      considerPoint(mx, my, tolWorld * 0.24, 'midpoint', isPart ? 'منتصف قاطع' : 'منتصف جدار');
      if (w.orientation === 'h') {
        considerPoint(mx, w.ry, tolWorld * 0.22, 'midpoint', 'منتصف');
        considerPoint(mx, w.ry + w.rh, tolWorld * 0.22, 'midpoint', 'منتصف');
      } else {
        considerPoint(w.rx, my, tolWorld * 0.22, 'midpoint', 'منتصف');
        considerPoint(w.rx + w.rw, my, tolWorld * 0.22, 'midpoint', 'منتصف');
      }
    }

    if (osnap.edge || (isPart && osnap.opening)) {
      const cx = clamp(worldX, w.rx, w.rx + w.rw);
      const cy = clamp(worldY, w.ry, w.ry + w.rh);
      // Nearest point on bounding faces (inner/outer wall face)
      const dLeft = Math.abs(worldX - w.rx);
      const dRight = Math.abs(worldX - (w.rx + w.rw));
      const dTop = Math.abs(worldY - w.ry);
      const dBot = Math.abs(worldY - (w.ry + w.rh));
      const minD = Math.min(dLeft, dRight, dTop, dBot);
      const faceKind: MeasureSnapPoint['kind'] = isPart ? 'partition' : 'wall';
      const faceLbl = isPart ? 'وجه قاطع' : 'وجه جدار';
      if (minD === dLeft) considerPoint(w.rx, cy, 0.01, faceKind, faceLbl);
      else if (minD === dRight) considerPoint(w.rx + w.rw, cy, 0.01, faceKind, faceLbl);
      else if (minD === dTop) considerPoint(cx, w.ry, 0.01, faceKind, faceLbl);
      else considerPoint(cx, w.ry + w.rh, 0.01, faceKind, faceLbl);

      // Wall centerline projection
      if (osnap.edge) {
        if (w.orientation === 'h') {
          considerPoint(cx, w.ry + w.rh / 2, -0.005, 'centerline', 'محور جدار');
        } else {
          considerPoint(w.rx + w.rw / 2, cy, -0.005, 'centerline', 'محور جدار');
        }
      }
    }
  }

  // 3. Corner cap outer corners (for accurate overall exterior-to-exterior measurement)
  if (osnap.endpoint) {
    for (const cap of solved.cornerCaps) {
      considerPoint(cap.rx, cap.ry, tolWorld * 0.34, 'corner', 'زاوية خارجية');
      considerPoint(cap.rx + cap.rw, cap.ry, tolWorld * 0.34, 'corner', 'زاوية خارجية');
      considerPoint(cap.rx, cap.ry + cap.rh, tolWorld * 0.34, 'corner', 'زاوية خارجية');
      considerPoint(cap.rx + cap.rw, cap.ry + cap.rh, tolWorld * 0.34, 'corner', 'زاوية خارجية');
    }
  }

  // 4. Opening jamb edges & centers
  if (osnap.opening) {
    for (const op of solved.openings) {
      if (op.isPairedDuplicate || op.isOnDeletedWall) continue;
      const isWin = op.catalog.kind === 'window';
      const edgeLbl = isWin ? 'حافة شباك' : 'حافة باب';
      const midLbl = isWin ? 'مركز شباك' : 'مركز باب';
      const mx = op.cutX + op.cutW / 2;
      const my = op.cutY + op.cutH / 2;
      considerPoint(mx, my, tolWorld * 0.24, osnap.midpoint ? 'midpoint' : 'opening', midLbl);
      if (op.orientation === 'h') {
        considerPoint(op.cutX, my, tolWorld * 0.3, 'opening', edgeLbl);
        considerPoint(op.cutX + op.cutW, my, tolWorld * 0.3, 'opening', edgeLbl);
        considerPoint(op.cutX, op.cutY, tolWorld * 0.28, 'opening', edgeLbl);
        considerPoint(op.cutX + op.cutW, op.cutY, tolWorld * 0.28, 'opening', edgeLbl);
        considerPoint(op.cutX, op.cutY + op.cutH, tolWorld * 0.28, 'opening', edgeLbl);
        considerPoint(op.cutX + op.cutW, op.cutY + op.cutH, tolWorld * 0.28, 'opening', edgeLbl);
      } else {
        considerPoint(mx, op.cutY, tolWorld * 0.3, 'opening', edgeLbl);
        considerPoint(mx, op.cutY + op.cutH, tolWorld * 0.3, 'opening', edgeLbl);
        considerPoint(op.cutX, op.cutY, tolWorld * 0.28, 'opening', edgeLbl);
        considerPoint(op.cutX, op.cutY + op.cutH, tolWorld * 0.28, 'opening', edgeLbl);
        considerPoint(op.cutX + op.cutW, op.cutY, tolWorld * 0.28, 'opening', edgeLbl);
        considerPoint(op.cutX + op.cutW, op.cutY + op.cutH, tolWorld * 0.28, 'opening', edgeLbl);
      }
    }
  }

  return { x: round3(bestX), y: round3(bestY), snapped, kind, label };
}

// =============================================================================
// Layout Mutation Helpers (Place, Remove, Lock, Rotate, Flip, Delete, Sync)
// =============================================================================

function overrideMentionsRoom(key: string, roomId: string): boolean {
  if (key.startsWith('ext:')) {
    const rest = key.slice(4);
    const colonIdx = rest.indexOf(':');
    return colonIdx > 0 && rest.slice(0, colonIdx) === roomId;
  }
  if (key.startsWith('part:')) {
    const rest = key.slice(5);
    const colonIdx = rest.indexOf(':');
    return colonIdx > 0 && rest.slice(0, colonIdx) === roomId;
  }
  if (key.startsWith('shared:')) {
    const parts = key.slice(7).split('|');
    return parts.some((p) => {
      const colonIdx = p.indexOf(':');
      return colonIdx > 0 && p.slice(0, colonIdx) === roomId;
    });
  }
  return false;
}

export function placeRoomInLayout(
  layout: ParametricFloorLayout,
  room: CatalogRoom,
  x: number,
  y: number,
  rotation: RoomRotation = 0,
  existingRooms?: ReadonlyArray<{ roomId: string; x: number; y: number; w: number; h: number }>
): ParametricFloorLayout {
  if (!room.hasValidDims) return layout;
  if (layout.roomPlacements.some((rp) => rp.roomId === room.roomId)) return layout;
  const { w, h } = getRotatedDims(room, rotation);
  const defaultSub = room.subRooms.length > 0 ? getDefaultSubSpaceLayout(room, w, h) : undefined;
  const nextPlacement: RoomPlacement = {
    roomId: room.roomId,
    sourceSpaceId: room.sourceSpaceId,
    instanceIndex: room.instanceCount > 1 ? room.instanceIndex : undefined,
    x: round3(x),
    y: round3(y),
    rotation,
    ...(defaultSub ? { subSpaceLayout: defaultSub } : {}),
  };
  const sharedEdges = existingRooms
    ? computeAdjacentEdgesForBox({ roomId: room.roomId, x: nextPlacement.x, y: nextPlacement.y, w, h }, existingRooms)
    : undefined;
  const nextOpenings = distributeOpeningsForRoom(room, w, h, [], defaultSub, sharedEdges);
  return {
    ...layout,
    roomPlacements: [...layout.roomPlacements, nextPlacement],
    openingPlacements: [
      ...layout.openingPlacements.filter((op) => op.roomId !== room.roomId),
      ...nextOpenings,
    ],
    updatedAt: new Date().toISOString(),
  };
}

export function removeRoomFromLayout(
  layout: ParametricFloorLayout,
  roomId: string
): ParametricFloorLayout {
  const nextOverrides: Record<string, WallOverride> = {};
  for (const [k, v] of Object.entries(layout.wallOverrides)) {
    if (overrideMentionsRoom(k, roomId)) continue;
    nextOverrides[k] = v;
  }
  const nextRoomRules = { ...(layout.roomWallRules ?? {}) };
  delete nextRoomRules[roomId];
  return {
    ...layout,
    roomPlacements: layout.roomPlacements.filter((rp) => rp.roomId !== roomId),
    openingPlacements: layout.openingPlacements.filter((op) => op.roomId !== roomId),
    wallOverrides: nextOverrides,
    roomWallRules: nextRoomRules,
    updatedAt: new Date().toISOString(),
  };
}

export function toggleRoomLock(layout: ParametricFloorLayout, roomId: string): ParametricFloorLayout {
  return {
    ...layout,
    roomPlacements: layout.roomPlacements.map((rp) =>
      rp.roomId === roomId ? { ...rp, locked: !rp.locked } : rp
    ),
    updatedAt: new Date().toISOString(),
  };
}

export function toggleAllRoomsLock(layout: ParametricFloorLayout, locked: boolean): ParametricFloorLayout {
  if (layout.roomPlacements.length === 0) return layout;
  return {
    ...layout,
    roomPlacements: layout.roomPlacements.map((rp) => ({ ...rp, locked })),
    updatedAt: new Date().toISOString(),
  };
}

export function rotateRoomPlacement90(
  layout: ParametricFloorLayout,
  roomId: string,
  catalogById: Map<string, CatalogRoom>
): ParametricFloorLayout {
  const rp = layout.roomPlacements.find((r) => r.roomId === roomId);
  const cat = catalogById.get(roomId);
  if (!rp || !cat || rp.locked) return layout;

  const { w: oldW, h: oldH } = getRotatedDims(cat, rp.rotation);
  const nextRot = ((rp.rotation + 90) % 360) as RoomRotation;
  const { w: newW, h: newH } = getRotatedDims(cat, nextRot);
  const cx = rp.x + oldW / 2;
  const cy = rp.y + oldH / 2;
  const nextX = round3(cx - newW / 2);
  const nextY = round3(cy - newH / 2);

  const opWidthById = new Map(cat.openings.map((o) => [o.openingId, o.width]));

  // Rotate bathroom sub-space orientation clockwise along with the room
  let nextSub = rp.subSpaceLayout;
  if (nextSub) {
    const oldDir = nextSub.direction;
    const oldSide = nextSub.corridorSide ?? 'end';
    const nextDir: SubSpaceDirection = oldDir === 'horizontal' ? 'vertical' : 'horizontal';
    let nextSide: 'start' | 'end' = oldSide;
    if (oldDir === 'horizontal' && oldSide === 'end') nextSide = 'start';
    else if (oldDir === 'vertical' && oldSide === 'start') nextSide = 'start';
    else if (oldDir === 'horizontal' && oldSide === 'start') nextSide = 'end';
    else if (oldDir === 'vertical' && oldSide === 'end') nextSide = 'end';
    nextSub = {
      ...nextSub,
      direction: nextDir,
      corridorSide: nextSide,
      dividerPositions: undefined,
      dividerPositionsRow2: undefined,
    };
  }

  const nextRooms = layout.roomPlacements.map((r) =>
    r.roomId === roomId
      ? { ...r, x: nextX, y: nextY, rotation: nextRot, ...(nextSub ? { subSpaceLayout: nextSub } : {}) }
      : r
  );

  const nextOpenings = layout.openingPlacements.map((op) => {
    if (op.roomId !== roomId) return op;
    const ow = opWidthById.get(op.openingId) ?? 0.9;
    let nextEdge: WallEdge;
    let rawOffset: number;
    let nextSwing: SwingState = op.swingState;

    switch (op.wallEdge) {
      case 'top':
        nextEdge = 'right';
        rawOffset = op.offsetFromStart;
        break;
      case 'right':
        nextEdge = 'bottom';
        rawOffset = oldH - op.offsetFromStart - ow;
        nextSwing = (op.swingState ^ 1) as SwingState;
        break;
      case 'bottom':
        nextEdge = 'left';
        rawOffset = op.offsetFromStart;
        break;
      case 'left':
      default:
        nextEdge = 'top';
        rawOffset = oldH - op.offsetFromStart - ow;
        nextSwing = (op.swingState ^ 1) as SwingState;
        break;
    }

    const newEdgeLen = getEdgeLength(newW, newH, nextEdge);
    return {
      ...op,
      wallEdge: nextEdge,
      offsetFromStart: clampOpeningOffset(newEdgeLen, ow, rawOffset),
      swingState: nextSwing,
    };
  });

  const nextOverrides: Record<string, WallOverride> = {};
  for (const [k, v] of Object.entries(layout.wallOverrides)) {
    if (overrideMentionsRoom(k, roomId)) continue;
    nextOverrides[k] = v;
  }

  return {
    ...layout,
    roomPlacements: nextRooms,
    openingPlacements: nextOpenings,
    wallOverrides: nextOverrides,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Cycles a door's swing orientation (perimeter OR bathroom stall door) through all 4 states.
 */
export function flipOpeningSwing(
  layout: ParametricFloorLayout,
  openingId: string,
  roomId?: string,
  resolvedFallback?: SubSpaceLayoutConfig
): ParametricFloorLayout {
  const isInPerimeter = layout.openingPlacements.some((op) => op.openingId === openingId);
  if (isInPerimeter) {
    return {
      ...layout,
      openingPlacements: layout.openingPlacements.map((op) =>
        op.openingId === openingId && op.kind === 'door'
          ? { ...op, swingState: ((op.swingState + 1) % 4) as SwingState }
          : op
      ),
      updatedAt: new Date().toISOString(),
    };
  }
  const targetRoomId = roomId ?? openingId.split('::')[0];
  return {
    ...layout,
    roomPlacements: layout.roomPlacements.map((rp) => {
      if (rp.roomId !== targetRoomId) return rp;
      const base = rp.subSpaceLayout ?? resolvedFallback;
      if (!base) return rp;
      const cur = base.stallDoorSwings?.[openingId] ?? 0;
      return {
        ...rp,
        subSpaceLayout: {
          ...base,
          stallDoorSwings: {
            ...(base.stallDoorSwings ?? {}),
            [openingId]: ((cur + 1) % 4) as SwingState,
          },
        },
      };
    }),
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Updates a stall door's leading-edge offset within its own stall's front wall span.
 */
export function setStallDoorOffset(
  layout: ParametricFloorLayout,
  roomId: string,
  openingId: string,
  offsetFromStart: number,
  resolvedFallback?: SubSpaceLayoutConfig
): ParametricFloorLayout {
  return {
    ...layout,
    roomPlacements: layout.roomPlacements.map((rp) => {
      if (rp.roomId !== roomId) return rp;
      const base = rp.subSpaceLayout ?? resolvedFallback;
      if (!base) return rp;
      return {
        ...rp,
        subSpaceLayout: {
          ...base,
          stallDoorOffsets: {
            ...(base.stallDoorOffsets ?? {}),
            [openingId]: Math.max(0, round3(offsetFromStart)),
          },
        },
      };
    }),
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Safely deletes a door or window from BOTH the canvas layout AND the Field Survey Space,
 * re-indexing sibling counts and pruning all orphan references.
 */
export function deleteOpeningFromFloor(
  floor: Floor,
  layout: ParametricFloorLayout,
  opening: Pick<CatalogOpening, 'openingId' | 'sourceEntryId' | 'roomId' | 'kind'>
): { spaces: Space[]; layout: ParametricFloorLayout } {
  const rp = layout.roomPlacements.find((r) => r.roomId === opening.roomId);
  const sourceSpaceId = rp?.sourceSpaceId ?? opening.roomId.split('__')[0];
  const hashIdx = opening.openingId.lastIndexOf('#');
  const deletedIdx = hashIdx >= 0 ? Math.max(1, parseInt(opening.openingId.slice(hashIdx + 1), 10) || 1) : 1;

  let removedEntryCompletely = false;
  const nextSpaces = floor.spaces.map((sp) => {
    if (sp.id !== sourceSpaceId) return sp;
    if (opening.kind === 'door') {
      const nextDoors = sp.doors
        .map((d) => {
          if (d.id !== opening.sourceEntryId) return d;
          if (safeNum(d.count, 1) > 1) return { ...d, count: Math.floor(safeNum(d.count, 1)) - 1 };
          removedEntryCompletely = true;
          return null;
        })
        .filter((d): d is NonNullable<typeof d> => d !== null);
      return { ...sp, doors: nextDoors };
    } else {
      const nextWindows = sp.windows
        .map((w) => {
          if (w.id !== opening.sourceEntryId) return w;
          if (safeNum(w.count, 1) > 1) return { ...w, count: Math.floor(safeNum(w.count, 1)) - 1 };
          removedEntryCompletely = true;
          return null;
        })
        .filter((w): w is NonNullable<typeof w> => w !== null);
      return { ...sp, windows: nextWindows };
    }
  });

  const remapOpeningId = (id: string, targetRoomId: string): string | null => {
    const tag = opening.kind === 'door' ? 'd' : 'w';
    const prefix = `${targetRoomId}::${tag}::${opening.sourceEntryId}#`;
    if (!id.startsWith(prefix)) return id;
    if (removedEntryCompletely) return null;
    const idx = parseInt(id.slice(prefix.length), 10);
    if (!Number.isFinite(idx)) return null;
    if (idx === deletedIdx) return null;
    if (idx > deletedIdx) return `${prefix}${idx - 1}`;
    return id;
  };

  const nextOpeningPlacements: OpeningPlacement[] = [];
  for (const op of layout.openingPlacements) {
    if (op.sourceEntryId === opening.sourceEntryId && op.kind === opening.kind) {
      const remapped = remapOpeningId(op.openingId, op.roomId);
      if (!remapped) continue;
      nextOpeningPlacements.push({ ...op, openingId: remapped });
    } else {
      nextOpeningPlacements.push(op);
    }
  }

  const nextRoomPlacements = layout.roomPlacements.map((r) => {
    if (!r.subSpaceLayout) return r;
    const nextSwings: Record<string, SwingState> = {};
    for (const [k, v] of Object.entries(r.subSpaceLayout.stallDoorSwings ?? {})) {
      const remapped = remapOpeningId(k, r.roomId);
      if (remapped) nextSwings[remapped] = v;
    }
    const nextOffsets: Record<string, number> = {};
    for (const [k, v] of Object.entries(r.subSpaceLayout.stallDoorOffsets ?? {})) {
      const remapped = remapOpeningId(k, r.roomId);
      if (remapped) nextOffsets[remapped] = v;
    }
    return {
      ...r,
      subSpaceLayout: {
        ...r.subSpaceLayout,
        ...(Object.keys(nextSwings).length > 0 ? { stallDoorSwings: nextSwings } : { stallDoorSwings: undefined }),
        ...(Object.keys(nextOffsets).length > 0 ? { stallDoorOffsets: nextOffsets } : { stallDoorOffsets: undefined }),
      },
    };
  });

  const pruned = pruneOrphanLayoutRefs(
    { ...floor, spaces: nextSpaces },
    {
      ...layout,
      roomPlacements: nextRoomPlacements,
      openingPlacements: nextOpeningPlacements,
      updatedAt: new Date().toISOString(),
    }
  );
  return { spaces: nextSpaces, layout: pruned };
}

/**
 * Strips any orphan room IDs, opening IDs, stall door keys, or wall overrides
 * so offline storage never accumulates stale references.
 */
export function pruneOrphanLayoutRefs(
  floor: Floor,
  rawLayout: ParametricFloorLayout
): ParametricFloorLayout {
  const cur = sanitizeParametricFloorLayout(rawLayout);
  const catalog = buildFloorSurveyCatalog(floor);
  const validRoomMap = new Map(catalog.map((c) => [c.roomId, c]));

  const keptRooms = cur.roomPlacements
    .filter((rp) => {
      const c = validRoomMap.get(rp.roomId);
      return Boolean(c && c.hasValidDims);
    })
    .map((rp) => {
      const c = validRoomMap.get(rp.roomId)!;
      if (!rp.subSpaceLayout) return rp;
      if (c.subRooms.length === 0) {
        const copy = { ...rp };
        delete copy.subSpaceLayout;
        return copy;
      }
      const { stallDoorIds } = partitionBathroomOpenings(c);
      const nextSwings: Record<string, SwingState> = {};
      for (const [k, v] of Object.entries(rp.subSpaceLayout.stallDoorSwings ?? {})) {
        if (stallDoorIds.has(k)) nextSwings[k] = v;
      }
      const nextOffsets: Record<string, number> = {};
      for (const [k, v] of Object.entries(rp.subSpaceLayout.stallDoorOffsets ?? {})) {
        if (stallDoorIds.has(k)) nextOffsets[k] = v;
      }
      const nextSub: SubSpaceLayoutConfig = { ...rp.subSpaceLayout };
      if (Object.keys(nextSwings).length > 0) nextSub.stallDoorSwings = nextSwings;
      else delete nextSub.stallDoorSwings;
      if (Object.keys(nextOffsets).length > 0) nextSub.stallDoorOffsets = nextOffsets;
      else delete nextSub.stallDoorOffsets;
      return { ...rp, subSpaceLayout: nextSub };
    });

  const keptRoomIds = new Set(keptRooms.map((r) => r.roomId));
  const keptOpenings = cur.openingPlacements.filter((op) => {
    const c = validRoomMap.get(op.roomId);
    if (!c || !keptRoomIds.has(op.roomId)) return false;
    const { stallDoorIds } = partitionBathroomOpenings(c);
    if (stallDoorIds.has(op.openingId)) return false;
    return c.openings.some((o) => o.openingId === op.openingId);
  });

  const nextOverrides: Record<string, WallOverride> = {};
  for (const [k, v] of Object.entries(cur.wallOverrides)) {
    if (k.startsWith('ext:')) {
      const rId = k.slice(4).split(':')[0];
      if (!keptRoomIds.has(rId)) continue;
    } else if (k.startsWith('part:')) {
      const rId = k.slice(5).split(':')[0];
      const c = validRoomMap.get(rId);
      if (!keptRoomIds.has(rId) || !c || c.subRooms.length === 0) continue;
    } else if (k.startsWith('shared:')) {
      const parts = k.slice(7).split('|');
      const rA = parts[0]?.split(':')[0];
      const rB = parts[1]?.split(':')[0];
      if (!keptRoomIds.has(rA) || !keptRoomIds.has(rB)) continue;
    }
    nextOverrides[k] = v;
  }

  const nextRoomRules: Record<string, BulkWallThicknessRule> = {};
  for (const [k, v] of Object.entries(cur.roomWallRules ?? {})) {
    if (keptRoomIds.has(k)) nextRoomRules[k] = v;
  }

  return {
    ...cur,
    roomPlacements: keptRooms,
    openingPlacements: keptOpenings,
    wallOverrides: nextOverrides,
    roomWallRules: nextRoomRules,
  };
}

export function syncAutoLayoutWithSurvey(
  floor: Floor,
  rawLayout?: ParametricFloorLayout | null
): {
  layout: ParametricFloorLayout;
  removedRooms: number;
  addedOpenings: number;
  removedOpenings: number;
} {
  const cur = sanitizeParametricFloorLayout(rawLayout ?? floor.autoLayout);
  const catalog = buildFloorSurveyCatalog(floor);
  const catalogById = new Map(catalog.map((c) => [c.roomId, c]));

  const keptRooms = cur.roomPlacements
    .filter((rp) => {
      const cat = catalogById.get(rp.roomId);
      return Boolean(cat && cat.hasValidDims);
    })
    .map((rp) => {
      const cat = catalogById.get(rp.roomId)!;
      const { w, h } = getRotatedDims(cat, rp.rotation);
      if (cat.subRooms.length > 0 && !rp.subSpaceLayout) {
        return { ...rp, subSpaceLayout: getDefaultSubSpaceLayout(cat, w, h) };
      }
      if (cat.subRooms.length > 0 && rp.subSpaceLayout) {
        const useDouble = rp.subSpaceLayout.arrangement === 'double_corridor' && cat.subRooms.length >= 2;
        const row0Count = useDouble ? Math.ceil(cat.subRooms.length / 2) : cat.subRooms.length;
        const row1Count = useDouble ? cat.subRooms.length - row0Count : 0;
        const div0Mismatch =
          Array.isArray(rp.subSpaceLayout.dividerPositions) &&
          rp.subSpaceLayout.dividerPositions.length !== Math.max(0, row0Count - 1);
        const div1Mismatch =
          Array.isArray(rp.subSpaceLayout.dividerPositionsRow2) &&
          rp.subSpaceLayout.dividerPositionsRow2.length !== Math.max(0, row1Count - 1);
        if (div0Mismatch || div1Mismatch) {
          const fresh = getDefaultSubSpaceLayout(cat, w, h);
          return {
            ...rp,
            subSpaceLayout: {
              ...fresh,
              corridorSide: rp.subSpaceLayout.corridorSide ?? fresh.corridorSide,
              ...(rp.subSpaceLayout.stallDoorSwings
                ? { stallDoorSwings: rp.subSpaceLayout.stallDoorSwings }
                : {}),
            },
          };
        }
      }
      return rp;
    });
  const removedRooms = cur.roomPlacements.length - keptRooms.length;
  const keptRoomIds = new Set(keptRooms.map((r) => r.roomId));

  const nextOpenings: OpeningPlacement[] = [];
  let addedOpenings = 0;
  let removedOpenings = 0;

  for (const rp of keptRooms) {
    const cat = catalogById.get(rp.roomId)!;
    const { w, h } = getRotatedDims(cat, rp.rotation);
    const { perimeterOpenings } = partitionBathroomOpenings(cat);
    const validOpMap = new Map(perimeterOpenings.map((o) => [o.openingId, o]));
    const existingForRoom = cur.openingPlacements.filter((op) => op.roomId === rp.roomId);
    const clampedExisting: OpeningPlacement[] = [];

    for (const op of existingForRoom) {
      const catOp = validOpMap.get(op.openingId);
      if (!catOp) {
        removedOpenings++;
        continue;
      }
      const edgeLen = getEdgeLength(w, h, op.wallEdge);
      clampedExisting.push({
        ...op,
        offsetFromStart: clampOpeningOffset(edgeLen, catOp.width, op.offsetFromStart),
      });
    }

    const placedBoxes = keptRooms.map((kr) => {
      const kc = catalogById.get(kr.roomId)!;
      const kd = getRotatedDims(kc, kr.rotation);
      return { roomId: kr.roomId, x: kr.x, y: kr.y, w: kd.w, h: kd.h };
    });
    const sharedEdges = computeAdjacentEdgesForBox({ roomId: rp.roomId, x: rp.x, y: rp.y, w, h }, placedBoxes);
    const newlyAdded = distributeOpeningsForRoom(cat, w, h, clampedExisting, rp.subSpaceLayout, sharedEdges);
    addedOpenings += newlyAdded.length;
    nextOpenings.push(...clampedExisting, ...newlyAdded);
  }

  removedOpenings += cur.openingPlacements.filter((op) => !keptRoomIds.has(op.roomId)).length;

  const pruned = pruneOrphanLayoutRefs(floor, {
    ...cur,
    roomPlacements: keptRooms,
    openingPlacements: nextOpenings,
    updatedAt: new Date().toISOString(),
  });

  return { layout: pruned, removedRooms, addedOpenings, removedOpenings };
}

export function placeAllRemainingRooms(
  floor: Floor,
  rawLayout?: ParametricFloorLayout | null
): { layout: ParametricFloorLayout; placedCount: number } {
  let layout = sanitizeParametricFloorLayout(rawLayout ?? floor.autoLayout);
  const solved = solveAutoLayout(floor, layout);
  const remaining = solved.catalog.filter(
    (c) => c.hasValidDims && !solved.placedRoomIds.has(c.roomId)
  );
  if (remaining.length === 0) return { layout, placedCount: 0 };

  let baseX = 0;
  let baseY = 0;
  if (solved.rooms.length > 0) {
    baseX = Math.min(...solved.rooms.map((r) => r.x));
    const maxBottom = Math.max(...solved.rooms.map((r) => r.y + r.h));
    baseY = round3(maxBottom + DEFAULT_MAIN_WALL_M);
  }

  const totalArea = remaining.reduce((acc, r) => acc + r.netArea, 0);
  const maxRowWidth = Math.max(12, Math.sqrt(totalArea) * 1.45);

  let cursorX = baseX;
  let cursorY = baseY;
  let rowHeight = 0;
  let prevIsSub = false;
  let rowHasSub = false;
  let inRowCount = 0;

  const placedBoxes: Array<{ roomId: string; x: number; y: number; w: number; h: number }> = solved.rooms.map(
    (r) => ({ roomId: r.catalog.roomId, x: r.x, y: r.y, w: r.w, h: r.h })
  );
  const newlyPlacedIds = new Set<string>();

  for (const room of remaining) {
    const gapX = inRowCount > 0 ? sharedWallThicknessM(prevIsSub, room.isSubSpace) : 0;
    if (inRowCount > 0 && cursorX - baseX + gapX + room.length > maxRowWidth) {
      const gapY = sharedWallThicknessM(rowHasSub, room.isSubSpace);
      cursorX = baseX;
      cursorY = round3(cursorY + rowHeight + gapY);
      rowHeight = 0;
      rowHasSub = false;
      inRowCount = 0;
    } else {
      cursorX = round3(cursorX + gapX);
    }

    layout = placeRoomInLayout(layout, room, cursorX, cursorY, 0, placedBoxes);
    placedBoxes.push({ roomId: room.roomId, x: cursorX, y: cursorY, w: room.length, h: room.width });
    newlyPlacedIds.add(room.roomId);
    cursorX = round3(cursorX + room.length);
    rowHeight = Math.max(rowHeight, room.width);
    prevIsSub = room.isSubSpace;
    rowHasSub = rowHasSub || room.isSubSpace;
    inRowCount++;
  }

  // Final pass: re-distribute auto-placed openings on newly placed rooms once ALL neighbors exist
  // so no window lands on a shared interior wall (never touches manually positioned or pre-existing rooms).
  const nextOpenings: OpeningPlacement[] = [];
  for (const rp of layout.roomPlacements) {
    const roomOps = layout.openingPlacements.filter((op) => op.roomId === rp.roomId);
    const cat = solved.catalogById.get(rp.roomId);
    if (!cat || !newlyPlacedIds.has(rp.roomId)) {
      nextOpenings.push(...roomOps);
      continue;
    }
    const { w, h } = getRotatedDims(cat, rp.rotation);
    const sharedEdges = computeAdjacentEdgesForBox({ roomId: rp.roomId, x: rp.x, y: rp.y, w, h }, placedBoxes);
    const keptFixed = roomOps.filter(
      (op) => op.manual === true || op.kind !== 'window' || !sharedEdges.has(op.wallEdge)
    );
    if (keptFixed.length === roomOps.length) {
      nextOpenings.push(...roomOps);
    } else {
      const relocated = distributeOpeningsForRoom(cat, w, h, keptFixed, rp.subSpaceLayout, sharedEdges);
      nextOpenings.push(...keptFixed, ...relocated);
    }
  }
  layout = { ...layout, openingPlacements: nextOpenings };

  return { layout, placedCount: remaining.length };
}

// =============================================================================
// BOQ Integration & Floor Matching Clone Helpers
// =============================================================================

export function isAutoLayoutActiveInBoq(floor: Floor | undefined | null): boolean {
  if (!floor?.autoLayout) return false;
  if (floor.autoLayout.useInBoq === false) return false;
  return Array.isArray(floor.autoLayout.roomPlacements) && floor.autoLayout.roomPlacements.length > 0;
}

export function getAutoLayoutCustomBlockKey(thicknessCm: number): string {
  return `custom::بلوك ${round2(thicknessCm)} سم (مخطط مدمج)::م²`;
}

export function getAutoLayoutCustomBlockName(thicknessCm: number): string {
  return `بلوك ${round2(thicknessCm)} سم (مخطط مدمج)`;
}

export function getPlacedSpaceRatioMap(solved: SolvedAutoLayout): Map<string, number> {
  const placedCounts = new Map<string, number>();
  const totalCounts = new Map<string, number>();
  for (const c of solved.catalog) {
    totalCounts.set(c.sourceSpaceId, (totalCounts.get(c.sourceSpaceId) ?? 0) + 1);
  }
  for (const r of solved.rooms) {
    placedCounts.set(r.catalog.sourceSpaceId, (placedCounts.get(r.catalog.sourceSpaceId) ?? 0) + 1);
  }
  const ratios = new Map<string, number>();
  for (const [spaceId, placed] of placedCounts.entries()) {
    const total = totalCounts.get(spaceId) ?? 1;
    ratios.set(spaceId, clamp(placed / total, 0, 1));
  }
  return ratios;
}

export function computeAutoLayoutBoqDetails(
  blockName: string,
  floor: Floor
): {
  solved: SolvedAutoLayout;
  block10: number;
  block15: number;
  block20: number;
  customBlocks: Array<{ key: string; name: string; thicknessCm: number; qty: number }>;
  subRows: AutoLayoutBoqDetailRow[];
} {
  const solved = solveAutoLayout(floor, floor.autoLayout);
  const { afterMerge } = solved.boq;
  const floorLabel = `${floor.name} (مخطط مدمج)`;
  const loc = `${blockName} — ${floor.name}`;
  const subRows: AutoLayoutBoqDetailRow[] = [];

  const partNote =
    afterMerge.partitionLinear > 0
      ? ` | منها قواطع حمامات داخلية: ${round2(afterMerge.partitionLinear)} م.ط (${round2(afterMerge.partitionNetArea)} م² صافي)`
      : '';

  const deletedNote =
    (afterMerge.deletedWallCount ?? 0) > 0
      ? ` | جدران محذوفة في الرسم فقط: ${afterMerge.deletedWallCount} (${round2(afterMerge.deletedWallLinear ?? 0)} م.ط)`
      : '';

  const pushMasonryRow = (boqKey: string, name: string, cm: number, linear: number, qty: number) => {
    if (qty <= 0) return;
    subRows.push({
      boqKey,
      name,
      unit: 'م²',
      itemKind: 'basic',
      floorLabel,
      itemAndDims: `${name} — ${loc} (${round2(linear)} م.ط صافي بعد الدمج)`,
      count: 1,
      qty: round2(qty),
      notes: `محسوب من المخطط التلقائي المدمج بعد توحيد الجدران المشتركة وخصم الفتحات (وفر دمج كلي: ${round2(afterMerge.savedLinear)} م.ط)${cm === 10 ? partNote : ''}${deletedNote} | واجهات خارجية صافية: ${round2(afterMerge.exteriorFacadeNet)} م² | أوجه داخلية صافية: ${round2(afterMerge.interiorFacesNet)} م²`,
    });
  };

  pushMasonryRow('block10', 'بلوك 10 سم', 10, afterMerge.linear10, afterMerge.netBlock10);
  pushMasonryRow('block15', 'بلوك 15 سم', 15, afterMerge.linear15, afterMerge.netBlock15);
  pushMasonryRow('block20', 'بلوك 20 سم', 20, afterMerge.linear20, afterMerge.netBlock20);

  const customBlocks: Array<{ key: string; name: string; thicknessCm: number; qty: number }> = [];
  for (const b of afterMerge.customBuckets) {
    if (b.netArea <= 0) continue;
    const key = getAutoLayoutCustomBlockKey(b.thicknessCm);
    const name = getAutoLayoutCustomBlockName(b.thicknessCm);
    customBlocks.push({ key, name, thicknessCm: b.thicknessCm, qty: round2(b.netArea) });
    pushMasonryRow(key, name, b.thicknessCm, b.linearMeters, b.netArea);
  }

  return {
    solved,
    block10: round2(afterMerge.netBlock10),
    block15: round2(afterMerge.netBlock15),
    block20: round2(afterMerge.netBlock20),
    customBlocks,
    subRows,
  };
}

export function cloneAutoLayoutWithIdMap(
  source: ParametricFloorLayout | undefined,
  spaceIdMap: Map<string, string>,
  entryIdMap: Map<string, string>
): ParametricFloorLayout | undefined {
  if (!source) return undefined;
  const clean = sanitizeParametricFloorLayout(source);
  const roomIdMap = new Map<string, string>();

  for (const rp of clean.roomPlacements) {
    const newSpaceId = spaceIdMap.get(rp.sourceSpaceId) ?? rp.sourceSpaceId;
    const newRoomId =
      rp.instanceIndex && rp.instanceIndex >= 1 ? `${newSpaceId}__${rp.instanceIndex}` : newSpaceId;
    roomIdMap.set(rp.roomId, newRoomId);
  }

  const remapOpeningId = (oldId: string): string => {
    const parts = oldId.split('::');
    if (parts.length !== 3) return oldId;
    const [oldRoom, tag, rest] = parts;
    const hashIdx = rest.lastIndexOf('#');
    const oldEntry = hashIdx >= 0 ? rest.slice(0, hashIdx) : rest;
    const suffix = hashIdx >= 0 ? rest.slice(hashIdx) : '#1';
    return `${roomIdMap.get(oldRoom) ?? oldRoom}::${tag}::${entryIdMap.get(oldEntry) ?? oldEntry}${suffix}`;
  };

  const roomPlacements = clean.roomPlacements.map((rp) => {
    const newSpaceId = spaceIdMap.get(rp.sourceSpaceId) ?? rp.sourceSpaceId;
    const newRoomId = roomIdMap.get(rp.roomId) ?? rp.roomId;
    let nextSub = rp.subSpaceLayout;
    if (nextSub) {
      const nextSwings: Record<string, SwingState> = {};
      for (const [k, v] of Object.entries(nextSub.stallDoorSwings ?? {})) {
        nextSwings[remapOpeningId(k)] = v;
      }
      const nextOffsets: Record<string, number> = {};
      for (const [k, v] of Object.entries(nextSub.stallDoorOffsets ?? {})) {
        nextOffsets[remapOpeningId(k)] = v;
      }
      nextSub = {
        ...nextSub,
        ...(nextSub.dividerPositions ? { dividerPositions: [...nextSub.dividerPositions] } : {}),
        ...(nextSub.dividerPositionsRow2 ? { dividerPositionsRow2: [...nextSub.dividerPositionsRow2] } : {}),
        ...(Object.keys(nextSwings).length > 0 ? { stallDoorSwings: nextSwings } : {}),
        ...(Object.keys(nextOffsets).length > 0 ? { stallDoorOffsets: nextOffsets } : {}),
      };
    }
    return {
      ...rp,
      roomId: newRoomId,
      sourceSpaceId: newSpaceId,
      ...(nextSub ? { subSpaceLayout: nextSub } : {}),
    };
  });

  const openingPlacements = clean.openingPlacements.map((op) => ({
    ...op,
    roomId: roomIdMap.get(op.roomId) ?? op.roomId,
    sourceEntryId: entryIdMap.get(op.sourceEntryId) ?? op.sourceEntryId,
    openingId: remapOpeningId(op.openingId),
  }));

  const wallOverrides: Record<string, WallOverride> = {};
  for (const [k, v] of Object.entries(clean.wallOverrides)) {
    if (k.startsWith('ext:') || k.startsWith('part:')) {
      const prefix = k.startsWith('ext:') ? 'ext:' : 'part:';
      const rest = k.slice(prefix.length);
      const colonIdx = rest.indexOf(':');
      if (colonIdx > 0) {
        const oldR = rest.slice(0, colonIdx);
        const tail = rest.slice(colonIdx);
        wallOverrides[`${prefix}${roomIdMap.get(oldR) ?? oldR}${tail}`] = { ...v };
        continue;
      }
    } else if (k.startsWith('shared:')) {
      const parts = k.slice(7).split('|');
      if (parts.length === 2) {
        const [rA, eA] = parts[0].split(':') as [string, WallEdge];
        const [rB, eB] = parts[1].split(':') as [string, WallEdge];
        if (rA && eA && rB && eB) {
          wallOverrides[makeSharedSegmentKey(roomIdMap.get(rA) ?? rA, eA, roomIdMap.get(rB) ?? rB, eB)] = { ...v };
          continue;
        }
      }
    }
    wallOverrides[k] = { ...v };
  }

  const roomWallRules: Record<string, BulkWallThicknessRule> = {};
  for (const [k, v] of Object.entries(clean.roomWallRules ?? {})) {
    roomWallRules[roomIdMap.get(k) ?? k] = { ...v };
  }

  return {
    ...clean,
    roomPlacements,
    openingPlacements,
    wallOverrides,
    roomWallRules,
    ...(clean.floorWallRule ? { floorWallRule: { ...clean.floorWallRule } } : {}),
    ...(clean.pinnedMeasurements ? { pinnedMeasurements: clean.pinnedMeasurements.map((m) => ({ ...m })) } : {}),
    updatedAt: new Date().toISOString(),
  };
}

// =============================================================================
// Wall Delete / Restore (Drawing-Only — Never Mutates Field Survey Data)
// =============================================================================

export function toggleWallSegmentDeleted(
  layout: ParametricFloorLayout,
  segment: MergedWallSegment
): ParametricFloorLayout {
  const nextOverrides: Record<string, WallOverride> = { ...layout.wallOverrides };
  const key = segment.segmentKey;
  const existing = nextOverrides[key];

  const isOverrideEmpty = (ov: WallOverride, defaultCm?: number) => {
    const isDefT = defaultCm !== undefined && Math.abs(ov.thicknessCm - defaultCm) < 0.01;
    return isDefT && ov.isExterior === undefined && !ov.deleted && !ov.color && ov.isNewConstruction === undefined;
  };

  if (segment.isDeleted || existing?.deleted) {
    if (existing) {
      const rest: WallOverride = {
        thicknessCm: existing.thicknessCm,
        ...(typeof existing.isExterior === 'boolean' ? { isExterior: existing.isExterior } : {}),
        ...(existing.color ? { color: existing.color } : {}),
        ...(typeof existing.isNewConstruction === 'boolean' ? { isNewConstruction: existing.isNewConstruction } : {}),
      };
      if (isOverrideEmpty(rest, segment.defaultThicknessCm)) {
        delete nextOverrides[key];
      } else {
        nextOverrides[key] = rest;
      }
    }
    // Also clean legacy base exterior key if this was split #0 inheriting deleted flag
    if (key.endsWith('#0')) {
      const baseKey = key.slice(0, -2);
      const baseOv = nextOverrides[baseKey];
      if (baseOv?.deleted) {
        const restBase: WallOverride = {
          thicknessCm: baseOv.thicknessCm,
          ...(typeof baseOv.isExterior === 'boolean' ? { isExterior: baseOv.isExterior } : {}),
          ...(baseOv.color ? { color: baseOv.color } : {}),
          ...(typeof baseOv.isNewConstruction === 'boolean' ? { isNewConstruction: baseOv.isNewConstruction } : {}),
        };
        if (isOverrideEmpty(restBase, segment.defaultThicknessCm)) {
          delete nextOverrides[baseKey];
        } else {
          nextOverrides[baseKey] = restBase;
        }
      }
    }
  } else {
    nextOverrides[key] = {
      thicknessCm: existing?.thicknessCm ?? segment.thicknessCm,
      ...(existing && typeof existing.isExterior === 'boolean' ? { isExterior: existing.isExterior } : {}),
      ...(existing?.color ? { color: existing.color } : {}),
      ...(existing && typeof existing.isNewConstruction === 'boolean'
        ? { isNewConstruction: existing.isNewConstruction }
        : {}),
      deleted: true,
    };
  }

  return {
    ...layout,
    wallOverrides: nextOverrides,
    updatedAt: new Date().toISOString(),
  };
}

export function restoreAllDeletedWalls(
  layout: ParametricFloorLayout,
  solved?: SolvedAutoLayout
): { layout: ParametricFloorLayout; restoredCount: number } {
  const nextOverrides: Record<string, WallOverride> = { ...layout.wallOverrides };
  const segByKey = new Map((solved?.walls ?? []).map((w) => [w.segmentKey, w]));
  let restoredCount = 0;

  for (const [k, v] of Object.entries(nextOverrides)) {
    if (!v?.deleted) continue;
    restoredCount++;
    const seg = segByKey.get(k);
    const defaultCm = seg?.defaultThicknessCm;
    const isDefault = defaultCm !== undefined && Math.abs(v.thicknessCm - defaultCm) < 0.01;
    if (isDefault && v.isExterior === undefined && !v.color && v.isNewConstruction === undefined) {
      delete nextOverrides[k];
    } else {
      nextOverrides[k] = {
        thicknessCm: v.thicknessCm,
        ...(typeof v.isExterior === 'boolean' ? { isExterior: v.isExterior } : {}),
        ...(v.color ? { color: v.color } : {}),
        ...(typeof v.isNewConstruction === 'boolean' ? { isNewConstruction: v.isNewConstruction } : {}),
      };
    }
  }

  if (restoredCount === 0) return { layout, restoredCount: 0 };
  return {
    layout: {
      ...layout,
      wallOverrides: nextOverrides,
      updatedAt: new Date().toISOString(),
    },
    restoredCount,
  };
}

/**
 * Applies or clears a per-wall color override across one or multiple selected walls.
 * Pass `color: undefined` to revert the wall(s) back to automatic/global coloring.
 */
export function applyWallsBatchColor(
  layout: ParametricFloorLayout,
  solved: SolvedAutoLayout,
  segmentKeys: string[],
  color?: string
): ParametricFloorLayout {
  if (segmentKeys.length === 0) return layout;
  const cleanHex =
    color && /^#[0-9a-fA-F]{6}$/.test(color.trim()) ? color.trim().toLowerCase() : undefined;
  const segByKey = new Map(solved.walls.map((w) => [w.segmentKey, w]));
  const nextOverrides: Record<string, WallOverride> = { ...layout.wallOverrides };

  for (const key of segmentKeys) {
    const seg = segByKey.get(key);
    const existing = nextOverrides[key];
    const thicknessCm = existing?.thicknessCm ?? seg?.thicknessCm ?? 15;
    const nextOv: WallOverride = {
      thicknessCm,
      ...(existing && typeof existing.isExterior === 'boolean' ? { isExterior: existing.isExterior } : {}),
      ...(existing?.deleted ? { deleted: true } : {}),
      ...(cleanHex ? { color: cleanHex } : {}),
      ...(existing && typeof existing.isNewConstruction === 'boolean'
        ? { isNewConstruction: existing.isNewConstruction }
        : {}),
    };
    const isDefT = seg ? Math.abs(nextOv.thicknessCm - seg.defaultThicknessCm) < 0.01 : false;
    if (
      isDefT &&
      nextOv.isExterior === undefined &&
      !nextOv.deleted &&
      !nextOv.color &&
      nextOv.isNewConstruction === undefined
    ) {
      delete nextOverrides[key];
    } else {
      nextOverrides[key] = nextOv;
    }
  }

  return {
    ...layout,
    wallOverrides: nextOverrides,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Explicitly marks or unmarks one or multiple walls as new masonry construction ('أعمال بناء' — green in Auto-Layout & AutoCAD).
 */
export function applyWallsBatchNewConstruction(
  layout: ParametricFloorLayout,
  solved: SolvedAutoLayout,
  segmentKeys: string[],
  isNewConstruction?: boolean
): ParametricFloorLayout {
  if (segmentKeys.length === 0) return layout;
  const segByKey = new Map(solved.walls.map((w) => [w.segmentKey, w]));
  const nextOverrides: Record<string, WallOverride> = { ...layout.wallOverrides };

  for (const key of segmentKeys) {
    const seg = segByKey.get(key);
    const existing = nextOverrides[key];
    const thicknessCm = existing?.thicknessCm ?? seg?.thicknessCm ?? 15;
    const nextOv: WallOverride = {
      thicknessCm,
      ...(existing && typeof existing.isExterior === 'boolean' ? { isExterior: existing.isExterior } : {}),
      ...(existing?.deleted ? { deleted: true } : {}),
      ...(existing?.color && !isNewConstruction ? { color: existing.color } : {}),
      ...(typeof isNewConstruction === 'boolean' ? { isNewConstruction } : {}),
    };
    const isDefT = seg ? Math.abs(nextOv.thicknessCm - seg.defaultThicknessCm) < 0.01 : false;
    if (
      isDefT &&
      nextOv.isExterior === undefined &&
      !nextOv.deleted &&
      !nextOv.color &&
      nextOv.isNewConstruction === undefined
    ) {
      delete nextOverrides[key];
    } else {
      nextOverrides[key] = nextOv;
    }
  }

  return {
    ...layout,
    wallOverrides: nextOverrides,
    updatedAt: new Date().toISOString(),
  };
}

// =============================================================================
// Direct Opening Creation inside Auto-Layout (Synced Directly to Survey Data)
// =============================================================================

export interface AddOpeningOnWallParams {
  segment: MergedWallSegment;
  kind: 'door' | 'window';
  subType: DoorType | WindowType;
  width: number;
  height: number;
  ownerRoomId?: string;
  /** Optional world coordinate along the wall axis (X for 'h', Y for 'v') where user tapped. */
  worldTapCoord?: number;
}

export function addOpeningToFloorAndLayout(
  floor: Floor,
  layout: ParametricFloorLayout,
  solved: SolvedAutoLayout,
  params: AddOpeningOnWallParams
): { spaces: Space[]; layout: ParametricFloorLayout; openingId: string } | null {
  const { segment, kind, subType } = params;
  const targetRoomId =
    params.ownerRoomId &&
    (params.ownerRoomId === segment.roomAId || params.ownerRoomId === segment.roomBId)
      ? params.ownerRoomId
      : segment.roomAId;

  const room = solved.roomsById.get(targetRoomId);
  if (!room) return null;

  const sourceSpaceId = room.catalog.sourceSpaceId;
  const spaceIdx = (floor.spaces ?? []).findIndex((sp) => sp.id === sourceSpaceId);
  if (spaceIdx === -1) return null;

  const w = clamp(round2(safeNum(params.width, kind === 'door' ? 0.9 : 1.2)), 0.2, 6.0);
  const h = clamp(round2(safeNum(params.height, kind === 'door' ? 2.1 : 1.2)), 0.2, 6.0);

  const entryId = makeLocalId(kind === 'door' ? 'd' : 'w');
  const targetSpace = floor.spaces[spaceIdx];
  const hasSubPerim =
    targetSpace.measurementMode === 'area_perimeter' && safeNum(targetSpace.subPerimeterM, 0) > 0;

  let updatedSpace: Space;
  if (kind === 'door') {
    const doorType = subType as DoorType;
    const newDoor: DoorEntry = {
      id: entryId,
      type: doorType,
      width: w,
      height: h,
      count: 1,
      ...(hasSubPerim ? { wallZone: isAluminumDoorType(doorType) ? 'sub' : 'main' } : {}),
    };
    updatedSpace = {
      ...targetSpace,
      doors: [...(targetSpace.doors ?? []), newDoor],
    };
  } else {
    const winType = subType as WindowType;
    const newWindow: WindowEntry = {
      id: entryId,
      type: winType,
      width: w,
      height: h,
      count: 1,
      hasIronGrille: false,
      hasMarbleSill: false,
      ...(hasSubPerim ? { wallZone: 'main' } : {}),
    };
    updatedSpace = {
      ...targetSpace,
      windows: [...(targetSpace.windows ?? []), newWindow],
    };
  }

  const nextSpaces = floor.spaces.map((sp, idx) => (idx === spaceIdx ? updatedSpace : sp));

  const targetEdge: WallEdge =
    targetRoomId === segment.roomBId && segment.edgeB ? segment.edgeB : segment.edgeA;
  const orientation = getEdgeOrientation(targetEdge);
  const edgeLen = getEdgeLength(room.w, room.h, targetEdge);
  const edgeOrigin = orientation === 'h' ? room.x : room.y;

  const segRelStart = clamp(segment.start - edgeOrigin, 0, edgeLen);
  const segRelEnd = clamp(segment.end - edgeOrigin, segRelStart, edgeLen);
  const segRelSpan = segRelEnd - segRelStart;

  const desiredCenter =
    typeof params.worldTapCoord === 'number' && Number.isFinite(params.worldTapCoord)
      ? params.worldTapCoord - edgeOrigin
      : (segRelStart + segRelEnd) / 2;

  let rawOffset = desiredCenter - w / 2;
  if (segRelSpan >= w) {
    rawOffset = clamp(rawOffset, segRelStart, segRelEnd - w);
  }
  const offsetFromStart = clampOpeningOffset(edgeLen, w, rawOffset);

  const openingId = `${targetRoomId}::${kind === 'door' ? 'd' : 'w'}::${entryId}#1`;
  const newPlacement: OpeningPlacement = {
    openingId,
    sourceEntryId: entryId,
    kind,
    roomId: targetRoomId,
    wallEdge: targetEdge,
    offsetFromStart,
    swingState: 0,
    manual: true,
  };

  const nextLayout: ParametricFloorLayout = {
    ...layout,
    openingPlacements: [
      ...layout.openingPlacements.filter((op) => op.openingId !== openingId),
      newPlacement,
    ],
    updatedAt: new Date().toISOString(),
  };

  return { spaces: nextSpaces, layout: nextLayout, openingId };
}
