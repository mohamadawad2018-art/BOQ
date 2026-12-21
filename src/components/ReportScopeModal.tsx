import React, { useEffect, useState } from 'react';
import {
  Copy,
  FileText,
  Printer,
  Send,
  Share2,
  X,
} from 'lucide-react';
import type { Project, RehabType } from '../types/boq';
import type { ReportScope, ReportScopeKind } from '../services/technicalReportEngine';

export type ReportModalIntent = 'docx' | 'pdf' | 'share' | 'preview';

interface ReportScopeModalProps {
  open: boolean;
  project: Project | null;
  intent: ReportModalIntent;
  onClose: () => void;
  onConfirm: (params: {
    scope: ReportScope;
    rehabType: RehabType;
    engineers: string;
    channel?: 'native' | 'whatsapp' | 'telegram' | 'copy';
  }) => void;
  onUpdateProjectMeta?: (projectId: string, patch: { rehabType?: RehabType; engineers?: string }) => void;
}

export const ReportScopeModal: React.FC<ReportScopeModalProps> = ({
  open,
  project,
  intent,
  onClose,
  onConfirm,
  onUpdateProjectMeta,
}) => {
  const [scopeKind, setScopeKind] = useState<ReportScopeKind>('project');
  const [selectedBlockId, setSelectedBlockId] = useState<string>('');
  const [selectedFloorId, setSelectedFloorId] = useState<string>('');
  const [rehabType, setRehabType] = useState<RehabType>('partial');
  const [engineers, setEngineers] = useState<string>('');

  useEffect(() => {
    if (!open || !project) return;
    const firstBlock = project.blocks?.[0];
    setScopeKind('project');
    setSelectedBlockId(firstBlock?.id || '');
    setSelectedFloorId(firstBlock?.floors?.[0]?.id || '');
    setRehabType(project.rehabType || 'partial');
    setEngineers(project.engineers || '');
  }, [open, project]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || !project) return null;

  const currentBlock =
    project.blocks.find((b) => b.id === selectedBlockId) || project.blocks[0];
  const currentFloors = currentBlock?.floors || [];

  const resolveScope = (): ReportScope => {
    if (scopeKind === 'block' && currentBlock) {
      return { kind: 'block', blockId: currentBlock.id };
    }
    if (scopeKind === 'floor' && currentBlock) {
      const fl = currentFloors.find((f) => f.id === selectedFloorId) || currentFloors[0];
      return { kind: 'floor', blockId: currentBlock.id, floorId: fl?.id };
    }
    return { kind: 'project' };
  };

  const persistMetaAndRun = (channel?: 'native' | 'whatsapp' | 'telegram' | 'copy') => {
    if (onUpdateProjectMeta) {
      onUpdateProjectMeta(project.id, { rehabType, engineers: engineers.trim() });
    }
    onConfirm({
      scope: resolveScope(),
      rehabType,
      engineers: engineers.trim(),
      channel,
    });
  };

  const headingLabel =
    intent === 'docx'
      ? 'تصدير تقرير Word (.docx)'
      : intent === 'pdf'
      ? 'تصدير تقرير PDF / طباعة'
      : intent === 'share'
      ? 'مشاركة التقرير عبر واتساب / تليغرام'
      : 'معاينة تقرير الكشف الفني';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-sm"
      onClick={onClose}
      dir="rtl"
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-[#111827] border border-slate-700 p-5 shadow-2xl space-y-4 modal-scroll-safe"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-100">{headingLabel}</h3>
            <p className="text-xs text-slate-400 mt-0.5">{project.name || 'مشروع بدون اسم'}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 text-slate-300 hover:text-white"
            aria-label="إغلاق"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scope selector */}
        <div className="space-y-2">
          <div className="text-xs font-bold text-slate-300">نطاق التقرير:</div>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ['project', 'المشروع كامل'],
                ['block', 'بناء محدد'],
                ['floor', 'طابق محدد'],
              ] as Array<[ReportScopeKind, string]>
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setScopeKind(val)}
                className={`min-h-[40px] rounded-xl border text-xs font-bold transition-colors ${
                  scopeKind === val
                    ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-300'
                    : 'bg-[#0b0f19] border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {(scopeKind === 'block' || scopeKind === 'floor') && (
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-slate-300">اختر البناء</span>
            <select
              value={currentBlock?.id || ''}
              onChange={(e) => {
                const nextId = e.target.value;
                setSelectedBlockId(nextId);
                const nextBlock = project.blocks.find((b) => b.id === nextId);
                setSelectedFloorId(nextBlock?.floors?.[0]?.id || '');
              }}
              className="w-full min-h-[42px] rounded-xl bg-[#0b0f19] border border-slate-700 px-3 text-sm text-slate-100 outline-none focus:border-emerald-400"
            >
              {project.blocks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name || 'بناء بدون اسم'}
                </option>
              ))}
            </select>
          </label>
        )}

        {scopeKind === 'floor' && (
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-slate-300">اختر الطابق</span>
            <select
              value={selectedFloorId}
              onChange={(e) => setSelectedFloorId(e.target.value)}
              className="w-full min-h-[42px] rounded-xl bg-[#0b0f19] border border-slate-700 px-3 text-sm text-slate-100 outline-none focus:border-emerald-400"
            >
              {currentFloors.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name || 'طابق بدون اسم'}
                </option>
              ))}
            </select>
          </label>
        )}

        {/* Quick Report Metadata */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-800">
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-slate-300">نوع التأهيل</span>
            <select
              value={rehabType}
              onChange={(e) => setRehabType(e.target.value as RehabType)}
              className="w-full min-h-[40px] rounded-xl bg-[#0b0f19] border border-slate-700 px-3 text-xs font-semibold text-slate-100 outline-none focus:border-cyan-400"
            >
              <option value="partial">تأهيل جزئي</option>
              <option value="full">تأهيل كامل</option>
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-semibold text-slate-300">أسماء المهندسين</span>
            <input
              type="text"
              value={engineers}
              onChange={(e) => setEngineers(e.target.value)}
              placeholder="م. ... ، م. ..."
              className="w-full min-h-[40px] rounded-xl bg-[#0b0f19] border border-slate-700 px-3 text-xs text-slate-100 placeholder:text-slate-500 outline-none focus:border-cyan-400"
            />
          </label>
        </div>

        {/* Action Buttons */}
        {intent === 'share' ? (
          <div className="grid grid-cols-2 gap-2 pt-2">
            <button
              type="button"
              onClick={() => persistMetaAndRun('native')}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] rounded-xl bg-cyan-600 hover:bg-cyan-500 text-xs font-bold text-white"
            >
              <Share2 className="h-4 w-4" />
              <span>مشاركة ملف Word</span>
            </button>
            <button
              type="button"
              onClick={() => persistMetaAndRun('whatsapp')}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white"
            >
              <Send className="h-4 w-4" />
              <span>واتساب</span>
            </button>
            <button
              type="button"
              onClick={() => persistMetaAndRun('telegram')}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] rounded-xl bg-sky-600 hover:bg-sky-500 text-xs font-bold text-white"
            >
              <Send className="h-4 w-4" />
              <span>تليغرام</span>
            </button>
            <button
              type="button"
              onClick={() => persistMetaAndRun('copy')}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] rounded-xl border border-slate-700 bg-[#0b0f19] hover:border-slate-500 text-xs font-bold text-slate-200"
            >
              <Copy className="h-4 w-4" />
              <span>نسخ الملخص</span>
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-4 rounded-xl border border-slate-700 text-xs font-semibold text-slate-300 hover:bg-slate-800"
            >
              إلغاء
            </button>
            <button
              type="button"
              onClick={() => persistMetaAndRun()}
              className={`inline-flex items-center gap-2 min-h-[42px] px-5 rounded-xl text-xs font-bold text-white ${
                intent === 'docx'
                  ? 'bg-sky-600 hover:bg-sky-500'
                  : 'bg-emerald-600 hover:bg-emerald-500'
              }`}
            >
              {intent === 'docx' ? <FileText className="h-4 w-4" /> : <Printer className="h-4 w-4" />}
              <span>
                {intent === 'docx'
                  ? 'تصدير Word (.docx)'
                  : intent === 'pdf'
                  ? 'فتح وتصدير PDF'
                  : 'معاينة التقرير'}
              </span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
