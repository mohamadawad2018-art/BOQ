import {
  QuickMeasureCalcMethod,
  QuickMeasureElement,
  QuickMeasureItem,
  QuickMeasureItemKind,
} from '../types/boq';
import {
  calcQuickMeasureElementQty,
  createId,
  customItemKey,
  formatNum,
  PREFAB_SUPPLY_OPTIONS,
  round2,
  safeNum,
} from './calculations';

export interface QuickMeasureCatalogPreset {
  boqKey: string;
  name: string;
  chipLabel?: string;
  unit: string;
  category: string;
  calcMethod: QuickMeasureCalcMethod;
  defaultFactor: number;
  factorLabel?: string;
  elementPrefix: string;
  supportsDeduction?: boolean;
  supportsWaste?: boolean;
  isPrimaryChip?: boolean;
  sortOrder: number;
  keywords: string[];
}

export const QUICK_MEASURE_CATALOG: QuickMeasureCatalogPreset[] = [
  // 1-5: أصغر العناصر (برادات / عتبات / نعلات / مجلى)
  {
    boqKey: 'marbleThresholds',
    name: 'براطيش رخام',
    chipLabel: 'برادات / عتبات',
    unit: 'م.ط',
    category: 'الأبواب والرخام',
    calcMethod: 'linear',
    defaultFactor: 1,
    elementPrefix: 'عتبة',
    isPrimaryChip: true,
    sortOrder: 10,
    keywords: ['برادات', 'عتبات', 'براطيش', 'رخام', 'برطاش', 'عتبة'],
  },
  {
    boqKey: 'marbleSills',
    name: 'ملابن رخام',
    chipLabel: 'ملابن رخام',
    unit: 'م.ط',
    category: 'الشبابيك والحمايات',
    calcMethod: 'perimeter_linear',
    defaultFactor: 1,
    elementPrefix: 'ملبن',
    isPrimaryChip: true,
    sortOrder: 20,
    keywords: ['ملابن', 'ملبن', 'رخام', 'برواز شباك', 'عتبات'],
  },
  {
    boqKey: 'skirting',
    name: 'نعلات',
    chipLabel: 'نعلات',
    unit: 'م.ط',
    category: 'الأرضيات والدرج',
    calcMethod: 'linear',
    defaultFactor: 1,
    elementPrefix: 'نعلة',
    isPrimaryChip: true,
    sortOrder: 30,
    keywords: ['نعلات', 'نعلة', 'وزرة', 'محيط'],
  },
  {
    boqKey: 'stairSkirting',
    name: 'نعلات أدراج',
    unit: 'م.ط',
    category: 'الأرضيات والدرج',
    calcMethod: 'stair_skirting',
    defaultFactor: 1,
    elementPrefix: 'درج',
    sortOrder: 35,
    keywords: ['نعلات ادراج', 'نعلات درج', 'وزرة درج'],
  },
  {
    boqKey: 'sink',
    name: 'مجلى',
    chipLabel: 'مجلى',
    unit: 'م.ط',
    category: 'التجهيزات',
    calcMethod: 'linear',
    defaultFactor: 1,
    elementPrefix: 'مجلى',
    sortOrder: 40,
    keywords: ['مجلى', 'مطبخ', 'رخام مجلى'],
  },

  // 6-10: الحمايات والشبابيك
  {
    boqKey: 'ironGrilles',
    name: 'حمايات حديد',
    chipLabel: 'حمايات حديد',
    unit: 'كغ',
    category: 'الشبابيك والحمايات',
    calcMethod: 'iron_weight',
    defaultFactor: 16,
    factorLabel: 'وزن المتر المربع (كغ/م²)',
    elementPrefix: 'حماية',
    isPrimaryChip: true,
    sortOrder: 50,
    keywords: ['حمايات', 'حماية', 'حديد', 'شباك حديد', 'وزن'],
  },
  {
    boqKey: 'windowsAluminum',
    name: 'نوافذ ألمنيوم',
    chipLabel: 'شبابيك ألمنيوم',
    unit: 'م²',
    category: 'الشبابيك والحمايات',
    calcMethod: 'area_wh',
    defaultFactor: 1.3,
    factorLabel: 'معامل نوافذ الألمنيوم',
    elementPrefix: 'شباك',
    isPrimaryChip: true,
    sortOrder: 60,
    keywords: ['شبابيك المنيوم', 'شباك المنيوم', 'نوافذ المنيوم', 'نافذة', 'المنيوم'],
  },
  {
    boqKey: 'windowsIron',
    name: 'نوافذ حديد',
    chipLabel: 'شبابيك حديد',
    unit: 'كغ',
    category: 'الشبابيك والحمايات',
    calcMethod: 'iron_weight',
    defaultFactor: 16,
    factorLabel: 'وزن المتر المربع (كغ/م²)',
    elementPrefix: 'شباك حديد',
    isPrimaryChip: true,
    sortOrder: 70,
    keywords: ['شبابيك حديد', 'شباك حديد', 'نوافذ حديد', 'حديد'],
  },
  {
    boqKey: 'windowsMaint',
    name: 'صيانة نوافذ ألمنيوم',
    unit: 'عدد',
    category: 'الصيانة',
    calcMethod: 'count',
    defaultFactor: 1,
    elementPrefix: 'شباك',
    sortOrder: 75,
    keywords: ['صيانة شبابيك', 'صيانة نوافذ المنيوم'],
  },
  {
    boqKey: 'windowsMaintIron',
    name: 'صيانة نوافذ حديد',
    unit: 'م²',
    category: 'الصيانة',
    calcMethod: 'area_wh',
    defaultFactor: 1,
    elementPrefix: 'شباك',
    sortOrder: 78,
    keywords: ['صيانة شبابيك حديد', 'صيانة نوافذ حديد'],
  },

  // 11-17: الأبواب وصيانتها
  {
    boqKey: 'doorsWood',
    name: 'أبواب خشب',
    chipLabel: 'أبواب خشب',
    unit: 'م²',
    category: 'الأبواب',
    calcMethod: 'area_wh',
    defaultFactor: 1,
    elementPrefix: 'باب خشب',
    isPrimaryChip: true,
    sortOrder: 80,
    keywords: ['ابواب خشب', 'باب خشب', 'خشب', 'توريد ابواب'],
  },
  {
    boqKey: 'doorsAluminum',
    name: 'أبواب ألمنيوم',
    chipLabel: 'أبواب ألمنيوم',
    unit: 'م²',
    category: 'الأبواب',
    calcMethod: 'area_wh',
    defaultFactor: 1,
    elementPrefix: 'باب ألمنيوم',
    isPrimaryChip: true,
    sortOrder: 90,
    keywords: ['ابواب المنيوم', 'باب المنيوم', 'المنيوم'],
  },
  {
    boqKey: 'doorsIronSingle',
    name: 'أبواب حديد درفة',
    chipLabel: 'أبواب حديد',
    unit: 'كغ',
    category: 'الأبواب',
    calcMethod: 'iron_weight',
    defaultFactor: 40,
    factorLabel: 'وزن المتر المربع (كغ/م²)',
    elementPrefix: 'باب حديد',
    isPrimaryChip: true,
    sortOrder: 100,
    keywords: ['ابواب حديد', 'باب حديد', 'درفة', 'حديد 40'],
  },
  {
    boqKey: 'doorsIronDouble',
    name: 'أبواب حديد درفتين',
    chipLabel: 'أبواب حديد درفتين',
    unit: 'كغ',
    category: 'الأبواب',
    calcMethod: 'iron_weight',
    defaultFactor: 40,
    factorLabel: 'وزن المتر المربع (كغ/م²)',
    elementPrefix: 'باب درفتين',
    sortOrder: 105,
    keywords: ['ابواب حديد درفتين', 'باب حديد درفتين', 'درفتين', 'حديد 40'],
  },
  {
    boqKey: 'doorsMaintSingle',
    name: 'صيانة أبواب حديد درفة',
    chipLabel: 'صيانة أبواب',
    unit: 'عدد',
    category: 'الصيانة',
    calcMethod: 'count',
    defaultFactor: 1,
    elementPrefix: 'باب',
    sortOrder: 110,
    keywords: ['صيانة ابواب حديد درفة', 'صيانة باب حديد'],
  },
  {
    boqKey: 'doorsMaintDouble',
    name: 'صيانة أبواب حديد درفتين',
    unit: 'عدد',
    category: 'الصيانة',
    calcMethod: 'count',
    defaultFactor: 1,
    elementPrefix: 'باب',
    sortOrder: 112,
    keywords: ['صيانة ابواب حديد درفتين', 'صيانة باب درفتين'],
  },
  {
    boqKey: 'doorsMaintAluminum',
    name: 'صيانة أبواب ألمنيوم',
    unit: 'عدد',
    category: 'الصيانة',
    calcMethod: 'count',
    defaultFactor: 1,
    elementPrefix: 'باب',
    sortOrder: 114,
    keywords: ['صيانة ابواب المنيوم', 'صيانة باب المنيوم'],
  },

  // 18-22: السيراميك والأرضيات
  {
    boqKey: 'wallCeramic',
    name: 'سيراميك جدران',
    chipLabel: 'سيراميك جدران',
    unit: 'م²',
    category: 'الجدران والأسقف',
    calcMethod: 'perimeter_wall',
    defaultFactor: 1,
    elementPrefix: 'جدار/غرفة',
    supportsDeduction: true,
    supportsWaste: true,
    isPrimaryChip: true,
    sortOrder: 120,
    keywords: ['سيراميك جدران', 'سيراميك حائط', 'بلاط جدران', 'خلاء', 'حمام', 'مطبخ'],
  },
  {
    boqKey: 'floorCeramic',
    name: 'سيراميك أرضيات',
    chipLabel: 'سيراميك أرضيات',
    unit: 'م²',
    category: 'الأرضيات والدرج',
    calcMethod: 'area_lw',
    defaultFactor: 1,
    elementPrefix: 'أرضية',
    supportsDeduction: true,
    supportsWaste: true,
    isPrimaryChip: true,
    sortOrder: 130,
    keywords: ['سيراميك ارضيات', 'سيراميك ارضية', 'ارضيات', 'سيراميك'],
  },
  {
    boqKey: 'floorGrinding',
    name: 'جلي أرضيات',
    chipLabel: 'جلي أرضيات',
    unit: 'م²',
    category: 'الأرضيات والدرج',
    calcMethod: 'area_lw',
    defaultFactor: 1,
    elementPrefix: 'أرضية',
    sortOrder: 132,
    keywords: ['جلي ارضيات', 'جلي بلاط', 'تلميع'],
  },
  {
    boqKey: 'floorTiles',
    name: 'توريد بلاط',
    chipLabel: 'توريد بلاط',
    unit: 'م²',
    category: 'الأرضيات والدرج',
    calcMethod: 'area_lw',
    defaultFactor: 1,
    elementPrefix: 'أرضية',
    supportsWaste: true,
    sortOrder: 134,
    keywords: ['بلاط', 'توريد بلاط', 'موزاييك', 'ارضيات'],
  },
  {
    boqKey: 'floorGranite',
    name: 'توريد غرانيت',
    unit: 'م²',
    category: 'الأرضيات والدرج',
    calcMethod: 'area_lw',
    defaultFactor: 1,
    elementPrefix: 'أرضية',
    supportsWaste: true,
    sortOrder: 136,
    keywords: ['غرانيت', 'جرانيت', 'رخام ارضيات'],
  },

  // 23-27: اللياسة والمباني والهدم
  {
    boqKey: 'plaster',
    name: 'طينة / لياسة',
    chipLabel: 'لياسة / زريقة',
    unit: 'م²',
    category: 'البلوك والطينة والهدم',
    calcMethod: 'perimeter_wall',
    defaultFactor: 1,
    elementPrefix: 'جدار/غرفة',
    supportsDeduction: true,
    isPrimaryChip: true,
    sortOrder: 140,
    keywords: ['لياسة', 'زريقة', 'طينة', 'مساح', 'ورقة', 'اصلاحات طينة'],
  },
  {
    boqKey: 'block20',
    name: 'بناء بلوك 20',
    chipLabel: 'مباني بلوك 20',
    unit: 'م²',
    category: 'البلوك والطينة والهدم',
    calcMethod: 'area_wh',
    defaultFactor: 1,
    elementPrefix: 'جدار بلوك',
    supportsDeduction: true,
    isPrimaryChip: true,
    sortOrder: 150,
    keywords: ['مباني بلوك', 'بناء بلوك 20', 'بلوك', 'طوب', 'حائط'],
  },
  {
    boqKey: 'block15',
    name: 'بناء بلوك 15',
    unit: 'م²',
    category: 'البلوك والطينة والهدم',
    calcMethod: 'area_wh',
    defaultFactor: 1,
    elementPrefix: 'جدار بلوك',
    supportsDeduction: true,
    sortOrder: 152,
    keywords: ['مباني بلوك 15', 'بناء بلوك 15', 'بلوك 15'],
  },
  {
    boqKey: 'block10',
    name: 'بناء بلوك 10',
    unit: 'م²',
    category: 'البلوك والطينة والهدم',
    calcMethod: 'area_wh',
    defaultFactor: 1,
    elementPrefix: 'قاطع بلوك',
    supportsDeduction: true,
    sortOrder: 154,
    keywords: ['مباني بلوك 10', 'بناء بلوك 10', 'بلوك 10', 'قاطع'],
  },
  {
    boqKey: 'demolition',
    name: 'هدم بلوك',
    unit: 'م²',
    category: 'البلوك والطينة والهدم',
    calcMethod: 'area_wh',
    defaultFactor: 1,
    elementPrefix: 'جدار هدم',
    sortOrder: 158,
    keywords: ['هدم', 'تكسير', 'ازالة بلوك'],
  },
  {
    boqKey: 'custom::أعمدة وبيتون::م³',
    name: 'أعمدة وبيتون',
    chipLabel: 'أعمدة وبيتون',
    unit: 'م³',
    category: 'الأعمال الإنشائية',
    calcMethod: 'volume',
    defaultFactor: 1,
    elementPrefix: 'عمود',
    isPrimaryChip: true,
    sortOrder: 159,
    keywords: ['اعمدة', 'أعمدة', 'بيتون', 'خرسانة', 'عمود', 'باطون', 'صب'],
  },

  // 28-29: الدرج
  {
    boqKey: 'stairSteps',
    name: 'قائمة + نائمة (درج)',
    chipLabel: 'درج',
    unit: 'م²',
    category: 'الأرضيات والدرج',
    calcMethod: 'stair_steps',
    defaultFactor: 1,
    elementPrefix: 'شاحط درج',
    isPrimaryChip: true,
    sortOrder: 160,
    keywords: ['درج', 'بيت درج', 'قائمة', 'نائمة', 'سلم'],
  },
  {
    boqKey: 'stairLanding',
    name: 'استراحة درج',
    unit: 'م²',
    category: 'الأرضيات والدرج',
    calcMethod: 'area_lw',
    defaultFactor: 1,
    elementPrefix: 'استراحة',
    sortOrder: 165,
    keywords: ['استراحة درج', 'بسطة درج', 'صحن درج'],
  },

  // 30-34: الدهان والأسقف
  {
    boqKey: 'wallPaint',
    name: 'دهان جدران',
    chipLabel: 'دهان',
    unit: 'م²',
    category: 'الجدران والأسقف',
    calcMethod: 'perimeter_wall',
    defaultFactor: 1,
    elementPrefix: 'غرفة/جدار',
    supportsDeduction: true,
    isPrimaryChip: true,
    sortOrder: 170,
    keywords: ['دهان', 'طلاء', 'دهان جدران', 'املشن', 'زياتي'],
  },
  {
    boqKey: 'ceilingPaint',
    name: 'دهان أسقف',
    chipLabel: 'دهان أسقف',
    unit: 'م²',
    category: 'الجدران والأسقف',
    calcMethod: 'area_lw',
    defaultFactor: 1,
    elementPrefix: 'سقف',
    isPrimaryChip: true,
    sortOrder: 175,
    keywords: ['دهان اسقف', 'سقف', 'اسقف'],
  },
  {
    boqKey: 'ceilingCeramic',
    name: 'سيراميك أسقف',
    unit: 'م²',
    category: 'الجدران والأسقف',
    calcMethod: 'area_lw',
    defaultFactor: 1,
    elementPrefix: 'سقف',
    supportsWaste: true,
    sortOrder: 178,
    keywords: ['سيراميك اسقف', 'سقف سيراميك'],
  },
  {
    boqKey: 'ceilingTiles60',
    name: 'بلاطات 60*60',
    chipLabel: 'بلاطات 60*60',
    unit: 'م²',
    category: 'الجدران والأسقف',
    calcMethod: 'area_lw',
    defaultFactor: 1,
    elementPrefix: 'سقف مستعار',
    sortOrder: 180,
    keywords: ['بلاطات 60', 'سقف مستعار', 'ارمسترونغ'],
  },
  {
    boqKey: 'ceilingGypsum',
    name: 'جبسن بورد',
    chipLabel: 'جبسن بورد',
    unit: 'م²',
    category: 'الجدران والأسقف',
    calcMethod: 'area_lw',
    defaultFactor: 1,
    elementPrefix: 'سقف جبس',
    sortOrder: 185,
    keywords: ['جبسن بورد', 'جيبسن بورد', 'جبس'],
  },

  // 35-38: الأعمال الخارجية والعزل
  {
    boqKey: 'tyrolean',
    name: 'رشة تيرولية',
    chipLabel: 'رشة تيرولية',
    unit: 'م²',
    category: 'أعمال الكتلة العامة',
    calcMethod: 'area_wh',
    defaultFactor: 1,
    elementPrefix: 'واجهة',
    supportsDeduction: true,
    sortOrder: 190,
    keywords: ['رشة', 'تيرولية', 'واجهات'],
  },
  {
    boqKey: 'roofWpGravelRolls',
    name: 'رولات زفت مبحص',
    chipLabel: 'عزل أسطح',
    unit: 'م²',
    category: 'أعمال الكتلة العامة',
    calcMethod: 'area_lw',
    defaultFactor: 1,
    elementPrefix: 'سطح',
    isPrimaryChip: true,
    sortOrder: 195,
    keywords: ['عزل', 'رولات زفت', 'مبحص', 'سطح'],
  },
  {
    boqKey: 'roofWpBitumen4mm',
    name: 'رولات زفت سماكة 4 مم',
    unit: 'م²',
    category: 'أعمال الكتلة العامة',
    calcMethod: 'area_lw',
    defaultFactor: 1,
    elementPrefix: 'سطح',
    sortOrder: 196,
    keywords: ['عزل', 'زفت 4 مم', 'سطح'],
  },
  {
    boqKey: 'roofWpAcrylicFiber',
    name: 'عزل باستخدام عزل الأسمنتي ( الأكريلكي ) مع حشوة فايبر',
    unit: 'م²',
    category: 'أعمال الكتلة العامة',
    calcMethod: 'area_lw',
    defaultFactor: 1,
    elementPrefix: 'سطح',
    sortOrder: 197,
    keywords: ['عزل اسمنتي', 'اكريلكي', 'فايبر'],
  },
  {
    boqKey: 'roofWpThermalWater',
    name: 'تنفيذ عزل مائي وحراري متكامل للأسطح الأفقية والمائلة',
    unit: 'م²',
    category: 'أعمال الكتلة العامة',
    calcMethod: 'area_lw',
    defaultFactor: 1,
    elementPrefix: 'سطح',
    sortOrder: 198,
    keywords: ['عزل مائي', 'عزل حراري', 'اسطح'],
  },
  {
    boqKey: 'roofTiles',
    name: 'قرميد',
    unit: 'م²',
    category: 'أعمال الكتلة العامة',
    calcMethod: 'area_lw',
    defaultFactor: 1,
    elementPrefix: 'سقف قرميد',
    sortOrder: 200,
    keywords: ['قرميد', 'سقف مائل'],
  },
  ...PREFAB_SUPPLY_OPTIONS.map((opt, idx) => ({
    boqKey: opt.boqKey,
    name: opt.label,
    unit: opt.unit,
    category: 'توريد مسبق الصنع',
    calcMethod: 'count' as QuickMeasureCalcMethod,
    defaultFactor: 1,
    elementPrefix: 'وحدة',
    sortOrder: 300 + idx,
    keywords: ['مسبق الصنع', 'مسبق صنع', 'كرفان', opt.label],
  })),
];

export const PRIMARY_QUICK_CHIPS: QuickMeasureCatalogPreset[] = QUICK_MEASURE_CATALOG.filter(
  (item) => item.isPrimaryChip
).sort((a, b) => a.sortOrder - b.sortOrder);

export function getQuickMeasurePreset(boqKey: string): QuickMeasureCatalogPreset | undefined {
  return QUICK_MEASURE_CATALOG.find((item) => item.boqKey === boqKey);
}

function normalizeArabicSearch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

export function searchQuickMeasureCatalog(
  query: string,
  existingItems: QuickMeasureItem[] = []
): QuickMeasureCatalogPreset[] {
  const q = normalizeArabicSearch(query);

  // Merge user-added custom items into searchable list
  const standardKeys = new Set(QUICK_MEASURE_CATALOG.map((p) => p.boqKey));
  const customPresets: QuickMeasureCatalogPreset[] = existingItems
    .filter((it) => !standardKeys.has(it.boqKey))
    .map((it, idx) => ({
      boqKey: it.boqKey,
      name: it.name,
      unit: it.unit,
      category: it.category || 'بنود مضافة جديدة',
      calcMethod: it.calcMethod,
      defaultFactor: it.defaultFactor || 1,
      elementPrefix: 'عنصر',
      supportsDeduction: it.unit === 'م²',
      supportsWaste: it.unit === 'م²',
      sortOrder: 500 + idx,
      keywords: [it.name, it.unit, 'مضاف جديد'],
    }));

  const combined = [...QUICK_MEASURE_CATALOG, ...customPresets].sort(
    (a, b) => a.sortOrder - b.sortOrder
  );

  if (!q) return combined;

  return combined.filter((item) => {
    const haystack = normalizeArabicSearch(
      `${item.name} ${item.chipLabel || ''} ${item.category} ${item.unit} ${item.keywords.join(' ')}`
    );
    return q.split(' ').every((part) => haystack.includes(part));
  });
}

export function generateQuickMeasureAutoNote(
  item: Pick<QuickMeasureItem, 'boqKey' | 'name' | 'unit' | 'calcMethod'>,
  el: QuickMeasureElement
): string {
  const qty = round2(calcQuickMeasureElementQty(item.calcMethod, el));
  const qtyStr = formatNum(qty);
  const factor = safeNum(el.conversionFactor) > 0 ? safeNum(el.conversionFactor) : 1;
  const ded = safeNum(el.deductionArea);
  const waste = Math.max(0, safeNum(el.wastePercent));
  const l = formatNum(safeNum(el.length));
  const w = formatNum(safeNum(el.width));
  const h = formatNum(safeNum(el.height));
  const c = formatNum(safeNum(el.count));

  if (el.calcMode === 'direct' || item.calcMethod === 'direct') {
    const base = formatNum(safeNum(el.directQty));
    const factorPart = factor !== 1 ? ` × معامل التحويل ${formatNum(factor)}` : '';
    const dedPart = ded > 0 ? ` مع خصم تنزيلات ${formatNum(ded)} ${item.unit}` : '';
    const wastePart = waste > 0 ? ` مع إضافة نسبة هدر ${formatNum(waste)}%` : '';
    return `تم اعتماد الكمية المباشرة (${base}${factorPart})${dedPart}${wastePart} = ${qtyStr} ${item.unit}`;
  }

  // 1. الحديد (أبواب حديد / نوافذ حديد / حمايات حديد)
  if (
    item.calcMethod === 'iron_weight' ||
    item.boqKey === 'doorsIronSingle' ||
    item.boqKey === 'doorsIronDouble' ||
    item.boqKey === 'windowsIron' ||
    item.boqKey === 'ironGrilles'
  ) {
    return `تم الحساب بالأبعاد (${l} × ${w} × ${c}) وعلى مبدأ كل 1 م² يساوي ${formatNum(factor)} كغ = ${qtyStr} كغ`;
  }

  // 2. الألمنيوم والخشب
  if (
    item.boqKey === 'doorsWood' ||
    item.boqKey === 'doorsAluminum' ||
    item.boqKey === 'windowsAluminum' ||
    item.boqKey === 'windowsMaintIron'
  ) {
    if (factor !== 1) {
      return `تم حساب المساحة بالأبعاد (${l} × ${w} × ${c} × معامل ${formatNum(factor)}) = ${qtyStr} ${item.unit}`;
    }
    return `تم حساب المساحة بالأبعاد (${l} × ${w} × ${c}) = ${qtyStr} ${item.unit}`;
  }

  // 3. اللياسة / الطينة والدهان والرشة
  if (
    item.boqKey === 'plaster' ||
    item.boqKey === 'wallPaint' ||
    item.boqKey === 'ceilingPaint' ||
    item.boqKey === 'tyrolean'
  ) {
    let baseDesc = '';
    if (item.calcMethod === 'perimeter_wall' && el.wallSubMode !== 'single_wall') {
      baseDesc = `تم حساب المساحة الإجمالية لمحيط الجدران 2 × (${l} + ${w}) × الارتفاع ${h} × العدد ${c}`;
    } else if (item.calcMethod === 'perimeter_wall') {
      baseDesc = `تم حساب المساحة الإجمالية بالأبعاد (${l} × ${h} × ${c})`;
    } else {
      baseDesc = `تم حساب المساحة الإجمالية بالأبعاد (${l} × ${w} × ${c})`;
    }
    const factorPart = factor !== 1 ? ` × معامل ${formatNum(factor)}` : '';
    const dedPart = ded > 0 ? ` مع خصم تنزيلات بمقدار ${formatNum(ded)} م²` : '';
    return `${baseDesc}${factorPart}${dedPart} = ${qtyStr} ${item.unit}`;
  }

  // 4. السيراميك والبلاط والغرانيت والجلي
  if (
    item.boqKey === 'wallCeramic' ||
    item.boqKey === 'floorCeramic' ||
    item.boqKey === 'floorTiles' ||
    item.boqKey === 'floorGranite' ||
    item.boqKey === 'ceilingCeramic' ||
    item.boqKey === 'floorGrinding'
  ) {
    let baseDesc = '';
    if (item.calcMethod === 'perimeter_wall' && el.wallSubMode !== 'single_wall') {
      baseDesc = `تم حساب المساحة بالأبعاد لمحيط الجدران 2 × (${l} + ${w}) × ${h} × ${c}`;
    } else if (item.calcMethod === 'perimeter_wall') {
      baseDesc = `تم حساب المساحة بالأبعاد (${l} × ${h} × ${c})`;
    } else {
      baseDesc = `تم حساب المساحة بالأبعاد (${l} × ${w} × ${c})`;
    }
    const dedPart = ded > 0 ? ` مع خصم تنزيلات ${formatNum(ded)} م²` : '';
    const wastePart = waste > 0 ? ` ومع إضافة نسبة هدر ${formatNum(waste)}%` : '';
    return `${baseDesc}${dedPart}${wastePart} = ${qtyStr} ${item.unit}`;
  }

  // 5. الدرج والنعلات والملابن والأطوال
  if (item.calcMethod === 'stair_steps') {
    return `تم الحساب لعدد (${c}) درجة × (طول ${l} × 0.30 نائمة + طول ${l} × 0.15 قائمة) = ${qtyStr} م²`;
  }
  if (item.calcMethod === 'stair_skirting') {
    return `تم الحساب لعدد (${c}) درجة × (2 × 0.30 م) = ${qtyStr} م.ط`;
  }
  if (item.calcMethod === 'perimeter_linear') {
    return `تم الحساب بالمحيط 2 × (${l} + ${w}) × ${c} = ${qtyStr} ${item.unit}`;
  }
  if (item.calcMethod === 'linear') {
    const factorPart = factor !== 1 ? ` × معامل ${formatNum(factor)}` : '';
    return `تم الحساب بالطول (${l} × ${c}${factorPart}) = ${qtyStr} ${item.unit}`;
  }
  if (item.calcMethod === 'count') {
    const factorPart = factor !== 1 ? ` × معامل ${formatNum(factor)}` : '';
    return `تم الحساب بالعدد (${c}${factorPart}) = ${qtyStr} ${item.unit}`;
  }
  if (item.calcMethod === 'volume') {
    const factorPart = factor !== 1 ? ` × معامل ${formatNum(factor)}` : '';
    return `تم حساب الحجم بالأبعاد (${l} × ${w} × ${h} × ${c}${factorPart}) = ${qtyStr} ${item.unit}`;
  }

  // 6. باقي البنود (مباني بلوك، أسقف، عزل، بنود مضافة بأبعاد)
  const dimText =
    item.calcMethod === 'perimeter_wall'
      ? el.wallSubMode === 'single_wall'
        ? `${l} × ${h} × ${c}`
        : `2 × (${l} + ${w}) × ${h} × ${c}`
      : `${l} × ${w} × ${c}`;
  const factorPart = factor !== 1 ? ` × معامل ${formatNum(factor)}` : '';
  const dedPart = ded > 0 ? ` مع خصم تنزيلات ${formatNum(ded)} ${item.unit}` : '';
  const wastePart = waste > 0 ? ` مع نسبة هدر ${formatNum(waste)}%` : '';
  return `تم الحساب بالأبعاد (${dimText}${factorPart})${dedPart}${wastePart} = ${qtyStr} ${item.unit}`;
}

export function mergeAutoNoteWithUserNote(
  prevAuto: string,
  prevSiteNote: string,
  nextAuto: string
): string {
  const pAuto = (prevAuto || '').trim();
  const pSite = (prevSiteNote || '').trim();
  if (!pSite || pSite === pAuto) {
    return nextAuto;
  }
  if (pAuto && pSite.startsWith(pAuto)) {
    const extra = pSite.slice(pAuto.length).trimStart();
    return extra ? `${nextAuto} ${extra}` : nextAuto;
  }
  return prevSiteNote;
}

export function createQuickMeasureElement(
  itemMeta: Pick<QuickMeasureItem, 'boqKey' | 'name' | 'unit' | 'calcMethod' | 'defaultFactor'>,
  index: number,
  prefix = 'عنصر',
  previousElement?: QuickMeasureElement
): QuickMeasureElement {
  const base: QuickMeasureElement = {
    id: createId('qmel'),
    label: `${prefix} ${index}`,
    calcMode: previousElement?.calcMode || (itemMeta.calcMethod === 'direct' ? 'direct' : 'dims'),
    wallSubMode:
      previousElement?.wallSubMode ||
      (itemMeta.calcMethod === 'perimeter_wall' ? 'room_perimeter' : undefined),
    length: previousElement ? safeNum(previousElement.length) : 0,
    width: previousElement ? safeNum(previousElement.width) : 0,
    height:
      previousElement !== undefined
        ? safeNum(previousElement.height)
        : itemMeta.calcMethod === 'perimeter_wall'
        ? 3
        : itemMeta.calcMethod === 'volume'
        ? 0.2
        : 0,
    count: previousElement ? Math.max(1, safeNum(previousElement.count) || 1) : 1,
    directQty: previousElement ? safeNum(previousElement.directQty) : 0,
    conversionFactor: previousElement
      ? safeNum(previousElement.conversionFactor) || itemMeta.defaultFactor || 1
      : itemMeta.defaultFactor || 1,
    deductionArea: previousElement ? safeNum(previousElement.deductionArea) : 0,
    wastePercent: previousElement ? safeNum(previousElement.wastePercent) : 0,
    autoNote: '',
    siteNotes: '',
  };

  const autoNote = generateQuickMeasureAutoNote(itemMeta, base);
  base.autoNote = autoNote;
  base.siteNotes = autoNote;
  return base;
}

export function createQuickMeasureItemFromPreset(
  preset: QuickMeasureCatalogPreset,
  itemKind: QuickMeasureItemKind = 'basic'
): QuickMeasureItem {
  const itemMeta = {
    boqKey: preset.boqKey,
    name: preset.name,
    unit: preset.unit,
    calcMethod: preset.calcMethod,
    defaultFactor: preset.defaultFactor,
  };
  const firstEl = createQuickMeasureElement(itemMeta, 1, preset.elementPrefix);
  return {
    id: createId('qmi'),
    boqKey: preset.boqKey,
    name: preset.name,
    unit: preset.unit,
    category: preset.category,
    itemKind,
    calcMethod: preset.calcMethod,
    defaultFactor: preset.defaultFactor,
    elements: [firstEl],
    updatedAt: new Date().toISOString(),
  };
}

export function createNewAddedQuickMeasureItem(params: {
  name: string;
  unit: string;
  calcMethod: QuickMeasureCalcMethod;
  calcMode: 'dims' | 'direct';
  length: number;
  width: number;
  height: number;
  count: number;
  directQty: number;
  conversionFactor: number;
  deductionArea?: number;
  wastePercent?: number;
  siteNotes?: string;
}): QuickMeasureItem {
  const trimmedName = params.name.trim();
  const key = customItemKey(trimmedName, params.unit as import('../types/boq').CustomItemUnit);
  const factor = safeNum(params.conversionFactor) > 0 ? safeNum(params.conversionFactor) : 1;
  const item: QuickMeasureItem = {
    id: createId('qmi'),
    boqKey: key,
    name: trimmedName,
    unit: params.unit,
    category: 'بنود مضافة جديدة',
    itemKind: 'added',
    calcMethod: params.calcMethod,
    defaultFactor: factor,
    elements: [],
    updatedAt: new Date().toISOString(),
  };

  const el: QuickMeasureElement = {
    id: createId('qmel'),
    label: `${trimmedName} 1`,
    calcMode: params.calcMode,
    wallSubMode: params.calcMethod === 'perimeter_wall' ? 'room_perimeter' : undefined,
    length: safeNum(params.length),
    width: safeNum(params.width),
    height: safeNum(params.height),
    count: Math.max(1, safeNum(params.count) || 1),
    directQty: safeNum(params.directQty),
    conversionFactor: factor,
    deductionArea: safeNum(params.deductionArea),
    wastePercent: safeNum(params.wastePercent),
    autoNote: '',
    siteNotes: '',
  };

  const autoNote = generateQuickMeasureAutoNote(item, el);
  el.autoNote = autoNote;
  el.siteNotes = params.siteNotes?.trim() ? `${autoNote} — ${params.siteNotes.trim()}` : autoNote;
  item.elements = [el];
  return item;
}

export function getQuickMeasureItemTotalQty(item: QuickMeasureItem): number {
  return item.elements.reduce(
    (sum, el) => sum + calcQuickMeasureElementQty(item.calcMethod, el),
    0
  );
}

export function getItemKindLabel(kind: QuickMeasureItemKind): string {
  switch (kind) {
    case 'added':
      return 'مضاف جديد';
    case 'modified_spec':
      return 'تعديل توصيف';
    case 'basic':
    default:
      return 'أساسي';
  }
}

export function formatElementDimensionSummary(
  calcMethod: QuickMeasureCalcMethod,
  el: QuickMeasureElement
): string {
  if (el.calcMode === 'direct' || calcMethod === 'direct') {
    return 'كمية مباشرة';
  }
  const l = formatNum(safeNum(el.length));
  const w = formatNum(safeNum(el.width));
  const h = formatNum(safeNum(el.height));
  switch (calcMethod) {
    case 'perimeter_wall':
      return el.wallSubMode === 'single_wall' ? `${l}×${h}م` : `محيط (${l}+${w})×${h}م`;
    case 'volume':
      return `${l}×${w}×${h}م`;
    case 'linear':
      return `طول ${l}م`;
    case 'stair_steps':
    case 'stair_skirting':
      return `طول درجة ${l}م`;
    case 'count':
      return 'بالعدد';
    default:
      return `${l}×${w}م`;
  }
}
