import type { Block, Project, Space, SpaceType } from '../types/boq';
import type {
  CalculatedExhaustRow,
  CalculatedHvacRow,
  CalculatedVentilationRow,
  CalculatedVrfRow,
  ExtraPlumbingFixtureConfig,
  MechanicsConfig,
  SpaceMechanicsData,
  SpaceMechanicsExhaustData,
  SpaceMechanicsHvacData,
  SpaceMechanicsPlumbingData,
  SpaceMechanicsVentilationData,
} from '../types/mechanics';
import {
  calculateExhaustRow,
  calculateHvacRow,
  calculateVentilationRow,
  calculateVrfRow,
  round2,
} from './mechanicsCalculations';
import { calculateSpace } from './calculations';

export type SpaceMepSystemKey = 'plumbing' | 'hvac' | 'exhaust' | 'ventilation';

export interface SpaceMepVisibility {
  recommended: SpaceMepSystemKey[];
  others: SpaceMepSystemKey[];
}

/**
 * Recommends which MEP toggles appear prominently for each space type so the card never feels crowded.
 * Users can still reveal and enable any other system via a single tap.
 */
export function getSpaceMepVisibility(spaceType: SpaceType): SpaceMepVisibility {
  if (spaceType === 'bathrooms' || spaceType === 'prefab_bathrooms') {
    return {
      recommended: ['plumbing', 'exhaust'],
      others: ['hvac', 'ventilation'],
    };
  }
  if (spaceType === 'buffet_kitchen') {
    return {
      recommended: ['plumbing', 'exhaust', 'hvac'],
      others: ['ventilation'],
    };
  }
  if (spaceType === 'corridor' || spaceType === 'staircase') {
    return {
      recommended: ['ventilation', 'hvac'],
      others: ['plumbing', 'exhaust'],
    };
  }
  // office_dorm, prefab_dorm, custom
  return {
    recommended: ['hvac', 'ventilation'],
    others: ['plumbing', 'exhaust'],
  };
}

export function createDefaultSpacePlumbing(): SpaceMechanicsPlumbingData {
  return {
    enabled: false,
    squatCount: 0,
    sinkCount: 0,
    showerCount: 0,
    extraCounts: {},
    manualPipeLengths: false,
  };
}

export function createDefaultSpaceHvac(): SpaceMechanicsHvacData {
  return {
    enabled: false,
    mode: 'ac',
    placeType: 'مكاتب - غرف - عيادات',
    manualTon: null,
    manualType: '',
    manualUnitTon: null,
  };
}

export function createDefaultSpaceExhaust(): SpaceMechanicsExhaustData {
  return {
    enabled: false,
    bathroomsCount: 0,
    manualFanId: '',
  };
}

export function createDefaultSpaceVentilation(): SpaceMechanicsVentilationData {
  return {
    enabled: false,
    ach: 6,
    manualFanId: '',
    withDuct: 'نعم',
    diffuser15: 0,
    diffuser30: 0,
    diffuser45: 0,
    diffuser60: 0,
  };
}

export interface CalculatedSpacePlumbing {
  enabled: boolean;
  squatCount: number;
  sinkCount: number;
  showerCount: number;
  extraItems: Array<{
    fixture: ExtraPlumbingFixtureConfig;
    count: number;
    cost: number;
    pvcMeters: number;
    pprMeters: number;
  }>;
  autoPvc4Meters: number;
  autoPvc3Meters: number;
  autoPvc2Meters: number;
  autoPprMeters: number;
  pvc4Meters: number;
  pvc3Meters: number;
  pvc2Meters: number;
  pprMeters: number;
  manualPipeLengths: boolean;
  fixturesCost: number;
  pvcCost: number;
  pprCost: number;
  totalCost: number;
  hasAnyQty: boolean;
}

export interface CalculatedSpaceMechanics {
  enabledSystemsCount: number;
  plumbing: CalculatedSpacePlumbing | null;
  hvacAc: CalculatedHvacRow | null;
  hvacVrf: CalculatedVrfRow | null;
  exhaust: CalculatedExhaustRow | null;
  ventilation: CalculatedVentilationRow | null;
  singleTotalCost: number;
  multiplier: number;
  totalCost: number;
}

export function calculateSpacePlumbingData(
  data: SpaceMechanicsPlumbingData,
  config: MechanicsConfig
): CalculatedSpacePlumbing {
  const squatCount = Math.max(0, Number(data.squatCount) || 0);
  const sinkCount = Math.max(0, Number(data.sinkCount) || 0);
  const showerCount = Math.max(0, Number(data.showerCount) || 0);
  const extraFixtures = config.extraPlumbingFixtures || [];
  const extraCounts = data.extraCounts || {};

  const { squat, sink, shower } = config.plumbingFixtures;
  const pipes = config.plumbingPipePrices;

  let autoPvc4 = squatCount * (Number(squat.pvcMeters) || 0);
  let autoPvc3 = showerCount * (Number(shower.pvcMeters) || 0);
  let autoPvc2 = sinkCount * (Number(sink.pvcMeters) || 0);
  let autoPpr =
    squatCount * (Number(squat.pprMeters) || 0) +
    sinkCount * (Number(sink.pprMeters) || 0) +
    showerCount * (Number(shower.pprMeters) || 0);
  let fixturesCost =
    squatCount * (Number(squat.price) || 0) +
    sinkCount * (Number(sink.price) || 0) +
    showerCount * (Number(shower.price) || 0);

  let totalExtraCount = 0;
  const extraItems = extraFixtures.map((fixture) => {
    const count = Math.max(0, Number(extraCounts[fixture.id]) || 0);
    totalExtraCount += count;
    const fxPvc = count * (Number(fixture.pvcMeters) || 0);
    const fxPpr = count * (Number(fixture.pprMeters) || 0);
    const cost = round2(count * (Number(fixture.price) || 0));
    if (fixture.drainDiameter === '4"') autoPvc4 += fxPvc;
    else if (fixture.drainDiameter === '3"') autoPvc3 += fxPvc;
    else if (fixture.drainDiameter === '2"') autoPvc2 += fxPvc;
    autoPpr += fxPpr;
    fixturesCost += cost;
    return {
      fixture,
      count,
      cost,
      pvcMeters: round2(fxPvc),
      pprMeters: round2(fxPpr),
    };
  });

  const autoPvc4Meters = round2(autoPvc4);
  const autoPvc3Meters = round2(autoPvc3);
  const autoPvc2Meters = round2(autoPvc2);
  const autoPprMeters = round2(autoPpr);

  const manualPipeLengths = Boolean(data.manualPipeLengths);
  const pvc4Meters = manualPipeLengths
    ? round2(Math.max(0, Number(data.manualPvc4Meters ?? autoPvc4Meters) || 0))
    : autoPvc4Meters;
  const pvc3Meters = manualPipeLengths
    ? round2(Math.max(0, Number(data.manualPvc3Meters ?? autoPvc3Meters) || 0))
    : autoPvc3Meters;
  const pvc2Meters = manualPipeLengths
    ? round2(Math.max(0, Number(data.manualPvc2Meters ?? autoPvc2Meters) || 0))
    : autoPvc2Meters;
  const pprMeters = manualPipeLengths
    ? round2(Math.max(0, Number(data.manualPprMeters ?? autoPprMeters) || 0))
    : autoPprMeters;

  const roundedFixturesCost = round2(fixturesCost);
  const pvcCost = round2(
    pvc4Meters * (Number(pipes.pvc4) || 0) +
      pvc3Meters * (Number(pipes.pvc3) || 0) +
      pvc2Meters * (Number(pipes.pvc2) || 0)
  );
  const pprCost = round2(pprMeters * (Number(pipes.ppr) || 0));
  const totalCost = round2(roundedFixturesCost + pvcCost + pprCost);
  const hasAnyQty =
    squatCount + sinkCount + showerCount + totalExtraCount > 0 ||
    (manualPipeLengths && pvc4Meters + pvc3Meters + pvc2Meters + pprMeters > 0);

  return {
    enabled: data.enabled,
    squatCount,
    sinkCount,
    showerCount,
    extraItems,
    autoPvc4Meters,
    autoPvc3Meters,
    autoPvc2Meters,
    autoPprMeters,
    pvc4Meters,
    pvc3Meters,
    pvc2Meters,
    pprMeters,
    manualPipeLengths,
    fixturesCost: roundedFixturesCost,
    pvcCost,
    pprCost,
    totalCost,
    hasAnyQty,
  };
}

export function calculateSpaceMechanics(
  space: Space,
  singleFloorArea: number,
  singleHeight: number,
  config: MechanicsConfig
): CalculatedSpaceMechanics {
  const mep: SpaceMechanicsData | undefined = space.mechanics;
  const multiplier = Math.max(1, Number(space.multiplier) || 1);
  if (!mep) {
    return {
      enabledSystemsCount: 0,
      plumbing: null,
      hvacAc: null,
      hvacVrf: null,
      exhaust: null,
      ventilation: null,
      singleTotalCost: 0,
      multiplier,
      totalCost: 0,
    };
  }

  let enabledSystemsCount = 0;
  let singleTotalCost = 0;

  let plumbing: CalculatedSpacePlumbing | null = null;
  if (mep.plumbing?.enabled) {
    enabledSystemsCount += 1;
    plumbing = calculateSpacePlumbingData(mep.plumbing, config);
    singleTotalCost += plumbing.totalCost;
  }

  let hvacAc: CalculatedHvacRow | null = null;
  let hvacVrf: CalculatedVrfRow | null = null;
  if (mep.hvac?.enabled) {
    enabledSystemsCount += 1;
    if (mep.hvac.mode === 'vrf') {
      // Exclusive: VRF blocks AC calculation for this space
      hvacVrf = calculateVrfRow(
        {
          id: `${space.id}_vrf`,
          place: space.name || 'فراغ',
          area: round2(Math.max(0, singleFloorArea)),
        },
        config
      );
      singleTotalCost += hvacVrf.cost;
    } else {
      hvacAc = calculateHvacRow(
        {
          id: `${space.id}_hvac`,
          roomName: space.name || 'فراغ',
          placeType: mep.hvac.placeType || 'مكاتب - غرف - عيادات',
          area: round2(Math.max(0, singleFloorArea)),
          manualTon: mep.hvac.manualTon ?? null,
          manualType: mep.hvac.manualType || '',
          manualUnitTon: mep.hvac.manualUnitTon ?? null,
        },
        config
      );
      singleTotalCost += hvacAc.totalCost;
    }
  }

  let exhaust: CalculatedExhaustRow | null = null;
  if (mep.exhaust?.enabled) {
    enabledSystemsCount += 1;
    exhaust = calculateExhaustRow(
      {
        id: `${space.id}_exhaust`,
        buildingName: space.name || 'فراغ',
        bathroomsCount: Math.max(0, Number(mep.exhaust.bathroomsCount) || 0),
        manualFanId: mep.exhaust.manualFanId || '',
      },
      config
    );
    singleTotalCost += exhaust.totalCost;
  }

  let ventilation: CalculatedVentilationRow | null = null;
  if (mep.ventilation?.enabled) {
    enabledSystemsCount += 1;
    ventilation = calculateVentilationRow(
      {
        id: `${space.id}_vent`,
        place: space.name || 'فراغ',
        area: round2(Math.max(0, singleFloorArea)),
        height: round2(Math.max(0, singleHeight)),
        ach: Math.max(0, Number(mep.ventilation.ach) || 0),
        manualFanId: mep.ventilation.manualFanId || '',
        withDuct: mep.ventilation.withDuct === 'لا' ? 'لا' : 'نعم',
        diffuser15: Math.max(0, Number(mep.ventilation.diffuser15) || 0),
        diffuser30: Math.max(0, Number(mep.ventilation.diffuser30) || 0),
        diffuser45: Math.max(0, Number(mep.ventilation.diffuser45) || 0),
        diffuser60: Math.max(0, Number(mep.ventilation.diffuser60) || 0),
      },
      config
    );
    singleTotalCost += ventilation.totalCost;
  }

  const roundedSingle = round2(singleTotalCost);
  return {
    enabledSystemsCount,
    plumbing,
    hvacAc,
    hvacVrf,
    exhaust,
    ventilation,
    singleTotalCost: roundedSingle,
    multiplier,
    totalCost: round2(roundedSingle * multiplier),
  };
}

export interface CollectedSpaceMepEntry {
  blockId: string;
  blockName: string;
  floorId: string;
  floorName: string;
  spaceId: string;
  spaceName: string;
  label: string;
  multiplier: number;
  singleArea: number;
  singleHeight: number;
  calc: CalculatedSpaceMechanics;
}

export interface ProjectSpaceMepSummary {
  entries: CollectedSpaceMepEntry[];
  plumbingTotal: number;
  hvacAcTotal: number;
  hvacVrfTotal: number;
  exhaustTotal: number;
  ventilationTotal: number;
  grandTotal: number;
  hasAnyEnabled: boolean;
}

export function collectProjectSpaceMechanics(
  project: Project,
  config: MechanicsConfig,
  blocksOverride?: Block[]
): ProjectSpaceMepSummary {
  const blocks = blocksOverride || project.blocks || [];
  const entries: CollectedSpaceMepEntry[] = [];
  let plumbingTotal = 0;
  let hvacAcTotal = 0;
  let hvacVrfTotal = 0;
  let exhaustTotal = 0;
  let ventilationTotal = 0;

  for (const block of blocks) {
    for (const floor of block.floors || []) {
      for (const space of floor.spaces || []) {
        if (!space.mechanics) continue;
        const spaceCalc = calculateSpace(space);
        const height =
          Number(space.height) > 0
            ? Number(space.height)
            : Number(floor.height) > 0
            ? Number(floor.height)
            : 3.0;
        const mepCalc = calculateSpaceMechanics(space, spaceCalc.singleFloorArea, height, config);
        if (mepCalc.enabledSystemsCount === 0) continue;

        const m = mepCalc.multiplier;
        plumbingTotal += (mepCalc.plumbing?.totalCost || 0) * m;
        hvacAcTotal += (mepCalc.hvacAc?.totalCost || 0) * m;
        hvacVrfTotal += (mepCalc.hvacVrf?.cost || 0) * m;
        exhaustTotal += (mepCalc.exhaust?.totalCost || 0) * m;
        ventilationTotal += (mepCalc.ventilation?.totalCost || 0) * m;

        entries.push({
          blockId: block.id,
          blockName: block.name || 'بناء',
          floorId: floor.id,
          floorName: floor.name || 'طابق',
          spaceId: space.id,
          spaceName: space.name || 'فراغ',
          label: `${block.name || 'بناء'} / ${floor.name || 'طابق'} / ${space.name || 'فراغ'}`,
          multiplier: m,
          singleArea: spaceCalc.singleFloorArea,
          singleHeight: height,
          calc: mepCalc,
        });
      }
    }
  }

  const grandTotal = round2(plumbingTotal + hvacAcTotal + hvacVrfTotal + exhaustTotal + ventilationTotal);
  return {
    entries,
    plumbingTotal: round2(plumbingTotal),
    hvacAcTotal: round2(hvacAcTotal),
    hvacVrfTotal: round2(hvacVrfTotal),
    exhaustTotal: round2(exhaustTotal),
    ventilationTotal: round2(ventilationTotal),
    grandTotal,
    hasAnyEnabled: entries.length > 0,
  };
}
