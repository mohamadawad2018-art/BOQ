import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

const OFFLINE_READY_STORAGE_KEY = 'boq_pwa_offline_ready_v1';
const INSTALL_BANNER_DISMISSED_KEY = 'boq_install_banner_dismissed_v1';

export function useOfflineReadyStatus(): boolean {
  const [offlineReady, setOfflineReady] = useState<boolean>(() => {
    try {
      if (typeof window !== 'undefined' && window.location.protocol === 'file:') {
        return true;
      }
      if (window.localStorage.getItem(OFFLINE_READY_STORAGE_KEY) === '1') return true;
      return Boolean(navigator.serviceWorker?.controller);
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const markReady = () => setOfflineReady(true);
    window.addEventListener('boq-offline-ready', markReady);
    navigator.serviceWorker?.ready
      ?.then((reg) => {
        if (reg.active) setOfflineReady(true);
      })
      .catch(() => {});
    return () => {
      window.removeEventListener('boq-offline-ready', markReady);
    };
  }, []);

  return offlineReady;
}

const InstallGuideModal: React.FC<{
  open: boolean;
  isIOS: boolean;
  onClose: () => void;
}> = ({ open, isIOS, onClose }) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-sm rounded-2xl bg-[#111827] border border-slate-700/80 p-6 shadow-2xl">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-base font-bold text-slate-100">
            {isIOS ? 'تثبيت التطبيق على iPhone / iPad' : 'تثبيت التطبيق على الموبايل (أوفلاين 100%)'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {isIOS ? (
          <ol className="mt-4 space-y-3 text-sm text-slate-300 leading-relaxed">
            <li className="flex items-start gap-2.5">
              <span className="font-num text-cyan-400 font-semibold">1.</span>
              <span>
                افتح التطبيق عبر متصفح <strong>Safari</strong> واضغط زر{' '}
                <strong>المشاركة</strong> <Share className="inline h-4 w-4 text-cyan-400 mx-0.5" />{' '}
                بالأسفل.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="font-num text-cyan-400 font-semibold">2.</span>
              <span>
                اختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong> ثم{' '}
                <strong>إضافة</strong>.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="font-num text-cyan-400 font-semibold">3.</span>
              <span>
                افتح الأيقونة من شاشتك — يعمل التطبيق ويصدر ملفات Excel محلياً بدون أي حاجة
                للإنترنت نهائياً.
              </span>
            </li>
          </ol>
        ) : (
          <ol className="mt-4 space-y-3 text-sm text-slate-300 leading-relaxed">
            <li className="flex items-start gap-2.5">
              <span className="font-num text-cyan-400 font-semibold">1.</span>
              <span>
                اضغط قائمة المتصفح <strong>⋮</strong> (أو <strong>≡</strong>) في أعلى الشاشة.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="font-num text-cyan-400 font-semibold">2.</span>
              <span>
                اختر <strong>تثبيت التطبيق (Install app)</strong> أو{' '}
                <strong>الإضافة إلى الشاشة الرئيسية (Add to Home screen)</strong>.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="font-num text-cyan-400 font-semibold">3.</span>
              <span>
                بعد التثبيت يعمل كتطبيق مستقل ويصدر ملفات Excel محلياً بدون إنترنت تماماً.
              </span>
            </li>
          </ol>
        )}

        <button
          type="button"
          onClick={onClose}
          className="mt-5 w-full min-h-[44px] rounded-xl bg-emerald-600 text-sm font-bold text-white hover:bg-emerald-500 transition-colors"
        >
          حسناً، فهمت
        </button>
      </div>
    </div>
  );
};

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (typeof window !== 'undefined' && window.location.protocol === 'file:') {
    return (
      <span className="inline-flex items-center gap-1.5 min-h-[38px] rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 text-xs font-semibold text-emerald-300 whitespace-nowrap">
        <CheckCircle2 className="h-3.5 w-3.5" />
        <span>نسخة ملف مستقل أوفلاين</span>
      </span>
    );
  }

  if (isInstalled) {
    return (
      <span className="inline-flex items-center gap-1.5 min-h-[38px] rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 text-xs font-semibold text-emerald-300 whitespace-nowrap">
        <CheckCircle2 className="h-3.5 w-3.5" />
        <span>مثبّت أوفلاين بالكامل</span>
      </span>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (isInstallable) {
            void install();
          } else {
            setShowGuide(true);
          }
        }}
        className="inline-flex items-center gap-2 min-h-[40px] rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-3.5 py-2 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/20 transition-colors whitespace-nowrap shrink-0"
      >
        {isInstallable ? <Download className="h-4 w-4" /> : <Smartphone className="h-4 w-4" />}
        <span>{isIOS ? 'تثبيت على iOS' : 'تثبيت التطبيق للموبايل'}</span>
      </button>

      <InstallGuideModal open={showGuide} isIOS={isIOS} onClose={() => setShowGuide(false)} />
    </>
  );
};

export const MobileOfflineInstallBanner: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const offlineReady = useOfflineReadyStatus();
  const [showGuide, setShowGuide] = useState(false);
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(INSTALL_BANNER_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });

  if (
    isInstalled ||
    dismissed ||
    (typeof window !== 'undefined' && window.location.protocol === 'file:')
  ) {
    return null;
  }

  const handleDismiss = () => {
    setDismissed(true);
    try {
      window.localStorage.setItem(INSTALL_BANNER_DISMISSED_KEY, '1');
    } catch {
      // ignore
    }
  };

  return (
    <>
      <section className="rounded-2xl bg-[#111827] border border-cyan-500/35 px-3.5 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cyan-500/15 border border-cyan-500/35 text-cyan-300">
            <Smartphone className="h-4 w-4" />
          </div>
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-bold text-slate-100">
                تطبيق أوفلاين بالكامل (بدون أي اتصال بالإنترنت)
              </span>
              {offlineReady && (
                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 border border-emerald-500/35 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" />
                  <span>جاهز أوفلاين 100%</span>
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-400 leading-snug">
              ثبّت التطبيق على شاشتك الرئيسية للعمل وتصدير ملفات Excel محلياً بدون أي وصول للإنترنت.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (isInstallable) {
                void install();
              } else {
                setShowGuide(true);
              }
            }}
            className="inline-flex items-center gap-1.5 min-h-[40px] rounded-xl bg-cyan-600 hover:bg-cyan-500 px-3.5 text-xs font-bold text-white transition-colors whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{isInstallable ? 'تثبيت الآن' : 'طريقة التثبيت'}</span>
          </button>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="إخفاء تنبيه التثبيت"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-800 bg-[#0b0f19] text-slate-400 hover:text-slate-200 transition-colors"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </section>

      <InstallGuideModal open={showGuide} isIOS={isIOS} onClose={() => setShowGuide(false)} />
    </>
  );
};

export const OfflineBanner: React.FC = () => {
  return null;
};
