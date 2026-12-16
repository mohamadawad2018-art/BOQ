import type { Floor, QuickMeasureItemKind } from '../types/boq';
import {
  getCadOpeningLabel,
  getCadOpeningStyleLabel,
  resolveOpeningStyle,
  type CadColumn,
  type CadFloorPlan,
  type CadOpening,
  type CadWall,
} from '../types/cad';
import {
  computeWallColumnOverlapLength,
  formatFloorMatchLabel,
  getFloorHeight,
  hasCadContent,
  roundCad2,
  wallLength,
} from './cadGeometry';

export const CAD_CONCRETE_COLUMNS_NAME = 'أعمدة وبيتون';
export const CAD_CONCRETE_COLUMNS_UNIT = 'م³' as const;
export const CAD_CONCRETE_COLUMNS_KEY = `custom::${CAD_CONCRETE_COLUMNS_NAME}::${CAD_CONCRETE_COLUMNS_UNIT}`;

function fmt(n: number): string {
  const r = Math.round(n * 100) / 100;
  return Number.isInteger(r) ? String(r) : r.toFixed(2).replace(/\.?0+$/, '');
}

export interface CadWallMetric {
  wallId: string;
  index: number;
  length: number;
  height: number;
  thickness: number;
  grossArea: number;
  columnOverlapLength: number;
  columnOverlapArea: number;
  openingsArea: number;
  netBlockArea: number;
  plasterArea: number;
  paintArea: number;
  openings: CadOpening[];
}

export interface CadBoqDetailRow {
  boqKey: string;
  name: string;
  unit: string;
  itemKind: QuickMeasureItemKind;
  floorLabel: string;
  itemAndDims: string;
  count: number;
  qty: number;
  notes: string;
}

export interface CadFloorBoqSummary {
  block10: number;
  block15: number;
  block20: number;
  plaster: number;
  wallPaint: number;
  windowsAluminum: number;
  windowsIron: number;
  doorsWood: number;
  doorsAluminum: number;
  doorsIronSingle: number;
  doorsIronDouble: number;
  concreteColumnsM3: number;
  wallCount: number;
  columnCount: number;
  openingCount: number;
  roomCount: number;
  totalRoomArea: number;
  totalWallLength: number;
  wallMetrics: CadWallMetric[];
  subRows: CadBoqDetailRow[];
}

export function computeCadWallMetrics(
  wall: CadWall,
  columns: CadColumn[],
  index: number,
  fallbackHeight: number
): CadWallMetric {
  const length = wallLength(wall);
  const height = wall.height > 0 ? wall.height : fallbackHeight;
  const grossArea = length * height;
  const columnOverlapLength = computeWallColumnOverlapLength(wall, columns);
  const columnOverlapArea = columnOverlapLength * height;
  const openingsArea = wall.openings.reduce((sum, op) => sum + Math.max(0, op.width * op.height), 0);

  const netBlockArea = Math.max(0, grossArea - openingsArea - columnOverlapArea);
  const netFinishSingleSide = Math.max(0, grossArea - openingsArea);
  const plasterArea = wall.includePlaster === false ? 0 : netFinishSingleSide * 2;
  const paintArea = wall.includePaint === false ? 0 : netFinishSingleSide * 2;

  return {
    wallId: wall.id,
    index,
    length: roundCad2(length),
    height: roundCad2(height),
    thickness: wall.thickness,
    grossArea: roundCad2(grossArea),
    columnOverlapLength: roundCad2(columnOverlapLength),
    columnOverlapArea: roundCad2(columnOverlapArea),
    openingsArea: roundCad2(openingsArea),
    netBlockArea: roundCad2(netBlockArea),
    plasterArea: roundCad2(plasterArea),
    paintArea: roundCad2(paintArea),
    openings: wall.openings,
  };
}

export function isCadPlanActiveInBoq(floor: Floor): boolean {
  const plan = floor.cadPlan;
  if (!plan || !hasCadContent(plan)) return false;
  return plan.includeInBoq !== false;
}

export function computeCadFloorQuantities(
  blockName: string,
  floor: Floor,
  overridePlan?: CadFloorPlan
): CadFloorBoqSummary {
  const plan = overridePlan ?? floor.cadPlan;
  const empty: CadFloorBoqSummary = {
    block10: 0,
    block15: 0,
    block20: 0,
    plaster: 0,
    wallPaint: 0,
    windowsAluminum: 0,
    windowsIron: 0,
    doorsWood: 0,
    doorsAluminum: 0,
    doorsIronSingle: 0,
    doorsIronDouble: 0,
    concreteColumnsM3: 0,
    wallCount: 0,
    columnCount: 0,
    openingCount: 0,
    roomCount: 0,
    totalRoomArea: 0,
    totalWallLength: 0,
    wallMetrics: [],
    subRows: [],
  };
  if (!plan) return empty;

  const floorH = getFloorHeight(floor);
  const matchSuffix = formatFloorMatchLabel(floor);
  const floorLabel = matchSuffix ? `${floor.name} (${matchSuffix})` : floor.name;
  const locPrefix = blockName ? `${blockName} / ${floor.name}` : floor.name;

  const wallMetrics: CadWallMetric[] = [];
  const subRows: CadBoqDetailRow[] = [];

  let block10 = 0;
  let block15 = 0;
  let block20 = 0;
  let plaster = 0;
  let wallPaint = 0;
  let windowsAluminum = 0;
  let windowsIron = 0;
  let doorsWood = 0;
  let doorsAluminum = 0;
  let doorsIronSingle = 0;
  let doorsIronDouble = 0;
  let concreteColumnsM3 = 0;
  let openingCount = 0;
  let totalWallLength = 0;

  plan.walls.forEach((wall, idx) => {
    const m = computeCadWallMetrics(wall, plan.columns, idx + 1, floorH);
    if (m.length <= 0) return;
    wallMetrics.push(m);
    totalWallLength += m.length;

    const thickCm = Math.round(wall.thickness * 100);
    const blockKey =
      wall.thickness <= 0.11 ? 'block10' : wall.thickness <= 0.16 ? 'block15' : 'block20';
    const blockNameLabel =
      blockKey === 'block10'
        ? 'بناء بلوك 10'
        : blockKey === 'block15'
          ? 'بناء بلوك 15'
          : 'بناء بلوك 20';

    const dedParts: string[] = [];
    if (m.openingsArea > 0) dedParts.push(`فتحات ${fmt(m.openingsArea)} م²`);
    if (m.columnOverlapArea > 0) {
      dedParts.push(
        `تداخل أعمدة ${fmt(m.columnOverlapLength)}×${fmt(m.height)} م (${fmt(m.columnOverlapArea)} م²)`
      );
    }
    const dedText = dedParts.length > 0 ? ` − ${dedParts.join(' − ')}` : '';
    const wallNoteExtra = wall.note?.trim() ? ` | ${wall.note.trim()}` : '';

    if (m.netBlockArea > 0) {
      if (blockKey === 'block10') block10 += m.netBlockArea;
      else if (blockKey === 'block15') block15 += m.netBlockArea;
      else block20 += m.netBlockArea;

      subRows.push({
        boqKey: blockKey,
        name: blockNameLabel,
        unit: 'م²',
        itemKind: 'basic',
        floorLabel,
        itemAndDims: `جدار #${m.index} سماكة ${thickCm} سم — ${locPrefix} (${fmt(m.length)}×${fmt(m.height)} م)`,
        count: 1,
        qty: m.netBlockArea,
        notes: `من الرسم الهندسي: ${fmt(m.length)}×${fmt(m.height)} = ${fmt(m.grossArea)} م²${dedText} = ${fmt(m.netBlockArea)} م²${wallNoteExtra}`,
      });
    }

    const finishDed = m.openingsArea > 0 ? ` − فتحات ${fmt(m.openingsArea)} م²` : '';
    if (m.plasterArea > 0) {
      plaster += m.plasterArea;
      subRows.push({
        boqKey: 'plaster',
        name: 'لياسة / طينة',
        unit: 'م²',
        itemKind: 'basic',
        floorLabel,
        itemAndDims: `لياسة وجهين جدار #${m.index} — ${locPrefix} (${fmt(m.length)}×${fmt(m.height)} م)`,
        count: 2,
        qty: m.plasterArea,
        notes: `من الرسم الهندسي (وجهان): 2 × (${fmt(m.grossArea)}${finishDed}) = ${fmt(m.plasterArea)} م²${wallNoteExtra}`,
      });
    }

    if (m.paintArea > 0) {
      wallPaint += m.paintArea;
      subRows.push({
        boqKey: 'wallPaint',
        name: 'دهان جدران',
        unit: 'م²',
        itemKind: 'basic',
        floorLabel,
        itemAndDims: `دهان وجهين جدار #${m.index} — ${locPrefix} (${fmt(m.length)}×${fmt(m.height)} م)`,
        count: 2,
        qty: m.paintArea,
        notes: `من الرسم الهندسي (وجهان): 2 × (${fmt(m.grossArea)}${finishDed}) = ${fmt(m.paintArea)} م²${wallNoteExtra}`,
      });
    }

    wall.openings.forEach((op, opIdx) => {
      const area = Math.max(0, op.width * op.height);
      if (area <= 0) return;
      openingCount += 1;
      const opStyle = resolveOpeningStyle(op);
      // Doorless arch/opening is already deducted from block/plaster/paint above, so don't bill a door leaf
      if (op.kind === 'door' && opStyle === 'opening') return;
      const styleLabel = getCadOpeningStyleLabel(op.kind, opStyle);
      const label =
        op.label?.trim() ||
        `${getCadOpeningLabel(op.kind, op.subtype)} (${styleLabel}) #${opIdx + 1}`;
      const sillTxt = op.kind === 'window' ? ` — ارتفاع الجلسة ${fmt(op.sillHeight)} م` : '';

      let boqKey = '';
      let itemName = getCadOpeningLabel(op.kind, op.subtype);
      let unit = 'م²';
      let qty = 0;
      let note = '';

      if (op.kind === 'window') {
        if (op.subtype === 'iron') {
          boqKey = 'windowsIron';
          itemName = 'نوافذ حديد';
          unit = 'كغ';
          qty = roundCad2(area * 16);
          windowsIron += qty;
          note = `من الرسم (جدار #${m.index}): (${fmt(op.width)} × ${fmt(op.height)} م) وعلى مبدأ 1 م² = 16 كغ = ${fmt(qty)} كغ${sillTxt}`;
        } else {
          boqKey = 'windowsAluminum';
          itemName = 'نوافذ ألمنيوم';
          unit = 'م²';
          qty = roundCad2(area * 1.3);
          windowsAluminum += qty;
          note = `من الرسم (جدار #${m.index}): (${fmt(op.width)} × ${fmt(op.height)} م × معامل 1.3) = ${fmt(qty)} م²${sillTxt}`;
        }
      } else {
        if (op.subtype === 'aluminum') {
          boqKey = 'doorsAluminum';
          itemName = 'أبواب ألمنيوم';
          unit = 'م²';
          qty = roundCad2(area);
          doorsAluminum += qty;
          note = `من الرسم (جدار #${m.index}): (${fmt(op.width)} × ${fmt(op.height)} م) = ${fmt(qty)} م²`;
        } else if (op.subtype === 'iron_single') {
          boqKey = 'doorsIronSingle';
          itemName = 'أبواب حديد درفة';
          unit = 'كغ';
          qty = roundCad2(area * 40);
          doorsIronSingle += qty;
          note = `من الرسم (جدار #${m.index}): (${fmt(op.width)} × ${fmt(op.height)} م) وعلى مبدأ 1 م² = 40 كغ = ${fmt(qty)} كغ`;
        } else if (op.subtype === 'iron_double') {
          boqKey = 'doorsIronDouble';
          itemName = 'أبواب حديد درفتين';
          unit = 'كغ';
          qty = roundCad2(area * 40);
          doorsIronDouble += qty;
          note = `من الرسم (جدار #${m.index}): (${fmt(op.width)} × ${fmt(op.height)} م) وعلى مبدأ 1 م² = 40 كغ = ${fmt(qty)} كغ`;
        } else {
          boqKey = 'doorsWood';
          itemName = 'أبواب خشب';
          unit = 'م²';
          qty = roundCad2(area);
          doorsWood += qty;
          note = `من الرسم (جدار #${m.index}): (${fmt(op.width)} × ${fmt(op.height)} م) = ${fmt(qty)} م²`;
        }
      }

      if (boqKey && qty > 0) {
        subRows.push({
          boqKey,
          name: itemName,
          unit,
          itemKind: 'basic',
          floorLabel,
          itemAndDims: `${label} — ${locPrefix} (${fmt(op.width)}×${fmt(op.height)} م)`,
          count: 1,
          qty,
          notes: note,
        });
      }
    });
  });

  plan.columns.forEach((col, idx) => {
    const h = col.height > 0 ? col.height : floorH;
    const vol = roundCad2(Math.max(0, col.width * col.depth * h));
    if (vol <= 0) return;
    concreteColumnsM3 += vol;
    const wCm = Math.round(col.width * 100);
    const dCm = Math.round(col.depth * 100);
    const label = col.label?.trim() || `عمود C${idx + 1}`;
    subRows.push({
      boqKey: CAD_CONCRETE_COLUMNS_KEY,
      name: CAD_CONCRETE_COLUMNS_NAME,
      unit: CAD_CONCRETE_COLUMNS_UNIT,
      itemKind: 'added',
      floorLabel,
      itemAndDims: `${label} (${wCm}×${dCm} سم) — ${locPrefix} (ارتفاع ${fmt(h)} م)`,
      count: 1,
      qty: vol,
      notes: `من الرسم الهندسي: ${fmt(col.width)} × ${fmt(col.depth)} × ${fmt(h)} م = ${fmt(vol)} م³ (تم تنزيل تداخله من بلوك الجدران تلقائياً)`,
    });
  });

  const totalRoomArea = roundCad2(plan.rooms.reduce((s, r) => s + Math.max(0, r.area), 0));

  return {
    block10: roundCad2(block10),
    block15: roundCad2(block15),
    block20: roundCad2(block20),
    plaster: roundCad2(plaster),
    wallPaint: roundCad2(wallPaint),
    windowsAluminum: roundCad2(windowsAluminum),
    windowsIron: roundCad2(windowsIron),
    doorsWood: roundCad2(doorsWood),
    doorsAluminum: roundCad2(doorsAluminum),
    doorsIronSingle: roundCad2(doorsIronSingle),
    doorsIronDouble: roundCad2(doorsIronDouble),
    concreteColumnsM3: roundCad2(concreteColumnsM3),
    wallCount: wallMetrics.length,
    columnCount: plan.columns.length,
    openingCount,
    roomCount: plan.rooms.length,
    totalRoomArea,
    totalWallLength: roundCad2(totalWallLength),
    wallMetrics,
    subRows,
  };
}
