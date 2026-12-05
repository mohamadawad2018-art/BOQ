import { AppWorkspaceState, Block, MasterPriceRegistry, Project } from '../types/boq';
import { createEmptyDemolition, createEmptyMasonry, createId, createNewSpace } from '../utils/calculations';
import { createDefaultMechanicsState, normalizeMechanicsState } from '../utils/mechanicsDefaults';
import { getManyPhotoData, savePhotoData } from './photoStorageService';

const STORAGE_KEY = 'boq_site_surveyor_workspace_v1';

/**
 * Modular Storage Adapter Interface.
 * Ready to plug in a FirebaseFirestoreAdapter later without modifying UI components.
 */
export interface StorageAdapter {
  loadWorkspace(): AppWorkspaceState | null;
  saveWorkspace(state: AppWorkspaceState): void;
  clearWorkspace(): void;
}

class LocalStorageAdapter implements StorageAdapter {
  loadWorkspace(): AppWorkspaceState | null {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as AppWorkspaceState;
      if (!parsed || !Array.isArray(parsed.projects) || parsed.projects.length === 0) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  saveWorkspace(state: AppWorkspaceState): void {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      console.error('Failed to persist BOQ workspace to localStorage:', err);
    }
  }

  clearWorkspace(): void {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }
}

export function createNewBlock(name = 'بناء جديد'): Block {
  const now = new Date().toISOString();
  return {
    id: createId('blk'),
    name,
    isClosed: false,
    generalNotes: '',
    floors: [
      {
        id: createId('flr'),
        name: 'طابق أرضي',
        spaces: [],
      },
    ],
    generalWorks: {
      roofWaterproofingMode: 'none',
      roofWaterproofingManual: 0,
      roofTilesArea: 0,
      tyroleanMode: 'facades',
      facades: [],
      perimeterLength: 0,
      totalFloorsHeight: 0,
      deductExteriorOpenings: true,
      customItems: [],
    },
    createdAt: now,
    updatedAt: now,
  };
}

export const DEFAULT_MASTER_UNIT_PRICES: Record<string, number> = {
  skirting: 4,
  stairSkirting: 15,
  marbleThresholds: 15,
};

function mergeDefaultMasterPrices(existing?: MasterPriceRegistry): MasterPriceRegistry {
  if (!existing) {
    return createDefaultPriceRegistry();
  }
  const mergedPrices: Record<string, number> = { ...existing.unitPrices };
  for (const [k, v] of Object.entries(DEFAULT_MASTER_UNIT_PRICES)) {
    if (mergedPrices[k] === undefined) {
      mergedPrices[k] = v;
    }
  }
  return {
    ...existing,
    unitPrices: mergedPrices,
  };
}

export function createDefaultPriceRegistry(): MasterPriceRegistry {
  return {
    currency: 'USD',
    unitPrices: { ...DEFAULT_MASTER_UNIT_PRICES },
    pinnedForAllProjects: true,
    updatedAt: new Date().toISOString(),
  };
}

export function createBlankProject(name = '', priceRegistry?: MasterPriceRegistry): Project {
  const today = new Date().toISOString().slice(0, 10);
  return {
    id: createId('prj'),
    name,
    location: '',
    date: today,
    generalNotes: '',
    blocks: [createNewBlock('البناء 1')],
    unitPrices: priceRegistry?.pinnedForAllProjects ? { ...priceRegistry.unitPrices } : {},
    currency: priceRegistry?.currency || 'USD',
    status: 'active',
    updatedAt: new Date().toISOString(),
  };
}

function createStarterWorkspace(): AppWorkspaceState {
  const today = new Date().toISOString().slice(0, 10);
  const officeSpace = createNewSpace('مكتب الإدارة 101', 'office_dorm');
  officeSpace.length = 5.5;
  officeSpace.width = 4.2;
  officeSpace.height = 3.2;
  officeSpace.multiplier = 2;
  officeSpace.note = 'غرفتان متماثلتان في الجناح الشرقي';
  officeSpace.doors = [
    { id: createId('dr'), type: 'wood', width: 1.0, height: 2.0, count: 1 },
  ];
  officeSpace.windows = [
    {
      id: createId('wn'),
      type: 'aluminum',
      width: 1.6,
      height: 1.4,
      count: 2,
      hasIronGrille: true,
      hasMarbleSill: true,
    },
  ];
  officeSpace.extraPlaster = 4.5;

  const bathSpace = createNewSpace('مجموعة حمامات الطابق الأرضي', 'bathrooms');
  bathSpace.length = 5.0;
  bathSpace.width = 3.2;
  bathSpace.height = 3.0;
  bathSpace.subRooms = [
    { id: createId('sub'), label: 'خلاء 1', length: 1.5, width: 1.2, height: 2.0 },
    { id: createId('sub'), label: 'خلاء 2', length: 0, width: 0, height: 2.0 },
    { id: createId('sub'), label: 'خلاء 3', length: 0, width: 0, height: 2.0 },
  ];
  bathSpace.doors = [
    { id: createId('dr'), type: 'aluminum', width: 0.8, height: 2.0, count: 3 },
  ];
  bathSpace.windows = [
    {
      id: createId('wn'),
      type: 'aluminum',
      width: 0.6,
      height: 0.6,
      count: 2,
      hasIronGrille: true,
      hasMarbleSill: false,
    },
  ];
  bathSpace.block10 = {
    ...createEmptyMasonry(),
    mode: 'dims',
    length: 3.2,
    height: 3.0,
    targetFinish: 'ceramic',
  };
  bathSpace.demolition = {
    ...createEmptyDemolition(),
    mode: 'direct',
    directArea: 4.0,
  };

  const block1 = createNewBlock('كتلة المكاتب والمهاجع');
  block1.generalNotes = 'يحتاج السطح لتنظيف قبل تنفيذ العزل، والواجهة الشرقية بحاجة لصيانة الرشة.';
  block1.floors = [
    {
      id: createId('flr'),
      name: 'طابق أرضي',
      spaces: [officeSpace, bathSpace],
    },
  ];
  block1.generalWorks.roofWaterproofingMode = 'auto';
  block1.generalWorks.facades = [
    { id: createId('fac'), label: 'الواجهة الأمامية', length: 18, height: 3.6 },
    { id: createId('fac'), label: 'الواجهة الجانبية', length: 12, height: 3.6 },
  ];

  const starterProject: Project = {
    id: createId('prj'),
    name: 'مشروع تأهيل المباني الإدارية',
    location: 'الموقع الرئيسي — القطاع الشمالي',
    date: today,
    generalNotes: 'الرفع الميداني الأولي لتحديد كميات أعمال التأهيل المعماري والإنشائي.',
    blocks: [block1],
    unitPrices: {},
    currency: 'USD',
    status: 'active',
    updatedAt: new Date().toISOString(),
  };

  return {
    version: 1,
    projects: [starterProject],
    activeProjectId: starterProject.id,
    trash: [],
    priceRegistry: createDefaultPriceRegistry(),
    priceHistory: [],
    mechanics: createDefaultMechanicsState(),
  };
}

class StorageService {
  private adapter: StorageAdapter;

  constructor(adapter: StorageAdapter = new LocalStorageAdapter()) {
    this.adapter = adapter;
  }

  /**
   * Swap storage backend (e.g., to Firebase Firestore adapter) at runtime.
   */
  setAdapter(adapter: StorageAdapter): void {
    this.adapter = adapter;
  }

  load(): AppWorkspaceState {
    const existing = this.adapter.loadWorkspace();
    if (existing) {
      return {
        ...existing,
        priceRegistry: mergeDefaultMasterPrices(existing.priceRegistry),
        priceHistory: Array.isArray(existing.priceHistory) ? existing.priceHistory : [],
        mechanics: normalizeMechanicsState(existing.mechanics),
      };
    }
    const starter = createStarterWorkspace();
    this.adapter.saveWorkspace(starter);
    return starter;
  }

  save(state: AppWorkspaceState): void {
    this.adapter.saveWorkspace(state);
  }

  async exportJSONBackup(state: AppWorkspaceState): Promise<void> {
    const photoIds: string[] = [];
    for (const p of state.projects) {
      for (const b of p.blocks) {
        for (const f of b.floors) {
          for (const ph of f.photos || []) photoIds.push(ph.id);
          for (const sp of f.spaces) {
            for (const ph of sp.photos || []) photoIds.push(ph.id);
          }
        }
      }
    }
    const photosData = photoIds.length > 0 ? await getManyPhotoData(photoIds) : {};
    const payload = JSON.stringify({ ...state, photosData }, null, 2);
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const dateStamp = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `BOQ_Backup_${dateStamp}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  async parseJSONBackup(rawText: string): Promise<AppWorkspaceState> {
    const parsed = JSON.parse(rawText) as Partial<
      AppWorkspaceState & { photosData?: Record<string, string> }
    >;
    if (!parsed || !Array.isArray(parsed.projects) || parsed.projects.length === 0) {
      throw new Error('ملف النسخة الاحتياطية غير صالح أو لا يحتوي على مشاريع.');
    }
    if (parsed.photosData && typeof parsed.photosData === 'object') {
      await Promise.all(
        Object.entries(parsed.photosData).map(async ([id, dataUrl]) => {
          if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/')) {
            await savePhotoData(id, dataUrl);
          }
        })
      );
    }
    const validActiveId = parsed.projects.some((p) => p.id === parsed.activeProjectId)
      ? (parsed.activeProjectId as string)
      : parsed.projects[0].id;

    return {
      version: parsed.version || 1,
      projects: parsed.projects,
      activeProjectId: validActiveId,
      trash: Array.isArray(parsed.trash) ? parsed.trash : [],
      priceRegistry: mergeDefaultMasterPrices(parsed.priceRegistry),
      priceHistory: Array.isArray(parsed.priceHistory) ? parsed.priceHistory : [],
      mechanics: normalizeMechanicsState(parsed.mechanics),
    };
  }
}

export const storageService = new StorageService();
