export const XLSX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function isAndroidWebViewOrCapacitor(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const win = window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean };
  };
  if (win.Capacitor?.isNativePlatform?.()) return true;
  return /; wv\)/i.test(navigator.userAgent);
}

/**
 * Saves an in-memory Blob completely offline on Android WebView/Capacitor APK,
 * Mobile (Android/iOS PWA, standalone HTML & browsers), and Desktop without any network requests.
 * Keeps Blob ObjectURL alive for 60s because mobile browsers/PWAs fail if revoked immediately.
 */
export async function downloadBlobOffline(
  blob: Blob,
  filename: string,
  mimeType?: string
): Promise<void> {
  const safeName = filename.trim() || 'download';

  // Legacy Edge/IE safety
  const nav =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { msSaveOrOpenBlob?: (b: Blob, n: string) => void })
      : undefined;
  if (nav?.msSaveOrOpenBlob) {
    nav.msSaveOrOpenBlob(blob, safeName);
    return;
  }

  // Inside Android WebView / Capacitor APK, prefer native share sheet when available because
  // WebView's default DownloadListener may ignore blob: links
  if (
    isAndroidWebViewOrCapacitor() &&
    typeof navigator !== 'undefined' &&
    typeof File !== 'undefined'
  ) {
    const shareNav = navigator as Navigator & {
      canShare?: (data: ShareData) => boolean;
      share?: (data: ShareData) => Promise<void>;
    };
    const file = new File([blob], safeName, {
      type: mimeType || blob.type || 'application/octet-stream',
    });
    if (shareNav.share && (!shareNav.canShare || shareNav.canShare({ files: [file] }))) {
      try {
        await shareNav.share({ files: [file], title: safeName });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        // Fall through to anchor download if WebView share failed
      }
    }
  }

  let anchorTriggered = false;
  try {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = safeName;
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    anchorTriggered = true;

    window.setTimeout(() => {
      try {
        if (link.parentNode) {
          link.parentNode.removeChild(link);
        }
      } catch {
        // ignore DOM cleanup errors
      }
    }, 1000);

    // Delayed revoke prevents broken downloads in iOS Safari & Android Chrome standalone PWAs
    window.setTimeout(() => {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // ignore cleanup errors
      }
    }, 60_000);
  } catch {
    anchorTriggered = false;
  }

  // Fallback for restrictive iOS/mobile standalone WebViews where <a download> is blocked
  if (!anchorTriggered && typeof navigator !== 'undefined' && typeof File !== 'undefined') {
    const shareNav = navigator as Navigator & {
      canShare?: (data: ShareData) => boolean;
      share?: (data: ShareData) => Promise<void>;
    };
    const file = new File([blob], safeName, {
      type: mimeType || blob.type || 'application/octet-stream',
    });
    if (shareNav.share && (!shareNav.canShare || shareNav.canShare({ files: [file] }))) {
      await shareNav.share({ files: [file], title: safeName });
      return;
    }
    const fallbackUrl = URL.createObjectURL(blob);
    window.location.assign(fallbackUrl);
    window.setTimeout(() => URL.revokeObjectURL(fallbackUrl), 60_000);
  }
}

/**
 * Saves an in-memory .xlsx workbook buffer completely offline on Mobile (Android/iOS PWA & browsers)
 * and Desktop without any network requests.
 */
export async function downloadXlsxBufferOffline(
  data: ArrayBuffer | Uint8Array,
  filename: string
): Promise<void> {
  const safeName = filename.toLowerCase().endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  const bytes = data instanceof Uint8Array ? new Uint8Array(data) : new Uint8Array(data);
  const blob = new Blob([bytes], { type: XLSX_MIME_TYPE });
  await downloadBlobOffline(blob, safeName, XLSX_MIME_TYPE);
}
