import {
  Block,
  BOQColumnDef,
  BOQQuantities,
  CustomColumnMeta,
  CustomItem,
  CustomItemUnit,
  DemolitionEntry,
  DoorEntry,
  MasterPriceRegistry,
  MasonryEntry,
  Project,
  RoofWaterproofingType,
  Space,
  SpaceCalculationResult,
  SpaceType,
  SubRoom,
} from '../types/boq';

export interface RoofWaterproofingOption {
  type: Exclude<RoofWaterproofingType, 'general'>;
  boqKey:
    | 'roofWpGravelRolls'
    | 'roofWpBitumen4mm'
    | 'roofWpAcrylicFiber'
    | 'roofWpThermalWater';
  label: string;
  unit: string;
  defaultPrice: number;
}

export const ROOF_WATERPROOFING_OPTIONS: RoofWaterproofingOption[] = [
  {
    type: 'gravel_rolls',
    boqKey: 'roofWpGravelRolls',
    label: 'رولات زفت مبحص',
    unit: 'م²',
    defaultPrice: 8,
  },
  {
    type: 'bitumen_4mm',
    boqKey: 'roofWpBitumen4mm',
    label: 'رولات زفت سماكة 4 مم',
    unit: 'م²',
    defaultPrice: 6,
  },
  {
    type: 'acrylic_fiber',
    boqKey: 'roofWpAcrylicFiber',
    label: 'عزل باستخدام عزل الأسمنتي ( الأكريلكي ) مع حشوة فايبر',
    unit: 'م²',
    defaultPrice: 6.5,
  },
  {
    type: 'thermal_water',
    boqKey: 'roofWpThermalWater',
    label: 'تنفيذ عزل مائي وحراري متكامل للأسطح الأفقية والمائلة',
    unit: 'م²',
    defaultPrice: 7,
  },
];

export function getRoofWaterproofingOption(
  type?: RoofWaterproofingType
): RoofWaterproofingOption | undefined {
  if (!type || type === 'general') return undefined;
  return ROOF_WATERPROOFING_OPTIONS.find((opt) => opt.type === type);
}

export function getRoofWaterproofingLabel(type?: RoofWaterproofingType): string {
  return getRoofWaterproofingOption(type)?.label || 'عزل أسطح';
}

export function getTotalRoofWaterproofingArea(boq: BOQQuantities): number {
  return (
    safeNum(boq.roofWaterproofing) +
    safeNum(boq.roofWpGravelRolls) +
    safeNum(boq.roofWpBitumen4mm) +
    safeNum(boq.roofWpAcrylicFiber) +
    safeNum(boq.roofWpThermalWater)
  );
}

export const STANDARD_BOQ_COLUMNS: BOQColumnDef[] = [
  { key: 'floorGrinding', label: 'جلي أرضيات', unit: 'م²', category: 'الأرضيات والدرج' },
  { key: 'floorCeramic', label: 'سيراميك أرضيات', unit: 'م²', category: 'الأرضيات والدرج' },
  { key: 'floorTiles', label: 'توريد بلاط', unit: 'م²', category: 'الأرضيات والدرج' },
  { key: 'floorGranite', label: 'توريد غرانيت', unit: 'م²', category: 'الأرضيات والدرج' },
  { key: 'skirting', label: 'نعلات', unit: 'م.ط', category: 'الأرضيات والدرج' },
  { key: 'stairSkirting', label: 'نعلات أدراج', unit: 'م.ط', category: 'الأرضيات والدرج' },
  { key: 'marbleThresholds', label: 'براطيش رخام', unit: 'م.ط', category: 'الأبواب' },
  { key: 'wallPaint', label: 'دهان جدران', unit: 'م²', category: 'الجدران والأسقف' },
  { key: 'ceilingPaint', label: 'دهان أسقف', unit: 'م²', category: 'الجدران والأسقف' },
  { key: 'wallCeramic', label: 'سيراميك جدران', unit: 'م²', category: 'الجدران والأسقف' },
  { key: 'ceilingCeramic', label: 'سيراميك أسقف', unit: 'م²', category: 'الجدران والأسقف' },
  { key: 'ceilingTiles60', label: 'بلاطات 60*60', unit: 'م²', category: 'الجدران والأسقف' },
  { key: 'ceilingGypsum', label: 'جبسن بورد', unit: 'م²', category: 'الجدران والأسقف' },
  { key: 'doorsWood', label: 'أبواب خشب', unit: 'م²', category: 'الأبواب' },
  { key: 'doorsAluminum', label: 'أبواب ألمنيوم', unit: 'م²', category: 'الأبواب' },
  { key: 'doorsIronSingle', label: 'أبواب حديد درفة', unit: 'كغ', category: 'الأبواب' },
  { key: 'doorsIronDouble', label: 'أبواب حديد درفتين', unit: 'كغ', category: 'الأبواب' },
  { key: 'sink', label: 'مجلى', unit: 'م.ط', category: 'التجهيزات' },
  { key: 'windowsAluminum', label: 'نوافذ ألمنيوم', unit: 'م²', category: 'الشبابيك والحمايات' },
  { key: 'windowsIron', label: 'نوافذ حديد', unit: 'كغ', category: 'الشبابيك والحمايات' },
  { key: 'ironGrilles', label: 'حمايات حديد', unit: 'كغ', category: 'الشبابيك والحمايات' },
  { key: 'marbleSills', label: 'ملابن رخام', unit: 'م.ط', category: 'الشبابيك والحمايات' },
  { key: 'roofWaterproofing', label: 'عزل أسطح', unit: 'م²', category: 'أعمال الكتلة العامة' },
  { key: 'roofWpGravelRolls', label: 'رولات زفت مبحص', unit: 'م²', category: 'أعمال الكتلة العامة' },
  { key: 'roofWpBitumen4mm', label: 'رولات زفت سماكة 4 مم', unit: 'م²', category: 'أعمال الكتلة العامة' },
  {
    key: 'roofWpAcrylicFiber',
    label: 'عزل باستخدام عزل الأسمنتي ( الأكريلكي ) مع حشوة فايبر',
    unit: 'م²',
    category: 'أعمال الكتلة العامة',
  },
  {
    key: 'roofWpThermalWater',
    label: 'تنفيذ عزل مائي وحراري متكامل للأسطح الأفقية والمائلة',
    unit: 'م²',
    category: 'أعمال الكتلة العامة',
  },
  { key: 'roofTiles', label: 'قرميد', unit: 'م²', category: 'أعمال الكتلة العامة' },
  { key: 'tyrolean', label: 'رشة تيرولية', unit: 'م²', category: 'أعمال الكتلة العامة' },
  { key: 'doorsMaintDouble', label: 'صيانة أبواب حديد درفتين', unit: 'عدد', category: 'الصيانة' },
  { key: 'doorsMaintSingle', label: 'صيانة أبواب حديد درفة', unit: 'عدد', category: 'الصيانة' },
  { key: 'doorsMaintAluminum', label: 'صيانة أبواب ألمنيوم', unit: 'عدد', category: 'الصيانة' },
  { key: 'windowsMaint', label: 'صيانة نوافذ ألمنيوم', unit: 'عدد', category: 'الصيانة' },
  { key: 'windowsMaintIron', label: 'صيانة نوافذ حديد', unit: 'م²', category: 'الصيانة' },
  { key: 'block20', label: 'بناء بلوك 20', unit: 'م²', category: 'البلوك والطينة والهدم' },
  { key: 'block15', label: 'بناء بلوك 15', unit: 'م²', category: 'البلوك والطينة والهدم' },
  { key: 'block10', label: 'بناء بلوك 10', unit: 'م²', category: 'البلوك والطينة والهدم' },
  { key: 'demolition', label: 'هدم بلوك', unit: 'م²', category: 'البلوك والطينة والهدم' },
  { key: 'plaster', label: 'طينة', unit: 'م²', category: 'البلوك والطينة والهدم' },
  { key: 'stairSteps', label: 'قائمة + نائمة', unit: 'م²', category: 'الأرضيات والدرج' },
  { key: 'stairLanding', label: 'استراحة درج', unit: 'م²', category: 'الأرضيات والدرج' },
];

export function isBathroomSpaceType(type: SpaceType): boolean {
  return type === 'bathrooms' || type === 'prefab_bathrooms';
}

export function isCeramicFloorMandatorySpaceType(type: SpaceType): boolean {
  return type === 'bathrooms' || type === 'prefab_bathrooms' || type === 'buffet_kitchen';
}

export const SPACE_TYPE_META: Record<
  SpaceType,
  { label: string; shortDesc: string }
> = {
  office_dorm: {
    label: 'مكتب / مهجع',
    shortDesc: 'جلي أرضيات + دهان جدران + دهان أسقف',
  },
  bathrooms: {
    label: 'حمامات / خلاءات',
    shortDesc: 'أبعاد الفراغ الكامل + فراغات فرعية + سيراميك أرضيات وجدران',
  },
  prefab_dorm: {
    label: 'مسبق صنع مهجع',
    shortDesc: 'مسبق صنع — دهان جدران + دهان أسقف + جلي أرضيات (قابل للتعديل)',
  },
  prefab_bathrooms: {
    label: 'مسبق صنع خلاءات',
    shortDesc: 'يعامل كخلاءات: أبعاد الفراغ الكامل + فراغات فرعية + سيراميك أرضيات وجدران',
  },
  buffet_kitchen: {
    label: 'بوفيه / مطبخ',
    shortDesc: 'بلاطات 60*60 + سيراميك جدران + سيراميك أرضيات + المجلى',
  },
  corridor: {
    label: 'ممر',
    shortDesc: 'بلاطات 60*60 + جلي أرضيات + دهان جدران',
  },
  staircase: {
    label: 'بيت درج',
    shortDesc: 'حاسبة الدرج (قائمة + نائمة) + استراحة الدرج',
  },
  custom: {
    label: 'فراغ مخصص',
    shortDesc: 'تحكم يدوي كامل بجميع البنود',
  },
};

export const DOOR_TYPE_LABELS: Record<string, { label: string; unit: string }> = {
  wood: { label: 'أبواب خشب', unit: 'م²' },
  aluminum: { label: 'أبواب ألمنيوم', unit: 'م²' },
  iron_single: { label: 'أبواب حديد درفة (×40)', unit: 'كغ' },
  iron_double: { label: 'أبواب حديد درفتين (×40)', unit: 'كغ' },
  maint_single: { label: 'صيانة أبواب حديد درفة', unit: 'عدد' },
  maint_double: { label: 'صيانة أبواب حديد درفتين', unit: 'عدد' },
  maint_aluminum: { label: 'صيانة أبواب ألمنيوم', unit: 'عدد' },
};

export const WINDOW_TYPE_LABELS: Record<string, { label: string; unit: string }> = {
  aluminum: { label: 'نوافذ ألمنيوم (×1.3)', unit: 'م²' },
  iron: { label: 'نوافذ حديد (×16)', unit: 'كغ' },
  maint: { label: 'صيانة نوافذ ألمنيوم', unit: 'عدد' },
  maint_iron: { label: 'صيانة نوافذ حديد', unit: 'م²' },
};

export const CEILING_TYPE_LABELS: Record<string, string> = {
  none: 'بدون سقف',
  paint: 'دهان أسقف',
  ceramic: 'سيراميك أسقف',
  tiles_60x60: 'بلاطات 60*60',
  gypsum: 'جبسن بورد',
  gypsum_and_paint: 'جبسن بورد ودهان',
};

export const CUSTOM_UNITS: CustomItemUnit[] = ['م²', 'م.ط', 'كغ', 'عدد', 'مقطوعية'];

export function createEmptyBOQ(): BOQQuantities {
  return {
    floorGrinding: 0,
    floorCeramic: 0,
    floorTiles: 0,
    floorGranite: 0,
    skirting: 0,
    stairSkirting: 0,
    marbleThresholds: 0,
    wallPaint: 0,
    wallCeramic: 0,
    ceilingPaint: 0,
    ceilingCeramic: 0,
    ceilingTiles60: 0,
    ceilingGypsum: 0,
    stairSteps: 0,
    stairLanding: 0,
    sink: 0,
    doorsWood: 0,
    doorsAluminum: 0,
    doorsIronSingle: 0,
    doorsIronDouble: 0,
    doorsMaintSingle: 0,
    doorsMaintDouble: 0,
    doorsMaintAluminum: 0,
    windowsAluminum: 0,
    windowsIron: 0,
    windowsMaint: 0,
    windowsMaintIron: 0,
    ironGrilles: 0,
    marbleSills: 0,
    block20: 0,
    block15: 0,
    block10: 0,
    plaster: 0,
    demolition: 0,
    roofWaterproofing: 0,
    roofWpGravelRolls: 0,
    roofWpBitumen4mm: 0,
    roofWpAcrylicFiber: 0,
    roofWpThermalWater: 0,
    roofTiles: 0,
    tyrolean: 0,
    custom: {},
  };
}

export function customItemKey(name: string, unit: CustomItemUnit): string {
  return `custom::${name.trim()}::${unit}`;
}

export function safeNum(v: unknown): number {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function formatNum(n: number): string {
  if (!Number.isFinite(n) || Math.abs(n) < 0.0001) return '0';
  return round2(n).toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

export function calcMasonryArea(entry: MasonryEntry | DemolitionEntry): number {
  if (entry.mode === 'direct') {
    return safeNum(entry.directArea);
  }
  return safeNum(entry.length) * safeNum(entry.height);
}

export function calcCustomItemQty(item: CustomItem): number {
  if (item.mode === 'direct') {
    return safeNum(item.directQty);
  }
  const c = safeNum(item.count) || 1;
  return safeNum(item.length) * safeNum(item.width) * c;
}

export function createId(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function createEmptyMasonry(): MasonryEntry {
  return {
    mode: 'dims',
    directArea: 0,
    length: 0,
    height: 0,
    targetFinish: 'plaster',
  };
}

export function createEmptyDemolition(): DemolitionEntry {
  return {
    mode: 'dims',
    directArea: 0,
    length: 0,
    height: 0,
  };
}

export interface ResolvedSubRoom {
  id: string;
  label: string;
  length: number;
  width: number;
  height: number;
  wallArea: number;
  floorArea: number;
  lengthSource: 'entered' | 'inherited' | 'default';
  widthSource: 'entered' | 'inherited' | 'default';
  heightSource: 'entered' | 'inherited' | 'default';
}

/**
 * Resolves effective dimensions for bathroom sub-rooms:
 * - Default sub-room height is 2.0m (editable per sub-room).
 * - If a sub-room's L or W is left empty (0):
 *     - If Sub-room 1 has L/W entered, subsequent blank sub-rooms automatically inherit Sub-room 1's dimensions.
 *     - Otherwise (if forgot to enter any dimensions), automatically assumes 1m x 1m.
 */
export function resolveEffectiveSubRooms(subRooms: SubRoom[]): ResolvedSubRoom[] {
  if (!subRooms || subRooms.length === 0) return [];
  const first = subRooms[0];
  const firstL = safeNum(first.length);
  const firstW = safeNum(first.width);
  const firstH = safeNum(first.height);

  return subRooms.map((sr, idx) => {
    const rawL = safeNum(sr.length);
    const rawW = safeNum(sr.width);
    const rawH = safeNum(sr.height);

    let effL: number;
    let lengthSource: 'entered' | 'inherited' | 'default';
    if (rawL > 0) {
      effL = rawL;
      lengthSource = 'entered';
    } else if (idx > 0 && firstL > 0) {
      effL = firstL;
      lengthSource = 'inherited';
    } else {
      effL = 1;
      lengthSource = 'default';
    }

    let effW: number;
    let widthSource: 'entered' | 'inherited' | 'default';
    if (rawW > 0) {
      effW = rawW;
      widthSource = 'entered';
    } else if (idx > 0 && firstW > 0) {
      effW = firstW;
      widthSource = 'inherited';
    } else {
      effW = 1;
      widthSource = 'default';
    }

    let effH: number;
    let heightSource: 'entered' | 'inherited' | 'default';
    if (rawH > 0) {
      effH = rawH;
      heightSource = 'entered';
    } else if (idx > 0 && firstH > 0) {
      effH = firstH;
      heightSource = 'inherited';
    } else {
      effH = 2;
      heightSource = 'default';
    }

    return {
      id: sr.id,
      label: sr.label || `فراغ فرعي ${idx + 1}`,
      length: effL,
      width: effW,
      height: effH,
      floorArea: effL * effW,
      wallArea: 2 * (effL + effW) * effH,
      lengthSource,
      widthSource,
      heightSource,
    };
  });
}

export function resolveDefaultSkirtingEnabled(type: SpaceType): boolean {
  return type === 'office_dorm' || type === 'prefab_dorm' || type === 'corridor';
}

export function calcAutoSkirtingLength(space: Space): number {
  return 2 * (safeNum(space.length) + safeNum(space.width));
}

export function calcAutoMarbleThresholdLength(space: Space): number {
  if (isBathroomSpaceType(space.spaceType)) {
    return space.subRooms.length * 0.8 + 1;
  }
  return 1;
}

export function calcAutoStairSkirtingLength(space: Space): number {
  if (space.spaceType !== 'staircase') return 0;
  return safeNum(space.stairStepsCount) * 2 * 0.3;
}

function isUntouchedDefaultWoodDoor(doors: DoorEntry[]): boolean {
  if (doors.length !== 1) return false;
  const d = doors[0];
  return (
    d.type === 'wood' &&
    safeNum(d.width) === 1 &&
    safeNum(d.height) === 2 &&
    safeNum(d.count) === 1 &&
    !d.hasIronGrille
  );
}

export function syncBathroomAluminumDoors(
  doors: DoorEntry[],
  oldSubCount: number,
  newSubCount: number
): DoorEntry[] {
  const safeNewCount = Math.max(0, Math.floor(newSubCount));

  // Replace untouched default placeholder wood door with bathroom aluminum door (0.8 × 2.0 × subRooms)
  if (isUntouchedDefaultWoodDoor(doors)) {
    return [
      {
        ...doors[0],
        type: 'aluminum',
        width: 0.8,
        height: 2,
        count: safeNewCount,
      },
    ];
  }

  const alumDoors = doors.filter(
    (d) => d.type === 'aluminum' || d.type === 'maint_aluminum'
  );

  // If no aluminum door exists yet and sub-rooms > 0, prepend one automatically
  if (alumDoors.length === 0) {
    if (safeNewCount <= 0) return doors;
    return [
      {
        id: createId('dr'),
        type: 'aluminum',
        width: 0.8,
        height: 2,
        count: safeNewCount,
        hasIronGrille: false,
      },
      ...doors,
    ];
  }

  // Otherwise sync existing aluminum door(s) tracking the sub-room count
  return doors.map((d) => {
    if (d.type !== 'aluminum' && d.type !== 'maint_aluminum') return d;
    const matchesOld =
      safeNum(d.count) === oldSubCount ||
      (oldSubCount === 0 && safeNum(d.count) <= 1) ||
      alumDoors.length === 1;
    if (!matchesOld) return d;
    return {
      ...d,
      width: safeNum(d.width) > 0 ? d.width : 0.8,
      height: safeNum(d.height) > 0 ? d.height : 2,
      count: safeNewCount,
    };
  });
}

export function applySpaceTypePreset(space: Space, nextType: SpaceType): Space {
  const base: Space = {
    ...space,
    spaceType: nextType,
    marbleThresholdEnabled: space.marbleThresholdEnabled ?? true,
    marbleThresholdMode: space.marbleThresholdMode || 'auto',
  };
  if (nextType === 'office_dorm' || nextType === 'prefab_dorm') {
    return {
      ...base,
      floorGrinding: true,
      floorCeramic: false,
      floorTiles: false,
      floorGranite: false,
      skirtingEnabled: true,
      skirtingMode: 'auto',
      wallPaint: true,
      wallCeramic: false,
      ceilingType: 'paint',
    };
  }
  if (isBathroomSpaceType(nextType)) {
    const subRooms: SubRoom[] =
      base.subRooms.length > 0
        ? base.subRooms
        : [{ id: createId('sub'), label: 'فراغ فرعي 1', length: 0, width: 0, height: 2 }];
    const syncedDoors = syncBathroomAluminumDoors(
      base.doors,
      base.subRooms.length,
      subRooms.length
    );
    return {
      ...base,
      height: base.height || 3,
      subRooms,
      doors: syncedDoors,
      floorGrinding: false,
      floorCeramic: true,
      floorTiles: false,
      floorGranite: false,
      skirtingEnabled: false,
      wallPaint: false,
      wallCeramic: true,
      ceilingType: 'tiles_60x60',
    };
  }
  if (nextType === 'buffet_kitchen') {
    return {
      ...base,
      floorGrinding: false,
      floorCeramic: true,
      floorTiles: false,
      floorGranite: false,
      skirtingEnabled: false,
      wallPaint: false,
      wallCeramic: true,
      ceilingType: 'tiles_60x60',
    };
  }
  if (nextType === 'corridor') {
    return {
      ...base,
      floorGrinding: true,
      floorCeramic: false,
      floorTiles: false,
      floorGranite: false,
      skirtingEnabled: true,
      skirtingMode: 'auto',
      wallPaint: true,
      wallCeramic: false,
      ceilingType: 'tiles_60x60',
    };
  }
  if (nextType === 'staircase') {
    return {
      ...base,
      floorGrinding: false,
      floorCeramic: false,
      floorTiles: false,
      floorGranite: false,
      skirtingEnabled: false,
      stairSkirtingEnabled: true,
      stairSkirtingMode: 'auto',
      wallPaint: true,
      wallCeramic: false,
      ceilingType: 'paint',
      stairStepsCount: base.stairStepsCount || 18,
      stairStepLength: base.stairStepLength || 1.2,
    };
  }
  return {
    ...base,
    skirtingEnabled: base.skirtingEnabled ?? false,
  };
}

export function createNewSpace(name = 'فراغ جديد', spaceType: SpaceType = 'office_dorm'): Space {
  const blank: Space = {
    id: createId('sp'),
    name,
    spaceType,
    multiplier: 1,
    note: '',
    length: 0,
    width: 0,
    height: 3,
    subRooms: [],
    stairStepsCount: 0,
    stairStepLength: 0,
    landingLength: 0,
    landingWidth: 0,
    floorGrinding: false,
    floorCeramic: false,
    floorTiles: false,
    floorTileRepairPercent: 100,
    floorGranite: false,
    wallPaint: false,
    wallCeramic: false,
    wallFullPlaster: false,
    plasterRepairEnabled: false,
    plasterRepairMode: 'percent',
    plasterRepairPercent: 20,
    plasterRepairArea: 0,
    skirtingEnabled: resolveDefaultSkirtingEnabled(spaceType),
    skirtingMode: 'auto',
    skirtingLength: 0,
    marbleThresholdEnabled: true,
    marbleThresholdMode: 'auto',
    marbleThresholdLength: 0,
    stairSkirtingEnabled: spaceType === 'staircase',
    stairSkirtingMode: 'auto',
    stairSkirtingLength: 0,
    ceilingType: 'none',
    sinkLength: 0,
    doors: [
      {
        id: createId('dr'),
        type: 'wood',
        width: 1,
        height: 2,
        count: 1,
        hasIronGrille: false,
      },
    ],
    windows: [],
    block20: createEmptyMasonry(),
    block15: createEmptyMasonry(),
    block10: createEmptyMasonry(),
    demolition: createEmptyDemolition(),
    extraPlaster: 0,
    customItems: [],
  };
  return applySpaceTypePreset(blank, spaceType);
}

export function calculateSpace(space: Space): SpaceCalculationResult {
  const mult = Math.max(1, Math.floor(safeNum(space.multiplier)) || 1);
  const boq = createEmptyBOQ();

  // 1. Floor & Gross Wall Area
  const mainL = safeNum(space.length);
  const mainW = safeNum(space.width);
  const mainH = safeNum(space.height);

  let singleFloorArea = mainL * mainW;
  let singleMainWallArea = 2 * (mainL + mainW) * mainH;
  let singleSubRoomsWallArea = 0;

  if (isBathroomSpaceType(space.spaceType)) {
    const resolvedSubs = resolveEffectiveSubRooms(space.subRooms);
    let subFloorSum = 0;
    for (const sub of resolvedSubs) {
      subFloorSum += sub.floorArea;
      singleSubRoomsWallArea += sub.wallArea;
    }
    // Main room floor covers the whole bathroom hall; fallback to sub-rooms sum only if main L/W left 0
    if (singleFloorArea <= 0 && subFloorSum > 0) {
      singleFloorArea = subFloorSum;
    }
  }

  const singleGrossWallArea = singleMainWallArea + singleSubRoomsWallArea;

  // 2. Openings (Doors + Windows) & Auto-Deduction
  let singleDoorsArea = 0;
  let singleWindowsArea = 0;

  for (const d of space.doors) {
    const w = safeNum(d.width);
    const h = safeNum(d.height);
    const n = safeNum(d.count);
    const area = w * h * n;
    singleDoorsArea += area;

    switch (d.type) {
      case 'wood':
        boq.doorsWood += area * mult;
        break;
      case 'aluminum':
        boq.doorsAluminum += area * mult;
        break;
      case 'iron_single':
        boq.doorsIronSingle += area * 40 * mult;
        break;
      case 'iron_double':
        boq.doorsIronDouble += area * 40 * mult;
        break;
      case 'maint_single':
        boq.doorsMaintSingle += n * mult;
        break;
      case 'maint_double':
        boq.doorsMaintDouble += n * mult;
        break;
      case 'maint_aluminum':
        boq.doorsMaintAluminum += n * mult;
        break;
    }

    // حمايات أبواب (Door iron security grille: W * H * N * 16 kg)
    if (d.hasIronGrille) {
      boq.ironGrilles += area * 16 * mult;
    }
  }

  for (const win of space.windows) {
    const w = safeNum(win.width);
    const h = safeNum(win.height);
    const n = safeNum(win.count);
    const area = w * h * n;
    singleWindowsArea += area;

    switch (win.type) {
      case 'aluminum':
        boq.windowsAluminum += area * 1.3 * mult;
        break;
      case 'iron':
        boq.windowsIron += area * 16 * mult;
        break;
      case 'maint':
        boq.windowsMaint += n * mult;
        break;
      case 'maint_iron':
        boq.windowsMaintIron += area * mult;
        break;
    }

    if (win.hasIronGrille) {
      boq.ironGrilles += area * 16 * mult;
    }
    if (win.hasMarbleSill) {
      boq.marbleSills += 2 * (w + h) * n * mult;
    }
  }

  const singleOpeningsArea = singleDoorsArea + singleWindowsArea;
  const singleNetWallArea = Math.max(0, singleGrossWallArea - singleOpeningsArea);

  // 3. Floor Finishes, Skirting (نعلات), and Marble Thresholds (براطيش رخام)
  const mandatoryCeramic = isCeramicFloorMandatorySpaceType(space.spaceType);
  if (space.floorGrinding) {
    boq.floorGrinding += singleFloorArea * mult;
  }
  if (mandatoryCeramic) {
    // الحمامات والخلاءات والبوفيه أرضياتها دائماً تحت بند "سيراميك أرضيات" ولا تُحسب كبلاط
    const shouldCountCeramic =
      space.floorCeramic ||
      Boolean(space.floorTiles) ||
      (!space.floorGrinding && !space.floorGranite);
    if (shouldCountCeramic) {
      boq.floorCeramic += singleFloorArea * mult;
    }
  } else {
    if (space.floorCeramic) {
      boq.floorCeramic += singleFloorArea * mult;
    }
    if (space.floorTiles) {
      const repairPercent =
        space.floorGrinding
          ? Math.min(100, Math.max(0, space.floorTileRepairPercent ?? 100))
          : 100;
      boq.floorTiles += singleFloorArea * (repairPercent / 100) * mult;
    }
  }
  if (space.floorGranite) {
    boq.floorGranite += singleFloorArea * mult;
  }

  const isSkirtingOn =
    space.skirtingEnabled ?? resolveDefaultSkirtingEnabled(space.spaceType);
  if (isSkirtingOn) {
    const singleSkirting =
      space.skirtingMode === 'manual'
        ? safeNum(space.skirtingLength)
        : calcAutoSkirtingLength(space);
    boq.skirting += singleSkirting * mult;
  }

  const isThresholdOn = space.marbleThresholdEnabled ?? true;
  if (isThresholdOn) {
    const singleThreshold =
      space.marbleThresholdMode === 'manual'
        ? safeNum(space.marbleThresholdLength)
        : calcAutoMarbleThresholdLength(space);
    boq.marbleThresholds += singleThreshold * mult;
  }

  // 4. Ceilings
  switch (space.ceilingType) {
    case 'paint':
      boq.ceilingPaint += singleFloorArea * mult;
      break;
    case 'ceramic':
      boq.ceilingCeramic += singleFloorArea * mult;
      break;
    case 'tiles_60x60':
      boq.ceilingTiles60 += singleFloorArea * mult;
      break;
    case 'gypsum':
      boq.ceilingGypsum += singleFloorArea * mult;
      break;
    case 'gypsum_and_paint':
      boq.ceilingGypsum += singleFloorArea * mult;
      boq.ceilingPaint += singleFloorArea * mult;
      break;
  }

  // 5. Staircase Calculator & Stair Skirting (نعلات أدراج = عدد الدرجات × 2 × 0.3)
  if (space.spaceType === 'staircase') {
    const stepsCount = safeNum(space.stairStepsCount);
    const stepLen = safeNum(space.stairStepLength);
    // Formula: Steps Count * [ (L * 0.30) + (L * 0.15) ]
    const stepsArea = stepsCount * (stepLen * 0.3 + stepLen * 0.15);
    const landingArea = safeNum(space.landingLength) * safeNum(space.landingWidth);
    boq.stairSteps += stepsArea * mult;
    boq.stairLanding += landingArea * mult;

    if (space.stairSkirtingEnabled !== false) {
      const singleStairSkirting =
        space.stairSkirtingMode === 'manual'
          ? safeNum(space.stairSkirtingLength)
          : calcAutoStairSkirtingLength(space);
      boq.stairSkirting += singleStairSkirting * mult;
    }
  }

  // 6. Sink
  boq.sink += safeNum(space.sinkLength) * mult;

  // 7. Masonry & Automatic 2x Plaster / Ceramic Link
  const b20 = calcMasonryArea(space.block20);
  const b15 = calcMasonryArea(space.block15);
  const b10 = calcMasonryArea(space.block10);
  const demo = calcMasonryArea(space.demolition);

  boq.block20 += b20 * mult;
  boq.block15 += b15 * mult;
  boq.block10 += b10 * mult;
  boq.demolition += demo * mult;

  let blockToPlaster = 0;
  let blockToCeramic = 0;

  if (space.block20.targetFinish === 'ceramic') blockToCeramic += b20;
  else blockToPlaster += b20;

  if (space.block15.targetFinish === 'ceramic') blockToCeramic += b15;
  else blockToPlaster += b15;

  if (space.block10.targetFinish === 'ceramic') blockToCeramic += b10;
  else blockToPlaster += b10;

  // 8. Walls & Plaster
  if (space.wallPaint) {
    boq.wallPaint += singleNetWallArea * mult;
  }
  const ceramicFromRoom = space.wallCeramic ? singleNetWallArea : 0;
  boq.wallCeramic += (ceramicFromRoom + blockToCeramic * 2) * mult;

  const plasterFromRoom = space.wallFullPlaster ? singleNetWallArea : 0;
  let plasterRepairSingle = 0;
  if (space.plasterRepairEnabled) {
    const mode = space.plasterRepairMode || 'percent';
    const repairPct = Math.min(100, Math.max(0, safeNum(space.plasterRepairPercent)));
    const repairManualArea = safeNum(space.plasterRepairArea);
    if (mode === 'percent' || mode === 'both') {
      plasterRepairSingle += singleNetWallArea * (repairPct / 100);
    }
    if (mode === 'area' || mode === 'both') {
      plasterRepairSingle += repairManualArea;
    }
  }
  const plasterExtra = safeNum(space.extraPlaster);
  boq.plaster +=
    (blockToPlaster * 2 + plasterFromRoom + plasterRepairSingle + plasterExtra) * mult;

  // 9. Custom Contingency Items
  for (const item of space.customItems) {
    const trimmed = item.name.trim();
    if (!trimmed) continue;
    const qty = calcCustomItemQty(item) * mult;
    if (qty > 0) {
      const k = customItemKey(trimmed, item.unit);
      boq.custom[k] = (boq.custom[k] || 0) + qty;
    }
  }

  return {
    singleFloorArea,
    singleMainWallArea,
    singleSubRoomsWallArea,
    singleGrossWallArea,
    singleOpeningsArea,
    singleDoorsArea,
    singleWindowsArea,
    singleNetWallArea,
    singleNewBlockArea: b20 + b15 + b10,
    multiplier: mult,
    boq,
  };
}

export function sumBOQs(list: BOQQuantities[]): BOQQuantities {
  const total = createEmptyBOQ();
  for (const q of list) {
    for (const col of STANDARD_BOQ_COLUMNS) {
      total[col.key] += q[col.key];
    }
    for (const [k, v] of Object.entries(q.custom)) {
      total.custom[k] = (total.custom[k] || 0) + v;
    }
  }
  return total;
}

export interface BlockGeneralWorksCalc {
  autoRoofArea: number;
  roofWaterproofing: number;
  roofTiles: number;
  tyroleanGross: number;
  exteriorOpeningsArea: number;
  tyroleanNet: number;
  boq: BOQQuantities;
}

export function calculateBlockGeneralWorks(block: Block): BlockGeneralWorksCalc {
  const gw = block.generalWorks;

  // Top floor auto roof area: last floor that contains spaces (or last floor)
  let topFloor = block.floors[block.floors.length - 1];
  for (let i = block.floors.length - 1; i >= 0; i--) {
    if (block.floors[i].spaces.length > 0) {
      topFloor = block.floors[i];
      break;
    }
  }

  let autoRoofArea = 0;
  if (topFloor) {
    for (const sp of topFloor.spaces) {
      const res = calculateSpace(sp);
      autoRoofArea += res.singleFloorArea * res.multiplier;
    }
  }

  // Sum exterior openings across all spaces in block (all windows + iron exterior doors)
  let exteriorOpeningsArea = 0;
  for (const floor of block.floors) {
    for (const sp of floor.spaces) {
      const mult = Math.max(1, Math.floor(safeNum(sp.multiplier)) || 1);
      for (const win of sp.windows) {
        exteriorOpeningsArea += safeNum(win.width) * safeNum(win.height) * safeNum(win.count) * mult;
      }
      for (const d of sp.doors) {
        if (d.type === 'iron_single' || d.type === 'iron_double') {
          exteriorOpeningsArea += safeNum(d.width) * safeNum(d.height) * safeNum(d.count) * mult;
        }
      }
    }
  }

  const roofWaterproofing =
    gw.roofWaterproofingMode === 'none'
      ? 0
      : gw.roofWaterproofingMode === 'auto'
      ? autoRoofArea
      : safeNum(gw.roofWaterproofingManual);
  const roofTiles = safeNum(gw.roofTilesArea);

  let tyroleanGross = 0;
  if (gw.tyroleanMode === 'facades') {
    for (const f of gw.facades) {
      tyroleanGross += safeNum(f.length) * safeNum(f.height);
    }
  } else {
    tyroleanGross = safeNum(gw.perimeterLength) * safeNum(gw.totalFloorsHeight);
  }

  const tyroleanNet = gw.deductExteriorOpenings
    ? Math.max(0, tyroleanGross - exteriorOpeningsArea)
    : tyroleanGross;

  const boq = createEmptyBOQ();
  const selectedRoofOption = getRoofWaterproofingOption(gw.roofWaterproofingType);
  if (roofWaterproofing > 0) {
    if (selectedRoofOption) {
      boq[selectedRoofOption.boqKey] = roofWaterproofing;
    } else {
      boq.roofWaterproofing = roofWaterproofing;
    }
  }
  boq.roofTiles = roofTiles;
  boq.tyrolean = tyroleanNet;

  for (const item of gw.customItems) {
    const trimmed = item.name.trim();
    if (!trimmed) continue;
    const qty = calcCustomItemQty(item);
    if (qty > 0) {
      const k = customItemKey(trimmed, item.unit);
      boq.custom[k] = (boq.custom[k] || 0) + qty;
    }
  }

  return {
    autoRoofArea,
    roofWaterproofing,
    roofTiles,
    tyroleanGross,
    exteriorOpeningsArea,
    tyroleanNet,
    boq,
  };
}

export interface BlockSummary {
  totalSpacesCount: number;
  totalEffectiveRooms: number;
  totalFloorArea: number;
  generalWorks: BlockGeneralWorksCalc;
  boq: BOQQuantities;
}

export function calculateBlockSummary(block: Block): BlockSummary {
  const spaceBOQs: BOQQuantities[] = [];
  let totalSpacesCount = 0;
  let totalEffectiveRooms = 0;
  let totalFloorArea = 0;

  for (const floor of block.floors) {
    for (const sp of floor.spaces) {
      totalSpacesCount += 1;
      const calc = calculateSpace(sp);
      totalEffectiveRooms += calc.multiplier;
      totalFloorArea += calc.singleFloorArea * calc.multiplier;
      spaceBOQs.push(calc.boq);
    }
  }

  const generalWorks = calculateBlockGeneralWorks(block);
  const boq = sumBOQs([...spaceBOQs, generalWorks.boq]);

  return {
    totalSpacesCount,
    totalEffectiveRooms,
    totalFloorArea,
    generalWorks,
    boq,
  };
}

export function calculateProjectBOQ(project: Project): BOQQuantities {
  return sumBOQs(project.blocks.map((b) => calculateBlockSummary(b).boq));
}

export function collectProjectCustomColumns(project: Project): CustomColumnMeta[] {
  const map = new Map<string, CustomColumnMeta>();
  const register = (items: CustomItem[]) => {
    for (const item of items) {
      const trimmed = item.name.trim();
      if (!trimmed) continue;
      const key = customItemKey(trimmed, item.unit);
      if (!map.has(key)) {
        map.set(key, { key, name: trimmed, unit: item.unit });
      }
    }
  };

  for (const block of project.blocks) {
    register(block.generalWorks.customItems);
    for (const floor of block.floors) {
      for (const sp of floor.spaces) {
        register(sp.customItems);
      }
    }
  }

  return Array.from(map.values());
}

export function calculateBOQCost(
  boq: BOQQuantities,
  unitPrices: Record<string, number>,
  customCols: CustomColumnMeta[]
): number {
  let total = 0;
  for (const col of STANDARD_BOQ_COLUMNS) {
    const qty = boq[col.key];
    const price = safeNum(unitPrices[col.key]);
    total += qty * price;
  }
  for (const c of customCols) {
    const qty = boq.custom[c.key] || 0;
    const price = safeNum(unitPrices[c.key]);
    total += qty * price;
  }
  return total;
}

export function getEffectiveUnitPrices(
  project: Project,
  priceRegistry?: MasterPriceRegistry
): Record<string, number> {
  const base: Record<string, number> = { ...(priceRegistry?.unitPrices || {}) };
  for (const [k, v] of Object.entries(project.unitPrices || {})) {
    if (typeof v === 'number' && Number.isFinite(v)) {
      base[k] = v;
    }
  }
  return base;
}

export function buildBlockWorksDescription(
  boq: BOQQuantities,
  customCols: CustomColumnMeta[]
): string {
  const works: string[] = [];

  if (boq.demolition > 0) works.push('هدم بلوك');
  if (boq.block20 > 0 || boq.block15 > 0 || boq.block10 > 0) {
    const types: string[] = [];
    if (boq.block20 > 0) types.push('20');
    if (boq.block15 > 0) types.push('15');
    if (boq.block10 > 0) types.push('10');
    works.push(`بناء بلوك (${types.join(' / ')})`);
  }
  if (boq.plaster > 0) works.push('طينة');
  if (boq.wallPaint > 0) works.push('دهان جدران');
  if (boq.ceilingPaint > 0) works.push('دهان أسقف');

  const doorSupplyTypes: string[] = [];
  if (boq.doorsWood > 0) doorSupplyTypes.push('خشب');
  if (boq.doorsAluminum > 0) doorSupplyTypes.push('ألمنيوم');
  if (boq.doorsIronSingle > 0 || boq.doorsIronDouble > 0) doorSupplyTypes.push('حديد');
  if (doorSupplyTypes.length > 0) {
    works.push(`توريد أبواب (${doorSupplyTypes.join(' / ')})`);
  }

  const doorMaintTypes: string[] = [];
  if (boq.doorsMaintSingle > 0 || boq.doorsMaintDouble > 0) doorMaintTypes.push('حديد');
  if (boq.doorsMaintAluminum > 0) doorMaintTypes.push('ألمنيوم');
  if (doorMaintTypes.length > 0) {
    works.push(`صيانة أبواب (${doorMaintTypes.join(' / ')})`);
  }

  const windowSupplyTypes: string[] = [];
  if (boq.windowsAluminum > 0) windowSupplyTypes.push('ألمنيوم');
  if (boq.windowsIron > 0) windowSupplyTypes.push('حديد');
  if (windowSupplyTypes.length > 0) {
    works.push(`توريد نوافذ (${windowSupplyTypes.join(' / ')})`);
  }

  if (boq.windowsMaint > 0 || boq.windowsMaintIron > 0) {
    works.push('صيانة نوافذ');
  }

  if (boq.ironGrilles > 0) works.push('توريد حمايات');
  if (boq.marbleSills > 0) works.push('ملابن رخام');
  if (boq.marbleThresholds > 0) works.push('براطيش رخام');
  if (boq.floorGrinding > 0) works.push('جلي أرضيات');
  if (boq.floorCeramic > 0) works.push('سيراميك أرضيات');
  if (boq.floorTiles > 0) works.push('توريد بلاط');
  if (boq.floorGranite > 0) works.push('توريد غرانيت');
  if (boq.skirting > 0) works.push('نعلات');
  if (boq.wallCeramic > 0) works.push('توريد سيراميك جدران');
  if (boq.ceilingCeramic > 0) works.push('سيراميك أسقف');
  if (boq.ceilingTiles60 > 0) works.push('بلاطات جيبسن بورد 60*60');
  if (boq.ceilingGypsum > 0) works.push('جيبسن بورد');
  if (boq.sink > 0) works.push('توريد وتركيب مجلى');
  if (boq.stairSteps > 0 || boq.stairLanding > 0) works.push('تأهيل بيت الدرج');
  if (boq.stairSkirting > 0) works.push('نعلات أدراج');
  if (boq.roofWaterproofing > 0) works.push('عزل أسطح');
  for (const opt of ROOF_WATERPROOFING_OPTIONS) {
    if (boq[opt.boqKey] > 0) {
      works.push(opt.label);
    }
  }
  if (boq.roofTiles > 0) works.push('قرميد');
  if (boq.tyrolean > 0) works.push('رشة تيرولية');

  for (const col of customCols) {
    if ((boq.custom[col.key] || 0) > 0) {
      works.push(col.name);
    }
  }

  if (works.length === 0) {
    return 'تم التأهيل بالكامل يتضمن ما يلي : لم يتم تسجيل أعمال بعد.';
  }
  return `تم التأهيل بالكامل يتضمن ما يلي : ${works.join(' - ')}`;
}

export interface BlockCostSummary {
  floorsCount: number;
  singleFloorArea: number;
  totalFloorArea: number;
  totalCost: number;
  costPerSqm: number;
  worksDescription: string;
  summary: BlockSummary;
}

export function calculateBlockCostSummary(
  block: Block,
  unitPrices: Record<string, number>,
  customCols: CustomColumnMeta[]
): BlockCostSummary {
  const summary = calculateBlockSummary(block);
  const floorsCount = Math.max(1, block.floors.length);
  const totalFloorArea = round2(summary.totalFloorArea);
  const singleFloorArea = floorsCount > 0 ? round2(totalFloorArea / floorsCount) : 0;
  const totalCost = round2(calculateBOQCost(summary.boq, unitPrices, customCols));
  const costPerSqm = totalFloorArea > 0 ? round2(totalCost / totalFloorArea) : 0;
  const worksDescription = buildBlockWorksDescription(summary.boq, customCols);

  return {
    floorsCount,
    singleFloorArea,
    totalFloorArea,
    totalCost,
    costPerSqm,
    worksDescription,
    summary,
  };
}
