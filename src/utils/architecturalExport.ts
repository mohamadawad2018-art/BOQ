/**
 * AutoCAD-grade 100% offline architectural A3 / A4 Landscape sheet export engine:
 * - Pure vector SVG (`buildArchitecturalSheetSvg` / `exportArchitecturalSheetToSvg`)
 * - High-DPI crisp direct HTML5 Canvas PNG (`exportArchitecturalSheetToPng`)
 *   (Direct canvas rendering avoids SVG-to-image foreignObject/Arabic shaping quirks
 *    on Android WebView & iOS Safari, while staying safely under iOS Safari's 16 MP limit.)
 * - Real exact-dimension A3/A4 PDF-1.4 binary (`buildSimplePdfFromJpeg` / `exportArchitecturalSheetToPdf`)
 *   with zero external dependencies and exact byte-offset xref table.
 *
 * Plot styles (CTB):
 * - 'arch_bw' (default): White paper, crisp black/grayscale drafting weights, ANSI31 hatch.
 * - 'color_print': White paper, print-safe dark slate/navy/umber architectural colors (zero neon).
 * - 'dark_cad': Classic dark CAD drafting sheet with balanced muted contrast.
 */

import type { Floor } from '../types/boq';
import type { SolvedAutoLayout } from '../types/autoLayout';
import type { CadFloorPlan } from '../types/cad';
import {
  buildArchitecturalPlanGeometry,
  type ArchChainDimension,
  type ArchitecturalPlanGeometry,
  type ArchManualMeasurement,
  type Bounds2,
  type Pt2,
} from './architecturalGeometry';
import {
  computePlanBounds,
  computeWallJoinGeometry,
  createEmptyCadFloorPlan,
  formatFloorMatchLabel,
  getColumnCorners,
  getFloorHeight,
  getWallOpeningSegments,
  wallLength,
} from './cadGeometry';
import { solveAutoLayout } from './wallMergeEngine';
import { downloadBlobOffline, sanitizeDownloadFilename } from './mobileDownload';
import {
  computeOpeningSchedulesLayout,
  extractOpeningScheduleItems,
  getOpeningCellText,
  type OpeningScheduleOptions,
  type OpeningSchedulesBandLayout,
  type OpeningTableLayout,
} from './openingSchedules';

export type ArchitecturalPlotStyle = 'arch_bw' | 'color_print' | 'dark_cad';
export type ArchitecturalSheetSize = 'A3' | 'A4';
export type ArchitecturalScaleMode = 'auto' | 50 | 100 | 200;
export type ArchitecturalExportSource = 'auto' | 'manual' | 'combined';

export interface ArchitecturalSheetOptions {
  projectName: string;
  buildingName: string;
  floor: Floor;
  source: ArchitecturalExportSource;
  plotStyle?: ArchitecturalPlotStyle;
  sheetSize?: ArchitecturalSheetSize;
  scaleMode?: ArchitecturalScaleMode;
  includePinnedMeasurements?: boolean;
  includeSanitaryFixtures?: boolean;
  includeRoomSchedule?: boolean;
  includeOpeningSchedules?: boolean;
  openingScheduleOptions?: OpeningScheduleOptions;
  ownerSignature?: string;
}

export interface SheetPalette {
  paperBg: string;
  planBg: string;
  borderOuter: string;
  borderInner: string;
  titleBg: string;
  titleHeaderBg: string;
  titleRule: string;
  mainWallStroke: string;
  mainWallFill: string;
  mainWallHatch: string;
  subWallStroke: string;
  subWallFill: string;
  subWallHatch: string;
  wetZoneFill: string;
  openingCutFill: string;
  doorStroke: string;
  doorLeafFill: string;
  doorAlumStroke: string;
  windowStroke: string;
  windowGlassStroke: string;
  fixtureStroke: string;
  fixtureFill: string;
  dimStroke: string;
  dimText: string;
  dimManualStroke: string;
  dimManualText: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  textHalo: string;
  accent: string;
  columnFill: string;
  columnStroke: string;
  sketchStroke: string;
}

export function getSheetPalette(style: ArchitecturalPlotStyle): SheetPalette {
  if (style === 'color_print') {
    return {
      paperBg: '#ffffff',
      planBg: '#ffffff',
      borderOuter: '#0f172a',
      borderInner: '#334155',
      titleBg: '#f8fafc',
      titleHeaderBg: '#e2e8f0',
      titleRule: '#475569',
      mainWallStroke: '#0f172a',
      mainWallFill: '#d1d5db',
      mainWallHatch: '#64748b',
      subWallStroke: '#1e293b',
      subWallFill: '#e5e7eb',
      subWallHatch: '#94a3b8',
      wetZoneFill: '#f1f5f9',
      openingCutFill: '#ffffff',
      doorStroke: '#5c3a21', // muted architectural umber
      doorLeafFill: '#f5efe6',
      doorAlumStroke: '#334155',
      windowStroke: '#1e3a5f', // muted dark architectural navy
      windowGlassStroke: '#0f4c75',
      fixtureStroke: '#475569',
      fixtureFill: '#ffffff',
      dimStroke: '#2b3e50',
      dimText: '#1e293b',
      dimManualStroke: '#0f4c75',
      dimManualText: '#0f4c75',
      textPrimary: '#0f172a',
      textSecondary: '#1e293b',
      textMuted: '#475569',
      textHalo: '#ffffff',
      accent: '#0f4c75',
      columnFill: '#334155',
      columnStroke: '#0f172a',
      sketchStroke: '#475569',
    };
  }
  if (style === 'dark_cad') {
    return {
      paperBg: '#0b0f19',
      planBg: '#0e1422',
      borderOuter: '#cbd5e1',
      borderInner: '#64748b',
      titleBg: '#111827',
      titleHeaderBg: '#1e293b',
      titleRule: '#475569',
      mainWallStroke: '#f8fafc',
      mainWallFill: '#334155',
      mainWallHatch: '#64748b',
      subWallStroke: '#cbd5e1',
      subWallFill: '#1e293b',
      subWallHatch: '#475569',
      wetZoneFill: '#132238',
      openingCutFill: '#0e1422',
      doorStroke: '#e2b77b',
      doorLeafFill: '#1e293b',
      doorAlumStroke: '#94a3b8',
      windowStroke: '#7dd3fc',
      windowGlassStroke: '#38bdf8',
      fixtureStroke: '#94a3b8',
      fixtureFill: '#0e1422',
      dimStroke: '#94a3b8',
      dimText: '#e2e8f0',
      dimManualStroke: '#fbbf24',
      dimManualText: '#fde68a',
      textPrimary: '#f8fafc',
      textSecondary: '#cbd5e1',
      textMuted: '#94a3b8',
      textHalo: '#0e1422',
      accent: '#34d399',
      columnFill: '#64748b',
      columnStroke: '#f8fafc',
      sketchStroke: '#94a3b8',
    };
  }
  // Default: 'arch_bw' — crisp architectural black/white & grayscale printing
  return {
    paperBg: '#ffffff',
    planBg: '#ffffff',
    borderOuter: '#111111',
    borderInner: '#333333',
    titleBg: '#f9f9f9',
    titleHeaderBg: '#ececec',
    titleRule: '#444444',
    mainWallStroke: '#111111',
    mainWallFill: '#d9d9d9',
    mainWallHatch: '#7a7a7a',
    subWallStroke: '#222222',
    subWallFill: '#eaeaea',
    subWallHatch: '#9e9e9e',
    wetZoneFill: '#f5f5f5',
    openingCutFill: '#ffffff',
    doorStroke: '#1f2937',
    doorLeafFill: '#ffffff',
    doorAlumStroke: '#374151',
    windowStroke: '#1f2937',
    windowGlassStroke: '#4b5563',
    fixtureStroke: '#525252',
    fixtureFill: '#ffffff',
    dimStroke: '#334155',
    dimText: '#1e293b',
    dimManualStroke: '#2b3e50',
    dimManualText: '#111827',
    textPrimary: '#111111',
    textSecondary: '#262626',
    textMuted: '#525252',
    textHalo: '#ffffff',
    accent: '#1f2937',
    columnFill: '#404040',
    columnStroke: '#111111',
    sketchStroke: '#525252',
  };
}

const SHEET_FONT_AR = '"Cairo", "Tajawal", "Noto Sans Arabic", "Segoe UI", Tahoma, Arial, sans-serif';
const SHEET_FONT_NUM = '"Cairo", "Segoe UI", Tahoma, Arial, sans-serif';

export interface RoomScheduleRow {
  index: number;
  name: string;
  dims: string;
  area: string;
  openings: string;
}

interface PreparedSheet {
  widthMm: number;
  heightMm: number;
  marginMm: number;
  innerPadMm: number;
  /** Plan viewport box inside sheet (mm). */
  planBox: { x: number; y: number; w: number; h: number };
  /** Bottom RTL Title Block box (mm). */
  titleBox: { x: number; y: number; w: number; h: number };
  /** Optional Room Schedule panel box inside bottom-left or left of title block (mm). */
  scheduleBox: { x: number; y: number; w: number; h: number } | null;
  /** Optional inline Doors/Windows schedules band directly above titleBox (mm). */
  openingBandBox: { x: number; y: number; w: number; h: number } | null;
  /** Computed dynamic layout for Doors & Windows schedules (shared across SVG/PNG/PDF). */
  openingLayout: OpeningSchedulesBandLayout;
  /** Pixels/mm multiplier: 1 meter in world = `mmPerMeter` mm on sheet. */
  mmPerMeter: number;
  /** Display scale denominator (e.g. 50 -> 1:50, 100 -> 1:100, or rounded auto). */
  scaleDenom: number;
  isExactScale: boolean;
  /** World-to-sheet transform (in mm, Y-down). */
  worldOriginX: number;
  worldOriginY: number;
  autoGeom: ArchitecturalPlanGeometry | null;
  autoOffsetM: { x: number; y: number };
  manualPlan: CadFloorPlan | null;
  manualBounds: Bounds2 | null;
  manualOffsetM: { x: number; y: number };
  solved: SolvedAutoLayout;
  scheduleRows: RoomScheduleRow[];
  totalNetAreaM2: number;
  mergedLen15: number;
  mergedLen10: number;
  mergedLenOther: number;
  dateStr: string;
  floorHeightStr: string;
  matchLabel: string;
  sourceLabelAr: string;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function f2(n: number): string {
  return Number.isFinite(n) ? (Math.round(n * 100) / 100).toString() : '0';
}

function f3(n: number): string {
  return Number.isFinite(n) ? (Math.round(n * 1000) / 1000).toString() : '0';
}

function formatDateIso(): string {
  try {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  } catch {
    return '';
  }
}

function manualPlanHasGeometry(plan: CadFloorPlan | null): boolean {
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

function prepareSheet(options: ArchitecturalSheetOptions): PreparedSheet {
  const {
    floor,
    source,
    sheetSize = 'A3',
    scaleMode = 'auto',
    includePinnedMeasurements = true,
    includeSanitaryFixtures = true,
    includeRoomSchedule = true,
    includeOpeningSchedules = true,
    openingScheduleOptions,
  } = options;

  const isA3 = sheetSize === 'A3';
  const widthMm = isA3 ? 420 : 297;
  const heightMm = isA3 ? 297 : 210;
  const marginMm = isA3 ? 8 : 6;
  const innerPadMm = 2.2;
  const frameX = marginMm + innerPadMm;
  const frameY = marginMm + innerPadMm;
  const frameW = widthMm - 2 * frameX;
  const frameH = heightMm - 2 * frameY;

  const solved = solveAutoLayout(floor, floor.autoLayout);
  const wantAuto = source === 'auto' || source === 'combined';
  const wantManual = source === 'manual' || source === 'combined';

  const autoGeom = wantAuto
    ? buildArchitecturalPlanGeometry(solved, {
        pinnedMeasurements: floor.autoLayout?.pinnedMeasurements ?? [],
        includePinnedMeasurements,
        includeSanitaryFixtures,
        includeChainDimensions: true,
        includeHatch: true,
      })
    : null;

  const rawManual = wantManual ? (floor.cadPlan ?? createEmptyCadFloorPlan()) : null;
  const manualBoundsRaw = rawManual && manualPlanHasGeometry(rawManual) ? computePlanBounds(rawManual) : null;
  const manualPlan = manualBoundsRaw ? rawManual : null;
  // Convert manual CAD Y-up bounds into Y-down bounds for unified sheet mapping
  const manualBounds: Bounds2 | null = manualBoundsRaw
    ? {
        minX: manualBoundsRaw.minX,
        minY: -manualBoundsRaw.maxY,
        maxX: manualBoundsRaw.maxX,
        maxY: -manualBoundsRaw.minY,
      }
    : null;

  // Room schedule rows
  const scheduleRows: RoomScheduleRow[] = [];
  if (autoGeom) {
    solved.rooms.forEach((r, idx) => {
      const dCount = r.catalog.doorCount;
      const wCount = r.catalog.windowCount;
      scheduleRows.push({
        index: idx + 1,
        name: r.catalog.displayName,
        dims: r.catalog.isAreaPerimeter ? 'مساحة/محيط' : `${r.w.toFixed(2)}×${r.h.toFixed(2)}`,
        area: r.netArea.toFixed(2),
        openings: `${dCount}D / ${wCount}W`,
      });
    });
  } else if (manualPlan) {
    manualPlan.rooms.forEach((r, idx) => {
      scheduleRows.push({
        index: idx + 1,
        name: r.label || r.code,
        dims: `P=${(r.perimeter ?? 0).toFixed(1)}`,
        area: r.area.toFixed(2),
        openings: '-',
      });
    });
  }

  // Bottom Title Block (spans full width in RTL) + optional inline Doors/Windows band + left-side Room Schedule
  const titleH = isA3 ? 34 : 27;
  const page2HeaderH = isA3 ? 16 : 13;
  const page2FooterH = isA3 ? 18 : 15;
  const openingItems = includeOpeningSchedules
    ? extractOpeningScheduleItems(floor, source, solved)
    : { doors: [], windows: [] };
  const openingLayout = computeOpeningSchedulesLayout(openingItems.doors, openingItems.windows, {
    availWidthMm: frameW,
    maxInlineHeightMm: isA3 ? 58 : 44,
    sheetSize,
    options: includeOpeningSchedules
      ? openingScheduleOptions
      : { ...openingScheduleOptions, hideEmptyTables: true },
    fullPageWidthMm: frameW,
    fullPageHeightMm: Math.max(80, frameH - page2HeaderH - page2FooterH - 6),
  });

  const openingBandGap = 2;
  const inlineOpeningH =
    openingLayout.visible && !openingLayout.useSeparatePage ? openingLayout.totalHeightMm : 0;
  const bodyBottomReserve = titleH + 2 + (inlineOpeningH > 0 ? inlineOpeningH + openingBandGap : 0);
  const bodyH = Math.max(60, frameH - bodyBottomReserve);

  // On A4, show schedule on the left column only if there are <= 8 rooms so plan stays roomy
  const showSideSchedule = includeRoomSchedule && scheduleRows.length > 0 && (isA3 || scheduleRows.length <= 8);
  const scheduleW = showSideSchedule ? (isA3 ? 96 : 74) : 0;

  const scheduleBox = showSideSchedule
    ? {
        x: frameX,
        y: frameY,
        w: scheduleW,
        h: bodyH,
      }
    : null;

  const titleBox = {
    x: frameX,
    y: frameY + frameH - titleH,
    w: frameW,
    h: titleH,
  };

  const openingBandBox =
    inlineOpeningH > 0
      ? {
          x: frameX,
          y: titleBox.y - openingBandGap - inlineOpeningH,
          w: frameW,
          h: inlineOpeningH,
        }
      : null;

  const planBox = {
    x: frameX + (scheduleBox ? scheduleBox.w + 2.5 : 0),
    y: frameY,
    w: frameW - (scheduleBox ? scheduleBox.w + 2.5 : 0),
    h: bodyH,
  };

  // Compute combined world bounds (in Y-down meters)
  let manualOffsetM = { x: 0, y: 0 };
  let autoOffsetM = { x: 0, y: 0 };
  let worldBounds: Bounds2 = { minX: 0, minY: 0, maxX: 10, maxY: 8 };

  if (autoGeom && manualBounds) {
    const gap = 3.2;
    autoOffsetM = { x: 0, y: 0 };
    manualOffsetM = {
      x: autoGeom.totalBounds.maxX + gap - manualBounds.minX,
      y: autoGeom.totalBounds.minY - manualBounds.minY,
    };
    worldBounds = {
      minX: Math.min(autoGeom.totalBounds.minX, manualBounds.minX + manualOffsetM.x),
      minY: Math.min(autoGeom.totalBounds.minY, manualBounds.minY + manualOffsetM.y),
      maxX: Math.max(autoGeom.totalBounds.maxX, manualBounds.maxX + manualOffsetM.x),
      maxY: Math.max(autoGeom.totalBounds.maxY, manualBounds.maxY + manualOffsetM.y),
    };
  } else if (autoGeom) {
    worldBounds = { ...autoGeom.totalBounds };
  } else if (manualBounds) {
    worldBounds = { ...manualBounds };
  }

  const spanW = Math.max(1.5, worldBounds.maxX - worldBounds.minX);
  const spanH = Math.max(1.5, worldBounds.maxY - worldBounds.minY);
  const padMm = isA3 ? 16 : 11;
  // Reserve slight bottom room inside planBox for graphic scale bar
  const bottomReserveMm = isA3 ? 14 : 11;
  const availW = Math.max(40, planBox.w - padMm * 2);
  const availH = Math.max(40, planBox.h - padMm * 2 - bottomReserveMm);

  const fitMmPerM = Math.min(availW / spanW, availH / spanH);
  let mmPerMeter = fitMmPerM;
  let scaleDenom = Math.max(10, Math.round(1000 / Math.max(0.5, mmPerMeter)));
  let isExactScale = false;

  if (scaleMode === 50 || scaleMode === 100 || scaleMode === 200) {
    const requestedMmPerM = 1000 / scaleMode;
    if (requestedMmPerM <= fitMmPerM * 1.04) {
      mmPerMeter = requestedMmPerM;
      scaleDenom = scaleMode;
      isExactScale = true;
    } else {
      // Scale slightly exceeds sheet — fit cleanly while noting exact fitted scale
      mmPerMeter = fitMmPerM;
      scaleDenom = Math.max(scaleMode, Math.ceil(1000 / Math.max(0.5, mmPerMeter) / 5) * 5);
    }
  } else {
    // Round auto scale cleanly to readable architectural ratios when close
    const nice = [20, 25, 40, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500];
    const rawDenom = 1000 / Math.max(0.5, fitMmPerM);
    const chosen = nice.find((n) => n >= rawDenom) ?? Math.ceil(rawDenom / 50) * 50;
    mmPerMeter = 1000 / chosen;
    scaleDenom = chosen;
    isExactScale = true;
  }

  const drawnW = spanW * mmPerMeter;
  const drawnH = spanH * mmPerMeter;
  const worldOriginX = planBox.x + (planBox.w - drawnW) / 2 - worldBounds.minX * mmPerMeter;
  const worldOriginY = planBox.y + (planBox.h - bottomReserveMm - drawnH) / 2 - worldBounds.minY * mmPerMeter;

  const totalNetAreaM2 = autoGeom
    ? solved.boq.netFloorArea
    : manualPlan
      ? manualPlan.rooms.reduce((s, r) => s + r.area, 0)
      : 0;
  const mergedLen15 = autoGeom ? solved.boq.afterMerge.linear15 : 0;
  const mergedLen10 = autoGeom ? solved.boq.afterMerge.linear10 : 0;
  const mergedLenOther = autoGeom
    ? solved.boq.afterMerge.linear20 + solved.boq.afterMerge.linearOther
    : manualPlan
      ? manualPlan.walls.reduce((s, w) => s + wallLength(w), 0)
      : 0;

  const sourceLabelAr =
    source === 'auto' ? 'تخطيط تلقائي' : source === 'combined' ? 'تلقائي + يدوي' : 'رسم يدوي';

  return {
    widthMm,
    heightMm,
    marginMm,
    innerPadMm,
    planBox,
    titleBox,
    scheduleBox,
    openingBandBox,
    openingLayout,
    mmPerMeter,
    scaleDenom,
    isExactScale,
    worldOriginX,
    worldOriginY,
    autoGeom,
    autoOffsetM,
    manualPlan,
    manualBounds,
    manualOffsetM,
    solved,
    scheduleRows,
    totalNetAreaM2: Math.round(totalNetAreaM2 * 100) / 100,
    mergedLen15: Math.round(mergedLen15 * 100) / 100,
    mergedLen10: Math.round(mergedLen10 * 100) / 100,
    mergedLenOther: Math.round(mergedLenOther * 100) / 100,
    dateStr: formatDateIso(),
    floorHeightStr: `${getFloorHeight(floor).toFixed(2)} m`,
    matchLabel: formatFloorMatchLabel(floor),
    sourceLabelAr,
  };
}

function chooseGraphicScaleMeters(mmPerMeter: number, maxBarMm: number): number {
  const candidates = [1, 2, 4, 5, 10, 20, 25, 50];
  let best = 2;
  for (const c of candidates) {
    const mm = c * mmPerMeter;
    if (mm <= maxBarMm && mm >= 18) best = c;
  }
  return best;
}

function computeSvgArcPath(hx: number, hy: number, lx: number, ly: number, tx: number, ty: number): string {
  const r = Math.hypot(lx - hx, ly - hy);
  if (r < 0.05) return '';
  const cross = (lx - hx) * (ty - hy) - (ly - hy) * (tx - hx);
  // In SVG Y-down, sweep=1 is clockwise (positive cross product)
  const sweep = cross >= 0 ? 1 : 0;
  return `M ${f2(lx)} ${f2(ly)} A ${f2(r)} ${f2(r)} 0 0 ${sweep} ${f2(tx)} ${f2(ty)}`;
}

function polygonToSvgPath(pts: Pt2[], tx: (x: number) => number, ty: (y: number) => number): string {
  if (pts.length < 2) return '';
  let d = `M ${f2(tx(pts[0].x))} ${f2(ty(pts[0].y))}`;
  for (let i = 1; i < pts.length; i++) {
    d += ` L ${f2(tx(pts[i].x))} ${f2(ty(pts[i].y))}`;
  }
  return `${d} Z`;
}

function fitCellText(text: string, colWidthMm: number, fontMm: number, isNumeric: boolean): string {
  const charFactor = isNumeric ? 0.56 : 0.62;
  const maxChars = Math.max(3, Math.floor((colWidthMm - 1.4) / Math.max(0.8, fontMm * charFactor)));
  if (text.length <= maxChars) return text;
  return `${text.slice(0, Math.max(2, maxChars - 1))}…`;
}

function renderOpeningTableSvg(
  table: OpeningTableLayout,
  layout: OpeningSchedulesBandLayout,
  ox: number,
  oy: number,
  pal: SheetPalette
): string {
  if (!table.visible) return '';
  const tx = ox + table.xMm;
  const ty = oy;
  const tw = table.widthMm;
  const th = table.heightMm;
  const titleH = layout.titleHeightMm;
  const colH = layout.colHeaderHeightMm;
  const rowH = layout.rowHeightMm;
  const out: string[] = [];

  out.push(
    `<g id="opening-schedule-${table.kind}">`,
    `<rect x="${f2(tx)}" y="${f2(ty)}" width="${f2(tw)}" height="${f2(th)}" fill="${pal.paperBg}" stroke="none"/>`,
    `<rect x="${f2(tx)}" y="${f2(ty)}" width="${f2(tw)}" height="${f2(titleH)}" fill="${pal.titleHeaderBg}" stroke="none"/>`,
    `<text x="${f2(tx + tw / 2)}" y="${f2(ty + titleH * 0.66)}" text-anchor="middle" class="ar" font-size="${layout.titleFontMm}" font-weight="800" fill="${pal.textPrimary}">${escapeXml(table.title)}</text>`,
    `<line x1="${f2(tx)}" y1="${f2(ty + titleH)}" x2="${f2(tx + tw)}" y2="${f2(ty + titleH)}" stroke="${pal.borderInner}" stroke-width="0.28"/>`
  );

  if (table.isEmpty) {
    const bodyH = th - titleH;
    out.push(
      `<rect x="${f2(tx)}" y="${f2(ty + titleH)}" width="${f2(tw)}" height="${f2(bodyH)}" fill="${pal.titleBg}" stroke="none"/>`,
      `<text x="${f2(tx + tw / 2)}" y="${f2(ty + titleH + bodyH * 0.6)}" text-anchor="middle" class="ar" font-size="${layout.cellFontMm}" font-weight="600" fill="${pal.textMuted}">${escapeXml(table.emptyMessage)}</text>`,
      `<rect x="${f2(tx)}" y="${f2(ty)}" width="${f2(tw)}" height="${f2(th)}" fill="none" stroke="${pal.borderOuter}" stroke-width="0.34"/>`,
      `</g>`
    );
    return out.join('\n');
  }

  // Column header band background
  const chY = ty + titleH;
  out.push(
    `<rect x="${f2(tx)}" y="${f2(chY)}" width="${f2(tw)}" height="${f2(colH)}" fill="${pal.titleBg}" stroke="none"/>`
  );

  // Subtle alternating row shading & horizontal rules
  const dataY = chY + colH;
  for (let r = 0; r < table.rowCount; r++) {
    const ry = dataY + r * rowH;
    if (r % 2 === 1) {
      out.push(
        `<rect x="${f2(tx)}" y="${f2(ry)}" width="${f2(tw)}" height="${f2(rowH)}" fill="${pal.titleBg}" fill-opacity="0.55" stroke="none"/>`
      );
    }
    if (r > 0) {
      out.push(
        `<line x1="${f2(tx)}" y1="${f2(ry)}" x2="${f2(tx + tw)}" y2="${f2(ry)}" stroke="${pal.titleRule}" stroke-width="0.13" stroke-opacity="0.7"/>`
      );
    }
  }
  out.push(
    `<line x1="${f2(tx)}" y1="${f2(dataY)}" x2="${f2(tx + tw)}" y2="${f2(dataY)}" stroke="${pal.borderInner}" stroke-width="0.24"/>`
  );

  // Groups (RTL: index 0 is rightmost) & their 5 columns
  for (const grp of table.groups) {
    if (grp.groupIndex > 0) {
      const gxRight = ox + grp.xMm + grp.widthMm;
      out.push(
        `<line x1="${f2(gxRight)}" y1="${f2(chY)}" x2="${f2(gxRight)}" y2="${f2(ty + th)}" stroke="${pal.borderOuter}" stroke-width="0.34"/>`
      );
    }
    grp.columns.forEach((col, cIdx) => {
      if (cIdx > 0) {
        const cxRight = ox + col.xMm + col.widthMm;
        out.push(
          `<line x1="${f2(cxRight)}" y1="${f2(chY)}" x2="${f2(cxRight)}" y2="${f2(ty + th)}" stroke="${pal.titleRule}" stroke-width="0.13" stroke-opacity="0.75"/>`
        );
      }
      const centerX = ox + col.centerXMm;
      out.push(
        `<text x="${f2(centerX)}" y="${f2(chY + colH * 0.66)}" text-anchor="middle" class="ar" font-size="${layout.colFontMm}" font-weight="700" fill="${pal.textSecondary}">${escapeXml(col.label)}</text>`
      );
      for (let r = 0; r < table.rowCount; r++) {
        const item = grp.rows[r];
        if (!item) continue; // Bordered empty filler cell
        const raw = getOpeningCellText(item, col.key, false);
        const text = fitCellText(raw, col.widthMm, layout.cellFontMm, col.isNumeric);
        const midY = dataY + r * rowH + rowH * 0.66;
        const cls = col.isNumeric ? 'num' : 'ar';
        const fw = col.key === 'code' || col.key === 'count' ? '700' : '500';
        const fill = col.key === 'code' || col.key === 'count' ? pal.textPrimary : pal.textSecondary;
        out.push(
          `<text x="${f2(centerX)}" y="${f2(midY)}" text-anchor="middle" class="${cls}" font-size="${layout.cellFontMm}" font-weight="${fw}" fill="${fill}">${escapeXml(text)}</text>`
        );
      }
    });
  }

  // Crisp outer frame
  out.push(
    `<rect x="${f2(tx)}" y="${f2(ty)}" width="${f2(tw)}" height="${f2(th)}" fill="none" stroke="${pal.borderOuter}" stroke-width="0.34"/>`,
    `</g>`
  );
  return out.join('\n');
}

function renderOpeningSchedulesSvg(
  layout: OpeningSchedulesBandLayout,
  ox: number,
  oy: number,
  pal: SheetPalette
): string {
  if (!layout.visible) return '';
  return [
    `<g id="opening-schedules">`,
    renderOpeningTableSvg(layout.doors, layout, ox, oy, pal),
    renderOpeningTableSvg(layout.windows, layout, ox, oy, pal),
    `</g>`,
  ]
    .filter(Boolean)
    .join('\n');
}

function renderOpeningSchedulesPageSvg(
  options: ArchitecturalSheetOptions,
  s: PreparedSheet,
  pal: SheetPalette
): string {
  const isA3 = s.widthMm > 350;
  const m = s.marginMm;
  const ip = s.innerPadMm;
  const fx = m + ip;
  const fy = m + ip;
  const fw = s.widthMm - 2 * fx;
  const fh = s.heightMm - 2 * fy;
  const hdrH = isA3 ? 16 : 13;
  const ftrH = isA3 ? 18 : 15;
  const sheetLabel = `${options.sheetSize ?? 'A3'} · 2/2`;
  const parts: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${s.widthMm}mm" height="${s.heightMm}mm" viewBox="0 0 ${s.widthMm} ${s.heightMm}">`,
    `<defs><style>`,
    `.ar { font-family: ${SHEET_FONT_AR}; direction: rtl; unicode-bidi: isolate; }`,
    `.num { font-family: ${SHEET_FONT_NUM}; direction: ltr; unicode-bidi: isolate; font-variant-numeric: tabular-nums; }`,
    `</style></defs>`,
    `<rect x="0" y="0" width="${s.widthMm}" height="${s.heightMm}" fill="${pal.paperBg}"/>`,
    `<rect x="${f2(m)}" y="${f2(m)}" width="${f2(s.widthMm - 2 * m)}" height="${f2(s.heightMm - 2 * m)}" fill="none" stroke="${pal.borderOuter}" stroke-width="0.65"/>`,
    `<rect x="${f2(fx)}" y="${f2(fy)}" width="${f2(fw)}" height="${f2(fh)}" fill="none" stroke="${pal.borderInner}" stroke-width="0.22"/>`,
    // Header band
    `<rect x="${f2(fx)}" y="${f2(fy)}" width="${f2(fw)}" height="${f2(hdrH)}" fill="${pal.titleHeaderBg}" stroke="${pal.borderOuter}" stroke-width="0.4"/>`,
    `<text x="${f2(fx + fw - 4)}" y="${f2(fy + hdrH * 0.48)}" text-anchor="end" class="ar" font-size="${isA3 ? 4.2 : 3.3}" font-weight="800" fill="${pal.textPrimary}">جداول الأبواب والنوافذ</text>`,
    `<text x="${f2(fx + fw - 4)}" y="${f2(fy + hdrH * 0.8)}" text-anchor="end" class="ar" font-size="${isA3 ? 2.2 : 1.75}" font-weight="600" fill="${pal.textSecondary}">${escapeXml(
      `${options.projectName || 'مخطط مسح هندسي'}${options.buildingName ? ` · ${options.buildingName}` : ''} · ${options.floor.name}`
    )}</text>`,
    `<text x="${f2(fx + 4)}" y="${f2(fy + hdrH * 0.52)}" text-anchor="start" class="ar" font-size="${isA3 ? 2.8 : 2.2}" font-weight="800" fill="${pal.textPrimary}">صفحة 2 / 2</text>`,
    `<text x="${f2(fx + 4)}" y="${f2(fy + hdrH * 0.82)}" text-anchor="start" class="ar" font-size="${isA3 ? 1.9 : 1.55}" fill="${pal.textMuted}">ملحق المخطط المعماري</text>`,
    // Schedules
    renderOpeningSchedulesSvg(s.openingLayout, fx, fy + hdrH + 3, pal),
    // Compact bottom title strip
    `<rect x="${f2(fx)}" y="${f2(fy + fh - ftrH)}" width="${f2(fw)}" height="${f2(ftrH)}" fill="${pal.titleBg}" stroke="${pal.borderOuter}" stroke-width="0.4"/>`,
    `<text x="${f2(fx + fw - 4)}" y="${f2(fy + fh - ftrH * 0.46)}" text-anchor="end" class="ar" font-size="${isA3 ? 2.4 : 1.95}" font-weight="700" fill="${pal.textPrimary}">${escapeXml(
      `إجمالي الأبواب: ${s.openingLayout.doors.totalQuantity} (${s.openingLayout.doors.itemCount} نوع)  |  إجمالي النوافذ: ${s.openingLayout.windows.totalQuantity} (${s.openingLayout.windows.itemCount} نوع)`
    )}</text>`,
    `<text x="${f2(fx + 4)}" y="${f2(fy + fh - ftrH * 0.46)}" text-anchor="start" class="num" font-size="${isA3 ? 2.3 : 1.85}" font-weight="700" fill="${pal.textSecondary}">${escapeXml(
      `${sheetLabel} · ${s.dateStr} · NTS`
    )}</text>`,
    `</svg>`,
  ];
  return parts.join('\n');
}

// =============================================================================
// 1. PURE VECTOR SVG GENERATOR (exact mm dimensions, printable, offline)
// =============================================================================

function buildArchitecturalSheetSvgFromPrepared(
  options: ArchitecturalSheetOptions,
  s: PreparedSheet,
  pal: SheetPalette
): string {
  const isA3 = s.widthMm > 350;

  const txA = (wx: number) => s.worldOriginX + (wx + s.autoOffsetM.x) * s.mmPerMeter;
  const tyA = (wy: number) => s.worldOriginY + (wy + s.autoOffsetM.y) * s.mmPerMeter;
  // Manual CAD is Y-up -> flip Y to Y-down
  const txM = (wx: number) => s.worldOriginX + (wx + s.manualOffsetM.x) * s.mmPerMeter;
  const tyM = (wyUp: number) => s.worldOriginY + (-wyUp + s.manualOffsetM.y) * s.mmPerMeter;

  // Architectural print lineweights in mm
  const lwMainWall = isA3 ? 0.38 : 0.3;
  const lwSubWall = isA3 ? 0.24 : 0.2;
  const lwHatch = 0.08;
  const lwOpening = isA3 ? 0.16 : 0.13;
  const lwArc = isA3 ? 0.11 : 0.09;
  const lwFixture = 0.11;
  const lwDim = 0.1;
  const lwTick = 0.22;

  const parts: string[] = [];
  parts.push(
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${s.widthMm}mm" height="${s.heightMm}mm" viewBox="0 0 ${s.widthMm} ${s.heightMm}">`,
    `<defs>`,
    `<clipPath id="plan-clip"><rect x="${f2(s.planBox.x + 0.5)}" y="${f2(s.planBox.y + 0.5)}" width="${f2(s.planBox.w - 1)}" height="${f2(s.planBox.h - 1)}"/></clipPath>`,
    `<style>`,
    `.ar { font-family: ${SHEET_FONT_AR}; direction: rtl; unicode-bidi: isolate; }`,
    `.num { font-family: ${SHEET_FONT_NUM}; direction: ltr; unicode-bidi: isolate; font-variant-numeric: tabular-nums; }`,
    `.halo { paint-order: stroke fill; stroke: ${pal.textHalo}; stroke-linejoin: round; }`,
    `</style>`,
    `</defs>`
  );

  // Paper background
  parts.push(`<rect x="0" y="0" width="${s.widthMm}" height="${s.heightMm}" fill="${pal.paperBg}"/>`);

  // Double-line architectural border
  const m = s.marginMm;
  const ip = s.innerPadMm;
  parts.push(
    `<rect x="${f2(m)}" y="${f2(m)}" width="${f2(s.widthMm - 2 * m)}" height="${f2(s.heightMm - 2 * m)}" fill="none" stroke="${pal.borderOuter}" stroke-width="0.65"/>`,
    `<rect x="${f2(m + ip)}" y="${f2(m + ip)}" width="${f2(s.widthMm - 2 * (m + ip))}" height="${f2(s.heightMm - 2 * (m + ip))}" fill="none" stroke="${pal.borderInner}" stroke-width="0.22"/>`
  );

  // Plan area background
  parts.push(
    `<rect x="${f2(s.planBox.x)}" y="${f2(s.planBox.y)}" width="${f2(s.planBox.w)}" height="${f2(s.planBox.h)}" fill="${pal.planBg}"/>`
  );

  // Clipped plan drawing group
  parts.push(`<g clip-path="url(#plan-clip)">`);

  // --- Auto-Layout Architectural Plan ---
  if (s.autoGeom) {
    const g = s.autoGeom;

    // 1. Subtle wet-zone floor tint (bathrooms/stalls only — never neon green!)
    if (g.wetZoneRects.length > 0) {
      parts.push(`<g id="wet-zones">`);
      for (const r of g.wetZoneRects) {
        parts.push(
          `<rect x="${f2(txA(r.x))}" y="${f2(tyA(r.y))}" width="${f2(r.w * s.mmPerMeter)}" height="${f2(r.h * s.mmPerMeter)}" fill="${pal.wetZoneFill}" stroke="none"/>`
        );
      }
      parts.push(`</g>`);
    }

    // 2. Sanitary fixtures (WC + basin) beneath doors & labels
    if (g.sanitaryFixtures.length > 0) {
      parts.push(`<g id="sanitary-fixtures" stroke="${pal.fixtureStroke}" stroke-width="${lwFixture}" fill="${pal.fixtureFill}">`);
      for (const fx of g.sanitaryFixtures) {
        for (const r of fx.rects) {
          parts.push(
            `<rect x="${f2(txA(r.x))}" y="${f2(tyA(r.y))}" width="${f2(r.w * s.mmPerMeter)}" height="${f2(r.h * s.mmPerMeter)}" rx="0.25"/>`
          );
        }
        for (const el of fx.ellipses) {
          parts.push(
            `<ellipse cx="${f2(txA(el.cx))}" cy="${f2(tyA(el.cy))}" rx="${f2(el.rx * s.mmPerMeter)}" ry="${f2(el.ry * s.mmPerMeter)}"/>`
          );
        }
        for (const c of fx.circles) {
          parts.push(
            `<circle cx="${f2(txA(c.cx))}" cy="${f2(tyA(c.cy))}" r="${f2(c.r * s.mmPerMeter)}" fill="none"/>`
          );
        }
      }
      parts.push(`</g>`);
    }

    // 3. Sub-partitions (10 cm): fill + clipped ANSI31 hatch + merged union outline
    if (g.subWalls.fillRects.length > 0) {
      parts.push(`<g id="A-WALL-SUB">`);
      for (const r of g.subWalls.fillRects) {
        parts.push(
          `<rect x="${f2(txA(r.x))}" y="${f2(tyA(r.y))}" width="${f2(r.w * s.mmPerMeter + 0.04)}" height="${f2(r.h * s.mmPerMeter + 0.04)}" fill="${pal.subWallFill}" stroke="none"/>`
        );
      }
      if (g.subHatch.length > 0) {
        const hd = g.subHatch
          .map((h) => `M${f2(txA(h.x1))} ${f2(tyA(h.y1))}L${f2(txA(h.x2))} ${f2(tyA(h.y2))}`)
          .join('');
        parts.push(`<path d="${hd}" fill="none" stroke="${pal.subWallHatch}" stroke-width="${lwHatch}"/>`);
      }
      for (const loop of g.subWalls.loops) {
        parts.push(
          `<path d="${polygonToSvgPath(loop, txA, tyA)}" fill="none" stroke="${pal.subWallStroke}" stroke-width="${lwSubWall}" stroke-linejoin="miter"/>`
        );
      }
      parts.push(`</g>`);
    }

    // 4. Main structural cut walls (>= 12 cm): fill + ANSI31 hatch + merged union outline (ZERO corner squares!)
    if (g.mainWalls.fillRects.length > 0) {
      parts.push(`<g id="A-WALL-MAIN">`);
      for (const r of g.mainWalls.fillRects) {
        parts.push(
          `<rect x="${f2(txA(r.x))}" y="${f2(tyA(r.y))}" width="${f2(r.w * s.mmPerMeter + 0.04)}" height="${f2(r.h * s.mmPerMeter + 0.04)}" fill="${pal.mainWallFill}" stroke="none"/>`
        );
      }
      if (g.mainHatch.length > 0) {
        const hd = g.mainHatch
          .map((h) => `M${f2(txA(h.x1))} ${f2(tyA(h.y1))}L${f2(txA(h.x2))} ${f2(tyA(h.y2))}`)
          .join('');
        parts.push(`<path d="${hd}" fill="none" stroke="${pal.mainWallHatch}" stroke-width="${lwHatch}"/>`);
      }
      for (const loop of g.mainWalls.loops) {
        parts.push(
          `<path d="${polygonToSvgPath(loop, txA, tyA)}" fill="none" stroke="${pal.mainWallStroke}" stroke-width="${lwMainWall}" stroke-linejoin="miter"/>`
        );
      }
      parts.push(`</g>`);
    }

    // 4b. New masonry construction walls ('أعمال بناء' — crisp green in SVG/PNG/PDF)
    if (g.newWalls.fillRects.length > 0) {
      parts.push(`<g id="A-WALL-NEW">`);
      for (const r of g.newWalls.fillRects) {
        parts.push(
          `<rect x="${f2(txA(r.x))}" y="${f2(tyA(r.y))}" width="${f2(r.w * s.mmPerMeter + 0.04)}" height="${f2(r.h * s.mmPerMeter + 0.04)}" fill="#bbf7d0" stroke="none"/>`
        );
      }
      if (g.newHatch.length > 0) {
        const hd = g.newHatch
          .map((h) => `M${f2(txA(h.x1))} ${f2(tyA(h.y1))}L${f2(txA(h.x2))} ${f2(tyA(h.y2))}`)
          .join('');
        parts.push(`<path d="${hd}" fill="none" stroke="#16a34a" stroke-width="${lwHatch}"/>`);
      }
      for (const loop of g.newWalls.loops) {
        parts.push(
          `<path d="${polygonToSvgPath(loop, txA, tyA)}" fill="none" stroke="#15803d" stroke-width="${lwMainWall}" stroke-linejoin="miter"/>`
        );
      }
      parts.push(`</g>`);
    }

    // 4c. Individual custom-colored walls
    for (const cw of g.customColoredWalls) {
      if (cw.walls.fillRects.length === 0) continue;
      parts.push(`<g id="A-WALL-COLOR">`);
      for (const r of cw.walls.fillRects) {
        parts.push(
          `<rect x="${f2(txA(r.x))}" y="${f2(tyA(r.y))}" width="${f2(r.w * s.mmPerMeter + 0.04)}" height="${f2(r.h * s.mmPerMeter + 0.04)}" fill="${cw.color}" fill-opacity="0.35" stroke="none"/>`
        );
      }
      if (cw.hatch.length > 0) {
        const hd = cw.hatch
          .map((h) => `M${f2(txA(h.x1))} ${f2(tyA(h.y1))}L${f2(txA(h.x2))} ${f2(tyA(h.y2))}`)
          .join('');
        parts.push(`<path d="${hd}" fill="none" stroke="${cw.color}" stroke-width="${lwHatch}"/>`);
      }
      for (const loop of cw.walls.loops) {
        parts.push(
          `<path d="${polygonToSvgPath(loop, txA, tyA)}" fill="none" stroke="${cw.color}" stroke-width="${cw.isSub ? lwSubWall : lwMainWall}" stroke-linejoin="miter"/>`
        );
      }
      parts.push(`</g>`);
    }

    // 5. Windows (true wall break mask + jambs + 2 sill lines + 2 glazing lines)
    if (g.windows.length > 0) {
      parts.push(`<g id="A-WIND">`);
      for (const win of g.windows) {
        parts.push(
          `<rect x="${f2(txA(win.cutRect.x))}" y="${f2(tyA(win.cutRect.y))}" width="${f2(win.cutRect.w * s.mmPerMeter)}" height="${f2(win.cutRect.h * s.mmPerMeter)}" fill="${pal.openingCutFill}" stroke="none"/>`
        );
        for (const l of [...win.jambs, ...win.sillLines]) {
          parts.push(
            `<line x1="${f2(txA(l.x1))}" y1="${f2(tyA(l.y1))}" x2="${f2(txA(l.x2))}" y2="${f2(tyA(l.y2))}" stroke="${pal.windowStroke}" stroke-width="${lwOpening}"/>`
          );
        }
        for (const l of [...win.glazingLines, ...win.mullions]) {
          parts.push(
            `<line x1="${f2(txA(l.x1))}" y1="${f2(tyA(l.y1))}" x2="${f2(txA(l.x2))}" y2="${f2(tyA(l.y2))}" stroke="${pal.windowGlassStroke}" stroke-width="${lwArc}"/>`
          );
        }
      }
      parts.push(`</g>`);
    }

    // 6. Doors (jambs + threshold for aluminum + 0.045 m leaf polygon + crisp swing arc)
    if (g.doors.length > 0) {
      parts.push(`<g id="A-DOOR">`);
      for (const door of g.doors) {
        const stroke = door.isAluminum ? pal.doorAlumStroke : pal.doorStroke;
        for (const j of door.jambs) {
          parts.push(
            `<line x1="${f2(txA(j.x1))}" y1="${f2(tyA(j.y1))}" x2="${f2(txA(j.x2))}" y2="${f2(tyA(j.y2))}" stroke="${stroke}" stroke-width="${lwOpening}"/>`
          );
        }
        if (door.threshold) {
          parts.push(
            `<line x1="${f2(txA(door.threshold.x1))}" y1="${f2(tyA(door.threshold.y1))}" x2="${f2(txA(door.threshold.x2))}" y2="${f2(tyA(door.threshold.y2))}" stroke="${stroke}" stroke-width="${lwArc * 0.85}" stroke-dasharray="0.6 0.45"/>`
          );
        }
        for (const lf of door.leaves) {
          const arcD = computeSvgArcPath(
            txA(lf.hx),
            tyA(lf.hy),
            txA(lf.lx),
            tyA(lf.ly),
            txA(lf.tx),
            tyA(lf.ty)
          );
          if (arcD) {
            parts.push(`<path d="${arcD}" fill="none" stroke="${stroke}" stroke-width="${lwArc}"/>`);
          }
          parts.push(
            `<path d="${polygonToSvgPath(lf.leafPoly, txA, tyA)}" fill="${pal.doorLeafFill}" stroke="${stroke}" stroke-width="${lwOpening}" stroke-linejoin="miter"/>`
          );
        }
      }
      parts.push(`</g>`);
    }

    // 7. Room & stall labels (separated Arabic title, isolated numeric dims & area, subtle text halo)
    if (g.labels.length > 0) {
      parts.push(`<g id="A-ANNO-TEXT">`);
      for (const lbl of g.labels) {
        const cx = txA(lbl.cx);
        const cy = tyA(lbl.cy);
        const tSize = Math.max(isA3 ? 1.85 : 1.5, Math.min(isA3 ? 4.4 : 3.4, lbl.titleFontM * s.mmPerMeter));
        const dSize = Math.max(isA3 ? 1.45 : 1.2, Math.min(isA3 ? 2.9 : 2.3, lbl.dimsFontM * s.mmPerMeter));
        const lineGap = 1.42;

        const lines: Array<{ text: string; size: number; cls: string; weight: number; fill: string }> = [
          { text: lbl.title, size: tSize, cls: 'ar', weight: 700, fill: pal.textPrimary },
        ];
        if (lbl.dimsLine && tSize >= 1.7) {
          lines.push({ text: lbl.dimsLine, size: dSize, cls: 'num', weight: 600, fill: pal.textSecondary });
        }
        if (lbl.areaLine && tSize >= 1.65) {
          lines.push({ text: lbl.areaLine, size: dSize, cls: 'num', weight: 600, fill: pal.textMuted });
        }

        const totalH = lines.reduce((acc, ln, i) => acc + ln.size * (i === 0 ? 1 : lineGap), 0);
        let curY = cy - totalH / 2 + lines[0].size * 0.82;
        for (let i = 0; i < lines.length; i++) {
          const ln = lines[i];
          if (i > 0) curY += ln.size * lineGap;
          const haloW = f2(Math.max(0.45, ln.size * 0.28));
          parts.push(
            `<text x="${f2(cx)}" y="${f2(curY)}" text-anchor="middle" class="${ln.cls} halo" font-size="${f2(ln.size)}" font-weight="${ln.weight}" fill="${ln.fill}" stroke-width="${haloW}">${escapeXml(ln.text)}</text>`
          );
        }
      }
      parts.push(`</g>`);
    }

    // 8. Multi-tier architectural chain dimensions (45° ticks)
    if (g.chainDimensions.length > 0) {
      parts.push(`<g id="A-ANNO-DIMS">`);
      const dimFont = isA3 ? 2.1 : 1.7;
      const tickHalfMm = isA3 ? 1.0 : 0.8;
      const gapMm = 0.8;
      const overMm = 0.9;

      const drawChain = (cd: ArchChainDimension) => {
        const x1 = txA(cd.x1);
        const y1 = tyA(cd.y1);
        const x2 = txA(cd.x2);
        const y2 = tyA(cd.y2);
        const ox1 = txA(cd.ox1);
        const oy1 = tyA(cd.oy1);
        const ox2 = txA(cd.ox2);
        const oy2 = tyA(cd.oy2);
        const spanMm = Math.hypot(x2 - x1, y2 - y1);

        // Extension lines (with small gap from building face & overshoot past dim line)
        parts.push(
          `<line x1="${f2(ox1 + cd.nx * gapMm)}" y1="${f2(oy1 + cd.ny * gapMm)}" x2="${f2(x1 + cd.nx * overMm)}" y2="${f2(y1 + cd.ny * overMm)}" stroke="${pal.dimStroke}" stroke-width="${lwDim}"/>`,
          `<line x1="${f2(ox2 + cd.nx * gapMm)}" y1="${f2(oy2 + cd.ny * gapMm)}" x2="${f2(x2 + cd.nx * overMm)}" y2="${f2(y2 + cd.ny * overMm)}" stroke="${pal.dimStroke}" stroke-width="${lwDim}"/>`,
          // Dimension line
          `<line x1="${f2(x1)}" y1="${f2(y1)}" x2="${f2(x2)}" y2="${f2(y2)}" stroke="${pal.dimStroke}" stroke-width="${cd.tier === 3 ? lwDim * 1.4 : lwDim}"/>`
        );

        // 45° architectural tick marks
        const ang = Math.atan2(y2 - y1, x2 - x1) + Math.PI / 4;
        const dtx = Math.cos(ang) * tickHalfMm;
        const dty = Math.sin(ang) * tickHalfMm;
        parts.push(
          `<line x1="${f2(x1 - dtx)}" y1="${f2(y1 - dty)}" x2="${f2(x1 + dtx)}" y2="${f2(y1 + dty)}" stroke="${pal.dimStroke}" stroke-width="${lwTick}"/>`,
          `<line x1="${f2(x2 - dtx)}" y1="${f2(y2 - dty)}" x2="${f2(x2 + dtx)}" y2="${f2(y2 + dty)}" stroke="${pal.dimStroke}" stroke-width="${lwTick}"/>`
        );

        // Skip text only if extremely cramped (< 2.8 mm)
        if (spanMm >= 2.8) {
          const mx = (x1 + x2) / 2;
          const my = (y1 + y2) / 2;
          const label = cd.tier === 3 ? `${cd.lengthM.toFixed(2)} m` : cd.lengthM.toFixed(2);
          const fs = spanMm < 5.2 ? dimFont * 0.78 : cd.tier === 3 ? dimFont * 1.08 : dimFont;
          const weight = cd.tier === 3 ? 700 : 600;
          if (cd.side === 'top' || cd.side === 'bottom') {
            const ly = my - 0.85;
            parts.push(
              `<text x="${f2(mx)}" y="${f2(ly)}" text-anchor="middle" class="num halo" font-size="${f2(fs)}" font-weight="${weight}" fill="${pal.dimText}" stroke-width="0.5">${label}</text>`
            );
          } else {
            const lx = mx - 0.85;
            parts.push(
              `<text x="${f2(lx)}" y="${f2(my)}" text-anchor="middle" transform="rotate(-90 ${f2(lx)} ${f2(my)})" class="num halo" font-size="${f2(fs)}" font-weight="${weight}" fill="${pal.dimText}" stroke-width="0.5">${label}</text>`
            );
          }
        }
      };

      for (const cd of g.chainDimensions) drawChain(cd);
      parts.push(`</g>`);
    }

    // 9. Pinned user manual measurements
    if (g.manualMeasurements.length > 0) {
      parts.push(`<g id="A-ANNO-DIMS-MANUAL">`);
      const mFont = isA3 ? 2.05 : 1.65;
      const tickHalfMm = isA3 ? 0.95 : 0.75;
      const drawManualMeas = (mm: ArchManualMeasurement) => {
        const d1x = txA(mm.d1x);
        const d1y = tyA(mm.d1y);
        const d2x = txA(mm.d2x);
        const d2y = tyA(mm.d2y);
        const ang = Math.atan2(d2y - d1y, d2x - d1x);
        const tAng = ang + Math.PI / 4;
        const dtx = Math.cos(tAng) * tickHalfMm;
        const dty = Math.sin(tAng) * tickHalfMm;
        parts.push(
          `<line x1="${f2(txA(mm.ext1Start.x))}" y1="${f2(tyA(mm.ext1Start.y))}" x2="${f2(txA(mm.ext1End.x))}" y2="${f2(tyA(mm.ext1End.y))}" stroke="${pal.dimManualStroke}" stroke-width="${lwDim}"/>`,
          `<line x1="${f2(txA(mm.ext2Start.x))}" y1="${f2(tyA(mm.ext2Start.y))}" x2="${f2(txA(mm.ext2End.x))}" y2="${f2(tyA(mm.ext2End.y))}" stroke="${pal.dimManualStroke}" stroke-width="${lwDim}"/>`,
          `<line x1="${f2(d1x)}" y1="${f2(d1y)}" x2="${f2(d2x)}" y2="${f2(d2y)}" stroke="${pal.dimManualStroke}" stroke-width="${lwDim * 1.25}"/>`,
          `<line x1="${f2(d1x - dtx)}" y1="${f2(d1y - dty)}" x2="${f2(d1x + dtx)}" y2="${f2(d1y + dty)}" stroke="${pal.dimManualStroke}" stroke-width="${lwTick}"/>`,
          `<line x1="${f2(d2x - dtx)}" y1="${f2(d2y - dty)}" x2="${f2(d2x + dtx)}" y2="${f2(d2y + dty)}" stroke="${pal.dimManualStroke}" stroke-width="${lwTick}"/>`
        );
        let deg = (ang * 180) / Math.PI;
        if (deg > 90 || deg <= -90) deg += 180;
        const mx = (d1x + d2x) / 2;
        const my = (d1y + d2y) / 2;
        const offRad = ((deg - 90) * Math.PI) / 180;
        const lx = mx + Math.cos(offRad) * 0.95;
        const ly = my + Math.sin(offRad) * 0.95;
        parts.push(
          `<text x="${f2(lx)}" y="${f2(ly)}" text-anchor="middle" transform="rotate(${f2(deg)} ${f2(lx)} ${f2(ly)})" class="num halo" font-size="${f2(mFont)}" font-weight="700" fill="${pal.dimManualText}" stroke-width="0.55">${mm.valueM.toFixed(2)} m</text>`
        );
      };
      for (const mm of g.manualMeasurements) drawManualMeas(mm);
      parts.push(`</g>`);
    }
  }

  // --- Manual CAD Plan (if source === 'manual' or 'combined') ---
  if (s.manualPlan) {
    const mp = s.manualPlan;
    const joins = computeWallJoinGeometry(mp.walls);
    parts.push(`<g id="MANUAL-CAD">`);

    // 2-pass manual walls: fill first, then stroke (clean miter joins, zero neon!)
    for (const wall of mp.walls) {
      const len = wallLength(wall);
      if (len < 0.01) continue;
      const ux = (wall.x2 - wall.x1) / len;
      const uy = (wall.y2 - wall.y1) / len;
      const nx = -uy;
      const ny = ux;
      const ht = wall.thickness / 2;
      const endJoin = joins.ends.get(wall.id);
      for (const seg of getWallOpeningSegments(wall)) {
        const p1x = wall.x1 + ux * seg.start;
        const p1y = wall.y1 + uy * seg.start;
        const p2x = wall.x1 + ux * seg.end;
        const p2y = wall.y1 + uy * seg.end;
        if (!seg.opening) {
          const atS = seg.start <= 0.02 && Boolean(endJoin);
          const atE = seg.end >= len - 0.02 && Boolean(endJoin);
          const pts = [
            atS ? endJoin!.start.left : { x: p1x + nx * ht, y: p1y + ny * ht },
            atE ? endJoin!.end.left : { x: p2x + nx * ht, y: p2y + ny * ht },
            atE ? endJoin!.end.right : { x: p2x - nx * ht, y: p2y - ny * ht },
            atS ? endJoin!.start.right : { x: p1x - nx * ht, y: p1y - ny * ht },
          ];
          parts.push(
            `<path d="${polygonToSvgPath(pts, txM, tyM)}" fill="${pal.mainWallFill}" stroke="${pal.mainWallStroke}" stroke-width="${lwMainWall}" stroke-linejoin="miter"/>`
          );
        } else if (seg.opening.kind === 'window') {
          parts.push(
            `<line x1="${f2(txM(p1x - nx * ht))}" y1="${f2(tyM(p1y - ny * ht))}" x2="${f2(txM(p1x + nx * ht))}" y2="${f2(tyM(p1y + ny * ht))}" stroke="${pal.windowStroke}" stroke-width="${lwOpening}"/>`,
            `<line x1="${f2(txM(p2x - nx * ht))}" y1="${f2(tyM(p2y - ny * ht))}" x2="${f2(txM(p2x + nx * ht))}" y2="${f2(tyM(p2y + ny * ht))}" stroke="${pal.windowStroke}" stroke-width="${lwOpening}"/>`,
            `<line x1="${f2(txM(p1x + nx * ht))}" y1="${f2(tyM(p1y + ny * ht))}" x2="${f2(txM(p2x + nx * ht))}" y2="${f2(tyM(p2y + ny * ht))}" stroke="${pal.windowStroke}" stroke-width="${lwOpening}"/>`,
            `<line x1="${f2(txM(p1x - nx * ht))}" y1="${f2(tyM(p1y - ny * ht))}" x2="${f2(txM(p2x - nx * ht))}" y2="${f2(tyM(p2y - ny * ht))}" stroke="${pal.windowStroke}" stroke-width="${lwOpening}"/>`,
            `<line x1="${f2(txM(p1x + nx * ht * 0.25))}" y1="${f2(tyM(p1y + ny * ht * 0.25))}" x2="${f2(txM(p2x + nx * ht * 0.25))}" y2="${f2(tyM(p2y + ny * ht * 0.25))}" stroke="${pal.windowGlassStroke}" stroke-width="${lwArc}"/>`,
            `<line x1="${f2(txM(p1x - nx * ht * 0.25))}" y1="${f2(tyM(p1y - ny * ht * 0.25))}" x2="${f2(txM(p2x - nx * ht * 0.25))}" y2="${f2(tyM(p2y - ny * ht * 0.25))}" stroke="${pal.windowGlassStroke}" stroke-width="${lwArc}"/>`
          );
        } else {
          const swing = seg.opening.swingDir === -1 ? -1 : 1;
          const hingeStart = seg.opening.hingeSide !== -1;
          const opLen = Math.hypot(p2x - p1x, p2y - p1y);
          const hx = hingeStart ? p1x : p2x;
          const hy = hingeStart ? p1y : p2y;
          const lx = hingeStart ? p2x : p1x;
          const ly = hingeStart ? p2y : p1y;
          const opx = hx + nx * swing * opLen;
          const opy = hy + ny * swing * opLen;
          parts.push(
            `<line x1="${f2(txM(p1x - nx * ht))}" y1="${f2(tyM(p1y - ny * ht))}" x2="${f2(txM(p1x + nx * ht))}" y2="${f2(tyM(p1y + ny * ht))}" stroke="${pal.doorStroke}" stroke-width="${lwOpening}"/>`,
            `<line x1="${f2(txM(p2x - nx * ht))}" y1="${f2(tyM(p2y - ny * ht))}" x2="${f2(txM(p2x + nx * ht))}" y2="${f2(tyM(p2y + ny * ht))}" stroke="${pal.doorStroke}" stroke-width="${lwOpening}"/>`,
            `<line x1="${f2(txM(hx))}" y1="${f2(tyM(hy))}" x2="${f2(txM(opx))}" y2="${f2(tyM(opy))}" stroke="${pal.doorStroke}" stroke-width="${lwOpening * 1.4}"/>`
          );
          const arcD = computeSvgArcPath(txM(hx), tyM(hy), txM(lx), tyM(ly), txM(opx), tyM(opy));
          if (arcD) parts.push(`<path d="${arcD}" fill="none" stroke="${pal.doorStroke}" stroke-width="${lwArc}"/>`);
        }
      }
    }

    for (const col of mp.columns) {
      parts.push(
        `<path d="${polygonToSvgPath(getColumnCorners(col), txM, tyM)}" fill="${pal.columnFill}" stroke="${pal.columnStroke}" stroke-width="${lwMainWall * 0.9}"/>`
      );
    }

    for (const sl of mp.sketchLines) {
      parts.push(
        `<line x1="${f2(txM(sl.x1))}" y1="${f2(tyM(sl.y1))}" x2="${f2(txM(sl.x2))}" y2="${f2(tyM(sl.y2))}" stroke="${pal.sketchStroke}" stroke-width="0.16"/>`
      );
    }
    for (const rc of mp.rectangles ?? []) {
      const rx = txM(Math.min(rc.x, rc.x + rc.width));
      const ry = tyM(Math.max(rc.y, rc.y + rc.height));
      parts.push(
        `<rect x="${f2(rx)}" y="${f2(ry)}" width="${f2(Math.abs(rc.width) * s.mmPerMeter)}" height="${f2(Math.abs(rc.height) * s.mmPerMeter)}" fill="none" stroke="${pal.sketchStroke}" stroke-width="0.16"/>`
      );
    }
    for (const ci of mp.circles ?? []) {
      parts.push(
        `<circle cx="${f2(txM(ci.cx))}" cy="${f2(tyM(ci.cy))}" r="${f2(ci.radius * s.mmPerMeter)}" fill="none" stroke="${pal.sketchStroke}" stroke-width="0.16"/>`
      );
    }

    for (const d of mp.dimensions) {
      const len = Math.hypot(d.x2 - d.x1, d.y2 - d.y1);
      if (len < 0.01) continue;
      const ux = (d.x2 - d.x1) / len;
      const uy = (d.y2 - d.y1) / len;
      const nx = -uy;
      const ny = ux;
      const off = d.offset || 0.4;
      const d1x = txM(d.x1 + nx * off);
      const d1y = tyM(d.y1 + ny * off);
      const d2x = txM(d.x2 + nx * off);
      const d2y = tyM(d.y2 + ny * off);
      parts.push(
        `<line x1="${f2(txM(d.x1))}" y1="${f2(tyM(d.y1))}" x2="${f2(d1x)}" y2="${f2(d1y)}" stroke="${pal.dimStroke}" stroke-width="${lwDim}"/>`,
        `<line x1="${f2(txM(d.x2))}" y1="${f2(tyM(d.y2))}" x2="${f2(d2x)}" y2="${f2(d2y)}" stroke="${pal.dimStroke}" stroke-width="${lwDim}"/>`,
        `<line x1="${f2(d1x)}" y1="${f2(d1y)}" x2="${f2(d2x)}" y2="${f2(d2y)}" stroke="${pal.dimStroke}" stroke-width="${lwDim}"/>`,
        `<text x="${f2((d1x + d2x) / 2)}" y="${f2((d1y + d2y) / 2 - 0.9)}" text-anchor="middle" class="num halo" font-size="${isA3 ? 2.1 : 1.7}" font-weight="600" fill="${pal.dimText}" stroke-width="0.5">${escapeXml(d.overrideText?.trim() || `${len.toFixed(2)} m`)}</text>`
      );
    }

    for (const room of mp.rooms) {
      const cx = txM(room.labelX);
      const cy = tyM(room.labelY);
      const fs = isA3 ? 2.8 : 2.2;
      parts.push(
        `<text x="${f2(cx)}" y="${f2(cy - 1.2)}" text-anchor="middle" class="ar halo" font-size="${f2(fs)}" font-weight="700" fill="${pal.textPrimary}" stroke-width="0.6">${escapeXml(room.label || room.code)}</text>`,
        `<text x="${f2(cx)}" y="${f2(cy + 1.8)}" text-anchor="middle" class="num halo" font-size="${f2(fs * 0.72)}" font-weight="600" fill="${pal.textSecondary}" stroke-width="0.5">A = ${room.area.toFixed(2)} m²</text>`
      );
    }
    parts.push(`</g>`);
  }

  parts.push(`</g>`); // end plan-clip

  // --- North Arrow (top-right inside planBox, unobtrusive) ---
  const naR = isA3 ? 6.2 : 4.8;
  const naCx = s.planBox.x + s.planBox.w - naR - 5;
  const naCy = s.planBox.y + naR + 6;
  parts.push(
    `<g id="north-arrow">`,
    `<circle cx="${f2(naCx)}" cy="${f2(naCy)}" r="${f2(naR)}" fill="${pal.paperBg}" stroke="${pal.borderInner}" stroke-width="0.22"/>`,
    `<polygon points="${f2(naCx)},${f2(naCy - naR + 0.9)} ${f2(naCx)},${f2(naCy + naR * 0.35)} ${f2(naCx + naR * 0.44)},${f2(naCy + naR * 0.52)}" fill="${pal.textPrimary}" stroke="${pal.textPrimary}" stroke-width="0.16"/>`,
    `<polygon points="${f2(naCx)},${f2(naCy - naR + 0.9)} ${f2(naCx)},${f2(naCy + naR * 0.35)} ${f2(naCx - naR * 0.44)},${f2(naCy + naR * 0.52)}" fill="${pal.paperBg}" stroke="${pal.textPrimary}" stroke-width="0.16"/>`,
    `<text x="${f2(naCx)}" y="${f2(naCy - naR - 1.2)}" text-anchor="middle" class="num" font-size="${isA3 ? 2.8 : 2.2}" font-weight="800" fill="${pal.textPrimary}">N</text>`,
    `</g>`
  );

  // --- Graphic Scale Bar (bottom-left inside planBox) ---
  const sbMeters = chooseGraphicScaleMeters(s.mmPerMeter, isA3 ? 62 : 44);
  const sbW = sbMeters * s.mmPerMeter;
  const sbH = isA3 ? 2.0 : 1.6;
  const sbX = s.planBox.x + 6;
  const sbY = s.planBox.y + s.planBox.h - 6.2;
  const segs = 4;
  const segW = sbW / segs;
  parts.push(`<g id="scale-bar">`);
  for (let i = 0; i < segs; i++) {
    parts.push(
      `<rect x="${f2(sbX + i * segW)}" y="${f2(sbY)}" width="${f2(segW)}" height="${f2(sbH)}" fill="${i % 2 === 0 ? pal.textPrimary : pal.paperBg}" stroke="${pal.textPrimary}" stroke-width="0.18"/>`
    );
  }
  const sbFont = isA3 ? 2.0 : 1.6;
  parts.push(
    `<text x="${f2(sbX)}" y="${f2(sbY - 0.9)}" text-anchor="middle" class="num" font-size="${sbFont}" font-weight="600" fill="${pal.textSecondary}">0</text>`,
    `<text x="${f2(sbX + sbW / 2)}" y="${f2(sbY - 0.9)}" text-anchor="middle" class="num" font-size="${sbFont}" font-weight="600" fill="${pal.textSecondary}">${f2(sbMeters / 2)}</text>`,
    `<text x="${f2(sbX + sbW)}" y="${f2(sbY - 0.9)}" text-anchor="middle" class="num" font-size="${sbFont}" font-weight="700" fill="${pal.textPrimary}">${sbMeters} m</text>`,
    `<text x="${f2(sbX + sbW + 3)}" y="${f2(sbY + sbH - 0.1)}" text-anchor="start" class="num" font-size="${sbFont}" font-weight="700" fill="${pal.textMuted}">1:${s.scaleDenom}</text>`,
    `</g>`
  );

  // --- Compact Room Schedule (left side of sheet, matching RTL sheet flow) ---
  if (s.scheduleBox) {
    const sb = s.scheduleBox;
    const hdrH = isA3 ? 7.2 : 5.8;
    const colHdrH = isA3 ? 5.6 : 4.6;
    const rowH = isA3 ? 5.0 : 4.2;
    const maxRows = Math.max(1, Math.floor((sb.h - hdrH - colHdrH - 6) / rowH));
    const shown = s.scheduleRows.slice(0, maxRows);
    const extra = s.scheduleRows.length - shown.length;

    parts.push(
      `<g id="room-schedule">`,
      `<rect x="${f2(sb.x)}" y="${f2(sb.y)}" width="${f2(sb.w)}" height="${f2(sb.h)}" fill="${pal.titleBg}" stroke="${pal.borderInner}" stroke-width="0.28"/>`,
      `<rect x="${f2(sb.x)}" y="${f2(sb.y)}" width="${f2(sb.w)}" height="${f2(hdrH)}" fill="${pal.titleHeaderBg}" stroke="${pal.borderInner}" stroke-width="0.24"/>`,
      `<text x="${f2(sb.x + sb.w / 2)}" y="${f2(sb.y + hdrH * 0.68)}" text-anchor="middle" class="ar" font-size="${isA3 ? 2.8 : 2.2}" font-weight="700" fill="${pal.textPrimary}">جدول الفراغات</text>`
    );

    // RTL columns (from right to left): # | الاسم | الأبعاد | م² | الفتحات
    const cNum = sb.w * 0.09;
    const cName = sb.w * 0.36;
    const cDims = sb.w * 0.23;
    const cArea = sb.w * 0.14;
    const cOpen = sb.w - cNum - cName - cDims - cArea;
    const xOpen = sb.x;
    const xArea = xOpen + cOpen;
    const xDims = xArea + cArea;
    const xName = xDims + cDims;
    const xNum = xName + cName;
    const chY = sb.y + hdrH;
    const chFont = isA3 ? 1.85 : 1.5;

    parts.push(
      `<line x1="${f2(sb.x)}" y1="${f2(chY + colHdrH)}" x2="${f2(sb.x + sb.w)}" y2="${f2(chY + colHdrH)}" stroke="${pal.titleRule}" stroke-width="0.22"/>`,
      `<text x="${f2(xNum + cNum / 2)}" y="${f2(chY + colHdrH * 0.68)}" text-anchor="middle" class="num" font-size="${chFont}" font-weight="700" fill="${pal.textSecondary}">#</text>`,
      `<text x="${f2(xName + cName - 1.2)}" y="${f2(chY + colHdrH * 0.68)}" text-anchor="end" class="ar" font-size="${chFont}" font-weight="700" fill="${pal.textSecondary}">الفراغ</text>`,
      `<text x="${f2(xDims + cDims / 2)}" y="${f2(chY + colHdrH * 0.68)}" text-anchor="middle" class="ar" font-size="${chFont}" font-weight="700" fill="${pal.textSecondary}">الأبعاد (م)</text>`,
      `<text x="${f2(xArea + cArea / 2)}" y="${f2(chY + colHdrH * 0.68)}" text-anchor="middle" class="ar" font-size="${chFont}" font-weight="700" fill="${pal.textSecondary}">م²</text>`,
      `<text x="${f2(xOpen + cOpen / 2)}" y="${f2(chY + colHdrH * 0.68)}" text-anchor="middle" class="ar" font-size="${chFont}" font-weight="700" fill="${pal.textSecondary}">فتحات</text>`
    );

    const rFont = isA3 ? 1.8 : 1.45;
    shown.forEach((row, i) => {
      const ry = chY + colHdrH + i * rowH;
      const midY = ry + rowH * 0.68;
      const shortName = row.name.length > 18 ? `${row.name.slice(0, 17)}…` : row.name;
      parts.push(
        `<line x1="${f2(sb.x)}" y1="${f2(ry + rowH)}" x2="${f2(sb.x + sb.w)}" y2="${f2(ry + rowH)}" stroke="${pal.titleRule}" stroke-width="0.1" stroke-opacity="0.45"/>`,
        `<text x="${f2(xNum + cNum / 2)}" y="${f2(midY)}" text-anchor="middle" class="num" font-size="${rFont}" fill="${pal.textMuted}">${row.index}</text>`,
        `<text x="${f2(xName + cName - 1.2)}" y="${f2(midY)}" text-anchor="end" class="ar" font-size="${rFont}" font-weight="600" fill="${pal.textPrimary}">${escapeXml(shortName)}</text>`,
        `<text x="${f2(xDims + cDims / 2)}" y="${f2(midY)}" text-anchor="middle" class="num" font-size="${rFont * 0.92}" fill="${pal.textSecondary}">${escapeXml(row.dims)}</text>`,
        `<text x="${f2(xArea + cArea / 2)}" y="${f2(midY)}" text-anchor="middle" class="num" font-size="${rFont}" font-weight="700" fill="${pal.textPrimary}">${row.area}</text>`,
        `<text x="${f2(xOpen + cOpen / 2)}" y="${f2(midY)}" text-anchor="middle" class="num" font-size="${rFont * 0.88}" fill="${pal.textMuted}">${escapeXml(row.openings)}</text>`
      );
    });

    if (extra > 0) {
      const ey = chY + colHdrH + shown.length * rowH + 3.4;
      parts.push(
        `<text x="${f2(sb.x + sb.w / 2)}" y="${f2(ey)}" text-anchor="middle" class="ar" font-size="${rFont}" fill="${pal.textMuted}">+ ${extra} فراغات إضافية</text>`
      );
    }

    // Total footer bar
    const fy = sb.y + sb.h - 5.4;
    parts.push(
      `<rect x="${f2(sb.x)}" y="${f2(fy)}" width="${f2(sb.w)}" height="5.4" fill="${pal.titleHeaderBg}" stroke="${pal.borderInner}" stroke-width="0.22"/>`,
      `<text x="${f2(xName + cName - 1.2)}" y="${f2(fy + 3.7)}" text-anchor="end" class="ar" font-size="${chFont}" font-weight="700" fill="${pal.textPrimary}">المجموع الصافي</text>`,
      `<text x="${f2(xArea + cArea / 2)}" y="${f2(fy + 3.7)}" text-anchor="middle" class="num" font-size="${chFont}" font-weight="800" fill="${pal.textPrimary}">${s.totalNetAreaM2.toFixed(2)}</text>`,
      `<text x="${f2(xOpen + cOpen / 2)}" y="${f2(fy + 3.7)}" text-anchor="middle" class="num" font-size="${chFont * 0.88}" fill="${pal.textSecondary}">m²</text>`,
      `</g>`
    );
  }

  // --- Dynamic Doors & Windows Schedules (inline band above Title Block) ---
  if (s.openingBandBox) {
    parts.push(renderOpeningSchedulesSvg(s.openingLayout, s.openingBandBox.x, s.openingBandBox.y, pal));
  }

  // --- RTL Architectural Title Block (bottom strip) ---
  const tb = s.titleBox;
  const colRightW = tb.w * 0.34; // Project + Building
  const colMid1W = tb.w * 0.22; // Floor + Height + Source
  const colMid2W = tb.w * 0.24; // Engineering Summary (Area, 15cm, 10cm walls)
  const colLeftW = tb.w - colRightW - colMid1W - colMid2W; // Scale, Unit, Date, Sheet

  const xLeft = tb.x;
  const xMid2 = xLeft + colLeftW;
  const xMid1 = xMid2 + colMid2W;
  const xRight = xMid1 + colMid1W;

  const lblFs = isA3 ? 1.85 : 1.5;
  const valFs = isA3 ? 2.85 : 2.25;
  const bigFs = isA3 ? 3.8 : 2.9;

  parts.push(
    `<g id="A-ANNO-TITLE">`,
    `<rect x="${f2(tb.x)}" y="${f2(tb.y)}" width="${f2(tb.w)}" height="${f2(tb.h)}" fill="${pal.titleBg}" stroke="${pal.borderOuter}" stroke-width="0.45"/>`,
    `<line x1="${f2(xRight)}" y1="${f2(tb.y)}" x2="${f2(xRight)}" y2="${f2(tb.y + tb.h)}" stroke="${pal.borderInner}" stroke-width="0.28"/>`,
    `<line x1="${f2(xMid1)}" y1="${f2(tb.y)}" x2="${f2(xMid1)}" y2="${f2(tb.y + tb.h)}" stroke="${pal.borderInner}" stroke-width="0.28"/>`,
    `<line x1="${f2(xMid2)}" y1="${f2(tb.y)}" x2="${f2(xMid2)}" y2="${f2(tb.y + tb.h)}" stroke="${pal.borderInner}" stroke-width="0.28"/>`,
    // Horizontal divider in middle columns
    `<line x1="${f2(tb.x)}" y1="${f2(tb.y + tb.h * 0.5)}" x2="${f2(xRight)}" y2="${f2(tb.y + tb.h * 0.5)}" stroke="${pal.titleRule}" stroke-width="0.18"/>`,
    // Right cell (Project & Building)
    `<text x="${f2(xRight + colRightW - 3)}" y="${f2(tb.y + tb.h * 0.24)}" text-anchor="end" class="ar" font-size="${lblFs}" font-weight="600" fill="${pal.textMuted}">المشروع / البناء</text>`,
    `<text x="${f2(xRight + colRightW - 3)}" y="${f2(tb.y + tb.h * 0.53)}" text-anchor="end" class="ar" font-size="${bigFs}" font-weight="800" fill="${pal.textPrimary}">${escapeXml(options.projectName || 'مخطط مسح هندسي')}</text>`,
    `<text x="${f2(xRight + colRightW - 3)}" y="${f2(tb.y + tb.h * 0.77)}" text-anchor="end" class="ar" font-size="${valFs * 0.9}" font-weight="600" fill="${pal.textSecondary}">${escapeXml(options.buildingName ? `البناء: ${options.buildingName}` : 'مخطط معماري أفقي')}</text>`,
    options.ownerSignature?.trim()
      ? `<text x="${f2(xRight + colRightW - 3)}" y="${f2(tb.y + tb.h * 0.93)}" text-anchor="end" class="ar" font-size="${lblFs * 0.9}" fill="${pal.textMuted}">${escapeXml(options.ownerSignature.trim())}</text>`
      : '',
    // Mid-Right cell (Floor / Height / Source)
    `<text x="${f2(xMid1 + colMid1W - 2.5)}" y="${f2(tb.y + tb.h * 0.19)}" text-anchor="end" class="ar" font-size="${lblFs}" fill="${pal.textMuted}">الطابق</text>`,
    `<text x="${f2(xMid1 + colMid1W - 2.5)}" y="${f2(tb.y + tb.h * 0.41)}" text-anchor="end" class="ar" font-size="${valFs}" font-weight="800" fill="${pal.textPrimary}">${escapeXml(options.floor.name)}</text>`,
    `<text x="${f2(xMid1 + colMid1W - 2.5)}" y="${f2(tb.y + tb.h * 0.68)}" text-anchor="end" class="ar" font-size="${lblFs}" fill="${pal.textMuted}">الارتفاع الكامل / المصدر</text>`,
    `<text x="${f2(xMid1 + colMid1W - 2.5)}" y="${f2(tb.y + tb.h * 0.89)}" text-anchor="end" class="ar" font-size="${valFs * 0.82}" font-weight="700" fill="${pal.textSecondary}">${escapeXml(s.sourceLabelAr)}</text>`,
    `<text x="${f2(xMid1 + 2.5)}" y="${f2(tb.y + tb.h * 0.89)}" text-anchor="start" class="num" font-size="${valFs * 0.82}" font-weight="700" fill="${pal.textPrimary}">H = ${s.floorHeightStr}</text>`,
    // Mid-Left cell (Engineering Summary)
    `<text x="${f2(xMid2 + colMid2W - 2.5)}" y="${f2(tb.y + tb.h * 0.19)}" text-anchor="end" class="ar" font-size="${lblFs}" fill="${pal.textMuted}">إجمالي المساحة الصافية</text>`,
    `<text x="${f2(xMid2 + colMid2W / 2)}" y="${f2(tb.y + tb.h * 0.41)}" text-anchor="middle" class="num" font-size="${valFs}" font-weight="800" fill="${pal.textPrimary}">${s.totalNetAreaM2.toFixed(2)} m²</text>`,
    `<text x="${f2(xMid2 + colMid2W - 2.5)}" y="${f2(tb.y + tb.h * 0.68)}" text-anchor="end" class="ar" font-size="${lblFs}" fill="${pal.textMuted}">أطوال الجدران المدمجة</text>`,
    `<text x="${f2(xMid2 + colMid2W / 2)}" y="${f2(tb.y + tb.h * 0.89)}" text-anchor="middle" class="num" font-size="${valFs * 0.78}" font-weight="700" fill="${pal.textSecondary}">${
      s.autoGeom
        ? `15cm: ${s.mergedLen15.toFixed(1)}m | 10cm: ${s.mergedLen10.toFixed(1)}m`
        : `Total: ${s.mergedLenOther.toFixed(1)} m`
    }</text>`,
    // Left cell (Scale, Unit, Date, Sheet Size)
    `<text x="${f2(xLeft + colLeftW - 2.5)}" y="${f2(tb.y + tb.h * 0.19)}" text-anchor="end" class="ar" font-size="${lblFs}" fill="${pal.textMuted}">المقياس / الورق</text>`,
    `<text x="${f2(xLeft + colLeftW / 2)}" y="${f2(tb.y + tb.h * 0.41)}" text-anchor="middle" class="num" font-size="${valFs}" font-weight="800" fill="${pal.textPrimary}">1:${s.scaleDenom} · ${options.sheetSize ?? 'A3'}${s.openingLayout.useSeparatePage ? ' · 1/2' : ''}</text>`,
    `<text x="${f2(xLeft + colLeftW - 2.5)}" y="${f2(tb.y + tb.h * 0.68)}" text-anchor="end" class="ar" font-size="${lblFs}" fill="${pal.textMuted}">التاريخ / الوحدة</text>`,
    `<text x="${f2(xLeft + colLeftW / 2)}" y="${f2(tb.y + tb.h * 0.89)}" text-anchor="middle" class="num" font-size="${valFs * 0.78}" font-weight="600" fill="${pal.textSecondary}">${s.dateStr} · m</text>`,
    `</g>`
  );

  parts.push(`</svg>`);
  return parts.filter(Boolean).join('\n');
}

export function buildArchitecturalSheetSvg(options: ArchitecturalSheetOptions): string {
  const pal = getSheetPalette(options.plotStyle ?? 'arch_bw');
  const s = prepareSheet(options);
  return buildArchitecturalSheetSvgFromPrepared(options, s, pal);
}

export function buildArchitecturalSheetSvgPages(options: ArchitecturalSheetOptions): string[] {
  const pal = getSheetPalette(options.plotStyle ?? 'arch_bw');
  const s = prepareSheet(options);
  const page1 = buildArchitecturalSheetSvgFromPrepared(options, s, pal);
  if (s.openingLayout.visible && s.openingLayout.useSeparatePage) {
    return [page1, renderOpeningSchedulesPageSvg(options, s, pal)];
  }
  return [page1];
}

// =============================================================================
// 2. DIRECT HIGH-DPI CANVAS RENDERER (guarantees crisp Arabic on all platforms)
// =============================================================================

function drawCanvasArc(
  ctx: CanvasRenderingContext2D,
  hx: number,
  hy: number,
  lx: number,
  ly: number,
  tx: number,
  ty: number
) {
  const r = Math.hypot(lx - hx, ly - hy);
  if (r < 0.05) return;
  const a1 = Math.atan2(ly - hy, lx - hx);
  const a2 = Math.atan2(ty - hy, tx - hx);
  const cross = (lx - hx) * (ty - hy) - (ly - hy) * (tx - hx);
  ctx.beginPath();
  ctx.arc(hx, hy, r, a1, a2, cross < 0);
  ctx.stroke();
}

function drawCanvasPoly(
  ctx: CanvasRenderingContext2D,
  pts: Pt2[],
  tx: (x: number) => number,
  ty: (y: number) => number
) {
  if (pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(tx(pts[0].x), ty(pts[0].y));
  for (let i = 1; i < pts.length; i++) ctx.lineTo(tx(pts[i].x), ty(pts[i].y));
  ctx.closePath();
}

function drawHaloText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  haloColor: string,
  haloWidth: number
) {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = haloColor;
  ctx.lineWidth = haloWidth;
  ctx.strokeText(text, x, y);
  ctx.fillText(text, x, y);
  ctx.restore();
}

function renderOpeningTableCanvas(
  ctx: CanvasRenderingContext2D,
  table: OpeningTableLayout,
  layout: OpeningSchedulesBandLayout,
  ox: number,
  oy: number,
  pal: SheetPalette
): void {
  if (!table.visible) return;
  const tx = ox + table.xMm;
  const ty = oy;
  const tw = table.widthMm;
  const th = table.heightMm;
  const titleH = layout.titleHeightMm;
  const colH = layout.colHeaderHeightMm;
  const rowH = layout.rowHeightMm;

  ctx.save();
  ctx.fillStyle = pal.paperBg;
  ctx.fillRect(tx, ty, tw, th);

  // Title bar
  ctx.fillStyle = pal.titleHeaderBg;
  ctx.fillRect(tx, ty, tw, titleH);
  ctx.strokeStyle = pal.borderInner;
  ctx.lineWidth = 0.28;
  ctx.beginPath();
  ctx.moveTo(tx, ty + titleH);
  ctx.lineTo(tx + tw, ty + titleH);
  ctx.stroke();

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.direction = 'rtl';
  ctx.font = `800 ${layout.titleFontMm}px ${SHEET_FONT_AR}`;
  ctx.fillStyle = pal.textPrimary;
  ctx.fillText(table.title, tx + tw / 2, ty + titleH / 2, tw - 3);

  if (table.isEmpty) {
    const bodyH = th - titleH;
    ctx.fillStyle = pal.titleBg;
    ctx.fillRect(tx, ty + titleH, tw, bodyH);
    ctx.font = `600 ${layout.cellFontMm}px ${SHEET_FONT_AR}`;
    ctx.fillStyle = pal.textMuted;
    ctx.fillText(table.emptyMessage, tx + tw / 2, ty + titleH + bodyH / 2, tw - 3);
    ctx.strokeStyle = pal.borderOuter;
    ctx.lineWidth = 0.34;
    ctx.strokeRect(tx, ty, tw, th);
    ctx.restore();
    return;
  }

  const chY = ty + titleH;
  const dataY = chY + colH;

  // Column header fill
  ctx.fillStyle = pal.titleBg;
  ctx.fillRect(tx, chY, tw, colH);

  // Alternating row tints & horizontal lines
  for (let r = 0; r < table.rowCount; r++) {
    const ry = dataY + r * rowH;
    if (r % 2 === 1) {
      ctx.save();
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = pal.titleBg;
      ctx.fillRect(tx, ry, tw, rowH);
      ctx.restore();
    }
    if (r > 0) {
      ctx.save();
      ctx.globalAlpha = 0.7;
      ctx.strokeStyle = pal.titleRule;
      ctx.lineWidth = 0.13;
      ctx.beginPath();
      ctx.moveTo(tx, ry);
      ctx.lineTo(tx + tw, ry);
      ctx.stroke();
      ctx.restore();
    }
  }

  ctx.strokeStyle = pal.borderInner;
  ctx.lineWidth = 0.24;
  ctx.beginPath();
  ctx.moveTo(tx, dataY);
  ctx.lineTo(tx + tw, dataY);
  ctx.stroke();

  // Groups & columns
  for (const grp of table.groups) {
    if (grp.groupIndex > 0) {
      const gxRight = ox + grp.xMm + grp.widthMm;
      ctx.strokeStyle = pal.borderOuter;
      ctx.lineWidth = 0.34;
      ctx.beginPath();
      ctx.moveTo(gxRight, chY);
      ctx.lineTo(gxRight, ty + th);
      ctx.stroke();
    }
    grp.columns.forEach((col, cIdx) => {
      if (cIdx > 0) {
        const cxRight = ox + col.xMm + col.widthMm;
        ctx.save();
        ctx.globalAlpha = 0.75;
        ctx.strokeStyle = pal.titleRule;
        ctx.lineWidth = 0.13;
        ctx.beginPath();
        ctx.moveTo(cxRight, chY);
        ctx.lineTo(cxRight, ty + th);
        ctx.stroke();
        ctx.restore();
      }
      const centerX = ox + col.centerXMm;
      const maxTextW = Math.max(2, col.widthMm - 1.2);
      ctx.direction = 'rtl';
      ctx.font = `700 ${layout.colFontMm}px ${SHEET_FONT_AR}`;
      ctx.fillStyle = pal.textSecondary;
      ctx.fillText(col.label, centerX, chY + colH / 2, maxTextW);

      for (let r = 0; r < table.rowCount; r++) {
        const item = grp.rows[r];
        if (!item) continue;
        const text = getOpeningCellText(item, col.key, false);
        const midY = dataY + r * rowH + rowH / 2;
        const fw = col.key === 'code' || col.key === 'count' ? 700 : 500;
        ctx.direction = col.isNumeric ? 'ltr' : 'rtl';
        ctx.font = `${fw} ${layout.cellFontMm}px ${col.isNumeric ? SHEET_FONT_NUM : SHEET_FONT_AR}`;
        ctx.fillStyle = col.key === 'code' || col.key === 'count' ? pal.textPrimary : pal.textSecondary;
        ctx.fillText(text, centerX, midY, maxTextW);
      }
    });
  }

  ctx.strokeStyle = pal.borderOuter;
  ctx.lineWidth = 0.34;
  ctx.strokeRect(tx, ty, tw, th);
  ctx.restore();
}

function renderOpeningSchedulesCanvas(
  ctx: CanvasRenderingContext2D,
  layout: OpeningSchedulesBandLayout,
  ox: number,
  oy: number,
  pal: SheetPalette
): void {
  if (!layout.visible) return;
  renderOpeningTableCanvas(ctx, layout.doors, layout, ox, oy, pal);
  renderOpeningTableCanvas(ctx, layout.windows, layout, ox, oy, pal);
}

function renderOpeningSchedulesPageCanvas(
  options: ArchitecturalSheetOptions,
  s: PreparedSheet,
  pal: SheetPalette,
  targetLongSidePx?: number
): HTMLCanvasElement {
  const isA3 = s.widthMm > 350;
  const longSide = targetLongSidePx ?? (isA3 ? 3508 : 2970);
  const pxPerMm = longSide / s.widthMm;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(s.widthMm * pxPerMm);
  canvas.height = Math.round(s.heightMm * pxPerMm);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  ctx.scale(pxPerMm, pxPerMm);

  const m = s.marginMm;
  const ip = s.innerPadMm;
  const fx = m + ip;
  const fy = m + ip;
  const fw = s.widthMm - 2 * fx;
  const fh = s.heightMm - 2 * fy;
  const hdrH = isA3 ? 16 : 13;
  const ftrH = isA3 ? 18 : 15;

  ctx.fillStyle = pal.paperBg;
  ctx.fillRect(0, 0, s.widthMm, s.heightMm);
  ctx.strokeStyle = pal.borderOuter;
  ctx.lineWidth = 0.65;
  ctx.strokeRect(m, m, s.widthMm - 2 * m, s.heightMm - 2 * m);
  ctx.strokeStyle = pal.borderInner;
  ctx.lineWidth = 0.22;
  ctx.strokeRect(fx, fy, fw, fh);

  // Header band
  ctx.fillStyle = pal.titleHeaderBg;
  ctx.strokeStyle = pal.borderOuter;
  ctx.lineWidth = 0.4;
  ctx.fillRect(fx, fy, fw, hdrH);
  ctx.strokeRect(fx, fy, fw, hdrH);

  ctx.textBaseline = 'middle';
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.font = `800 ${isA3 ? 4.2 : 3.3}px ${SHEET_FONT_AR}`;
  ctx.fillStyle = pal.textPrimary;
  ctx.fillText('جداول الأبواب والنوافذ', fx + fw - 4, fy + hdrH * 0.4);
  ctx.font = `600 ${isA3 ? 2.2 : 1.75}px ${SHEET_FONT_AR}`;
  ctx.fillStyle = pal.textSecondary;
  ctx.fillText(
    `${options.projectName || 'مخطط مسح هندسي'}${options.buildingName ? ` · ${options.buildingName}` : ''} · ${options.floor.name}`,
    fx + fw - 4,
    fy + hdrH * 0.74,
    fw * 0.7
  );

  ctx.textAlign = 'left';
  ctx.font = `800 ${isA3 ? 2.8 : 2.2}px ${SHEET_FONT_AR}`;
  ctx.fillStyle = pal.textPrimary;
  ctx.fillText('صفحة 2 / 2', fx + 4, fy + hdrH * 0.42);
  ctx.font = `500 ${isA3 ? 1.9 : 1.55}px ${SHEET_FONT_AR}`;
  ctx.fillStyle = pal.textMuted;
  ctx.fillText('ملحق المخطط المعماري', fx + 4, fy + hdrH * 0.75);

  renderOpeningSchedulesCanvas(ctx, s.openingLayout, fx, fy + hdrH + 3, pal);

  // Footer band
  const ftrY = fy + fh - ftrH;
  ctx.fillStyle = pal.titleBg;
  ctx.strokeStyle = pal.borderOuter;
  ctx.lineWidth = 0.4;
  ctx.fillRect(fx, ftrY, fw, ftrH);
  ctx.strokeRect(fx, ftrY, fw, ftrH);

  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.font = `700 ${isA3 ? 2.4 : 1.95}px ${SHEET_FONT_AR}`;
  ctx.fillStyle = pal.textPrimary;
  ctx.fillText(
    `إجمالي الأبواب: ${s.openingLayout.doors.totalQuantity} (${s.openingLayout.doors.itemCount} نوع)  |  إجمالي النوافذ: ${s.openingLayout.windows.totalQuantity} (${s.openingLayout.windows.itemCount} نوع)`,
    fx + fw - 4,
    ftrY + ftrH / 2
  );
  ctx.direction = 'ltr';
  ctx.textAlign = 'left';
  ctx.font = `700 ${isA3 ? 2.3 : 1.85}px ${SHEET_FONT_NUM}`;
  ctx.fillStyle = pal.textSecondary;
  ctx.fillText(`${options.sheetSize ?? 'A3'} · 2/2 · ${s.dateStr} · NTS`, fx + 4, ftrY + ftrH / 2);

  return canvas;
}

function renderArchitecturalSheetCanvasFromPrepared(
  options: ArchitecturalSheetOptions,
  s: PreparedSheet,
  pal: SheetPalette,
  targetLongSidePx?: number
): HTMLCanvasElement {
  const isA3 = s.widthMm > 350;

  // Default 3508 x 2480 for A3 (8.7 MP — safely under iOS Safari's 16 MP canvas ceiling!)
  // and 2970 x 2100 for A4 (6.2 MP — ~254 DPI razor sharp!)
  const longSide = targetLongSidePx ?? (isA3 ? 3508 : 2970);
  const pxPerMm = longSide / s.widthMm;
  const cw = Math.round(s.widthMm * pxPerMm);
  const ch = Math.round(s.heightMm * pxPerMm);

  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  // Work cleanly in sheet millimeters via uniform scale!
  ctx.scale(pxPerMm, pxPerMm);

  const txA = (wx: number) => s.worldOriginX + (wx + s.autoOffsetM.x) * s.mmPerMeter;
  const tyA = (wy: number) => s.worldOriginY + (wy + s.autoOffsetM.y) * s.mmPerMeter;
  const txM = (wx: number) => s.worldOriginX + (wx + s.manualOffsetM.x) * s.mmPerMeter;
  const tyM = (wyUp: number) => s.worldOriginY + (-wyUp + s.manualOffsetM.y) * s.mmPerMeter;

  const lwMainWall = isA3 ? 0.38 : 0.3;
  const lwSubWall = isA3 ? 0.24 : 0.2;
  const lwHatch = 0.08;
  const lwOpening = isA3 ? 0.16 : 0.13;
  const lwArc = isA3 ? 0.11 : 0.09;
  const lwFixture = 0.11;
  const lwDim = 0.1;
  const lwTick = 0.22;

  // Paper background
  ctx.fillStyle = pal.paperBg;
  ctx.fillRect(0, 0, s.widthMm, s.heightMm);

  // Double-line border
  const m = s.marginMm;
  const ip = s.innerPadMm;
  ctx.strokeStyle = pal.borderOuter;
  ctx.lineWidth = 0.65;
  ctx.strokeRect(m, m, s.widthMm - 2 * m, s.heightMm - 2 * m);
  ctx.strokeStyle = pal.borderInner;
  ctx.lineWidth = 0.22;
  ctx.strokeRect(m + ip, m + ip, s.widthMm - 2 * (m + ip), s.heightMm - 2 * (m + ip));

  // Plan background
  ctx.fillStyle = pal.planBg;
  ctx.fillRect(s.planBox.x, s.planBox.y, s.planBox.w, s.planBox.h);

  // Clip to plan viewport
  ctx.save();
  ctx.beginPath();
  ctx.rect(s.planBox.x + 0.5, s.planBox.y + 0.5, s.planBox.w - 1, s.planBox.h - 1);
  ctx.clip();

  if (s.autoGeom) {
    const g = s.autoGeom;

    // Wet zones
    if (g.wetZoneRects.length > 0) {
      ctx.fillStyle = pal.wetZoneFill;
      for (const r of g.wetZoneRects) {
        ctx.fillRect(txA(r.x), tyA(r.y), r.w * s.mmPerMeter, r.h * s.mmPerMeter);
      }
    }

    // Sanitary fixtures
    if (g.sanitaryFixtures.length > 0) {
      ctx.strokeStyle = pal.fixtureStroke;
      ctx.fillStyle = pal.fixtureFill;
      ctx.lineWidth = lwFixture;
      for (const fx of g.sanitaryFixtures) {
        for (const r of fx.rects) {
          ctx.fillRect(txA(r.x), tyA(r.y), r.w * s.mmPerMeter, r.h * s.mmPerMeter);
          ctx.strokeRect(txA(r.x), tyA(r.y), r.w * s.mmPerMeter, r.h * s.mmPerMeter);
        }
        for (const el of fx.ellipses) {
          ctx.beginPath();
          ctx.ellipse(txA(el.cx), tyA(el.cy), el.rx * s.mmPerMeter, el.ry * s.mmPerMeter, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        for (const c of fx.circles) {
          ctx.beginPath();
          ctx.arc(txA(c.cx), tyA(c.cy), c.r * s.mmPerMeter, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }

    const drawWallLayer = (
      union: typeof g.mainWalls,
      hatch: typeof g.mainHatch,
      fill: string,
      hatchColor: string,
      stroke: string,
      lw: number
    ) => {
      if (union.fillRects.length === 0) return;
      ctx.fillStyle = fill;
      for (const r of union.fillRects) {
        ctx.fillRect(txA(r.x), tyA(r.y), r.w * s.mmPerMeter + 0.04, r.h * s.mmPerMeter + 0.04);
      }
      if (hatch.length > 0) {
        ctx.strokeStyle = hatchColor;
        ctx.lineWidth = lwHatch;
        ctx.beginPath();
        for (const h of hatch) {
          ctx.moveTo(txA(h.x1), tyA(h.y1));
          ctx.lineTo(txA(h.x2), tyA(h.y2));
        }
        ctx.stroke();
      }
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lw;
      ctx.lineJoin = 'miter';
      for (const loop of union.loops) {
        drawCanvasPoly(ctx, loop, txA, tyA);
        ctx.stroke();
      }
    };

    drawWallLayer(g.subWalls, g.subHatch, pal.subWallFill, pal.subWallHatch, pal.subWallStroke, lwSubWall);
    drawWallLayer(g.mainWalls, g.mainHatch, pal.mainWallFill, pal.mainWallHatch, pal.mainWallStroke, lwMainWall);

    // Windows
    for (const win of g.windows) {
      ctx.fillStyle = pal.openingCutFill;
      ctx.fillRect(txA(win.cutRect.x), tyA(win.cutRect.y), win.cutRect.w * s.mmPerMeter, win.cutRect.h * s.mmPerMeter);
      ctx.strokeStyle = pal.windowStroke;
      ctx.lineWidth = lwOpening;
      ctx.beginPath();
      for (const l of [...win.jambs, ...win.sillLines]) {
        ctx.moveTo(txA(l.x1), tyA(l.y1));
        ctx.lineTo(txA(l.x2), tyA(l.y2));
      }
      ctx.stroke();
      ctx.strokeStyle = pal.windowGlassStroke;
      ctx.lineWidth = lwArc;
      ctx.beginPath();
      for (const l of [...win.glazingLines, ...win.mullions]) {
        ctx.moveTo(txA(l.x1), tyA(l.y1));
        ctx.lineTo(txA(l.x2), tyA(l.y2));
      }
      ctx.stroke();
    }

    // Doors
    for (const door of g.doors) {
      const stroke = door.isAluminum ? pal.doorAlumStroke : pal.doorStroke;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lwOpening;
      ctx.beginPath();
      for (const j of door.jambs) {
        ctx.moveTo(txA(j.x1), tyA(j.y1));
        ctx.lineTo(txA(j.x2), tyA(j.y2));
      }
      ctx.stroke();
      if (door.threshold) {
        ctx.save();
        ctx.setLineDash([0.6, 0.45]);
        ctx.lineWidth = lwArc * 0.85;
        ctx.beginPath();
        ctx.moveTo(txA(door.threshold.x1), tyA(door.threshold.y1));
        ctx.lineTo(txA(door.threshold.x2), tyA(door.threshold.y2));
        ctx.stroke();
        ctx.restore();
      }
      for (const lf of door.leaves) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = lwArc;
        drawCanvasArc(ctx, txA(lf.hx), tyA(lf.hy), txA(lf.lx), tyA(lf.ly), txA(lf.tx), tyA(lf.ty));
        ctx.fillStyle = pal.doorLeafFill;
        ctx.lineWidth = lwOpening;
        drawCanvasPoly(ctx, lf.leafPoly, txA, tyA);
        ctx.fill();
        ctx.stroke();
      }
    }

    // Room & stall labels
    for (const lbl of g.labels) {
      const cx = txA(lbl.cx);
      const cy = tyA(lbl.cy);
      const tSize = Math.max(isA3 ? 1.85 : 1.5, Math.min(isA3 ? 4.4 : 3.4, lbl.titleFontM * s.mmPerMeter));
      const dSize = Math.max(isA3 ? 1.45 : 1.2, Math.min(isA3 ? 2.9 : 2.3, lbl.dimsFontM * s.mmPerMeter));
      const lineGap = 1.42;
      const lines: Array<{ text: string; size: number; rtl: boolean; weight: number; fill: string }> = [
        { text: lbl.title, size: tSize, rtl: true, weight: 700, fill: pal.textPrimary },
      ];
      if (lbl.dimsLine && tSize >= 1.7) {
        lines.push({ text: lbl.dimsLine, size: dSize, rtl: false, weight: 600, fill: pal.textSecondary });
      }
      if (lbl.areaLine && tSize >= 1.65) {
        lines.push({ text: lbl.areaLine, size: dSize, rtl: false, weight: 600, fill: pal.textMuted });
      }
      const totalH = lines.reduce((acc, ln, i) => acc + ln.size * (i === 0 ? 1 : lineGap), 0);
      let curY = cy - totalH / 2 + lines[0].size * 0.5;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < lines.length; i++) {
        const ln = lines[i];
        if (i > 0) curY += ln.size * lineGap;
        ctx.direction = ln.rtl ? 'rtl' : 'ltr';
        ctx.font = `${ln.weight} ${ln.size}px ${ln.rtl ? SHEET_FONT_AR : SHEET_FONT_NUM}`;
        ctx.fillStyle = ln.fill;
        drawHaloText(ctx, ln.text, cx, curY, pal.textHalo, Math.max(0.45, ln.size * 0.28));
      }
    }

    // Multi-tier chain dimensions
    const dimFont = isA3 ? 2.1 : 1.7;
    const tickHalfMm = isA3 ? 1.0 : 0.8;
    const gapMm = 0.8;
    const overMm = 0.9;
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    for (const cd of g.chainDimensions) {
      const x1 = txA(cd.x1);
      const y1 = tyA(cd.y1);
      const x2 = txA(cd.x2);
      const y2 = tyA(cd.y2);
      const ox1 = txA(cd.ox1);
      const oy1 = tyA(cd.oy1);
      const ox2 = txA(cd.ox2);
      const oy2 = tyA(cd.oy2);
      const spanMm = Math.hypot(x2 - x1, y2 - y1);

      ctx.strokeStyle = pal.dimStroke;
      ctx.lineWidth = lwDim;
      ctx.beginPath();
      ctx.moveTo(ox1 + cd.nx * gapMm, oy1 + cd.ny * gapMm);
      ctx.lineTo(x1 + cd.nx * overMm, y1 + cd.ny * overMm);
      ctx.moveTo(ox2 + cd.nx * gapMm, oy2 + cd.ny * gapMm);
      ctx.lineTo(x2 + cd.nx * overMm, y2 + cd.ny * overMm);
      ctx.stroke();

      ctx.lineWidth = cd.tier === 3 ? lwDim * 1.4 : lwDim;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      const ang = Math.atan2(y2 - y1, x2 - x1) + Math.PI / 4;
      const dtx = Math.cos(ang) * tickHalfMm;
      const dty = Math.sin(ang) * tickHalfMm;
      ctx.lineWidth = lwTick;
      ctx.beginPath();
      ctx.moveTo(x1 - dtx, y1 - dty);
      ctx.lineTo(x1 + dtx, y1 + dty);
      ctx.moveTo(x2 - dtx, y2 - dty);
      ctx.lineTo(x2 + dtx, y2 + dty);
      ctx.stroke();

      if (spanMm >= 2.8) {
        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2;
        const label = cd.tier === 3 ? `${cd.lengthM.toFixed(2)} m` : cd.lengthM.toFixed(2);
        const fs = spanMm < 5.2 ? dimFont * 0.78 : cd.tier === 3 ? dimFont * 1.08 : dimFont;
        ctx.font = `${cd.tier === 3 ? 700 : 600} ${fs}px ${SHEET_FONT_NUM}`;
        ctx.fillStyle = pal.dimText;
        if (cd.side === 'top' || cd.side === 'bottom') {
          drawHaloText(ctx, label, mx, my - 0.65, pal.textHalo, 0.5);
        } else {
          ctx.save();
          ctx.translate(mx - 0.65, my);
          ctx.rotate(-Math.PI / 2);
          drawHaloText(ctx, label, 0, 0, pal.textHalo, 0.5);
          ctx.restore();
        }
      }
    }

    // Pinned manual measurements
    const mFont = isA3 ? 2.05 : 1.65;
    const mTick = isA3 ? 0.95 : 0.75;
    for (const mm of g.manualMeasurements) {
      const d1x = txA(mm.d1x);
      const d1y = tyA(mm.d1y);
      const d2x = txA(mm.d2x);
      const d2y = tyA(mm.d2y);
      const ang = Math.atan2(d2y - d1y, d2x - d1x);
      const tAng = ang + Math.PI / 4;
      const dtx = Math.cos(tAng) * mTick;
      const dty = Math.sin(tAng) * mTick;

      ctx.strokeStyle = pal.dimManualStroke;
      ctx.lineWidth = lwDim;
      ctx.beginPath();
      ctx.moveTo(txA(mm.ext1Start.x), tyA(mm.ext1Start.y));
      ctx.lineTo(txA(mm.ext1End.x), tyA(mm.ext1End.y));
      ctx.moveTo(txA(mm.ext2Start.x), tyA(mm.ext2Start.y));
      ctx.lineTo(txA(mm.ext2End.x), tyA(mm.ext2End.y));
      ctx.stroke();

      ctx.lineWidth = lwDim * 1.25;
      ctx.beginPath();
      ctx.moveTo(d1x, d1y);
      ctx.lineTo(d2x, d2y);
      ctx.stroke();

      ctx.lineWidth = lwTick;
      ctx.beginPath();
      ctx.moveTo(d1x - dtx, d1y - dty);
      ctx.lineTo(d1x + dtx, d1y + dty);
      ctx.moveTo(d2x - dtx, d2y - dty);
      ctx.lineTo(d2x + dtx, d2y + dty);
      ctx.stroke();

      let deg = (ang * 180) / Math.PI;
      if (deg > 90 || deg <= -90) deg += 180;
      const mx = (d1x + d2x) / 2;
      const my = (d1y + d2y) / 2;
      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate((deg * Math.PI) / 180);
      ctx.font = `700 ${mFont}px ${SHEET_FONT_NUM}`;
      ctx.fillStyle = pal.dimManualText;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      drawHaloText(ctx, `${mm.valueM.toFixed(2)} m`, 0, -0.7, pal.textHalo, 0.55);
      ctx.restore();
    }
  }

  // Manual CAD on Canvas (if requested)
  if (s.manualPlan) {
    const mp = s.manualPlan;
    const joins = computeWallJoinGeometry(mp.walls);
    for (const wall of mp.walls) {
      const len = wallLength(wall);
      if (len < 0.01) continue;
      const ux = (wall.x2 - wall.x1) / len;
      const uy = (wall.y2 - wall.y1) / len;
      const nx = -uy;
      const ny = ux;
      const ht = wall.thickness / 2;
      const endJoin = joins.ends.get(wall.id);
      for (const seg of getWallOpeningSegments(wall)) {
        const p1x = wall.x1 + ux * seg.start;
        const p1y = wall.y1 + uy * seg.start;
        const p2x = wall.x1 + ux * seg.end;
        const p2y = wall.y1 + uy * seg.end;
        if (!seg.opening) {
          const atS = seg.start <= 0.02 && Boolean(endJoin);
          const atE = seg.end >= len - 0.02 && Boolean(endJoin);
          const pts = [
            atS ? endJoin!.start.left : { x: p1x + nx * ht, y: p1y + ny * ht },
            atE ? endJoin!.end.left : { x: p2x + nx * ht, y: p2y + ny * ht },
            atE ? endJoin!.end.right : { x: p2x - nx * ht, y: p2y - ny * ht },
            atS ? endJoin!.start.right : { x: p1x - nx * ht, y: p1y - ny * ht },
          ];
          ctx.fillStyle = pal.mainWallFill;
          ctx.strokeStyle = pal.mainWallStroke;
          ctx.lineWidth = lwMainWall;
          drawCanvasPoly(ctx, pts, txM, tyM);
          ctx.fill();
          ctx.stroke();
        } else if (seg.opening.kind === 'window') {
          ctx.strokeStyle = pal.windowStroke;
          ctx.lineWidth = lwOpening;
          ctx.beginPath();
          ctx.moveTo(txM(p1x - nx * ht), tyM(p1y - ny * ht));
          ctx.lineTo(txM(p1x + nx * ht), tyM(p1y + ny * ht));
          ctx.moveTo(txM(p2x - nx * ht), tyM(p2y - ny * ht));
          ctx.lineTo(txM(p2x + nx * ht), tyM(p2y + ny * ht));
          ctx.moveTo(txM(p1x + nx * ht), tyM(p1y + ny * ht));
          ctx.lineTo(txM(p2x + nx * ht), tyM(p2y + ny * ht));
          ctx.moveTo(txM(p1x - nx * ht), tyM(p1y - ny * ht));
          ctx.lineTo(txM(p2x - nx * ht), tyM(p2y - ny * ht));
          ctx.stroke();
          ctx.strokeStyle = pal.windowGlassStroke;
          ctx.lineWidth = lwArc;
          ctx.beginPath();
          ctx.moveTo(txM(p1x + nx * ht * 0.25), tyM(p1y + ny * ht * 0.25));
          ctx.lineTo(txM(p2x + nx * ht * 0.25), tyM(p2y + ny * ht * 0.25));
          ctx.moveTo(txM(p1x - nx * ht * 0.25), tyM(p1y - ny * ht * 0.25));
          ctx.lineTo(txM(p2x - nx * ht * 0.25), tyM(p2y - ny * ht * 0.25));
          ctx.stroke();
        } else {
          const swing = seg.opening.swingDir === -1 ? -1 : 1;
          const hingeStart = seg.opening.hingeSide !== -1;
          const opLen = Math.hypot(p2x - p1x, p2y - p1y);
          const hx = hingeStart ? p1x : p2x;
          const hy = hingeStart ? p1y : p2y;
          const lx = hingeStart ? p2x : p1x;
          const ly = hingeStart ? p2y : p1y;
          const opx = hx + nx * swing * opLen;
          const opy = hy + ny * swing * opLen;
          ctx.strokeStyle = pal.doorStroke;
          ctx.lineWidth = lwOpening * 1.4;
          ctx.beginPath();
          ctx.moveTo(txM(hx), tyM(hy));
          ctx.lineTo(txM(opx), tyM(opy));
          ctx.stroke();
          ctx.lineWidth = lwArc;
          drawCanvasArc(ctx, txM(hx), tyM(hy), txM(lx), tyM(ly), txM(opx), tyM(opy));
        }
      }
    }
    for (const col of mp.columns) {
      ctx.fillStyle = pal.columnFill;
      ctx.strokeStyle = pal.columnStroke;
      ctx.lineWidth = lwMainWall * 0.9;
      drawCanvasPoly(ctx, getColumnCorners(col), txM, tyM);
      ctx.fill();
      ctx.stroke();
    }
    ctx.strokeStyle = pal.sketchStroke;
    ctx.lineWidth = 0.16;
    for (const sl of mp.sketchLines) {
      ctx.beginPath();
      ctx.moveTo(txM(sl.x1), tyM(sl.y1));
      ctx.lineTo(txM(sl.x2), tyM(sl.y2));
      ctx.stroke();
    }
    for (const rc of mp.rectangles ?? []) {
      const rx = txM(Math.min(rc.x, rc.x + rc.width));
      const ry = tyM(Math.max(rc.y, rc.y + rc.height));
      ctx.strokeRect(rx, ry, Math.abs(rc.width) * s.mmPerMeter, Math.abs(rc.height) * s.mmPerMeter);
    }
    for (const ci of mp.circles ?? []) {
      ctx.beginPath();
      ctx.arc(txM(ci.cx), tyM(ci.cy), ci.radius * s.mmPerMeter, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (const room of mp.rooms) {
      const cx = txM(room.labelX);
      const cy = tyM(room.labelY);
      const fs = isA3 ? 2.8 : 2.2;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.direction = 'rtl';
      ctx.font = `700 ${fs}px ${SHEET_FONT_AR}`;
      ctx.fillStyle = pal.textPrimary;
      drawHaloText(ctx, room.label || room.code, cx, cy - 1.2, pal.textHalo, 0.6);
      ctx.direction = 'ltr';
      ctx.font = `600 ${fs * 0.72}px ${SHEET_FONT_NUM}`;
      ctx.fillStyle = pal.textSecondary;
      drawHaloText(ctx, `A = ${room.area.toFixed(2)} m²`, cx, cy + 1.8, pal.textHalo, 0.5);
    }
  }

  ctx.restore(); // end plan clip

  // North Arrow
  const naR = isA3 ? 6.2 : 4.8;
  const naCx = s.planBox.x + s.planBox.w - naR - 5;
  const naCy = s.planBox.y + naR + 6;
  ctx.fillStyle = pal.paperBg;
  ctx.strokeStyle = pal.borderInner;
  ctx.lineWidth = 0.22;
  ctx.beginPath();
  ctx.arc(naCx, naCy, naR, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = pal.textPrimary;
  ctx.strokeStyle = pal.textPrimary;
  ctx.lineWidth = 0.16;
  ctx.beginPath();
  ctx.moveTo(naCx, naCy - naR + 0.9);
  ctx.lineTo(naCx, naCy + naR * 0.35);
  ctx.lineTo(naCx + naR * 0.44, naCy + naR * 0.52);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = pal.paperBg;
  ctx.beginPath();
  ctx.moveTo(naCx, naCy - naR + 0.9);
  ctx.lineTo(naCx, naCy + naR * 0.35);
  ctx.lineTo(naCx - naR * 0.44, naCy + naR * 0.52);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.direction = 'ltr';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.font = `800 ${isA3 ? 2.8 : 2.2}px ${SHEET_FONT_NUM}`;
  ctx.fillStyle = pal.textPrimary;
  ctx.fillText('N', naCx, naCy - naR - 0.9);

  // Graphic Scale Bar
  const sbMeters = chooseGraphicScaleMeters(s.mmPerMeter, isA3 ? 62 : 44);
  const sbW = sbMeters * s.mmPerMeter;
  const sbH = isA3 ? 2.0 : 1.6;
  const sbX = s.planBox.x + 6;
  const sbY = s.planBox.y + s.planBox.h - 6.2;
  const segW = sbW / 4;
  ctx.lineWidth = 0.18;
  ctx.strokeStyle = pal.textPrimary;
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i % 2 === 0 ? pal.textPrimary : pal.paperBg;
    ctx.fillRect(sbX + i * segW, sbY, segW, sbH);
    ctx.strokeRect(sbX + i * segW, sbY, segW, sbH);
  }
  const sbFont = isA3 ? 2.0 : 1.6;
  ctx.font = `600 ${sbFont}px ${SHEET_FONT_NUM}`;
  ctx.fillStyle = pal.textSecondary;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText('0', sbX, sbY - 0.7);
  ctx.fillText(f2(sbMeters / 2), sbX + sbW / 2, sbY - 0.7);
  ctx.fillStyle = pal.textPrimary;
  ctx.font = `700 ${sbFont}px ${SHEET_FONT_NUM}`;
  ctx.fillText(`${sbMeters} m`, sbX + sbW, sbY - 0.7);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = pal.textMuted;
  ctx.fillText(`1:${s.scaleDenom}`, sbX + sbW + 3, sbY + sbH / 2);

  // Room Schedule
  if (s.scheduleBox) {
    const sb = s.scheduleBox;
    const hdrH = isA3 ? 7.2 : 5.8;
    const colHdrH = isA3 ? 5.6 : 4.6;
    const rowH = isA3 ? 5.0 : 4.2;
    const maxRows = Math.max(1, Math.floor((sb.h - hdrH - colHdrH - 6) / rowH));
    const shown = s.scheduleRows.slice(0, maxRows);
    const extra = s.scheduleRows.length - shown.length;

    ctx.fillStyle = pal.titleBg;
    ctx.strokeStyle = pal.borderInner;
    ctx.lineWidth = 0.28;
    ctx.fillRect(sb.x, sb.y, sb.w, sb.h);
    ctx.strokeRect(sb.x, sb.y, sb.w, sb.h);

    ctx.fillStyle = pal.titleHeaderBg;
    ctx.lineWidth = 0.24;
    ctx.fillRect(sb.x, sb.y, sb.w, hdrH);
    ctx.strokeRect(sb.x, sb.y, sb.w, hdrH);

    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${isA3 ? 2.8 : 2.2}px ${SHEET_FONT_AR}`;
    ctx.fillStyle = pal.textPrimary;
    ctx.fillText('جدول الفراغات', sb.x + sb.w / 2, sb.y + hdrH / 2);

    const cNum = sb.w * 0.09;
    const cName = sb.w * 0.36;
    const cDims = sb.w * 0.23;
    const cArea = sb.w * 0.14;
    const cOpen = sb.w - cNum - cName - cDims - cArea;
    const xOpen = sb.x;
    const xArea = xOpen + cOpen;
    const xDims = xArea + cArea;
    const xName = xDims + cDims;
    const xNum = xName + cName;
    const chY = sb.y + hdrH;
    const chFont = isA3 ? 1.85 : 1.5;

    ctx.strokeStyle = pal.titleRule;
    ctx.lineWidth = 0.22;
    ctx.beginPath();
    ctx.moveTo(sb.x, chY + colHdrH);
    ctx.lineTo(sb.x + sb.w, chY + colHdrH);
    ctx.stroke();

    ctx.font = `700 ${chFont}px ${SHEET_FONT_AR}`;
    ctx.fillStyle = pal.textSecondary;
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.fillText('#', xNum + cNum / 2, chY + colHdrH / 2);
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillText('الفراغ', xName + cName - 1.2, chY + colHdrH / 2);
    ctx.textAlign = 'center';
    ctx.fillText('الأبعاد (م)', xDims + cDims / 2, chY + colHdrH / 2);
    ctx.fillText('م²', xArea + cArea / 2, chY + colHdrH / 2);
    ctx.fillText('فتحات', xOpen + cOpen / 2, chY + colHdrH / 2);

    const rFont = isA3 ? 1.8 : 1.45;
    shown.forEach((row, i) => {
      const ry = chY + colHdrH + i * rowH;
      const midY = ry + rowH / 2;
      const shortName = row.name.length > 18 ? `${row.name.slice(0, 17)}…` : row.name;
      ctx.strokeStyle = pal.titleRule;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 0.1;
      ctx.beginPath();
      ctx.moveTo(sb.x, ry + rowH);
      ctx.lineTo(sb.x + sb.w, ry + rowH);
      ctx.stroke();
      ctx.globalAlpha = 1;

      ctx.direction = 'ltr';
      ctx.textAlign = 'center';
      ctx.font = `400 ${rFont}px ${SHEET_FONT_NUM}`;
      ctx.fillStyle = pal.textMuted;
      ctx.fillText(String(row.index), xNum + cNum / 2, midY);

      ctx.direction = 'rtl';
      ctx.textAlign = 'right';
      ctx.font = `600 ${rFont}px ${SHEET_FONT_AR}`;
      ctx.fillStyle = pal.textPrimary;
      ctx.fillText(shortName, xName + cName - 1.2, midY);

      ctx.direction = 'ltr';
      ctx.textAlign = 'center';
      ctx.font = `400 ${rFont * 0.92}px ${SHEET_FONT_NUM}`;
      ctx.fillStyle = pal.textSecondary;
      ctx.fillText(row.dims, xDims + cDims / 2, midY);

      ctx.font = `700 ${rFont}px ${SHEET_FONT_NUM}`;
      ctx.fillStyle = pal.textPrimary;
      ctx.fillText(row.area, xArea + cArea / 2, midY);

      ctx.font = `400 ${rFont * 0.88}px ${SHEET_FONT_NUM}`;
      ctx.fillStyle = pal.textMuted;
      ctx.fillText(row.openings, xOpen + cOpen / 2, midY);
    });

    if (extra > 0) {
      ctx.direction = 'rtl';
      ctx.textAlign = 'center';
      ctx.font = `600 ${rFont}px ${SHEET_FONT_AR}`;
      ctx.fillStyle = pal.textMuted;
      ctx.fillText(`+ ${extra} فراغات إضافية`, sb.x + sb.w / 2, chY + colHdrH + shown.length * rowH + 2.8);
    }

    const fy = sb.y + sb.h - 5.4;
    ctx.fillStyle = pal.titleHeaderBg;
    ctx.strokeStyle = pal.borderInner;
    ctx.lineWidth = 0.22;
    ctx.fillRect(sb.x, fy, sb.w, 5.4);
    ctx.strokeRect(sb.x, fy, sb.w, 5.4);
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.font = `700 ${chFont}px ${SHEET_FONT_AR}`;
    ctx.fillStyle = pal.textPrimary;
    ctx.fillText('المجموع الصافي', xName + cName - 1.2, fy + 2.7);
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.font = `800 ${chFont}px ${SHEET_FONT_NUM}`;
    ctx.fillText(s.totalNetAreaM2.toFixed(2), xArea + cArea / 2, fy + 2.7);
    ctx.font = `600 ${chFont * 0.88}px ${SHEET_FONT_NUM}`;
    ctx.fillStyle = pal.textSecondary;
    ctx.fillText('m²', xOpen + cOpen / 2, fy + 2.7);
  }

  // Dynamic Doors & Windows Schedules (inline band above Title Block)
  if (s.openingBandBox) {
    renderOpeningSchedulesCanvas(ctx, s.openingLayout, s.openingBandBox.x, s.openingBandBox.y, pal);
  }

  // RTL Title Block
  const tb = s.titleBox;
  const colRightW = tb.w * 0.34;
  const colMid1W = tb.w * 0.22;
  const colMid2W = tb.w * 0.24;
  const colLeftW = tb.w - colRightW - colMid1W - colMid2W;
  const xLeft = tb.x;
  const xMid2 = xLeft + colLeftW;
  const xMid1 = xMid2 + colMid2W;
  const xRight = xMid1 + colMid1W;

  ctx.fillStyle = pal.titleBg;
  ctx.strokeStyle = pal.borderOuter;
  ctx.lineWidth = 0.45;
  ctx.fillRect(tb.x, tb.y, tb.w, tb.h);
  ctx.strokeRect(tb.x, tb.y, tb.w, tb.h);

  ctx.strokeStyle = pal.borderInner;
  ctx.lineWidth = 0.28;
  ctx.beginPath();
  ctx.moveTo(xRight, tb.y);
  ctx.lineTo(xRight, tb.y + tb.h);
  ctx.moveTo(xMid1, tb.y);
  ctx.lineTo(xMid1, tb.y + tb.h);
  ctx.moveTo(xMid2, tb.y);
  ctx.lineTo(xMid2, tb.y + tb.h);
  ctx.stroke();

  ctx.strokeStyle = pal.titleRule;
  ctx.lineWidth = 0.18;
  ctx.beginPath();
  ctx.moveTo(tb.x, tb.y + tb.h * 0.5);
  ctx.lineTo(xRight, tb.y + tb.h * 0.5);
  ctx.stroke();

  const lblFs = isA3 ? 1.85 : 1.5;
  const valFs = isA3 ? 2.85 : 2.25;
  const bigFs = isA3 ? 3.8 : 2.9;

  ctx.textBaseline = 'middle';
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.font = `600 ${lblFs}px ${SHEET_FONT_AR}`;
  ctx.fillStyle = pal.textMuted;
  ctx.fillText('المشروع / البناء', xRight + colRightW - 3, tb.y + tb.h * 0.2);
  ctx.font = `800 ${bigFs}px ${SHEET_FONT_AR}`;
  ctx.fillStyle = pal.textPrimary;
  ctx.fillText(options.projectName || 'مخطط مسح هندسي', xRight + colRightW - 3, tb.y + tb.h * 0.47, colRightW - 6);
  ctx.font = `600 ${valFs * 0.9}px ${SHEET_FONT_AR}`;
  ctx.fillStyle = pal.textSecondary;
  ctx.fillText(
    options.buildingName ? `البناء: ${options.buildingName}` : 'مخطط معماري أفقي',
    xRight + colRightW - 3,
    tb.y + tb.h * 0.72,
    colRightW - 6
  );
  if (options.ownerSignature?.trim()) {
    ctx.font = `400 ${lblFs * 0.9}px ${SHEET_FONT_AR}`;
    ctx.fillStyle = pal.textMuted;
    ctx.fillText(options.ownerSignature.trim(), xRight + colRightW - 3, tb.y + tb.h * 0.89, colRightW - 6);
  }

  // Mid-Right (Floor)
  ctx.font = `400 ${lblFs}px ${SHEET_FONT_AR}`;
  ctx.fillStyle = pal.textMuted;
  ctx.fillText('الطابق', xMid1 + colMid1W - 2.5, tb.y + tb.h * 0.16);
  ctx.font = `800 ${valFs}px ${SHEET_FONT_AR}`;
  ctx.fillStyle = pal.textPrimary;
  ctx.fillText(options.floor.name, xMid1 + colMid1W - 2.5, tb.y + tb.h * 0.36, colMid1W - 5);
  ctx.font = `400 ${lblFs}px ${SHEET_FONT_AR}`;
  ctx.fillStyle = pal.textMuted;
  ctx.fillText('الارتفاع الكامل / المصدر', xMid1 + colMid1W - 2.5, tb.y + tb.h * 0.64);
  ctx.font = `700 ${valFs * 0.82}px ${SHEET_FONT_AR}`;
  ctx.fillStyle = pal.textSecondary;
  ctx.fillText(s.sourceLabelAr, xMid1 + colMid1W - 2.5, tb.y + tb.h * 0.84);
  ctx.direction = 'ltr';
  ctx.textAlign = 'left';
  ctx.font = `700 ${valFs * 0.82}px ${SHEET_FONT_NUM}`;
  ctx.fillStyle = pal.textPrimary;
  ctx.fillText(`H = ${s.floorHeightStr}`, xMid1 + 2.5, tb.y + tb.h * 0.84);

  // Mid-Left (Summary)
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.font = `400 ${lblFs}px ${SHEET_FONT_AR}`;
  ctx.fillStyle = pal.textMuted;
  ctx.fillText('إجمالي المساحة الصافية', xMid2 + colMid2W - 2.5, tb.y + tb.h * 0.16);
  ctx.direction = 'ltr';
  ctx.textAlign = 'center';
  ctx.font = `800 ${valFs}px ${SHEET_FONT_NUM}`;
  ctx.fillStyle = pal.textPrimary;
  ctx.fillText(`${s.totalNetAreaM2.toFixed(2)} m²`, xMid2 + colMid2W / 2, tb.y + tb.h * 0.36);
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.font = `400 ${lblFs}px ${SHEET_FONT_AR}`;
  ctx.fillStyle = pal.textMuted;
  ctx.fillText('أطوال الجدران المدمجة', xMid2 + colMid2W - 2.5, tb.y + tb.h * 0.64);
  ctx.direction = 'ltr';
  ctx.textAlign = 'center';
  ctx.font = `700 ${valFs * 0.78}px ${SHEET_FONT_NUM}`;
  ctx.fillStyle = pal.textSecondary;
  ctx.fillText(
    s.autoGeom
      ? `15cm: ${s.mergedLen15.toFixed(1)}m | 10cm: ${s.mergedLen10.toFixed(1)}m`
      : `Total: ${s.mergedLenOther.toFixed(1)} m`,
    xMid2 + colMid2W / 2,
    tb.y + tb.h * 0.84,
    colMid2W - 4
  );

  // Left (Scale / Date)
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.font = `400 ${lblFs}px ${SHEET_FONT_AR}`;
  ctx.fillStyle = pal.textMuted;
  ctx.fillText('المقياس / الورق', xLeft + colLeftW - 2.5, tb.y + tb.h * 0.16);
  ctx.direction = 'ltr';
  ctx.textAlign = 'center';
  ctx.font = `800 ${valFs}px ${SHEET_FONT_NUM}`;
  ctx.fillStyle = pal.textPrimary;
  ctx.fillText(
    `1:${s.scaleDenom} · ${options.sheetSize ?? 'A3'}${s.openingLayout.useSeparatePage ? ' · 1/2' : ''}`,
    xLeft + colLeftW / 2,
    tb.y + tb.h * 0.36
  );
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.font = `400 ${lblFs}px ${SHEET_FONT_AR}`;
  ctx.fillStyle = pal.textMuted;
  ctx.fillText('التاريخ / الوحدة', xLeft + colLeftW - 2.5, tb.y + tb.h * 0.64);
  ctx.direction = 'ltr';
  ctx.textAlign = 'center';
  ctx.font = `600 ${valFs * 0.78}px ${SHEET_FONT_NUM}`;
  ctx.fillStyle = pal.textSecondary;
  ctx.fillText(`${s.dateStr} · m`, xLeft + colLeftW / 2, tb.y + tb.h * 0.84);

  return canvas;
}

export function renderArchitecturalSheetToCanvas(
  options: ArchitecturalSheetOptions,
  targetLongSidePx?: number
): HTMLCanvasElement {
  const pal = getSheetPalette(options.plotStyle ?? 'arch_bw');
  const s = prepareSheet(options);
  return renderArchitecturalSheetCanvasFromPrepared(options, s, pal, targetLongSidePx);
}

// =============================================================================
// 3. ZERO-DEPENDENCY EXACT-SIZE PDF-1.4 WRITER (JPEG stream + exact xref)
// =============================================================================

export interface PdfJpegPage {
  jpegBytes: Uint8Array;
  imgWidthPx: number;
  imgHeightPx: number;
  pageWidthMm: number;
  pageHeightMm: number;
}

export function buildMultiPagePdfFromJpegs(pages: PdfJpegPage[]): Uint8Array {
  const mmToPt = 72 / 25.4;
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let cursor = 0;
  const pushStr = (s: string) => {
    const b = encoder.encode(s);
    chunks.push(b);
    cursor += b.length;
  };
  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    cursor += b.length;
  };

  pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

  const offsets: number[] = [0];

  // Object 1: Catalog
  offsets.push(cursor);
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  // Object 2: Pages
  const kidsRefs = pages.map((_, idx) => `${3 + idx * 3} 0 R`).join(' ');
  offsets.push(cursor);
  pushStr(`2 0 obj\n<< /Type /Pages /Kids [${kidsRefs}] /Count ${pages.length} >>\nendobj\n`);

  pages.forEach((p, idx) => {
    const pageObj = 3 + idx * 3;
    const imgObj = pageObj + 1;
    const contentObj = pageObj + 2;
    const wPt = f3(p.pageWidthMm * mmToPt);
    const hPt = f3(p.pageHeightMm * mmToPt);

    offsets.push(cursor);
    pushStr(
      `${pageObj} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wPt} ${hPt}] /Resources << /XObject << /Im${idx} ${imgObj} 0 R >> >> /Contents ${contentObj} 0 R >>\nendobj\n`
    );

    offsets.push(cursor);
    pushStr(
      `${imgObj} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${p.imgWidthPx} /Height ${p.imgHeightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpegBytes.length} >>\nstream\n`
    );
    pushBytes(p.jpegBytes);
    pushStr('\nendstream\nendobj\n');

    const contentStr = `q\n${wPt} 0 0 ${hPt} 0 0 cm\n/Im${idx} Do\nQ\n`;
    offsets.push(cursor);
    pushStr(`${contentObj} 0 obj\n<< /Length ${contentStr.length} >>\nstream\n${contentStr}endstream\nendobj\n`);
  });

  const xrefOffset = cursor;
  pushStr(`xref\n0 ${offsets.length}\n`);
  pushStr('0000000000 65535 f \n');
  for (let i = 1; i < offsets.length; i++) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }

  pushStr(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  const total = new Uint8Array(cursor);
  let pos = 0;
  for (const c of chunks) {
    total.set(c, pos);
    pos += c.length;
  }
  return total;
}

export function buildSimplePdfFromJpeg(
  jpegBytes: Uint8Array,
  imgWidthPx: number,
  imgHeightPx: number,
  pageWidthMm: number,
  pageHeightMm: number
): Uint8Array {
  return buildMultiPagePdfFromJpegs([{ jpegBytes, imgWidthPx, imgHeightPx, pageWidthMm, pageHeightMm }]);
}

function makeBaseExportName(options: ArchitecturalSheetOptions): string {
  const sheet = options.sheetSize ?? 'A3';
  const style = options.plotStyle ?? 'arch_bw';
  return sanitizeDownloadFilename(
    `${options.buildingName || options.projectName || 'plan'}_${options.floor.name}_${sheet}_${style}`,
    'architectural_plan'
  );
}

async function canvasToBlobAndBytes(
  canvas: HTMLCanvasElement,
  mime: 'image/png' | 'image/jpeg',
  quality?: number
): Promise<{ blob: Blob; bytes: Uint8Array }> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to encode canvas image'))),
      mime,
      quality
    );
  });
  const buf = await blob.arrayBuffer();
  return { blob, bytes: new Uint8Array(buf) };
}

export async function exportArchitecturalSheetToSvg(options: ArchitecturalSheetOptions): Promise<number> {
  const pages = buildArchitecturalSheetSvgPages(options);
  const baseName = makeBaseExportName(options);
  for (let i = 0; i < pages.length; i++) {
    const bytes = new TextEncoder().encode(pages[i]);
    const blob = new Blob([bytes], { type: 'image/svg+xml;charset=utf-8' });
    const suffix = i === 0 ? '' : '_schedules';
    await downloadBlobOffline(blob, `${baseName}${suffix}.svg`, 'image/svg+xml', bytes);
  }
  return pages.length;
}

export async function exportArchitecturalSheetToPng(options: ArchitecturalSheetOptions): Promise<number> {
  const pal = getSheetPalette(options.plotStyle ?? 'arch_bw');
  const s = prepareSheet(options);
  const baseName = makeBaseExportName(options);
  const canvas1 = renderArchitecturalSheetCanvasFromPrepared(options, s, pal);
  const { blob, bytes } = await canvasToBlobAndBytes(canvas1, 'image/png');
  await downloadBlobOffline(blob, `${baseName}.png`, 'image/png', bytes);
  if (s.openingLayout.visible && s.openingLayout.useSeparatePage) {
    const canvas2 = renderOpeningSchedulesPageCanvas(options, s, pal);
    const enc2 = await canvasToBlobAndBytes(canvas2, 'image/png');
    await downloadBlobOffline(enc2.blob, `${baseName}_schedules.png`, 'image/png', enc2.bytes);
    return 2;
  }
  return 1;
}

export async function exportArchitecturalSheetToPdf(options: ArchitecturalSheetOptions): Promise<number> {
  const isA3 = (options.sheetSize ?? 'A3') === 'A3';
  const longSide = isA3 ? 3508 : 2970;
  const pageWidthMm = isA3 ? 420 : 297;
  const pageHeightMm = isA3 ? 297 : 210;
  const pal = getSheetPalette(options.plotStyle ?? 'arch_bw');
  const s = prepareSheet(options);

  const canvas1 = renderArchitecturalSheetCanvasFromPrepared(options, s, pal, longSide);
  const enc1 = await canvasToBlobAndBytes(canvas1, 'image/jpeg', 0.94);
  const pdfPages: PdfJpegPage[] = [
    { jpegBytes: enc1.bytes, imgWidthPx: canvas1.width, imgHeightPx: canvas1.height, pageWidthMm, pageHeightMm },
  ];

  if (s.openingLayout.visible && s.openingLayout.useSeparatePage) {
    const canvas2 = renderOpeningSchedulesPageCanvas(options, s, pal, longSide);
    const enc2 = await canvasToBlobAndBytes(canvas2, 'image/jpeg', 0.94);
    pdfPages.push({
      jpegBytes: enc2.bytes,
      imgWidthPx: canvas2.width,
      imgHeightPx: canvas2.height,
      pageWidthMm,
      pageHeightMm,
    });
  }

  const pdfBytes = buildMultiPagePdfFromJpegs(pdfPages);
  const blob = new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' });
  await downloadBlobOffline(blob, `${makeBaseExportName(options)}.pdf`, 'application/pdf', pdfBytes);
  return pdfPages.length;
}
