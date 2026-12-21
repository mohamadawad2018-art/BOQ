export type MechanicsPlaceType =
  | 'مكاتب - غرف - عيادات'
  | 'طعام - كافيتريا - تدريب'
  | 'مدرجات - مساجد - مزدحمة';

export type AcUnitType =
  | 'Wall Mounted'
  | 'Duct Split'
  | 'Floor Standing'
  | 'Cassette'
  | 'Floor Ceiling'
  | 'Package';

export interface AcSelectionTableRow {
  id: string;
  fromSqm: number;
  toSqm: number;
  ton: number;
  suggestedType: AcUnitType;
  note: string;
}

export interface FanSpec {
  id: string;
  name: string;
  airflow: number; // م³/سا
  price: number; // $
  isWallExhaust?: boolean; // شفاط جداري لا يُختار تلقائياً أبداً
}

export interface DiffuserPrices {
  d15: number; // 15×15
  d30: number; // 30×30
  d45: number; // 45×45
  d60: number; // 60×60
}

export interface PlumbingFixtureConfig {
  id: 'squat' | 'sink' | 'shower';
  label: string;
  price: number;
  drainDiameter: '4"' | '3"' | '2"';
  pvcMeters: number;
  pprMeters: number;
}

export interface ExtraPlumbingFixtureConfig {
  id: string;
  label: string;
  price: number;
  drainDiameter: '4"' | '3"' | '2"' | 'none';
  pvcMeters: number;
  pprMeters: number;
}

export interface MechanicsConfig {
  // أ) أسعار المكيفات ($/قطعة): null = بلا سعر
  acPrices: Record<AcUnitType, Record<string, number | null>>;
  // ب) وزن الدكت (كغ/م²) لكل نوع + سعر كغ الدكت ($)
  acDuctWeightPerSqm: Record<AcUnitType, number>;
  acDuctPricePerKg: number;
  // ج) م² لكل طن حسب نوع المكان
  areaPerTon: Record<MechanicsPlaceType, number>;
  // د) جداول اختيار الاستطاعة حسب نوع المكان
  selectionTables: Record<MechanicsPlaceType, AcSelectionTableRow[]>;
  // هـ) المراوح (تُرتب تصاعدياً حسب الغزارة)
  fans: FanSpec[];
  // و) ثوابت الخلاءات والتهوية
  exhaustFlowPerBathroom: number; // 90 م³/سا
  eavUnitPrice: number; // 20$
  ventDuctWeightPerSqm: number; // 2 كغ/م²
  ventDuctPricePerKg: number; // 2.5$
  // ز) أسعار الدفيوزرات
  diffuserPrices: DiffuserPrices;
  // ح) الصحية
  plumbingFixtures: {
    squat: PlumbingFixtureConfig;
    sink: PlumbingFixtureConfig;
    shower: PlumbingFixtureConfig;
  };
  /** تجهيزات صحية إضافية يضيفها المهندس من شاشة الأسعار (كرسي إفرنجي، شطاف، خلاط، مبولة، بانيو...) */
  extraPlumbingFixtures?: ExtraPlumbingFixtureConfig[];
  plumbingPipePrices: {
    pvc4: number;
    pvc3: number;
    pvc2: number;
    ppr: number;
  };
  // ط) VRF $/م²
  vrfPricePerSqm: number;
}

// =========================================================================
// PER-SPACE EMBEDDED MEP DATA (stored directly inside each Space offline)
// =========================================================================

export interface SpaceMechanicsPlumbingData {
  enabled: boolean;
  squatCount: number;
  sinkCount: number;
  showerCount: number;
  /** Dynamic quantities keyed by ExtraPlumbingFixtureConfig.id */
  extraCounts?: Record<string, number>;
  manualPipeLengths?: boolean;
  manualPvc4Meters?: number;
  manualPvc3Meters?: number;
  manualPvc2Meters?: number;
  manualPprMeters?: number;
}

export interface SpaceMechanicsHvacData {
  enabled: boolean;
  /** Exclusive switch: 'ac' OR 'vrf' (never double-counted) */
  mode: 'ac' | 'vrf';
  placeType: MechanicsPlaceType;
  manualTon: number | null;
  manualType: AcUnitType | '';
  manualUnitTon: number | null;
}

export interface SpaceMechanicsExhaustData {
  enabled: boolean;
  bathroomsCount: number;
  manualFanId: string; // '' = auto (starting from Inline)
}

export interface SpaceMechanicsVentilationData {
  enabled: boolean;
  ach: number; // مرات تبديل الهواء (مرة/سا)
  manualFanId: string; // '' = auto
  withDuct: 'نعم' | 'لا';
  diffuser15: number;
  diffuser30: number;
  diffuser45: number;
  diffuser60: number;
}

export interface SpaceMechanicsData {
  plumbing?: SpaceMechanicsPlumbingData;
  hvac?: SpaceMechanicsHvacData;
  exhaust?: SpaceMechanicsExhaustData;
  ventilation?: SpaceMechanicsVentilationData;
}

// =========================================================================
// USER INPUT ROWS
// =========================================================================

export interface MechanicsHvacRow {
  id: string;
  roomName: string;
  placeType: MechanicsPlaceType;
  area: number;
  manualTon: number | null; // (أ) تعديل الاستطاعة Ton
  manualType: AcUnitType | ''; // (ب) تغيير نوع المكيف
  manualUnitTon: number | null; // (ج) تغيير استطاعة القطعة
}

export interface MechanicsVrfRow {
  id: string;
  place: string;
  area: number;
}

export interface MechanicsExhaustRow {
  id: string;
  buildingName: string;
  bathroomsCount: number;
  manualFanId: string; // '' = تلقائي
}

export interface MechanicsVentilationRow {
  id: string;
  place: string;
  area: number;
  height: number;
  ach: number; // مرات التبديل (مرة/سا)
  manualFanId: string; // '' = تلقائي
  withDuct: 'نعم' | 'لا'; // فارغ أو نعم = نعم، لا = بدون دكت صاج
  diffuser15: number;
  diffuser30: number;
  diffuser45: number;
  diffuser60: number;
}

export interface MechanicsPlumbingRow {
  id: string;
  buildingName: string;
  squatCount: number; // بطات C
  sinkCount: number; // مغاسل D
  showerCount: number; // دوشات E
}

export interface MechanicsState {
  buildingName: string;
  inspectionDate: string;
  config: MechanicsConfig;
  hvacRows: MechanicsHvacRow[];
  vrfRows: MechanicsVrfRow[];
  exhaustRows: MechanicsExhaustRow[];
  ventilationRows: MechanicsVentilationRow[];
  plumbingRows: MechanicsPlumbingRow[];
}

// =========================================================================
// CALCULATED RESULTS
// =========================================================================

export interface CalculatedHvacRow {
  row: MechanicsHvacRow;
  withinTable: boolean;
  requiredTon: number;
  btu: number;
  notes: string;
  adoptedType: AcUnitType;
  unitTon: number | null; // null when no capacity has a price
  unitCount: number;
  installedTons: number;
  unitPrice: number | null; // null = بلا سعر
  equipmentCost: number;
  ductWeightKg: number;
  ductCost: number;
  totalCost: number;
  isIncomplete: boolean;
  incompleteReason: string;
}

export interface HvacTypeSummary {
  type: AcUnitType;
  unitCount: number;
  installedTons: number;
  totalCostWithDuct: number;
}

export interface CalculatedVrfRow {
  row: MechanicsVrfRow;
  unitPrice: number;
  cost: number;
  isIncomplete: boolean;
}

export interface CalculatedExhaustRow {
  row: MechanicsExhaustRow;
  requiredFlow: number;
  selectedFan: FanSpec | null;
  fanCount: number;
  fanUnitPrice: number;
  fansCost: number;
  eavCount: number;
  eavCost: number;
  totalCost: number;
  isIncomplete: boolean;
}

export interface CalculatedVentilationRow {
  row: MechanicsVentilationRow;
  volume: number;
  requiredFlow: number;
  selectedFan: FanSpec | null;
  fanCount: number;
  fanUnitPrice: number;
  actualFlow: number;
  fansCost: number;
  ductWeightKg: number;
  ductCost: number;
  diffusersCost: number;
  totalCost: number;
  isIncomplete: boolean;
}

export interface CalculatedPlumbingRow {
  row: MechanicsPlumbingRow;
  pvc4Meters: number;
  pvc3Meters: number;
  pvc2Meters: number;
  pprMeters: number;
  fixturesCost: number;
  pvcCost: number;
  pprCost: number;
  totalCost: number;
  isIncomplete: boolean;
}

export interface MechanicsSummaryTotals {
  // HVAC
  hvacAreaSum: number;
  hvacUnitCountSum: number;
  hvacRequiredTonsSum: number;
  hvacInstalledTonsSum: number;
  hvacDuctWeightSum: number;
  hvacEquipmentCostSum: number;
  hvacDuctCostSum: number;
  hvacTotalCostSum: number;
  hvacHasIncomplete: boolean;
  hvacTypeSummaries: HvacTypeSummary[];
  hvacMatrix: Record<string, Record<AcUnitType, number>>; // capacityStr -> type -> count
  hvacMatrixRowTotals: Record<string, number>;
  hvacMatrixColTotals: Record<AcUnitType, number>;

  // VRF
  vrfAreaSum: number;
  vrfTotalCostSum: number;
  vrfHasIncomplete: boolean;

  // Exhaust
  exhaustFansCountSum: number;
  exhaustFansCostSum: number;
  exhaustEavCountSum: number;
  exhaustEavCostSum: number;
  exhaustTotalCostSum: number;
  exhaustHasIncomplete: boolean;
  exhaustByFan: { fanName: string; count: number; cost: number }[];

  // Ventilation
  ventRequiredFlowSum: number;
  ventFansCountSum: number;
  ventFansCostSum: number;
  ventDuctWeightSum: number;
  ventDuctCostSum: number;
  ventDiffusersCostSum: number;
  ventTotalCostSum: number;
  ventHasIncomplete: boolean;
  ventByFan: { fanName: string; count: number; cost: number }[];
  ventDiffuserCounts: { label: string; key: keyof DiffuserPrices; count: number; unitPrice: number; cost: number }[];

  // Plumbing
  plumbingSquatSum: number;
  plumbingSinkSum: number;
  plumbingShowerSum: number;
  plumbingPvc4MetersSum: number;
  plumbingPvc3MetersSum: number;
  plumbingPvc2MetersSum: number;
  plumbingPprMetersSum: number;
  plumbingFixturesCostSum: number;
  plumbingPvcCostSum: number;
  plumbingPprCostSum: number;
  plumbingTotalCostSum: number;
  plumbingHasIncomplete: boolean;

  // Overall
  grandTotalCost: number;
  anyIncompleteInMainTabs: boolean; // HVAC, VRF, Ventilation (and any incomplete)
  hasAnyEnteredRows: boolean;
}
