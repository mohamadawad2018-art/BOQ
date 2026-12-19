import React from 'react';
import { CheckCircle2, Download, HardDrive, Laptop, Smartphone, Sparkles, Upload, X } from 'lucide-react';
import type { EmbeddedReleaseMeta } from '../utils/standaloneExport';

interface UpdateGuideModalProps {
  open: boolean;
  mode: 'first_time' | 'update';
  releaseMeta: EmbeddedReleaseMeta;
  onClose: () => void;
  onExportJSON: () => void;
  onImportJSON: () => void;
}

export const UpdateGuideModal: React.FC<UpdateGuideModalProps> = ({
  open,
  mode,
  releaseMeta,
  onClose,
  onExportJSON,
  onImportJSON,
}) => {
  if (!open) return null;

  const seqLabel = String(releaseMeta.sequence).padStart(2, '0');
  const isUpdate = mode === 'update';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto"
      dir="rtl"
    >
      <div className="modal-scroll-safe w-full max-w-lg rounded-2xl bg-[#111827] border border-cyan-500/40 shadow-2xl my-auto">
        <div className="flex items-start justify-between gap-3 px-4 sm:px-5 py-4 border-b border-slate-800/90 bg-[#0b0f19]/70">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                isUpdate
                  ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                  : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
              }`}
            >
              {isUpdate ? <HardDrive className="h-5 w-5" /> : <Sparkles className="h-5 w-5" />}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm sm:text-base font-bold text-slate-100">
                  {isUpdate
                    ? 'تم تحديث التطبيق إلى نسخة جديدة'
                    : 'أهلاً بك — أول مرة تفتح التطبيق'}
                </h2>
                <span className="font-num text-[11px] font-bold px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  v{releaseMeta.version} · #{seqLabel}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                {isUpdate
                  ? 'اتبع هذه الخطوات البسيطة في كل مرة يصلك تحديث جديد للحفاظ على مشاريعك'
                  : 'تعرّف بسرعة على طريقة العمل أوفلاين وكيفية الحفاظ على ملفاتك عند التحديث مستقبلاً'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-800 bg-[#0b0f19] text-slate-400 hover:text-slate-100 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-3 text-xs sm:text-sm text-slate-200 leading-relaxed">
          {isUpdate ? (
            <>
              <div className="rounded-xl bg-[#0b0f19] border border-slate-800 p-3 flex items-start gap-2.5">
                <Laptop className="h-4 w-4 text-emerald-400 shrink-0 mt-1" />
                <div>
                  <div className="font-bold text-emerald-300 text-xs sm:text-sm">
                    على اللابتوب أو التطبيق المثبت على الشاشة الرئيسية:
                  </div>
                  <p className="text-xs text-slate-300 mt-0.5">
                    جميع مشاريعك وصورك القديمة محفوظة تلقائياً داخل النسخة الجديدة دون أي خطوة
                    إضافية.
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-[#0b0f19] border border-cyan-500/30 p-3 flex items-start gap-2.5">
                <Smartphone className="h-4 w-4 text-cyan-400 shrink-0 mt-1" />
                <div>
                  <div className="font-bold text-cyan-300 text-xs sm:text-sm">
                    على الموبايل (عند استلام الملف من واتساب أو تلغرام):
                  </div>
                  <ol className="text-xs text-slate-300 mt-1 space-y-1 list-decimal list-inside">
                    <li>
                      إذا لم تظهر مشاريعك السابقة هنا، اضغط{' '}
                      <strong className="text-white">«استعادة نسخة احتياطية (Restore)»</strong>{' '}
                      بالأسفل واختر ملف النسخة الاحتياطية الذي حفظته من النسخة القديمة.
                    </li>
                    <li>
                      وقبل أي تحديث قادم مستقبلاً، افتح قائمة <strong className="text-white">«أدوات»</strong>{' '}
                      واضغط <strong className="text-white">«تصدير نسخة احتياطية (Backup)»</strong>{' '}
                      ليظل عملك آمناً.
                    </li>
                  </ol>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="rounded-xl bg-[#0b0f19] border border-emerald-500/30 p-3 flex items-start gap-2.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-1" />
                <div>
                  <div className="font-bold text-emerald-300 text-xs sm:text-sm">
                    يعمل أوفلاين 100% مع حفظ تلقائي فوري:
                  </div>
                  <p className="text-xs text-slate-300 mt-0.5">
                    كل الحسابات والصور وتصدير ملفات Excel تعمل بدون إنترنت نهائياً، وإذا أغلقت
                    التطبيق فجأة تعود لنفس الصفحة والمكان تلقائياً.
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-[#0b0f19] border border-slate-800 p-3 flex items-start gap-2.5">
                <Smartphone className="h-4 w-4 text-cyan-400 shrink-0 mt-1" />
                <div>
                  <div className="font-bold text-cyan-300 text-xs sm:text-sm">
                    ماذا تفعل مستقبلاً عند استلام أي تحديث جديد؟
                  </div>
                  <p className="text-xs text-slate-300 mt-0.5">
                    على اللابتوب تبقى مشاريعك تلقائياً عند فتح الملف الجديد. وعلى الموبايل
                    (واتساب/تلغرام) اضغط{' '}
                    <strong className="text-white">«تصدير نسخة احتياطية (Backup)»</strong> من قائمة
                    «أدوات» قبل فتح النسخة الجديدة، ثم استعدها بضغطة واحدة.
                  </p>
                </div>
              </div>
            </>
          )}
        </div>

        <div className="px-4 sm:px-5 py-3.5 border-t border-slate-800/90 bg-[#0b0f19]/60 flex flex-wrap items-center justify-end gap-2">
          {isUpdate && (
            <button
              type="button"
              onClick={onImportJSON}
              className="inline-flex items-center gap-1.5 min-h-[42px] rounded-xl bg-cyan-600 hover:bg-cyan-500 px-3.5 text-xs font-bold text-white transition-colors"
            >
              <Upload className="h-4 w-4" />
              <span>استعادة نسخة احتياطية (Restore)</span>
            </button>
          )}

          <button
            type="button"
            onClick={onExportJSON}
            className="inline-flex items-center gap-1.5 min-h-[42px] rounded-xl border border-slate-700 bg-[#111827] hover:border-cyan-500/40 px-3.5 text-xs font-bold text-slate-200 transition-colors"
          >
            <Download className="h-4 w-4" />
            <span>تصدير نسخة احتياطية (Backup)</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 text-xs font-bold text-white transition-colors"
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>{isUpdate ? 'حسناً، متابعة العمل' : 'فهمت، بدء العمل'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
