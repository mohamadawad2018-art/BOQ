import ExcelJS from 'exceljs';
import { MechanicsState } from '../types/mechanics';
import {
  AC_CAPACITY_LADDER,
  AC_TYPES_LIST,
  PLACE_TYPES_LIST,
  capKey,
  sortFansAscending,
} from '../utils/mechanicsDefaults';
import { calculateAllMechanics } from '../utils/mechanicsCalculations';
import { downloadXlsxBufferOffline } from '../utils/mobileDownload';
import { DEFAULT_OWNER_SIGNATURE } from './firebaseService';
import { protectExcelJsWorkbookCopyright } from '../utils/excelProtection';

const CURRENCY_FMT = '$#,##0.00';
const NUM_FMT = '#,##0.##';
const INT_FMT = '#,##0';
const PCT_FMT = '0.0%';

const FILL_DARK_HEADER: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FF0F172A' },
};
const FILL_SUBHEADER: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FF1E293B' },
};
const FILL_INPUT_YELLOW: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFFEF9C3' },
};
const FILL_EXAMPLE_GREY: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFE2E8F0' },
};
const FILL_LOCKED_CALC: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFF8FAFC' },
};
const FILL_TOTAL_GREEN: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFDCFCE7' },
};
const FILL_WARN_AMBER: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFFEF3C7' },
};

const BORDER_THIN: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
};

const FONT_HEADER: Partial<ExcelJS.Font> = {
  name: 'Arial',
  size: 10,
  bold: true,
  color: { argb: 'FFFFFFFF' },
};
const FONT_TITLE: Partial<ExcelJS.Font> = {
  name: 'Arial',
  size: 14,
  bold: true,
  color: { argb: 'FF0F172A' },
};
const FONT_BODY: Partial<ExcelJS.Font> = {
  name: 'Arial',
  size: 10,
  color: { argb: 'FF0F172A' },
};
const FONT_BOLD: Partial<ExcelJS.Font> = {
  name: 'Arial',
  size: 10,
  bold: true,
  color: { argb: 'FF0F172A' },
};
const FONT_EXAMPLE: Partial<ExcelJS.Font> = {
  name: 'Arial',
  size: 9.5,
  italic: true,
  color: { argb: 'FF475569' },
};

function sanitizeFilenamePart(text: string): string {
  return text.replace(/[\\/:*?"<>|]/g, '_').trim();
}

function setupSheetBase(
  ws: ExcelJS.Worksheet,
  freezeRow: number,
  printTitlesRow?: string
) {
  ws.views = [
    {
      rightToLeft: true,
      state: 'frozen',
      ySplit: freezeRow,
    },
  ];
  ws.pageSetup = {
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    ...(printTitlesRow ? { printTitlesRow } : {}),
  };
}

function styleHeaderRow(row: ExcelJS.Row, colCount: number) {
  row.height = 36;
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c);
    cell.fill = FILL_DARK_HEADER;
    cell.font = FONT_HEADER;
    cell.border = BORDER_THIN;
    cell.alignment = {
      vertical: 'middle',
      horizontal: 'center',
      wrapText: true,
      readingOrder: 'rtl',
    };
  }
}

function styleCell(
  cell: ExcelJS.Cell,
  kind: 'input' | 'calc' | 'example' | 'total' | 'text',
  numFmt?: string,
  align: ExcelJS.Alignment['horizontal'] = 'center'
) {
  cell.border = BORDER_THIN;
  cell.alignment = { vertical: 'middle', horizontal: align, wrapText: true };
  if (numFmt) cell.numFmt = numFmt;

  if (kind === 'input') {
    cell.fill = FILL_INPUT_YELLOW;
    cell.font = FONT_BOLD;
  } else if (kind === 'example') {
    cell.fill = FILL_EXAMPLE_GREY;
    cell.font = FONT_EXAMPLE;
  } else if (kind === 'total') {
    cell.fill = FILL_TOTAL_GREEN;
    cell.font = FONT_BOLD;
  } else if (kind === 'calc') {
    cell.fill = FILL_LOCKED_CALC;
    cell.font = FONT_BODY;
  } else {
    cell.font = FONT_BODY;
  }
}

function colLetter(colIdx1Based: number): string {
  let n = colIdx1Based;
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function appendMechanicsCopyrightRow(
  ws: ExcelJS.Worksheet,
  colCount: number,
  cleanSignature: string
): void {
  const rowIdx = Math.max(ws.actualRowCount || 0, ws.rowCount || 0) + 2;
  ws.mergeCells(rowIdx, 1, rowIdx, colCount);
  const cell = ws.getCell(rowIdx, 1);
  cell.value = `حقوق الملكية والبرمجة: ${cleanSignature}`;
  cell.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF64748B' } };
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
  cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  cell.border = BORDER_THIN;
  ws.getRow(rowIdx).height = 24;
}

export async function buildMechanicsWorkbook(
  state: MechanicsState,
  ownerSignature: string = DEFAULT_OWNER_SIGNATURE
): Promise<ExcelJS.Workbook> {
  const cleanSignature = ownerSignature.trim() || DEFAULT_OWNER_SIGNATURE;
  const calc = calculateAllMechanics(state);
  if (!calc.totals.hasAnyEnteredRows) {
    throw new Error('لا توجد بيانات للتصدير');
  }

  const wb = new ExcelJS.Workbook();
  wb.creator = cleanSignature;
  wb.company = cleanSignature;
  wb.created = new Date();
  wb.calcProperties = { fullCalcOnLoad: true };

  // Create all 8 sheets in exact requested order
  const wsReport = wb.addWorksheet('التقرير');
  const wsHvac = wb.addWorksheet('الحاسبة');
  const wsVrf = wb.addWorksheet('VRF');
  const wsExhaust = wb.addWorksheet('المراوح');
  const wsVent = wb.addWorksheet('التهوية');
  const wsPlumb = wb.addWorksheet('الصحية');
  const wsPrices = wb.addWorksheet('الأسعار');
  const wsFinal = wb.addWorksheet('المجموع النهائي');

  const cfg = state.config;
  const sortedAllFans = sortFansAscending(cfg.fans);
  const nonWallFans = sortedAllFans.filter((f) => !f.isWallExhaust && f.airflow > 0);
  const buildingDisplay = state.buildingName.trim() || 'غير محدد';
  const dateDisplay = state.inspectionDate || new Date().toISOString().slice(0, 10);

  // =========================================================================
  // SHEET 7: الأسعار (Built first conceptually so exact cell coordinates are known)
  // =========================================================================
  setupSheetBase(wsPrices, 3);
  wsPrices.getColumn(1).width = 24;
  for (let c = 2; c <= 7; c++) wsPrices.getColumn(c).width = 16;

  wsPrices.mergeCells('A1:G1');
  wsPrices.getCell('A1').value = 'إعدادات الأسعار والجداول المرجعية (المرجع المركزي للحسابات)';
  wsPrices.getCell('A1').font = FONT_TITLE;
  wsPrices.getCell('A1').alignment = { vertical: 'middle', horizontal: 'center' };
  wsPrices.getRow(1).height = 28;

  // AC Prices Matrix: Header Row 3, Data Rows 4..13 (10 capacities)
  wsPrices.getCell('A2').value = 'أ) أسعار المكيفات ($ / قطعة)';
  wsPrices.getCell('A2').font = FONT_BOLD;
  const acHeaderRow = wsPrices.getRow(3);
  acHeaderRow.values = ['الاستطاعة (Ton)', ...AC_TYPES_LIST];
  styleHeaderRow(acHeaderRow, 7);

  const AC_PRICE_START = 4;
  const AC_PRICE_END = AC_PRICE_START + AC_CAPACITY_LADDER.length - 1; // 13
  AC_CAPACITY_LADDER.forEach((cap, idx) => {
    const rIdx = AC_PRICE_START + idx;
    const row = wsPrices.getRow(rIdx);
    row.getCell(1).value = cap;
    styleCell(row.getCell(1), 'calc', NUM_FMT);
    AC_TYPES_LIST.forEach((t, tIdx) => {
      const val = cfg.acPrices[t]?.[capKey(cap)];
      const cell = row.getCell(tIdx + 2);
      cell.value = typeof val === 'number' && val > 0 ? val : null;
      styleCell(cell, 'input', CURRENCY_FMT);
    });
  });

  // Duct weight per sqm (Row 16 headers, Row 17 values) + Duct price/kg (B18)
  wsPrices.getCell('A15').value = 'ب) وزن دكت التكييف (كغ/م²) وسعر الكغ';
  wsPrices.getCell('A15').font = FONT_BOLD;
  const ductHdr = wsPrices.getRow(16);
  ductHdr.values = ['النوع', ...AC_TYPES_LIST];
  styleHeaderRow(ductHdr, 7);
  const DUCT_WT_ROW = 17;
  wsPrices.getCell(DUCT_WT_ROW, 1).value = 'وزن الدكت (كغ/م²)';
  styleCell(wsPrices.getCell(DUCT_WT_ROW, 1), 'calc', undefined, 'right');
  AC_TYPES_LIST.forEach((t, tIdx) => {
    const c = wsPrices.getCell(DUCT_WT_ROW, tIdx + 2);
    c.value = cfg.acDuctWeightPerSqm[t] ?? 0;
    styleCell(c, 'input', NUM_FMT);
  });
  const DUCT_PRICE_ROW = 18;
  wsPrices.getCell(DUCT_PRICE_ROW, 1).value = 'سعر كغ دكت التكييف ($)';
  styleCell(wsPrices.getCell(DUCT_PRICE_ROW, 1), 'calc', undefined, 'right');
  wsPrices.getCell(DUCT_PRICE_ROW, 2).value = cfg.acDuctPricePerKg;
  styleCell(wsPrices.getCell(DUCT_PRICE_ROW, 2), 'input', CURRENCY_FMT);

  // Place Types Area per Ton & Constants (Rows 20..30)
  wsPrices.getCell('A20').value = 'ج) ثوابت التكييف وVRF والخلاءات والتهوية';
  wsPrices.getCell('A20').font = FONT_BOLD;
  const constHdr = wsPrices.getRow(21);
  constHdr.values = ['البند / نوع المكان', 'القيمة'];
  styleHeaderRow(constHdr, 2);

  const CONST_MAP = {
    areaOffice: 22,
    areaDining: 23,
    areaHall: 24,
    vrfPrice: 25,
    exhaustFlow: 26,
    eavPrice: 27,
    ventDuctWt: 28,
    ventDuctPrice: 29,
  };
  const constEntries: [number, string, number, string][] = [
    [CONST_MAP.areaOffice, 'مكاتب - غرف - عيادات', cfg.areaPerTon['مكاتب - غرف - عيادات'], NUM_FMT],
    [CONST_MAP.areaDining, 'طعام - كافيتريا - تدريب', cfg.areaPerTon['طعام - كافيتريا - تدريب'], NUM_FMT],
    [CONST_MAP.areaHall, 'مدرجات - مساجد - مزدحمة', cfg.areaPerTon['مدرجات - مساجد - مزدحمة'], NUM_FMT],
    [CONST_MAP.vrfPrice, 'سعر المتر VRF ($/م²)', cfg.vrfPricePerSqm, CURRENCY_FMT],
    [CONST_MAP.exhaustFlow, 'تدفق الخلاء (م³/سا)', cfg.exhaustFlowPerBathroom, NUM_FMT],
    [CONST_MAP.eavPrice, 'سعر فتحة EAV ($)', cfg.eavUnitPrice, CURRENCY_FMT],
    [CONST_MAP.ventDuctWt, 'وزن صاج التهوية (كغ/م²)', cfg.ventDuctWeightPerSqm, NUM_FMT],
    [CONST_MAP.ventDuctPrice, 'سعر كغ صاج التهوية ($)', cfg.ventDuctPricePerKg, CURRENCY_FMT],
  ];
  for (const [r, label, val, fmt] of constEntries) {
    wsPrices.getCell(r, 1).value = label;
    styleCell(wsPrices.getCell(r, 1), 'calc', undefined, 'right');
    wsPrices.getCell(r, 2).value = val;
    styleCell(wsPrices.getCell(r, 2), 'input', fmt);
  }

  // Diffusers in D21:E25
  wsPrices.getCell('D21').value = 'الدفيوزر';
  wsPrices.getCell('E21').value = 'السعر ($)';
  wsPrices.getCell('D21').fill = FILL_DARK_HEADER;
  wsPrices.getCell('D21').font = FONT_HEADER;
  wsPrices.getCell('E21').fill = FILL_DARK_HEADER;
  wsPrices.getCell('E21').font = FONT_HEADER;
  const DIFF_ROWS = { d15: 22, d30: 23, d45: 24, d60: 25 };
  (
    [
      [DIFF_ROWS.d15, '15×15', cfg.diffuserPrices.d15],
      [DIFF_ROWS.d30, '30×30', cfg.diffuserPrices.d30],
      [DIFF_ROWS.d45, '45×45', cfg.diffuserPrices.d45],
      [DIFF_ROWS.d60, '60×60', cfg.diffuserPrices.d60],
    ] as [number, string, number][]
  ).forEach(([r, lbl, val]) => {
    wsPrices.getCell(r, 4).value = lbl;
    styleCell(wsPrices.getCell(r, 4), 'calc');
    wsPrices.getCell(r, 5).value = val;
    styleCell(wsPrices.getCell(r, 5), 'input', CURRENCY_FMT);
  });

  // Plumbing Pipe Prices in D27:E31 & Fixtures in A32:E35
  wsPrices.getCell('D27').value = 'أنبوب الصحية';
  wsPrices.getCell('E27').value = 'سعر المتر ($)';
  wsPrices.getCell('D27').fill = FILL_DARK_HEADER;
  wsPrices.getCell('D27').font = FONT_HEADER;
  wsPrices.getCell('E27').fill = FILL_DARK_HEADER;
  wsPrices.getCell('E27').font = FONT_HEADER;
  const PIPE_ROWS = { pvc4: 28, pvc3: 29, pvc2: 30, ppr: 31 };
  (
    [
      [PIPE_ROWS.pvc4, 'PVC 4"', cfg.plumbingPipePrices.pvc4],
      [PIPE_ROWS.pvc3, 'PVC 3"', cfg.plumbingPipePrices.pvc3],
      [PIPE_ROWS.pvc2, 'PVC 2"', cfg.plumbingPipePrices.pvc2],
      [PIPE_ROWS.ppr, 'PPR', cfg.plumbingPipePrices.ppr],
    ] as [number, string, number][]
  ).forEach(([r, lbl, val]) => {
    wsPrices.getCell(r, 4).value = lbl;
    styleCell(wsPrices.getCell(r, 4), 'calc');
    wsPrices.getCell(r, 5).value = val;
    styleCell(wsPrices.getCell(r, 5), 'input', CURRENCY_FMT);
  });

  wsPrices.getCell('A31').value = 'ح) القطع الصحية وأطوال الأنابيب';
  wsPrices.getCell('A31').font = FONT_BOLD;
  const plHdr = wsPrices.getRow(32);
  plHdr.values = ['القطعة', 'السعر ($)', 'قطر الصرف', 'متر PVC', 'متر PPR'];
  styleHeaderRow(plHdr, 5);
  const FIX_ROWS = { squat: 33, sink: 34, shower: 35 };
  (
    [
      [FIX_ROWS.squat, cfg.plumbingFixtures.squat],
      [FIX_ROWS.sink, cfg.plumbingFixtures.sink],
      [FIX_ROWS.shower, cfg.plumbingFixtures.shower],
    ] as const
  ).forEach(([r, fx]) => {
    wsPrices.getCell(r, 1).value = fx.label;
    styleCell(wsPrices.getCell(r, 1), 'calc', undefined, 'right');
    wsPrices.getCell(r, 2).value = fx.price;
    styleCell(wsPrices.getCell(r, 2), 'input', CURRENCY_FMT);
    wsPrices.getCell(r, 3).value = fx.drainDiameter;
    styleCell(wsPrices.getCell(r, 3), 'calc');
    wsPrices.getCell(r, 4).value = fx.pvcMeters;
    styleCell(wsPrices.getCell(r, 4), 'input', NUM_FMT);
    wsPrices.getCell(r, 5).value = fx.pprMeters;
    styleCell(wsPrices.getCell(r, 5), 'input', NUM_FMT);
  });

  // Fans Table (All Fans) & Non-Wall Fans Sub-table (for auto selection via COUNTIF)
  let nextPriceRow = 37;
  wsPrices.getCell(nextPriceRow, 1).value = 'هـ) جدول المراوح (كامل)';
  wsPrices.getCell(nextPriceRow, 1).font = FONT_BOLD;
  nextPriceRow++;
  const fanHdr = wsPrices.getRow(nextPriceRow);
  fanHdr.values = ['اسم المروحة', 'الغزارة (م³/سا)', 'السعر ($)', 'جداري؟'];
  styleHeaderRow(fanHdr, 4);
  nextPriceRow++;
  const FANS_START = nextPriceRow;
  sortedAllFans.forEach((f, idx) => {
    const r = FANS_START + idx;
    wsPrices.getCell(r, 1).value = f.name;
    styleCell(wsPrices.getCell(r, 1), 'input', undefined, 'right');
    wsPrices.getCell(r, 2).value = f.airflow;
    styleCell(wsPrices.getCell(r, 2), 'input', NUM_FMT);
    wsPrices.getCell(r, 3).value = f.price;
    styleCell(wsPrices.getCell(r, 3), 'input', CURRENCY_FMT);
    wsPrices.getCell(r, 4).value = f.isWallExhaust ? 'نعم' : 'لا';
    styleCell(wsPrices.getCell(r, 4), 'input');
  });
  const FANS_END = FANS_START + sortedAllFans.length - 1;

  // Auto-selection non-wall fans list right beside or below for clean COUNTIF lookup
  nextPriceRow = FANS_END + 2;
  wsPrices.getCell(nextPriceRow, 1).value = 'مراوح الاختيار التلقائي (بدون الشفاط الجداري)';
  wsPrices.getCell(nextPriceRow, 1).font = FONT_BOLD;
  nextPriceRow++;
  const nwHdr = wsPrices.getRow(nextPriceRow);
  nwHdr.values = ['اسم المروحة', 'الغزارة (م³/سا)'];
  styleHeaderRow(nwHdr, 2);
  nextPriceRow++;
  const NW_START = nextPriceRow;
  nonWallFans.forEach((f, idx) => {
    const r = NW_START + idx;
    wsPrices.getCell(r, 1).value = f.name;
    styleCell(wsPrices.getCell(r, 1), 'calc', undefined, 'right');
    wsPrices.getCell(r, 2).value = f.airflow;
    styleCell(wsPrices.getCell(r, 2), 'calc', NUM_FMT);
  });
  const NW_END = NW_START + Math.max(0, nonWallFans.length - 1);

  // Selection Tables for 3 place types
  nextPriceRow = NW_END + 2;
  const selRanges: Record<string, { start: number; end: number }> = {};
  for (const pt of PLACE_TYPES_LIST) {
    wsPrices.getCell(nextPriceRow, 1).value = `جدول اختيار: ${pt}`;
    wsPrices.getCell(nextPriceRow, 1).font = FONT_BOLD;
    nextPriceRow++;
    const sHdr = wsPrices.getRow(nextPriceRow);
    sHdr.values = ['من م²', 'إلى م²', 'Ton', 'النوع المقترح', 'ملاحظة'];
    styleHeaderRow(sHdr, 5);
    nextPriceRow++;
    const sStart = nextPriceRow;
    const tbl = cfg.selectionTables[pt];
    tbl.forEach((item, idx) => {
      const r = sStart + idx;
      wsPrices.getCell(r, 1).value = item.fromSqm;
      styleCell(wsPrices.getCell(r, 1), 'input', NUM_FMT);
      wsPrices.getCell(r, 2).value = item.toSqm;
      styleCell(wsPrices.getCell(r, 2), 'input', NUM_FMT);
      wsPrices.getCell(r, 3).value = item.ton;
      styleCell(wsPrices.getCell(r, 3), 'input', NUM_FMT);
      wsPrices.getCell(r, 4).value = item.suggestedType;
      styleCell(wsPrices.getCell(r, 4), 'input');
      wsPrices.getCell(r, 5).value = item.note;
      styleCell(wsPrices.getCell(r, 5), 'input', undefined, 'right');
    });
    const sEnd = sStart + tbl.length - 1;
    selRanges[pt] = { start: sStart, end: sEnd };
    nextPriceRow = sEnd + 2;
  }

  // =========================================================================
  // SHEET 2: الحاسبة (HVAC)
  // =========================================================================
  setupSheetBase(wsHvac, 7, '7:7');
  const hvacColWidths = [6, 22, 22, 11, 12, 16, 13, 12, 12, 30, 16, 13, 10, 13, 12, 14, 12, 12, 15];
  hvacColWidths.forEach((w, i) => {
    wsHvac.getColumn(i + 1).width = w;
  });

  wsHvac.mergeCells('A1:S1');
  wsHvac.getCell('A1').value = `حاسبة التكييف (HVAC) — ${buildingDisplay} — ${dateDisplay}`;
  wsHvac.getCell('A1').font = FONT_TITLE;
  wsHvac.getCell('A1').alignment = { vertical: 'middle', horizontal: 'center' };
  wsHvac.getRow(1).height = 28;

  const HVAC_EXAMPLE_ROW = 8;
  const HVAC_DATA_START = 9;
  const hvacCount = state.hvacRows.length;
  const HVAC_DATA_END = hvacCount > 0 ? HVAC_DATA_START + hvacCount - 1 : HVAC_DATA_START;
  const hvacHasData = hvacCount > 0;

  // Summary strip at rows 3-4 (live SUM over HVAC_DATA_START..HVAC_DATA_END)
  const sumRange = (col: string) =>
    hvacHasData ? `SUM(${col}${HVAC_DATA_START}:${col}${HVAC_DATA_END})` : '0';

  const hvacCards: [string, string, string, string, number][] = [
    ['A3', 'B3', 'مجموع المساحة (م²)', NUM_FMT, calc.totals.hvacAreaSum],
    ['C3', 'D3', 'عدد القطع', INT_FMT, calc.totals.hvacUnitCountSum],
    ['E3', 'F3', 'الأطنان المطلوبة', NUM_FMT, calc.totals.hvacRequiredTonsSum],
    ['G3', 'H3', 'الأطنان المركّبة', NUM_FMT, calc.totals.hvacInstalledTonsSum],
    ['I3', 'J3', 'وزن الدكت (كغ)', NUM_FMT, calc.totals.hvacDuctWeightSum],
    ['K3', 'L3', 'كلفة الأجهزة ($)', CURRENCY_FMT, calc.totals.hvacEquipmentCostSum],
    ['M3', 'N3', 'كلفة الدكت ($)', CURRENCY_FMT, calc.totals.hvacDuctCostSum],
    ['O3', 'P3', 'إجمالي التكييف ($)', CURRENCY_FMT, calc.totals.hvacTotalCostSum],
  ];
  const hvacCardFormulas = [
    sumRange('D'),
    sumRange('M'),
    sumRange('H'),
    sumRange('N'),
    sumRange('Q'),
    sumRange('P'),
    sumRange('R'),
    sumRange('S'),
  ];
  hvacCards.forEach(([lblCell, valCell, title, fmt, res], i) => {
    const cL = wsHvac.getCell(lblCell);
    cL.value = title;
    cL.fill = FILL_SUBHEADER;
    cL.font = FONT_HEADER;
    cL.border = BORDER_THIN;
    cL.alignment = { vertical: 'middle', horizontal: 'center' };

    const cV = wsHvac.getCell(valCell);
    cV.value = hvacHasData ? { formula: hvacCardFormulas[i], result: res } : 0;
    styleCell(cV, i === 7 ? 'total' : 'calc', fmt);
  });

  // Incomplete warning banner at row 5
  wsHvac.mergeCells('A5:S5');
  const hvacWarnCell = wsHvac.getCell('A5');
  hvacWarnCell.value = hvacHasData
    ? {
        formula: `IF(COUNTIFS(D${HVAC_DATA_START}:D${HVAC_DATA_END},">0",O${HVAC_DATA_START}:O${HVAC_DATA_END},"")+COUNTIFS(D${HVAC_DATA_START}:D${HVAC_DATA_END},"<=0")>0,"⚠ يوجد أسطر ناقصة أو بلا سعر وغير محسوبة","")`,
        result: calc.totals.hvacHasIncomplete ? '⚠ يوجد أسطر ناقصة أو بلا سعر وغير محسوبة' : '',
      }
    : '';
  hvacWarnCell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF92400E' } };
  hvacWarnCell.fill = FILL_WARN_AMBER;
  hvacWarnCell.alignment = { vertical: 'middle', horizontal: 'center' };

  const hvacHeaders = [
    '#',
    'الغرفة / الوصف',
    'نوع المكان',
    'المساحة م²',
    '(أ) تعديل Ton',
    '(ب) تغيير النوع',
    '(ج) استطاعة القطعة',
    'المطلوب Ton',
    'BTU',
    'التوزيع المقترح / ملاحظات',
    'النوع المعتمد',
    'استطاعة القطعة',
    'عدد القطع',
    'الأطنان المركّبة',
    'سعر القطعة',
    'كلفة الأجهزة',
    'وزن الدكت',
    'كلفة الدكت',
    'الإجمالي',
  ];
  const hvacHeaderRow = wsHvac.getRow(7);
  hvacHeaderRow.values = hvacHeaders;
  styleHeaderRow(hvacHeaderRow, 19);
  wsHvac.autoFilter = `A7:S${Math.max(7, HVAC_DATA_END)}`;
  wsHvac.getCell('L7').note =
    'قيمة محسوبة وقت التصدير للاختيار الأرخص (يمكن تعديل استطاعة القطعة يدوياً من العمود G)';

  // Build formula helpers referencing الأسعار ranges
  const buildPlaceExpr = (
    rowNum: number,
    colInSelTable: 'C' | 'D' | 'E',
    fallbackOutsideExpr: (M_ref: string, A_ref: string) => string,
    outsideForType = false
  ) => {
    const branches = PLACE_TYPES_LIST.map((pt, idx) => {
      const { start, end } = selRanges[pt];
      const len = end - start + 1;
      const mRow =
        idx === 0
          ? CONST_MAP.areaOffice
          : idx === 1
          ? CONST_MAP.areaDining
          : CONST_MAP.areaHall;
      const mRef = `الأسعار!$B$${mRow}`;
      const aRef = `D${rowNum}`;
      const kExpr = `(COUNTIF(الأسعار!$B$${start}:$B$${end},"<"&${aRef})+1)`;
      const withinExpr = `AND(${kExpr}<=${len},(INDEX(الأسعار!$A$${start}:$A$${end},${kExpr})-${aRef})<=1)`;
      const rExpr = `IF(${withinExpr},${kExpr},MAX(${kExpr}-1,1))`;
      const tblVal = `INDEX(الأسعار!$${colInSelTable}$${start}:$${colInSelTable}$${end},${rExpr})`;
      const valueExpr = outsideForType
        ? tblVal
        : `IF(${withinExpr},${tblVal},${fallbackOutsideExpr(mRef, aRef)})`;
      return `C${rowNum}="${pt}",${valueExpr}`;
    });
    return `IF(${branches[0]},IF(${branches[1]},IF(${branches[2]},0)))`;
  };

  const writeHvacRow = (
    rowNum: number,
    isExample: boolean,
    idxLabel: string | number,
    roomName: string,
    placeType: string,
    area: number,
    manualTon: number | null,
    manualType: string,
    manualUnitTon: number | null,
    preCalc: ReturnType<typeof calculateAllMechanics>['hvac'][number]
  ) => {
    const row = wsHvac.getRow(rowNum);
    const kind = isExample ? 'example' : 'calc';
    const inKind = isExample ? 'example' : 'input';

    row.getCell(1).value = idxLabel;
    styleCell(row.getCell(1), kind);

    row.getCell(2).value = roomName;
    styleCell(row.getCell(2), inKind, undefined, 'right');

    row.getCell(3).value = placeType;
    styleCell(row.getCell(3), inKind);

    row.getCell(4).value = area || 0;
    styleCell(row.getCell(4), inKind, NUM_FMT);

    row.getCell(5).value = manualTon;
    styleCell(row.getCell(5), inKind, NUM_FMT);

    row.getCell(6).value = manualType || '';
    styleCell(row.getCell(6), inKind);

    row.getCell(7).value = manualUnitTon;
    styleCell(row.getCell(7), inKind, NUM_FMT);

    // H: Required Ton
    const outTonExpr = (mRef: string, aRef: string) => {
      const y = `MAX(1,ROUNDUP(ROUND(${aRef}/${mRef}/5,6),0))`;
      const q = `(${aRef}/${mRef}/${y})`;
      const z = `IF(ROUND(${q},6)<=1,1,IF(ROUND(${q},6)<=3,ROUNDUP(ROUND(${q}*2,6),0)/2,ROUNDUP(ROUND(${q},6),0)))`;
      return `(${y}*${z})`;
    };
    const reqTonFormula = `IF(D${rowNum}<=0,0,IF(ISNUMBER(E${rowNum}),E${rowNum},${buildPlaceExpr(
      rowNum,
      'C',
      outTonExpr,
      false
    )}))`;
    row.getCell(8).value = { formula: reqTonFormula, result: preCalc.requiredTon };
    styleCell(row.getCell(8), kind, NUM_FMT);

    // I: BTU
    row.getCell(9).value = { formula: `IF(D${rowNum}>0,H${rowNum}*12000,0)`, result: preCalc.btu };
    styleCell(row.getCell(9), kind, INT_FMT);

    // J: Notes
    const outNoteExpr = () => `"خارج الجدول: الاستطاعة محسوبة حسب القاعدة"`;
    const noteFormula = `IF(D${rowNum}<=0,"يرجى إدخال المساحة",IF(ISNUMBER(E${rowNum}),"استطاعة معدّلة يدوياً",${buildPlaceExpr(
      rowNum,
      'E',
      outNoteExpr,
      false
    )}))`;
    row.getCell(10).value = { formula: noteFormula, result: preCalc.notes };
    styleCell(row.getCell(10), kind, undefined, 'right');

    // K: Adopted Type
    const typeFormula = `IF(D${rowNum}<=0,"",IF(F${rowNum}<>"",F${rowNum},${buildPlaceExpr(
      rowNum,
      'D',
      () => '""',
      true
    )}))`;
    row.getCell(11).value = { formula: typeFormula, result: preCalc.adoptedType };
    styleCell(row.getCell(11), kind);

    // L: Unit Ton (uses G if manual, else precomputed optimal capacity)
    const fallbackCap = preCalc.unitTon !== null ? preCalc.unitTon : '""';
    row.getCell(12).value = {
      formula: `IF(D${rowNum}<=0,"",IF(ISNUMBER(G${rowNum}),G${rowNum},${fallbackCap}))`,
      result: preCalc.unitTon ?? '',
    };
    styleCell(row.getCell(12), kind, NUM_FMT);

    // O: Unit Price (live INDEX/MATCH from الأسعار)
    const priceFormula = `IF(OR(D${rowNum}<=0,NOT(ISNUMBER(L${rowNum})),K${rowNum}=""),"",IFERROR(INDEX(الأسعار!$B$${AC_PRICE_START}:$G$${AC_PRICE_END},MATCH(L${rowNum},الأسعار!$A$${AC_PRICE_START}:$A$${AC_PRICE_END},0),MATCH(K${rowNum},الأسعار!$B$3:$G$3,0)),""))`;
    // Keep empty if zero/null in matrix
    const safePriceFormula = `IF(${priceFormula}=0,"",${priceFormula})`;
    row.getCell(15).value = {
      formula: safePriceFormula,
      result: preCalc.unitPrice ?? '',
    };
    styleCell(row.getCell(15), kind, CURRENCY_FMT);

    // M: Unit Count (excluded if unpriced)
    row.getCell(13).value = {
      formula: `IF(OR(D${rowNum}<=0,NOT(ISNUMBER(L${rowNum})),NOT(ISNUMBER(O${rowNum})),O${rowNum}<=0),0,ROUNDUP(ROUND(H${rowNum}/L${rowNum},6),0))`,
      result: preCalc.isIncomplete ? 0 : preCalc.unitCount,
    };
    styleCell(row.getCell(13), kind, INT_FMT);

    // N: Installed Tons
    row.getCell(14).value = {
      formula: `IF(M${rowNum}>0,M${rowNum}*L${rowNum},0)`,
      result: preCalc.isIncomplete ? 0 : preCalc.installedTons,
    };
    styleCell(row.getCell(14), kind, NUM_FMT);

    // P: Equipment Cost
    row.getCell(16).value = {
      formula: `IF(AND(M${rowNum}>0,ISNUMBER(O${rowNum}),O${rowNum}>0),M${rowNum}*O${rowNum},0)`,
      result: preCalc.isIncomplete ? 0 : preCalc.equipmentCost,
    };
    styleCell(row.getCell(16), kind, CURRENCY_FMT);

    // Q: Duct Weight
    row.getCell(17).value = {
      formula: `IF(OR(D${rowNum}<=0,NOT(ISNUMBER(O${rowNum})),O${rowNum}<=0),0,D${rowNum}*IFERROR(INDEX(الأسعار!$B$${DUCT_WT_ROW}:$G$${DUCT_WT_ROW},1,MATCH(K${rowNum},الأسعار!$B$16:$G$16,0)),0))`,
      result: preCalc.isIncomplete ? 0 : preCalc.ductWeightKg,
    };
    styleCell(row.getCell(17), kind, NUM_FMT);

    // R: Duct Cost
    row.getCell(18).value = {
      formula: `Q${rowNum}*الأسعار!$B$${DUCT_PRICE_ROW}`,
      result: preCalc.isIncomplete ? 0 : preCalc.ductCost,
    };
    styleCell(row.getCell(18), kind, CURRENCY_FMT);

    // S: Total Cost
    row.getCell(19).value = {
      formula: `IF(OR(D${rowNum}<=0,NOT(ISNUMBER(O${rowNum})),O${rowNum}<=0),0,P${rowNum}+R${rowNum})`,
      result: preCalc.isIncomplete ? 0 : preCalc.totalCost,
    };
    styleCell(row.getCell(19), kind, CURRENCY_FMT);

    if (!isExample) {
      wsHvac.getCell(`C${rowNum}`).dataValidation = {
        type: 'list',
        allowBlank: false,
        formulae: [`=الأسعار!$A$${CONST_MAP.areaOffice}:$A$${CONST_MAP.areaHall}`],
      };
      wsHvac.getCell(`D${rowNum}`).dataValidation = {
        type: 'decimal',
        operator: 'greaterThan',
        allowBlank: false,
        formulae: [0],
      };
      wsHvac.getCell(`F${rowNum}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: ['=الأسعار!$B$3:$G$3'],
      };
      wsHvac.getCell(`G${rowNum}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [`=الأسعار!$A$${AC_PRICE_START}:$A$${AC_PRICE_END}`],
      };
    }
  };

  const exHvacRow = {
    id: 'ex_hvac',
    roomName: 'مثال: مكتب إداري (لا يدخل بالمجموع)',
    placeType: 'مكاتب - غرف - عيادات' as const,
    area: 25,
    manualTon: null,
    manualType: '' as const,
    manualUnitTon: null,
  };
  const exHvacCalc = calculateAllMechanics({ ...state, hvacRows: [exHvacRow] }).hvac[0];
  writeHvacRow(
    HVAC_EXAMPLE_ROW,
    true,
    'مثال',
    exHvacRow.roomName,
    exHvacRow.placeType,
    exHvacRow.area,
    null,
    '',
    null,
    exHvacCalc
  );

  calc.hvac.forEach((cRow, idx) => {
    const r = cRow.row;
    writeHvacRow(
      HVAC_DATA_START + idx,
      false,
      idx + 1,
      r.roomName,
      r.placeType,
      r.area,
      r.manualTon,
      r.manualType,
      r.manualUnitTon,
      cRow
    );
  });

  // Bottom tables in الحاسبة (Summary by Type & Unit Count Matrix)
  const hvacBreakdownStart = (hvacHasData ? HVAC_DATA_END : HVAC_EXAMPLE_ROW) + 3;
  wsHvac.getCell(hvacBreakdownStart, 2).value = 'ملخص حسب نوع المكيف';
  wsHvac.getCell(hvacBreakdownStart, 2).font = FONT_BOLD;
  const tHdr = wsHvac.getRow(hvacBreakdownStart + 1);
  tHdr.values = ['', 'نوع المكيف', 'عدد القطع', 'الأطنان المركّبة', 'الكلفة مع الدكت ($)'];
  for (let c = 2; c <= 5; c++) {
    tHdr.getCell(c).fill = FILL_DARK_HEADER;
    tHdr.getCell(c).font = FONT_HEADER;
    tHdr.getCell(c).border = BORDER_THIN;
    tHdr.getCell(c).alignment = { horizontal: 'center', vertical: 'middle' };
  }

  AC_TYPES_LIST.forEach((t, idx) => {
    const r = hvacBreakdownStart + 2 + idx;
    const sumItem = calc.totals.hvacTypeSummaries[idx];
    wsHvac.getCell(r, 2).value = t;
    styleCell(wsHvac.getCell(r, 2), 'calc', undefined, 'right');

    wsHvac.getCell(r, 3).value = hvacHasData
      ? {
          formula: `SUMIF($K$${HVAC_DATA_START}:$K$${HVAC_DATA_END},B${r},$M$${HVAC_DATA_START}:$M$${HVAC_DATA_END})`,
          result: sumItem.unitCount,
        }
      : 0;
    styleCell(wsHvac.getCell(r, 3), 'calc', INT_FMT);

    wsHvac.getCell(r, 4).value = hvacHasData
      ? {
          formula: `SUMIF($K$${HVAC_DATA_START}:$K$${HVAC_DATA_END},B${r},$N$${HVAC_DATA_START}:$N$${HVAC_DATA_END})`,
          result: sumItem.installedTons,
        }
      : 0;
    styleCell(wsHvac.getCell(r, 4), 'calc', NUM_FMT);

    wsHvac.getCell(r, 5).value = hvacHasData
      ? {
          formula: `SUMIF($K$${HVAC_DATA_START}:$K$${HVAC_DATA_END},B${r},$S$${HVAC_DATA_START}:$S$${HVAC_DATA_END})`,
          result: sumItem.totalCostWithDuct,
        }
      : 0;
    styleCell(wsHvac.getCell(r, 5), 'calc', CURRENCY_FMT);
  });

  const typeTotRow = hvacBreakdownStart + 2 + AC_TYPES_LIST.length;
  wsHvac.getCell(typeTotRow, 2).value = 'المجموع';
  styleCell(wsHvac.getCell(typeTotRow, 2), 'total');
  wsHvac.getCell(typeTotRow, 3).value = {
    formula: `SUM(C${hvacBreakdownStart + 2}:C${typeTotRow - 1})`,
    result: calc.totals.hvacUnitCountSum,
  };
  styleCell(wsHvac.getCell(typeTotRow, 3), 'total', INT_FMT);
  wsHvac.getCell(typeTotRow, 4).value = {
    formula: `SUM(D${hvacBreakdownStart + 2}:D${typeTotRow - 1})`,
    result: calc.totals.hvacInstalledTonsSum,
  };
  styleCell(wsHvac.getCell(typeTotRow, 4), 'total', NUM_FMT);
  wsHvac.getCell(typeTotRow, 5).value = {
    formula: `SUM(E${hvacBreakdownStart + 2}:E${typeTotRow - 1})`,
    result: calc.totals.hvacTotalCostSum,
  };
  styleCell(wsHvac.getCell(typeTotRow, 5), 'total', CURRENCY_FMT);

  // Unit count matrix (Cols 7..14 = G..N)
  wsHvac.getCell(hvacBreakdownStart, 7).value = 'مصفوفة عدد القطع (الاستطاعة × النوع)';
  wsHvac.getCell(hvacBreakdownStart, 7).font = FONT_BOLD;
  const mHdr = wsHvac.getRow(hvacBreakdownStart + 1);
  ['الاستطاعة', ...AC_TYPES_LIST, 'المجموع'].forEach((lbl, idx) => {
    const cell = mHdr.getCell(7 + idx);
    cell.value = lbl;
    cell.fill = FILL_DARK_HEADER;
    cell.font = FONT_HEADER;
    cell.border = BORDER_THIN;
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });

  AC_CAPACITY_LADDER.forEach((cap, cIdx) => {
    const r = hvacBreakdownStart + 2 + cIdx;
    wsHvac.getCell(r, 7).value = cap;
    styleCell(wsHvac.getCell(r, 7), 'calc', NUM_FMT);
    AC_TYPES_LIST.forEach((t, tIdx) => {
      const col = 8 + tIdx;
      const hdrLetter = colLetter(col);
      const cell = wsHvac.getCell(r, col);
      const val = calc.totals.hvacMatrix[capKey(cap)]?.[t] || 0;
      cell.value = hvacHasData
        ? {
            formula: `SUMIFS($M$${HVAC_DATA_START}:$M$${HVAC_DATA_END},$L$${HVAC_DATA_START}:$L$${HVAC_DATA_END},$G${r},$K$${HVAC_DATA_START}:$K$${HVAC_DATA_END},${hdrLetter}$${hvacBreakdownStart + 1})`,
            result: val,
          }
        : 0;
      styleCell(cell, 'calc', INT_FMT);
    });
    const rowSumCell = wsHvac.getCell(r, 14);
    rowSumCell.value = {
      formula: `SUM(H${r}:M${r})`,
      result: calc.totals.hvacMatrixRowTotals[capKey(cap)] || 0,
    };
    styleCell(rowSumCell, 'total', INT_FMT);
  });

  const mTotRow = hvacBreakdownStart + 2 + AC_CAPACITY_LADDER.length;
  wsHvac.getCell(mTotRow, 7).value = 'المجموع';
  styleCell(wsHvac.getCell(mTotRow, 7), 'total');
  AC_TYPES_LIST.forEach((t, tIdx) => {
    const col = 8 + tIdx;
    const cl = colLetter(col);
    wsHvac.getCell(mTotRow, col).value = {
      formula: `SUM(${cl}${hvacBreakdownStart + 2}:${cl}${mTotRow - 1})`,
      result: calc.totals.hvacMatrixColTotals[t] || 0,
    };
    styleCell(wsHvac.getCell(mTotRow, col), 'total', INT_FMT);
  });
  wsHvac.getCell(mTotRow, 14).value = {
    formula: `SUM(N${hvacBreakdownStart + 2}:N${mTotRow - 1})`,
    result: calc.totals.hvacUnitCountSum,
  };
  styleCell(wsHvac.getCell(mTotRow, 14), 'total', INT_FMT);

  // =========================================================================
  // SHEET 3: VRF
  // =========================================================================
  setupSheetBase(wsVrf, 6, '6:6');
  [8, 30, 16, 16, 18].forEach((w, i) => (wsVrf.getColumn(i + 1).width = w));
  wsVrf.mergeCells('A1:E1');
  wsVrf.getCell('A1').value = `نظام VRF — ${buildingDisplay} — ${dateDisplay}`;
  wsVrf.getCell('A1').font = FONT_TITLE;
  wsVrf.getCell('A1').alignment = { vertical: 'middle', horizontal: 'center' };
  wsVrf.getRow(1).height = 28;

  wsVrf.mergeCells('A2:E2');
  wsVrf.getCell('A2').value = 'تنبيه: لا تُدخل نفس المكان في التكييف وVRF معاً';
  wsVrf.getCell('A2').fill = FILL_WARN_AMBER;
  wsVrf.getCell('A2').font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF92400E' } };
  wsVrf.getCell('A2').alignment = { vertical: 'middle', horizontal: 'center' };

  const VRF_EXAMPLE_ROW = 7;
  const VRF_DATA_START = 8;
  const vrfHasData = state.vrfRows.length > 0;
  const VRF_DATA_END = vrfHasData ? VRF_DATA_START + state.vrfRows.length - 1 : VRF_DATA_START;

  wsVrf.getCell('A4').value = 'مجموع المساحة (م²)';
  styleHeaderRow(wsVrf.getRow(4), 1);
  wsVrf.getCell('B4').value = vrfHasData
    ? { formula: `SUM(C${VRF_DATA_START}:C${VRF_DATA_END})`, result: calc.totals.vrfAreaSum }
    : 0;
  styleCell(wsVrf.getCell('B4'), 'calc', NUM_FMT);

  wsVrf.getCell('D4').value = 'إجمالي VRF ($)';
  wsVrf.getCell('D4').fill = FILL_SUBHEADER;
  wsVrf.getCell('D4').font = FONT_HEADER;
  wsVrf.getCell('D4').border = BORDER_THIN;
  wsVrf.getCell('D4').alignment = { horizontal: 'center', vertical: 'middle' };

  wsVrf.getCell('E4').value = vrfHasData
    ? { formula: `SUM(E${VRF_DATA_START}:E${VRF_DATA_END})`, result: calc.totals.vrfTotalCostSum }
    : 0;
  styleCell(wsVrf.getCell('E4'), 'total', CURRENCY_FMT);

  const vrfHdr = wsVrf.getRow(6);
  vrfHdr.values = ['#', 'المكان', 'المساحة م²', 'سعر المتر ($)', 'الكلفة ($)'];
  styleHeaderRow(vrfHdr, 5);
  wsVrf.autoFilter = `A6:E${Math.max(6, VRF_DATA_END)}`;

  // Example row
  wsVrf.getCell(VRF_EXAMPLE_ROW, 1).value = 'مثال';
  styleCell(wsVrf.getCell(VRF_EXAMPLE_ROW, 1), 'example');
  wsVrf.getCell(VRF_EXAMPLE_ROW, 2).value = 'مثال: الطابق الإداري (لا يدخل بالمجموع)';
  styleCell(wsVrf.getCell(VRF_EXAMPLE_ROW, 2), 'example', undefined, 'right');
  wsVrf.getCell(VRF_EXAMPLE_ROW, 3).value = 200;
  styleCell(wsVrf.getCell(VRF_EXAMPLE_ROW, 3), 'example', NUM_FMT);
  wsVrf.getCell(VRF_EXAMPLE_ROW, 4).value = {
    formula: `الأسعار!$B$${CONST_MAP.vrfPrice}`,
    result: cfg.vrfPricePerSqm,
  };
  styleCell(wsVrf.getCell(VRF_EXAMPLE_ROW, 4), 'example', CURRENCY_FMT);
  wsVrf.getCell(VRF_EXAMPLE_ROW, 5).value = {
    formula: `C${VRF_EXAMPLE_ROW}*D${VRF_EXAMPLE_ROW}`,
    result: 200 * cfg.vrfPricePerSqm,
  };
  styleCell(wsVrf.getCell(VRF_EXAMPLE_ROW, 5), 'example', CURRENCY_FMT);

  calc.vrf.forEach((vRow, idx) => {
    const r = VRF_DATA_START + idx;
    wsVrf.getCell(r, 1).value = idx + 1;
    styleCell(wsVrf.getCell(r, 1), 'calc');
    wsVrf.getCell(r, 2).value = vRow.row.place;
    styleCell(wsVrf.getCell(r, 2), 'input', undefined, 'right');
    wsVrf.getCell(r, 3).value = vRow.row.area;
    styleCell(wsVrf.getCell(r, 3), 'input', NUM_FMT);
    wsVrf.getCell(r, 3).dataValidation = {
      type: 'decimal',
      operator: 'greaterThan',
      allowBlank: false,
      formulae: [0],
    };
    wsVrf.getCell(r, 4).value = {
      formula: `الأسعار!$B$${CONST_MAP.vrfPrice}`,
      result: vRow.unitPrice,
    };
    styleCell(wsVrf.getCell(r, 4), 'calc', CURRENCY_FMT);
    wsVrf.getCell(r, 5).value = {
      formula: `IF(C${r}>0,C${r}*D${r},0)`,
      result: vRow.cost,
    };
    styleCell(wsVrf.getCell(r, 5), 'calc', CURRENCY_FMT);
  });

  // =========================================================================
  // SHEET 4: المراوح (Exhaust Fans)
  // =========================================================================
  setupSheetBase(wsExhaust, 5, '5:5');
  [7, 24, 12, 22, 13, 22, 10, 13, 14, 11, 13, 15].forEach(
    (w, i) => (wsExhaust.getColumn(i + 1).width = w)
  );
  wsExhaust.mergeCells('A1:L1');
  wsExhaust.getCell('A1').value = `مراوح سحب الخلاءات — ${buildingDisplay} — ${dateDisplay}`;
  wsExhaust.getCell('A1').font = FONT_TITLE;
  wsExhaust.getCell('A1').alignment = { vertical: 'middle', horizontal: 'center' };
  wsExhaust.getRow(1).height = 28;

  const EXH_EXAMPLE_ROW = 6;
  const EXH_DATA_START = 7;
  const exhHasData = state.exhaustRows.length > 0;
  const EXH_DATA_END = exhHasData ? EXH_DATA_START + state.exhaustRows.length - 1 : EXH_DATA_START;

  wsExhaust.getCell('A3').value = 'عدد المراوح';
  wsExhaust.getCell('A3').fill = FILL_SUBHEADER;
  wsExhaust.getCell('A3').font = FONT_HEADER;
  wsExhaust.getCell('B3').value = exhHasData
    ? { formula: `SUM(G${EXH_DATA_START}:G${EXH_DATA_END})`, result: calc.totals.exhaustFansCountSum }
    : 0;
  styleCell(wsExhaust.getCell('B3'), 'calc', INT_FMT);

  wsExhaust.getCell('D3').value = 'فتحات EAV';
  wsExhaust.getCell('D3').fill = FILL_SUBHEADER;
  wsExhaust.getCell('D3').font = FONT_HEADER;
  wsExhaust.getCell('E3').value = exhHasData
    ? { formula: `SUM(J${EXH_DATA_START}:J${EXH_DATA_END})`, result: calc.totals.exhaustEavCountSum }
    : 0;
  styleCell(wsExhaust.getCell('E3'), 'calc', INT_FMT);

  wsExhaust.getCell('K3').value = 'الإجمالي ($)';
  wsExhaust.getCell('K3').fill = FILL_SUBHEADER;
  wsExhaust.getCell('K3').font = FONT_HEADER;
  wsExhaust.getCell('L3').value = exhHasData
    ? { formula: `SUM(L${EXH_DATA_START}:L${EXH_DATA_END})`, result: calc.totals.exhaustTotalCostSum }
    : 0;
  styleCell(wsExhaust.getCell('L3'), 'total', CURRENCY_FMT);

  const exhHdr = wsExhaust.getRow(5);
  exhHdr.values = [
    '#',
    'البناء / كتلة الخلاءات',
    'عدد الخلاءات',
    'تغيير المروحة',
    'السحب م³/سا',
    'المروحة المختارة',
    'العدد',
    'سعر المروحة',
    'كلفة المراوح',
    'فتحات EAV',
    'كلفة EAV',
    'الإجمالي',
  ];
  styleHeaderRow(exhHdr, 12);
  wsExhaust.autoFilter = `A5:L${Math.max(5, EXH_DATA_END)}`;

  const buildFanSelectFormula = (flowRef: string, manualFanRef: string) => {
    const nwNames = `الأسعار!$A$${NW_START}:$A$${NW_END}`;
    const nwFlows = `الأسعار!$B$${NW_START}:$B$${NW_END}`;
    const nExpr = `MAX(1,ROUNDUP(ROUND(${flowRef}/MAX(${nwFlows}),6),0))`;
    const flowPer = `ROUND(${flowRef}/${nExpr},6)`;
    const idxExpr = `MIN(COUNTA(${nwNames}),COUNTIF(${nwFlows},"<"&${flowPer})+1)`;
    return `IF(${flowRef}<=0,"",IF(${manualFanRef}<>"",${manualFanRef},INDEX(${nwNames},${idxExpr})))`;
  };

  const writeExhaustRow = (
    r: number,
    isEx: boolean,
    lbl: string | number,
    bName: string,
    cCount: number,
    manualFanName: string,
    pre: ReturnType<typeof calculateAllMechanics>['exhaust'][number]
  ) => {
    const kind = isEx ? 'example' : 'calc';
    const inKind = isEx ? 'example' : 'input';
    const row = wsExhaust.getRow(r);
    row.getCell(1).value = lbl;
    styleCell(row.getCell(1), kind);
    row.getCell(2).value = bName;
    styleCell(row.getCell(2), inKind, undefined, 'right');
    row.getCell(3).value = cCount;
    styleCell(row.getCell(3), inKind, INT_FMT);
    row.getCell(4).value = manualFanName;
    styleCell(row.getCell(4), inKind);

    row.getCell(5).value = {
      formula: `IF(C${r}>0,C${r}*الأسعار!$B$${CONST_MAP.exhaustFlow},0)`,
      result: pre.requiredFlow,
    };
    styleCell(row.getCell(5), kind, NUM_FMT);

    row.getCell(6).value = {
      formula: buildFanSelectFormula(`E${r}`, `D${r}`),
      result: pre.selectedFan?.name || '',
    };
    styleCell(row.getCell(6), kind);

    const fanAirflowExpr = `INDEX(الأسعار!$B$${FANS_START}:$B$${FANS_END},MATCH(F${r},الأسعار!$A$${FANS_START}:$A$${FANS_END},0))`;
    const fanPriceExpr = `INDEX(الأسعار!$C$${FANS_START}:$C$${FANS_END},MATCH(F${r},الأسعار!$A$${FANS_START}:$A$${FANS_END},0))`;
    const isWallExpr = `INDEX(الأسعار!$D$${FANS_START}:$D$${FANS_END},MATCH(F${r},الأسعار!$A$${FANS_START}:$A$${FANS_END},0))="نعم"`;

    row.getCell(7).value = {
      formula: `IF(OR(C${r}<=0,F${r}=""),0,ROUNDUP(ROUND(E${r}/${fanAirflowExpr},6),0))`,
      result: pre.fanCount,
    };
    styleCell(row.getCell(7), kind, INT_FMT);

    row.getCell(8).value = {
      formula: `IF(F${r}="",0,${fanPriceExpr})`,
      result: pre.fanUnitPrice,
    };
    styleCell(row.getCell(8), kind, CURRENCY_FMT);

    row.getCell(9).value = { formula: `G${r}*H${r}`, result: pre.fansCost };
    styleCell(row.getCell(9), kind, CURRENCY_FMT);

    row.getCell(10).value = {
      formula: `IF(OR(C${r}<=0,F${r}="",${isWallExpr}),0,C${r})`,
      result: pre.eavCount,
    };
    styleCell(row.getCell(10), kind, INT_FMT);

    row.getCell(11).value = {
      formula: `J${r}*الأسعار!$B$${CONST_MAP.eavPrice}`,
      result: pre.eavCost,
    };
    styleCell(row.getCell(11), kind, CURRENCY_FMT);

    row.getCell(12).value = { formula: `I${r}+K${r}`, result: pre.totalCost };
    styleCell(row.getCell(12), kind, CURRENCY_FMT);

    if (!isEx) {
      wsExhaust.getCell(`C${r}`).dataValidation = {
        type: 'whole',
        operator: 'greaterThan',
        allowBlank: false,
        formulae: [0],
      };
      wsExhaust.getCell(`D${r}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [`=الأسعار!$A$${FANS_START}:$A$${FANS_END}`],
      };
    }
  };

  const exExhRow = {
    id: 'ex_exh',
    buildingName: 'مثال: كتلة خلاءات 6 حمامات (لا يدخل بالمجموع)',
    bathroomsCount: 6,
    manualFanId: '',
  };
  const exExhCalc = calculateAllMechanics({ ...state, exhaustRows: [exExhRow] }).exhaust[0];
  writeExhaustRow(EXH_EXAMPLE_ROW, true, 'مثال', exExhRow.buildingName, 6, '', exExhCalc);

  calc.exhaust.forEach((eRow, idx) => {
    const manualName =
      sortedAllFans.find((f) => f.id === eRow.row.manualFanId)?.name || '';
    writeExhaustRow(
      EXH_DATA_START + idx,
      false,
      idx + 1,
      eRow.row.buildingName,
      eRow.row.bathroomsCount,
      manualName,
      eRow
    );
  });

  // =========================================================================
  // SHEET 5: التهوية (Ventilation)
  // =========================================================================
  setupSheetBase(wsVent, 5, '5:5');
  [
    6, 22, 11, 10, 11, 20, 12, 9, 9, 9, 9, 11, 13, 20, 9, 13, 13, 12, 12, 13, 15,
  ].forEach((w, i) => (wsVent.getColumn(i + 1).width = w));
  wsVent.mergeCells('A1:U1');
  wsVent.getCell('A1').value = `التهوية (مساجد وصالات) — ${buildingDisplay} — ${dateDisplay}`;
  wsVent.getCell('A1').font = FONT_TITLE;
  wsVent.getCell('A1').alignment = { vertical: 'middle', horizontal: 'center' };
  wsVent.getRow(1).height = 28;

  const VENT_EXAMPLE_ROW = 6;
  const VENT_DATA_START = 7;
  const ventHasData = state.ventilationRows.length > 0;
  const VENT_DATA_END = ventHasData
    ? VENT_DATA_START + state.ventilationRows.length - 1
    : VENT_DATA_START;

  wsVent.getCell('A3').value = 'الغزارة المطلوبة';
  wsVent.getCell('A3').fill = FILL_SUBHEADER;
  wsVent.getCell('A3').font = FONT_HEADER;
  wsVent.getCell('B3').value = ventHasData
    ? { formula: `SUM(M${VENT_DATA_START}:M${VENT_DATA_END})`, result: calc.totals.ventRequiredFlowSum }
    : 0;
  styleCell(wsVent.getCell('B3'), 'calc', NUM_FMT);

  wsVent.getCell('D3').value = 'عدد المراوح';
  wsVent.getCell('D3').fill = FILL_SUBHEADER;
  wsVent.getCell('D3').font = FONT_HEADER;
  wsVent.getCell('E3').value = ventHasData
    ? { formula: `SUM(O${VENT_DATA_START}:O${VENT_DATA_END})`, result: calc.totals.ventFansCountSum }
    : 0;
  styleCell(wsVent.getCell('E3'), 'calc', INT_FMT);

  wsVent.getCell('G3').value = 'وزن الصاج (كغ)';
  wsVent.getCell('G3').fill = FILL_SUBHEADER;
  wsVent.getCell('G3').font = FONT_HEADER;
  wsVent.getCell('H3').value = ventHasData
    ? { formula: `SUM(R${VENT_DATA_START}:R${VENT_DATA_END})`, result: calc.totals.ventDuctWeightSum }
    : 0;
  styleCell(wsVent.getCell('H3'), 'calc', NUM_FMT);

  wsVent.getCell('T3').value = 'الإجمالي ($)';
  wsVent.getCell('T3').fill = FILL_SUBHEADER;
  wsVent.getCell('T3').font = FONT_HEADER;
  wsVent.getCell('U3').value = ventHasData
    ? { formula: `SUM(U${VENT_DATA_START}:U${VENT_DATA_END})`, result: calc.totals.ventTotalCostSum }
    : 0;
  styleCell(wsVent.getCell('U3'), 'total', CURRENCY_FMT);

  const ventHdr = wsVent.getRow(5);
  ventHdr.values = [
    '#',
    'المكان',
    'المساحة م²',
    'الارتفاع م',
    'مرات التبديل',
    'تغيير المروحة',
    'مع دكت صاج؟',
    '15×15',
    '30×30',
    '45×45',
    '60×60',
    'الحجم م³',
    'الغزارة المطلوبة',
    'المروحة المختارة',
    'العدد',
    'الغزارة الفعلية',
    'كلفة المراوح',
    'وزن الصاج',
    'كلفة الصاج',
    'الدفيوزرات',
    'الإجمالي',
  ];
  styleHeaderRow(ventHdr, 21);
  wsVent.autoFilter = `A5:U${Math.max(5, VENT_DATA_END)}`;

  const writeVentRow = (
    r: number,
    isEx: boolean,
    lbl: string | number,
    place: string,
    area: number,
    height: number,
    ach: number,
    manualFanName: string,
    withDuct: string,
    d15: number,
    d30: number,
    d45: number,
    d60: number,
    pre: ReturnType<typeof calculateAllMechanics>['ventilation'][number]
  ) => {
    const kind = isEx ? 'example' : 'calc';
    const inKind = isEx ? 'example' : 'input';
    const row = wsVent.getRow(r);
    row.getCell(1).value = lbl;
    styleCell(row.getCell(1), kind);
    row.getCell(2).value = place;
    styleCell(row.getCell(2), inKind, undefined, 'right');
    row.getCell(3).value = area;
    styleCell(row.getCell(3), inKind, NUM_FMT);
    row.getCell(4).value = height;
    styleCell(row.getCell(4), inKind, NUM_FMT);
    row.getCell(5).value = ach;
    styleCell(row.getCell(5), inKind, NUM_FMT);
    row.getCell(6).value = manualFanName;
    styleCell(row.getCell(6), inKind);
    row.getCell(7).value = withDuct;
    styleCell(row.getCell(7), inKind);
    row.getCell(8).value = d15;
    styleCell(row.getCell(8), inKind, INT_FMT);
    row.getCell(9).value = d30;
    styleCell(row.getCell(9), inKind, INT_FMT);
    row.getCell(10).value = d45;
    styleCell(row.getCell(10), inKind, INT_FMT);
    row.getCell(11).value = d60;
    styleCell(row.getCell(11), inKind, INT_FMT);

    // L: Volume
    row.getCell(12).value = {
      formula: `IF(AND(C${r}>0,D${r}>0),C${r}*D${r},0)`,
      result: pre.volume,
    };
    styleCell(row.getCell(12), kind, NUM_FMT);

    // M: Required flow
    row.getCell(13).value = {
      formula: `IF(AND(L${r}>0,E${r}>0),L${r}*E${r},0)`,
      result: pre.requiredFlow,
    };
    styleCell(row.getCell(13), kind, NUM_FMT);

    // N: Selected fan
    row.getCell(14).value = {
      formula: buildFanSelectFormula(`M${r}`, `F${r}`),
      result: pre.selectedFan?.name || '',
    };
    styleCell(row.getCell(14), kind);

    const fanAirflowExpr = `INDEX(الأسعار!$B$${FANS_START}:$B$${FANS_END},MATCH(N${r},الأسعار!$A$${FANS_START}:$A$${FANS_END},0))`;
    const fanPriceExpr = `INDEX(الأسعار!$C$${FANS_START}:$C$${FANS_END},MATCH(N${r},الأسعار!$A$${FANS_START}:$A$${FANS_END},0))`;
    const isWallExpr = `INDEX(الأسعار!$D$${FANS_START}:$D$${FANS_END},MATCH(N${r},الأسعار!$A$${FANS_START}:$A$${FANS_END},0))="نعم"`;

    // O: Count
    row.getCell(15).value = {
      formula: `IF(OR(M${r}<=0,N${r}=""),0,ROUNDUP(ROUND(M${r}/${fanAirflowExpr},6),0))`,
      result: pre.fanCount,
    };
    styleCell(row.getCell(15), kind, INT_FMT);

    // P: Actual Flow
    row.getCell(16).value = {
      formula: `IF(O${r}>0,O${r}*${fanAirflowExpr},0)`,
      result: pre.actualFlow,
    };
    styleCell(row.getCell(16), kind, NUM_FMT);

    // Q: Fans Cost
    row.getCell(17).value = {
      formula: `IF(O${r}>0,O${r}*${fanPriceExpr},0)`,
      result: pre.fansCost,
    };
    styleCell(row.getCell(17), kind, CURRENCY_FMT);

    // R: Duct Weight
    row.getCell(18).value = {
      formula: `IF(OR(M${r}<=0,N${r}="",G${r}="لا",${isWallExpr}),0,C${r}*الأسعار!$B$${CONST_MAP.ventDuctWt})`,
      result: pre.ductWeightKg,
    };
    styleCell(row.getCell(18), kind, NUM_FMT);

    // S: Duct Cost
    row.getCell(19).value = {
      formula: `R${r}*الأسعار!$B$${CONST_MAP.ventDuctPrice}`,
      result: pre.ductCost,
    };
    styleCell(row.getCell(19), kind, CURRENCY_FMT);

    // T: Diffusers Cost
    row.getCell(20).value = {
      formula: `IF(M${r}<=0,0,H${r}*الأسعار!$E$${DIFF_ROWS.d15}+I${r}*الأسعار!$E$${DIFF_ROWS.d30}+J${r}*الأسعار!$E$${DIFF_ROWS.d45}+K${r}*الأسعار!$E$${DIFF_ROWS.d60})`,
      result: pre.diffusersCost,
    };
    styleCell(row.getCell(20), kind, CURRENCY_FMT);

    // U: Total Cost
    row.getCell(21).value = {
      formula: `IF(OR(M${r}<=0,N${r}=""),0,Q${r}+S${r}+T${r})`,
      result: pre.totalCost,
    };
    styleCell(row.getCell(21), kind, CURRENCY_FMT);

    if (!isEx) {
      wsVent.getCell(`C${r}`).dataValidation = {
        type: 'decimal',
        operator: 'greaterThan',
        allowBlank: false,
        formulae: [0],
      };
      wsVent.getCell(`F${r}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [`=الأسعار!$A$${FANS_START}:$A$${FANS_END}`],
      };
    }
  };

  const exVentRow = {
    id: 'ex_vent',
    place: 'مثال: مسجد 200م² (لا يدخل بالمجموع)',
    area: 200,
    height: 4,
    ach: 6,
    manualFanId: '',
    withDuct: 'نعم' as const,
    diffuser15: 0,
    diffuser30: 0,
    diffuser45: 0,
    diffuser60: 4,
  };
  const exVentCalc = calculateAllMechanics({ ...state, ventilationRows: [exVentRow] })
    .ventilation[0];
  writeVentRow(
    VENT_EXAMPLE_ROW,
    true,
    'مثال',
    exVentRow.place,
    200,
    4,
    6,
    '',
    'نعم',
    0,
    0,
    0,
    4,
    exVentCalc
  );

  calc.ventilation.forEach((vRow, idx) => {
    const r = vRow.row;
    const manualName = sortedAllFans.find((f) => f.id === r.manualFanId)?.name || '';
    writeVentRow(
      VENT_DATA_START + idx,
      false,
      idx + 1,
      r.place,
      r.area,
      r.height,
      r.ach,
      manualName,
      r.withDuct,
      r.diffuser15,
      r.diffuser30,
      r.diffuser45,
      r.diffuser60,
      vRow
    );
  });

  // =========================================================================
  // SHEET 6: الصحية (Plumbing)
  // =========================================================================
  setupSheetBase(wsPlumb, 5, '5:5');
  [7, 25, 11, 11, 11, 11, 11, 11, 11, 13, 13, 13, 15].forEach(
    (w, i) => (wsPlumb.getColumn(i + 1).width = w)
  );
  wsPlumb.mergeCells('A1:M1');
  wsPlumb.getCell('A1').value = `الأعمال الصحية — ${buildingDisplay} — ${dateDisplay}`;
  wsPlumb.getCell('A1').font = FONT_TITLE;
  wsPlumb.getCell('A1').alignment = { vertical: 'middle', horizontal: 'center' };
  wsPlumb.getRow(1).height = 28;

  const PLUMB_EXAMPLE_ROW = 6;
  const PLUMB_DATA_START = 7;
  const plumbHasData = state.plumbingRows.length > 0;
  const PLUMB_DATA_END = plumbHasData
    ? PLUMB_DATA_START + state.plumbingRows.length - 1
    : PLUMB_DATA_START;

  wsPlumb.getCell('A3').value = 'كلفة القطع ($)';
  wsPlumb.getCell('A3').fill = FILL_SUBHEADER;
  wsPlumb.getCell('A3').font = FONT_HEADER;
  wsPlumb.getCell('B3').value = plumbHasData
    ? {
        formula: `SUM(J${PLUMB_DATA_START}:J${PLUMB_DATA_END})`,
        result: calc.totals.plumbingFixturesCostSum,
      }
    : 0;
  styleCell(wsPlumb.getCell('B3'), 'calc', CURRENCY_FMT);

  wsPlumb.getCell('D3').value = 'كلفة PVC ($)';
  wsPlumb.getCell('D3').fill = FILL_SUBHEADER;
  wsPlumb.getCell('D3').font = FONT_HEADER;
  wsPlumb.getCell('E3').value = plumbHasData
    ? { formula: `SUM(K${PLUMB_DATA_START}:K${PLUMB_DATA_END})`, result: calc.totals.plumbingPvcCostSum }
    : 0;
  styleCell(wsPlumb.getCell('E3'), 'calc', CURRENCY_FMT);

  wsPlumb.getCell('G3').value = 'كلفة PPR ($)';
  wsPlumb.getCell('G3').fill = FILL_SUBHEADER;
  wsPlumb.getCell('G3').font = FONT_HEADER;
  wsPlumb.getCell('H3').value = plumbHasData
    ? { formula: `SUM(L${PLUMB_DATA_START}:L${PLUMB_DATA_END})`, result: calc.totals.plumbingPprCostSum }
    : 0;
  styleCell(wsPlumb.getCell('H3'), 'calc', CURRENCY_FMT);

  wsPlumb.getCell('L3').value = 'الإجمالي ($)';
  wsPlumb.getCell('L3').fill = FILL_SUBHEADER;
  wsPlumb.getCell('L3').font = FONT_HEADER;
  wsPlumb.getCell('M3').value = plumbHasData
    ? {
        formula: `SUM(M${PLUMB_DATA_START}:M${PLUMB_DATA_END})`,
        result: calc.totals.plumbingTotalCostSum,
      }
    : 0;
  styleCell(wsPlumb.getCell('M3'), 'total', CURRENCY_FMT);

  const plumbHdr = wsPlumb.getRow(5);
  plumbHdr.values = [
    '#',
    'البناء / المجموعة',
    'بطات',
    'مغاسل',
    'دوشات',
    'PVC 4" م',
    'PVC 3" م',
    'PVC 2" م',
    'PPR م',
    'كلفة القطع',
    'كلفة PVC',
    'كلفة PPR',
    'الإجمالي',
  ];
  styleHeaderRow(plumbHdr, 13);
  wsPlumb.autoFilter = `A5:M${Math.max(5, PLUMB_DATA_END)}`;

  const writePlumbRow = (
    r: number,
    isEx: boolean,
    lbl: string | number,
    bName: string,
    sq: number,
    snk: number,
    shw: number,
    pre: ReturnType<typeof calculateAllMechanics>['plumbing'][number]
  ) => {
    const kind = isEx ? 'example' : 'calc';
    const inKind = isEx ? 'example' : 'input';
    const row = wsPlumb.getRow(r);
    row.getCell(1).value = lbl;
    styleCell(row.getCell(1), kind);
    row.getCell(2).value = bName;
    styleCell(row.getCell(2), inKind, undefined, 'right');
    row.getCell(3).value = sq;
    styleCell(row.getCell(3), inKind, INT_FMT);
    row.getCell(4).value = snk;
    styleCell(row.getCell(4), inKind, INT_FMT);
    row.getCell(5).value = shw;
    styleCell(row.getCell(5), inKind, INT_FMT);

    row.getCell(6).value = {
      formula: `C${r}*الأسعار!$D$${FIX_ROWS.squat}`,
      result: pre.pvc4Meters,
    };
    styleCell(row.getCell(6), kind, NUM_FMT);

    row.getCell(7).value = {
      formula: `E${r}*الأسعار!$D$${FIX_ROWS.shower}`,
      result: pre.pvc3Meters,
    };
    styleCell(row.getCell(7), kind, NUM_FMT);

    row.getCell(8).value = {
      formula: `D${r}*الأسعار!$D$${FIX_ROWS.sink}`,
      result: pre.pvc2Meters,
    };
    styleCell(row.getCell(8), kind, NUM_FMT);

    row.getCell(9).value = {
      formula: `C${r}*الأسعار!$E$${FIX_ROWS.squat}+D${r}*الأسعار!$E$${FIX_ROWS.sink}+E${r}*الأسعار!$E$${FIX_ROWS.shower}`,
      result: pre.pprMeters,
    };
    styleCell(row.getCell(9), kind, NUM_FMT);

    row.getCell(10).value = {
      formula: `C${r}*الأسعار!$B$${FIX_ROWS.squat}+D${r}*الأسعار!$B$${FIX_ROWS.sink}+E${r}*الأسعار!$B$${FIX_ROWS.shower}`,
      result: pre.fixturesCost,
    };
    styleCell(row.getCell(10), kind, CURRENCY_FMT);

    row.getCell(11).value = {
      formula: `F${r}*الأسعار!$E$${PIPE_ROWS.pvc4}+G${r}*الأسعار!$E$${PIPE_ROWS.pvc3}+H${r}*الأسعار!$E$${PIPE_ROWS.pvc2}`,
      result: pre.pvcCost,
    };
    styleCell(row.getCell(11), kind, CURRENCY_FMT);

    row.getCell(12).value = {
      formula: `I${r}*الأسعار!$E$${PIPE_ROWS.ppr}`,
      result: pre.pprCost,
    };
    styleCell(row.getCell(12), kind, CURRENCY_FMT);

    row.getCell(13).value = {
      formula: `J${r}+K${r}+L${r}`,
      result: pre.totalCost,
    };
    styleCell(row.getCell(13), kind, CURRENCY_FMT);
  };

  const exPlumbRow = {
    id: 'ex_plumb',
    buildingName: 'مثال: حمام قياسي (لا يدخل بالمجموع)',
    squatCount: 1,
    sinkCount: 1,
    showerCount: 1,
  };
  const exPlumbCalc = calculateAllMechanics({ ...state, plumbingRows: [exPlumbRow] }).plumbing[0];
  writePlumbRow(
    PLUMB_EXAMPLE_ROW,
    true,
    'مثال',
    exPlumbRow.buildingName,
    1,
    1,
    1,
    exPlumbCalc
  );

  calc.plumbing.forEach((pRow, idx) => {
    const r = pRow.row;
    writePlumbRow(
      PLUMB_DATA_START + idx,
      false,
      idx + 1,
      r.buildingName,
      r.squatCount,
      r.sinkCount,
      r.showerCount,
      pRow
    );
  });

  // =========================================================================
  // SHEET 8: المجموع النهائي
  // =========================================================================
  setupSheetBase(wsFinal, 5);
  [30, 40, 16, 20].forEach((w, i) => (wsFinal.getColumn(i + 1).width = w));
  wsFinal.mergeCells('A1:D1');
  wsFinal.getCell('A1').value = 'المجموع النهائي لأعمال الميكانيك';
  wsFinal.getCell('A1').font = FONT_TITLE;
  wsFinal.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
  wsFinal.getRow(1).height = 30;

  wsFinal.getCell('A2').value = 'اسم البناء:';
  wsFinal.getCell('B2').value = buildingDisplay;
  wsFinal.getCell('C2').value = 'تاريخ الكشف:';
  wsFinal.getCell('D2').value = dateDisplay;
  [wsFinal.getCell('A2'), wsFinal.getCell('C2')].forEach((c) => (c.font = FONT_BOLD));

  const vrfWarnExpr = vrfHasData ? `COUNTIF(VRF!C${VRF_DATA_START}:C${VRF_DATA_END},"<=0")` : '0';
  const exhWarnExpr = exhHasData ? `COUNTIF(المراوح!C${EXH_DATA_START}:C${EXH_DATA_END},"<=0")` : '0';
  const ventWarnExpr = ventHasData
    ? `(COUNTIF(التهوية!C${VENT_DATA_START}:C${VENT_DATA_END},"<=0")+COUNTIF(التهوية!D${VENT_DATA_START}:D${VENT_DATA_END},"<=0")+COUNTIF(التهوية!E${VENT_DATA_START}:E${VENT_DATA_END},"<=0"))`
    : '0';
  const plumbWarnExpr = plumbHasData
    ? `COUNTIFS(الصحية!C${PLUMB_DATA_START}:C${PLUMB_DATA_END},"<=0",الصحية!D${PLUMB_DATA_START}:D${PLUMB_DATA_END},"<=0",الصحية!E${PLUMB_DATA_START}:E${PLUMB_DATA_END},"<=0")`
    : '0';

  wsFinal.mergeCells('A4:D4');
  const finWarn = wsFinal.getCell('A4');
  finWarn.value = {
    formula: `IF(OR(الحاسبة!A5<>"",(${vrfWarnExpr}+${exhWarnExpr}+${ventWarnExpr}+${plumbWarnExpr})>0),"⚠ يوجد أسطر ناقصة أو بلا سعر وغير محسوبة","")`,
    result: calc.totals.anyIncompleteInMainTabs
      ? '⚠ يوجد أسطر ناقصة أو بلا سعر وغير محسوبة'
      : '',
  };
  finWarn.fill = FILL_WARN_AMBER;
  finWarn.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF92400E' } };
  finWarn.alignment = { horizontal: 'center', vertical: 'middle' };

  const finHdr = wsFinal.getRow(5);
  finHdr.values = ['القسم', 'ملخص الكميات', 'النسبة', 'التكلفة ($)'];
  styleHeaderRow(finHdr, 4);
  wsFinal.autoFilter = 'A5:D10';

  const finRowsSpec: [number, string, string, string, number][] = [
    [
      6,
      '1. التكييف (HVAC)',
      `مساحة ${calc.totals.hvacAreaSum} م² · ${calc.totals.hvacUnitCountSum} قطعة`,
      `=الحاسبة!P3`,
      calc.totals.hvacTotalCostSum,
    ],
    [
      7,
      '2. نظام VRF',
      `مساحة ${calc.totals.vrfAreaSum} م²`,
      `=VRF!E4`,
      calc.totals.vrfTotalCostSum,
    ],
    [
      8,
      '3. مراوح الخلاءات',
      `${calc.totals.exhaustFansCountSum} مروحة · ${calc.totals.exhaustEavCountSum} EAV`,
      `=المراوح!L3`,
      calc.totals.exhaustTotalCostSum,
    ],
    [
      9,
      '4. التهوية (مساجد وصالات)',
      `${calc.totals.ventFansCountSum} مروحة · ${calc.totals.ventDuctWeightSum} كغ صاج`,
      `=التهوية!U3`,
      calc.totals.ventTotalCostSum,
    ],
    [
      10,
      '5. الأعمال الصحية',
      `بطات ${calc.totals.plumbingSquatSum} · مغاسل ${calc.totals.plumbingSinkSum} · دوشات ${calc.totals.plumbingShowerSum}`,
      `=الصحية!M3`,
      calc.totals.plumbingTotalCostSum,
    ],
  ];

  finRowsSpec.forEach(([r, title, desc, formulaRef, res]) => {
    wsFinal.getCell(r, 1).value = title;
    styleCell(wsFinal.getCell(r, 1), 'calc', undefined, 'right');
    wsFinal.getCell(r, 2).value = desc;
    styleCell(wsFinal.getCell(r, 2), 'calc', undefined, 'right');
    wsFinal.getCell(r, 3).value = {
      formula: `IF($D$11>0,D${r}/$D$11,0)`,
      result: calc.totals.grandTotalCost > 0 ? res / calc.totals.grandTotalCost : 0,
    };
    styleCell(wsFinal.getCell(r, 3), 'calc', PCT_FMT);
    wsFinal.getCell(r, 4).value = {
      formula: formulaRef.replace(/^=/, ''),
      result: res,
    };
    styleCell(wsFinal.getCell(r, 4), 'calc', CURRENCY_FMT);
  });

  wsFinal.getCell(11, 1).value = 'الإجمالي العام لأعمال الميكانيك';
  styleCell(wsFinal.getCell(11, 1), 'total', undefined, 'right');
  wsFinal.getCell(11, 2).value = '';
  styleCell(wsFinal.getCell(11, 2), 'total');
  wsFinal.getCell(11, 3).value = {
    formula: 'IF(D11>0,1,0)',
    result: calc.totals.grandTotalCost > 0 ? 1 : 0,
  };
  styleCell(wsFinal.getCell(11, 3), 'total', PCT_FMT);
  wsFinal.getCell(11, 4).value = {
    formula: 'SUM(D6:D10)',
    result: calc.totals.grandTotalCost,
  };
  styleCell(wsFinal.getCell(11, 4), 'total', CURRENCY_FMT);

  // =========================================================================
  // SHEET 1: التقرير (Executive Summary reading live from sheets)
  // =========================================================================
  setupSheetBase(wsReport, 4);
  [28, 36, 16, 20].forEach((w, i) => (wsReport.getColumn(i + 1).width = w));
  wsReport.mergeCells('A1:D1');
  wsReport.getCell('A1').value = 'التقرير التنفيذي لتقدير كلفة أعمال الميكانيك';
  wsReport.getCell('A1').font = FONT_TITLE;
  wsReport.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
  wsReport.getRow(1).height = 32;

  wsReport.getCell('A2').value = 'اسم البناء:';
  wsReport.getCell('B2').value = buildingDisplay;
  wsReport.getCell('C2').value = 'تاريخ الكشف:';
  wsReport.getCell('D2').value = dateDisplay;
  [wsReport.getCell('A2'), wsReport.getCell('C2')].forEach((c) => (c.font = FONT_BOLD));

  wsReport.mergeCells('A3:D3');
  const repWarn = wsReport.getCell('A3');
  repWarn.value = {
    formula: `IF('المجموع النهائي'!A4<>"",'المجموع النهائي'!A4,"")`,
    result: calc.totals.anyIncompleteInMainTabs
      ? '⚠ يوجد أسطر ناقصة أو بلا سعر وغير محسوبة'
      : '',
  };
  repWarn.fill = FILL_WARN_AMBER;
  repWarn.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF92400E' } };
  repWarn.alignment = { horizontal: 'center', vertical: 'middle' };

  const repHdr = wsReport.getRow(4);
  repHdr.values = ['القسم', 'التفاصيل', 'النسبة', 'التكلفة ($)'];
  styleHeaderRow(repHdr, 4);
  wsReport.autoFilter = 'A4:D9';

  for (let r = 5; r <= 10; r++) {
    const srcR = r + 1; // rows 6..11 in المجموع النهائي
    const isGrand = srcR === 11;
    const kind = isGrand ? 'total' : 'calc';
    wsReport.getCell(r, 1).value = {
      formula: `'المجموع النهائي'!A${srcR}`,
      result: wsFinal.getCell(srcR, 1).value as string,
    };
    styleCell(wsReport.getCell(r, 1), kind, undefined, 'right');

    wsReport.getCell(r, 2).value = {
      formula: `'المجموع النهائي'!B${srcR}`,
      result: (wsFinal.getCell(srcR, 2).value as string) || '',
    };
    styleCell(wsReport.getCell(r, 2), kind, undefined, 'right');

    wsReport.getCell(r, 3).value = {
      formula: `'المجموع النهائي'!C${srcR}`,
      result: (wsFinal.getCell(srcR, 3).value as { result: number }).result,
    };
    styleCell(wsReport.getCell(r, 3), kind, PCT_FMT);

    wsReport.getCell(r, 4).value = {
      formula: `'المجموع النهائي'!D${srcR}`,
      result: (wsFinal.getCell(srcR, 4).value as { result: number }).result,
    };
    styleCell(wsReport.getCell(r, 4), kind, CURRENCY_FMT);
  }

  // Plumbing lengths recap in Report rows 13..18
  wsReport.getCell('A12').value = 'ملخص أطوال أنابيب الصحية والدكت';
  wsReport.getCell('A12').font = FONT_BOLD;
  const pipeRecapHdr = wsReport.getRow(13);
  pipeRecapHdr.values = ['البند', 'الكمية الإجمالية', 'الوحدة', 'الكلفة ($)'];
  styleHeaderRow(pipeRecapHdr, 4);

  const pSumFormula = (col: string) =>
    plumbHasData ? `SUM(الصحية!${col}${PLUMB_DATA_START}:${col}${PLUMB_DATA_END})` : '0';

  const pipeRecap: [number, string, string, string, string, number, number][] = [
    [14, 'أنابيب صرف PVC 4"', pSumFormula('F'), 'م.ط', `F*الأسعار!$E$${PIPE_ROWS.pvc4}`, calc.totals.plumbingPvc4MetersSum, calc.totals.plumbingPvc4MetersSum * cfg.plumbingPipePrices.pvc4],
    [15, 'أنابيب صرف PVC 3"', pSumFormula('G'), 'م.ط', `G*الأسعار!$E$${PIPE_ROWS.pvc3}`, calc.totals.plumbingPvc3MetersSum, calc.totals.plumbingPvc3MetersSum * cfg.plumbingPipePrices.pvc3],
    [16, 'أنابيب صرف PVC 2"', pSumFormula('H'), 'م.ط', `H*الأسعار!$E$${PIPE_ROWS.pvc2}`, calc.totals.plumbingPvc2MetersSum, calc.totals.plumbingPvc2MetersSum * cfg.plumbingPipePrices.pvc2],
    [17, 'أنابيب تغذية PPR', pSumFormula('I'), 'م.ط', `I*الأسعار!$E$${PIPE_ROWS.ppr}`, calc.totals.plumbingPprMetersSum, calc.totals.plumbingPprCostSum],
    [18, 'دكت التكييف', 'الحاسبة!J3', 'كغ', 'الحاسبة!N3', calc.totals.hvacDuctWeightSum, calc.totals.hvacDuctCostSum],
    [19, 'صاج التهوية', 'التهوية!H3', 'كغ', `التهوية!H3*الأسعار!$B$${CONST_MAP.ventDuctWt}`, calc.totals.ventDuctWeightSum, calc.totals.ventDuctCostSum],
  ];

  pipeRecap.forEach(([r, lbl, qtyExpr, unit, _, qtyVal, costVal], i) => {
    wsReport.getCell(r, 1).value = lbl;
    styleCell(wsReport.getCell(r, 1), 'calc', undefined, 'right');
    wsReport.getCell(r, 2).value = { formula: qtyExpr, result: qtyVal };
    styleCell(wsReport.getCell(r, 2), 'calc', NUM_FMT);
    wsReport.getCell(r, 3).value = unit;
    styleCell(wsReport.getCell(r, 3), 'calc');
    const costFormula =
      i === 0
        ? `B${r}*الأسعار!$E$${PIPE_ROWS.pvc4}`
        : i === 1
        ? `B${r}*الأسعار!$E$${PIPE_ROWS.pvc3}`
        : i === 2
        ? `B${r}*الأسعار!$E$${PIPE_ROWS.pvc2}`
        : i === 3
        ? `B${r}*الأسعار!$E$${PIPE_ROWS.ppr}`
        : i === 4
        ? `الحاسبة!N3`
        : `B${r}*الأسعار!$B$${CONST_MAP.ventDuctPrice}`;
    wsReport.getCell(r, 4).value = { formula: costFormula, result: costVal };
    styleCell(wsReport.getCell(r, 4), 'calc', CURRENCY_FMT);
  });

  appendMechanicsCopyrightRow(wsReport, 4, cleanSignature);
  appendMechanicsCopyrightRow(wsFinal, 4, cleanSignature);
  await protectExcelJsWorkbookCopyright(wb, cleanSignature);

  return wb;
}

export async function exportMechanicsReportToExcel(
  state: MechanicsState,
  ownerSignature: string = DEFAULT_OWNER_SIGNATURE
): Promise<void> {
  const wb = await buildMechanicsWorkbook(state, ownerSignature);
  const buffer = await wb.xlsx.writeBuffer();
  const bName = sanitizeFilenamePart(state.buildingName || '');
  const dStr = sanitizeFilenamePart(state.inspectionDate || '');
  const fileName = bName
    ? `تقرير_ميكانيك_${bName}${dStr ? `_${dStr}` : ''}.xlsx`
    : 'تقرير_ميكانيك.xlsx';

  await downloadXlsxBufferOffline(buffer as ArrayBuffer, fileName);
}
