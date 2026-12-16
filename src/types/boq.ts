import type { MechanicsState } from './mechanics';
import type { CadFloorPlan, FloorMatchInfo } from './cad';
export type { CadFloorPlan, FloorMatchInfo } from './cad';

export type SpaceType =
  | 'office_dorm'
  | 'bathrooms'
  | 'prefab_dorm'
  | 'prefab_bathrooms'
  | 'buffet_kitchen'
  | 'corridor'
  | 'staircase'
  | 'custom';

export type CeilingType =
  | 'none'
  | 'paint'
  | 'ceramic'
  | 'tiles_60x60'
  | 'gypsum'
  | 'gypsum_and_paint';

export type DoorType =
  | 'wood'
  | 'aluminum'
  | 'iron_single'
  | 'iron_double'
  | 'maint_single'
  | 'maint_double'
  | 'maint_aluminum';

export type WindowType = 'aluminum' | 'iron' | 'maint' | 'maint_iron';

export type CustomItemUnit = 'م²' | 'م.ط' | 'كغ' | 'عدد' | 'م³' | 'مقطوعية';

export interface SubRoom {
  id: string;
  label: string;
  length: number;
  width: number;
  height: number;
}

export interface DoorEntry {
  id: string;
  type: DoorType;
  width: number;
  height: number;
  count: number;
  hasIronGrille?: boolean;
}

export interface WindowEntry {
  id: string;
  type: WindowType;
  width: number;
  height: number;
  count: number;
  hasIronGrille: boolean;
  hasMarbleSill: boolean;
}

export interface MasonryEntry {
  mode: 'direct' | 'dims';
  directArea: number;
  length: number;
  height: number;
  targetFinish: 'plaster' | 'ceramic';
}

export interface DemolitionEntry {
  mode: 'direct' | 'dims';
  directArea: number;
  length: number;
  height: number;
}

export interface CustomItem {
  id: string;
  name: string;
  unit: CustomItemUnit;
  mode: 'direct' | 'dims';
  directQty: number;
  length: number;
  width: number;
  count: number;
}

export interface FieldPhoto {
  id: string;
  caption: string;
  takenAt: string;
  width?: number;
  height?: number;
  sizeKb?: number;
}

export interface PrefabSupplySelection {
  optionId: string;
  count: number;
  transportCost?: number;
}

export interface Space {
  id: string;
  name: string;
  spaceType: SpaceType;
  prefabOptionId?: string;
  prefabSelections?: PrefabSupplySelection[];
  prefabTransportCost?: number;
  multiplier: number;
  note: string;
  length: number;
  width: number;
  height: number;
  subRooms: SubRoom[];
  stairStepsCount: number;
  stairStepLength: number;
  landingLength: number;
  landingWidth: number;
  floorGrinding: boolean;
  floorCeramic: boolean;
  floorTiles?: boolean;
  floorTileRepairPercent?: number;
  floorGranite?: boolean;
  wallPaint: boolean;
  wallCeramic: boolean;
  wallFullPlaster: boolean;
  plasterRepairEnabled?: boolean;
  plasterRepairMode?: 'percent' | 'area' | 'both';
  plasterRepairPercent?: number;
  plasterRepairArea?: number;
  skirtingEnabled?: boolean;
  skirtingMode?: 'auto' | 'manual';
  skirtingLength?: number;
  marbleThresholdEnabled?: boolean;
  marbleThresholdMode?: 'auto' | 'manual';
  marbleThresholdLength?: number;
  stairSkirtingEnabled?: boolean;
  stairSkirtingMode?: 'auto' | 'manual';
  stairSkirtingLength?: number;
  ceilingType: CeilingType;
  sinkLength: number;
  doors: DoorEntry[];
  windows: WindowEntry[];
  block20: MasonryEntry;
  block15: MasonryEntry;
  block10: MasonryEntry;
  demolition: DemolitionEntry;
  extraPlaster: number;
  customItems: CustomItem[];
  photos?: FieldPhoto[];
}

export interface Floor {
  id: string;
  name: string;
  height?: number;
  matchInfo?: FloorMatchInfo;
  cadPlan?: CadFloorPlan;
  spaces: Space[];
  photos?: FieldPhoto[];
}

export interface ExteriorFacade {
  id: string;
  label: string;
  length: number;
  height: number;
}

export type RoofWaterproofingType =
  | 'gravel_rolls'
  | 'bitumen_4mm'
  | 'acrylic_fiber'
  | 'thermal_water'
  | 'general';

export interface BlockGeneralWorks {
  roofWaterproofingMode: 'none' | 'auto' | 'manual';
  roofWaterproofingType?: RoofWaterproofingType;
  roofWaterproofingManual: number;
  roofTilesArea: number;
  tyroleanMode: 'facades' | 'perimeter';
  facades: ExteriorFacade[];
  perimeterLength: number;
  totalFloorsHeight: number;
  deductExteriorOpenings: boolean;
  customItems: CustomItem[];
}

export interface Block {
  id: string;
  name: string;
  isClosed: boolean;
  generalNotes: string;
  floors: Floor[];
  generalWorks: BlockGeneralWorks;
  createdAt: string;
  updatedAt: string;
}

export type QuickMeasureItemKind = 'basic' | 'added' | 'modified_spec';

export type QuickMeasureCalcMethod =
  | 'area_wh'
  | 'area_lw'
  | 'perimeter_wall'
  | 'iron_weight'
  | 'linear'
  | 'perimeter_linear'
  | 'stair_steps'
  | 'stair_skirting'
  | 'count'
  | 'volume'
  | 'direct';

export interface QuickMeasureElement {
  id: string;
  label: string;
  calcMode: 'dims' | 'direct';
  wallSubMode?: 'single_wall' | 'room_perimeter';
  length: number;
  width: number;
  height: number;
  count: number;
  directQty: number;
  conversionFactor: number;
  deductionArea: number;
  wastePercent: number;
  autoNote: string;
  siteNotes: string;
  floorId?: string;
  floorName?: string;
  spaceId?: string;
  spaceName?: string;
}

export interface QuickMeasureItem {
  id: string;
  boqKey: string;
  name: string;
  unit: string;
  category: string;
  itemKind: QuickMeasureItemKind;
  calcMethod: QuickMeasureCalcMethod;
  defaultFactor: number;
  elements: QuickMeasureElement[];
  updatedAt: string;
}

export interface Project {
  id: string;
  name: string;
  location: string;
  date: string;
  generalNotes: string;
  blocks: Block[];
  unitPrices: Record<string, number>;
  currency: string;
  status?: 'active' | 'archived';
  archivedAt?: string;
  photos?: FieldPhoto[];
  quickMeasureItems?: QuickMeasureItem[];
  quickMeasureBuildingName?: string;
  updatedAt: string;
}

export interface PriceChangeLogEntry {
  id: string;
  itemKey: string;
  itemLabel: string;
  unit: string;
  oldPrice: number;
  newPrice: number;
  currency: string;
  scope: 'master' | 'project';
  projectId?: string;
  projectName?: string;
  note?: string;
  changedAt: string;
}

export interface MasterPriceRegistry {
  currency: string;
  unitPrices: Record<string, number>;
  pinnedForAllProjects: boolean;
  updatedAt: string;
}

export interface TrashItem {
  id: string;
  deletedAt: string;
  kind: 'project' | 'block' | 'space';
  projectId: string;
  projectName?: string;
  blockId?: string;
  blockName: string;
  floorId?: string;
  floorName?: string;
  data: Project | Block | Space;
}

export interface AppWorkspaceState {
  version: number;
  projects: Project[];
  activeProjectId: string;
  trash: TrashItem[];
  priceRegistry?: MasterPriceRegistry;
  priceHistory?: PriceChangeLogEntry[];
  mechanics?: MechanicsState;
}

export interface BOQQuantities {
  floorGrinding: number;
  floorCeramic: number;
  floorTiles: number;
  floorGranite: number;
  skirting: number;
  stairSkirting: number;
  marbleThresholds: number;
  wallPaint: number;
  wallCeramic: number;
  ceilingPaint: number;
  ceilingCeramic: number;
  ceilingTiles60: number;
  ceilingGypsum: number;
  stairSteps: number;
  stairLanding: number;
  sink: number;
  doorsWood: number;
  doorsAluminum: number;
  doorsIronSingle: number;
  doorsIronDouble: number;
  doorsMaintSingle: number;
  doorsMaintDouble: number;
  doorsMaintAluminum: number;
  windowsAluminum: number;
  windowsIron: number;
  windowsMaint: number;
  windowsMaintIron: number;
  ironGrilles: number;
  marbleSills: number;
  block20: number;
  block15: number;
  block10: number;
  plaster: number;
  demolition: number;
  roofWaterproofing: number;
  roofWpGravelRolls: number;
  roofWpBitumen4mm: number;
  roofWpAcrylicFiber: number;
  roofWpThermalWater: number;
  roofTiles: number;
  tyrolean: number;
  prefabDorm54x54: number;
  prefabDorm39x39: number;
  prefabDorm595x365: number;
  prefabDormBuffetToilet595x365: number;
  prefabDormFull53x38: number;
  prefabDorm44x34: number;
  prefabDorm25x28: number;
  prefabRoom23x23: number;
  prefabRoom3x3: number;
  prefabSanitaryToiletBath25x25: number;
  prefabSanitary2t2b35x28: number;
  prefabSanitary3t1b35x28: number;
  prefabSanitary4t35x28: number;
  prefabSanitary2b: number;
  prefabSanitary4b: number;
  prefabBuffet25x25: number;
  prefabWudu33x55: number;
  prefabSandwichDorm33x55: number;
  prefabSandwichSanitary36x215: number;
  prefabZincSanitary5t31x31: number;
  prefabGuard185x185: number;
  prefabGuard174x174: number;
  prefabGuard155x155: number;
  prefabGuard155x13: number;
  prefabTransport: number;
  custom: Record<string, number>;
}

export interface SpaceCalculationResult {
  singleFloorArea: number;
  singleMainWallArea: number;
  singleSubRoomsWallArea: number;
  singleGrossWallArea: number;
  singleOpeningsArea: number;
  singleDoorsArea: number;
  singleWindowsArea: number;
  singleNetWallArea: number;
  singleNewBlockArea: number;
  multiplier: number;
  boq: BOQQuantities;
}

export interface CustomColumnMeta {
  key: string; // custom::name::unit
  name: string;
  unit: CustomItemUnit;
}

export interface BOQColumnDef {
  key: keyof Omit<BOQQuantities, 'custom'>;
  label: string;
  unit: string;
  category: string;
}
