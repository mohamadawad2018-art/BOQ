import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  ChevronDown,
  ChevronUp,
  Download,
  ImagePlus,
  Loader2,
  Maximize2,
  Trash2,
  X,
} from 'lucide-react';
import { FieldPhoto, RehabPriority } from '../types/boq';
import {
  compressImageFile,
  deletePhotoData,
  getManyPhotoData,
  savePhotoData,
} from '../services/photoStorageService';
import { createId } from '../utils/calculations';

interface FieldPhotosSectionProps {
  photos: FieldPhoto[];
  onChange: (next: FieldPhoto[]) => void;
  entityLabel: string;
  compact?: boolean;
  /** Optional custom heading title (e.g. "توثيق الوضع الراهن (صور الكشف)"). */
  title?: string;
  /** Optional collapsible accordion mode inside Space cards. */
  collapsible?: boolean;
  defaultCollapsed?: boolean;
  /** General notes for the entire group of photos / current condition of the space. */
  generalNotes?: string;
  onChangeGeneralNotes?: (next: string) => void;
  /** Optional rehabilitation priority level. */
  rehabPriority?: RehabPriority | '';
  onChangeRehabPriority?: (next: RehabPriority | '') => void;
  /** Optional current defects notes field. */
  defectNotes?: string;
  onChangeDefectNotes?: (next: string) => void;
}

export const FieldPhotosSection: React.FC<FieldPhotosSectionProps> = ({
  photos,
  onChange,
  entityLabel,
  compact = false,
  title,
  collapsible = false,
  defaultCollapsed = false,
  generalNotes,
  onChangeGeneralNotes,
  rehabPriority,
  onChangeRehabPriority,
  defectNotes,
  onChangeDefectNotes,
}) => {
  const [photoDataMap, setPhotoDataMap] = useState<Record<string, string>>({});
  const [processing, setProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<boolean>(collapsible ? defaultCollapsed : false);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    const missingIds = photos.map((p) => p.id).filter((id) => !photoDataMap[id]);
    if (missingIds.length === 0) return;

    void getManyPhotoData(missingIds).then((loaded) => {
      if (!active || Object.keys(loaded).length === 0) return;
      setPhotoDataMap((prev) => ({ ...prev, ...loaded }));
    });

    return () => {
      active = false;
    };
  }, [photos, photoDataMap]);

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setProcessing(true);
    setErrorMsg(null);

    try {
      const addedPhotos: FieldPhoto[] = [];
      const newMapEntries: Record<string, string> = {};

      for (const file of Array.from(files)) {
        if (!file.type.startsWith('image/')) continue;
        const compressed = await compressImageFile(file, 1024, 0.7);
        const id = createId('ph');
        await savePhotoData(id, compressed.dataUrl);
        newMapEntries[id] = compressed.dataUrl;
        addedPhotos.push({
          id,
          caption: '',
          takenAt: new Date().toISOString(),
          width: compressed.width,
          height: compressed.height,
          sizeKb: compressed.sizeKb,
        });
      }

      if (addedPhotos.length > 0) {
        setPhotoDataMap((prev) => ({ ...prev, ...newMapEntries }));
        onChange([...addedPhotos, ...photos]);
      } else {
        setErrorMsg('يُرجى اختيار ملفات صور صالحة فقط.');
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'تعذر التقاط أو حفظ الصورة محلياً.'
      );
    } finally {
      setProcessing(false);
    }
  };

  const handleCaptionChange = (photoId: string, caption: string) => {
    onChange(photos.map((p) => (p.id === photoId ? { ...p, caption } : p)));
  };

  const handleDeletePhoto = async (photoId: string) => {
    await deletePhotoData(photoId);
    setPhotoDataMap((prev) => {
      const next = { ...prev };
      delete next[photoId];
      return next;
    });
    if (previewId === photoId) {
      setPreviewId(null);
    }
    onChange(photos.filter((p) => p.id !== photoId));
  };

  const handleDownloadPhoto = (photo: FieldPhoto) => {
    const dataUrl = photoDataMap[photo.id];
    if (!dataUrl) return;
    const link = document.createElement('a');
    link.href = dataUrl;
    const safeLabel = (photo.caption.trim() || entityLabel || 'photo').replace(
      /[\\/:*?"<>|]/g,
      '_'
    );
    link.download = `${safeLabel}_${photo.takenAt.slice(0, 10)}.jpg`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const previewPhoto = previewId ? photos.find((p) => p.id === previewId) || null : null;

  const priorityBadge =
    rehabPriority === 'urgent'
      ? { label: 'طارئ', cls: 'bg-rose-500/15 border-rose-500/40 text-rose-300' }
      : rehabPriority === 'medium'
      ? { label: 'متوسط', cls: 'bg-amber-500/15 border-amber-500/40 text-amber-300' }
      : rehabPriority === 'low'
      ? { label: 'منخفض / سليم', cls: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300' }
      : null;

  const headingText = title || `صور التوثيق الميداني — ${entityLabel}`;

  return (
    <div className="rounded-xl bg-[#0b0f19]/75 border border-slate-800 p-3.5 space-y-3">
      {/* Header & Capture Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        {collapsible ? (
          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            className="flex flex-1 min-w-[200px] items-center justify-between gap-2 text-right group"
            aria-expanded={!collapsed}
          >
            <div className="min-w-0">
              <h5 className="text-xs sm:text-sm font-bold text-slate-200 group-hover:text-cyan-300 transition-colors flex flex-wrap items-center gap-2">
                <Camera className="h-4 w-4 text-cyan-400 shrink-0" />
                <span>
                  {headingText} ({photos.length})
                </span>
                {priorityBadge && (
                  <span
                    className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${priorityBadge.cls}`}
                  >
                    {priorityBadge.label}
                  </span>
                )}
              </h5>
              {!compact && (
                <p className="text-[11px] text-slate-400 mt-0.5">
                  توثيق مرحلة ما قبل التأهيل فقط — تُضغط الصور (عرض 1024px · جودة 70% JPEG) وتُحفظ محلياً في IndexedDB
                </p>
              )}
            </div>
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-700/80 bg-[#111827] text-slate-300">
              {collapsed ? (
                <ChevronDown className="h-4 w-4" />
              ) : (
                <ChevronUp className="h-4 w-4" />
              )}
            </span>
          </button>
        ) : (
          <div>
            <h5 className="text-xs sm:text-sm font-semibold text-slate-200 flex items-center gap-1.5">
              <Camera className="h-4 w-4 text-cyan-400" />
              <span>
                {headingText} ({photos.length})
              </span>
            </h5>
            {!compact && (
              <p className="text-[11px] text-slate-400 mt-0.5">
                تُضغط الصور (1024px · جودة 70% JPEG) وتُحفظ محلياً في IndexedDB مع بيانات المشروع
              </p>
            )}
          </div>
        )}

        {!collapsed && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={processing}
              onClick={() => cameraInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-60 text-xs font-bold text-white transition-colors whitespace-nowrap"
            >
              {processing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Camera className="h-4 w-4" />
              )}
              <span>التقاط بالكاميرا</span>
            </button>

            <button
              type="button"
              disabled={processing}
              onClick={() => galleryInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl border border-slate-700 bg-[#111827] hover:border-cyan-500/50 hover:text-cyan-300 disabled:opacity-60 text-xs font-semibold text-slate-200 transition-colors whitespace-nowrap"
            >
              <ImagePlus className="h-4 w-4 text-emerald-400" />
              <span>من المعرض</span>
            </button>
          </div>
        )}
      </div>

      {!collapsed && (
      <div className="space-y-3">
      {/* Optional Pre-Rehab Assessment Fields: Priority + Defect Notes */}
      {(onChangeRehabPriority || onChangeDefectNotes) && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 pt-2 border-t border-slate-800/80">
          {onChangeRehabPriority && (
            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-slate-300 flex items-center gap-1">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                أولوية التأهيل (اختياري)
              </span>
              <select
                value={rehabPriority || ''}
                onChange={(e) => onChangeRehabPriority(e.target.value as RehabPriority | '')}
                className="w-full min-h-[40px] rounded-xl bg-[#111827] border border-slate-700/80 px-3 text-xs font-semibold text-slate-100 outline-none focus:border-cyan-400/70"
              >
                <option value="">غير محددة</option>
                <option value="urgent">طارئ</option>
                <option value="medium">متوسط</option>
                <option value="low">منخفض أو سليم</option>
              </select>
            </label>
          )}

          {onChangeDefectNotes && (
            <label className={`block space-y-1 ${onChangeRehabPriority ? 'md:col-span-2' : 'md:col-span-3'}`}>
              <span className="text-[11px] font-semibold text-slate-300">
                ملاحظات العيوب الراهنة (اختياري)
              </span>
              <input
                type="text"
                value={defectNotes || ''}
                onChange={(e) => onChangeDefectNotes(e.target.value)}
                placeholder="مثال: تشققات جدارية، رطوبة سقف، تهالك بلاط أو أبواب..."
                className="w-full min-h-[40px] rounded-xl bg-[#111827] border border-slate-700/80 px-3 text-xs text-slate-100 placeholder:text-slate-500 outline-none focus:border-cyan-400/70"
              />
            </label>
          )}
        </div>
      )}

      {/* Optional General Notes Textarea for the entire Photo Group */}
      {onChangeGeneralNotes && (
        <label className="block space-y-1">
          <span className="text-[11px] font-semibold text-slate-300">
            ملاحظات عامة على الصور / الحالة الراهنة للفراغ
          </span>
          <textarea
            rows={2}
            value={generalNotes || ''}
            onChange={(e) => onChangeGeneralNotes(e.target.value)}
            placeholder="أضف ملخصاً عاماً عن الحالة الراهنة للفراغ وما تظهره صور الكشف..."
            className="w-full rounded-xl bg-[#111827] border border-slate-700/80 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 outline-none focus:border-cyan-400/70 resize-y"
          />
        </label>
      )}

      {/* Hidden File Inputs (Camera + Gallery) */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(e) => {
          void handleFilesSelected(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={(e) => {
          void handleFilesSelected(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />

      {errorMsg && (
        <div className="rounded-lg bg-rose-500/10 border border-rose-500/35 px-3 py-2 text-xs text-rose-300">
          {errorMsg}
        </div>
      )}

      {photos.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-800 px-4 py-5 text-center text-xs text-slate-500">
          لا توجد صور ميدانية مرفقة لـ «{entityLabel}» بعد — اضغط «التقاط بالكاميرا» لتوثيق الحالة الإنشائية أو المعمارية.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {photos.map((photo) => {
            const src = photoDataMap[photo.id];
            const timeLabel = new Date(photo.takenAt).toLocaleString('ar-EG', {
              month: 'short',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            });

            return (
              <div
                key={photo.id}
                className="rounded-xl bg-[#111827] border border-slate-800 overflow-hidden flex flex-col"
              >
                {/* Thumbnail */}
                <div className="relative aspect-[4/3] bg-slate-950 flex items-center justify-center overflow-hidden group">
                  {src ? (
                    <img
                      src={src}
                      alt={photo.caption || entityLabel}
                      onClick={() => setPreviewId(photo.id)}
                      className="h-full w-full object-cover cursor-pointer transition-transform duration-200 group-hover:scale-[1.02]"
                    />
                  ) : (
                    <span className="text-[11px] text-slate-500">جاري تحميل الصورة...</span>
                  )}

                  <div className="absolute top-2 left-2 flex items-center gap-1">
                    {src && (
                      <>
                        <button
                          type="button"
                          onClick={() => setPreviewId(photo.id)}
                          title="عرض بالحجم الكامل"
                          className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-950/80 text-slate-200 hover:bg-cyan-600 transition-colors"
                          aria-label="عرض بالحجم الكامل"
                        >
                          <Maximize2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadPhoto(photo)}
                          title="تنزيل الصورة"
                          className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-950/80 text-slate-200 hover:bg-emerald-600 transition-colors"
                          aria-label="تنزيل الصورة"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleDeletePhoto(photo.id)}
                      title="حذف الصورة"
                      className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-950/80 text-rose-300 hover:bg-rose-600 hover:text-white transition-colors"
                      aria-label="حذف الصورة"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="absolute bottom-2 right-2 rounded-md bg-slate-950/80 px-2 py-0.5 text-[10px] font-num text-slate-300">
                    {timeLabel}
                    {photo.sizeKb ? ` · ${photo.sizeKb}KB` : ''}
                  </div>
                </div>

                {/* Caption Input */}
                <label className="block p-2.5 border-t border-slate-800/80 space-y-1">
                  <span className="text-[10px] font-semibold text-slate-400">
                    ملاحظة / وصف الصورة
                  </span>
                  <input
                    type="text"
                    value={photo.caption}
                    onChange={(e) => handleCaptionChange(photo.id, e.target.value)}
                    placeholder="مثال: تشقق فوق النافذة / رطوبة بالزاوية..."
                    className="w-full min-h-[38px] rounded-lg bg-[#0b0f19] border border-slate-800 px-2.5 text-xs text-slate-100 placeholder:text-slate-600 focus:border-cyan-400/70 outline-none"
                  />
                </label>
              </div>
            );
          })}
        </div>
      )}
      </div>
      )}

      {/* Full-Screen Lightbox Modal */}
      {previewPhoto && photoDataMap[previewPhoto.id] && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/92 p-4 backdrop-blur-sm"
          onClick={() => setPreviewId(null)}
        >
          <div
            className="relative max-w-4xl w-full rounded-2xl bg-[#111827] border border-slate-700 overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-800">
              <div className="min-w-0">
                <div className="text-sm font-bold text-slate-100 truncate">
                  {previewPhoto.caption.trim() || entityLabel}
                </div>
                <div className="text-[11px] font-num text-slate-400">
                  {new Date(previewPhoto.takenAt).toLocaleString('ar-EG')}
                  {previewPhoto.width && previewPhoto.height
                    ? ` · ${previewPhoto.width}×${previewPhoto.height}`
                    : ''}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleDownloadPhoto(previewPhoto)}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white transition-colors"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>حفظ الصورة</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewId(null)}
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
                  aria-label="إغلاق المعاينة"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="bg-black flex items-center justify-center max-h-[78vh] overflow-auto p-2">
              <img
                src={photoDataMap[previewPhoto.id]}
                alt={previewPhoto.caption || entityLabel}
                className="max-h-[75vh] w-auto object-contain rounded"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
