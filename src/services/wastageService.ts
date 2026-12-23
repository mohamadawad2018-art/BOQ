import type { Project } from '../types/boq';
import { STANDARD_BOQ_COLUMNS, collectProjectCustomColumns } from '../utils/calculations';

export interface WastageItemDef {
  key: string;
  label: string;
  unit: string;
  category: string;
}

export interface WastageSettings {
  percentages: Record<string, number>;
  includeInExcelExport: boolean;
  updatedAt: number;
}

const STORAGE_KEY = 'boq_wastage_settings_v1';

const MECHANICS_WASTAGE_ITEMS: WastageItemDef[] = [
  // سواد الصحية والبياضات
  { key: 'mep_plumbing_squat', label: 'كرسي عربي / مرحاض مع كامل الإكسسوارات', unit: 'عدد', category: 'سواد الصحية والبياضات' },
  { key: 'mep_plumbing_sink', label: 'مغسلة يد مع خلاط وإكسسوارات', unit: 'عدد', category: 'سواد الصحية والبياضات' },
  { key: 'mep_plumbing_shower', label: 'دش استحمام مع خلاط ومصرف', unit: 'عدد', category: 'سواد الصحية والبياضات' },
  { key: 'mep_plumbing_pvc4', label: 'أنابيب صرف صحي PVC قطر 4 إنش', unit: 'م.ط', category: 'سواد الصحية والبياضات' },
  { key: 'mep_plumbing_pvc3', label: 'أنابيب صرف صحي PVC قطر 3 إنش', unit: 'م.ط', category: 'سواد الصحية والبياضات' },
  { key: 'mep_plumbing_pvc2', label: 'أنابيب صرف صحي PVC قطر 2 إنش', unit: 'م.ط', category: 'سواد الصحية والبياضات' },
  { key: 'mep_plumbing_ppr', label: 'أنابيب تغذية مياه PPR', unit: 'م.ط', category: 'سواد الصحية والبياضات' },
  // التكييف والتهوية
  { key: 'mep_hvac_ac', label: 'وحدات تكييف منفصلة (AC)', unit: 'طن / وحدة', category: 'التكييف والتهوية' },
  { key: 'mep_hvac_vrf', label: 'أنظمة تكييف مركزي (VRF)', unit: 'طن / وحدة', category: 'التكييف والتهوية' },
  { key: 'mep_hvac_copper', label: 'أنابيب نحاس للتكييف والعزل', unit: 'م.ط', category: 'التكييف والتهوية' },
  { key: 'mep_exhaust_fan', label: 'مراوح شفط وطرد هواء', unit: 'عدد', category: 'التكييف والتهوية' },
  { key: 'mep_vent_fan', label: 'مراوح تهوية وتغذية هواء', unit: 'عدد', category: 'التكييف والتهوية' },
  { key: 'mep_vent_duct', label: 'قنوات ومجاري الهواء (Duct)', unit: 'م²', category: 'التكييف والتهوية' },
  { key: 'mep_vent_diffuser', label: 'ناشرات وجريلات هواء (Diffusers)', unit: 'عدد', category: 'التكييف والتهوية' },
];

const listeners = new Set<(settings: WastageSettings) => void>();

export function clampWastagePercent(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(Math.min(100, Math.max(0, val)) * 100) / 100;
}

export function getAllWastageCatalogItems(project?: Project | null): WastageItemDef[] {
  const std: WastageItemDef[] = STANDARD_BOQ_COLUMNS.map((c) => ({
    key: c.key as string,
    label: c.label,
    unit: c.unit,
    category: c.category,
  }));

  const customItems: WastageItemDef[] = [];
  const seenKeys = new Set(std.map((it) => it.key));

  if (project) {
    for (const col of collectProjectCustomColumns(project)) {
      if (!seenKeys.has(col.key)) {
        seenKeys.add(col.key);
        customItems.push({
          key: col.key,
          label: col.name,
          unit: col.unit,
          category: 'بنود مخصصة',
        });
      }
    }
  }

  return [...std, ...customItems, ...MECHANICS_WASTAGE_ITEMS];
}

export function loadWastageSettings(): WastageSettings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { percentages: {}, includeInExcelExport: false, updatedAt: Date.now() };
    }
    const parsed = JSON.parse(raw) as Partial<WastageSettings>;
    const percentages: Record<string, number> = {};
    if (parsed.percentages && typeof parsed.percentages === 'object') {
      for (const [k, v] of Object.entries(parsed.percentages)) {
        const num = Number(v);
        if (Number.isFinite(num) && num > 0) {
          percentages[k] = clampWastagePercent(num);
        }
      }
    }
    return {
      percentages,
      includeInExcelExport: parsed.includeInExcelExport === true,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return { percentages: {}, includeInExcelExport: false, updatedAt: Date.now() };
  }
}

export function saveWastageSettings(settings: WastageSettings): WastageSettings {
  const cleanPct: Record<string, number> = {};
  for (const [k, v] of Object.entries(settings.percentages || {})) {
    const clamped = clampWastagePercent(Number(v));
    if (clamped > 0) {
      cleanPct[k] = clamped;
    }
  }
  const clean: WastageSettings = {
    percentages: cleanPct,
    includeInExcelExport: Boolean(settings.includeInExcelExport),
    updatedAt: Date.now(),
  };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // ignore quota errors
  }
  listeners.forEach((cb) => cb(clean));
  return clean;
}

export function subscribeWastageSettings(cb: (settings: WastageSettings) => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function getWastagePercentForKey(key: string, percentages?: Record<string, number>): number {
  const map = percentages ?? loadWastageSettings().percentages;
  const val = map?.[key];
  return Number.isFinite(val) && val > 0 ? clampWastagePercent(val) : 0;
}

export function setIncludeWastageInExcelExport(include: boolean): WastageSettings {
  const current = loadWastageSettings();
  return saveWastageSettings({ ...current, includeInExcelExport: include });
}
