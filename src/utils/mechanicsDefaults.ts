import {
  AcUnitType,
  FanSpec,
  MechanicsConfig,
  MechanicsPlaceType,
  MechanicsState,
} from '../types/mechanics';

export const AC_TYPES_LIST: AcUnitType[] = [
  'Wall Mounted',
  'Duct Split',
  'Floor Standing',
  'Cassette',
  'Floor Ceiling',
  'Package',
];

export const PLACE_TYPES_LIST: MechanicsPlaceType[] = [
  'مكاتب - غرف - عيادات',
  'طعام - كافيتريا - تدريب',
  'مدرجات - مساجد - مزدحمة',
];

export const AC_CAPACITY_LADDER: number[] = [0.75, 1, 1.5, 2, 2.5, 3, 4, 5, 10, 20];

export function capKey(cap: number): string {
  return String(cap);
}

export function sortFansAscending(fans: FanSpec[]): FanSpec[] {
  return [...fans].sort((a, b) => {
    // Ensure wall exhaust stays first or strictly ordered ascending by airflow
    if (a.airflow !== b.airflow) return a.airflow - b.airflow;
    if (a.isWallExhaust && !b.isWallExhaust) return -1;
    if (!a.isWallExhaust && b.isWallExhaust) return 1;
    return a.name.localeCompare(b.name, 'ar');
  });
}

export function createDefaultMechanicsConfig(): MechanicsConfig {
  return {
    acPrices: {
      'Wall Mounted': {
        '0.75': 400,
        '1': 500,
        '1.5': 550,
        '2': 700,
        '2.5': 800,
        '3': null,
        '4': null,
        '5': null,
        '10': null,
        '20': null,
      },
      'Duct Split': {
        '0.75': null,
        '1': 700,
        '1.5': 1000,
        '2': 1200,
        '2.5': 1400,
        '3': null,
        '4': null,
        '5': null,
        '10': null,
        '20': null,
      },
      'Floor Standing': {
        '0.75': null,
        '1': null,
        '1.5': null,
        '2': null,
        '2.5': null,
        '3': null,
        '4': 2200,
        '5': 2500,
        '10': null,
        '20': null,
      },
      Cassette: {
        '0.75': null,
        '1': null,
        '1.5': 900,
        '2': 1100,
        '2.5': 1300,
        '3': null,
        '4': null,
        '5': null,
        '10': null,
        '20': null,
      },
      'Floor Ceiling': {
        '0.75': null,
        '1': null,
        '1.5': null,
        '2': null,
        '2.5': null,
        '3': null,
        '4': null,
        '5': null,
        '10': null,
        '20': null,
      },
      Package: {
        '0.75': null,
        '1': null,
        '1.5': null,
        '2': null,
        '2.5': null,
        '3': null,
        '4': null,
        '5': null,
        '10': null,
        '20': null,
      },
    },
    acDuctWeightPerSqm: {
      'Wall Mounted': 0,
      'Duct Split': 2.5,
      'Floor Standing': 0,
      Cassette: 0,
      'Floor Ceiling': 0,
      Package: 2.5,
    },
    acDuctPricePerKg: 3.5,
    areaPerTon: {
      'مكاتب - غرف - عيادات': 18,
      'طعام - كافيتريا - تدريب': 13,
      'مدرجات - مساجد - مزدحمة': 10,
    },
    selectionTables: {
      'مكاتب - غرف - عيادات': [
        {
          id: 'off_1',
          fromSqm: 0,
          toSqm: 18,
          ton: 1,
          suggestedType: 'Wall Mounted',
          note: 'مناسب لغرفة مكتب مفردة أو غرفة نوم معزولة',
        },
        {
          id: 'off_2',
          fromSqm: 19,
          toSqm: 26,
          ton: 1.5,
          suggestedType: 'Wall Mounted',
          note: 'مكيف جداري يُركّب في منتصف الجدار الأطول لتغطية متوازنة',
        },
        {
          id: 'off_3',
          fromSqm: 27,
          toSqm: 35,
          ton: 2,
          suggestedType: 'Wall Mounted',
          note: 'مكيف جداري مع توجيه الهواء نحو منطقة الجلوس والعمل',
        },
        {
          id: 'off_4',
          fromSqm: 36,
          toSqm: 44,
          ton: 2.5,
          suggestedType: 'Wall Mounted',
          note: 'مكيف جداري عالي التدفق أو توزيع وحدتين عند استطالة الغرفة',
        },
        {
          id: 'off_5',
          fromSqm: 45,
          toSqm: 54,
          ton: 3,
          suggestedType: 'Cassette',
          note: 'يُفضَّل كاسيت أو أرضي سقفي لتوزيع الهواء',
        },
        {
          id: 'off_6',
          fromSqm: 55,
          toSqm: 70,
          ton: 4,
          suggestedType: 'Cassette',
          note: 'مكيف كاسيت سقفي رباعي الاتجاهات في مركز السقف',
        },
        {
          id: 'off_7',
          fromSqm: 71,
          toSqm: 90,
          ton: 5,
          suggestedType: 'Cassette',
          note: 'كاسيت سقفي مركزي أو تقسيم إلى وحدتين متوازنتين حسب التوزيع',
        },
      ],
      'طعام - كافيتريا - تدريب': [
        {
          id: 'din_1',
          fromSqm: 11,
          toSqm: 13,
          ton: 1,
          suggestedType: 'Wall Mounted',
          note: 'جداري سبليت موجه بعيداً عن مداخل الهواء الحار',
        },
        {
          id: 'din_2',
          fromSqm: 14,
          toSqm: 20,
          ton: 1.5,
          suggestedType: 'Wall Mounted',
          note: 'جداري سبليت بارتفاع مناسب لتغطية منطقة الجلوس',
        },
        {
          id: 'din_3',
          fromSqm: 21,
          toSqm: 26,
          ton: 2,
          suggestedType: 'Wall Mounted',
          note: 'جداري سبليت مع توزيع هواء أفقي منتظم',
        },
        {
          id: 'din_4',
          fromSqm: 27,
          toSqm: 33,
          ton: 2.5,
          suggestedType: 'Wall Mounted',
          note: 'جداري سبليت أو وحدتان صغيرتان عند استطالة القاعة',
        },
        {
          id: 'din_5',
          fromSqm: 34,
          toSqm: 40,
          ton: 3,
          suggestedType: 'Cassette',
          note: 'كاسيت سقفي في منتصف الصالة لتوزيع الهواء على أربع جهات',
        },
        {
          id: 'din_6',
          fromSqm: 41,
          toSqm: 52,
          ton: 4,
          suggestedType: 'Cassette',
          note: 'كاسيت سقفي رباعي الاتجاهات لتقليل التيار الهوائي المباشر',
        },
        {
          id: 'din_7',
          fromSqm: 53,
          toSqm: 65,
          ton: 5,
          suggestedType: 'Cassette',
          note: 'كاسيت سقفي مركزي أو وحدتان كاسيت متوازنتان للقاعة',
        },
      ],
      'مدرجات - مساجد - مزدحمة': [
        {
          id: 'hal_1',
          fromSqm: 25,
          toSqm: 30,
          ton: 3,
          suggestedType: 'Cassette',
          note: 'كاسيت سقفي مناسب للكثافة العالية والتجمع المتوسط',
        },
        {
          id: 'hal_2',
          fromSqm: 40,
          toSqm: 50,
          ton: 5,
          suggestedType: 'Cassette',
          note: 'كاسيت سقفي عالي التدفق أو جهاز أرضي قائم لتغطية التجمع',
        },
        {
          id: 'hal_3',
          fromSqm: 80,
          toSqm: 100,
          ton: 10,
          suggestedType: 'Cassette',
          note: 'جهازان كاسيت 5 Ton أو باكيج 10 Ton',
        },
        {
          id: 'hal_4',
          fromSqm: 150,
          toSqm: 180,
          ton: 20,
          suggestedType: 'Package',
          note: 'باكيج 20 Ton مع دكت ودفيوزرات',
        },
      ],
    },
    fans: [
      {
        id: 'fan_wall',
        name: 'شفاط جداري (Exhaust fan)',
        airflow: 90,
        price: 25,
        isWallExhaust: true,
      },
      { id: 'fan_inline', name: 'Inline', airflow: 300, price: 150 },
      { id: 'fan_5_5', name: '5/5 (Centrifugal)', airflow: 500, price: 150 },
      { id: 'fan_7_7', name: '7/7', airflow: 1400, price: 250 },
      { id: 'fan_9_9', name: '9/9', airflow: 3500, price: 350 },
      { id: 'fan_12_12', name: '12/12', airflow: 4500, price: 550 },
    ],
    exhaustFlowPerBathroom: 90,
    eavUnitPrice: 20,
    ventDuctWeightPerSqm: 2,
    ventDuctPricePerKg: 2.5,
    diffuserPrices: {
      d15: 30,
      d30: 50,
      d45: 70,
      d60: 80,
    },
    plumbingFixtures: {
      squat: {
        id: 'squat',
        label: 'بطة',
        price: 65,
        drainDiameter: '4"',
        pvcMeters: 4,
        pprMeters: 4,
      },
      sink: {
        id: 'sink',
        label: 'مغسلة',
        price: 100,
        drainDiameter: '2"',
        pvcMeters: 2,
        pprMeters: 8,
      },
      shower: {
        id: 'shower',
        label: 'دوش',
        price: 50,
        drainDiameter: '3"',
        pvcMeters: 4,
        pprMeters: 9,
      },
    },
    extraPlumbingFixtures: [],
    plumbingPipePrices: {
      pvc4: 8,
      pvc3: 6,
      pvc2: 5,
      ppr: 6,
    },
    vrfPricePerSqm: 80,
  };
}

export function createDefaultMechanicsState(): MechanicsState {
  return {
    buildingName: '',
    inspectionDate: new Date().toISOString().slice(0, 10),
    config: createDefaultMechanicsConfig(),
    hvacRows: [],
    vrfRows: [],
    exhaustRows: [],
    ventilationRows: [],
    plumbingRows: [],
  };
}

export function normalizeMechanicsState(raw?: Partial<MechanicsState> | null): MechanicsState {
  const defaults = createDefaultMechanicsState();
  if (!raw || typeof raw !== 'object') return defaults;

  const defCfg = defaults.config;
  const rawCfg = (raw.config || {}) as Partial<MechanicsConfig>;

  const mergedAcPrices = { ...defCfg.acPrices };
  for (const t of AC_TYPES_LIST) {
    mergedAcPrices[t] = {
      ...defCfg.acPrices[t],
      ...(rawCfg.acPrices?.[t] || {}),
    };
  }

  const mergedSelectionTables = { ...defCfg.selectionTables };
  for (const pt of PLACE_TYPES_LIST) {
    if (Array.isArray(rawCfg.selectionTables?.[pt]) && rawCfg.selectionTables![pt].length > 0) {
      mergedSelectionTables[pt] = rawCfg.selectionTables![pt];
    }
  }

  const fans =
    Array.isArray(rawCfg.fans) && rawCfg.fans.length > 0
      ? sortFansAscending(rawCfg.fans)
      : defCfg.fans;

  return {
    buildingName: typeof raw.buildingName === 'string' ? raw.buildingName : '',
    inspectionDate:
      typeof raw.inspectionDate === 'string' && raw.inspectionDate
        ? raw.inspectionDate
        : defaults.inspectionDate,
    config: {
      acPrices: mergedAcPrices,
      acDuctWeightPerSqm: {
        ...defCfg.acDuctWeightPerSqm,
        ...(rawCfg.acDuctWeightPerSqm || {}),
      },
      acDuctPricePerKg:
        typeof rawCfg.acDuctPricePerKg === 'number'
          ? rawCfg.acDuctPricePerKg
          : defCfg.acDuctPricePerKg,
      areaPerTon: {
        ...defCfg.areaPerTon,
        ...(rawCfg.areaPerTon || {}),
      },
      selectionTables: mergedSelectionTables,
      fans,
      exhaustFlowPerBathroom:
        typeof rawCfg.exhaustFlowPerBathroom === 'number'
          ? rawCfg.exhaustFlowPerBathroom
          : defCfg.exhaustFlowPerBathroom,
      eavUnitPrice:
        typeof rawCfg.eavUnitPrice === 'number' ? rawCfg.eavUnitPrice : defCfg.eavUnitPrice,
      ventDuctWeightPerSqm:
        typeof rawCfg.ventDuctWeightPerSqm === 'number'
          ? rawCfg.ventDuctWeightPerSqm
          : defCfg.ventDuctWeightPerSqm,
      ventDuctPricePerKg:
        typeof rawCfg.ventDuctPricePerKg === 'number'
          ? rawCfg.ventDuctPricePerKg
          : defCfg.ventDuctPricePerKg,
      diffuserPrices: {
        ...defCfg.diffuserPrices,
        ...(rawCfg.diffuserPrices || {}),
      },
      plumbingFixtures: {
        squat: { ...defCfg.plumbingFixtures.squat, ...(rawCfg.plumbingFixtures?.squat || {}) },
        sink: { ...defCfg.plumbingFixtures.sink, ...(rawCfg.plumbingFixtures?.sink || {}) },
        shower: { ...defCfg.plumbingFixtures.shower, ...(rawCfg.plumbingFixtures?.shower || {}) },
      },
      extraPlumbingFixtures: Array.isArray(rawCfg.extraPlumbingFixtures)
        ? rawCfg.extraPlumbingFixtures.filter(
            (item) => item && typeof item.id === 'string' && typeof item.label === 'string'
          )
        : [],
      plumbingPipePrices: {
        ...defCfg.plumbingPipePrices,
        ...(rawCfg.plumbingPipePrices || {}),
      },
      vrfPricePerSqm:
        typeof rawCfg.vrfPricePerSqm === 'number'
          ? rawCfg.vrfPricePerSqm
          : defCfg.vrfPricePerSqm,
    },
    hvacRows: Array.isArray(raw.hvacRows) ? raw.hvacRows : [],
    vrfRows: Array.isArray(raw.vrfRows) ? raw.vrfRows : [],
    exhaustRows: Array.isArray(raw.exhaustRows) ? raw.exhaustRows : [],
    ventilationRows: Array.isArray(raw.ventilationRows) ? raw.ventilationRows : [],
    plumbingRows: Array.isArray(raw.plumbingRows) ? raw.plumbingRows : [],
  };
}
