import React, { useEffect, useId, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  CopyPlus,
  Download,
  Eye,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Layers,
  Magnet,
  PenTool,
  Plus,
  X,
} from 'lucide-react';
import type { Block, Floor } from '../../types/boq';
import {
  CAD_GRID_STEPS,
  CAD_ROOM_FUNCTIONS,
  DEFAULT_CAD_SNAP_SETTINGS,
  type CadDoorStyle,
  type CadOpeningKind,
  type CadOpeningStyle,
  type CadRoomFunctionKey,
  type CadSnapSettings,
  type CadWindowStyle,
} from '../../types/cad';
import type {
  ArchitecturalExportSource,
  ArchitecturalPlotStyle,
  ArchitecturalScaleMode,
  ArchitecturalSheetSize,
} from '../../utils/architecturalExport';
import type { CadFloorBoqSummary } from '../../utils/cadBoq';
import {
  ARCH_DXF_LAYER_LIST,
  buildDxfContentForSource,
  parseDxfPreview,
  type DxfExportSource,
  type DxfUnit,
  type DxfVersion,
} from '../../utils/cadDxfExport';
import { formatFloorMatchLabel, getFloorHeight } from '../../utils/cadGeometry';

export const CAD_FLOOR_PRESETS = [
  'القبو',
  'الأرضي',
  'الميزانين',
  'الأول',
  'الثاني',
  'الثالث',
  'المتكرر',
  'الملحق',
  'السطح',
];

export type SheetExportFormat = 'pdf' | 'png' | 'svg';

export interface SheetExportRequest {
  source: ArchitecturalExportSource;
  plotStyle: ArchitecturalPlotStyle;
  sheetSize: ArchitecturalSheetSize;
  scaleMode: ArchitecturalScaleMode;
  includePinnedMeasurements: boolean;
  includeSanitaryFixtures: boolean;
  includeRoomSchedule: boolean;
}

export interface DxfExportRequest {
  source: DxfExportSource;
  unit: DxfUnit;
  version: DxfVersion;
  plotStyle: ArchitecturalPlotStyle;
  sheetSize: ArchitecturalSheetSize;
  scaleMode: ArchitecturalScaleMode;
  reshapeArabicForLegacyViewers: boolean;
  includePinnedMeasurements: boolean;
  includeSanitaryFixtures: boolean;
  includeSheetFrame: boolean;
}

export interface CadExportModalProps {
  open: boolean;
  floorName: string;
  buildingName: string;
  projectName?: string;
  floor?: Floor;
  busy: boolean;
  activeMode?: 'auto' | 'manual';
  hasAutoLayout?: boolean;
  hasManualCad?: boolean;
  pinnedMeasureCount?: number;
  onClose: () => void;
  onExportSheet: (format: SheetExportFormat, opts: SheetExportRequest) => void;
  onExportDxf: (opts: DxfExportRequest) => void;
  onExportExcel: () => void;
}

export const CadExportModal: React.FC<CadExportModalProps> = ({
  open,
  floorName,
  buildingName,
  projectName = '',
  floor,
  busy,
  activeMode = 'manual',
  hasAutoLayout = false,
  hasManualCad = false,
  pinnedMeasureCount = 0,
  onClose,
  onExportSheet,
  onExportDxf,
  onExportExcel,
}) => {
  const [source, setSource] = useState<ArchitecturalExportSource>(activeMode);
  const [plotStyle, setPlotStyle] = useState<ArchitecturalPlotStyle>('arch_bw');
  const [sheetSize, setSheetSize] = useState<ArchitecturalSheetSize>('A3');
  const [scaleMode, setScaleMode] = useState<ArchitecturalScaleMode>('auto');
  const [includePinned, setIncludePinned] = useState(true);
  const [includeExtras, setIncludeExtras] = useState(true);
  const [dxfUnit, setDxfUnit] = useState<DxfUnit>('m');
  const [dxfVersion, setDxfVersion] = useState<DxfVersion>('r2007');
  const [reshapeArabic, setReshapeArabic] = useState(false);
  const [includeSheetFrame, setIncludeSheetFrame] = useState(false);
  const [layersExpanded, setLayersExpanded] = useState(false);
  const hatchPatternId = useId();

  useEffect(() => {
    if (!open) return;
    if (activeMode === 'auto' && hasAutoLayout) {
      setSource('auto');
    } else if (activeMode === 'manual' && hasManualCad) {
      setSource('manual');
    } else if (hasAutoLayout && !hasManualCad) {
      setSource('auto');
    } else if (hasManualCad && !hasAutoLayout) {
      setSource('manual');
    } else {
      setSource(activeMode);
    }
  }, [open, activeMode, hasAutoLayout, hasManualCad]);

  const dxfPreview = useMemo(() => {
    if (!open || !floor) return null;
    try {
      const content = buildDxfContentForSource(source, {
        projectName: projectName || buildingName || 'مخطط',
        buildingName,
        floor,
        unit: dxfUnit,
        version: dxfVersion,
        plotStyle,
        sheetSize,
        scaleMode,
        reshapeArabicForLegacyViewers: dxfVersion === 'r2007' && reshapeArabic,
        includePinnedMeasurements: includePinned,
        includeSanitaryFixtures: includeExtras,
        includeSheetFrame,
      });
      return parseDxfPreview(content);
    } catch {
      return null;
    }
  }, [
    open,
    floor,
    source,
    projectName,
    buildingName,
    dxfUnit,
    dxfVersion,
    plotStyle,
    sheetSize,
    scaleMode,
    reshapeArabic,
    includePinned,
    includeExtras,
    includeSheetFrame,
  ]);

  if (!open) return null;

  const triggerSheet = (format: SheetExportFormat) => {
    onExportSheet(format, {
      source,
      plotStyle,
      sheetSize,
      scaleMode,
      includePinnedMeasurements: includePinned,
      includeSanitaryFixtures: includeExtras,
      includeRoomSchedule: includeExtras,
    });
  };

  const triggerDxf = () => {
    onExportDxf({
      source,
      unit: dxfUnit,
      version: dxfVersion,
      plotStyle,
      sheetSize,
      scaleMode,
      reshapeArabicForLegacyViewers: dxfVersion === 'r2007' && reshapeArabic,
      includePinnedMeasurements: includePinned,
      includeSanitaryFixtures: includeExtras,
      includeSheetFrame,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 p-2 backdrop-blur-xs sm:items-center sm:p-4"
      dir="rtl"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[92dvh] overflow-y-auto rounded-2xl border border-emerald-500/40 bg-[#111827] p-4 shadow-2xl space-y-3.5"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
              <Download className="h-4 w-4 text-emerald-400 shrink-0" />
              <span className="truncate">تصدير المخطط المعماري</span>
            </h3>
            <p className="text-xs text-slate-400 truncate mt-0.5">
              {buildingName} · {floorName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-slate-300 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Shared Drawing Settings */}
        <div className="rounded-xl border border-slate-800 bg-[#0b0f19] p-3 space-y-3">
          {/* Source */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold text-slate-400">مصدر المخطط</div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'auto', label: 'التخطيط التلقائي', hasData: hasAutoLayout },
                  { id: 'manual', label: 'الرسم اليدوي', hasData: hasManualCad },
                  { id: 'combined', label: 'الكل مدمج', hasData: hasAutoLayout || hasManualCad },
                ] as Array<{ id: ArchitecturalExportSource; label: string; hasData: boolean }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSource(opt.id)}
                  className={`min-h-[40px] rounded-xl border px-1.5 text-[11px] font-bold whitespace-nowrap transition-colors ${
                    source === opt.id
                      ? 'border-emerald-400 bg-emerald-500/20 text-emerald-100'
                      : opt.hasData
                        ? 'border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-500'
                        : 'border-slate-800 bg-slate-950 text-slate-500'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Plot Style (CTB) */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold text-slate-400">نمط الطباعة والألوان (CTB)</div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'arch_bw', label: 'معماري أبيض/أسود' },
                  { id: 'color_print', label: 'ملوّن هندسي' },
                  { id: 'dark_cad', label: 'داكن CAD' },
                ] as Array<{ id: ArchitecturalPlotStyle; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPlotStyle(opt.id)}
                  className={`min-h-[40px] rounded-xl border px-1.5 text-[11px] font-bold whitespace-nowrap transition-colors ${
                    plotStyle === opt.id
                      ? 'border-sky-400 bg-sky-500/20 text-sky-100'
                      : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Sheet Size & Scale */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-slate-400">مقاس اللوحة</div>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'A3', label: 'A3 أفقي' },
                    { id: 'A4', label: 'A4 أفقي' },
                  ] as Array<{ id: ArchitecturalSheetSize; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSheetSize(opt.id)}
                    className={`min-h-[38px] rounded-xl border px-2 text-xs font-bold whitespace-nowrap ${
                      sheetSize === opt.id
                        ? 'border-sky-400 bg-sky-500/20 text-sky-100'
                        : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-slate-400">مقياس طباعة اللوحة (PDF/PNG/SVG)</div>
              <div className="grid grid-cols-4 gap-1">
                {(
                  [
                    { id: 'auto', label: 'تلقائي' },
                    { id: 50, label: '1:50' },
                    { id: 100, label: '1:100' },
                    { id: 200, label: '1:200' },
                  ] as Array<{ id: ArchitecturalScaleMode; label: string }>
                ).map((opt) => (
                  <button
                    key={String(opt.id)}
                    type="button"
                    onClick={() => setScaleMode(opt.id)}
                    dir={opt.id === 'auto' ? 'rtl' : 'ltr'}
                    className={`min-h-[38px] rounded-xl border px-1 text-[11px] font-bold font-num whitespace-nowrap ${
                      scaleMode === opt.id
                        ? 'border-sky-400 bg-sky-500/20 text-sky-100'
                        : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Checkboxes */}
          <div className="space-y-1.5 pt-0.5">
            <label className="flex min-h-[38px] cursor-pointer items-center gap-2.5 rounded-lg px-1 text-xs text-slate-200 select-none">
              <input
                type="checkbox"
                checked={includePinned}
                onChange={(e) => setIncludePinned(e.target.checked)}
                className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-emerald-500 accent-emerald-500"
              />
              <span>
                تضمين القياسات المثبتة في التصدير
                {pinnedMeasureCount > 0 ? ` (${pinnedMeasureCount})` : ''}
              </span>
            </label>
            <label className="flex min-h-[38px] cursor-pointer items-center gap-2.5 rounded-lg px-1 text-xs text-slate-200 select-none">
              <input
                type="checkbox"
                checked={includeExtras}
                onChange={(e) => setIncludeExtras(e.target.checked)}
                className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-emerald-500 accent-emerald-500"
              />
              <span>تضمين القطع الصحية وجدول الفراغات</span>
            </label>
          </div>
        </div>

        {/* Printable Architectural Sheets: PDF / PNG / SVG */}
        <div className="rounded-xl border border-slate-800 bg-[#0b0f19] p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-xs font-bold text-sky-300">
            <span className="inline-flex items-center gap-2">
              <FileText className="h-4 w-4" />
              <span>لوحة معمارية جاهزة للطباعة ({sheetSize})</span>
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => triggerSheet('pdf')}
              className="flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-xl bg-rose-600 px-2 text-xs font-bold text-white whitespace-nowrap hover:bg-rose-500 disabled:opacity-50"
            >
              <span className="inline-flex items-center gap-1">
                <FileText className="h-3.5 w-3.5" />
                <span>{busy ? '...' : 'PDF'}</span>
              </span>
              <span className="text-[10px] font-normal text-rose-100/90">طباعة {sheetSize}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => triggerSheet('png')}
              className="flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-xl bg-cyan-600 px-2 text-xs font-bold text-white whitespace-nowrap hover:bg-cyan-500 disabled:opacity-50"
            >
              <span className="inline-flex items-center gap-1">
                <ImageIcon className="h-3.5 w-3.5" />
                <span>{busy ? '...' : 'PNG'}</span>
              </span>
              <span className="text-[10px] font-normal text-cyan-100/90">عالي الدقة</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => triggerSheet('svg')}
              className="flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-xl border border-sky-400/50 bg-sky-500/15 px-2 text-xs font-bold text-sky-100 whitespace-nowrap hover:bg-sky-500/25 disabled:opacity-50"
            >
              <span className="inline-flex items-center gap-1">
                <PenTool className="h-3.5 w-3.5" />
                <span>{busy ? '...' : 'SVG'}</span>
              </span>
              <span className="text-[10px] font-normal text-sky-200/85">متجه نقي</span>
            </button>
          </div>
        </div>

        {/* AutoCAD DXF Export */}
        <div className="rounded-xl border border-emerald-500/30 bg-[#0b0f19] p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-xs font-bold text-emerald-300">
            <span className="inline-flex items-center gap-2">
              <FileCode2 className="h-4 w-4 shrink-0" />
              <span>تصدير إلى AutoCAD (.dxf)</span>
            </span>
            <span className="rounded-md border border-emerald-400/40 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold font-num text-emerald-200 whitespace-nowrap" dir="ltr">
              1:1 Model Space
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setDxfVersion('r2007')}
              className={`min-h-[40px] rounded-xl border px-2 text-[11px] font-bold leading-tight ${
                dxfVersion === 'r2007'
                  ? 'border-emerald-400 bg-emerald-500/20 text-emerald-100'
                  : 'border-slate-700 bg-slate-900 text-slate-300'
              }`}
            >
              AutoCAD 2007+ (UTF-8)
            </button>
            <button
              type="button"
              onClick={() => setDxfVersion('r12')}
              className={`min-h-[40px] rounded-xl border px-2 text-[11px] font-bold leading-tight ${
                dxfVersion === 'r12'
                  ? 'border-emerald-400 bg-emerald-500/20 text-emerald-100'
                  : 'border-slate-700 bg-slate-900 text-slate-300'
              }`}
            >
              AutoCAD قديم R12
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setDxfUnit('m')}
              className={`min-h-[38px] rounded-xl border text-xs font-bold whitespace-nowrap ${
                dxfUnit === 'm'
                  ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                  : 'border-slate-700 bg-slate-900 text-slate-300'
              }`}
            >
              متر (1 وحدة = 1 م)
            </button>
            <button
              type="button"
              onClick={() => setDxfUnit('cm')}
              className={`min-h-[38px] rounded-xl border text-xs font-bold whitespace-nowrap ${
                dxfUnit === 'cm'
                  ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                  : 'border-slate-700 bg-slate-900 text-slate-300'
              }`}
            >
              سنتيمتر (1 وحدة = 1 سم)
            </button>
          </div>

          <div className="space-y-1">
            <label className="flex min-h-[34px] cursor-pointer items-center gap-2.5 rounded-lg px-1 text-[11.5px] text-slate-300 select-none">
              <input
                type="checkbox"
                checked={includeSheetFrame}
                onChange={(e) => setIncludeSheetFrame(e.target.checked)}
                className="h-4 w-4 rounded border-slate-600 bg-slate-900 accent-emerald-500"
              />
              <span>تضمين إطار اللوحة والخرطوشة ({sheetSize}) حول المسقط</span>
            </label>
            {dxfVersion === 'r2007' && (
              <label className="flex min-h-[34px] cursor-pointer items-center gap-2.5 rounded-lg px-1 text-[11.5px] text-slate-300 select-none">
                <input
                  type="checkbox"
                  checked={reshapeArabic}
                  onChange={(e) => setReshapeArabic(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-600 bg-slate-900 accent-emerald-500"
                />
                <span>تشكيل عربي للقارئات القديمة (LibreCAD / عارضات الموبايل)</span>
              </label>
            )}
          </div>

          {/* Live WYSIWYG Preview of Actual Generated DXF */}
          {dxfPreview && (
            <div className="rounded-xl border border-slate-700/80 bg-slate-950/90 overflow-hidden">
              <div className="flex items-center justify-between gap-2 border-b border-slate-800 px-2.5 py-1.5 text-[10.5px] text-slate-300">
                <span className="inline-flex items-center gap-1.5 font-bold text-slate-200">
                  <Eye className="h-3.5 w-3.5 text-emerald-400" />
                  <span>معاينة مباشرة لملف DXF الفعلي</span>
                </span>
                {!dxfPreview.isEmpty && (
                  <span className="font-num text-emerald-300 font-bold" dir="ltr">
                    {dxfUnit === 'cm'
                      ? `${Math.round(dxfPreview.widthUnits)} × ${Math.round(dxfPreview.heightUnits)} cm`
                      : `${dxfPreview.widthUnits.toFixed(2)} × ${dxfPreview.heightUnits.toFixed(2)} m`}
                  </span>
                )}
              </div>
              {dxfPreview.isEmpty ? (
                <div className="flex flex-col items-center justify-center gap-1.5 px-3 py-6 text-center text-amber-300">
                  <AlertTriangle className="h-5 w-5" />
                  <p className="text-xs font-bold">المصدر المختار لا يحتوي على عناصر للتصدير</p>
                  <p className="text-[11px] text-slate-400">بدّل «مصدر المخطط» أعلاه أو أضف غرفاً أولاً.</p>
                </div>
              ) : (
                <>
                  <div
                    className={`relative flex h-44 w-full items-center justify-center p-2 ${
                      plotStyle === 'dark_cad' ? 'bg-[#070b14]' : 'bg-white'
                    }`}
                  >
                    <svg
                      viewBox={dxfPreview.viewBox}
                      className="h-full w-full"
                      preserveAspectRatio="xMidYMid meet"
                      aria-label="معاينة ملف DXF"
                    >
                      <defs>
                        <pattern
                          id={hatchPatternId}
                          width={dxfPreview.strokeWidthBase * 9}
                          height={dxfPreview.strokeWidthBase * 9}
                          patternUnits="userSpaceOnUse"
                          patternTransform="rotate(45)"
                        >
                          <line
                            x1="0"
                            y1="0"
                            x2="0"
                            y2={dxfPreview.strokeWidthBase * 9}
                            stroke={plotStyle === 'dark_cad' ? '#475569' : '#94a3b8'}
                            strokeWidth={dxfPreview.strokeWidthBase * 0.9}
                          />
                        </pattern>
                      </defs>
                      {dxfPreview.hatchFillPath && (
                        <path d={dxfPreview.hatchFillPath} fill={`url(#${hatchPatternId})`} fillRule="evenodd" stroke="none" />
                      )}
                      {dxfPreview.hatchLinePath && (
                        <path
                          d={dxfPreview.hatchLinePath}
                          fill="none"
                          stroke={plotStyle === 'dark_cad' ? '#475569' : '#94a3b8'}
                          strokeWidth={dxfPreview.strokeWidthBase * 0.5}
                        />
                      )}
                      {dxfPreview.dimsPath && (
                        <path
                          d={dxfPreview.dimsPath}
                          fill="none"
                          stroke={plotStyle === 'dark_cad' ? '#64748b' : '#94a3b8'}
                          strokeWidth={dxfPreview.strokeWidthBase * 0.55}
                        />
                      )}
                      {dxfPreview.otherPath && (
                        <path
                          d={dxfPreview.otherPath}
                          fill="none"
                          stroke={plotStyle === 'dark_cad' ? '#94a3b8' : '#334155'}
                          strokeWidth={dxfPreview.strokeWidthBase * 0.8}
                        />
                      )}
                      {dxfPreview.fixturesPath && (
                        <path
                          d={dxfPreview.fixturesPath}
                          fill="none"
                          stroke={plotStyle === 'dark_cad' ? '#64748b' : '#64748b'}
                          strokeWidth={dxfPreview.strokeWidthBase * 0.65}
                        />
                      )}
                      {dxfPreview.subWallsPath && (
                        <path
                          d={dxfPreview.subWallsPath}
                          fill="none"
                          stroke={plotStyle === 'dark_cad' ? '#cbd5e1' : '#334155'}
                          strokeWidth={dxfPreview.strokeWidthBase * 1.1}
                        />
                      )}
                      {dxfPreview.wallsPath && (
                        <path
                          d={dxfPreview.wallsPath}
                          fill="none"
                          stroke={plotStyle === 'dark_cad' ? '#f8fafc' : '#0f172a'}
                          strokeWidth={dxfPreview.strokeWidthBase * 1.55}
                        />
                      )}
                      {dxfPreview.doorsPath && (
                        <path
                          d={dxfPreview.doorsPath}
                          fill="none"
                          stroke={plotStyle === 'arch_bw' ? '#1e293b' : '#d97706'}
                          strokeWidth={dxfPreview.strokeWidthBase * 0.9}
                        />
                      )}
                      {dxfPreview.windowsPath && (
                        <path
                          d={dxfPreview.windowsPath}
                          fill="none"
                          stroke={plotStyle === 'arch_bw' ? '#1e293b' : '#0284c7'}
                          strokeWidth={dxfPreview.strokeWidthBase * 0.9}
                        />
                      )}
                    </svg>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-slate-800 bg-slate-900/80 px-2.5 py-1.5 text-[10.5px] text-slate-300">
                    <span>
                      تهشير موحّد: <strong className="font-num text-emerald-300">{dxfPreview.hatchCount}</strong>
                    </span>
                    <span>
                      أبواب: <strong className="font-num text-amber-300">{dxfPreview.doorCount}</strong>
                    </span>
                    <span>
                      نوافذ: <strong className="font-num text-sky-300">{dxfPreview.windowCount}</strong>
                    </span>
                    <span>
                      بلوكات: <strong className="font-num text-slate-100">{dxfPreview.blockCount}</strong>
                    </span>
                    <span className="font-num text-slate-400" dir="ltr">
                      {dxfPreview.totalEntities} ent · {dxfPreview.sizeKb} KB
                    </span>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Collapsible Layer Preview */}
          <div className="rounded-lg border border-slate-800/80 bg-slate-900/60">
            <button
              type="button"
              onClick={() => setLayersExpanded((v) => !v)}
              className="flex min-h-[36px] w-full items-center justify-between gap-2 px-2.5 text-[11px] font-bold text-slate-300 hover:text-white"
            >
              <span className="inline-flex items-center gap-1.5">
                <Layers className="h-3.5 w-3.5 text-emerald-400" />
                <span>الطبقات المعمارية ({ARCH_DXF_LAYER_LIST.length} طبقات بسماكات قياسية)</span>
              </span>
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${layersExpanded ? 'rotate-180' : ''}`} />
            </button>
            {layersExpanded && (
              <div className="border-t border-slate-800/80 px-2.5 py-2 space-y-1 text-[11px] text-slate-300">
                {ARCH_DXF_LAYER_LIST.map((l) => (
                  <div key={l.name} className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] font-bold text-emerald-300 shrink-0" dir="ltr">
                      {l.name}
                    </span>
                    <span className="text-slate-400 truncate flex-1 text-center">{l.desc}</span>
                    <span className="font-mono text-[10px] text-slate-400 shrink-0" dir="ltr">
                      {l.lineweightMm.toFixed(2)}mm
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={busy || Boolean(dxfPreview?.isEmpty)}
            onClick={triggerDxf}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-xs sm:text-sm font-bold text-white whitespace-nowrap hover:bg-emerald-500 disabled:opacity-50"
          >
            <FileCode2 className="h-4 w-4" />
            <span>{busy ? 'جارٍ التجهيز...' : `تصدير ملف DXF مقياس 1:1 (${dxfUnit})`}</span>
          </button>
        </div>

        {/* Excel shortcut */}
        <button
          type="button"
          onClick={() => {
            onClose();
            onExportExcel();
          }}
          className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/15 text-xs sm:text-sm font-bold text-amber-200 whitespace-nowrap hover:bg-amber-500/20"
        >
          <FileSpreadsheet className="h-4 w-4" />
          <span>تصدير كشف الكميات Excel بالأسعار</span>
        </button>
      </div>
    </div>
  );
};

export interface CadFloorMatchModalProps {
  open: boolean;
  blocks: Block[];
  activeBlock: Block;
  activeFloor: Floor;
  onClose: () => void;
  onApplyMatch: (params: {
    sourceFloor: Floor;
    mode: 'replace_current' | 'create_new';
    newFloorName?: string;
    copySpaces: boolean;
  }) => void;
}

export const CadFloorMatchModal: React.FC<CadFloorMatchModalProps> = ({
  open,
  blocks,
  activeBlock,
  activeFloor,
  onClose,
  onApplyMatch,
}) => {
  const candidates: Array<{ blockName: string; floor: Floor }> = [];
  for (const b of blocks) {
    for (const f of b.floors) {
      candidates.push({ blockName: b.name, floor: f });
    }
  }
  const defaultSource =
    candidates.find((c) => c.floor.id !== activeFloor.id) ?? candidates[0];

  const [sourceFloorId, setSourceFloorId] = useState(defaultSource?.floor.id ?? '');
  const [mode, setMode] = useState<'replace_current' | 'create_new'>('create_new');
  const [newFloorName, setNewFloorName] = useState('');
  const [copySpaces, setCopySpaces] = useState(true);

  if (!open) return null;

  const selectedSource =
    candidates.find((c) => c.floor.id === sourceFloorId)?.floor ?? activeFloor;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSource) return;
    if (mode === 'replace_current' && selectedSource.id === activeFloor.id) return;
    onApplyMatch({
      sourceFloor: selectedSource,
      mode,
      newFloorName: newFloorName.trim() || `مطابق - ${selectedSource.name}`,
      copySpaces,
    });
    setNewFloorName('');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 p-2 backdrop-blur-xs sm:items-center sm:p-4"
      dir="rtl"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-cyan-500/40 bg-[#111827] p-4 shadow-2xl space-y-3.5"
      >
        <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
          <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
            <CopyPlus className="h-4 w-4 text-cyan-400" />
            <span>مطابقة ونسخ الطوابق</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-slate-300"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-xs leading-relaxed text-slate-300">
          انسخ الجدران والأعمدة والفتحات والفراغات والأبعاد من طابق مرجعي بضغطة واحدة. عند أي تعديل لاحق تتحدّث الحالة تلقائياً إلى{' '}
          <span className="font-bold text-amber-300">«مع تعديلات»</span> وتظهر في تقارير التصدير.
        </p>

        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-slate-300">الطابق المرجعي (المصدر)</label>
          <select
            value={selectedSource.id}
            onChange={(e) => setSourceFloorId(e.target.value)}
            className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-[#0b0f19] px-3 text-xs font-bold text-slate-100 outline-none focus:border-cyan-400"
          >
            {candidates.map(({ blockName, floor }) => {
              const wCount = floor.cadPlan?.walls?.length ?? 0;
              const sCount = floor.spaces?.length ?? 0;
              return (
                <option key={floor.id} value={floor.id}>
                  {blockName} / {floor.name} (ارتفاع {getFloorHeight(floor)}م · {wCount} جدار · {sCount} فراغ)
                </option>
              );
            })}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setMode('create_new')}
            className={`min-h-[42px] rounded-xl border px-2 text-xs font-bold ${
              mode === 'create_new'
                ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                : 'border-slate-700 bg-slate-900 text-slate-300'
            }`}
          >
            إنشاء طابق جديد مطابق
          </button>
          <button
            type="button"
            disabled={selectedSource.id === activeFloor.id}
            onClick={() => setMode('replace_current')}
            className={`min-h-[42px] rounded-xl border px-2 text-xs font-bold disabled:opacity-40 ${
              mode === 'replace_current'
                ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                : 'border-slate-700 bg-slate-900 text-slate-300'
            }`}
          >
            استبدال ({activeFloor.name})
          </button>
        </div>

        {mode === 'create_new' && (
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-300">
              اسم الطابق الجديد داخل {activeBlock.name}
            </label>
            <input
              type="text"
              value={newFloorName}
              onChange={(e) => setNewFloorName(e.target.value)}
              placeholder={`مثال: الثاني / المتكرر`}
              className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-[#0b0f19] px-3 text-xs font-bold text-slate-100 outline-none focus:border-emerald-400"
            />
            <div className="flex flex-wrap gap-1.5 pt-1">
              {CAD_FLOOR_PRESETS.slice(2, 8).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setNewFloorName(preset)}
                  className="rounded-lg border border-slate-700 bg-slate-800/80 px-2 py-1 text-[11px] font-semibold text-slate-200"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>
        )}

        <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-800 bg-[#0b0f19] px-3 py-2.5 text-xs font-semibold text-slate-200">
          <input
            type="checkbox"
            checked={copySpaces}
            onChange={(e) => setCopySpaces(e.target.checked)}
            className="h-4 w-4 accent-emerald-500"
          />
          <span>نسخ فراغات المسح الميداني المرتبطة بالطابق أيضاً</span>
        </label>

        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-xl border border-slate-700 bg-slate-800 text-xs font-bold text-slate-300"
          >
            إلغاء
          </button>
          <button
            type="submit"
            disabled={mode === 'replace_current' && selectedSource.id === activeFloor.id}
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-40"
          >
            <Check className="h-4 w-4" />
            <span>تنفيذ المطابقة</span>
          </button>
        </div>
      </form>
    </div>
  );
};

export interface CadAddFloorModalProps {
  open: boolean;
  buildingName: string;
  defaultHeight: number;
  onClose: () => void;
  onAdd: (name: string, height: number) => void;
}

export const CadAddFloorModal: React.FC<CadAddFloorModalProps> = ({
  open,
  buildingName,
  defaultHeight,
  onClose,
  onAdd,
}) => {
  const [name, setName] = useState('');
  const [height, setHeight] = useState(String(defaultHeight || 3));

  if (!open) return null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    const h = parseFloat(height.replace(',', '.'));
    onAdd(trimmed, Number.isFinite(h) && h > 0.5 ? Math.round(h * 100) / 100 : 3);
    setName('');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 p-2 backdrop-blur-xs sm:items-center sm:p-4"
      dir="rtl"
      onClick={onClose}
    >
      <form
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-2xl border border-emerald-500/40 bg-[#111827] p-4 shadow-2xl space-y-3"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-100 flex items-center gap-1.5">
            <Plus className="h-4 w-4 text-emerald-400" />
            <span>إضافة طابق في {buildingName}</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-slate-300"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {CAD_FLOOR_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => setName(preset)}
              className={`min-h-[34px] rounded-lg border px-2.5 text-xs font-bold ${
                name === preset
                  ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                  : 'border-slate-700 bg-slate-800/80 text-slate-200'
              }`}
            >
              {preset}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="col-span-2">
            <label className="mb-1 block text-[11px] font-bold text-slate-400">اسم الطابق</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="مثال: الطابق الأول"
              className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-[#0b0f19] px-3 text-xs font-bold text-slate-100 outline-none focus:border-emerald-400"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold text-slate-400">الارتفاع (م)</label>
            <input
              type="text"
              inputMode="decimal"
              dir="ltr"
              value={height}
              onChange={(e) => setHeight(e.target.value.replace(/[^0-9.,]/g, ''))}
              className="font-num min-h-[42px] w-full rounded-xl border border-slate-700 bg-[#0b0f19] px-2 text-center text-xs font-bold text-emerald-300 tabular-nums outline-none focus:border-emerald-400"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={!name.trim()}
          className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-40"
        >
          <Check className="h-4 w-4" />
          <span>إضافة الطابق</span>
        </button>
      </form>
    </div>
  );
};

export interface CadRoomPickerModalProps {
  open: boolean;
  code: string;
  area: number;
  perimeter: number;
  initialLabel?: string;
  initialKey?: CadRoomFunctionKey;
  onConfirm: (key: CadRoomFunctionKey, label: string, color: string) => void;
  onCancel: () => void;
}

export const CadRoomPickerModal: React.FC<CadRoomPickerModalProps> = ({
  open,
  code,
  area,
  perimeter,
  initialLabel = '',
  initialKey = 'bedroom',
  onConfirm,
  onCancel,
}) => {
  const [customName, setCustomName] = useState(initialLabel);
  const [showCustom, setShowCustom] = useState(initialKey === 'custom');

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/70 p-2 backdrop-blur-xs sm:items-center sm:p-4"
      dir="rtl"
      onClick={onCancel}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-2xl border border-cyan-500/40 bg-[#111827] p-4 shadow-2xl space-y-3"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-100">تسمية {code}</h3>
            <p className="font-num text-xs font-semibold text-cyan-300 tabular-nums mt-0.5">
              المساحة الصافية: {area.toFixed(2)} م² · المحيط الصافي: {perimeter.toFixed(2)} م
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="إغلاق"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-slate-300"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {CAD_ROOM_FUNCTIONS.map((preset) => (
            <button
              key={preset.key}
              type="button"
              onClick={() => {
                if (preset.key === 'custom') {
                  setShowCustom(true);
                  return;
                }
                onConfirm(preset.key, preset.label, preset.color);
              }}
              className="min-h-[44px] rounded-xl border border-slate-700/80 bg-[#0b0f19] px-3 text-xs font-bold text-slate-100 hover:border-cyan-400 active:scale-[0.98]"
            >
              {preset.label}
            </button>
          ))}
        </div>

        {showCustom && (
          <div className="flex items-center gap-2 pt-1">
            <input
              type="text"
              autoFocus
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder="اكتب اسم الفراغ (مثال: غرفة مكتب)"
              className="min-h-[42px] flex-1 rounded-xl border border-cyan-500/50 bg-[#0b0f19] px-3 text-xs font-bold text-slate-100 outline-none"
            />
            <button
              type="button"
              disabled={!customName.trim()}
              onClick={() => onConfirm('custom', customName.trim(), '#f472b6')}
              className="min-h-[42px] rounded-xl bg-cyan-600 px-3 text-xs font-bold text-white disabled:opacity-40"
            >
              حفظ
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export interface CadQuantitiesDrawerProps {
  open: boolean;
  floor: Floor;
  buildingName: string;
  summary: CadFloorBoqSummary;
  includeInBoq: boolean;
  onToggleIncludeInBoq: (next: boolean) => void;
  onClose: () => void;
  onExportExcel: () => void;
}

export const CadQuantitiesDrawer: React.FC<CadQuantitiesDrawerProps> = ({
  open,
  floor,
  buildingName,
  summary,
  includeInBoq,
  onToggleIncludeInBoq,
  onClose,
  onExportExcel,
}) => {
  if (!open) return null;
  const matchLabel = formatFloorMatchLabel(floor);

  const metrics: Array<{ label: string; value: string; unit: string }> = [
    { label: 'إجمالي طول الجدران', value: summary.totalWallLength.toFixed(2), unit: 'م.ط' },
    { label: 'مساحة الفراغات الصافية', value: summary.totalRoomArea.toFixed(2), unit: 'م²' },
    { label: 'بلوك 20 (صافي)', value: summary.block20.toFixed(2), unit: 'م²' },
    { label: 'بلوك 15 (صافي)', value: summary.block15.toFixed(2), unit: 'م²' },
    { label: 'بلوك 10 (صافي)', value: summary.block10.toFixed(2), unit: 'م²' },
    { label: 'لياسة / طينة (وجهين)', value: summary.plaster.toFixed(2), unit: 'م²' },
    { label: 'دهان جدران (وجهين)', value: summary.wallPaint.toFixed(2), unit: 'م²' },
    { label: 'أعمدة وبيتون', value: summary.concreteColumnsM3.toFixed(2), unit: 'م³' },
    { label: 'نوافذ ألمنيوم (×1.3)', value: summary.windowsAluminum.toFixed(2), unit: 'م²' },
    { label: 'نوافذ حديد (16 كغ/م²)', value: summary.windowsIron.toFixed(2), unit: 'كغ' },
    { label: 'أبواب خشب', value: summary.doorsWood.toFixed(2), unit: 'م²' },
    { label: 'أبواب ألمنيوم', value: summary.doorsAluminum.toFixed(2), unit: 'م²' },
    {
      label: 'أبواب حديد (40 كغ/م²)',
      value: (summary.doorsIronSingle + summary.doorsIronDouble).toFixed(2),
      unit: 'كغ',
    },
  ].filter((m, idx) => idx < 2 || parseFloat(m.value) > 0);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/75 backdrop-blur-xs"
      dir="rtl"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-md flex-col border-r border-emerald-500/40 bg-[#111827] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-800 p-4">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-100">كميات مخطط الطابق (تلقائي)</h3>
            <p className="text-xs text-slate-400 truncate mt-0.5">
              {buildingName} — {floor.name}
              {matchLabel ? ` · ${matchLabel}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-slate-300"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3">
            <div className="text-xs">
              <div className="font-bold text-emerald-200">ربط الرسم بجدول الكميات و Excel</div>
              <div className="text-[11px] text-slate-300 mt-0.5">
                إضافة الجدران والأعمدة والفتحات تلقائياً مع خصم الفتحات وتداخل الأعمدة
              </div>
            </div>
            <input
              type="checkbox"
              checked={includeInBoq}
              onChange={(e) => onToggleIncludeInBoq(e.target.checked)}
              className="h-5 w-5 shrink-0 accent-emerald-500"
            />
          </label>

          <div className="grid grid-cols-2 gap-2">
            {metrics.map((m) => (
              <div
                key={m.label}
                className="rounded-xl border border-slate-800 bg-[#0b0f19] p-2.5"
              >
                <div className="text-[11px] font-semibold text-slate-400">{m.label}</div>
                <div className="font-num mt-1 text-base font-bold text-emerald-300 tabular-nums">
                  {m.value} <span className="text-[11px] font-semibold text-slate-400">{m.unit}</span>
                </div>
              </div>
            ))}
          </div>

          {summary.subRows.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-bold text-slate-300">
                التفاصيل الحسابية التلقائية ({summary.subRows.length})
              </h4>
              <div className="space-y-1.5">
                {summary.subRows.map((row, idx) => (
                  <div
                    key={`${row.boqKey}_${idx}`}
                    className="rounded-xl border border-slate-800 bg-[#0b0f19] p-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2 font-bold text-slate-100">
                      <span className="truncate">{row.itemAndDims}</span>
                      <span className="font-num shrink-0 text-cyan-300 tabular-nums">
                        {row.qty.toFixed(2)} {row.unit}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-400">{row.notes}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="border-t border-slate-800 p-3">
          <button
            type="button"
            onClick={() => {
              onClose();
              onExportExcel();
            }}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-xs sm:text-sm font-bold text-white hover:bg-emerald-500"
          >
            <FileSpreadsheet className="h-4 w-4" />
            <span>تصدير الكشف الكامل إلى Excel</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export interface OpeningStyleIconProps {
  kind: CadOpeningKind;
  style: CadOpeningStyle;
  className?: string;
}

export const OpeningStyleIcon: React.FC<OpeningStyleIconProps> = ({
  kind,
  style,
  className = 'h-5 w-7 shrink-0',
}) => {
  if (kind === 'door') {
    const s = style as CadDoorStyle;
    return (
      <svg
        viewBox="0 0 36 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        aria-hidden="true"
      >
        {/* Wall stubs */}
        <line x1="2" y1="18" x2="7" y2="18" strokeWidth="2.4" />
        <line x1="29" y1="18" x2="34" y2="18" strokeWidth="2.4" />
        {s === 'single' && (
          <>
            <line x1="8" y1="18" x2="8" y2="3" strokeWidth="2" />
            <path d="M8 3 A15 15 0 0 1 28 18" strokeDasharray="2.5 2" strokeWidth="1.2" />
          </>
        )}
        {s === 'double' && (
          <>
            <line x1="8" y1="18" x2="8" y2="8" strokeWidth="1.9" />
            <line x1="28" y1="18" x2="28" y2="8" strokeWidth="1.9" />
            <path d="M8 8 A10 10 0 0 1 18 18" strokeDasharray="2.2 1.8" strokeWidth="1.1" />
            <path d="M28 8 A10 10 0 0 0 18 18" strokeDasharray="2.2 1.8" strokeWidth="1.1" />
          </>
        )}
        {s === 'sliding' && (
          <>
            <line x1="8" y1="15" x2="20" y2="15" strokeWidth="2" />
            <line x1="16" y1="20" x2="28" y2="20" strokeWidth="2" />
            <path d="M11 10 L17 10 M15 8 L17 10 L15 12" strokeWidth="1.2" />
            <path d="M25 10 L19 10 M21 8 L19 10 L21 12" strokeWidth="1.2" />
          </>
        )}
        {s === 'folding' && (
          <>
            <polyline points="8,18 12.5,8 17,18 21.5,8 26,18" strokeWidth="1.8" />
            <line x1="8" y1="18" x2="28" y2="18" strokeDasharray="2 2" strokeWidth="1" />
          </>
        )}
        {s === 'pocket' && (
          <>
            <rect x="2" y="14" width="9" height="8" strokeDasharray="2 1.8" strokeWidth="1.1" />
            <line x1="8" y1="18" x2="20" y2="18" strokeWidth="2.2" />
            <path d="M22 10 L14 10 M16.5 7.5 L14 10 L16.5 12.5" strokeWidth="1.3" />
          </>
        )}
        {s === 'opening' && (
          <>
            <line x1="8" y1="15" x2="28" y2="15" strokeDasharray="3 2.2" strokeWidth="1.3" />
            <line x1="8" y1="21" x2="28" y2="21" strokeDasharray="3 2.2" strokeWidth="1.3" />
          </>
        )}
      </svg>
    );
  }

  const s = style as CadWindowStyle;
  return (
    <svg
      viewBox="0 0 36 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <line x1="2" y1="15" x2="6" y2="15" strokeWidth="2.4" />
      <line x1="30" y1="15" x2="34" y2="15" strokeWidth="2.4" />
      {s === 'fixed' && (
        <>
          <rect x="7" y="11" width="22" height="8" strokeWidth="1.4" />
          <line x1="7" y1="13.8" x2="29" y2="13.8" strokeWidth="1.1" />
          <line x1="7" y1="16.2" x2="29" y2="16.2" strokeWidth="1.1" />
        </>
      )}
      {s === 'sliding' && (
        <>
          <rect x="7" y="11" width="22" height="8" strokeWidth="1.3" />
          <line x1="8" y1="13.8" x2="20" y2="13.8" strokeWidth="1.9" />
          <line x1="16" y1="16.4" x2="28" y2="16.4" strokeWidth="1.9" />
          <path d="M11 7 L17 7 M15 5 L17 7 L15 9" strokeWidth="1.2" />
        </>
      )}
      {s === 'casement_single' && (
        <>
          <rect x="7" y="13" width="22" height="6" strokeWidth="1.3" />
          <line x1="7" y1="13" x2="17" y2="4" strokeWidth="1.8" />
          <path d="M17 4 A14 14 0 0 1 29 13" strokeDasharray="2.2 1.8" strokeWidth="1.1" />
        </>
      )}
      {s === 'casement_double' && (
        <>
          <rect x="7" y="13" width="22" height="6" strokeWidth="1.3" />
          <line x1="7" y1="13" x2="13" y2="5" strokeWidth="1.7" />
          <line x1="29" y1="13" x2="23" y2="5" strokeWidth="1.7" />
          <path d="M13 5 A9 9 0 0 1 18 13" strokeDasharray="2 1.8" strokeWidth="1" />
          <path d="M23 5 A9 9 0 0 0 18 13" strokeDasharray="2 1.8" strokeWidth="1" />
        </>
      )}
      {s === 'awning' && (
        <>
          <rect x="7" y="13" width="22" height="6" strokeWidth="1.3" />
          <polyline points="7,13 7,5 29,5 29,13" strokeDasharray="2.2 1.8" strokeWidth="1.1" />
          <polyline points="7,13 18,5 29,13" strokeDasharray="2 1.8" strokeWidth="1.1" />
        </>
      )}
      {s === 'bay' && (
        <>
          <line x1="7" y1="18" x2="29" y2="18" strokeWidth="1.3" />
          <polyline points="7,15 12,6 24,6 29,15" strokeWidth="1.8" />
          <polyline points="10,15 13.5,8.5 22.5,8.5 26,15" strokeWidth="1.1" />
        </>
      )}
    </svg>
  );
};

type OsnapToggleKey =
  | 'endpoint'
  | 'midpoint'
  | 'intersection'
  | 'perpendicular'
  | 'center'
  | 'nearest'
  | 'tracking'
  | 'grid';

const OSNAP_ITEMS: Array<{
  key: OsnapToggleKey;
  label: string;
  symbol: string;
  hint: string;
  accent: string;
}> = [
  { key: 'endpoint', label: 'نهاية (Endpoint)', symbol: '□', hint: 'نهايات الجدران والخطوط والزوايا', accent: 'text-emerald-300' },
  { key: 'midpoint', label: 'منتصف (Midpoint)', symbol: '△', hint: 'منتصف الجدران والخطوط', accent: 'text-cyan-300' },
  { key: 'intersection', label: 'تقاطع (Intersection)', symbol: '×', hint: 'نقاط تقاطع الجدران والخطوط', accent: 'text-amber-300' },
  { key: 'perpendicular', label: 'عمودي (Perpendicular)', symbol: '⊥', hint: 'إسقاط عمودي 90° على جدار', accent: 'text-emerald-300' },
  { key: 'center', label: 'مركز (Center)', symbol: '○', hint: 'مراكز الأعمدة والفراغات', accent: 'text-emerald-300' },
  { key: 'nearest', label: 'أقرب نقطة (Nearest)', symbol: '⋈', hint: 'أي نقطة على امتداد الخط', accent: 'text-cyan-300' },
  { key: 'tracking', label: 'محاذاة ذكية (OTRACK)', symbol: '┆', hint: 'خطوط إرشاد أفقية وعمودية', accent: 'text-emerald-300' },
  { key: 'grid', label: 'الشبكة (Grid Snap)', symbol: '⊞', hint: 'الالتقاط حسب خطوة الشبكة', accent: 'text-sky-300' },
];

export interface CadOsnapModalProps {
  open: boolean;
  settings: CadSnapSettings;
  onChange: (next: CadSnapSettings) => void;
  onClose: () => void;
}

export const CadOsnapModal: React.FC<CadOsnapModalProps> = ({
  open,
  settings,
  onChange,
  onClose,
}) => {
  if (!open) return null;

  const toggleKey = (key: OsnapToggleKey) => {
    onChange({ ...settings, [key]: !settings[key], enabled: true });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 p-2 backdrop-blur-xs sm:items-center sm:p-4"
      dir="rtl"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[88dvh] overflow-y-auto rounded-2xl border border-emerald-500/40 bg-[#111827] p-4 shadow-2xl space-y-3.5"
      >
        <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
          <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
            <Magnet className="h-4 w-4 text-emerald-400" />
            <span>إعدادات الالتقاط الذكي (OSNAP)</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-slate-300"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Master switch */}
        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2.5">
          <span className="text-xs font-bold text-emerald-200">
            تفعيل الالتقاط الذكي (OSNAP)
          </span>
          <input
            type="checkbox"
            checked={settings.enabled}
            onChange={(e) => onChange({ ...settings, enabled: e.target.checked })}
            className="h-5 w-5 accent-emerald-500"
          />
        </label>

        {/* 8 OSNAP toggles */}
        <div className="grid grid-cols-2 gap-2">
          {OSNAP_ITEMS.map((item) => {
            const active = settings.enabled && settings[item.key];
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => toggleKey(item.key)}
                className={`flex min-h-[54px] items-start gap-2 rounded-xl border p-2 text-start transition active:scale-[0.98] ${
                  active
                    ? 'border-emerald-400/75 bg-emerald-500/15 text-slate-100'
                    : 'border-slate-800 bg-[#0b0f19] text-slate-400'
                }`}
              >
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border text-sm font-bold ${
                    active
                      ? `border-emerald-400/50 bg-[#0b0f19] ${item.accent}`
                      : 'border-slate-700 bg-slate-900 text-slate-500'
                  }`}
                >
                  {item.symbol}
                </span>
                <span className="min-w-0 leading-tight">
                  <span className="block text-[11px] font-bold truncate">{item.label}</span>
                  <span className="block text-[10px] text-slate-400 mt-0.5 line-clamp-1">
                    {item.hint}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        {/* Grid step selector */}
        <div className="space-y-1.5 rounded-xl border border-slate-800 bg-[#0b0f19] p-2.5">
          <div className="text-[11px] font-bold text-slate-300">خطوة التقاط الشبكة</div>
          <div className="grid grid-cols-5 gap-1.5">
            {CAD_GRID_STEPS.map((st) => (
              <button
                key={st.value}
                type="button"
                onClick={() => onChange({ ...settings, gridStep: st.value, grid: true, enabled: true })}
                className={`font-num min-h-[36px] rounded-lg border text-[11px] font-bold ${
                  Math.abs(settings.gridStep - st.value) < 1e-4
                    ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                    : 'border-slate-700 bg-slate-900 text-slate-300'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>
        </div>

        {/* Quick actions */}
        <div className="grid grid-cols-3 gap-2 pt-0.5">
          <button
            type="button"
            onClick={() =>
              onChange({
                enabled: true,
                endpoint: true,
                midpoint: true,
                intersection: true,
                perpendicular: true,
                nearest: true,
                center: true,
                tracking: true,
                grid: true,
                gridStep: settings.gridStep,
              })
            }
            className="min-h-[40px] rounded-xl border border-slate-700 bg-slate-800 text-xs font-bold text-slate-200"
          >
            تحديد الكل
          </button>
          <button
            type="button"
            onClick={() => onChange({ ...DEFAULT_CAD_SNAP_SETTINGS })}
            className="min-h-[40px] rounded-xl border border-slate-700 bg-slate-800 text-xs font-bold text-slate-200"
          >
            افتراضي
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded-xl bg-emerald-600 text-xs font-bold text-white"
          >
            تم
          </button>
        </div>
      </div>
    </div>
  );
};
