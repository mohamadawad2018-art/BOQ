import {
  AlignmentType,
  BorderStyle,
  Document,
  ImageRun,
  Packer,
  PageBreak,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import type {
  Block,
  CustomColumnMeta,
  FieldPhoto,
  MasterPriceRegistry,
  Project,
  RehabPriority,
  RehabType,
  Space,
} from '../types/boq';
import type { MechanicsConfig } from '../types/mechanics';
import {
  calculateBOQCost,
  calculateSpace,
  CEILING_TYPE_LABELS,
  collectProjectCustomColumns,
  DOOR_TYPE_LABELS,
  formatNum,
  getEffectiveUnitPrices,
  getSpaceWallPerimeter,
  safeNum,
  SPACE_TYPE_META,
  WINDOW_TYPE_LABELS,
} from '../utils/calculations';
import { calculateSpaceMechanics } from '../utils/spaceMechanics';
import { getManyPhotoData } from './photoStorageService';
import {
  type DownloadOfflineResult,
  downloadBlobOffline,
  sanitizeDownloadFilename,
  tryShareFileOffline,
} from '../utils/mobileDownload';

export const DOCX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export type ReportScopeKind = 'project' | 'block' | 'floor';

export interface ReportScope {
  kind: ReportScopeKind;
  blockId?: string;
  floorId?: string;
}

export interface ReportSpaceItem {
  id: string;
  name: string;
  spaceTypeLabel: string;
  multiplier: number;
  singleArea: number;
  totalArea: number;
  height: number;
  perimeter: number;
  priority: RehabPriority | '';
  priorityLabel: string;
  defectNotes: string;
  photosGeneralNotes: string;
  mainWorksSummary: string;
  proposedWorks: string[];
  mepWorks: string[];
  archCost: number;
  hvacVentCost: number;
  plumbingCost: number;
  totalCost: number;
  photos: FieldPhoto[];
}

export interface ReportFloorSection {
  blockId: string;
  blockName: string;
  floorId: string;
  floorName: string;
  spaces: ReportSpaceItem[];
  totalArea: number;
  totalCost: number;
  totalPhotos: number;
}

export interface ReportFinancialSummary {
  archAndFinishes: number;
  mechanicsHvacVent: number;
  plumbing: number;
  grandTotal: number;
}

export interface TechnicalReportData {
  projectId: string;
  projectName: string;
  buildingLabel: string;
  location: string;
  inspectionDate: string;
  engineers: string;
  rehabType: RehabType;
  rehabTypeLabel: string;
  currency: string;
  scope: ReportScope;
  scopeLabel: string;
  totalFloors: number;
  totalSpaces: number;
  totalArea: number;
  totalPhotos: number;
  financials: ReportFinancialSummary;
  floors: ReportFloorSection[];
  ownerSignature: string;
  suggestedBaseFilename: string;
}

export function getRehabPriorityLabel(p?: RehabPriority | ''): string {
  if (p === 'urgent') return 'طارئ';
  if (p === 'medium') return 'متوسط';
  if (p === 'low') return 'منخفض / سليم';
  return 'غير محددة';
}

export function getRehabTypeLabel(t?: RehabType): string {
  return t === 'full' ? 'تأهيل كامل' : 'تأهيل جزئي';
}

export function countProjectPhotos(project: Project): number {
  let count = project.photos?.length || 0;
  for (const b of project.blocks || []) {
    for (const f of b.floors || []) {
      count += f.photos?.length || 0;
      for (const s of f.spaces || []) {
        count += s.photos?.length || 0;
      }
    }
  }
  return count;
}

export function countBlockPhotos(block: Block): number {
  let count = 0;
  for (const f of block.floors || []) {
    count += f.photos?.length || 0;
    for (const s of f.spaces || []) {
      count += s.photos?.length || 0;
    }
  }
  return count;
}

function getSpacePerimeter(space: Space): number {
  const mode = space.measurementMode || 'dimensions';
  if (mode === 'area_perimeter') {
    const main = safeNum(space.mainPerimeterM || space.perimeterM);
    const sub = safeNum(space.subPerimeterM);
    return Number((main + sub).toFixed(2));
  }
  const l = safeNum(space.length);
  const w = safeNum(space.width);
  if (l > 0 || w > 0) return Number(getSpaceWallPerimeter(space.spaceType, l, w).toFixed(2));
  return 0;
}

function buildSpaceWorksLists(
  space: Space,
  singleArea: number,
  height: number,
  mechanicsConfig: MechanicsConfig
): { proposed: string[]; mep: string[]; shortSummary: string; hvacVentCost: number; plumbingCost: number } {
  const calc = calculateSpace(space);
  const boq = calc.boq;
  const proposed: string[] = [];

  if (boq.plaster > 0) proposed.push(`قصارة / ترميم قصارة (${formatNum(boq.plaster)} م²)`);
  if (boq.wallPaint > 0) proposed.push(`دهان جدران (${formatNum(boq.wallPaint)} م²)`);
  if (boq.wallCeramic > 0) proposed.push(`سيراميك جدران (${formatNum(boq.wallCeramic)} م²)`);
  if (boq.floorGrinding > 0) proposed.push(`جلي أرضيات (${formatNum(boq.floorGrinding)} م²)`);
  if (boq.floorCeramic > 0) proposed.push(`سيراميك أرضيات (${formatNum(boq.floorCeramic)} م²)`);
  if (boq.floorTiles > 0) proposed.push(`بلاط أرضيات (${formatNum(boq.floorTiles)} م²)`);
  if (boq.floorGranite > 0) proposed.push(`غرانيت أرضيات (${formatNum(boq.floorGranite)} م²)`);
  if (boq.skirting > 0) proposed.push(`نعلات 10 سم (${formatNum(boq.skirting)} م.ط)`);
  if (boq.stairSkirting > 0) proposed.push(`نعلات درج (${formatNum(boq.stairSkirting)} م.ط)`);
  if (boq.marbleThresholds > 0) proposed.push(`عتبات رخام (${formatNum(boq.marbleThresholds)} م.ط)`);

  if (space.ceilingType && space.ceilingType !== 'none') {
    const label = CEILING_TYPE_LABELS[space.ceilingType] || space.ceilingType;
    proposed.push(`سقف: ${label} (${formatNum(singleArea)} م²)`);
  } else if (space.hasFalseCeiling) {
    proposed.push(`سقف مستعار 60×60`);
  }

  for (const d of space.doors || []) {
    if (safeNum(d.count) > 0) {
      const lbl = DOOR_TYPE_LABELS[d.type]?.label || d.type;
      proposed.push(`باب ${lbl} (${d.count})`);
    }
  }
  for (const w of space.windows || []) {
    if (safeNum(w.count) > 0) {
      const lbl = WINDOW_TYPE_LABELS[w.type]?.label || w.type;
      proposed.push(`شباك ${lbl} (${w.count})`);
    }
  }
  if (boq.block20 > 0) proposed.push(`بلوك 20 سم (${formatNum(boq.block20)} م²)`);
  if (boq.block15 > 0) proposed.push(`بلوك 15 سم (${formatNum(boq.block15)} م²)`);
  if (boq.block10 > 0) proposed.push(`بلوك 10 سم (${formatNum(boq.block10)} م²)`);
  if (boq.demolition > 0) proposed.push(`هدم وتكسير (${formatNum(boq.demolition)} م²)`);
  for (const ci of space.customItems || []) {
    const q = ci.mode === 'dims' ? safeNum(ci.length) * safeNum(ci.width) * Math.max(1, safeNum(ci.count)) : safeNum(ci.directQty);
    if (q > 0 && ci.name.trim()) proposed.push(`${ci.name.trim()} (${formatNum(q)} ${ci.unit})`);
  }

  const mepCalc = calculateSpaceMechanics(space, singleArea, height, mechanicsConfig);
  const mult = mepCalc.multiplier;
  const mep: string[] = [];
  if (mepCalc.plumbing) {
    const p = mepCalc.plumbing;
    const fxParts: string[] = [];
    if (p.squatCount > 0) fxParts.push(`${p.squatCount} بطة`);
    if (p.sinkCount > 0) fxParts.push(`${p.sinkCount} مغسلة`);
    if (p.showerCount > 0) fxParts.push(`${p.showerCount} دوش`);
    for (const ex of p.extraItems) {
      if (ex.count > 0) fxParts.push(`${ex.count} ${ex.fixture.label}`);
    }
    mep.push(`الصحية (سواد وبياض)${fxParts.length ? `: ${fxParts.join('، ')}` : ''}`);
  }
  if (mepCalc.hvacAc) {
    const h = mepCalc.hvacAc;
    mep.push(`تكييف ${h.adoptedType}: ${h.unitCount} × ${h.unitTon ?? 0} Ton`);
  } else if (mepCalc.hvacVrf) {
    mep.push(`نظام VRF (${formatNum(singleArea)} م²)`);
  }
  if (mepCalc.exhaust) {
    const ex = mepCalc.exhaust;
    mep.push(`مروحة سحب خلاءات (${ex.fanCount} قطعة${ex.eavCount > 0 ? ` + ${ex.eavCount} EAV` : ''})`);
  }
  if (mepCalc.ventilation) {
    const vt = mepCalc.ventilation;
    mep.push(`تهوية: ${vt.fanCount} مروحة (${formatNum(vt.requiredFlow)} م³/سا)`);
  }

  const plumbingCost = Number(((mepCalc.plumbing?.totalCost || 0) * mult).toFixed(2));
  const hvacVentCost = Number(
    (
      ((mepCalc.hvacAc?.totalCost || 0) +
        (mepCalc.hvacVrf?.cost || 0) +
        (mepCalc.exhaust?.totalCost || 0) +
        (mepCalc.ventilation?.totalCost || 0)) *
      mult
    ).toFixed(2)
  );

  const shortTokens = [...proposed.slice(0, 4), ...mep.slice(0, 2)].map((s) =>
    s.replace(/\s*\([^)]*\)/g, '')
  );
  const shortSummary =
    shortTokens.length > 0 ? shortTokens.join('، ') : 'لم تُسجّل أعمال محددة';

  return { proposed, mep, shortSummary, hvacVentCost, plumbingCost };
}

export function buildTechnicalReportData(params: {
  project: Project;
  scope: ReportScope;
  priceRegistry?: MasterPriceRegistry;
  mechanicsConfig: MechanicsConfig;
  ownerSignature?: string;
  rehabTypeOverride?: RehabType;
  engineersOverride?: string;
}): TechnicalReportData {
  const {
    project,
    scope,
    priceRegistry,
    mechanicsConfig,
    ownerSignature = '© م. محمد عواد — جميع الحقوق محفوظة',
    rehabTypeOverride,
    engineersOverride,
  } = params;

  const customCols: CustomColumnMeta[] = collectProjectCustomColumns(project);
  const unitPrices = getEffectiveUnitPrices(project, priceRegistry);
  const currency = project.currency || priceRegistry?.currency || 'USD';

  const targetBlocks: Block[] =
    scope.kind === 'project'
      ? project.blocks || []
      : (project.blocks || []).filter((b) => b.id === scope.blockId);

  const singleBlock = targetBlocks.length === 1 ? targetBlocks[0] : null;
  const buildingLabel = singleBlock
    ? singleBlock.name || 'البناء'
    : project.quickMeasureBuildingName?.trim() || project.name || 'المشروع كامل';

  const inspectionDate =
    project.date?.trim() || new Date().toISOString().slice(0, 10);
  const rehabType: RehabType =
    rehabTypeOverride || singleBlock?.rehabType || project.rehabType || 'partial';
  const engineers = (engineersOverride ?? project.engineers ?? '').trim();

  const floors: ReportFloorSection[] = [];
  let totalSpaces = 0;
  let totalArea = 0;
  let totalPhotos = 0;
  let archAndFinishes = 0;
  let mechanicsHvacVent = 0;
  let plumbing = 0;

  let scopeLabel = 'المشروع كامل';
  for (const block of targetBlocks) {
    const blockFloors =
      scope.kind === 'floor' && scope.floorId
        ? (block.floors || []).filter((f) => f.id === scope.floorId)
        : block.floors || [];

    if (scope.kind === 'block' && singleBlock) {
      scopeLabel = `بناء: ${block.name || 'بدون اسم'}`;
    }

    for (const floor of blockFloors) {
      if (scope.kind === 'floor') {
        scopeLabel = `${block.name || 'البناء'} — ${floor.name || 'الطابق'}`;
      }

      const spaceItems: ReportSpaceItem[] = [];
      let floorArea = 0;
      let floorCost = 0;
      let floorPhotos = floor.photos?.length || 0;

      for (const space of floor.spaces || []) {
        const calc = calculateSpace(space);
        const mult = Math.max(1, calc.multiplier || 1);
        const singleArea = Number(calc.singleFloorArea.toFixed(2));
        const spaceTotalArea = Number((singleArea * mult).toFixed(2));
        const height =
          safeNum(space.height) > 0
            ? safeNum(space.height)
            : safeNum(floor.height) > 0
            ? safeNum(floor.height)
            : 3.0;
        const perimeter = getSpacePerimeter(space);
        const archCost = Number(calculateBOQCost(calc.boq, unitPrices, customCols).toFixed(2));
        const { proposed, mep, shortSummary, hvacVentCost, plumbingCost } =
          buildSpaceWorksLists(space, singleArea, height, mechanicsConfig);
        const spaceTotalCost = Number((archCost + hvacVentCost + plumbingCost).toFixed(2));
        const photos = space.photos || [];

        floorArea += spaceTotalArea;
        floorCost += spaceTotalCost;
        floorPhotos += photos.length;

        totalSpaces += 1;
        totalArea += spaceTotalArea;
        totalPhotos += photos.length;
        archAndFinishes += archCost;
        mechanicsHvacVent += hvacVentCost;
        plumbing += plumbingCost;

        spaceItems.push({
          id: space.id,
          name: space.name?.trim() || 'فراغ بدون اسم',
          spaceTypeLabel: SPACE_TYPE_META[space.spaceType]?.label || 'فراغ',
          multiplier: mult,
          singleArea,
          totalArea: spaceTotalArea,
          height,
          perimeter,
          priority: space.rehabPriority || '',
          priorityLabel: getRehabPriorityLabel(space.rehabPriority),
          defectNotes: (space.defectNotes || '').trim(),
          photosGeneralNotes: (space.photosGeneralNotes || '').trim(),
          mainWorksSummary: shortSummary,
          proposedWorks: proposed,
          mepWorks: mep,
          archCost,
          hvacVentCost,
          plumbingCost,
          totalCost: spaceTotalCost,
          photos,
        });
      }

      floors.push({
        blockId: block.id,
        blockName: block.name || 'البناء',
        floorId: floor.id,
        floorName: floor.name || 'طابق',
        spaces: spaceItems,
        totalArea: Number(floorArea.toFixed(2)),
        totalCost: Number(floorCost.toFixed(2)),
        totalPhotos: floorPhotos,
      });
    }
  }

  const grandTotal = Number((archAndFinishes + mechanicsHvacVent + plumbing).toFixed(2));
  const safeBase = sanitizeDownloadFilename(buildingLabel, 'Building');
  const safeDate = sanitizeDownloadFilename(inspectionDate, new Date().toISOString().slice(0, 10));

  return {
    projectId: project.id,
    projectName: project.name?.trim() || 'مشروع بدون اسم',
    buildingLabel,
    location: project.location?.trim() || '',
    inspectionDate,
    engineers,
    rehabType,
    rehabTypeLabel: getRehabTypeLabel(rehabType),
    currency,
    scope,
    scopeLabel,
    totalFloors: floors.length,
    totalSpaces,
    totalArea: Number(totalArea.toFixed(2)),
    totalPhotos,
    financials: {
      archAndFinishes: Number(archAndFinishes.toFixed(2)),
      mechanicsHvacVent: Number(mechanicsHvacVent.toFixed(2)),
      plumbing: Number(plumbing.toFixed(2)),
      grandTotal,
    },
    floors,
    ownerSignature,
    suggestedBaseFilename: `تقرير_كشف_${safeBase}_${safeDate}`,
  };
}

export function buildReportShareText(report: TechnicalReportData): string {
  const lines = [
    `تقرير الكشف والتقييم الفني — ${report.buildingLabel}`,
    `المشروع: ${report.projectName}`,
    `النطاق: ${report.scopeLabel}`,
    `التاريخ: ${report.inspectionDate}`,
    `نوع التأهيل: ${report.rehabTypeLabel}`,
    report.engineers ? `المهندسون: ${report.engineers}` : '',
    `الطوابق: ${report.totalFloors} | الفراغات: ${report.totalSpaces} | المساحة: ${formatNum(report.totalArea)} م² | الصور: ${report.totalPhotos}`,
    `--- الملخص المالي (${report.currency}) ---`,
    `المعماري والتشطيبات: ${formatNum(report.financials.archAndFinishes)}`,
    `الميكانيك والتكييف والتهوية: ${formatNum(report.financials.mechanicsHvacVent)}`,
    `الصحية (سواد وبياض): ${formatNum(report.financials.plumbing)}`,
    `الإجمالي العام: ${formatNum(report.financials.grandTotal)} ${report.currency}`,
  ].filter(Boolean);
  return lines.join('\n');
}

// ============================================================================
// WORD (.docx) OFFLINE GENERATOR — FULL RTL / BIDI ARABIC
// ============================================================================

const COLOR_GREEN = '1F5347';
const COLOR_SLATE = '0F172A';
const COLOR_SUB = '334155';
const COLOR_BORDER = 'CBD5E1';
const COLOR_SOFT = 'F1F5F9';
const COLOR_NOTE_BG = 'FEF9C3';
const COLOR_NOTE_BORDER = 'EAB308';
const COLOR_DEFECT_BG = 'FEE2E2';
const COLOR_DEFECT_TEXT = '991B1B';

const TABLE_BORDERS = {
  top: { style: BorderStyle.SINGLE, size: 6, color: COLOR_BORDER },
  bottom: { style: BorderStyle.SINGLE, size: 6, color: COLOR_BORDER },
  left: { style: BorderStyle.SINGLE, size: 6, color: COLOR_BORDER },
  right: { style: BorderStyle.SINGLE, size: 6, color: COLOR_BORDER },
  insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER },
  insideVertical: { style: BorderStyle.SINGLE, size: 4, color: COLOR_BORDER },
};

function rtlRun(
  text: string,
  opts: { bold?: boolean; size?: number; color?: string } = {}
): TextRun {
  return new TextRun({
    text: String(text ?? ''),
    bold: opts.bold ?? false,
    size: opts.size ?? 20, // half-points (20 = 10pt)
    color: opts.color ?? COLOR_SLATE,
    font: 'Arial',
    rightToLeft: true,
  });
}

function rtlPara(
  text: string,
  opts: {
    bold?: boolean;
    size?: number;
    color?: string;
    align?: (typeof AlignmentType)[keyof typeof AlignmentType];
    spaceBefore?: number;
    spaceAfter?: number;
  } = {}
): Paragraph {
  return new Paragraph({
    bidirectional: true,
    alignment: opts.align ?? AlignmentType.RIGHT,
    spacing: {
      before: opts.spaceBefore ?? 40,
      after: opts.spaceAfter ?? 60,
    },
    children: [rtlRun(text, opts)],
  });
}

function cell(
  children: Paragraph[],
  opts: {
    widthPct?: number;
    shading?: string;
    borderColor?: string;
    colSpan?: number;
    vAlign?: 'top' | 'center' | 'bottom';
  } = {}
): TableCell {
  const bColor = opts.borderColor ?? COLOR_BORDER;
  return new TableCell({
    columnSpan: opts.colSpan,
    verticalAlign: opts.vAlign ?? 'center',
    width: opts.widthPct
      ? { size: opts.widthPct, type: WidthType.PERCENTAGE }
      : undefined,
    shading: opts.shading
      ? { fill: opts.shading, type: ShadingType.CLEAR, color: 'auto' }
      : undefined,
    margins: { top: 80, bottom: 80, left: 100, right: 100 },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 6, color: bColor },
      bottom: { style: BorderStyle.SINGLE, size: 6, color: bColor },
      left: { style: BorderStyle.SINGLE, size: 6, color: bColor },
      right: { style: BorderStyle.SINGLE, size: 6, color: bColor },
    },
    children,
  });
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array | null {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return null;
  try {
    const bin = atob(dataUrl.slice(commaIdx + 1));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function fitPhotoDimensions(
  w?: number,
  h?: number,
  maxW = 240,
  maxH = 190
): { width: number; height: number } {
  const srcW = w && w > 0 ? w : 4;
  const srcH = h && h > 0 ? h : 3;
  const ratio = Math.min(maxW / srcW, maxH / srcH);
  return {
    width: Math.max(40, Math.round(srcW * ratio)),
    height: Math.max(30, Math.round(srcH * ratio)),
  };
}

function formatPhotoDateShort(iso: string): string {
  try {
    return new Date(iso).toLocaleString('ar-EG', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso.slice(0, 10);
  }
}

export async function generateTechnicalReportDocxBlob(
  report: TechnicalReportData
): Promise<Blob> {
  // Collect all photo IDs and fetch from IndexedDB in one batch
  const allPhotoIds: string[] = [];
  for (const fl of report.floors) {
    for (const sp of fl.spaces) {
      for (const ph of sp.photos) {
        allPhotoIds.push(ph.id);
      }
    }
  }
  const photoDataMap =
    allPhotoIds.length > 0 ? await getManyPhotoData(allPhotoIds) : {};

  const children: Array<Paragraph | Table> = [];

  // -------------------------------------------------------------------------
  // 1) COVER & EXECUTIVE SUMMARY PAGE
  // -------------------------------------------------------------------------
  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      visuallyRightToLeft: true,
      borders: TABLE_BORDERS,
      rows: [
        new TableRow({
          cantSplit: true,
          children: [
            cell(
              [
                rtlPara('تقرير الكشف والتقييم الفني الهندسي', {
                  bold: true,
                  size: 36,
                  color: 'FFFFFF',
                  align: AlignmentType.CENTER,
                  spaceBefore: 160,
                  spaceAfter: 80,
                }),
                rtlPara(`مرحلة ما قبل التأهيل — ${report.rehabTypeLabel}`, {
                  bold: true,
                  size: 24,
                  color: 'A7F3D0',
                  align: AlignmentType.CENTER,
                  spaceAfter: 160,
                }),
              ],
              { shading: COLOR_GREEN, borderColor: COLOR_GREEN }
            ),
          ],
        }),
      ],
    })
  );

  children.push(rtlPara('', { spaceAfter: 120 }));

  // Project / Building Metadata Table
  const metaRows: Array<[string, string]> = [
    ['اسم المشروع', report.projectName],
    ['البناء / النطاق', `${report.buildingLabel}${report.scope.kind !== 'block' ? ` (${report.scopeLabel})` : ''}`],
    ['الموقع', report.location || 'غير محدد'],
    ['تاريخ الكشف', report.inspectionDate],
    ['أسماء المهندسين', report.engineers || 'غير محددة'],
    ['نوع التأهيل', report.rehabTypeLabel],
  ];

  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      visuallyRightToLeft: true,
      borders: TABLE_BORDERS,
      rows: metaRows.map(
        ([k, v]) =>
          new TableRow({
            cantSplit: true,
            children: [
              cell([rtlPara(k, { bold: true, size: 22, color: COLOR_GREEN })], {
                widthPct: 30,
                shading: COLOR_SOFT,
              }),
              cell([rtlPara(v, { bold: true, size: 22, color: COLOR_SLATE })], {
                widthPct: 70,
              }),
            ],
          })
      ),
    })
  );

  children.push(
    rtlPara('المؤشرات الفنية العامة', {
      bold: true,
      size: 26,
      color: COLOR_GREEN,
      spaceBefore: 240,
      spaceAfter: 100,
    })
  );

  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      visuallyRightToLeft: true,
      borders: TABLE_BORDERS,
      rows: [
        new TableRow({
          cantSplit: true,
          children: [
            cell([rtlPara('عدد الطوابق', { bold: true, color: 'FFFFFF', align: AlignmentType.CENTER })], { widthPct: 25, shading: COLOR_SUB }),
            cell([rtlPara('عدد الفراغات', { bold: true, color: 'FFFFFF', align: AlignmentType.CENTER })], { widthPct: 25, shading: COLOR_SUB }),
            cell([rtlPara('المساحة الإجمالية (م²)', { bold: true, color: 'FFFFFF', align: AlignmentType.CENTER })], { widthPct: 25, shading: COLOR_SUB }),
            cell([rtlPara('الصور الموثّقة', { bold: true, color: 'FFFFFF', align: AlignmentType.CENTER })], { widthPct: 25, shading: COLOR_SUB }),
          ],
        }),
        new TableRow({
          cantSplit: true,
          children: [
            cell([rtlPara(String(report.totalFloors), { bold: true, size: 28, color: COLOR_GREEN, align: AlignmentType.CENTER })], { widthPct: 25 }),
            cell([rtlPara(String(report.totalSpaces), { bold: true, size: 28, color: COLOR_GREEN, align: AlignmentType.CENTER })], { widthPct: 25 }),
            cell([rtlPara(formatNum(report.totalArea), { bold: true, size: 28, color: COLOR_GREEN, align: AlignmentType.CENTER })], { widthPct: 25 }),
            cell([rtlPara(String(report.totalPhotos), { bold: true, size: 28, color: COLOR_GREEN, align: AlignmentType.CENTER })], { widthPct: 25 }),
          ],
        }),
      ],
    })
  );

  children.push(
    rtlPara('الملخص المالي التقديري', {
      bold: true,
      size: 26,
      color: COLOR_GREEN,
      spaceBefore: 240,
      spaceAfter: 100,
    })
  );

  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      visuallyRightToLeft: true,
      borders: TABLE_BORDERS,
      rows: [
        new TableRow({
          cantSplit: true,
          children: [
            cell([rtlPara('البند / التخصص', { bold: true, color: 'FFFFFF', align: AlignmentType.RIGHT })], { widthPct: 60, shading: COLOR_GREEN }),
            cell([rtlPara(`الكلفة التقديرية (${report.currency})`, { bold: true, color: 'FFFFFF', align: AlignmentType.CENTER })], { widthPct: 40, shading: COLOR_GREEN }),
          ],
        }),
        new TableRow({
          cantSplit: true,
          children: [
            cell([rtlPara('الأعمال المعمارية والتشطيبات', { bold: true })]),
            cell([rtlPara(formatNum(report.financials.archAndFinishes), { align: AlignmentType.CENTER })]),
          ],
        }),
        new TableRow({
          cantSplit: true,
          children: [
            cell([rtlPara('أعمال الميكانيك والتكييف والتهوية', { bold: true })], { shading: COLOR_SOFT }),
            cell([rtlPara(formatNum(report.financials.mechanicsHvacVent), { align: AlignmentType.CENTER })], { shading: COLOR_SOFT }),
          ],
        }),
        new TableRow({
          cantSplit: true,
          children: [
            cell([rtlPara('الأعمال الصحية (سواد وبياض)', { bold: true })]),
            cell([rtlPara(formatNum(report.financials.plumbing), { align: AlignmentType.CENTER })]),
          ],
        }),
        new TableRow({
          cantSplit: true,
          children: [
            cell([rtlPara('الإجمالي العام التقديري', { bold: true, size: 24, color: COLOR_GREEN })], { shading: 'DCFCE7' }),
            cell([rtlPara(`${formatNum(report.financials.grandTotal)} ${report.currency}`, { bold: true, size: 24, color: COLOR_GREEN, align: AlignmentType.CENTER })], { shading: 'DCFCE7' }),
          ],
        }),
      ],
    })
  );

  // -------------------------------------------------------------------------
  // 2) EACH FLOOR ON A NEW PAGE
  // -------------------------------------------------------------------------
  for (const floor of report.floors) {
    children.push(new Paragraph({ children: [new PageBreak()] }));

    children.push(
      rtlPara(`الطابق: ${floor.floorName} — ${floor.blockName}`, {
        bold: true,
        size: 30,
        color: COLOR_GREEN,
        spaceBefore: 0,
        spaceAfter: 120,
      })
    );

    // Floor Summary Table
    const floorRows: TableRow[] = [
      new TableRow({
        tableHeader: true,
        cantSplit: true,
        children: [
          cell([rtlPara('اسم الفراغ', { bold: true, color: 'FFFFFF', align: AlignmentType.RIGHT })], { widthPct: 22, shading: COLOR_GREEN }),
          cell([rtlPara('المساحة (م²)', { bold: true, color: 'FFFFFF', align: AlignmentType.CENTER })], { widthPct: 12, shading: COLOR_GREEN }),
          cell([rtlPara('الأولوية', { bold: true, color: 'FFFFFF', align: AlignmentType.CENTER })], { widthPct: 12, shading: COLOR_GREEN }),
          cell([rtlPara('الأعمال الرئيسية', { bold: true, color: 'FFFFFF', align: AlignmentType.RIGHT })], { widthPct: 38, shading: COLOR_GREEN }),
          cell([rtlPara(`الكلفة (${report.currency})`, { bold: true, color: 'FFFFFF', align: AlignmentType.CENTER })], { widthPct: 16, shading: COLOR_GREEN }),
        ],
      }),
      ...floor.spaces.map(
        (sp, i) =>
          new TableRow({
            cantSplit: true,
            children: [
              cell([rtlPara(`${sp.name}${sp.multiplier > 1 ? ` (×${sp.multiplier})` : ''}`, { bold: true, size: 19 })], { shading: i % 2 === 1 ? COLOR_SOFT : undefined }),
              cell([rtlPara(formatNum(sp.totalArea), { size: 19, align: AlignmentType.CENTER })], { shading: i % 2 === 1 ? COLOR_SOFT : undefined }),
              cell([rtlPara(sp.priorityLabel, { size: 19, align: AlignmentType.CENTER, color: sp.priority === 'urgent' ? COLOR_DEFECT_TEXT : COLOR_SLATE })], { shading: i % 2 === 1 ? COLOR_SOFT : undefined }),
              cell([rtlPara(sp.mainWorksSummary, { size: 18 })], { shading: i % 2 === 1 ? COLOR_SOFT : undefined }),
              cell([rtlPara(formatNum(sp.totalCost), { bold: true, size: 19, align: AlignmentType.CENTER })], { shading: i % 2 === 1 ? COLOR_SOFT : undefined }),
            ],
          })
      ),
      new TableRow({
        cantSplit: true,
        children: [
          cell([rtlPara('إجمالي الطابق', { bold: true, color: COLOR_GREEN })], { shading: 'DCFCE7' }),
          cell([rtlPara(formatNum(floor.totalArea), { bold: true, color: COLOR_GREEN, align: AlignmentType.CENTER })], { shading: 'DCFCE7' }),
          cell([rtlPara('-', { align: AlignmentType.CENTER })], { shading: 'DCFCE7' }),
          cell([rtlPara(`${floor.spaces.length} فراغ · ${floor.totalPhotos} صورة`, { bold: true, size: 18 })], { shading: 'DCFCE7' }),
          cell([rtlPara(`${formatNum(floor.totalCost)} ${report.currency}`, { bold: true, color: COLOR_GREEN, align: AlignmentType.CENTER })], { shading: 'DCFCE7' }),
        ],
      }),
    ];

    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        visuallyRightToLeft: true,
        borders: TABLE_BORDERS,
        rows: floorRows,
      })
    );

    // -----------------------------------------------------------------------
    // 3) SPACE CARDS INSIDE THE FLOOR
    // -----------------------------------------------------------------------
    for (const sp of floor.spaces) {
      children.push(rtlPara('', { spaceAfter: 100 }));

      const cardRows: TableRow[] = [
        new TableRow({
          cantSplit: true,
          children: [
            cell(
              [
                rtlPara(
                  `${sp.name} — ${sp.spaceTypeLabel}${sp.multiplier > 1 ? ` (تكرار ×${sp.multiplier})` : ''}`,
                  { bold: true, size: 23, color: 'FFFFFF' }
                ),
              ],
              { colSpan: 4, shading: COLOR_SUB, borderColor: COLOR_SUB }
            ),
          ],
        }),
        new TableRow({
          cantSplit: true,
          children: [
            cell([rtlPara(`المساحة: ${formatNum(sp.singleArea)} م²`, { bold: true, size: 19, align: AlignmentType.CENTER })], { widthPct: 25, shading: COLOR_SOFT }),
            cell([rtlPara(`الارتفاع: ${formatNum(sp.height)} م`, { bold: true, size: 19, align: AlignmentType.CENTER })], { widthPct: 25, shading: COLOR_SOFT }),
            cell([rtlPara(`المحيط: ${formatNum(sp.perimeter)} م`, { bold: true, size: 19, align: AlignmentType.CENTER })], { widthPct: 25, shading: COLOR_SOFT }),
            cell([rtlPara(`الأولوية: ${sp.priorityLabel}`, { bold: true, size: 19, color: sp.priority === 'urgent' ? COLOR_DEFECT_TEXT : COLOR_SLATE, align: AlignmentType.CENTER })], { widthPct: 25, shading: COLOR_SOFT }),
          ],
        }),
      ];

      const allWorksText = [
        sp.proposedWorks.length ? `الأعمال المعمارية والتشطيبات: ${sp.proposedWorks.join(' • ')}` : '',
        sp.mepWorks.length ? `الميكانيك والصحية: ${sp.mepWorks.join(' • ')}` : '',
      ].filter(Boolean);

      if (allWorksText.length > 0) {
        cardRows.push(
          new TableRow({
            cantSplit: true,
            children: [
              cell(
                allWorksText.map((t) => rtlPara(t, { size: 19, spaceAfter: 40 })),
                { colSpan: 4 }
              ),
            ],
          })
        );
      }

      if (sp.defectNotes) {
        cardRows.push(
          new TableRow({
            cantSplit: true,
            children: [
              cell(
                [rtlPara(`ملاحظات العيوب الراهنة: ${sp.defectNotes}`, { bold: true, size: 19, color: COLOR_DEFECT_TEXT })],
                { colSpan: 4, shading: COLOR_DEFECT_BG, borderColor: 'FCA5A5' }
              ),
            ],
          })
        );
      }

      // Prominent Summary Box for General Notes on Photos
      if (sp.photosGeneralNotes) {
        cardRows.push(
          new TableRow({
            cantSplit: true,
            children: [
              cell(
                [
                  rtlPara('ملاحظات عامة على الصور / الحالة الراهنة للفراغ:', { bold: true, size: 19, color: '854D0E' }),
                  rtlPara(sp.photosGeneralNotes, { size: 19, color: COLOR_SLATE }),
                ],
                { colSpan: 4, shading: COLOR_NOTE_BG, borderColor: COLOR_NOTE_BORDER }
              ),
            ],
          })
        );
      }

      // 2-per-row Photo Grid (preserved aspect ratio, zero crop/stretch)
      for (let i = 0; i < sp.photos.length; i += 2) {
        const pair = [sp.photos[i], sp.photos[i + 1]];
        const photoCells = pair.map((ph) => {
          if (!ph) {
            return cell([rtlPara('')], { colSpan: 2, widthPct: 50 });
          }
          const rawUrl = photoDataMap[ph.id];
          const bytes = rawUrl ? dataUrlToUint8Array(rawUrl) : null;
          const dims = fitPhotoDimensions(ph.width, ph.height, 230, 175);
          const content: Paragraph[] = [];
          if (bytes) {
            content.push(
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 40, after: 40 },
                children: [
                  new ImageRun({
                    type: 'jpg',
                    data: bytes,
                    transformation: dims,
                  }),
                ],
              })
            );
          } else {
            content.push(
              rtlPara('الصورة غير متوفرة محلياً في IndexedDB', {
                size: 16,
                color: '64748B',
                align: AlignmentType.CENTER,
              })
            );
          }
          if (ph.caption?.trim()) {
            content.push(
              rtlPara(ph.caption.trim(), {
                bold: true,
                size: 17,
                align: AlignmentType.CENTER,
                spaceAfter: 20,
              })
            );
          }
          content.push(
            rtlPara(formatPhotoDateShort(ph.takenAt), {
              size: 15,
              color: '64748B',
              align: AlignmentType.CENTER,
              spaceAfter: 20,
            })
          );
          return cell(content, { colSpan: 2, widthPct: 50, vAlign: 'top' });
        });

        cardRows.push(
          new TableRow({
            cantSplit: true,
            children: photoCells,
          })
        );
      }

      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          visuallyRightToLeft: true,
          borders: TABLE_BORDERS,
          rows: cardRows,
        })
      );
    }
  }

  // -------------------------------------------------------------------------
  // 4) FINAL APPROVAL & SIGNATURES PAGE
  // -------------------------------------------------------------------------
  children.push(new Paragraph({ children: [new PageBreak()] }));
  children.push(
    rtlPara('صفحة الاعتماد والتوقيعات الرسمية', {
      bold: true,
      size: 32,
      color: COLOR_GREEN,
      align: AlignmentType.CENTER,
      spaceBefore: 120,
      spaceAfter: 220,
    })
  );

  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      visuallyRightToLeft: true,
      borders: TABLE_BORDERS,
      rows: [
        new TableRow({
          cantSplit: true,
          children: [
            cell([rtlPara('إعداد المهندس الميداني', { bold: true, color: 'FFFFFF', align: AlignmentType.CENTER })], { widthPct: 33.3, shading: COLOR_GREEN }),
            cell([rtlPara('مراجعة المكتب الفني / الدراسات', { bold: true, color: 'FFFFFF', align: AlignmentType.CENTER })], { widthPct: 33.3, shading: COLOR_GREEN }),
            cell([rtlPara('اعتماد الإدارة', { bold: true, color: 'FFFFFF', align: AlignmentType.CENTER })], { widthPct: 33.4, shading: COLOR_GREEN }),
          ],
        }),
        new TableRow({
          cantSplit: true,
          children: [
            cell([
              rtlPara(`الاسم: ${report.engineers || '........................'}`, { size: 20, spaceBefore: 120, spaceAfter: 200 }),
              rtlPara('التوقيع: ........................', { size: 20, spaceAfter: 200 }),
              rtlPara(`التاريخ: ${report.inspectionDate}`, { size: 20, spaceAfter: 120 }),
            ]),
            cell([
              rtlPara('الاسم: ........................', { size: 20, spaceBefore: 120, spaceAfter: 200 }),
              rtlPara('التوقيع: ........................', { size: 20, spaceAfter: 200 }),
              rtlPara('التاريخ: ..... / ..... / 202...', { size: 20, spaceAfter: 120 }),
            ]),
            cell([
              rtlPara('الاسم: ........................', { size: 20, spaceBefore: 120, spaceAfter: 200 }),
              rtlPara('التوقيع والختم: .................', { size: 20, spaceAfter: 200 }),
              rtlPara('التاريخ: ..... / ..... / 202...', { size: 20, spaceAfter: 120 }),
            ]),
          ],
        }),
      ],
    })
  );

  children.push(
    rtlPara(report.ownerSignature, {
      size: 16,
      color: '64748B',
      align: AlignmentType.CENTER,
      spaceBefore: 360,
    })
  );

  const doc = new Document({
    creator: report.ownerSignature,
    title: report.suggestedBaseFilename,
    description: `تقرير الكشف والتقييم الفني — ${report.buildingLabel}`,
    sections: [
      {
        properties: {
          page: {
            margin: { top: 720, right: 720, bottom: 720, left: 720 },
          },
        },
        children,
      },
    ],
  });

  return Packer.toBlob(doc);
}

export async function exportTechnicalReportDocx(
  report: TechnicalReportData
): Promise<DownloadOfflineResult> {
  const blob = await generateTechnicalReportDocxBlob(report);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const fileName = `${report.suggestedBaseFilename}.docx`;
  return downloadBlobOffline(blob, fileName, DOCX_MIME_TYPE, bytes);
}

export async function shareTechnicalReportViaNativeOrLink(
  report: TechnicalReportData,
  channel: 'native' | 'whatsapp' | 'telegram' | 'copy'
): Promise<{ ok: boolean; message: string }> {
  const summaryText = buildReportShareText(report);

  if (channel === 'native') {
    const blob = await generateTechnicalReportDocxBlob(report);
    const fileName = `${report.suggestedBaseFilename}.docx`;
    const res = await tryShareFileOffline(blob, fileName, DOCX_MIME_TYPE);
    if (res === 'shared') {
      return { ok: true, message: 'تمت مشاركة ملف التقرير بنجاح' };
    }
    if (res === 'aborted') {
      return { ok: false, message: 'تم إلغاء المشاركة' };
    }
    // Fallback to copying summary text if Web Share unavailable
  }

  if (channel === 'whatsapp') {
    const url = `https://wa.me/?text=${encodeURIComponent(summaryText)}`;
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return { ok: true, message: 'تم تجهيز رسالة التقرير للمشاركة عبر واتساب' };
  }

  if (channel === 'telegram') {
    const url = `https://t.me/share/url?url=${encodeURIComponent('.')}&text=${encodeURIComponent(summaryText)}`;
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return { ok: true, message: 'تم تجهيز رسالة التقرير للمشاركة عبر تليغرام' };
  }

  try {
    await navigator.clipboard.writeText(summaryText);
    return { ok: true, message: 'تم نسخ ملخص التقرير إلى الحافظة' };
  } catch {
    return { ok: false, message: 'تعذر النسخ التلقائي — يمكنك استخدام تصدير Word أو PDF' };
  }
}
