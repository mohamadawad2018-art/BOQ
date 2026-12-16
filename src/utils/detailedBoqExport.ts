import {
  CustomItem,
  Project,
  QuickMeasureItemKind,
} from '../types/boq';
import {
  calcCustomItemQty,
  calcQuickMeasureElementQty,
  calculateBlockGeneralWorks,
  calculateSpace,
  customItemKey,
  formatNum,
  getSpacePrefabSelections,
  getTotalRoofWaterproofingArea,
  isBathroomSpaceType,
  round2,
  safeNum,
  STANDARD_BOQ_COLUMNS,
} from './calculations';
import {
  formatElementDimensionSummary,
  generateQuickMeasureAutoNote,
} from './quickMeasure';
import { computeCadFloorQuantities, isCadPlanActiveInBoq } from './cadBoq';
import { formatFloorMatchLabel } from './cadGeometry';

export interface DetailedSubRow {
  floorLabel: string;
  itemAndDims: string;
  count: number;
  qty: number;
  notes: string;
}

export interface DetailedItemGroup {
  boqKey: string;
  name: string;
  unit: string;
  itemKind: QuickMeasureItemKind;
  subRows: DetailedSubRow[];
}

const OPENING_HANDLED_KEYS = new Set([
  'doorsWood',
  'doorsAluminum',
  'doorsIronSingle',
  'doorsIronDouble',
  'doorsMaintSingle',
  'doorsMaintDouble',
  'doorsMaintAluminum',
  'windowsAluminum',
  'windowsIron',
  'windowsMaint',
  'windowsMaintIron',
  'ironGrilles',
  'marbleSills',
]);

function buildSurveyItemNote(
  boqKey: string,
  qty: number,
  spaceName: string,
  space: import('../types/boq').Space,
  calc: ReturnType<typeof calculateSpace>
): string {
  const mult = calc.multiplier;
  const l = formatNum(safeNum(space.length));
  const w = formatNum(safeNum(space.width));
  const h = formatNum(safeNum(space.height));
  const userNote = space.note.trim() ? ` | ملاحظة الفراغ: ${space.note.trim()}` : '';
  const multText = mult > 1 ? ` × ${mult} فراغات متماثلة` : '';

  if (boqKey === 'wallPaint' || boqKey === 'plaster') {
    const ded = calc.singleOpeningsArea > 0 ? ` مع خصم تنزيلات فتحات ${formatNum(calc.singleOpeningsArea * mult)} م²` : '';
    if (boqKey === 'plaster') {
      const repairText =
        space.plasterRepairEnabled && (space.plasterRepairPercent || space.plasterRepairArea)
          ? ` (إصلاح طينة${space.plasterRepairPercent ? ` ${space.plasterRepairPercent}%` : ''})`
          : '';
      return `تم حساب المساحة الإجمالية لفراغ (${spaceName}) 2×(${l}+${w})×${h}${multText}${ded}${repairText} = ${formatNum(qty)} م²${userNote}`;
    }
    return `تم حساب المساحة الإجمالية لفراغ (${spaceName}) 2×(${l}+${w})×${h}${multText}${ded} = ${formatNum(qty)} م²${userNote}`;
  }

  if (boqKey === 'wallCeramic') {
    const bathText = isBathroomSpaceType(space.spaceType) ? ' + جدران الفراغات الفرعية' : '';
    const ded = calc.singleOpeningsArea > 0 ? ` مع خصم تنزيلات ${formatNum(calc.singleOpeningsArea * mult)} م²` : '';
    return `تم حساب المساحة بالأبعاد (${l} × ${w} × الارتفاع ${h}${bathText})${multText}${ded} = ${formatNum(qty)} م²${userNote}`;
  }

  if (
    boqKey === 'floorCeramic' ||
    boqKey === 'floorGrinding' ||
    boqKey === 'floorTiles' ||
    boqKey === 'floorGranite' ||
    boqKey.startsWith('ceiling')
  ) {
    const repairText =
      boqKey === 'floorTiles' && space.floorGrinding && (space.floorTileRepairPercent ?? 100) < 100
        ? ` (نسبة الإصلاح ${space.floorTileRepairPercent}%)`
        : '';
    return `تم حساب المساحة بالأبعاد (${l} × ${w}${multText})${repairText} = ${formatNum(qty)} م²${userNote}`;
  }

  if (boqKey === 'stairSteps') {
    const steps = safeNum(space.stairStepsCount) * mult;
    const sLen = formatNum(safeNum(space.stairStepLength));
    return `تم الحساب لعدد (${formatNum(steps)}) درجة × (${sLen}×0.30 + ${sLen}×0.15) = ${formatNum(qty)} م²${userNote}`;
  }

  if (boqKey === 'stairSkirting') {
    const steps = safeNum(space.stairStepsCount) * mult;
    return `تم الحساب لعدد (${formatNum(steps)}) درجة × (2 × 0.30 م) = ${formatNum(qty)} م.ط${userNote}`;
  }

  return `محسوب من فراغ (${spaceName}) أبعاد ${l}×${w}×${h}${multText} = ${formatNum(qty)}${userNote}`;
}

function buildCustomItemNote(item: CustomItem, mult: number): string {
  const qty = round2(calcCustomItemQty(item) * mult);
  if (item.mode === 'direct') {
    return `كمية مباشرة مدخلة = ${formatNum(qty)} ${item.unit}`;
  }
  const c = (safeNum(item.count) || 1) * mult;
  return `تم الحساب بالأبعاد (${formatNum(item.length)} × ${formatNum(item.width)} × ${formatNum(c)}) = ${formatNum(qty)} ${item.unit}`;
}

export function buildDetailedBOQGroups(project: Project): DetailedItemGroup[] {
  const groupsMap = new Map<string, DetailedItemGroup>();

  const ensureGroup = (
    boqKey: string,
    name: string,
    unit: string,
    itemKind: QuickMeasureItemKind
  ): DetailedItemGroup => {
    const existing = groupsMap.get(boqKey);
    if (existing) {
      // If quick measure explicitly marked modified_spec or added, keep that classification
      if (itemKind !== 'basic' && existing.itemKind === 'basic') {
        existing.itemKind = itemKind;
      }
      return existing;
    }
    const created: DetailedItemGroup = {
      boqKey,
      name,
      unit,
      itemKind,
      subRows: [],
    };
    groupsMap.set(boqKey, created);
    return created;
  };

  // 1. Add all Quick Measure items first (preserving user's measurement details & classification)
  const qmBuilding = (project.quickMeasureBuildingName || '').trim();
  for (const qm of project.quickMeasureItems || []) {
    const group = ensureGroup(qm.boqKey, qm.name, qm.unit, qm.itemKind);
    for (const el of qm.elements) {
      const qty = round2(calcQuickMeasureElementQty(qm.calcMethod, el));
      if (qty <= 0 && el.length <= 0 && el.width <= 0 && el.directQty <= 0) continue;
      const dimSummary = formatElementDimensionSummary(qm.calcMethod, el);
      const count =
        el.calcMode === 'direct' || qm.calcMethod === 'direct'
          ? 1
          : Math.max(0, safeNum(el.count));
      const notes =
        (el.siteNotes && el.siteNotes.trim()) ||
        el.autoNote ||
        generateQuickMeasureAutoNote(qm, el);

      const buildingPart = qmBuilding ? ` — ${qmBuilding}` : '';
      const qmFloorLabel = el.floorName?.trim()
        ? el.spaceName?.trim()
          ? `${el.floorName.trim()} / ${el.spaceName.trim()}`
          : el.floorName.trim()
        : 'عام';
      group.subRows.push({
        floorLabel: qmFloorLabel,
        itemAndDims: `${qm.name}${buildingPart} — ${el.label} (${dimSummary})`,
        count,
        qty,
        notes,
      });
    }
  }

  const colMetaMap = new Map(STANDARD_BOQ_COLUMNS.map((c) => [c.key as string, c]));

  // 2. Add detailed sub-rows from Survey Blocks (المسح الميداني)
  for (const block of project.blocks) {
    for (const floor of block.floors) {
      const matchTxt = formatFloorMatchLabel(floor);
      const surveyFloorLabel = matchTxt ? `${floor.name} (${matchTxt})` : floor.name;
      for (const sp of floor.spaces) {
        const calc = calculateSpace(sp);
        const mult = calc.multiplier;
        const spaceLoc = `${block.name} / ${floor.name} / ${sp.name}${mult > 1 ? ` (×${mult})` : ''}`;

        // 2a. Doors sub-rows
        for (const d of sp.doors) {
          const w = safeNum(d.width);
          const h = safeNum(d.height);
          const totalCount = safeNum(d.count) * mult;
          if (totalCount <= 0) continue;
          const area = w * h * totalCount;

          let key = '';
          let qty = 0;
          let autoNote = '';

          switch (d.type) {
            case 'wood':
              key = 'doorsWood';
              qty = round2(area);
              autoNote = `تم حساب المساحة بالأبعاد (${formatNum(w)} × ${formatNum(h)} × ${formatNum(totalCount)}) = ${formatNum(qty)} م²`;
              break;
            case 'aluminum':
              key = 'doorsAluminum';
              qty = round2(area);
              autoNote = `تم حساب المساحة بالأبعاد (${formatNum(w)} × ${formatNum(h)} × ${formatNum(totalCount)}) = ${formatNum(qty)} م²`;
              break;
            case 'iron_single':
              key = 'doorsIronSingle';
              qty = round2(area * 40);
              autoNote = `تم الحساب بالأبعاد (${formatNum(w)} × ${formatNum(h)} × ${formatNum(totalCount)}) وعلى مبدأ كل 1 م² يساوي 40 كغ = ${formatNum(qty)} كغ`;
              break;
            case 'iron_double':
              key = 'doorsIronDouble';
              qty = round2(area * 40);
              autoNote = `تم الحساب بالأبعاد (${formatNum(w)} × ${formatNum(h)} × ${formatNum(totalCount)}) وعلى مبدأ كل 1 م² يساوي 40 كغ = ${formatNum(qty)} كغ`;
              break;
            case 'maint_single':
              key = 'doorsMaintSingle';
              qty = round2(totalCount);
              autoNote = `صيانة باب حديد درفة بالعدد (${formatNum(totalCount)})`;
              break;
            case 'maint_double':
              key = 'doorsMaintDouble';
              qty = round2(totalCount);
              autoNote = `صيانة باب حديد درفتين بالعدد (${formatNum(totalCount)})`;
              break;
            case 'maint_aluminum':
              key = 'doorsMaintAluminum';
              qty = round2(totalCount);
              autoNote = `صيانة باب ألمنيوم بالعدد (${formatNum(totalCount)})`;
              break;
          }

          if (key && qty > 0) {
            const meta = colMetaMap.get(key)!;
            const grp = ensureGroup(key, meta.label, meta.unit, 'basic');
            grp.subRows.push({
              floorLabel: surveyFloorLabel,
              itemAndDims: `${meta.label} — ${spaceLoc} (${formatNum(w)}×${formatNum(h)}م)`,
              count: totalCount,
              qty,
              notes: sp.note.trim() ? `${autoNote} | ${sp.note.trim()}` : autoNote,
            });
          }

          if (d.hasIronGrille && area > 0) {
            const grilleQty = round2(area * 16);
            const meta = colMetaMap.get('ironGrilles')!;
            const grp = ensureGroup('ironGrilles', meta.label, meta.unit, 'basic');
            grp.subRows.push({
              floorLabel: surveyFloorLabel,
              itemAndDims: `حماية باب — ${spaceLoc} (${formatNum(w)}×${formatNum(h)}م)`,
              count: totalCount,
              qty: grilleQty,
              notes: `تم الحساب بالأبعاد (${formatNum(w)} × ${formatNum(h)} × ${formatNum(totalCount)}) وعلى مبدأ كل 1 م² يساوي 16 كغ = ${formatNum(grilleQty)} كغ`,
            });
          }
        }

        // 2b. Windows sub-rows
        for (const win of sp.windows) {
          const w = safeNum(win.width);
          const h = safeNum(win.height);
          const totalCount = safeNum(win.count) * mult;
          if (totalCount <= 0) continue;
          const area = w * h * totalCount;

          let key = '';
          let qty = 0;
          let autoNote = '';

          switch (win.type) {
            case 'aluminum':
              key = 'windowsAluminum';
              qty = round2(area * 1.3);
              autoNote = `تم حساب المساحة بالأبعاد (${formatNum(w)} × ${formatNum(h)} × ${formatNum(totalCount)} × معامل 1.3) = ${formatNum(qty)} م²`;
              break;
            case 'iron':
              key = 'windowsIron';
              qty = round2(area * 16);
              autoNote = `تم الحساب بالأبعاد (${formatNum(w)} × ${formatNum(h)} × ${formatNum(totalCount)}) وعلى مبدأ كل 1 م² يساوي 16 كغ = ${formatNum(qty)} كغ`;
              break;
            case 'maint':
              key = 'windowsMaint';
              qty = round2(totalCount);
              autoNote = `صيانة نوافذ ألمنيوم بالعدد (${formatNum(totalCount)})`;
              break;
            case 'maint_iron':
              key = 'windowsMaintIron';
              qty = round2(area);
              autoNote = `تم حساب المساحة بالأبعاد (${formatNum(w)} × ${formatNum(h)} × ${formatNum(totalCount)}) = ${formatNum(qty)} م²`;
              break;
          }

          if (key && qty > 0) {
            const meta = colMetaMap.get(key)!;
            const grp = ensureGroup(key, meta.label, meta.unit, 'basic');
            grp.subRows.push({
              floorLabel: surveyFloorLabel,
              itemAndDims: `${meta.label} — ${spaceLoc} (${formatNum(w)}×${formatNum(h)}م)`,
              count: totalCount,
              qty,
              notes: sp.note.trim() ? `${autoNote} | ${sp.note.trim()}` : autoNote,
            });
          }

          if (win.hasIronGrille && area > 0) {
            const grilleQty = round2(area * 16);
            const meta = colMetaMap.get('ironGrilles')!;
            const grp = ensureGroup('ironGrilles', meta.label, meta.unit, 'basic');
            grp.subRows.push({
              floorLabel: surveyFloorLabel,
              itemAndDims: `حماية شباك — ${spaceLoc} (${formatNum(w)}×${formatNum(h)}م)`,
              count: totalCount,
              qty: grilleQty,
              notes: `تم الحساب بالأبعاد (${formatNum(w)} × ${formatNum(h)} × ${formatNum(totalCount)}) وعلى مبدأ كل 1 م² يساوي 16 كغ = ${formatNum(grilleQty)} كغ`,
            });
          }

          if (win.hasMarbleSill && (w + h) > 0) {
            const sillQty = round2(2 * (w + h) * totalCount);
            const meta = colMetaMap.get('marbleSills')!;
            const grp = ensureGroup('marbleSills', meta.label, meta.unit, 'basic');
            grp.subRows.push({
              floorLabel: surveyFloorLabel,
              itemAndDims: `ملبن رخام — ${spaceLoc} (${formatNum(w)}×${formatNum(h)}م)`,
              count: totalCount,
              qty: sillQty,
              notes: `تم الحساب بالمحيط 2 × (${formatNum(w)} + ${formatNum(h)}) × ${formatNum(totalCount)} = ${formatNum(sillQty)} م.ط`,
            });
          }
        }

        // 2c. All other standard BOQ columns from this space
        for (const col of STANDARD_BOQ_COLUMNS) {
          const key = col.key as string;
          if (OPENING_HANDLED_KEYS.has(key)) continue;
          const val = round2(calc.boq[col.key]);
          if (val <= 0) continue;

          const grp = ensureGroup(key, col.label, col.unit, 'basic');
          const prefabSels = getSpacePrefabSelections(sp);
          const countVal =
            key.startsWith('prefab') && prefabSels.length > 0
              ? val
              : mult;
          const dimsHint =
            safeNum(sp.length) > 0 || safeNum(sp.width) > 0
              ? ` (${formatNum(sp.length)}×${formatNum(sp.width)}×${formatNum(sp.height)}م)`
              : '';
          grp.subRows.push({
            floorLabel: surveyFloorLabel,
            itemAndDims: `${col.label} — ${spaceLoc}${dimsHint}`,
            count: countVal,
            qty: val,
            notes: buildSurveyItemNote(key, val, spaceLoc, sp, calc),
          });
        }

        // 2d. Space custom items (classified as مضاف جديد)
        for (const ci of sp.customItems) {
          const trimmed = ci.name.trim();
          if (!trimmed) continue;
          const qty = round2(calcCustomItemQty(ci) * mult);
          if (qty <= 0) continue;
          const k = customItemKey(trimmed, ci.unit);
          const grp = ensureGroup(k, trimmed, ci.unit, 'added');
          grp.subRows.push({
            floorLabel: surveyFloorLabel,
            itemAndDims: `${trimmed} — ${spaceLoc}`,
            count: (safeNum(ci.count) || 1) * mult,
            qty,
            notes: buildCustomItemNote(ci, mult),
          });
        }
      }

      // 2d-bis. Mini-CAD Floor Plan rows (walls, columns, openings)
      if (isCadPlanActiveInBoq(floor)) {
        const cad = computeCadFloorQuantities(block.name, floor);
        for (const row of cad.subRows) {
          const stdMeta = colMetaMap.get(row.boqKey);
          const grp = ensureGroup(
            row.boqKey,
            stdMeta ? stdMeta.label : row.name,
            stdMeta ? stdMeta.unit : row.unit,
            row.itemKind
          );
          grp.subRows.push({
            floorLabel: row.floorLabel,
            itemAndDims: row.itemAndDims,
            count: row.count,
            qty: row.qty,
            notes: row.notes,
          });
        }
      }
    }

    // 2e. Block General Works
    const gw = calculateBlockGeneralWorks(block);
    const totalWp = getTotalRoofWaterproofingArea(gw.boq);
    if (totalWp > 0) {
      for (const col of STANDARD_BOQ_COLUMNS) {
        const k = col.key as string;
        if (!k.startsWith('roofWp') && k !== 'roofWaterproofing') continue;
        const val = round2(gw.boq[col.key]);
        if (val <= 0) continue;
        const grp = ensureGroup(k, col.label, col.unit, 'basic');
        grp.subRows.push({
          floorLabel: 'الأعمال العامة',
          itemAndDims: `${col.label} — ${block.name}`,
          count: 1,
          qty: val,
          notes:
            block.generalWorks.roofWaterproofingMode === 'auto'
              ? `تم الحساب تلقائياً من مساحة سطح الطابق الأخير (${formatNum(val)} م²)`
              : `مساحة مدخلة يدوياً = ${formatNum(val)} م²`,
        });
      }
    }

    if (gw.boq.roofTiles > 0) {
      const grp = ensureGroup('roofTiles', 'قرميد', 'م²', 'basic');
      grp.subRows.push({
        floorLabel: 'الأعمال العامة',
        itemAndDims: `قرميد — ${block.name}`,
        count: 1,
        qty: round2(gw.boq.roofTiles),
        notes: `مساحة سقف القرميد = ${formatNum(gw.boq.roofTiles)} م²`,
      });
    }

    if (gw.boq.tyrolean > 0) {
      const grp = ensureGroup('tyrolean', 'رشة تيرولية', 'م²', 'basic');
      const dedText =
        block.generalWorks.deductExteriorOpenings && gw.exteriorOpeningsArea > 0
          ? ` مع خصم تنزيلات الفتحات الخارجية ${formatNum(gw.exteriorOpeningsArea)} م²`
          : '';
      grp.subRows.push({
        floorLabel: 'الأعمال العامة',
        itemAndDims: `رشة تيرولية — ${block.name}`,
        count: 1,
        qty: round2(gw.boq.tyrolean),
        notes: `تم حساب المساحة الإجمالية للواجهات (${formatNum(gw.tyroleanGross)} م²)${dedText} = ${formatNum(gw.boq.tyrolean)} م²`,
      });
    }

    for (const ci of block.generalWorks.customItems) {
      const trimmed = ci.name.trim();
      if (!trimmed) continue;
      const qty = round2(calcCustomItemQty(ci));
      if (qty <= 0) continue;
      const k = customItemKey(trimmed, ci.unit);
      const grp = ensureGroup(k, trimmed, ci.unit, 'added');
      grp.subRows.push({
        floorLabel: 'الأعمال العامة',
        itemAndDims: `${trimmed} — ${block.name} (الأعمال العامة)`,
        count: safeNum(ci.count) || 1,
        qty,
        notes: buildCustomItemNote(ci, 1),
      });
    }
  }

  return Array.from(groupsMap.values()).filter((g) => g.subRows.length > 0);
}
