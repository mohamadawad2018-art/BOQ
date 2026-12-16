import XLSX from 'xlsx-js-style';
import { Block, Project } from '../types/boq';
import {
  buildBlockWorksDescription,
  calculateBlockGeneralWorks,
  calculateBlockSummary,
  calculateQuickMeasureBOQ,
  calculateSpace,
  collectProjectCustomColumns,
  getTotalRoofWaterproofingArea,
  isBathroomSpaceType,
  resolveEffectiveSubRooms,
  round2,
  safeNum,
  STANDARD_BOQ_COLUMNS,
} from '../utils/calculations';
import { buildDetailedBOQGroups } from '../utils/detailedBoqExport';
import { getItemKindLabel } from '../utils/quickMeasure';
import {
  type DownloadOfflineResult,
  downloadXlsxBufferOffline,
  sanitizeDownloadFilename,
} from '../utils/mobileDownload';
import { writeProtectedSheetJsWorkbook } from '../utils/excelProtection';
import { formatFloorMatchLabel, getFloorHeight } from '../utils/cadGeometry';

type CellStyle = Record<string, unknown>;

interface StyledCell {
  v?: string | number;
  f?: string;
  t?: 's' | 'n' | 'b';
  s?: CellStyle;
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
    numFmt: '#,##0.##',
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
    numFmt: '#,##0.##',
  }),
  summaryTotalCol: (zebra: boolean) => ({
    font: { name: FONT_NAME, sz: 10, bold: true, color: { rgb: '065F46' } },
    fill: { patternType: 'solid', fgColor: { rgb: zebra ? 'D1FAE5' : 'ECFDF5' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    border: THIN_BORDER,
    numFmt: '#,##0.##',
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
    numFmt: '#,##0.##',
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
    numFmt: '#,##0.##',
  },
};

function strCell(v: string, s: CellStyle): StyledCell {
  return { v, t: 's', s };
}

function numCell(v: number, s: CellStyle): StyledCell {
  return { v, t: 'n', s };
}

function formulaCell(f: string, s: CellStyle, v = 0): StyledCell {
  return { f, v, t: 'n', s };
}

function estimateRowHeight(texts: string[], colChars: number, minHeight = 26): number {
  let maxLines = 1;
  for (const t of texts) {
    if (!t) continue;
    const explicitLines = t.split('\n');
    let count = 0;
    for (const line of explicitLines) {
      count += Math.max(1, Math.ceil(line.length / Math.max(8, colChars)));
    }
    if (count > maxLines) maxLines = count;
  }
  return Math.max(minHeight, Math.min(120, maxLines * 17 + 10));
}

export function buildProjectExcelWorkbook(
  project: Project,
  ownerSignature = '© م. محمد عواد — جميع الحقوق محفوظة',
  effectiveUnitPrices?: Record<string, number>
): XLSX.WorkBook {
  const resolvedUnitPrices = effectiveUnitPrices || project.unitPrices;
  const wb = XLSX.utils.book_new();
  const cleanSignature = ownerSignature.trim() || '© م. محمد عواد — جميع الحقوق محفوظة';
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
  const blockNames = project.blocks.map((b) => b.name.trim()).filter(Boolean);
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
  const wsDetTotalCols = 10;

  // Row 0: Title Banner
  wsDetRows.push(
    Array.from({ length: wsDetTotalCols }, (_, i) =>
      strCell(
        i === 0
          ? `كشف الكميات المفصل والتسعير — ${project.name || 'مشروع تأهيل'}${
              buildingHeaderLabel ? ` — البناء: ${buildingHeaderLabel}` : ''
            }`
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
    strCell('', STYLES.metaValue),
  ]);
  wsDetHeights.push({ hpt: 26 });
  wsDetMerges.push({ s: { r: 1, c: 1 }, e: { r: 1, c: 2 } });
  wsDetMerges.push({ s: { r: 1, c: 8 }, e: { r: 1, c: 9 } });

  // Row 2: Buildings & Floors / Floor-Matching Summary
  wsDetRows.push([
    strCell('الأبنية والطوابق', STYLES.metaLabel),
    strCell('', STYLES.metaLabel),
    ...Array.from({ length: wsDetTotalCols - 2 }, (_, i) =>
      strCell(i === 0 ? floorsSummaryText : '', STYLES.metaValue)
    ),
  ]);
  wsDetHeights.push({ hpt: estimateRowHeight([floorsSummaryText], 95, 24) });
  wsDetMerges.push({ s: { r: 2, c: 0 }, e: { r: 2, c: 1 } });
  wsDetMerges.push({ s: { r: 2, c: 2 }, e: { r: 2, c: wsDetTotalCols - 1 } });

  // Row 3: Spacer
  wsDetRows.push([]);
  wsDetHeights.push({ hpt: 10 });

  // Row 4: Headers
  const detHeaders = [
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
      strCell(h, i === 6 || i === 8 ? STYLES.tableHeaderHighlight : STYLES.tableHeader)
    )
  );
  wsDetHeights.push({ hpt: 44 });

  // Row 5: Sub-header guide strip
  wsDetRows.push(
    [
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
    ].map((t) => strCell(t, STYLES.unitsHeader))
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

  if (detailedGroups.length === 0) {
    const emptyR = wsDetRows.length + 1;
    wsDetRows.push([
      numCell(1, STYLES.dimCell(false)),
      strCell('—', STYLES.dimCell(false)),
      strCell('أساسي', kindCellStyle('basic', false)),
      strCell('لا توجد بنود أو عناصر مسجّلة في هذا المشروع حتى الآن', STYLES.textCell(false)),
      numCell(0, STYLES.dimCell(false)),
      strCell('-', STYLES.unitsHeader),
      numCell(0, STYLES.qtyCell(false, false)),
      numCell(0, STYLES.qtyCell(false, false)),
      formulaCell(`G${emptyR}*H${emptyR}`, STYLES.summaryTotalCol(false), 0),
      strCell('استخدم دفتر الرسم أو القياس الحر أو المسح الميداني لإضافة البنود', STYLES.textCell(false)),
    ]);
    wsDetHeights.push({ hpt: 28 });
  } else {
    detailedGroups.forEach((group, gIdx) => {
      const unitPrice = round2(safeNum(resolvedUnitPrices[group.boqKey]));
      const kindLabel = getItemKindLabel(group.itemKind);
      const subStartExcelRow = wsDetRows.length + 1;
      let groupCountSum = 0;
      let groupQtySum = 0;
      let groupCostSum = 0;

      group.subRows.forEach((sub, sIdx) => {
        const zebra = sIdx % 2 === 1;
        const excelRow = wsDetRows.length + 1;
        const subCount = round2(sub.count);
        const subQty = round2(sub.qty);
        const subCost = round2(subQty * unitPrice);
        groupCountSum += subCount;
        groupQtySum += subQty;
        groupCostSum += subCost;

        wsDetRows.push([
          strCell(`${gIdx + 1}.${sIdx + 1}`, STYLES.dimCell(zebra)),
          strCell(sub.floorLabel || 'عام', STYLES.textCell(zebra)),
          strCell(kindLabel, kindCellStyle(group.itemKind, zebra)),
          strCell(sub.itemAndDims, STYLES.textCell(zebra)),
          numCell(subCount, STYLES.dimCell(zebra)),
          strCell(group.unit, STYLES.unitsHeader),
          numCell(subQty, STYLES.qtyCell(zebra, subQty > 0)),
          numCell(unitPrice, STYLES.qtyCell(zebra, unitPrice > 0)),
          formulaCell(`G${excelRow}*H${excelRow}`, STYLES.summaryTotalCol(zebra), subCost),
          strCell(sub.notes, STYLES.textCell(zebra)),
        ]);
        wsDetHeights.push({
          hpt: Math.max(
            estimateRowHeight([sub.floorLabel || ''], 18, 26),
            estimateRowHeight([sub.itemAndDims], 28, 26),
            estimateRowHeight([sub.notes], 42, 26)
          ),
        });
      });

      const subEndExcelRow = wsDetRows.length;
      const subtotalExcelRow = wsDetRows.length + 1;
      const roundedGroupCost = round2(groupCostSum);

      wsDetRows.push([
        numCell(gIdx + 1, STYLES.subtotalLabel),
        strCell('كافة الطوابق', STYLES.subtotalLabel),
        strCell(kindLabel, STYLES.subtotalLabel),
        strCell(`إجمالي البند: ${group.name}`, STYLES.subtotalLabel),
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
        numCell(unitPrice, STYLES.subtotalFormula),
        formulaCell(
          `SUM(I${subStartExcelRow}:I${subEndExcelRow})`,
          STYLES.subtotalFormula,
          roundedGroupCost
        ),
        strCell(`مجموع (${group.subRows.length}) عنصر ضمن ${group.name}`, STYLES.subtotalLabel),
      ]);
      wsDetHeights.push({ hpt: 30 });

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
      return `SUM(${rowNumbers.map((r) => `I${r}`).join(',')})`;
    }
    return rowNumbers.map((r) => `I${r}`).join('+');
  };

  const summaryFirstExcelRow = wsDetRows.length + 1;

  // 1. Basic items total
  const basicSummaryRowIdx = wsDetRows.length;
  wsDetRows.push([
    strCell('', STYLES.subtotalLabel),
    strCell('', STYLES.subtotalLabel),
    strCell('أساسي', STYLES.subtotalLabel),
    strCell(`إجمالي البنود الأساسية (${basicSubtotalRows.length} بند)`, STYLES.subtotalLabel),
    strCell('', STYLES.subtotalLabel),
    strCell('', STYLES.subtotalLabel),
    strCell('', STYLES.subtotalLabel),
    strCell(currency, STYLES.subtotalLabel),
    basicSubtotalRows.length > 0
      ? formulaCell(
          buildSumFormula(basicSubtotalRows),
          STYLES.subtotalFormula,
          round2(basicCostSum)
        )
      : numCell(0, STYLES.subtotalFormula),
    strCell('مجموع قيم البنود الأساسية المعتمدة', STYLES.subtotalLabel),
  ]);
  wsDetHeights.push({ hpt: 28 });
  wsDetMerges.push({ s: { r: basicSummaryRowIdx, c: 3 }, e: { r: basicSummaryRowIdx, c: 6 } });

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
      strCell('', STYLES.subtotalLabel),
      strCell('', STYLES.subtotalLabel),
      strCell('', STYLES.subtotalLabel),
      strCell(currency, STYLES.subtotalLabel),
      formulaCell(
        buildSumFormula(modifiedSpecSubtotalRows),
        STYLES.subtotalFormula,
        round2(modifiedSpecCostSum)
      ),
      strCell('مجموع بنود تعديل توصيف الجهة', STYLES.subtotalLabel),
    ]);
    wsDetHeights.push({ hpt: 28 });
    wsDetMerges.push({ s: { r: modSummaryRowIdx, c: 3 }, e: { r: modSummaryRowIdx, c: 6 } });
  }

  // 3. Added new items total
  const addedSummaryRowIdx = wsDetRows.length;
  wsDetRows.push([
    strCell('', STYLES.subtotalLabel),
    strCell('', STYLES.subtotalLabel),
    strCell('مضاف جديد', STYLES.subtotalLabel),
    strCell(`إجمالي البنود المضافة جديدة (${addedSubtotalRows.length} بند)`, STYLES.subtotalLabel),
    strCell('', STYLES.subtotalLabel),
    strCell('', STYLES.subtotalLabel),
    strCell('', STYLES.subtotalLabel),
    strCell(currency, STYLES.subtotalLabel),
    addedSubtotalRows.length > 0
      ? formulaCell(
          buildSumFormula(addedSubtotalRows),
          STYLES.subtotalFormula,
          round2(addedCostSum)
        )
      : numCell(0, STYLES.subtotalFormula),
    strCell('مجموع قيم البنود المضافة الجديدة', STYLES.subtotalLabel),
  ]);
  wsDetHeights.push({ hpt: 28 });
  wsDetMerges.push({ s: { r: addedSummaryRowIdx, c: 3 }, e: { r: addedSummaryRowIdx, c: 6 } });

  const summaryLastExcelRow = wsDetRows.length;
  const grandTotalSum = round2(basicCostSum + modifiedSpecCostSum + addedCostSum);

  // 4. Final Grand Total
  const grandSummaryRowIdx = wsDetRows.length;
  wsDetRows.push([
    strCell('', STYLES.grandTotalLabel),
    strCell('', STYLES.grandTotalLabel),
    strCell('الإجمالي', STYLES.grandTotalLabel),
    strCell('الإجمالي العام النهائي للمشروع', STYLES.grandTotalLabel),
    strCell('', STYLES.grandTotalLabel),
    strCell('', STYLES.grandTotalLabel),
    strCell('', STYLES.grandTotalLabel),
    strCell(currency, STYLES.grandTotalLabel),
    formulaCell(
      `SUM(I${summaryFirstExcelRow}:I${summaryLastExcelRow})`,
      STYLES.grandTotalFormula,
      grandTotalSum
    ),
    strCell(
      `إجمالي الكشف النهائي (${detailedGroups.length} بند رئيسي)`,
      STYLES.grandTotalLabel
    ),
  ]);
  wsDetHeights.push({ hpt: 34 });
  wsDetMerges.push({ s: { r: grandSummaryRowIdx, c: 3 }, e: { r: grandSummaryRowIdx, c: 6 } });

  // General Notes & Signature
  wsDetRows.push([]);
  wsDetHeights.push({ hpt: 10 });

  const detSiteNoteIdx = wsDetRows.length;
  const detSiteNoteText =
    project.generalNotes.trim() || 'لا توجد ملاحظات عامة مسجّلة للموقع.';
  wsDetRows.push([
    strCell('ملاحظات الموقع العامة', STYLES.noteLabel),
    ...Array.from({ length: wsDetTotalCols - 1 }, (_, i) =>
      strCell(i === 0 ? detSiteNoteText : '', STYLES.noteContent)
    ),
  ]);
  wsDetMerges.push({
    s: { r: detSiteNoteIdx, c: 1 },
    e: { r: detSiteNoteIdx, c: wsDetTotalCols - 1 },
  });
  wsDetHeights.push({ hpt: estimateRowHeight([detSiteNoteText], 85, 30) });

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
  wsDetHeights.push({ hpt: 24 });

  const wsDetailed = XLSX.utils.aoa_to_sheet(wsDetRows);
  wsDetailed['!views'] = [{ rightToLeft: true, state: 'frozen', xSplit: 4, ySplit: 6 }];
  wsDetailed['!merges'] = wsDetMerges;
  wsDetailed['!rows'] = wsDetHeights;
  wsDetailed['!cols'] = [
    { wch: 7.5 }, // م
    { wch: 19 }, // الطابق
    { wch: 14 }, // نوع البند
    { wch: 34 }, // البند / العنصر والمقاسات
    { wch: 9.5 }, // العدد
    { wch: 9.5 }, // الوحدة
    { wch: 15 }, // الكمية / الوزن
    { wch: 14 }, // سعر الوحدة
    { wch: 16 }, // الإجمالي
    { wch: 52 }, // ملاحظات الموقع والتفاصيل الحسابية
  ];

  XLSX.utils.book_append_sheet(wb, wsDetailed, 'الكشف المفصل والتسعير');

  // =========================================================================
  // WORKSHEET 1: تفاصيل الفراغات
  // Starts Left-to-Right (LTR): البناء | الفراغ | الطول | العرض | الارتفاع
  // Followed ONLY by non-zero standard BOQ columns + non-zero custom columns + ملاحظات الفراغ
  // =========================================================================
  const fixedHeaders = ['البناء', 'الفراغ', 'الطول', 'العرض', 'الارتفاع'];
  const boqHeaders = activeStandardCols.map((c) => c.label);
  const customHeaders = activeCustomCols.map((c) => `${c.name}\n(${c.unit})`);
  const headers = [...fixedHeaders, ...boqHeaders, ...customHeaders, 'ملاحظات الفراغ'];

  const totalCols = headers.length;
  const qtyStartCol = fixedHeaders.length;
  const qtyEndCol = qtyStartCol + activeStandardCols.length + activeCustomCols.length - 1;

  const ws1Rows: StyledCell[][] = [];
  const ws1RowHeights: { hpt: number }[] = [];
  const ws1Merges: { s: { r: number; c: number }; e: { r: number; c: number } }[] = [];

  // Row 0: Merged Title Banner
  const titleRow: StyledCell[] = Array.from({ length: totalCols }, (_, i) =>
    strCell(
      i === 0 ? `تقرير حصر الكميات الهندسي (BOQ) — ${project.name || 'مشروع تأهيل'}` : '',
      STYLES.titleBanner
    )
  );
  ws1Rows.push(titleRow);
  ws1RowHeights.push({ hpt: 36 });
  ws1Merges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: Math.min(11, totalCols - 1) } });

  // Row 1: Project Metadata Bar (fits compactly even if very few columns)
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
          strCell('', STYLES.metaValue),
        ]
      : [
          strCell('اسم المشروع', STYLES.metaLabel),
          strCell(project.name || '-', STYLES.metaValue),
          strCell('الموقع', STYLES.metaLabel),
          strCell(project.location || '-', STYLES.metaValue),
          strCell('التاريخ', STYLES.metaLabel),
          strCell(project.date || '-', STYLES.metaValue),
        ];
  ws1Rows.push(metaRow);
  ws1RowHeights.push({ hpt: 26 });
  if (totalCols >= 8) {
    ws1Merges.push({ s: { r: 1, c: 3 }, e: { r: 1, c: 4 } });
    ws1Merges.push({ s: { r: 1, c: 6 }, e: { r: 1, c: 7 } });
  }

  // Row 2: Spacer
  ws1Rows.push([]);
  ws1RowHeights.push({ hpt: 10 });

  // Row 3: Column Headers (tall wrapped row so long Arabic labels stack neatly)
  ws1Rows.push(
    headers.map((h, i) =>
      strCell(h, i < 5 ? STYLES.tableHeaderHighlight : STYLES.tableHeader)
    )
  );
  ws1RowHeights.push({ hpt: 44 });

  // Row 4: Units Reference Row
  const unitsText = [
    '',
    'الوحدة',
    'م',
    'م',
    'م',
    ...activeStandardCols.map((c) => c.unit),
    ...activeCustomCols.map((c) => c.unit),
    '',
  ];
  ws1Rows.push(unitsText.map((u) => strCell(u, STYLES.unitsHeader)));
  ws1RowHeights.push({ hpt: 22 });

  const blockSubtotalRowMap: { blockName: string; excelRow: number }[] = [];

  for (const block of project.blocks) {
    const blockStartExcelRow = ws1Rows.length + 1;
    let rowCounter = 0;

    for (const floor of block.floors) {
      for (const space of floor.spaces) {
        const zebra = rowCounter % 2 === 1;
        rowCounter++;

        const calc = calculateSpace(space);
        const multSuffix = calc.multiplier > 1 ? ` (×${calc.multiplier})` : '';
        const subSuffix = isBathroomSpaceType(space.spaceType)
          ? `\n[${space.subRooms.length} فراغات فرعية]`
          : '';
        const spaceTitle = `${floor.name} - ${space.name}${multSuffix}${subSuffix}`;

        const row: StyledCell[] = [
          strCell(block.name, STYLES.blockNameCell(zebra)),
          strCell(spaceTitle, STYLES.textCell(zebra)),
          numCell(round2(safeNum(space.length)), STYLES.dimCell(zebra)),
          numCell(round2(safeNum(space.width)), STYLES.dimCell(zebra)),
          numCell(round2(safeNum(space.height)), STYLES.dimCell(zebra)),
        ];

        for (const col of activeStandardCols) {
          const val = round2(calc.boq[col.key]);
          row.push(numCell(val > 0 ? val : 0, STYLES.qtyCell(zebra, val > 0)));
        }
        for (const c of activeCustomCols) {
          const val = round2(calc.boq.custom[c.key] || 0);
          row.push(numCell(val > 0 ? val : 0, STYLES.qtyCell(zebra, val > 0)));
        }

        const noteParts: string[] = [];
        if (space.note.trim()) noteParts.push(space.note.trim());
        if (calc.multiplier > 1) {
          noteParts.push(`عدد الفراغات المتماثلة: ${calc.multiplier}`);
        }
        if (isBathroomSpaceType(space.spaceType) && space.subRooms.length > 0) {
          const resolved = resolveEffectiveSubRooms(space.subRooms);
          const dimsStr = resolved
            .map((sr) => `${sr.label}: ${sr.length}×${sr.width}×${sr.height}م`)
            .join(' | ');
          noteParts.push(`فراغات فرعية (${resolved.length}): ${dimsStr}`);
        }
        const finalNote = noteParts.join('\n');
        row.push(strCell(finalNote, STYLES.textCell(zebra)));

        ws1Rows.push(row);
        ws1RowHeights.push({
          hpt: Math.max(
            estimateRowHeight([spaceTitle], 22, 26),
            estimateRowHeight([finalNote], 28, 26)
          ),
        });
      }
    }

    // Block General Works Row
    const gw = calculateBlockGeneralWorks(block);
    const hasGw =
      getTotalRoofWaterproofingArea(gw.boq) > 0 ||
      gw.boq.roofTiles > 0 ||
      gw.boq.tyrolean > 0 ||
      Object.keys(gw.boq.custom).length > 0;

    if (hasGw || ws1Rows.length + 1 === blockStartExcelRow) {
      const zebra = rowCounter % 2 === 1;
      const gwNote =
        block.generalWorks.deductExteriorOpenings && gw.boq.tyrolean > 0
          ? 'الرشة التيرولية محسوبة بعد خصم الفتحات الخارجية'
          : '';
      const gwRow: StyledCell[] = [
        strCell(block.name, STYLES.blockNameCell(zebra)),
        strCell('الأعمال الكلية للكتلة', STYLES.textCell(zebra)),
        strCell('-', STYLES.dimCell(zebra)),
        strCell('-', STYLES.dimCell(zebra)),
        strCell('-', STYLES.dimCell(zebra)),
      ];

      for (const col of activeStandardCols) {
        const val = round2(gw.boq[col.key]);
        gwRow.push(numCell(val > 0 ? val : 0, STYLES.qtyCell(zebra, val > 0)));
      }
      for (const c of activeCustomCols) {
        const val = round2(gw.boq.custom[c.key] || 0);
        gwRow.push(numCell(val > 0 ? val : 0, STYLES.qtyCell(zebra, val > 0)));
      }
      gwRow.push(strCell(gwNote, STYLES.textCell(zebra)));
      ws1Rows.push(gwRow);
      ws1RowHeights.push({ hpt: estimateRowHeight([gwNote], 28, 26) });
    }

    const blockEndExcelRow = ws1Rows.length;
    const subtotalExcelRow = ws1Rows.length + 1;

    // Highlighted Block Subtotal Row with live Excel =SUM(...) formulas
    const subtotalRow: StyledCell[] = [
      strCell('إجمالي الكتلة', STYLES.subtotalLabel),
      strCell(block.name, STYLES.subtotalLabel),
      strCell('', STYLES.subtotalLabel),
      strCell('', STYLES.subtotalLabel),
      strCell('', STYLES.subtotalLabel),
    ];
    for (let cIdx = qtyStartCol; cIdx <= qtyEndCol; cIdx++) {
      const colL = colLetter(cIdx);
      subtotalRow.push(
        formulaCell(`SUM(${colL}${blockStartExcelRow}:${colL}${blockEndExcelRow})`, STYLES.subtotalFormula)
      );
    }
    subtotalRow.push(strCell('', STYLES.subtotalLabel));
    ws1Rows.push(subtotalRow);
    ws1RowHeights.push({ hpt: 30 });

    blockSubtotalRowMap.push({ blockName: block.name, excelRow: subtotalExcelRow });

    // Dedicated row underneath subtotal for ملاحظات البناء العامة (merged cleanly!)
    if (block.generalNotes.trim()) {
      const noteRowIdx = ws1Rows.length;
      const noteText = `${block.name}: ${block.generalNotes.trim()}`;
      const noteRow: StyledCell[] = [
        strCell('ملاحظات البناء العامة', STYLES.noteLabel),
        ...Array.from({ length: Math.min(11, totalCols - 1) }, (_, idx) =>
          strCell(idx === 0 ? noteText : '', STYLES.noteContent)
        ),
      ];
      ws1Rows.push(noteRow);
      ws1Merges.push({
        s: { r: noteRowIdx, c: 1 },
        e: { r: noteRowIdx, c: Math.min(11, totalCols - 1) },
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
    const qmRow: StyledCell[] = [
      strCell(qmDisplayLabel, STYLES.blockNameCell(false)),
      strCell(
        `بنود القياس الحر (${(project.quickMeasureItems || []).length} بند)`,
        STYLES.textCell(false)
      ),
      strCell('-', STYLES.dimCell(false)),
      strCell('-', STYLES.dimCell(false)),
      strCell('-', STYLES.dimCell(false)),
    ];
    for (const col of activeStandardCols) {
      const val = round2(qmBOQ[col.key]);
      qmRow.push(numCell(val > 0 ? val : 0, STYLES.qtyCell(false, val > 0)));
    }
    for (const c of activeCustomCols) {
      const val = round2(qmBOQ.custom[c.key] || 0);
      qmRow.push(numCell(val > 0 ? val : 0, STYLES.qtyCell(false, val > 0)));
    }
    qmRow.push(
      strCell('التفاصيل الحسابية ومقاسات العناصر في ورقة «الكشف المفصل والتسعير»', STYLES.textCell(false))
    );
    ws1Rows.push(qmRow);
    ws1RowHeights.push({ hpt: 28 });

    const qmSubtotalExcelRow = ws1Rows.length + 1;
    const qmSubtotalRow: StyledCell[] = [
      strCell('إجمالي الكتلة', STYLES.subtotalLabel),
      strCell(qmDisplayLabel, STYLES.subtotalLabel),
      strCell('', STYLES.subtotalLabel),
      strCell('', STYLES.subtotalLabel),
      strCell('', STYLES.subtotalLabel),
    ];
    for (let cIdx = qtyStartCol; cIdx <= qtyEndCol; cIdx++) {
      const colL = colLetter(cIdx);
      qmSubtotalRow.push(
        formulaCell(`SUM(${colL}${qmStartExcelRow}:${colL}${qmStartExcelRow})`, STYLES.subtotalFormula)
      );
    }
    qmSubtotalRow.push(strCell('', STYLES.subtotalLabel));
    ws1Rows.push(qmSubtotalRow);
    ws1RowHeights.push({ hpt: 30 });

    blockSubtotalRowMap.push({
      blockName: qmBuilding ? `القياس الحر (${qmBuilding})` : 'القياس الحر',
      excelRow: qmSubtotalExcelRow,
    });

    ws1Rows.push([]);
    ws1RowHeights.push({ hpt: 12 });
  }

  // Grand Total Row at bottom of Worksheet 1
  if (blockSubtotalRowMap.length > 0) {
    const grandRow: StyledCell[] = [
      strCell('الإجمالي العام للمشروع', STYLES.grandTotalLabel),
      strCell(project.name || '-', STYLES.grandTotalLabel),
      strCell('', STYLES.grandTotalLabel),
      strCell('', STYLES.grandTotalLabel),
      strCell('', STYLES.grandTotalLabel),
    ];
    for (let cIdx = qtyStartCol; cIdx <= qtyEndCol; cIdx++) {
      const colL = colLetter(cIdx);
      const refs = blockSubtotalRowMap.map((b) => `${colL}${b.excelRow}`).join('+');
      grandRow.push(formulaCell(refs, STYLES.grandTotalFormula));
    }
    grandRow.push(strCell('', STYLES.grandTotalLabel));
    ws1Rows.push(grandRow);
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
  ws1['!views'] = [{ rightToLeft: false, state: 'frozen', xSplit: 2, ySplit: 5 }];
  ws1['!merges'] = ws1Merges;
  ws1['!rows'] = ws1RowHeights;
  ws1['!cols'] = Array.from({ length: totalCols }, (_, i) => {
    if (i === 0) return { wch: 20 }; // البناء
    if (i === 1) return { wch: 28 }; // الفراغ
    if (i >= 2 && i <= 4) return { wch: 9.5 }; // الطول العرض الارتفاع
    if (i === totalCols - 1) return { wch: 34 }; // ملاحظات الفراغ
    return { wch: 13.5 }; // compact balanced width so wrapped 2-line Arabic headers look crisp
  });

  XLSX.utils.book_append_sheet(wb, ws1, 'تفاصيل الفراغات');

  // =========================================================================
  // WORKSHEET 2: الخلاصة الإجمالية
  // =========================================================================
  const summaryHeaders: string[] = [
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
        i === 0 ? `الخلاصة الإجمالية لجدول الكميات (BOQ) — ${project.name || 'مشروع تأهيل'}` : '',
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
  ws2RowHeights.push({ hpt: 26 });
  if (ws2TotalCols > 4) {
    ws2Merges.push({ s: { r: 1, c: 3 }, e: { r: 1, c: ws2TotalCols - 1 } });
  }

  // Row 2: Spacer
  ws2Rows.push([]);
  ws2RowHeights.push({ hpt: 10 });

  // Row 3: Summary Table Headers
  const firstBlockColIdx = 3;
  const lastBlockColIdx = firstBlockColIdx + blockSubtotalRowMap.length - 1;
  const totalQtyColIdx = lastBlockColIdx + 1;
  const unitPriceColIdx = totalQtyColIdx + 1;
  const totalCostColIdx = unitPriceColIdx + 1;

  ws2Rows.push(
    summaryHeaders.map((h, i) =>
      strCell(
        h,
        i === totalQtyColIdx || i === totalCostColIdx
          ? STYLES.tableHeaderHighlight
          : STYLES.tableHeader
      )
    )
  );
  ws2RowHeights.push({ hpt: 40 });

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

  if (!hasActiveSummaryItems) {
    const emptyRow: StyledCell[] = [
      numCell(1, STYLES.dimCell(false)),
      strCell('لا توجد بنود بكميات مسجّلة في هذا المشروع', STYLES.textCell(false)),
      strCell('-', STYLES.unitsHeader),
      ...blockSubtotalRowMap.map(() => numCell(0, STYLES.qtyCell(false, false))),
      numCell(0, STYLES.summaryTotalCol(false)),
      numCell(0, STYLES.qtyCell(false, false)),
      numCell(0, STYLES.summaryTotalCol(false)),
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

      for (const b of blockSubtotalRowMap) {
        row.push(formulaCell(`'تفاصيل الفراغات'!${sheet1ColL}${b.excelRow}`, STYLES.qtyCell(zebra, true)));
      }

      if (blockSubtotalRowMap.length > 0) {
        row.push(
          formulaCell(
            `SUM(${colLetter(firstBlockColIdx)}${excelRow}:${colLetter(lastBlockColIdx)}${excelRow})`,
            STYLES.summaryTotalCol(zebra)
          )
        );
      } else {
        row.push(numCell(0, STYLES.summaryTotalCol(zebra)));
      }

      const unitPrice = round2(safeNum(resolvedUnitPrices[item.key]));
      row.push(numCell(unitPrice, STYLES.qtyCell(zebra, unitPrice > 0)));
      row.push(
        formulaCell(
          `${colLetter(totalQtyColIdx)}${excelRow}*${colLetter(unitPriceColIdx)}${excelRow}`,
          STYLES.summaryTotalCol(zebra)
        )
      );

      ws2Rows.push(row);
      ws2RowHeights.push({ hpt: estimateRowHeight([item.label], 24, 24) });
    });
  }

  const lastItemExcelRow = ws2Rows.length;

  // Grand Cost Total Row
  const costRowIdx = ws2Rows.length;
  const costSummaryRow: StyledCell[] = [
    strCell('', STYLES.grandTotalLabel),
    strCell('التكلفة التقديرية الإجمالية للمشروع', STYLES.grandTotalLabel),
    strCell(currency, STYLES.grandTotalLabel),
    ...blockSubtotalRowMap.map(() => strCell('', STYLES.grandTotalLabel)),
    strCell('', STYLES.grandTotalLabel),
    strCell('', STYLES.grandTotalLabel),
    hasActiveSummaryItems && lastItemExcelRow >= firstItemExcelRow
      ? formulaCell(
          `SUM(${colLetter(totalCostColIdx)}${firstItemExcelRow}:${colLetter(
            totalCostColIdx
          )}${lastItemExcelRow})`,
          STYLES.grandTotalFormula
        )
      : numCell(0, STYLES.grandTotalFormula),
  ];
  ws2Rows.push(costSummaryRow);
  ws2RowHeights.push({ hpt: 34 });
  if (totalCostColIdx > 2) {
    ws2Merges.push({ s: { r: costRowIdx, c: 3 }, e: { r: costRowIdx, c: totalCostColIdx - 1 } });
  }

  // Spacer + ملاحظات الموقع العامة box at bottom
  ws2Rows.push([]);
  ws2RowHeights.push({ hpt: 12 });

  const siteNoteRowIdx = ws2Rows.length;
  const siteNotesText = project.generalNotes.trim() || 'لا توجد ملاحظات عامة مسجّلة للموقع.';
  ws2Rows.push([
    strCell('ملاحظات الموقع العامة', STYLES.noteLabel),
    ...Array.from({ length: ws2TotalCols - 1 }, (_, i) =>
      strCell(i === 0 ? siteNotesText : '', STYLES.noteContent)
    ),
  ]);
  ws2Merges.push({ s: { r: siteNoteRowIdx, c: 1 }, e: { r: siteNoteRowIdx, c: ws2TotalCols - 1 } });
  ws2RowHeights.push({ hpt: estimateRowHeight([siteNotesText], 70, 34) });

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
  ws2RowHeights.push({ hpt: 24 });

  const ws2 = XLSX.utils.aoa_to_sheet(ws2Rows);
  ws2['!views'] = [{ rightToLeft: false, state: 'frozen', xSplit: 3, ySplit: 4 }];
  ws2['!merges'] = ws2Merges;
  ws2['!rows'] = ws2RowHeights;
  ws2['!cols'] = [
    { wch: 6 },
    { wch: 28 },
    { wch: 10 },
    ...blockSubtotalRowMap.map(() => ({ wch: 18 })),
    { wch: 16 },
    { wch: 16 },
    { wch: 18 },
  ];

  XLSX.utils.book_append_sheet(wb, ws2, 'الخلاصة الإجمالية');

  // =========================================================================
  // WORKSHEET 3: ملخص المباني والكتل (Dedicated sheet for all blocks)
  // Columns:
  // 1. اسم الكتلة | 2. عدد الطوابق | 3. مساحة الطابق (م²) | 4. المساحة الإجمالية (م²)
  // 5. التكلفة الكلية | 6. تكلفة المتر المربع الواحد | 7. الأعمال
  // =========================================================================
  const ws3Rows: StyledCell[][] = [];
  const ws3Heights: { hpt: number }[] = [];
  const ws3Merges: { s: { r: number; c: number }; e: { r: number; c: number } }[] = [];

  ws3Rows.push([
    strCell(
      `ملخص المباني والكتل والتكلفة — ${project.name || 'مشروع تأهيل'}`,
      STYLES.titleBanner
    ),
    ...Array.from({ length: 6 }, () => strCell('', STYLES.titleBanner)),
  ]);
  ws3Heights.push({ hpt: 36 });
  ws3Merges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: 6 } });

  ws3Rows.push([
    strCell('اسم المشروع', STYLES.metaLabel),
    strCell(project.name || '-', STYLES.metaValue),
    strCell('الموقع', STYLES.metaLabel),
    strCell(project.location || '-', STYLES.metaValue),
    strCell('', STYLES.metaValue),
    strCell('التاريخ', STYLES.metaLabel),
    strCell(project.date || '-', STYLES.metaValue),
  ]);
  ws3Heights.push({ hpt: 26 });
  ws3Merges.push({ s: { r: 1, c: 3 }, e: { r: 1, c: 4 } });

  ws3Rows.push([]);
  ws3Heights.push({ hpt: 12 });

  ws3Rows.push([
    strCell('اسم الكتلة', STYLES.tableHeaderHighlight),
    strCell('عدد الطوابق', STYLES.tableHeader),
    strCell('مساحة الطابق (م²)', STYLES.tableHeader),
    strCell('المساحة الإجمالية (م²)', STYLES.tableHeaderHighlight),
    strCell(`التكلفة الكلية (${currency})`, STYLES.tableHeaderHighlight),
    strCell(`تكلفة المتر المربع الواحد (${currency}/م²)`, STYLES.tableHeaderHighlight),
    strCell('الأعمال', STYLES.tableHeader),
  ]);
  ws3Heights.push({ hpt: 42 });

  const ws3FirstBlockExcelRow = ws3Rows.length + 1;
  const priceColLetter = colLetter(unitPriceColIdx);

  project.blocks.forEach((block, bIdx) => {
    const zebra = bIdx % 2 === 1;
    const excelRow = ws3Rows.length + 1;
    const blockSummary = calculateBlockSummary(block);
    const floorsCount = Math.max(1, block.floors.length);
    const totalFloorArea = round2(blockSummary.totalFloorArea);
    const singleFloorArea = floorsCount > 0 ? round2(totalFloorArea / floorsCount) : 0;
    const worksText = buildBlockWorksDescription(blockSummary.boq, customCols);
    const blockColLetter = colLetter(firstBlockColIdx + bIdx);

    const totalCostCell =
      hasActiveSummaryItems && lastItemExcelRow >= firstItemExcelRow
        ? formulaCell(
            `SUMPRODUCT('الخلاصة الإجمالية'!${blockColLetter}${firstItemExcelRow}:${blockColLetter}${lastItemExcelRow},'الخلاصة الإجمالية'!${priceColLetter}${firstItemExcelRow}:${priceColLetter}${lastItemExcelRow})`,
            STYLES.summaryTotalCol(zebra)
          )
        : numCell(0, STYLES.summaryTotalCol(zebra));

    ws3Rows.push([
      strCell(block.name || `كتلة ${bIdx + 1}`, STYLES.blockNameCell(zebra)),
      numCell(floorsCount, STYLES.dimCell(zebra)),
      numCell(singleFloorArea, STYLES.dimCell(zebra)),
      formulaCell(`B${excelRow}*C${excelRow}`, STYLES.summaryTotalCol(zebra)),
      totalCostCell,
      formulaCell(`IF(D${excelRow}>0,E${excelRow}/D${excelRow},0)`, STYLES.subtotalFormula),
      strCell(worksText, STYLES.textCell(zebra)),
    ]);
    ws3Heights.push({ hpt: Math.max(46, estimateRowHeight([worksText], 48, 46)) });
  });

  const ws3LastBlockExcelRow = ws3Rows.length;

  if (project.blocks.length > 0) {
    const grandExcelRow = ws3Rows.length + 1;
    ws3Rows.push([
      strCell('الإجمالي العام لجميع الكتل', STYLES.grandTotalLabel),
      formulaCell(
        `SUM(B${ws3FirstBlockExcelRow}:B${ws3LastBlockExcelRow})`,
        STYLES.grandTotalFormula
      ),
      strCell('-', STYLES.grandTotalLabel),
      formulaCell(
        `SUM(D${ws3FirstBlockExcelRow}:D${ws3LastBlockExcelRow})`,
        STYLES.grandTotalFormula
      ),
      formulaCell(
        `SUM(E${ws3FirstBlockExcelRow}:E${ws3LastBlockExcelRow})`,
        STYLES.grandTotalFormula
      ),
      formulaCell(
        `IF(D${grandExcelRow}>0,E${grandExcelRow}/D${grandExcelRow},0)`,
        STYLES.grandTotalFormula
      ),
      strCell(`عدد الكتل الإجمالي: ${project.blocks.length}`, STYLES.grandTotalLabel),
    ]);
    ws3Heights.push({ hpt: 34 });
  }

  ws3Rows.push([]);
  ws3Heights.push({ hpt: 12 });

  const ws3SigIdx = ws3Rows.length;
  ws3Rows.push(
    Array.from({ length: 7 }, (_, i) =>
      strCell(i === 0 ? `حقوق الملكية والبرمجة: ${cleanSignature}` : '', signatureStyle)
    )
  );
  ws3Merges.push({ s: { r: ws3SigIdx, c: 0 }, e: { r: ws3SigIdx, c: 6 } });
  ws3Heights.push({ hpt: 24 });

  const ws3 = XLSX.utils.aoa_to_sheet(ws3Rows);
  ws3['!views'] = [{ rightToLeft: false, state: 'frozen', xSplit: 1, ySplit: 4 }];
  ws3['!merges'] = ws3Merges;
  ws3['!rows'] = ws3Heights;
  ws3['!cols'] = [
    { wch: 24 }, // اسم الكتلة
    { wch: 13 }, // عدد الطوابق
    { wch: 17 }, // مساحة الطابق
    { wch: 19 }, // المساحة الإجمالية
    { wch: 20 }, // التكلفة الكلية
    { wch: 23 }, // تكلفة المتر المربع الواحد
    { wch: 64 }, // الأعمال
  ];

  XLSX.utils.book_append_sheet(wb, ws3, 'ملخص المباني والكتل');

  return wb;
}

export async function exportProjectToExcel(
  project: Project,
  ownerSignature = '© م. محمد عواد — جميع الحقوق محفوظة',
  effectiveUnitPrices?: Record<string, number>
): Promise<DownloadOfflineResult> {
  const wb = buildProjectExcelWorkbook(project, ownerSignature, effectiveUnitPrices);
  const safeProjectName = sanitizeDownloadFilename(project.name || 'BOQ_Report', 'BOQ_Report');
  const datePart = sanitizeDownloadFilename(
    project.date || new Date().toISOString().slice(0, 10),
    new Date().toISOString().slice(0, 10)
  );
  const xlsxOut = await writeProtectedSheetJsWorkbook(XLSX, wb, ownerSignature);
  return downloadXlsxBufferOffline(xlsxOut, `${safeProjectName}_${datePart}.xlsx`);
}

export async function exportBlockToExcel(
  project: Project,
  block: Block,
  effectiveUnitPrices?: Record<string, number>,
  ownerSignature = '© م. محمد عواد — جميع الحقوق محفوظة'
): Promise<DownloadOfflineResult> {
  const wb = XLSX.utils.book_new();
  const cleanSignature = ownerSignature.trim() || '© م. محمد عواد — جميع الحقوق محفوظة';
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

  pricingRows.push([
    strCell(`تفاصيل الكميات والأسعار — ${block.name || 'الكتلة'}`, STYLES.titleBanner),
    ...Array.from({ length: 5 }, () => strCell('', STYLES.titleBanner)),
  ]);
  pricingHeights.push({ hpt: 34 });
  pricingMerges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: 5 } });

  pricingRows.push([
    strCell('المشروع', STYLES.metaLabel),
    strCell(project.name || '-', STYLES.metaValue),
    strCell('الموقع', STYLES.metaLabel),
    strCell(project.location || '-', STYLES.metaValue),
    strCell('التاريخ', STYLES.metaLabel),
    strCell(project.date || '-', STYLES.metaValue),
  ]);
  pricingHeights.push({ hpt: 24 });

  pricingRows.push([]);
  pricingHeights.push({ hpt: 10 });

  pricingRows.push([
    strCell('م', STYLES.tableHeader),
    strCell('البند', STYLES.tableHeader),
    strCell('الوحدة', STYLES.tableHeader),
    strCell('الكمية', STYLES.tableHeaderHighlight),
    strCell(`السعر الإفرادي (${currency})`, STYLES.tableHeader),
    strCell(`التكلفة الإجمالية (${currency})`, STYLES.tableHeaderHighlight),
  ]);
  pricingHeights.push({ hpt: 34 });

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

  if (allBlockItems.length === 0) {
    pricingRows.push([
      numCell(1, STYLES.dimCell(false)),
      strCell('لا توجد بنود بكميات مسجّلة في هذه الكتلة', STYLES.textCell(false)),
      strCell('-', STYLES.unitsHeader),
      numCell(0, STYLES.qtyCell(false, false)),
      numCell(0, STYLES.qtyCell(false, false)),
      formulaCell(`D${firstPriceExcelRow}*E${firstPriceExcelRow}`, STYLES.summaryTotalCol(false)),
    ]);
    pricingHeights.push({ hpt: 26 });
  } else {
    allBlockItems.forEach((it, idx) => {
      const zebra = idx % 2 === 1;
      const rNum = pricingRows.length + 1;
      const unitPrice = round2(safeNum(resolvedPrices[it.key]));
      pricingRows.push([
        numCell(idx + 1, STYLES.dimCell(zebra)),
        strCell(it.label, STYLES.textCell(zebra)),
        strCell(it.unit, STYLES.unitsHeader),
        numCell(it.qty, STYLES.qtyCell(zebra, true)),
        numCell(unitPrice, STYLES.qtyCell(zebra, unitPrice > 0)),
        formulaCell(`D${rNum}*E${rNum}`, STYLES.summaryTotalCol(zebra)),
      ]);
      pricingHeights.push({ hpt: estimateRowHeight([it.label], 28, 25) });
    });
  }

  const lastPriceExcelRow = pricingRows.length;
  const totalCostExcelRow = pricingRows.length + 1;

  pricingRows.push([
    strCell('', STYLES.grandTotalLabel),
    strCell(`التكلفة الكلية للكتلة (${block.name || 'الكتلة'})`, STYLES.grandTotalLabel),
    strCell(currency, STYLES.grandTotalLabel),
    strCell('', STYLES.grandTotalLabel),
    strCell('', STYLES.grandTotalLabel),
    formulaCell(`SUM(F${firstPriceExcelRow}:F${lastPriceExcelRow})`, STYLES.grandTotalFormula),
  ]);
  pricingHeights.push({ hpt: 32 });
  pricingMerges.push({ s: { r: totalCostExcelRow - 1, c: 3 }, e: { r: totalCostExcelRow - 1, c: 4 } });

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
    Array.from({ length: 6 }, (_, i) =>
      strCell(i === 0 ? `حقوق الملكية والبرمجة: ${cleanSignature}` : '', blockSigStyle)
    )
  );
  pricingHeights.push({ hpt: 24 });
  pricingMerges.push({ s: { r: pricingSigIdx, c: 0 }, e: { r: pricingSigIdx, c: 5 } });

  const wsPricing = XLSX.utils.aoa_to_sheet(pricingRows);
  wsPricing['!views'] = [{ rightToLeft: false, state: 'frozen', xSplit: 2, ySplit: 4 }];
  wsPricing['!merges'] = pricingMerges;
  wsPricing['!rows'] = pricingHeights;
  wsPricing['!cols'] = [
    { wch: 7 },
    { wch: 30 },
    { wch: 11 },
    { wch: 16 },
    { wch: 18 },
    { wch: 20 },
  ];

  // =========================================================================
  // SHEET 1: ملخص الكتلة (Exact Requested Columns)
  // 1. اسم الكتلة
  // 2. عدد الطوابق
  // 3. مساحة الطابق (م²)
  // 4. المساحة الإجمالية (م²) [= عدد الطوابق × مساحة الطابق]
  // 5. التكلفة الكلية [linked to 'تفاصيل الأسعار والكميات']
  // 6. تكلفة المتر المربع الواحد [= التكلفة الكلية / المساحة الإجمالية]
  // 7. الأعمال [تم التأهيل بالكامل يتضمن ما يلي : ...]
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
  summaryRows.push([
    strCell(block.name || 'كتلة بدون اسم', STYLES.blockNameCell(false)),
    numCell(floorsCount, STYLES.dimCell(false)),
    numCell(singleFloorArea, STYLES.dimCell(false)),
    formulaCell(`B${dataExcelRow}*C${dataExcelRow}`, STYLES.summaryTotalCol(false)),
    formulaCell(`'تفاصيل الأسعار والكميات'!F${totalCostExcelRow}`, STYLES.summaryTotalCol(false)),
    formulaCell(`IF(D${dataExcelRow}>0,E${dataExcelRow}/D${dataExcelRow},0)`, STYLES.subtotalFormula),
    strCell(worksText, STYLES.textCell(false)),
  ]);
  summaryHeights.push({ hpt: Math.max(48, estimateRowHeight([worksText], 46, 48)) });

  summaryRows.push([]);
  summaryHeights.push({ hpt: 14 });

  if (block.generalNotes.trim()) {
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
  wsSummary['!views'] = [{ rightToLeft: false }];
  wsSummary['!merges'] = summaryMerges;
  wsSummary['!rows'] = summaryHeights;
  wsSummary['!cols'] = [
    { wch: 24 }, // اسم الكتلة
    { wch: 13 }, // عدد الطوابق
    { wch: 17 }, // مساحة الطابق
    { wch: 19 }, // المساحة الإجمالية
    { wch: 19 }, // التكلفة الكلية
    { wch: 23 }, // تكلفة المتر المربع الواحد
    { wch: 62 }, // الأعمال
  ];

  // =========================================================================
  // SHEET 3: تفاصيل الفراغات للكتلة (فقط البنود ذات الكمية > 0)
  // =========================================================================
  const blockActiveStandardCols = STANDARD_BOQ_COLUMNS.filter(
    (c) => round2(blockSummary.boq[c.key]) > 0
  );
  const blockActiveCustomCols = customCols.filter(
    (c) => round2(blockSummary.boq.custom[c.key] || 0) > 0
  );

  const spaceHeaders = [
    'الطابق',
    'الفراغ',
    'الطول',
    'العرض',
    'الارتفاع',
    ...blockActiveStandardCols.map((c) => c.label),
    ...blockActiveCustomCols.map((c) => `${c.name}\n(${c.unit})`),
    'ملاحظات',
  ];
  const spaceRows: StyledCell[][] = [];
  const spaceHeights: { hpt: number }[] = [];

  spaceRows.push(spaceHeaders.map((h, i) => strCell(h, i < 5 ? STYLES.tableHeaderHighlight : STYLES.tableHeader)));
  spaceHeights.push({ hpt: 40 });

  let spCounter = 0;
  for (const floor of block.floors) {
    for (const sp of floor.spaces) {
      const zebra = spCounter % 2 === 1;
      spCounter++;
      const calc = calculateSpace(sp);
      const row: StyledCell[] = [
        strCell(floor.name, STYLES.blockNameCell(zebra)),
        strCell(`${sp.name}${calc.multiplier > 1 ? ` (×${calc.multiplier})` : ''}`, STYLES.textCell(zebra)),
        numCell(round2(safeNum(sp.length)), STYLES.dimCell(zebra)),
        numCell(round2(safeNum(sp.width)), STYLES.dimCell(zebra)),
        numCell(round2(safeNum(sp.height)), STYLES.dimCell(zebra)),
      ];
      for (const col of blockActiveStandardCols) {
        const val = round2(calc.boq[col.key]);
        row.push(numCell(val > 0 ? val : 0, STYLES.qtyCell(zebra, val > 0)));
      }
      for (const c of blockActiveCustomCols) {
        const val = round2(calc.boq.custom[c.key] || 0);
        row.push(numCell(val > 0 ? val : 0, STYLES.qtyCell(zebra, val > 0)));
      }
      row.push(strCell(sp.note || '', STYLES.textCell(zebra)));
      spaceRows.push(row);
      spaceHeights.push({ hpt: 25 });
    }
  }

  const blockGw = calculateBlockGeneralWorks(block);
  const hasBlockGw =
    getTotalRoofWaterproofingArea(blockGw.boq) > 0 ||
    blockGw.boq.roofTiles > 0 ||
    blockGw.boq.tyrolean > 0 ||
    Object.keys(blockGw.boq.custom).length > 0;
  if (hasBlockGw) {
    const zebra = spCounter % 2 === 1;
    const gwRow: StyledCell[] = [
      strCell(block.name || 'الكتلة', STYLES.blockNameCell(zebra)),
      strCell('الأعمال الكلية للكتلة', STYLES.textCell(zebra)),
      strCell('-', STYLES.dimCell(zebra)),
      strCell('-', STYLES.dimCell(zebra)),
      strCell('-', STYLES.dimCell(zebra)),
    ];
    for (const col of blockActiveStandardCols) {
      const val = round2(blockGw.boq[col.key]);
      gwRow.push(numCell(val > 0 ? val : 0, STYLES.qtyCell(zebra, val > 0)));
    }
    for (const c of blockActiveCustomCols) {
      const val = round2(blockGw.boq.custom[c.key] || 0);
      gwRow.push(numCell(val > 0 ? val : 0, STYLES.qtyCell(zebra, val > 0)));
    }
    const gwNote =
      block.generalWorks.deductExteriorOpenings && blockGw.boq.tyrolean > 0
        ? 'الرشة التيرولية محسوبة بعد خصم الفتحات الخارجية'
        : '';
    gwRow.push(strCell(gwNote, STYLES.textCell(zebra)));
    spaceRows.push(gwRow);
    spaceHeights.push({ hpt: 25 });
  }

  spaceRows.push([]);
  spaceHeights.push({ hpt: 10 });
  const spaceSigIdx = spaceRows.length;
  spaceRows.push(
    Array.from({ length: spaceHeaders.length }, (_, i) =>
      strCell(i === 0 ? `حقوق الملكية والبرمجة: ${cleanSignature}` : '', blockSigStyle)
    )
  );
  spaceHeights.push({ hpt: 24 });

  const wsSpaces = XLSX.utils.aoa_to_sheet(spaceRows);
  wsSpaces['!merges'] = [
    { s: { r: spaceSigIdx, c: 0 }, e: { r: spaceSigIdx, c: spaceHeaders.length - 1 } },
  ];
  wsSpaces['!views'] = [{ rightToLeft: false, state: 'frozen', xSplit: 2, ySplit: 1 }];
  wsSpaces['!rows'] = spaceHeights;
  wsSpaces['!cols'] = Array.from({ length: spaceHeaders.length }, (_, i) => {
    if (i === 0) return { wch: 18 };
    if (i === 1) return { wch: 24 };
    if (i >= 2 && i <= 4) return { wch: 9.5 };
    if (i === spaceHeaders.length - 1) return { wch: 28 };
    return { wch: 13.5 };
  });

  XLSX.utils.book_append_sheet(wb, wsSummary, 'ملخص الكتلة والتكلفة');
  XLSX.utils.book_append_sheet(wb, wsPricing, 'تفاصيل الأسعار والكميات');
  XLSX.utils.book_append_sheet(wb, wsSpaces, 'تفاصيل الفراغات');

  const safeBlockName = sanitizeDownloadFilename(block.name || 'Block', 'Block');
  const datePart = sanitizeDownloadFilename(
    project.date || new Date().toISOString().slice(0, 10),
    new Date().toISOString().slice(0, 10)
  );
  const xlsxOut = await writeProtectedSheetJsWorkbook(XLSX, wb, cleanSignature);
  return downloadXlsxBufferOffline(xlsxOut, `${safeBlockName}_${datePart}.xlsx`);
}
