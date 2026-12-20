import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { Block, Project, Space } from '../types/boq';
import {
  createEmptyDemolition,
  createEmptyMasonry,
  createId,
} from '../utils/calculations';
import { cloneCadFloorPlanWithNewIds } from '../utils/cadGeometry';
import {
  downloadBlobOffline,
  sanitizeDownloadFilename,
  shareFileViaAndroidNative,
  uint8ToBase64,
} from '../utils/mobileDownload';
import { cloneAutoLayoutWithIdMap } from '../utils/wallMergeEngine';
import { getManyPhotoData, savePhotoData } from './photoStorageService';

export const BOQ_PACKAGE_APP_ID = 'BOQ-App';
export const BOQ_PACKAGE_VERSION = '1.0';
export const BOQ_JSON_MIME_TYPE = 'application/json';

export interface BoqProjectPackage {
  app: typeof BOQ_PACKAGE_APP_ID;
  version: string;
  exportedAt: string;
  projectData: Project;
  photosData?: Record<string, string>;
}

export type ParsedProjectImportResult =
  | {
      ok: true;
      project: Project;
      exportedAt?: string;
      version?: string;
      photosData?: Record<string, string>;
    }
  | {
      ok: false;
      error: string;
    };

export interface ShareProjectResult {
  method: 'capacitor_share' | 'android_native_share' | 'web_share' | 'download';
  filename: string;
  aborted?: boolean;
}

function collectProjectPhotoIds(project: Project): string[] {
  const ids = new Set<string>();
  for (const ph of project.photos || []) {
    if (ph?.id) ids.add(ph.id);
  }
  for (const b of project.blocks || []) {
    for (const f of b.floors || []) {
      for (const ph of f.photos || []) {
        if (ph?.id) ids.add(ph.id);
      }
      for (const sp of f.spaces || []) {
        for (const ph of sp.photos || []) {
          if (ph?.id) ids.add(ph.id);
        }
      }
    }
  }
  return Array.from(ids);
}

export function buildProjectExportFilename(project: Project, dateOverride?: string): string {
  const rawName = (project.name || '').trim() || 'مشروع_BOQ';
  const safeName = sanitizeDownloadFilename(rawName, 'مشروع_BOQ').replace(/\s+/g, '_');
  const dateStamp = (dateOverride || new Date().toISOString().slice(0, 10)).replace(/[^0-9-]/g, '');
  return `BOQ-${safeName}-${dateStamp || new Date().toISOString().slice(0, 10)}.boq.json`;
}

export function buildProjectExportPackage(
  project: Project,
  options?: { exportedAt?: string; photosData?: Record<string, string> }
): BoqProjectPackage {
  const clonedProject: Project = JSON.parse(JSON.stringify(project)) as Project;
  const pkg: BoqProjectPackage = {
    app: BOQ_PACKAGE_APP_ID,
    version: BOQ_PACKAGE_VERSION,
    exportedAt: options?.exportedAt || new Date().toISOString(),
    projectData: clonedProject,
  };
  if (options?.photosData && Object.keys(options.photosData).length > 0) {
    pkg.photosData = options.photosData;
  }
  return pkg;
}

function normalizeImportedSpace(sp: Partial<Space>): Space {
  return {
    ...(sp as Space),
    id: typeof sp.id === 'string' && sp.id.trim() ? sp.id : createId('sp'),
    name: typeof sp.name === 'string' ? sp.name : 'فراغ',
    note: typeof sp.note === 'string' ? sp.note : '',
    multiplier:
      typeof sp.multiplier === 'number' && Number.isFinite(sp.multiplier) && sp.multiplier >= 1
        ? Math.floor(sp.multiplier)
        : 1,
    subRooms: Array.isArray(sp.subRooms) ? sp.subRooms : [],
    doors: Array.isArray(sp.doors) ? sp.doors : [],
    windows: Array.isArray(sp.windows) ? sp.windows : [],
    customItems: Array.isArray(sp.customItems) ? sp.customItems : [],
    photos: Array.isArray(sp.photos) ? sp.photos : [],
    approvedVersion:
      sp.approvedVersion === 'before' && sp.preEditSnapshot ? 'before' : 'after',
    block20:
      sp.block20 && typeof sp.block20 === 'object' ? sp.block20 : createEmptyMasonry(),
    block15:
      sp.block15 && typeof sp.block15 === 'object' ? sp.block15 : createEmptyMasonry(),
    block10:
      sp.block10 && typeof sp.block10 === 'object' ? sp.block10 : createEmptyMasonry(),
    demolition:
      sp.demolition && typeof sp.demolition === 'object'
        ? sp.demolition
        : createEmptyDemolition(),
  };
}

function normalizeImportedBlock(b: Partial<Block>): Block {
  const rawGw = b.generalWorks;
  const now = new Date().toISOString();
  return {
    ...(b as Block),
    id: typeof b.id === 'string' && b.id.trim() ? b.id : createId('blk'),
    name: typeof b.name === 'string' && b.name.trim() ? b.name : 'البناء 1',
    isClosed: Boolean(b.isClosed),
    generalNotes: typeof b.generalNotes === 'string' ? b.generalNotes : '',
    createdAt: typeof b.createdAt === 'string' ? b.createdAt : now,
    updatedAt: typeof b.updatedAt === 'string' ? b.updatedAt : now,
    generalWorks: {
      roofWaterproofingMode: rawGw?.roofWaterproofingMode || 'none',
      roofWaterproofingType: rawGw?.roofWaterproofingType,
      roofWaterproofingManual:
        typeof rawGw?.roofWaterproofingManual === 'number' &&
        Number.isFinite(rawGw.roofWaterproofingManual)
          ? rawGw.roofWaterproofingManual
          : 0,
      roofTilesArea:
        typeof rawGw?.roofTilesArea === 'number' && Number.isFinite(rawGw.roofTilesArea)
          ? rawGw.roofTilesArea
          : 0,
      tyroleanMode: rawGw?.tyroleanMode || 'facades',
      facades: Array.isArray(rawGw?.facades) ? rawGw.facades : [],
      perimeterLength:
        typeof rawGw?.perimeterLength === 'number' && Number.isFinite(rawGw.perimeterLength)
          ? rawGw.perimeterLength
          : 0,
      totalFloorsHeight:
        typeof rawGw?.totalFloorsHeight === 'number' && Number.isFinite(rawGw.totalFloorsHeight)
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
          id: typeof f?.id === 'string' && f.id.trim() ? f.id : createId('flr'),
          name: typeof f?.name === 'string' && f.name.trim() ? f.name : 'طابق أرضي',
          photos: Array.isArray(f?.photos) ? f.photos : [],
          spaces: Array.isArray(f?.spaces)
            ? f.spaces
                .filter((sp): sp is Space => Boolean(sp && typeof sp === 'object'))
                .map((sp) => normalizeImportedSpace(sp))
            : [],
        }))
      : [],
  };
}

function normalizeImportedProject(raw: Partial<Project>): Project {
  const now = new Date().toISOString();
  return {
    ...(raw as Project),
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id : createId('prj'),
    name: typeof raw.name === 'string' ? raw.name : 'مشروع مستورد',
    location: typeof raw.location === 'string' ? raw.location : '',
    date: typeof raw.date === 'string' && raw.date.trim() ? raw.date : now.slice(0, 10),
    generalNotes: typeof raw.generalNotes === 'string' ? raw.generalNotes : '',
    blocks: Array.isArray(raw.blocks)
      ? raw.blocks
          .filter((b): b is Block => Boolean(b && typeof b === 'object'))
          .map((b) => normalizeImportedBlock(b))
      : [],
    unitPrices: raw.unitPrices && typeof raw.unitPrices === 'object' ? raw.unitPrices : {},
    currency: typeof raw.currency === 'string' && raw.currency.trim() ? raw.currency : 'USD',
    status: raw.status === 'archived' ? 'archived' : 'active',
    quickMeasureItems: Array.isArray(raw.quickMeasureItems) ? raw.quickMeasureItems : [],
    quickMeasureBuildingName:
      typeof raw.quickMeasureBuildingName === 'string' ? raw.quickMeasureBuildingName : '',
    photos: Array.isArray(raw.photos) ? raw.photos : [],
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt.trim() ? raw.updatedAt : now,
  };
}

export function parseProjectImportText(rawText: string): ParsedProjectImportResult {
  const cleaned = (rawText || '').replace(/^\uFEFF/, '').trim();
  if (!cleaned) {
    return {
      ok: false,
      error: 'الملف المحدد فارغ ولا يحتوي على بيانات مشروع.',
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return {
      ok: false,
      error: 'تعذر قراءة الملف — يبدو أن تنسيق JSON تالف أو غير مكتمل.',
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      error: 'صيغة الملف غير مدعومة — يجب أن يكون ملف مشروع BOQ بصيغة JSON صالحة.',
    };
  }

  const envelope = parsed as Partial<BoqProjectPackage>;
  if (envelope.app !== BOQ_PACKAGE_APP_ID) {
    return {
      ok: false,
      error:
        'هذا الملف ليس ملف مشروع BOQ معتمداً (قيمة المعرّف app لا تطابق "BOQ-App"). إذا كان نسخة احتياطية كاملة استخدم خيار استعادة النسخة الاحتياطية.',
    };
  }

  if (
    !envelope.projectData ||
    typeof envelope.projectData !== 'object' ||
    Array.isArray(envelope.projectData)
  ) {
    return {
      ok: false,
      error: 'ملف المشروع غير مكتمل — حقل بيانات المشروع (projectData) مفقود أو تالف.',
    };
  }

  const rawProj = envelope.projectData as Partial<Project>;
  if (!Array.isArray(rawProj.blocks)) {
    return {
      ok: false,
      error: 'هيكل المشروع غير صالح — قائمة الأبنية والكتل مفقودة أو غير صالحة.',
    };
  }

  const normalizedPhotos: Record<string, string> = {};
  if (envelope.photosData && typeof envelope.photosData === 'object') {
    for (const [id, dataUrl] of Object.entries(envelope.photosData)) {
      if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/')) {
        normalizedPhotos[id] = dataUrl;
      }
    }
  }

  return {
    ok: true,
    project: normalizeImportedProject(rawProj),
    exportedAt: typeof envelope.exportedAt === 'string' ? envelope.exportedAt : undefined,
    version: typeof envelope.version === 'string' ? envelope.version : undefined,
    photosData: Object.keys(normalizedPhotos).length > 0 ? normalizedPhotos : undefined,
  };
}

export async function restoreImportedPhotos(
  photosData?: Record<string, string>,
  photoIdMap?: Map<string, string>
): Promise<void> {
  if (!photosData || Object.keys(photosData).length === 0) return;
  await Promise.all(
    Object.entries(photosData).map(async ([oldId, dataUrl]) => {
      if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/')) {
        const targetId = photoIdMap?.get(oldId) || oldId;
        await savePhotoData(targetId, dataUrl);
      }
    })
  );
}

export function cloneProjectWithNewIds(
  source: Project,
  options?: { nameSuffix?: string; keepName?: boolean }
): { project: Project; photoIdMap: Map<string, string> } {
  const now = new Date().toISOString();
  const photoIdMap = new Map<string, string>();
  const mapPhotoList = (photos: Project['photos']) =>
    (photos || []).map((ph) => {
      const nextId = createId('ph');
      if (ph?.id) photoIdMap.set(ph.id, nextId);
      return { ...JSON.parse(JSON.stringify(ph)), id: nextId };
    });

  const clonedBlocks: Block[] = (source.blocks || []).map((b) => {
    const rawGw = b.generalWorks;
    return {
      ...JSON.parse(JSON.stringify(b)),
      id: createId('blk'),
      isClosed: false,
      createdAt: now,
      updatedAt: now,
      generalWorks: rawGw
        ? {
            ...JSON.parse(JSON.stringify(rawGw)),
            facades: (rawGw.facades || []).map((fac) => ({ ...fac, id: createId('fac') })),
            customItems: (rawGw.customItems || []).map((ci) => ({ ...ci, id: createId('ci') })),
          }
        : b.generalWorks,
      floors: (b.floors || []).map((f) => {
        const spaceIdMap = new Map<string, string>();
        const entryIdMap = new Map<string, string>();
        const clonedSpaces: Space[] = (f.spaces || []).map((s) => {
          const newSpaceId = createId('sp');
          spaceIdMap.set(s.id, newSpaceId);
          return {
            ...JSON.parse(JSON.stringify(s)),
            id: newSpaceId,
            subRooms: (s.subRooms || []).map((sr) => ({ ...sr, id: createId('sr') })),
            doors: (s.doors || []).map((d) => {
              const newId = createId('dr');
              entryIdMap.set(d.id, newId);
              return { ...d, id: newId };
            }),
            windows: (s.windows || []).map((w) => {
              const newId = createId('wn');
              entryIdMap.set(w.id, newId);
              return { ...w, id: newId };
            }),
            customItems: (s.customItems || []).map((ci) => ({ ...ci, id: createId('ci') })),
            photos: mapPhotoList(s.photos),
          };
        });
        return {
          ...JSON.parse(JSON.stringify(f)),
          id: createId('flr'),
          spaces: clonedSpaces,
          photos: mapPhotoList(f.photos),
          cadPlan: f.cadPlan ? cloneCadFloorPlanWithNewIds(f.cadPlan) : undefined,
          autoLayout: f.autoLayout
            ? cloneAutoLayoutWithIdMap(f.autoLayout, spaceIdMap, entryIdMap)
            : undefined,
        };
      }),
    };
  });

  const baseName = (source.name || 'مشروع').trim();
  const nextName = options?.keepName
    ? baseName
    : `${baseName}${options?.nameSuffix ?? ' (مستورد)'}`;

  const clonedProject: Project = {
    ...JSON.parse(JSON.stringify(source)),
    id: createId('prj'),
    name: nextName,
    status: 'active',
    archivedAt: undefined,
    updatedAt: now,
    photos: mapPhotoList(source.photos),
    blocks: clonedBlocks,
    quickMeasureItems: (source.quickMeasureItems || []).map((qmi) => ({
      ...JSON.parse(JSON.stringify(qmi)),
      id: createId('qmi'),
      elements: (qmi.elements || []).map((el) => ({ ...el, id: createId('qmel') })),
    })),
  };

  return { project: clonedProject, photoIdMap };
}

function isShareAbortError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof DOMException && err.name === 'AbortError') return true;
  const msg = String((err as { message?: unknown })?.message || err).toLowerCase();
  return msg.includes('cancel') || msg.includes('abort') || msg.includes('dismiss');
}

export async function shareProjectFile(project: Project): Promise<ShareProjectResult> {
  const filename = buildProjectExportFilename(project);
  const photoIds = collectProjectPhotoIds(project);
  const photosData = photoIds.length > 0 ? await getManyPhotoData(photoIds) : undefined;
  const pkg = buildProjectExportPackage(project, { photosData });
  const jsonText = JSON.stringify(pkg, null, 2);
  const bytes = new TextEncoder().encode(jsonText);
  const displayTitle = `مشروع BOQ: ${project.name?.trim() || 'بدون اسم'}`;
  const shareText = `ملف مشروع حصر الكميات (${filename}) — افتحه مباشرة بتطبيق BOQ.`;

  // 1) Native Capacitor (Android APK): write to Cache and open native Share Sheet
  if (Capacitor.isNativePlatform()) {
    try {
      const writeResult = await Filesystem.writeFile({
        path: filename,
        data: jsonText,
        directory: Directory.Cache,
        encoding: Encoding.UTF8,
        recursive: true,
      });
      await Share.share({
        title: displayTitle,
        text: shareText,
        url: writeResult.uri,
        dialogTitle: 'مشاركة مشروع BOQ',
      });
      return { method: 'capacitor_share', filename };
    } catch (err) {
      if (isShareAbortError(err)) {
        return { method: 'capacitor_share', filename, aborted: true };
      }
      // Fall back to our native FileProvider share intent bridge if available
      try {
        const base64 = uint8ToBase64(bytes);
        const handled = shareFileViaAndroidNative(base64, filename, BOQ_JSON_MIME_TYPE);
        if (handled) {
          return { method: 'android_native_share', filename };
        }
      } catch {
        // continue to web fallback
      }
    }
  }

  // 2) Web / PWA Share API with File support
  if (typeof navigator !== 'undefined' && typeof File !== 'undefined') {
    const shareNav = navigator as Navigator & {
      canShare?: (data: ShareData) => boolean;
      share?: (data: ShareData) => Promise<void>;
    };
    if (typeof shareNav.share === 'function') {
      const candidateTypes = [BOQ_JSON_MIME_TYPE, 'application/octet-stream'];
      for (const mime of candidateTypes) {
        try {
          const file = new File([bytes], filename, { type: mime });
          if (typeof shareNav.canShare === 'function' && !shareNav.canShare({ files: [file] })) {
            continue;
          }
          await shareNav.share({
            files: [file],
            title: displayTitle,
            text: shareText,
          });
          return { method: 'web_share', filename };
        } catch (err) {
          if (isShareAbortError(err)) {
            return { method: 'web_share', filename, aborted: true };
          }
        }
      }
    }
  }

  // 3) Direct offline download fallback
  const blob = new Blob([bytes], { type: `${BOQ_JSON_MIME_TYPE};charset=utf-8` });
  await downloadBlobOffline(blob, filename, `${BOQ_JSON_MIME_TYPE};charset=utf-8`, bytes);
  return { method: 'download', filename };
}

export async function exportProjectFileDownload(project: Project): Promise<ShareProjectResult> {
  const filename = buildProjectExportFilename(project);
  const photoIds = collectProjectPhotoIds(project);
  const photosData = photoIds.length > 0 ? await getManyPhotoData(photoIds) : undefined;
  const pkg = buildProjectExportPackage(project, { photosData });
  const jsonText = JSON.stringify(pkg, null, 2);
  const bytes = new TextEncoder().encode(jsonText);
  const blob = new Blob([bytes], { type: `${BOQ_JSON_MIME_TYPE};charset=utf-8` });
  await downloadBlobOffline(blob, filename, `${BOQ_JSON_MIME_TYPE};charset=utf-8`, bytes);
  return { method: 'download', filename };
}

function decodeBase64Utf8(base64: string): string {
  const binary = atob(base64.replace(/\s+/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

export async function readIncomingProjectUrl(url: string): Promise<string> {
  const targetUrl = (url || '').trim();
  if (!targetUrl) {
    throw new Error('مسار الملف الوارد فارغ أو غير صالح.');
  }

  // 1) Preferred on Android APK: ContentResolver stream via BOQAndroidNative (handles WhatsApp/Telegram Scoped Storage)
  if (
    typeof window !== 'undefined' &&
    (targetUrl.startsWith('content://') || targetUrl.startsWith('file://'))
  ) {
    const win = window as unknown as {
      BOQAndroidNative?: {
        readContentUri?: (uriString: string) => string;
      };
    };
    if (typeof win.BOQAndroidNative?.readContentUri === 'function') {
      try {
        const raw = win.BOQAndroidNative.readContentUri(targetUrl);
        const parsed = JSON.parse(raw || '{}') as { ok?: boolean; text?: string; error?: string };
        if (parsed.ok && typeof parsed.text === 'string') {
          return parsed.text;
        }
      } catch {
        // Fall through to Capacitor Filesystem
      }
    }
  }

  // 2) Capacitor Filesystem readFile
  if (Capacitor.isNativePlatform()) {
    try {
      const readRes = await Filesystem.readFile({
        path: targetUrl,
        encoding: Encoding.UTF8,
      });
      if (typeof readRes.data === 'string') {
        const text = readRes.data;
        if (text.trim().startsWith('{') || text.trim().startsWith('\uFEFF{')) {
          return text;
        }
        try {
          const decoded = decodeBase64Utf8(text);
          if (decoded.trim().startsWith('{')) return decoded;
        } catch {
          return text;
        }
        return text;
      }
    } catch {
      // Fall through to fetch fallback
    }
  }

  // 3) Fetch fallback (works for file URLs converted by WebView / blob URLs / local URLs)
  try {
    const resolvedUrl =
      Capacitor.isNativePlatform() && typeof Capacitor.convertFileSrc === 'function'
        ? Capacitor.convertFileSrc(targetUrl)
        : targetUrl;
    const response = await fetch(resolvedUrl);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return await response.text();
  } catch {
    throw new Error(
      'تعذر قراءة الملف من التطبيق الخارجي. تأكد من صلاحية الوصول للملف أو احفظه على الجهاز ثم استخدم زر «استيراد مشروع».'
    );
  }
}
