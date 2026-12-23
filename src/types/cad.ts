export interface CadPoint {
  x: number;
  y: number;
}

export type CadWallThickness = 0.1 | 0.15 | 0.2;

export type CadOpeningKind = 'window' | 'door';

export type CadOpeningSubtype =
  | 'aluminum'
  | 'iron'
  | 'wood'
  | 'iron_single'
  | 'iron_double';

export type CadDoorStyle =
  | 'single'
  | 'double'
  | 'sliding'
  | 'folding'
  | 'pocket'
  | 'opening';

export type CadWindowStyle =
  | 'fixed'
  | 'sliding'
  | 'casement_single'
  | 'casement_double'
  | 'awning'
  | 'bay';

export type CadOpeningStyle = CadDoorStyle | CadWindowStyle;

export interface CadOpening {
  id: string;
  kind: CadOpeningKind;
  subtype: CadOpeningSubtype;
  /** AutoCAD-style architectural symbol (defaults to 'single' for doors, 'fixed' for windows) */
  style?: CadOpeningStyle;
  /** Distance from wall start point (x1, y1) to the opening center, in meters */
  offsetFromStart: number;
  /** Opening clear width in meters */
  width: number;
  /** Opening clear height in meters */
  height: number;
  /** Sill height in meters (0 for doors, typically 0.9 - 1.2 for windows) */
  sillHeight: number;
  /** Door/window leaf swing or bay projection side relative to wall normal (+1 or -1) */
  swingDir?: 1 | -1;
  /** Optional hinge side: 1 = near wall start, -1 = near wall end */
  hingeSide?: 1 | -1;
  label?: string;
  locked?: boolean;
}

export interface CadWall {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  thickness: CadWallThickness;
  height: number;
  color: string;
  lineWeight: number;
  openings: CadOpening[];
  includePlaster?: boolean;
  includePaint?: boolean;
  note?: string;
  locked?: boolean;
}

export interface CadColumn {
  id: string;
  /** Center X in meters */
  x: number;
  /** Center Y in meters */
  y: number;
  /** Section width in meters (e.g. 0.30) */
  width: number;
  /** Section depth in meters (e.g. 0.60) */
  depth: number;
  /** Column clear height in meters */
  height: number;
  rotationDeg: number;
  color: string;
  lineWeight: number;
  label?: string;
  locked?: boolean;
}

export type CadRoomFunctionKey =
  | 'bedroom'
  | 'salon'
  | 'kitchen'
  | 'bathroom'
  | 'corridor'
  | 'balcony'
  | 'storage'
  | 'custom';

export interface CadRoom {
  id: string;
  /** Auto-generated sequential code within the floor, e.g. "فراغ 01" */
  code: string;
  /** Display label, e.g. "غرفة نوم" or custom text */
  label: string;
  functionKey: CadRoomFunctionKey;
  /** Ordered boundary vertices in meters (Y-up) */
  polygon: CadPoint[];
  /** Net area in m² */
  area: number;
  /** Net perimeter in m */
  perimeter: number;
  wallIds: string[];
  openingIds: string[];
  color: string;
  labelX: number;
  labelY: number;
  locked?: boolean;
}

export interface CadDimension {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Perpendicular offset distance from segment in meters (signed) */
  offset: number;
  /** Optional manual label override (e.g. "4.25") */
  overrideText?: string;
  color: string;
  lineWeight: number;
  locked?: boolean;
}

export interface CadSketchLine {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  lineWeight: number;
  locked?: boolean;
}

export interface CadRectangle {
  id: string;
  /** Bottom-left corner X in meters */
  x: number;
  /** Bottom-left corner Y in meters */
  y: number;
  /** Width in meters */
  width: number;
  /** Height in meters */
  height: number;
  color: string;
  lineWeight: number;
  filled?: boolean;
  label?: string;
  locked?: boolean;
}

export interface CadCircle {
  id: string;
  /** Center X in meters */
  cx: number;
  /** Center Y in meters */
  cy: number;
  /** Radius in meters */
  radius: number;
  color: string;
  lineWeight: number;
  filled?: boolean;
  label?: string;
  locked?: boolean;
}

export interface CadFloorPlan {
  walls: CadWall[];
  columns: CadColumn[];
  rooms: CadRoom[];
  dimensions: CadDimension[];
  sketchLines: CadSketchLine[];
  rectangles?: CadRectangle[];
  circles?: CadCircle[];
  /** When true, CAD walls/columns/openings are automatically added into project BOQ & Excel */
  includeInBoq?: boolean;
  updatedAt?: string;
}

export interface FloorMatchInfo {
  sourceFloorId: string;
  sourceFloorName: string;
  isModified: boolean;
  matchedAt: string;
}

export interface CadRoomFunctionPreset {
  key: CadRoomFunctionKey;
  label: string;
  color: string;
}

export const CAD_ROOM_FUNCTIONS: CadRoomFunctionPreset[] = [
  { key: 'bedroom', label: 'غرفة نوم', color: '#38bdf8' },
  { key: 'salon', label: 'صالون', color: '#34d399' },
  { key: 'kitchen', label: 'مطبخ', color: '#fbbf24' },
  { key: 'bathroom', label: 'حمام', color: '#22d3ee' },
  { key: 'corridor', label: 'ممر', color: '#a78bfa' },
  { key: 'balcony', label: 'بلكون', color: '#4ade80' },
  { key: 'storage', label: 'مستودع', color: '#94a3b8' },
  { key: 'custom', label: 'مخصص', color: '#f472b6' },
];

export interface CadColorSwatch {
  hex: string;
  label: string;
  bgClass: string;
  ringClass: string;
  aci: number;
}

export const CAD_COLOR_SWATCHES: CadColorSwatch[] = [
  { hex: '#e2e8f0', label: 'أبيض هندسي', bgClass: 'bg-slate-200', ringClass: 'ring-slate-300', aci: 7 },
  { hex: '#34d399', label: 'زمردي', bgClass: 'bg-emerald-400', ringClass: 'ring-emerald-300', aci: 3 },
  { hex: '#38bdf8', label: 'سماوي', bgClass: 'bg-sky-400', ringClass: 'ring-sky-300', aci: 4 },
  { hex: '#fbbf24', label: 'كهرماني', bgClass: 'bg-amber-400', ringClass: 'ring-amber-300', aci: 2 },
  { hex: '#f87171', label: 'أحمر', bgClass: 'bg-red-400', ringClass: 'ring-red-300', aci: 1 },
  { hex: '#c084fc', label: 'بنفسجي', bgClass: 'bg-purple-400', ringClass: 'ring-purple-300', aci: 6 },
];

export const CAD_LINEWEIGHTS = [1, 2, 3, 4] as const;

export const CAD_OPENING_SUBTYPE_LABELS: Record<
  CadOpeningKind,
  Array<{ value: CadOpeningSubtype; label: string }>
> = {
  window: [
    { value: 'aluminum', label: 'شباك ألمنيوم' },
    { value: 'iron', label: 'شباك حديد' },
  ],
  door: [
    { value: 'wood', label: 'باب خشب' },
    { value: 'aluminum', label: 'باب ألمنيوم' },
    { value: 'iron_single', label: 'باب حديد فردي' },
    { value: 'iron_double', label: 'باب حديد دبل' },
  ],
};

export const CAD_DOOR_STYLES: Array<{
  value: CadDoorStyle;
  label: string;
  defaultWidth: number;
  defaultHeight: number;
}> = [
  { value: 'single', label: 'مفرد (درفة)', defaultWidth: 0.9, defaultHeight: 2.1 },
  { value: 'double', label: 'مزدوج (درفتين)', defaultWidth: 1.6, defaultHeight: 2.2 },
  { value: 'sliding', label: 'سحاب (جرار)', defaultWidth: 1.6, defaultHeight: 2.1 },
  { value: 'folding', label: 'مطوي (أكورديون)', defaultWidth: 1.8, defaultHeight: 2.1 },
  { value: 'pocket', label: 'مخفي داخل الجدار', defaultWidth: 0.9, defaultHeight: 2.1 },
  { value: 'opening', label: 'فتحة / قوس بدون باب', defaultWidth: 1.2, defaultHeight: 2.2 },
];

export const CAD_WINDOW_STYLES: Array<{
  value: CadWindowStyle;
  label: string;
  defaultWidth: number;
  defaultHeight: number;
  defaultSill: number;
}> = [
  { value: 'fixed', label: 'ثابت', defaultWidth: 1.2, defaultHeight: 1.2, defaultSill: 1.0 },
  { value: 'sliding', label: 'سحاب (جرار)', defaultWidth: 1.5, defaultHeight: 1.2, defaultSill: 1.0 },
  { value: 'casement_single', label: 'مفصلي درفة', defaultWidth: 0.8, defaultHeight: 1.2, defaultSill: 1.0 },
  { value: 'casement_double', label: 'مفصلي درفتين', defaultWidth: 1.4, defaultHeight: 1.2, defaultSill: 1.0 },
  { value: 'awning', label: 'قلاب / تهوية', defaultWidth: 0.6, defaultHeight: 0.6, defaultSill: 1.6 },
  { value: 'bay', label: 'بارز (Bay)', defaultWidth: 2.0, defaultHeight: 1.4, defaultSill: 0.9 },
];

export const CAD_DOOR_SIZE_PRESETS = [
  { label: '0.70', w: 0.7, h: 2.1 },
  { label: '0.80', w: 0.8, h: 2.1 },
  { label: '0.90', w: 0.9, h: 2.1 },
  { label: '1.00', w: 1.0, h: 2.15 },
  { label: '1.20', w: 1.2, h: 2.2 },
  { label: '1.60', w: 1.6, h: 2.2 },
  { label: '1.80', w: 1.8, h: 2.2 },
];

export const CAD_WINDOW_SIZE_PRESETS = [
  { label: '0.6×0.6', w: 0.6, h: 0.6, sill: 1.6 },
  { label: '1.0×1.2', w: 1.0, h: 1.2, sill: 1.0 },
  { label: '1.2×1.2', w: 1.2, h: 1.2, sill: 1.0 },
  { label: '1.5×1.2', w: 1.5, h: 1.2, sill: 1.0 },
  { label: '1.8×1.4', w: 1.8, h: 1.4, sill: 0.9 },
  { label: '2.0×1.5', w: 2.0, h: 1.5, sill: 0.85 },
];

export function resolveOpeningStyle(op: Pick<CadOpening, 'kind' | 'style'>): CadOpeningStyle {
  if (op.style) return op.style;
  return op.kind === 'door' ? 'single' : 'fixed';
}

export function getCadOpeningLabel(kind: CadOpeningKind, subtype: CadOpeningSubtype): string {
  const list = CAD_OPENING_SUBTYPE_LABELS[kind];
  return list.find((item) => item.value === subtype)?.label ?? (kind === 'window' ? 'شباك' : 'باب');
}

export function getCadOpeningStyleLabel(
  kind: CadOpeningKind,
  style?: CadOpeningStyle
): string {
  if (kind === 'door') {
    const s = (style as CadDoorStyle) || 'single';
    return CAD_DOOR_STYLES.find((d) => d.value === s)?.label ?? 'مفرد (درفة)';
  }
  const s = (style as CadWindowStyle) || 'fixed';
  return CAD_WINDOW_STYLES.find((w) => w.value === s)?.label ?? 'ثابت';
}

export type CadTool =
  | 'select'
  | 'pan'
  | 'wall'
  | 'column'
  | 'opening'
  | 'room'
  | 'dimension'
  | 'sketch'
  | 'rect'
  | 'circle'
  | 'erase';

export type CadEraseFilter =
  | 'all'
  | 'sketch'
  | 'rect'
  | 'circle'
  | 'wall'
  | 'dimension'
  | 'opening'
  | 'column'
  | 'room';

export type PolarAngleStep = 0 | 30 | 45 | 90;

export interface CadSnapSettings {
  enabled: boolean;
  endpoint: boolean;
  midpoint: boolean;
  intersection: boolean;
  perpendicular: boolean;
  nearest: boolean;
  center: boolean;
  tracking: boolean;
  grid: boolean;
  gridStep: number;
}

export const DEFAULT_CAD_SNAP_SETTINGS: CadSnapSettings = {
  enabled: true,
  endpoint: true,
  midpoint: true,
  intersection: true,
  perpendicular: true,
  nearest: false,
  center: true,
  tracking: true,
  grid: true,
  gridStep: 0.1,
};

export const CAD_GRID_STEPS = [
  { value: 0.05, label: '5 سم' },
  { value: 0.1, label: '10 سم' },
  { value: 0.25, label: '25 سم' },
  { value: 0.5, label: '50 سم' },
  { value: 1.0, label: '1 م' },
];
