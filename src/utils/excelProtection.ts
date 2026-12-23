import ExcelJS from 'exceljs';
import type XLSX from 'xlsx-js-style';
import { DEFAULT_OWNER_SIGNATURE } from '../services/firebaseService';

function colIndexToLetter(colIdxZeroBased: number): string {
  let n = Math.max(0, colIdxZeroBased) + 1;
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function sanitizeXmlString(input: string): string {
  return String(input ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '');
}

function normalizeArgbString(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim().replace(/^#/, '').toUpperCase();
  if (/^[0-9A-F]{6}$/.test(trimmed)) return `FF${trimmed}`;
  if (/^[0-9A-F]{8}$/.test(trimmed)) return trimmed;
  return undefined;
}

function normalizeColorRef(color: unknown): Record<string, unknown> | undefined {
  if (!color || typeof color !== 'object') return undefined;
  const c = { ...(color as Record<string, unknown>) };
  if ('argb' in c) {
    const norm = normalizeArgbString(c.argb);
    if (norm) c.argb = norm;
  }
  if ('rgb' in c) {
    const norm = normalizeArgbString(c.rgb);
    if (norm) {
      c.argb = norm;
      delete c.rgb;
    }
  }
  return c;
}

function normalizeStyleColors(style: Partial<ExcelJS.Style>): Partial<ExcelJS.Style> {
  const next: Partial<ExcelJS.Style> = { ...style };
  if (next.font && typeof next.font === 'object') {
    const nextFont = { ...next.font };
    if (nextFont.color) {
      const nc = normalizeColorRef(nextFont.color);
      if (nc) nextFont.color = nc as Partial<ExcelJS.Color>;
    }
    next.font = nextFont;
  }
  if (next.fill && typeof next.fill === 'object' && next.fill.type === 'pattern') {
    const nextFill: ExcelJS.FillPattern = { ...next.fill };
    if (nextFill.fgColor) {
      const nc = normalizeColorRef(nextFill.fgColor);
      if (nc) nextFill.fgColor = nc as Partial<ExcelJS.Color>;
    }
    if (nextFill.bgColor) {
      const nc = normalizeColorRef(nextFill.bgColor);
      if (nc) nextFill.bgColor = nc as Partial<ExcelJS.Color>;
    }
    next.fill = nextFill;
  }
  if (next.border && typeof next.border === 'object') {
    const nextBorder: Partial<ExcelJS.Borders> = { ...next.border };
    for (const side of ['top', 'bottom', 'left', 'right', 'diagonal'] as const) {
      const s = nextBorder[side];
      if (s && typeof s === 'object' && s.color) {
        const nc = normalizeColorRef(s.color);
        if (nc) nextBorder[side] = { ...s, color: nc as Partial<ExcelJS.Color> };
      }
    }
    next.border = nextBorder;
  }
  return next;
}

interface ParsedRange {
  c1: number;
  r1: number;
  c2: number;
  r2: number;
}

function colLettersToNumber(letters: string): number {
  let n = 0;
  for (let i = 0; i < letters.length; i++) {
    n = n * 26 + (letters.charCodeAt(i) - 64);
  }
  return n;
}

function parseA1Range(ref: string): ParsedRange | null {
  const cleaned = ref.trim().replace(/\$/g, '');
  const m = cleaned.match(/^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/i);
  if (!m) return null;
  const cA = colLettersToNumber(m[1].toUpperCase());
  const rA = parseInt(m[2], 10);
  const cB = m[3] ? colLettersToNumber(m[3].toUpperCase()) : cA;
  const rB = m[4] ? parseInt(m[4], 10) : rA;
  if (!Number.isFinite(cA) || !Number.isFinite(rA) || !Number.isFinite(cB) || !Number.isFinite(rB)) {
    return null;
  }
  return {
    c1: Math.min(cA, cB),
    r1: Math.min(rA, rB),
    c2: Math.max(cA, cB),
    r2: Math.max(rA, rB),
  };
}

function rangesOverlap(a: ParsedRange, b: ParsedRange): boolean {
  return !(a.c2 < b.c1 || a.c1 > b.c2 || a.r2 < b.r1 || a.r1 > b.r2);
}

function formatA1Range(r: ParsedRange): string {
  return `${colIndexToLetter(r.c1 - 1)}${r.r1}:${colIndexToLetter(r.c2 - 1)}${r.r2}`;
}

function escapeHeaderFooterText(text: string): string {
  return sanitizeXmlString(text).replace(/&/g, '&&');
}

function normalizeWorksheetViews(ws: ExcelJS.Worksheet): void {
  if (!Array.isArray(ws.views) || ws.views.length === 0) return;
  ws.views = ws.views.map((view) => {
    const v = view as ExcelJS.WorksheetView & {
      xSplit?: number;
      ySplit?: number;
      topLeftCell?: string;
      activeCell?: string;
    };
    const xSplit = Math.max(0, Math.floor(v.xSplit || 0));
    const ySplit = Math.max(0, Math.floor(v.ySplit || 0));
    const isRtl = v.rightToLeft !== false;
    if (v.state === 'frozen' && (xSplit > 0 || ySplit > 0)) {
      const anchor = `${colIndexToLetter(xSplit)}${ySplit + 1}`;
      return {
        ...v,
        workbookViewId: 0,
        rightToLeft: isRtl,
        state: 'frozen' as const,
        xSplit,
        ySplit,
        topLeftCell: v.topLeftCell || anchor,
        activeCell: v.activeCell || anchor,
        showGridLines: v.showGridLines !== false,
      };
    }
    return {
      ...v,
      workbookViewId: 0,
      rightToLeft: isRtl,
      showGridLines: v.showGridLines !== false,
    };
  });
}

/**
 * Prepares every worksheet of an ExcelJS workbook for clean, unrestricted editing:
 * normalizes style colors, sanitizes illegal XML characters, preserves column widths
 * and row heights, sets metadata & print footer, and ensures NO worksheet, row,
 * column, or cell protection/locking is applied anywhere in the exported file.
 */
export async function protectExcelJsWorkbookCopyright(
  workbook: ExcelJS.Workbook,
  ownerSignature: string = DEFAULT_OWNER_SIGNATURE,
  extraColCounts?: Map<string, number>
): Promise<void> {
  const cleanSignature = sanitizeXmlString(ownerSignature.trim()) || DEFAULT_OWNER_SIGNATURE;
  const footerText = `&C&"Arial,Bold"&8&K64748B${escapeHeaderFooterText(
    `حقوق الملكية والبرمجة: ${cleanSignature}`
  )}`;

  workbook.creator = cleanSignature;
  workbook.company = cleanSignature;
  if (!workbook.description) {
    workbook.description = `تم الإنشاء عبر تطبيق حصر الكميات الهندسي — ${cleanSignature}`;
  } else {
    workbook.description = sanitizeXmlString(workbook.description);
  }
  if (workbook.title) workbook.title = sanitizeXmlString(workbook.title);
  if (workbook.subject) workbook.subject = sanitizeXmlString(workbook.subject);

  for (const ws of workbook.worksheets) {
    ws.properties = {
      ...(ws.properties || {}),
      defaultRowHeight:
        typeof ws.properties?.defaultRowHeight === 'number' &&
        Number.isFinite(ws.properties.defaultRowHeight) &&
        ws.properties.defaultRowHeight > 0
          ? ws.properties.defaultRowHeight
          : 15,
    };

    // Stamp non-blocking print footer on every page
    ws.headerFooter = {
      ...(ws.headerFooter || {}),
      oddFooter: footerText,
      evenFooter: footerText,
      firstFooter: footerText,
    };

    const maxCol = Math.max(
      1,
      ws.columnCount || 0,
      ws.actualColumnCount || 0,
      extraColCounts?.get(ws.name) || 0
    );
    const maxRow = Math.max(1, ws.rowCount || 0, ws.actualRowCount || 0);

    // Snapshot explicit column widths and row heights
    const savedWidths = new Map<number, number>();
    for (let c = 1; c <= maxCol; c++) {
      const w = ws.getColumn(c).width;
      if (typeof w === 'number' && Number.isFinite(w) && w > 0) {
        savedWidths.set(c, w);
      }
    }
    const savedHeights = new Map<number, number>();
    for (let r = 1; r <= maxRow; r++) {
      const h = ws.getRow(r).height;
      if (typeof h === 'number' && Number.isFinite(h) && h > 0) {
        savedHeights.set(r, h);
      }
    }

    // Explicitly keep every column unlocked
    for (let c = 1; c <= maxCol; c++) {
      ws.getColumn(c).protection = { locked: false };
    }

    // Sanitize XML control characters, normalize colors, and ensure every cell is unlocked
    for (let r = 1; r <= maxRow; r++) {
      const row = ws.getRow(r);
      row.protection = { locked: false, hidden: false };

      for (let c = 1; c <= maxCol; c++) {
        const cell = row.getCell(c);
        const isSlave = cell.isMerged && cell.address !== cell.master.address;
        if (!isSlave) {
          if (typeof cell.value === 'string') {
            const cleaned = sanitizeXmlString(cell.value);
            if (cleaned !== cell.value) cell.value = cleaned;
          } else if (
            cell.value &&
            typeof cell.value === 'object' &&
            'richText' in cell.value &&
            Array.isArray(cell.value.richText)
          ) {
            cell.value = {
              richText: cell.value.richText.map((part) => ({
                ...part,
                text: sanitizeXmlString(part.text || ''),
              })),
            };
          }
        }
        const normalizedStyle = normalizeStyleColors(cell.style || {});
        cell.style = {
          ...normalizedStyle,
          protection: { locked: false, hidden: false },
        };
      }
    }

    // Re-apply snapshotted widths & heights cleanly
    for (const [c, origWidth] of savedWidths.entries()) {
      ws.getColumn(c).width = origWidth;
    }
    for (const [r, origHeight] of savedHeights.entries()) {
      ws.getRow(r).height = origHeight;
    }

    normalizeWorksheetViews(ws);

    // Ensure NO sheet protection element exists so users can freely edit everything
    const wsWithProtection = ws as ExcelJS.Worksheet & {
      sheetProtection?: ExcelJS.WorksheetProtection;
    };
    if (typeof ws.unprotect === 'function') {
      ws.unprotect();
    }
    delete wsWithProtection.sheetProtection;
  }
}

interface SheetJsViewLike {
  rightToLeft?: boolean;
  state?: string;
  xSplit?: number;
  ySplit?: number;
}

interface SheetJsCellLike {
  f?: string;
  v?: unknown;
  t?: string;
}

/**
 * Converts a styled SheetJS (xlsx-js-style) workbook into a fully editable .xlsx buffer
 * (no worksheet, row, column, or cell protection) while faithfully preserving styles,
 * merges, formulas + cached results, RTL/LTR views, column widths, row heights,
 * and A4 print page setup.
 */
export async function writeProtectedSheetJsWorkbook(
  XLSXLib: typeof XLSX,
  wb: XLSX.WorkBook,
  ownerSignature: string = DEFAULT_OWNER_SIGNATURE
): Promise<ArrayBuffer> {
  const rawBytes = XLSXLib.write(wb, { bookType: 'xlsx', type: 'array' }) as
    | ArrayBuffer
    | Uint8Array;

  const ejWb = new ExcelJS.Workbook();
  const arrayBuffer =
    rawBytes instanceof Uint8Array
      ? rawBytes.buffer.slice(rawBytes.byteOffset, rawBytes.byteOffset + rawBytes.byteLength)
      : rawBytes;
  await ejWb.xlsx.load(arrayBuffer as ArrayBuffer);

  // Preserve workbook metadata
  if (wb.Props?.Title) ejWb.title = wb.Props.Title;
  if (wb.Props?.Subject) ejWb.subject = wb.Props.Subject;
  if (wb.Props?.Comments) ejWb.description = wb.Props.Comments;
  ejWb.calcProperties = { fullCalcOnLoad: true };

  // Restore worksheet geometry, cached formula results, views, and print setup
  const extraColCounts = new Map<string, number>();
  for (const sheetName of wb.SheetNames) {
    const srcSheet = wb.Sheets[sheetName];
    const dstSheet = ejWb.getWorksheet(sheetName);
    if (!srcSheet || !dstSheet) continue;

    // 0. Ensure REQUIRED OOXML attribute defaultRowHeight exists on <sheetFormatPr>
    //    (missing defaultRowHeight causes Excel "Repaired Part: sheet1.xml Line 2, column 0" error)
    dstSheet.properties = {
      ...(dstSheet.properties || {}),
      defaultRowHeight:
        typeof dstSheet.properties?.defaultRowHeight === 'number' &&
        Number.isFinite(dstSheet.properties.defaultRowHeight) &&
        dstSheet.properties.defaultRowHeight > 0
          ? dstSheet.properties.defaultRowHeight
          : 15,
    };

    // 0b. Deduplicate and eliminate any overlapping merged ranges cleanly
    const rawMerges = Array.isArray(dstSheet.model?.merges) ? [...dstSheet.model.merges] : [];
    const acceptedMerges: ParsedRange[] = [];
    let hadMergeConflict = false;
    for (const mRef of rawMerges) {
      const parsed = parseA1Range(mRef);
      if (!parsed) {
        hadMergeConflict = true;
        continue;
      }
      if (acceptedMerges.some((existing) => rangesOverlap(existing, parsed))) {
        hadMergeConflict = true;
        continue;
      }
      acceptedMerges.push(parsed);
    }
    if (hadMergeConflict && dstSheet.model) {
      dstSheet.model.merges = acceptedMerges.map((r) => formatA1Range(r));
    }

    // 1. Restore explicit column widths (with slight Arabic glyph breathing room)
    const cols = srcSheet['!cols'];
    let declaredColCount = 0;
    if (Array.isArray(cols) && cols.length > 0) {
      declaredColCount = cols.length;
      extraColCounts.set(sheetName, cols.length);
      cols.forEach((colSpec, idx) => {
        if (!colSpec) return;
        const wch =
          typeof colSpec.wch === 'number' && Number.isFinite(colSpec.wch)
            ? colSpec.wch
            : typeof colSpec.width === 'number' && Number.isFinite(colSpec.width)
              ? colSpec.width
              : undefined;
        if (wch !== undefined && wch > 0) {
          dstSheet.getColumn(idx + 1).width = Math.max(10, Math.round((wch + 3.0) * 10) / 10);
        }
      });
    }

    // 2. Restore explicit row heights (ExcelJS sometimes resets heights on xlsx-js-style load)
    const rows = srcSheet['!rows'];
    if (Array.isArray(rows) && rows.length > 0) {
      rows.forEach((rowSpec, idx) => {
        if (!rowSpec) return;
        const hpt =
          typeof rowSpec.hpt === 'number' && Number.isFinite(rowSpec.hpt)
            ? rowSpec.hpt
            : undefined;
        if (hpt !== undefined && hpt > 0) {
          dstSheet.getRow(idx + 1).height = hpt;
        }
      });
    }

    // 3. Preserve cached numeric/string formula results so mobile viewers, QuickLook,
    //    WPS Office, and Excel Protected View display accurate totals before recalculation
    for (const addr of Object.keys(srcSheet)) {
      if (addr.startsWith('!')) continue;
      const srcCell = srcSheet[addr] as SheetJsCellLike | undefined;
      if (!srcCell || typeof srcCell.f !== 'string' || !srcCell.f.trim()) continue;
      const cleanFormula = sanitizeXmlString(srcCell.f).trim().replace(/^=+/, '');
      if (!cleanFormula) continue;
      if (typeof srcCell.v === 'number' && Number.isFinite(srcCell.v)) {
        const dstCell = dstSheet.getCell(addr);
        dstCell.value = { formula: cleanFormula, result: srcCell.v };
      } else if (typeof srcCell.v === 'string') {
        const dstCell = dstSheet.getCell(addr);
        dstCell.value = { formula: cleanFormula, result: sanitizeXmlString(srcCell.v) };
      }
    }

    // 4. Restore worksheet views (RTL + safe frozen panes + explicit topLeftCell)
    const rawViews = srcSheet['!views'] as SheetJsViewLike[] | undefined;
    let frozenY = 0;
    if (Array.isArray(rawViews) && rawViews.length > 0) {
      const v = rawViews[0];
      const xSplit = Math.max(0, Math.floor(v.xSplit || 0));
      const ySplit = Math.max(0, Math.floor(v.ySplit || 0));
      frozenY = ySplit;
      const isFrozen = v.state === 'frozen' && (xSplit > 0 || ySplit > 0);
      const anchor = `${colIndexToLetter(xSplit)}${ySplit + 1}`;
      dstSheet.views = [
        isFrozen
          ? {
              rightToLeft: v.rightToLeft !== false,
              state: 'frozen',
              xSplit,
              ySplit,
              topLeftCell: anchor,
              activeCell: anchor,
              showGridLines: true,
            }
          : {
              rightToLeft: v.rightToLeft !== false,
              state: 'normal',
              showGridLines: true,
            },
      ];
    } else {
      dstSheet.views = [
        {
          rightToLeft: true,
          state: 'normal',
          showGridLines: true,
        },
      ];
    }

    // 4b. Restore AutoFilter range strictly without overlapping any merged cells
    const rawAutoFilter = srcSheet['!autofilter'] as { ref?: string } | undefined;
    dstSheet.autoFilter = undefined;
    if (rawAutoFilter && typeof rawAutoFilter.ref === 'string' && rawAutoFilter.ref.trim()) {
      const afParsed = parseA1Range(rawAutoFilter.ref);
      if (afParsed) {
        const overlapsAny = acceptedMerges.some((mr) => rangesOverlap(afParsed, mr));
        if (!overlapsAny) {
          dstSheet.autoFilter = formatA1Range(afParsed);
        } else {
          // Fall back safely to the single header row if data region contains merged subtotal/note rows
          const headerOnly: ParsedRange = {
            c1: afParsed.c1,
            r1: afParsed.r1,
            c2: afParsed.c2,
            r2: afParsed.r1,
          };
          if (!acceptedMerges.some((mr) => rangesOverlap(headerOnly, mr))) {
            dstSheet.autoFilter = formatA1Range(headerOnly);
          }
        }
      }
    }

    // 5. Clean A4 print setup (fit all columns onto 1 page wide, repeat headers on multi-page prints)
    const effectiveCols = Math.max(declaredColCount, dstSheet.columnCount || 0);
    dstSheet.pageSetup = {
      paperSize: 9, // A4
      orientation: effectiveCols >= 7 ? 'landscape' : 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      horizontalCentered: true,
      margins: {
        left: 0.3,
        right: 0.3,
        top: 0.4,
        bottom: 0.5,
        header: 0.2,
        footer: 0.25,
      },
      ...(frozenY > 0 ? { printTitlesRow: `1:${frozenY}` } : {}),
    };
  }

  await protectExcelJsWorkbookCopyright(ejWb, ownerSignature, extraColCounts);
  const protectedOut = await ejWb.xlsx.writeBuffer();
  return protectedOut as ArrayBuffer;
}
