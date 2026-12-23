import React, { useCallback, useEffect, useRef, useState } from 'react';
import { DraftingCompass, FileText, FileUp, FolderPlus, Percent, X } from 'lucide-react';
import type { ResumableMainTab } from '../services/sessionResumeService';

interface HomeLauncherViewProps {
  onSelectTab: (tab: Exclude<ResumableMainTab, 'home'>) => void;
  onOpenCalculator: () => void;
  onOpenTrash: () => void;
  onCreateNewProject: () => void;
  onImportProject: () => void;
}

interface LauncherCardConfig {
  id: string;
  title: string;
  description: string;
  accent: 'emerald' | 'cyan' | 'amber' | 'slate';
  icon?: React.ComponentType<{ className?: string }>;
  imageSrc?: string;
  onClick: () => void;
}

const LONG_PRESS_DURATION_MS = 1800;
const MOVE_CANCEL_THRESHOLD_PX = 10;

const ACCENT_CLASSES: Record<
  LauncherCardConfig['accent'],
  { border: string; iconBg: string; bar: string }
> = {
  emerald: {
    border:
      'border-emerald-500/35 hover:border-emerald-400/75 hover:shadow-[0_0_26px_-10px_rgba(16,185,129,0.5)]',
    iconBg: 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300',
    bar: 'bg-emerald-400',
  },
  cyan: {
    border:
      'border-cyan-500/35 hover:border-cyan-400/75 hover:shadow-[0_0_26px_-10px_rgba(6,182,212,0.5)]',
    iconBg: 'border-cyan-500/35 bg-cyan-500/15 text-cyan-300',
    bar: 'bg-cyan-400',
  },
  amber: {
    border:
      'border-amber-500/35 hover:border-amber-400/75 hover:shadow-[0_0_26px_-10px_rgba(245,158,11,0.45)]',
    iconBg: 'border-amber-500/35 bg-amber-500/15 text-amber-300',
    bar: 'bg-amber-400',
  },
  slate: {
    border:
      'border-slate-700/85 hover:border-slate-500 hover:shadow-[0_0_22px_-12px_rgba(148,163,184,0.35)]',
    iconBg: 'border-slate-700 bg-slate-800/80 text-slate-300',
    bar: 'bg-slate-400',
  },
};

export const HomeLauncherView: React.FC<HomeLauncherViewProps> = ({
  onSelectTab,
  onOpenCalculator,
  onOpenTrash,
  onCreateNewProject,
  onImportProject,
}) => {
  const [holdingCardId, setHoldingCardId] = useState<string | null>(null);
  const [holdFillActive, setHoldFillActive] = useState<boolean>(false);
  const [infoCard, setInfoCard] = useState<LauncherCardConfig | null>(null);

  const holdTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const startPointRef = useRef<{ x: number; y: number } | null>(null);
  const suppressClickIdRef = useRef<string | null>(null);

  const cards: LauncherCardConfig[] = [
    {
      id: 'survey',
      title: 'المسح الميداني',
      description:
        'إدارة الأبنية والطوابق والفراغات وحصر الكميات الميدانية وتعديل بنود الكشف لكل فراغ مع توثيق الصور.',
      accent: 'emerald',
      imageSrc: './survey-logo.png',
      onClick: () => onSelectTab('survey'),
    },
    {
      id: 'cad',
      title: 'دفتر الرسم (Mini-CAD)',
      description:
        'رسم مخططات الطوابق موقعياً بجدران وأعمدة مهشّرة وفتحات وأبعاد مع ترقيم تلقائي للفراغات، مطابقة الطوابق، وتصدير PNG و AutoCAD DXF أوفلاين.',
      accent: 'cyan',
      icon: DraftingCompass,
      onClick: () => onSelectTab('cad'),
    },
    {
      id: 'quick_measure',
      title: 'القياس الحر',
      description:
        'إدخال قياسات سريعة ومستقلة للبنود (مساحات، أطوال، حجوم، أعداد) وحسابها فوراً دون التقيد ببناء أو طابق.',
      accent: 'emerald',
      imageSrc: './quick-measure-logo.png',
      onClick: () => onSelectTab('quick_measure'),
    },
    {
      id: 'summary',
      title: 'ملخص الكميات',
      description:
        'عرض الجداول الإجمالية لكميات المشروع موزعة حسب البنود والأبنية مع الملاحظات والتفاصيل الهندسية.',
      accent: 'emerald',
      imageSrc: './summary-logo.png',
      onClick: () => onSelectTab('summary'),
    },
    {
      id: 'pricing',
      title: 'الأسعار الإفرادية',
      description:
        'تحديد الأسعار الإفرادية لبنود الكميات وحساب الكلفة الإجمالية للمشروع مع حفظ سجل تغيّر الأسعار.',
      accent: 'amber',
      imageSrc: './pricing-logo.png',
      onClick: () => onSelectTab('pricing'),
    },
    {
      id: 'wastage',
      title: 'إدارة نسب الهدر',
      description:
        'تحديد نسب الهدر المخصصة (%) لكل بند من بنود جدول الكميات والميكانيك أوفلاين مع خيار تفعيلها عند تصدير الإكسل.',
      accent: 'amber',
      icon: Percent,
      onClick: () => onSelectTab('wastage'),
    },
    {
      id: 'mechanics',
      title: 'قسم الميكانيك',
      description:
        'حساب وكميات وتسعير أنظمة التكييف والتهوية وسحب الهواء والتمديدات الصحية وتصدير جداولها.',
      accent: 'cyan',
      imageSrc: './mechanics-logo.png',
      onClick: () => onSelectTab('mechanics'),
    },
    {
      id: 'photos',
      title: 'سجل الصور',
      description:
        'استعراض وتنظيم صور التوثيق الميداني المرتبطة بالمشاريع والطوابق والفراغات مع إضافة التعليقات.',
      accent: 'cyan',
      imageSrc: './photos-logo.png',
      onClick: () => onSelectTab('photos'),
    },
    {
      id: 'reports',
      title: 'تقارير المشاريع',
      description:
        'معاينة وتصدير تقارير الكشف والتقييم الفني للإدارة بصيغة Word .docx و PDF مع الصور الموثّقة والمشاركة.',
      accent: 'cyan',
      icon: FileText,
      onClick: () => onSelectTab('reports'),
    },
    {
      id: 'registry',
      title: 'سجل المشاريع',
      description:
        'تصفح المشاريع المحفوظة والمؤرشفة والتبديل بينها أو استعراض تفاصيلها في أي وقت.',
      accent: 'cyan',
      imageSrc: './registry-logo.png',
      onClick: () => onSelectTab('registry'),
    },
    {
      id: 'calculator',
      title: 'الحاسبة',
      description:
        'آلة حاسبة متكاملة تضم وضع الحاسبة العادية ووضع الحاسبة العلمية مع سجل محفوظ للعمليات.',
      accent: 'emerald',
      imageSrc: './calculator-logo.png',
      onClick: onOpenCalculator,
    },
    {
      id: 'trash',
      title: 'المحذوفات',
      description:
        'سلة المحذوفات لاستعادة المشاريع أو الطوابق أو الفراغات المحذوفة أو حذفها نهائياً.',
      accent: 'slate',
      imageSrc: './trash-logo.png',
      onClick: onOpenTrash,
    },
  ];

  const clearHold = useCallback(() => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    startPointRef.current = null;
    setHoldingCardId(null);
    setHoldFillActive(false);
  }, []);

  useEffect(() => {
    return () => {
      clearHold();
    };
  }, [clearHold]);

  useEffect(() => {
    if (!infoCard) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setInfoCard(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [infoCard]);

  const handlePointerDown = (
    card: LauncherCardConfig,
    e: React.PointerEvent<HTMLButtonElement>
  ) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    clearHold();
    suppressClickIdRef.current = null;
    startPointRef.current = { x: e.clientX, y: e.clientY };
    setHoldingCardId(card.id);

    rafRef.current = window.requestAnimationFrame(() => {
      setHoldFillActive(true);
    });

    holdTimerRef.current = window.setTimeout(() => {
      suppressClickIdRef.current = card.id;
      setHoldingCardId(null);
      setHoldFillActive(false);
      holdTimerRef.current = null;
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try {
          navigator.vibrate(25);
        } catch {
          // ignore vibration errors
        }
      }
      setInfoCard(card);
    }, LONG_PRESS_DURATION_MS);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!startPointRef.current || holdTimerRef.current === null) return;
    const dx = Math.abs(e.clientX - startPointRef.current.x);
    const dy = Math.abs(e.clientY - startPointRef.current.y);
    if (dx > MOVE_CANCEL_THRESHOLD_PX || dy > MOVE_CANCEL_THRESHOLD_PX) {
      clearHold();
    }
  };

  const handleCardClick = (card: LauncherCardConfig) => {
    if (suppressClickIdRef.current === card.id) {
      suppressClickIdRef.current = null;
      return;
    }
    card.onClick();
  };

  const infoStyle = infoCard ? ACCENT_CLASSES[infoCard.accent] : null;
  const InfoIcon = infoCard?.icon;

  return (
    <section className="space-y-4">
      <div className="px-1 text-center space-y-3">
        <h1 className="text-base sm:text-lg font-bold text-slate-100">الأقسام الرئيسية</h1>

        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={onCreateNewProject}
            className="inline-flex flex-1 sm:flex-none min-w-[155px] items-center justify-center gap-2 min-h-[46px] rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 text-xs sm:text-sm font-bold text-white shadow-[0_0_20px_-8px_rgba(16,185,129,0.65)] transition-colors whitespace-nowrap"
          >
            <FolderPlus className="h-4 w-4 shrink-0" />
            <span>إنشاء مشروع جديد</span>
          </button>

          <button
            type="button"
            onClick={onImportProject}
            className="inline-flex flex-1 sm:flex-none min-w-[155px] items-center justify-center gap-2 min-h-[46px] rounded-xl border border-cyan-500/45 bg-cyan-500/12 hover:bg-cyan-500/20 px-4 text-xs sm:text-sm font-bold text-cyan-200 transition-colors whitespace-nowrap"
          >
            <FileUp className="h-4 w-4 shrink-0" />
            <span>توريد / استيراد مشروع (.boq)</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
        {cards.map((card) => {
          const Icon = card.icon;
          const style = ACCENT_CLASSES[card.accent];
          const isHolding = holdingCardId === card.id;
          return (
            <button
              key={card.id}
              type="button"
              onPointerDown={(e) => handlePointerDown(card, e)}
              onPointerMove={handlePointerMove}
              onPointerUp={clearHold}
              onPointerCancel={clearHold}
              onPointerLeave={clearHold}
              onContextMenu={(e) => e.preventDefault()}
              onClick={() => handleCardClick(card)}
              className={`group relative overflow-hidden select-none touch-manipulation flex flex-col items-center justify-center gap-3 rounded-2xl border bg-[#111827] px-3 py-5 sm:p-6 text-center transition-all active:scale-[0.98] ${style.border}`}
            >
              <span
                className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border transition-transform group-hover:scale-105 ${style.iconBg}`}
              >
                {card.imageSrc ? (
                  <img
                    src={card.imageSrc}
                    alt={card.title}
                    draggable={false}
                    className="h-10 w-10 object-contain pointer-events-none"
                  />
                ) : Icon ? (
                  <Icon className="h-7 w-7" />
                ) : null}
              </span>

              <div className="text-sm sm:text-base font-bold text-slate-100 group-hover:text-white leading-snug">
                {card.title}
              </div>

              {isHolding && (
                <span
                  aria-hidden="true"
                  className={`absolute bottom-0 right-0 h-1 ${style.bar} transition-[width] duration-[1800ms] ease-linear ${
                    holdFillActive ? 'w-full' : 'w-0'
                  }`}
                />
              )}
            </button>
          );
        })}
      </div>

      {infoCard && infoStyle && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setInfoCard(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={infoCard.title}
            className="modal-scroll-safe w-full max-w-sm rounded-2xl border border-slate-800 bg-[#111827] p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border ${infoStyle.iconBg}`}
                >
                  {infoCard.imageSrc ? (
                    <img
                      src={infoCard.imageSrc}
                      alt={infoCard.title}
                      className="h-9 w-9 object-contain"
                    />
                  ) : InfoIcon ? (
                    <InfoIcon className="h-6 w-6" />
                  ) : null}
                </span>
                <h2 className="text-base font-bold text-slate-100 truncate">
                  {infoCard.title}
                </h2>
              </div>

              <button
                type="button"
                onClick={() => setInfoCard(null)}
                aria-label="إغلاق"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-700 bg-[#0b0f19] text-slate-400 hover:text-slate-100 transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-sm text-slate-300 leading-relaxed">
              {infoCard.description}
            </p>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setInfoCard(null)}
                className="rounded-xl border border-slate-700 bg-[#0b0f19] px-4 py-2 text-xs sm:text-sm font-bold text-slate-300 hover:bg-slate-800 transition-colors"
              >
                إغلاق
              </button>
              <button
                type="button"
                onClick={() => {
                  const targetAction = infoCard.onClick;
                  setInfoCard(null);
                  targetAction();
                }}
                className="rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-xs sm:text-sm font-bold text-white transition-colors"
              >
                فتح القسم
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
