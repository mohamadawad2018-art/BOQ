import type { Floor } from '../types/boq';
import {
  CAD_COLOR_SWATCHES,
  resolveOpeningStyle,
  type CadDoorStyle,
  type CadFloorPlan,
  type CadPoint,
  type CadWindowStyle,
} from '../types/cad';
import {
  computePlanBounds,
  createEmptyCadFloorPlan,
  formatFloorMatchLabel,
  getColumnCorners,
  getFloorHeight,
  getWallOpeningSegments,
  wallLength,
} from './cadGeometry';
import { downloadBlobOffline, sanitizeDownloadFilename } from './mobileDownload';

export type DxfUnit = 'm' | 'cm';

interface DxfLayerDef {
  name: string;
  aci: number;
}

const DXF_LAYERS: DxfLayerDef[] = [
  { name: 'WALLS', aci: 7 },
  { name: 'COLUMNS', aci: 1 },
  { name: 'WINDOWS', aci: 4 },
  { name: 'DOORS', aci: 2 },
  { name: 'ROOMS_ZONES', aci: 3 },
  { name: 'DIMENSIONS', aci: 5 },
  { name: 'SKETCH_LINES', aci: 6 },
];

/** Exact Unicode -> Windows-1256 (Arabic ANSI) byte mapping for strict AutoCAD R12 ($DWGCODEPAGE ANSI_1256) */
const WIN1256_MAP: Record<number, number> = {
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

export function encodeWindows1256(text: string): Uint8Array {
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code <= 0x7f) {
      bytes.push(code);
    } else if (WIN1256_MAP[code] !== undefined) {
      bytes.push(WIN1256_MAP[code]);
    } else if (code === 0x00b2) {
      bytes.push(0x32); // superscript 2 -> '2'
    } else if (code === 0x00b3) {
      bytes.push(0x33); // superscript 3 -> '3'
    } else if (code === 0x2013 || code === 0x2014 || code === 0x2212) {
      bytes.push(0x2d); // dashes -> '-'
    } else if (code === 0x00b7 || code === 0x2022) {
      bytes.push(0x2d); // middle dot -> '-'
    } else if (code >= 0x0660 && code <= 0x0669) {
      bytes.push(0x30 + (code - 0x0660)); // Arabic-Indic digits -> ASCII
    } else {
      bytes.push(0x3f); // '?'
    }
  }
  return new Uint8Array(bytes);
}

/** Formats finite numbers with fixed precision, no scientific notation, and no '-0'. */
function num(n: number): string {
  if (!Number.isFinite(n)) return '0';
  const rounded = Math.round(n * 10000) / 10000;
  if (Math.abs(rounded) < 1e-6) return '0';
  const s = rounded.toFixed(4).replace(/\.?0+$/, '');
  return s === '-0' || s === '' ? '0' : s;
}

function cleanDxfText(text: string): string {
  return text
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/²/g, '2')
    .replace(/³/g, '3')
    .replace(/[—–−]/g, '-')
    .replace(/[·•]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function hexToAci(hex?: string, fallback = 256): number {
  if (!hex) return fallback;
  const hit = CAD_COLOR_SWATCHES.find((s) => s.hex.toLowerCase() === hex.toLowerCase());
  return hit ? hit.aci : fallback;
}

export interface BuildDxfOptions {
  projectName: string;
  buildingName: string;
  floor: Floor;
  unit: DxfUnit;
  ownerSignature?: string;
}

/**
 * Generates a strictly compliant AutoCAD R12 (AC1009) DXF string verified against the
 * Autodesk R12 DXF specification (no R2000-only tags like $INSUNITS, $MEASUREMENT, or 370;
 * includes 10/20/30 on POLYLINE, BLOCKS section, STYLE STANDARD table, proper TEXT 73 order).
 * Coordinates are pre-scaled to meters (1x) or centimeters (100x).
 */
export function buildCadDxfContent(options: BuildDxfOptions): string {
  const { projectName, buildingName, floor, unit, ownerSignature } = options;
  const plan: CadFloorPlan = floor.cadPlan ?? createEmptyCadFloorPlan();
  const scale = unit === 'cm' ? 100 : 1;
  const bounds = computePlanBounds(plan) ?? { minX: 0, minY: 0, maxX: 10, maxY: 8 };

  const lines: string[] = [];
  const push = (code: number, value: string | number) => {
    lines.push(String(code).padStart(3, ' '), String(value));
  };

  const sx = (x: number) => num(x * scale);
  const sy = (y: number) => num(y * scale);
  const sv = (v: number) => num(v * scale);

  const emitLine = (
    layer: string,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    aci = 256,
    ltype?: 'DASHED'
  ) => {
    if (Math.hypot(x2 - x1, y2 - y1) < 1e-5) return;
    push(0, 'LINE');
    push(8, layer);
    if (ltype) push(6, ltype);
    if (aci !== 256 && aci >= 1 && aci <= 255) push(62, aci);
    push(10, sx(x1));
    push(20, sy(y1));
    push(30, '0');
    push(11, sx(x2));
    push(21, sy(y2));
    push(31, '0');
  };

  const emitPolyline = (
    layer: string,
    pts: CadPoint[],
    closed: boolean,
    aci = 256,
    ltype?: 'DASHED'
  ) => {
    if (pts.length < 2) return;
    push(0, 'POLYLINE');
    push(8, layer);
    if (ltype) push(6, ltype);
    if (aci !== 256 && aci >= 1 && aci <= 255) push(62, aci);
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

  const emitCircle = (
    layer: string,
    cx: number,
    cy: number,
    radius: number,
    aci = 256,
    ltype?: 'DASHED'
  ) => {
    if (!Number.isFinite(radius) || radius < 1e-4) return;
    push(0, 'CIRCLE');
    push(8, layer);
    if (ltype) push(6, ltype);
    if (aci !== 256 && aci >= 1 && aci <= 255) push(62, aci);
    push(10, sx(cx));
    push(20, sy(cy));
    push(30, '0');
    push(40, sv(radius));
  };

  const emitArc = (
    layer: string,
    cx: number,
    cy: number,
    radius: number,
    startAngleDeg: number,
    endAngleDeg: number,
    aci = 256,
    ltype?: 'DASHED'
  ) => {
    if (!Number.isFinite(radius) || radius < 1e-4) return;
    const norm = (a: number) => {
      const r = ((a % 360) + 360) % 360;
      return r >= 359.9999 ? 0 : r;
    };
    const a1 = norm(startAngleDeg);
    const a2 = norm(endAngleDeg);
    if (Math.abs(a1 - a2) < 1e-3) return;
    push(0, 'ARC');
    push(8, layer);
    if (ltype) push(6, ltype);
    if (aci !== 256 && aci >= 1 && aci <= 255) push(62, aci);
    push(10, sx(cx));
    push(20, sy(cy));
    push(30, '0');
    push(40, sv(radius));
    push(50, num(a1));
    push(51, num(a2));
  };

  const emitSwingArc = (
    layer: string,
    hx: number,
    hy: number,
    lx: number,
    ly: number,
    ox: number,
    oy: number,
    ltype?: 'DASHED'
  ) => {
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

  const emitText = (
    layer: string,
    x: number,
    y: number,
    text: string,
    heightM: number,
    rotationDeg = 0,
    center = true,
    aci = 256
  ) => {
    const cleaned = cleanDxfText(text);
    if (!cleaned || heightM <= 0) return;
    push(0, 'TEXT');
    push(8, layer);
    if (aci !== 256 && aci >= 1 && aci <= 255) push(62, aci);
    push(10, sx(x));
    push(20, sy(y));
    push(30, '0');
    push(40, sv(heightM));
    push(1, cleaned);
    if (Math.abs(rotationDeg) > 1e-3) push(50, num(rotationDeg));
    push(7, 'STANDARD');
    if (center) {
      push(72, 1);
      push(11, sx(x));
      push(21, sy(y));
      push(31, '0');
      push(73, 2);
    }
  };

  // =========================================================================
  // 1. HEADER SECTION (strict R12 / AC1009 variables only)
  // =========================================================================
  push(0, 'SECTION');
  push(2, 'HEADER');
  push(9, '$ACADVER');
  push(1, 'AC1009');
  push(9, '$DWGCODEPAGE');
  push(3, 'ANSI_1256');
  push(9, '$LUNITS');
  push(70, 2);
  push(9, '$LUPREC');
  push(70, 2);
  push(9, '$LIMMIN');
  push(10, sx(bounds.minX - 2));
  push(20, sy(bounds.minY - 2));
  push(9, '$LIMMAX');
  push(10, sx(bounds.maxX + 2));
  push(20, sy(bounds.maxY + 2.5));
  push(9, '$EXTMIN');
  push(10, sx(bounds.minX - 1));
  push(20, sy(bounds.minY - 1));
  push(30, '0');
  push(9, '$EXTMAX');
  push(10, sx(bounds.maxX + 1));
  push(20, sy(bounds.maxY + 2));
  push(30, '0');
  push(0, 'ENDSEC');

  // =========================================================================
  // 2. TABLES SECTION (LTYPE, LAYER, STYLE)
  // =========================================================================
  push(0, 'SECTION');
  push(2, 'TABLES');

  // LTYPE
  push(0, 'TABLE');
  push(2, 'LTYPE');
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
  push(40, sv(0.24));
  push(49, sv(0.16));
  push(49, sv(-0.08));
  push(0, 'ENDTAB');

  // LAYER (strict R12: no group code 370)
  push(0, 'TABLE');
  push(2, 'LAYER');
  push(70, DXF_LAYERS.length + 1);
  push(0, 'LAYER');
  push(2, '0');
  push(70, 0);
  push(62, 7);
  push(6, 'CONTINUOUS');
  for (const layer of DXF_LAYERS) {
    push(0, 'LAYER');
    push(2, layer.name);
    push(70, 0);
    push(62, layer.aci);
    push(6, 'CONTINUOUS');
  }
  push(0, 'ENDTAB');

  // STYLE
  push(0, 'TABLE');
  push(2, 'STYLE');
  push(70, 1);
  push(0, 'STYLE');
  push(2, 'STANDARD');
  push(70, 0);
  push(40, '0');
  push(41, '1');
  push(50, '0');
  push(71, 0);
  push(42, sv(0.2));
  push(3, 'arial.ttf');
  push(4, '');
  push(0, 'ENDTAB');

  push(0, 'ENDSEC');

  // =========================================================================
  // 3. BLOCKS SECTION (empty, expected by strict R12 AutoCAD/ODA readers)
  // =========================================================================
  push(0, 'SECTION');
  push(2, 'BLOCKS');
  push(0, 'ENDSEC');

  // =========================================================================
  // 4. ENTITIES SECTION
  // =========================================================================
  push(0, 'SECTION');
  push(2, 'ENTITIES');

  // 4.1 WALLS + WINDOWS + DOORS
  for (const wall of plan.walls) {
    const len = wallLength(wall);
    if (len < 0.01) continue;
    const ux = (wall.x2 - wall.x1) / len;
    const uy = (wall.y2 - wall.y1) / len;
    const nx = -uy;
    const ny = ux;
    const ht = wall.thickness / 2;
    const segments = getWallOpeningSegments(wall);

    for (const seg of segments) {
      const p1x = wall.x1 + ux * seg.start;
      const p1y = wall.y1 + uy * seg.start;
      const p2x = wall.x1 + ux * seg.end;
      const p2y = wall.y1 + uy * seg.end;

      if (!seg.opening) {
        emitPolyline(
          'WALLS',
          [
            { x: p1x + nx * ht, y: p1y + ny * ht },
            { x: p2x + nx * ht, y: p2y + ny * ht },
            { x: p2x - nx * ht, y: p2y - ny * ht },
            { x: p1x - nx * ht, y: p1y - ny * ht },
          ],
          true
        );
        continue;
      }

      const op = seg.opening;
      const opLen = Math.hypot(p2x - p1x, p2y - p1y);
      const mx = (p1x + p2x) / 2;
      const my = (p1y + p2y) / 2;
      const swing = op.swingDir === -1 ? -1 : 1;
      const hingeStart = op.hingeSide !== -1;

      if (op.kind === 'window') {
        const wStyle = resolveOpeningStyle(op) as CadWindowStyle;
        // Frame jambs & sill lines
        emitLine('WINDOWS', p1x - nx * ht, p1y - ny * ht, p1x + nx * ht, p1y + ny * ht);
        emitLine('WINDOWS', p2x - nx * ht, p2y - ny * ht, p2x + nx * ht, p2y + ny * ht);
        emitLine('WINDOWS', p1x + nx * ht, p1y + ny * ht, p2x + nx * ht, p2y + ny * ht);
        emitLine('WINDOWS', p1x - nx * ht, p1y - ny * ht, p2x - nx * ht, p2y - ny * ht);

        if (wStyle === 'sliding') {
          const ov = opLen * 0.06;
          emitLine(
            'WINDOWS',
            p1x + nx * (ht * 0.35),
            p1y + ny * (ht * 0.35),
            mx + ux * ov + nx * (ht * 0.35),
            my + uy * ov + ny * (ht * 0.35)
          );
          emitLine(
            'WINDOWS',
            mx - ux * ov - nx * (ht * 0.35),
            my - uy * ov - ny * (ht * 0.35),
            p2x - nx * (ht * 0.35),
            p2y - ny * (ht * 0.35)
          );
        } else if (wStyle === 'casement_single') {
          emitLine('WINDOWS', p1x, p1y, p2x, p2y);
          const hx = hingeStart ? p1x : p2x;
          const hy = hingeStart ? p1y : p2y;
          const lx = hingeStart ? p2x : p1x;
          const ly = hingeStart ? p2y : p1y;
          const ox = hx + nx * swing * opLen * 0.85;
          const oy = hy + ny * swing * opLen * 0.85;
          emitLine('WINDOWS', hx, hy, ox, oy);
          emitSwingArc('WINDOWS', hx, hy, lx, ly, ox, oy, 'DASHED');
        } else if (wStyle === 'casement_double') {
          emitLine('WINDOWS', p1x, p1y, p2x, p2y);
          const half = opLen / 2;
          const o1x = p1x + nx * swing * half;
          const o1y = p1y + ny * swing * half;
          const o2x = p2x + nx * swing * half;
          const o2y = p2y + ny * swing * half;
          emitLine('WINDOWS', p1x, p1y, o1x, o1y);
          emitLine('WINDOWS', p2x, p2y, o2x, o2y);
          emitSwingArc('WINDOWS', p1x, p1y, mx, my, o1x, o1y, 'DASHED');
          emitSwingArc('WINDOWS', p2x, p2y, mx, my, o2x, o2y, 'DASHED');
        } else if (wStyle === 'awning') {
          emitLine('WINDOWS', p1x, p1y, p2x, p2y);
          const tipX = mx + nx * swing * Math.min(0.45, opLen * 0.6);
          const tipY = my + ny * swing * Math.min(0.45, opLen * 0.6);
          emitLine('WINDOWS', p1x, p1y, tipX, tipY, 256, 'DASHED');
          emitLine('WINDOWS', p2x, p2y, tipX, tipY, 256, 'DASHED');
        } else if (wStyle === 'bay') {
          const depth = Math.min(0.6, Math.max(0.3, opLen * 0.25));
          const inset = opLen * 0.2;
          const b1 = { x: p1x + nx * swing * ht, y: p1y + ny * swing * ht };
          const b2 = {
            x: p1x + ux * inset + nx * swing * (ht + depth),
            y: p1y + uy * inset + ny * swing * (ht + depth),
          };
          const b3 = {
            x: p2x - ux * inset + nx * swing * (ht + depth),
            y: p2y - uy * inset + ny * swing * (ht + depth),
          };
          const b4 = { x: p2x + nx * swing * ht, y: p2y + ny * swing * ht };
          emitPolyline('WINDOWS', [b1, b2, b3, b4], false);
          emitLine('WINDOWS', p1x, p1y, p2x, p2y, 256, 'DASHED');
        } else {
          // Fixed double-glazing
          emitLine(
            'WINDOWS',
            p1x + nx * (ht * 0.28),
            p1y + ny * (ht * 0.28),
            p2x + nx * (ht * 0.28),
            p2y + ny * (ht * 0.28)
          );
          emitLine(
            'WINDOWS',
            p1x - nx * (ht * 0.28),
            p1y - ny * (ht * 0.28),
            p2x - nx * (ht * 0.28),
            p2y - ny * (ht * 0.28)
          );
        }
      } else {
        const dStyle = resolveOpeningStyle(op) as CadDoorStyle;
        // Jambs
        emitLine('DOORS', p1x - nx * ht, p1y - ny * ht, p1x + nx * ht, p1y + ny * ht);
        emitLine('DOORS', p2x - nx * ht, p2y - ny * ht, p2x + nx * ht, p2y + ny * ht);

        if (dStyle === 'opening') {
          // Overhead dashed lines (no door leaf)
          emitLine('DOORS', p1x + nx * ht, p1y + ny * ht, p2x + nx * ht, p2y + ny * ht, 256, 'DASHED');
          emitLine('DOORS', p1x - nx * ht, p1y - ny * ht, p2x - nx * ht, p2y - ny * ht, 256, 'DASHED');
        } else if (dStyle === 'double') {
          const half = opLen / 2;
          const o1x = p1x + nx * swing * half;
          const o1y = p1y + ny * swing * half;
          const o2x = p2x + nx * swing * half;
          const o2y = p2y + ny * swing * half;
          emitLine('DOORS', p1x, p1y, o1x, o1y);
          emitLine('DOORS', p2x, p2y, o2x, o2y);
          emitSwingArc('DOORS', p1x, p1y, mx, my, o1x, o1y, 'DASHED');
          emitSwingArc('DOORS', p2x, p2y, mx, my, o2x, o2y, 'DASHED');
        } else if (dStyle === 'sliding') {
          const ov = opLen * 0.08;
          emitLine(
            'DOORS',
            p1x + nx * (ht * 0.35),
            p1y + ny * (ht * 0.35),
            mx + ux * ov + nx * (ht * 0.35),
            my + uy * ov + ny * (ht * 0.35)
          );
          emitLine(
            'DOORS',
            mx - ux * ov - nx * (ht * 0.35),
            my - uy * ov - ny * (ht * 0.35),
            p2x - nx * (ht * 0.35),
            p2y - ny * (ht * 0.35)
          );
          emitLine('DOORS', p1x, p1y, p2x, p2y, 256, 'DASHED');
        } else if (dStyle === 'pocket') {
          const dir = hingeStart ? -1 : 1;
          const startX = hingeStart ? p1x : p2x;
          const startY = hingeStart ? p1y : p2y;
          emitLine('DOORS', p1x, p1y, p2x, p2y);
          // Pocket cavity inside wall
          emitLine(
            'DOORS',
            startX + nx * (ht * 0.25),
            startY + ny * (ht * 0.25),
            startX + ux * dir * opLen + nx * (ht * 0.25),
            startY + uy * dir * opLen + ny * (ht * 0.25),
            256,
            'DASHED'
          );
          emitLine(
            'DOORS',
            startX - nx * (ht * 0.25),
            startY - ny * (ht * 0.25),
            startX + ux * dir * opLen - nx * (ht * 0.25),
            startY + uy * dir * opLen - ny * (ht * 0.25),
            256,
            'DASHED'
          );
        } else if (dStyle === 'folding') {
          const panels = 4;
          const step = opLen / panels;
          const depth = Math.min(0.35, step * 0.8);
          const pts: CadPoint[] = [];
          for (let k = 0; k <= panels; k++) {
            const offN = k % 2 === 1 ? swing * depth : 0;
            pts.push({
              x: p1x + ux * (step * k) + nx * offN,
              y: p1y + uy * (step * k) + ny * offN,
            });
          }
          emitPolyline('DOORS', pts, false);
        } else {
          // Single swing door
          const hx = hingeStart ? p1x : p2x;
          const hy = hingeStart ? p1y : p2y;
          const lx = hingeStart ? p2x : p1x;
          const ly = hingeStart ? p2y : p1y;
          const ox = hx + nx * swing * opLen;
          const oy = hy + ny * swing * opLen;
          emitLine('DOORS', hx, hy, ox, oy);
          emitSwingArc('DOORS', hx, hy, lx, ly, ox, oy, 'DASHED');
        }
      }
    }
  }

  // 4.2 COLUMNS (closed rectangle + 45-deg hatch lines)
  for (const col of plan.columns) {
    const corners = getColumnCorners(col);
    emitPolyline('COLUMNS', corners, true);
    const rad = ((col.rotationDeg || 0) * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const toWorld = (lx: number, ly: number): CadPoint => ({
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
        const a = toWorld(xMin, xMin + c);
        const b = toWorld(xMax, xMax + c);
        emitLine('COLUMNS', a.x, a.y, b.x, b.y);
      }
    }
  }

  // 4.3 ROOMS_ZONES
  for (const room of plan.rooms) {
    if (room.polygon.length >= 3) {
      emitPolyline('ROOMS_ZONES', room.polygon, true);
    }
    emitText('ROOMS_ZONES', room.labelX, room.labelY + 0.14, `${room.code} - ${room.label}`, 0.18, 0, true);
    emitText(
      'ROOMS_ZONES',
      room.labelX,
      room.labelY - 0.14,
      `A=${room.area.toFixed(2)} m2  P=${room.perimeter.toFixed(2)} m`,
      0.14,
      0,
      true
    );
  }

  // 4.4 DIMENSIONS
  for (const d of plan.dimensions) {
    const len = Math.hypot(d.x2 - d.x1, d.y2 - d.y1);
    if (len < 0.01) continue;
    const ux = (d.x2 - d.x1) / len;
    const uy = (d.y2 - d.y1) / len;
    const nx = -uy;
    const ny = ux;
    const off = d.offset || 0.4;
    const sign = off >= 0 ? 1 : -1;
    const d1x = d.x1 + nx * off;
    const d1y = d.y1 + ny * off;
    const d2x = d.x2 + nx * off;
    const d2y = d.y2 + ny * off;
    emitLine('DIMENSIONS', d.x1 + nx * sign * 0.06, d.y1 + ny * sign * 0.06, d1x + nx * sign * 0.08, d1y + ny * sign * 0.08);
    emitLine('DIMENSIONS', d.x2 + nx * sign * 0.06, d.y2 + ny * sign * 0.06, d2x + nx * sign * 0.08, d2y + ny * sign * 0.08);
    emitLine('DIMENSIONS', d1x, d1y, d2x, d2y);
    const tick = 0.08;
    const tx = (ux + nx) * tick * 0.7;
    const ty = (uy + ny) * tick * 0.7;
    emitLine('DIMENSIONS', d1x - tx, d1y - ty, d1x + tx, d1y + ty);
    emitLine('DIMENSIONS', d2x - tx, d2y - ty, d2x + tx, d2y + ty);
    const label =
      d.overrideText?.trim() ||
      (unit === 'cm' ? `${Math.round(len * 100)} cm` : `${len.toFixed(2)} m`);
    let angle = (Math.atan2(uy, ux) * 180) / Math.PI;
    if (angle > 90 || angle <= -90) angle += 180;
    const mx = (d1x + d2x) / 2 + nx * sign * 0.14;
    const my = (d1y + d2y) / 2 + ny * sign * 0.14;
    emitText('DIMENSIONS', mx, my, label, 0.15, angle, true);
  }

  // 4.5 SKETCH_LINES (free lines, rectangles, circles)
  for (const s of plan.sketchLines) {
    emitLine('SKETCH_LINES', s.x1, s.y1, s.x2, s.y2, hexToAci(s.color, 6));
  }
  for (const r of plan.rectangles ?? []) {
    if (r.width < 1e-4 || r.height < 1e-4) continue;
    emitPolyline(
      'SKETCH_LINES',
      [
        { x: r.x, y: r.y },
        { x: r.x + r.width, y: r.y },
        { x: r.x + r.width, y: r.y + r.height },
        { x: r.x, y: r.y + r.height },
      ],
      true,
      hexToAci(r.color, 6)
    );
  }
  for (const c of plan.circles ?? []) {
    emitCircle('SKETCH_LINES', c.cx, c.cy, c.radius, hexToAci(c.color, 6));
  }

  // Title & copyright stamp
  const matchLabel = formatFloorMatchLabel(floor);
  const titleX = (bounds.minX + bounds.maxX) / 2;
  const titleLine = [
    projectName || 'BOQ Plan',
    buildingName ? `Building: ${buildingName}` : '',
    `Floor: ${floor.name} (H=${getFloorHeight(floor).toFixed(2)}m)`,
    matchLabel,
    `Unit: ${unit}`,
  ]
    .filter(Boolean)
    .join(' | ');
  emitText('DIMENSIONS', titleX, bounds.maxY + 0.9, titleLine, 0.22, 0, true);
  if (ownerSignature?.trim()) {
    emitText('DIMENSIONS', titleX, bounds.minY - 0.7, ownerSignature.trim(), 0.14, 0, true);
  }

  push(0, 'ENDSEC');
  push(0, 'EOF');

  return lines.join('\r\n') + '\r\n';
}

export function buildCadDxfBytes(options: BuildDxfOptions): Uint8Array {
  return encodeWindows1256(buildCadDxfContent(options));
}

export async function exportCadFloorToDxf(options: BuildDxfOptions): Promise<void> {
  const bytes = buildCadDxfBytes(options);
  const blob = new Blob([new Uint8Array(bytes)], { type: 'application/dxf' });
  const baseName = sanitizeDownloadFilename(
    `${options.buildingName || options.projectName || 'plan'}_${options.floor.name}_${options.unit}`
  );
  await downloadBlobOffline(blob, `${baseName}.dxf`, 'application/dxf', bytes);
}
