import { AppWorkspaceState, Block, MasterPriceRegistry, Project } from '../types/boq';
import {
  createEmptyDemolition,
  createEmptyMasonry,
  createId,
  createNewSpace,
  PREFAB_SUPPLY_OPTIONS,
} from '../utils/calculations';
import { createDefaultMechanicsState, normalizeMechanicsState } from '../utils/mechanicsDefaults';
import { downloadBlobOffline } from '../utils/mobileDownload';
import { getManyPhotoData, savePhotoData } from './photoStorageService';
import type { AppThemeConfig } from './themeService';

const STORAGE_KEY = 'boq_site_surveyor_workspace_v1';
const STORAGE_SAVED_AT_KEY = 'boq_site_surveyor_saved_at_v1';
const SHADOW_DB_NAME = 'boq_workspace_shadow_db_v1';
const SHADOW_STORE_NAME = 'workspace';
const SHADOW_RECORD_KEY = 'latest';

function openShadowDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(SHADOW_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SHADOW_STORE_NAME)) {
        db.createObjectStore(SHADOW_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Shadow DB error'));
  });
}

let shadowWriteTimer: ReturnType<typeof setTimeout> | null = null;
let shadowWriteInFlight = false;
let pendingShadowPayload: { state: AppWorkspaceState; savedAt: number } | null = null;

async function writeShadowWorkspaceNow(state: AppWorkspaceState, savedAt: number): Promise<void> {
  let db: IDBDatabase | null = null;
  try {
    db = await openShadowDb();
    const openedDb = db;
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        try {
          openedDb.close();
        } catch {
          // ignore close errors
        }
        resolve();
      };
      try {
        const tx = openedDb.transaction(SHADOW_STORE_NAME, 'readwrite');
        tx.objectStore(SHADOW_STORE_NAME).put({ state, savedAt }, SHADOW_RECORD_KEY);
        tx.oncomplete = done;
        tx.onerror = done;
        tx.onabort = done;
      } catch {
        done();
      }
    });
  } catch {
    if (db) {
      try {
        db.close();
      } catch {
        // ignore close errors
      }
    }
    // Ignore IndexedDB unavailability in restricted modes
  }
}

async function drainPendingShadowWrite(): Promise<void> {
  if (shadowWriteInFlight) return;
  shadowWriteInFlight = true;
  try {
    while (pendingShadowPayload) {
      const next = pendingShadowPayload;
      pendingShadowPayload = null;
      await writeShadowWorkspaceNow(next.state, next.savedAt);
    }
  } finally {
    shadowWriteInFlight = false;
  }
}

function scheduleShadowWorkspaceWrite(
  state: AppWorkspaceState,
  savedAt: number,
  immediate = false
): void {
  pendingShadowPayload = { state, savedAt };
  if (shadowWriteTimer !== null) {
    clearTimeout(shadowWriteTimer);
    shadowWriteTimer = null;
  }
  if (immediate) {
    void drainPendingShadowWrite();
    return;
  }
  shadowWriteTimer = setTimeout(() => {
    shadowWriteTimer = null;
    void drainPendingShadowWrite();
  }, 850);
}

async function readShadowWorkspace(): Promise<{ state: AppWorkspaceState; savedAt: number } | null> {
  try {
    const db = await openShadowDb();
    return await new Promise<{ state: AppWorkspaceState; savedAt: number } | null>((resolve) => {
      const tx = db.transaction(SHADOW_STORE_NAME, 'readonly');
      const req = tx.objectStore(SHADOW_STORE_NAME).get(SHADOW_RECORD_KEY);
      req.onsuccess = () => {
        const val = req.result as { state?: AppWorkspaceState; savedAt?: number } | undefined;
        if (
          val &&
          val.state &&
          Array.isArray(val.state.projects) &&
          val.state.projects.length > 0 &&
          typeof val.savedAt === 'number'
        ) {
          resolve({ state: val.state, savedAt: val.savedAt });
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
    });
  } catch {
    return null;
  }
}

function getLocalSavedAt(): number {
  try {
    const raw = window.localStorage.getItem(STORAGE_SAVED_AT_KEY);
    const num = raw ? Number(raw) : 0;
    return Number.isFinite(num) ? num : 0;
  } catch {
    return 0;
  }
}

/**
 * Modular Storage Adapter Interface.
 * Ready to plug in a FirebaseFirestoreAdapter later without modifying UI components.
 */
export interface StorageAdapter {
  loadWorkspace(): AppWorkspaceState | null;
  saveWorkspace(state: AppWorkspaceState, options?: { immediate?: boolean }): void;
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

  saveWorkspace(state: AppWorkspaceState, options?: { immediate?: boolean }): void {
    const savedAt = Date.now();
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      window.localStorage.setItem(STORAGE_SAVED_AT_KEY, String(savedAt));
      scheduleShadowWorkspaceWrite(state, savedAt, Boolean(options?.immediate));
    } catch (err) {
      console.error('Failed to persist BOQ workspace to localStorage:', err);
      scheduleShadowWorkspaceWrite(state, savedAt, true);
    }
  }

  clearWorkspace(): void {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
      window.localStorage.removeItem(STORAGE_SAVED_AT_KEY);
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
  roofWpGravelRolls: 8,
  roofWpBitumen4mm: 6,
  roofWpAcrylicFiber: 6.5,
  roofWpThermalWater: 7,
  ...Object.fromEntries(PREFAB_SUPPLY_OPTIONS.map((opt) => [opt.boqKey, opt.defaultPrice])),
  prefabTransport: 1,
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

export function createBlankProject(
  name = '',
  priceRegistry?: MasterPriceRegistry,
  buildingName = ''
): Project {
  const today = new Date().toISOString().slice(0, 10);
  const cleanBuildingName = buildingName.trim();
  return {
    id: createId('prj'),
    name,
    location: '',
    date: today,
    generalNotes: '',
    blocks: [createNewBlock(cleanBuildingName || 'البناء 1')],
    unitPrices: priceRegistry?.pinnedForAllProjects ? { ...priceRegistry.unitPrices } : {},
    currency: priceRegistry?.currency || 'USD',
    status: 'active',
    quickMeasureItems: [],
    quickMeasureBuildingName: cleanBuildingName,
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
  block1.generalWorks.roofWaterproofingType = 'gravel_rolls';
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

  private normalizeLoadedWorkspace(raw: AppWorkspaceState): AppWorkspaceState {
    const rawProjects = Array.isArray(raw.projects) && raw.projects.length > 0
      ? raw.projects
      : [createBlankProject('', raw.priceRegistry || createDefaultPriceRegistry())];
    const validActiveId = rawProjects.some((p) => p.id === raw.activeProjectId)
      ? raw.activeProjectId
      : rawProjects[0].id;
    return {
      version: raw.version || 1,
      projects: rawProjects.map((p) => ({
        ...p,
        name: typeof p.name === 'string' ? p.name : '',
        location: typeof p.location === 'string' ? p.location : '',
        generalNotes: typeof p.generalNotes === 'string' ? p.generalNotes : '',
        blocks: Array.isArray(p.blocks)
          ? p.blocks.map((b) => {
              const rawGw = b.generalWorks;
              return {
                ...b,
                generalNotes: typeof b.generalNotes === 'string' ? b.generalNotes : '',
                generalWorks: {
                  roofWaterproofingMode: rawGw?.roofWaterproofingMode || 'none',
                  roofWaterproofingType: rawGw?.roofWaterproofingType,
                  roofWaterproofingManual:
                    typeof rawGw?.roofWaterproofingManual === 'number' &&
                    Number.isFinite(rawGw.roofWaterproofingManual)
                      ? rawGw.roofWaterproofingManual
                      : 0,
                  roofTilesArea:
                    typeof rawGw?.roofTilesArea === 'number' &&
                    Number.isFinite(rawGw.roofTilesArea)
                      ? rawGw.roofTilesArea
                      : 0,
                  tyroleanMode: rawGw?.tyroleanMode || 'facades',
                  facades: Array.isArray(rawGw?.facades) ? rawGw.facades : [],
                  perimeterLength:
                    typeof rawGw?.perimeterLength === 'number' &&
                    Number.isFinite(rawGw.perimeterLength)
                      ? rawGw.perimeterLength
                      : 0,
                  totalFloorsHeight:
                    typeof rawGw?.totalFloorsHeight === 'number' &&
                    Number.isFinite(rawGw.totalFloorsHeight)
                      ? rawGw.totalFloorsHeight
                      : 0,
                  deductExteriorOpenings:
                    typeof rawGw?.deductExteriorOpenings === 'boolean'
                      ? rawGw.deductExteriorOpenings
                      : true,
                  customItems: Array.isArray(rawGw?.customItems) ? rawGw.customItems : [],
                },
                floors: Array.isArray(b.floors)
                  ? b.floors.map((f) => ({
                      ...f,
                      spaces: Array.isArray(f.spaces)
                        ? f.spaces.map((sp) => ({
                            ...sp,
                            name: typeof sp.name === 'string' ? sp.name : '',
                            note: typeof sp.note === 'string' ? sp.note : '',
                            multiplier:
                              typeof sp.multiplier === 'number' &&
                              Number.isFinite(sp.multiplier) &&
                              sp.multiplier >= 1
                                ? Math.floor(sp.multiplier)
                                : 1,
                            subRooms: Array.isArray(sp.subRooms) ? sp.subRooms : [],
                            doors: Array.isArray(sp.doors) ? sp.doors : [],
                            windows: Array.isArray(sp.windows) ? sp.windows : [],
                            customItems: Array.isArray(sp.customItems) ? sp.customItems : [],
                            approvedVersion:
                              sp.approvedVersion === 'before' && sp.preEditSnapshot
                                ? 'before'
                                : 'after',
                            block20:
                              sp.block20 && typeof sp.block20 === 'object'
                                ? sp.block20
                                : createEmptyMasonry(),
                            block15:
                              sp.block15 && typeof sp.block15 === 'object'
                                ? sp.block15
                                : createEmptyMasonry(),
                            block10:
                              sp.block10 && typeof sp.block10 === 'object'
                                ? sp.block10
                                : createEmptyMasonry(),
                            demolition:
                              sp.demolition && typeof sp.demolition === 'object'
                                ? sp.demolition
                                : createEmptyDemolition(),
                            photosGeneralNotes:
                              typeof sp.photosGeneralNotes === 'string'
                                ? sp.photosGeneralNotes
                                : '',
                            rehabPriority:
                              sp.rehabPriority === 'urgent' ||
                              sp.rehabPriority === 'medium' ||
                              sp.rehabPriority === 'low'
                                ? sp.rehabPriority
                                : '',
                            defectNotes:
                              typeof sp.defectNotes === 'string' ? sp.defectNotes : '',
                          }))
                        : [],
                    }))
                  : [],
              };
            })
          : [],
        unitPrices: p.unitPrices && typeof p.unitPrices === 'object' ? p.unitPrices : {},
        quickMeasureItems: Array.isArray(p.quickMeasureItems) ? p.quickMeasureItems : [],
        quickMeasureBuildingName:
          typeof p.quickMeasureBuildingName === 'string' ? p.quickMeasureBuildingName : '',
      })),
      activeProjectId: validActiveId,
      trash: Array.isArray(raw.trash) ? raw.trash : [],
      priceRegistry: mergeDefaultMasterPrices(raw.priceRegistry),
      priceHistory: Array.isArray(raw.priceHistory) ? raw.priceHistory : [],
      mechanics: normalizeMechanicsState(raw.mechanics),
    };
  }

  load(): AppWorkspaceState {
    const existing = this.adapter.loadWorkspace();
    if (existing) {
      return this.normalizeLoadedWorkspace(existing);
    }
    // Do NOT overwrite IndexedDB shadow before recoverNewerFromShadow() inspects it
    return createStarterWorkspace();
  }

  async recoverNewerFromShadow(): Promise<AppWorkspaceState | null> {
    const shadow = await readShadowWorkspace();
    const localExisting = this.adapter.loadWorkspace();
    const localSavedAt = getLocalSavedAt();

    if (shadow && (!localExisting || shadow.savedAt > localSavedAt + 1000)) {
      const normalized = this.normalizeLoadedWorkspace(shadow.state);
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
        window.localStorage.setItem(STORAGE_SAVED_AT_KEY, String(shadow.savedAt));
      } catch {
        // ignore
      }
      return normalized;
    }

    if (!localExisting && !shadow) {
      const starter = createStarterWorkspace();
      this.adapter.saveWorkspace(starter);
      return starter;
    }

    return null;
  }

  save(state: AppWorkspaceState, options?: { immediate?: boolean }): void {
    this.adapter.saveWorkspace(state, options);
  }

  async exportJSONBackup(
    state: AppWorkspaceState,
    extraMeta?: { deviceUserName?: string; appVersion?: string; themeConfig?: AppThemeConfig }
  ): Promise<void> {
    const photoIds: string[] = [];
    for (const p of state.projects) {
      for (const ph of p.photos || []) photoIds.push(ph.id);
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
    const payload = JSON.stringify(
      {
        ...state,
        photosData,
        backupMeta: {
          exportedAt: new Date().toISOString(),
          appVersion: extraMeta?.appVersion || '',
          deviceUserName: extraMeta?.deviceUserName || '',
          themeConfig: extraMeta?.themeConfig,
        },
      },
      null,
      2
    );
    const bytes = new TextEncoder().encode(payload);
    const blob = new Blob([bytes], { type: 'application/json;charset=utf-8' });
    const dateStamp = new Date().toISOString().slice(0, 10);
    const verSuffix = extraMeta?.appVersion ? `_v${extraMeta.appVersion}` : '';
    await downloadBlobOffline(
      blob,
      `BOQ_Backup${verSuffix}_${dateStamp}.json`,
      'application/json;charset=utf-8',
      bytes
    );
  }

  async parseJSONBackup(rawText: string): Promise<{
    workspace: AppWorkspaceState;
    restoredUserName?: string;
    restoredThemeConfig?: AppThemeConfig;
  }> {
    const parsed = JSON.parse(rawText) as Partial<
      AppWorkspaceState & {
        photosData?: Record<string, string>;
        backupMeta?: {
          deviceUserName?: string;
          appVersion?: string;
          themeConfig?: AppThemeConfig;
        };
      }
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

    const restoredUserName =
      typeof parsed.backupMeta?.deviceUserName === 'string' &&
      parsed.backupMeta.deviceUserName.trim()
        ? parsed.backupMeta.deviceUserName.trim()
        : undefined;

    const restoredThemeConfig =
      parsed.backupMeta?.themeConfig &&
      typeof parsed.backupMeta.themeConfig === 'object' &&
      parsed.backupMeta.themeConfig.mode
        ? parsed.backupMeta.themeConfig
        : undefined;

    return {
      workspace: this.normalizeLoadedWorkspace({
        version: parsed.version || 1,
        projects: parsed.projects,
        activeProjectId: validActiveId,
        trash: Array.isArray(parsed.trash) ? parsed.trash : [],
        priceRegistry: mergeDefaultMasterPrices(parsed.priceRegistry),
        priceHistory: Array.isArray(parsed.priceHistory) ? parsed.priceHistory : [],
        mechanics: normalizeMechanicsState(parsed.mechanics),
      }),
      restoredUserName,
      restoredThemeConfig,
    };
  }
}

export function isUntouchedStarterWorkspace(state: AppWorkspaceState): boolean {
  if (!state || !Array.isArray(state.projects) || state.projects.length !== 1) return false;
  if (Array.isArray(state.trash) && state.trash.length > 0) return false;
  if (Array.isArray(state.priceHistory) && state.priceHistory.length > 0) return false;
  const onlyProject = state.projects[0];
  return (
    onlyProject.name === 'مشروع تأهيل المباني الإدارية' &&
    onlyProject.blocks.length === 1 &&
    onlyProject.blocks[0].name === 'كتلة المكاتب والمهاجع' &&
    !onlyProject.photos?.length
  );
}

export const storageService = new StorageService();
