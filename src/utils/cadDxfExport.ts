/**
 * AutoCAD-grade 100% offline DXF export engine supporting:
 * - AutoCAD 2007+ (`r2007` / `AC1021`): UTF-8, MTEXT (native Arabic shaping), LWPOLYLINE,
 *   ELLIPSE, true architectural LWEIGHT (group 370), full valid CLASSES/TABLES/BLOCK_RECORD/OBJECTS.
 * - Optional `reshapeArabicForLegacyViewers` (r2007): Unicode Presentation Forms-B + visual BiDi
 *   order via TEXT entities for legacy/non-shaping viewers (e.g. LibreCAD / older mobile viewers).
 * - Legacy AutoCAD R12 (`r12` / `AC1009`): ANSI_1256 (Windows-1256), visual BiDi base Arabic
 *   (no Presentation Forms-B), POLYLINE/VERTEX/SEQEND, zero R2000-only tags.
 *
 * Uses the exact same `buildArchitecturalPlanGeometry` unioned wall engine as SVG/PNG/PDF exports
 * (flipping Y-down -> Y-up): zero hollow corner squares, zero internal L/T/X seams, true wall
 * breaks at openings, ANSI31 diagonal hatch, 0.045 m door leaves, double-glazing windows,
 * sanitary fixtures, collision-free separated Arabic/numeric labels, multi-tier chain dimensions,
 * pinned manual measurements, and an A3/A4 architectural sheet frame with RTL Title Block.
 */

import type { Floor } from '../types/boq';
import type { SolvedAutoLayout } from '../types/autoLayout';
import {
  resolveOpeningStyle,
  type CadDoorStyle,
  type CadFloorPlan,
  type CadPoint,
  type CadWindowStyle,
} from '../types/cad';
import type {
  ArchitecturalPlotStyle,
  ArchitecturalScaleMode,
  ArchitecturalSheetSize,
} from './architecturalExport';
import {
  buildArchitecturalPlanGeometry,
  type ArchChainDimension,
  type ArchDoorSymbol,
  type ArchManualMeasurement,
  type ArchSanitaryFixture,
  type ArchWindowSymbol,
  type ArchitecturalPlanGeometry,
  type Pt2,
  type Rect2,
} from './architecturalGeometry';
import {
  cleanDxfAsciiSafe,
  escapeDxfMText,
  formatTextForDxf,
  hasArabic,
} from './arabicDxfText';
import {
  computePlanBounds,
  computeWallJoinGeometry,
  createEmptyCadFloorPlan,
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
  type OpeningColumnKey,
  type OpeningScheduleItem,
  type OpeningScheduleOptions,
  type OpeningSchedulesBandLayout,
  type OpeningTableLayout,
} from './openingSchedules';
import {
  extractFinishesSchedules,
  type FloorFinishesSchedule,
} from './finishesSchedule';

export type DxfUnit = 'm' | 'cm';
export type DxfExportSource = 'auto' | 'manual' | 'combined';
export type DxfVersion = 'r2007' | 'r12';

export interface ArchDxfLayerMeta {
  name: string;
  desc: string;
  lineweightMm: number;
  /** Valid AutoCAD group 370 value (hundredths of mm). */
  lweightCode: number;
  aciByStyle: Record<ArchitecturalPlotStyle, number>;
}

/** Standard architectural CAD layers & lineweights (zero neon ACI 2/3/4/5/6 in print styles). */
export const ARCH_DXF_LAYER_LIST: ArchDxfLayerMeta[] = [
  {
    name: 'A-WALL-EXT',
    desc: 'الجدران الخارجية الرئيسية المدمجة',
    lineweightMm: 0.35,
    lweightCode: 35,
    aciByStyle: { arch_bw: 7, color_print: 7, dark_cad: 7 },
  },
  {
    name: 'A-WALL-INT',
    desc: 'الجدران الداخلية الرئيسية',
    lineweightMm: 0.35,
    lweightCode: 35,
    aciByStyle: { arch_bw: 7, color_print: 7, dark_cad: 7 },
  },
  {
    name: 'A-WALL-SUB',
    desc: 'القواطع الداخلية (10 سم)',
    lineweightMm: 0.25,
    lweightCode: 25,
    aciByStyle: { arch_bw: 8, color_print: 8, dark_cad: 9 },
  },
  {
    name: 'A-WALL-HATCH',
    desc: 'تهشير الجدران والأعمدة (كتلة HATCH واحدة ANSI31)',
    lineweightMm: 0.09,
    lweightCode: 9,
    aciByStyle: { arch_bw: 253, color_print: 253, dark_cad: 8 },
  },
  {
    name: 'A-WALL-NEW',
    desc: 'جدران أعمال البناء الجديدة (أخضر — تلقائي من الكميات أو مخصّص)',
    lineweightMm: 0.35,
    lweightCode: 35,
    aciByStyle: { arch_bw: 3, color_print: 3, dark_cad: 3 },
  },
  {
    name: 'A-DOOR',
    desc: 'بلوكات الأبواب الموحّدة بسماكة 4.5 سم وأقواس الفتح',
    lineweightMm: 0.15,
    lweightCode: 15,
    aciByStyle: { arch_bw: 250, color_print: 34, dark_cad: 42 },
  },
  {
    name: 'A-WIND',
    desc: 'بلوكات النوافذ الموحّدة القابلة لتعديل المقاس',
    lineweightMm: 0.15,
    lweightCode: 15,
    aciByStyle: { arch_bw: 250, color_print: 154, dark_cad: 141 },
  },
  {
    name: 'A-ANNO-TEXT',
    desc: 'أسماء الفراغات والأبعاد والمساحات',
    lineweightMm: 0.18,
    lweightCode: 18,
    aciByStyle: { arch_bw: 7, color_print: 7, dark_cad: 7 },
  },
  {
    name: 'A-ANNO-DIMS',
    desc: 'سلاسل الأبعاد والقياسات المثبّتة',
    lineweightMm: 0.09,
    lweightCode: 9,
    aciByStyle: { arch_bw: 8, color_print: 152, dark_cad: 252 },
  },
  {
    name: 'A-ANNO-TITLE',
    desc: 'إطار اللوحة وخرطوشة العنوان والجدول',
    lineweightMm: 0.25,
    lweightCode: 25,
    aciByStyle: { arch_bw: 7, color_print: 7, dark_cad: 7 },
  },
  {
    name: 'A-FURN-PLUMB',
    desc: 'بلوكات القطع الصحية (مراحيض ومغاسل)',
    lineweightMm: 0.13,
    lweightCode: 13,
    aciByStyle: { arch_bw: 252, color_print: 252, dark_cad: 252 },
  },
  {
    name: 'A-GRID',
    desc: 'المحاور المعمارية',
    lineweightMm: 0.09,
    lweightCode: 9,
    aciByStyle: { arch_bw: 9, color_print: 9, dark_cad: 8 },
  },
  {
    name: 'FINISHES_SCHEDULE',
    desc: 'جدول إكساء الفراغات (أرضيات، جدران، أسقف، نعلات)',
    lineweightMm: 0.2,
    lweightCode: 20,
    aciByStyle: { arch_bw: 8, color_print: 8, dark_cad: 8 },
  },
];

const MANUAL_EXTRA_LAYERS: ArchDxfLayerMeta[] = [
  {
    name: 'A-COLS',
    desc: 'الأعمدة الخرسانية المهشّرة',
    lineweightMm: 0.3,
    lweightCode: 30,
    aciByStyle: { arch_bw: 7, color_print: 250, dark_cad: 7 },
  },
  {
    name: 'A-SKETCH',
    desc: 'الخطوط الحرة والمستطيلات والدوائر',
    lineweightMm: 0.15,
    lweightCode: 15,
    aciByStyle: { arch_bw: 8, color_print: 250, dark_cad: 141 },
  },
];

/** Exact Unicode -> Windows-1256 (Arabic ANSI) byte mapping for strict AutoCAD R12 ($DWGCODEPAGE ANSI_1256). */
const WIN1256_MAP: Record<number, number> = {
  0x00a0: 0x20, // NBSP -> space
  0x20ac: 0x80,
  0x067e: 0x81,
  0x060c: 0xa1, // Arabic comma
  0x061b: 0xba, // Arabic semicolon
  0x061f: 0xbf, // Arabic question mark
  0x0621: 0xc1, // Hamza
  0x0622: 0xc2, // Alef Madda
  0x0623: 0xc3, // Alef Hamza Above
  0x0624: 0xc4, // Waw Hamza
  0x0625: 0xc5, // Alef Hamza Below
  0x0626: 0xc6, // Yeh Hamza
  0x0627: 0xc7, // Alef
  0x0628: 0xc8, // Beh
  0x0629: 0xc9, // Teh Marbuta
  0x062a: 0xca, // Teh
  0x062b: 0xcb, // Theh
  0x062c: 0xcc, // Jeem
  0x062d: 0xcd, // Hah
  0x062e: 0xce, // Khah
  0x062f: 0xcf, // Dal
  0x0630: 0xd0, // Thal
  0x0631: 0xd1, // Reh
  0x0632: 0xd2, // Zain
  0x0633: 0xd3, // Seen
  0x0634: 0xd4, // Sheen
  0x0635: 0xd5, // Sad
  0x0636: 0xd6, // Dad
  0x0637: 0xd8, // Tah
  0x0638: 0xd9, // Zah
  0x0639: 0xda, // Ain
  0x063a: 0xdb, // Ghain
  0x0640: 0xdc, // Tatweel
  0x0641: 0xdd, // Feh
  0x0642: 0xde, // Qaf
  0x0643: 0xdf, // Kaf
  0x0644: 0xe1, // Lam
  0x0645: 0xe3, // Meem
  0x0646: 0xe4, // Noon
  0x0647: 0xe5, // Heh
  0x0648: 0xe6, // Waw
  0x0649: 0xec, // Alef Maksura
  0x064a: 0xed, // Yeh
  0x064b: 0xf0,
  0x064c: 0xf1,
  0x064d: 0xf2,
  0x064e: 0xf3,
  0x064f: 0xf5,
  0x0650: 0xf6,
  0x0651: 0xf8,
  0x0652: 0xfa,
  0x06a9: 0xdf, // Farsi Keheh -> Arabic Kaf
  0x06cc: 0xed, // Farsi Yeh -> Arabic Yeh
  0x00d7: 0xd7, // Multiplication sign
  0x00f7: 0xf7, // Division sign
};

function isBidiOrControlMark(code: number): boolean {
  return (
    code === 0x200e ||
    code === 0x200f ||
    code === 0x200b ||
    code === 0xfeff ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2066 && code <= 0x2069)
  );
}

export function encodeWindows1256(text: string): Uint8Array {
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (isBidiOrControlMark(code)) continue;
    if (code <= 0x7f) {
      bytes.push(code);
    } else if (WIN1256_MAP[code] !== undefined) {
      bytes.push(WIN1256_MAP[code]);
    } else if (code === 0x00b2) {
      bytes.push(0x32);
    } else if (code === 0x00b3) {
      bytes.push(0x33);
    } else if (code === 0x2248) {
      bytes.push(0x7e);
    } else if (code === 0x00b1) {
      bytes.push(0x2b, 0x2f, 0x2d);
    } else if (code === 0x00b0) {
      bytes.push(0x64, 0x65, 0x67);
    } else if (code === 0x2013 || code === 0x2014 || code === 0x2212) {
      bytes.push(0x2d);
    } else if (code === 0x00b7 || code === 0x2022) {
      bytes.push(0x2d);
    } else if (code === 0x2026) {
      bytes.push(0x2e, 0x2e, 0x2e);
    } else if (code === 0x0394) {
      bytes.push(0x64); // Δ -> d
    } else if (code >= 0x0660 && code <= 0x0669) {
      bytes.push(0x30 + (code - 0x0660));
    } else if (code >= 0x06f0 && code <= 0x06f9) {
      bytes.push(0x30 + (code - 0x06f0));
    } else {
      bytes.push(0x20); // never emit '?' in strict ANSI_1256 architectural drawings
    }
  }
  return new Uint8Array(bytes);
}

/** Formats finite numbers cleanly with fixed precision, no scientific notation, and no '-0'. */
function num(n: number): string {
  if (!Number.isFinite(n)) return '0';
  const rounded = Math.round(n * 10000) / 10000;
  if (Math.abs(rounded) < 1e-6) return '0';
  const s = rounded.toFixed(4).replace(/\.?0+$/, '');
  return s === '-0' || s === '' ? '0' : s;
}

/** Sanitizes a DXF block name to strict ASCII uppercase (max 31 chars for R12 compatibility). */
function sanitizeBlockName(raw: string): string {
  const clean = raw
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return (clean || 'BLK').slice(0, 31);
}

/** Compact exact dimension token in cm (or mm with 'M' suffix when fractional cm). */
function dimKey(meters: number): string {
  const cm = Math.round(meters * 100);
  if (Math.abs(meters * 100 - cm) < 0.05) return String(Math.max(1, cm));
  return `${Math.max(1, Math.round(meters * 1000))}M`;
}

/** Normalizes an angle in degrees to [0, 360) without -0. */
function normDeg(deg: number): number {
  const r = ((deg % 360) + 360) % 360;
  return r >= 359.9999 || r < 1e-6 ? 0 : r;
}

interface Bounds2D {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

type TextAlign = 'center' | 'left' | 'right';

interface DxfBlockOptions {
  /** When true, coordinates passed inside the builder are in raw drawing units (1x1 unit blocks). */
  rawDrawingUnits?: boolean;
}

interface DxfWriter {
  version: DxfVersion;
  unitScale: number;
  emitLine: (
    layer: string,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    aci?: number,
    ltype?: 'DASHED',
    trueColorHex?: string
  ) => void;
  emitPolyline: (
    layer: string,
    pts: ReadonlyArray<Pt2>,
    closed: boolean,
    aci?: number,
    ltype?: 'DASHED',
    trueColorHex?: string
  ) => void;
  emitRect: (
    layer: string,
    x: number,
    y: number,
    w: number,
    h: number,
    aci?: number,
    ltype?: 'DASHED',
    trueColorHex?: string
  ) => void;
  emitCircle: (
    layer: string,
    cx: number,
    cy: number,
    radius: number,
    aci?: number,
    ltype?: 'DASHED'
  ) => void;
  emitEllipse: (
    layer: string,
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    aci?: number
  ) => void;
  emitArc: (
    layer: string,
    cx: number,
    cy: number,
    radius: number,
    startAngleDeg: number,
    endAngleDeg: number,
    aci?: number,
    ltype?: 'DASHED'
  ) => void;
  emitSwingArc: (
    layer: string,
    hx: number,
    hy: number,
    lx: number,
    ly: number,
    ox: number,
    oy: number,
    ltype?: 'DASHED'
  ) => void;
  emitText: (
    layer: string,
    x: number,
    y: number,
    text: string,
    heightM: number,
    rotationDeg?: number,
    align?: TextAlign,
    aci?: number,
    trueColorHex?: string
  ) => void;
  emitDimensionLine: (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    offset: number,
    unit: DxfUnit,
    overrideText?: string,
    layer?: string
  ) => void;
  /** Emits a single unified native AC1021 ANSI31 HATCH entity covering all loops (no-op in R12). */
  emitHatch: (
    layer: string,
    loops: ReadonlyArray<ReadonlyArray<Pt2>>,
    spacingM: number,
    seedPts?: ReadonlyArray<Pt2>,
    aci?: number,
    trueColorHex?: string
  ) => void;
  /** Registers a named BLOCK once (idempotent) and returns its sanitized ASCII name. */
  ensureBlock: (
    rawName: string,
    buildBody: () => void,
    options?: DxfBlockOptions
  ) => string;
  /** Inserts a named BLOCK reference at (x, y) meters with optional scale and CCW rotation. */
  emitInsert: (
    layer: string,
    blockName: string,
    x: number,
    y: number,
    xScale?: number,
    yScale?: number,
    rotationDeg?: number,
    aci?: number
  ) => void;
  finish: () => string;
}

interface WriterConfig {
  version: DxfVersion;
  unit: DxfUnit;
  plotStyle: ArchitecturalPlotStyle;
  reshapeArabicForLegacyViewers: boolean;
  bounds: Bounds2D;
  layers: ArchDxfLayerMeta[];
  sheetSize: ArchitecturalSheetSize;
}

function createDxfWriter(cfg: WriterConfig): DxfWriter {
  const { version, unit, plotStyle, reshapeArabicForLegacyViewers, bounds, layers, sheetSize } = cfg;
  const isR2007 = version === 'r2007';
  const scale = unit === 'cm' ? 100 : 1;

  interface BlockDef {
    name: string;
    recordHandle: string;
    beginHandle: string;
    endHandle: string;
    bodyLines: string[];
  }

  const prefixLines: string[] = [];
  const entityLines: string[] = [];
  const suffixLines: string[] = [];
  const blocks = new Map<string, BlockDef>();

  let activeLines: string[] = prefixLines;
  let activeOwnerHandle = '1F';
  let activeCoordScale = scale;

  const pushTo = (arr: string[], code: number, value: string | number) => {
    arr.push(String(code).padStart(3, ' '), String(value));
  };
  const push = (code: number, value: string | number) => {
    activeLines.push(String(code).padStart(3, ' '), String(value));
  };

  // Handle allocation for AC1021:
  //   0x01..0x2A reserved for fixed tables/records/blocks/objects
  //   0x50+      single monotonic counter for layers, block records, blocks, and all entities
  let nextHandle = 0x50;
  const allocHandle = () => (nextHandle++).toString(16).toUpperCase();

  const sx = (x: number) => num(x * activeCoordScale);
  const sy = (y: number) => num(y * activeCoordScale);
  const sv = (v: number) => num(v * activeCoordScale);

  const padX = Math.max(0.5, (bounds.maxX - bounds.minX) * 0.04);
  const padY = Math.max(0.5, (bounds.maxY - bounds.minY) * 0.04);
  const extMinX = bounds.minX - padX;
  const extMinY = bounds.minY - padY;
  const extMaxX = bounds.maxX + padX;
  const extMaxY = bounds.maxY + padY;
  const viewCx = (extMinX + extMaxX) / 2;
  const viewCy = (extMinY + extMaxY) / 2;
  const viewW = Math.max(1, extMaxX - extMinX);
  const viewH = Math.max(1, extMaxY - extMinY);
  // Ensure the full width & height fit comfortably in a standard ~16:9 / 3:2 CAD viewport
  const fitViewH = Math.max(viewH, viewW / 1.5);
  const fitAspect = Math.max(1.0, Math.min(2.4, viewW / fitViewH));

  let handseedLineIndex = -1;
  let blockRecordCountIndex = -1;

  // 1. HEADER SECTION
  push(0, 'SECTION');
  push(2, 'HEADER');
  push(9, '$ACADVER');
  push(1, isR2007 ? 'AC1021' : 'AC1009');
  push(9, '$DWGCODEPAGE');
  push(3, 'ANSI_1256');
  // Force Model Space active on open (prevents opening on empty Layout1 paper space)
  push(9, '$TILEMODE');
  push(70, 1);
  if (isR2007) {
    push(9, '$CVPORT');
    push(70, 2);
    push(9, '$INSUNITS');
    push(70, unit === 'cm' ? 5 : 6);
    push(9, '$MEASUREMENT');
    push(70, 1);
    push(9, '$CLAYER');
    push(8, '0');
    push(9, '$CELTYPE');
    push(6, 'ByLayer');
    push(9, '$CECOLOR');
    push(62, 256);
    push(9, '$LTSCALE');
    push(40, '1');
    push(9, '$TEXTSTYLE');
    push(7, 'STANDARD');
    push(9, '$DIMSTYLE');
    push(2, 'Standard');
    push(9, '$LWDISPLAY');
    push(290, 1);
    push(9, '$CELWEIGHT');
    push(370, -1);
    push(9, '$PLIMCHECK');
    push(70, 0);
    push(9, '$UCSORG');
    push(10, '0');
    push(20, '0');
    push(30, '0');
    push(9, '$UCSXDIR');
    push(10, '1');
    push(20, '0');
    push(30, '0');
    push(9, '$UCSYDIR');
    push(10, '0');
    push(20, '1');
    push(30, '0');
    push(9, '$HANDSEED');
    prefixLines.push('  5');
    handseedLineIndex = prefixLines.length;
    prefixLines.push('1000'); // patched at finish()
  }
  push(9, '$LUNITS');
  push(70, 2);
  push(9, '$LUPREC');
  push(70, 2);
  push(9, '$LIMCHECK');
  push(70, 0);
  push(9, '$LIMMIN');
  push(10, sx(extMinX));
  push(20, sy(extMinY));
  push(9, '$LIMMAX');
  push(10, sx(extMaxX));
  push(20, sy(extMaxY));
  push(9, '$EXTMIN');
  push(10, sx(extMinX));
  push(20, sy(extMinY));
  push(30, '0');
  push(9, '$EXTMAX');
  push(10, sx(extMaxX));
  push(20, sy(extMaxY));
  push(30, '0');
  push(0, 'ENDSEC');

  // 2. CLASSES SECTION (required for AC1021 non-entity objects used in OBJECTS)
  if (isR2007) {
    const emitClass = (dxfName: string, cppName: string, instanceCount: number) => {
      push(0, 'CLASS');
      push(1, dxfName);
      push(2, cppName);
      push(3, 'ObjectDBX Classes');
      push(90, 0);
      push(91, instanceCount);
      push(280, 0);
      push(281, 0);
    };
    push(0, 'SECTION');
    push(2, 'CLASSES');
    emitClass('ACDBDICTIONARYWDFLT', 'AcDbDictionaryWithDefault', 1);
    emitClass('ACDBPLACEHOLDER', 'AcDbPlaceHolder', 1);
    emitClass('LAYOUT', 'AcDbLayout', 2);
    push(0, 'ENDSEC');
  }

  // 3. TABLES SECTION
  push(0, 'SECTION');
  push(2, 'TABLES');

  // VPORT (frames the full 1:1 drawing on open in both AC1021 and AC1009)
  push(0, 'TABLE');
  push(2, 'VPORT');
  if (isR2007) {
    push(5, '8');
    push(330, '0');
    push(100, 'AcDbSymbolTable');
  }
  push(70, 1);
  push(0, 'VPORT');
  if (isR2007) {
    push(5, '2A');
    push(330, '8');
    push(100, 'AcDbSymbolTableRecord');
    push(100, 'AcDbViewportTableRecord');
  }
  push(2, isR2007 ? '*Active' : '*ACTIVE');
  push(70, 0);
  push(10, '0');
  push(20, '0');
  push(11, '1');
  push(21, '1');
  push(12, sx(viewCx));
  push(22, sy(viewCy));
  push(13, '0');
  push(23, '0');
  push(14, '1');
  push(24, '1');
  push(15, '1');
  push(25, '1');
  push(16, '0');
  push(26, '0');
  push(36, '1');
  push(17, '0');
  push(27, '0');
  push(37, '0');
  push(40, sv(fitViewH));
  push(41, num(fitAspect));
  push(42, '50');
  push(43, '0');
  push(44, '0');
  push(50, '0');
  push(51, '0');
  push(71, 0);
  push(72, 100);
  push(73, 1);
  push(74, 3);
  push(75, 0);
  push(76, 0);
  push(77, 0);
  push(78, 0);
  push(0, 'ENDTAB');

  // LTYPE
  push(0, 'TABLE');
  push(2, 'LTYPE');
  if (isR2007) {
    push(5, '5');
    push(330, '0');
    push(100, 'AcDbSymbolTable');
    push(70, 4);

    const emitSimpleLtype = (handle: string, name: string, desc: string) => {
      push(0, 'LTYPE');
      push(5, handle);
      push(330, '5');
      push(100, 'AcDbSymbolTableRecord');
      push(100, 'AcDbLinetypeTableRecord');
      push(2, name);
      push(70, 0);
      push(3, desc);
      push(72, 65);
      push(73, 0);
      push(40, '0');
    };
    emitSimpleLtype('14', 'ByBlock', '');
    emitSimpleLtype('15', 'ByLayer', '');
    emitSimpleLtype('16', 'CONTINUOUS', 'Solid line');

    push(0, 'LTYPE');
    push(5, '17');
    push(330, '5');
    push(100, 'AcDbSymbolTableRecord');
    push(100, 'AcDbLinetypeTableRecord');
    push(2, 'DASHED');
    push(70, 0);
    push(3, 'Dashed __ __ __');
    push(72, 65);
    push(73, 2);
    push(40, sv(0.18));
    push(49, sv(0.12));
    push(74, 0);
    push(49, sv(-0.06));
    push(74, 0);
  } else {
    push(70, 2);
    push(0, 'LTYPE');
    push(2, 'CONTINUOUS');
    push(70, 0);
    push(3, 'Solid line');
    push(72, 65);
    push(73, 0);
    push(40, '0');
    push(0, 'LTYPE');
    push(2, 'DASHED');
    push(70, 0);
    push(3, 'Dashed __ __ __');
    push(72, 65);
    push(73, 2);
    push(40, sv(0.18));
    push(49, sv(0.12));
    push(49, sv(-0.06));
  }
  push(0, 'ENDTAB');

  // LAYER
  push(0, 'TABLE');
  push(2, 'LAYER');
  if (isR2007) {
    push(5, '2');
    push(330, '0');
    push(100, 'AcDbSymbolTable');
  }
  push(70, layers.length + 1);

  // Layer 0
  push(0, 'LAYER');
  if (isR2007) {
    push(5, '10');
    push(330, '2');
    push(100, 'AcDbSymbolTableRecord');
    push(100, 'AcDbLayerTableRecord');
  }
  push(2, '0');
  push(70, 0);
  push(62, 7);
  push(6, 'CONTINUOUS');
  if (isR2007) {
    push(290, 1);
    push(370, 18);
    push(390, 'F');
  }

  for (const layer of layers) {
    push(0, 'LAYER');
    if (isR2007) {
      push(5, allocHandle());
      push(330, '2');
      push(100, 'AcDbSymbolTableRecord');
      push(100, 'AcDbLayerTableRecord');
    }
    push(2, layer.name);
    push(70, 0);
    push(62, layer.aciByStyle[plotStyle]);
    push(6, 'CONTINUOUS');
    if (isR2007) {
      push(290, 1);
      push(370, layer.lweightCode);
      push(390, 'F');
    }
  }
  push(0, 'ENDTAB');

  // STYLE
  push(0, 'TABLE');
  push(2, 'STYLE');
  if (isR2007) {
    push(5, '3');
    push(330, '0');
    push(100, 'AcDbSymbolTable');
  }
  push(70, 1);
  push(0, 'STYLE');
  if (isR2007) {
    push(5, '11');
    push(330, '3');
    push(100, 'AcDbSymbolTableRecord');
    push(100, 'AcDbTextStyleTableRecord');
  }
  push(2, 'STANDARD');
  push(70, 0);
  push(40, '0');
  push(41, '1');
  push(50, '0');
  push(71, 0);
  push(42, sv(0.2));
  push(3, 'arial.ttf');
  push(4, '');
  if (isR2007) {
    push(1001, 'ACAD');
    push(1000, 'Arial');
    push(1071, 0);
  }
  push(0, 'ENDTAB');

  if (isR2007) {
    // VIEW
    push(0, 'TABLE');
    push(2, 'VIEW');
    push(5, '6');
    push(330, '0');
    push(100, 'AcDbSymbolTable');
    push(70, 0);
    push(0, 'ENDTAB');

    // UCS
    push(0, 'TABLE');
    push(2, 'UCS');
    push(5, '7');
    push(330, '0');
    push(100, 'AcDbSymbolTable');
    push(70, 0);
    push(0, 'ENDTAB');

    // APPID
    push(0, 'TABLE');
    push(2, 'APPID');
    push(5, '9');
    push(330, '0');
    push(100, 'AcDbSymbolTable');
    push(70, 1);
    push(0, 'APPID');
    push(5, '12');
    push(330, '9');
    push(100, 'AcDbSymbolTableRecord');
    push(100, 'AcDbRegAppTableRecord');
    push(2, 'ACAD');
    push(70, 0);
    push(0, 'ENDTAB');

    // DIMSTYLE (note: 100 AcDbDimStyleTable appears ONCE on table, and record uses group 105 NOT 5!)
    push(0, 'TABLE');
    push(2, 'DIMSTYLE');
    push(5, 'A');
    push(330, '0');
    push(100, 'AcDbSymbolTable');
    push(70, 1);
    push(100, 'AcDbDimStyleTable');
    push(71, 1);
    push(0, 'DIMSTYLE');
    push(105, '27');
    push(330, 'A');
    push(100, 'AcDbSymbolTableRecord');
    push(100, 'AcDbDimStyleTableRecord');
    push(2, 'Standard');
    push(70, 0);
    push(40, '1');
    push(41, sv(0.12));
    push(42, sv(0.06));
    push(43, sv(0.32));
    push(44, sv(0.08));
    push(140, sv(0.14));
    push(147, sv(0.06));
    push(340, '11');
    push(0, 'ENDTAB');

    // BLOCK_RECORD (custom BLOCK_RECORD entries + ENDTAB appended in finish())
    push(0, 'TABLE');
    push(2, 'BLOCK_RECORD');
    push(5, '1');
    push(330, '0');
    push(100, 'AcDbSymbolTable');
    prefixLines.push(' 70');
    blockRecordCountIndex = prefixLines.length;
    prefixLines.push('2'); // patched at finish()

    push(0, 'BLOCK_RECORD');
    push(5, '1F');
    push(330, '1');
    push(100, 'AcDbSymbolTableRecord');
    push(100, 'AcDbBlockTableRecord');
    push(2, '*Model_Space');
    push(340, '22');
    push(70, 0);
    push(280, 1);
    push(281, 0);

    push(0, 'BLOCK_RECORD');
    push(5, '1B');
    push(330, '1');
    push(100, 'AcDbSymbolTableRecord');
    push(100, 'AcDbBlockTableRecord');
    push(2, '*Paper_Space');
    push(340, '1E');
    push(70, 0);
    push(280, 1);
    push(281, 0);
  }

  // Switch active buffer to Model Space entities (BLOCKS & TABLES close are assembled in finish())
  activeLines = entityLines;
  activeOwnerHandle = '1F';
  activeCoordScale = scale;

  const parseHexColorForDxf = (hex?: string): { aci: number; rgbInt: number } | null => {
    if (!hex || !/^#[0-9a-fA-F]{6}$/.test(hex.trim())) return null;
    const clean = hex.trim().slice(1);
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    const palette: Array<[number, number, number, number]> = [
      [1, 255, 0, 0],
      [2, 255, 255, 0],
      [3, 0, 255, 0],
      [4, 0, 255, 255],
      [5, 0, 0, 255],
      [6, 255, 0, 255],
      [7, 255, 255, 255],
      [30, 255, 127, 0],
      [94, 34, 197, 94],
      [140, 56, 189, 248],
      [200, 192, 132, 252],
    ];
    let bestAci = 7;
    let bestDist = Infinity;
    for (const [aciCode, pr, pg, pb] of palette) {
      const d = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
      if (d < bestDist) {
        bestDist = d;
        bestAci = aciCode;
      }
    }
    return { aci: bestAci, rgbInt: (r << 16) | (g << 8) | b };
  };

  const emitEntityHeader = (
    type: string,
    layer: string,
    aci = 256,
    ltype?: 'DASHED',
    trueColorHex?: string
  ) => {
    push(0, type);
    if (isR2007) {
      push(5, allocHandle());
      push(330, activeOwnerHandle);
      push(100, 'AcDbEntity');
    }
    push(8, layer);
    if (ltype) push(6, ltype);
    const parsedColor = parseHexColorForDxf(trueColorHex);
    if (parsedColor) {
      push(62, parsedColor.aci);
      if (isR2007) push(420, parsedColor.rgbInt);
    } else if (aci !== 256 && aci >= 1 && aci <= 255) {
      push(62, aci);
    }
    if (isR2007) push(370, -1); // BYLAYER
  };

  const emitLine: DxfWriter['emitLine'] = (layer, x1, y1, x2, y2, aci = 256, ltype, trueColorHex) => {
    if (!Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(x2) || !Number.isFinite(y2)) return;
    if (Math.hypot(x2 - x1, y2 - y1) < 1e-5) return;
    emitEntityHeader('LINE', layer, aci, ltype, trueColorHex);
    if (isR2007) push(100, 'AcDbLine');
    push(10, sx(x1));
    push(20, sy(y1));
    push(30, '0');
    push(11, sx(x2));
    push(21, sy(y2));
    push(31, '0');
  };

  const emitPolyline: DxfWriter['emitPolyline'] = (
    layer,
    pts,
    closed,
    aci = 256,
    ltype,
    trueColorHex
  ) => {
    if (pts.length < 2) return;
    if (isR2007) {
      emitEntityHeader('LWPOLYLINE', layer, aci, ltype, trueColorHex);
      push(100, 'AcDbPolyline');
      push(90, pts.length);
      push(70, closed ? 1 : 0);
      push(43, '0');
      for (const p of pts) {
        push(10, sx(p.x));
        push(20, sy(p.y));
      }
      return;
    }
    // Strict R12 POLYLINE / VERTEX / SEQEND
    const parsedColor = parseHexColorForDxf(trueColorHex);
    const effectiveAci = parsedColor ? parsedColor.aci : aci;
    push(0, 'POLYLINE');
    push(8, layer);
    if (ltype) push(6, ltype);
    if (effectiveAci !== 256 && effectiveAci >= 1 && effectiveAci <= 255) push(62, effectiveAci);
    push(66, 1);
    push(10, '0');
    push(20, '0');
    push(30, '0');
    push(70, closed ? 1 : 0);
    for (const p of pts) {
      push(0, 'VERTEX');
      push(8, layer);
      push(10, sx(p.x));
      push(20, sy(p.y));
      push(30, '0');
    }
    push(0, 'SEQEND');
    push(8, layer);
  };

  const emitRect: DxfWriter['emitRect'] = (layer, x, y, w, h, aci = 256, ltype, trueColorHex) => {
    if (Math.abs(w) < 1e-4 || Math.abs(h) < 1e-4) return;
    emitPolyline(
      layer,
      [
        { x, y },
        { x: x + w, y },
        { x: x + w, y: y + h },
        { x, y: y + h },
      ],
      true,
      aci,
      ltype,
      trueColorHex
    );
  };

  const emitCircle: DxfWriter['emitCircle'] = (layer, cx, cy, radius, aci = 256, ltype) => {
    if (!Number.isFinite(radius) || radius < 1e-4) return;
    emitEntityHeader('CIRCLE', layer, aci, ltype);
    if (isR2007) push(100, 'AcDbCircle');
    push(10, sx(cx));
    push(20, sy(cy));
    push(30, '0');
    push(40, sv(radius));
  };

  const emitEllipse: DxfWriter['emitEllipse'] = (layer, cx, cy, rx, ry, aci = 256) => {
    if (!Number.isFinite(rx) || !Number.isFinite(ry) || rx < 1e-4 || ry < 1e-4) return;
    if (Math.abs(rx - ry) < 1e-4) {
      emitCircle(layer, cx, cy, rx, aci);
      return;
    }
    if (isR2007) {
      const horizMajor = rx >= ry;
      const majorX = horizMajor ? rx : 0;
      const majorY = horizMajor ? 0 : ry;
      const ratio = horizMajor ? ry / rx : rx / ry;
      emitEntityHeader('ELLIPSE', layer, aci);
      push(100, 'AcDbEllipse');
      push(10, sx(cx));
      push(20, sy(cy));
      push(30, '0');
      push(11, sv(majorX));
      push(21, sv(majorY));
      push(31, '0');
      push(40, num(Math.min(1, Math.max(0.001, ratio))));
      push(41, '0');
      push(42, '6.2831853');
      return;
    }
    // R12 lacks ELLIPSE entity -> emit smooth 24-vertex closed polyline
    const segs = 24;
    const pts: Pt2[] = [];
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      pts.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
    }
    emitPolyline(layer, pts, true, aci);
  };

  const emitArc: DxfWriter['emitArc'] = (
    layer,
    cx,
    cy,
    radius,
    startAngleDeg,
    endAngleDeg,
    aci = 256,
    ltype
  ) => {
    if (!Number.isFinite(radius) || radius < 1e-4) return;
    const norm = (a: number) => {
      const r = ((a % 360) + 360) % 360;
      return r >= 359.9999 ? 0 : r;
    };
    const a1 = norm(startAngleDeg);
    const a2 = norm(endAngleDeg);
    if (Math.abs(a1 - a2) < 1e-3) return;
    emitEntityHeader('ARC', layer, aci, ltype);
    if (isR2007) push(100, 'AcDbCircle');
    push(10, sx(cx));
    push(20, sy(cy));
    push(30, '0');
    push(40, sv(radius));
    if (isR2007) push(100, 'AcDbArc');
    push(50, num(a1));
    push(51, num(a2));
  };

  const emitSwingArc: DxfWriter['emitSwingArc'] = (layer, hx, hy, lx, ly, ox, oy, ltype) => {
    const r = Math.hypot(lx - hx, ly - hy);
    const aClosed = (Math.atan2(ly - hy, lx - hx) * 180) / Math.PI;
    const aOpen = (Math.atan2(oy - hy, ox - hx) * 180) / Math.PI;
    const diff = (((aOpen - aClosed) % 360) + 360) % 360;
    if (diff <= 180) {
      emitArc(layer, hx, hy, r, aClosed, aOpen, 256, ltype);
    } else {
      emitArc(layer, hx, hy, r, aOpen, aClosed, 256, ltype);
    }
  };

  const emitText: DxfWriter['emitText'] = (
    layer,
    x,
    y,
    rawText,
    heightM,
    rotationDeg = 0,
    align: TextAlign = 'center',
    aci = 256,
    trueColorHex
  ) => {
    if (!Number.isFinite(x) || !Number.isFinite(y) || heightM <= 0) return;
    const formatted = formatTextForDxf(rawText, version, reshapeArabicForLegacyViewers);
    if (!formatted) return;

    const useMText = isR2007 && !(reshapeArabicForLegacyViewers && hasArabic(rawText));
    if (useMText) {
      const attachment = align === 'left' ? 4 : align === 'right' ? 6 : 5; // ML, MR, MC
      const rad = (rotationDeg * Math.PI) / 180;
      emitEntityHeader('MTEXT', layer, aci, undefined, trueColorHex);
      push(100, 'AcDbMText');
      push(10, sx(x));
      push(20, sy(y));
      push(30, '0');
      push(40, sv(heightM));
      push(41, '0');
      push(71, attachment);
      push(72, 5); // by style
      push(1, escapeDxfMText(formatted));
      push(7, 'STANDARD');
      push(11, num(Math.cos(rad)));
      push(21, num(Math.sin(rad)));
      push(31, '0');
      return;
    }

    // TEXT entity (used for R12 ANSI_1256 and R2007 legacy-reshaped Arabic)
    const parsedColor = parseHexColorForDxf(trueColorHex);
    const effectiveAci = parsedColor ? parsedColor.aci : aci;
    const hJust = align === 'left' ? 0 : align === 'right' ? 2 : 1;
    if (isR2007) {
      emitEntityHeader('TEXT', layer, aci, undefined, trueColorHex);
      push(100, 'AcDbText');
    } else {
      push(0, 'TEXT');
      push(8, layer);
      if (effectiveAci !== 256 && effectiveAci >= 1 && effectiveAci <= 255) push(62, effectiveAci);
    }
    push(10, sx(x));
    push(20, sy(y));
    push(30, '0');
    push(40, sv(heightM));
    push(1, formatted);
    if (Math.abs(rotationDeg) > 1e-3) push(50, num(rotationDeg));
    push(7, 'STANDARD');
    if (hJust !== 0) push(72, hJust);
    push(11, sx(x));
    push(21, sy(y));
    push(31, '0');
    if (isR2007) push(100, 'AcDbText');
    push(73, 2); // vertical middle
  };

  const emitDimensionLine: DxfWriter['emitDimensionLine'] = (
    x1,
    y1,
    x2,
    y2,
    offset,
    dimUnit,
    overrideText,
    layer = 'A-ANNO-DIMS'
  ) => {
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (len < 0.01) return;
    const ux = (x2 - x1) / len;
    const uy = (y2 - y1) / len;
    const nx = -uy;
    const ny = ux;
    const off = offset || 0.4;
    const sign = off >= 0 ? 1 : -1;
    const d1x = x1 + nx * off;
    const d1y = y1 + ny * off;
    const d2x = x2 + nx * off;
    const d2y = y2 + ny * off;
    emitLine(layer, x1 + nx * sign * 0.06, y1 + ny * sign * 0.06, d1x + nx * sign * 0.08, d1y + ny * sign * 0.08);
    emitLine(layer, x2 + nx * sign * 0.06, y2 + ny * sign * 0.06, d2x + nx * sign * 0.08, d2y + ny * sign * 0.08);
    emitLine(layer, d1x, d1y, d2x, d2y);
    const tick = 0.075;
    const tx = (ux + nx) * tick * 0.707;
    const ty = (uy + ny) * tick * 0.707;
    emitLine(layer, d1x - tx, d1y - ty, d1x + tx, d1y + ty);
    emitLine(layer, d2x - tx, d2y - ty, d2x + tx, d2y + ty);
    const label =
      overrideText?.trim() ||
      (dimUnit === 'cm' ? `${Math.round(len * 100)}` : `${len.toFixed(2)}`);
    let angle = (Math.atan2(uy, ux) * 180) / Math.PI;
    if (angle > 90 || angle <= -90) angle += 180;
    const mx = (d1x + d2x) / 2 + nx * sign * 0.13;
    const my = (d1y + d2y) / 2 + ny * sign * 0.13;
    emitText(layer, mx, my, label, 0.13, angle, 'center');
  };

  const emitHatch: DxfWriter['emitHatch'] = (
    layer,
    loops,
    spacingM,
    seedPts = [],
    aci = 256,
    trueColorHex
  ) => {
    if (!isR2007 || loops.length === 0) return;

    const polyArea2 = (pts: Pt2[]): number => {
      let sum = 0;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        sum += a.x * b.y - b.x * a.y;
      }
      return Math.abs(sum) * 0.5;
    };

    const pointInPoly = (px: number, py: number, poly: Pt2[]): boolean => {
      let inside = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const xi = poly[i].x;
        const yi = poly[i].y;
        const xj = poly[j].x;
        const yj = poly[j].y;
        if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) {
          inside = !inside;
        }
      }
      return inside;
    };

    const validLoops: Pt2[][] = [];
    for (const rawLoop of loops) {
      const cleaned: Pt2[] = [];
      let prevKey = '';
      for (const p of rawLoop) {
        if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
        // Deduplicate after exact DXF numeric formatting so no zero-length segments survive rounding
        const kx = sx(p.x);
        const ky = sy(p.y);
        const key = `${kx},${ky}`;
        if (key !== prevKey) {
          cleaned.push({ x: Number(kx), y: Number(ky) });
          prevKey = key;
        }
      }
      while (cleaned.length > 2) {
        const first = cleaned[0];
        const last = cleaned[cleaned.length - 1];
        if (first.x === last.x && first.y === last.y) {
          cleaned.pop();
        } else {
          break;
        }
      }
      if (cleaned.length >= 3 && polyArea2(cleaned) > 1e-6) {
        validLoops.push(cleaned);
      }
    }
    if (validLoops.length === 0) return;

    // Classify outer boundaries (92 = 3: External | Polyline) vs inner islands (92 = 2: Polyline)
    const loopFlags = validLoops.map((lp, idx) => {
      let depth = 0;
      const probe = lp[0];
      for (let j = 0; j < validLoops.length; j++) {
        if (j === idx) continue;
        if (pointInPoly(probe.x, probe.y, validLoops[j])) depth++;
      }
      return depth % 2 === 0 ? 3 : 2;
    });

    const spacingU = Math.max(0.01, spacingM) * activeCoordScale;
    // Matches acadiso.pat ANSI31 base line spacing (3.175 mm) under $MEASUREMENT = 1
    const patternScale = spacingU / 3.175;
    const offX = -spacingU * Math.SQRT1_2;
    const offY = spacingU * Math.SQRT1_2;
    const validSeeds = seedPts.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));

    emitEntityHeader('HATCH', layer, aci, undefined, trueColorHex);
    push(100, 'AcDbHatch');
    push(10, '0');
    push(20, '0');
    push(30, '0');
    push(210, '0');
    push(220, '0');
    push(230, '1');
    push(2, 'ANSI31');
    push(70, 0); // 0 = pattern fill
    push(71, 0); // 0 = non-associative (self-contained, no ACAD_REACTORS needed)
    push(91, validLoops.length);
    for (let i = 0; i < validLoops.length; i++) {
      const lp = validLoops[i];
      push(92, loopFlags[i]);
      push(72, 0); // Has bulge = false
      push(73, 1); // Is closed = true
      push(93, lp.length);
      for (const p of lp) {
        push(10, num(p.x));
        push(20, num(p.y));
      }
      push(97, 0); // Source boundary objects count
    }
    push(75, 0); // Normal (odd-parity island detection: room interiors stay empty)
    push(76, 1); // Predefined pattern
    push(52, '0'); // Pattern angle
    push(41, num(patternScale));
    push(77, 0); // Double flag = false
    push(78, 1); // Number of pattern definition lines
    push(53, '45'); // Line angle = 45 deg
    push(43, '0');
    push(44, '0');
    push(45, num(offX));
    push(46, num(offY));
    push(79, 0); // Continuous (0 dashes)
    // Omit optional group 47 (pixel size) for explicit non-derived polyline boundaries
    push(98, validSeeds.length);
    for (const sp of validSeeds) {
      push(10, sx(sp.x));
      push(20, sy(sp.y));
    }
  };

  const ensureBlock: DxfWriter['ensureBlock'] = (rawName, buildBody, options) => {
    const name = sanitizeBlockName(rawName);
    if (blocks.has(name)) return name;
    const recordHandle = isR2007 ? allocHandle() : '';
    const beginHandle = isR2007 ? allocHandle() : '';
    const bodyLines: string[] = [];
    const def: BlockDef = { name, recordHandle, beginHandle, endHandle: '', bodyLines };
    blocks.set(name, def);

    const prevLines = activeLines;
    const prevOwner = activeOwnerHandle;
    const prevScale = activeCoordScale;
    activeLines = bodyLines;
    activeOwnerHandle = recordHandle || '1F';
    activeCoordScale = options?.rawDrawingUnits ? 1 : scale;
    try {
      buildBody();
    } finally {
      activeLines = prevLines;
      activeOwnerHandle = prevOwner;
      activeCoordScale = prevScale;
    }
    // Allocate ENDBLK handle after body entities so handles stay strictly ascending inside BLOCK
    def.endHandle = isR2007 ? allocHandle() : '';
    return name;
  };

  const emitInsert: DxfWriter['emitInsert'] = (
    layer,
    blockName,
    x,
    y,
    xScale = 1,
    yScale = 1,
    rotationDeg = 0,
    aci = 256
  ) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (!Number.isFinite(xScale) || !Number.isFinite(yScale)) return;
    if (Math.abs(xScale) < 1e-6 || Math.abs(yScale) < 1e-6) return;
    const safeName = sanitizeBlockName(blockName);
    emitEntityHeader('INSERT', layer, aci);
    if (isR2007) push(100, 'AcDbBlockReference');
    push(2, safeName);
    push(10, sx(x));
    push(20, sy(y));
    push(30, '0');
    push(41, num(xScale));
    push(42, num(yScale));
    push(43, '1');
    push(50, num(normDeg(rotationDeg)));
  };

  const finish = () => {
    activeLines = suffixLines;
    activeCoordScale = scale;

    // 6. OBJECTS SECTION (required for AC1021)
    if (isR2007) {
      const paperW = sheetSize === 'A3' ? 420 : 297;
      const paperH = sheetSize === 'A3' ? 297 : 210;
      const paperName =
        sheetSize === 'A3' ? 'ISO_A3_(420.00_x_297.00_MM)' : 'ISO_A4_(297.00_x_210.00_MM)';

      push(0, 'SECTION');
      push(2, 'OBJECTS');

      // Root dictionary (handle C)
      push(0, 'DICTIONARY');
      push(5, 'C');
      push(330, '0');
      push(100, 'AcDbDictionary');
      push(281, 1);
      push(3, 'ACAD_GROUP');
      push(350, 'D');
      push(3, 'ACAD_LAYOUT');
      push(350, '1A');
      push(3, 'ACAD_PLOTSTYLENAME');
      push(350, 'E');

      // ACAD_GROUP (handle D)
      push(0, 'DICTIONARY');
      push(5, 'D');
      push(330, 'C');
      push(100, 'AcDbDictionary');
      push(281, 1);

      // ACAD_PLOTSTYLENAME (handle E)
      push(0, 'ACDBDICTIONARYWDFLT');
      push(5, 'E');
      push(330, 'C');
      push(100, 'AcDbDictionary');
      push(281, 1);
      push(3, 'Normal');
      push(350, 'F');
      push(100, 'AcDbDictionaryWithDefault');
      push(340, 'F');

      // Default Normal plot style placeholder (handle F — official AC1021 DXF name is ACDBPLACEHOLDER)
      push(0, 'ACDBPLACEHOLDER');
      push(5, 'F');
      push(330, 'E');

      // ACAD_LAYOUT dictionary (handle 1A — list Model first)
      push(0, 'DICTIONARY');
      push(5, '1A');
      push(330, 'C');
      push(100, 'AcDbDictionary');
      push(281, 1);
      push(3, 'Model');
      push(350, '22');
      push(3, 'Layout1');
      push(350, '1E');

      // Model Layout (handle 22 -> BLOCK_RECORD 1F)
      push(0, 'LAYOUT');
      push(5, '22');
      push(330, '1A');
      push(100, 'AcDbPlotSettings');
      push(1, '');
      push(2, 'none_device');
      push(4, paperName);
      push(40, '0');
      push(41, '0');
      push(42, '0');
      push(43, '0');
      push(44, String(paperW));
      push(45, String(paperH));
      push(46, '0');
      push(47, '0');
      push(48, '0');
      push(49, '0');
      push(140, '0');
      push(141, '0');
      push(142, '1');
      push(143, '1');
      push(70, 688);
      push(72, 1);
      push(73, 1);
      push(74, 5);
      push(7, '');
      push(75, 0);
      push(147, '1');
      push(148, '0');
      push(149, '0');
      push(100, 'AcDbLayout');
      push(1, 'Model');
      push(70, 1);
      push(71, 0);
      push(10, sx(extMinX));
      push(20, sy(extMinY));
      push(11, sx(extMaxX));
      push(21, sy(extMaxY));
      push(12, '0');
      push(22, '0');
      push(32, '0');
      push(14, sx(extMinX));
      push(24, sy(extMinY));
      push(34, '0');
      push(15, sx(extMaxX));
      push(25, sy(extMaxY));
      push(35, '0');
      push(146, '0');
      push(13, '0');
      push(23, '0');
      push(33, '0');
      push(16, '1');
      push(26, '0');
      push(36, '0');
      push(17, '0');
      push(27, '1');
      push(37, '0');
      push(76, 0);
      push(330, '1F');

      // Layout1 Paper Space Layout (handle 1E -> BLOCK_RECORD 1B)
      push(0, 'LAYOUT');
      push(5, '1E');
      push(330, '1A');
      push(100, 'AcDbPlotSettings');
      push(1, '');
      push(2, 'none_device');
      push(4, paperName);
      push(40, '0');
      push(41, '0');
      push(42, '0');
      push(43, '0');
      push(44, String(paperW));
      push(45, String(paperH));
      push(46, '0');
      push(47, '0');
      push(48, '0');
      push(49, '0');
      push(140, '0');
      push(141, '0');
      push(142, '1');
      push(143, '1');
      push(70, 688);
      push(72, 1);
      push(73, 1);
      push(74, 5);
      push(7, '');
      push(75, 0);
      push(147, '1');
      push(148, '0');
      push(149, '0');
      push(100, 'AcDbLayout');
      push(1, 'Layout1');
      push(70, 1);
      push(71, 1);
      push(10, '0');
      push(20, '0');
      push(11, String(paperW));
      push(21, String(paperH));
      push(12, '0');
      push(22, '0');
      push(32, '0');
      push(14, '0');
      push(24, '0');
      push(34, '0');
      push(15, String(paperW));
      push(25, String(paperH));
      push(35, '0');
      push(146, '0');
      push(13, '0');
      push(23, '0');
      push(33, '0');
      push(16, '1');
      push(26, '0');
      push(36, '0');
      push(17, '0');
      push(27, '1');
      push(37, '0');
      push(76, 0);
      push(330, '1B');

      push(0, 'ENDSEC');

      if (handseedLineIndex >= 0) {
        prefixLines[handseedLineIndex] = (nextHandle + 16).toString(16).toUpperCase();
      }
      if (blockRecordCountIndex >= 0) {
        prefixLines[blockRecordCountIndex] = String(2 + blocks.size);
      }
    }

    const out: string[] = [];
    const appendAll = (src: string[]) => {
      for (let i = 0; i < src.length; i++) out.push(src[i]);
    };

    // 1..3. HEADER, CLASSES, TABLES (up through *Paper_Space BLOCK_RECORD)
    appendAll(prefixLines);
    if (isR2007) {
      for (const blk of blocks.values()) {
        pushTo(out, 0, 'BLOCK_RECORD');
        pushTo(out, 5, blk.recordHandle);
        pushTo(out, 330, '1');
        pushTo(out, 100, 'AcDbSymbolTableRecord');
        pushTo(out, 100, 'AcDbBlockTableRecord');
        pushTo(out, 2, blk.name);
        pushTo(out, 340, '0');
        pushTo(out, 70, 0);
        pushTo(out, 280, 1); // Explodable
        pushTo(out, 281, 0); // Allow non-uniform scaling (required for unit-scaled window blocks & flips)
      }
      pushTo(out, 0, 'ENDTAB'); // close BLOCK_RECORD table
    }
    pushTo(out, 0, 'ENDSEC'); // close TABLES section

    // 4. BLOCKS SECTION
    pushTo(out, 0, 'SECTION');
    pushTo(out, 2, 'BLOCKS');
    if (isR2007) {
      pushTo(out, 0, 'BLOCK');
      pushTo(out, 5, '20');
      pushTo(out, 330, '1F');
      pushTo(out, 100, 'AcDbEntity');
      pushTo(out, 8, '0');
      pushTo(out, 100, 'AcDbBlockBegin');
      pushTo(out, 2, '*Model_Space');
      pushTo(out, 70, 0);
      pushTo(out, 10, '0');
      pushTo(out, 20, '0');
      pushTo(out, 30, '0');
      pushTo(out, 3, '*Model_Space');
      pushTo(out, 1, '');
      pushTo(out, 0, 'ENDBLK');
      pushTo(out, 5, '21');
      pushTo(out, 330, '1F');
      pushTo(out, 100, 'AcDbEntity');
      pushTo(out, 8, '0');
      pushTo(out, 100, 'AcDbBlockEnd');

      pushTo(out, 0, 'BLOCK');
      pushTo(out, 5, '1C');
      pushTo(out, 330, '1B');
      pushTo(out, 100, 'AcDbEntity');
      pushTo(out, 67, 1);
      pushTo(out, 8, '0');
      pushTo(out, 100, 'AcDbBlockBegin');
      pushTo(out, 2, '*Paper_Space');
      pushTo(out, 70, 0);
      pushTo(out, 10, '0');
      pushTo(out, 20, '0');
      pushTo(out, 30, '0');
      pushTo(out, 3, '*Paper_Space');
      pushTo(out, 1, '');
      pushTo(out, 0, 'ENDBLK');
      pushTo(out, 5, '1D');
      pushTo(out, 330, '1B');
      pushTo(out, 100, 'AcDbEntity');
      pushTo(out, 67, 1);
      pushTo(out, 8, '0');
      pushTo(out, 100, 'AcDbBlockEnd');
    }
    for (const blk of blocks.values()) {
      pushTo(out, 0, 'BLOCK');
      if (isR2007) {
        pushTo(out, 5, blk.beginHandle);
        pushTo(out, 330, blk.recordHandle);
        pushTo(out, 100, 'AcDbEntity');
      }
      pushTo(out, 8, '0');
      if (isR2007) pushTo(out, 100, 'AcDbBlockBegin');
      pushTo(out, 2, blk.name);
      pushTo(out, 70, 0);
      pushTo(out, 10, '0');
      pushTo(out, 20, '0');
      pushTo(out, 30, '0');
      pushTo(out, 3, blk.name);
      pushTo(out, 1, '');
      appendAll(blk.bodyLines);
      pushTo(out, 0, 'ENDBLK');
      if (isR2007) {
        pushTo(out, 5, blk.endHandle);
        pushTo(out, 330, blk.recordHandle);
        pushTo(out, 100, 'AcDbEntity');
      }
      pushTo(out, 8, '0');
      if (isR2007) pushTo(out, 100, 'AcDbBlockEnd');
    }
    pushTo(out, 0, 'ENDSEC');

    // 5. ENTITIES SECTION
    pushTo(out, 0, 'SECTION');
    pushTo(out, 2, 'ENTITIES');
    appendAll(entityLines);
    pushTo(out, 0, 'ENDSEC');

    // 6. OBJECTS SECTION (AC1021 only)
    appendAll(suffixLines);

    pushTo(out, 0, 'EOF');
    return out.join('\r\n') + '\r\n';
  };

  return {
    version,
    unitScale: scale,
    emitLine,
    emitPolyline,
    emitRect,
    emitCircle,
    emitEllipse,
    emitArc,
    emitSwingArc,
    emitText,
    emitDimensionLine,
    emitHatch,
    ensureBlock,
    emitInsert,
    finish,
  };
}

/** Emits clean 45-degree architectural tick mark centered at (px, py) along direction (ux, uy). */
function emitArchTick(
  w: DxfWriter,
  layer: string,
  px: number,
  py: number,
  ux: number,
  uy: number,
  halfLenM: number
) {
  const nx = -uy;
  const ny = ux;
  const tx = (ux + nx) * halfLenM * 0.7071;
  const ty = (uy + ny) * halfLenM * 0.7071;
  w.emitLine(layer, px - tx, py - ty, px + tx, py + ty);
}

/** Emits a chain dimension segment (converting Y-down meters -> Y-up DXF meters). */
function emitChainDimension(
  w: DxfWriter,
  cd: ArchChainDimension,
  unit: DxfUnit,
  ox: number,
  oy: number
) {
  const fx = (x: number) => x + ox;
  const fy = (yDown: number) => -yDown + oy;

  const d1x = fx(cd.x1);
  const d1y = fy(cd.y1);
  const d2x = fx(cd.x2);
  const d2y = fy(cd.y2);
  const len = Math.hypot(d2x - d1x, d2y - d1y);
  if (len < 0.02) return;

  const nx = cd.nx;
  const ny = -cd.ny; // flipped Y normal pointing outward away from plan
  const ux = (d2x - d1x) / len;
  const uy = (d2y - d1y) / len;

  const gap = 0.08;
  const overshoot = 0.08;
  const e1sx = fx(cd.ox1) + nx * gap;
  const e1sy = fy(cd.oy1) + ny * gap;
  const e2sx = fx(cd.ox2) + nx * gap;
  const e2sy = fy(cd.oy2) + ny * gap;

  w.emitLine('A-ANNO-DIMS', e1sx, e1sy, d1x + nx * overshoot, d1y + ny * overshoot);
  w.emitLine('A-ANNO-DIMS', e2sx, e2sy, d2x + nx * overshoot, d2y + ny * overshoot);
  w.emitLine('A-ANNO-DIMS', d1x, d1y, d2x, d2y);

  const tickHalf = cd.tier === 3 ? 0.08 : 0.06;
  emitArchTick(w, 'A-ANNO-DIMS', d1x, d1y, ux, uy, tickHalf);
  emitArchTick(w, 'A-ANNO-DIMS', d2x, d2y, ux, uy, tickHalf);

  const isVertical = cd.side === 'left' || cd.side === 'right';
  const label = unit === 'cm' ? `${Math.round(cd.lengthM * 100)}` : cd.lengthM.toFixed(2);
  const textH = cd.tier === 3 ? 0.145 : cd.tier === 2 ? 0.12 : 0.1;
  // Skip crowding ultra-tiny segments on tier 1/2
  if (len < textH * 1.9 && cd.tier < 3) return;
  const textOff = textH * 0.95;
  const mx = (d1x + d2x) / 2 + nx * textOff;
  const my = (d1y + d2y) / 2 + ny * textOff;
  w.emitText('A-ANNO-DIMS', mx, my, label, textH, isVertical ? 90 : 0, 'center');
}

function emitManualMeasurement(
  w: DxfWriter,
  mm: ArchManualMeasurement,
  unit: DxfUnit,
  ox: number,
  oy: number
) {
  const fx = (x: number) => x + ox;
  const fy = (yDown: number) => -yDown + oy;

  const d1x = fx(mm.d1x);
  const d1y = fy(mm.d1y);
  const d2x = fx(mm.d2x);
  const d2y = fy(mm.d2y);
  const len = Math.hypot(d2x - d1x, d2y - d1y);
  if (len < 0.02) return;

  const ux = (d2x - d1x) / len;
  const uy = (d2y - d1y) / len;
  let nx = -uy;
  let ny = ux;
  if (ny < 0) {
    nx = -nx;
    ny = -ny;
  }

  w.emitLine('A-ANNO-DIMS', fx(mm.ext1Start.x), fy(mm.ext1Start.y), fx(mm.ext1End.x), fy(mm.ext1End.y));
  w.emitLine('A-ANNO-DIMS', fx(mm.ext2Start.x), fy(mm.ext2Start.y), fx(mm.ext2End.x), fy(mm.ext2End.y));
  w.emitLine('A-ANNO-DIMS', d1x, d1y, d2x, d2y);
  emitArchTick(w, 'A-ANNO-DIMS', d1x, d1y, ux, uy, 0.075);
  emitArchTick(w, 'A-ANNO-DIMS', d2x, d2y, ux, uy, 0.075);

  const label = unit === 'cm' ? `${Math.round(mm.valueM * 100)} cm` : `${mm.valueM.toFixed(2)} m`;
  let angle = (Math.atan2(uy, ux) * 180) / Math.PI;
  if (angle > 90 || angle <= -90) angle += 180;
  w.emitText('A-ANNO-DIMS', (d1x + d2x) / 2 + nx * 0.14, (d1y + d2y) / 2 + ny * 0.14, label, 0.13, angle, 'center');
}

function pickLargestRectCenter(rects: ReadonlyArray<Rect2>): Pt2[] {
  let best: Rect2 | null = null;
  let bestArea = 0;
  for (const r of rects) {
    const area = Math.abs(r.w * r.h);
    if (area > bestArea) {
      bestArea = area;
      best = r;
    }
  }
  return best ? [{ x: best.x + best.w / 2, y: best.y + best.h / 2 }] : [];
}

/**
 * Registers a unit-normalized 1x1 drawing-unit window block centered at (0, 0) on layer 0.
 * Inserting with Scale X = width * unitScale and Scale Y = thickness * unitScale lets users
 * resize width & wall thickness directly in AutoCAD Properties without distorting lines.
 */
function ensureUnitWindowBlock(w: DxfWriter, variant: 'double' | 'mullion' | 'sliding'): string {
  const name = variant === 'sliding' ? 'WIND_SLIDE' : variant === 'mullion' ? 'WIND_DBL_MULL' : 'WIND_DBL';
  return w.ensureBlock(
    name,
    () => {
      // Jambs & outer sill lines spanning [-0.5, +0.5] x [-0.5, +0.5]
      w.emitLine('0', -0.5, -0.5, -0.5, 0.5);
      w.emitLine('0', 0.5, -0.5, 0.5, 0.5);
      w.emitLine('0', -0.5, 0.5, 0.5, 0.5);
      w.emitLine('0', -0.5, -0.5, 0.5, -0.5);
      if (variant === 'sliding') {
        w.emitLine('0', -0.5, 0.175, 0.06, 0.175);
        w.emitLine('0', -0.06, -0.175, 0.5, -0.175);
      } else {
        w.emitLine('0', -0.5, -0.14, 0.5, -0.14);
        w.emitLine('0', -0.5, 0.14, 0.5, 0.14);
        if (variant === 'mullion') {
          w.emitLine('0', 0, -0.14, 0, 0.14);
        }
      }
    },
    { rawDrawingUnits: true }
  );
}

/** Emits a center-anchored exact-size reusable door BLOCK + INSERT (flip X/Y = ±1 in place). */
function emitArchDoorBlock(
  w: DxfWriter,
  door: ArchDoorSymbol,
  fx: (x: number) => number,
  fy: (yDown: number) => number
) {
  const cr = door.cutRect;
  const isHoriz = door.orientation === 'h';
  const widthM = isHoriz ? cr.w : cr.h;
  const thickM = isHoriz ? cr.h : cr.w;
  if (widthM < 0.05 || thickM < 0.01) return;

  const cx = fx(cr.x + cr.w / 2);
  const cy = fy(cr.y + cr.h / 2);
  const ux = isHoriz ? 1 : 0;
  const uy = isHoriz ? 0 : 1;
  const nx = -uy;
  const ny = ux;
  const rotDeg = isHoriz ? 0 : 90;

  let flipX = 1;
  let flipY = 1;
  const leaf0 = door.leaves[0];
  if (leaf0) {
    const hx = fx(leaf0.hx);
    const hy = fy(leaf0.hy);
    const tx = fx(leaf0.tx);
    const ty = fy(leaf0.ty);
    const swingDot = (tx - hx) * nx + (ty - hy) * ny;
    flipY = swingDot >= 0 ? 1 : -1;
    if (!door.isDouble) {
      const hingeDot = (hx - cx) * ux + (hy - cy) * uy;
      flipX = hingeDot <= 0 ? 1 : -1;
    }
  }

  const prefix = door.isStall
    ? door.isDouble
      ? 'DOOR_STALL_D'
      : 'DOOR_STALL'
    : door.isAluminum
      ? door.isDouble
        ? 'DOOR_ALUM_D'
        : 'DOOR_ALUM'
      : door.isDouble
        ? 'DOOR_DBL'
        : 'DOOR_SGL';
  const rawName = `${prefix}_${dimKey(widthM)}_T${dimKey(thickM)}`;
  const halfW = widthM / 2;
  const ht = thickM / 2;
  const leafThick = Math.min(0.045, widthM * 0.08);
  const hasThreshold = Boolean(door.threshold);

  const blk = w.ensureBlock(rawName, () => {
    // Jambs
    w.emitLine('0', -halfW, -ht, -halfW, ht);
    w.emitLine('0', halfW, -ht, halfW, ht);
    if (hasThreshold) {
      w.emitLine('0', -halfW, 0, halfW, 0, 256, 'DASHED');
    }
    if (door.isDouble) {
      w.emitRect('0', -halfW, ht, leafThick, halfW);
      w.emitArc('0', -halfW, ht, halfW, 0, 90);
      w.emitRect('0', halfW - leafThick, ht, leafThick, halfW);
      w.emitArc('0', halfW, ht, halfW, 90, 180);
    } else {
      // Canonical single leaf hinged at (-W/2, +T/2) swinging CCW toward +Y (0 -> 90 deg)
      w.emitRect('0', -halfW, ht, leafThick, widthM);
      w.emitArc('0', -halfW, ht, widthM, 0, 90);
    }
  });

  w.emitInsert('A-DOOR', blk, cx, cy, flipX, flipY, rotDeg);
}

/** Emits a reusable unit-scaled 1x1 window BLOCK + INSERT for an Auto-Layout window. */
function emitArchWindowBlock(
  w: DxfWriter,
  win: ArchWindowSymbol,
  fx: (x: number) => number,
  fy: (yDown: number) => number
) {
  const cr = win.cutRect;
  const isHoriz = win.orientation === 'h';
  const widthM = isHoriz ? cr.w : cr.h;
  const thickM = isHoriz ? cr.h : cr.w;
  if (widthM < 0.05 || thickM < 0.01) return;

  const cx = fx(cr.x + cr.w / 2);
  const cy = fy(cr.y + cr.h / 2);
  const rotDeg = isHoriz ? 0 : 90;
  const blk = ensureUnitWindowBlock(w, win.mullions.length > 0 ? 'mullion' : 'double');
  w.emitInsert('A-WIND', blk, cx, cy, widthM * w.unitScale, thickM * w.unitScale, rotDeg);
}

/** Emits a reusable center-anchored BLOCK + INSERT for a WC or basin sanitary fixture. */
function emitSanitaryFixtureBlock(
  w: DxfWriter,
  fix: ArchSanitaryFixture,
  idx: number,
  fx: (x: number) => number,
  fy: (yDown: number) => number
) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const grow = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };
  for (const r of fix.rects) {
    grow(fx(r.x), fy(r.y + r.h));
    grow(fx(r.x + r.w), fy(r.y));
  }
  for (const el of fix.ellipses) {
    grow(fx(el.cx) - el.rx, fy(el.cy) - el.ry);
    grow(fx(el.cx) + el.rx, fy(el.cy) + el.ry);
  }
  for (const c of fix.circles) {
    grow(fx(c.cx) - c.r, fy(c.cy) - c.r);
    grow(fx(c.cx) + c.r, fy(c.cy) + c.r);
  }
  if (!Number.isFinite(minX)) return;

  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const bw = maxX - minX;
  const bh = maxY - minY;

  let rotDeg = 0;
  let rawName = `FIX_PLUMB_${idx + 1}`;
  if (fix.kind === 'wc' && fix.rects.length > 0 && fix.ellipses.length > 0) {
    const r0 = fix.rects[0];
    const e0 = fix.ellipses[0];
    const dx = fx(e0.cx) - fx(r0.x + r0.w / 2);
    const dy = fy(e0.cy) - fy(r0.y + r0.h / 2);
    rotDeg = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 0 : 180) : dy >= 0 ? 90 : 270;
    const perp = rotDeg === 0 || rotDeg === 180 ? bh : bw;
    const along = rotDeg === 0 || rotDeg === 180 ? bw : bh;
    rawName = `FIX_WC_${dimKey(perp)}X${dimKey(along)}`;
  } else if (fix.kind === 'basin') {
    rotDeg = bh > bw ? 90 : 0;
    rawName = `FIX_BASIN_${dimKey(Math.max(bw, bh))}X${dimKey(Math.min(bw, bh))}`;
  }

  const rad = (rotDeg * Math.PI) / 180;
  const cos = Math.round(Math.cos(rad));
  const sin = Math.round(Math.sin(rad));
  const toLocal = (px: number, py: number): Pt2 => {
    const dx = px - cx;
    const dy = py - cy;
    return { x: dx * cos + dy * sin, y: -dx * sin + dy * cos };
  };
  const swapAxes = rotDeg === 90 || rotDeg === 270;

  const blk = w.ensureBlock(rawName, () => {
    for (const r of fix.rects) {
      const a = toLocal(fx(r.x), fy(r.y + r.h));
      const b = toLocal(fx(r.x + r.w), fy(r.y));
      w.emitRect('0', Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    }
    for (const el of fix.ellipses) {
      const lc = toLocal(fx(el.cx), fy(el.cy));
      w.emitEllipse('0', lc.x, lc.y, swapAxes ? el.ry : el.rx, swapAxes ? el.rx : el.ry);
    }
    for (const c of fix.circles) {
      const lc = toLocal(fx(c.cx), fy(c.cy));
      w.emitCircle('0', lc.x, lc.y, c.r);
    }
  });

  w.emitInsert('A-FURN-PLUMB', blk, cx, cy, 1, 1, rotDeg);
}

/** Emits a reusable BLOCK + INSERT for a Manual CAD door or window opening. */
function emitManualOpeningBlock(
  w: DxfWriter,
  kind: 'door' | 'window',
  style: CadDoorStyle | CadWindowStyle,
  mx: number,
  my: number,
  opLen: number,
  thickness: number,
  rotDeg: number,
  swing: 1 | -1,
  hingeStart: boolean
) {
  if (opLen < 0.05 || thickness < 0.01) return;
  const halfW = opLen / 2;
  const ht = thickness / 2;
  const wKey = dimKey(opLen);
  const tKey = dimKey(thickness);

  if (kind === 'window') {
    const wStyle = style as CadWindowStyle;
    if (wStyle === 'sliding') {
      const blk = ensureUnitWindowBlock(w, 'sliding');
      w.emitInsert('A-WIND', blk, mx, my, opLen * w.unitScale, thickness * w.unitScale, rotDeg);
      return;
    }
    if (wStyle === 'casement_single') {
      const blk = w.ensureBlock(`WIND_CASE1_${wKey}_T${tKey}`, () => {
        w.emitLine('0', -halfW, -ht, -halfW, ht);
        w.emitLine('0', halfW, -ht, halfW, ht);
        w.emitLine('0', -halfW, ht, halfW, ht);
        w.emitLine('0', -halfW, -ht, halfW, -ht);
        w.emitLine('0', -halfW, 0, halfW, 0);
        w.emitLine('0', -halfW, 0, -halfW, opLen * 0.85);
        w.emitSwingArc('0', -halfW, 0, halfW, 0, -halfW, opLen * 0.85, 'DASHED');
      });
      w.emitInsert('A-WIND', blk, mx, my, hingeStart ? 1 : -1, swing, rotDeg);
      return;
    }
    if (wStyle === 'casement_double') {
      const blk = w.ensureBlock(`WIND_CASE2_${wKey}_T${tKey}`, () => {
        w.emitLine('0', -halfW, -ht, -halfW, ht);
        w.emitLine('0', halfW, -ht, halfW, ht);
        w.emitLine('0', -halfW, ht, halfW, ht);
        w.emitLine('0', -halfW, -ht, halfW, -ht);
        w.emitLine('0', -halfW, 0, halfW, 0);
        w.emitLine('0', -halfW, 0, -halfW, halfW);
        w.emitLine('0', halfW, 0, halfW, halfW);
        w.emitArc('0', -halfW, 0, halfW, 0, 90, 256, 'DASHED');
        w.emitArc('0', halfW, 0, halfW, 90, 180, 256, 'DASHED');
      });
      w.emitInsert('A-WIND', blk, mx, my, 1, swing, rotDeg);
      return;
    }
    if (wStyle === 'awning') {
      const blk = w.ensureBlock(`WIND_AWN_${wKey}_T${tKey}`, () => {
        const tipY = Math.min(0.45, opLen * 0.6);
        w.emitLine('0', -halfW, -ht, -halfW, ht);
        w.emitLine('0', halfW, -ht, halfW, ht);
        w.emitLine('0', -halfW, ht, halfW, ht);
        w.emitLine('0', -halfW, -ht, halfW, -ht);
        w.emitLine('0', -halfW, 0, halfW, 0);
        w.emitLine('0', -halfW, 0, 0, tipY, 256, 'DASHED');
        w.emitLine('0', halfW, 0, 0, tipY, 256, 'DASHED');
      });
      w.emitInsert('A-WIND', blk, mx, my, 1, swing, rotDeg);
      return;
    }
    if (wStyle === 'bay') {
      const blk = w.ensureBlock(`WIND_BAY_${wKey}_T${tKey}`, () => {
        const depth = Math.min(0.6, Math.max(0.3, opLen * 0.25));
        const inset = opLen * 0.2;
        w.emitLine('0', -halfW, -ht, -halfW, ht);
        w.emitLine('0', halfW, -ht, halfW, ht);
        w.emitLine('0', -halfW, ht, halfW, ht);
        w.emitLine('0', -halfW, -ht, halfW, -ht);
        w.emitPolyline(
          '0',
          [
            { x: -halfW, y: ht },
            { x: -halfW + inset, y: ht + depth },
            { x: halfW - inset, y: ht + depth },
            { x: halfW, y: ht },
          ],
          false
        );
        w.emitLine('0', -halfW, 0, halfW, 0, 256, 'DASHED');
      });
      w.emitInsert('A-WIND', blk, mx, my, 1, swing, rotDeg);
      return;
    }
    const blk = ensureUnitWindowBlock(w, 'double');
    w.emitInsert('A-WIND', blk, mx, my, opLen * w.unitScale, thickness * w.unitScale, rotDeg);
    return;
  }

  // Doors (exact-size center-anchored blocks so |xScale| = |yScale| = 1 keeps arcs circular)
  const dStyle = style as CadDoorStyle;
  const leafThick = Math.min(0.045, opLen * 0.08);
  if (dStyle === 'opening') {
    const blk = w.ensureBlock(`DOOR_OPEN_${wKey}_T${tKey}`, () => {
      w.emitLine('0', -halfW, -ht, -halfW, ht);
      w.emitLine('0', halfW, -ht, halfW, ht);
      w.emitLine('0', -halfW, ht, halfW, ht, 256, 'DASHED');
      w.emitLine('0', -halfW, -ht, halfW, -ht, 256, 'DASHED');
    });
    w.emitInsert('A-DOOR', blk, mx, my, 1, 1, rotDeg);
    return;
  }
  if (dStyle === 'double') {
    const blk = w.ensureBlock(`DOOR_MDBL_${wKey}_T${tKey}`, () => {
      w.emitLine('0', -halfW, -ht, -halfW, ht);
      w.emitLine('0', halfW, -ht, halfW, ht);
      w.emitRect('0', -halfW, 0, leafThick, halfW);
      w.emitArc('0', -halfW, 0, halfW, 0, 90);
      w.emitRect('0', halfW - leafThick, 0, leafThick, halfW);
      w.emitArc('0', halfW, 0, halfW, 90, 180);
    });
    w.emitInsert('A-DOOR', blk, mx, my, 1, swing, rotDeg);
    return;
  }
  if (dStyle === 'sliding') {
    const blk = w.ensureBlock(`DOOR_MSLIDE_${wKey}_T${tKey}`, () => {
      const ov = opLen * 0.08;
      w.emitLine('0', -halfW, -ht, -halfW, ht);
      w.emitLine('0', halfW, -ht, halfW, ht);
      w.emitLine('0', -halfW, ht * 0.35, ov, ht * 0.35);
      w.emitLine('0', -ov, -ht * 0.35, halfW, -ht * 0.35);
      w.emitLine('0', -halfW, 0, halfW, 0, 256, 'DASHED');
    });
    w.emitInsert('A-DOOR', blk, mx, my, 1, 1, rotDeg);
    return;
  }
  if (dStyle === 'pocket') {
    const blk = w.ensureBlock(`DOOR_MPOCKET_${wKey}_T${tKey}`, () => {
      w.emitLine('0', -halfW, -ht, -halfW, ht);
      w.emitLine('0', halfW, -ht, halfW, ht);
      w.emitLine('0', -halfW, 0, halfW, 0);
      w.emitLine('0', -halfW, ht * 0.25, -halfW - opLen, ht * 0.25, 256, 'DASHED');
      w.emitLine('0', -halfW, -ht * 0.25, -halfW - opLen, -ht * 0.25, 256, 'DASHED');
    });
    w.emitInsert('A-DOOR', blk, mx, my, hingeStart ? 1 : -1, 1, rotDeg);
    return;
  }
  if (dStyle === 'folding') {
    const blk = w.ensureBlock(`DOOR_MFOLD_${wKey}_T${tKey}`, () => {
      const panels = 4;
      const step = opLen / panels;
      const depth = Math.min(0.35, step * 0.8);
      const pts: Pt2[] = [];
      for (let k = 0; k <= panels; k++) {
        pts.push({ x: -halfW + step * k, y: k % 2 === 1 ? depth : 0 });
      }
      w.emitLine('0', -halfW, -ht, -halfW, ht);
      w.emitLine('0', halfW, -ht, halfW, ht);
      w.emitPolyline('0', pts, false);
    });
    w.emitInsert('A-DOOR', blk, mx, my, 1, swing, rotDeg);
    return;
  }
  // Single swing door (centerline-hinged to preserve manual CAD preview geometry)
  const blk = w.ensureBlock(`DOOR_MSGL_${wKey}_T${tKey}`, () => {
    w.emitLine('0', -halfW, -ht, -halfW, ht);
    w.emitLine('0', halfW, -ht, halfW, ht);
    w.emitRect('0', -halfW, 0, leafThick, opLen);
    w.emitArc('0', -halfW, 0, opLen, 0, 90);
  });
  w.emitInsert('A-DOOR', blk, mx, my, hingeStart ? 1 : -1, swing, rotDeg);
}

/** Emits clean unioned Auto-Layout plan geometry (NO ROOMS_ZONES rectangles, NO corner squares). */
function emitArchitecturalAutoLayoutEntities(
  w: DxfWriter,
  geom: ArchitecturalPlanGeometry,
  unit: DxfUnit,
  ox = 0,
  oy = 0
) {
  const fx = (x: number) => x + ox;
  const fy = (yDown: number) => -yDown + oy;
  const flipPts = (pts: ReadonlyArray<Pt2>): Pt2[] => pts.map((p) => ({ x: fx(p.x), y: fy(p.y) }));

  // 1. Unified ANSI31 45-degree hatch inside cut walls (native HATCH in R2007+, grouped BLOCK in R12)
  if (w.version === 'r2007') {
    if (geom.mainWalls.loops.length > 0) {
      w.emitHatch(
        'A-WALL-HATCH',
        geom.mainWalls.loops.map(flipPts),
        0.14,
        pickLargestRectCenter(geom.mainWalls.fillRects).map((p) => ({ x: fx(p.x), y: fy(p.y) }))
      );
    }
    if (geom.subWalls.loops.length > 0) {
      w.emitHatch(
        'A-WALL-HATCH',
        geom.subWalls.loops.map(flipPts),
        0.18,
        pickLargestRectCenter(geom.subWalls.fillRects).map((p) => ({ x: fx(p.x), y: fy(p.y) }))
      );
    }
  } else {
    if (geom.mainHatch.length > 0) {
      const blk = w.ensureBlock('HATCH_WALLS_MAIN', () => {
        for (const seg of geom.mainHatch) {
          w.emitLine('0', seg.x1, -seg.y1, seg.x2, -seg.y2);
        }
      });
      w.emitInsert('A-WALL-HATCH', blk, ox, oy, 1, 1, 0);
    }
    if (geom.subHatch.length > 0) {
      const blk = w.ensureBlock('HATCH_WALLS_SUB', () => {
        for (const seg of geom.subHatch) {
          w.emitLine('0', seg.x1, -seg.y1, seg.x2, -seg.y2);
        }
      });
      w.emitInsert('A-WALL-HATCH', blk, ox, oy, 1, 1, 0);
    }
  }

  // 2. Seamless unioned main cut walls (0.35 mm) — zero corner squares, zero internal seam lines
  const pb = geom.planBounds;
  const touchesOuter = (loop: Pt2[]): boolean =>
    loop.some(
      (p) =>
        Math.abs(p.x - pb.minX) < 0.02 ||
        Math.abs(p.x - pb.maxX) < 0.02 ||
        Math.abs(p.y - pb.minY) < 0.02 ||
        Math.abs(p.y - pb.maxY) < 0.02
    );

  for (const loop of geom.mainWalls.loops) {
    const layer = touchesOuter(loop) ? 'A-WALL-EXT' : 'A-WALL-INT';
    w.emitPolyline(layer, flipPts(loop), true);
  }

  // 3. Seamless unioned 10 cm sub-partitions (0.25 mm)
  for (const loop of geom.subWalls.loops) {
    w.emitPolyline('A-WALL-SUB', flipPts(loop), true);
  }

  // 3b. New masonry construction walls ('أعمال بناء') — dedicated green layer A-WALL-NEW (ACI 3)
  if (geom.newWalls.loops.length > 0) {
    if (w.version === 'r2007') {
      w.emitHatch(
        'A-WALL-NEW',
        geom.newWalls.loops.map(flipPts),
        0.14,
        pickLargestRectCenter(geom.newWalls.fillRects).map((p) => ({ x: fx(p.x), y: fy(p.y) })),
        3
      );
    } else if (geom.newHatch.length > 0) {
      const blk = w.ensureBlock('HATCH_WALLS_NEW', () => {
        for (const seg of geom.newHatch) {
          w.emitLine('0', seg.x1, -seg.y1, seg.x2, -seg.y2, 3);
        }
      });
      w.emitInsert('A-WALL-NEW', blk, ox, oy, 1, 1, 0);
    }
    for (const loop of geom.newWalls.loops) {
      w.emitPolyline('A-WALL-NEW', flipPts(loop), true, 3);
    }
  }

  // 3c. Individual custom-colored walls (exact DXF True Color 420 + nearest ACI 62)
  for (const cw of geom.customColoredWalls) {
    const targetLayer = cw.isSub ? 'A-WALL-SUB' : 'A-WALL-INT';
    if (w.version === 'r2007') {
      w.emitHatch(
        targetLayer,
        cw.walls.loops.map(flipPts),
        cw.isSub ? 0.18 : 0.14,
        pickLargestRectCenter(cw.walls.fillRects).map((p) => ({ x: fx(p.x), y: fy(p.y) })),
        256,
        cw.color
      );
    }
    for (const loop of cw.walls.loops) {
      w.emitPolyline(targetLayer, flipPts(loop), true, 256, undefined, cw.color);
    }
  }

  // 4. Doors (unified reusable center-anchored BLOCK/INSERT — flip in place with Scale X/Y = -1)
  for (const door of geom.doors) {
    emitArchDoorBlock(w, door, fx, fy);
  }

  // 5. Windows (unified parametric 1x1 BLOCK/INSERT — resize via Scale X = width, Scale Y = thickness)
  for (const win of geom.windows) {
    emitArchWindowBlock(w, win, fx, fy);
  }

  // 6. Lightweight sanitary fixtures (reusable WC + basin BLOCK/INSERT)
  for (let i = 0; i < geom.sanitaryFixtures.length; i++) {
    emitSanitaryFixtureBlock(w, geom.sanitaryFixtures[i], i, fx, fy);
  }

  // 7. Collision-free room & stall labels (SEPARATE Arabic title, LTR dims, LTR area entities)
  for (const lbl of geom.labels) {
    const cx = fx(lbl.cx);
    const cy = fy(lbl.cy);
    const rows: Array<{ text: string; h: number }> = [];
    if (lbl.title) rows.push({ text: lbl.title, h: lbl.titleFontM });
    if (lbl.dimsLine) rows.push({ text: lbl.dimsLine, h: lbl.dimsFontM });
    if (lbl.areaLine) rows.push({ text: lbl.areaLine, h: lbl.areaFontM });
    if (rows.length === 0) continue;

    const lineGap = 0.055;
    const totalH = rows.reduce((acc, r) => acc + r.h, 0) + lineGap * (rows.length - 1);
    let cursorY = cy + totalH / 2;
    for (const row of rows) {
      const midY = cursorY - row.h / 2;
      w.emitText('A-ANNO-TEXT', cx, midY, row.text, row.h, 0, 'center');
      cursorY -= row.h + lineGap;
    }
  }

  // 8. Multi-tier architectural chain dimensions on all 4 sides
  for (const cd of geom.chainDimensions) {
    emitChainDimension(w, cd, unit, ox, oy);
  }

  // 9. Pinned manual measurements
  for (const mm of geom.manualMeasurements) {
    emitManualMeasurement(w, mm, unit, ox, oy);
  }
}

/** Emits Manual CAD plan entities mapped onto clean architectural A-* layers (already Y-up). */
function emitManualPlanEntities(
  w: DxfWriter,
  plan: CadFloorPlan,
  unit: DxfUnit,
  ox = 0,
  oy = 0
) {
  const pt = (p: CadPoint): CadPoint => ({ x: p.x + ox, y: p.y + oy });

  const wallJoinGeom = computeWallJoinGeometry(plan.walls);
  for (const wall of plan.walls) {
    const len = wallLength(wall);
    if (len < 0.01) continue;
    const ux = (wall.x2 - wall.x1) / len;
    const uy = (wall.y2 - wall.y1) / len;
    const nx = -uy;
    const ny = ux;
    const ht = wall.thickness / 2;
    const endJoin = wallJoinGeom.ends.get(wall.id);
    const segments = getWallOpeningSegments(wall);
    const wallLayer = wall.thickness < 0.12 ? 'A-WALL-SUB' : 'A-WALL-EXT';

    for (const seg of segments) {
      const p1x = wall.x1 + ux * seg.start + ox;
      const p1y = wall.y1 + uy * seg.start + oy;
      const p2x = wall.x1 + ux * seg.end + ox;
      const p2y = wall.y1 + uy * seg.end + oy;

      if (!seg.opening) {
        const atStart = seg.start <= 0.02 && Boolean(endJoin);
        const atEnd = seg.end >= len - 0.02 && Boolean(endJoin);
        const sLeft = atStart ? pt(endJoin!.start.left) : { x: p1x + nx * ht, y: p1y + ny * ht };
        const eLeft = atEnd ? pt(endJoin!.end.left) : { x: p2x + nx * ht, y: p2y + ny * ht };
        const eRight = atEnd ? pt(endJoin!.end.right) : { x: p2x - nx * ht, y: p2y - ny * ht };
        const sRight = atStart ? pt(endJoin!.start.right) : { x: p1x - nx * ht, y: p1y - ny * ht };
        w.emitPolyline(wallLayer, [sLeft, eLeft, eRight, sRight], true);
        continue;
      }

      const op = seg.opening;
      const opLen = Math.hypot(p2x - p1x, p2y - p1y);
      const mx = (p1x + p2x) / 2;
      const my = (p1y + p2y) / 2;
      const swing = op.swingDir === -1 ? -1 : 1;
      const hingeStart = op.hingeSide !== -1;

      const rotDeg = (Math.atan2(uy, ux) * 180) / Math.PI;
      emitManualOpeningBlock(
        w,
        op.kind,
        resolveOpeningStyle(op),
        mx,
        my,
        opLen,
        wall.thickness,
        rotDeg,
        swing,
        hingeStart
      );
    }
  }

  // COLUMNS (closed rectangle + unified native HATCH in R2007+ or grouped BLOCK in R12)
  const colLoops: Pt2[][] = [];
  const colSeeds: Pt2[] = [];
  const colHatchSegs: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
  for (const col of plan.columns) {
    const corners = getColumnCorners(col).map(pt);
    w.emitPolyline('A-COLS', corners, true);
    colLoops.push(corners);
    if (colSeeds.length === 0) {
      colSeeds.push({ x: col.x + ox, y: col.y + oy });
    }
    if (w.version === 'r12') {
      const rad = ((col.rotationDeg || 0) * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const toLocal = (lx: number, ly: number): CadPoint => ({
        x: col.x + lx * cos - ly * sin,
        y: col.y + lx * sin + ly * cos,
      });
      const hw = col.width / 2;
      const hd = col.depth / 2;
      const step = Math.max(0.06, Math.min(col.width, col.depth) / 4);
      for (let c = -hw - hd + step; c < hw + hd; c += step) {
        const xMin = Math.max(-hw, -hd - c);
        const xMax = Math.min(hw, hd - c);
        if (xMax > xMin + 0.005) {
          const a = toLocal(xMin, xMin + c);
          const b = toLocal(xMax, xMax + c);
          colHatchSegs.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y });
        }
      }
    }
  }
  if (colLoops.length > 0) {
    if (w.version === 'r2007') {
      w.emitHatch('A-WALL-HATCH', colLoops, 0.08, colSeeds);
    } else if (colHatchSegs.length > 0) {
      const blk = w.ensureBlock('HATCH_COLS', () => {
        for (const s of colHatchSegs) {
          w.emitLine('0', s.x1, s.y1, s.x2, s.y2);
        }
      });
      w.emitInsert('A-WALL-HATCH', blk, ox, oy, 1, 1, 0);
    }
  }

  // Room labels (separated Arabic label & numeric area — no overlapping bright green polygons)
  for (const room of plan.rooms) {
    const name = room.label || room.code;
    w.emitText('A-ANNO-TEXT', room.labelX + ox, room.labelY + 0.14 + oy, name, 0.17, 0, 'center');
    w.emitText(
      'A-ANNO-TEXT',
      room.labelX + ox,
      room.labelY - 0.11 + oy,
      `A = ${room.area.toFixed(2)} m2`,
      0.13,
      0,
      'center'
    );
  }

  // DIMENSIONS
  for (const d of plan.dimensions) {
    w.emitDimensionLine(d.x1 + ox, d.y1 + oy, d.x2 + ox, d.y2 + oy, d.offset || 0.4, unit, d.overrideText, 'A-ANNO-DIMS');
  }

  // SKETCH_LINES (free lines, rectangles, circles)
  for (const s of plan.sketchLines) {
    w.emitLine('A-SKETCH', s.x1 + ox, s.y1 + oy, s.x2 + ox, s.y2 + oy);
  }
  for (const r of plan.rectangles ?? []) {
    w.emitRect('A-SKETCH', r.x + ox, r.y + oy, r.width, r.height);
  }
  for (const c of plan.circles ?? []) {
    w.emitCircle('A-SKETCH', c.cx + ox, c.cy + oy, c.radius);
  }
}

interface DxfScheduleRow {
  idx: number;
  name: string;
  dims: string;
  area: string;
  openings: string;
}

interface DxfSheetLayout {
  scaleDenom: number;
  mmToM: number;
  sheetW: number;
  sheetH: number;
  originX: number; // sheet bottom-left X in meters (Y-up)
  originY: number; // sheet bottom-left Y in meters (Y-up)
  marginMm: number;
  titleHMm: number;
  scheduleWMm: number;
  sheetWMm: number;
  sheetHMm: number;
  openingBandHMm: number;
  hasSecondPage: boolean;
  bounds: Bounds2D;
}

function pickScaleDenom(
  contentW: number,
  contentH: number,
  availWMm: number,
  availHMm: number,
  mode: ArchitecturalScaleMode
): number {
  const standards = [20, 25, 50, 75, 100, 125, 150, 200, 250, 500, 1000, 2000];
  const reqW = (Math.max(0.5, contentW) * 1000) / Math.max(20, availWMm * 0.88);
  const reqH = (Math.max(0.5, contentH) * 1000) / Math.max(20, availHMm * 0.88);
  const req = Math.max(reqW, reqH);
  if (mode !== 'auto') {
    return mode;
  }
  for (const s of standards) {
    if (s >= req) return s;
  }
  return Math.ceil(req / 500) * 500;
}

function computeDxfSheetLayout(
  contentBounds: Bounds2D,
  sheetSize: ArchitecturalSheetSize,
  scaleMode: ArchitecturalScaleMode,
  showSchedule: boolean,
  openingBandHMm = 0,
  hasSecondPage = false
): DxfSheetLayout {
  const isA3 = sheetSize === 'A3';
  const sheetWMm = isA3 ? 420 : 297;
  const sheetHMm = isA3 ? 297 : 210;
  const marginMm = isA3 ? 10 : 8;
  const titleHMm = isA3 ? 32 : 25;
  const scheduleWMm = showSchedule ? (isA3 ? 92 : 68) : 0;
  const gapMm = showSchedule ? 2.5 : 0;
  const openingReserveMm = openingBandHMm > 0 ? openingBandHMm + 2 : 0;
  const planWMm = sheetWMm - marginMm * 2 - scheduleWMm - gapMm;
  const planHMm = Math.max(40, sheetHMm - marginMm * 2 - titleHMm - 2 - openingReserveMm);

  const contentW = Math.max(1, contentBounds.maxX - contentBounds.minX);
  const contentH = Math.max(1, contentBounds.maxY - contentBounds.minY);
  const scaleDenom = pickScaleDenom(contentW, contentH, planWMm, planHMm, scaleMode);
  const mmToM = scaleDenom / 1000;

  // Center content inside the planBox (leave bottom-left strip slightly clearer for scale bar)
  const planCenterXMm = marginMm + scheduleWMm + gapMm + planWMm / 2;
  const planCenterYMm = marginMm + titleHMm + 2 + openingReserveMm + planHMm / 2;
  const contentCx = (contentBounds.minX + contentBounds.maxX) / 2;
  const contentCy = (contentBounds.minY + contentBounds.maxY) / 2;

  const originX = contentCx - planCenterXMm * mmToM;
  const originY = contentCy - planCenterYMm * mmToM;
  const sheetW = sheetWMm * mmToM;
  const sheetH = sheetHMm * mmToM;
  const totalSheetsW = hasSecondPage ? (sheetWMm * 2 + 15) * mmToM : sheetW;

  return {
    scaleDenom,
    mmToM,
    sheetW,
    sheetH,
    originX,
    originY,
    marginMm,
    titleHMm,
    scheduleWMm,
    sheetWMm,
    sheetHMm,
    openingBandHMm,
    hasSecondPage,
    bounds: {
      minX: Math.min(originX, contentBounds.minX - 0.5),
      minY: Math.min(originY, contentBounds.minY - 0.5),
      maxX: Math.max(originX + totalSheetsW, contentBounds.maxX + 0.5),
      maxY: Math.max(originY + sheetH, contentBounds.maxY + 0.5),
    },
  };
}

function fitDxfCellText(text: string, colWidthMm: number, fontMm: number, isNumeric: boolean): string {
  const factor = isNumeric ? 0.58 : 0.65;
  const maxChars = Math.max(3, Math.floor((colWidthMm - 1.2) / Math.max(0.8, fontMm * factor)));
  if (text.length <= maxChars) return text;
  return `${text.slice(0, Math.max(2, maxChars - 1))}.`;
}

function emitOpeningTableDxf(
  w: DxfWriter,
  table: OpeningTableLayout,
  layout: OpeningSchedulesBandLayout,
  originX: number,
  topY: number,
  k: number,
  plotStyle: ArchitecturalPlotStyle
) {
  if (!table.visible) return;
  const L = 'FINISHES_SCHEDULE';
  const pal = getFinishesPalette(plotStyle);
  const dx = (mmX: number) => originX + mmX * k;
  const dy = (mmFromTop: number) => topY - mmFromTop * k;

  const tx = table.xMm;
  const tw = table.widthMm;
  const th = table.heightMm;
  const titleH = layout.titleHeightMm;
  const colH = layout.colHeaderHeightMm;
  const rowH = layout.rowHeightMm;

  // Outer rectangle (native LWPOLYLINE)
  w.emitRect(L, dx(tx), dy(th), tw * k, th * k, pal.borderOuterAci, undefined, pal.borderOuterHex);
  // Title bottom rule & title text
  w.emitLine(L, dx(tx), dy(titleH), dx(tx + tw), dy(titleH), pal.borderOuterAci, undefined, pal.borderOuterHex);
  w.emitText(
    L,
    dx(tx + tw / 2),
    dy(titleH / 2),
    table.title,
    layout.titleFontMm * k,
    0,
    'center',
    pal.headerAci,
    pal.headerHex
  );

  if (table.isEmpty) {
    const bodyH = th - titleH;
    w.emitText(
      L,
      dx(tx + tw / 2),
      dy(titleH + bodyH / 2),
      table.emptyMessage,
      layout.cellFontMm * k,
      0,
      'center',
      pal.dataAci,
      pal.dataHex
    );
    return;
  }

  const chY = titleH;
  const dataY = chY + colH;
  w.emitLine(L, dx(tx), dy(dataY), dx(tx + tw), dy(dataY), pal.borderOuterAci, undefined, pal.borderOuterHex);

  for (let r = 1; r < table.rowCount; r++) {
    const ry = dataY + r * rowH;
    w.emitLine(L, dx(tx), dy(ry), dx(tx + tw), dy(ry), pal.borderInnerAci, undefined, pal.borderInnerHex);
  }

  for (const grp of table.groups) {
    if (grp.groupIndex > 0) {
      const gxRight = grp.xMm + grp.widthMm;
      w.emitLine(L, dx(gxRight), dy(chY), dx(gxRight), dy(th), pal.borderOuterAci, undefined, pal.borderOuterHex);
    }
    grp.columns.forEach((col, cIdx) => {
      if (cIdx > 0) {
        const cxRight = col.xMm + col.widthMm;
        w.emitLine(L, dx(cxRight), dy(chY), dx(cxRight), dy(th), pal.borderInnerAci, undefined, pal.borderInnerHex);
      }
      w.emitText(
        L,
        dx(col.centerXMm),
        dy(chY + colH / 2),
        col.label,
        layout.colFontMm * k,
        0,
        'center',
        pal.headerAci,
        pal.headerHex
      );
      for (let r = 0; r < table.rowCount; r++) {
        const item = grp.rows[r];
        if (!item) continue;
        const raw = getOpeningCellText(item, col.key, true);
        const text = fitDxfCellText(raw, col.widthMm, layout.cellFontMm, col.isNumeric);
        const midY = dataY + r * rowH + rowH / 2;
        const isCode = col.key === 'code';
        w.emitText(
          L,
          dx(col.centerXMm),
          dy(midY),
          text,
          (isCode ? Math.max(layout.cellFontMm, layout.colFontMm * 0.96) : layout.cellFontMm) * k,
          0,
          'center',
          isCode ? pal.codeAci : pal.dataAci,
          isCode ? pal.codeHex : pal.dataHex
        );
      }
    });
  }
}

function emitOpeningSchedulesDxf(
  w: DxfWriter,
  layout: OpeningSchedulesBandLayout,
  originX: number,
  topY: number,
  k: number,
  plotStyle: ArchitecturalPlotStyle
) {
  if (!layout.visible) return;
  emitOpeningTableDxf(w, layout.doors, layout, originX, topY, k, plotStyle);
  emitOpeningTableDxf(w, layout.windows, layout, originX, topY, k, plotStyle);
}

// Column widths (mm) strictly ordered RIGHT -> LEFT (RTL):
// [الرمز, الوظيفة, الأرضيات, الجدران, الأسقف, النعلات]
const FINISH_COL_WIDTHS_MM = [16, 36, 26, 26, 29, 18] as const;
const FINISH_TABLE_WIDTH_MM = FINISH_COL_WIDTHS_MM.reduce((a, b) => a + b, 0); // 151 mm
const FINISH_TITLE_H_MM = 9.5;
const FINISH_HDR_TOP_H_MM = 6.5;
const FINISH_HDR_SUB_H_MM = 6.5;
const FINISH_ROW_H_MM = 7.4;
const FINISH_TABLE_GAP_MM = 8.0;

interface FinishesBandMetrics {
  schedules: FloorFinishesSchedule[];
  mmToM: number;
  tableWidthM: number;
  gapBetweenTablesM: number;
  totalWidthM: number;
  maxHeightM: number;
  tableHeightsM: number[];
}

function computeFinishesTableHeightMm(rowCount: number): number {
  return FINISH_TITLE_H_MM + FINISH_HDR_TOP_H_MM + FINISH_HDR_SUB_H_MM + Math.max(1, rowCount) * FINISH_ROW_H_MM;
}

function computeFinishesBandMetrics(
  schedules: FloorFinishesSchedule[],
  mmToM: number
): FinishesBandMetrics | null {
  if (schedules.length === 0) return null;
  const tableWidthM = FINISH_TABLE_WIDTH_MM * mmToM;
  const gapBetweenTablesM = Math.max(0.8, FINISH_TABLE_GAP_MM * mmToM);
  const tableHeightsM = schedules.map((s) => computeFinishesTableHeightMm(s.rows.length) * mmToM);
  const totalWidthM = schedules.length * tableWidthM + Math.max(0, schedules.length - 1) * gapBetweenTablesM;
  const maxHeightM = Math.max(...tableHeightsM);
  return {
    schedules,
    mmToM,
    tableWidthM,
    gapBetweenTablesM,
    totalWidthM,
    maxHeightM,
    tableHeightsM,
  };
}

function getFinishesPalette(plotStyle: ArchitecturalPlotStyle) {
  if (plotStyle === 'dark_cad') {
    return {
      borderOuterHex: '#94A3B8',
      borderInnerHex: '#64748B',
      headerHex: '#4FD1C5', // legible teal-green on dark CAD backgrounds
      codeHex: '#E0B030',   // warm gold-brown
      dataHex: '#D17A7A',   // soft burgundy-brown
      borderOuterAci: 9,
      borderInnerAci: 8,
      headerAci: 134,
      codeAci: 40,
      dataAci: 14,
    };
  }
  return {
    borderOuterHex: '#596161',
    borderInnerHex: '#7A8080',
    headerHex: '#1F5347', // exact dark green / teal from reference image
    codeHex: '#9A7400',   // exact gold / brown from reference image
    dataHex: '#6B2727',   // dark burgundy / brown for finish items
    borderOuterAci: 8,
    borderInnerAci: 8,
    headerAci: 136,
    codeAci: 42,
    dataAci: 24,
  };
}

/**
 * Emits one independent RTL "جدول إكساء الفراغات - [اسم الطابق]" table per floor on layer `FINISHES_SCHEDULE`.
 * Columns right-to-left: الرمز | الوظيفة | الإكساءات (الأرضيات / الجدران / الأسقف) | النعلات.
 */
function emitFinishesSchedulesDxf(
  w: DxfWriter,
  metrics: FinishesBandMetrics,
  originLeftX: number,
  topY: number,
  plotStyle: ArchitecturalPlotStyle,
  unifiedRowCount?: number
) {
  const L = 'FINISHES_SCHEDULE';
  const k = metrics.mmToM;
  const pal = getFinishesPalette(plotStyle);

  metrics.schedules.forEach((sched, sIdx) => {
    const tx = originLeftX + sIdx * (metrics.tableWidthM + metrics.gapBetweenTablesM);
    const tw = metrics.tableWidthM;
    const rowCount = Math.max(1, sched.rows.length, unifiedRowCount ?? 0);
    const totalHMm = computeFinishesTableHeightMm(rowCount);
    const th = totalHMm * k;
    const dx = (mmFromLeft: number) => tx + mmFromLeft * k;
    const dy = (mmFromTop: number) => topY - mmFromTop * k;

    // Right-to-left column boundaries (measured in mm from table LEFT edge)
    // Order RTL: 0=الرمز, 1=الوظيفة, 2=الأرضيات, 3=الجدران, 4=الأسقف, 5=النعلات
    const colRightMm: number[] = [];
    const colLeftMm: number[] = [];
    const colCenterMm: number[] = [];
    let cursorRight = FINISH_TABLE_WIDTH_MM;
    for (const cw of FINISH_COL_WIDTHS_MM) {
      colRightMm.push(cursorRight);
      colLeftMm.push(cursorRight - cw);
      colCenterMm.push(cursorRight - cw / 2);
      cursorRight -= cw;
    }

    const row0BotMm = FINISH_TITLE_H_MM;
    const row1BotMm = row0BotMm + FINISH_HDR_TOP_H_MM;
    const row2BotMm = row1BotMm + FINISH_HDR_SUB_H_MM;
    const hdrMidY = row0BotMm + (FINISH_HDR_TOP_H_MM + FINISH_HDR_SUB_H_MM) / 2;

    // 1. Outer crisp border (closed LWPOLYLINE)
    w.emitRect(L, tx, topY - th, tw, th, pal.borderOuterAci, undefined, pal.borderOuterHex);

    // 2. Title row bottom divider (full width — Row 0 merged across all 6 columns)
    w.emitLine(L, dx(0), dy(row0BotMm), dx(FINISH_TABLE_WIDTH_MM), dy(row0BotMm), pal.borderOuterAci, undefined, pal.borderOuterHex);
    w.emitText(
      L,
      dx(FINISH_TABLE_WIDTH_MM / 2),
      dy(FINISH_TITLE_H_MM / 2),
      fitDxfCellText(sched.title, FINISH_TABLE_WIDTH_MM - 2, 3.2, false),
      3.3 * k,
      0,
      'center',
      pal.headerAci,
      pal.headerHex
    );

    // 3. Horizontal divider between "الإكساءات" and its 3 sub-columns ONLY (cols 2, 3, 4)
    w.emitLine(L, dx(colLeftMm[4]), dy(row1BotMm), dx(colRightMm[2]), dy(row1BotMm), pal.borderInnerAci, undefined, pal.borderInnerHex);

    // 4. Header bottom divider (full width)
    w.emitLine(L, dx(0), dy(row2BotMm), dx(FINISH_TABLE_WIDTH_MM), dy(row2BotMm), pal.borderOuterAci, undefined, pal.borderOuterHex);

    // 5. Vertical dividers:
    // - Full-height (Row 1 top -> table bottom) between cols 0|1, 1|2, and 4|5
    for (const boundaryLeft of [colLeftMm[0], colLeftMm[1], colLeftMm[4]]) {
      w.emitLine(L, dx(boundaryLeft), dy(row0BotMm), dx(boundaryLeft), dy(totalHMm), pal.borderInnerAci, undefined, pal.borderInnerHex);
    }
    // - Sub-column dividers (Row 2 top -> table bottom) between cols 2|3 and 3|4 (leaving "الإكساءات" merged!)
    for (const boundaryLeft of [colLeftMm[2], colLeftMm[3]]) {
      w.emitLine(L, dx(boundaryLeft), dy(row1BotMm), dx(boundaryLeft), dy(totalHMm), pal.borderInnerAci, undefined, pal.borderInnerHex);
    }

    // 6. Header text labels (all centered horizontally & vertically)
    w.emitText(L, dx(colCenterMm[0]), dy(hdrMidY), 'الرمز', 2.75 * k, 0, 'center', pal.headerAci, pal.headerHex);
    w.emitText(L, dx(colCenterMm[1]), dy(hdrMidY), 'الوظيفة', 2.75 * k, 0, 'center', pal.headerAci, pal.headerHex);
    w.emitText(
      L,
      dx((colLeftMm[4] + colRightMm[2]) / 2),
      dy(row0BotMm + FINISH_HDR_TOP_H_MM / 2),
      'الإكساءات',
      2.75 * k,
      0,
      'center',
      pal.headerAci,
      pal.headerHex
    );
    w.emitText(L, dx(colCenterMm[2]), dy(row1BotMm + FINISH_HDR_SUB_H_MM / 2), 'الأرضيات', 2.45 * k, 0, 'center', pal.headerAci, pal.headerHex);
    w.emitText(L, dx(colCenterMm[3]), dy(row1BotMm + FINISH_HDR_SUB_H_MM / 2), 'الجدران', 2.45 * k, 0, 'center', pal.headerAci, pal.headerHex);
    w.emitText(L, dx(colCenterMm[4]), dy(row1BotMm + FINISH_HDR_SUB_H_MM / 2), 'الأسقف', 2.45 * k, 0, 'center', pal.headerAci, pal.headerHex);
    w.emitText(L, dx(colCenterMm[5]), dy(hdrMidY), 'النعلات', 2.75 * k, 0, 'center', pal.headerAci, pal.headerHex);

    // 7. Dynamic data rows (padded cleanly with bordered rows to match unified schedule height)
    for (let rIdx = 0; rIdx < rowCount; rIdx++) {
      const rTopMm = row2BotMm + rIdx * FINISH_ROW_H_MM;
      const rBotMm = rTopMm + FINISH_ROW_H_MM;
      const rMidMm = (rTopMm + rBotMm) / 2;

      if (rIdx < rowCount - 1) {
        w.emitLine(L, dx(0), dy(rBotMm), dx(FINISH_TABLE_WIDTH_MM), dy(rBotMm), pal.borderInnerAci, undefined, pal.borderInnerHex);
      }

      const row = sched.rows[rIdx];
      if (!row) continue;

      const fontMm = 2.35;
      // Col 0: Code (00-01, 00-02...) in gold/brown
      w.emitText(L, dx(colCenterMm[0]), dy(rMidMm), row.code, 2.6 * k, 0, 'center', pal.codeAci, pal.codeHex);
      // Col 1: Space name / function
      w.emitText(
        L,
        dx(colCenterMm[1]),
        dy(rMidMm),
        fitDxfCellText(row.name, FINISH_COL_WIDTHS_MM[1], fontMm, false),
        fontMm * k,
        0,
        'center',
        pal.headerAci,
        pal.headerHex
      );
      // Col 2: Floors finish
      w.emitText(
        L,
        dx(colCenterMm[2]),
        dy(rMidMm),
        fitDxfCellText(row.floorFinish, FINISH_COL_WIDTHS_MM[2], fontMm, false),
        fontMm * k,
        0,
        'center',
        pal.dataAci,
        pal.dataHex
      );
      // Col 3: Walls finish
      w.emitText(
        L,
        dx(colCenterMm[3]),
        dy(rMidMm),
        fitDxfCellText(row.wallFinish, FINISH_COL_WIDTHS_MM[3], fontMm, false),
        fontMm * k,
        0,
        'center',
        pal.dataAci,
        pal.dataHex
      );
      // Col 4: Ceilings finish
      w.emitText(
        L,
        dx(colCenterMm[4]),
        dy(rMidMm),
        fitDxfCellText(row.ceilingFinish, FINISH_COL_WIDTHS_MM[4], fontMm, false),
        fontMm * k,
        0,
        'center',
        pal.dataAci,
        pal.dataHex
      );
      // Col 5: Skirting ("10سم" or "-")
      w.emitText(
        L,
        dx(colCenterMm[5]),
        dy(rMidMm),
        fitDxfCellText(row.skirting, FINISH_COL_WIDTHS_MM[5], fontMm, false),
        fontMm * k,
        0,
        'center',
        pal.dataAci,
        pal.dataHex
      );
    }
  });
}

// Unified Doors/Windows columns ordered strictly RIGHT -> LEFT (RTL), summing to FINISH_TABLE_WIDTH_MM (151 mm)
// Weights match OPENING_GROUP_COLUMNS (0.13, 0.24, 0.21, 0.28, 0.14)
const UNIFIED_OPENING_COLS: ReadonlyArray<{
  key: OpeningColumnKey;
  label: string;
  widthMm: number;
  isNumeric: boolean;
}> = [
  { key: 'code', label: 'الرمز', widthMm: 20, isNumeric: true },
  { key: 'dims', label: 'الأبعاد', widthMm: 36, isNumeric: true },
  { key: 'material', label: 'المادة', widthMm: 32, isNumeric: false },
  { key: 'type', label: 'النوع', widthMm: 42, isNumeric: false },
  { key: 'count', label: 'العدد', widthMm: 21, isNumeric: true },
] as const;

const UNIFIED_OPENING_HDR_H_MM = FINISH_HDR_TOP_H_MM + FINISH_HDR_SUB_H_MM; // 13.0 mm (matches Finishes)

interface UnifiedOpeningTableSpec {
  title: string;
  emptyMessage: string;
  items: OpeningScheduleItem[];
  rowCount: number;
}

interface UnifiedScheduleBandMetrics {
  finishes: FloorFinishesSchedule[];
  openings: UnifiedOpeningTableSpec[]; // left -> right order: [Windows, Doors] so Doors sits right of Windows (RTL)
  mmToM: number;
  tableWidthM: number;
  gapBetweenTablesM: number;
  totalTableCount: number;
  totalWidthM: number;
  unifiedRowCount: number;
  maxHeightM: number;
}

function buildUnifiedOpeningSpecs(
  doors: OpeningScheduleItem[],
  windows: OpeningScheduleItem[],
  options?: OpeningScheduleOptions
): UnifiedOpeningTableSpec[] {
  const hideEmpty = Boolean(options?.hideEmptyTables);
  const alignHeights = Boolean(options?.alignTableHeights);
  const showDoors = doors.length > 0 || !hideEmpty;
  const showWindows = windows.length > 0 || !hideEmpty;
  if (!showDoors && !showWindows) return [];

  const maxItems = Math.max(showDoors ? doors.length : 0, showWindows ? windows.length : 0, 1);
  // Ordered left -> right so reading RTL (right -> left) shows: [Finishes] -> [جدول الأبواب] -> [جدول النوافذ]
  const specs: UnifiedOpeningTableSpec[] = [];
  if (showWindows) {
    specs.push({
      title: 'جدول النوافذ',
      emptyMessage: 'لا توجد نوافذ',
      items: windows,
      rowCount: windows.length === 0 ? 1 : alignHeights ? maxItems : windows.length,
    });
  }
  if (showDoors) {
    specs.push({
      title: 'جدول الأبواب',
      emptyMessage: 'لا توجد أبواب',
      items: doors,
      rowCount: doors.length === 0 ? 1 : alignHeights ? maxItems : doors.length,
    });
  }
  return specs;
}

function computeUnifiedScheduleBandMetrics(
  finishes: FloorFinishesSchedule[],
  openings: UnifiedOpeningTableSpec[],
  mmToM: number
): UnifiedScheduleBandMetrics | null {
  const totalTableCount = finishes.length + openings.length;
  if (totalTableCount === 0) return null;
  const tableWidthM = FINISH_TABLE_WIDTH_MM * mmToM;
  const gapBetweenTablesM = Math.max(0.8, FINISH_TABLE_GAP_MM * mmToM);
  const totalWidthM = totalTableCount * tableWidthM + Math.max(0, totalTableCount - 1) * gapBetweenTablesM;
  const unifiedRowCount = Math.max(
    1,
    ...finishes.map((s) => s.rows.length),
    ...openings.map((t) => Math.max(t.rowCount, t.items.length))
  );
  const maxHeightM = computeFinishesTableHeightMm(unifiedRowCount) * mmToM;
  return {
    finishes,
    openings,
    mmToM,
    tableWidthM,
    gapBetweenTablesM,
    totalTableCount,
    totalWidthM,
    unifiedRowCount,
    maxHeightM,
  };
}

/**
 * Emits a unified RTL Doors or Windows table using the exact same dimensions, height,
 * typography, layer (`FINISHES_SCHEDULE`), and color palette as "جدول إكساء الفراغات".
 */
function emitUnifiedOpeningTableDxf(
  w: DxfWriter,
  spec: UnifiedOpeningTableSpec,
  tx: number,
  topY: number,
  k: number,
  plotStyle: ArchitecturalPlotStyle,
  unifiedRowCount?: number
) {
  const L = 'FINISHES_SCHEDULE';
  const pal = getFinishesPalette(plotStyle);
  const tw = FINISH_TABLE_WIDTH_MM * k;
  const rowCount = Math.max(1, spec.rowCount, spec.items.length, unifiedRowCount ?? 0);
  const totalHMm = FINISH_TITLE_H_MM + UNIFIED_OPENING_HDR_H_MM + rowCount * FINISH_ROW_H_MM;
  const th = totalHMm * k;
  const dx = (mmFromLeft: number) => tx + mmFromLeft * k;
  const dy = (mmFromTop: number) => topY - mmFromTop * k;

  // Column bounds strictly RTL (measured from table LEFT edge)
  const colLeftMm: number[] = [];
  const colCenterMm: number[] = [];
  let cursorRight = FINISH_TABLE_WIDTH_MM;
  for (const col of UNIFIED_OPENING_COLS) {
    colLeftMm.push(cursorRight - col.widthMm);
    colCenterMm.push(cursorRight - col.widthMm / 2);
    cursorRight -= col.widthMm;
  }

  const row0BotMm = FINISH_TITLE_H_MM;
  const rowHdrBotMm = row0BotMm + UNIFIED_OPENING_HDR_H_MM;
  const hdrMidMm = row0BotMm + UNIFIED_OPENING_HDR_H_MM / 2;

  // 1. Outer crisp border (closed LWPOLYLINE)
  w.emitRect(L, tx, topY - th, tw, th, pal.borderOuterAci, undefined, pal.borderOuterHex);

  // 2. Title row bottom divider (merged across all 5 columns)
  w.emitLine(L, dx(0), dy(row0BotMm), dx(FINISH_TABLE_WIDTH_MM), dy(row0BotMm), pal.borderOuterAci, undefined, pal.borderOuterHex);
  w.emitText(
    L,
    dx(FINISH_TABLE_WIDTH_MM / 2),
    dy(FINISH_TITLE_H_MM / 2),
    fitDxfCellText(spec.title, FINISH_TABLE_WIDTH_MM - 2, 3.2, false),
    3.3 * k,
    0,
    'center',
    pal.headerAci,
    pal.headerHex
  );

  // 3. Header bottom divider
  w.emitLine(L, dx(0), dy(rowHdrBotMm), dx(FINISH_TABLE_WIDTH_MM), dy(rowHdrBotMm), pal.borderOuterAci, undefined, pal.borderOuterHex);

  if (spec.items.length === 0) {
    // Still render column header labels for a cohesive appearance, then centered empty notice across unified body height
    UNIFIED_OPENING_COLS.forEach((col, cIdx) => {
      if (cIdx < UNIFIED_OPENING_COLS.length - 1) {
        const bLeft = colLeftMm[cIdx];
        w.emitLine(L, dx(bLeft), dy(row0BotMm), dx(bLeft), dy(rowHdrBotMm), pal.borderInnerAci, undefined, pal.borderInnerHex);
      }
      w.emitText(L, dx(colCenterMm[cIdx]), dy(hdrMidMm), col.label, 2.75 * k, 0, 'center', pal.headerAci, pal.headerHex);
    });
    const bodyHMm = rowCount * FINISH_ROW_H_MM;
    w.emitText(
      L,
      dx(FINISH_TABLE_WIDTH_MM / 2),
      dy(rowHdrBotMm + bodyHMm / 2),
      spec.emptyMessage,
      2.35 * k,
      0,
      'center',
      pal.dataAci,
      pal.dataHex
    );
    return;
  }

  // 4. Vertical column dividers (header top -> table bottom)
  for (let cIdx = 0; cIdx < UNIFIED_OPENING_COLS.length - 1; cIdx++) {
    const bLeft = colLeftMm[cIdx];
    w.emitLine(L, dx(bLeft), dy(row0BotMm), dx(bLeft), dy(totalHMm), pal.borderInnerAci, undefined, pal.borderInnerHex);
  }

  // 5. Header labels (centered horizontally & vertically)
  UNIFIED_OPENING_COLS.forEach((col, cIdx) => {
    w.emitText(L, dx(colCenterMm[cIdx]), dy(hdrMidMm), col.label, 2.75 * k, 0, 'center', pal.headerAci, pal.headerHex);
  });

  // 6. Data rows (aligned identically with Finishes schedule)
  for (let rIdx = 0; rIdx < rowCount; rIdx++) {
    const rTopMm = rowHdrBotMm + rIdx * FINISH_ROW_H_MM;
    const rBotMm = rTopMm + FINISH_ROW_H_MM;
    const rMidMm = (rTopMm + rBotMm) / 2;

    if (rIdx < rowCount - 1) {
      w.emitLine(L, dx(0), dy(rBotMm), dx(FINISH_TABLE_WIDTH_MM), dy(rBotMm), pal.borderInnerAci, undefined, pal.borderInnerHex);
    }

    const item = spec.items[rIdx];
    if (!item) continue;

    UNIFIED_OPENING_COLS.forEach((col, cIdx) => {
      const raw = getOpeningCellText(item, col.key, true);
      const isCode = col.key === 'code';
      const fontMm = isCode ? 2.6 : 2.35;
      const text = fitDxfCellText(raw, col.widthMm, fontMm, col.isNumeric);
      w.emitText(
        L,
        dx(colCenterMm[cIdx]),
        dy(rMidMm),
        text,
        fontMm * k,
        0,
        'center',
        isCode ? pal.codeAci : pal.dataAci,
        isCode ? pal.codeHex : pal.dataHex
      );
    });
  }
}

function emitUnifiedScheduleBandDxf(
  w: DxfWriter,
  metrics: UnifiedScheduleBandMetrics,
  originLeftX: number,
  topY: number,
  plotStyle: ArchitecturalPlotStyle
) {
  const k = metrics.mmToM;
  const stride = metrics.tableWidthM + metrics.gapBetweenTablesM;
  const unifiedRows = metrics.unifiedRowCount;

  // Left-to-right order: [Windows] [Doors] [Finishes...] so reading RTL starts with Finishes, then Doors, then Windows.
  metrics.openings.forEach((spec, idx) => {
    emitUnifiedOpeningTableDxf(w, spec, originLeftX + idx * stride, topY, k, plotStyle, unifiedRows);
  });

  if (metrics.finishes.length > 0) {
    const finishesMetrics = computeFinishesBandMetrics(metrics.finishes, k);
    if (finishesMetrics) {
      const finishesStartX = originLeftX + metrics.openings.length * stride;
      emitFinishesSchedulesDxf(w, finishesMetrics, finishesStartX, topY, plotStyle, unifiedRows);
    }
  }
}

/**
 * Emits architectural A3/A4 double-line border, RTL Title Block, North Arrow,
 * Graphic Scale Bar, compact Room Schedule, and dynamic Doors/Windows Schedules on `A-ANNO-TITLE`.
 * Every Arabic label and numeric/Latin value is emitted as a SEPARATE text entity.
 */
function emitArchitecturalSheetFrame(
  w: DxfWriter,
  layout: DxfSheetLayout,
  options: BuildDxfOptions,
  solved: SolvedAutoLayout | null,
  scheduleRows: DxfScheduleRow[],
  modeLabel: string,
  openingLayout?: OpeningSchedulesBandLayout | null
) {
  const { mmToM: k, originX: ox, originY: oy, sheetWMm, sheetHMm, marginMm, titleHMm, scheduleWMm, scaleDenom } = layout;
  const isA3 = options.sheetSize !== 'A4';
  const mx = (mm: number) => ox + mm * k;
  const my = (mm: number) => oy + mm * k; // mm measured from sheet bottom upward
  const L = 'A-ANNO-TITLE';
  const LT = 'A-ANNO-TEXT';

  // Outer sheet cut line & inner architectural frame (double-line border)
  w.emitRect(L, mx(marginMm - 2.2), my(marginMm - 2.2), (sheetWMm - (marginMm - 2.2) * 2) * k, (sheetHMm - (marginMm - 2.2) * 2) * k);
  const fx = marginMm;
  const fy = marginMm;
  const fw = sheetWMm - marginMm * 2;
  const fh = sheetHMm - marginMm * 2;
  w.emitRect(L, mx(fx), my(fy), fw * k, fh * k);

  // Plan viewport box (shortened when inline opening schedules sit above title block)
  const gapMm = scheduleWMm > 0 ? 2.5 : 0;
  const openingReserveMm = layout.openingBandHMm > 0 ? layout.openingBandHMm + 2 : 0;
  const planX = fx + scheduleWMm + gapMm;
  const planY = fy + titleHMm + 2 + openingReserveMm;
  const planW = fw - scheduleWMm - gapMm;
  const planH = Math.max(40, fh - titleHMm - 2 - openingReserveMm);
  w.emitRect(L, mx(planX), my(planY), planW * k, planH * k);

  // Bottom RTL Title Block
  w.emitRect(L, mx(fx), my(fy), fw * k, titleHMm * k);

  const today = new Date();
  const dateStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const floorH = getFloorHeight(options.floor);
  const netArea = solved ? solved.boq.netFloorArea : (options.floor.cadPlan?.rooms ?? []).reduce((a, r) => a + r.area, 0);
  const wall15 = solved ? solved.boq.afterMerge.linear15 : 0;
  const wall10 = solved ? solved.boq.afterMerge.linear10 : 0;

  // Divide title block right-to-left (RTL): rightmost column is Project/Building/Floor
  const colWidths = isA3
    ? [fw * 0.24, fw * 0.22, fw * 0.20, fw * 0.17, fw * 0.17] // right -> left
    : [fw * 0.27, fw * 0.24, fw * 0.21, fw * 0.14, fw * 0.14];
  const colRightEdges: number[] = [];
  let cursorRight = fx + fw;
  for (const cw of colWidths) {
    colRightEdges.push(cursorRight);
    cursorRight -= cw;
  }
  for (let i = 1; i < colWidths.length; i++) {
    const xLine = colRightEdges[i];
    w.emitLine(L, mx(xLine), my(fy), mx(xLine), my(fy + titleHMm));
  }

  const lblH = (isA3 ? 2.1 : 1.75) * k;
  const valH = (isA3 ? 3.1 : 2.55) * k;
  const smallValH = (isA3 ? 2.4 : 2.0) * k;
  const rowH = titleHMm / 2;

  const drawCell = (colIdx: number, rowFromTop: 0 | 1, labelAr: string, valueStr: string, big = false) => {
    const rightMm = colRightEdges[colIdx];
    const cw = colWidths[colIdx];
    const leftMm = rightMm - cw;
    const bottomMm = rowFromTop === 0 ? fy + rowH : fy;
    const topMm = bottomMm + rowH;
    if (rowFromTop === 0) {
      w.emitLine(L, mx(leftMm), my(bottomMm), mx(rightMm), my(bottomMm));
    }
    const cxMm = (leftMm + rightMm) / 2;
    w.emitText(L, mx(cxMm), my(topMm - rowH * 0.28), labelAr, lblH, 0, 'center');
    const cleanVal = cleanDxfAsciiSafe(valueStr || '-').slice(0, isA3 ? 34 : 24);
    w.emitText(LT, mx(cxMm), my(bottomMm + rowH * 0.34), cleanVal, big ? valH : smallValH, 0, 'center');
  };

  // Col 0 (rightmost): Project & Sheet title
  drawCell(0, 0, 'المشروع', options.projectName || 'مخطط معماري', true);
  drawCell(0, 1, 'البناء', options.buildingName || '-');
  // Col 1: Floor & Mode
  drawCell(1, 0, 'الطابق', options.floor.name || '-', true);
  drawCell(1, 1, 'نوع المخطط', modeLabel);
  // Col 2: Net Area & Merged Walls
  drawCell(2, 0, 'المساحة الصافية', `${netArea.toFixed(2)} m2`);
  drawCell(2, 1, 'أطوال الجدران المدمجة', `15cm: ${wall15.toFixed(1)}m / 10cm: ${wall10.toFixed(1)}m`);
  // Col 3: Height & Scale (Model Space is always true 1:1; frame denotes print ratio)
  drawCell(3, 0, 'ارتفاع الطابق', `H = ${floorH.toFixed(2)} m`);
  drawCell(3, 1, 'مقياس الرسم', layout.hasSecondPage ? `1:1 (1:${scaleDenom}) 1/2` : `1:1 (1:${scaleDenom})`);
  // Col 4 (leftmost): Date & Unit (or signature)
  drawCell(4, 0, 'التاريخ', dateStr);
  drawCell(
    4,
    1,
    options.ownerSignature?.trim() ? 'إعداد / توقيع' : 'الوحدة',
    options.ownerSignature?.trim() ? options.ownerSignature.trim() : options.unit === 'cm' ? 'cm' : 'm'
  );

  // Left-side Room Schedule
  if (scheduleWMm > 0 && scheduleRows.length > 0) {
    const sxMm = fx;
    const syMm = planY;
    const swMm = scheduleWMm;
    const shMm = planH;
    w.emitRect(L, mx(sxMm), my(syMm), swMm * k, shMm * k);

    const headerH = isA3 ? 8.5 : 7.0;
    const colHdrH = isA3 ? 6.5 : 5.5;
    const dataRowH = isA3 ? 6.0 : 5.0;

    // Schedule title
    w.emitLine(L, mx(sxMm), my(syMm + shMm - headerH), mx(sxMm + swMm), my(syMm + shMm - headerH));
    w.emitText(L, mx(sxMm + swMm / 2), my(syMm + shMm - headerH / 2), 'جدول الفراغات', (isA3 ? 3.2 : 2.5) * k, 0, 'center');

    // Columns (right to left): # | الفراغ | الأبعاد | المساحة | الفتحات
    const sCols = [swMm * 0.09, swMm * 0.34, swMm * 0.24, swMm * 0.18, swMm * 0.15];
    const sRight: number[] = [];
    let cr = sxMm + swMm;
    for (const cw of sCols) {
      sRight.push(cr);
      cr -= cw;
    }
    const hdrBottom = syMm + shMm - headerH - colHdrH;
    w.emitLine(L, mx(sxMm), my(hdrBottom), mx(sxMm + swMm), my(hdrBottom));

    const hdrLabels = ['#', 'الفراغ', 'الأبعاد', 'م2', 'فتحات'];
    const hdrFont = (isA3 ? 2.1 : 1.7) * k;
    for (let i = 0; i < sCols.length; i++) {
      const cxMm = sRight[i] - sCols[i] / 2;
      w.emitText(L, mx(cxMm), my(hdrBottom + colHdrH / 2), hdrLabels[i], hdrFont, 0, 'center');
      if (i > 0) {
        w.emitLine(L, mx(sRight[i]), my(syMm), mx(sRight[i]), my(syMm + shMm - headerH));
      }
    }

    const maxRows = Math.max(1, Math.floor((shMm - headerH - colHdrH - dataRowH) / dataRowH));
    const shown = scheduleRows.slice(0, maxRows);
    const cellFont = (isA3 ? 2.0 : 1.6) * k;
    for (let r = 0; r < shown.length; r++) {
      const row = shown[r];
      const rTop = hdrBottom - r * dataRowH;
      const rBot = rTop - dataRowH;
      const rMid = (rTop + rBot) / 2;
      w.emitLine(L, mx(sxMm), my(rBot), mx(sxMm + swMm), my(rBot));
      const vals = [String(row.idx), row.name.slice(0, isA3 ? 16 : 12), row.dims, row.area, row.openings];
      for (let i = 0; i < vals.length; i++) {
        w.emitText(LT, mx(sRight[i] - sCols[i] / 2), my(rMid), vals[i], cellFont, 0, 'center');
      }
    }
    if (scheduleRows.length > shown.length) {
      const extra = scheduleRows.length - shown.length;
      w.emitText(L, mx(sxMm + swMm / 2), my(syMm + dataRowH * 0.5), `+${extra}`, cellFont, 0, 'center');
    }
  }

  // North Arrow (top-left inside planBox)
  const naR = isA3 ? 6.5 : 5.0;
  const naCx = planX + naR + 5;
  const naCy = planY + planH - naR - 6;
  w.emitCircle(L, mx(naCx), my(naCy), naR * k);
  w.emitPolyline(
    L,
    [
      { x: mx(naCx), y: my(naCy + naR * 0.85) },
      { x: mx(naCx - naR * 0.48), y: my(naCy - naR * 0.65) },
      { x: mx(naCx), y: my(naCy - naR * 0.25) },
      { x: mx(naCx + naR * 0.48), y: my(naCy - naR * 0.65) },
    ],
    true
  );
  w.emitLine(L, mx(naCx), my(naCy + naR * 0.85), mx(naCx), my(naCy - naR * 0.25));
  w.emitText(LT, mx(naCx), my(naCy + naR + 2.4), 'N', (isA3 ? 3.2 : 2.5) * k, 0, 'center');

  // Graphic Scale Bar (bottom-left inside planBox, true real-world meters!)
  const barMeters = scaleDenom <= 50 ? 2 : scaleDenom <= 100 ? 5 : scaleDenom <= 200 ? 10 : 20;
  const barMm = (barMeters * 1000) / scaleDenom;
  const sbX = planX + 6;
  const sbY = planY + 6;
  const sbH = isA3 ? 2.4 : 2.0;
  const segCount = barMeters === 5 ? 5 : 4;
  const segMm = barMm / segCount;
  w.emitRect(L, mx(sbX), my(sbY), barMm * k, sbH * k);
  for (let i = 1; i < segCount; i++) {
    w.emitLine(L, mx(sbX + segMm * i), my(sbY), mx(sbX + segMm * i), my(sbY + sbH));
  }
  const sbFont = (isA3 ? 2.0 : 1.7) * k;
  w.emitText(LT, mx(sbX), my(sbY + sbH + 2.0), '0', sbFont, 0, 'center');
  w.emitText(LT, mx(sbX + barMm / 2), my(sbY + sbH + 2.0), `${barMeters / 2}`, sbFont, 0, 'center');
  w.emitText(LT, mx(sbX + barMm), my(sbY + sbH + 2.0), `${barMeters} m`, sbFont, 0, 'center');

  // Inline Doors & Windows Schedules directly above Title Block
  if (openingLayout && openingLayout.visible && !openingLayout.useSeparatePage) {
    const bandTopYMm = fy + titleHMm + 2 + openingLayout.totalHeightMm;
    emitOpeningSchedulesDxf(w, openingLayout, mx(fx), my(bandTopYMm), k, options.plotStyle ?? 'arch_bw');
  }

  // Dedicated 2nd sheet frame (to the right of sheet 1) when schedules overflow
  if (openingLayout && openingLayout.visible && openingLayout.useSeparatePage && layout.hasSecondPage) {
    const ox2 = ox + (sheetWMm + 15) * k;
    const mx2 = (mm: number) => ox2 + mm * k;
    const hdrH = isA3 ? 16 : 13;
    const ftrH = isA3 ? 16 : 13;
    const pal = getFinishesPalette(options.plotStyle ?? 'arch_bw');
    w.emitRect(
      L,
      mx2(marginMm - 2.2),
      my(marginMm - 2.2),
      (sheetWMm - (marginMm - 2.2) * 2) * k,
      (sheetHMm - (marginMm - 2.2) * 2) * k
    );
    w.emitRect(L, mx2(fx), my(fy), fw * k, fh * k);
    // Header bar
    const hdrBot = fy + fh - hdrH;
    w.emitLine(L, mx2(fx), my(hdrBot), mx2(fx + fw), my(hdrBot));
    w.emitText(
      L,
      mx2(fx + fw / 2),
      my(hdrBot + hdrH / 2),
      'جداول الأبواب والنوافذ',
      (isA3 ? 4.0 : 3.1) * k,
      0,
      'center',
      pal.headerAci,
      pal.headerHex
    );
    w.emitText(LT, mx2(fx + 14), my(hdrBot + hdrH / 2), '2/2', (isA3 ? 3.0 : 2.3) * k, 0, 'center');
    // Schedules body
    emitOpeningSchedulesDxf(w, openingLayout, mx2(fx), my(hdrBot - 3), k, options.plotStyle ?? 'arch_bw');
    // Footer bar
    w.emitLine(L, mx2(fx), my(fy + ftrH), mx2(fx + fw), my(fy + ftrH));
    w.emitText(
      LT,
      mx2(fx + fw - 38),
      my(fy + ftrH / 2),
      cleanDxfAsciiSafe(options.projectName || 'مخطط معماري').slice(0, 32),
      (isA3 ? 2.5 : 2.0) * k,
      0,
      'center'
    );
    w.emitText(
      LT,
      mx2(fx + fw / 2),
      my(fy + ftrH / 2),
      cleanDxfAsciiSafe(options.floor.name || '-').slice(0, 24),
      (isA3 ? 2.5 : 2.0) * k,
      0,
      'center'
    );
    w.emitText(LT, mx2(fx + 32), my(fy + ftrH / 2), `${dateStr} NTS`, (isA3 ? 2.2 : 1.8) * k, 0, 'center');
  }
}

function buildScheduleRows(solved: SolvedAutoLayout | null, plan: CadFloorPlan | null): DxfScheduleRow[] {
  const rows: DxfScheduleRow[] = [];
  if (solved && solved.rooms.length > 0) {
    solved.rooms.forEach((r, i) => {
      rows.push({
        idx: i + 1,
        name: r.catalog.displayName,
        dims: r.catalog.isAreaPerimeter ? 'A/P' : `${r.w.toFixed(2)}x${r.h.toFixed(2)}`,
        area: r.netArea.toFixed(2),
        openings: `${r.catalog.doorCount}D/${r.catalog.windowCount}W`,
      });
    });
  } else if (plan && plan.rooms.length > 0) {
    plan.rooms.forEach((r, i) => {
      rows.push({
        idx: i + 1,
        name: r.label || r.code,
        dims: `P=${(r.perimeter ?? 0).toFixed(1)}`,
        area: r.area.toFixed(2),
        openings: '-',
      });
    });
  }
  return rows;
}

export interface BuildDxfOptions {
  projectName: string;
  buildingName: string;
  floor: Floor;
  /** Optional 0-based floor index in building for 00-01 / 01-01 numbering in finishes schedule. */
  floorIndex?: number;
  /** Optional full list of building floors to emit one independent finishes table per floor. */
  allFloors?: Floor[];
  unit: DxfUnit;
  ownerSignature?: string;
  version?: DxfVersion;
  plotStyle?: ArchitecturalPlotStyle;
  reshapeArabicForLegacyViewers?: boolean;
  includePinnedMeasurements?: boolean;
  includeSanitaryFixtures?: boolean;
  includeChainDimensions?: boolean;
  includeSheetFrame?: boolean;
  includeOpeningSchedules?: boolean;
  includeFinishesSchedule?: boolean;
  openingScheduleOptions?: OpeningScheduleOptions;
  sheetSize?: ArchitecturalSheetSize;
  scaleMode?: ArchitecturalScaleMode;
}

function resolveCommon(options: BuildDxfOptions) {
  return {
    version: options.version ?? 'r2007',
    plotStyle: options.plotStyle ?? 'arch_bw',
    reshapeArabicForLegacyViewers: Boolean(options.reshapeArabicForLegacyViewers),
    includePinnedMeasurements: options.includePinnedMeasurements !== false,
    includeSanitaryFixtures: options.includeSanitaryFixtures !== false,
    includeChainDimensions: options.includeChainDimensions !== false,
    // Default false for DXF: clean true 1:1 Model Space drawing without an oversized scaled paper border
    includeSheetFrame: Boolean(options.includeSheetFrame),
    includeOpeningSchedules: options.includeOpeningSchedules !== false,
    includeFinishesSchedule: options.includeFinishesSchedule !== false,
    openingScheduleOptions: options.openingScheduleOptions,
    sheetSize: options.sheetSize ?? 'A3',
    scaleMode: options.scaleMode ?? 'auto',
  };
}

function computeDxfOpeningSchedule(
  floor: Floor,
  source: DxfExportSource,
  solved: SolvedAutoLayout | null,
  hasGeometry: boolean,
  c: ReturnType<typeof resolveCommon>
): { layout: OpeningSchedulesBandLayout | null; unifiedSpecs: UnifiedOpeningTableSpec[] } {
  if (!c.includeOpeningSchedules || !hasGeometry) return { layout: null, unifiedSpecs: [] };
  const items = extractOpeningScheduleItems(floor, source, solved);
  // In pure 1:1 Model Space (no sheet frame), skip appending empty placeholder tables when both are empty.
  if (!c.includeSheetFrame && items.doors.length === 0 && items.windows.length === 0) {
    return { layout: null, unifiedSpecs: [] };
  }
  const unifiedSpecs = buildUnifiedOpeningSpecs(items.doors, items.windows, c.openingScheduleOptions);
  if (!c.includeSheetFrame) {
    return { layout: null, unifiedSpecs };
  }
  const isA3 = c.sheetSize === 'A3';
  const marginMm = isA3 ? 10 : 8;
  const fwMm = (isA3 ? 420 : 297) - marginMm * 2;
  const fhMm = (isA3 ? 297 : 210) - marginMm * 2;
  const hdrH = isA3 ? 16 : 13;
  const ftrH = isA3 ? 16 : 13;
  const layout = computeOpeningSchedulesLayout(items.doors, items.windows, {
    availWidthMm: fwMm,
    maxInlineHeightMm: isA3 ? 58 : 44,
    sheetSize: c.sheetSize,
    options: c.openingScheduleOptions,
    fullPageWidthMm: fwMm,
    fullPageHeightMm: Math.max(80, fhMm - hdrH - ftrH - 6),
  });
  return { layout: layout.visible ? layout : null, unifiedSpecs };
}

function autoGeomToYUpBounds(geom: ArchitecturalPlanGeometry): Bounds2D {
  return {
    minX: geom.totalBounds.minX,
    minY: -geom.totalBounds.maxY,
    maxX: geom.totalBounds.maxX,
    maxY: -geom.totalBounds.minY,
  };
}

interface UnifiedBandPlacement {
  metrics: UnifiedScheduleBandMetrics;
  originLeftX: number;
  topY: number;
}

/** Shifts raw bounds (and optional sheet frame / unified right-side schedules band) so the drawing starts cleanly at (0, 0). */
function normalizeOriginAndSheet(
  rawBounds: Bounds2D,
  includeSheetFrame: boolean,
  sheetSize: ArchitecturalSheetSize,
  scaleMode: ArchitecturalScaleMode,
  showSchedule: boolean,
  openingLayout: OpeningSchedulesBandLayout | null = null,
  finishesSchedules: FloorFinishesSchedule[] = [],
  unifiedOpeningSpecs: UnifiedOpeningTableSpec[] = []
): {
  shiftX: number;
  shiftY: number;
  finalBounds: Bounds2D;
  sheet: DxfSheetLayout | null;
  unifiedBandPlacement: UnifiedBandPlacement | null;
} {
  const baseShiftX = -rawBounds.minX;
  const baseShiftY = -rawBounds.minY;
  const contentW = Math.max(0.5, rawBounds.maxX - rawBounds.minX);
  const contentH = Math.max(0.5, rawBounds.maxY - rawBounds.minY);
  const normContent: Bounds2D = {
    minX: 0,
    minY: 0,
    maxX: contentW,
    maxY: contentH,
  };

  if (!includeSheetFrame) {
    const isA3 = sheetSize === 'A3';
    const marginMm = isA3 ? 10 : 8;
    const fwMm = (isA3 ? 420 : 297) - marginMm * 2;
    const fhMm = (isA3 ? 297 : 210) - marginMm * 2;
    const scaleDenom = pickScaleDenom(contentW, contentH, fwMm, fhMm - 50, scaleMode);
    const mmToM = scaleDenom / 1000;

    let finalBounds: Bounds2D = {
      minX: 0,
      minY: 0,
      maxX: contentW,
      maxY: contentH,
    };

    const bandMetrics = computeUnifiedScheduleBandMetrics(finishesSchedules, unifiedOpeningSpecs, mmToM);
    let unifiedBandPlacement: UnifiedBandPlacement | null = null;
    if (bandMetrics) {
      const gapX = Math.max(1.5, 10 * mmToM);
      const originLeftX = finalBounds.maxX + gapX;
      const topY = finalBounds.maxY;
      unifiedBandPlacement = { metrics: bandMetrics, originLeftX, topY };
      finalBounds = {
        minX: 0,
        minY: Math.min(finalBounds.minY, topY - bandMetrics.maxHeightM),
        maxX: originLeftX + bandMetrics.totalWidthM,
        maxY: finalBounds.maxY,
      };
    }

    return {
      shiftX: baseShiftX,
      shiftY: baseShiftY,
      finalBounds,
      sheet: null,
      unifiedBandPlacement,
    };
  }

  const inlineBandH = openingLayout && openingLayout.visible && !openingLayout.useSeparatePage ? openingLayout.totalHeightMm : 0;
  const hasSecondPage = Boolean(openingLayout && openingLayout.visible && openingLayout.useSeparatePage);
  const rawSheet = computeDxfSheetLayout(normContent, sheetSize, scaleMode, showSchedule, inlineBandH, hasSecondPage);
  const extraX = -rawSheet.bounds.minX;
  const extraY = -rawSheet.bounds.minY;
  const sheet: DxfSheetLayout = {
    ...rawSheet,
    originX: rawSheet.originX + extraX,
    originY: rawSheet.originY + extraY,
    bounds: {
      minX: 0,
      minY: 0,
      maxX: rawSheet.bounds.maxX + extraX,
      maxY: rawSheet.bounds.maxY + extraY,
    },
  };

  let finalBounds: Bounds2D = { ...sheet.bounds };
  const finishesBand = computeUnifiedScheduleBandMetrics(finishesSchedules, [], sheet.mmToM);
  let unifiedBandPlacement: UnifiedBandPlacement | null = null;
  if (finishesBand) {
    const gapX = Math.max(1.5, 15 * sheet.mmToM);
    const originLeftX = sheet.bounds.maxX + gapX;
    const topY = sheet.originY + sheet.sheetH;
    unifiedBandPlacement = { metrics: finishesBand, originLeftX, topY };
    finalBounds = {
      minX: 0,
      minY: Math.min(finalBounds.minY, topY - finishesBand.maxHeightM),
      maxX: originLeftX + finishesBand.totalWidthM,
      maxY: Math.max(finalBounds.maxY, topY),
    };
  }

  return {
    shiftX: baseShiftX + extraX,
    shiftY: baseShiftY + extraY,
    finalBounds,
    sheet,
    unifiedBandPlacement,
  };
}

export function buildCadDxfContent(options: BuildDxfOptions): string {
  const { floor, unit } = options;
  const c = resolveCommon(options);
  const plan: CadFloorPlan = floor.cadPlan ?? createEmptyCadFloorPlan();
  const computedBounds = computePlanBounds(plan);
  const rawBounds = computedBounds ?? { minX: 0, minY: 0, maxX: 10, maxY: 8 };
  const scheduleRows = buildScheduleRows(null, plan);
  const showSchedule = c.includeSheetFrame && scheduleRows.length > 0 && (c.sheetSize === 'A3' || scheduleRows.length <= 8);
  const { layout: openingLayout, unifiedSpecs } = computeDxfOpeningSchedule(
    floor,
    'manual',
    null,
    computedBounds !== null,
    c
  );
  const finishesSchedules = c.includeFinishesSchedule
    ? extractFinishesSchedules(floor, options.floorIndex ?? 0, options.allFloors)
    : [];
  const { shiftX, shiftY, finalBounds, sheet, unifiedBandPlacement } = normalizeOriginAndSheet(
    rawBounds,
    c.includeSheetFrame,
    c.sheetSize,
    c.scaleMode,
    showSchedule,
    openingLayout,
    finishesSchedules,
    unifiedSpecs
  );

  const writer = createDxfWriter({
    version: c.version,
    unit,
    plotStyle: c.plotStyle,
    reshapeArabicForLegacyViewers: c.reshapeArabicForLegacyViewers,
    bounds: finalBounds,
    layers: [...ARCH_DXF_LAYER_LIST, ...MANUAL_EXTRA_LAYERS],
    sheetSize: c.sheetSize,
  });

  emitManualPlanEntities(writer, plan, unit, shiftX, shiftY);
  if (sheet) {
    emitArchitecturalSheetFrame(writer, sheet, options, null, scheduleRows, 'مخطط الرسم اليدوي', openingLayout);
  }
  if (unifiedBandPlacement) {
    emitUnifiedScheduleBandDxf(
      writer,
      unifiedBandPlacement.metrics,
      unifiedBandPlacement.originLeftX,
      unifiedBandPlacement.topY,
      c.plotStyle
    );
  }
  return writer.finish();
}

export function buildAutoLayoutDxfContent(options: BuildDxfOptions): string {
  const { floor, unit } = options;
  const c = resolveCommon(options);
  const solved = solveAutoLayout(floor, floor.autoLayout);
  const geom = buildArchitecturalPlanGeometry(solved, {
    pinnedMeasurements: floor.autoLayout?.pinnedMeasurements ?? [],
    includePinnedMeasurements: c.includePinnedMeasurements,
    includeSanitaryFixtures: c.includeSanitaryFixtures,
    includeChainDimensions: c.includeChainDimensions,
    includeHatch: c.version === 'r12',
  });

  const rawBounds: Bounds2D = geom ? autoGeomToYUpBounds(geom) : { minX: 0, minY: 0, maxX: 10, maxY: 8 };
  const scheduleRows = buildScheduleRows(solved, null);
  const showSchedule = c.includeSheetFrame && scheduleRows.length > 0 && (c.sheetSize === 'A3' || scheduleRows.length <= 8);
  const { layout: openingLayout, unifiedSpecs } = computeDxfOpeningSchedule(
    floor,
    'auto',
    solved,
    Boolean(geom),
    c
  );
  const finishesSchedules = c.includeFinishesSchedule
    ? extractFinishesSchedules(floor, options.floorIndex ?? 0, options.allFloors)
    : [];
  const { shiftX, shiftY, finalBounds, sheet, unifiedBandPlacement } = normalizeOriginAndSheet(
    rawBounds,
    c.includeSheetFrame,
    c.sheetSize,
    c.scaleMode,
    showSchedule,
    openingLayout,
    finishesSchedules,
    unifiedSpecs
  );

  const writer = createDxfWriter({
    version: c.version,
    unit,
    plotStyle: c.plotStyle,
    reshapeArabicForLegacyViewers: c.reshapeArabicForLegacyViewers,
    bounds: finalBounds,
    layers: ARCH_DXF_LAYER_LIST,
    sheetSize: c.sheetSize,
  });

  if (geom) {
    emitArchitecturalAutoLayoutEntities(writer, geom, unit, shiftX, shiftY);
  }
  if (sheet) {
    emitArchitecturalSheetFrame(writer, sheet, options, solved, scheduleRows, 'المسقط المعماري', openingLayout);
  }
  if (unifiedBandPlacement) {
    emitUnifiedScheduleBandDxf(
      writer,
      unifiedBandPlacement.metrics,
      unifiedBandPlacement.originLeftX,
      unifiedBandPlacement.topY,
      c.plotStyle
    );
  }
  return writer.finish();
}

export function buildCombinedFloorDxfContent(options: BuildDxfOptions): string {
  const { floor, unit } = options;
  const c = resolveCommon(options);
  const plan: CadFloorPlan = floor.cadPlan ?? createEmptyCadFloorPlan();
  const manualBounds = computePlanBounds(plan);
  const solved = solveAutoLayout(floor, floor.autoLayout);
  const geom = buildArchitecturalPlanGeometry(solved, {
    pinnedMeasurements: floor.autoLayout?.pinnedMeasurements ?? [],
    includePinnedMeasurements: c.includePinnedMeasurements,
    includeSanitaryFixtures: c.includeSanitaryFixtures,
    includeChainDimensions: c.includeChainDimensions,
    includeHatch: c.version === 'r12',
  });
  const autoBounds = geom ? autoGeomToYUpBounds(geom) : null;

  if (manualBounds && !autoBounds) return buildCadDxfContent(options);
  if (!manualBounds && autoBounds) return buildAutoLayoutDxfContent(options);

  let rawContentBounds: Bounds2D = { minX: 0, minY: 0, maxX: 10, maxY: 8 };
  let autoOffsetX = 0;
  let autoOffsetY = 0;

  if (manualBounds && autoBounds) {
    const gap = 3.0;
    autoOffsetX = manualBounds.maxX + gap - autoBounds.minX;
    autoOffsetY = manualBounds.maxY - autoBounds.maxY;
    rawContentBounds = {
      minX: Math.min(manualBounds.minX, autoBounds.minX + autoOffsetX),
      minY: Math.min(manualBounds.minY, autoBounds.minY + autoOffsetY),
      maxX: Math.max(manualBounds.maxX, autoBounds.maxX + autoOffsetX),
      maxY: Math.max(manualBounds.maxY, autoBounds.maxY + autoOffsetY) + 0.8,
    };
  }

  const scheduleRows = buildScheduleRows(solved, plan);
  const showSchedule = c.includeSheetFrame && scheduleRows.length > 0 && (c.sheetSize === 'A3' || scheduleRows.length <= 8);
  const { layout: openingLayout, unifiedSpecs } = computeDxfOpeningSchedule(
    floor,
    'combined',
    solved,
    Boolean(manualBounds || autoBounds),
    c
  );
  const finishesSchedules = c.includeFinishesSchedule
    ? extractFinishesSchedules(floor, options.floorIndex ?? 0, options.allFloors)
    : [];
  const { shiftX, shiftY, finalBounds, sheet, unifiedBandPlacement } = normalizeOriginAndSheet(
    rawContentBounds,
    c.includeSheetFrame,
    c.sheetSize,
    c.scaleMode,
    showSchedule,
    openingLayout,
    finishesSchedules,
    unifiedSpecs
  );

  const writer = createDxfWriter({
    version: c.version,
    unit,
    plotStyle: c.plotStyle,
    reshapeArabicForLegacyViewers: c.reshapeArabicForLegacyViewers,
    bounds: finalBounds,
    layers: [...ARCH_DXF_LAYER_LIST, ...MANUAL_EXTRA_LAYERS],
    sheetSize: c.sheetSize,
  });

  if (manualBounds && autoBounds && geom) {
    emitManualPlanEntities(writer, plan, unit, shiftX, shiftY);
    writer.emitText(
      'A-ANNO-TEXT',
      (manualBounds.minX + manualBounds.maxX) / 2 + shiftX,
      manualBounds.maxY + 0.55 + shiftY,
      'الرسم اليدوي',
      0.24,
      0,
      'center'
    );

    emitArchitecturalAutoLayoutEntities(writer, geom, unit, autoOffsetX + shiftX, autoOffsetY + shiftY);
    writer.emitText(
      'A-ANNO-TEXT',
      (autoBounds.minX + autoBounds.maxX) / 2 + autoOffsetX + shiftX,
      autoBounds.maxY + autoOffsetY + 0.55 + shiftY,
      'التخطيط التلقائي',
      0.24,
      0,
      'center'
    );
  }
  if (sheet) {
    emitArchitecturalSheetFrame(writer, sheet, options, solved, scheduleRows, 'المخطط المدمج', openingLayout);
  }
  if (unifiedBandPlacement) {
    emitUnifiedScheduleBandDxf(
      writer,
      unifiedBandPlacement.metrics,
      unifiedBandPlacement.originLeftX,
      unifiedBandPlacement.topY,
      c.plotStyle
    );
  }
  return writer.finish();
}

export function buildDxfContentForSource(source: DxfExportSource, options: BuildDxfOptions): string {
  if (source === 'auto') return buildAutoLayoutDxfContent(options);
  if (source === 'combined') return buildCombinedFloorDxfContent(options);
  return buildCadDxfContent(options);
}

export interface DxfPreviewData {
  viewBox: string;
  strokeWidthBase: number;
  hatchFillPath: string;
  hatchLinePath: string;
  wallsPath: string;
  subWallsPath: string;
  doorsPath: string;
  windowsPath: string;
  fixturesPath: string;
  dimsPath: string;
  otherPath: string;
  widthUnits: number;
  heightUnits: number;
  wallCount: number;
  hatchCount: number;
  doorCount: number;
  windowCount: number;
  fixtureCount: number;
  blockCount: number;
  totalEntities: number;
  sizeKb: number;
  isEmpty: boolean;
}

type PreviewPrim =
  | { kind: 'line'; x1: number; y1: number; x2: number; y2: number; layer: string }
  | { kind: 'poly'; pts: Pt2[]; closed: boolean; layer: string }
  | { kind: 'hatch'; loops: Pt2[][]; layer: string }
  | { kind: 'insert'; name: string; x: number; y: number; sx: number; sy: number; rot: number; layer: string };

/**
 * Lightweight WYSIWYG parser reading the actual exported DXF text (BLOCKS + ENTITIES,
 * resolving INSERT transforms and HATCH boundary loops) into SVG path data for preview.
 */
export function parseDxfPreview(dxfText: string): DxfPreviewData {
  const lines = dxfText.split(/\r?\n/);
  const blocks = new Map<string, PreviewPrim[]>();
  const entities: PreviewPrim[] = [];

  let section = '';
  let curBlock: string | null = null;
  let totalEntities = 0;
  let wallCount = 0;
  let hatchCount = 0;
  let doorCount = 0;
  let windowCount = 0;
  let fixtureCount = 0;

  const target = () => (curBlock !== null ? blocks.get(curBlock)! : entities);
  const sampleArc = (cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, steps: number): Pt2[] => {
    const pts: Pt2[] = [];
    for (let i = 0; i <= steps; i++) {
      const a = a0 + ((a1 - a0) * i) / steps;
      pts.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
    }
    return pts;
  };

  let i = 0;
  const readPair = (): [number, string] | null => {
    if (i + 1 >= lines.length) return null;
    const c = Number(lines[i].trim());
    const v = lines[i + 1];
    i += 2;
    return [c, v];
  };

  while (i + 1 < lines.length) {
    const p = readPair();
    if (!p || p[0] !== 0) continue;
    const type = p[1].trim();
    if (type === 'SECTION') {
      const n = readPair();
      section = n ? n[1].trim() : '';
      continue;
    }
    if (type === 'ENDSEC') {
      section = '';
      curBlock = null;
      continue;
    }
    if (type === 'EOF') break;
    if (section !== 'BLOCKS' && section !== 'ENTITIES') continue;

    // Collect entity group pairs up to next code 0
    const pairs: Array<[number, string]> = [];
    while (i + 1 < lines.length && lines[i].trim() !== '0') {
      pairs.push([Number(lines[i].trim()), lines[i + 1]]);
      i += 2;
    }
    const getStr = (code: number, fallback = '') => pairs.find(([c]) => c === code)?.[1]?.trim() ?? fallback;
    const getNum = (code: number, fallback = 0) => {
      const raw = pairs.find(([c]) => c === code)?.[1];
      const v = raw !== undefined ? Number(raw) : fallback;
      return Number.isFinite(v) ? v : fallback;
    };

    if (section === 'BLOCKS') {
      if (type === 'BLOCK') {
        const name = getStr(2);
        if (name && !name.startsWith('*')) {
          curBlock = name;
          blocks.set(name, []);
        } else {
          curBlock = null;
        }
        continue;
      }
      if (type === 'ENDBLK') {
        curBlock = null;
        continue;
      }
      if (curBlock === null) continue;
    } else {
      if (type === 'VERTEX' || type === 'SEQEND') continue;
      totalEntities++;
    }

    const layer = getStr(8, '0');
    const inModel = section === 'ENTITIES';

    if (type === 'LINE') {
      target().push({ kind: 'line', x1: getNum(10), y1: getNum(20), x2: getNum(11), y2: getNum(21), layer });
      if (inModel && (layer === 'A-WALL-EXT' || layer === 'A-WALL-INT' || layer === 'A-WALL-SUB' || layer === 'A-WALL-NEW')) wallCount++;
    } else if (type === 'LWPOLYLINE') {
      const pts: Pt2[] = [];
      let pendingX: number | null = null;
      for (const [c, v] of pairs) {
        if (c === 10) pendingX = Number(v);
        else if (c === 20 && pendingX !== null) {
          pts.push({ x: pendingX, y: Number(v) });
          pendingX = null;
        }
      }
      if (pts.length >= 2) {
        target().push({ kind: 'poly', pts, closed: (getNum(70) & 1) === 1, layer });
        if (inModel && (layer === 'A-WALL-EXT' || layer === 'A-WALL-INT' || layer === 'A-WALL-SUB' || layer === 'A-WALL-NEW' || layer === 'A-COLS')) wallCount++;
      }
    } else if (type === 'POLYLINE') {
      const closed = (getNum(70) & 1) === 1;
      const pts: Pt2[] = [];
      while (i + 1 < lines.length) {
        if (lines[i].trim() !== '0') {
          i += 2;
          continue;
        }
        const sub = lines[i + 1].trim();
        i += 2;
        if (sub === 'SEQEND') {
          while (i + 1 < lines.length && lines[i].trim() !== '0') i += 2;
          break;
        }
        if (sub === 'VERTEX') {
          let vx = 0;
          let vy = 0;
          while (i + 1 < lines.length && lines[i].trim() !== '0') {
            const vc = Number(lines[i].trim());
            const vv = Number(lines[i + 1]);
            if (vc === 10) vx = vv;
            else if (vc === 20) vy = vv;
            i += 2;
          }
          pts.push({ x: vx, y: vy });
        }
      }
      if (pts.length >= 2) {
        target().push({ kind: 'poly', pts, closed, layer });
        if (inModel && (layer === 'A-WALL-EXT' || layer === 'A-WALL-INT' || layer === 'A-WALL-SUB' || layer === 'A-WALL-NEW' || layer === 'A-COLS')) wallCount++;
      }
    } else if (type === 'CIRCLE') {
      const r = getNum(40);
      if (r > 0) target().push({ kind: 'poly', pts: sampleArc(getNum(10), getNum(20), r, r, 0, Math.PI * 2, 24), closed: true, layer });
    } else if (type === 'ELLIPSE') {
      const cx = getNum(10);
      const cy = getNum(20);
      const mx = getNum(11);
      const my = getNum(21);
      const ratio = getNum(40, 1);
      const major = Math.hypot(mx, my);
      const minor = major * ratio;
      const ang = Math.atan2(my, mx);
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);
      const pts = sampleArc(0, 0, major, minor, 0, Math.PI * 2, 24).map((q) => ({
        x: cx + q.x * cos - q.y * sin,
        y: cy + q.x * sin + q.y * cos,
      }));
      target().push({ kind: 'poly', pts, closed: true, layer });
    } else if (type === 'ARC') {
      const r = getNum(40);
      const a0 = getNum(50);
      let a1 = getNum(51);
      if (a1 <= a0) a1 += 360;
      const sweep = a1 - a0;
      const steps = Math.max(8, Math.ceil(sweep / 10));
      if (r > 0) {
        target().push({
          kind: 'poly',
          pts: sampleArc(getNum(10), getNum(20), r, r, (a0 * Math.PI) / 180, (a1 * Math.PI) / 180, steps),
          closed: false,
          layer,
        });
      }
    } else if (type === 'HATCH') {
      const loops: Pt2[][] = [];
      let curLoop: Pt2[] | null = null;
      let expected = 0;
      let pendingX: number | null = null;
      for (const [c, v] of pairs) {
        if (c === 93) {
          expected = Number(v);
          curLoop = [];
          pendingX = null;
        } else if (curLoop) {
          if (c === 10) pendingX = Number(v);
          else if (c === 20 && pendingX !== null) {
            curLoop.push({ x: pendingX, y: Number(v) });
            pendingX = null;
            if (curLoop.length >= expected) {
              if (curLoop.length >= 3) loops.push(curLoop);
              curLoop = null;
            }
          }
        }
      }
      if (loops.length > 0) {
        target().push({ kind: 'hatch', loops, layer });
        if (inModel) hatchCount++;
      }
    } else if (type === 'INSERT') {
      const name = getStr(2);
      target().push({
        kind: 'insert',
        name,
        x: getNum(10),
        y: getNum(20),
        sx: getNum(41, 1),
        sy: getNum(42, 1),
        rot: getNum(50, 0),
        layer,
      });
      if (inModel) {
        if (layer === 'A-DOOR') doorCount++;
        else if (layer === 'A-WIND') windowCount++;
        else if (layer === 'A-FURN-PLUMB') fixtureCount++;
        else if (layer === 'A-WALL-HATCH') hatchCount++;
      }
    }
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const grow = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  const buckets = {
    hatchFill: [] as string[],
    hatchLine: [] as string[],
    walls: [] as string[],
    subWalls: [] as string[],
    doors: [] as string[],
    windows: [] as string[],
    fixtures: [] as string[],
    dims: [] as string[],
    other: [] as string[],
  };
  const pickBucket = (layer: string, isHatchFill = false): string[] => {
    if (isHatchFill) return buckets.hatchFill;
    if (layer === 'A-WALL-HATCH') return buckets.hatchLine;
    if (layer === 'A-WALL-EXT' || layer === 'A-WALL-INT' || layer === 'A-WALL-NEW' || layer === 'A-COLS') return buckets.walls;
    if (layer === 'A-WALL-SUB') return buckets.subWalls;
    if (layer === 'A-DOOR') return buckets.doors;
    if (layer === 'A-WIND') return buckets.windows;
    if (layer === 'A-FURN-PLUMB') return buckets.fixtures;
    if (layer === 'A-ANNO-DIMS') return buckets.dims;
    return buckets.other;
  };
  const f = (n: number) => (Math.round(n * 1000) / 1000).toString();
  type Mat = [number, number, number, number, number, number]; // [a, b, c, d, tx, ty]
  const apply = (m: Mat, x: number, y: number): Pt2 => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });
  const mul = (m1: Mat, m2: Mat): Mat => [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];

  const emitList = (list: PreviewPrim[], mat: Mat, parentLayer: string, depth: number) => {
    if (depth > 4) return;
    for (const pr of list) {
      const effLayer = pr.layer === '0' && parentLayer ? parentLayer : pr.layer;
      if (pr.kind === 'line') {
        const a = apply(mat, pr.x1, pr.y1);
        const b = apply(mat, pr.x2, pr.y2);
        grow(a.x, a.y);
        grow(b.x, b.y);
        pickBucket(effLayer).push(`M${f(a.x)} ${f(-a.y)}L${f(b.x)} ${f(-b.y)}`);
      } else if (pr.kind === 'poly') {
        const out = pickBucket(effLayer);
        let seg = '';
        for (let k = 0; k < pr.pts.length; k++) {
          const q = apply(mat, pr.pts[k].x, pr.pts[k].y);
          grow(q.x, q.y);
          seg += `${k === 0 ? 'M' : 'L'}${f(q.x)} ${f(-q.y)}`;
        }
        if (pr.closed) seg += 'Z';
        out.push(seg);
      } else if (pr.kind === 'hatch') {
        const out = pickBucket(effLayer, true);
        for (const lp of pr.loops) {
          let seg = '';
          for (let k = 0; k < lp.length; k++) {
            const q = apply(mat, lp[k].x, lp[k].y);
            grow(q.x, q.y);
            seg += `${k === 0 ? 'M' : 'L'}${f(q.x)} ${f(-q.y)}`;
          }
          out.push(`${seg}Z`);
        }
      } else if (pr.kind === 'insert') {
        const body = blocks.get(pr.name);
        if (!body) continue;
        const rad = (pr.rot * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        const local: Mat = [cos * pr.sx, sin * pr.sx, -sin * pr.sy, cos * pr.sy, pr.x, pr.y];
        emitList(body, mul(mat, local), effLayer, depth + 1);
      }
    }
  };

  emitList(entities, [1, 0, 0, 1, 0, 0], '', 0);

  const isEmpty = !Number.isFinite(minX) || totalEntities === 0;
  const widthUnits = isEmpty ? 0 : Math.max(0, maxX - minX);
  const heightUnits = isEmpty ? 0 : Math.max(0, maxY - minY);
  const span = Math.max(widthUnits, heightUnits, 1);
  const pad = span * 0.05;
  const vb = isEmpty ? '0 0 100 60' : `${f(minX - pad)} ${f(-maxY - pad)} ${f(widthUnits + pad * 2)} ${f(heightUnits + pad * 2)}`;

  return {
    viewBox: vb,
    strokeWidthBase: span * 0.0022,
    hatchFillPath: buckets.hatchFill.join(''),
    hatchLinePath: buckets.hatchLine.join(''),
    wallsPath: buckets.walls.join(''),
    subWallsPath: buckets.subWalls.join(''),
    doorsPath: buckets.doors.join(''),
    windowsPath: buckets.windows.join(''),
    fixturesPath: buckets.fixtures.join(''),
    dimsPath: buckets.dims.join(''),
    otherPath: buckets.other.join(''),
    widthUnits,
    heightUnits,
    wallCount,
    hatchCount,
    doorCount,
    windowCount,
    fixtureCount,
    blockCount: blocks.size,
    totalEntities,
    sizeKb: Math.max(1, Math.round(dxfText.length / 1024)),
    isEmpty,
  };
}

function encodeDxfBytes(content: string, version: DxfVersion = 'r2007'): Uint8Array {
  if (version === 'r12') {
    return encodeWindows1256(content);
  }
  return new TextEncoder().encode(content);
}

export function buildCadDxfBytes(options: BuildDxfOptions): Uint8Array {
  return encodeDxfBytes(buildCadDxfContent(options), options.version ?? 'r2007');
}

export function buildAutoLayoutDxfBytes(options: BuildDxfOptions): Uint8Array {
  return encodeDxfBytes(buildAutoLayoutDxfContent(options), options.version ?? 'r2007');
}

export function buildCombinedFloorDxfBytes(options: BuildDxfOptions): Uint8Array {
  return encodeDxfBytes(buildCombinedFloorDxfContent(options), options.version ?? 'r2007');
}

export async function exportCadFloorToDxf(options: BuildDxfOptions): Promise<void> {
  const bytes = buildCadDxfBytes(options);
  const blob = new Blob([new Uint8Array(bytes)], { type: 'application/dxf' });
  const baseName = sanitizeDownloadFilename(
    `${options.buildingName || options.projectName || 'plan'}_${options.floor.name}_${options.unit}`
  );
  await downloadBlobOffline(blob, `${baseName}.dxf`, 'application/dxf', bytes);
}

export async function exportAutoLayoutFloorToDxf(options: BuildDxfOptions): Promise<void> {
  const bytes = buildAutoLayoutDxfBytes(options);
  const blob = new Blob([new Uint8Array(bytes)], { type: 'application/dxf' });
  const baseName = sanitizeDownloadFilename(
    `${options.buildingName || options.projectName || 'plan'}_${options.floor.name}_auto_${options.unit}`
  );
  await downloadBlobOffline(blob, `${baseName}.dxf`, 'application/dxf', bytes);
}

export async function exportCombinedFloorToDxf(options: BuildDxfOptions): Promise<void> {
  const bytes = buildCombinedFloorDxfBytes(options);
  const blob = new Blob([new Uint8Array(bytes)], { type: 'application/dxf' });
  const baseName = sanitizeDownloadFilename(
    `${options.buildingName || options.projectName || 'plan'}_${options.floor.name}_all_${options.unit}`
  );
  await downloadBlobOffline(blob, `${baseName}.dxf`, 'application/dxf', bytes);
}
