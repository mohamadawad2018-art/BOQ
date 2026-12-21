import React, { useMemo, useState } from 'react';
import {
  Building2,
  Camera,
  ChevronDown,
  ChevronLeft,
  Copy,
  Eye,
  FileText,
  FolderOpen,
  Layers,
  LayoutGrid,
  Printer,
  Search,
  Send,
  Share2,
  X,
} from 'lucide-react';
import type { Block, MasterPriceRegistry, Project, RehabType } from '../types/boq';
import type { MechanicsConfig } from '../types/mechanics';
import {
  buildTechnicalReportData,
  countBlockPhotos,
  countProjectPhotos,
  getRehabTypeLabel,
  type TechnicalReportData,
} from '../services/technicalReportEngine';
import { formatNum } from '../utils/calculations';

interface ProjectReportsViewProps {
  projects: Project[];
  activeProjectId: string;
  priceRegistry?: MasterPriceRegistry;
  mechanicsConfig: MechanicsConfig;
  ownerSignature: string;
  onPreviewReport: (report: TechnicalReportData, autoPrint?: boolean) => void;
  onExportDocx: (report: TechnicalReportData) => void;
  onExportPdf?: (report: TechnicalReportData) => void;
  exportingPdf?: boolean;
  onShareReport: (
    report: TechnicalReportData,
    channel: 'native' | 'whatsapp' | 'telegram' | 'copy'
  ) => void;
  onUpdateBlockRehabType?: (projectId: string, blockId: string, rehabType: RehabType) => void;
}

type RehabFilter = 'all' | RehabType;

interface BuildingReportItem {
  block: Block;
  rehabType: RehabType;
  floorsCount: number;
  spacesCount: number;
  photosCount: number;
  totalArea: number;
  totalCost: number;
  report: TechnicalReportData;
}

interface ProjectReportGroup {
  project: Project;
  isCurrentProject: boolean;
  rehabType: RehabType;
  floorsCount: number;
  spacesCount: number;
  photosCount: number;
  totalArea: number;
  totalCost: number;
  projectReport: TechnicalReportData;
  buildings: BuildingReportItem[];
}

export const ProjectReportsView: React.FC<ProjectReportsViewProps> = ({
  projects,
  activeProjectId,
  priceRegistry,
  mechanicsConfig,
  ownerSignature,
  onPreviewReport,
  onExportDocx,
  onExportPdf,
  exportingPdf = false,
  onShareReport,
  onUpdateBlockRehabType,
}) => {
  const [search, setSearch] = useState('');
  const [rehabFilter, setRehabFilter] = useState<RehabFilter>('all');
  const [expandedProjectIds, setExpandedProjectIds] = useState<Record<string, boolean>>({});
  const [shareTarget, setShareTarget] = useState<TechnicalReportData | null>(null);

  const groups = useMemo<ProjectReportGroup[]>(() => {
    return projects.map((project) => {
      const isCurrentProject = project.id === activeProjectId;
      const projectReport = buildTechnicalReportData({
        project,
        scope: { kind: 'project' },
        priceRegistry,
        mechanicsConfig,
        ownerSignature,
      });

      const buildings: BuildingReportItem[] = (project.blocks || []).map((block) => {
        const rehabType: RehabType = block.rehabType || project.rehabType || 'partial';
        const report = buildTechnicalReportData({
          project,
          scope: { kind: 'block', blockId: block.id },
          priceRegistry,
          mechanicsConfig,
          ownerSignature,
          rehabTypeOverride: rehabType,
        });
        return {
          block,
          rehabType,
          floorsCount: report.totalFloors,
          spacesCount: report.totalSpaces,
          photosCount: countBlockPhotos(block),
          totalArea: report.totalArea,
          totalCost: report.financials.grandTotal,
          report,
        };
      });

      const rehabType: RehabType =
        project.rehabType ||
        (buildings.length > 0 && buildings.every((b) => b.rehabType === 'full')
          ? 'full'
          : 'partial');

      return {
        project,
        isCurrentProject,
        rehabType,
        floorsCount: projectReport.totalFloors,
        spacesCount: projectReport.totalSpaces,
        photosCount: countProjectPhotos(project),
        totalArea: projectReport.totalArea,
        totalCost: projectReport.financials.grandTotal,
        projectReport,
        buildings,
      };
    });
  }, [projects, activeProjectId, priceRegistry, mechanicsConfig, ownerSignature]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return groups.filter((g) => {
      if (rehabFilter !== 'all') {
        const matchesProject = g.rehabType === rehabFilter;
        const matchesAnyBlock = g.buildings.some((b) => b.rehabType === rehabFilter);
        if (!matchesProject && !matchesAnyBlock) return false;
      }
      if (!q) return true;
      const matchesMeta =
        (g.project.name || '').toLowerCase().includes(q) ||
        (g.project.location || '').toLowerCase().includes(q) ||
        (g.project.date || '').toLowerCase().includes(q) ||
        (g.project.quickMeasureBuildingName || '').toLowerCase().includes(q);
      const matchesBlock = g.buildings.some((b) =>
        (b.block.name || '').toLowerCase().includes(q)
      );
      return matchesMeta || matchesBlock;
    });
  }, [groups, search, rehabFilter]);

  const partialCount = groups.filter((g) => g.rehabType === 'partial').length;
  const fullCount = groups.filter((g) => g.rehabType === 'full').length;

  const toggleExpand = (projectId: string) => {
    setExpandedProjectIds((prev) => ({
      ...prev,
      [projectId]: !prev[projectId],
    }));
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="rounded-2xl bg-[#111827] border border-cyan-500/30 p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-cyan-500/15 border border-cyan-500/35 text-cyan-300">
              <FileText className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-100">
                تقارير المشاريع ({projects.length})
              </h2>
              <p className="text-xs text-slate-400">
                اضغط مباشرة على أي مشروع لفتح تقريره الكامل، أو وسّع القائمة لتقارير كل بناء على حدة (Word .docx و PDF أوفلاين 100%)
              </p>
            </div>
          </div>
        </div>

        {/* Search & Quick Filter Bar */}
        <div className="mt-4 pt-4 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[200px] max-w-md">
            <Search className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث باسم المشروع أو البناء أو الموقع أو التاريخ..."
              className="w-full min-h-[42px] rounded-xl bg-[#0b0f19] border border-slate-700/80 pr-10 pl-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400/70 outline-none"
            />
          </div>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0b0f19] border border-slate-800">
            <button
              type="button"
              onClick={() => setRehabFilter('all')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                rehabFilter === 'all'
                  ? 'bg-cyan-500/20 text-cyan-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              الكل ({groups.length})
            </button>
            <button
              type="button"
              onClick={() => setRehabFilter('partial')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                rehabFilter === 'partial'
                  ? 'bg-amber-500/20 text-amber-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              جزئي ({partialCount})
            </button>
            <button
              type="button"
              onClick={() => setRehabFilter('full')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                rehabFilter === 'full'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              كامل ({fullCount})
            </button>
          </div>
        </div>
      </div>

      {/* Organized List of Projects (Click any project to open its report directly) */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl bg-[#111827] border border-dashed border-slate-800 py-12 px-6 text-center">
          <FolderOpen className="mx-auto h-9 w-9 text-slate-600" />
          <p className="mt-3 text-sm font-semibold text-slate-300">
            لا توجد مشاريع مطابقة لخيارات البحث الحالية
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((group) => {
            const { project, projectReport, buildings } = group;
            const currency = projectReport.currency;
            const isExpanded = Boolean(expandedProjectIds[project.id]);

            return (
              <div
                key={project.id}
                className={`rounded-2xl bg-[#111827] border overflow-hidden transition-colors ${
                  group.isCurrentProject
                    ? 'border-emerald-500/45 shadow-[0_0_24px_-12px_rgba(16,185,129,0.35)]'
                    : 'border-slate-800/90 hover:border-slate-700'
                }`}
              >
                {/* Main Clickable Project Row */}
                <div className="p-4 sm:p-5 flex flex-col gap-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    {/* Clickable Project Identity -> Opens Full Project Report Immediately */}
                    <button
                      type="button"
                      onClick={() => onPreviewReport(projectReport, false)}
                      className="group flex-1 min-w-[220px] text-right flex items-start gap-3"
                      title="اضغط لعرض تقرير المشروع الكامل"
                    >
                      <div
                        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                          group.isCurrentProject
                            ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 group-hover:bg-emerald-500/25'
                            : 'bg-cyan-500/12 border-cyan-500/35 text-cyan-300 group-hover:bg-cyan-500/22'
                        }`}
                      >
                        <FileText className="h-5 w-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-bold text-slate-100 group-hover:text-cyan-300 transition-colors leading-snug break-words">
                            {project.name || 'مشروع بدون اسم'}
                          </h3>
                          <span
                            className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${
                              group.rehabType === 'full'
                                ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-300'
                                : 'bg-amber-500/12 border-amber-500/35 text-amber-300'
                            }`}
                          >
                            {getRehabTypeLabel(group.rehabType)}
                          </span>
                          {group.isCurrentProject && (
                            <span className="text-[11px] font-semibold text-emerald-400">
                              • مفتوح حالياً
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-400">
                          <span>{project.location || 'بدون موقع محدد'}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-num">{projectReport.inspectionDate}</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            <strong className="font-num text-slate-200">{buildings.length}</strong> أبنية
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            <strong className="font-num text-slate-200">{group.floorsCount}</strong> طوابق
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            <strong className="font-num text-slate-200">{group.spacesCount}</strong> فراغ
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            <strong className="font-num text-amber-300">{group.photosCount}</strong> صورة
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            <strong className="font-num text-emerald-400">
                              {formatNum(group.totalCost)}
                            </strong>{' '}
                            {currency}
                          </span>
                        </div>
                      </div>
                    </button>

                    {/* Expand Buildings Button */}
                    {buildings.length > 0 && (
                      <button
                        type="button"
                        onClick={() => toggleExpand(project.id)}
                        className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl border border-slate-700/80 bg-[#0b0f19] hover:border-cyan-500/50 text-xs font-semibold text-slate-200 transition-colors whitespace-nowrap shrink-0"
                        aria-expanded={isExpanded}
                      >
                        <Building2 className="h-3.5 w-3.5 text-cyan-400" />
                        <span>الأبنية ({buildings.length})</span>
                        {isExpanded ? (
                          <ChevronDown className="h-4 w-4 text-slate-400" />
                        ) : (
                          <ChevronLeft className="h-4 w-4 text-slate-400" />
                        )}
                      </button>
                    )}
                  </div>

                  {/* Direct Full-Project Report Actions */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-3 border-t border-slate-800/80">
                    <button
                      type="button"
                      onClick={() => onPreviewReport(projectReport, false)}
                      className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 rounded-xl border border-cyan-500/45 bg-cyan-500/12 hover:bg-cyan-500/20 text-xs font-bold text-cyan-200 transition-colors whitespace-nowrap"
                    >
                      <Eye className="h-3.5 w-3.5 text-cyan-300" />
                      <span>فتح التقرير الكامل</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onExportDocx(projectReport)}
                      className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 rounded-xl bg-sky-600/20 border border-sky-500/45 hover:bg-sky-600/30 text-xs font-bold text-sky-200 transition-colors whitespace-nowrap"
                    >
                      <FileText className="h-3.5 w-3.5 text-sky-300" />
                      <span>Word .docx</span>
                    </button>

                    <button
                      type="button"
                      disabled={exportingPdf}
                      onClick={() =>
                        onExportPdf
                          ? onExportPdf(projectReport)
                          : onPreviewReport(projectReport, false)
                      }
                      className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 rounded-xl bg-emerald-600/20 border border-emerald-500/45 hover:bg-emerald-600/30 disabled:opacity-60 text-xs font-bold text-emerald-200 transition-colors whitespace-nowrap"
                    >
                      <Printer className="h-3.5 w-3.5 text-emerald-300" />
                      <span>{exportingPdf ? 'جاري...' : 'تصدير PDF'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShareTarget(projectReport)}
                      className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 rounded-xl bg-amber-600/18 border border-amber-500/45 hover:bg-amber-600/28 text-xs font-bold text-amber-200 transition-colors whitespace-nowrap"
                    >
                      <Share2 className="h-3.5 w-3.5 text-amber-300" />
                      <span>مشاركة</span>
                    </button>
                  </div>
                </div>

                {/* Nested Buildings Reports List */}
                {isExpanded && buildings.length > 0 && (
                  <div className="bg-[#0b0f19]/65 border-t border-slate-800/90 p-3 sm:p-4 space-y-2.5">
                    <div className="text-[11px] font-semibold text-slate-400 px-1">
                      تقارير الأبنية ضمن «{project.name || 'المشروع'}»:
                    </div>
                    {buildings.map((b) => (
                      <div
                        key={b.block.id}
                        className="rounded-xl bg-[#111827] border border-slate-800 p-3.5 flex flex-col gap-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => onPreviewReport(b.report, false)}
                            className="text-right group flex items-center gap-2 min-w-0"
                          >
                            <Building2 className="h-4 w-4 text-emerald-400 shrink-0" />
                            <div className="min-w-0">
                              <div className="text-sm font-bold text-slate-100 group-hover:text-emerald-300 transition-colors truncate">
                                {b.block.name || 'بناء بدون اسم'}
                              </div>
                              <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-slate-400">
                                <span className="inline-flex items-center gap-1">
                                  <Layers className="h-3 w-3 text-cyan-400" />
                                  {b.floorsCount} طوابق
                                </span>
                                <span>·</span>
                                <span className="inline-flex items-center gap-1">
                                  <LayoutGrid className="h-3 w-3 text-emerald-400" />
                                  {b.spacesCount} فراغ
                                </span>
                                <span>·</span>
                                <span className="inline-flex items-center gap-1">
                                  <Camera className="h-3 w-3 text-amber-400" />
                                  {b.photosCount} صورة
                                </span>
                                <span>·</span>
                                <span className="font-num font-bold text-emerald-400">
                                  {formatNum(b.totalCost)} {currency}
                                </span>
                              </div>
                            </div>
                          </button>

                          {onUpdateBlockRehabType && (
                            <select
                              value={b.rehabType}
                              onChange={(e) =>
                                onUpdateBlockRehabType(
                                  project.id,
                                  b.block.id,
                                  e.target.value as RehabType
                                )
                              }
                              aria-label="نوع التأهيل"
                              className={`shrink-0 min-h-[32px] rounded-lg border px-2 text-[11px] font-bold outline-none ${
                                b.rehabType === 'full'
                                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                                  : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                              }`}
                            >
                              <option value="partial" className="bg-[#111827] text-slate-100">
                                تأهيل جزئي
                              </option>
                              <option value="full" className="bg-[#111827] text-slate-100">
                                تأهيل كامل
                              </option>
                            </select>
                          )}
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <button
                            type="button"
                            onClick={() => onPreviewReport(b.report, false)}
                            className="inline-flex items-center justify-center gap-1 min-h-[36px] px-2 rounded-lg border border-slate-700 bg-[#0b0f19] hover:border-cyan-400/60 text-[11px] font-bold text-slate-200 whitespace-nowrap"
                          >
                            <Eye className="h-3.5 w-3.5 text-cyan-400" />
                            <span>معاينة</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onExportDocx(b.report)}
                            className="inline-flex items-center justify-center gap-1 min-h-[36px] px-2 rounded-lg bg-sky-600/15 border border-sky-500/40 hover:bg-sky-600/25 text-[11px] font-bold text-sky-200 whitespace-nowrap"
                          >
                            <FileText className="h-3.5 w-3.5 text-sky-300" />
                            <span>Word</span>
                          </button>
                          <button
                            type="button"
                            disabled={exportingPdf}
                            onClick={() =>
                              onExportPdf
                                ? onExportPdf(b.report)
                                : onPreviewReport(b.report, false)
                            }
                            className="inline-flex items-center justify-center gap-1 min-h-[36px] px-2 rounded-lg bg-emerald-600/15 border border-emerald-500/40 hover:bg-emerald-600/25 disabled:opacity-60 text-[11px] font-bold text-emerald-200 whitespace-nowrap"
                          >
                            <Printer className="h-3.5 w-3.5 text-emerald-300" />
                            <span>PDF</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setShareTarget(b.report)}
                            className="inline-flex items-center justify-center gap-1 min-h-[36px] px-2 rounded-lg bg-amber-600/15 border border-amber-500/40 hover:bg-amber-600/25 text-[11px] font-bold text-amber-200 whitespace-nowrap"
                          >
                            <Share2 className="h-3.5 w-3.5 text-amber-300" />
                            <span>مشاركة</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Share Channel Quick Modal */}
      {shareTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-sm"
          onClick={() => setShareTarget(null)}
          dir="rtl"
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-[#111827] border border-slate-700 p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-100">مشاركة التقرير</h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  {shareTarget.projectName} · {shareTarget.scopeLabel}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShareTarget(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 text-slate-300"
                aria-label="إغلاق"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2">
              <button
                type="button"
                onClick={() => {
                  const r = shareTarget;
                  setShareTarget(null);
                  onShareReport(r, 'native');
                }}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] rounded-xl bg-cyan-600 hover:bg-cyan-500 text-xs font-bold text-white"
              >
                <Share2 className="h-4 w-4" />
                <span>مشاركة ملف Word (.docx) مباشرة</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const r = shareTarget;
                  setShareTarget(null);
                  onShareReport(r, 'whatsapp');
                }}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white"
              >
                <Send className="h-4 w-4" />
                <span>مشاركة عبر واتساب</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const r = shareTarget;
                  setShareTarget(null);
                  onShareReport(r, 'telegram');
                }}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] rounded-xl bg-sky-600 hover:bg-sky-500 text-xs font-bold text-white"
              >
                <Send className="h-4 w-4" />
                <span>مشاركة عبر تليغرام</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const r = shareTarget;
                  setShareTarget(null);
                  onShareReport(r, 'copy');
                }}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] rounded-xl border border-slate-700 bg-[#0b0f19] hover:border-slate-500 text-xs font-bold text-slate-200"
              >
                <Copy className="h-4 w-4" />
                <span>نسخ ملخص التقرير (للاستخدام أوفلاين)</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
