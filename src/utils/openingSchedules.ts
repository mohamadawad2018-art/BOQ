/**
 * Single shared dynamic layout engine for `جدول الأبواب` (Doors Schedule)
 * and `جدول النوافذ` (Windows Schedule).
 *
 * Used identically across:
 * - Pure vector SVG (`architecturalExport.ts`)
 * - High-DPI Canvas PNG & multi-page PDF (`architecturalExport.ts`)
 * - Native DXF LINE / LWPOLYLINE / TEXT entities (`cadDxfExport.ts`)
 * - In-app live responsive preview (`CadExportModal` in `MiniCadModals.tsx`)
 *
 * Coordinates are returned in sheet millimeters (Y-down relative to the band's
 * top-left origin `(0, 0)`). Callers in Y-up spaces (DXF) simply invert Y from
 * the band's top edge.
 */

import type { DoorEntry, DoorType, Floor, Space, WindowEntry, WindowType } from '../types/boq';
import type { SolvedAutoLayout } from '../types/autoLayout';
import {
  resolveOpeningStyle,
  type CadDoorStyle,
  type CadOpening,
  type CadOpeningSubtype,
  type CadWindowStyle,
} from '../types/cad';

export type OpeningScheduleKind = 'door' | 'window';
export type OpeningScheduleFillMode = 'sequential' | 'balanced';
export type OpeningScheduleMaxRowsSetting = 'auto' | 4 | 5 | 6 | 8;
export type OpeningScheduleSheetSize = 'A3' | 'A4';
export type OpeningScheduleSource = 'auto' | 'manual' | 'combined';

export interface OpeningScheduleOptions {
  /** 'sequential' fills right group to maxRows then flows left; 'balanced' splits evenly. */
  fillMode?: OpeningScheduleFillMode;
  /** Maximum rows per 5-column group ('auto' computes comfortably from sheet height/width). */
  maxRowsPerGroup?: OpeningScheduleMaxRowsSetting;
  /** When true, pad the shorter table with bordered empty rows so both share the same bottom edge. */
  alignTableHeights?: boolean;
  /** When true, completely omit a table whose item list is empty. */
  hideEmptyTables?: boolean;
}

export const DEFAULT_OPENING_SCHEDULE_OPTIONS: Required<OpeningScheduleOptions> = {
  fillMode: 'sequential',
  maxRowsPerGroup: 'auto',
  alignTableHeights: false,
  hideEmptyTables: false,
};

export type OpeningColumnKey = 'code' | 'dims' | 'material' | 'type' | 'count';

export interface OpeningColumnDef {
  key: OpeningColumnKey;
  label: string;
  /** Fraction of a single 5-column group's width (sums to 1.0). */
  weight: number;
  isNumeric: boolean;
}

/** 5 columns per group, ordered strictly RTL (index 0 is rightmost). */
export const OPENING_GROUP_COLUMNS: readonly OpeningColumnDef[] = [
  { key: 'code', label: 'الرمز', weight: 0.13, isNumeric: true },
  { key: 'dims', label: 'الأبعاد', weight: 0.24, isNumeric: true },
  { key: 'material', label: 'المادة', weight: 0.21, isNumeric: false },
  { key: 'type', label: 'النوع', weight: 0.28, isNumeric: false },
  { key: 'count', label: 'العدد', weight: 0.14, isNumeric: true },
] as const;

export interface OpeningScheduleItem {
  code: string;
  kind: OpeningScheduleKind;
  widthM: number;
  heightM: number;
  dimsLabel: string;
  /** ASCII 'x' variant for legacy DXF/R12 compatibility. */
  dimsAscii: string;
  material: string;
  typeLabel: string;
  count: number;
}

export interface OpeningScheduleColumnBox {
  key: OpeningColumnKey;
  label: string;
  isNumeric: boolean;
  /** Left edge relative to band origin (mm). */
  xMm: number;
  /** Width (mm). */
  widthMm: number;
  /** Center X relative to band origin (mm). */
  centerXMm: number;
}

export interface OpeningScheduleGroupLayout {
  /** 0-based RTL group index (0 = rightmost group). */
  groupIndex: number;
  /** Left edge relative to band origin (mm). */
  xMm: number;
  /** Width (mm). */
  widthMm: number;
  /** Exact 5 column boxes ordered RTL (index 0 = rightmost). */
  columns: OpeningScheduleColumnBox[];
  /** Length === parent table `rowCount`; `null` renders a bordered empty filler cell. */
  rows: Array<OpeningScheduleItem | null>;
}

export interface OpeningTableLayout {
  kind: OpeningScheduleKind;
  title: string;
  emptyMessage: string;
  visible: boolean;
  isEmpty: boolean;
  /** Total distinct opening types in this table. */
  itemCount: number;
  /** Sum of `count` across all items. */
  totalQuantity: number;
  /** Number of 5-column groups (0 when hidden, 1 when empty placeholder). */
  groupsCount: number;
  /** Total visible columns (`groupsCount * 5`, or 1 when empty placeholder). */
  totalColumns: number;
  /** Rendered data rows per group (0 when empty placeholder). */
  rowCount: number;
  /** Actual rows needed before `alignTableHeights` padding. */
  naturalRowCount: number;
  /** Number of trailing empty bordered filler cells (`null` slots) inside the groups. */
  emptyFillerCells: number;
  /** Left edge relative to band origin (mm). */
  xMm: number;
  /** Width (mm). */
  widthMm: number;
  /** Total height of this table rectangle (mm). */
  heightMm: number;
  /** Width of each 5-column group (mm). */
  groupWidthMm: number;
  /** Ordered RTL (index 0 = rightmost group). Empty array when `isEmpty` or `!visible`. */
  groups: OpeningScheduleGroupLayout[];
}

export interface OpeningSchedulesBandLayout {
  visible: boolean;
  /** True when tables exceed inline comfort limits and automatically move to page 2/2. */
  useSeparatePage: boolean;
  /** Resolved options (all defaults filled). */
  options: Required<OpeningScheduleOptions>;
  /** Resolved max rows per group used to compute `groupsCount`. */
  resolvedMaxRowsPerGroup: number;
  /** Available band width used for layout (mm). */
  availWidthMm: number;
  /** Actual used height = `max(visible tables' heightMm)` (mm). */
  totalHeightMm: number;
  /** Horizontal gap between `جدول الأبواب` (right) and `جدول النوافذ` (left) in mm. */
  gapMm: number;
  titleHeightMm: number;
  colHeaderHeightMm: number;
  rowHeightMm: number;
  titleFontMm: number;
  colFontMm: number;
  cellFontMm: number;
  doors: OpeningTableLayout;
  windows: OpeningTableLayout;
}

export interface ComputeOpeningSchedulesParams {
  availWidthMm: number;
  maxInlineHeightMm: number;
  sheetSize: OpeningScheduleSheetSize;
  options?: OpeningScheduleOptions;
  fullPageWidthMm?: number;
  fullPageHeightMm?: number;
  forceSeparatePage?: boolean;
}

// -----------------------------------------------------------------------------
// 1. Extraction & Aggregation from Survey Spaces and/or Manual CAD Plan
// -----------------------------------------------------------------------------

function mapSurveyDoorSpec(entry: DoorEntry): { material: string; typeLabel: string } {
  const t: DoorType = entry.type;
  const w = Number.isFinite(entry.width) ? entry.width : 0;
  let material = 'خشب';
  let baseType = w >= 1.35 ? 'مزدوج' : 'مفرد';

  switch (t) {
    case 'wood':
      material = 'خشب';
      baseType = w >= 1.35 ? 'مزدوج' : 'مفرد';
      break;
    case 'aluminum':
      material = 'ألمنيوم';
      baseType = w >= 1.35 ? 'مزدوج' : 'مفرد';
      break;
    case 'iron_single':
      material = 'حديد';
      baseType = 'فردي';
      break;
    case 'iron_double':
      material = 'حديد';
      baseType = 'مزدوج';
      break;
    case 'maint_single':
      material = 'حديد';
      baseType = 'صيانة فردي';
      break;
    case 'maint_double':
      material = 'حديد';
      baseType = 'صيانة مزدوج';
      break;
    case 'maint_aluminum':
      material = 'ألمنيوم';
      baseType = 'صيانة';
      break;
  }

  const typeLabel = entry.hasIronGrille ? `${baseType} + حماية` : baseType;
  return { material, typeLabel };
}

function mapSurveyWindowSpec(entry: WindowEntry): { material: string; typeLabel: string } {
  const t: WindowType = entry.type;
  let material = 'ألمنيوم';
  let baseType = 'جديد';

  switch (t) {
    case 'aluminum':
      material = 'ألمنيوم';
      baseType = 'جديد';
      break;
    case 'iron':
      material = 'حديد';
      baseType = 'جديد';
      break;
    case 'maint':
      material = 'ألمنيوم';
      baseType = 'صيانة';
      break;
    case 'maint_iron':
      material = 'حديد';
      baseType = 'صيانة';
      break;
    case 'iron_grille':
      material = 'حديد';
      baseType = 'حماية نوافذ';
      break;
    case 'maint_iron_grille':
      material = 'حديد';
      baseType = 'صيانة حماية';
      break;
  }

  const hasGrille = entry.hasIronGrille || (entry.ironGrilleAreaM2 || 0) > 0;
  const typeLabel = hasGrille ? `${baseType} + حماية` : baseType;
  return { material, typeLabel };
}

function mapCadSubtypeMaterial(subtype: CadOpeningSubtype): string {
  if (subtype === 'wood') return 'خشب';
  if (subtype === 'aluminum') return 'ألمنيوم';
  return 'حديد';
}

function mapCadOpeningTypeLabel(op: CadOpening): string {
  const style = resolveOpeningStyle(op);
  if (op.kind === 'door') {
    const ds = style as CadDoorStyle;
    if (ds === 'double' || (ds === 'single' && op.subtype === 'iron_double')) return 'مزدوج';
    if (ds === 'sliding') return 'سحاب';
    if (ds === 'folding') return 'مطوي';
    if (ds === 'pocket') return 'مخفي';
    if (ds === 'opening') return 'فتحة بدون باب';
    return 'مفرد';
  }
  const ws = style as CadWindowStyle;
  if (ws === 'sliding') return 'سحاب';
  if (ws === 'casement_single') return 'مفصلي مفرد';
  if (ws === 'casement_double') return 'مفصلي مزدوج';
  if (ws === 'awning') return 'قلاب';
  if (ws === 'bay') return 'بارز';
  return 'ثابت';
}

function roundDim(n: number): number {
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n * 100) / 100;
}

export function extractOpeningScheduleItems(
  floor: Floor | undefined,
  source: OpeningScheduleSource,
  solved?: SolvedAutoLayout | null
): { doors: OpeningScheduleItem[]; windows: OpeningScheduleItem[] } {
  if (!floor) return { doors: [], windows: [] };

  const doorMap = new Map<string, Omit<OpeningScheduleItem, 'code'>>();
  const winMap = new Map<string, Omit<OpeningScheduleItem, 'code'>>();

  const addEntry = (
    kind: OpeningScheduleKind,
    rawW: number,
    rawH: number,
    material: string,
    typeLabel: string,
    qty: number
  ) => {
    const count = Math.round(qty);
    if (!Number.isFinite(count) || count <= 0) return;
    const widthM = roundDim(rawW);
    const heightM = roundDim(rawH);
    if (widthM <= 0 || heightM <= 0) return;
    const wStr = widthM.toFixed(2);
    const hStr = heightM.toFixed(2);
    const key = `${kind}|${wStr}|${hStr}|${material}|${typeLabel}`;
    const target = kind === 'door' ? doorMap : winMap;
    const existing = target.get(key);
    if (existing) {
      existing.count += count;
    } else {
      target.set(key, {
        kind,
        widthM,
        heightM,
        dimsLabel: `${wStr}×${hStr}`,
        dimsAscii: `${wStr}x${hStr}`,
        material,
        typeLabel,
        count,
      });
    }
  };

  const wantAuto = source === 'auto' || source === 'combined';
  const wantManual = source === 'manual' || source === 'combined';

  if (wantAuto) {
    const spaces = floor.spaces ?? [];
    const spaceById = new Map<string, Space>();
    for (const sp of spaces) spaceById.set(sp.id, sp);

    const addSpaceOpenings = (sp: Space, mult: number) => {
      for (const d of sp.doors ?? []) {
        const spec = mapSurveyDoorSpec(d);
        addEntry('door', d.width, d.height, spec.material, spec.typeLabel, (d.count || 0) * mult);
      }
      for (const w of sp.windows ?? []) {
        if (w.type === 'iron_grille' || w.type === 'maint_iron_grille') continue;
        const spec = mapSurveyWindowSpec(w);
        addEntry('window', w.width, w.height, spec.material, spec.typeLabel, (w.count || 0) * mult);
      }
    };

    if (solved && solved.rooms.length > 0) {
      // Each solved room represents a single placed instance (multiplier already expanded).
      for (const r of solved.rooms) {
        const sp = spaceById.get(r.catalog.sourceSpaceId);
        if (sp) addSpaceOpenings(sp, 1);
      }
    } else {
      for (const sp of spaces) {
        const mult = Math.max(1, Math.round(sp.multiplier || 1));
        addSpaceOpenings(sp, mult);
      }
    }
  }

  if (wantManual && floor.cadPlan) {
    for (const wall of floor.cadPlan.walls ?? []) {
      for (const op of wall.openings ?? []) {
        const material = mapCadSubtypeMaterial(op.subtype);
        const typeLabel = mapCadOpeningTypeLabel(op);
        addEntry(op.kind, op.width, op.height, material, typeLabel, 1);
      }
    }
  }

  const finalize = (
    map: Map<string, Omit<OpeningScheduleItem, 'code'>>,
    prefix: 'D' | 'W'
  ): OpeningScheduleItem[] => {
    const sorted = Array.from(map.values()).sort((a, b) => {
      const mCmp = a.material.localeCompare(b.material, 'ar');
      if (mCmp !== 0) return mCmp;
      const tCmp = a.typeLabel.localeCompare(b.typeLabel, 'ar');
      if (tCmp !== 0) return tCmp;
      if (b.widthM !== a.widthM) return b.widthM - a.widthM;
      return b.heightM - a.heightM;
    });
    return sorted.map((item, idx) => ({
      code: `${prefix}${idx + 1}`,
      ...item,
    }));
  };

  return {
    doors: finalize(doorMap, 'D'),
    windows: finalize(winMap, 'W'),
  };
}

// -----------------------------------------------------------------------------
// 2. Dynamic Grouping & Row Distribution
// -----------------------------------------------------------------------------

export function distributeItemsIntoGroups(
  items: OpeningScheduleItem[],
  groupsCount: number,
  fillMode: OpeningScheduleFillMode,
  maxRowsPerGroup: number,
  paddedRowCount?: number
): { groups: Array<Array<OpeningScheduleItem | null>>; naturalRowCount: number } {
  if (items.length === 0 || groupsCount <= 0) {
    return { groups: [], naturalRowCount: 0 };
  }

  const gCount = Math.max(1, groupsCount);
  const raw: OpeningScheduleItem[][] = [];

  if (fillMode === 'balanced') {
    const base = Math.floor(items.length / gCount);
    const rem = items.length % gCount;
    let cursor = 0;
    for (let g = 0; g < gCount; g++) {
      const take = base + (g < rem ? 1 : 0);
      raw.push(items.slice(cursor, cursor + take));
      cursor += take;
    }
  } else {
    // Sequential (AutoCAD style): fill right group up to maxRowsPerGroup, then flow left.
    const cap = Math.max(1, maxRowsPerGroup);
    for (let g = 0; g < gCount; g++) {
      raw.push(items.slice(g * cap, (g + 1) * cap));
    }
  }

  const naturalRowCount = raw.reduce((m, grp) => Math.max(m, grp.length), 0);
  const targetRows = Math.max(naturalRowCount, paddedRowCount ?? naturalRowCount);

  const groups: Array<Array<OpeningScheduleItem | null>> = raw.map((grp) => {
    const out: Array<OpeningScheduleItem | null> = [...grp];
    while (out.length < targetRows) out.push(null);
    return out;
  });

  return { groups, naturalRowCount };
}

function buildColumnBoxes(groupXMm: number, groupWidthMm: number): OpeningScheduleColumnBox[] {
  const boxes: OpeningScheduleColumnBox[] = [];
  let cursorRight = groupXMm + groupWidthMm;
  for (let i = 0; i < OPENING_GROUP_COLUMNS.length; i++) {
    const col = OPENING_GROUP_COLUMNS[i];
    const w =
      i === OPENING_GROUP_COLUMNS.length - 1
        ? Math.max(0.5, cursorRight - groupXMm)
        : groupWidthMm * col.weight;
    const xMm = cursorRight - w;
    boxes.push({
      key: col.key,
      label: col.label,
      isNumeric: col.isNumeric,
      xMm,
      widthMm: w,
      centerXMm: xMm + w / 2,
    });
    cursorRight = xMm;
  }
  return boxes;
}

function makeHiddenTable(kind: OpeningScheduleKind): OpeningTableLayout {
  return {
    kind,
    title: kind === 'door' ? 'جدول الأبواب' : 'جدول النوافذ',
    emptyMessage: kind === 'door' ? 'لا توجد أبواب مسجّلة' : 'لا توجد نوافذ مسجّلة',
    visible: false,
    isEmpty: true,
    itemCount: 0,
    totalQuantity: 0,
    groupsCount: 0,
    totalColumns: 0,
    rowCount: 0,
    naturalRowCount: 0,
    emptyFillerCells: 0,
    xMm: 0,
    widthMm: 0,
    heightMm: 0,
    groupWidthMm: 0,
    groups: [],
  };
}

interface CandidateEval {
  maxRows: number;
  dGroups: number;
  wGroups: number;
  dRows: number;
  wRows: number;
  dWidthMm: number;
  wWidthMm: number;
  minGroupWMm: number;
  titleHeightMm: number;
  colHeaderHeightMm: number;
  rowHeightMm: number;
  dHeightMm: number;
  wHeightMm: number;
  totalHeightMm: number;
  titleFontMm: number;
  colFontMm: number;
  cellFontMm: number;
  gapMm: number;
}

function evaluateBand(
  doors: OpeningScheduleItem[],
  windows: OpeningScheduleItem[],
  showDoors: boolean,
  showWindows: boolean,
  availWidthMm: number,
  sheetSize: OpeningScheduleSheetSize,
  opts: Required<OpeningScheduleOptions>,
  maxRows: number,
  isFullPage: boolean
): CandidateEval {
  const isA3 = sheetSize === 'A3';
  const bothVisible = showDoors && showWindows;
  const gapMm = bothVisible ? (isFullPage ? (isA3 ? 5 : 4) : isA3 ? 3.5 : 2.6) : 0;

  const dGroups = !showDoors ? 0 : doors.length === 0 ? 1 : Math.max(1, Math.ceil(doors.length / maxRows));
  const wGroups = !showWindows ? 0 : windows.length === 0 ? 1 : Math.max(1, Math.ceil(windows.length / maxRows));

  const dNaturalRows =
    !showDoors || doors.length === 0
      ? 0
      : opts.fillMode === 'balanced'
        ? Math.ceil(doors.length / dGroups)
        : Math.min(maxRows, doors.length);
  const wNaturalRows =
    !showWindows || windows.length === 0
      ? 0
      : opts.fillMode === 'balanced'
        ? Math.ceil(windows.length / wGroups)
        : Math.min(maxRows, windows.length);

  const dRows =
    opts.alignTableHeights && dNaturalRows > 0 && wNaturalRows > 0
      ? Math.max(dNaturalRows, wNaturalRows)
      : dNaturalRows;
  const wRows =
    opts.alignTableHeights && dNaturalRows > 0 && wNaturalRows > 0
      ? Math.max(dNaturalRows, wNaturalRows)
      : wNaturalRows;

  // Compact weight for an empty placeholder table so the populated table retains ample space.
  const emptyWeight = 0.65;
  const dWeight = !showDoors ? 0 : doors.length === 0 ? emptyWeight : dGroups;
  const wWeight = !showWindows ? 0 : windows.length === 0 ? emptyWeight : wGroups;
  const totalWeight = Math.max(0.01, dWeight + wWeight);

  let dWidthMm = 0;
  let wWidthMm = 0;
  if (bothVisible) {
    const usableW = Math.max(40, availWidthMm - gapMm);
    dWidthMm = usableW * (dWeight / totalWeight);
    wWidthMm = usableW - dWidthMm;
  } else if (showDoors) {
    const soloGroups = doors.length === 0 ? 1 : dGroups;
    const desired = doors.length === 0
      ? Math.min(availWidthMm, isA3 ? 110 : 88)
      : Math.max(availWidthMm * 0.52, soloGroups * (isA3 ? 120 : 96));
    dWidthMm = Math.min(availWidthMm, desired);
  } else if (showWindows) {
    const soloGroups = windows.length === 0 ? 1 : wGroups;
    const desired = windows.length === 0
      ? Math.min(availWidthMm, isA3 ? 110 : 88)
      : Math.max(availWidthMm * 0.52, soloGroups * (isA3 ? 120 : 96));
    wWidthMm = Math.min(availWidthMm, desired);
  }

  const nonEmptyGroupWidths: number[] = [];
  if (showDoors && doors.length > 0) nonEmptyGroupWidths.push(dWidthMm / dGroups);
  if (showWindows && windows.length > 0) nonEmptyGroupWidths.push(wWidthMm / wGroups);
  const minGroupWMm = nonEmptyGroupWidths.length > 0 ? Math.min(...nonEmptyGroupWidths) : availWidthMm;

  const titleHeightMm = isFullPage ? (isA3 ? 7.2 : 6.0) : isA3 ? 5.4 : 4.6;
  const colHeaderHeightMm = isFullPage ? (isA3 ? 5.6 : 4.8) : isA3 ? 4.4 : 3.8;
  const rowHeightMm = isFullPage ? (isA3 ? 6.0 : 5.0) : isA3 ? 4.15 : 3.6;

  const emptyBodyH = rowHeightMm * 1.45;
  let dHeightMm = !showDoors
    ? 0
    : doors.length === 0
      ? titleHeightMm + emptyBodyH
      : titleHeightMm + colHeaderHeightMm + dRows * rowHeightMm;
  let wHeightMm = !showWindows
    ? 0
    : windows.length === 0
      ? titleHeightMm + emptyBodyH
      : titleHeightMm + colHeaderHeightMm + wRows * rowHeightMm;

  if (opts.alignTableHeights && bothVisible) {
    const alignedH = Math.max(dHeightMm, wHeightMm);
    dHeightMm = alignedH;
    wHeightMm = alignedH;
  }

  const totalHeightMm = Math.max(dHeightMm, wHeightMm);

  const comfortW = isA3 ? 80 : 64;
  const fontScale = minGroupWMm < comfortW ? Math.max(0.72, minGroupWMm / comfortW) : 1;
  const baseTitleFont = isFullPage ? (isA3 ? 3.15 : 2.55) : isA3 ? 2.45 : 2.05;
  const baseColFont = isFullPage ? (isA3 ? 2.1 : 1.75) : isA3 ? 1.8 : 1.5;
  const baseCellFont = isFullPage ? (isA3 ? 2.05 : 1.7) : isA3 ? 1.75 : 1.45;

  return {
    maxRows,
    dGroups,
    wGroups,
    dRows,
    wRows,
    dWidthMm,
    wWidthMm,
    minGroupWMm,
    titleHeightMm,
    colHeaderHeightMm,
    rowHeightMm,
    dHeightMm,
    wHeightMm,
    totalHeightMm,
    titleFontMm: Math.round(baseTitleFont * 100) / 100,
    colFontMm: Math.round(baseColFont * fontScale * 100) / 100,
    cellFontMm: Math.round(baseCellFont * fontScale * 100) / 100,
    gapMm,
  };
}

function finalizeLayout(
  doors: OpeningScheduleItem[],
  windows: OpeningScheduleItem[],
  showDoors: boolean,
  showWindows: boolean,
  availWidthMm: number,
  opts: Required<OpeningScheduleOptions>,
  ev: CandidateEval,
  useSeparatePage: boolean
): OpeningSchedulesBandLayout {
  const buildTable = (
    kind: OpeningScheduleKind,
    items: OpeningScheduleItem[],
    visible: boolean,
    groupsCount: number,
    rowCount: number,
    xMm: number,
    widthMm: number,
    heightMm: number
  ): OpeningTableLayout => {
    if (!visible) return makeHiddenTable(kind);
    const title = kind === 'door' ? 'جدول الأبواب' : 'جدول النوافذ';
    const emptyMessage = kind === 'door' ? 'لا توجد أبواب مسجّلة' : 'لا توجد نوافذ مسجّلة';
    const totalQuantity = items.reduce((sum, it) => sum + it.count, 0);

    if (items.length === 0) {
      return {
        kind,
        title,
        emptyMessage,
        visible: true,
        isEmpty: true,
        itemCount: 0,
        totalQuantity: 0,
        groupsCount: 1,
        totalColumns: 1,
        rowCount: 0,
        naturalRowCount: 0,
        emptyFillerCells: 0,
        xMm,
        widthMm,
        heightMm,
        groupWidthMm: widthMm,
        groups: [],
      };
    }

    const { groups: distributed, naturalRowCount } = distributeItemsIntoGroups(
      items,
      groupsCount,
      opts.fillMode,
      ev.maxRows,
      rowCount
    );
    const groupWidthMm = widthMm / groupsCount;
    const groups: OpeningScheduleGroupLayout[] = [];
    let emptyFillerCells = 0;

    for (let g = 0; g < groupsCount; g++) {
      // Group 0 sits on the right edge of the table (RTL flow).
      const groupRight = xMm + widthMm - g * groupWidthMm;
      const groupX = g === groupsCount - 1 ? xMm : groupRight - groupWidthMm;
      const actualW = groupRight - groupX;
      const rows = distributed[g];
      for (const cell of rows) {
        if (cell === null) emptyFillerCells++;
      }
      groups.push({
        groupIndex: g,
        xMm: groupX,
        widthMm: actualW,
        columns: buildColumnBoxes(groupX, actualW),
        rows,
      });
    }

    return {
      kind,
      title,
      emptyMessage,
      visible: true,
      isEmpty: false,
      itemCount: items.length,
      totalQuantity,
      groupsCount,
      totalColumns: groupsCount * OPENING_GROUP_COLUMNS.length,
      rowCount,
      naturalRowCount,
      emptyFillerCells,
      xMm,
      widthMm,
      heightMm,
      groupWidthMm,
      groups,
    };
  };

  // RTL placement: Doors table anchored on the RIGHT, Windows table anchored on the LEFT.
  const doorsX = availWidthMm - ev.dWidthMm;
  const windowsX = 0;

  return {
    visible: showDoors || showWindows,
    useSeparatePage,
    options: opts,
    resolvedMaxRowsPerGroup: ev.maxRows,
    availWidthMm,
    totalHeightMm: ev.totalHeightMm,
    gapMm: ev.gapMm,
    titleHeightMm: ev.titleHeightMm,
    colHeaderHeightMm: ev.colHeaderHeightMm,
    rowHeightMm: ev.rowHeightMm,
    titleFontMm: ev.titleFontMm,
    colFontMm: ev.colFontMm,
    cellFontMm: ev.cellFontMm,
    doors: buildTable('door', doors, showDoors, ev.dGroups, ev.dRows, doorsX, ev.dWidthMm, ev.dHeightMm),
    windows: buildTable(
      'window',
      windows,
      showWindows,
      ev.wGroups,
      ev.wRows,
      windowsX,
      ev.wWidthMm,
      ev.wHeightMm
    ),
  };
}

export function computeOpeningSchedulesLayout(
  doors: OpeningScheduleItem[],
  windows: OpeningScheduleItem[],
  params: ComputeOpeningSchedulesParams
): OpeningSchedulesBandLayout {
  const opts: Required<OpeningScheduleOptions> = {
    fillMode: params.options?.fillMode ?? DEFAULT_OPENING_SCHEDULE_OPTIONS.fillMode,
    maxRowsPerGroup: params.options?.maxRowsPerGroup ?? DEFAULT_OPENING_SCHEDULE_OPTIONS.maxRowsPerGroup,
    alignTableHeights: params.options?.alignTableHeights ?? DEFAULT_OPENING_SCHEDULE_OPTIONS.alignTableHeights,
    hideEmptyTables: params.options?.hideEmptyTables ?? DEFAULT_OPENING_SCHEDULE_OPTIONS.hideEmptyTables,
  };

  const showDoors = doors.length > 0 || !opts.hideEmptyTables;
  const showWindows = windows.length > 0 || !opts.hideEmptyTables;
  const isA3 = params.sheetSize === 'A3';

  if (!showDoors && !showWindows) {
    return {
      visible: false,
      useSeparatePage: false,
      options: opts,
      resolvedMaxRowsPerGroup: typeof opts.maxRowsPerGroup === 'number' ? opts.maxRowsPerGroup : 4,
      availWidthMm: params.availWidthMm,
      totalHeightMm: 0,
      gapMm: 0,
      titleHeightMm: 0,
      colHeaderHeightMm: 0,
      rowHeightMm: 0,
      titleFontMm: 0,
      colFontMm: 0,
      cellFontMm: 0,
      doors: makeHiddenTable('door'),
      windows: makeHiddenTable('window'),
    };
  }

  const minGroupWMm = isA3 ? 64 : 52;
  const comfortGroupWMm = isA3 ? 82 : 66;
  const minCellFontMm = isA3 ? 1.5 : 1.3;
  const totalTypes = doors.length + windows.length;
  const maxInlineTypes = isA3 ? 24 : 18;

  const isValidInline = (ev: CandidateEval): boolean =>
    ev.minGroupWMm >= minGroupWMm &&
    ev.totalHeightMm <= params.maxInlineHeightMm &&
    ev.cellFontMm >= minCellFontMm;

  let chosenInline: CandidateEval | null = null;

  if (!params.forceSeparatePage && totalTypes <= maxInlineTypes) {
    const userMax = opts.maxRowsPerGroup;
    if (typeof userMax === 'number') {
      // Honor explicit user maxRowsPerGroup first; only step up if width overflows before going to page 2.
      const primary = evaluateBand(
        doors,
        windows,
        showDoors,
        showWindows,
        params.availWidthMm,
        params.sheetSize,
        opts,
        userMax,
        false
      );
      if (isValidInline(primary)) {
        chosenInline = primary;
      }
    } else {
      // Auto mode: start at 4 rows per group (matches 1-4 -> 1 grp, 6 -> 4+2, 8 -> 4+4).
      // Only increase to 5 or 6 when keeping 4 rows makes columns cramped (e.g. 12+12 -> 6+6 each).
      const candidates = [4, 5, 6].map((mr) =>
        evaluateBand(doors, windows, showDoors, showWindows, params.availWidthMm, params.sheetSize, opts, mr, false)
      );
      const valid = candidates.filter(isValidInline);
      if (valid.length > 0) {
        const comfortable = valid.find((c) => c.minGroupWMm >= comfortGroupWMm);
        chosenInline = comfortable ?? valid.reduce((best, cur) => (cur.minGroupWMm > best.minGroupWMm ? cur : best));
      }
    }
  }

  if (chosenInline) {
    return finalizeLayout(doors, windows, showDoors, showWindows, params.availWidthMm, opts, chosenInline, false);
  }

  // Overflow to dedicated 2nd landscape page (2/2) with expanded vertical capacity.
  const fpW = params.fullPageWidthMm ?? params.availWidthMm;
  const fpH = params.fullPageHeightMm ?? (isA3 ? 226 : 154);
  const probe = evaluateBand(doors, windows, showDoors, showWindows, fpW, params.sheetSize, opts, 12, true);
  const capacityRows = Math.max(
    6,
    Math.floor((fpH - probe.titleHeightMm - probe.colHeaderHeightMm - 4) / probe.rowHeightMm)
  );
  // Pick a clean maxRows that fits comfortably on page 2 while keeping group widths wide & readable.
  const pageMaxRows = Math.min(capacityRows, Math.max(12, capacityRows));
  const fullEval = evaluateBand(doors, windows, showDoors, showWindows, fpW, params.sheetSize, opts, pageMaxRows, true);

  return finalizeLayout(doors, windows, showDoors, showWindows, fpW, opts, fullEval, true);
}

export function getOpeningCellText(item: OpeningScheduleItem, key: OpeningColumnKey, asciiDims = false): string {
  switch (key) {
    case 'code':
      return item.code;
    case 'dims':
      return asciiDims ? item.dimsAscii : item.dimsLabel;
    case 'material':
      return item.material;
    case 'type':
      return item.typeLabel;
    case 'count':
      return String(item.count);
  }
}

export function getOpeningScheduleSummaryLabel(table: OpeningTableLayout): string {
  const name = table.kind === 'door' ? 'الأبواب' : 'النوافذ';
  if (!table.visible) return `${name}: مخفي`;
  if (table.isEmpty) return `${name}: لا يوجد`;
  return `${name}: ${table.itemCount} ${table.itemCount === 1 ? 'نوع' : 'أنواع'} (${table.totalColumns} ${
    table.totalColumns === 1 ? 'عمود' : 'أعمدة'
  } · ${table.groupsCount}×${table.rowCount})`;
}
