import XLSX from 'xlsx-js-style';
import { Block, BOQQuantities, Floor, Project } from '../types/boq';
import {
  buildBlockWorksDescription,
  calculateBlockGeneralWorks,
  calculateBlockSummary,
  calculateQuickMeasureBOQ,
  calculateSpace,
  collectProjectCustomColumns,
  createEmptyBOQ,
  formatNum,
  getTotalRoofWaterproofingArea,
  isBathroomSpaceType,
  resolveEffectiveSubRooms,
  round2,
  safeNum,
  STANDARD_BOQ_COLUMNS,
  sumBOQs,
} from '../utils/calculations';
import { buildDetailedBOQGroups } from '../utils/detailedBoqExport';
import { getItemKindLabel } from '../utils/quickMeasure';
import {
  type DownloadOfflineResult,
  downloadXlsxBufferOffline,
  sanitizeDownloadFilename,
} from '../utils/mobileDownload';
import { writeProtectedSheetJsWorkbook } from '../utils/excelProtection';
import { clampWastagePercent } from './wastageService';

export interface ExcelWastageExportOptions {
  includeWastage?: boolean;
  wastagePercentages?: Record<string, number>;
}

function getExportWastagePct(key: string, opts?: ExcelWastageExportOptions): number {
  if (!opts?.includeWastage || !opts.wastagePercentages) return 0;
  const val = Number(opts.wastagePercentages[key]);
  return Number.isFinite(val) && val > 0 ? clampWastagePercent(val) : 0;
}

const WASTAGE_PCT_CELL_STYLE = (zebra: boolean, active: boolean): CellStyle => ({
  font: {
    name: FONT_NAME,
    sz: 10,
    bold: active,
    color: { rgb: active ? 'B45309' : '64748B' },
  },
  fill: { patternType: 'solid', fgColor: { rgb: active ? 'FFFBEB' : zebra ? 'F8FAFC' : 'FFFFFF' } },
  alignment: { horizontal: 'center', vertical: 'center' },
  border: THIN_BORDER,
  numFmt: '0.##"%"',
});
import { formatFloorMatchLabel, getFloorHeight } from '../utils/cadGeometry';
import {
  computeAutoLayoutBoqDetails,
  getPlacedSpaceRatioMap,
  isAutoLayoutActiveInBoq,
} from '../utils/wallMergeEngine';
import {
  CAD_CONCRETE_COLUMNS_KEY,
  computeCadFloorQuantities,
  isCadPlanActiveInBoq,
} from '../utils/cadBoq';

type CellStyle = Record<string, unknown>;

interface StyledCell {
  v?: string | number;
  f?: string;
  t?: 's' | 'n' | 'b';
  s?: CellStyle;
}

function buildAreaPerimeterExcelNote(calc: ReturnType<typeof calculateSpace>): string {
  const m = calc.metrics;
  if (!m?.isAreaPerimeter) return '';
  const mult = calc.multiplier;
  const parts: string[] = [
    `نمط مساحة ومحيط: ${formatNum(m.areaM2)} م² · محيط رئيسي ${formatNum(m.mainPerimeterM)} م.ط`,
  ];
  if (m.subEffectivePerimeterM > 0) {
    parts.push(
      `محيط فرعي ${formatNum(m.subEffectivePerimeterM)} م.ط${
        m.subFacesFactor === 2 ? ' (وجهين)' : ''
      } (ع ${formatNum(m.subWallHeightM)} م)`
    );
  }
  if (m.hasFalseCeiling) {
    parts.push(
      `سقف مستعار 60×60 (سقوط ${formatNum(m.ceilingDropM)} م · صافي ${formatNum(m.clearMainHeightM)} م · ≈ ${m.estimatedCeilingTiles60 * mult} بلاطة)`
    );
  }
  if (m.totalWallGross > 0) {
    const mainLine = `رئيسي (${formatNum(m.mainPerimeterM)}×${formatNum(m.mainFinishHeightM)}) = ${formatNum(m.mainWallNet * mult)} م²`;
    const subLine =
      m.subEffectivePerimeterM > 0
        ? ` | فرعي (${formatNum(m.subEffectivePerimeterM)}×${formatNum(m.subWallHeightM)}) = ${formatNum(m.subWallNet * mult)} م²`
        : '';
    parts.push(`${mainLine}${subLine} | الصافي = ${formatNum(m.totalWallNet * mult)} م²`);
  }
  return parts.join(' | ');
}

function colLetter(colIdxZeroBased: number): string {
  let n = colIdxZeroBased + 1;
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

const FONT_NAME = 'Arial';

const THIN_BORDER = {
  top: { style: 'thin', color: { rgb: 'CBD5E1' } },
  bottom: { style: 'thin', color: { rgb: 'CBD5E1' } },
  left: { style: 'thin', color: { rgb: 'CBD5E1' } },
  right: { style: 'thin', color: { rgb: 'CBD5E1' } },
};

const HEADER_BORDER = {
  top: { style: 'medium', color: { rgb: '064E3B' } },
  bottom: { style: 'medium', color: { rgb: '064E3B' } },
  left: { style: 'thin', color: { rgb: '334155' } },
  right: { style: 'thin', color: { rgb: '334155' } },
};

const SUBTOTAL_BORDER = {
  top: { style: 'thin', color: { rgb: '059669' } },
  bottom: { style: 'medium', color: { rgb: '059669' } },
  left: { style: 'thin', color: { rgb: 'A7F3D0' } },
  right: { style: 'thin', color: { rgb: 'A7F3D0' } },
};

const GRAND_BORDER = {
  top: { style: 'medium', color: { rgb: '10B981' } },
  bottom: { style: 'medium', color: { rgb: '10B981' } },
  left: { style: 'thin', color: { rgb: '334155' } },
  right: { style: 'thin', color: { rgb: '334155' } },
};

const STYLES = {
  titleBanner: {
    font: { name: FONT_NAME, sz: 14, bold: true, color: { rgb: 'FFFFFF' } },
    fill: { patternType: 'solid', fgColor: { rgb: '0F172A' } },
    alignment: { horizontal: 'right', vertical: 'center', wrapText: true, readingOrder: 2 },
    border: GRAND_BORDER,
  },
  metaLabel: {
    font: { name: FONT_NAME, sz: 10, bold: true, color: { rgb: '065F46' } },
    fill: { patternType: 'solid', fgColor: { rgb: 'ECFDF5' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true, readingOrder: 2 },
    border: THIN_BORDER,
  },
  metaValue: {
    font: { name: FONT_NAME, sz: 10, bold: false, color: { rgb: '0F172A' } },
    fill: { patternType: 'solid', fgColor: { rgb: 'F8FAFC' } },
    alignment: { horizontal: 'right', vertical: 'center', wrapText: true, readingOrder: 2 },
    border: THIN_BORDER,
  },
  tableHeader: {
    font: { name: FONT_NAME, sz: 10, bold: true, color: { rgb: 'FFFFFF' } },
    fill: { patternType: 'solid', fgColor: { rgb: '0F172A' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true, readingOrder: 2 },
    border: HEADER_BORDER,
  },
  tableHeaderHighlight: {
    font: { name: FONT_NAME, sz: 10, bold: true, color: { rgb: 'FFFFFF' } },
    fill: { patternType: 'solid', fgColor: { rgb: '065F46' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true, readingOrder: 2 },
    border: HEADER_BORDER,
  },
  unitsHeader: {
    font: { name: FONT_NAME, sz: 9, bold: true, color: { rgb: '0E7490' } },
    fill: { patternType: 'solid', fgColor: { rgb: 'ECFEFF' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true, readingOrder: 2 },
    border: THIN_BORDER,
  },
  textCell: (zebra: boolean) => ({
    font: { name: FONT_NAME, sz: 10, bold: false, color: { rgb: '0F172A' } },
    fill: { patternType: 'solid', fgColor: { rgb: zebra ? 'F8FAFC' : 'FFFFFF' } },
    alignment: { horizontal: 'right', vertical: 'center', wrapText: true, readingOrder: 2 },
    border: THIN_BORDER,
  }),
  blockNameCell: (zebra: boolean) => ({
    font: { name: FONT_NAME, sz: 10, bold: true, color: { rgb: '1E293B' } },
    fill: { patternType: 'solid', fgColor: { rgb: zebra ? 'F1F5F9' : 'F8FAFC' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true, readingOrder: 2 },
    border: THIN_BORDER,
  }),
  dimCell: (zebra: boolean) => ({
    font: { name: FONT_NAME, sz: 10, bold: false, color: { rgb: '334155' } },
    fill: { patternType: 'solid', fgColor: { rgb: zebra ? 'F8FAFC' : 'FFFFFF' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    border: THIN_BORDER,
    numFmt: '#,##0.##;-#,##0.##;"-"',
  }),
  dimTextCell: (zebra: boolean) => ({
    font: { name: FONT_NAME, sz: 9.5, bold: false, color: { rgb: '334155' } },
    fill: { patternType: 'solid', fgColor: { rgb: zebra ? 'F8FAFC' : 'FFFFFF' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true, readingOrder: 2 },
    border: THIN_BORDER,
  }),
  qtyCell: (zebra: boolean, nonZero: boolean) => ({
    font: {
      name: FONT_NAME,
      sz: 10,
      bold: nonZero,
      color: { rgb: nonZero ? '0F172A' : '94A3B8' },
    },
    fill: { patternType: 'solid', fgColor: { rgb: zebra ? 'F8FAFC' : 'FFFFFF' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    border: THIN_BORDER,
    numFmt: '#,##0.##;-#,##0.##;"-"',
  }),
  currencyCell: (zebra: boolean, nonZero: boolean) => ({
    font: {
      name: FONT_NAME,
      sz: 10,
      bold: nonZero,
      color: { rgb: nonZero ? '0F172A' : '94A3B8' },
    },
    fill: { patternType: 'solid', fgColor: { rgb: zebra ? 'F8FAFC' : 'FFFFFF' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    border: THIN_BORDER,
    numFmt: '#,##0.00;-#,##0.00;"-"',
  }),
  summaryTotalCol: (zebra: boolean) => ({
    font: { name: FONT_NAME, sz: 10, bold: true, color: { rgb: '065F46' } },
    fill: { patternType: 'solid', fgColor: { rgb: zebra ? 'D1FAE5' : 'ECFDF5' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    border: THIN_BORDER,
    numFmt: '#,##0.##;-#,##0.##;"-"',
  }),
  summaryCurrencyCol: (zebra: boolean) => ({
    font: { name: FONT_NAME, sz: 10, bold: true, color: { rgb: '065F46' } },
    fill: { patternType: 'solid', fgColor: { rgb: zebra ? 'D1FAE5' : 'ECFDF5' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    border: THIN_BORDER,
    numFmt: '#,##0.00;-#,##0.00;"-"',
  }),
  drawingRowText: {
    font: { name: FONT_NAME, sz: 9.5, bold: true, color: { rgb: '0F766E' } },
    fill: { patternType: 'solid', fgColor: { rgb: 'F0FDFA' } },
    alignment: { horizontal: 'right', vertical: 'center', wrapText: true, readingOrder: 2 },
    border: THIN_BORDER,
  },
  drawingRowQty: (nonZero: boolean) => ({
    font: {
      name: FONT_NAME,
      sz: 10,
      bold: nonZero,
      color: { rgb: nonZero ? '0F766E' : '94A3B8' },
    },
    fill: { patternType: 'solid', fgColor: { rgb: 'F0FDFA' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    border: THIN_BORDER,
    numFmt: '#,##0.##;-#,##0.##;"-"',
  }),
  subtotalLabel: {
    font: { name: FONT_NAME, sz: 10, bold: true, color: { rgb: '065F46' } },
    fill: { patternType: 'solid', fgColor: { rgb: 'D1FAE5' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true, readingOrder: 2 },
    border: SUBTOTAL_BORDER,
  },
  subtotalFormula: {
    font: { name: FONT_NAME, sz: 10, bold: true, color: { rgb: '065F46' } },
    fill: { patternType: 'solid', fgColor: { rgb: 'D1FAE5' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    border: SUBTOTAL_BORDER,
    numFmt: '#,##0.##;-#,##0.##;"-"',
  },
  subtotalCurrencyFormula: {
    font: { name: FONT_NAME, sz: 10, bold: true, color: { rgb: '065F46' } },
    fill: { patternType: 'solid', fgColor: { rgb: 'D1FAE5' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    border: SUBTOTAL_BORDER,
    numFmt: '#,##0.00;-#,##0.00;"-"',
  },
  noteLabel: {
    font: { name: FONT_NAME, sz: 10, bold: true, color: { rgb: '0E7490' } },
    fill: { patternType: 'solid', fgColor: { rgb: 'ECFEFF' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true, readingOrder: 2 },
    border: THIN_BORDER,
  },
  noteContent: {
    font: { name: FONT_NAME, sz: 10, bold: false, color: { rgb: '1E293B' } },
    fill: { patternType: 'solid', fgColor: { rgb: 'F8FAFC' } },
    alignment: { horizontal: 'right', vertical: 'center', wrapText: true, readingOrder: 2 },
    border: THIN_BORDER,
  },
  grandTotalLabel: {
    font: { name: FONT_NAME, sz: 11, bold: true, color: { rgb: 'FFFFFF' } },
    fill: { patternType: 'solid', fgColor: { rgb: '0F172A' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true, readingOrder: 2 },
    border: GRAND_BORDER,
  },
  grandTotalFormula: {
    font: { name: FONT_NAME, sz: 11, bold: true, color: { rgb: '34D399' } },
    fill: { patternType: 'solid', fgColor: { rgb: '0F172A' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    border: GRAND_BORDER,
    numFmt: '#,##0.##;-#,##0.##;"-"',
  },
  grandTotalCurrencyFormula: {
    font: { name: FONT_NAME, sz: 11, bold: true, color: { rgb: '34D399' } },
    fill: { patternType: 'solid', fgColor: { rgb: '0F172A' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    border: GRAND_BORDER,
    numFmt: '#,##0.00;-#,##0.00;"-"',
  },
};

function sanitizeXmlText(v: string): string {
  return String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '');
}

function strCell(v: string, s: CellStyle): StyledCell {
  return { v: sanitizeXmlText(v), t: 's', s };
}

function numCell(v: number, s: CellStyle): StyledCell {
  return { v: Number.isFinite(v) ? v : 0, t: 'n', s };
}

function formulaCell(f: string, s: CellStyle, v = 0): StyledCell {
  const cleanFormula = sanitizeXmlText(f).trim().replace(/^=+/, '');
  return { f: cleanFormula || '0', v: Number.isFinite(v) ? v : 0, t: 'n', s };
}

function estimateRowHeight(texts: string[], colChars: number, minHeight = 28): number {
  const effectiveChars = Math.max(8, Math.floor(colChars * 0.68));
  let maxLines = 1;
  for (const t of texts) {
    if (!t) continue;
    const explicitLines = String(t).split('\n');
    let count = 0;
    for (const line of explicitLines) {
      count += Math.max(1, Math.ceil(line.length / effectiveChars));
    }
    if (count > maxLines) maxLines = count;
  }
  return Math.max(minHeight, Math.min(320, maxLines * 20 + 14));
}

function estimateHeaderRowHeight(
  headers: string[],
  colWidths: number[],
  minHeight = 44
): number {
  let maxH = minHeight;
  for (let i = 0; i < headers.length; i++) {
    const h = headers[i] || '';
    const w = colWidths[i] || 16;
    const est = estimateRowHeight([h], Math.max(10, w - 1), minHeight);
    if (est > maxH) maxH = est;
  }
  return Math.min(110, maxH);
}

function buildBlockSpaceMatrixRows(params: {
  block: Block;
  stdCols: typeof STANDARD_BOQ_COLUMNS;
  customCols: ReturnType<typeof collectProjectCustomColumns>;
  firstColMode: 'block' | 'floor';
  includeFloorInSpaceTitle: boolean;
  includeSubRoomsInNotes: boolean;
  ensureAtLeastOneRow: boolean;
  rows: StyledCell[][];
  heights: { hpt: number }[];
  totalsByKey: Map<string, number>;
}): void {
  const {
    block,
    stdCols,
    customCols,
    firstColMode,
    includeFloorInSpaceTitle,
    includeSubRoomsInNotes,
    ensureAtLeastOneRow,
    rows,
    heights,
    totalsByKey,
  } = params;

  const addTotal = (key: string, val: number) => {
    if (val > 0) totalsByKey.set(key, round2((totalsByKey.get(key) || 0) + val));
  };

  let rowCounter = 0;
  for (const floor of block.floors) {
    const autoActive = isAutoLayoutActiveInBoq(floor);
    const autoDetails = autoActive ? computeAutoLayoutBoqDetails(block.name, floor) : null;
    const placedRatios = autoDetails ? getPlacedSpaceRatioMap(autoDetails.solved) : null;

    for (const space of floor.spaces) {
      const zebra = rowCounter % 2 === 1;
      rowCounter++;

      const calc = calculateSpace(space);
      const isAp = Boolean(calc.metrics?.isAreaPerimeter);
      const placedRatio = placedRatios?.get(space.id) ?? 0;
      const keepMasonryRatio = Math.max(0, 1 - placedRatio);
      const masonryReplaced =
        placedRatio > 0 &&
        (calc.boq.block10 > 0 || calc.boq.block15 > 0 || calc.boq.block20 > 0);

      const multSuffix = calc.multiplier > 1 ? ` (×${calc.multiplier})` : '';
      const subSuffix = isAp
        ? `\n[مساحة ${formatNum(calc.metrics!.areaM2)} م²]`
        : includeSubRoomsInNotes && isBathroomSpaceType(space.spaceType)
          ? `\n[${space.subRooms.length} فراغات فرعية]`
          : '';
      const spaceTitle = includeFloorInSpaceTitle
        ? `${floor.name} - ${space.name}${multSuffix}${subSuffix}`
        : `${space.name}${multSuffix}${subSuffix}`;

      const row: StyledCell[] = [
        strCell(firstColMode === 'block' ? block.name : floor.name, STYLES.blockNameCell(zebra)),
        strCell(spaceTitle, STYLES.textCell(zebra)),
        isAp
          ? strCell(`${formatNum(calc.metrics!.areaM2)} م²`, STYLES.dimTextCell(zebra))
          : numCell(round2(safeNum(space.length)), STYLES.dimCell(zebra)),
        isAp
          ? strCell(`${formatNum(calc.metrics!.mainPerimeterM)} م.ط`, STYLES.dimTextCell(zebra))
          : numCell(round2(safeNum(space.width)), STYLES.dimCell(zebra)),
        numCell(round2(safeNum(space.height)), STYLES.dimCell(zebra)),
      ];

      for (const col of stdCols) {
        let rawVal = calc.boq[col.key];
        if (
          placedRatio > 0 &&
          (col.key === 'block10' || col.key === 'block15' || col.key === 'block20')
        ) {
          rawVal *= keepMasonryRatio;
        }
        const val = round2(rawVal);
        const cleanVal = val > 0 ? val : 0;
        addTotal(col.key, cleanVal);
        row.push(numCell(cleanVal, STYLES.qtyCell(zebra, cleanVal > 0)));
      }
      for (const c of customCols) {
        const val = round2(calc.boq.custom[c.key] || 0);
        const cleanVal = val > 0 ? val : 0;
        addTotal(c.key, cleanVal);
        row.push(numCell(cleanVal, STYLES.qtyCell(zebra, cleanVal > 0)));
      }

      const noteParts: string[] = [];
      if (space.note?.trim()) noteParts.push(space.note.trim());
      if (calc.multiplier > 1) {
        noteParts.push(`عدد الفراغات المتماثلة: ${calc.multiplier}`);
      }
      if (isAp) {
        const apNote = buildAreaPerimeterExcelNote(calc);
        if (apNote) noteParts.push(apNote);
      } else if (
        includeSubRoomsInNotes &&
        isBathroomSpaceType(space.spaceType) &&
        space.subRooms.length > 0
      ) {
        const resolved = resolveEffectiveSubRooms(space.subRooms);
        const dimsStr = resolved
          .map((sr) => `${sr.label}: ${sr.length}×${sr.width}×${sr.height}م`)
          .join(' | ');
        noteParts.push(`فراغات فرعية (${resolved.length}): ${dimsStr}`);
      }
      const doorNotes = (space.doors || [])
        .map((d, idx) => ((d.note || '').trim() ? `باب ${idx + 1}: ${(d.note || '').trim()}` : ''))
        .filter(Boolean);
      if (doorNotes.length > 0) {
        noteParts.push(`ملاحظات الأبواب: ${doorNotes.join(' | ')}`);
      }
      const winNotes = (space.windows || [])
        .map((w, idx) => {
          const wn = (w.note || '').trim();
          if (w.type === 'iron_grille') {
            const gArea =
              w.ironGrilleAreaM2 !== undefined
                ? safeNum(w.ironGrilleAreaM2)
                : safeNum(w.width) * safeNum(w.height) * safeNum(w.count);
            const wg =
              gArea > 0
                ? `${formatNum(gArea)} م² × 16 = ${formatNum(gArea * 16 * calc.multiplier)} كغ`
                : '';
            const combined = [wg, wn].filter(Boolean).join(' - ');
            return combined ? `حماية نوافذ ${idx + 1}: ${combined}` : '';
          }
          if (w.type === 'maint_iron_grille') {
            const mArea = safeNum(w.width) * safeNum(w.height) * safeNum(w.count);
            const wg =
              mArea > 0
                ? `${formatNum(safeNum(w.width))}×${formatNum(safeNum(w.height))}×${formatNum(safeNum(w.count))} = ${formatNum(mArea * calc.multiplier)} م²`
                : '';
            const combined = [wg, wn].filter(Boolean).join(' - ');
            return combined ? `صيانة حماية ${idx + 1}: ${combined}` : '';
          }
          const wg =
            w.type === 'aluminum' && safeNum(w.ironGrilleAreaM2) > 0
              ? `حماية نوافذ ${formatNum(safeNum(w.ironGrilleAreaM2))} م² × 16 = ${formatNum(
                  safeNum(w.ironGrilleAreaM2) * 16 * calc.multiplier
                )} كغ`
              : '';
          const combined = [wg, wn].filter(Boolean).join(' - ');
          return combined ? `شباك ${idx + 1}: ${combined}` : '';
        })
        .filter(Boolean);
      if (winNotes.length > 0) {
        noteParts.push(`ملاحظات الشبابيك: ${winNotes.join(' | ')}`);
      }
      if (masonryReplaced) {
        noteParts.push('كميات البلوك مُرحّلة إلى صف «مخطط تلقائي مدمج» بعد توحيد الجدران المشتركة');
      }
      const finalNote = noteParts.join('\n');
      row.push(strCell(finalNote, STYLES.textCell(zebra)));

      rows.push(row);
      heights.push({
        hpt: Math.max(
          estimateRowHeight([spaceTitle], 32, 30),
          estimateRowHeight([finalNote], 42, 30)
        ),
      });
    }

    // Emit dedicated Auto-Layout merged masonry row OR Mini-CAD plan row (mirrors calculateBlockSummary)
    if (autoDetails) {
      const stdVals: Record<string, number> = {
        block10: round2(autoDetails.block10),
        block15: round2(autoDetails.block15),
        block20: round2(autoDetails.block20),
      };
      const customVals: Record<string, number> = {};
      for (const cb of autoDetails.customBlocks) {
        if (cb.qty > 0) customVals[cb.key] = round2((customVals[cb.key] || 0) + cb.qty);
      }
      const hasAnyAuto =
        stdCols.some((c) => (stdVals[c.key] || 0) > 0) ||
        customCols.some((c) => (customVals[c.key] || 0) > 0);
      if (hasAnyAuto) {
        rowCounter++;
        const deletedWalls = autoDetails.solved.walls.filter((w) => w.isDeleted).length;
        const autoNote = [
          `جدران مدمجة بعد توحيد المشترك وخصم الفتحات (وفر دمج: ${round2(
            autoDetails.solved.boq.afterMerge.savedLinear
          )} م.ط)`,
          deletedWalls > 0 ? `تم استبعاد ${deletedWalls} جدار محذوف/مفتوح في الرسم` : '',
        ]
          .filter(Boolean)
          .join(' | ');
        const autoRow: StyledCell[] = [
          strCell(firstColMode === 'block' ? block.name : floor.name, STYLES.blockNameCell(false)),
          strCell(
            includeFloorInSpaceTitle
              ? `${floor.name} — مخطط تلقائي مدمج (بلوك)`
              : 'مخطط تلقائي مدمج (بلوك)',
            STYLES.drawingRowText
          ),
          strCell('-', STYLES.dimTextCell(false)),
          strCell('-', STYLES.dimTextCell(false)),
          numCell(round2(getFloorHeight(floor)), STYLES.dimCell(false)),
        ];
        for (const col of stdCols) {
          const val = stdVals[col.key] || 0;
          addTotal(col.key, val);
          autoRow.push(numCell(val, STYLES.drawingRowQty(val > 0)));
        }
        for (const c of customCols) {
          const val = customVals[c.key] || 0;
          addTotal(c.key, val);
          autoRow.push(numCell(val, STYLES.drawingRowQty(val > 0)));
        }
        autoRow.push(strCell(autoNote, STYLES.drawingRowText));
        rows.push(autoRow);
        heights.push({ hpt: estimateRowHeight([autoNote], 34, 28) });
      }
    } else if (isCadPlanActiveInBoq(floor)) {
      const cad = computeCadFloorQuantities(block.name, floor);
      const cadStd: Record<string, number> = {
        block10: round2(cad.block10),
        block15: round2(cad.block15),
        block20: round2(cad.block20),
        plaster: round2(cad.plaster),
        wallPaint: round2(cad.wallPaint),
        windowsAluminum: round2(cad.windowsAluminum),
        windowsIron: round2(cad.windowsIron),
        doorsWood: round2(cad.doorsWood),
        doorsAluminum: round2(cad.doorsAluminum),
        doorsIronSingle: round2(cad.doorsIronSingle),
        doorsIronDouble: round2(cad.doorsIronDouble),
      };
      const cadCustom: Record<string, number> =
        cad.concreteColumnsM3 > 0 ? { [CAD_CONCRETE_COLUMNS_KEY]: round2(cad.concreteColumnsM3) } : {};
      const hasAnyCad =
        stdCols.some((c) => (cadStd[c.key] || 0) > 0) ||
        customCols.some((c) => (cadCustom[c.key] || 0) > 0);
      if (hasAnyCad) {
        rowCounter++;
        const cadNote = `كميات مستخرجة من الرسم اليدوي (Mini-CAD): ${cad.wallCount} جدار · ${cad.columnCount} عمود · ${cad.openingCount} فتحة`;
        const cadRow: StyledCell[] = [
          strCell(firstColMode === 'block' ? block.name : floor.name, STYLES.blockNameCell(false)),
          strCell(
            includeFloorInSpaceTitle
              ? `${floor.name} — مخطط الرسم اليدوي (Mini-CAD)`
              : 'مخطط الرسم اليدوي (Mini-CAD)',
            STYLES.drawingRowText
          ),
          strCell('-', STYLES.dimTextCell(false)),
          strCell('-', STYLES.dimTextCell(false)),
          numCell(round2(getFloorHeight(floor)), STYLES.dimCell(false)),
        ];
        for (const col of stdCols) {
          const val = cadStd[col.key] || 0;
          addTotal(col.key, val);
          cadRow.push(numCell(val, STYLES.drawingRowQty(val > 0)));
        }
        for (const c of customCols) {
          const val = cadCustom[c.key] || 0;
          addTotal(c.key, val);
          cadRow.push(numCell(val, STYLES.drawingRowQty(val > 0)));
        }
        cadRow.push(strCell(cadNote, STYLES.drawingRowText));
        rows.push(cadRow);
        heights.push({ hpt: estimateRowHeight([cadNote], 34, 28) });
      }
    }
  }

  // Block General Works Row
  const gw = calculateBlockGeneralWorks(block);
  const hasGw =
    getTotalRoofWaterproofingArea(gw.boq) > 0 ||
    gw.boq.roofTiles > 0 ||
    gw.boq.tyrolean > 0 ||
    Object.keys(gw.boq.custom).length > 0;

  if (hasGw || (ensureAtLeastOneRow && rowCounter === 0)) {
    const zebra = rowCounter % 2 === 1;
    const gwNote =
      block.generalWorks.deductExteriorOpenings && gw.boq.tyrolean > 0
        ? 'الرشة التيرولية محسوبة بعد خصم الفتحات الخارجية'
        : '';
    const gwRow: StyledCell[] = [
      strCell(block.name || 'الكتلة', STYLES.blockNameCell(zebra)),
      strCell('الأعمال الكلية للكتلة', STYLES.textCell(zebra)),
      strCell('-', STYLES.dimTextCell(zebra)),
      strCell('-', STYLES.dimTextCell(zebra)),
      strCell('-', STYLES.dimTextCell(zebra)),
    ];
    for (const col of stdCols) {
      const val = round2(gw.boq[col.key]);
      const cleanVal = val > 0 ? val : 0;
      addTotal(col.key, cleanVal);
      gwRow.push(numCell(cleanVal, STYLES.qtyCell(zebra, cleanVal > 0)));
    }
    for (const c of customCols) {
      const val = round2(gw.boq.custom[c.key] || 0);
      const cleanVal = val > 0 ? val : 0;
      addTotal(c.key, cleanVal);
      gwRow.push(numCell(cleanVal, STYLES.qtyCell(zebra, cleanVal > 0)));
    }
    gwRow.push(strCell(gwNote, STYLES.textCell(zebra)));
    rows.push(gwRow);
    heights.push({ hpt: estimateRowHeight([gwNote], 34, 26) });
  }
}

function formatTodayDDMMYYYY(): string {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

function makeUniqueSheetName(raw: string, usedNames: Set<string>): string {
  const cleaned = sanitizeXmlText(raw || 'ورقة')
    .replace(/[:\\/?*[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const base = (cleaned || 'جدول الكلف').slice(0, 31).trim() || 'ورقة';
  if (!usedNames.has(base)) {
    usedNames.add(base);
    return base;
  }
  for (let i = 2; i < 200; i++) {
    const suffix = ` (${i})`;
    const candidate = `${base.slice(0, 31 - suffix.length).trim()}${suffix}`;
    if (!usedNames.has(candidate)) {
      usedNames.add(candidate);
      return candidate;
    }
  }
  const fallback = `كلف_${Date.now().toString().slice(-5)}`;
  usedNames.add(fallback);
  return fallback;
}

function formatApproxUnitNumFmt(unit: string): string {
  const safeUnit = (unit || '').replace(/"/g, '').trim();
  if (!safeUnit) return '#,##0.##;-#,##0.##;"0"';
  return `#,##0.##" ${safeUnit}";-#,##0.##" ${safeUnit}";"0 ${safeUnit}"`;
}

function formatApproxCurrencyNumFmt(currency: string): string {
  const code = (currency || 'USD').trim().toUpperCase();
  if (code === 'USD') return '$#,##0.00;-$#,##0.00;"$0"';
  if (code === 'EUR') return '€#,##0.00;-€#,##0.00;"€0"';
  const safeCode = (currency || 'USD').replace(/"/g, '').trim();
  return `#,##0.00" ${safeCode}";-#,##0.00" ${safeCode}";"0 ${safeCode}"`;
}

function formatArabicFloorsCount(count: number): string {
  if (count === 0) return 'بدون طوابق';
  if (count === 1) return 'طابق واحد';
  if (count === 2) return 'طابقان';
  if (count >= 3 && count <= 10) return `${count} طوابق`;
  return `${count} طابقاً`;
}

function formatArabicBlocksCount(count: number): string {
  if (count === 0) return 'بدون كتل مسجّلة';
  if (count === 1) return 'كتلة واحدة';
  if (count === 2) return 'كتلتان (2 بناء)';
  if (count >= 3 && count <= 10) return `${count} كتل/أبنية`;
  return `${count} كتلة/بناء`;
}

function buildSiteDescriptionText(blocks: Block[], quickMeasureBuildingName?: string): string {
  if (blocks.length === 0) {
    const qmName = (quickMeasureBuildingName || '').trim();
    return qmName
      ? `يضم الموقع: بناء واحد (${qmName}).`
      : 'يضم الموقع: بنود القياس الحر للمشروع.';
  }
  const countLabel = formatArabicBlocksCount(blocks.length);
  const perBlock = blocks
    .map((b, i) => `${(b.name || `بناء ${i + 1}`).trim()}: ${formatArabicFloorsCount(b.floors.length)}`)
    .join('، ');
  return `يضم الموقع: ${countLabel} وعدد الطوابق لكل بناء (${perBlock}).`;
}

function calculateFloorBOQ(block: Block, floor: Floor): BOQQuantities {
  const spaceBOQs: BOQQuantities[] = [];
  const autoActive = isAutoLayoutActiveInBoq(floor);
  const autoDetails = autoActive ? computeAutoLayoutBoqDetails(block.name, floor) : null;
  const placedRatios = autoDetails ? getPlacedSpaceRatioMap(autoDetails.solved) : null;

  for (const sp of floor.spaces) {
    const calc = calculateSpace(sp);
    const placedRatio = placedRatios?.get(sp.id) ?? 0;
    if (
      placedRatio > 0 &&
      (calc.boq.block10 > 0 || calc.boq.block15 > 0 || calc.boq.block20 > 0)
    ) {
      const keepRatio = Math.max(0, 1 - placedRatio);
      spaceBOQs.push({
        ...calc.boq,
        block10: calc.boq.block10 * keepRatio,
        block15: calc.boq.block15 * keepRatio,
        block20: calc.boq.block20 * keepRatio,
      });
    } else {
      spaceBOQs.push(calc.boq);
    }
  }

  if (autoDetails) {
    const autoBoq = createEmptyBOQ();
    autoBoq.block10 = autoDetails.block10;
    autoBoq.block15 = autoDetails.block15;
    autoBoq.block20 = autoDetails.block20;
    for (const cb of autoDetails.customBlocks) {
      if (cb.qty > 0) {
        autoBoq.custom[cb.key] = (autoBoq.custom[cb.key] || 0) + cb.qty;
      }
    }
    spaceBOQs.push(autoBoq);
  } else if (isCadPlanActiveInBoq(floor)) {
    const cad = computeCadFloorQuantities(block.name, floor);
    const cadBoq = createEmptyBOQ();
    cadBoq.block10 = cad.block10;
    cadBoq.block15 = cad.block15;
    cadBoq.block20 = cad.block20;
    cadBoq.plaster = cad.plaster;
    cadBoq.wallPaint = cad.wallPaint;
    cadBoq.windowsAluminum = cad.windowsAluminum;
    cadBoq.windowsIron = cad.windowsIron;
    cadBoq.doorsWood = cad.doorsWood;
    cadBoq.doorsAluminum = cad.doorsAluminum;
    cadBoq.doorsIronSingle = cad.doorsIronSingle;
    cadBoq.doorsIronDouble = cad.doorsIronDouble;
    if (cad.concreteColumnsM3 > 0) {
      cadBoq.custom[CAD_CONCRETE_COLUMNS_KEY] = cad.concreteColumnsM3;
    }
    spaceBOQs.push(cadBoq);
  }

  return sumBOQs(spaceBOQs);
}

interface ApproxCostEntry {
  buildingName: string;
  workType: 'إعادة تأهيل كامل' | 'إعادة تأهيل جزئي';
  itemKey: string;
  itemLabel: string;
  unit: string;
  qty: number;
  unitPrice: number;
}

function collectApproxEntriesFromBoq(params: {
  boq: BOQQuantities;
  buildingName: string;
  workType: 'إعادة تأهيل كامل' | 'إعادة تأهيل جزئي';
  customCols: ReturnType<typeof collectProjectCustomColumns>;
  unitPrices: Record<string, number>;
}): ApproxCostEntry[] {
  const { boq, buildingName, workType, customCols, unitPrices } = params;
  const list: ApproxCostEntry[] = [];

  for (const col of STANDARD_BOQ_COLUMNS) {
    const qty = round2(safeNum(boq[col.key]));
    if (qty <= 0) continue;
    const itemLabel = col.key === 'plaster' ? 'طينة جدران' : col.label;
    list.push({
      buildingName,
      workType,
      itemKey: col.key,
      itemLabel,
      unit: col.unit,
      qty,
      unitPrice: round2(safeNum(unitPrices[col.key])),
    });
  }

  for (const c of customCols) {
    const qty = round2(safeNum(boq.custom[c.key]));
    if (qty <= 0) continue;
    list.push({
      buildingName,
      workType,
      itemKey: c.key,
      itemLabel: c.name,
      unit: c.unit,
      qty,
      unitPrice: round2(safeNum(unitPrices[c.key])),
    });
  }

  return list;
}

function buildApproxCostWorksheet(params: {
  projectName: string;
  todayStr: string;
  descriptionText: string;
  requiredNotes: string;
  entries: ApproxCostEntry[];
  currency: string;
  cleanSignature: string;
  wastageOptions?: ExcelWastageExportOptions;
}): XLSX.WorkSheet {
  const {
    projectName,
    todayStr,
    descriptionText,
    requiredNotes,
    entries,
    currency,
    cleanSignature,
    wastageOptions,
  } = params;
  const includeWastage = Boolean(wastageOptions?.includeWastage);

  const EMERALD_DARK = '004D36';
  const GOLD_ACCENT = 'A69260';
  const GOLD_TOTAL_BG = 'B49B67';
  const GRAY_BAR = '8E9299';
  const BORDER_DARK = '334155';

  const DARK_THIN_BORDER = {
    top: { style: 'thin', color: { rgb: BORDER_DARK } },
    bottom: { style: 'thin', color: { rgb: BORDER_DARK } },
    left: { style: 'thin', color: { rgb: BORDER_DARK } },
    right: { style: 'thin', color: { rgb: BORDER_DARK } },
  };
  const TABLE_HDR_BORDER = {
    top: { style: 'medium', color: { rgb: EMERALD_DARK } },
    bottom: { style: 'medium', color: { rgb: EMERALD_DARK } },
    left: { style: 'thin', color: { rgb: '475569' } },
    right: { style: 'thin', color: { rgb: '475569' } },
  };
  const TOTAL_BORDER = {
    top: { style: 'medium', color: { rgb: EMERALD_DARK } },
    bottom: { style: 'medium', color: { rgb: EMERALD_DARK } },
    left: { style: 'medium', color: { rgb: EMERALD_DARK } },
    right: { style: 'medium', color: { rgb: EMERALD_DARK } },
  };

  const bannerTitleStyle: CellStyle = {
    font: { name: FONT_NAME, sz: 14, bold: true, color: { rgb: 'FFFFFF' } },
    fill: { patternType: 'solid', fgColor: { rgb: EMERALD_DARK } },
    alignment: { horizontal: 'right', vertical: 'center', wrapText: true, readingOrder: 2 },
    border: {
      top: { style: 'medium', color: { rgb: GOLD_ACCENT } },
      bottom: { style: 'medium', color: { rgb: GOLD_ACCENT } },
      right: { style: 'medium', color: { rgb: EMERALD_DARK } },
      left: { style: 'thin', color: { rgb: EMERALD_DARK } },
    },
  };
  const bannerDateStyle: CellStyle = {
    font: { name: FONT_NAME, sz: 11, bold: true, color: { rgb: 'FFFFFF' } },
    fill: { patternType: 'solid', fgColor: { rgb: EMERALD_DARK } },
    alignment: { horizontal: 'left', vertical: 'center', wrapText: true, readingOrder: 2 },
    border: {
      top: { style: 'medium', color: { rgb: GOLD_ACCENT } },
      bottom: { style: 'medium', color: { rgb: GOLD_ACCENT } },
      left: { style: 'medium', color: { rgb: EMERALD_DARK } },
      right: { style: 'thin', color: { rgb: EMERALD_DARK } },
    },
  };
  const sectionBarStyle: CellStyle = {
    font: { name: FONT_NAME, sz: 11, bold: true, color: { rgb: 'FFFFFF' } },
    fill: { patternType: 'solid', fgColor: { rgb: GRAY_BAR } },
    alignment: { horizontal: 'right', vertical: 'center', wrapText: true, readingOrder: 2 },
    border: DARK_THIN_BORDER,
  };
  const sectionBodyStyle: CellStyle = {
    font: { name: FONT_NAME, sz: 10.5, bold: false, color: { rgb: '0F172A' } },
    fill: { patternType: 'solid', fgColor: { rgb: 'FFFFFF' } },
    alignment: { horizontal: 'right', vertical: 'center', wrapText: true, readingOrder: 2 },
    border: DARK_THIN_BORDER,
  };
  const dividerStyle: CellStyle = {
    fill: { patternType: 'solid', fgColor: { rgb: EMERALD_DARK } },
  };
  const hdrStyle: CellStyle = {
    font: { name: FONT_NAME, sz: 11, bold: true, color: { rgb: 'FFFFFF' } },
    fill: { patternType: 'solid', fgColor: { rgb: GRAY_BAR } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true, readingOrder: 2 },
    border: TABLE_HDR_BORDER,
  };
  const buildingStyle = (zebra: boolean): CellStyle => ({
    font: { name: FONT_NAME, sz: 10.5, bold: true, color: { rgb: '0F172A' } },
    fill: { patternType: 'solid', fgColor: { rgb: zebra ? 'F8FAFC' : 'FFFFFF' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true, readingOrder: 2 },
    border: DARK_THIN_BORDER,
  });
  const workTypeStyle = (isFull: boolean): CellStyle => ({
    font: { name: FONT_NAME, sz: 10, bold: true, color: { rgb: isFull ? '065F46' : '92400E' } },
    fill: { patternType: 'solid', fgColor: { rgb: isFull ? 'ECFDF5' : 'FFFBEB' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true, readingOrder: 2 },
    border: DARK_THIN_BORDER,
  });
  const scopeStyle = (zebra: boolean): CellStyle => ({
    font: { name: FONT_NAME, sz: 10.5, bold: false, color: { rgb: '0F172A' } },
    fill: { patternType: 'solid', fgColor: { rgb: zebra ? 'F8FAFC' : 'FFFFFF' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true, readingOrder: 2 },
    border: DARK_THIN_BORDER,
  });
  const qtyStyle = (zebra: boolean, unit: string): CellStyle => ({
    font: { name: FONT_NAME, sz: 10.5, bold: true, color: { rgb: '0F172A' } },
    fill: { patternType: 'solid', fgColor: { rgb: zebra ? 'F8FAFC' : 'FFFFFF' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true, readingOrder: 2 },
    border: DARK_THIN_BORDER,
    numFmt: formatApproxUnitNumFmt(unit),
  });
  const priceStyle = (zebra: boolean): CellStyle => ({
    font: { name: FONT_NAME, sz: 10.5, bold: false, color: { rgb: '0F172A' } },
    fill: { patternType: 'solid', fgColor: { rgb: zebra ? 'FEFCE8' : 'FFFDF5' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    border: DARK_THIN_BORDER,
    numFmt: '#,##0.##;-#,##0.##;"0"',
  });
  const currencyFmt = formatApproxCurrencyNumFmt(currency);
  const totalCellStyle = (zebra: boolean): CellStyle => ({
    font: { name: FONT_NAME, sz: 10.5, bold: true, color: { rgb: '0F172A' } },
    fill: { patternType: 'solid', fgColor: { rgb: zebra ? 'F1F5F9' : 'FFFFFF' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    border: DARK_THIN_BORDER,
    numFmt: currencyFmt,
  });
  const footerLabelStyle: CellStyle = {
    font: { name: FONT_NAME, sz: 12, bold: true, color: { rgb: '0F172A' } },
    fill: { patternType: 'solid', fgColor: { rgb: 'F8FAFC' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true, readingOrder: 2 },
    border: TOTAL_BORDER,
  };
  const footerSumStyle: CellStyle = {
    font: { name: FONT_NAME, sz: 12, bold: true, color: { rgb: 'C00000' } },
    fill: { patternType: 'solid', fgColor: { rgb: GOLD_TOTAL_BG } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    border: TOTAL_BORDER,
    numFmt: currencyFmt,
  };
  const sigStyle: CellStyle = {
    font: { name: FONT_NAME, sz: 9, bold: true, color: { rgb: '64748B' } },
    fill: { patternType: 'solid', fgColor: { rgb: 'F8FAFC' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true, readingOrder: 2 },
    border: THIN_BORDER,
  };

  const rows: StyledCell[][] = [];
  const heights: { hpt: number }[] = [];
  const merges: { s: { r: number; c: number }; e: { r: number; c: number } }[] = [];
  const totalCols = includeWastage ? 8 : 6;
  const colWidths = includeWastage
    ? [24, 22, 42, 20, 14, 22, 18, 22]
    : [24, 22, 46, 22, 18, 22];

  // Row 0 (Excel Row 1): Main Emerald Header Banner
  const titleText = `${projectName || 'اسم المشروع'} : جدول الكلف التقريبية${
    includeWastage ? ' (شامل نسب الهدر)' : ''
  }`;
  const dateText = `التاريخ : ${todayStr}`;
  rows.push([
    strCell(titleText, bannerTitleStyle),
    ...Array.from({ length: totalCols - 3 }, () => strCell('', bannerTitleStyle)),
    strCell(dateText, bannerDateStyle),
    strCell('', bannerDateStyle),
  ]);
  heights.push({ hpt: Math.max(40, estimateRowHeight([titleText], 68, 40)) });
  merges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: totalCols - 3 } });
  merges.push({ s: { r: 0, c: totalCols - 2 }, e: { r: 0, c: totalCols - 1 } });

  // Row 1 (Excel Row 2): "وصف المشروع" section title bar
  rows.push(
    Array.from({ length: totalCols }, (_, i) => strCell(i === 0 ? 'وصف المشروع' : '', sectionBarStyle))
  );
  heights.push({ hpt: 26 });
  merges.push({ s: { r: 1, c: 0 }, e: { r: 1, c: totalCols - 1 } });

  // Row 2 (Excel Row 3): Project description content
  rows.push(
    Array.from({ length: totalCols }, (_, i) => strCell(i === 0 ? descriptionText : '', sectionBodyStyle))
  );
  heights.push({ hpt: Math.max(46, estimateRowHeight([descriptionText], 105, 46)) });
  merges.push({ s: { r: 2, c: 0 }, e: { r: 2, c: totalCols - 1 } });

  // Row 3 (Excel Row 4): "المطلوب" section title bar
  rows.push(
    Array.from({ length: totalCols }, (_, i) => strCell(i === 0 ? 'المطلوب' : '', sectionBarStyle))
  );
  heights.push({ hpt: 26 });
  merges.push({ s: { r: 3, c: 0 }, e: { r: 3, c: totalCols - 1 } });

  // Row 4 (Excel Row 5): Required / Engineer notes content (blank by default if none)
  rows.push(
    Array.from({ length: totalCols }, (_, i) => strCell(i === 0 ? requiredNotes : '', sectionBodyStyle))
  );
  heights.push({
    hpt: requiredNotes ? Math.max(54, estimateRowHeight([requiredNotes], 105, 54)) : 56,
  });
  merges.push({ s: { r: 4, c: 0 }, e: { r: 4, c: totalCols - 1 } });

  // Row 5 (Excel Row 6): Dark emerald visual divider matching template
  rows.push(Array.from({ length: totalCols }, () => strCell('', dividerStyle)));
  heights.push({ hpt: 9 });
  merges.push({ s: { r: 5, c: 0 }, e: { r: 5, c: totalCols - 1 } });

  // Row 6 (Excel Row 7): Table Header (RTL Right -> Left)
  const headers = includeWastage
    ? [
        'البناء',
        'نوعية الأعمال',
        'نطاق الأعمال',
        'الكمية الصافية (قبل الهدر)',
        'نسبة الهدر (%)',
        'الكمية الإجمالية (بعد الهدر)',
        'المتر المربع',
        'الكلفة الإجمالية',
      ]
    : [
        'البناء',
        'نوعية الأعمال',
        'نطاق الأعمال',
        'مجموع المساحات',
        'المتر المربع',
        'الكلفة الإجمالية',
      ];
  rows.push(headers.map((h) => strCell(h, hdrStyle)));
  heights.push({ hpt: estimateHeaderRowHeight(headers, colWidths, includeWastage ? 48 : 40) });

  const firstDataExcelRow = 8;
  let grandTotalCached = 0;

  if (entries.length === 0) {
    const emptyR = rows.length + 1;
    if (includeWastage) {
      rows.push([
        strCell(projectName || 'الموقع', buildingStyle(false)),
        strCell('إعادة تأهيل جزئي', workTypeStyle(false)),
        strCell('لا توجد بنود محسوبة لهذا القسم حالياً', scopeStyle(false)),
        numCell(0, qtyStyle(false, 'م²')),
        numCell(0, WASTAGE_PCT_CELL_STYLE(false, false)),
        formulaCell(`D${emptyR}*(1+E${emptyR}/100)`, qtyStyle(false, 'م²'), 0),
        numCell(0, priceStyle(false)),
        formulaCell(`F${emptyR}*G${emptyR}`, totalCellStyle(false), 0),
      ]);
    } else {
      rows.push([
        strCell(projectName || 'الموقع', buildingStyle(false)),
        strCell('إعادة تأهيل جزئي', workTypeStyle(false)),
        strCell('لا توجد بنود محسوبة لهذا القسم حالياً', scopeStyle(false)),
        numCell(0, qtyStyle(false, 'م²')),
        numCell(0, priceStyle(false)),
        formulaCell(`D${emptyR}*E${emptyR}`, totalCellStyle(false), 0),
      ]);
    }
    heights.push({ hpt: 32 });
  } else {
    entries.forEach((entry, idx) => {
      const zebra = idx % 2 === 1;
      const excelRow = rows.length + 1;
      const isFull = entry.workType === 'إعادة تأهيل كامل';

      if (includeWastage) {
        const wPct = getExportWastagePct(entry.itemKey, wastageOptions);
        const grossQty = round2(entry.qty * (1 + wPct / 100));
        const lineTotal = round2(grossQty * entry.unitPrice);
        grandTotalCached += lineTotal;
        rows.push([
          strCell(entry.buildingName, buildingStyle(zebra)),
          strCell(entry.workType, workTypeStyle(isFull)),
          strCell(entry.itemLabel, scopeStyle(zebra)),
          numCell(entry.qty, qtyStyle(zebra, entry.unit)),
          numCell(wPct, WASTAGE_PCT_CELL_STYLE(zebra, wPct > 0)),
          formulaCell(`D${excelRow}*(1+E${excelRow}/100)`, qtyStyle(zebra, entry.unit), grossQty),
          numCell(entry.unitPrice, priceStyle(zebra)),
          formulaCell(`F${excelRow}*G${excelRow}`, totalCellStyle(zebra), lineTotal),
        ]);
      } else {
        const lineTotal = round2(entry.qty * entry.unitPrice);
        grandTotalCached += lineTotal;
        rows.push([
          strCell(entry.buildingName, buildingStyle(zebra)),
          strCell(entry.workType, workTypeStyle(isFull)),
          strCell(entry.itemLabel, scopeStyle(zebra)),
          numCell(entry.qty, qtyStyle(zebra, entry.unit)),
          numCell(entry.unitPrice, priceStyle(zebra)),
          formulaCell(`D${excelRow}*E${excelRow}`, totalCellStyle(zebra), lineTotal),
        ]);
      }
      heights.push({
        hpt: Math.max(
          30,
          estimateRowHeight([entry.buildingName], 20, 30),
          estimateRowHeight([entry.itemLabel], 40, 30)
        ),
      });
    });
  }

  const lastDataExcelRow = rows.length;
  const totalRowIdx = rows.length;
  const sumColL = colLetter(totalCols - 1);

  // Footer Grand Total Row
  rows.push([
    strCell('مجموع الكلفة التقريبية', footerLabelStyle),
    ...Array.from({ length: totalCols - 2 }, () => strCell('', footerLabelStyle)),
    formulaCell(
      `SUM(${sumColL}${firstDataExcelRow}:${sumColL}${lastDataExcelRow})`,
      footerSumStyle,
      round2(grandTotalCached)
    ),
  ]);
  heights.push({ hpt: 38 });
  merges.push({ s: { r: totalRowIdx, c: 0 }, e: { r: totalRowIdx, c: totalCols - 2 } });

  // Spacer + Ownership footer row (protected)
  rows.push([]);
  heights.push({ hpt: 10 });
  const sigRowIdx = rows.length;
  rows.push(
    Array.from({ length: totalCols }, (_, i) =>
      strCell(i === 0 ? `حقوق الملكية والبرمجة: ${cleanSignature}` : '', sigStyle)
    )
  );
  heights.push({ hpt: 24 });
  merges.push({ s: { r: sigRowIdx, c: 0 }, e: { r: sigRowIdx, c: totalCols - 1 } });

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!views'] = [{ rightToLeft: true, state: 'frozen', xSplit: 0, ySplit: 7 }];
  ws['!autofilter'] = { ref: `A7:${sumColL}${lastDataExcelRow}` };
  ws['!merges'] = merges;
  ws['!rows'] = heights;
  ws['!cols'] = colWidths.map((wch) => ({ wch }));
  return ws;
}

function appendApproxCostSheets(params: {
  wb: XLSX.WorkBook;
  project: Project;
  blocks: Block[];
  includeQuickMeasure: boolean;
  resolvedUnitPrices: Record<string, number>;
  cleanSignature: string;
  wastageOptions?: ExcelWastageExportOptions;
}): void {
  const {
    wb,
    project,
    blocks,
    includeQuickMeasure,
    resolvedUnitPrices,
    cleanSignature,
    wastageOptions,
  } = params;
  const usedNames = new Set<string>(wb.SheetNames);
  const projectDisplayName = (project.name || '').trim() || 'اسم المشروع';
  const todayStr = formatTodayDDMMYYYY();
  const currency = project.currency || 'USD';
  const customCols = collectProjectCustomColumns({ ...project, blocks });
  const qmBuilding = (project.quickMeasureBuildingName || '').trim();
  const descriptionText = buildSiteDescriptionText(blocks, qmBuilding);
  const requiredNotes = (project.generalNotes || '').trim();

  const qmBOQ = includeQuickMeasure ? calculateQuickMeasureBOQ(project) : createEmptyBOQ();
  const hasQuickMeasure =
    includeQuickMeasure &&
    (STANDARD_BOQ_COLUMNS.some((c) => round2(qmBOQ[c.key]) > 0) ||
      customCols.some((c) => round2(qmBOQ.custom[c.key] || 0) > 0));

  const getBlockWorkType = (bSumBoq: BOQQuantities): 'إعادة تأهيل كامل' | 'إعادة تأهيل جزئي' =>
    round2(bSumBoq.plaster) > 0 && round2(bSumBoq.ceilingPlaster) > 0
      ? 'إعادة تأهيل كامل'
      : 'إعادة تأهيل جزئي';

  const hasMultiFloors = blocks.some((b) => b.floors.length > 1);
  const shouldSplitSheets = blocks.length > 1 || hasMultiFloors;

  if (!shouldSplitSheets) {
    // Simple project (0 or 1 block, <= 1 floor): single sheet named after the actual project name
    const entries: ApproxCostEntry[] = [];
    if (blocks.length === 1) {
      const b = blocks[0];
      const bSum = calculateBlockSummary(b);
      const bName = (b.name || projectDisplayName).trim();
      entries.push(
        ...collectApproxEntriesFromBoq({
          boq: bSum.boq,
          buildingName: bName,
          workType: getBlockWorkType(bSum.boq),
          customCols,
          unitPrices: resolvedUnitPrices,
        })
      );
    }
    if (hasQuickMeasure) {
      entries.push(
        ...collectApproxEntriesFromBoq({
          boq: qmBOQ,
          buildingName: qmBuilding || 'القياس الحر',
          workType: getBlockWorkType(qmBOQ),
          customCols,
          unitPrices: resolvedUnitPrices,
        })
      );
    }

    const ws = buildApproxCostWorksheet({
      projectName: projectDisplayName,
      todayStr,
      descriptionText,
      requiredNotes,
      entries,
      currency,
      cleanSignature,
      wastageOptions,
    });
    const sheetName = makeUniqueSheetName(projectDisplayName, usedNames);
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
    return;
  }

  // Multi-building or multi-floor: separate worksheet per building (1 floor) or per floor (>1 floor)
  blocks.forEach((block, bIdx) => {
    const bName = (block.name || `بناء ${bIdx + 1}`).trim();
    const bSum = calculateBlockSummary(block);
    const workType = getBlockWorkType(bSum.boq);

    if (block.floors.length <= 1) {
      const entries = collectApproxEntriesFromBoq({
        boq: bSum.boq,
        buildingName: bName,
        workType,
        customCols,
        unitPrices: resolvedUnitPrices,
      });
      const ws = buildApproxCostWorksheet({
        projectName: projectDisplayName,
        todayStr,
        descriptionText,
        requiredNotes,
        entries,
        currency,
        cleanSignature,
        wastageOptions,
      });
      const sheetName = makeUniqueSheetName(bName, usedNames);
      XLSX.utils.book_append_sheet(wb, ws, sheetName);
    } else {
      const gw = calculateBlockGeneralWorks(block);
      block.floors.forEach((floor, fIdx) => {
        const fName = (floor.name || `طابق ${fIdx + 1}`).trim();
        const isLastFloor = fIdx === block.floors.length - 1;
        const floorBoq = calculateFloorBOQ(block, floor);
        const effectiveBoq = isLastFloor ? sumBOQs([floorBoq, gw.boq]) : floorBoq;

        const entries = collectApproxEntriesFromBoq({
          boq: effectiveBoq,
          buildingName: bName,
          workType,
          customCols,
          unitPrices: resolvedUnitPrices,
        });
        const ws = buildApproxCostWorksheet({
          projectName: projectDisplayName,
          todayStr,
          descriptionText,
          requiredNotes,
          entries,
          currency,
          cleanSignature,
          wastageOptions,
        });
        const rawSheetName = blocks.length > 1 ? `${bName} - ${fName}` : fName;
        const sheetName = makeUniqueSheetName(rawSheetName, usedNames);
        XLSX.utils.book_append_sheet(wb, ws, sheetName);
      });
    }
  });

  if (hasQuickMeasure) {
    const qmEntries = collectApproxEntriesFromBoq({
      boq: qmBOQ,
      buildingName: qmBuilding || 'القياس الحر',
      workType: getBlockWorkType(qmBOQ),
      customCols,
      unitPrices: resolvedUnitPrices,
    });
    const wsQm = buildApproxCostWorksheet({
      projectName: projectDisplayName,
      todayStr,
      descriptionText,
      requiredNotes,
      entries: qmEntries,
      currency,
      cleanSignature,
      wastageOptions,
    });
    const qmSheetName = makeUniqueSheetName(
      qmBuilding ? `القياس الحر - ${qmBuilding}` : 'القياس الحر',
      usedNames
    );
    XLSX.utils.book_append_sheet(wb, wsQm, qmSheetName);
  }
}

export function buildProjectExcelWorkbook(
  project: Project,
  ownerSignature = '© م. محمد عواد — جميع الحقوق محفوظة',
  effectiveUnitPrices?: Record<string, number>,
  wastageOptions?: ExcelWastageExportOptions
): XLSX.WorkBook {
  const includeWastage = Boolean(wastageOptions?.includeWastage);
  const resolvedUnitPrices = effectiveUnitPrices || project.unitPrices;
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  const cleanSignature = (ownerSignature || '').trim() || '© م. محمد عواد — جميع الحقوق محفوظة';
  wb.Props = {
    Title: project.name || 'تقرير حصر الكميات الهندسي (BOQ)',
    Subject: 'جدول حصر الكميات الهندسي الميداني',
    Author: cleanSignature,
    Company: cleanSignature,
    Comments: `تم الإنشاء عبر تطبيق حصر الكميات الهندسي — ${cleanSignature}`,
  };
  const customCols = collectProjectCustomColumns(project);

  const qmBOQ = calculateQuickMeasureBOQ(project);
  const hasQuickMeasureBOQ =
    STANDARD_BOQ_COLUMNS.some((c) => round2(qmBOQ[c.key]) > 0) ||
    customCols.some((c) => round2(qmBOQ.custom[c.key] || 0) > 0);

  // Aggregate project-wide quantities so zero-value items are omitted from all sheets
  const projectTotals = new Map<string, number>();
  for (const block of project.blocks) {
    const bSum = calculateBlockSummary(block);
    for (const col of STANDARD_BOQ_COLUMNS) {
      projectTotals.set(col.key, (projectTotals.get(col.key) || 0) + safeNum(bSum.boq[col.key]));
    }
    for (const c of customCols) {
      projectTotals.set(c.key, (projectTotals.get(c.key) || 0) + safeNum(bSum.boq.custom[c.key]));
    }
  }
  for (const col of STANDARD_BOQ_COLUMNS) {
    projectTotals.set(col.key, (projectTotals.get(col.key) || 0) + safeNum(qmBOQ[col.key]));
  }
  for (const c of customCols) {
    projectTotals.set(c.key, (projectTotals.get(c.key) || 0) + safeNum(qmBOQ.custom[c.key]));
  }

  const activeStandardCols = STANDARD_BOQ_COLUMNS.filter(
    (c) => round2(projectTotals.get(c.key) || 0) > 0
  );
  const activeCustomCols = customCols.filter(
    (c) => round2(projectTotals.get(c.key) || 0) > 0
  );

  // =========================================================================
  // WORKSHEET 0 (FIRST SHEET): الكشف المفصل والتسعير (RTL)
  // Columns (Right -> Left, A..J):
  // م | الطابق | نوع البند | البند / العنصر والمقاسات | العدد | الوحدة | الكمية / الوزن | سعر الوحدة | الإجمالي | ملاحظات الموقع والتفاصيل الحسابية
  // =========================================================================
  const currency = project.currency || 'USD';
  const qmBuilding = (project.quickMeasureBuildingName || '').trim();
  const blockNames = project.blocks.map((b) => (b.name || '').trim()).filter(Boolean);
  const buildingHeaderLabel = qmBuilding || blockNames.join('، ') || '';
  const floorsSummaryText =
    project.blocks.length > 0
      ? project.blocks
          .map((b) => {
            const flList = b.floors
              .map((f) => {
                const matchTxt = formatFloorMatchLabel(f);
                const hTxt = `${getFloorHeight(f)}م`;
                return matchTxt ? `${f.name} (${hTxt} — ${matchTxt})` : `${f.name} (${hTxt})`;
              })
              .join('، ');
            return `${b.name}: ${flList || 'بدون طوابق'}`;
          })
          .join('  |  ')
      : qmBuilding
        ? `البناء: ${qmBuilding}`
        : '—';

  const detailedGroups = buildDetailedBOQGroups(project);
  const wsDetRows: StyledCell[][] = [];
  const wsDetHeights: { hpt: number }[] = [];
  const wsDetMerges: { s: { r: number; c: number }; e: { r: number; c: number } }[] = [];
  const wsDetTotalCols = includeWastage ? 12 : 10;

  // Row 0: Title Banner
  wsDetRows.push(
    Array.from({ length: wsDetTotalCols }, (_, i) =>
      strCell(
        i === 0
          ? `كشف الكميات المفصل والتسعير — ${project.name || 'مشروع تأهيل'}${
              buildingHeaderLabel ? ` — البناء: ${buildingHeaderLabel}` : ''
            }${includeWastage ? ' — شامل نسب الهدر' : ''}`
          : '',
        STYLES.titleBanner
      )
    )
  );
  wsDetHeights.push({ hpt: 36 });
  wsDetMerges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: wsDetTotalCols - 1 } });

  // Row 1: Meta Bar
  wsDetRows.push([
    strCell('المشروع', STYLES.metaLabel),
    strCell(project.name || '-', STYLES.metaValue),
    strCell('', STYLES.metaValue),
    strCell('الموقع', STYLES.metaLabel),
    strCell(project.location || '-', STYLES.metaValue),
    strCell('التاريخ', STYLES.metaLabel),
    strCell(project.date || '-', STYLES.metaValue),
    strCell('العملة', STYLES.metaLabel),
    strCell(currency, STYLES.metaValue),
    ...Array.from({ length: wsDetTotalCols - 9 }, () => strCell('', STYLES.metaValue)),
  ]);
  const wsDetColWidths = includeWastage
    ? [12, 26, 18, 42, 12, 12, 19, 14, 21, 18, 21, 56]
    : [12, 26, 18, 44, 12, 12, 19, 19, 21, 60];
  wsDetHeights.push({
    hpt: Math.max(
      30,
      estimateRowHeight(
        [project.name || '-', project.location || '-'],
        36,
        30
      )
    ),
  });
  wsDetMerges.push({ s: { r: 1, c: 1 }, e: { r: 1, c: 2 } });
  wsDetMerges.push({ s: { r: 1, c: 8 }, e: { r: 1, c: wsDetTotalCols - 1 } });

  // Row 2: Buildings & Floors / Floor-Matching Summary
  wsDetRows.push([
    strCell('الأبنية والطوابق', STYLES.metaLabel),
    strCell('', STYLES.metaLabel),
    ...Array.from({ length: wsDetTotalCols - 2 }, (_, i) =>
      strCell(i === 0 ? floorsSummaryText : '', STYLES.metaValue)
    ),
  ]);
  wsDetHeights.push({ hpt: estimateRowHeight([floorsSummaryText], 125, 28) });
  wsDetMerges.push({ s: { r: 2, c: 0 }, e: { r: 2, c: 1 } });
  wsDetMerges.push({ s: { r: 2, c: 2 }, e: { r: 2, c: wsDetTotalCols - 1 } });

  // Row 3: Spacer
  wsDetRows.push([]);
  wsDetHeights.push({ hpt: 12 });

  // Row 4: Headers
  const detHeaders = includeWastage
    ? [
        'م',
        'الطابق',
        'نوع البند',
        'البند / العنصر والمقاسات',
        'العدد',
        'الوحدة',
        'الكمية الصافية (قبل الهدر)',
        'نسبة الهدر (%)',
        'الكمية الإجمالية (بعد الهدر)',
        `سعر الوحدة\n(${currency})`,
        `الإجمالي\n(${currency})`,
        'ملاحظات الموقع والتفاصيل الحسابية',
      ]
    : [
        'م',
        'الطابق',
        'نوع البند',
        'البند / العنصر والمقاسات',
        'العدد',
        'الوحدة',
        'الكمية / الوزن',
        `سعر الوحدة\n(${currency})`,
        `الإجمالي\n(${currency})`,
        'ملاحظات الموقع والتفاصيل الحسابية',
      ];
  wsDetRows.push(
    detHeaders.map((h, i) =>
      strCell(
        h,
        includeWastage
          ? i === 6 || i === 8 || i === 10
            ? STYLES.tableHeaderHighlight
            : STYLES.tableHeader
          : i === 6 || i === 8
          ? STYLES.tableHeaderHighlight
          : STYLES.tableHeader
      )
    )
  );
  wsDetHeights.push({ hpt: estimateHeaderRowHeight(detHeaders, wsDetColWidths, includeWastage ? 50 : 46) });

  // Row 5: Sub-header guide strip
  wsDetRows.push(
    (includeWastage
      ? [
          'الترقيم',
          'الطابق / المطابقة',
          'أساسي / مضاف / تعديل',
          'وصف البند والأبعاد',
          'العدد',
          'الوحدة',
          'قبل الهدر',
          'نسبة %',
          'بعد الهدر',
          currency,
          currency,
          'التفصيل الحسابي التلقائي + ملاحظات الموقع',
        ]
      : [
          'الترقيم',
          'الطابق / المطابقة',
          'أساسي / مضاف / تعديل',
          'وصف البند والأبعاد',
          'العدد',
          'الوحدة',
          'الكمية الصافية',
          currency,
          currency,
          'التفصيل الحسابي التلقائي + ملاحظات الموقع',
        ]
    ).map((t) => strCell(t, STYLES.unitsHeader))
  );
  wsDetHeights.push({ hpt: 22 });

  const kindCellStyle = (kind: 'basic' | 'added' | 'modified_spec', zebra: boolean): CellStyle => {
    if (kind === 'added') {
      return {
        font: { name: FONT_NAME, sz: 9.5, bold: true, color: { rgb: '0E7490' } },
        fill: { patternType: 'solid', fgColor: { rgb: zebra ? 'CFFAFE' : 'ECFEFF' } },
        alignment: { horizontal: 'center', vertical: 'center', wrapText: true, readingOrder: 2 },
        border: THIN_BORDER,
      };
    }
    if (kind === 'modified_spec') {
      return {
        font: { name: FONT_NAME, sz: 9.5, bold: true, color: { rgb: 'B45309' } },
        fill: { patternType: 'solid', fgColor: { rgb: zebra ? 'FEF3C7' : 'FFFBEB' } },
        alignment: { horizontal: 'center', vertical: 'center', wrapText: true, readingOrder: 2 },
        border: THIN_BORDER,
      };
    }
    return {
      font: { name: FONT_NAME, sz: 9.5, bold: true, color: { rgb: '334155' } },
      fill: { patternType: 'solid', fgColor: { rgb: zebra ? 'F1F5F9' : 'F8FAFC' } },
      alignment: { horizontal: 'center', vertical: 'center', wrapText: true, readingOrder: 2 },
      border: THIN_BORDER,
    };
  };

  const basicSubtotalRows: number[] = [];
  const addedSubtotalRows: number[] = [];
  const modifiedSpecSubtotalRows: number[] = [];
  let basicCostSum = 0;
  let addedCostSum = 0;
  let modifiedSpecCostSum = 0;

  const nonEmptyDetailedGroups = detailedGroups.filter((g) => g.subRows && g.subRows.length > 0);

  const detCostColL = includeWastage ? 'K' : 'I';
  if (nonEmptyDetailedGroups.length === 0) {
    const emptyR = wsDetRows.length + 1;
    if (includeWastage) {
      wsDetRows.push([
        numCell(1, STYLES.dimCell(false)),
        strCell('—', STYLES.dimTextCell(false)),
        strCell('أساسي', kindCellStyle('basic', false)),
        strCell('لا توجد بنود أو عناصر مسجّلة في هذا المشروع حتى الآن', STYLES.textCell(false)),
        numCell(0, STYLES.dimCell(false)),
        strCell('-', STYLES.unitsHeader),
        numCell(0, STYLES.qtyCell(false, false)),
        numCell(0, WASTAGE_PCT_CELL_STYLE(false, false)),
        formulaCell(`G${emptyR}*(1+H${emptyR}/100)`, STYLES.qtyCell(false, false), 0),
        numCell(0, STYLES.currencyCell(false, false)),
        formulaCell(`I${emptyR}*J${emptyR}`, STYLES.summaryCurrencyCol(false), 0),
        strCell('استخدم دفتر الرسم أو القياس الحر أو المسح الميداني لإضافة البنود', STYLES.textCell(false)),
      ]);
    } else {
      wsDetRows.push([
        numCell(1, STYLES.dimCell(false)),
        strCell('—', STYLES.dimTextCell(false)),
        strCell('أساسي', kindCellStyle('basic', false)),
        strCell('لا توجد بنود أو عناصر مسجّلة في هذا المشروع حتى الآن', STYLES.textCell(false)),
        numCell(0, STYLES.dimCell(false)),
        strCell('-', STYLES.unitsHeader),
        numCell(0, STYLES.qtyCell(false, false)),
        numCell(0, STYLES.currencyCell(false, false)),
        formulaCell(`G${emptyR}*H${emptyR}`, STYLES.summaryCurrencyCol(false), 0),
        strCell('استخدم دفتر الرسم أو القياس الحر أو المسح الميداني لإضافة البنود', STYLES.textCell(false)),
      ]);
    }
    wsDetHeights.push({ hpt: 28 });
  } else {
    nonEmptyDetailedGroups.forEach((group, gIdx) => {
      const unitPrice = round2(safeNum(resolvedUnitPrices[group.boqKey]));
      const groupWastagePct = getExportWastagePct(group.boqKey, wastageOptions);
      const kindLabel = getItemKindLabel(group.itemKind);
      const subStartExcelRow = wsDetRows.length + 1;
      let groupCountSum = 0;
      let groupQtySum = 0;
      let groupGrossQtySum = 0;
      let groupCostSum = 0;

      group.subRows.forEach((sub, sIdx) => {
        const zebra = sIdx % 2 === 1;
        const excelRow = wsDetRows.length + 1;
        const subCount = round2(sub.count);
        const subQty = round2(sub.qty);
        const subGrossQty = includeWastage
          ? round2(subQty * (1 + groupWastagePct / 100))
          : subQty;
        const subCost = round2(subGrossQty * unitPrice);
        groupCountSum += subCount;
        groupQtySum += subQty;
        groupGrossQtySum += subGrossQty;
        groupCostSum += subCost;

        if (includeWastage) {
          wsDetRows.push([
            strCell(`${gIdx + 1}.${sIdx + 1}`, STYLES.dimTextCell(zebra)),
            strCell(sub.floorLabel || 'عام', STYLES.textCell(zebra)),
            strCell(kindLabel, kindCellStyle(group.itemKind, zebra)),
            strCell(sub.itemAndDims, STYLES.textCell(zebra)),
            numCell(subCount, STYLES.dimCell(zebra)),
            strCell(group.unit, STYLES.unitsHeader),
            numCell(subQty, STYLES.qtyCell(zebra, subQty > 0)),
            numCell(groupWastagePct, WASTAGE_PCT_CELL_STYLE(zebra, groupWastagePct > 0)),
            formulaCell(
              `G${excelRow}*(1+H${excelRow}/100)`,
              STYLES.qtyCell(zebra, subGrossQty > 0),
              subGrossQty
            ),
            numCell(unitPrice, STYLES.currencyCell(zebra, unitPrice > 0)),
            formulaCell(`I${excelRow}*J${excelRow}`, STYLES.summaryCurrencyCol(zebra), subCost),
            strCell(sub.notes, STYLES.textCell(zebra)),
          ]);
        } else {
          wsDetRows.push([
            strCell(`${gIdx + 1}.${sIdx + 1}`, STYLES.dimTextCell(zebra)),
            strCell(sub.floorLabel || 'عام', STYLES.textCell(zebra)),
            strCell(kindLabel, kindCellStyle(group.itemKind, zebra)),
            strCell(sub.itemAndDims, STYLES.textCell(zebra)),
            numCell(subCount, STYLES.dimCell(zebra)),
            strCell(group.unit, STYLES.unitsHeader),
            numCell(subQty, STYLES.qtyCell(zebra, subQty > 0)),
            numCell(unitPrice, STYLES.currencyCell(zebra, unitPrice > 0)),
            formulaCell(`G${excelRow}*H${excelRow}`, STYLES.summaryCurrencyCol(zebra), subCost),
            strCell(sub.notes, STYLES.textCell(zebra)),
          ]);
        }
        wsDetHeights.push({
          hpt: Math.max(
            estimateRowHeight([sub.floorLabel || ''], 22, 30),
            estimateRowHeight([sub.itemAndDims], 40, 30),
            estimateRowHeight([sub.notes], 55, 30)
          ),
        });
      });

      const subEndExcelRow = wsDetRows.length;
      const subtotalExcelRow = wsDetRows.length + 1;
      const roundedGroupCost = round2(groupCostSum);

      const groupTotalTitle = `إجمالي البند: ${group.name}`;
      const groupTotalHint = `مجموع (${group.subRows.length}) عنصر ضمن ${group.name}`;
      if (includeWastage) {
        wsDetRows.push([
          numCell(gIdx + 1, STYLES.subtotalLabel),
          strCell('كافة الطوابق', STYLES.subtotalLabel),
          strCell(kindLabel, STYLES.subtotalLabel),
          strCell(groupTotalTitle, STYLES.subtotalLabel),
          formulaCell(
            `SUM(E${subStartExcelRow}:E${subEndExcelRow})`,
            STYLES.subtotalFormula,
            round2(groupCountSum)
          ),
          strCell(group.unit, STYLES.subtotalLabel),
          formulaCell(
            `SUM(G${subStartExcelRow}:G${subEndExcelRow})`,
            STYLES.subtotalFormula,
            round2(groupQtySum)
          ),
          numCell(groupWastagePct, WASTAGE_PCT_CELL_STYLE(false, groupWastagePct > 0)),
          formulaCell(
            `SUM(I${subStartExcelRow}:I${subEndExcelRow})`,
            STYLES.subtotalFormula,
            round2(groupGrossQtySum)
          ),
          numCell(unitPrice, STYLES.subtotalCurrencyFormula),
          formulaCell(
            `SUM(K${subStartExcelRow}:K${subEndExcelRow})`,
            STYLES.subtotalCurrencyFormula,
            roundedGroupCost
          ),
          strCell(groupTotalHint, STYLES.subtotalLabel),
        ]);
      } else {
        wsDetRows.push([
          numCell(gIdx + 1, STYLES.subtotalLabel),
          strCell('كافة الطوابق', STYLES.subtotalLabel),
          strCell(kindLabel, STYLES.subtotalLabel),
          strCell(groupTotalTitle, STYLES.subtotalLabel),
          formulaCell(
            `SUM(E${subStartExcelRow}:E${subEndExcelRow})`,
            STYLES.subtotalFormula,
            round2(groupCountSum)
          ),
          strCell(group.unit, STYLES.subtotalLabel),
          formulaCell(
            `SUM(G${subStartExcelRow}:G${subEndExcelRow})`,
            STYLES.subtotalFormula,
            round2(groupQtySum)
          ),
          numCell(unitPrice, STYLES.subtotalCurrencyFormula),
          formulaCell(
            `SUM(I${subStartExcelRow}:I${subEndExcelRow})`,
            STYLES.subtotalCurrencyFormula,
            roundedGroupCost
          ),
          strCell(groupTotalHint, STYLES.subtotalLabel),
        ]);
      }
      wsDetHeights.push({
        hpt: Math.max(
          estimateRowHeight([groupTotalTitle], 38, 32),
          estimateRowHeight([groupTotalHint], 54, 32)
        ),
      });

      if (group.itemKind === 'added') {
        addedSubtotalRows.push(subtotalExcelRow);
        addedCostSum += roundedGroupCost;
      } else if (group.itemKind === 'modified_spec') {
        modifiedSpecSubtotalRows.push(subtotalExcelRow);
        modifiedSpecCostSum += roundedGroupCost;
      } else {
        basicSubtotalRows.push(subtotalExcelRow);
        basicCostSum += roundedGroupCost;
      }
    });
  }

  const wsDetLastDataRow = wsDetRows.length;

  // Spacer before summary block
  wsDetRows.push([]);
  wsDetHeights.push({ hpt: 12 });

  // Classification & Grand Total Summary Block
  const detSummaryTitleIdx = wsDetRows.length;
  wsDetRows.push(
    Array.from({ length: wsDetTotalCols }, (_, i) =>
      strCell(
        i === 0 ? `ملخص التصنيف والإجمالي العام النهائي للمشروع (${currency})` : '',
        STYLES.tableHeaderHighlight
      )
    )
  );
  wsDetHeights.push({ hpt: 30 });
  wsDetMerges.push({
    s: { r: detSummaryTitleIdx, c: 0 },
    e: { r: detSummaryTitleIdx, c: wsDetTotalCols - 1 },
  });

  const buildSumFormula = (rowNumbers: number[]): string => {
    if (rowNumbers.length === 0) return '0';
    if (rowNumbers.length <= 25) {
      return `SUM(${rowNumbers.map((r) => `${detCostColL}${r}`).join(',')})`;
    }
    return rowNumbers.map((r) => `${detCostColL}${r}`).join('+');
  };

  const summaryFirstExcelRow = wsDetRows.length + 1;
  const detSummaryMergeEnd = includeWastage ? 8 : 6;

  // 1. Basic items total
  const basicSummaryRowIdx = wsDetRows.length;
  wsDetRows.push([
    strCell('', STYLES.subtotalLabel),
    strCell('', STYLES.subtotalLabel),
    strCell('أساسي', STYLES.subtotalLabel),
    strCell(`إجمالي البنود الأساسية (${basicSubtotalRows.length} بند)`, STYLES.subtotalLabel),
    ...Array.from({ length: detSummaryMergeEnd - 3 }, () => strCell('', STYLES.subtotalLabel)),
    strCell(currency, STYLES.subtotalLabel),
    basicSubtotalRows.length > 0
      ? formulaCell(
          buildSumFormula(basicSubtotalRows),
          STYLES.subtotalCurrencyFormula,
          round2(basicCostSum)
        )
      : numCell(0, STYLES.subtotalCurrencyFormula),
    strCell('مجموع قيم البنود الأساسية المعتمدة', STYLES.subtotalLabel),
  ]);
  wsDetHeights.push({ hpt: 28 });
  wsDetMerges.push({
    s: { r: basicSummaryRowIdx, c: 3 },
    e: { r: basicSummaryRowIdx, c: detSummaryMergeEnd },
  });

  // 2. Modified spec items total (shown whenever present)
  if (modifiedSpecSubtotalRows.length > 0) {
    const modSummaryRowIdx = wsDetRows.length;
    wsDetRows.push([
      strCell('', STYLES.subtotalLabel),
      strCell('', STYLES.subtotalLabel),
      strCell('تعديل توصيف', STYLES.subtotalLabel),
      strCell(
        `إجمالي بنود تعديل التوصيف (${modifiedSpecSubtotalRows.length} بند)`,
        STYLES.subtotalLabel
      ),
      ...Array.from({ length: detSummaryMergeEnd - 3 }, () => strCell('', STYLES.subtotalLabel)),
      strCell(currency, STYLES.subtotalLabel),
      formulaCell(
        buildSumFormula(modifiedSpecSubtotalRows),
        STYLES.subtotalCurrencyFormula,
        round2(modifiedSpecCostSum)
      ),
      strCell('مجموع بنود تعديل توصيف الجهة', STYLES.subtotalLabel),
    ]);
    wsDetHeights.push({ hpt: 28 });
    wsDetMerges.push({
      s: { r: modSummaryRowIdx, c: 3 },
      e: { r: modSummaryRowIdx, c: detSummaryMergeEnd },
    });
  }

  // 3. Added new items total
  const addedSummaryRowIdx = wsDetRows.length;
  wsDetRows.push([
    strCell('', STYLES.subtotalLabel),
    strCell('', STYLES.subtotalLabel),
    strCell('مضاف جديد', STYLES.subtotalLabel),
    strCell(`إجمالي البنود المضافة جديدة (${addedSubtotalRows.length} بند)`, STYLES.subtotalLabel),
    ...Array.from({ length: detSummaryMergeEnd - 3 }, () => strCell('', STYLES.subtotalLabel)),
    strCell(currency, STYLES.subtotalLabel),
    addedSubtotalRows.length > 0
      ? formulaCell(
          buildSumFormula(addedSubtotalRows),
          STYLES.subtotalCurrencyFormula,
          round2(addedCostSum)
        )
      : numCell(0, STYLES.subtotalCurrencyFormula),
    strCell('مجموع قيم البنود المضافة الجديدة', STYLES.subtotalLabel),
  ]);
  wsDetHeights.push({ hpt: 28 });
  wsDetMerges.push({
    s: { r: addedSummaryRowIdx, c: 3 },
    e: { r: addedSummaryRowIdx, c: detSummaryMergeEnd },
  });

  const summaryLastExcelRow = wsDetRows.length;
  const grandTotalSum = round2(basicCostSum + modifiedSpecCostSum + addedCostSum);

  // 4. Final Grand Total
  const grandSummaryRowIdx = wsDetRows.length;
  wsDetRows.push([
    strCell('', STYLES.grandTotalLabel),
    strCell('', STYLES.grandTotalLabel),
    strCell('الإجمالي', STYLES.grandTotalLabel),
    strCell(
      includeWastage
        ? 'الإجمالي العام النهائي للمشروع (بعد الهدر)'
        : 'الإجمالي العام النهائي للمشروع',
      STYLES.grandTotalLabel
    ),
    ...Array.from({ length: detSummaryMergeEnd - 3 }, () => strCell('', STYLES.grandTotalLabel)),
    strCell(currency, STYLES.grandTotalLabel),
    formulaCell(
      `SUM(${detCostColL}${summaryFirstExcelRow}:${detCostColL}${summaryLastExcelRow})`,
      STYLES.grandTotalCurrencyFormula,
      grandTotalSum
    ),
    strCell(
      `إجمالي الكشف النهائي (${nonEmptyDetailedGroups.length} بند رئيسي)`,
      STYLES.grandTotalLabel
    ),
  ]);
  wsDetHeights.push({ hpt: 34 });
  wsDetMerges.push({
    s: { r: grandSummaryRowIdx, c: 3 },
    e: { r: grandSummaryRowIdx, c: detSummaryMergeEnd },
  });

  // General Notes & Signature
  wsDetRows.push([]);
  wsDetHeights.push({ hpt: 10 });

  // Per-block notes (for every building that has notes)
  for (const b of project.blocks) {
    const bNote = (b.generalNotes || '').trim();
    if (!bNote) continue;
    const bNoteIdx = wsDetRows.length;
    const labelTxt = `ملاحظات البناء (${b.name || 'بناء'})`;
    wsDetRows.push([
      strCell(labelTxt, STYLES.noteLabel),
      strCell('', STYLES.noteLabel),
      ...Array.from({ length: wsDetTotalCols - 2 }, (_, i) =>
        strCell(i === 0 ? bNote : '', STYLES.noteContent)
      ),
    ]);
    wsDetMerges.push({ s: { r: bNoteIdx, c: 0 }, e: { r: bNoteIdx, c: 1 } });
    wsDetMerges.push({ s: { r: bNoteIdx, c: 2 }, e: { r: bNoteIdx, c: wsDetTotalCols - 1 } });
    wsDetHeights.push({
      hpt: Math.max(
        estimateRowHeight([labelTxt], 30, 30),
        estimateRowHeight([bNote], 130, 30)
      ),
    });
  }

  const detSiteNoteIdx = wsDetRows.length;
  const detSiteNoteText =
    (project.generalNotes || '').trim() || 'لا توجد ملاحظات عامة مسجّلة للموقع.';
  wsDetRows.push([
    strCell('ملاحظات الموقع العامة', STYLES.noteLabel),
    strCell('', STYLES.noteLabel),
    ...Array.from({ length: wsDetTotalCols - 2 }, (_, i) =>
      strCell(i === 0 ? detSiteNoteText : '', STYLES.noteContent)
    ),
  ]);
  wsDetMerges.push({ s: { r: detSiteNoteIdx, c: 0 }, e: { r: detSiteNoteIdx, c: 1 } });
  wsDetMerges.push({
    s: { r: detSiteNoteIdx, c: 2 },
    e: { r: detSiteNoteIdx, c: wsDetTotalCols - 1 },
  });
  wsDetHeights.push({ hpt: estimateRowHeight([detSiteNoteText], 130, 32) });

  const detSigIdx = wsDetRows.length;
  const detSigStyle: CellStyle = {
    font: { name: FONT_NAME, sz: 9, bold: true, color: { rgb: '64748B' } },
    fill: { patternType: 'solid', fgColor: { rgb: 'F8FAFC' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true, readingOrder: 2 },
    border: THIN_BORDER,
  };
  wsDetRows.push(
    Array.from({ length: wsDetTotalCols }, (_, i) =>
      strCell(i === 0 ? `حقوق الملكية والبرمجة: ${cleanSignature}` : '', detSigStyle)
    )
  );
  wsDetMerges.push({ s: { r: detSigIdx, c: 0 }, e: { r: detSigIdx, c: wsDetTotalCols - 1 } });
  wsDetHeights.push({ hpt: 26 });

  const wsDetailed = XLSX.utils.aoa_to_sheet(wsDetRows);
  wsDetailed['!views'] = [{ rightToLeft: true, state: 'frozen', xSplit: 0, ySplit: 6 }];
  wsDetailed['!autofilter'] = {
    ref: `A5:${colLetter(wsDetTotalCols - 1)}${Math.max(5, wsDetLastDataRow)}`,
  };
  wsDetailed['!merges'] = wsDetMerges;
  wsDetailed['!rows'] = wsDetHeights;
  wsDetailed['!cols'] = wsDetColWidths.map((wch) => ({ wch }));

  XLSX.utils.book_append_sheet(wb, wsDetailed, 'الكشف المفصل والتسعير');

  // =========================================================================
  // WORKSHEET 1: تفاصيل الفراغات (RTL, matches calculateBlockSummary exactly)
  // =========================================================================
  const hasAnyAreaPerimeter = project.blocks.some((b) =>
    b.floors.some((f) => f.spaces.some((s) => s.measurementMode === 'area_perimeter'))
  );
  const fixedHeaders = hasAnyAreaPerimeter
    ? ['البناء', 'الفراغ', 'الطول / المساحة', 'العرض / المحيط', 'الارتفاع']
    : ['البناء', 'الفراغ', 'الطول', 'العرض', 'الارتفاع'];
  const boqHeaders = activeStandardCols.map((c) => c.label);
  const customHeaders = activeCustomCols.map((c) => `${c.name}\n(${c.unit})`);
  const headers = [...fixedHeaders, ...boqHeaders, ...customHeaders, 'ملاحظات الفراغ'];

  const totalCols = headers.length;
  const qtyStartCol = fixedHeaders.length;
  const qtyKeys: string[] = [
    ...activeStandardCols.map((c) => c.key as string),
    ...activeCustomCols.map((c) => c.key),
  ];
  const qtyEndCol = qtyStartCol + qtyKeys.length - 1;

  const ws1Rows: StyledCell[][] = [];
  const ws1RowHeights: { hpt: number }[] = [];
  const ws1Merges: { s: { r: number; c: number }; e: { r: number; c: number } }[] = [];

  // Row 0: Full-width Merged Title Banner
  const titleRow: StyledCell[] = Array.from({ length: totalCols }, (_, i) =>
    strCell(
      i === 0 ? `تقرير حصر الكميات الهندسي (BOQ) — ${project.name || 'مشروع تأهيل'}` : '',
      STYLES.titleBanner
    )
  );
  ws1Rows.push(titleRow);
  ws1RowHeights.push({ hpt: 36 });
  ws1Merges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: totalCols - 1 } });

  const ws1ColWidths = Array.from({ length: totalCols }, (_, i) => {
    if (i === 0) return 24; // البناء
    if (i === 1) return 34; // الفراغ
    if (i >= 2 && i <= 4) return hasAnyAreaPerimeter ? 15 : 13.5; // الطول العرض الارتفاع
    if (i === totalCols - 1) return 44; // ملاحظات الفراغ
    return 16; // uniform balanced width for all quantity columns
  });

  // Row 1: Full-width padded Project Metadata Bar
  const metaRow: StyledCell[] =
    totalCols >= 8
      ? [
          strCell('اسم المشروع', STYLES.metaLabel),
          strCell(project.name || '-', STYLES.metaValue),
          strCell('الموقع', STYLES.metaLabel),
          strCell(project.location || '-', STYLES.metaValue),
          strCell('', STYLES.metaValue),
          strCell('التاريخ', STYLES.metaLabel),
          strCell(project.date || '-', STYLES.metaValue),
          ...Array.from({ length: totalCols - 7 }, () => strCell('', STYLES.metaValue)),
        ]
      : [
          strCell('اسم المشروع', STYLES.metaLabel),
          strCell(project.name || '-', STYLES.metaValue),
          strCell('الموقع', STYLES.metaLabel),
          strCell(project.location || '-', STYLES.metaValue),
          strCell('التاريخ', STYLES.metaLabel),
          strCell(project.date || '-', STYLES.metaValue),
          ...Array.from({ length: Math.max(0, totalCols - 6) }, () => strCell('', STYLES.metaValue)),
        ];
  ws1Rows.push(metaRow);
  ws1RowHeights.push({
    hpt: Math.max(
      30,
      estimateRowHeight([project.name || '-', project.location || '-'], 28, 30)
    ),
  });
  if (totalCols >= 8) {
    ws1Merges.push({ s: { r: 1, c: 3 }, e: { r: 1, c: 4 } });
    if (totalCols > 7) {
      ws1Merges.push({ s: { r: 1, c: 6 }, e: { r: 1, c: totalCols - 1 } });
    }
  } else if (totalCols > 6) {
    ws1Merges.push({ s: { r: 1, c: 5 }, e: { r: 1, c: totalCols - 1 } });
  }

  // Row 2: Spacer
  ws1Rows.push([]);
  ws1RowHeights.push({ hpt: 12 });

  // Row 3: Column Headers (dynamically sized so long wrapped Arabic labels never clip)
  ws1Rows.push(
    headers.map((h, i) =>
      strCell(h, i < 5 ? STYLES.tableHeaderHighlight : STYLES.tableHeader)
    )
  );
  ws1RowHeights.push({ hpt: estimateHeaderRowHeight(headers, ws1ColWidths, 48) });

  // Row 4: Units Reference Row
  const unitsText = [
    '',
    'الوحدة',
    hasAnyAreaPerimeter ? 'م / م²' : 'م',
    hasAnyAreaPerimeter ? 'م / م.ط' : 'م',
    'م',
    ...activeStandardCols.map((c) => c.unit),
    ...activeCustomCols.map((c) => c.unit),
    '',
  ];
  ws1Rows.push(unitsText.map((u) => strCell(u, STYLES.unitsHeader)));
  ws1RowHeights.push({ hpt: 22 });

  const blockSubtotalRowMap: {
    blockName: string;
    excelRow: number;
    totalsByKey: Map<string, number>;
    isQuickMeasure?: boolean;
  }[] = [];

  for (const block of project.blocks) {
    const blockStartExcelRow = ws1Rows.length + 1;
    const blockTotalsByKey = new Map<string, number>();

    buildBlockSpaceMatrixRows({
      block,
      stdCols: activeStandardCols,
      customCols: activeCustomCols,
      firstColMode: 'block',
      includeFloorInSpaceTitle: true,
      includeSubRoomsInNotes: true,
      ensureAtLeastOneRow: true,
      rows: ws1Rows,
      heights: ws1RowHeights,
      totalsByKey: blockTotalsByKey,
    });

    const blockEndExcelRow = ws1Rows.length;
    const subtotalRowIdx = ws1Rows.length;
    const subtotalExcelRow = subtotalRowIdx + 1;

    // Highlighted Block Subtotal Row with live Excel =SUM(...) + exact cached results
    const subtotalRow: StyledCell[] = [
      strCell('إجمالي الكتلة', STYLES.subtotalLabel),
      strCell(block.name, STYLES.subtotalLabel),
      strCell('', STYLES.subtotalLabel),
      strCell('', STYLES.subtotalLabel),
      strCell('', STYLES.subtotalLabel),
    ];
    for (let cIdx = qtyStartCol; cIdx <= qtyEndCol; cIdx++) {
      const colL = colLetter(cIdx);
      const key = qtyKeys[cIdx - qtyStartCol];
      subtotalRow.push(
        formulaCell(
          `SUM(${colL}${blockStartExcelRow}:${colL}${blockEndExcelRow})`,
          STYLES.subtotalFormula,
          round2(blockTotalsByKey.get(key) || 0)
        )
      );
    }
    subtotalRow.push(strCell('', STYLES.subtotalLabel));
    ws1Rows.push(subtotalRow);
    ws1Merges.push({ s: { r: subtotalRowIdx, c: 1 }, e: { r: subtotalRowIdx, c: 4 } });
    ws1RowHeights.push({ hpt: 30 });

    blockSubtotalRowMap.push({
      blockName: block.name,
      excelRow: subtotalExcelRow,
      totalsByKey: blockTotalsByKey,
    });

    // Dedicated full-width row underneath subtotal for ملاحظات البناء العامة
    if ((block.generalNotes || '').trim()) {
      const noteRowIdx = ws1Rows.length;
      const noteText = `${block.name}: ${(block.generalNotes || '').trim()}`;
      const noteRow: StyledCell[] = [
        strCell('ملاحظات البناء العامة', STYLES.noteLabel),
        ...Array.from({ length: totalCols - 1 }, (_, idx) =>
          strCell(idx === 0 ? noteText : '', STYLES.noteContent)
        ),
      ];
      ws1Rows.push(noteRow);
      ws1Merges.push({
        s: { r: noteRowIdx, c: 1 },
        e: { r: noteRowIdx, c: totalCols - 1 },
      });
      ws1RowHeights.push({ hpt: estimateRowHeight([noteText], 85, 28) });
    }

    // Spacer row between blocks
    ws1Rows.push([]);
    ws1RowHeights.push({ hpt: 12 });
  }

  // Quick Measure row + subtotal in Worksheet 1 when Quick Measure items exist
  if (hasQuickMeasureBOQ) {
    const qmDisplayLabel = qmBuilding ? `القياس الحر — ${qmBuilding}` : 'القياس الحر السريع';
    const qmStartExcelRow = ws1Rows.length + 1;
    const qmTotalsByKey = new Map<string, number>();
    const qmRow: StyledCell[] = [
      strCell(qmDisplayLabel, STYLES.blockNameCell(false)),
      strCell(
        `بنود القياس الحر (${(project.quickMeasureItems || []).length} بند)`,
        STYLES.textCell(false)
      ),
      strCell('-', STYLES.dimTextCell(false)),
      strCell('-', STYLES.dimTextCell(false)),
      strCell('-', STYLES.dimTextCell(false)),
    ];
    for (const col of activeStandardCols) {
      const val = round2(qmBOQ[col.key]);
      const cleanVal = val > 0 ? val : 0;
      qmTotalsByKey.set(col.key, cleanVal);
      qmRow.push(numCell(cleanVal, STYLES.qtyCell(false, cleanVal > 0)));
    }
    for (const c of activeCustomCols) {
      const val = round2(qmBOQ.custom[c.key] || 0);
      const cleanVal = val > 0 ? val : 0;
      qmTotalsByKey.set(c.key, cleanVal);
      qmRow.push(numCell(cleanVal, STYLES.qtyCell(false, cleanVal > 0)));
    }
    qmRow.push(
      strCell('التفاصيل الحسابية ومقاسات العناصر في ورقة «الكشف المفصل والتسعير»', STYLES.textCell(false))
    );
    ws1Rows.push(qmRow);
    ws1RowHeights.push({ hpt: 28 });

    const qmSubtotalRowIdx = ws1Rows.length;
    const qmSubtotalExcelRow = qmSubtotalRowIdx + 1;
    const qmSubtotalRow: StyledCell[] = [
      strCell('إجمالي الكتلة', STYLES.subtotalLabel),
      strCell(qmDisplayLabel, STYLES.subtotalLabel),
      strCell('', STYLES.subtotalLabel),
      strCell('', STYLES.subtotalLabel),
      strCell('', STYLES.subtotalLabel),
    ];
    for (let cIdx = qtyStartCol; cIdx <= qtyEndCol; cIdx++) {
      const colL = colLetter(cIdx);
      const key = qtyKeys[cIdx - qtyStartCol];
      qmSubtotalRow.push(
        formulaCell(
          `SUM(${colL}${qmStartExcelRow}:${colL}${qmStartExcelRow})`,
          STYLES.subtotalFormula,
          round2(qmTotalsByKey.get(key) || 0)
        )
      );
    }
    qmSubtotalRow.push(strCell('', STYLES.subtotalLabel));
    ws1Rows.push(qmSubtotalRow);
    ws1Merges.push({ s: { r: qmSubtotalRowIdx, c: 1 }, e: { r: qmSubtotalRowIdx, c: 4 } });
    ws1RowHeights.push({ hpt: 30 });

    blockSubtotalRowMap.push({
      blockName: qmBuilding ? `القياس الحر (${qmBuilding})` : 'القياس الحر',
      excelRow: qmSubtotalExcelRow,
      totalsByKey: qmTotalsByKey,
      isQuickMeasure: true,
    });

    ws1Rows.push([]);
    ws1RowHeights.push({ hpt: 12 });
  }

  // Grand Total Row at bottom of Worksheet 1
  if (blockSubtotalRowMap.length > 0) {
    const grandRowIdx = ws1Rows.length;
    const grandRow: StyledCell[] = [
      strCell('الإجمالي العام للمشروع', STYLES.grandTotalLabel),
      strCell(project.name || '-', STYLES.grandTotalLabel),
      strCell('', STYLES.grandTotalLabel),
      strCell('', STYLES.grandTotalLabel),
      strCell('', STYLES.grandTotalLabel),
    ];
    for (let cIdx = qtyStartCol; cIdx <= qtyEndCol; cIdx++) {
      const colL = colLetter(cIdx);
      const key = qtyKeys[cIdx - qtyStartCol];
      const refs = blockSubtotalRowMap.map((b) => `${colL}${b.excelRow}`).join('+');
      const cachedGrand = round2(
        blockSubtotalRowMap.reduce((acc, b) => acc + (b.totalsByKey.get(key) || 0), 0)
      );
      grandRow.push(formulaCell(refs, STYLES.grandTotalFormula, cachedGrand));
    }
    grandRow.push(strCell('', STYLES.grandTotalLabel));
    ws1Rows.push(grandRow);
    ws1Merges.push({ s: { r: grandRowIdx, c: 1 }, e: { r: grandRowIdx, c: 4 } });
    ws1RowHeights.push({ hpt: 34 });
  }

  // Ownership / Intellectual Property Footer Row (locked on export)
  ws1Rows.push([]);
  ws1RowHeights.push({ hpt: 10 });
  const ws1SigIdx = ws1Rows.length;
  ws1Rows.push(
    Array.from({ length: totalCols }, (_, i) =>
      strCell(i === 0 ? `حقوق الملكية والبرمجة: ${cleanSignature}` : '', detSigStyle)
    )
  );
  ws1Merges.push({ s: { r: ws1SigIdx, c: 0 }, e: { r: ws1SigIdx, c: totalCols - 1 } });
  ws1RowHeights.push({ hpt: 24 });

  const ws1 = XLSX.utils.aoa_to_sheet(ws1Rows);
  ws1['!views'] = [{ rightToLeft: true, state: 'frozen', xSplit: 0, ySplit: 5 }];
  ws1['!autofilter'] = {
    ref: `A4:${colLetter(totalCols - 1)}4`,
  };
  ws1['!merges'] = ws1Merges;
  ws1['!rows'] = ws1RowHeights;
  ws1['!cols'] = ws1ColWidths.map((wch) => ({ wch }));

  XLSX.utils.book_append_sheet(wb, ws1, 'تفاصيل الفراغات');

  // =========================================================================
  // WORKSHEET 2: الخلاصة الإجمالية
  // =========================================================================
  const summaryHeaders: string[] = includeWastage
    ? [
        'م',
        'البند',
        'الوحدة',
        ...blockSubtotalRowMap.map((b) => b.blockName),
        'الكمية الصافية (قبل الهدر)',
        'نسبة الهدر (%)',
        'الكمية الإجمالية (بعد الهدر)',
        `السعر الإفرادي\n(${currency})`,
        `السعر الإجمالي\n(${currency})`,
      ]
    : [
        'م',
        'البند',
        'الوحدة',
        ...blockSubtotalRowMap.map((b) => b.blockName),
        'الإجمالي الكلي',
        `السعر الإفرادي\n(${currency})`,
        `السعر الإجمالي\n(${currency})`,
      ];
  const ws2TotalCols = summaryHeaders.length;

  const ws2Rows: StyledCell[][] = [];
  const ws2RowHeights: { hpt: number }[] = [];
  const ws2Merges: { s: { r: number; c: number }; e: { r: number; c: number } }[] = [];

  // Row 0: Merged Title Banner
  ws2Rows.push(
    Array.from({ length: ws2TotalCols }, (_, i) =>
      strCell(
        i === 0
          ? `الخلاصة الإجمالية لجدول الكميات (BOQ) — ${project.name || 'مشروع تأهيل'}${
              includeWastage ? ' (شامل نسب الهدر)' : ''
            }`
          : '',
        STYLES.titleBanner
      )
    )
  );
  ws2RowHeights.push({ hpt: 36 });
  ws2Merges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: ws2TotalCols - 1 } });

  // Row 1: Meta bar
  ws2Rows.push([
    strCell('الموقع', STYLES.metaLabel),
    strCell(project.location || '-', STYLES.metaValue),
    strCell('التاريخ', STYLES.metaLabel),
    strCell(project.date || '-', STYLES.metaValue),
    ...Array.from({ length: Math.max(0, ws2TotalCols - 4) }, () =>
      strCell('', STYLES.metaValue)
    ),
  ]);
  const ws2ColWidths = includeWastage
    ? [9, 38, 12, ...blockSubtotalRowMap.map(() => 20), 20, 14, 21, 18, 20]
    : [9, 38, 12, ...blockSubtotalRowMap.map(() => 20), 18, 18, 20];
  ws2RowHeights.push({
    hpt: Math.max(30, estimateRowHeight([project.location || '-'], 32, 30)),
  });
  if (ws2TotalCols > 4) {
    ws2Merges.push({ s: { r: 1, c: 3 }, e: { r: 1, c: ws2TotalCols - 1 } });
  }

  // Row 2: Spacer
  ws2Rows.push([]);
  ws2RowHeights.push({ hpt: 12 });

  // Row 3: Summary Table Headers
  const firstBlockColIdx = 3;
  const lastBlockColIdx = firstBlockColIdx + blockSubtotalRowMap.length - 1;
  const netQtyColIdx = lastBlockColIdx + 1;
  const wastePctColIdx = includeWastage ? netQtyColIdx + 1 : -1;
  const totalQtyColIdx = includeWastage ? netQtyColIdx + 2 : netQtyColIdx;
  const unitPriceColIdx = totalQtyColIdx + 1;
  const totalCostColIdx = unitPriceColIdx + 1;

  ws2Rows.push(
    summaryHeaders.map((h, i) =>
      strCell(
        h,
        i === netQtyColIdx || i === totalQtyColIdx || i === totalCostColIdx
          ? STYLES.tableHeaderHighlight
          : STYLES.tableHeader
      )
    )
  );
  ws2RowHeights.push({ hpt: estimateHeaderRowHeight(summaryHeaders, ws2ColWidths, includeWastage ? 50 : 46) });

  const firstItemExcelRow = ws2Rows.length + 1;

  const allItems: { key: string; label: string; unit: string; sheet1ColIdx: number }[] = [
    ...activeStandardCols.map((c, idx) => ({
      key: c.key,
      label: c.label,
      unit: c.unit,
      sheet1ColIdx: qtyStartCol + idx,
    })),
    ...activeCustomCols.map((c, idx) => ({
      key: c.key,
      label: c.name,
      unit: c.unit,
      sheet1ColIdx: qtyStartCol + activeStandardCols.length + idx,
    })),
  ];

  const hasActiveSummaryItems = allItems.length > 0;

  let ws2GrandCostSum = 0;

  if (!hasActiveSummaryItems) {
    const emptyRow: StyledCell[] = [
      numCell(1, STYLES.dimCell(false)),
      strCell('لا توجد بنود بكميات مسجّلة في هذا المشروع', STYLES.textCell(false)),
      strCell('-', STYLES.unitsHeader),
      ...blockSubtotalRowMap.map(() => numCell(0, STYLES.qtyCell(false, false))),
      numCell(0, STYLES.summaryTotalCol(false)),
      ...(includeWastage
        ? [
            numCell(0, WASTAGE_PCT_CELL_STYLE(false, false)),
            numCell(0, STYLES.summaryTotalCol(false)),
          ]
        : []),
      numCell(0, STYLES.currencyCell(false, false)),
      numCell(0, STYLES.summaryCurrencyCol(false)),
    ];
    ws2Rows.push(emptyRow);
    ws2RowHeights.push({ hpt: 28 });
  } else {
    allItems.forEach((item, idx) => {
      const zebra = idx % 2 === 1;
      const excelRow = ws2Rows.length + 1;
      const sheet1ColL = colLetter(item.sheet1ColIdx);

      const row: StyledCell[] = [
        numCell(idx + 1, STYLES.dimCell(zebra)),
        strCell(item.label, STYLES.textCell(zebra)),
        strCell(item.unit, STYLES.unitsHeader),
      ];

      let itemQtySum = 0;
      for (const b of blockSubtotalRowMap) {
        const bVal = round2(b.totalsByKey.get(item.key) || 0);
        itemQtySum += bVal;
        row.push(
          formulaCell(
            `'تفاصيل الفراغات'!${sheet1ColL}${b.excelRow}`,
            STYLES.qtyCell(zebra, bVal > 0),
            bVal
          )
        );
      }
      const roundedItemQty = round2(itemQtySum);

      if (blockSubtotalRowMap.length > 0) {
        row.push(
          formulaCell(
            `SUM(${colLetter(firstBlockColIdx)}${excelRow}:${colLetter(lastBlockColIdx)}${excelRow})`,
            STYLES.summaryTotalCol(zebra),
            roundedItemQty
          )
        );
      } else {
        row.push(numCell(0, STYLES.summaryTotalCol(zebra)));
      }

      const wPct = getExportWastagePct(item.key, wastageOptions);
      const roundedGrossQty = includeWastage
        ? round2(roundedItemQty * (1 + wPct / 100))
        : roundedItemQty;

      if (includeWastage) {
        row.push(numCell(wPct, WASTAGE_PCT_CELL_STYLE(zebra, wPct > 0)));
        row.push(
          formulaCell(
            `${colLetter(netQtyColIdx)}${excelRow}*(1+${colLetter(wastePctColIdx)}${excelRow}/100)`,
            STYLES.summaryTotalCol(zebra),
            roundedGrossQty
          )
        );
      }

      const unitPrice = round2(safeNum(resolvedUnitPrices[item.key]));
      const itemCost = round2(roundedGrossQty * unitPrice);
      ws2GrandCostSum += itemCost;
      row.push(numCell(unitPrice, STYLES.currencyCell(zebra, unitPrice > 0)));
      row.push(
        formulaCell(
          `${colLetter(totalQtyColIdx)}${excelRow}*${colLetter(unitPriceColIdx)}${excelRow}`,
          STYLES.summaryCurrencyCol(zebra),
          itemCost
        )
      );

      ws2Rows.push(row);
      ws2RowHeights.push({ hpt: estimateRowHeight([item.label], 35, 29) });
    });
  }

  const lastItemExcelRow = ws2Rows.length;

  // Grand Cost Total Row
  const costRowIdx = ws2Rows.length;
  const costSummaryRow: StyledCell[] = [
    strCell('', STYLES.grandTotalLabel),
    strCell(
      includeWastage
        ? 'التكلفة التقديرية الإجمالية للمشروع (بعد الهدر)'
        : 'التكلفة التقديرية الإجمالية للمشروع',
      STYLES.grandTotalLabel
    ),
    strCell(currency, STYLES.grandTotalLabel),
    ...Array.from({ length: totalCostColIdx - 3 }, () => strCell('', STYLES.grandTotalLabel)),
    hasActiveSummaryItems && lastItemExcelRow >= firstItemExcelRow
      ? formulaCell(
          `SUM(${colLetter(totalCostColIdx)}${firstItemExcelRow}:${colLetter(
            totalCostColIdx
          )}${lastItemExcelRow})`,
          STYLES.grandTotalCurrencyFormula,
          round2(ws2GrandCostSum)
        )
      : numCell(0, STYLES.grandTotalCurrencyFormula),
  ];
  ws2Rows.push(costSummaryRow);
  ws2RowHeights.push({ hpt: 34 });
  if (totalCostColIdx > 2) {
    ws2Merges.push({ s: { r: costRowIdx, c: 3 }, e: { r: costRowIdx, c: totalCostColIdx - 1 } });
  }

  // Spacer + ملاحظات الموقع العامة box at bottom
  ws2Rows.push([]);
  ws2RowHeights.push({ hpt: 12 });

  // Per-block notes inside الخلاصة الإجمالية
  for (const b of project.blocks) {
    const bNote = (b.generalNotes || '').trim();
    if (!bNote) continue;
    const bNoteIdx = ws2Rows.length;
    const labelTxt = `ملاحظات البناء (${b.name || 'بناء'})`;
    ws2Rows.push([
      strCell(labelTxt, STYLES.noteLabel),
      ...Array.from({ length: ws2TotalCols - 1 }, (_, i) =>
        strCell(i === 0 ? bNote : '', STYLES.noteContent)
      ),
    ]);
    ws2Merges.push({ s: { r: bNoteIdx, c: 1 }, e: { r: bNoteIdx, c: ws2TotalCols - 1 } });
    ws2RowHeights.push({
      hpt: Math.max(
        estimateRowHeight([labelTxt], 22, 30),
        estimateRowHeight([bNote], 90, 30)
      ),
    });
  }

  const siteNoteRowIdx = ws2Rows.length;
  const siteNotesText = (project.generalNotes || '').trim() || 'لا توجد ملاحظات عامة مسجّلة للموقع.';
  ws2Rows.push([
    strCell('ملاحظات الموقع العامة', STYLES.noteLabel),
    ...Array.from({ length: ws2TotalCols - 1 }, (_, i) =>
      strCell(i === 0 ? siteNotesText : '', STYLES.noteContent)
    ),
  ]);
  ws2Merges.push({ s: { r: siteNoteRowIdx, c: 1 }, e: { r: siteNoteRowIdx, c: ws2TotalCols - 1 } });
  ws2RowHeights.push({ hpt: estimateRowHeight([siteNotesText], 90, 34) });

  // Ownership / Intellectual Property Footer Row
  const sigRowIdx = ws2Rows.length;
  const signatureStyle: CellStyle = {
    font: { name: FONT_NAME, sz: 9, bold: true, color: { rgb: '64748B' } },
    fill: { patternType: 'solid', fgColor: { rgb: 'F8FAFC' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true, readingOrder: 2 },
    border: THIN_BORDER,
  };
  ws2Rows.push(
    Array.from({ length: ws2TotalCols }, (_, i) =>
      strCell(i === 0 ? `حقوق الملكية والبرمجة: ${cleanSignature}` : '', signatureStyle)
    )
  );
  ws2Merges.push({ s: { r: sigRowIdx, c: 0 }, e: { r: sigRowIdx, c: ws2TotalCols - 1 } });
  ws2RowHeights.push({ hpt: 26 });

  const ws2 = XLSX.utils.aoa_to_sheet(ws2Rows);
  ws2['!views'] = [{ rightToLeft: true, state: 'frozen', xSplit: 0, ySplit: 4 }];
  ws2['!autofilter'] = {
    ref: `A4:${colLetter(ws2TotalCols - 1)}${Math.max(4, lastItemExcelRow)}`,
  };
  ws2['!merges'] = ws2Merges;
  ws2['!rows'] = ws2RowHeights;
  ws2['!cols'] = ws2ColWidths.map((wch) => ({ wch }));

  XLSX.utils.book_append_sheet(wb, ws2, 'الخلاصة الإجمالية');

  // =========================================================================
  // WORKSHEET 3: ملخص المباني والكتل (Dedicated sheet for all blocks)
  // Columns:
  // 1. اسم الكتلة | 2. عدد الطوابق | 3. مساحة الطابق (م²) | 4. المساحة الإجمالية (م²)
  // 5. التكلفة الكلية | 6. تكلفة المتر المربع الواحد | 7. الأعمال | 8. ملاحظات البناء
  // =========================================================================
  const ws3ColWidths = [28, 16, 20, 22, 22, 26, 56, 40];
  const ws3Rows: StyledCell[][] = [];
  const ws3Heights: { hpt: number }[] = [];
  const ws3Merges: { s: { r: number; c: number }; e: { r: number; c: number } }[] = [];

  ws3Rows.push([
    strCell(
      `ملخص المباني والكتل والتكلفة — ${project.name || 'مشروع تأهيل'}`,
      STYLES.titleBanner
    ),
    ...Array.from({ length: 7 }, () => strCell('', STYLES.titleBanner)),
  ]);
  ws3Heights.push({ hpt: 38 });
  ws3Merges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: 7 } });

  ws3Rows.push([
    strCell('اسم المشروع', STYLES.metaLabel),
    strCell(project.name || '-', STYLES.metaValue),
    strCell('الموقع', STYLES.metaLabel),
    strCell(project.location || '-', STYLES.metaValue),
    strCell('', STYLES.metaValue),
    strCell('التاريخ', STYLES.metaLabel),
    strCell(project.date || '-', STYLES.metaValue),
    strCell('', STYLES.metaValue),
  ]);
  ws3Heights.push({
    hpt: Math.max(30, estimateRowHeight([project.name || '-', project.location || '-'], 28, 30)),
  });
  ws3Merges.push({ s: { r: 1, c: 3 }, e: { r: 1, c: 4 } });
  ws3Merges.push({ s: { r: 1, c: 6 }, e: { r: 1, c: 7 } });

  ws3Rows.push([]);
  ws3Heights.push({ hpt: 12 });

  const ws3Headers = [
    'اسم الكتلة',
    'عدد الطوابق',
    'مساحة الطابق (م²)',
    'المساحة الإجمالية (م²)',
    `التكلفة الكلية (${currency})`,
    `تكلفة المتر المربع الواحد (${currency}/م²)`,
    'الأعمال',
    'ملاحظات البناء',
  ];
  ws3Rows.push(
    ws3Headers.map((h, i) =>
      strCell(
        h,
        i === 0 || i === 3 || i === 4 || i === 5
          ? STYLES.tableHeaderHighlight
          : STYLES.tableHeader
      )
    )
  );
  ws3Heights.push({ hpt: estimateHeaderRowHeight(ws3Headers, ws3ColWidths, 46) });

  const ws3FirstBlockExcelRow = ws3Rows.length + 1;
  const priceColLetter = colLetter(unitPriceColIdx);
  let ws3FloorsSum = 0;
  let ws3AreaSum = 0;
  let ws3CostSum = 0;

  project.blocks.forEach((block, bIdx) => {
    const zebra = bIdx % 2 === 1;
    const excelRow = ws3Rows.length + 1;
    const blockSummary = calculateBlockSummary(block);
    const floorsCount = Math.max(1, block.floors.length);
    const totalFloorArea = round2(blockSummary.totalFloorArea);
    const singleFloorArea = floorsCount > 0 ? round2(totalFloorArea / floorsCount) : 0;
    const worksText = buildBlockWorksDescription(blockSummary.boq, customCols);
    const blockNoteText = (block.generalNotes || '').trim() || '—';
    const blockColLetter = colLetter(firstBlockColIdx + bIdx);
    const bEntry = blockSubtotalRowMap[bIdx];
    const wasteColLetter = wastePctColIdx >= 0 ? colLetter(wastePctColIdx) : '';
    const cachedBlockCost = round2(
      allItems.reduce((acc, it) => {
        const net = bEntry?.totalsByKey.get(it.key) || 0;
        const wPct = getExportWastagePct(it.key, wastageOptions);
        const eff = includeWastage ? net * (1 + wPct / 100) : net;
        return acc + eff * round2(safeNum(resolvedUnitPrices[it.key]));
      }, 0)
    );
    const cachedCostPerM2 = totalFloorArea > 0 ? round2(cachedBlockCost / totalFloorArea) : 0;
    ws3FloorsSum += floorsCount;
    ws3AreaSum += totalFloorArea;
    ws3CostSum += cachedBlockCost;

    const totalCostCell =
      hasActiveSummaryItems && lastItemExcelRow >= firstItemExcelRow
        ? formulaCell(
            includeWastage
              ? `SUMPRODUCT('الخلاصة الإجمالية'!${blockColLetter}${firstItemExcelRow}:${blockColLetter}${lastItemExcelRow}*(1+'الخلاصة الإجمالية'!${wasteColLetter}${firstItemExcelRow}:${wasteColLetter}${lastItemExcelRow}/100),'الخلاصة الإجمالية'!${priceColLetter}${firstItemExcelRow}:${priceColLetter}${lastItemExcelRow})`
              : `SUMPRODUCT('الخلاصة الإجمالية'!${blockColLetter}${firstItemExcelRow}:${blockColLetter}${lastItemExcelRow},'الخلاصة الإجمالية'!${priceColLetter}${firstItemExcelRow}:${priceColLetter}${lastItemExcelRow})`,
            STYLES.summaryCurrencyCol(zebra),
            cachedBlockCost
          )
        : numCell(0, STYLES.summaryCurrencyCol(zebra));

    ws3Rows.push([
      strCell(block.name || `كتلة ${bIdx + 1}`, STYLES.blockNameCell(zebra)),
      numCell(floorsCount, STYLES.dimCell(zebra)),
      formulaCell(`IF(B${excelRow}>0,D${excelRow}/B${excelRow},0)`, STYLES.dimCell(zebra), singleFloorArea),
      numCell(totalFloorArea, STYLES.summaryTotalCol(zebra)),
      totalCostCell,
      formulaCell(`IF(D${excelRow}>0,E${excelRow}/D${excelRow},0)`, STYLES.subtotalCurrencyFormula, cachedCostPerM2),
      strCell(worksText, STYLES.textCell(zebra)),
      strCell(blockNoteText, STYLES.textCell(zebra)),
    ]);
    ws3Heights.push({
      hpt: Math.max(
        46,
        estimateRowHeight([worksText], 52, 46),
        estimateRowHeight([blockNoteText], 36, 46)
      ),
    });
  });

  if (hasQuickMeasureBOQ) {
    const qmIdx = blockSubtotalRowMap.findIndex((b) => b.isQuickMeasure);
    if (qmIdx >= 0) {
      const zebra = project.blocks.length % 2 === 1;
      const qmEntry = blockSubtotalRowMap[qmIdx];
      const qmColLetter = colLetter(firstBlockColIdx + qmIdx);
      const wasteColLetter = wastePctColIdx >= 0 ? colLetter(wastePctColIdx) : '';
      const cachedQmCost = round2(
        allItems.reduce((acc, it) => {
          const net = qmEntry.totalsByKey.get(it.key) || 0;
          const wPct = getExportWastagePct(it.key, wastageOptions);
          const eff = includeWastage ? net * (1 + wPct / 100) : net;
          return acc + eff * round2(safeNum(resolvedUnitPrices[it.key]));
        }, 0)
      );
      ws3CostSum += cachedQmCost;
      const qmWorks = buildBlockWorksDescription(qmBOQ, customCols);
      ws3Rows.push([
        strCell(qmEntry.blockName, STYLES.blockNameCell(zebra)),
        numCell(0, STYLES.dimCell(zebra)),
        strCell('-', STYLES.dimTextCell(zebra)),
        numCell(0, STYLES.summaryTotalCol(zebra)),
        hasActiveSummaryItems && lastItemExcelRow >= firstItemExcelRow
          ? formulaCell(
              includeWastage
                ? `SUMPRODUCT('الخلاصة الإجمالية'!${qmColLetter}${firstItemExcelRow}:${qmColLetter}${lastItemExcelRow}*(1+'الخلاصة الإجمالية'!${wasteColLetter}${firstItemExcelRow}:${wasteColLetter}${lastItemExcelRow}/100),'الخلاصة الإجمالية'!${priceColLetter}${firstItemExcelRow}:${priceColLetter}${lastItemExcelRow})`
                : `SUMPRODUCT('الخلاصة الإجمالية'!${qmColLetter}${firstItemExcelRow}:${qmColLetter}${lastItemExcelRow},'الخلاصة الإجمالية'!${priceColLetter}${firstItemExcelRow}:${priceColLetter}${lastItemExcelRow})`,
              STYLES.summaryCurrencyCol(zebra),
              cachedQmCost
            )
          : numCell(0, STYLES.summaryCurrencyCol(zebra)),
        strCell('-', STYLES.dimTextCell(zebra)),
        strCell(qmWorks, STYLES.textCell(zebra)),
        strCell('—', STYLES.dimTextCell(zebra)),
      ]);
      ws3Heights.push({ hpt: Math.max(38, estimateRowHeight([qmWorks], 52, 38)) });
    }
  }

  const ws3LastBlockExcelRow = ws3Rows.length;

  if (ws3LastBlockExcelRow >= ws3FirstBlockExcelRow) {
    const grandExcelRow = ws3Rows.length + 1;
    const roundedAreaSum = round2(ws3AreaSum);
    const roundedCostSum = round2(ws3CostSum);
    ws3Rows.push([
      strCell('الإجمالي العام للمشروع', STYLES.grandTotalLabel),
      formulaCell(
        `SUM(B${ws3FirstBlockExcelRow}:B${ws3LastBlockExcelRow})`,
        STYLES.grandTotalFormula,
        ws3FloorsSum
      ),
      strCell('-', STYLES.grandTotalLabel),
      formulaCell(
        `SUM(D${ws3FirstBlockExcelRow}:D${ws3LastBlockExcelRow})`,
        STYLES.grandTotalFormula,
        roundedAreaSum
      ),
      formulaCell(
        `SUM(E${ws3FirstBlockExcelRow}:E${ws3LastBlockExcelRow})`,
        STYLES.grandTotalCurrencyFormula,
        roundedCostSum
      ),
      formulaCell(
        `IF(D${grandExcelRow}>0,E${grandExcelRow}/D${grandExcelRow},0)`,
        STYLES.grandTotalCurrencyFormula,
        roundedAreaSum > 0 ? round2(roundedCostSum / roundedAreaSum) : 0
      ),
      strCell(
        `عدد الكتل: ${project.blocks.length}${hasQuickMeasureBOQ ? ' + القياس الحر' : ''}`,
        STYLES.grandTotalLabel
      ),
      strCell('', STYLES.grandTotalLabel),
    ]);
    ws3Heights.push({ hpt: 36 });
  }

  ws3Rows.push([]);
  ws3Heights.push({ hpt: 12 });

  const ws3SigIdx = ws3Rows.length;
  ws3Rows.push(
    Array.from({ length: 8 }, (_, i) =>
      strCell(i === 0 ? `حقوق الملكية والبرمجة: ${cleanSignature}` : '', signatureStyle)
    )
  );
  ws3Merges.push({ s: { r: ws3SigIdx, c: 0 }, e: { r: ws3SigIdx, c: 7 } });
  ws3Heights.push({ hpt: 26 });

  const ws3 = XLSX.utils.aoa_to_sheet(ws3Rows);
  ws3['!views'] = [{ rightToLeft: true, state: 'frozen', xSplit: 0, ySplit: 4 }];
  ws3['!autofilter'] = {
    ref: `A4:H${Math.max(4, ws3LastBlockExcelRow)}`,
  };
  ws3['!merges'] = ws3Merges;
  ws3['!rows'] = ws3Heights;
  ws3['!cols'] = ws3ColWidths.map((wch) => ({ wch }));

  XLSX.utils.book_append_sheet(wb, ws3, 'ملخص المباني والكتل');

  // =========================================================================
  // NEW REPORT: جدول الكلف التقريبية (Single sheet or split by building/floor)
  // =========================================================================
  appendApproxCostSheets({
    wb,
    project,
    blocks: project.blocks,
    includeQuickMeasure: true,
    resolvedUnitPrices,
    cleanSignature,
    wastageOptions,
  });

  return wb;
}

export async function exportProjectToExcel(
  project: Project,
  ownerSignature = '© م. محمد عواد — جميع الحقوق محفوظة',
  effectiveUnitPrices?: Record<string, number>,
  wastageOptions?: ExcelWastageExportOptions
): Promise<DownloadOfflineResult> {
  const wb = buildProjectExcelWorkbook(
    project,
    ownerSignature,
    effectiveUnitPrices,
    wastageOptions
  );
  const safeProjectName = sanitizeDownloadFilename(project.name || 'BOQ_Report', 'BOQ_Report');
  const datePart = sanitizeDownloadFilename(
    project.date || new Date().toISOString().slice(0, 10),
    new Date().toISOString().slice(0, 10)
  );
  const xlsxOut = await writeProtectedSheetJsWorkbook(XLSX, wb, ownerSignature);
  return downloadXlsxBufferOffline(xlsxOut, `${safeProjectName}_${datePart}.xlsx`);
}

export function buildBlockExcelWorkbook(
  project: Project,
  block: Block,
  effectiveUnitPrices?: Record<string, number>,
  ownerSignature = '© م. محمد عواد — جميع الحقوق محفوظة',
  wastageOptions?: ExcelWastageExportOptions
): XLSX.WorkBook {
  const includeWastage = Boolean(wastageOptions?.includeWastage);
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  const cleanSignature = (ownerSignature || '').trim() || '© م. محمد عواد — جميع الحقوق محفوظة';
  const currency = project.currency || 'USD';
  const resolvedPrices = effectiveUnitPrices || project.unitPrices || {};
  const customCols = collectProjectCustomColumns({ ...project, blocks: [block] });
  const blockSummary = calculateBlockSummary(block);
  const worksText = buildBlockWorksDescription(blockSummary.boq, customCols);

  const floorsCount = Math.max(1, block.floors.length);
  const totalFloorArea = round2(blockSummary.totalFloorArea);
  const singleFloorArea = floorsCount > 0 ? round2(totalFloorArea / floorsCount) : 0;

  wb.Props = {
    Title: `${block.name || 'ملخص الكتلة'} — ${project.name || 'BOQ'}`,
    Subject: 'تقرير ملخص الكتلة والتكلفة والأعمال',
    Author: cleanSignature,
    Company: cleanSignature,
    Comments: `تم الإنشاء عبر تطبيق حصر الكميات الهندسي — ${cleanSignature}`,
  };

  // =========================================================================
  // SHEET 2 DATA FIRST (so we know exact total cost row reference for Sheet 1)
  // =========================================================================
  const pricingRows: StyledCell[][] = [];
  const pricingHeights: { hpt: number }[] = [];
  const pricingMerges: { s: { r: number; c: number }; e: { r: number; c: number } }[] = [];

  const pricingTotalCols = includeWastage ? 8 : 6;
  const pricingCostColL = includeWastage ? 'H' : 'F';

  pricingRows.push([
    strCell(
      `تفاصيل الكميات والأسعار — ${block.name || 'الكتلة'}${includeWastage ? ' (شامل نسب الهدر)' : ''}`,
      STYLES.titleBanner
    ),
    ...Array.from({ length: pricingTotalCols - 1 }, () => strCell('', STYLES.titleBanner)),
  ]);
  pricingHeights.push({ hpt: 34 });
  pricingMerges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: pricingTotalCols - 1 } });

  pricingRows.push([
    strCell('المشروع', STYLES.metaLabel),
    strCell(project.name || '-', STYLES.metaValue),
    strCell('الموقع', STYLES.metaLabel),
    strCell(project.location || '-', STYLES.metaValue),
    strCell('التاريخ', STYLES.metaLabel),
    strCell(project.date || '-', STYLES.metaValue),
    ...Array.from({ length: Math.max(0, pricingTotalCols - 6) }, () => strCell('', STYLES.metaValue)),
  ]);
  if (pricingTotalCols > 6) {
    pricingMerges.push({ s: { r: 1, c: 5 }, e: { r: 1, c: pricingTotalCols - 1 } });
  }
  pricingHeights.push({ hpt: 30 });

  pricingRows.push([]);
  pricingHeights.push({ hpt: 12 });

  pricingRows.push(
    includeWastage
      ? [
          strCell('م', STYLES.tableHeader),
          strCell('البند', STYLES.tableHeader),
          strCell('الوحدة', STYLES.tableHeader),
          strCell('الكمية الصافية (قبل الهدر)', STYLES.tableHeaderHighlight),
          strCell('نسبة الهدر (%)', STYLES.tableHeader),
          strCell('الكمية الإجمالية (بعد الهدر)', STYLES.tableHeaderHighlight),
          strCell(`السعر الإفرادي (${currency})`, STYLES.tableHeader),
          strCell(`التكلفة الإجمالية (${currency})`, STYLES.tableHeaderHighlight),
        ]
      : [
          strCell('م', STYLES.tableHeader),
          strCell('البند', STYLES.tableHeader),
          strCell('الوحدة', STYLES.tableHeader),
          strCell('الكمية', STYLES.tableHeaderHighlight),
          strCell(`السعر الإفرادي (${currency})`, STYLES.tableHeader),
          strCell(`التكلفة الإجمالية (${currency})`, STYLES.tableHeaderHighlight),
        ]
  );
  pricingHeights.push({ hpt: includeWastage ? 48 : 44 });

  const allBlockItems: { key: string; label: string; unit: string; qty: number }[] = [
    ...STANDARD_BOQ_COLUMNS.map((c) => ({
      key: c.key as string,
      label: c.label,
      unit: c.unit,
      qty: round2(blockSummary.boq[c.key]),
    })),
    ...customCols.map((c) => ({
      key: c.key,
      label: c.name,
      unit: c.unit as string,
      qty: round2(blockSummary.boq.custom[c.key] || 0),
    })),
  ].filter((it) => it.qty > 0);

  const firstPriceExcelRow = pricingRows.length + 1;

  let blockTotalCostSum = 0;

  if (allBlockItems.length === 0) {
    if (includeWastage) {
      pricingRows.push([
        numCell(1, STYLES.dimCell(false)),
        strCell('لا توجد بنود بكميات مسجّلة في هذه الكتلة', STYLES.textCell(false)),
        strCell('-', STYLES.unitsHeader),
        numCell(0, STYLES.qtyCell(false, false)),
        numCell(0, WASTAGE_PCT_CELL_STYLE(false, false)),
        formulaCell(`D${firstPriceExcelRow}*(1+E${firstPriceExcelRow}/100)`, STYLES.qtyCell(false, false), 0),
        numCell(0, STYLES.currencyCell(false, false)),
        formulaCell(`F${firstPriceExcelRow}*G${firstPriceExcelRow}`, STYLES.summaryCurrencyCol(false), 0),
      ]);
    } else {
      pricingRows.push([
        numCell(1, STYLES.dimCell(false)),
        strCell('لا توجد بنود بكميات مسجّلة في هذه الكتلة', STYLES.textCell(false)),
        strCell('-', STYLES.unitsHeader),
        numCell(0, STYLES.qtyCell(false, false)),
        numCell(0, STYLES.currencyCell(false, false)),
        formulaCell(`D${firstPriceExcelRow}*E${firstPriceExcelRow}`, STYLES.summaryCurrencyCol(false), 0),
      ]);
    }
    pricingHeights.push({ hpt: 26 });
  } else {
    allBlockItems.forEach((it, idx) => {
      const zebra = idx % 2 === 1;
      const rNum = pricingRows.length + 1;
      const unitPrice = round2(safeNum(resolvedPrices[it.key]));
      if (includeWastage) {
        const wPct = getExportWastagePct(it.key, wastageOptions);
        const grossQty = round2(it.qty * (1 + wPct / 100));
        const lineCost = round2(grossQty * unitPrice);
        blockTotalCostSum += lineCost;
        pricingRows.push([
          numCell(idx + 1, STYLES.dimCell(zebra)),
          strCell(it.label, STYLES.textCell(zebra)),
          strCell(it.unit, STYLES.unitsHeader),
          numCell(it.qty, STYLES.qtyCell(zebra, true)),
          numCell(wPct, WASTAGE_PCT_CELL_STYLE(zebra, wPct > 0)),
          formulaCell(`D${rNum}*(1+E${rNum}/100)`, STYLES.qtyCell(zebra, true), grossQty),
          numCell(unitPrice, STYLES.currencyCell(zebra, unitPrice > 0)),
          formulaCell(`F${rNum}*G${rNum}`, STYLES.summaryCurrencyCol(zebra), lineCost),
        ]);
      } else {
        const lineCost = round2(it.qty * unitPrice);
        blockTotalCostSum += lineCost;
        pricingRows.push([
          numCell(idx + 1, STYLES.dimCell(zebra)),
          strCell(it.label, STYLES.textCell(zebra)),
          strCell(it.unit, STYLES.unitsHeader),
          numCell(it.qty, STYLES.qtyCell(zebra, true)),
          numCell(unitPrice, STYLES.currencyCell(zebra, unitPrice > 0)),
          formulaCell(`D${rNum}*E${rNum}`, STYLES.summaryCurrencyCol(zebra), lineCost),
        ]);
      }
      pricingHeights.push({ hpt: estimateRowHeight([it.label], 30, 25) });
    });
  }

  const roundedBlockTotalCost = round2(blockTotalCostSum);
  const lastPriceExcelRow = pricingRows.length;
  const totalCostExcelRow = pricingRows.length + 1;

  pricingRows.push([
    strCell('', STYLES.grandTotalLabel),
    strCell(
      `التكلفة الكلية للكتلة (${block.name || 'الكتلة'})${includeWastage ? ' — بعد الهدر' : ''}`,
      STYLES.grandTotalLabel
    ),
    strCell(currency, STYLES.grandTotalLabel),
    ...Array.from({ length: pricingTotalCols - 4 }, () => strCell('', STYLES.grandTotalLabel)),
    formulaCell(
      `SUM(${pricingCostColL}${firstPriceExcelRow}:${pricingCostColL}${lastPriceExcelRow})`,
      STYLES.grandTotalCurrencyFormula,
      roundedBlockTotalCost
    ),
  ]);
  pricingHeights.push({ hpt: 32 });
  pricingMerges.push({
    s: { r: totalCostExcelRow - 1, c: 3 },
    e: { r: totalCostExcelRow - 1, c: pricingTotalCols - 2 },
  });

  const blockSigStyle: CellStyle = {
    font: { name: FONT_NAME, sz: 9, bold: true, color: { rgb: '64748B' } },
    fill: { patternType: 'solid', fgColor: { rgb: 'F8FAFC' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true, readingOrder: 2 },
    border: THIN_BORDER,
  };
  pricingRows.push([]);
  pricingHeights.push({ hpt: 10 });
  const pricingSigIdx = pricingRows.length;
  pricingRows.push(
    Array.from({ length: pricingTotalCols }, (_, i) =>
      strCell(i === 0 ? `حقوق الملكية والبرمجة: ${cleanSignature}` : '', blockSigStyle)
    )
  );
  pricingHeights.push({ hpt: 24 });
  pricingMerges.push({ s: { r: pricingSigIdx, c: 0 }, e: { r: pricingSigIdx, c: pricingTotalCols - 1 } });

  const wsPricing = XLSX.utils.aoa_to_sheet(pricingRows);
  wsPricing['!views'] = [{ rightToLeft: true, state: 'frozen', xSplit: 0, ySplit: 4 }];
  wsPricing['!autofilter'] = {
    ref: `A4:${pricingCostColL}${Math.max(4, lastPriceExcelRow)}`,
  };
  wsPricing['!merges'] = pricingMerges;
  wsPricing['!rows'] = pricingHeights;
  wsPricing['!cols'] = includeWastage
    ? [
        { wch: 11 },
        { wch: 40 },
        { wch: 14 },
        { wch: 22 },
        { wch: 14 },
        { wch: 22 },
        { wch: 20 },
        { wch: 24 },
      ]
    : [
        { wch: 11 },
        { wch: 40 },
        { wch: 14 },
        { wch: 20 },
        { wch: 22 },
        { wch: 24 },
      ];

  // =========================================================================
  // SHEET 1: ملخص الكتلة والتكلفة (RTL)
  // =========================================================================
  const summaryRows: StyledCell[][] = [];
  const summaryHeights: { hpt: number }[] = [];
  const summaryMerges: { s: { r: number; c: number }; e: { r: number; c: number } }[] = [];

  summaryRows.push([
    strCell(`تقرير ملخص البناء / الكتلة — ${block.name || 'بناء'}`, STYLES.titleBanner),
    ...Array.from({ length: 6 }, () => strCell('', STYLES.titleBanner)),
  ]);
  summaryHeights.push({ hpt: 36 });
  summaryMerges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: 6 } });

  summaryRows.push([
    strCell('اسم المشروع', STYLES.metaLabel),
    strCell(project.name || '-', STYLES.metaValue),
    strCell('الموقع', STYLES.metaLabel),
    strCell(project.location || '-', STYLES.metaValue),
    strCell('', STYLES.metaValue),
    strCell('التاريخ', STYLES.metaLabel),
    strCell(project.date || '-', STYLES.metaValue),
  ]);
  summaryHeights.push({ hpt: 26 });
  summaryMerges.push({ s: { r: 1, c: 3 }, e: { r: 1, c: 4 } });

  summaryRows.push([]);
  summaryHeights.push({ hpt: 12 });

  summaryRows.push([
    strCell('اسم الكتلة', STYLES.tableHeaderHighlight),
    strCell('عدد الطوابق', STYLES.tableHeader),
    strCell('مساحة الطابق (م²)', STYLES.tableHeader),
    strCell('المساحة الإجمالية (م²)', STYLES.tableHeaderHighlight),
    strCell(`التكلفة الكلية (${currency})`, STYLES.tableHeaderHighlight),
    strCell(`تكلفة المتر المربع الواحد (${currency}/م²)`, STYLES.tableHeaderHighlight),
    strCell('الأعمال', STYLES.tableHeader),
  ]);
  summaryHeights.push({ hpt: 42 });

  const dataExcelRow = summaryRows.length + 1; // Row 5
  const cachedBlockCostPerM2 =
    totalFloorArea > 0 ? round2(roundedBlockTotalCost / totalFloorArea) : 0;
  summaryRows.push([
    strCell(block.name || 'كتلة بدون اسم', STYLES.blockNameCell(false)),
    numCell(floorsCount, STYLES.dimCell(false)),
    formulaCell(`IF(B${dataExcelRow}>0,D${dataExcelRow}/B${dataExcelRow},0)`, STYLES.dimCell(false), singleFloorArea),
    numCell(totalFloorArea, STYLES.summaryTotalCol(false)),
    formulaCell(
      `'تفاصيل الأسعار والكميات'!${pricingCostColL}${totalCostExcelRow}`,
      STYLES.summaryCurrencyCol(false),
      roundedBlockTotalCost
    ),
    formulaCell(
      `IF(D${dataExcelRow}>0,E${dataExcelRow}/D${dataExcelRow},0)`,
      STYLES.subtotalCurrencyFormula,
      cachedBlockCostPerM2
    ),
    strCell(worksText, STYLES.textCell(false)),
  ]);
  summaryHeights.push({ hpt: Math.max(48, estimateRowHeight([worksText], 56, 48)) });

  summaryRows.push([]);
  summaryHeights.push({ hpt: 14 });

  if ((block.generalNotes || '').trim()) {
    const noteIdx = summaryRows.length;
    summaryRows.push([
      strCell('ملاحظات البناء العامة', STYLES.noteLabel),
      strCell(block.generalNotes.trim(), STYLES.noteContent),
      ...Array.from({ length: 5 }, () => strCell('', STYLES.noteContent)),
    ]);
    summaryMerges.push({ s: { r: noteIdx, c: 1 }, e: { r: noteIdx, c: 6 } });
    summaryHeights.push({ hpt: estimateRowHeight([block.generalNotes.trim()], 75, 30) });
  }

  const sigIdx = summaryRows.length;
  const sigStyle: CellStyle = {
    font: { name: FONT_NAME, sz: 9, bold: true, color: { rgb: '64748B' } },
    fill: { patternType: 'solid', fgColor: { rgb: 'F8FAFC' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true, readingOrder: 2 },
    border: THIN_BORDER,
  };
  summaryRows.push([
    strCell(`حقوق الملكية والبرمجة: ${cleanSignature}`, sigStyle),
    ...Array.from({ length: 6 }, () => strCell('', sigStyle)),
  ]);
  summaryMerges.push({ s: { r: sigIdx, c: 0 }, e: { r: sigIdx, c: 6 } });
  summaryHeights.push({ hpt: 24 });

  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary['!views'] = [{ rightToLeft: true }];
  wsSummary['!autofilter'] = {
    ref: `A4:G${dataExcelRow}`,
  };
  wsSummary['!merges'] = summaryMerges;
  wsSummary['!rows'] = summaryHeights;
  wsSummary['!cols'] = [
    { wch: 28 }, // اسم الكتلة
    { wch: 16 }, // عدد الطوابق
    { wch: 20 }, // مساحة الطابق
    { wch: 22 }, // المساحة الإجمالية
    { wch: 22 }, // التكلفة الكلية
    { wch: 26 }, // تكلفة المتر المربع الواحد
    { wch: 64 }, // الأعمال
  ];

  // =========================================================================
  // SHEET 3: تفاصيل الفراغات للكتلة (RTL, title + units + Auto-Layout/CAD + subtotal)
  // =========================================================================
  const blockActiveStandardCols = STANDARD_BOQ_COLUMNS.filter(
    (c) => round2(blockSummary.boq[c.key]) > 0
  );
  const blockActiveCustomCols = customCols.filter(
    (c) => round2(blockSummary.boq.custom[c.key] || 0) > 0
  );
  const blockHasAp = block.floors.some((f) =>
    f.spaces.some((s) => s.measurementMode === 'area_perimeter')
  );

  const spaceHeaders = [
    'الطابق',
    'الفراغ',
    blockHasAp ? 'الطول / المساحة' : 'الطول',
    blockHasAp ? 'العرض / المحيط' : 'العرض',
    'الارتفاع',
    ...blockActiveStandardCols.map((c) => c.label),
    ...blockActiveCustomCols.map((c) => `${c.name}\n(${c.unit})`),
    'ملاحظات',
  ];
  const spTotalCols = spaceHeaders.length;
  const spQtyStartCol = 5;
  const spQtyKeys: string[] = [
    ...blockActiveStandardCols.map((c) => c.key as string),
    ...blockActiveCustomCols.map((c) => c.key),
  ];
  const spQtyEndCol = spQtyStartCol + spQtyKeys.length - 1;

  const spaceRows: StyledCell[][] = [];
  const spaceHeights: { hpt: number }[] = [];
  const spaceMerges: { s: { r: number; c: number }; e: { r: number; c: number } }[] = [];

  // Row 0: Title Banner
  spaceRows.push(
    Array.from({ length: spTotalCols }, (_, i) =>
      strCell(
        i === 0 ? `تفاصيل الفراغات — ${block.name || 'الكتلة'} (${project.name || 'BOQ'})` : '',
        STYLES.titleBanner
      )
    )
  );
  spaceHeights.push({ hpt: 34 });
  spaceMerges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: spTotalCols - 1 } });

  // Row 1: Meta Bar
  spaceRows.push([
    strCell('المشروع', STYLES.metaLabel),
    strCell(project.name || '-', STYLES.metaValue),
    strCell('الموقع', STYLES.metaLabel),
    strCell(project.location || '-', STYLES.metaValue),
    strCell('التاريخ', STYLES.metaLabel),
    strCell(project.date || '-', STYLES.metaValue),
    ...Array.from({ length: Math.max(0, spTotalCols - 6) }, () => strCell('', STYLES.metaValue)),
  ]);
  spaceHeights.push({ hpt: 24 });
  if (spTotalCols > 6) {
    spaceMerges.push({ s: { r: 1, c: 5 }, e: { r: 1, c: spTotalCols - 1 } });
  }

  // Row 2: Spacer
  spaceRows.push([]);
  spaceHeights.push({ hpt: 10 });

  // Row 3: Headers
  spaceRows.push(
    spaceHeaders.map((h, i) => strCell(h, i < 5 ? STYLES.tableHeaderHighlight : STYLES.tableHeader))
  );
  spaceHeights.push({ hpt: 48 });

  // Row 4: Units Row
  spaceRows.push(
    [
      '',
      'الوحدة',
      blockHasAp ? 'م / م²' : 'م',
      blockHasAp ? 'م / م.ط' : 'م',
      'م',
      ...blockActiveStandardCols.map((c) => c.unit),
      ...blockActiveCustomCols.map((c) => c.unit),
      '',
    ].map((u) => strCell(u, STYLES.unitsHeader))
  );
  spaceHeights.push({ hpt: 22 });

  const spDataStartExcelRow = spaceRows.length + 1;
  const spTotalsByKey = new Map<string, number>();

  buildBlockSpaceMatrixRows({
    block,
    stdCols: blockActiveStandardCols,
    customCols: blockActiveCustomCols,
    firstColMode: 'floor',
    includeFloorInSpaceTitle: false,
    includeSubRoomsInNotes: true,
    ensureAtLeastOneRow: true,
    rows: spaceRows,
    heights: spaceHeights,
    totalsByKey: spTotalsByKey,
  });

  const spDataEndExcelRow = spaceRows.length;
  const spSubRowIdx = spaceRows.length;
  const spSubRow: StyledCell[] = [
    strCell('إجمالي الكتلة', STYLES.subtotalLabel),
    strCell(block.name || 'الكتلة', STYLES.subtotalLabel),
    strCell('', STYLES.subtotalLabel),
    strCell('', STYLES.subtotalLabel),
    strCell('', STYLES.subtotalLabel),
  ];
  for (let cIdx = spQtyStartCol; cIdx <= spQtyEndCol; cIdx++) {
    const colL = colLetter(cIdx);
    const key = spQtyKeys[cIdx - spQtyStartCol];
    spSubRow.push(
      formulaCell(
        `SUM(${colL}${spDataStartExcelRow}:${colL}${spDataEndExcelRow})`,
        STYLES.subtotalFormula,
        round2(spTotalsByKey.get(key) || 0)
      )
    );
  }
  spSubRow.push(strCell('', STYLES.subtotalLabel));
  spaceRows.push(spSubRow);
  spaceMerges.push({ s: { r: spSubRowIdx, c: 1 }, e: { r: spSubRowIdx, c: 4 } });
  spaceHeights.push({ hpt: 30 });

  spaceRows.push([]);
  spaceHeights.push({ hpt: 10 });
  const spaceSigIdx = spaceRows.length;
  spaceRows.push(
    Array.from({ length: spTotalCols }, (_, i) =>
      strCell(i === 0 ? `حقوق الملكية والبرمجة: ${cleanSignature}` : '', blockSigStyle)
    )
  );
  spaceHeights.push({ hpt: 24 });
  spaceMerges.push({ s: { r: spaceSigIdx, c: 0 }, e: { r: spaceSigIdx, c: spTotalCols - 1 } });

  const spColWidths = Array.from({ length: spTotalCols }, (_, i) => {
    if (i === 0) return 22;
    if (i === 1) return 32;
    if (i >= 2 && i <= 4) return blockHasAp ? 15 : 13.5;
    if (i === spTotalCols - 1) return 44;
    return 16;
  });
  spaceHeights[3] = { hpt: estimateHeaderRowHeight(spaceHeaders, spColWidths, 48) };
  const wsSpaces = XLSX.utils.aoa_to_sheet(spaceRows);
  wsSpaces['!merges'] = spaceMerges;
  wsSpaces['!views'] = [{ rightToLeft: true, state: 'frozen', xSplit: 0, ySplit: 5 }];
  wsSpaces['!autofilter'] = {
    ref: `A4:${colLetter(spTotalCols - 1)}${Math.max(5, spDataEndExcelRow)}`,
  };
  wsSpaces['!rows'] = spaceHeights;
  wsSpaces['!cols'] = spColWidths.map((wch) => ({ wch }));

  XLSX.utils.book_append_sheet(wb, wsSummary, 'ملخص الكتلة والتكلفة');
  XLSX.utils.book_append_sheet(wb, wsPricing, 'تفاصيل الأسعار والكميات');
  XLSX.utils.book_append_sheet(wb, wsSpaces, 'تفاصيل الفراغات');

  // Append new جدول الكلف التقريبية sheet(s) for this block export as well
  appendApproxCostSheets({
    wb,
    project,
    blocks: [block],
    includeQuickMeasure: false,
    resolvedUnitPrices: resolvedPrices,
    cleanSignature,
    wastageOptions,
  });

  return wb;
}

export async function exportBlockToExcel(
  project: Project,
  block: Block,
  effectiveUnitPrices?: Record<string, number>,
  ownerSignature = '© م. محمد عواد — جميع الحقوق محفوظة',
  wastageOptions?: ExcelWastageExportOptions
): Promise<DownloadOfflineResult> {
  const cleanSignature = (ownerSignature || '').trim() || '© م. محمد عواد — جميع الحقوق محفوظة';
  const wb = buildBlockExcelWorkbook(
    project,
    block,
    effectiveUnitPrices,
    cleanSignature,
    wastageOptions
  );
  const safeBlockName = sanitizeDownloadFilename(block.name || 'Block', 'Block');
  const datePart = sanitizeDownloadFilename(
    project.date || new Date().toISOString().slice(0, 10),
    new Date().toISOString().slice(0, 10)
  );
  const xlsxOut = await writeProtectedSheetJsWorkbook(XLSX, wb, cleanSignature);
  return downloadXlsxBufferOffline(xlsxOut, `${safeBlockName}_${datePart}.xlsx`);
}
