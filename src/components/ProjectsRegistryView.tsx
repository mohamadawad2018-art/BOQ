import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Copy,
  Download,
  Edit3,
  FileText,
  FileUp,
  FolderOpen,
  MoreVertical,
  Printer,
  RotateCcw,
  Search,
  Share2,
  Trash2,
} from 'lucide-react';
import { MasterPriceRegistry, Project } from '../types/boq';
import {
  calculateBlockSummary,
  calculateBOQCost,
  calculateProjectBOQ,
  collectProjectCustomColumns,
  formatNum,
  getEffectiveUnitPrices,
} from '../utils/calculations';

interface ProjectsRegistryViewProps {
  projects: Project[];
  activeProjectId: string;
  priceRegistry?: MasterPriceRegistry;
  onOpenProject: (projectId: string) => void;
  onExportProjectExcel: (project: Project) => void;
  onShareProject: (project: Project) => void;
  onDownloadProjectFile?: (project: Project) => void;
  onImportProject: () => void;
  onCloneProject: (project: Project) => void;
  onDeleteProject: (project: Project) => void;
  onOpenResetModal: () => void;
  onOpenReportModal?: (project: Project, intent: 'docx' | 'pdf' | 'share') => void;
}

type StatusFilter = 'all' | 'active' | 'archived';

export const ProjectsRegistryView: React.FC<ProjectsRegistryViewProps> = ({
  projects,
  activeProjectId,
  priceRegistry,
  onOpenProject,
  onExportProjectExcel,
  onShareProject,
  onDownloadProjectFile,
  onImportProject,
  onCloneProject,
  onDeleteProject,
  onOpenResetModal,
  onOpenReportModal,
}) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const openMenuContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openMenuId) return;
    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      if (
        openMenuContainerRef.current &&
        !openMenuContainerRef.current.contains(e.target as Node)
      ) {
        setOpenMenuId(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuId(null);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenuId]);

  const enriched = useMemo(() => {
    return projects.map((project) => {
      const blockSummaries = project.blocks.map((b) => calculateBlockSummary(b));
      const totalSpaces = blockSummaries.reduce((acc, s) => acc + s.totalSpacesCount, 0);
      const totalRooms = blockSummaries.reduce((acc, s) => acc + s.totalEffectiveRooms, 0);
      const totalArea = blockSummaries.reduce((acc, s) => acc + s.totalFloorArea, 0);
      const customCols = collectProjectCustomColumns(project);
      const boq = calculateProjectBOQ(project);
      const resolvedPrices = getEffectiveUnitPrices(project, priceRegistry);
      const totalCost = calculateBOQCost(boq, resolvedPrices, customCols);
      const isCurrent = project.id === activeProjectId;
      const isArchived = project.status === 'archived' && !isCurrent;

      return {
        project,
        totalBlocks: project.blocks.length,
        totalSpaces,
        totalRooms,
        totalArea,
        totalCost,
        isCurrent,
        isArchived,
      };
    });
  }, [projects, activeProjectId, priceRegistry]);

  const filtered = useMemo(() => {
    return enriched.filter((entry) => {
      if (filter === 'active' && entry.isArchived) return false;
      if (filter === 'archived' && !entry.isArchived) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          (entry.project.name || '').toLowerCase().includes(q) ||
          (entry.project.quickMeasureBuildingName || '').toLowerCase().includes(q) ||
          (entry.project.location || '').toLowerCase().includes(q) ||
          (entry.project.date || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [enriched, filter, search]);

  const archivedCount = enriched.filter((e) => e.isArchived).length;

  return (
    <div className="space-y-5">
      {/* Registry Header */}
      <div className="rounded-2xl bg-[#111827] border border-cyan-500/30 p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-cyan-500/15 border border-cyan-500/35 text-cyan-300">
              <Archive className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-100">
                سجل المشاريع المحفوظة ({projects.length})
              </h2>
              <p className="text-xs text-slate-400">
                كل مشروع تنهيه وتصفّره يُحفظ هنا تلقائياً على جهازك — يمكنك الرجوع إليه وتعديله أو تصديره لـ Excel في أي وقت
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={onImportProject}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl border border-cyan-500/45 bg-cyan-500/12 hover:bg-cyan-500/20 text-xs sm:text-sm font-bold text-cyan-200 transition-colors whitespace-nowrap"
            >
              <FileUp className="h-4 w-4" />
              <span>توريد / استيراد ملف مشروع</span>
            </button>

            <button
              type="button"
              onClick={onOpenResetModal}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs sm:text-sm font-bold text-white transition-colors whitespace-nowrap"
            >
              <RotateCcw className="h-4 w-4" />
              <span>حفظ الحالي وتصفير لمشروع جديد</span>
            </button>
          </div>
        </div>

        {/* Search + Filter Controls */}
        <div className="mt-4 pt-4 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[200px] max-w-md">
            <Search className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث باسم المشروع أو الموقع أو التاريخ..."
              className="w-full min-h-[42px] rounded-xl bg-[#0b0f19] border border-slate-700/80 pr-10 pl-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400/70 outline-none"
            />
          </div>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0b0f19] border border-slate-800">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                filter === 'all'
                  ? 'bg-cyan-500/20 text-cyan-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              الكل ({projects.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter('active')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                filter === 'active'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              قيد العمل ({projects.length - archivedCount})
            </button>
            <button
              type="button"
              onClick={() => setFilter('archived')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                filter === 'archived'
                  ? 'bg-cyan-500/20 text-cyan-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              المحفوظة ({archivedCount})
            </button>
          </div>
        </div>
      </div>

      {/* Projects List */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl bg-[#111827] border border-dashed border-slate-800 py-12 px-6 text-center">
          <FolderOpen className="mx-auto h-9 w-9 text-slate-600" />
          <p className="mt-3 text-sm font-semibold text-slate-300">
            لا توجد مشاريع مطابقة لخيارات البحث الحالية
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filtered.map(
            ({
              project,
              totalBlocks,
              totalSpaces,
              totalRooms,
              totalArea,
              totalCost,
              isCurrent,
              isArchived,
            }) => {
              const updatedText = new Date(project.updatedAt).toLocaleDateString('ar-EG', {
                year: 'numeric',
                month: 'short',
                day: 'numeric',
              });

              return (
                <article
                  key={project.id}
                  className={`rounded-2xl bg-[#111827] border p-5 flex flex-col justify-between gap-4 transition-colors ${
                    isCurrent
                      ? 'border-emerald-500/50 shadow-[0_0_24px_-12px_rgba(16,185,129,0.45)]'
                      : 'border-slate-800/90 hover:border-slate-700'
                  }`}
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <button
                          type="button"
                          onClick={() => onOpenProject(project.id)}
                          className="text-right text-base font-bold text-slate-100 hover:text-emerald-300 transition-colors leading-snug break-words"
                        >
                          {project.name || 'مشروع بدون اسم'}
                        </button>
                        <div>
                          <span
                            className={`text-xs font-semibold ${
                              isCurrent
                                ? 'text-emerald-400'
                                : isArchived
                                ? 'text-cyan-400'
                                : 'text-slate-400'
                            }`}
                          >
                            {isCurrent
                              ? 'مفتوح حالياً'
                              : isArchived
                              ? 'محفوظ في السجل'
                              : 'مسودة قيد العمل'}
                          </span>
                        </div>
                      </div>

                      {/* Three-dots actions menu on the left side of the project name */}
                      <div
                        ref={openMenuId === project.id ? openMenuContainerRef : undefined}
                        className="relative shrink-0"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setOpenMenuId((prev) => (prev === project.id ? null : project.id))
                          }
                          aria-expanded={openMenuId === project.id}
                          aria-haspopup="menu"
                          aria-label={`خيارات المشروع ${project.name || 'بدون اسم'}`}
                          title="خيارات المشروع"
                          className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border transition-colors ${
                            openMenuId === project.id
                              ? 'border-emerald-400/70 bg-emerald-500/15 text-emerald-300'
                              : 'border-slate-700/80 bg-[#0b0f19] text-slate-300 hover:border-slate-500 hover:text-white'
                          }`}
                        >
                          <MoreVertical className="h-5 w-5" />
                        </button>

                        {openMenuId === project.id && (
                          <div
                            role="menu"
                            className="absolute left-0 top-full mt-1.5 z-40 w-52 rounded-2xl border border-slate-700/90 bg-[#0b0f19] p-1.5 shadow-[0_18px_40px_-10px_rgba(0,0,0,0.85)] space-y-0.5"
                          >
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setOpenMenuId(null);
                                onOpenProject(project.id);
                              }}
                              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-bold text-emerald-300 hover:bg-emerald-500/15 transition-colors whitespace-nowrap"
                            >
                              <Edit3 className="h-4 w-4 shrink-0" />
                              <span>{isCurrent ? 'متابعة التعديل' : 'فتح وتعديل المشروع'}</span>
                            </button>

                            <div className="my-1 border-t border-slate-800/80" />

                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setOpenMenuId(null);
                                onShareProject(project);
                              }}
                              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/12 transition-colors whitespace-nowrap"
                            >
                              <Share2 className="h-4 w-4 shrink-0 text-emerald-400" />
                              <span>مشاركة المشروع</span>
                            </button>

                            {onDownloadProjectFile && (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenMenuId(null);
                                  onDownloadProjectFile(project);
                                }}
                                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/12 transition-colors whitespace-nowrap"
                              >
                                <Download className="h-4 w-4 shrink-0 text-cyan-400" />
                                <span>حفظ ملف BOQ</span>
                              </button>
                            )}

                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setOpenMenuId(null);
                                onExportProjectExcel(project);
                              }}
                              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/12 transition-colors whitespace-nowrap"
                            >
                              <img src="./excel-logo.png" alt="تصدير Excel" className="h-4 w-4 shrink-0 object-contain" />
                              <span>تصدير ملف Excel</span>
                            </button>

                            {onOpenReportModal && (
                              <>
                                <div className="my-1 border-t border-slate-800/80" />
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    onOpenReportModal(project, 'docx');
                                  }}
                                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/12 transition-colors whitespace-nowrap"
                                >
                                  <FileText className="h-4 w-4 shrink-0 text-sky-400" />
                                  <span>تصدير تقرير Word .docx</span>
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    onOpenReportModal(project, 'pdf');
                                  }}
                                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/12 transition-colors whitespace-nowrap"
                                >
                                  <Printer className="h-4 w-4 shrink-0 text-emerald-400" />
                                  <span>تصدير تقرير PDF</span>
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    onOpenReportModal(project, 'share');
                                  }}
                                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/12 transition-colors whitespace-nowrap"
                                >
                                  <Share2 className="h-4 w-4 shrink-0 text-amber-400" />
                                  <span>مشاركة التقرير واتساب/تليغرام</span>
                                </button>
                              </>
                            )}

                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setOpenMenuId(null);
                                onCloneProject(project);
                              }}
                              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-800/80 transition-colors whitespace-nowrap"
                            >
                              <Copy className="h-4 w-4 shrink-0 text-slate-400" />
                              <span>نسخ كمشروع جديد</span>
                            </button>

                            <div className="my-1 border-t border-slate-800/80" />

                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setOpenMenuId(null);
                                onDeleteProject(project);
                              }}
                              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/15 transition-colors whitespace-nowrap"
                            >
                              <Trash2 className="h-4 w-4 shrink-0" />
                              <span>حذف المشروع</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-400">
                      {project.quickMeasureBuildingName?.trim() && (
                        <>
                          <span className="font-semibold text-cyan-300">
                            البناء: {project.quickMeasureBuildingName.trim()}
                          </span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      <span>{project.location || 'بدون موقع محدد'}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-num">{project.date || updatedText}</span>
                      <span aria-hidden="true">·</span>
                      <span>آخر تحديث: {updatedText}</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-2 border-t border-slate-800/70 text-xs text-slate-300">
                      <span>
                        <strong className="font-num text-slate-100">{totalBlocks}</strong> أبنية
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        <strong className="font-num text-slate-100">{totalSpaces}</strong> فراغ (
                        {totalRooms} فعلي)
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        المساحة:{' '}
                        <strong className="font-num text-emerald-400">
                          {formatNum(totalArea)}
                        </strong>{' '}
                        م²
                      </span>
                      {totalCost > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            التكلفة:{' '}
                            <strong className="font-num text-cyan-300">
                              {formatNum(totalCost)}
                            </strong>{' '}
                            {project.currency || 'USD'}
                          </span>
                        </>
                      )}
                    </div>

                    {project.generalNotes.trim() && (
                      <p className="text-xs text-slate-400 line-clamp-2 leading-relaxed">
                        {project.generalNotes}
                      </p>
                    )}
                  </div>
                </article>
              );
            }
          )}
        </div>
      )}
    </div>
  );
};
