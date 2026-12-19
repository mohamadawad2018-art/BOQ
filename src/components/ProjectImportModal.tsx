import React from 'react';
import {
  AlertTriangle,
  Building2,
  CopyPlus,
  FileJson,
  FolderPlus,
  RefreshCw,
  X,
} from 'lucide-react';
import type { Project } from '../types/boq';

export interface ProjectImportModalState {
  open: boolean;
  project: Project | null;
  existingProject: Project | null;
  exportedAt?: string;
  version?: string;
  error?: string | null;
  photosCount?: number;
}

interface ProjectImportModalProps {
  state: ProjectImportModalState;
  onClose: () => void;
  onImportAsNew: () => void;
  onReplaceExisting: () => void;
}

export const ProjectImportModal: React.FC<ProjectImportModalProps> = ({
  state,
  onClose,
  onImportAsNew,
  onReplaceExisting,
}) => {
  if (!state.open) return null;

  const { project, existingProject, exportedAt, error, photosCount } = state;
  const totalBlocks = project?.blocks?.length || 0;
  const totalFloors = (project?.blocks || []).reduce(
    (acc, b) => acc + (b.floors?.length || 0),
    0
  );
  const totalSpaces = (project?.blocks || []).reduce(
    (acc, b) =>
      acc + (b.floors || []).reduce((fa, f) => fa + (f.spaces?.length || 0), 0),
    0
  );

  const formattedExportDate = exportedAt
    ? new Date(exportedAt).toLocaleString('ar-EG', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '';

  return (
    <div
      className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="استيراد مشروع BOQ"
        className="modal-scroll-safe w-full max-w-md rounded-2xl border border-slate-700/90 bg-[#111827] p-5 shadow-2xl space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${
                error
                  ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                  : existingProject
                  ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                  : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
              }`}
            >
              {error ? (
                <AlertTriangle className="h-5 w-5" />
              ) : (
                <FileJson className="h-5 w-5" />
              )}
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-100">
                {error
                  ? 'تعذر استيراد المشروع'
                  : existingProject
                  ? 'المشروع موجود مسبقاً'
                  : 'استيراد مشروع BOQ'}
              </h2>
              <p className="text-xs text-slate-400">
                {error
                  ? 'تحقق من الملف المحدد وأعد المحاولة'
                  : existingProject
                  ? 'اختر طريقة استيراد هذا الملف'
                  : 'مراجعة بيانات المشروع قبل الإضافة'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-700 bg-[#0b0f19] text-slate-400 hover:text-slate-100 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error ? (
          <>
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs sm:text-sm text-rose-200 leading-relaxed">
              {error}
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] rounded-xl bg-slate-800 hover:bg-slate-700 px-5 text-xs sm:text-sm font-bold text-slate-100 transition-colors"
              >
                حسناً
              </button>
            </div>
          </>
        ) : project ? (
          <>
            <div className="rounded-xl border border-slate-800 bg-[#0b0f19] p-4 space-y-2.5">
              <div className="flex items-center gap-2">
                <Building2 className="h-4 w-4 shrink-0 text-emerald-400" />
                <span className="text-sm font-bold text-slate-100 truncate">
                  {project.name?.trim() || 'مشروع بدون اسم'}
                </span>
              </div>

              {project.location?.trim() && (
                <p className="text-xs text-slate-400">الموقع: {project.location.trim()}</p>
              )}

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-2 border-t border-slate-800/80 text-xs text-slate-300">
                <span>
                  <strong className="font-num text-emerald-300">{totalBlocks}</strong> أبنية
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  <strong className="font-num text-emerald-300">{totalFloors}</strong> طوابق
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  <strong className="font-num text-emerald-300">{totalSpaces}</strong> فراغ
                </span>
                {typeof photosCount === 'number' && photosCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      <strong className="font-num text-cyan-300">{photosCount}</strong> صورة
                    </span>
                  </>
                )}
              </div>

              {formattedExportDate && (
                <p className="text-[11px] text-slate-500">
                  تاريخ التصدير: {formattedExportDate}
                </p>
              )}
            </div>

            {existingProject ? (
              <div className="space-y-3">
                <p className="text-xs sm:text-sm text-amber-200 leading-relaxed rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5">
                  يوجد مشروع محفوظ بالفعل بنفس المعرّف باسم{' '}
                  <strong className="text-amber-100">
                    «{existingProject.name?.trim() || 'بدون اسم'}»
                  </strong>
                  . يمكنك استيراده كنسخة مستقلة جديدة أو استبدال المشروع الحالي وتحديث بياناته.
                </p>

                <div className="grid grid-cols-1 gap-2">
                  <button
                    type="button"
                    onClick={onImportAsNew}
                    className="inline-flex w-full items-center justify-center gap-2 min-h-[46px] rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 text-sm font-bold text-white transition-colors"
                  >
                    <CopyPlus className="h-4 w-4" />
                    <span>استيراد كنسخة جديدة</span>
                  </button>

                  <button
                    type="button"
                    onClick={onReplaceExisting}
                    className="inline-flex w-full items-center justify-center gap-2 min-h-[46px] rounded-xl border border-amber-500/45 bg-amber-500/15 hover:bg-amber-500/25 px-4 text-sm font-bold text-amber-200 transition-colors"
                  >
                    <RefreshCw className="h-4 w-4" />
                    <span>تحديث المشروع الحالي</span>
                  </button>

                  <button
                    type="button"
                    onClick={onClose}
                    className="min-h-[42px] rounded-xl border border-slate-700 bg-[#0b0f19] px-4 text-xs sm:text-sm font-semibold text-slate-300 hover:bg-slate-800 transition-colors"
                  >
                    إلغاء
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row gap-2 pt-1">
                <button
                  type="button"
                  onClick={onImportAsNew}
                  className="inline-flex flex-1 items-center justify-center gap-2 min-h-[46px] rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 text-sm font-bold text-white transition-colors"
                >
                  <FolderPlus className="h-4 w-4" />
                  <span>إضافة وفتح المشروع</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[46px] rounded-xl border border-slate-700 bg-[#0b0f19] px-5 text-xs sm:text-sm font-semibold text-slate-300 hover:bg-slate-800 transition-colors"
                >
                  إلغاء
                </button>
              </div>
            )}
          </>
        ) : null}
      </div>
    </div>
  );
};
