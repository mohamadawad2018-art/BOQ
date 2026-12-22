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
  PlasterRepairEntry,
  PrefabSupplySelection,
  Project,
  RoofWaterproofingType,
  Space,
  SpaceCalculationResult,
  SpaceDimensionSnapshot,
  SpaceType,
  SubRoom,
} from '../types/boq';
import {
  CAD_CONCRETE_COLUMNS_KEY,
  CAD_CONCRETE_COLUMNS_NAME,
  CAD_CONCRETE_COLUMNS_UNIT,
  computeCadFloorQuantities,
  isCadPlanActiveInBoq,
} from './cadBoq';
import {
  computeAutoLayoutBoqDetails,
  getPlacedSpaceRatioMap,
  isAutoLayoutActiveInBoq,
} from './wallMergeEngine';
import {
  DEFAULT_FALSE_CEILING_DROP_M,
  DEFAULT_SUB_WALL_HEIGHT_M,
  getRoomMetrics,
  getSpaceWallPerimeter,
  parseSidesExpression,
  resolveOpeningWallZone,
  type RoomMetrics,
} from './roomMetrics';

export {
  DEFAULT_FALSE_CEILING_DROP_M,
  DEFAULT_SUB_WALL_HEIGHT_M,
  getRoomMetrics,
  getSpaceWallPerimeter,
  parseSidesExpression,
  resolveOpeningWallZone,
  type RoomMetrics,
};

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

export type PrefabSupplyCategory =
  | 'dorms'
  | 'sanitary'
  | 'panels_zinc'
  | 'guardhouses';

export type PrefabSupplyBOQKey =
  | 'prefabDorm54x54'
  | 'prefabDorm39x39'
  | 'prefabDorm595x365'
  | 'prefabDormBuffetToilet595x365'
  | 'prefabDormFull53x38'
  | 'prefabDorm44x34'
  | 'prefabDorm25x28'
  | 'prefabRoom23x23'
  | 'prefabRoom3x3'
  | 'prefabSanitaryToiletBath25x25'
  | 'prefabSanitary2t2b35x28'
  | 'prefabSanitary3t1b35x28'
  | 'prefabSanitary4t35x28'
  | 'prefabSanitary2b'
  | 'prefabSanitary4b'
  | 'prefabBuffet25x25'
  | 'prefabWudu33x55'
  | 'prefabSandwichDorm33x55'
  | 'prefabSandwichSanitary36x215'
  | 'prefabZincSanitary5t31x31'
  | 'prefabGuard185x185'
  | 'prefabGuard174x174'
  | 'prefabGuard155x155'
  | 'prefabGuard155x13';

export interface PrefabSupplyOption {
  id: PrefabSupplyBOQKey;
  boqKey: PrefabSupplyBOQKey;
  label: string;
  category: PrefabSupplyCategory;
  spaceType: 'prefab_dorm' | 'prefab_bathrooms';
  length: number;
  width: number;
  unit: 'عدد';
  defaultPrice: number;
}

export const PREFAB_SUPPLY_CATEGORY_LABELS: Record<PrefabSupplyCategory, string> = {
  dorms: 'غرف ومهاجع',
  sanitary: 'صحية وبوفيه وموضئ',
  panels_zinc: 'ساندوش بانل وتوتياء',
  guardhouses: 'محارس',
};

export const PREFAB_SUPPLY_OPTIONS: PrefabSupplyOption[] = [
  {
    id: 'prefabDorm54x54',
    boqKey: 'prefabDorm54x54',
    label: 'غرفة مهجع بأبعاد 5.4×5.4',
    category: 'dorms',
    spaceType: 'prefab_dorm',
    length: 5.4,
    width: 5.4,
    unit: 'عدد',
    defaultPrice: 4260,
  },
  {
    id: 'prefabDorm39x39',
    boqKey: 'prefabDorm39x39',
    label: 'غرفة مهجع بأبعاد 3.9×3.9',
    category: 'dorms',
    spaceType: 'prefab_dorm',
    length: 3.9,
    width: 3.9,
    unit: 'عدد',
    defaultPrice: 3625,
  },
  {
    id: 'prefabDorm595x365',
    boqKey: 'prefabDorm595x365',
    label: 'غرفة مهجع بأبعاد 5.95×3.65',
    category: 'dorms',
    spaceType: 'prefab_dorm',
    length: 5.95,
    width: 3.65,
    unit: 'عدد',
    defaultPrice: 4350,
  },
  {
    id: 'prefabDormBuffetToilet595x365',
    boqKey: 'prefabDormBuffetToilet595x365',
    label: 'غرفة مهجع مع بوفيه وخلاء بأبعاد 5.95×3.65',
    category: 'dorms',
    spaceType: 'prefab_dorm',
    length: 5.95,
    width: 3.65,
    unit: 'عدد',
    defaultPrice: 5800,
  },
  {
    id: 'prefabDormFull53x38',
    boqKey: 'prefabDormFull53x38',
    label: 'غرفة مهجع مع بوفيه وخلاء وحمام بأبعاد 5.3×3.8',
    category: 'dorms',
    spaceType: 'prefab_dorm',
    length: 5.3,
    width: 3.8,
    unit: 'عدد',
    defaultPrice: 6400,
  },
  {
    id: 'prefabDorm44x34',
    boqKey: 'prefabDorm44x34',
    label: 'غرفة مهجع بأبعاد 4.4×3.4',
    category: 'dorms',
    spaceType: 'prefab_dorm',
    length: 4.4,
    width: 3.4,
    unit: 'عدد',
    defaultPrice: 3625,
  },
  {
    id: 'prefabDorm25x28',
    boqKey: 'prefabDorm25x28',
    label: 'غرفة مهجع بأبعاد 2.5×2.8',
    category: 'dorms',
    spaceType: 'prefab_dorm',
    length: 2.5,
    width: 2.8,
    unit: 'عدد',
    defaultPrice: 2500,
  },
  {
    id: 'prefabRoom23x23',
    boqKey: 'prefabRoom23x23',
    label: 'غرفة بأبعاد 2.3×2.3',
    category: 'dorms',
    spaceType: 'prefab_dorm',
    length: 2.3,
    width: 2.3,
    unit: 'عدد',
    defaultPrice: 1750,
  },
  {
    id: 'prefabRoom3x3',
    boqKey: 'prefabRoom3x3',
    label: 'غرفة بأبعاد 3×3',
    category: 'dorms',
    spaceType: 'prefab_dorm',
    length: 3,
    width: 3,
    unit: 'عدد',
    defaultPrice: 2750,
  },
  {
    id: 'prefabSanitaryToiletBath25x25',
    boqKey: 'prefabSanitaryToiletBath25x25',
    label: 'صحية خلاء وحمام بأبعاد 2.5×2.5',
    category: 'sanitary',
    spaceType: 'prefab_bathrooms',
    length: 2.5,
    width: 2.5,
    unit: 'عدد',
    defaultPrice: 3250,
  },
  {
    id: 'prefabSanitary2t2b35x28',
    boqKey: 'prefabSanitary2t2b35x28',
    label: 'صحية خلاء عدد 2 وحمام عدد 2 بأبعاد 3.5×2.8',
    category: 'sanitary',
    spaceType: 'prefab_bathrooms',
    length: 3.5,
    width: 2.8,
    unit: 'عدد',
    defaultPrice: 4000,
  },
  {
    id: 'prefabSanitary3t1b35x28',
    boqKey: 'prefabSanitary3t1b35x28',
    label: 'صحية خلاء عدد 3 وحمام عدد 1 بأبعاد 3.5×2.8',
    category: 'sanitary',
    spaceType: 'prefab_bathrooms',
    length: 3.5,
    width: 2.8,
    unit: 'عدد',
    defaultPrice: 4000,
  },
  {
    id: 'prefabSanitary4t35x28',
    boqKey: 'prefabSanitary4t35x28',
    label: 'صحية خلاء عدد 4 بأبعاد 3.5×2.8',
    category: 'sanitary',
    spaceType: 'prefab_bathrooms',
    length: 3.5,
    width: 2.8,
    unit: 'عدد',
    defaultPrice: 4000,
  },
  {
    id: 'prefabSanitary2b',
    boqKey: 'prefabSanitary2b',
    label: 'صحية حمام عدد 2',
    category: 'sanitary',
    spaceType: 'prefab_bathrooms',
    length: 0,
    width: 0,
    unit: 'عدد',
    defaultPrice: 3250,
  },
  {
    id: 'prefabSanitary4b',
    boqKey: 'prefabSanitary4b',
    label: 'صحية حمام عدد 4',
    category: 'sanitary',
    spaceType: 'prefab_bathrooms',
    length: 0,
    width: 0,
    unit: 'عدد',
    defaultPrice: 4000,
  },
  {
    id: 'prefabBuffet25x25',
    boqKey: 'prefabBuffet25x25',
    label: 'بوفيه بأبعاد 2.5×2.5',
    category: 'sanitary',
    spaceType: 'prefab_dorm',
    length: 2.5,
    width: 2.5,
    unit: 'عدد',
    defaultPrice: 1750,
  },
  {
    id: 'prefabWudu33x55',
    boqKey: 'prefabWudu33x55',
    label: 'موضئ بأبعاد 3.3×5.5',
    category: 'sanitary',
    spaceType: 'prefab_bathrooms',
    length: 3.3,
    width: 5.5,
    unit: 'عدد',
    defaultPrice: 3900,
  },
  {
    id: 'prefabSandwichDorm33x55',
    boqKey: 'prefabSandwichDorm33x55',
    label: 'ساندوش بانل غرفة مهجع بأبعاد 3.3×5.5',
    category: 'panels_zinc',
    spaceType: 'prefab_dorm',
    length: 3.3,
    width: 5.5,
    unit: 'عدد',
    defaultPrice: 3835,
  },
  {
    id: 'prefabSandwichSanitary36x215',
    boqKey: 'prefabSandwichSanitary36x215',
    label: 'ساندوش بانل صحية بأبعاد 3.6×2.15',
    category: 'panels_zinc',
    spaceType: 'prefab_bathrooms',
    length: 3.6,
    width: 2.15,
    unit: 'عدد',
    defaultPrice: 3520,
  },
  {
    id: 'prefabZincSanitary5t31x31',
    boqKey: 'prefabZincSanitary5t31x31',
    label: 'توتياء صحية خلاء عدد 5 بأبعاد 3.1×3.1',
    category: 'panels_zinc',
    spaceType: 'prefab_bathrooms',
    length: 3.1,
    width: 3.1,
    unit: 'عدد',
    defaultPrice: 2000,
  },
  {
    id: 'prefabGuard185x185',
    boqKey: 'prefabGuard185x185',
    label: 'محرس بأبعاد 1.85×1.85',
    category: 'guardhouses',
    spaceType: 'prefab_dorm',
    length: 1.85,
    width: 1.85,
    unit: 'عدد',
    defaultPrice: 825,
  },
  {
    id: 'prefabGuard174x174',
    boqKey: 'prefabGuard174x174',
    label: 'محرس بأبعاد 1.74×1.74',
    category: 'guardhouses',
    spaceType: 'prefab_dorm',
    length: 1.74,
    width: 1.74,
    unit: 'عدد',
    defaultPrice: 650,
  },
  {
    id: 'prefabGuard155x155',
    boqKey: 'prefabGuard155x155',
    label: 'محرس بأبعاد 1.55×1.55',
    category: 'guardhouses',
    spaceType: 'prefab_dorm',
    length: 1.55,
    width: 1.55,
    unit: 'عدد',
    defaultPrice: 615,
  },
  {
    id: 'prefabGuard155x13',
    boqKey: 'prefabGuard155x13',
    label: 'محرس بأبعاد 1.55×1.3',
    category: 'guardhouses',
    spaceType: 'prefab_dorm',
    length: 1.55,
    width: 1.3,
    unit: 'عدد',
    defaultPrice: 615,
  },
];

export function getPrefabSupplyOption(id?: string): PrefabSupplyOption | undefined {
  if (!id) return undefined;
  return PREFAB_SUPPLY_OPTIONS.find((opt) => opt.id === id);
}

export function getSpacePrefabSelections(space: Space): PrefabSupplySelection[] {
  if (Array.isArray(space.prefabSelections) && space.prefabSelections.length > 0) {
    return space.prefabSelections
      .filter((sel) => Boolean(getPrefabSupplyOption(sel.optionId)) && safeNum(sel.count) > 0)
      .map((sel) => ({
        optionId: sel.optionId,
        count: Math.max(0, Math.floor(safeNum(sel.count))),
        transportCost: safeNum(sel.transportCost),
      }));
  }
  if (space.prefabOptionId && getPrefabSupplyOption(space.prefabOptionId)) {
    return [
      {
        optionId: space.prefabOptionId,
        count: 1,
        transportCost: safeNum(space.prefabTransportCost),
      },
    ];
  }
  return [];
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
  { key: 'ceilingPlaster', label: 'طينة أسقف', unit: 'م²', category: 'الجدران والأسقف' },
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
  { key: 'windowIronGrilles', label: 'حمايات حديد للنوافذ', unit: 'كغ', category: 'الشبابيك والحمايات' },
  { key: 'windowIronGrillesMaint', label: 'صيانة حمايات حديد', unit: 'م²', category: 'الشبابيك والحمايات' },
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
  ...PREFAB_SUPPLY_OPTIONS.map((opt) => ({
    key: opt.boqKey,
    label: opt.label,
    unit: opt.unit,
    category: 'توريد مسبق الصنع',
  })),
  { key: 'prefabTransport', label: 'أجور نقل مسبق الصنع', unit: 'دولار', category: 'توريد مسبق الصنع' },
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
    label: 'مسبق صنع',
    shortDesc: 'اختيار وحدة أو عدة وحدات مسبق صنع مع العدد وأجور النقل، أو التأهيل اليدوي',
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
    shortDesc: 'دهان جدران (3 أضلاع) + دهان أسقف، بدون أبواب أو نوافذ تلقائية',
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
  iron_grille: { label: 'حمايات حديد للنوافذ (×16)', unit: 'كغ' },
  maint_iron_grille: { label: 'صيانة حمايات حديد (م²)', unit: 'م²' },
};

export const CEILING_TYPE_LABELS: Record<string, string> = {
  none: 'بدون سقف',
  paint: 'دهان أسقف',
  plaster: 'طينة أسقف',
  plaster_and_paint: 'طينة ودهان أسقف',
  ceramic: 'سيراميك أسقف',
  tiles_60x60: 'بلاطات 60*60',
  gypsum: 'جبسن بورد',
  gypsum_and_paint: 'جبسن بورد ودهان',
};

export const CUSTOM_UNITS: CustomItemUnit[] = ['م²', 'م.ط', 'كغ', 'عدد', 'م³', 'مقطوعية'];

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
    ceilingPlaster: 0,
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
    windowIronGrilles: 0,
    windowIronGrillesMaint: 0,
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
    prefabDorm54x54: 0,
    prefabDorm39x39: 0,
    prefabDorm595x365: 0,
    prefabDormBuffetToilet595x365: 0,
    prefabDormFull53x38: 0,
    prefabDorm44x34: 0,
    prefabDorm25x28: 0,
    prefabRoom23x23: 0,
    prefabRoom3x3: 0,
    prefabSanitaryToiletBath25x25: 0,
    prefabSanitary2t2b35x28: 0,
    prefabSanitary3t1b35x28: 0,
    prefabSanitary4t35x28: 0,
    prefabSanitary2b: 0,
    prefabSanitary4b: 0,
    prefabBuffet25x25: 0,
    prefabWudu33x55: 0,
    prefabSandwichDorm33x55: 0,
    prefabSandwichSanitary36x215: 0,
    prefabZincSanitary5t31x31: 0,
    prefabGuard185x185: 0,
    prefabGuard174x174: 0,
    prefabGuard155x155: 0,
    prefabGuard155x13: 0,
    prefabTransport: 0,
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

export function calcMasonryArea(entry?: MasonryEntry | DemolitionEntry | null): number {
  if (!entry) return 0;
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
    id: createId('mw'),
    mode: 'dims',
    directArea: 0,
    length: 0,
    height: 0,
    targetFinish: 'plaster',
    plasterEnabled: true,
  };
}

export function getMasonryWalls(
  space: Space,
  field: 'block20' | 'block15' | 'block10'
): MasonryEntry[] {
  const listKey =
    field === 'block20' ? 'block20Walls' : field === 'block15' ? 'block15Walls' : 'block10Walls';
  const list = space[listKey];
  if (Array.isArray(list) && list.length > 0) {
    return list;
  }
  return [space[field] || createEmptyMasonry()];
}

export function calcPlasterRepairEntryArea(
  entry: PlasterRepairEntry,
  singleNetWallArea: number
): number {
  const pctArea =
    singleNetWallArea * (Math.min(100, Math.max(0, safeNum(entry.percent))) / 100);
  const dimsArea = safeNum(entry.length) * safeNum(entry.height);
  if (entry.mode === 'percent') return pctArea;
  if (entry.mode === 'dims') return dimsArea;
  if (entry.mode === 'both') return pctArea + dimsArea;
  return safeNum(entry.directArea);
}

export function getEffectivePlasterRepairSingleArea(
  space: Space,
  singleNetWallArea: number
): number {
  if (!space.plasterRepairEnabled) return 0;
  if (Array.isArray(space.plasterRepairEntries) && space.plasterRepairEntries.length > 0) {
    let total = 0;
    for (const e of space.plasterRepairEntries) {
      total += calcPlasterRepairEntryArea(e, singleNetWallArea);
    }
    return total;
  }
  const mode = space.plasterRepairMode || 'percent';
  const repairPct = Math.min(100, Math.max(0, safeNum(space.plasterRepairPercent)));
  const repairManualArea = safeNum(space.plasterRepairArea);
  let total = 0;
  if (mode === 'percent' || mode === 'both') {
    total += singleNetWallArea * (repairPct / 100);
  }
  if (mode === 'area' || mode === 'both') {
    total += repairManualArea;
  }
  return total;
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
  if (space.measurementMode === 'area_perimeter') {
    return getRoomMetrics(space).mainPerimeterM;
  }
  return getSpaceWallPerimeter(space.spaceType, safeNum(space.length), safeNum(space.width));
}

export function calcAutoMarbleThresholdLength(space: Space): number {
  if (isBathroomSpaceType(space.spaceType)) {
    return (Array.isArray(space.subRooms) ? space.subRooms.length : 0) * 0.8 + 1;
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
  const isPrefabType = nextType === 'prefab_dorm' || nextType === 'prefab_bathrooms';
  const base: Space = {
    ...space,
    spaceType: nextType,
    prefabOptionId: isPrefabType ? space.prefabOptionId : undefined,
    prefabSelections: isPrefabType ? space.prefabSelections : undefined,
    prefabTransportCost: isPrefabType ? space.prefabTransportCost : undefined,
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
      marbleThresholdEnabled: false,
      stairSkirtingEnabled: false,
      stairSkirtingMode: 'auto',
      wallPaint: true,
      wallCeramic: false,
      wallFullPlaster: false,
      ceilingType: 'paint',
      doors: isUntouchedDefaultWoodDoor(base.doors) ? [] : base.doors,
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
    marbleThresholdEnabled: spaceType !== 'staircase',
    marbleThresholdMode: 'auto',
    marbleThresholdLength: 0,
    stairSkirtingEnabled: false,
    stairSkirtingMode: 'auto',
    stairSkirtingLength: 0,
    ceilingType: 'none',
    sinkLength: 0,
    doors:
      spaceType === 'staircase'
        ? []
        : [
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

/** Returns the space dimensions overlaid with its preEditSnapshot when approvedVersion is 'before'. */
export function getEffectiveSpaceForCalc(space: Space): Space {
  if (space.approvedVersion === 'before' && space.preEditSnapshot) {
    const snap = space.preEditSnapshot;
    return {
      ...space,
      length: safeNum(snap.length),
      width: safeNum(snap.width),
      height: safeNum(snap.height),
      ...(snap.areaM2 !== undefined ? { areaM2: snap.areaM2 } : {}),
      ...(snap.mainPerimeterM !== undefined ? { mainPerimeterM: snap.mainPerimeterM } : {}),
      ...(snap.subPerimeterM !== undefined ? { subPerimeterM: snap.subPerimeterM } : {}),
      subRooms: Array.isArray(snap.subRooms) ? snap.subRooms : [],
    };
  }
  return space;
}

/** Evaluates space using the raw current ("after edit") values, ignoring approvedVersion. */
export function calculateSpaceCurrent(space: Space): SpaceCalculationResult {
  const withoutOverride: Space = { ...space, approvedVersion: 'after' };
  return calculateSpace(withoutOverride);
}

/** Evaluates space using its saved pre-edit snapshot values, if available. */
export function calculateSpaceBefore(space: Space): SpaceCalculationResult | null {
  if (!space.preEditSnapshot) return null;
  const beforeSpace: Space = { ...space, approvedVersion: 'before' };
  return calculateSpace(beforeSpace);
}

export function buildSpaceDimensionSnapshot(
  space: Space,
  source: 'survey' | 'manual' = 'survey'
): SpaceDimensionSnapshot {
  const res = calculateSpaceCurrent(space);
  return {
    capturedAt: new Date().toISOString(),
    source,
    length: safeNum(space.length),
    width: safeNum(space.width),
    height: safeNum(space.height),
    ...(space.areaM2 !== undefined ? { areaM2: space.areaM2 } : {}),
    ...(space.mainPerimeterM !== undefined ? { mainPerimeterM: space.mainPerimeterM } : {}),
    ...(space.subPerimeterM !== undefined ? { subPerimeterM: space.subPerimeterM } : {}),
    subRooms: Array.isArray(space.subRooms)
      ? space.subRooms.map((sr) => ({ ...sr }))
      : [],
    singleFloorArea: round2(res.singleFloorArea),
    singleNetWallArea: round2(res.singleNetWallArea),
  };
}

export function hasSpaceDimensionDiff(space: Space): boolean {
  const snap = space.preEditSnapshot;
  if (!snap) return false;
  if (Math.abs(safeNum(space.length) - safeNum(snap.length)) > 0.005) return true;
  if (Math.abs(safeNum(space.width) - safeNum(snap.width)) > 0.005) return true;
  if (Math.abs(safeNum(space.height) - safeNum(snap.height)) > 0.005) return true;
  if (
    snap.areaM2 !== undefined &&
    Math.abs(safeNum(space.areaM2) - safeNum(snap.areaM2)) > 0.005
  ) {
    return true;
  }
  const curSubs = Array.isArray(space.subRooms) ? space.subRooms : [];
  const snapSubs = Array.isArray(snap.subRooms) ? snap.subRooms : [];
  if (curSubs.length !== snapSubs.length) return true;
  for (let i = 0; i < curSubs.length; i++) {
    if (
      Math.abs(safeNum(curSubs[i].length) - safeNum(snapSubs[i].length)) > 0.005 ||
      Math.abs(safeNum(curSubs[i].width) - safeNum(snapSubs[i].width)) > 0.005 ||
      Math.abs(safeNum(curSubs[i].height) - safeNum(snapSubs[i].height)) > 0.005
    ) {
      return true;
    }
  }
  return false;
}

export function applySnapshotToSpace(space: Space): Space {
  const snap = space.preEditSnapshot;
  if (!snap) return space;
  return {
    ...space,
    length: safeNum(snap.length),
    width: safeNum(snap.width),
    height: safeNum(snap.height),
    ...(snap.areaM2 !== undefined ? { areaM2: snap.areaM2 } : {}),
    ...(snap.mainPerimeterM !== undefined ? { mainPerimeterM: snap.mainPerimeterM } : {}),
    ...(snap.subPerimeterM !== undefined ? { subPerimeterM: snap.subPerimeterM } : {}),
    subRooms: Array.isArray(snap.subRooms) ? snap.subRooms.map((sr) => ({ ...sr })) : [],
    approvedVersion: 'after',
  };
}

export function calculateSpace(rawSpace: Space): SpaceCalculationResult {
  const space = getEffectiveSpaceForCalc(rawSpace);
  const mult = Math.max(1, Math.floor(safeNum(space.multiplier)) || 1);
  const boq = createEmptyBOQ();

  const activePrefabSelections = getSpacePrefabSelections(space);
  const hasExplicitArraySelections =
    Array.isArray(space.prefabSelections) && space.prefabSelections.length > 0;
  let singleTransportTotal = hasExplicitArraySelections ? safeNum(space.prefabTransportCost) : 0;
  for (const sel of activePrefabSelections) {
    const opt = getPrefabSupplyOption(sel.optionId);
    const qty = Math.max(0, Math.floor(safeNum(sel.count)));
    if (opt && qty > 0) {
      boq[opt.boqKey] += qty * mult;
      singleTransportTotal += safeNum(sel.transportCost) * qty;
    }
  }
  if (!hasExplicitArraySelections && activePrefabSelections.length === 0) {
    singleTransportTotal += safeNum(space.prefabTransportCost);
  }
  const isPrefabSupply = activePrefabSelections.length > 0 || singleTransportTotal > 0;
  if (singleTransportTotal > 0) {
    boq.prefabTransport += singleTransportTotal * mult;
  }

  // 1. Floor & Gross Wall Area
  const metrics = getRoomMetrics(space);
  const mainL = safeNum(space.length);
  const mainW = safeNum(space.width);
  const mainH = safeNum(space.height);

  let singleFloorArea = mainL * mainW;
  let singleMainWallArea = getSpaceWallPerimeter(space.spaceType, mainL, mainW) * mainH;
  let singleSubRoomsWallArea = 0;

  if (metrics.isAreaPerimeter && !isPrefabSupply) {
    singleFloorArea = metrics.areaM2;
    singleMainWallArea = metrics.mainWallGross;
    singleSubRoomsWallArea = metrics.subWallGross;
  } else if (isPrefabSupply && activePrefabSelections.length > 0) {
    const singleSelCount = safeNum(activePrefabSelections[0].count);
    if (activePrefabSelections.length === 1 && singleSelCount === 1 && mainL > 0 && mainW > 0) {
      singleFloorArea = mainL * mainW;
    } else if (activePrefabSelections.length === 1 && mainL > 0 && mainW > 0) {
      singleFloorArea = mainL * mainW * singleSelCount;
    } else {
      singleFloorArea = activePrefabSelections.reduce((sum, sel) => {
        const opt = getPrefabSupplyOption(sel.optionId);
        return sum + (opt ? opt.length * opt.width * safeNum(sel.count) : 0);
      }, 0);
    }
  } else if (isBathroomSpaceType(space.spaceType)) {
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

  for (const d of space.doors || []) {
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

  for (const win of space.windows || []) {
    const w = safeNum(win.width);
    const h = safeNum(win.height);
    const n = safeNum(win.count);
    const area = w * h * n;

    // Standalone main item: حمايات حديد للنوافذ (does NOT deduct wall area)
    if (win.type === 'iron_grille') {
      const grilleArea =
        win.ironGrilleAreaM2 !== undefined ? safeNum(win.ironGrilleAreaM2) : area;
      boq.windowIronGrilles += grilleArea * 16 * mult;
      continue;
    }

    // Standalone main item: صيانة حمايات حديد (W * H * N ONLY — no ×16 kg, no wall deduction)
    if (win.type === 'maint_iron_grille') {
      boq.windowIronGrillesMaint += area * mult;
      continue;
    }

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

    const legacyStandaloneGrilleArea =
      win.type === 'aluminum' ? safeNum(win.ironGrilleAreaM2) : 0;
    if (legacyStandaloneGrilleArea > 0) {
      boq.windowIronGrilles += legacyStandaloneGrilleArea * 16 * mult;
    } else if (win.hasIronGrille) {
      boq.ironGrilles += area * 16 * mult;
    }
    if (win.hasMarbleSill) {
      boq.marbleSills += 2 * (w + h) * n * mult;
    }
  }

  const singleOpeningsArea = metrics.isAreaPerimeter
    ? metrics.totalWallDeduction
    : singleDoorsArea + singleWindowsArea;
  const singleNetWallArea = metrics.isAreaPerimeter
    ? metrics.totalWallNet
    : Math.max(0, singleGrossWallArea - singleOpeningsArea);

  // 3. Floor Finishes, Skirting (نعلات), and Marble Thresholds (براطيش رخام)
  const mandatoryCeramic = !isPrefabSupply && isCeramicFloorMandatorySpaceType(space.spaceType);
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
  const singleCeilingArea = metrics.isAreaPerimeter ? metrics.ceilingAreaM2 : singleFloorArea;
  switch (space.ceilingType) {
    case 'paint':
      boq.ceilingPaint += singleCeilingArea * mult;
      break;
    case 'plaster':
      boq.ceilingPlaster += singleCeilingArea * mult;
      break;
    case 'plaster_and_paint':
      boq.ceilingPlaster += singleCeilingArea * mult;
      boq.ceilingPaint += singleCeilingArea * mult;
      break;
    case 'ceramic':
      boq.ceilingCeramic += singleCeilingArea * mult;
      break;
    case 'tiles_60x60':
      boq.ceilingTiles60 += singleCeilingArea * mult;
      break;
    case 'gypsum':
      boq.ceilingGypsum += singleCeilingArea * mult;
      break;
    case 'gypsum_and_paint':
      boq.ceilingGypsum += singleCeilingArea * mult;
      boq.ceilingPaint += singleCeilingArea * mult;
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

  // 7. Masonry (supports multiple walls per thickness) & Automatic 2x Plaster / Ceramic Link
  let b20 = 0;
  let b15 = 0;
  let b10 = 0;
  let blockToPlaster = 0;
  let blockToCeramic = 0;

  for (const field of ['block20', 'block15', 'block10'] as const) {
    const walls = getMasonryWalls(space, field);
    for (const wall of walls) {
      const wArea = calcMasonryArea(wall);
      if (field === 'block20') b20 += wArea;
      else if (field === 'block15') b15 += wArea;
      else b10 += wArea;

      if (wall.plasterEnabled !== false) {
        if (wall.targetFinish === 'ceramic') blockToCeramic += wArea;
        else blockToPlaster += wArea;
      }
    }
  }
  const demo = calcMasonryArea(space.demolition);

  const subMasonry10 = metrics.isAreaPerimeter ? metrics.subMasonryAreaM2 : 0;

  boq.block20 += b20 * mult;
  boq.block15 += b15 * mult;
  boq.block10 += (b10 + subMasonry10) * mult;
  boq.demolition += demo * mult;

  // 8. Walls & Plaster
  const subAbovePaint = metrics.isAreaPerimeter ? metrics.subAboveNet : 0;
  const wallPaintSingle = (space.wallPaint ? singleNetWallArea : 0) + subAbovePaint;
  if (wallPaintSingle > 0) {
    boq.wallPaint += wallPaintSingle * mult;
  }
  const ceramicFromRoom = space.wallCeramic ? singleNetWallArea : 0;
  boq.wallCeramic += (ceramicFromRoom + blockToCeramic * 2) * mult;

  const plasterFromRoom = space.wallFullPlaster ? singleNetWallArea : 0;
  const subAbovePlaster =
    metrics.isAreaPerimeter && space.wallFullPlaster ? metrics.subAboveNet : 0;
  const aboveCeilPlaster =
    metrics.isAreaPerimeter && metrics.plasterAboveFalseCeiling
      ? metrics.aboveCeilingPlasterNet
      : 0;
  const plasterRepairSingle = getEffectivePlasterRepairSingleArea(space, singleNetWallArea);
  const plasterExtra = safeNum(space.extraPlaster);
  boq.plaster +=
    (blockToPlaster * 2 +
      plasterFromRoom +
      subAbovePlaster +
      aboveCeilPlaster +
      plasterRepairSingle +
      plasterExtra) *
    mult;

  // 9. Custom Contingency Items
  for (const item of space.customItems || []) {
    const trimmed = (item.name || '').trim();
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
    singleNewBlockArea: b20 + b15 + b10 + subMasonry10,
    multiplier: mult,
    boq,
    metrics,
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
  const gw = block.generalWorks || ({} as Block['generalWorks']);
  const floors = Array.isArray(block.floors) ? block.floors : [];

  // Top floor auto roof area: last floor that contains spaces (or last floor)
  let topFloor = floors[floors.length - 1];
  for (let i = floors.length - 1; i >= 0; i--) {
    if ((floors[i].spaces || []).length > 0) {
      topFloor = floors[i];
      break;
    }
  }

  let autoRoofArea = 0;
  if (topFloor) {
    for (const sp of topFloor.spaces || []) {
      const res = calculateSpace(sp);
      autoRoofArea += res.singleFloorArea * res.multiplier;
    }
  }

  // Sum exterior openings across all spaces in block (all windows + iron exterior doors)
  let exteriorOpeningsArea = 0;
  for (const floor of floors) {
    for (const sp of floor.spaces || []) {
      const mult = Math.max(1, Math.floor(safeNum(sp.multiplier)) || 1);
      for (const win of sp.windows || []) {
        if (win.type === 'iron_grille' || win.type === 'maint_iron_grille') continue;
        exteriorOpeningsArea += safeNum(win.width) * safeNum(win.height) * safeNum(win.count) * mult;
      }
      for (const d of sp.doors || []) {
        if (d.type === 'iron_single' || d.type === 'iron_double') {
          exteriorOpeningsArea += safeNum(d.width) * safeNum(d.height) * safeNum(d.count) * mult;
        }
      }
    }
  }

  const roofWaterproofing =
    gw.roofWaterproofingMode === 'none' || !gw.roofWaterproofingMode
      ? 0
      : gw.roofWaterproofingMode === 'auto'
      ? autoRoofArea
      : safeNum(gw.roofWaterproofingManual);
  const roofTiles = safeNum(gw.roofTilesArea);

  let tyroleanGross = 0;
  if (gw.tyroleanMode === 'facades') {
    for (const f of gw.facades || []) {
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

  for (const item of gw.customItems || []) {
    const trimmed = (item.name || '').trim();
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
    const autoActive = isAutoLayoutActiveInBoq(floor);
    const autoDetails = autoActive ? computeAutoLayoutBoqDetails(block.name, floor) : null;
    const placedRatios = autoDetails ? getPlacedSpaceRatioMap(autoDetails.solved) : null;

    for (const sp of floor.spaces) {
      totalSpacesCount += 1;
      const calc = calculateSpace(sp);
      totalEffectiveRooms += calc.multiplier;
      totalFloorArea += calc.singleFloorArea * calc.multiplier;

      const placedRatio = placedRatios?.get(sp.id) ?? 0;
      if (placedRatio > 0 && (calc.boq.block10 > 0 || calc.boq.block15 > 0 || calc.boq.block20 > 0)) {
        const keepRatio = Math.max(0, 1 - placedRatio);
        spaceBOQs.push({
          ...calc.boq,
          block10: calc.boq.block10 * keepRatio,
          block15: calc.boq.block15 * keepRatio,
          block20: calc.boq.block20 * keepRatio,
        });
      } else {
        spaceBOQs.push(calc.boq);
      }
    }

    if (autoDetails) {
      const autoBoq = createEmptyBOQ();
      autoBoq.block10 = autoDetails.block10;
      autoBoq.block15 = autoDetails.block15;
      autoBoq.block20 = autoDetails.block20;
      for (const cb of autoDetails.customBlocks) {
        if (cb.qty > 0) {
          autoBoq.custom[cb.key] = (autoBoq.custom[cb.key] || 0) + cb.qty;
        }
      }
      spaceBOQs.push(autoBoq);
    } else if (isCadPlanActiveInBoq(floor)) {
      const cad = computeCadFloorQuantities(block.name, floor);
      const cadBoq = createEmptyBOQ();
      cadBoq.block10 = cad.block10;
      cadBoq.block15 = cad.block15;
      cadBoq.block20 = cad.block20;
      cadBoq.plaster = cad.plaster;
      cadBoq.wallPaint = cad.wallPaint;
      cadBoq.windowsAluminum = cad.windowsAluminum;
      cadBoq.windowsIron = cad.windowsIron;
      cadBoq.doorsWood = cad.doorsWood;
      cadBoq.doorsAluminum = cad.doorsAluminum;
      cadBoq.doorsIronSingle = cad.doorsIronSingle;
      cadBoq.doorsIronDouble = cad.doorsIronDouble;
      if (cad.concreteColumnsM3 > 0) {
        cadBoq.custom[CAD_CONCRETE_COLUMNS_KEY] = cad.concreteColumnsM3;
      }
      spaceBOQs.push(cadBoq);
      // Avoid double-counting floor area when the floor also has manual survey spaces
      if (floor.spaces.length === 0 && cad.totalRoomArea > 0) {
        totalFloorArea += cad.totalRoomArea;
        totalSpacesCount += cad.roomCount;
        totalEffectiveRooms += cad.roomCount;
      }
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

export function calcQuickMeasureElementQty(
  calcMethod: import('../types/boq').QuickMeasureCalcMethod,
  el: import('../types/boq').QuickMeasureElement
): number {
  const factor = safeNum(el.conversionFactor) > 0 ? safeNum(el.conversionFactor) : 1;
  const ded = safeNum(el.deductionArea);
  const waste = Math.max(0, safeNum(el.wastePercent));

  if (el.calcMode === 'direct') {
    const base = safeNum(el.directQty) * factor;
    const afterDed = Math.max(0, base - ded);
    return afterDed * (1 + waste / 100);
  }

  const l = safeNum(el.length);
  const w = safeNum(el.width);
  const h = safeNum(el.height);
  const c = safeNum(el.count);

  let raw = 0;
  switch (calcMethod) {
    case 'area_wh':
      raw = l * w * c * factor;
      break;
    case 'area_lw':
      raw = l * w * c * factor;
      break;
    case 'perimeter_wall':
      if (el.wallSubMode === 'single_wall') {
        raw = l * h * c * factor;
      } else {
        raw = 2 * (l + w) * h * c * factor;
      }
      break;
    case 'iron_weight':
      raw = l * w * c * factor;
      break;
    case 'linear':
      raw = l * c * factor;
      break;
    case 'perimeter_linear':
      raw = 2 * (l + w) * c * factor;
      break;
    case 'stair_steps':
      raw = c * (l * 0.3 + l * 0.15) * factor;
      break;
    case 'stair_skirting':
      raw = c * 2 * 0.3 * factor;
      break;
    case 'count':
      raw = c * factor;
      break;
    case 'volume':
      raw = l * w * h * c * factor;
      break;
    case 'direct':
    default:
      raw = safeNum(el.directQty) * factor;
      break;
  }

  const afterDed = Math.max(0, raw - ded);
  return afterDed * (1 + waste / 100);
}

export function calculateQuickMeasureBOQ(project: Project): BOQQuantities {
  const boq = createEmptyBOQ();
  const items = project.quickMeasureItems || [];
  const standardKeys = new Set<string>(STANDARD_BOQ_COLUMNS.map((c) => c.key as string));

  for (const item of items) {
    let total = 0;
    for (const el of item.elements) {
      total += calcQuickMeasureElementQty(item.calcMethod, el);
    }
    if (total <= 0) continue;
    if (standardKeys.has(item.boqKey)) {
      const k = item.boqKey as keyof Omit<BOQQuantities, 'custom'>;
      boq[k] += total;
    } else {
      const k = customItemKey(item.name, (item.unit as CustomItemUnit) || 'م²');
      boq.custom[k] = (boq.custom[k] || 0) + total;
    }
  }
  return boq;
}

export function calculateProjectBOQ(project: Project): BOQQuantities {
  return sumBOQs([
    ...project.blocks.map((b) => calculateBlockSummary(b).boq),
    calculateQuickMeasureBOQ(project),
  ]);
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
      if (isAutoLayoutActiveInBoq(floor)) {
        const autoDetails = computeAutoLayoutBoqDetails(block.name, floor);
        for (const cb of autoDetails.customBlocks) {
          if (cb.qty > 0 && !map.has(cb.key)) {
            map.set(cb.key, {
              key: cb.key,
              name: cb.name,
              unit: 'م²',
            });
          }
        }
      } else if (isCadPlanActiveInBoq(floor) && (floor.cadPlan?.columns.length || 0) > 0) {
        if (!map.has(CAD_CONCRETE_COLUMNS_KEY)) {
          map.set(CAD_CONCRETE_COLUMNS_KEY, {
            key: CAD_CONCRETE_COLUMNS_KEY,
            name: CAD_CONCRETE_COLUMNS_NAME,
            unit: CAD_CONCRETE_COLUMNS_UNIT,
          });
        }
      }
    }
  }

  const standardKeys = new Set<string>(STANDARD_BOQ_COLUMNS.map((c) => c.key as string));
  for (const qm of project.quickMeasureItems || []) {
    if (standardKeys.has(qm.boqKey)) continue;
    const trimmed = qm.name.trim();
    if (!trimmed) continue;
    const unit = (qm.unit as CustomItemUnit) || 'م²';
    const key = customItemKey(trimmed, unit);
    if (!map.has(key)) {
      map.set(key, { key, name: trimmed, unit });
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
  if (boq.ceilingPlaster > 0) works.push('طينة أسقف');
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
  if (boq.windowIronGrilles > 0) works.push('حمايات حديد للنوافذ');
  if (boq.windowIronGrillesMaint > 0) works.push('صيانة حمايات حديد');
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

  for (const opt of PREFAB_SUPPLY_OPTIONS) {
    if (boq[opt.boqKey] > 0) {
      works.push(`توريد ${opt.label}`);
    }
  }
  if (boq.prefabTransport > 0) {
    works.push('أجور نقل مسبق الصنع');
  }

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
