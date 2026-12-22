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
import {
  computeAutoLayoutBoqDetails,
  getPlacedSpaceRatioMap,
  isAutoLayoutActiveInBoq,
} from './wallMergeEngine';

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
  'windowIronGrilles',
  'windowIronGrillesMaint',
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

  const m = calc.metrics;
  if (m?.isAreaPerimeter) {
    const areaStr = formatNum(m.areaM2);
    const ceilStr = formatNum(m.ceilingAreaM2);
    const mainPStr = formatNum(m.mainPerimeterM);
    const mainHStr = formatNum(m.mainFinishHeightM);
    const subPStr = formatNum(m.subEffectivePerimeterM);
    const subHStr = formatNum(m.subWallHeightM);
    const ceilDropNote = m.hasFalseCeiling
      ? ` (سقف مستعار 60×60 بسقوط ${formatNum(m.ceilingDropM)} م)`
      : '';

    const mainPart = `رئيسي (${mainPStr} م.ط × ${mainHStr} م${
      m.mainWallDeduction > 0 ? ` − خصم ${formatNum(m.mainWallDeduction)}` : ''
    }) = ${formatNum(m.mainWallNet * mult)} م²`;
    const subPart =
      m.subEffectivePerimeterM > 0
        ? ` | فرعي (${subPStr} م.ط${
            m.subFacesFactor === 2 ? ' (وجهين)' : ''
          } × ${subHStr} م${
            m.subWallDeduction > 0 ? ` − خصم ${formatNum(m.subWallDeduction)}` : ''
          }) = ${formatNum(m.subWallNet * mult)} م²`
        : '';

    if (boqKey === 'wallCeramic') {
      const extraBlock =
        space.block20.targetFinish === 'ceramic' ||
        space.block15.targetFinish === 'ceramic' ||
        space.block10.targetFinish === 'ceramic'
          ? ' + سيراميك بلوك جديد'
          : '';
      return `سيراميك جدران (${spaceName})${ceilDropNote}: ${mainPart}${subPart}${extraBlock}${multText} | المجموع الصافي للسيراميك = ${formatNum(qty)} م²${userNote}`;
    }

    if (boqKey === 'wallPaint') {
      const abovePart =
        m.subAboveNet > 0
          ? ` | فوق الفرعي (${subPStr} م.ط × ${formatNum(m.subAboveHeightM)} م${
              m.subAboveDeduction > 0 ? ` − خصم ${formatNum(m.subAboveDeduction)}` : ''
            }) = ${formatNum(m.subAboveNet * mult)} م²`
          : '';
      const basePart = space.wallPaint ? `${mainPart}${subPart}` : 'بدون دهان للارتفاع المكسو';
      return `دهان جدران (${spaceName})${ceilDropNote}: ${basePart}${abovePart}${multText} = ${formatNum(qty)} م²${userNote}`;
    }

    if (boqKey === 'plaster') {
      const parts: string[] = [];
      if (space.wallFullPlaster) {
        parts.push(mainPart);
        if (subPart) parts.push(subPart.replace(/^\s*\|\s*/, ''));
      }
      if (space.wallFullPlaster && m.subAboveNet > 0) {
        parts.push(`فوق الفرعي = ${formatNum(m.subAboveNet * mult)} م²`);
      }
      if (m.plasterAboveFalseCeiling && m.aboveCeilingPlasterNet > 0) {
        parts.push(
          `فوق السقف المستعار (${mainPStr} م.ط × ${formatNum(m.aboveCeilingHeightM)} م) = ${formatNum(m.aboveCeilingPlasterNet * mult)} م²`
        );
      }
      if (space.plasterRepairEnabled) {
        if (Array.isArray(space.plasterRepairEntries) && space.plasterRepairEntries.length > 0) {
          const repairParts = space.plasterRepairEntries
            .map((e, i) => {
              const pctArea =
                calc.singleNetWallArea * (Math.min(100, Math.max(0, safeNum(e.percent))) / 100);
              const dimsArea = safeNum(e.length) * safeNum(e.height);
              const rArea =
                e.mode === 'percent'
                  ? pctArea
                  : e.mode === 'dims'
                  ? dimsArea
                  : e.mode === 'both'
                  ? pctArea + dimsArea
                  : safeNum(e.directArea);
              if (rArea <= 0) return '';
              const desc =
                e.mode === 'percent'
                  ? `${formatNum(safeNum(e.percent))}% = ${formatNum(rArea * mult)} م²`
                  : e.mode === 'dims'
                  ? `${formatNum(safeNum(e.length))}×${formatNum(safeNum(e.height))} = ${formatNum(rArea * mult)} م²`
                  : e.mode === 'both'
                  ? `${formatNum(safeNum(e.percent))}% (${formatNum(pctArea * mult)} م²) + ${formatNum(safeNum(e.length))}×${formatNum(safeNum(e.height))} (${formatNum(dimsArea * mult)} م²) = ${formatNum(rArea * mult)} م²`
                  : `${formatNum(rArea * mult)} م²`;
              const nt = (e.note || '').trim() ? ` (${(e.note || '').trim()})` : '';
              return `إصلاح رقم ${i + 1}: ${desc}${nt}`;
            })
            .filter(Boolean);
          if (repairParts.length > 0) parts.push(repairParts.join(' + '));
        } else if (space.plasterRepairPercent || space.plasterRepairArea) {
          parts.push(
            `إصلاح طينة${space.plasterRepairPercent ? ` ${space.plasterRepairPercent}%` : ''}`
          );
        }
      }
      const detail = parts.length > 0 ? parts.join(' | ') : `مساحة ${areaStr} م²`;
      return `قصارة (${spaceName})${ceilDropNote}: ${detail}${multText} = ${formatNum(qty)} م²${userNote}`;
    }

    if (
      boqKey === 'floorCeramic' ||
      boqKey === 'floorGrinding' ||
      boqKey === 'floorTiles' ||
      boqKey === 'floorGranite'
    ) {
      const repairText =
        boqKey === 'floorTiles' && space.floorGrinding && (space.floorTileRepairPercent ?? 100) < 100
          ? ` (نسبة الإصلاح ${space.floorTileRepairPercent}%)`
          : '';
      return `تم حساب المساحة الصافية الواحدة (${areaStr} م²${multText})${repairText} = ${formatNum(qty)} م²${userNote}`;
    }

    if (boqKey.startsWith('ceiling')) {
      const tilesHint =
        boqKey === 'ceilingTiles60' && m.estimatedCeilingTiles60 > 0
          ? ` | ≈ ${m.estimatedCeilingTiles60 * mult} بلاطة 60×60`
          : '';
      const angleHint =
        m.hasFalseCeiling && m.ceilingPerimeterAngleM > 0
          ? ` | زاوية محيطية ${formatNum(m.ceilingPerimeterAngleM * mult)} م.ط`
          : '';
      return `تم حساب مساحة السقف (${ceilStr} م²${multText})${tilesHint}${angleHint} = ${formatNum(qty)} م²${userNote}`;
    }

    if (boqKey === 'skirting') {
      const modeText =
        space.skirtingMode === 'manual' ? 'إدخال يدوي' : `محيط رئيسي ${mainPStr} م.ط`;
      return `نعلات (${spaceName}) — ${modeText}${multText} = ${formatNum(qty)} م.ط${userNote}`;
    }

    if (boqKey === 'block10' && m.subMasonryAreaM2 > 0) {
      return `بلوك 10 سم (${spaceName}) — يشمل قواطع فرعية ${formatNum(m.subMasonryLengthM)} م.ط × ${formatNum(m.subMasonryHeightM)} م = ${formatNum(m.subMasonryAreaM2 * mult)} م²${multText} | الإجمالي = ${formatNum(qty)} م²${userNote}`;
    }

    return `محسوب من فراغ (${spaceName}) — مساحة ${areaStr} م² · محيط رئيسي ${mainPStr} م.ط${
      m.subEffectivePerimeterM > 0 ? ` · فرعي ${subPStr} م.ط` : ''
    }${multText} = ${formatNum(qty)}${userNote}`;
  }

  if (boqKey === 'wallPaint' || boqKey === 'plaster') {
    const ded = calc.singleOpeningsArea > 0 ? ` مع خصم تنزيلات فتحات ${formatNum(calc.singleOpeningsArea * mult)} م²` : '';
    const wallFormula =
      space.spaceType === 'staircase'
        ? `(2×${formatNum(Math.max(safeNum(space.length), safeNum(space.width)))}+${formatNum(Math.min(safeNum(space.length), safeNum(space.width)))})×${h} (3 أضلاع)`
        : `2×(${l}+${w})×${h}`;
    if (boqKey === 'plaster') {
      let repairText = '';
      if (space.plasterRepairEnabled) {
        if (Array.isArray(space.plasterRepairEntries) && space.plasterRepairEntries.length > 0) {
          const rList = space.plasterRepairEntries
            .map((e, i) => {
              const pctArea =
                calc.singleNetWallArea * (Math.min(100, Math.max(0, safeNum(e.percent))) / 100);
              const dimsArea = safeNum(e.length) * safeNum(e.height);
              const rArea =
                e.mode === 'percent'
                  ? pctArea
                  : e.mode === 'dims'
                  ? dimsArea
                  : e.mode === 'both'
                  ? pctArea + dimsArea
                  : safeNum(e.directArea);
              if (rArea <= 0) return '';
              const nt = (e.note || '').trim() ? ` ${e.note!.trim()}` : '';
              return e.mode === 'percent'
                ? `إصلاح رقم ${i + 1}: ${formatNum(safeNum(e.percent))}%${nt}`
                : e.mode === 'dims'
                ? `إصلاح رقم ${i + 1}: ${formatNum(safeNum(e.length))}×${formatNum(safeNum(e.height))}م${nt}`
                : e.mode === 'both'
                ? `إصلاح رقم ${i + 1}: ${formatNum(safeNum(e.percent))}% + ${formatNum(safeNum(e.length))}×${formatNum(safeNum(e.height))}م${nt}`
                : `إصلاح رقم ${i + 1}: ${formatNum(rArea)}م²${nt}`;
            })
            .filter(Boolean);
          if (rList.length > 0) repairText = ` (${rList.join(' + ')})`;
        } else if (space.plasterRepairPercent || space.plasterRepairArea) {
          repairText = ` (إصلاح طينة${space.plasterRepairPercent ? ` ${space.plasterRepairPercent}%` : ''})`;
        }
      }
      return `تم حساب المساحة الإجمالية لفراغ (${spaceName}) ${wallFormula}${multText}${ded}${repairText} = ${formatNum(qty)} م²${userNote}`;
    }
    return `تم حساب المساحة الإجمالية لفراغ (${spaceName}) ${wallFormula}${multText}${ded} = ${formatNum(qty)} م²${userNote}`;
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
      const autoActive = isAutoLayoutActiveInBoq(floor);
      const autoDetails = autoActive ? computeAutoLayoutBoqDetails(block.name, floor) : null;
      const placedRatios = autoDetails ? getPlacedSpaceRatioMap(autoDetails.solved) : null;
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

          const doorNote = (d.note || '').trim();
          const doorNoteSuffix = [
            doorNote ? `ملاحظة الباب: ${doorNote}` : '',
            sp.note.trim() ? sp.note.trim() : '',
          ]
            .filter(Boolean)
            .join(' | ');

          if (key && qty > 0) {
            const meta = colMetaMap.get(key)!;
            const grp = ensureGroup(key, meta.label, meta.unit, 'basic');
            grp.subRows.push({
              floorLabel: surveyFloorLabel,
              itemAndDims: `${meta.label} — ${spaceLoc} (${formatNum(w)}×${formatNum(h)}م)`,
              count: totalCount,
              qty,
              notes: doorNoteSuffix ? `${autoNote} | ${doorNoteSuffix}` : autoNote,
            });
          }

          if (d.hasIronGrille && area > 0) {
            const grilleQty = round2(area * 16);
            const meta = colMetaMap.get('ironGrilles')!;
            const grp = ensureGroup('ironGrilles', meta.label, meta.unit, 'basic');
            const gNote = `تم الحساب بالأبعاد (${formatNum(w)} × ${formatNum(h)} × ${formatNum(totalCount)}) وعلى مبدأ كل 1 م² يساوي 16 كغ = ${formatNum(grilleQty)} كغ`;
            grp.subRows.push({
              floorLabel: surveyFloorLabel,
              itemAndDims: `حماية باب — ${spaceLoc} (${formatNum(w)}×${formatNum(h)}م)`,
              count: totalCount,
              qty: grilleQty,
              notes: doorNote ? `${gNote} | ملاحظة الباب: ${doorNote}` : gNote,
            });
          }
        }

        // 2b. Windows & Standalone Window Iron Grilles sub-rows
        for (const win of sp.windows) {
          const w = safeNum(win.width);
          const h = safeNum(win.height);
          const winNote = (win.note || '').trim();
          const winNoteSuffix = [
            winNote ? `ملاحظة الشباك: ${winNote}` : '',
            sp.note.trim() ? sp.note.trim() : '',
          ]
            .filter(Boolean)
            .join(' | ');

          if (win.type === 'iron_grille') {
            const isDirect = win.ironGrilleAreaM2 !== undefined;
            const totalCount = isDirect ? Math.max(1, safeNum(win.count) || 1) * mult : safeNum(win.count) * mult;
            const grilleAreaSingle = isDirect ? safeNum(win.ironGrilleAreaM2) : w * h * safeNum(win.count);
            if (grilleAreaSingle <= 0) continue;
            const grilleQty = round2(grilleAreaSingle * 16 * mult);
            const meta = colMetaMap.get('windowIronGrilles')!;
            const grp = ensureGroup('windowIronGrilles', meta.label, meta.unit, 'basic');
            const gNote = isDirect
              ? `مساحة الحماية (${formatNum(grilleAreaSingle)} م²${mult > 1 ? ` × ${formatNum(mult)}` : ''}) × 16 كغ/م² = ${formatNum(grilleQty)} كغ`
              : `تم الحساب بالأبعاد (${formatNum(w)} × ${formatNum(h)} × ${formatNum(totalCount)}) × 16 كغ/م² = ${formatNum(grilleQty)} كغ`;
            const noteText = [gNote, winNote ? `ملاحظة الحماية: ${winNote}` : '', sp.note.trim()]
              .filter(Boolean)
              .join(' | ');
            grp.subRows.push({
              floorLabel: surveyFloorLabel,
              itemAndDims: isDirect
                ? `حمايات حديد للنوافذ — ${spaceLoc} (${formatNum(grilleAreaSingle)} م²)`
                : `حمايات حديد للنوافذ — ${spaceLoc} (${formatNum(w)}×${formatNum(h)}م)`,
              count: isDirect ? mult : totalCount,
              qty: grilleQty,
              notes: noteText,
            });
            continue;
          }

          if (win.type === 'maint_iron_grille') {
            const totalCount = safeNum(win.count) * mult;
            const area = w * h * totalCount;
            if (area <= 0) continue;
            const meta = colMetaMap.get('windowIronGrillesMaint')!;
            const grp = ensureGroup('windowIronGrillesMaint', meta.label, meta.unit, 'basic');
            const gNote = `تم الحساب بالأبعاد (${formatNum(w)} × ${formatNum(h)} × ${formatNum(totalCount)}) = ${formatNum(round2(area))} م² (بدون ضرب بـ 16 كغ)`;
            const noteText = [gNote, winNote ? `ملاحظة الصيانة: ${winNote}` : '', sp.note.trim()]
              .filter(Boolean)
              .join(' | ');
            grp.subRows.push({
              floorLabel: surveyFloorLabel,
              itemAndDims: `صيانة حمايات حديد — ${spaceLoc} (${formatNum(w)}×${formatNum(h)}م)`,
              count: totalCount,
              qty: round2(area),
              notes: noteText,
            });
            continue;
          }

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
              notes: winNoteSuffix ? `${autoNote} | ${winNoteSuffix}` : autoNote,
            });
          }

          const standaloneGrilleArea =
            win.type === 'aluminum' ? safeNum(win.ironGrilleAreaM2) : 0;
          if (standaloneGrilleArea > 0) {
            const grilleQty = round2(standaloneGrilleArea * 16 * mult);
            const meta = colMetaMap.get('windowIronGrilles')!;
            const grp = ensureGroup('windowIronGrilles', meta.label, meta.unit, 'basic');
            const gNote = `مساحة الحماية (${formatNum(standaloneGrilleArea)} م²${mult > 1 ? ` × ${formatNum(mult)}` : ''}) × 16 كغ/م² = ${formatNum(grilleQty)} كغ`;
            grp.subRows.push({
              floorLabel: surveyFloorLabel,
              itemAndDims: `حمايات حديد للنوافذ — ${spaceLoc} (${formatNum(standaloneGrilleArea)} م²)`,
              count: totalCount,
              qty: grilleQty,
              notes: winNote ? `${gNote} | ملاحظة الشباك: ${winNote}` : gNote,
            });
          } else if (win.hasIronGrille && area > 0) {
            const grilleQty = round2(area * 16);
            const meta = colMetaMap.get('ironGrilles')!;
            const grp = ensureGroup('ironGrilles', meta.label, meta.unit, 'basic');
            const gNote = `تم الحساب بالأبعاد (${formatNum(w)} × ${formatNum(h)} × ${formatNum(totalCount)}) وعلى مبدأ كل 1 م² يساوي 16 كغ = ${formatNum(grilleQty)} كغ`;
            grp.subRows.push({
              floorLabel: surveyFloorLabel,
              itemAndDims: `حماية شباك — ${spaceLoc} (${formatNum(w)}×${formatNum(h)}م)`,
              count: totalCount,
              qty: grilleQty,
              notes: winNote ? `${gNote} | ملاحظة الشباك: ${winNote}` : gNote,
            });
          }

          if (win.hasMarbleSill && (w + h) > 0) {
            const sillQty = round2(2 * (w + h) * totalCount);
            const meta = colMetaMap.get('marbleSills')!;
            const grp = ensureGroup('marbleSills', meta.label, meta.unit, 'basic');
            const sNote = `تم الحساب بالمحيط 2 × (${formatNum(w)} + ${formatNum(h)}) × ${formatNum(totalCount)} = ${formatNum(sillQty)} م.ط`;
            grp.subRows.push({
              floorLabel: surveyFloorLabel,
              itemAndDims: `ملبن رخام — ${spaceLoc} (${formatNum(w)}×${formatNum(h)}م)`,
              count: totalCount,
              qty: sillQty,
              notes: winNote ? `${sNote} | ملاحظة الشباك: ${winNote}` : sNote,
            });
          }
        }

        // 2c. All other standard BOQ columns from this space
        const placedRatio = placedRatios?.get(sp.id) ?? 0;
        for (const col of STANDARD_BOQ_COLUMNS) {
          const key = col.key as string;
          if (OPENING_HANDLED_KEYS.has(key)) continue;
          let rawVal = calc.boq[col.key];
          if (placedRatio > 0 && (key === 'block10' || key === 'block15' || key === 'block20')) {
            rawVal *= Math.max(0, 1 - placedRatio);
          }
          const val = round2(rawVal);
          if (val <= 0) continue;

          const grp = ensureGroup(key, col.label, col.unit, 'basic');
          const prefabSels = getSpacePrefabSelections(sp);
          const countVal =
            key.startsWith('prefab') && prefabSels.length > 0
              ? val
              : mult;
          const dimsHint = calc.metrics?.isAreaPerimeter
            ? ` (مساحة ${formatNum(calc.metrics.areaM2)} م² · محيط ${formatNum(calc.metrics.mainPerimeterM)} م.ط${
                calc.metrics.subEffectivePerimeterM > 0
                  ? ` + فرعي ${formatNum(calc.metrics.subEffectivePerimeterM)} م.ط`
                  : ''
              })`
            : safeNum(sp.length) > 0 || safeNum(sp.width) > 0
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

      // 2d-bis. Parametric Auto-Layout OR Mini-CAD Floor Plan rows
      if (autoDetails) {
        for (const row of autoDetails.subRows) {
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
      } else if (isCadPlanActiveInBoq(floor)) {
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
