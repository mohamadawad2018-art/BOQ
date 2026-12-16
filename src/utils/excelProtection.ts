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

    // Preserve explicit column widths before applying unlocked column defaults
    const savedWidths = new Map<number, number>();
    for (let c = 1; c <= maxCol; c++) {
      const w = ws.getColumn(c).width;
      if (typeof w === 'number' && Number.isFinite(w) && w > 0) {
        savedWidths.set(c, w);
      }
    }

    for (let c = 1; c <= maxCol; c++) {
      const col = ws.getColumn(c);
      col.protection = { locked: false };
      const origWidth = savedWidths.get(c);
      if (origWidth !== undefined) {
        col.width = origWidth;
      }
    }

    // Unlock every regular cell; lock & hide every cell on copyright rows (including merged cells)
    for (let r = 1; r <= maxRow; r++) {
      const row = ws.getRow(r);
      const isCopyrightRow = copyrightRows.has(r);
      if (isCopyrightRow) {
        row.protection = { locked: true, hidden: true };
      }
      for (let c = 1; c <= maxCol; c++) {
        const cell = row.getCell(c);
        cell.protection = isCopyrightRow
          ? { locked: true, hidden: true }
          : { locked: false, hidden: false };
      }
    }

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

/**
 * Converts a styled SheetJS (xlsx-js-style) workbook into an .xlsx buffer
 * with real OOXML cell-level & sheet-level protection on copyright rows
 * while preserving styles, merges, formulas, RTL/LTR views, column widths,
 * and row heights.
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

  // Restore worksheet views (RTL/LTR + frozen panes) and track explicit column counts
  const extraColCounts = new Map<string, number>();
  for (const sheetName of wb.SheetNames) {
    const srcSheet = wb.Sheets[sheetName];
    const dstSheet = ejWb.getWorksheet(sheetName);
    if (!srcSheet || !dstSheet) continue;

    const cols = srcSheet['!cols'];
    if (Array.isArray(cols) && cols.length > 0) {
      extraColCounts.set(sheetName, cols.length);
    }

    const rawViews = srcSheet['!views'] as SheetJsViewLike[] | undefined;
    if (Array.isArray(rawViews) && rawViews.length > 0) {
      const v = rawViews[0];
      const isFrozen = v.state === 'frozen' && ((v.xSplit || 0) > 0 || (v.ySplit || 0) > 0);
      dstSheet.views = [
        isFrozen
          ? {
              rightToLeft: Boolean(v.rightToLeft),
              state: 'frozen',
              xSplit: v.xSplit || 0,
              ySplit: v.ySplit || 0,
            }
          : {
              rightToLeft: Boolean(v.rightToLeft),
              state: 'normal',
            },
      ];
    }
  }

  await protectExcelJsWorkbookCopyright(ejWb, ownerSignature, extraColCounts);
  const protectedOut = await ejWb.xlsx.writeBuffer();
  return protectedOut as ArrayBuffer;
}
