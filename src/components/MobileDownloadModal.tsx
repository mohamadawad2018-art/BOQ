import React, { useEffect, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  Info,
  Share2,
  X,
} from 'lucide-react';
import {
  type MobileDownloadFallbackPayload,
  tryShareFileOffline,
} from '../utils/mobileDownload';

interface MobileDownloadModalProps {
  payload: MobileDownloadFallbackPayload | null;
  onClose: () => void;
  onNotify?: (message: string) => void;
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export const MobileDownloadModal: React.FC<MobileDownloadModalProps> = ({
  payload,
  onClose,
  onNotify,
}) => {
  const [shareNote, setShareNote] = useState<string | null>(null);

  useEffect(() => {
    setShareNote(null);
  }, [payload?.id]);

  if (!payload) return null;

  const isExcel = payload.filename.toLowerCase().endsWith('.xlsx');
  const directHref = payload.dataUrl || payload.blobUrl;

  const handleShareClick = async () => {
    setShareNote(null);
    const outcome = await tryShareFileOffline(
      payload.blob,
      payload.filename,
      payload.mimeType
    );
    if (outcome === 'shared') {
      onNotify?.('تمت مشاركة / حفظ الملف بنجاح');
      onClose();
    } else if (outcome === 'unavailable') {
      setShareNote(
        'المشاركة المباشرة غير مدعومة داخل هذا المتصفح/العارض. استخدم زر «تنزيل مباشر» أدناه أو افتح الأداة في متصفح Chrome.'
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-slate-950/80 backdrop-blur-sm p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="mobile-download-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-[#111827] border border-emerald-500/40 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-4 py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-400">
              {isExcel ? (
                <FileSpreadsheet className="h-5 w-5" />
              ) : (
                <Download className="h-5 w-5" />
              )}
            </div>
            <div className="min-w-0">
              <h3
                id="mobile-download-title"
                className="text-sm font-bold text-slate-100 truncate"
              >
                {isExcel ? 'ملف Excel جاهز للحفظ' : 'الملف جاهز للحفظ'}
              </h3>
              <p className="text-[11px] text-slate-400 truncate font-num" dir="ltr">
                {payload.filename} ({formatFileSize(payload.sizeBytes)})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-700/80 bg-[#0b0f19] text-slate-400 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <p className="text-xs leading-relaxed text-slate-300">
            في وضع الأوفلاين على الموبايل أو تطبيق WebView، إذا لم يبدأ التنزيل تلقائياً
            اضغط أحد الأزرار التالية لحفظ الملف على جهازك:
          </p>

          <div className="space-y-2.5">
            {directHref && (
              <a
                href={directHref}
                download={payload.filename}
                onClick={() => {
                  onNotify?.(`جاري حفظ ${payload.filename}...`);
                }}
                className="flex items-center justify-center gap-2 w-full min-h-[48px] rounded-xl bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 px-4 text-sm font-bold text-white transition-colors shadow-lg shadow-emerald-950/40"
              >
                <Download className="h-4 w-4 shrink-0" />
                <span>تنزيل مباشر إلى الهاتف</span>
              </a>
            )}

            <button
              type="button"
              onClick={() => void handleShareClick()}
              className="flex items-center justify-center gap-2 w-full min-h-[46px] rounded-xl bg-cyan-600/20 hover:bg-cyan-600/30 border border-cyan-500/45 px-4 text-sm font-bold text-cyan-200 transition-colors"
            >
              <Share2 className="h-4 w-4 shrink-0" />
              <span>مشاركة / فتح بـ Excel أو واتساب</span>
            </button>

            {payload.dataUrl && payload.blobUrl && (
              <a
                href={payload.blobUrl}
                download={payload.filename}
                onClick={() => {
                  onNotify?.(`جاري محاولة الحفظ البديلة لـ ${payload.filename}...`);
                }}
                className="flex items-center justify-center gap-2 w-full min-h-[44px] rounded-xl bg-[#0b0f19] hover:bg-slate-800 border border-slate-700 px-4 text-xs font-semibold text-slate-200 transition-colors"
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                <span>رابط تنزيل بديل (متوافق مع Chrome)</span>
              </a>
            )}
          </div>

          {shareNote && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 p-3 text-xs text-amber-200 leading-relaxed">
              {shareNote}
            </div>
          )}

          {(payload.isRestrictedOrigin || payload.isWebView) && (
            <div className="flex items-start gap-2 rounded-xl bg-[#0b0f19] border border-slate-800 p-3 text-[11px] leading-relaxed text-slate-400">
              <Info className="h-4 w-4 text-cyan-400 shrink-0 mt-0.5" />
              <span>
                إذا فتحت ملف الأوفلاين من داخل «عارض HTML» في مدير الملفات أو واتساب
                ومنع الهاتف التحميل، افتح ملف الأداة بواسطة متصفح{' '}
                <strong className="text-slate-200">Google Chrome</strong> أو استخدم
                النسخة المثبّتة على الشاشة الرئيسية ليتم تصدير Excel مباشرة.
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
