import ExcelJS from 'exceljs';
import type XLSX from 'xlsx-js-style';
import { DEFAULT_OWNER_SIGNATURE } from '../services/firebaseService';

const COPYRIGHT_MARKERS = ['حقوق الملكية والبرمجة', 'جميع الحقوق محفوظة', 'حقوق الملكية'];

const SHEET_PROTECTION_OPTIONS = {
  selectLockedCells: false,
  selectUnlockedCells: true,
  formatCells: true,
  formatColumns: true,
  formatRows: true,
  insertColumns: true,
  insertRows: true,
  insertHyperlinks: true,
  deleteColumns: false,
  deleteRows: false,
  sort: true,
  autoFilter: true,
  pivotTables: true,
  objects: false,
  scenarios: false,
};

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

function generateEphemeralProtectionKey(): string {
  const bytes = new Uint8Array(24);
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function extractCellPlainText(value: ExcelJS.CellValue): string {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object') return '';
  if ('richText' in value && Array.isArray(value.richText)) {
    return value.richText.map((part) => part.text || '').join('');
  }
  if ('result' in value && typeof value.result === 'string') {
    return value.result;
  }
  if ('text' in value && typeof value.text === 'string') {
    return value.text;
  }
  return '';
}

function containsCopyrightText(text: string, cleanSignature: string): boolean {
  const normalized = text.trim();
  if (!normalized) return false;
  if (cleanSignature && normalized.includes(cleanSignature)) return true;
  return COPYRIGHT_MARKERS.some((marker) => normalized.includes(marker));
}

function escapeHeaderFooterText(text: string): string {
  return text.replace(/&/g, '&&');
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
 * Unlocks all regular data cells in every worksheet of an ExcelJS workbook,
 * strictly locks (and hides in the formula bar) every row containing the
 * copyright/ownership signature, stamps the print footer, and applies
 * SHA-512 sheet protection using an ephemeral high-entropy per-export key.
 *
 * Users can still edit quantities, prices, notes, and formatting freely,
 * but cannot select, edit, clear, or delete the copyright notice.
 */
export async function protectExcelJsWorkbookCopyright(
  workbook: ExcelJS.Workbook,
  ownerSignature: string = DEFAULT_OWNER_SIGNATURE,
  extraColCounts?: Map<string, number>
): Promise<void> {
  const cleanSignature = ownerSignature.trim() || DEFAULT_OWNER_SIGNATURE;
  const footerText = `&C&"Arial,Bold"&8&K64748B${escapeHeaderFooterText(
    `حقوق الملكية والبرمجة: ${cleanSignature}`
  )}`;

  workbook.creator = cleanSignature;
  workbook.company = cleanSignature;
  if (!workbook.description) {
    workbook.description = `تم الإنشاء عبر تطبيق حصر الكميات الهندسي — ${cleanSignature}`;
  }

  const ephemeralKey = generateEphemeralProtectionKey();
  let cachedProtection: ExcelJS.WorksheetProtection | null = null;

  for (const ws of workbook.worksheets) {
    const copyrightRows = new Set<number>();
    ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      row.eachCell({ includeEmpty: false }, (cell) => {
        if (containsCopyrightText(extractCellPlainText(cell.value), cleanSignature)) {
          copyrightRows.add(rowNumber);
        }
      });
    });

    // Stamp read-only print footer on every page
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

    // Snapshot explicit column widths and row heights so ExcelJS protection mutations never drop them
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

    // Unlock columns carefully without clobbering existing cell/column style references
    for (let c = 1; c <= maxCol; c++) {
      const col = ws.getColumn(c);
      col.protection = { locked: false };
    }

    // Unlock every regular master cell; lock & hide every cell on copyright rows.
    // Cloning cell.style prevents ExcelJS shared-style mutation from wiping fills/borders/fonts.
    for (let r = 1; r <= maxRow; r++) {
      const row = ws.getRow(r);
      const isCopyrightRow = copyrightRows.has(r);
      const targetProtection = isCopyrightRow
        ? { locked: true, hidden: true }
        : { locked: false, hidden: false };

      if (isCopyrightRow) {
        row.protection = { locked: true, hidden: true };
      }

      for (let c = 1; c <= maxCol; c++) {
        const cell = row.getCell(c);
        if (cell.isMerged && cell.address !== cell.master.address) {
          continue;
        }
        cell.style = {
          ...(cell.style || {}),
          protection: { ...targetProtection },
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

    // Compute the SHA-512 password hash once per workbook export (fast on mobile)
    // and apply the same high-entropy protection record to every worksheet.
    const wsWithProtection = ws as ExcelJS.Worksheet & {
      sheetProtection?: ExcelJS.WorksheetProtection;
    };
    if (!cachedProtection) {
      await ws.protect(ephemeralKey, {
        ...SHEET_PROTECTION_OPTIONS,
        spinCount: 4000,
      });
      cachedProtection = wsWithProtection.sheetProtection
        ? { ...wsWithProtection.sheetProtection }
        : null;
    } else {
      await ws.protect('', SHEET_PROTECTION_OPTIONS);
      wsWithProtection.sheetProtection = { ...cachedProtection };
    }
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
 * Converts a styled SheetJS (xlsx-js-style) workbook into an .xlsx buffer
 * with real OOXML cell-level & sheet-level protection on copyright rows
 * while faithfully preserving styles, merges, formulas + cached results,
 * RTL/LTR views, column widths, row heights, and A4 print page setup.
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
          dstSheet.getColumn(idx + 1).width = Math.max(8, Math.round((wch + 2.2) * 10) / 10);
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
      if (typeof srcCell.v === 'number' && Number.isFinite(srcCell.v)) {
        const dstCell = dstSheet.getCell(addr);
        dstCell.value = { formula: srcCell.f, result: srcCell.v };
      } else if (typeof srcCell.v === 'string') {
        const dstCell = dstSheet.getCell(addr);
        dstCell.value = { formula: srcCell.f, result: srcCell.v };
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
