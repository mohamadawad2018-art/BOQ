export const XLSX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export interface MobileDownloadFallbackPayload {
  id: string;
  filename: string;
  sizeBytes: number;
  mimeType: string;
  blob: Blob;
  blobUrl: string;
  dataUrl?: string;
  base64?: string;
  savedToDownloads?: boolean;
  hasNativeAndroid?: boolean;
  isRestrictedOrigin: boolean;
  isWebView: boolean;
  isIOS: boolean;
}

export interface DownloadOfflineResult {
  method: 'native_bridge' | 'share' | 'download_data_url' | 'download_blob' | 'fallback_sheet';
  needsManualSheet: boolean;
  savedToDownloads?: boolean;
  filename: string;
  sizeBytes: number;
}

interface BoqAndroidNativeBridge {
  saveBase64File?: (base64: string, filename: string, mimeType: string) => string;
  openBase64File?: (base64: string, filename: string, mimeType: string) => string;
  shareBase64File?: (base64: string, filename: string, mimeType: string) => string;
}

type FallbackListener = (payload: MobileDownloadFallbackPayload) => void;
const fallbackListeners = new Set<FallbackListener>();

export function subscribeMobileDownloadFallback(listener: FallbackListener): () => void {
  fallbackListeners.add(listener);
  return () => {
    fallbackListeners.delete(listener);
  };
}

function emitMobileDownloadFallback(payload: MobileDownloadFallbackPayload): void {
  for (const listener of fallbackListeners) {
    try {
      listener(payload);
    } catch {
      // ignore listener errors
    }
  }
}

export function sanitizeDownloadFilename(filename: string, fallback = 'export'): string {
  const cleaned = filename
    .trim()
    .replace(/[\\/:*?"<>|#%&+\r\n\t]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[.\s_]+|[.\s_]+$/g, '');
  return cleaned || fallback;
}

function getUserAgent(): string {
  return typeof navigator !== 'undefined' && typeof navigator.userAgent === 'string'
    ? navigator.userAgent
    : '';
}

function getLocationProtocol(): string {
  try {
    return typeof window !== 'undefined' && window.location
      ? window.location.protocol || ''
      : '';
  } catch {
    return '';
  }
}

function getBOQAndroidNative(): BoqAndroidNativeBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  const win = window as unknown as { BOQAndroidNative?: BoqAndroidNativeBridge };
  return win.BOQAndroidNative;
}

export function hasBOQAndroidNative(): boolean {
  const bridge = getBOQAndroidNative();
  return Boolean(bridge && typeof bridge.saveBase64File === 'function');
}

export function saveFileViaAndroidNative(
  base64: string,
  filename: string,
  mimeType: string
): { ok: boolean; savedToDownloads?: boolean; pendingPermission?: boolean; error?: string } {
  const bridge = getBOQAndroidNative();
  if (!bridge?.saveBase64File) return { ok: false };
  try {
    const raw = bridge.saveBase64File(base64, filename, mimeType);
    const parsed = JSON.parse(raw || '{}') as {
      ok?: boolean;
      savedToDownloads?: boolean;
      pendingPermission?: boolean;
      error?: string;
    };
    return {
      ok: Boolean(parsed.ok),
      savedToDownloads: Boolean(parsed.savedToDownloads),
      pendingPermission: Boolean(parsed.pendingPermission),
      error: parsed.error,
    };
  } catch {
    return { ok: false };
  }
}

export function openFileViaAndroidNative(
  base64: string,
  filename: string,
  mimeType: string
): boolean {
  const bridge = getBOQAndroidNative();
  if (!bridge?.openBase64File) return false;
  try {
    const raw = bridge.openBase64File(base64, filename, mimeType);
    const parsed = JSON.parse(raw || '{}') as { ok?: boolean };
    return Boolean(parsed.ok);
  } catch {
    return false;
  }
}

export function shareFileViaAndroidNative(
  base64: string,
  filename: string,
  mimeType: string
): boolean {
  const bridge = getBOQAndroidNative();
  if (!bridge?.shareBase64File) return false;
  try {
    const raw = bridge.shareBase64File(base64, filename, mimeType);
    const parsed = JSON.parse(raw || '{}') as { ok?: boolean };
    return Boolean(parsed.ok);
  } catch {
    return false;
  }
}

export function isRestrictedMobileOrigin(): boolean {
  const protocol = getLocationProtocol();
  if (protocol === 'file:' || protocol === 'content:') return true;
  try {
    return typeof window !== 'undefined' && window.origin === 'null';
  } catch {
    return false;
  }
}

export function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = getUserAgent();
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  return navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1;
}

export function isAndroidDevice(): boolean {
  return /Android/i.test(getUserAgent());
}

export function isMobileDevice(): boolean {
  return isAndroidDevice() || isIOSDevice();
}

export function isAndroidWebViewOrCapacitor(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const win = window as unknown as {
    BOQAndroidNative?: unknown;
    Capacitor?: { isNativePlatform?: () => boolean };
    cordova?: unknown;
    Android?: unknown;
    AndroidInterface?: unknown;
    AndroidBridge?: unknown;
    NativeBridge?: unknown;
    ReactNativeWebView?: unknown;
    flutter_inappwebview?: unknown;
  };
  if (win.BOQAndroidNative) return true;
  if (win.Capacitor?.isNativePlatform?.()) return true;
  if (
    win.cordova ||
    win.Android ||
    win.AndroidInterface ||
    win.AndroidBridge ||
    win.NativeBridge ||
    win.ReactNativeWebView ||
    win.flutter_inappwebview
  ) {
    return true;
  }
  const ua = getUserAgent();
  if (/; wv\)/i.test(ua)) return true;
  if (/\bAndroid\b/i.test(ua) && /\bVersion\/\d/i.test(ua)) return true;
  return false;
}

export function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(''));
}

async function blobToUint8(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    const buf = await blob.arrayBuffer();
    return new Uint8Array(buf);
  }
  return new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(new Uint8Array(reader.result));
      } else {
        reject(new Error('Failed to read blob buffer'));
      }
    };
    reader.onerror = () => reject(reader.error || new Error('Failed to read blob'));
    reader.readAsArrayBuffer(blob);
  });
}

async function tryNativeApkBridge(
  safeName: string,
  mimeType: string,
  base64: string,
  dataUrl: string
): Promise<{ handled: boolean; savedToDownloads?: boolean; usedBOQNative?: boolean }> {
  if (typeof window === 'undefined') return { handled: false };

  // 0) Our built-in native Android Downloads + FileProvider bridge (MainActivity.java)
  if (hasBOQAndroidNative()) {
    const res = saveFileViaAndroidNative(base64, safeName, mimeType);
    if (res.ok) {
      return {
        handled: true,
        savedToDownloads: Boolean(res.savedToDownloads),
        usedBOQNative: true,
      };
    }
  }

  const win = window as unknown as {
    Capacitor?: {
      isNativePlatform?: () => boolean;
      Plugins?: {
        Filesystem?: {
          writeFile?: (opts: {
            path: string;
            data: string;
            directory?: string;
            recursive?: boolean;
          }) => Promise<{ uri?: string }>;
        };
        Share?: {
          share?: (opts: { title?: string; url?: string; dialogTitle?: string }) => Promise<void>;
        };
      };
    };
    Android?: Record<string, ((...args: string[]) => unknown) | undefined>;
    AndroidInterface?: Record<string, ((...args: string[]) => unknown) | undefined>;
    AndroidBridge?: Record<string, ((...args: string[]) => unknown) | undefined>;
    NativeBridge?: Record<string, ((...args: string[]) => unknown) | undefined>;
    flutter_inappwebview?: {
      callHandler?: (name: string, ...args: unknown[]) => Promise<unknown>;
    };
  };

  // 1) Capacitor Filesystem + Share plugins (fallback if BOQAndroidNative isn't present)
  const capFs = win.Capacitor?.Plugins?.Filesystem;
  if (win.Capacitor?.isNativePlatform?.() && capFs?.writeFile) {
    for (const directory of ['DOCUMENTS', 'CACHE']) {
      try {
        const res = await capFs.writeFile({
          path: safeName,
          data: base64,
          directory,
          recursive: true,
        });
        if (res?.uri && win.Capacitor?.Plugins?.Share?.share) {
          await win.Capacitor.Plugins.Share.share({
            title: safeName,
            url: res.uri,
            dialogTitle: safeName,
          });
        }
        return { handled: true, savedToDownloads: directory === 'DOCUMENTS' };
      } catch {
        // try next Capacitor directory
      }
    }
  }

  // 2) Generic Android WebView JS Interface bridges
  const bridges = [win.Android, win.AndroidInterface, win.AndroidBridge, win.NativeBridge];
  for (const bridge of bridges) {
    if (!bridge || typeof bridge !== 'object') continue;
    try {
      if (typeof bridge.saveBase64File === 'function') {
        const result = bridge.saveBase64File(base64, safeName, mimeType);
        if (result !== false) return { handled: true, savedToDownloads: true };
      }
      if (typeof bridge.saveFile === 'function') {
        const result = bridge.saveFile(base64, safeName, mimeType);
        if (result !== false) return { handled: true, savedToDownloads: true };
      }
      if (typeof bridge.downloadBase64 === 'function') {
        const result = bridge.downloadBase64(dataUrl, safeName);
        if (result !== false) return { handled: true, savedToDownloads: true };
      }
      if (typeof bridge.downloadFile === 'function') {
        const result = bridge.downloadFile(dataUrl, safeName, mimeType);
        if (result !== false) return { handled: true, savedToDownloads: true };
      }
    } catch {
      // fall through to standard web/mobile methods
    }
  }

  // 3) Flutter InAppWebView bridge
  if (win.flutter_inappwebview?.callHandler) {
    try {
      const result = await win.flutter_inappwebview.callHandler('downloadFile', {
        filename: safeName,
        mimeType,
        base64,
        dataUrl,
      });
      if (result === true) return { handled: true };
    } catch {
      // ignore if handler not registered
    }
  }

  return { handled: false };
}

export async function tryShareFileOffline(
  blob: Blob,
  safeName: string,
  mimeType: string
): Promise<'shared' | 'aborted' | 'unavailable'> {
  if (typeof navigator === 'undefined' || typeof File === 'undefined') {
    return 'unavailable';
  }
  const shareNav = navigator as Navigator & {
    canShare?: (data: ShareData) => boolean;
    share?: (data: ShareData) => Promise<void>;
  };
  if (typeof shareNav.share !== 'function') {
    return 'unavailable';
  }

  const candidateTypes = [mimeType, 'application/octet-stream', ''].filter(
    (v, idx, arr) => arr.indexOf(v) === idx
  );

  for (const candidateType of candidateTypes) {
    const file = new File([blob], safeName, candidateType ? { type: candidateType } : undefined);
    if (typeof shareNav.canShare === 'function') {
      let supported = false;
      try {
        supported = shareNav.canShare({ files: [file] });
      } catch {
        supported = false;
      }
      if (!supported) continue;
    }
    try {
      await shareNav.share({ files: [file], title: safeName });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'aborted';
      }
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        return 'unavailable';
      }
    }
  }

  return 'unavailable';
}

function triggerAnchorDownload(href: string, safeName: string): boolean {
  if (typeof document === 'undefined' || !document.body) return false;
  try {
    const link = document.createElement('a');
    link.href = href;
    link.download = safeName;
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();

    if (typeof setTimeout === 'function') {
      setTimeout(() => {
        try {
          if (link.parentNode) {
            link.parentNode.removeChild(link);
          }
        } catch {
          // ignore DOM cleanup errors
        }
      }, 1500);
    } else if (link.parentNode) {
      link.parentNode.removeChild(link);
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Saves an in-memory Blob completely offline on Android WebView/Capacitor APK,
 * standalone offline HTML (file:// or content://), iOS Safari/PWA, Mobile Chrome, and Desktop.
 */
export async function downloadBlobOffline(
  blob: Blob,
  filename: string,
  mimeType?: string,
  rawBytes?: Uint8Array
): Promise<DownloadOfflineResult> {
  const safeName = sanitizeDownloadFilename(filename, 'download');
  const effectiveMime = mimeType || blob.type || 'application/octet-stream';

  // Legacy Edge/IE safety
  const nav =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { msSaveOrOpenBlob?: (b: Blob, n: string) => void })
      : undefined;
  if (nav?.msSaveOrOpenBlob) {
    nav.msSaveOrOpenBlob(blob, safeName);
    return {
      method: 'download_blob',
      needsManualSheet: false,
      filename: safeName,
      sizeBytes: blob.size,
    };
  }

  const isWebView = isAndroidWebViewOrCapacitor();
  const isRestrictedOrigin = isRestrictedMobileOrigin();
  const isIOS = isIOSDevice();
  const isMobile = isMobileDevice();
  const hasNativeAndroid = hasBOQAndroidNative();

  // Compute Base64 Data URL synchronously when rawBytes is provided (zero await, keeps user gesture intact!)
  let base64 = '';
  let dataUrl: string | undefined;
  const maxDataUrlBytes = 12 * 1024 * 1024;
  if (rawBytes && rawBytes.length <= maxDataUrlBytes) {
    try {
      base64 = uint8ToBase64(rawBytes);
      dataUrl = `data:${effectiveMime};base64,${base64}`;
    } catch {
      dataUrl = undefined;
    }
  }

  // 0) If running inside our Android APK with BOQAndroidNative, save directly to Downloads/BOQ!
  if (hasNativeAndroid && base64 && dataUrl) {
    const nativeRes = await tryNativeApkBridge(safeName, effectiveMime, base64, dataUrl);
    if (nativeRes.handled) {
      if (fallbackListeners.size > 0) {
        emitMobileDownloadFallback({
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          filename: safeName,
          sizeBytes: blob.size,
          mimeType: effectiveMime,
          blob,
          blobUrl: '',
          dataUrl,
          base64,
          savedToDownloads: nativeRes.savedToDownloads,
          hasNativeAndroid: true,
          isRestrictedOrigin,
          isWebView: true,
          isIOS: false,
        });
      }
      return {
        method: 'native_bridge',
        needsManualSheet: fallbackListeners.size > 0,
        savedToDownloads: nativeRes.savedToDownloads,
        filename: safeName,
        sizeBytes: blob.size,
      };
    }
  }

  // 1) In WebView / iOS / restricted origin (without BOQAndroidNative), try Web Share FIRST synchronously
  if (isWebView || isIOS || isRestrictedOrigin) {
    const shareOutcome = await tryShareFileOffline(blob, safeName, effectiveMime);
    if (shareOutcome === 'shared' || shareOutcome === 'aborted') {
      return {
        method: 'share',
        needsManualSheet: false,
        filename: safeName,
        sizeBytes: blob.size,
      };
    }
  }

  // If rawBytes wasn't supplied and we're on mobile/WebView, read bytes asynchronously for Data URL & APK bridges
  if (!dataUrl && (isWebView || isRestrictedOrigin || isMobile) && blob.size <= maxDataUrlBytes) {
    try {
      const bytes = await blobToUint8(blob);
      base64 = uint8ToBase64(bytes);
      dataUrl = `data:${effectiveMime};base64,${base64}`;
    } catch {
      dataUrl = undefined;
    }
  }

  // 2) Try Capacitor / other native APK bridges if available
  if (isWebView && base64 && dataUrl) {
    const nativeRes = await tryNativeApkBridge(safeName, effectiveMime, base64, dataUrl);
    if (nativeRes.handled) {
      if (nativeRes.usedBOQNative && fallbackListeners.size > 0) {
        emitMobileDownloadFallback({
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          filename: safeName,
          sizeBytes: blob.size,
          mimeType: effectiveMime,
          blob,
          blobUrl: '',
          dataUrl,
          base64,
          savedToDownloads: nativeRes.savedToDownloads,
          hasNativeAndroid: true,
          isRestrictedOrigin,
          isWebView: true,
          isIOS: false,
        });
      }
      return {
        method: 'native_bridge',
        needsManualSheet: Boolean(nativeRes.usedBOQNative && fallbackListeners.size > 0),
        savedToDownloads: nativeRes.savedToDownloads,
        filename: safeName,
        sizeBytes: blob.size,
      };
    }
  }

  // Create Blob URL and keep it alive long enough for mobile download managers & fallback modal
  let blobUrl = '';
  try {
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      blobUrl = URL.createObjectURL(blob);
      if (typeof setTimeout === 'function') {
        setTimeout(() => {
          try {
            URL.revokeObjectURL(blobUrl);
          } catch {
            // ignore cleanup errors
          }
        }, 5 * 60_000);
      }
    }
  } catch {
    blobUrl = '';
  }

  // 3) Trigger anchor download:
  const preferDataUrl = (isWebView || isRestrictedOrigin) && Boolean(dataUrl);
  let anchorTriggered = false;
  let usedMethod: DownloadOfflineResult['method'] = 'download_blob';

  if (preferDataUrl && dataUrl) {
    anchorTriggered = triggerAnchorDownload(dataUrl, safeName);
    usedMethod = 'download_data_url';
  } else if (blobUrl) {
    anchorTriggered = triggerAnchorDownload(blobUrl, safeName);
    usedMethod = 'download_blob';
  } else if (dataUrl) {
    anchorTriggered = triggerAnchorDownload(dataUrl, safeName);
    usedMethod = 'download_data_url';
  }

  // 4) On Android WebView, file:// / content://, iOS Safari/PWA, or if anchor download failed,
  // open the Mobile Save/Share sheet as a guaranteed rescue!
  const needsManualSheet =
    !anchorTriggered ||
    isWebView ||
    isRestrictedOrigin ||
    (isIOS && effectiveMime === XLSX_MIME_TYPE);

  if (needsManualSheet && fallbackListeners.size > 0) {
    emitMobileDownloadFallback({
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      filename: safeName,
      sizeBytes: blob.size,
      mimeType: effectiveMime,
      blob,
      blobUrl,
      dataUrl,
      base64: base64 || undefined,
      savedToDownloads: false,
      hasNativeAndroid,
      isRestrictedOrigin,
      isWebView,
      isIOS,
    });
    return {
      method: anchorTriggered ? usedMethod : 'fallback_sheet',
      needsManualSheet: true,
      filename: safeName,
      sizeBytes: blob.size,
    };
  }

  return {
    method: usedMethod,
    needsManualSheet: false,
    filename: safeName,
    sizeBytes: blob.size,
  };
}

/**
 * Saves an in-memory .xlsx workbook buffer completely offline on Mobile (Android/iOS APK,
 * standalone offline HTML, PWA & browsers) and Desktop without any network requests.
 */
export async function downloadXlsxBufferOffline(
  data: ArrayBuffer | Uint8Array,
  filename: string
): Promise<DownloadOfflineResult> {
  const safeBase = sanitizeDownloadFilename(
    filename.replace(/\.xlsx$/i, ''),
    'BOQ_Report'
  );
  const safeName = `${safeBase}.xlsx`;
  const bytes = data instanceof Uint8Array ? new Uint8Array(data) : new Uint8Array(data);
  const blob = new Blob([bytes], { type: XLSX_MIME_TYPE });
  return downloadBlobOffline(blob, safeName, XLSX_MIME_TYPE, bytes);
}
