import { APP_OFFLINE_VERSION } from '../services/firebaseService';
import { downloadBlobOffline } from './mobileDownload';

const TOOL_RELEASE_SEQ_KEY = 'boq_tool_release_seq_v2';
const BASELINE_RELEASE_VERSION: string = '2.1';

export interface EmbeddedReleaseMeta {
  version: string;
  sequence: number;
  isUpdate: boolean;
}

function readCurrentReleaseSeq(): number {
  try {
    if (typeof window === 'undefined') return 0;
    const raw = window.localStorage.getItem(TOOL_RELEASE_SEQ_KEY);
    const parsed = raw ? parseInt(raw, 10) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function saveReleaseSeq(seq: number): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(TOOL_RELEASE_SEQ_KEY, String(seq));
  } catch {
    // ignore storage restriction errors
  }
}

export function formatStandaloneToolFilename(sequence: number): string {
  const safeSeq = Math.max(1, Math.floor(sequence));
  const padded = String(safeSeq).padStart(2, '0');
  return `BOQ-Offline-v${APP_OFFLINE_VERSION}-${padded}.html`;
}

export function peekNextStandaloneInfo(): {
  filename: string;
  sequence: number;
  isUpdate: boolean;
} {
  const sequence = readCurrentReleaseSeq() + 1;
  return {
    filename: formatStandaloneToolFilename(sequence),
    sequence,
    isUpdate: sequence > 1 || APP_OFFLINE_VERSION !== BASELINE_RELEASE_VERSION,
  };
}

export function peekNextStandaloneFilename(): string {
  return peekNextStandaloneInfo().filename;
}

export function readEmbeddedReleaseMeta(): EmbeddedReleaseMeta {
  try {
    if (typeof document !== 'undefined') {
      const metaEl = document.querySelector('meta[name="boq-release-meta"]');
      const rawContent = metaEl?.getAttribute('content');
      if (rawContent) {
        const parsed = JSON.parse(rawContent) as Partial<EmbeddedReleaseMeta>;
        if (parsed && typeof parsed.version === 'string' && typeof parsed.sequence === 'number') {
          return {
            version: parsed.version,
            sequence: parsed.sequence,
            isUpdate: Boolean(parsed.isUpdate),
          };
        }
      }
    }
  } catch {
    // ignore malformed meta
  }

  return {
    version: APP_OFFLINE_VERSION,
    sequence: 1,
    isUpdate: APP_OFFLINE_VERSION !== BASELINE_RELEASE_VERSION,
  };
}

function injectReleaseMetaIntoHtml(html: string, meta: EmbeddedReleaseMeta): string {
  const cleaned = html.replace(/<meta[^>]+name=["']boq-release-meta["'][^>]*>\s*/gi, '');
  const escapedJson = JSON.stringify(meta).replace(/'/g, '&#39;');
  const metaTag = `<meta name="boq-release-meta" content='${escapedJson}' />`;
  if (/<\/head>/i.test(cleaned)) {
    return cleaned.replace(/<\/head>/i, () => `    ${metaTag}\n  </head>`);
  }
  return `${metaTag}\n${cleaned}`;
}

/**
 * Downloads a single 100% self-contained offline HTML file with sequential release numbering
 * (`BOQ-Offline-v2.1-01.html`, `-02.html`, ...) and embedded release metadata so recipients
 * automatically see the update guide when opening any subsequent release.
 */
export async function downloadStandaloneOfflineTool(): Promise<{
  source: 'server' | 'self';
  filename: string;
  sequence: number;
  isUpdate: boolean;
}> {
  const { filename, sequence, isUpdate } = peekNextStandaloneInfo();
  const meta: EmbeddedReleaseMeta = {
    version: APP_OFFLINE_VERSION,
    sequence,
    isUpdate,
  };

  const isHttpOrigin =
    typeof window !== 'undefined' &&
    (window.location.protocol === 'http:' || window.location.protocol === 'https:');

  if (isHttpOrigin) {
    let html = '';
    try {
      const res = await fetch(`./BOQ-Offline-App.html?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      html = await res.text();
    } catch {
      throw new Error('تعذر تجهيز ملف الأداة المستقل حالياً. تأكد من تشغيل الخادم ثم أعد المحاولة.');
    }

    if (!html.includes('<div id="root">') || !html.includes('<script type="module">')) {
      throw new Error('ملف الأداة المستقل غير مكتمل. أعد المحاولة بعد لحظات.');
    }

    const finalHtml = injectReleaseMetaIntoHtml(html, meta);
    const bytes = new TextEncoder().encode(finalHtml);
    const blob = new Blob([bytes], { type: 'text/html;charset=utf-8' });
    await downloadBlobOffline(blob, filename, 'text/html;charset=utf-8', bytes);
    saveReleaseSeq(sequence);
    return { source: 'server', filename, sequence, isUpdate };
  }

  // Offline / standalone fallback (file:// or content://): clone current standalone document with cleared React mount
  const clone = document.documentElement.cloneNode(true) as HTMLElement;
  const rootEl = clone.querySelector('#root');
  if (rootEl) {
    rootEl.innerHTML = '';
  }
  clone.removeAttribute('data-theme-mode');
  clone.removeAttribute('data-surface-light');
  const fullHtml = injectReleaseMetaIntoHtml(`<!doctype html>\n${clone.outerHTML}`, meta);
  const bytes = new TextEncoder().encode(fullHtml);
  const blob = new Blob([bytes], { type: 'text/html;charset=utf-8' });
  await downloadBlobOffline(blob, filename, 'text/html;charset=utf-8', bytes);
  saveReleaseSeq(sequence);
  return { source: 'self', filename, sequence, isUpdate };
}
