import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, Building, Wrench } from 'lucide-react';
import { MechanicsState } from '../../types/mechanics';
import { calculateAllMechanics } from '../../utils/mechanicsCalculations';
import { exportMechanicsReportToExcel } from '../../services/mechanicsExcelService';
import { loadUiResumeState, updateUiResumeState } from '../../services/sessionResumeService';
import { MechanicsHvacTab } from './MechanicsHvacTab';
import { MechanicsVrfTab } from './MechanicsVrfTab';
import { MechanicsExhaustTab } from './MechanicsExhaustTab';
import { MechanicsVentilationTab } from './MechanicsVentilationTab';
import { MechanicsPlumbingTab } from './MechanicsPlumbingTab';
import { MechanicsPricingTab } from './MechanicsPricingTab';
import { MechanicsFinalTotalTab } from './MechanicsFinalTotalTab';
import { INPUT_CELL_CLASS, fmtUsd } from './mechanicsUiShared';

type MechanicsSubTab =
  | 'hvac'
  | 'vrf'
  | 'exhaust'
  | 'ventilation'
  | 'plumbing'
  | 'pricing'
  | 'final';

const SUB_TABS: { id: MechanicsSubTab; label: string }[] = [
  { id: 'hvac', label: 'التكييف' },
  { id: 'vrf', label: 'VRF' },
  { id: 'exhaust', label: 'مراوح الخلاءات' },
  { id: 'ventilation', label: 'التهوية' },
  { id: 'plumbing', label: 'الصحية' },
  { id: 'pricing', label: 'الأسعار' },
  { id: 'final', label: 'المجموع النهائي' },
];

interface Props {
  state: MechanicsState;
  ownerSignature?: string;
  onChangeState: (next: MechanicsState) => void;
  onNotify?: (message: string) => void;
}

export const MechanicsSection: React.FC<Props> = ({
  state,
  ownerSignature,
  onChangeState,
  onNotify,
}) => {
  const [subTab, setSubTab] = useState<MechanicsSubTab>(
    () => loadUiResumeState().mechanicsSubTab || 'hvac'
  );
  const [exportStatus, setExportStatus] = useState<'idle' | 'generating' | 'done'>('idle');
  const [exportError, setExportError] = useState<string | null>(null);

  useEffect(() => {
    updateUiResumeState({ mechanicsSubTab: subTab });
  }, [subTab]);

  const calc = useMemo(() => calculateAllMechanics(state), [state]);

  const handleExportExcel = async () => {
    setExportError(null);
    if (!calc.totals.hasAnyEnteredRows) {
      setExportError('لا توجد بيانات للتصدير');
      onNotify?.('لا توجد بيانات للتصدير');
      return;
    }

    try {
      setExportStatus('generating');
      await exportMechanicsReportToExcel(state, ownerSignature);
      setExportStatus('done');
      onNotify?.('تم إنشاء التقرير');
      window.setTimeout(() => {
        setExportStatus('idle');
      }, 3000);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر إنشاء تقرير Excel';
      setExportError(msg);
      setExportStatus('idle');
      onNotify?.(msg);
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Mechanics Header: Building Name, Inspection Date & Live Grand Total */}
      <section className="rounded-2xl bg-[#111827] border border-slate-800/90 p-4 sm:p-5 space-y-4 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-300">
              <Wrench className="h-5 w-5" />
            </span>
            <div>
              <h1 className="text-base sm:text-lg font-bold text-slate-100">قسم الميكانيك</h1>
              <p className="text-[11px] text-slate-400">
                حاسبة الكلفة التقديرية لأعمال التكييف والتهوية والصحية
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/35 px-4 py-2 text-left sm:text-right">
            <div className="text-[10px] text-emerald-300 font-semibold">الإجمالي النهائي الحالي</div>
            <div className="text-base sm:text-lg font-extrabold font-num text-emerald-300">
              {fmtUsd(calc.totals.grandTotalCost)}
            </div>
          </div>
        </div>

        {/* Building Name & Inspection Date */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-2 border-t border-slate-800/80">
          <div className="sm:col-span-7 space-y-1">
            <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
              <Building className="h-3.5 w-3.5 text-cyan-400" />
              <span>اسم البناء</span>
            </label>
            <input
              type="text"
              value={state.buildingName}
              onChange={(e) => onChangeState({ ...state, buildingName: e.target.value })}
              placeholder="أدخل اسم البناء أو المشروع الميكانيكي..."
              className={INPUT_CELL_CLASS}
            />
          </div>

          <div className="sm:col-span-5 space-y-1">
            <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
              <Calendar className="h-3.5 w-3.5 text-cyan-400" />
              <span>تاريخ الكشف</span>
            </label>
            <input
              type="date"
              value={state.inspectionDate}
              onChange={(e) => onChangeState({ ...state, inspectionDate: e.target.value })}
              className={`${INPUT_CELL_CLASS} font-num`}
            />
          </div>
        </div>

        {/* Exact 7 Sub-Tabs Navigation */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 pt-1">
          {SUB_TABS.map((tab, idx) => {
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`inline-flex items-center gap-1.5 min-h-[38px] rounded-xl px-3.5 py-1.5 text-xs font-bold whitespace-nowrap shrink-0 transition-all ${
                  active
                    ? 'bg-cyan-600 text-white shadow-[0_0_16px_-4px_rgba(6,182,212,0.7)]'
                    : 'bg-[#0b0f19] border border-slate-800 text-slate-300 hover:border-slate-600 hover:text-white'
                }`}
              >
                <span className="font-num opacity-75">{idx + 1})</span>
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Active Sub-Tab Body */}
      {subTab === 'hvac' && (
        <MechanicsHvacTab
          rows={state.hvacRows}
          calculatedRows={calc.hvac}
          totals={calc.totals}
          config={state.config}
          onChangeRows={(hvacRows) => onChangeState({ ...state, hvacRows })}
          onExportExcel={() => void handleExportExcel()}
          exportStatus={exportStatus}
          exportError={exportError}
        />
      )}

      {subTab === 'vrf' && (
        <MechanicsVrfTab
          rows={state.vrfRows}
          calculatedRows={calc.vrf}
          totals={calc.totals}
          config={state.config}
          onChangeRows={(vrfRows) => onChangeState({ ...state, vrfRows })}
          onExportExcel={() => void handleExportExcel()}
          exportStatus={exportStatus}
          exportError={exportError}
        />
      )}

      {subTab === 'exhaust' && (
        <MechanicsExhaustTab
          rows={state.exhaustRows}
          calculatedRows={calc.exhaust}
          totals={calc.totals}
          config={state.config}
          onChangeRows={(exhaustRows) => onChangeState({ ...state, exhaustRows })}
          onExportExcel={() => void handleExportExcel()}
          exportStatus={exportStatus}
          exportError={exportError}
        />
      )}

      {subTab === 'ventilation' && (
        <MechanicsVentilationTab
          rows={state.ventilationRows}
          calculatedRows={calc.ventilation}
          totals={calc.totals}
          config={state.config}
          onChangeRows={(ventilationRows) => onChangeState({ ...state, ventilationRows })}
          onExportExcel={() => void handleExportExcel()}
          exportStatus={exportStatus}
          exportError={exportError}
        />
      )}

      {subTab === 'plumbing' && (
        <MechanicsPlumbingTab
          rows={state.plumbingRows}
          calculatedRows={calc.plumbing}
          totals={calc.totals}
          config={state.config}
          onChangeRows={(plumbingRows) => onChangeState({ ...state, plumbingRows })}
          onExportExcel={() => void handleExportExcel()}
          exportStatus={exportStatus}
          exportError={exportError}
        />
      )}

      {subTab === 'pricing' && (
        <MechanicsPricingTab
          config={state.config}
          onChangeConfig={(config) => onChangeState({ ...state, config })}
          onExportExcel={() => void handleExportExcel()}
          exportStatus={exportStatus}
          exportError={exportError}
        />
      )}

      {subTab === 'final' && (
        <MechanicsFinalTotalTab
          state={state}
          totals={calc.totals}
          onExportExcel={() => void handleExportExcel()}
          exportStatus={exportStatus}
          exportError={exportError}
        />
      )}
    </div>
  );
};
