import React, { useEffect, useState } from 'react';
import {
  Copy,
  Download,
  FileText,
  Loader2,
  Printer,
  Send,
  Share2,
  X,
} from 'lucide-react';
import type { TechnicalReportData } from '../services/technicalReportEngine';
import { getManyPhotoData } from '../services/photoStorageService';
import { formatNum } from '../utils/calculations';

interface TechnicalReportPreviewModalProps {
  report: TechnicalReportData | null;
  onClose: () => void;
  onExportDocx: () => void;
  onExportPdf?: () => void;
  onShareChannel: (channel: 'native' | 'whatsapp' | 'telegram' | 'copy') => void;
  autoPrint?: boolean;
  exportingDocx?: boolean;
  exportingPdf?: boolean;
}

export const TechnicalReportPreviewModal: React.FC<TechnicalReportPreviewModalProps> = ({
  report,
  onClose,
  onExportDocx,
  onExportPdf,
  onShareChannel,
  autoPrint = false,
  exportingDocx = false,
  exportingPdf = false,
}) => {
  const [photoMap, setPhotoMap] = useState<Record<string, string>>({});
  const [didAutoPrint, setDidAutoPrint] = useState(false);

  useEffect(() => {
    if (!report) return;
    setDidAutoPrint(false);
    const ids: string[] = [];
    for (const fl of report.floors) {
      for (const sp of fl.spaces) {
        for (const ph of sp.photos) {
          ids.push(ph.id);
        }
      }
    }
    let active = true;
    if (ids.length === 0) {
      setPhotoMap({});
      return;
    }
    void getManyPhotoData(ids).then((loaded) => {
      if (active) setPhotoMap(loaded);
    });
    return () => {
      active = false;
    };
  }, [report]);

  useEffect(() => {
    if (!report) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [report, onClose]);

  const handlePrintPdf = () => {
    if (!report) return;
    const prevTitle = document.title;
    document.title = report.suggestedBaseFilename;
    window.print();
    setTimeout(() => {
      document.title = prevTitle;
    }, 500);
  };

  useEffect(() => {
    if (report && autoPrint && !didAutoPrint) {
      setDidAutoPrint(true);
      const t = setTimeout(() => {
        handlePrintPdf();
      }, 400);
      return () => clearTimeout(t);
    }
  }, [report, autoPrint, didAutoPrint]);

  if (!report) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-slate-950/92 backdrop-blur-sm report-preview-backdrop"
      dir="rtl"
    >
      {/* Top Action Toolbar (Hidden when printing to PDF) */}
      <div className="print-hide shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-[#111827] border-b border-slate-800">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-slate-100 truncate">
            معاينة تقرير الكشف — {report.buildingLabel}
          </h3>
          <p className="text-[11px] text-slate-400 truncate">
            {report.projectName} · {report.scopeLabel} · {report.rehabTypeLabel}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exportingDocx}
            onClick={onExportDocx}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-xs font-bold text-white transition-colors"
          >
            <FileText className="h-4 w-4" />
            <span>{exportingDocx ? 'جاري التصدير...' : 'Word .docx'}</span>
          </button>

          <button
            type="button"
            disabled={exportingPdf}
            onClick={() => (onExportPdf ? onExportPdf() : handlePrintPdf())}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-xs font-bold text-white transition-colors"
          >
            {exportingPdf ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            <span>{exportingPdf ? 'جاري إنشاء PDF...' : 'تحميل PDF'}</span>
          </button>

          <button
            type="button"
            onClick={handlePrintPdf}
            title="طباعة عبر المتصفح"
            className="inline-flex items-center justify-center h-[38px] w-[38px] rounded-xl border border-slate-700 bg-[#0b0f19] text-slate-300 hover:text-white"
            aria-label="طباعة عبر المتصفح"
          >
            <Printer className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => onShareChannel('native')}
            title="مشاركة ملف Word"
            className="inline-flex items-center gap-1.5 min-h-[38px] px-2.5 rounded-xl border border-slate-700 bg-[#0b0f19] hover:border-cyan-400 text-xs font-semibold text-cyan-300"
          >
            <Share2 className="h-4 w-4" />
            <span className="hidden sm:inline">مشاركة</span>
          </button>

          <button
            type="button"
            onClick={() => onShareChannel('whatsapp')}
            title="إرسال ملخص واتساب"
            className="inline-flex items-center gap-1 min-h-[38px] px-2.5 rounded-xl border border-emerald-500/40 bg-emerald-500/12 text-xs font-semibold text-emerald-300"
          >
            <Send className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">واتساب</span>
          </button>

          <button
            type="button"
            onClick={() => onShareChannel('copy')}
            title="نسخ الملخص"
            className="inline-flex items-center justify-center h-[38px] w-[38px] rounded-xl border border-slate-700 bg-[#0b0f19] text-slate-300 hover:text-white"
            aria-label="نسخ الملخص"
          >
            <Copy className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center h-[38px] w-[38px] rounded-xl border border-slate-700 bg-[#0b0f19] text-slate-300 hover:text-white"
            aria-label="إغلاق المعاينة"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Scrollable A4 White Print Document */}
      <div className="flex-1 overflow-y-auto p-3 sm:p-6 bg-slate-900/90 report-print-scroll">
        <div className="technical-report-print-root mx-auto max-w-[210mm] bg-white text-slate-900 shadow-2xl rounded-xl p-6 sm:p-10 space-y-6">
          {/* 1) COVER & EXECUTIVE SUMMARY */}
          <section className="space-y-5 report-cover-page">
            <div className="rounded-xl bg-[#1F5347] text-white px-6 py-7 text-center">
              <h1 className="text-2xl font-bold tracking-tight">
                تقرير الكشف والتقييم الفني الهندسي
              </h1>
              <p className="mt-2 text-sm text-emerald-100 font-semibold">
                مرحلة ما قبل التأهيل — {report.rehabTypeLabel}
              </p>
            </div>

            <table className="w-full border-collapse text-sm">
              <tbody>
                {[
                  ['اسم المشروع', report.projectName],
                  ['البناء / النطاق', `${report.buildingLabel}${report.scope.kind !== 'block' ? ` (${report.scopeLabel})` : ''}`],
                  ['الموقع', report.location || 'غير محدد'],
                  ['تاريخ الكشف', report.inspectionDate],
                  ['أسماء المهندسين', report.engineers || 'غير محددة'],
                  ['نوع التأهيل', report.rehabTypeLabel],
                ].map(([label, val]) => (
                  <tr key={label} className="border border-slate-300">
                    <td className="w-1/3 bg-slate-100 font-bold text-[#1F5347] px-3.5 py-2 border-l border-slate-300">
                      {label}
                    </td>
                    <td className="px-3.5 py-2 font-semibold text-slate-900">
                      {val}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div>
              <h2 className="text-base font-bold text-[#1F5347] mb-2">
                المؤشرات الفنية العامة
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  ['عدد الطوابق', String(report.totalFloors)],
                  ['عدد الفراغات', String(report.totalSpaces)],
                  ['المساحة (م²)', formatNum(report.totalArea)],
                  ['الصور الموثّقة', String(report.totalPhotos)],
                ].map(([k, v]) => (
                  <div
                    key={k}
                    className="rounded-lg border border-slate-300 bg-slate-50 p-3 text-center break-inside-avoid"
                  >
                    <div className="text-xs font-semibold text-slate-600">{k}</div>
                    <div className="mt-1 text-xl font-bold font-num text-[#1F5347]">
                      {v}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h2 className="text-base font-bold text-[#1F5347] mb-2">
                الملخص المالي التقديري ({report.currency})
              </h2>
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="bg-[#1F5347] text-white">
                    <th className="text-right px-3.5 py-2 border border-slate-400">
                      البند / التخصص
                    </th>
                    <th className="text-center px-3.5 py-2 border border-slate-400 w-44">
                      الكلفة التقديرية ({report.currency})
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="px-3.5 py-2 border border-slate-300 font-semibold">
                      الأعمال المعمارية والتشطيبات
                    </td>
                    <td className="px-3.5 py-2 border border-slate-300 text-center font-num">
                      {formatNum(report.financials.archAndFinishes)}
                    </td>
                  </tr>
                  <tr className="bg-slate-50">
                    <td className="px-3.5 py-2 border border-slate-300 font-semibold">
                      أعمال الميكانيك والتكييف والتهوية
                    </td>
                    <td className="px-3.5 py-2 border border-slate-300 text-center font-num">
                      {formatNum(report.financials.mechanicsHvacVent)}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-3.5 py-2 border border-slate-300 font-semibold">
                      الأعمال الصحية (سواد وبياض)
                    </td>
                    <td className="px-3.5 py-2 border border-slate-300 text-center font-num">
                      {formatNum(report.financials.plumbing)}
                    </td>
                  </tr>
                  <tr className="bg-emerald-50 font-bold text-[#1F5347]">
                    <td className="px-3.5 py-2.5 border border-slate-400">
                      الإجمالي العام التقديري
                    </td>
                    <td className="px-3.5 py-2.5 border border-slate-400 text-center font-num text-base">
                      {formatNum(report.financials.grandTotal)} {report.currency}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          {/* 2) FLOOR SECTIONS (EACH STARTS ON A NEW PAGE IN PRINT/PDF) */}
          {report.floors.map((floor) => (
            <section key={`${floor.blockId}-${floor.floorId}`} className="report-page-break space-y-5 pt-4 border-t-2 border-dashed border-slate-300 print:border-t-0 print:pt-0">
              <div className="flex items-center justify-between border-b-2 border-[#1F5347] pb-2">
                <h2 className="text-lg font-bold text-[#1F5347]">
                  الطابق: {floor.floorName} — {floor.blockName}
                </h2>
                <span className="text-xs font-semibold text-slate-600">
                  {floor.spaces.length} فراغ · {floor.totalPhotos} صورة
                </span>
              </div>

              {/* Floor Summary Table */}
              <table className="w-full border-collapse text-xs break-inside-avoid">
                <thead>
                  <tr className="bg-[#1F5347] text-white">
                    <th className="text-right px-2.5 py-2 border border-slate-400">اسم الفراغ</th>
                    <th className="text-center px-2 py-2 border border-slate-400 w-20">المساحة (م²)</th>
                    <th className="text-center px-2 py-2 border border-slate-400 w-24">الأولوية</th>
                    <th className="text-right px-2.5 py-2 border border-slate-400">الأعمال الرئيسية</th>
                    <th className="text-center px-2 py-2 border border-slate-400 w-28">كلفة الفراغ</th>
                  </tr>
                </thead>
                <tbody>
                  {floor.spaces.map((sp, i) => (
                    <tr key={sp.id} className={i % 2 === 1 ? 'bg-slate-50' : ''}>
                      <td className="px-2.5 py-1.5 border border-slate-300 font-bold">
                        {sp.name}
                        {sp.multiplier > 1 ? ` (×${sp.multiplier})` : ''}
                      </td>
                      <td className="px-2 py-1.5 border border-slate-300 text-center font-num">
                        {formatNum(sp.totalArea)}
                      </td>
                      <td className={`px-2 py-1.5 border border-slate-300 text-center font-semibold ${sp.priority === 'urgent' ? 'text-rose-700' : sp.priority === 'medium' ? 'text-amber-700' : 'text-slate-700'}`}>
                        {sp.priorityLabel}
                      </td>
                      <td className="px-2.5 py-1.5 border border-slate-300 text-slate-700">
                        {sp.mainWorksSummary}
                      </td>
                      <td className="px-2 py-1.5 border border-slate-300 text-center font-num font-bold">
                        {formatNum(sp.totalCost)}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-emerald-50 font-bold text-[#1F5347]">
                    <td className="px-2.5 py-2 border border-slate-400">إجمالي الطابق</td>
                    <td className="px-2 py-2 border border-slate-400 text-center font-num">
                      {formatNum(floor.totalArea)}
                    </td>
                    <td className="px-2 py-2 border border-slate-400 text-center">-</td>
                    <td className="px-2.5 py-2 border border-slate-400">
                      {floor.spaces.length} فراغ · {floor.totalPhotos} صورة
                    </td>
                    <td className="px-2 py-2 border border-slate-400 text-center font-num">
                      {formatNum(floor.totalCost)} {report.currency}
                    </td>
                  </tr>
                </tbody>
              </table>

              {/* 3) SPACE CARDS */}
              <div className="space-y-4">
                {floor.spaces.map((sp) => (
                  <article
                    key={sp.id}
                    className="report-space-card rounded-lg border border-slate-300 overflow-hidden break-inside-avoid"
                  >
                    <div className="bg-slate-800 text-white px-3.5 py-2 flex items-center justify-between">
                      <h3 className="text-sm font-bold">
                        {sp.name} — {sp.spaceTypeLabel}
                        {sp.multiplier > 1 ? ` (تكرار ×${sp.multiplier})` : ''}
                      </h3>
                      <span className="text-xs font-num font-semibold text-emerald-200">
                        {formatNum(sp.totalCost)} {report.currency}
                      </span>
                    </div>

                    <div className="grid grid-cols-4 bg-slate-100 border-b border-slate-300 text-xs text-center">
                      <div className="py-1.5 border-l border-slate-300">
                        <span className="text-slate-600">المساحة: </span>
                        <strong className="font-num">{formatNum(sp.singleArea)} م²</strong>
                      </div>
                      <div className="py-1.5 border-l border-slate-300">
                        <span className="text-slate-600">الارتفاع: </span>
                        <strong className="font-num">{formatNum(sp.height)} م</strong>
                      </div>
                      <div className="py-1.5 border-l border-slate-300">
                        <span className="text-slate-600">المحيط: </span>
                        <strong className="font-num">{formatNum(sp.perimeter)} م</strong>
                      </div>
                      <div className="py-1.5">
                        <span className="text-slate-600">الأولوية: </span>
                        <strong className={sp.priority === 'urgent' ? 'text-rose-700' : ''}>
                          {sp.priorityLabel}
                        </strong>
                      </div>
                    </div>

                    <div className="p-3 space-y-2.5 text-xs">
                      {sp.proposedWorks.length > 0 && (
                        <div>
                          <span className="font-bold text-[#1F5347]">الأعمال المقترحة: </span>
                          <span className="text-slate-800">{sp.proposedWorks.join(' • ')}</span>
                        </div>
                      )}

                      {sp.mepWorks.length > 0 && (
                        <div>
                          <span className="font-bold text-sky-800">الميكانيك والصحية: </span>
                          <span className="text-slate-800">{sp.mepWorks.join(' • ')}</span>
                        </div>
                      )}

                      {sp.defectNotes && (
                        <div className="rounded-md bg-rose-50 border border-rose-300 px-3 py-2 text-rose-800">
                          <strong>ملاحظات العيوب الراهنة: </strong>
                          {sp.defectNotes}
                        </div>
                      )}

                      {sp.photosGeneralNotes && (
                        <div className="rounded-md bg-amber-50 border border-amber-400 px-3 py-2 text-slate-900">
                          <div className="font-bold text-amber-900">
                            ملاحظات عامة على الصور / الحالة الراهنة للفراغ:
                          </div>
                          <div className="mt-0.5 whitespace-pre-wrap">{sp.photosGeneralNotes}</div>
                        </div>
                      )}

                      {sp.photos.length > 0 && (
                        <div className="grid grid-cols-2 gap-3 pt-1">
                          {sp.photos.map((ph) => {
                            const src = photoMap[ph.id];
                            return (
                              <figure
                                key={ph.id}
                                className="rounded-md border border-slate-300 p-2 bg-white break-inside-avoid flex flex-col items-center"
                              >
                                {src ? (
                                  <img
                                    src={src}
                                    alt={ph.caption || sp.name}
                                    className="max-h-56 w-auto max-w-full object-contain rounded"
                                  />
                                ) : (
                                  <div className="h-32 w-full flex items-center justify-center bg-slate-100 text-slate-400 text-[11px] rounded">
                                    الصورة غير متوفرة محلياً
                                  </div>
                                )}
                                <figcaption className="mt-1.5 text-center space-y-0.5">
                                  {ph.caption?.trim() && (
                                    <div className="font-bold text-slate-900 text-[11px]">
                                      {ph.caption.trim()}
                                    </div>
                                  )}
                                  <div className="text-[10px] text-slate-500 font-num">
                                    {new Date(ph.takenAt).toLocaleString('ar-EG', {
                                      year: 'numeric',
                                      month: 'short',
                                      day: 'numeric',
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })}
                                  </div>
                                </figcaption>
                              </figure>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            </section>
          ))}

          {/* 4) FINAL APPROVAL & SIGNATURES PAGE */}
          <section className="report-page-break pt-6 border-t-2 border-dashed border-slate-300 print:border-t-0 print:pt-0 space-y-6">
            <h2 className="text-xl font-bold text-[#1F5347] text-center">
              صفحة الاعتماد والتوقيعات الرسمية
            </h2>

            <table className="w-full border-collapse text-sm break-inside-avoid">
              <thead>
                <tr className="bg-[#1F5347] text-white">
                  <th className="w-1/3 py-2.5 px-3 border border-slate-400 text-center">
                    إعداد المهندس الميداني
                  </th>
                  <th className="w-1/3 py-2.5 px-3 border border-slate-400 text-center">
                    مراجعة المكتب الفني / الدراسات
                  </th>
                  <th className="w-1/3 py-2.5 px-3 border border-slate-400 text-center">
                    اعتماد الإدارة
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="p-4 border border-slate-300 space-y-7 align-top">
                    <div>الاسم: {report.engineers || '........................'}</div>
                    <div>التوقيع: ........................</div>
                    <div className="font-num">التاريخ: {report.inspectionDate}</div>
                  </td>
                  <td className="p-4 border border-slate-300 space-y-7 align-top">
                    <div>الاسم: ........................</div>
                    <div>التوقيع: ........................</div>
                    <div>التاريخ: ..... / ..... / 202...</div>
                  </td>
                  <td className="p-4 border border-slate-300 space-y-7 align-top">
                    <div>الاسم: ........................</div>
                    <div>التوقيع والختم: .................</div>
                    <div>التاريخ: ..... / ..... / 202...</div>
                  </td>
                </tr>
              </tbody>
            </table>

            <p className="text-center text-xs text-slate-500 pt-10">
              {report.ownerSignature}
            </p>
          </section>
        </div>
      </div>
    </div>
  );
};
