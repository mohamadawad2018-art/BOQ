import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Camera,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FolderOpen,
  ImagePlus,
  Images,
  Loader2,
  Maximize2,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  compressImageFile,
  deletePhotoData,
  getManyPhotoData,
  savePhotoData,
} from '../services/photoStorageService';
import { loadUiResumeState, updateUiResumeState } from '../services/sessionResumeService';
import { FieldPhoto, Project } from '../types/boq';
import { createId } from '../utils/calculations';

type PhotoSourceKind = 'project' | 'floor' | 'space';

interface ArchivedPhotoItem {
  photo: FieldPhoto;
  kind: PhotoSourceKind;
  projectId: string;
  projectName: string;
  blockId?: string;
  blockName?: string;
  floorId?: string;
  floorName?: string;
  spaceId?: string;
  spaceName?: string;
  locationLabel: string;
}

interface PhotoArchiveViewProps {
  projects: Project[];
  activeProjectId: string;
  onUpdateProject: (projectId: string, updater: (prev: Project) => Project) => void;
  onNavigateToSurvey: (projectId: string, blockId?: string) => void;
  onNotify?: (message: string) => void;
}

export const PhotoArchiveView: React.FC<PhotoArchiveViewProps> = ({
  projects,
  activeProjectId,
  onUpdateProject,
  onNavigateToSurvey,
  onNotify,
}) => {
  const [initialPhotoResume] = useState(() => loadUiResumeState().photoArchive || {});
  const [scope, setScope] = useState<'active' | 'all'>(() =>
    initialPhotoResume.scope === 'all' ? 'all' : 'active'
  );
  const [selectedProjectFilter, setSelectedProjectFilter] = useState<string>(
    () => initialPhotoResume.selectedProjectFilter || 'all'
  );
  const [selectedBlockFilter, setSelectedBlockFilter] = useState<string>(
    () => initialPhotoResume.selectedBlockFilter || 'all'
  );
  const [kindFilter, setKindFilter] = useState<'all' | PhotoSourceKind>(() => {
    const saved = initialPhotoResume.kindFilter;
    return saved === 'project' || saved === 'floor' || saved === 'space' ? saved : 'all';
  });
  const [searchQuery, setSearchQuery] = useState(() => initialPhotoResume.searchQuery || '');

  // Upload target inside active project: 'project' | 'floor::<blockId>::<floorId>' | 'space::<blockId>::<floorId>::<spaceId>'
  const [uploadTarget, setUploadTarget] = useState<string>(
    () => initialPhotoResume.uploadTarget || 'project'
  );
  const [processing, setProcessing] = useState(false);
  const [photoDataMap, setPhotoDataMap] = useState<Record<string, string>>({});
  const [previewPhotoId, setPreviewPhotoId] = useState<string | null>(null);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const prevScopeRef = useRef(scope);
  const prevActiveProjectIdRef = useRef(activeProjectId);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) || projects[0],
    [projects, activeProjectId]
  );

  // Collect all photos cleanly across projects / blocks / floors / spaces
  const allArchivedPhotos = useMemo<ArchivedPhotoItem[]>(() => {
    const items: ArchivedPhotoItem[] = [];
    for (const proj of projects) {
      const projName = proj.name.trim() || 'مشروع بدون اسم';

      for (const ph of proj.photos || []) {
        items.push({
          photo: ph,
          kind: 'project',
          projectId: proj.id,
          projectName: projName,
          locationLabel: `${projName} · صورة عامة للمشروع`,
        });
      }

      for (const blk of proj.blocks) {
        const blkName = blk.name.trim() || 'بناء';
        for (const flr of blk.floors) {
          const flrName = flr.name.trim() || 'طابق';
          for (const ph of flr.photos || []) {
            items.push({
              photo: ph,
              kind: 'floor',
              projectId: proj.id,
              projectName: projName,
              blockId: blk.id,
              blockName: blkName,
              floorId: flr.id,
              floorName: flrName,
              locationLabel: `${blkName} ← ${flrName}`,
            });
          }

          for (const sp of flr.spaces) {
            const spName = sp.name.trim() || 'فراغ';
            for (const ph of sp.photos || []) {
              items.push({
                photo: ph,
                kind: 'space',
                projectId: proj.id,
                projectName: projName,
                blockId: blk.id,
                blockName: blkName,
                floorId: flr.id,
                floorName: flrName,
                spaceId: sp.id,
                spaceName: spName,
                locationLabel: `${blkName} ← ${flrName} ← ${spName}`,
              });
            }
          }
        }
      }
    }

    items.sort(
      (a, b) => new Date(b.photo.takenAt).getTime() - new Date(a.photo.takenAt).getTime()
    );
    return items;
  }, [projects]);

  const activeProjectCount = useMemo(
    () => allArchivedPhotos.filter((item) => item.projectId === activeProjectId).length,
    [allArchivedPhotos, activeProjectId]
  );

  // Build hierarchical upload destinations inside activeProject
  const uploadDestinations = useMemo(() => {
    const options: { value: string; label: string }[] = [
      {
        value: 'project',
        label: `عام للمشروع: ${activeProject?.name?.trim() || 'المشروع الحالي'}`,
      },
    ];
    if (!activeProject) return options;
    for (const blk of activeProject.blocks) {
      const blkName = blk.name.trim() || 'بناء';
      for (const flr of blk.floors) {
        const flrName = flr.name.trim() || 'طابق';
        options.push({
          value: `floor::${blk.id}::${flr.id}`,
          label: `${blkName} ← ${flrName} (صورة طابق)`,
        });
        for (const sp of flr.spaces) {
          options.push({
            value: `space::${blk.id}::${flr.id}::${sp.id}`,
            label: `${blkName} ← ${flrName} ← ${sp.name.trim() || 'فراغ'}`,
          });
        }
      }
    }
    return options;
  }, [activeProject]);

  // Reset invalid filters only when user switches scope or activeProjectId (not on initial restore)
  useEffect(() => {
    const scopeChanged = prevScopeRef.current !== scope;
    const projectChanged = prevActiveProjectIdRef.current !== activeProjectId;
    prevScopeRef.current = scope;
    prevActiveProjectIdRef.current = activeProjectId;

    if (scopeChanged || projectChanged) {
      setSelectedBlockFilter('all');
      if (scope === 'active') {
        setSelectedProjectFilter('all');
      }
      return;
    }

    if (
      selectedBlockFilter !== 'all' &&
      !activeProject?.blocks.some((b) => b.id === selectedBlockFilter)
    ) {
      setSelectedBlockFilter('all');
    }
  }, [scope, activeProjectId, activeProject, selectedBlockFilter]);

  useEffect(() => {
    if (!uploadDestinations.some((d) => d.value === uploadTarget)) {
      setUploadTarget('project');
    }
  }, [uploadDestinations, uploadTarget]);

  useEffect(() => {
    updateUiResumeState({
      photoArchive: {
        scope,
        selectedProjectFilter,
        selectedBlockFilter,
        kindFilter,
        searchQuery,
        uploadTarget,
      },
    });
  }, [scope, selectedProjectFilter, selectedBlockFilter, kindFilter, searchQuery, uploadTarget]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allArchivedPhotos.filter((item) => {
      if (scope === 'active' && item.projectId !== activeProjectId) return false;
      if (
        scope === 'all' &&
        selectedProjectFilter !== 'all' &&
        item.projectId !== selectedProjectFilter
      ) {
        return false;
      }
      if (
        scope === 'active' &&
        selectedBlockFilter !== 'all' &&
        item.blockId !== selectedBlockFilter
      ) {
        return false;
      }
      if (kindFilter !== 'all' && item.kind !== kindFilter) return false;
      if (q) {
        const hay = [
          item.photo.caption,
          item.projectName,
          item.blockName || '',
          item.floorName || '',
          item.spaceName || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    allArchivedPhotos,
    scope,
    activeProjectId,
    selectedProjectFilter,
    selectedBlockFilter,
    kindFilter,
    searchQuery,
  ]);

  // Lazy-load image data URLs from IndexedDB
  useEffect(() => {
    let active = true;
    const missingIds = filteredItems
      .map((item) => item.photo.id)
      .filter((id) => !photoDataMap[id]);
    if (missingIds.length === 0) return;

    void getManyPhotoData(missingIds).then((loaded) => {
      if (!active || Object.keys(loaded).length === 0) return;
      setPhotoDataMap((prev) => ({ ...prev, ...loaded }));
    });
    return () => {
      active = false;
    };
  }, [filteredItems, photoDataMap]);

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0 || !activeProject) return;
    setProcessing(true);
    try {
      const addedPhotos: FieldPhoto[] = [];
      const newEntries: Record<string, string> = {};

      for (const file of Array.from(files)) {
        if (!file.type.startsWith('image/')) continue;
        const compressed = await compressImageFile(file, 1280, 0.72);
        const id = createId('ph');
        await savePhotoData(id, compressed.dataUrl);
        newEntries[id] = compressed.dataUrl;
        addedPhotos.push({
          id,
          caption: '',
          takenAt: new Date().toISOString(),
          width: compressed.width,
          height: compressed.height,
          sizeKb: compressed.sizeKb,
        });
      }

      if (addedPhotos.length === 0) {
        onNotify?.('يُرجى اختيار ملفات صور صالحة فقط.');
        return;
      }

      setPhotoDataMap((prev) => ({ ...prev, ...newEntries }));

      onUpdateProject(activeProject.id, (proj) => {
        if (uploadTarget.startsWith('floor::')) {
          const [, blockId, floorId] = uploadTarget.split('::');
          return {
            ...proj,
            blocks: proj.blocks.map((b) =>
              b.id !== blockId
                ? b
                : {
                    ...b,
                    floors: b.floors.map((f) =>
                      f.id !== floorId
                        ? f
                        : { ...f, photos: [...addedPhotos, ...(f.photos || [])] }
                    ),
                  }
            ),
          };
        }
        if (uploadTarget.startsWith('space::')) {
          const [, blockId, floorId, spaceId] = uploadTarget.split('::');
          return {
            ...proj,
            blocks: proj.blocks.map((b) =>
              b.id !== blockId
                ? b
                : {
                    ...b,
                    floors: b.floors.map((f) =>
                      f.id !== floorId
                        ? f
                        : {
                            ...f,
                            spaces: f.spaces.map((sp) =>
                              sp.id !== spaceId
                                ? sp
                                : { ...sp, photos: [...addedPhotos, ...(sp.photos || [])] }
                            ),
                          }
                    ),
                  }
            ),
          };
        }
        return {
          ...proj,
          photos: [...addedPhotos, ...(proj.photos || [])],
        };
      });

      onNotify?.(`تم حفظ ${addedPhotos.length} صورة في سجل المشروع`);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'تعذر حفظ الصور.');
    } finally {
      setProcessing(false);
    }
  };

  const handleUpdateCaption = (item: ArchivedPhotoItem, nextCaption: string) => {
    onUpdateProject(item.projectId, (proj) => {
      if (item.kind === 'project') {
        return {
          ...proj,
          photos: (proj.photos || []).map((ph) =>
            ph.id === item.photo.id ? { ...ph, caption: nextCaption } : ph
          ),
        };
      }
      if (item.kind === 'floor') {
        return {
          ...proj,
          blocks: proj.blocks.map((b) =>
            b.id !== item.blockId
              ? b
              : {
                  ...b,
                  floors: b.floors.map((f) =>
                    f.id !== item.floorId
                      ? f
                      : {
                          ...f,
                          photos: (f.photos || []).map((ph) =>
                            ph.id === item.photo.id ? { ...ph, caption: nextCaption } : ph
                          ),
                        }
                  ),
                }
          ),
        };
      }
      return {
        ...proj,
        blocks: proj.blocks.map((b) =>
          b.id !== item.blockId
            ? b
            : {
                ...b,
                floors: b.floors.map((f) =>
                  f.id !== item.floorId
                    ? f
                    : {
                        ...f,
                        spaces: f.spaces.map((sp) =>
                          sp.id !== item.spaceId
                            ? sp
                            : {
                                ...sp,
                                photos: (sp.photos || []).map((ph) =>
                                  ph.id === item.photo.id ? { ...ph, caption: nextCaption } : ph
                                ),
                              }
                        ),
                      }
                ),
              }
        ),
      };
    });
  };

  const handleDeletePhoto = async (item: ArchivedPhotoItem) => {
    await deletePhotoData(item.photo.id);
    setPhotoDataMap((prev) => {
      const next = { ...prev };
      delete next[item.photo.id];
      return next;
    });
    if (previewPhotoId === item.photo.id) {
      setPreviewPhotoId(null);
    }

    onUpdateProject(item.projectId, (proj) => {
      if (item.kind === 'project') {
        return {
          ...proj,
          photos: (proj.photos || []).filter((ph) => ph.id !== item.photo.id),
        };
      }
      if (item.kind === 'floor') {
        return {
          ...proj,
          blocks: proj.blocks.map((b) =>
            b.id !== item.blockId
              ? b
              : {
                  ...b,
                  floors: b.floors.map((f) =>
                    f.id !== item.floorId
                      ? f
                      : {
                          ...f,
                          photos: (f.photos || []).filter((ph) => ph.id !== item.photo.id),
                        }
                  ),
                }
          ),
        };
      }
      return {
        ...proj,
        blocks: proj.blocks.map((b) =>
          b.id !== item.blockId
            ? b
            : {
                ...b,
                floors: b.floors.map((f) =>
                  f.id !== item.floorId
                    ? f
                    : {
                        ...f,
                        spaces: f.spaces.map((sp) =>
                          sp.id !== item.spaceId
                            ? sp
                            : {
                                ...sp,
                                photos: (sp.photos || []).filter((ph) => ph.id !== item.photo.id),
                              }
                        ),
                      }
                ),
              }
        ),
      };
    });
    onNotify?.('تم حذف الصورة من سجل المشروع');
  };

  const handleDownloadPhoto = (item: ArchivedPhotoItem) => {
    const dataUrl = photoDataMap[item.photo.id];
    if (!dataUrl) return;
    const link = document.createElement('a');
    link.href = dataUrl;
    const rawName = item.photo.caption.trim() || item.spaceName || item.floorName || item.projectName;
    const safeName = rawName.replace(/[\\/:*?"<>|]/g, '_');
    link.download = `${safeName}_${item.photo.takenAt.slice(0, 10)}.jpg`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const previewIndex = previewPhotoId
    ? filteredItems.findIndex((i) => i.photo.id === previewPhotoId)
    : -1;
  const previewItem = previewIndex >= 0 ? filteredItems[previewIndex] : null;

  const summaryCounts = useMemo(() => {
    let projectLevel = 0;
    let floorLevel = 0;
    let spaceLevel = 0;
    for (const item of filteredItems) {
      if (item.kind === 'project') projectLevel++;
      else if (item.kind === 'floor') floorLevel++;
      else spaceLevel++;
    }
    return { total: filteredItems.length, projectLevel, floorLevel, spaceLevel };
  }, [filteredItems]);

  return (
    <div className="space-y-4">
      {/* Header & Quick Add Bar */}
      <section className="rounded-2xl bg-[#111827] border border-slate-800 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-cyan-500/15 border border-cyan-500/40 text-cyan-400">
              <Images className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold text-slate-100">
                سجل محفوظات الصور الميدانية
              </h1>
              <p className="text-xs text-slate-400 truncate">
                أرشيف موحّد لصور كل مشروع مع إمكانية البحث والتصفية والوصول السريع لموقع كل صورة
              </p>
            </div>
          </div>

          {/* Scope Toggle: Current Project vs All Projects */}
          <div className="flex items-center gap-1 rounded-xl border border-slate-800 bg-[#0b0f19] p-1">
            <button
              type="button"
              onClick={() => setScope('active')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                scope === 'active'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              المشروع الحالي ({activeProjectCount})
            </button>
            <button
              type="button"
              onClick={() => setScope('all')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                scope === 'all'
                  ? 'bg-cyan-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              جميع المشاريع ({allArchivedPhotos.length})
            </button>
          </div>
        </div>

        {/* 4 Summary Counters */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="rounded-xl bg-[#0b0f19] border border-slate-800 p-3 text-center">
            <div className="font-num text-xl font-bold text-cyan-300">{summaryCounts.total}</div>
            <div className="text-[11px] text-slate-400">إجمالي الصور</div>
          </div>
          <div className="rounded-xl bg-[#0b0f19] border border-slate-800 p-3 text-center">
            <div className="font-num text-xl font-bold text-emerald-400">
              {summaryCounts.spaceLevel}
            </div>
            <div className="text-[11px] text-slate-400">صور الفراغات</div>
          </div>
          <div className="rounded-xl bg-[#0b0f19] border border-slate-800 p-3 text-center">
            <div className="font-num text-xl font-bold text-amber-300">
              {summaryCounts.floorLevel}
            </div>
            <div className="text-[11px] text-slate-400">صور الطوابق</div>
          </div>
          <div className="rounded-xl bg-[#0b0f19] border border-slate-800 p-3 text-center">
            <div className="font-num text-xl font-bold text-slate-200">
              {summaryCounts.projectLevel}
            </div>
            <div className="text-[11px] text-slate-400">صور عامة للمشروع</div>
          </div>
        </div>

        {/* Upload Bar for Active Project */}
        <div className="rounded-xl bg-[#0b0f19] border border-slate-800 p-3 flex flex-wrap items-center gap-2.5">
          <div className="flex-1 min-w-[210px] space-y-1">
            <label className="text-[11px] font-semibold text-slate-400 block">
              إضافة صورة جديدة مباشرة إلى:
            </label>
            <select
              value={uploadTarget}
              onChange={(e) => setUploadTarget(e.target.value)}
              className="w-full min-h-[40px] rounded-lg bg-[#111827] border border-slate-700/80 px-3 text-xs text-slate-100 focus:border-cyan-400/70 outline-none"
            >
              {uploadDestinations.map((dest) => (
                <option key={dest.value} value={dest.value}>
                  {dest.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 pt-3 sm:pt-4">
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
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl border border-slate-700 bg-[#111827] hover:border-emerald-500/50 hover:text-emerald-300 disabled:opacity-60 text-xs font-semibold text-slate-200 transition-colors whitespace-nowrap"
            >
              <ImagePlus className="h-4 w-4 text-emerald-400" />
              <span>من المعرض</span>
            </button>
          </div>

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
        </div>

        {/* Search & Filter Row */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
          <div className="md:col-span-5 relative">
            <Search className="h-4 w-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث بوصف الصورة، الفراغ، الطابق، البناء أو المشروع..."
              className="w-full min-h-[42px] rounded-xl bg-[#0b0f19] border border-slate-800 pr-9 pl-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400/70 outline-none"
            />
          </div>

          {scope === 'all' ? (
            <div className="md:col-span-4">
              <select
                value={selectedProjectFilter}
                onChange={(e) => setSelectedProjectFilter(e.target.value)}
                className="w-full min-h-[42px] rounded-xl bg-[#0b0f19] border border-slate-800 px-3 text-xs text-slate-200 focus:border-cyan-400/70 outline-none"
              >
                <option value="all">كل المشاريع</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name.trim() || 'مشروع بدون اسم'}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="md:col-span-4">
              <select
                value={selectedBlockFilter}
                onChange={(e) => setSelectedBlockFilter(e.target.value)}
                className="w-full min-h-[42px] rounded-xl bg-[#0b0f19] border border-slate-800 px-3 text-xs text-slate-200 focus:border-cyan-400/70 outline-none"
              >
                <option value="all">كل الأبنية والكتل</option>
                {activeProject?.blocks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name.trim() || 'بناء'}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="md:col-span-3">
            <select
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value as 'all' | PhotoSourceKind)}
              className="w-full min-h-[42px] rounded-xl bg-[#0b0f19] border border-slate-800 px-3 text-xs text-slate-200 focus:border-cyan-400/70 outline-none"
            >
              <option value="all">كل مستويات الصور</option>
              <option value="space">صور الفراغات فقط</option>
              <option value="floor">صور الطوابق فقط</option>
              <option value="project">صور عامة للمشروع</option>
            </select>
          </div>
        </div>
      </section>

      {/* Photo Grid */}
      {filteredItems.length === 0 ? (
        <div className="rounded-2xl bg-[#111827] border border-dashed border-slate-800 py-14 px-6 text-center space-y-2">
          <Images className="mx-auto h-10 w-10 text-slate-600" />
          <p className="text-sm font-bold text-slate-200">
            {allArchivedPhotos.length === 0
              ? 'لا توجد صور محفوظة بعد'
              : 'لا توجد صور مطابقة لخيارات البحث الحالية'}
          </p>
          <p className="text-xs text-slate-400">
            التقط صوراً مباشرة من الأعلى أو من داخل أي طابق أو فراغ في المسح الميداني وستظهر هنا
            مرتبة حسب المشروع.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
          {filteredItems.map((item) => {
            const src = photoDataMap[item.photo.id];
            const dateStr = new Date(item.photo.takenAt).toLocaleString('ar-EG', {
              month: 'short',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            });

            return (
              <article
                key={`${item.projectId}_${item.photo.id}`}
                className="rounded-2xl bg-[#111827] border border-slate-800 overflow-hidden flex flex-col shadow-sm"
              >
                {/* Thumbnail */}
                <div className="relative aspect-[4/3] bg-slate-950 flex items-center justify-center overflow-hidden group">
                  {src ? (
                    <img
                      src={src}
                      alt={item.photo.caption || item.locationLabel}
                      onClick={() => setPreviewPhotoId(item.photo.id)}
                      className="h-full w-full object-cover cursor-pointer transition-transform duration-200 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <span className="text-[11px] text-slate-500">جارٍ تحميل الصورة...</span>
                  )}

                  <div className="absolute top-2 left-2 flex items-center gap-1">
                    {src && (
                      <>
                        <button
                          type="button"
                          onClick={() => setPreviewPhotoId(item.photo.id)}
                          title="معاينة بالحجم الكامل"
                          className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-950/80 text-slate-200 hover:bg-cyan-600 transition-colors"
                          aria-label="معاينة بالحجم الكامل"
                        >
                          <Maximize2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadPhoto(item)}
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
                      onClick={() => void handleDeletePhoto(item)}
                      title="حذف الصورة"
                      className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-950/80 text-rose-300 hover:bg-rose-600 hover:text-white transition-colors"
                      aria-label="حذف الصورة"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="absolute bottom-2 right-2 rounded-md bg-slate-950/80 px-2 py-0.5 text-[10px] font-num text-slate-200">
                    {dateStr}
                    {item.photo.sizeKb ? ` · ${item.photo.sizeKb}KB` : ''}
                  </div>
                </div>

                {/* Location Breadcrumb + Editable Caption + Jump to Location */}
                <div className="p-3 flex-1 flex flex-col justify-between gap-2.5">
                  <div className="space-y-1.5">
                    {scope === 'all' && (
                      <div className="flex items-center gap-1 text-[11px] font-bold text-cyan-300 truncate">
                        <FolderOpen className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{item.projectName}</span>
                      </div>
                    )}

                    <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                      <Building2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      <span className="truncate" title={item.locationLabel}>
                        {item.locationLabel}
                      </span>
                    </div>

                    <input
                      type="text"
                      value={item.photo.caption}
                      onChange={(e) => handleUpdateCaption(item, e.target.value)}
                      placeholder="وصف أو ملاحظة للصورة..."
                      className="w-full min-h-[38px] rounded-lg bg-[#0b0f19] border border-slate-800 px-2.5 text-xs text-slate-100 placeholder:text-slate-600 focus:border-cyan-400/70 outline-none"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => onNavigateToSurvey(item.projectId, item.blockId)}
                    className="w-full inline-flex items-center justify-center gap-1.5 min-h-[34px] rounded-lg border border-slate-700/80 bg-[#0b0f19] text-[11px] font-semibold text-slate-300 hover:border-emerald-500/50 hover:text-emerald-300 transition-colors"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>الانتقال للموقع في المسح</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Full-Screen Lightbox Modal with Prev/Next */}
      {previewItem && photoDataMap[previewItem.photo.id] && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/92 p-4 backdrop-blur-sm"
          onClick={() => setPreviewPhotoId(null)}
        >
          <div
            className="relative max-w-4xl w-full rounded-2xl bg-[#111827] border border-slate-700 overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-800">
              <div className="min-w-0">
                <div className="text-sm font-bold text-slate-100 truncate">
                  {previewItem.photo.caption.trim() || previewItem.locationLabel}
                </div>
                <div className="text-[11px] text-slate-400 truncate">
                  {previewItem.projectName} · {previewItem.locationLabel} ·{' '}
                  <span className="font-num">
                    {new Date(previewItem.photo.takenAt).toLocaleString('ar-EG')}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleDownloadPhoto(previewItem)}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white transition-colors"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>حفظ</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewPhotoId(null)}
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
                  aria-label="إغلاق المعاينة"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="relative bg-black flex items-center justify-center max-h-[78vh] overflow-auto p-2">
              <img
                src={photoDataMap[previewItem.photo.id]}
                alt={previewItem.photo.caption || previewItem.locationLabel}
                className="max-h-[75vh] w-auto object-contain rounded"
              />

              {filteredItems.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const prevIdx =
                        (previewIndex - 1 + filteredItems.length) % filteredItems.length;
                      setPreviewPhotoId(filteredItems[prevIdx].photo.id);
                    }}
                    className="absolute right-3 top-1/2 -translate-y-1/2 flex h-10 w-10 items-center justify-center rounded-full bg-slate-900/85 border border-slate-700 text-white hover:bg-cyan-600"
                    aria-label="الصورة السابقة"
                  >
                    <ChevronRight className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const nextIdx = (previewIndex + 1) % filteredItems.length;
                      setPreviewPhotoId(filteredItems[nextIdx].photo.id);
                    }}
                    className="absolute left-3 top-1/2 -translate-y-1/2 flex h-10 w-10 items-center justify-center rounded-full bg-slate-900/85 border border-slate-700 text-white hover:bg-cyan-600"
                    aria-label="الصورة التالية"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
