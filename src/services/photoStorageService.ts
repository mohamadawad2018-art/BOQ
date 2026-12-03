const DB_NAME = 'boq_field_photos_db_v1';
const STORE_NAME = 'photos';
const FALLBACK_PREFIX = 'boq_photo_fallback_';

// In-memory cache so UI renders thumbnails instantly without re-reading IndexedDB repeatedly
const memoryCache = new Map<string, string>();

function openPhotoDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Failed to open IndexedDB'));
  });
}

export async function savePhotoData(id: string, dataUrl: string): Promise<void> {
  memoryCache.set(id, dataUrl);
  try {
    const db = await openPhotoDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(dataUrl, id);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    try {
      window.localStorage.setItem(`${FALLBACK_PREFIX}${id}`, dataUrl);
    } catch {
      // Ignore quota fallback failure
    }
  }
}

export async function getPhotoData(id: string): Promise<string | null> {
  const cached = memoryCache.get(id);
  if (cached) return cached;

  try {
    const db = await openPhotoDb();
    const res = await new Promise<string | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(id);
      req.onsuccess = () => {
        const val = typeof req.result === 'string' ? req.result : null;
        if (val) memoryCache.set(id, val);
        resolve(val);
      };
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
    });
    if (res) return res;
  } catch {
    // Fallback to localStorage check
  }

  try {
    const lsVal = window.localStorage.getItem(`${FALLBACK_PREFIX}${id}`);
    if (lsVal) {
      memoryCache.set(id, lsVal);
      return lsVal;
    }
  } catch {
    // ignore
  }
  return null;
}

export async function getManyPhotoData(ids: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  await Promise.all(
    ids.map(async (id) => {
      const dataUrl = await getPhotoData(id);
      if (dataUrl) out[id] = dataUrl;
    })
  );
  return out;
}

export async function deletePhotoData(id: string): Promise<void> {
  memoryCache.delete(id);
  try {
    const db = await openPhotoDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    // ignore
  }
  try {
    window.localStorage.removeItem(`${FALLBACK_PREFIX}${id}`);
  } catch {
    // ignore
  }
}

export async function compressImageFile(
  file: File,
  maxDimension = 1280,
  quality = 0.72
): Promise<{ dataUrl: string; width: number; height: number; sizeKb: number }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('تعذر قراءة الصورة الملتقطة.'));
      el.src = objectUrl;
    });

    const naturalW = img.naturalWidth || img.width || 1024;
    const naturalH = img.naturalHeight || img.height || 768;
    const scale = Math.min(1, maxDimension / Math.max(naturalW, naturalH));
    const width = Math.max(1, Math.round(naturalW * scale));
    const height = Math.max(1, Math.round(naturalH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('تعذر معالجة الصورة على هذا الجهاز.');
    }
    ctx.drawImage(img, 0, 0, width, height);

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const sizeKb = Math.max(1, Math.round((dataUrl.length * 0.75) / 1024));
    return { dataUrl, width, height, sizeKb };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
