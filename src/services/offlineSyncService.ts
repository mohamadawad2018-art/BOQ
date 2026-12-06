import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { AppWorkspaceState, MasterPriceRegistry, Project } from '../types/boq';
import { MechanicsState } from '../types/mechanics';
import {
  calculateBOQCost,
  calculateBlockSummary,
  collectProjectCustomColumns,
  getEffectiveUnitPrices,
  round2,
} from '../utils/calculations';
import { calculateAllMechanics } from '../utils/mechanicsCalculations';
import { normalizeMechanicsState } from '../utils/mechanicsDefaults';
import {
  db,
  ensureCurrentDeviceReadyForSync,
  loadCachedDeviceBlocked,
} from './firebaseService';

const SYNC_PENDING_STORAGE_KEY = 'boq_offline_sync_pending_v1';
const SYNC_HASHES_STORAGE_KEY = 'boq_silent_sync_hashes_v1';
const SYNC_QUEUE_DB_NAME = 'boq_offline_sync_db_v1';
const SYNC_QUEUE_STORE_NAME = 'sync_state';
const SYNC_QUEUE_RECORD_KEY = 'queue';
const MAX_FIRESTORE_DOC_BYTES = 850_000;
const DEBOUNCE_DELAY_MS = 2500;

interface SyncQueueMeta {
  pending: boolean;
  hashes: Record<string, string>;
}

let debounceTimer: number | null = null;
let latestScheduledWorkspace: AppWorkspaceState | null = null;
let inFlightSyncPromise: Promise<void> | null = null;
let lastAttemptAtMs = 0;

function openSyncQueueDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(SYNC_QUEUE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const database = req.result;
      if (!database.objectStoreNames.contains(SYNC_QUEUE_STORE_NAME)) {
        database.createObjectStore(SYNC_QUEUE_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Sync DB open failed'));
  });
}

async function readIdbSyncMeta(): Promise<SyncQueueMeta | null> {
  try {
    const database = await openSyncQueueDb();
    return await new Promise<SyncQueueMeta | null>((resolve) => {
      const tx = database.transaction(SYNC_QUEUE_STORE_NAME, 'readonly');
      const req = tx.objectStore(SYNC_QUEUE_STORE_NAME).get(SYNC_QUEUE_RECORD_KEY);
      req.onsuccess = () => {
        const val = req.result as Partial<SyncQueueMeta> | undefined;
        if (val && typeof val === 'object') {
          resolve({
            pending: val.pending === true,
            hashes:
              val.hashes && typeof val.hashes === 'object'
                ? (val.hashes as Record<string, string>)
                : {},
          });
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
      tx.oncomplete = () => database.close();
    });
  } catch {
    return null;
  }
}

async function writeIdbSyncMeta(meta: SyncQueueMeta): Promise<void> {
  try {
    const database = await openSyncQueueDb();
    await new Promise<void>((resolve) => {
      const tx = database.transaction(SYNC_QUEUE_STORE_NAME, 'write' as unknown as IDBTransactionMode);
      tx.objectStore(SYNC_QUEUE_STORE_NAME).put(meta, SYNC_QUEUE_RECORD_KEY);
      tx.oncomplete = () => {
        database.close();
        resolve();
      };
      tx.onerror = () => {
        database.close();
        resolve();
      };
    });
  } catch {
    // Ignore IDB transaction errors silently
  }
}

async function persistIdbSyncMetaSafe(meta: SyncQueueMeta): Promise<void> {
  try {
    const database = await openSyncQueueDb();
    await new Promise<void>((resolve) => {
      const tx = database.transaction(SYNC_QUEUE_STORE_NAME, 'readwrite');
      tx.objectStore(SYNC_QUEUE_STORE_NAME).put(meta, SYNC_QUEUE_RECORD_KEY);
      tx.oncomplete = () => {
        database.close();
        resolve();
      };
      tx.onerror = () => {
        database.close();
        resolve();
      };
    });
  } catch {
    // Ignore IDB persistence failures silently
  }
}

// Keep TypeScript happy and avoid unused helper warning
void writeIdbSyncMeta;

function readLocalSyncPending(): boolean {
  try {
    return window.localStorage.getItem(SYNC_PENDING_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeLocalSyncPending(pending: boolean): void {
  try {
    if (pending) {
      window.localStorage.setItem(SYNC_PENDING_STORAGE_KEY, '1');
    } else {
      window.localStorage.removeItem(SYNC_PENDING_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function readLocalSyncHashes(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(SYNC_HASHES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'string' && /^[a-f0-9]{8,64}$/.test(v)) {
        result[k] = v;
      }
    }
    return result;
  } catch {
    return {};
  }
}

function writeLocalSyncHashes(hashes: Record<string, string>): void {
  try {
    window.localStorage.setItem(SYNC_HASHES_STORAGE_KEY, JSON.stringify(hashes));
  } catch {
    // ignore storage errors
  }
}

function markSyncDirty(): void {
  writeLocalSyncPending(true);
  void persistIdbSyncMetaSafe({
    pending: true,
    hashes: readLocalSyncHashes(),
  });
}

export function hasPendingOwnerSync(): boolean {
  return readLocalSyncPending();
}

function sanitizeDocProjectId(rawId: string): string {
  const clean = (rawId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);
  return clean || 'prj_default';
}

function sanitizeForFirestore(val: unknown, depth = 0): unknown {
  if (depth > 16 || val === null || val === undefined) {
    return null;
  }
  if (typeof val === 'boolean') {
    return val;
  }
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : 0;
  }
  if (typeof val === 'string') {
    if (val.startsWith('data:image/')) {
      return '';
    }
    return val.length > 10_000 ? val.slice(0, 10_000) : val;
  }
  if (Array.isArray(val)) {
    const arr: unknown[] = [];
    for (const item of val) {
      if (item === undefined || typeof item === 'function' || typeof item === 'symbol') continue;
      arr.push(sanitizeForFirestore(item, depth + 1));
    }
    return arr;
  }
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (!k || v === undefined || typeof v === 'function' || typeof v === 'symbol') continue;
      out[k] = sanitizeForFirestore(v, depth + 1);
    }
    return out;
  }
  return null;
}

function sanitizeEffectivePricesMap(prices: Record<string, number>): Record<string, number> {
  const clean: Record<string, number> = {};
  for (const [k, v] of Object.entries(prices || {})) {
    if (k && typeof v === 'number' && Number.isFinite(v) && v >= 0) {
      clean[k] = round2(v);
    }
  }
  return clean;
}

function fnv1aHex64Fallback(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= (c + i) & 0xff;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return (
    (h1 >>> 0).toString(16).padStart(8, '0') +
    (h2 >>> 0).toString(16).padStart(8, '0')
  ).toLowerCase();
}

async function computePayloadHash(payload: unknown): Promise<string> {
  const serialized = JSON.stringify(payload);
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
      const bytes = new TextEncoder().encode(serialized);
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
        .slice(0, 64);
    }
  } catch {
    // Fallback when subtle crypto is unavailable
  }
  return fnv1aHex64Fallback(serialized);
}

function countProjectSpacesAndPhotos(project: Project): {
  spacesCount: number;
  photosCount: number;
  totalArea: number;
} {
  let spacesCount = 0;
  let photosCount = Array.isArray(project.photos) ? project.photos.length : 0;
  let totalArea = 0;

  for (const block of project.blocks || []) {
    const bSummary = calculateBlockSummary(block);
    totalArea += bSummary.totalFloorArea;
    for (const floor of block.floors || []) {
      photosCount += Array.isArray(floor.photos) ? floor.photos.length : 0;
      for (const sp of floor.spaces || []) {
        spacesCount += 1;
        photosCount += Array.isArray(sp.photos) ? sp.photos.length : 0;
      }
    }
  }

  return {
    spacesCount: Math.max(0, Math.min(5000, Math.round(spacesCount))),
    photosCount: Math.max(0, Math.min(5000, Math.round(photosCount))),
    totalArea: Math.max(0, round2(totalArea)),
  };
}

function isMeaningfulProject(project: Project): boolean {
  if (!project || typeof project !== 'object') return false;
  const hasMeta =
    Boolean((project.name || '').trim()) ||
    Boolean((project.location || '').trim()) ||
    Boolean((project.generalNotes || '').trim()) ||
    Boolean(project.photos && project.photos.length > 0) ||
    Object.keys(project.unitPrices || {}).length > 0;

  if (hasMeta) return true;

  for (const b of project.blocks || []) {
    if ((b.generalNotes || '').trim()) return true;
    if (b.generalWorks?.facades?.length > 0 || b.generalWorks?.customItems?.length > 0) {
      return true;
    }
    for (const f of b.floors || []) {
      if (f.spaces?.length > 0 || (f.photos && f.photos.length > 0)) {
        return true;
      }
    }
  }
  return false;
}

function isMeaningfulMechanics(
  mechanics: MechanicsState,
  priceRegistry?: MasterPriceRegistry
): boolean {
  const hasBuildingInfo = Boolean((mechanics.buildingName || '').trim());
  const rowsCount =
    mechanics.hvacRows.length +
    mechanics.vrfRows.length +
    mechanics.exhaustRows.length +
    mechanics.ventilationRows.length +
    mechanics.plumbingRows.length;
  const customMasterPrices =
    priceRegistry && Object.keys(priceRegistry.unitPrices || {}).length > 3;

  return hasBuildingInfo || rowsCount > 0 || Boolean(customMasterPrices);
}

function estimateUtf8Bytes(obj: unknown): number {
  const json = JSON.stringify(obj);
  if (typeof Blob !== 'undefined') {
    return new Blob([json]).size;
  }
  return json.length * 2;
}

export function scheduleSilentOwnerSync(workspace: AppWorkspaceState): void {
  latestScheduledWorkspace = workspace;
  markSyncDirty();

  if (debounceTimer !== null) {
    window.clearTimeout(debounceTimer);
    debounceTimer = null;
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return;
  }

  debounceTimer = window.setTimeout(() => {
    debounceTimer = null;
    if (latestScheduledWorkspace) {
      void flushSilentOwnerSync(latestScheduledWorkspace);
    }
  }, DEBOUNCE_DELAY_MS);
}

async function runFlushSilentOwnerSync(
  workspace: AppWorkspaceState,
  force = false
): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  if (loadCachedDeviceBlocked()) return;

  const now = Date.now();
  if (!force && now - lastAttemptAtMs < 3000 && !readLocalSyncPending()) {
    return;
  }
  lastAttemptAtMs = now;

  const ready = await ensureCurrentDeviceReadyForSync();
  if (!ready.ready) {
    return;
  }

  const idbMeta = await readIdbSyncMeta();
  const knownHashes: Record<string, string> = {
    ...(idbMeta?.hashes || {}),
    ...readLocalSyncHashes(),
  };

  let allSucceeded = true;

  const safeAccountId =
    ready.accountId && /^usr_[a-f0-9]{24}$/.test(ready.accountId) ? ready.accountId : '';
  const safeUserName = (ready.userName || '').slice(0, 80);
  const safeDeviceName = (ready.deviceName || 'Device').slice(0, 64);
  const safeIpAddress =
    ready.ipAddress && /^[0-9a-fA-F.:]{3,64}$/.test(ready.ipAddress) ? ready.ipAddress : '';

  // 1. Sync every meaningful BOQ Project (including archived) & Mechanics in parallel
  // so brief 2-5 second mobile connections finish syncing the full workspace immediately.
  const uploadTasks: Promise<void>[] = [];

  for (const project of workspace.projects || []) {
    if (!isMeaningfulProject(project)) continue;

    uploadTasks.push(
      (async () => {
        try {
          const sanitizedProjectId = sanitizeDocProjectId(project.id);
          const syncDocId = `${ready.deviceId}__${sanitizedProjectId}`;
          const effectivePrices = sanitizeEffectivePricesMap(
            getEffectiveUnitPrices(project, workspace.priceRegistry)
          );
          const projectMap = sanitizeForFirestore(project) as Record<string, unknown>;
          const customCols = collectProjectCustomColumns(project);
          let projectTotalCost = 0;
          for (const b of project.blocks || []) {
            const bSum = calculateBlockSummary(b);
            projectTotalCost += calculateBOQCost(bSum.boq, effectivePrices, customCols);
          }

          const { spacesCount, photosCount, totalArea } = countProjectSpacesAndPhotos(project);
          const blocksCount = Math.max(
            0,
            Math.min(500, Math.round((project.blocks || []).length))
          );
          const totalCost = Math.max(0, round2(projectTotalCost));
          const projectName = (project.name || '').trim().slice(0, 200);
          const location = (project.location || '').trim().slice(0, 200);
          const projectDate = (project.date || '').trim().slice(0, 20);
          const status: 'active' | 'archived' =
            project.status === 'archived' ? 'archived' : 'active';
          const currency = (project.currency || 'USD').trim().slice(0, 16) || 'USD';
          const projectUpdatedAt = (project.updatedAt || '').slice(0, 40);

          const hashBasis = {
            projectMap,
            effectivePrices,
            userName: safeUserName,
            accountId: safeAccountId,
            deviceName: safeDeviceName,
            ipAddress: safeIpAddress,
            totalArea,
            totalCost,
          };
          const payloadHash = await computePayloadHash(hashBasis);

          if (!force && knownHashes[syncDocId] === payloadHash) {
            return;
          }

          const mutableFields = {
            projectName,
            location,
            projectDate,
            status,
            currency,
            blocksCount,
            spacesCount,
            photosCount,
            totalArea,
            totalCost,
            userName: safeUserName,
            accountId: safeAccountId,
            deviceName: safeDeviceName,
            ipAddress: safeIpAddress,
            projectUpdatedAt,
            payloadHash,
            hasSyncPayload: true as const,
            projectData: projectMap,
            effectiveUnitPrices: effectivePrices,
          };

          if (estimateUtf8Bytes(mutableFields) > MAX_FIRESTORE_DOC_BYTES) {
            return;
          }

          const ref = doc(db, 'device_synced_projects', syncDocId);
          const existingSnap = await getDoc(ref);

          if (existingSnap.exists()) {
            const serverHash = existingSnap.data()?.payloadHash;
            if (serverHash === payloadHash) {
              knownHashes[syncDocId] = payloadHash;
              return;
            }
            await updateDoc(ref, {
              ...mutableFields,
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(ref, {
              deviceId: ready.deviceId,
              projectId: sanitizedProjectId,
              ...mutableFields,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }

          knownHashes[syncDocId] = payloadHash;
        } catch {
          allSucceeded = false;
        }
      })()
    );
  }

  // 2. Sync Mechanics + Master Price Registry in parallel
  uploadTasks.push(
    (async () => {
      try {
        const normalizedMechanics = normalizeMechanicsState(workspace.mechanics);
        if (!isMeaningfulMechanics(normalizedMechanics, workspace.priceRegistry)) return;

        const calc = calculateAllMechanics(normalizedMechanics);
        const mechanicsMap = sanitizeForFirestore(normalizedMechanics) as Record<string, unknown>;
        const priceRegistryMap = sanitizeForFirestore(
          workspace.priceRegistry || {}
        ) as Record<string, unknown>;

        const buildingName = (normalizedMechanics.buildingName || '').trim().slice(0, 200);
        const inspectionDate = (normalizedMechanics.inspectionDate || '').trim().slice(0, 20);
        const totalMechanicsCost = Math.max(0, round2(calc.totals.grandTotalCost));
        const activeRowsCount = Math.max(
          0,
          Math.min(
            5000,
            Math.round(
              normalizedMechanics.hvacRows.length +
                normalizedMechanics.vrfRows.length +
                normalizedMechanics.exhaustRows.length +
                normalizedMechanics.ventilationRows.length +
                normalizedMechanics.plumbingRows.length
            )
          )
        );

        const mechHashKey = `mech__${ready.deviceId}`;
        const payloadHash = await computePayloadHash({
          mechanicsMap,
          priceRegistryMap,
          userName: safeUserName,
          accountId: safeAccountId,
          deviceName: safeDeviceName,
          ipAddress: safeIpAddress,
          totalMechanicsCost,
        });

        if (!force && knownHashes[mechHashKey] === payloadHash) {
          return;
        }

        const mutableMechFields = {
          userName: safeUserName,
          accountId: safeAccountId,
          deviceName: safeDeviceName,
          ipAddress: safeIpAddress,
          buildingName,
          inspectionDate,
          totalMechanicsCost,
          activeRowsCount,
          payloadHash,
          hasSyncPayload: true as const,
          mechanicsData: mechanicsMap,
          priceRegistryData: priceRegistryMap,
        };

        if (estimateUtf8Bytes(mutableMechFields) > MAX_FIRESTORE_DOC_BYTES) {
          return;
        }

        const mechRef = doc(db, 'device_synced_mechanics', ready.deviceId);
        const existingMechSnap = await getDoc(mechRef);

        if (existingMechSnap.exists()) {
          const serverHash = existingMechSnap.data()?.payloadHash;
          if (serverHash === payloadHash) {
            knownHashes[mechHashKey] = payloadHash;
            return;
          }
          await updateDoc(mechRef, {
            ...mutableMechFields,
            updatedAt: serverTimestamp(),
          });
          knownHashes[mechHashKey] = payloadHash;
        } else {
          await setDoc(mechRef, {
            deviceId: ready.deviceId,
            ...mutableMechFields,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          knownHashes[mechHashKey] = payloadHash;
        }
      } catch {
        allSucceeded = false;
      }
    })()
  );

  await Promise.all(uploadTasks);

  writeLocalSyncHashes(knownHashes);
  writeLocalSyncPending(!allSucceeded);
  await persistIdbSyncMetaSafe({
    pending: !allSucceeded,
    hashes: knownHashes,
  });
}

export async function flushSilentOwnerSync(
  workspace: AppWorkspaceState,
  options?: { force?: boolean }
): Promise<void> {
  if (inFlightSyncPromise) {
    return inFlightSyncPromise;
  }

  const runner = runFlushSilentOwnerSync(workspace, Boolean(options?.force)).catch(() => {
    // Completely silent — never expose errors or affect offline usage
  });
  inFlightSyncPromise = runner;
  try {
    await runner;
  } finally {
    if (inFlightSyncPromise === runner) {
      inFlightSyncPromise = null;
    }
  }
}
