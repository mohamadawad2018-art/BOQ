import {
  AcSelectionTableRow,
  AcUnitType,
  CalculatedExhaustRow,
  CalculatedHvacRow,
  CalculatedPlumbingRow,
  CalculatedVentilationRow,
  CalculatedVrfRow,
  FanSpec,
  HvacTypeSummary,
  MechanicsConfig,
  MechanicsExhaustRow,
  MechanicsHvacRow,
  MechanicsPlumbingRow,
  MechanicsState,
  MechanicsSummaryTotals,
  MechanicsVentilationRow,
  MechanicsVrfRow,
} from '../types/mechanics';
import {
  AC_CAPACITY_LADDER,
  AC_TYPES_LIST,
  capKey,
  sortFansAscending,
} from './mechanicsDefaults';

export function round6(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 1_000_000) / 1_000_000;
}

export function round2(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

export function ceil6(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.ceil(round6(val));
}

export function selectFanByAlgorithm(
  requiredFlow: number,
  manualFanId: string,
  fans: FanSpec[]
): FanSpec | null {
  const sortedAll = sortFansAscending(fans);
  if (manualFanId) {
    const manual = sortedAll.find((f) => f.id === manualFanId);
    if (manual) return manual;
  }

  const nonWallFans = sortedAll.filter((f) => !f.isWallExhaust && f.airflow > 0);
  if (nonWallFans.length === 0) {
    return sortedAll.find((f) => f.airflow > 0) || null;
  }

  const maxFlow = nonWallFans[nonWallFans.length - 1].airflow;
  if (requiredFlow <= 0) {
    return nonWallFans[0];
  }

  const n = Math.max(1, ceil6(requiredFlow / maxFlow));
  const flowPerFan = requiredFlow / n;
  const matched = nonWallFans.find((f) => round6(f.airflow) >= round6(flowPerFan));
  return matched || nonWallFans[nonWallFans.length - 1];
}

export function calculateHvacRow(
  row: MechanicsHvacRow,
  config: MechanicsConfig
): CalculatedHvacRow {
  const area = Number(row.area) || 0;
  const table: AcSelectionTableRow[] = config.selectionTables[row.placeType] || [];
  const areaPerTon = config.areaPerTon[row.placeType] || 18;

  // Step 1: k = count(to < A) + 1 (1-based)
  const k = table.filter((item) => item.toSqm < area).length + 1;

  // Step 2: withinTable = (k <= len) && (from_k - A <= 1)
  const withinTable =
    k <= table.length && table.length > 0 && table[k - 1].fromSqm - area <= 1;

  // Step 3: reference row r
  const rIdx = withinTable ? k - 1 : Math.max(k - 2, 0);
  const refRow = table[rIdx] || table[0];

  // Step 4: required Ton F & notes
  let requiredTon = 0;
  let notes = '';
  const hasManualTon =
    row.manualTon !== null &&
    row.manualTon !== undefined &&
    Number.isFinite(row.manualTon) &&
    row.manualTon > 0;

  if (area > 0) {
    if (hasManualTon) {
      requiredTon = round2(row.manualTon as number);
      notes = 'استطاعة معدّلة يدوياً';
    } else if (withinTable && refRow) {
      requiredTon = round2(refRow.ton);
      notes = refRow.note || '';
    } else {
      const Y = Math.max(1, ceil6(area / areaPerTon / 5));
      const q = area / areaPerTon / Y;
      let Z = 1;
      const q6 = round6(q);
      if (q6 <= 1) {
        Z = 1;
      } else if (q6 <= 3) {
        Z = ceil6(q * 2) / 2;
      } else {
        Z = ceil6(q);
      }
      requiredTon = round2(Y * Z);
      notes = 'خارج الجدول: الاستطاعة محسوبة حسب القاعدة';
    }
  }

  const btu = round2(requiredTon * 12000);

  // Step 5: adoptedType
  const adoptedType: AcUnitType =
    row.manualType && AC_TYPES_LIST.includes(row.manualType as AcUnitType)
      ? (row.manualType as AcUnitType)
      : refRow?.suggestedType || 'Wall Mounted';

  // Step 6: unitTon & unitPrice
  const typePrices = config.acPrices[adoptedType] || {};
  const hasManualUnitTon =
    row.manualUnitTon !== null &&
    row.manualUnitTon !== undefined &&
    Number.isFinite(row.manualUnitTon) &&
    row.manualUnitTon > 0;

  let chosenCap: number | null = null;
  let chosenPrice: number | null = null;

  if (area > 0 && requiredTon > 0) {
    if (hasManualUnitTon) {
      chosenCap = row.manualUnitTon as number;
      const p = typePrices[capKey(chosenCap)];
      chosenPrice = typeof p === 'number' && Number.isFinite(p) && p > 0 ? p : null;
    } else {
      let bestCost = Number.POSITIVE_INFINITY;
      let bestCount = Number.POSITIVE_INFINITY;

      for (const cap of AC_CAPACITY_LADDER) {
        const p = typePrices[capKey(cap)];
        if (typeof p !== 'number' || !Number.isFinite(p) || p <= 0) continue;
        const count = ceil6(requiredTon / cap);
        const cost = count * p;
        if (
          bestCost === Number.POSITIVE_INFINITY ||
          round6(cost) < round6(bestCost) ||
          (round6(cost) === round6(bestCost) && count < bestCount)
        ) {
          bestCost = cost;
          bestCount = count;
          chosenCap = cap;
          chosenPrice = p;
        }
      }
    }
  }

  // Step 7 & 8: counts, equipment, duct
  const ductPerSqm = config.acDuctWeightPerSqm[adoptedType] || 0;
  const ductWeightKg = area > 0 ? round2(area * ductPerSqm) : 0;
  const ductCost = round2(ductWeightKg * (config.acDuctPricePerKg || 0));

  if (area <= 0) {
    return {
      row,
      withinTable: false,
      requiredTon: 0,
      btu: 0,
      notes: 'يرجى إدخال المساحة',
      adoptedType,
      unitTon: null,
      unitCount: 0,
      installedTons: 0,
      unitPrice: null,
      equipmentCost: 0,
      ductWeightKg: 0,
      ductCost: 0,
      totalCost: 0,
      isIncomplete: true,
      incompleteReason: 'ناقص (المساحة ≤ 0)',
    };
  }

  if (chosenCap === null || chosenPrice === null) {
    return {
      row,
      withinTable,
      requiredTon,
      btu,
      notes,
      adoptedType,
      unitTon: chosenCap,
      unitCount: chosenCap ? ceil6(requiredTon / chosenCap) : 0,
      installedTons: chosenCap ? round2(ceil6(requiredTon / chosenCap) * chosenCap) : 0,
      unitPrice: null,
      equipmentCost: 0,
      ductWeightKg,
      ductCost,
      totalCost: 0,
      isIncomplete: true,
      incompleteReason: 'بلا سعر',
    };
  }

  const unitCount = ceil6(requiredTon / chosenCap);
  const installedTons = round2(unitCount * chosenCap);
  const equipmentCost = round2(unitCount * chosenPrice);
  const totalCost = round2(equipmentCost + ductCost);

  return {
    row,
    withinTable,
    requiredTon,
    btu,
    notes,
    adoptedType,
    unitTon: chosenCap,
    unitCount,
    installedTons,
    unitPrice: chosenPrice,
    equipmentCost,
    ductWeightKg,
    ductCost,
    totalCost,
    isIncomplete: false,
    incompleteReason: '',
  };
}

export function calculateVrfRow(
  row: MechanicsVrfRow,
  config: MechanicsConfig
): CalculatedVrfRow {
  const area = Number(row.area) || 0;
  const unitPrice = Number(config.vrfPricePerSqm) || 0;
  const isIncomplete = area <= 0 || unitPrice <= 0;
  const cost = isIncomplete ? 0 : round2(area * unitPrice);
  return {
    row,
    unitPrice,
    cost,
    isIncomplete,
  };
}

export function calculateExhaustRow(
  row: MechanicsExhaustRow,
  config: MechanicsConfig
): CalculatedExhaustRow {
  const c = Number(row.bathroomsCount) || 0;
  const flowPerBathroom = Number(config.exhaustFlowPerBathroom) || 90;
  const requiredFlow = c > 0 ? round2(c * flowPerBathroom) : 0;
  const selectedFan = c > 0 ? selectFanByAlgorithm(requiredFlow, row.manualFanId, config.fans) : null;

  if (c <= 0 || !selectedFan || selectedFan.airflow <= 0 || selectedFan.price <= 0) {
    return {
      row,
      requiredFlow,
      selectedFan,
      fanCount: 0,
      fanUnitPrice: selectedFan?.price || 0,
      fansCost: 0,
      eavCount: 0,
      eavCost: 0,
      totalCost: 0,
      isIncomplete: true,
    };
  }

  const fanCount = ceil6(requiredFlow / selectedFan.airflow);
  const fanUnitPrice = round2(selectedFan.price);
  const fansCost = round2(fanCount * fanUnitPrice);
  const eavCount = selectedFan.isWallExhaust ? 0 : c;
  const eavCost = round2(eavCount * (Number(config.eavUnitPrice) || 0));
  const totalCost = round2(fansCost + eavCost);

  return {
    row,
    requiredFlow,
    selectedFan,
    fanCount,
    fanUnitPrice,
    fansCost,
    eavCount,
    eavCost,
    totalCost,
    isIncomplete: false,
  };
}

export function calculateVentilationRow(
  row: MechanicsVentilationRow,
  config: MechanicsConfig
): CalculatedVentilationRow {
  const area = Number(row.area) || 0;
  const height = Number(row.height) || 0;
  const ach = Number(row.ach) || 0;

  const volume = area > 0 && height > 0 ? round2(area * height) : 0;
  const requiredFlow = volume > 0 && ach > 0 ? round2(volume * ach) : 0;
  const selectedFan =
    requiredFlow > 0 ? selectFanByAlgorithm(requiredFlow, row.manualFanId, config.fans) : null;

  if (
    area <= 0 ||
    height <= 0 ||
    ach <= 0 ||
    !selectedFan ||
    selectedFan.airflow <= 0 ||
    selectedFan.price <= 0
  ) {
    return {
      row,
      volume,
      requiredFlow,
      selectedFan,
      fanCount: 0,
      fanUnitPrice: selectedFan?.price || 0,
      actualFlow: 0,
      fansCost: 0,
      ductWeightKg: 0,
      ductCost: 0,
      diffusersCost: 0,
      totalCost: 0,
      isIncomplete: true,
    };
  }

  const fanCount = ceil6(requiredFlow / selectedFan.airflow);
  const fanUnitPrice = round2(selectedFan.price);
  const actualFlow = round2(fanCount * selectedFan.airflow);
  const fansCost = round2(fanCount * fanUnitPrice);

  const noDuct = row.withDuct === 'لا' || Boolean(selectedFan.isWallExhaust);
  const ductWeightKg = noDuct
    ? 0
    : round2(area * (Number(config.ventDuctWeightPerSqm) || 0));
  const ductCost = round2(ductWeightKg * (Number(config.ventDuctPricePerKg) || 0));

  const d15 = Math.max(0, Number(row.diffuser15) || 0);
  const d30 = Math.max(0, Number(row.diffuser30) || 0);
  const d45 = Math.max(0, Number(row.diffuser45) || 0);
  const d60 = Math.max(0, Number(row.diffuser60) || 0);

  const diffusersCost = round2(
    d15 * (config.diffuserPrices.d15 || 0) +
      d30 * (config.diffuserPrices.d30 || 0) +
      d45 * (config.diffuserPrices.d45 || 0) +
      d60 * (config.diffuserPrices.d60 || 0)
  );

  const totalCost = round2(fansCost + ductCost + diffusersCost);

  return {
    row,
    volume,
    requiredFlow,
    selectedFan,
    fanCount,
    fanUnitPrice,
    actualFlow,
    fansCost,
    ductWeightKg,
    ductCost,
    diffusersCost,
    totalCost,
    isIncomplete: false,
  };
}

export function calculatePlumbingRow(
  row: MechanicsPlumbingRow,
  config: MechanicsConfig
): CalculatedPlumbingRow {
  const c = Math.max(0, Number(row.squatCount) || 0);
  const d = Math.max(0, Number(row.sinkCount) || 0);
  const e = Math.max(0, Number(row.showerCount) || 0);

  const isIncomplete = c + d + e <= 0;
  if (isIncomplete) {
    return {
      row,
      pvc4Meters: 0,
      pvc3Meters: 0,
      pvc2Meters: 0,
      pprMeters: 0,
      fixturesCost: 0,
      pvcCost: 0,
      pprCost: 0,
      totalCost: 0,
      isIncomplete: true,
    };
  }

  const { squat, sink, shower } = config.plumbingFixtures;
  const pipes = config.plumbingPipePrices;

  const pvc4Meters = round2(c * squat.pvcMeters);
  const pvc3Meters = round2(e * shower.pvcMeters);
  const pvc2Meters = round2(d * sink.pvcMeters);
  const pprMeters = round2(
    c * squat.pprMeters + d * sink.pprMeters + e * shower.pprMeters
  );

  const fixturesCost = round2(c * squat.price + d * sink.price + e * shower.price);
  const pvcCost = round2(
    pvc4Meters * pipes.pvc4 + pvc3Meters * pipes.pvc3 + pvc2Meters * pipes.pvc2
  );
  const pprCost = round2(pprMeters * pipes.ppr);
  const totalCost = round2(fixturesCost + pvcCost + pprCost);

  return {
    row,
    pvc4Meters,
    pvc3Meters,
    pvc2Meters,
    pprMeters,
    fixturesCost,
    pvcCost,
    pprCost,
    totalCost,
    isIncomplete: false,
  };
}

export interface FullMechanicsCalculation {
  hvac: CalculatedHvacRow[];
  vrf: CalculatedVrfRow[];
  exhaust: CalculatedExhaustRow[];
  ventilation: CalculatedVentilationRow[];
  plumbing: CalculatedPlumbingRow[];
  totals: MechanicsSummaryTotals;
}

export function calculateAllMechanics(state: MechanicsState): FullMechanicsCalculation {
  const { config } = state;
  const hvac = state.hvacRows.map((r) => calculateHvacRow(r, config));
  const vrf = state.vrfRows.map((r) => calculateVrfRow(r, config));
  const exhaust = state.exhaustRows.map((r) => calculateExhaustRow(r, config));
  const ventilation = state.ventilationRows.map((r) => calculateVentilationRow(r, config));
  const plumbing = state.plumbingRows.map((r) => calculatePlumbingRow(r, config));

  // HVAC sums & breakdown
  let hvacAreaSum = 0;
  let hvacUnitCountSum = 0;
  let hvacRequiredTonsSum = 0;
  let hvacInstalledTonsSum = 0;
  let hvacDuctWeightSum = 0;
  let hvacEquipmentCostSum = 0;
  let hvacDuctCostSum = 0;
  let hvacTotalCostSum = 0;
  let hvacHasIncomplete = false;

  const hvacTypeMap: Record<AcUnitType, HvacTypeSummary> = {
    'Wall Mounted': { type: 'Wall Mounted', unitCount: 0, installedTons: 0, totalCostWithDuct: 0 },
    'Duct Split': { type: 'Duct Split', unitCount: 0, installedTons: 0, totalCostWithDuct: 0 },
    'Floor Standing': { type: 'Floor Standing', unitCount: 0, installedTons: 0, totalCostWithDuct: 0 },
    Cassette: { type: 'Cassette', unitCount: 0, installedTons: 0, totalCostWithDuct: 0 },
    'Floor Ceiling': { type: 'Floor Ceiling', unitCount: 0, installedTons: 0, totalCostWithDuct: 0 },
    Package: { type: 'Package', unitCount: 0, installedTons: 0, totalCostWithDuct: 0 },
  };

  const hvacMatrix: Record<string, Record<AcUnitType, number>> = {};
  const hvacMatrixRowTotals: Record<string, number> = {};
  const hvacMatrixColTotals: Record<AcUnitType, number> = {
    'Wall Mounted': 0,
    'Duct Split': 0,
    'Floor Standing': 0,
    Cassette: 0,
    'Floor Ceiling': 0,
    Package: 0,
  };

  for (const cap of AC_CAPACITY_LADDER) {
    const k = capKey(cap);
    hvacMatrix[k] = {
      'Wall Mounted': 0,
      'Duct Split': 0,
      'Floor Standing': 0,
      Cassette: 0,
      'Floor Ceiling': 0,
      Package: 0,
    };
    hvacMatrixRowTotals[k] = 0;
  }

  for (const item of hvac) {
    if (item.isIncomplete) {
      hvacHasIncomplete = true;
      continue;
    }
    hvacAreaSum += item.row.area;
    hvacUnitCountSum += item.unitCount;
    hvacRequiredTonsSum += item.requiredTon;
    hvacInstalledTonsSum += item.installedTons;
    hvacDuctWeightSum += item.ductWeightKg;
    hvacEquipmentCostSum += item.equipmentCost;
    hvacDuctCostSum += item.ductCost;
    hvacTotalCostSum += item.totalCost;

    const typeBucket = hvacTypeMap[item.adoptedType];
    typeBucket.unitCount += item.unitCount;
    typeBucket.installedTons = round2(typeBucket.installedTons + item.installedTons);
    typeBucket.totalCostWithDuct = round2(typeBucket.totalCostWithDuct + item.totalCost);

    if (item.unitTon !== null) {
      const k = capKey(item.unitTon);
      if (!hvacMatrix[k]) {
        hvacMatrix[k] = {
          'Wall Mounted': 0,
          'Duct Split': 0,
          'Floor Standing': 0,
          Cassette: 0,
          'Floor Ceiling': 0,
          Package: 0,
        };
        hvacMatrixRowTotals[k] = 0;
      }
      hvacMatrix[k][item.adoptedType] += item.unitCount;
      hvacMatrixRowTotals[k] += item.unitCount;
      hvacMatrixColTotals[item.adoptedType] += item.unitCount;
    }
  }

  // VRF sums
  let vrfAreaSum = 0;
  let vrfTotalCostSum = 0;
  let vrfHasIncomplete = false;
  for (const item of vrf) {
    if (item.isIncomplete) {
      vrfHasIncomplete = true;
      continue;
    }
    vrfAreaSum += item.row.area;
    vrfTotalCostSum += item.cost;
  }

  // Exhaust sums
  let exhaustFansCountSum = 0;
  let exhaustFansCostSum = 0;
  let exhaustEavCountSum = 0;
  let exhaustEavCostSum = 0;
  let exhaustTotalCostSum = 0;
  let exhaustHasIncomplete = false;
  const exhaustByFanMap = new Map<string, { fanName: string; count: number; cost: number }>();

  for (const item of exhaust) {
    if (item.isIncomplete || !item.selectedFan) {
      exhaustHasIncomplete = true;
      continue;
    }
    exhaustFansCountSum += item.fanCount;
    exhaustFansCostSum += item.fansCost;
    exhaustEavCountSum += item.eavCount;
    exhaustEavCostSum += item.eavCost;
    exhaustTotalCostSum += item.totalCost;

    const existing = exhaustByFanMap.get(item.selectedFan.name) || {
      fanName: item.selectedFan.name,
      count: 0,
      cost: 0,
    };
    existing.count += item.fanCount;
    existing.cost = round2(existing.cost + item.fansCost);
    exhaustByFanMap.set(item.selectedFan.name, existing);
  }

  // Ventilation sums
  let ventRequiredFlowSum = 0;
  let ventFansCountSum = 0;
  let ventFansCostSum = 0;
  let ventDuctWeightSum = 0;
  let ventDuctCostSum = 0;
  let ventDiffusersCostSum = 0;
  let ventTotalCostSum = 0;
  let ventHasIncomplete = false;
  const ventByFanMap = new Map<string, { fanName: string; count: number; cost: number }>();
  let d15Count = 0;
  let d30Count = 0;
  let d45Count = 0;
  let d60Count = 0;

  for (const item of ventilation) {
    if (item.isIncomplete || !item.selectedFan) {
      ventHasIncomplete = true;
      continue;
    }
    ventRequiredFlowSum += item.requiredFlow;
    ventFansCountSum += item.fanCount;
    ventFansCostSum += item.fansCost;
    ventDuctWeightSum += item.ductWeightKg;
    ventDuctCostSum += item.ductCost;
    ventDiffusersCostSum += item.diffusersCost;
    ventTotalCostSum += item.totalCost;

    const existing = ventByFanMap.get(item.selectedFan.name) || {
      fanName: item.selectedFan.name,
      count: 0,
      cost: 0,
    };
    existing.count += item.fanCount;
    existing.cost = round2(existing.cost + item.fansCost);
    ventByFanMap.set(item.selectedFan.name, existing);

    d15Count += Math.max(0, Number(item.row.diffuser15) || 0);
    d30Count += Math.max(0, Number(item.row.diffuser30) || 0);
    d45Count += Math.max(0, Number(item.row.diffuser45) || 0);
    d60Count += Math.max(0, Number(item.row.diffuser60) || 0);
  }

  const ventDiffuserCounts = [
    {
      label: 'دفيوزر 15×15',
      key: 'd15' as const,
      count: d15Count,
      unitPrice: config.diffuserPrices.d15 || 0,
      cost: round2(d15Count * (config.diffuserPrices.d15 || 0)),
    },
    {
      label: 'دفيوزر 30×30',
      key: 'd30' as const,
      count: d30Count,
      unitPrice: config.diffuserPrices.d30 || 0,
      cost: round2(d30Count * (config.diffuserPrices.d30 || 0)),
    },
    {
      label: 'دفيوزر 45×45',
      key: 'd45' as const,
      count: d45Count,
      unitPrice: config.diffuserPrices.d45 || 0,
      cost: round2(d45Count * (config.diffuserPrices.d45 || 0)),
    },
    {
      label: 'دفيوزر 60×60',
      key: 'd60' as const,
      count: d60Count,
      unitPrice: config.diffuserPrices.d60 || 0,
      cost: round2(d60Count * (config.diffuserPrices.d60 || 0)),
    },
  ];

  // Plumbing sums
  let plumbingSquatSum = 0;
  let plumbingSinkSum = 0;
  let plumbingShowerSum = 0;
  let plumbingPvc4MetersSum = 0;
  let plumbingPvc3MetersSum = 0;
  let plumbingPvc2MetersSum = 0;
  let plumbingPprMetersSum = 0;
  let plumbingFixturesCostSum = 0;
  let plumbingPvcCostSum = 0;
  let plumbingPprCostSum = 0;
  let plumbingTotalCostSum = 0;
  let plumbingHasIncomplete = false;

  for (const item of plumbing) {
    if (item.isIncomplete) {
      plumbingHasIncomplete = true;
      continue;
    }
    plumbingSquatSum += Math.max(0, Number(item.row.squatCount) || 0);
    plumbingSinkSum += Math.max(0, Number(item.row.sinkCount) || 0);
    plumbingShowerSum += Math.max(0, Number(item.row.showerCount) || 0);
    plumbingPvc4MetersSum += item.pvc4Meters;
    plumbingPvc3MetersSum += item.pvc3Meters;
    plumbingPvc2MetersSum += item.pvc2Meters;
    plumbingPprMetersSum += item.pprMeters;
    plumbingFixturesCostSum += item.fixturesCost;
    plumbingPvcCostSum += item.pvcCost;
    plumbingPprCostSum += item.pprCost;
    plumbingTotalCostSum += item.totalCost;
  }

  const grandTotalCost = round2(
    hvacTotalCostSum +
      vrfTotalCostSum +
      exhaustTotalCostSum +
      ventTotalCostSum +
      plumbingTotalCostSum
  );

  const hasAnyEnteredRows =
    state.hvacRows.length > 0 ||
    state.vrfRows.length > 0 ||
    state.exhaustRows.length > 0 ||
    state.ventilationRows.length > 0 ||
    state.plumbingRows.length > 0;

  return {
    hvac,
    vrf,
    exhaust,
    ventilation,
    plumbing,
    totals: {
      hvacAreaSum: round2(hvacAreaSum),
      hvacUnitCountSum,
      hvacRequiredTonsSum: round2(hvacRequiredTonsSum),
      hvacInstalledTonsSum: round2(hvacInstalledTonsSum),
      hvacDuctWeightSum: round2(hvacDuctWeightSum),
      hvacEquipmentCostSum: round2(hvacEquipmentCostSum),
      hvacDuctCostSum: round2(hvacDuctCostSum),
      hvacTotalCostSum: round2(hvacTotalCostSum),
      hvacHasIncomplete,
      hvacTypeSummaries: AC_TYPES_LIST.map((t) => hvacTypeMap[t]),
      hvacMatrix,
      hvacMatrixRowTotals,
      hvacMatrixColTotals,

      vrfAreaSum: round2(vrfAreaSum),
      vrfTotalCostSum: round2(vrfTotalCostSum),
      vrfHasIncomplete,

      exhaustFansCountSum,
      exhaustFansCostSum: round2(exhaustFansCostSum),
      exhaustEavCountSum,
      exhaustEavCostSum: round2(exhaustEavCostSum),
      exhaustTotalCostSum: round2(exhaustTotalCostSum),
      exhaustHasIncomplete,
      exhaustByFan: Array.from(exhaustByFanMap.values()),

      ventRequiredFlowSum: round2(ventRequiredFlowSum),
      ventFansCountSum,
      ventFansCostSum: round2(ventFansCostSum),
      ventDuctWeightSum: round2(ventDuctWeightSum),
      ventDuctCostSum: round2(ventDuctCostSum),
      ventDiffusersCostSum: round2(ventDiffusersCostSum),
      ventTotalCostSum: round2(ventTotalCostSum),
      ventHasIncomplete,
      ventByFan: Array.from(ventByFanMap.values()),
      ventDiffuserCounts,

      plumbingSquatSum,
      plumbingSinkSum,
      plumbingShowerSum,
      plumbingPvc4MetersSum: round2(plumbingPvc4MetersSum),
      plumbingPvc3MetersSum: round2(plumbingPvc3MetersSum),
      plumbingPvc2MetersSum: round2(plumbingPvc2MetersSum),
      plumbingPprMetersSum: round2(plumbingPprMetersSum),
      plumbingFixturesCostSum: round2(plumbingFixturesCostSum),
      plumbingPvcCostSum: round2(plumbingPvcCostSum),
      plumbingPprCostSum: round2(plumbingPprCostSum),
      plumbingTotalCostSum: round2(plumbingTotalCostSum),
      plumbingHasIncomplete,

      grandTotalCost,
      anyIncompleteInMainTabs:
        hvacHasIncomplete ||
        vrfHasIncomplete ||
        exhaustHasIncomplete ||
        ventHasIncomplete ||
        plumbingHasIncomplete,
      hasAnyEnteredRows,
    },
  };
}
