import ExcelJS from 'exceljs';
import type { Block, Project } from '../types/boq';
import type { MechanicsConfig } from '../types/mechanics';
import { collectProjectSpaceMechanics, type CollectedSpaceMepEntry } from '../utils/spaceMechanics';
import { sortFansAscending } from '../utils/mechanicsDefaults';
import {
  type DownloadOfflineResult,
  downloadXlsxBufferOffline,
  sanitizeDownloadFilename,
} from '../utils/mobileDownload';
import { protectExcelJsWorkbookCopyright } from '../utils/excelProtection';

const CURRENCY_FMT = '$#,##0.00';
const NUM_FMT = '#,##0.##';
const INT_FMT = '#,##0';

const FILL_TITLE: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F5347' } };
const FILL_HEADER: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF334155' } };
const FILL_INPUT: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF9C3' } };
const FILL_CALC: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
const FILL_TOTAL: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
const FILL_META: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };

const BORDER_THIN: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FF94A3B8' } },
  left: { style: 'thin', color: { argb: 'FF94A3B8' } },
  bottom: { style: 'thin', color: { argb: 'FF94A3B8' } },
  right: { style: 'thin', color: { argb: 'FF94A3B8' } },
};

const FONT_TITLE: Partial<ExcelJS.Font> = { name: 'Arial', size: 13, bold: true, color: { argb: 'FFFFFFFF' } };
const FONT_HDR: Partial<ExcelJS.Font> = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
const FONT_BODY: Partial<ExcelJS.Font> = { name: 'Arial', size: 10, color: { argb: 'FF0F172A' } };
const FONT_BOLD: Partial<ExcelJS.Font> = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF0F172A' } };

function cleanXmlText(input: unknown): string {
  return String(input ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim();
}

function safeSheetName(raw: string): string {
  return cleanXmlText(raw).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31).trim() || 'Sheet';
}

function colLetter(colIdx1: number): string {
  let n = colIdx1;
  let out = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function initRtlSheet(ws: ExcelJS.Worksheet, title: string, colCount: number, freezeRow = 3): void {
  ws.views = [{ rightToLeft: true, state: 'frozen', ySplit: freezeRow }];
  ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

  ws.mergeCells(1, 1, 1, colCount);
  const tCell = ws.getCell(1, 1);
  tCell.value = cleanXmlText(title);
  tCell.font = FONT_TITLE;
  tCell.fill = FILL_TITLE;
  tCell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true, readingOrder: 'rtl' };
  tCell.border = BORDER_THIN;
  ws.getRow(1).height = 34;

  ws.getRow(2).height = 10;
}

function styleHeaderRow(ws: ExcelJS.Worksheet, rowNum: number, headers: string[]): void {
  const row = ws.getRow(rowNum);
  row.height = 32;
  headers.forEach((h, i) => {
    const c = row.getCell(i + 1);
    c.value = cleanXmlText(h);
    c.fill = FILL_HEADER;
    c.font = FONT_HDR;
    c.border = BORDER_THIN;
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true, readingOrder: 'rtl' };
  });
}

function styleDataCell(
  cell: ExcelJS.Cell,
  kind: 'input' | 'calc' | 'total' | 'meta',
  numFmt?: string,
  align: ExcelJS.Alignment['horizontal'] = 'center'
): void {
  cell.border = BORDER_THIN;
  cell.alignment = { horizontal: align, vertical: 'middle', wrapText: true };
  if (numFmt) cell.numFmt = numFmt;
  if (kind === 'input') {
    cell.fill = FILL_INPUT;
    cell.font = FONT_BOLD;
  } else if (kind === 'total') {
    cell.fill = FILL_TOTAL;
    cell.font = FONT_BOLD;
  } else if (kind === 'meta') {
    cell.fill = FILL_META;
    cell.font = FONT_BOLD;
  } else {
    cell.fill = FILL_CALC;
    cell.font = FONT_BODY;
  }
}

export async function buildSpaceMechanicsWorkbook(
  project: Project,
  config: MechanicsConfig,
  ownerSignature = '© م. محمد عواد — جميع الحقوق محفوظة',
  blocksOverride?: Block[]
): Promise<ExcelJS.Workbook> {
  const summary = collectProjectSpaceMechanics(project, config, blocksOverride);
  if (!summary.hasAnyEnabled) {
    throw new Error('لا توجد فراغات مفعّل فيها قسم الميكانيك والصحية للتصدير');
  }

  const cleanSig = cleanXmlText(ownerSignature) || '© م. محمد عواد — جميع الحقوق محفوظة';
  const wb = new ExcelJS.Workbook();
  wb.creator = cleanSig;
  wb.company = cleanSig;
  wb.created = new Date();
  wb.calcProperties = { fullCalcOnLoad: true };

  const projectName = cleanXmlText(project.name || 'المشروع');
  const sortedFans = sortFansAscending(config.fans);
  const extraFixtures = config.extraPlumbingFixtures || [];

  // Sheet names (<= 31 chars, clean)
  const SN_SUMMARY = safeSheetName('ملخص الميكانيك والصحية');
  const SN_PLUMB = safeSheetName('الصحية (سواد وبياض)');
  const SN_AC = safeSheetName('التكييف');
  const SN_VRF = safeSheetName('VRF');
  const SN_EXHAUST = safeSheetName('مراوح الخلاءات');
  const SN_VENT = safeSheetName('التهوية');
  const SN_PRICES = safeSheetName('الأسعار والمعاملات');

  const wsSummary = wb.addWorksheet(SN_SUMMARY);
  const wsPlumb = wb.addWorksheet(SN_PLUMB);
  const wsAc = wb.addWorksheet(SN_AC);
  const wsVrf = wb.addWorksheet(SN_VRF);
  const wsExhaust = wb.addWorksheet(SN_EXHAUST);
  const wsVent = wb.addWorksheet(SN_VENT);
  const wsPrices = wb.addWorksheet(SN_PRICES);

  // =========================================================================
  // 1) PRICES & PARAMETERS SHEET (single editable source of truth)
  // =========================================================================
  initRtlSheet(wsPrices, `الأسعار والمعاملات المرجعية — ${projectName}`, 5, 3);
  styleHeaderRow(wsPrices, 3, ['المجموعة', 'البند', 'الوحدة', 'السعر / المعامل', 'ملاحظة']);
  const pRef: Record<string, string> = {};
  let pr = 4;
  const addParam = (key: string, group: string, label: string, unit: string, val: number, fmt: string, note = '') => {
    const row = wsPrices.getRow(pr);
    row.height = 24;
    row.getCell(1).value = cleanXmlText(group);
    styleDataCell(row.getCell(1), 'meta', undefined, 'right');
    row.getCell(2).value = cleanXmlText(label);
    styleDataCell(row.getCell(2), 'calc', undefined, 'right');
    row.getCell(3).value = cleanXmlText(unit);
    styleDataCell(row.getCell(3), 'calc');
    row.getCell(4).value = Number(val) || 0;
    styleDataCell(row.getCell(4), 'input', fmt);
    row.getCell(5).value = cleanXmlText(note);
    styleDataCell(row.getCell(5), 'calc', undefined, 'right');
    pRef[key] = `'${SN_PRICES}'!$D$${pr}`;
    pr += 1;
  };

  addParam('vrfPrice', 'التكييف و VRF', 'سعر المتر المربع لنظام VRF', '$/م²', config.vrfPricePerSqm, CURRENCY_FMT);
  addParam('acDuctPrice', 'التكييف و VRF', 'سعر كغ الدكت للتكييف', '$/كغ', config.acDuctPricePerKg, CURRENCY_FMT);
  addParam('exhaustFlow', 'السحب والتهوية', 'غزارة سحب الخلاء الواحد', 'م³/سا', config.exhaustFlowPerBathroom, NUM_FMT);
  addParam('eavPrice', 'السحب والتهوية', 'سعر فتحة السحب EAV', '$/فتحة', config.eavUnitPrice, CURRENCY_FMT);
  addParam('ventDuctWt', 'السحب والتهوية', 'وزن دكت التهوية', 'كغ/م²', config.ventDuctWeightPerSqm, NUM_FMT);
  addParam('ventDuctPrice', 'السحب والتهوية', 'سعر كغ دكت التهوية', '$/كغ', config.ventDuctPricePerKg, CURRENCY_FMT);
  addParam('d15', 'الدفيوزرات', 'دفيوزر 15×15', '$/قطعة', config.diffuserPrices.d15, CURRENCY_FMT);
  addParam('d30', 'الدفيوزرات', 'دفيوزر 30×30', '$/قطعة', config.diffuserPrices.d30, CURRENCY_FMT);
  addParam('d45', 'الدفيوزرات', 'دفيوزر 45×45', '$/قطعة', config.diffuserPrices.d45, CURRENCY_FMT);
  addParam('d60', 'الدفيوزرات', 'دفيوزر 60×60', '$/قطعة', config.diffuserPrices.d60, CURRENCY_FMT);
  addParam('pvc4Price', 'أنابيب الصحية', 'PVC 4"', '$/م', config.plumbingPipePrices.pvc4, CURRENCY_FMT);
  addParam('pvc3Price', 'أنابيب الصحية', 'PVC 3"', '$/م', config.plumbingPipePrices.pvc3, CURRENCY_FMT);
  addParam('pvc2Price', 'أنابيب الصحية', 'PVC 2"', '$/م', config.plumbingPipePrices.pvc2, CURRENCY_FMT);
  addParam('pprPrice', 'أنابيب الصحية', 'PPR تغذية (بارد+ساخن)', '$/م', config.plumbingPipePrices.ppr, CURRENCY_FMT);
  addParam('sqPrice', 'التجهيزات الأساسية', config.plumbingFixtures.squat.label, '$/قطعة', config.plumbingFixtures.squat.price, CURRENCY_FMT);
  addParam('sqPvc', 'معدلات الصحية', `PVC 4" لكل ${config.plumbingFixtures.squat.label}`, 'م', config.plumbingFixtures.squat.pvcMeters, NUM_FMT);
  addParam('sqPpr', 'معدلات الصحية', `PPR لكل ${config.plumbingFixtures.squat.label}`, 'م', config.plumbingFixtures.squat.pprMeters, NUM_FMT);
  addParam('skPrice', 'التجهيزات الأساسية', config.plumbingFixtures.sink.label, '$/قطعة', config.plumbingFixtures.sink.price, CURRENCY_FMT);
  addParam('skPvc', 'معدلات الصحية', `PVC 2" لكل ${config.plumbingFixtures.sink.label}`, 'م', config.plumbingFixtures.sink.pvcMeters, NUM_FMT);
  addParam('skPpr', 'معدلات الصحية', `PPR لكل ${config.plumbingFixtures.sink.label}`, 'م', config.plumbingFixtures.sink.pprMeters, NUM_FMT);
  addParam('shPrice', 'التجهيزات الأساسية', config.plumbingFixtures.shower.label, '$/قطعة', config.plumbingFixtures.shower.price, CURRENCY_FMT);
  addParam('shPvc', 'معدلات الصحية', `PVC 3" لكل ${config.plumbingFixtures.shower.label}`, 'م', config.plumbingFixtures.shower.pvcMeters, NUM_FMT);
  addParam('shPpr', 'معدلات الصحية', `PPR لكل ${config.plumbingFixtures.shower.label}`, 'م', config.plumbingFixtures.shower.pprMeters, NUM_FMT);
  for (const fx of extraFixtures) {
    addParam(`fx_${fx.id}_price`, 'تجهيزات إضافية', fx.label, '$/قطعة', fx.price, CURRENCY_FMT);
    addParam(`fx_${fx.id}_pvc`, 'تجهيزات إضافية', `PVC (${fx.drainDiameter}) لكل ${fx.label}`, 'م', fx.pvcMeters, NUM_FMT);
    addParam(`fx_${fx.id}_ppr`, 'تجهيزات إضافية', `PPR لكل ${fx.label}`, 'م', fx.pprMeters, NUM_FMT);
  }
  wsPrices.columns = [{ width: 22 }, { width: 34 }, { width: 14 }, { width: 16 }, { width: 28 }];

  // =========================================================================
  // 2) PLUMBING SHEET (الصحية: سواد وبياض)
  // =========================================================================
  const plumbEntries = summary.entries.filter((e) => e.calc.plumbing);
  const plumbHeaders = [
    'الفراغ / الموقع',
    'التكرار',
    config.plumbingFixtures.squat.label,
    config.plumbingFixtures.sink.label,
    config.plumbingFixtures.shower.label,
    ...extraFixtures.map((fx) => fx.label),
    'يدوي؟',
    'PVC 4" (م)',
    'PVC 3" (م)',
    'PVC 2" (م)',
    'PPR (م)',
    'كلفة البياض',
    'كلفة PVC',
    'كلفة PPR',
    'إجمالي الفراغ',
    'الإجمالي × التكرار',
  ];
  initRtlSheet(wsPlumb, `جدول الأعمال الصحية (سواد وبياض) — ${projectName}`, plumbHeaders.length, 3);
  styleHeaderRow(wsPlumb, 3, plumbHeaders);

  const fxStartCol = 6;
  const manualCol = fxStartCol + extraFixtures.length;
  const cPvc4 = manualCol + 1;
  const cPvc3 = manualCol + 2;
  const cPvc2 = manualCol + 3;
  const cPpr = manualCol + 4;
  const cFixCost = manualCol + 5;
  const cPvcCost = manualCol + 6;
  const cPprCost = manualCol + 7;
  const cSingleTot = manualCol + 8;
  const cGrandTot = manualCol + 9;

  let rp = 4;
  plumbEntries.forEach((entry: CollectedSpaceMepEntry) => {
    const p = entry.calc.plumbing!;
    const row = wsPlumb.getRow(rp);
    row.height = 24;
    row.getCell(1).value = cleanXmlText(entry.label);
    styleDataCell(row.getCell(1), 'calc', undefined, 'right');
    row.getCell(2).value = entry.multiplier;
    styleDataCell(row.getCell(2), 'input', INT_FMT);
    row.getCell(3).value = p.squatCount;
    styleDataCell(row.getCell(3), 'input', INT_FMT);
    row.getCell(4).value = p.sinkCount;
    styleDataCell(row.getCell(4), 'input', INT_FMT);
    row.getCell(5).value = p.showerCount;
    styleDataCell(row.getCell(5), 'input', INT_FMT);

    const extraPvc4Parts: string[] = [`C${rp}*${pRef.sqPvc}`];
    const extraPvc3Parts: string[] = [`E${rp}*${pRef.shPvc}`];
    const extraPvc2Parts: string[] = [`D${rp}*${pRef.skPvc}`];
    const extraPprParts: string[] = [`C${rp}*${pRef.sqPpr}`, `D${rp}*${pRef.skPpr}`, `E${rp}*${pRef.shPpr}`];
    const fixCostParts: string[] = [`C${rp}*${pRef.sqPrice}`, `D${rp}*${pRef.skPrice}`, `E${rp}*${pRef.shPrice}`];

    extraFixtures.forEach((fx, i) => {
      const col = fxStartCol + i;
      const qty = p.extraItems.find((it) => it.fixture.id === fx.id)?.count || 0;
      row.getCell(col).value = qty;
      styleDataCell(row.getCell(col), 'input', INT_FMT);
      const cl = colLetter(col);
      fixCostParts.push(`${cl}${rp}*${pRef[`fx_${fx.id}_price`]}`);
      if (fx.drainDiameter === '4"') extraPvc4Parts.push(`${cl}${rp}*${pRef[`fx_${fx.id}_pvc`]}`);
      if (fx.drainDiameter === '3"') extraPvc3Parts.push(`${cl}${rp}*${pRef[`fx_${fx.id}_pvc`]}`);
      if (fx.drainDiameter === '2"') extraPvc2Parts.push(`${cl}${rp}*${pRef[`fx_${fx.id}_pvc`]}`);
      if (fx.pprMeters > 0) extraPprParts.push(`${cl}${rp}*${pRef[`fx_${fx.id}_ppr`]}`);
    });

    row.getCell(manualCol).value = p.manualPipeLengths ? 'نعم' : 'لا';
    styleDataCell(row.getCell(manualCol), 'calc');

    if (p.manualPipeLengths) {
      row.getCell(cPvc4).value = p.pvc4Meters;
      row.getCell(cPvc3).value = p.pvc3Meters;
      row.getCell(cPvc2).value = p.pvc2Meters;
      row.getCell(cPpr).value = p.pprMeters;
      styleDataCell(row.getCell(cPvc4), 'input', NUM_FMT);
      styleDataCell(row.getCell(cPvc3), 'input', NUM_FMT);
      styleDataCell(row.getCell(cPvc2), 'input', NUM_FMT);
      styleDataCell(row.getCell(cPpr), 'input', NUM_FMT);
    } else {
      row.getCell(cPvc4).value = { formula: extraPvc4Parts.join('+'), result: p.pvc4Meters };
      row.getCell(cPvc3).value = { formula: extraPvc3Parts.join('+'), result: p.pvc3Meters };
      row.getCell(cPvc2).value = { formula: extraPvc2Parts.join('+'), result: p.pvc2Meters };
      row.getCell(cPpr).value = { formula: extraPprParts.join('+'), result: p.pprMeters };
      styleDataCell(row.getCell(cPvc4), 'calc', NUM_FMT);
      styleDataCell(row.getCell(cPvc3), 'calc', NUM_FMT);
      styleDataCell(row.getCell(cPvc2), 'calc', NUM_FMT);
      styleDataCell(row.getCell(cPpr), 'calc', NUM_FMT);
    }

    row.getCell(cFixCost).value = { formula: fixCostParts.join('+'), result: p.fixturesCost };
    styleDataCell(row.getCell(cFixCost), 'calc', CURRENCY_FMT);

    const l4 = colLetter(cPvc4), l3 = colLetter(cPvc3), l2 = colLetter(cPvc2), lp = colLetter(cPpr);
    row.getCell(cPvcCost).value = {
      formula: `${l4}${rp}*${pRef.pvc4Price}+${l3}${rp}*${pRef.pvc3Price}+${l2}${rp}*${pRef.pvc2Price}`,
      result: p.pvcCost,
    };
    styleDataCell(row.getCell(cPvcCost), 'calc', CURRENCY_FMT);

    row.getCell(cPprCost).value = { formula: `${lp}${rp}*${pRef.pprPrice}`, result: p.pprCost };
    styleDataCell(row.getCell(cPprCost), 'calc', CURRENCY_FMT);

    const lFix = colLetter(cFixCost), lPvc = colLetter(cPvcCost), lPprC = colLetter(cPprCost), lSingle = colLetter(cSingleTot);
    row.getCell(cSingleTot).value = { formula: `${lFix}${rp}+${lPvc}${rp}+${lPprC}${rp}`, result: p.totalCost };
    styleDataCell(row.getCell(cSingleTot), 'calc', CURRENCY_FMT);

    row.getCell(cGrandTot).value = { formula: `${lSingle}${rp}*B${rp}`, result: p.totalCost * entry.multiplier };
    styleDataCell(row.getCell(cGrandTot), 'total', CURRENCY_FMT);
    rp += 1;
  });

  const plumbLastData = Math.max(4, rp - 1);
  if (plumbEntries.length > 0) {
    wsPlumb.autoFilter = { from: { row: 3, column: 1 }, to: { row: plumbLastData, column: plumbHeaders.length } };
  }
  const plumbTotRow = rp;
  wsPlumb.getRow(plumbTotRow).height = 28;
  wsPlumb.getCell(plumbTotRow, 1).value = 'الإجمالي الكلي للصحية';
  styleDataCell(wsPlumb.getCell(plumbTotRow, 1), 'total', undefined, 'right');
  for (let col = 2; col <= plumbHeaders.length; col++) {
    const cell = wsPlumb.getCell(plumbTotRow, col);
    if (col === manualCol || col === cSingleTot) {
      cell.value = '';
      styleDataCell(cell, 'total');
    } else if (plumbEntries.length > 0) {
      const cl = colLetter(col);
      cell.value = { formula: `SUM(${cl}4:${cl}${plumbLastData})` };
      const isCurr = col >= cFixCost;
      styleDataCell(cell, 'total', isCurr ? CURRENCY_FMT : NUM_FMT);
    } else {
      cell.value = 0;
      styleDataCell(cell, 'total', NUM_FMT);
    }
  }
  wsPlumb.columns = plumbHeaders.map((_, idx) => ({ width: idx === 0 ? 34 : idx >= cFixCost ? 16 : 13 }));

  // =========================================================================
  // 3) HVAC AC SHEET (التكييف — المنفصل/المركزي فقط بدون VRF)
  // =========================================================================
  const acEntries = summary.entries.filter((e) => e.calc.hvacAc);
  const acHeaders = [
    'الفراغ / الموقع',
    'نوع المكان',
    'المساحة (م²)',
    'التكرار',
    'Ton المطلوب',
    'BTU',
    'نوع المكيف',
    'استطاعة القطعة (Ton)',
    'عدد القطع',
    'سعر القطعة ($)',
    'كلفة المكيفات',
    'وزن الدكت (كغ)',
    'كلفة الدكت',
    'إجمالي الفراغ',
    'الإجمالي × التكرار',
  ];
  initRtlSheet(wsAc, `جدول التكييف (منفصل / مركزي) — ${projectName}`, acHeaders.length, 3);
  styleHeaderRow(wsAc, 3, acHeaders);
  let ra = 4;
  acEntries.forEach((entry) => {
    const h = entry.calc.hvacAc!;
    const row = wsAc.getRow(ra);
    row.height = 24;
    row.getCell(1).value = cleanXmlText(entry.label);
    styleDataCell(row.getCell(1), 'calc', undefined, 'right');
    row.getCell(2).value = cleanXmlText(h.row.placeType);
    styleDataCell(row.getCell(2), 'calc');
    row.getCell(3).value = entry.singleArea;
    styleDataCell(row.getCell(3), 'input', NUM_FMT);
    row.getCell(4).value = entry.multiplier;
    styleDataCell(row.getCell(4), 'input', INT_FMT);
    row.getCell(5).value = h.requiredTon;
    styleDataCell(row.getCell(5), 'input', NUM_FMT);
    row.getCell(6).value = { formula: `E${ra}*12000`, result: h.btu };
    styleDataCell(row.getCell(6), 'calc', INT_FMT);
    row.getCell(7).value = cleanXmlText(h.adoptedType);
    styleDataCell(row.getCell(7), 'calc');
    row.getCell(8).value = h.unitTon ?? 0;
    styleDataCell(row.getCell(8), 'input', NUM_FMT);
    row.getCell(9).value = { formula: `IF(H${ra}>0,ROUNDUP(E${ra}/H${ra},0),0)`, result: h.unitCount };
    styleDataCell(row.getCell(9), 'calc', INT_FMT);
    row.getCell(10).value = h.unitPrice ?? 0;
    styleDataCell(row.getCell(10), 'input', CURRENCY_FMT);
    row.getCell(11).value = { formula: `I${ra}*J${ra}`, result: h.equipmentCost };
    styleDataCell(row.getCell(11), 'calc', CURRENCY_FMT);
    row.getCell(12).value = h.ductWeightKg;
    styleDataCell(row.getCell(12), 'calc', NUM_FMT);
    row.getCell(13).value = { formula: `L${ra}*${pRef.acDuctPrice}`, result: h.ductCost };
    styleDataCell(row.getCell(13), 'calc', CURRENCY_FMT);
    row.getCell(14).value = { formula: `K${ra}+M${ra}`, result: h.totalCost };
    styleDataCell(row.getCell(14), 'calc', CURRENCY_FMT);
    row.getCell(15).value = { formula: `N${ra}*D${ra}`, result: h.totalCost * entry.multiplier };
    styleDataCell(row.getCell(15), 'total', CURRENCY_FMT);
    ra += 1;
  });
  const acLastData = Math.max(4, ra - 1);
  if (acEntries.length > 0) {
    wsAc.autoFilter = { from: { row: 3, column: 1 }, to: { row: acLastData, column: acHeaders.length } };
  }
  const acTotRow = ra;
  wsAc.getRow(acTotRow).height = 28;
  wsAc.getCell(acTotRow, 1).value = 'الإجمالي الكلي للتكييف';
  styleDataCell(wsAc.getCell(acTotRow, 1), 'total', undefined, 'right');
  [3, 5, 9, 11, 12, 13, 15].forEach((c) => {
    const cl = colLetter(c);
    wsAc.getCell(acTotRow, c).value = acEntries.length > 0 ? { formula: `SUM(${cl}4:${cl}${acLastData})` } : 0;
    styleDataCell(wsAc.getCell(acTotRow, c), 'total', [11, 13, 15].includes(c) ? CURRENCY_FMT : NUM_FMT);
  });
  wsAc.columns = acHeaders.map((_, i) => ({ width: i === 0 ? 34 : i === 1 ? 24 : 15 }));

  // =========================================================================
  // 4) VRF SHEET (بديل حصري عن التكييف المنفصل)
  // =========================================================================
  const vrfEntries = summary.entries.filter((e) => e.calc.hvacVrf);
  const vrfHeaders = ['الفراغ / الموقع', 'المساحة (م²)', 'التكرار', 'سعر م² ($)', 'كلفة الفراغ', 'الإجمالي × التكرار'];
  initRtlSheet(wsVrf, `جدول نظام VRF — ${projectName}`, vrfHeaders.length, 3);
  styleHeaderRow(wsVrf, 3, vrfHeaders);
  let rv = 4;
  vrfEntries.forEach((entry) => {
    const v = entry.calc.hvacVrf!;
    const row = wsVrf.getRow(rv);
    row.height = 24;
    row.getCell(1).value = cleanXmlText(entry.label);
    styleDataCell(row.getCell(1), 'calc', undefined, 'right');
    row.getCell(2).value = entry.singleArea;
    styleDataCell(row.getCell(2), 'input', NUM_FMT);
    row.getCell(3).value = entry.multiplier;
    styleDataCell(row.getCell(3), 'input', INT_FMT);
    row.getCell(4).value = { formula: pRef.vrfPrice, result: v.unitPrice };
    styleDataCell(row.getCell(4), 'calc', CURRENCY_FMT);
    row.getCell(5).value = { formula: `B${rv}*D${rv}`, result: v.cost };
    styleDataCell(row.getCell(5), 'calc', CURRENCY_FMT);
    row.getCell(6).value = { formula: `E${rv}*C${rv}`, result: v.cost * entry.multiplier };
    styleDataCell(row.getCell(6), 'total', CURRENCY_FMT);
    rv += 1;
  });
  const vrfLastData = Math.max(4, rv - 1);
  if (vrfEntries.length > 0) {
    wsVrf.autoFilter = { from: { row: 3, column: 1 }, to: { row: vrfLastData, column: vrfHeaders.length } };
  }
  const vrfTotRow = rv;
  wsVrf.getRow(vrfTotRow).height = 28;
  wsVrf.getCell(vrfTotRow, 1).value = 'الإجمالي الكلي لنظام VRF';
  styleDataCell(wsVrf.getCell(vrfTotRow, 1), 'total', undefined, 'right');
  wsVrf.getCell(vrfTotRow, 2).value = vrfEntries.length > 0 ? { formula: `SUM(B4:B${vrfLastData})` } : 0;
  styleDataCell(wsVrf.getCell(vrfTotRow, 2), 'total', NUM_FMT);
  wsVrf.getCell(vrfTotRow, 6).value = vrfEntries.length > 0 ? { formula: `SUM(F4:F${vrfLastData})` } : 0;
  styleDataCell(wsVrf.getCell(vrfTotRow, 6), 'total', CURRENCY_FMT);
  wsVrf.columns = [{ width: 34 }, { width: 15 }, { width: 12 }, { width: 15 }, { width: 16 }, { width: 18 }];

  // =========================================================================
  // 5) EXHAUST FANS SHEET (مراوح سحب الخلاءات)
  // =========================================================================
  const exEntries = summary.entries.filter((e) => e.calc.exhaust);
  const exHeaders = [
    'الفراغ / الموقع',
    'التكرار',
    'عدد الخلاءات',
    'السحب المطلوب (م³/سا)',
    'المروحة المعتمدة',
    'غزارة المروحة',
    'عدد المراوح',
    'سعر المروحة',
    'كلفة المراوح',
    'فتحات EAV',
    'كلفة EAV',
    'إجمالي الفراغ',
    'الإجمالي × التكرار',
  ];
  initRtlSheet(wsExhaust, `جدول مراوح سحب الخلاءات — ${projectName}`, exHeaders.length, 3);
  styleHeaderRow(wsExhaust, 3, exHeaders);
  let re = 4;
  exEntries.forEach((entry) => {
    const ex = entry.calc.exhaust!;
    const fan = ex.selectedFan || sortedFans[0];
    const isWall = Boolean(fan?.isWallExhaust);
    const row = wsExhaust.getRow(re);
    row.height = 24;
    row.getCell(1).value = cleanXmlText(entry.label);
    styleDataCell(row.getCell(1), 'calc', undefined, 'right');
    row.getCell(2).value = entry.multiplier;
    styleDataCell(row.getCell(2), 'input', INT_FMT);
    row.getCell(3).value = ex.row.bathroomsCount;
    styleDataCell(row.getCell(3), 'input', INT_FMT);
    row.getCell(4).value = { formula: `C${re}*${pRef.exhaustFlow}`, result: ex.requiredFlow };
    styleDataCell(row.getCell(4), 'calc', NUM_FMT);
    row.getCell(5).value = cleanXmlText(fan?.name || '-');
    styleDataCell(row.getCell(5), 'calc');
    row.getCell(6).value = fan?.airflow || 0;
    styleDataCell(row.getCell(6), 'input', NUM_FMT);
    row.getCell(7).value = { formula: `IF(F${re}>0,ROUNDUP(D${re}/F${re},0),0)`, result: ex.fanCount };
    styleDataCell(row.getCell(7), 'calc', INT_FMT);
    row.getCell(8).value = ex.fanUnitPrice;
    styleDataCell(row.getCell(8), 'input', CURRENCY_FMT);
    row.getCell(9).value = { formula: `G${re}*H${re}`, result: ex.fansCost };
    styleDataCell(row.getCell(9), 'calc', CURRENCY_FMT);
    row.getCell(10).value = isWall ? 0 : { formula: `C${re}`, result: ex.eavCount };
    styleDataCell(row.getCell(10), 'calc', INT_FMT);
    row.getCell(11).value = { formula: `J${re}*${pRef.eavPrice}`, result: ex.eavCost };
    styleDataCell(row.getCell(11), 'calc', CURRENCY_FMT);
    row.getCell(12).value = { formula: `I${re}+K${re}`, result: ex.totalCost };
    styleDataCell(row.getCell(12), 'calc', CURRENCY_FMT);
    row.getCell(13).value = { formula: `L${re}*B${re}`, result: ex.totalCost * entry.multiplier };
    styleDataCell(row.getCell(13), 'total', CURRENCY_FMT);
    re += 1;
  });
  const exLastData = Math.max(4, re - 1);
  if (exEntries.length > 0) {
    wsExhaust.autoFilter = { from: { row: 3, column: 1 }, to: { row: exLastData, column: exHeaders.length } };
  }
  const exTotRow = re;
  wsExhaust.getRow(exTotRow).height = 28;
  wsExhaust.getCell(exTotRow, 1).value = 'الإجمالي الكلي لمراوح السحب';
  styleDataCell(wsExhaust.getCell(exTotRow, 1), 'total', undefined, 'right');
  [7, 9, 10, 11, 13].forEach((c) => {
    const cl = colLetter(c);
    wsExhaust.getCell(exTotRow, c).value = exEntries.length > 0 ? { formula: `SUM(${cl}4:${cl}${exLastData})` } : 0;
    styleDataCell(wsExhaust.getCell(exTotRow, c), 'total', [9, 11, 13].includes(c) ? CURRENCY_FMT : INT_FMT);
  });
  wsExhaust.columns = exHeaders.map((_, i) => ({ width: i === 0 ? 34 : i === 4 ? 24 : 14 }));

  // =========================================================================
  // 6) VENTILATION SHEET (التهوية للمساجد والصالات الكبيرة)
  // =========================================================================
  const vtEntries = summary.entries.filter((e) => e.calc.ventilation);
  const vtHeaders = [
    'الفراغ / الموقع',
    'التكرار',
    'المساحة (م²)',
    'الارتفاع (م)',
    'الحجم (م³)',
    'ACH',
    'الغزارة المطلوبة',
    'المروحة',
    'عدد المراوح',
    'كلفة المراوح',
    'دكت صاج؟',
    'وزن الدكت (كغ)',
    'كلفة الدكت',
    '15×15',
    '30×30',
    '45×45',
    '60×60',
    'كلفة الدفيوزرات',
    'إجمالي الفراغ',
    'الإجمالي × التكرار',
  ];
  initRtlSheet(wsVent, `جدول التهوية — ${projectName}`, vtHeaders.length, 3);
  styleHeaderRow(wsVent, 3, vtHeaders);
  let rvt = 4;
  vtEntries.forEach((entry) => {
    const vt = entry.calc.ventilation!;
    const fan = vt.selectedFan || sortedFans[0];
    const noDuct = vt.row.withDuct === 'لا' || Boolean(fan?.isWallExhaust);
    const row = wsVent.getRow(rvt);
    row.height = 24;
    row.getCell(1).value = cleanXmlText(entry.label);
    styleDataCell(row.getCell(1), 'calc', undefined, 'right');
    row.getCell(2).value = entry.multiplier;
    styleDataCell(row.getCell(2), 'input', INT_FMT);
    row.getCell(3).value = entry.singleArea;
    styleDataCell(row.getCell(3), 'input', NUM_FMT);
    row.getCell(4).value = entry.singleHeight;
    styleDataCell(row.getCell(4), 'input', NUM_FMT);
    row.getCell(5).value = { formula: `C${rvt}*D${rvt}`, result: vt.volume };
    styleDataCell(row.getCell(5), 'calc', NUM_FMT);
    row.getCell(6).value = vt.row.ach;
    styleDataCell(row.getCell(6), 'input', NUM_FMT);
    row.getCell(7).value = { formula: `E${rvt}*F${rvt}`, result: vt.requiredFlow };
    styleDataCell(row.getCell(7), 'calc', NUM_FMT);
    row.getCell(8).value = cleanXmlText(fan?.name || '-');
    styleDataCell(row.getCell(8), 'calc');
    row.getCell(9).value = vt.fanCount;
    styleDataCell(row.getCell(9), 'input', INT_FMT);
    row.getCell(10).value = { formula: `I${rvt}*${vt.fanUnitPrice}`, result: vt.fansCost };
    styleDataCell(row.getCell(10), 'calc', CURRENCY_FMT);
    row.getCell(11).value = noDuct ? 'لا' : 'نعم';
    styleDataCell(row.getCell(11), 'calc');
    row.getCell(12).value = { formula: `IF(K${rvt}="لا",0,C${rvt}*${pRef.ventDuctWt})`, result: vt.ductWeightKg };
    styleDataCell(row.getCell(12), 'calc', NUM_FMT);
    row.getCell(13).value = { formula: `L${rvt}*${pRef.ventDuctPrice}`, result: vt.ductCost };
    styleDataCell(row.getCell(13), 'calc', CURRENCY_FMT);
    row.getCell(14).value = vt.row.diffuser15;
    styleDataCell(row.getCell(14), 'input', INT_FMT);
    row.getCell(15).value = vt.row.diffuser30;
    styleDataCell(row.getCell(15), 'input', INT_FMT);
    row.getCell(16).value = vt.row.diffuser45;
    styleDataCell(row.getCell(16), 'input', INT_FMT);
    row.getCell(17).value = vt.row.diffuser60;
    styleDataCell(row.getCell(17), 'input', INT_FMT);
    row.getCell(18).value = {
      formula: `N${rvt}*${pRef.d15}+O${rvt}*${pRef.d30}+P${rvt}*${pRef.d45}+Q${rvt}*${pRef.d60}`,
      result: vt.diffusersCost,
    };
    styleDataCell(row.getCell(18), 'calc', CURRENCY_FMT);
    row.getCell(19).value = { formula: `J${rvt}+M${rvt}+R${rvt}`, result: vt.totalCost };
    styleDataCell(row.getCell(19), 'calc', CURRENCY_FMT);
    row.getCell(20).value = { formula: `S${rvt}*B${rvt}`, result: vt.totalCost * entry.multiplier };
    styleDataCell(row.getCell(20), 'total', CURRENCY_FMT);
    rvt += 1;
  });
  const vtLastData = Math.max(4, rvt - 1);
  if (vtEntries.length > 0) {
    wsVent.autoFilter = { from: { row: 3, column: 1 }, to: { row: vtLastData, column: vtHeaders.length } };
  }
  const vtTotRow = rvt;
  wsVent.getRow(vtTotRow).height = 28;
  wsVent.getCell(vtTotRow, 1).value = 'الإجمالي الكلي للتهوية';
  styleDataCell(wsVent.getCell(vtTotRow, 1), 'total', undefined, 'right');
  [9, 10, 12, 13, 18, 20].forEach((c) => {
    const cl = colLetter(c);
    wsVent.getCell(vtTotRow, c).value = vtEntries.length > 0 ? { formula: `SUM(${cl}4:${cl}${vtLastData})` } : 0;
    styleDataCell(wsVent.getCell(vtTotRow, c), 'total', [10, 13, 18, 20].includes(c) ? CURRENCY_FMT : NUM_FMT);
  });
  wsVent.columns = vtHeaders.map((_, i) => ({ width: i === 0 ? 32 : i === 7 ? 20 : 12 }));

  // =========================================================================
  // 7) SUMMARY SHEET (formula-linked to all detail sheets)
  // =========================================================================
  initRtlSheet(wsSummary, `ملخص أعمال الميكانيك والصحية — ${projectName}`, 4, 3);
  styleHeaderRow(wsSummary, 3, ['القسم', 'عدد الفراغات المفعّلة', 'الكلفة الإجمالية ($)', 'النسبة من الإجمالي']);
  const sumLines = [
    { label: 'الأعمال الصحية (سواد وبياض)', count: plumbEntries.length, ref: `'${SN_PLUMB}'!${colLetter(cGrandTot)}${plumbTotRow}`, val: summary.plumbingTotal },
    { label: 'التكييف (منفصل / مركزي)', count: acEntries.length, ref: `'${SN_AC}'!O${acTotRow}`, val: summary.hvacAcTotal },
    { label: 'نظام VRF (بديل حصري)', count: vrfEntries.length, ref: `'${SN_VRF}'!F${vrfTotRow}`, val: summary.hvacVrfTotal },
    { label: 'مراوح سحب الخلاءات + EAV', count: exEntries.length, ref: `'${SN_EXHAUST}'!M${exTotRow}`, val: summary.exhaustTotal },
    { label: 'التهوية (مراوح + دكت + دفيوزرات)', count: vtEntries.length, ref: `'${SN_VENT}'!T${vtTotRow}`, val: summary.ventilationTotal },
  ];
  sumLines.forEach((line, idx) => {
    const r = 4 + idx;
    const row = wsSummary.getRow(r);
    row.height = 26;
    row.getCell(1).value = line.label;
    styleDataCell(row.getCell(1), 'meta', undefined, 'right');
    row.getCell(2).value = line.count;
    styleDataCell(row.getCell(2), 'calc', INT_FMT);
    row.getCell(3).value = { formula: line.ref, result: line.val };
    styleDataCell(row.getCell(3), 'calc', CURRENCY_FMT);
    row.getCell(4).value = { formula: `IF($C$9>0,C${r}/$C$9,0)`, result: summary.grandTotal > 0 ? line.val / summary.grandTotal : 0 };
    styleDataCell(row.getCell(4), 'calc', '0.0%');
  });
  const totRow = wsSummary.getRow(9);
  totRow.height = 30;
  totRow.getCell(1).value = 'الإجمالي النهائي للميكانيك والصحية';
  styleDataCell(totRow.getCell(1), 'total', undefined, 'right');
  totRow.getCell(2).value = { formula: 'SUM(B4:B8)' };
  styleDataCell(totRow.getCell(2), 'total', INT_FMT);
  totRow.getCell(3).value = { formula: 'SUM(C4:C8)', result: summary.grandTotal };
  styleDataCell(totRow.getCell(3), 'total', CURRENCY_FMT);
  totRow.getCell(4).value = { formula: 'IF(C9>0,1,0)', result: summary.grandTotal > 0 ? 1 : 0 };
  styleDataCell(totRow.getCell(4), 'total', '0.0%');
  wsSummary.autoFilter = { from: { row: 3, column: 1 }, to: { row: 8, column: 4 } };
  wsSummary.columns = [{ width: 38 }, { width: 22 }, { width: 22 }, { width: 20 }];

  // Footer signature on summary
  const sigRow = 11;
  wsSummary.mergeCells(sigRow, 1, sigRow, 4);
  const sCell = wsSummary.getCell(sigRow, 1);
  sCell.value = `حقوق الملكية والبرمجة: ${cleanSig}`;
  sCell.alignment = { horizontal: 'center', vertical: 'middle' };
  sCell.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF64748B' } };
  wsSummary.getRow(sigRow).height = 22;

  await protectExcelJsWorkbookCopyright(wb, cleanSig);
  return wb;
}

export async function exportSpaceMechanicsToExcel(
  project: Project,
  config: MechanicsConfig,
  ownerSignature = '© م. محمد عواد — جميع الحقوق محفوظة',
  blocksOverride?: Block[]
): Promise<DownloadOfflineResult> {
  const wb = await buildSpaceMechanicsWorkbook(project, config, ownerSignature, blocksOverride);
  const buf = await wb.xlsx.writeBuffer();
  const safeName = sanitizeDownloadFilename(project.name || 'Project', 'Project');
  const datePart = new Date().toISOString().slice(0, 10);
  return downloadXlsxBufferOffline(buf as ArrayBuffer, `ميكانيك_وصحية_${safeName}_${datePart}.xlsx`);
}
