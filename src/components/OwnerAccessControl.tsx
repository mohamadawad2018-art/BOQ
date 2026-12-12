import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Copyright,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  HardDrive,
  KeyRound,
  Lock,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Upload,
  UserCog,
  X,
} from 'lucide-react';
import {
  APP_OFFLINE_VERSION,
  AppAccessState,
  formatEngineerGreeting,
  getStoredDeviceUserName,
  MAX_DEVICE_USER_NAME_LENGTH,
  MAX_SIGNATURE_LENGTH,
  PasscodeVerificationResult,
  sanitizeDeviceUserName,
  saveAccessControlPolicy,
  saveStoredDeviceUserName,
  updateOwnUserProfile,
  verifyAccessPasscode,
  verifyOwnerPasscode,
} from '../services/firebaseService';
import { generateReadableAccessCode } from '../utils/passcodeCrypto';

interface PasswordsAdminViewProps {
  accessState: AppAccessState;
  onExportJSON: () => void;
  onTriggerImportJSON: () => void;
  onDownloadStandaloneTool: () => void;
  downloadingTool?: boolean;
  nextToolFilename?: string;
  onStatusChanged: (msg: string) => void;
  onSignedOut: () => void;
}

export const PasswordsAdminView: React.FC<PasswordsAdminViewProps> = ({
  accessState,
  onExportJSON,
  onTriggerImportJSON,
  onDownloadStandaloneTool,
  downloadingTool = false,
  nextToolFilename,
  onStatusChanged,
  onSignedOut,
}) => {
  const [busy, setBusy] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const [newMasterCode, setNewMasterCode] = useState('');
  const [showMasterCode, setShowMasterCode] = useState(true);
  const [lastSavedMasterCode, setLastSavedMasterCode] = useState<string | null>(null);
  const [copiedMaster, setCopiedMaster] = useState(false);

  const [newOwnerCode, setNewOwnerCode] = useState('');
  const [showOwnerCode, setShowOwnerCode] = useState(true);
  const [lastSavedOwnerCode, setLastSavedOwnerCode] = useState<string | null>(null);
  const [copiedOwnerCode, setCopiedOwnerCode] = useState(false);

  const [draftSignature, setDraftSignature] = useState(accessState.ownerSignature);

  useEffect(() => {
    setDraftSignature(accessState.ownerSignature);
  }, [accessState.ownerSignature]);

  const copyText = async (text: string, which: 'master' | 'owner') => {
    try {
      await navigator.clipboard.writeText(text);
      if (which === 'master') {
        setCopiedMaster(true);
        window.setTimeout(() => setCopiedMaster(false), 2000);
      } else {
        setCopiedOwnerCode(true);
        window.setTimeout(() => setCopiedOwnerCode(false), 2000);
      }
      onStatusChanged('تم النسخ إلى الحافظة');
    } catch {
      onStatusChanged('تعذر النسخ تلقائياً — انسخ النص يدوياً');
    }
  };

  const handleTogglePasscodeLock = async () => {
    const nextEnabled = !accessState.passcodeEnabled;
    if (nextEnabled && !accessState.passcodeHash) {
      setErrorText('عيّن كلمة سر دخول أولاً قبل تفعيل القفل.');
      return;
    }
    setBusy(true);
    setErrorText(null);
    try {
      await saveAccessControlPolicy(accessState, {
        passcodeEnabled: nextEnabled,
        bumpVersion: nextEnabled,
      });
      onStatusChanged(
        nextEnabled
          ? 'تم تفعيل قفل كلمة السر محلياً على هذا الجهاز'
          : 'تم تعطيل قفل كلمة السر — يفتح التطبيق مباشرة بدون رمز'
      );
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'تعذر تحديث إعداد القفل.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveMasterPasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newMasterCode.trim();
    if (trimmed.length < 4) {
      setErrorText('يجب أن تتكون كلمة السر من 4 أحرف أو أرقام على الأقل.');
      return;
    }
    setBusy(true);
    setErrorText(null);
    try {
      await saveAccessControlPolicy(accessState, {
        newMasterPasscode: trimmed,
        passcodeEnabled: true,
      });
      setLastSavedMasterCode(trimmed);
      setNewMasterCode('');
      onStatusChanged('تم حفظ كلمة سر الدخول المحلية بنجاح');
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'تعذر حفظ كلمة السر.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveOwnerPasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newOwnerCode.trim();
    if (trimmed.length < 4) {
      setErrorText('يجب أن يتكون رمز المالك السري من 4 أحرف أو أرقام على الأقل.');
      return;
    }
    setBusy(true);
    setErrorText(null);
    try {
      await saveAccessControlPolicy(accessState, {
        newOwnerPasscode: trimmed,
      });
      setLastSavedOwnerCode(trimmed);
      setNewOwnerCode('');
      onStatusChanged('تم تحديث رمز المالك السري بنجاح');
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'تعذر حفظ رمز المالك.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSignature = async () => {
    setBusy(true);
    setErrorText(null);
    try {
      await saveAccessControlPolicy(accessState, { ownerSignature: draftSignature });
      onStatusChanged('تم حفظ حقوق الملكية وتحديثها في جميع الشاشات وملفات Excel');
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'تعذر حفظ حقوق الملكية.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header Card */}
      <section className="rounded-2xl bg-[#111827] border border-emerald-500/35 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-400">
              <KeyRound className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold text-slate-100">
                إعدادات الأمان وحقوق الملكية (أوفلاين 100%)
              </h1>
              <p className="text-[11px] sm:text-xs text-slate-400">
                الإصدار المستقل{' '}
                <span className="font-num text-cyan-400 font-bold">v{APP_OFFLINE_VERSION}</span> —
                يعمل محلياً بالكامل بدون أي اتصال أو إرسال بيانات عبر الإنترنت
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              onSignedOut();
              onStatusChanged('تم إخفاء لوحة الإدارة');
            }}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl border border-slate-700 bg-[#0b0f19] text-xs font-semibold text-slate-300 hover:border-rose-500/40 hover:text-rose-300 transition-colors whitespace-nowrap"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>إخفاء اللوحة</span>
          </button>
        </div>

        {errorText && (
          <div className="rounded-xl bg-rose-500/10 border border-rose-500/40 px-3.5 py-2.5 text-xs text-rose-300 flex items-center justify-between gap-2">
            <span>{errorText}</span>
            <button
              type="button"
              onClick={() => setErrorText(null)}
              className="text-rose-400 hover:text-rose-200"
              aria-label="إغلاق التنبيه"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </section>

      {/* Local Passcode Controls */}
      <section className="rounded-2xl bg-[#111827] border border-slate-800 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cyan-500/15 border border-cyan-500/35 text-cyan-400">
              <Lock className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-100">
                قفل كلمة السر المحلي على الجهاز
              </h2>
              <p className="text-[11px] text-slate-400">
                يحفظ محلياً بتشفير PBKDF2-SHA256 ويعمل بدون إنترنت بالكامل
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={handleTogglePasscodeLock}
            className={`min-h-[40px] px-4 rounded-xl text-xs font-bold transition-colors whitespace-nowrap disabled:opacity-50 ${
              accessState.passcodeEnabled
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700'
            }`}
          >
            {accessState.passcodeEnabled ? 'قفل كلمة السر: مفعّل' : 'قفل كلمة السر: معطّل'}
          </button>
        </div>

        <form onSubmit={handleSaveMasterPasscode} className="space-y-2.5">
          <label className="text-xs font-semibold text-slate-300 block">
            تغيير كلمة سر الدخول العامة
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <input
                type={showMasterCode ? 'text' : 'password'}
                value={newMasterCode}
                onChange={(e) => setNewMasterCode(e.target.value)}
                placeholder="أدخل كلمة السر الجديدة (4 أحرف أو أرقام على الأقل)..."
                dir="ltr"
                className="font-num w-full min-h-[44px] rounded-xl bg-[#0b0f19] border border-slate-700/80 pl-10 pr-3.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-cyan-400/70 outline-none text-left"
              />
              <button
                type="button"
                onClick={() => setShowMasterCode((v) => !v)}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                aria-label="إظهار أو إخفاء كلمة السر"
              >
                {showMasterCode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>

            <button
              type="button"
              onClick={() => setNewMasterCode(generateReadableAccessCode())}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-xl border border-slate-700 bg-[#0b0f19] text-xs font-semibold text-slate-300 hover:border-cyan-500/40 hover:text-cyan-300 transition-colors whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>توليد</span>
            </button>

            <button
              type="submit"
              disabled={busy || newMasterCode.trim().length < 4}
              className="min-h-[44px] px-5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-xs sm:text-sm font-bold text-white transition-colors whitespace-nowrap disabled:opacity-50"
            >
              حفظ كلمة السر
            </button>
          </div>

          {lastSavedMasterCode && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-500/10 border border-emerald-500/35 px-3.5 py-2.5 text-xs">
              <span className="text-emerald-200">
                كلمة السر الجديدة المحفوظة:{' '}
                <strong className="font-num text-emerald-300 select-all" dir="ltr">
                  {lastSavedMasterCode}
                </strong>
              </span>
              <button
                type="button"
                onClick={() => copyText(lastSavedMasterCode, 'master')}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600/30 border border-emerald-400/40 px-2.5 py-1 text-[11px] font-bold text-emerald-200 hover:bg-emerald-600/45"
              >
                {copiedMaster ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                <span>{copiedMaster ? 'تم النسخ' : 'نسخ'}</span>
              </button>
            </div>
          )}
        </form>

        <div className="pt-4 border-t border-slate-800/80 space-y-2.5">
          <div>
            <h3 className="text-xs sm:text-sm font-bold text-amber-300 flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-amber-400" />
              <span>تغيير رمز المالك السري (يفتح هذه اللوحة محلياً)</span>
            </h3>
          </div>

          <form onSubmit={handleSaveOwnerPasscode} className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <input
                type={showOwnerCode ? 'text' : 'password'}
                value={newOwnerCode}
                onChange={(e) => setNewOwnerCode(e.target.value)}
                placeholder="رمز المالك السري الجديد (4 أحرف أو أرقام على الأقل)..."
                dir="ltr"
                className="font-num w-full min-h-[44px] rounded-xl bg-[#0b0f19] border border-slate-700/80 pl-10 pr-3.5 text-sm text-amber-200 placeholder:text-slate-600 focus:border-amber-400/70 outline-none text-left"
              />
              <button
                type="button"
                onClick={() => setShowOwnerCode((v) => !v)}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                aria-label="إظهار أو إخفاء رمز المالك"
              >
                {showOwnerCode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>

            <button
              type="submit"
              disabled={busy || newOwnerCode.trim().length < 4}
              className="min-h-[44px] px-5 rounded-xl bg-amber-600 hover:bg-amber-500 text-xs sm:text-sm font-bold text-white transition-colors whitespace-nowrap disabled:opacity-50"
            >
              حفظ رمز المالك الجديد
            </button>
          </form>

          {lastSavedOwnerCode && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-500/10 border border-amber-500/35 px-3.5 py-2.5 text-xs">
              <span className="text-amber-200">
                رمز المالك السري الجديد:{' '}
                <strong className="font-num text-amber-300 select-all" dir="ltr">
                  {lastSavedOwnerCode}
                </strong>
              </span>
              <button
                type="button"
                onClick={() => copyText(lastSavedOwnerCode, 'owner')}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-600/30 border border-amber-400/40 px-2.5 py-1 text-[11px] font-bold text-amber-200 hover:bg-amber-600/45"
              >
                {copiedOwnerCode ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                <span>{copiedOwnerCode ? 'تم النسخ' : 'نسخ'}</span>
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Copyright Signature */}
      <section className="rounded-2xl bg-[#111827] border border-slate-800 p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-100">
          <Copyright className="h-4 w-4 text-cyan-400" />
          <span>توقيع وحقوق الملكية (يظهر في الواجهة وملفات Excel)</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            maxLength={MAX_SIGNATURE_LENGTH}
            value={draftSignature}
            onChange={(e) => setDraftSignature(e.target.value)}
            className="flex-1 min-w-[220px] min-h-[42px] rounded-xl bg-[#0b0f19] border border-slate-700/80 px-3.5 text-sm text-slate-100 focus:border-cyan-400/70 outline-none"
          />
          <button
            type="button"
            disabled={busy}
            onClick={handleSaveSignature}
            className="min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white transition-colors whitespace-nowrap disabled:opacity-50"
          >
            حفظ الحقوق
          </button>
        </div>
      </section>

      {/* Offline File Distribution & Update Transfer Guide */}
      <section className="rounded-2xl bg-[#111827] border border-cyan-500/35 p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-cyan-300">
            <HardDrive className="h-4 w-4" />
            <span>إرسال النسخ المتتابعة وتحديث الأداة دون فقدان أي بيانات</span>
          </div>
          <span className="font-num text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
            v{APP_OFFLINE_VERSION} · أوفلاين 100%
          </span>
        </div>

        <p className="text-xs text-slate-300 leading-relaxed">
          في كل مرة تضغط زر التحميل بالأسفل، يأخذ الملف اسماً متتابعاً تلقائياً (مثل{' '}
          <span className="font-mono text-cyan-300" dir="ltr">
            {nextToolFilename || `BOQ-Offline-v${APP_OFFLINE_VERSION}-01.html`}
          </span>
          ) لتعرف رقم كل تحديث أرسلته. النسخة <strong className="text-white">#01</strong> تفتح عند
          الجميع كأول استخدام مع رسالة تعريف أول مرة، وكل نسخة تالية (
          <strong className="text-cyan-300">#02، #03...</strong>) تُظهر تلقائياً عند فتحها رسالة
          تعريف توضح خطوات الحفاظ على الملفات القديمة.
        </p>

        <div className="rounded-xl bg-[#0b0f19] border border-slate-800 p-3 space-y-2 text-xs text-slate-300 leading-relaxed">
          <div className="font-bold text-amber-300">كيف يحتفظ الشخص بملفاته عند استلام النسخة الجديدة؟</div>
          <ul className="space-y-1.5 list-disc list-inside text-slate-300">
            <li>
              <span className="font-semibold text-white">على اللابتوب والكمبيوتر:</span> عند فتح
              الملف الجديد في نفس المتصفح، تبقى كل مشاريعه وصوره السابقة{' '}
              <span className="font-semibold text-emerald-300">تلقائياً بدون أي خطوة إضافية</span>.
            </li>
            <li>
              <span className="font-semibold text-white">على الموبايل عبر تطبيق الشاشة الرئيسية:</span>{' '}
              من يثبّت التطبيق مرة واحدة عبر «تثبيت التطبيق للموبايل» يتحدّث تطبيقه تلقائياً مع
              الاحتفاظ بكل ملفاته.
            </li>
            <li>
              <span className="font-semibold text-white">عند إرسال ملف HTML على واتساب/تلغرام للموبايل:</span>{' '}
              تظهر للمستلم تلقائياً رسالة التحديث مع زر{' '}
              <span className="font-semibold text-cyan-300">«استعادة نسخة احتياطية (Restore)»</span>{' '}
              ليعيد جميع مشاريعه وصوره بضغطة واحدة من النسخة التي حفظها مسبقاً.
            </li>
          </ul>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            disabled={downloadingTool}
            onClick={onDownloadStandaloneTool}
            className="inline-flex items-center gap-1.5 min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 text-xs font-bold text-white transition-colors disabled:opacity-60"
          >
            <FileCode2 className="h-4 w-4" />
            <span>
              {downloadingTool
                ? 'جارٍ تجهيز الملف...'
                : `تحميل ${nextToolFilename || `BOQ-Offline-v${APP_OFFLINE_VERSION}-01.html`}`}
            </span>
          </button>
          <button
            type="button"
            onClick={onExportJSON}
            className="inline-flex items-center gap-1.5 min-h-[42px] rounded-xl bg-cyan-600 hover:bg-cyan-500 px-4 text-xs font-bold text-white transition-colors"
          >
            <Download className="h-4 w-4" />
            <span>تصدير نسخة احتياطية (Backup)</span>
          </button>
          <button
            type="button"
            onClick={onTriggerImportJSON}
            className="inline-flex items-center gap-1.5 min-h-[42px] rounded-xl border border-slate-700 bg-[#0b0f19] hover:border-cyan-500/40 px-4 text-xs font-bold text-slate-200 transition-colors"
          >
            <Upload className="h-4 w-4" />
            <span>استعادة نسخة احتياطية (Restore)</span>
          </button>
        </div>
      </section>
    </div>
  );
};

interface OwnerLoginModalProps {
  open: boolean;
  accessState: AppAccessState;
  onClose: () => void;
  onSuccess: () => void;
}

export const OwnerLoginModal: React.FC<OwnerLoginModalProps> = ({
  open,
  accessState,
  onClose,
  onSuccess,
}) => {
  const [ownerCode, setOwnerCode] = useState('');
  const [showCode, setShowCode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handlePasscodeLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ownerCode.trim()) {
      setError('أدخل رمز المالك أولاً.');
      return;
    }
    setLoading(true);
    setError(null);
    const ok = await verifyOwnerPasscode(ownerCode, accessState);
    setLoading(false);
    if (ok) {
      setOwnerCode('');
      onSuccess();
      onClose();
    } else {
      setError('رمز المالك غير صحيح.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-sm rounded-2xl bg-[#111827] border border-slate-700/80 p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-400">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-100">بوابة تحكم المالك</h3>
              <p className="text-xs text-slate-400">
                تفعيل لوحة «كلمات السر» وإعدادات الأمان أوفلاين
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            aria-label="إغلاق"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handlePasscodeLogin} className="space-y-3">
          <label className="text-xs font-semibold text-slate-300 block">
            رمز المالك السري (يعمل محلياً بدون إنترنت)
          </label>
          <div className="relative">
            <input
              type={showCode ? 'text' : 'password'}
              value={ownerCode}
              onChange={(e) => setOwnerCode(e.target.value)}
              placeholder="أدخل رمز المالك..."
              dir="ltr"
              className="font-num w-full min-h-[44px] rounded-xl bg-[#0b0f19] border border-slate-700/80 pl-10 pr-3.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-emerald-400/70 outline-none text-left"
            />
            <button
              type="button"
              onClick={() => setShowCode((v) => !v)}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
              aria-label="إظهار أو إخفاء الرمز"
            >
              {showCode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>

          {error && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 px-3.5 py-2.5 text-xs text-rose-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading || !ownerCode.trim()}
            className="w-full min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-sm font-bold text-white transition-colors disabled:opacity-50"
          >
            {loading ? 'جارٍ التحقق...' : 'دخول المالك بالرمز'}
          </button>
        </form>
      </div>
    </div>
  );
};

interface AppPasscodeGateProps {
  accessState: AppAccessState;
  revokedNotice?: string | null;
  onUnlocked: (result: PasscodeVerificationResult) => void;
  onOpenOwnerLogin: () => void;
}

export const AppPasscodeGate: React.FC<AppPasscodeGateProps> = ({
  accessState,
  revokedNotice,
  onUnlocked,
  onOpenOwnerLogin,
}) => {
  const [savedUserName, setSavedUserName] = useState<string>(() => getStoredDeviceUserName());
  const [showManualNameInput, setShowManualNameInput] = useState<boolean>(false);
  const [userNameInput, setUserNameInput] = useState('');
  const [code, setCode] = useState('');
  const [showCode, setShowCode] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(revokedNotice || null);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [cooldownUntil, setCooldownUntil] = useState<number>(0);
  const [secondsLeft, setSecondsLeft] = useState(0);

  useEffect(() => {
    if (revokedNotice) setError(revokedNotice);
  }, [revokedNotice]);

  useEffect(() => {
    if (cooldownUntil <= Date.now()) {
      setSecondsLeft(0);
      return;
    }
    const timer = window.setInterval(() => {
      const diff = Math.ceil((cooldownUntil - Date.now()) / 1000);
      if (diff <= 0) {
        setSecondsLeft(0);
        setCooldownUntil(0);
      } else {
        setSecondsLeft(diff);
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [cooldownUntil]);

  const greetingDisplayName = savedUserName;
  const shouldHideNameInput = Boolean(greetingDisplayName) && !showManualNameInput;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cooldownUntil > Date.now() || checking) return;
    if (!code.trim()) {
      setError('أدخل كلمة السر أولاً.');
      return;
    }

    const effectiveName = savedUserName || sanitizeDeviceUserName(userNameInput);

    setChecking(true);
    setError(null);
    try {
      const res = await verifyAccessPasscode(code, accessState, effectiveName);

      if (res.ok) {
        const finalName = sanitizeDeviceUserName(res.userName || effectiveName);
        if (res.mode !== 'owner' && !finalName) {
          setError('يُرجى كتابة اسمك للتسجيل لأول مرة على هذا الجهاز.');
          return;
        }
        if (finalName && finalName !== savedUserName) {
          saveStoredDeviceUserName(finalName);
          setSavedUserName(finalName);
        }
        setFailedAttempts(0);
        setCode('');
        onUnlocked({ ...res, userName: finalName });
      } else {
        const nextFails = failedAttempts + 1;
        setFailedAttempts(nextFails);
        if (nextFails >= 5) {
          setCooldownUntil(Date.now() + 30_000);
          setSecondsLeft(30);
          setFailedAttempts(0);
          setError('تم إدخال رمز خاطئ عدة مرات — يُرجى الانتظار 30 ثانية قبل المحاولة مجدداً.');
        } else if (!savedUserName && !effectiveName) {
          setError(
            `${res.error || 'كلمة السر غير صحيحة.'} (وتأكد من كتابة اسمك في الحقل أعلاه للدخول).`
          );
        } else {
          setError(res.error || 'كلمة السر غير صحيحة.');
        }
      }
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="min-h-dvh overflow-x-hidden bg-[#0b0f19] text-slate-100 flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md rounded-2xl bg-[#111827] border border-slate-800 p-6 sm:p-8 shadow-2xl space-y-6">
        <div className="text-center space-y-3">
          <div className="text-sm sm:text-base font-bold text-emerald-300 tracking-wide">
            بسم الله الرحمن الرحيم
          </div>
          <div className="mx-auto h-20 w-20 overflow-hidden rounded-2xl border border-amber-400/45 bg-[#0a311e] shadow-[0_0_28px_-6px_rgba(245,158,11,0.45)]">
            <img
              src="./logo.png"
              alt="شعار تطبيق حصر الكميات BOQ"
              className="h-full w-full object-cover"
            />
          </div>
          <div className="space-y-1">
            <h1 className="text-xl font-bold text-slate-100">حصر الكميات الهندسي — BOQ</h1>
            <p className="text-xs font-semibold text-cyan-400">{accessState.ownerSignature}</p>
          </div>
          {greetingDisplayName && !showManualNameInput && (
            <div className="rounded-xl bg-emerald-500/12 border border-emerald-500/40 px-3.5 py-2.5 space-y-1">
              <div className="text-sm font-bold text-emerald-300">
                {formatEngineerGreeting(greetingDisplayName)}
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowManualNameInput(true);
                  setUserNameInput(greetingDisplayName);
                }}
                className="text-[11px] underline font-semibold text-cyan-300 hover:text-cyan-200"
              >
                تغيير الاسم
              </button>
            </div>
          )}
          <p className="text-xs leading-relaxed text-slate-400">
            تطبيق حصر ميداني أوفلاين بالكامل (بدون أي اتصال بالإنترنت) — أدخل بياناتك للمتابعة.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {!shouldHideNameInput && (
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-300">
                اسم المهندس / صاحب الجهاز
              </label>
              <input
                type="text"
                maxLength={MAX_DEVICE_USER_NAME_LENGTH}
                value={userNameInput}
                onChange={(e) => setUserNameInput(e.target.value)}
                disabled={checking || secondsLeft > 0}
                autoFocus
                placeholder="مثلاً: فلان الفلاني"
                className="w-full min-h-[46px] rounded-xl bg-[#0b0f19] border border-slate-700/80 px-4 text-sm text-slate-100 placeholder:text-slate-600 focus:border-emerald-400/70 outline-none disabled:opacity-50"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300">كلمة السر</label>
            <div className="relative">
              <input
                type={showCode ? 'text' : 'password'}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                disabled={checking || secondsLeft > 0}
                autoFocus={shouldHideNameInput}
                placeholder="أدخل كلمة السر..."
                dir="ltr"
                className="font-num w-full min-h-[48px] rounded-xl bg-[#0b0f19] border border-slate-700/80 pl-11 pr-4 text-base text-slate-100 placeholder:text-slate-600 focus:border-emerald-400/70 outline-none text-left disabled:opacity-50"
              />
              <button
                type="button"
                onClick={() => setShowCode((v) => !v)}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                aria-label="إظهار أو إخفاء الرمز"
              >
                {showCode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 px-3.5 py-2.5 text-xs text-rose-300 leading-relaxed font-medium">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={checking || secondsLeft > 0 || !code.trim()}
            className="w-full min-h-[48px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-sm font-bold text-white shadow-[0_0_20px_-6px_rgba(16,185,129,0.7)] transition-colors disabled:opacity-50"
          >
            {checking
              ? 'جارٍ التحقق...'
              : secondsLeft > 0
              ? `انتظر ${secondsLeft} ثانية...`
              : 'فتح التطبيق'}
          </button>
        </form>

        <div className="pt-4 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <span className="font-num">الإصدار v{APP_OFFLINE_VERSION} · أوفلاين 100%</span>
          <button
            type="button"
            onClick={onOpenOwnerLogin}
            className="inline-flex items-center gap-1 font-semibold text-slate-400 hover:text-emerald-300 transition-colors"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>دخول المالك</span>
          </button>
        </div>
      </div>
    </div>
  );
};

interface UserProfileModalProps {
  open: boolean;
  accessState: AppAccessState;
  sessionMode?: 'owner' | 'global' | 'personal' | 'invite';
  currentUserName: string;
  onClose: () => void;
  onSuccess: (result: { savedName: string; passwordUpdated: boolean }) => void;
}

export const UserProfileModal: React.FC<UserProfileModalProps> = ({
  open,
  accessState,
  sessionMode,
  currentUserName,
  onClose,
  onSuccess,
}) => {
  const [nameInput, setNameInput] = useState(currentUserName);
  const [currentPasscode, setCurrentPasscode] = useState('');
  const [newPasscode, setNewPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setNameInput(currentUserName || getStoredDeviceUserName());
      setCurrentPasscode('');
      setNewPasscode('');
      setConfirmPasscode('');
      setError(null);
    }
  }, [open, currentUserName]);

  if (!open) return null;

  const isOwnerSession = sessionMode === 'owner';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanName = sanitizeDeviceUserName(nameInput);
    if (!isOwnerSession && !cleanName) {
      setError('يُرجى إدخال اسمك أولاً.');
      return;
    }

    const wantsPasswordChange =
      Boolean(newPasscode.trim()) || Boolean(confirmPasscode.trim());
    if (wantsPasswordChange) {
      if (isOwnerSession) {
        setError('لتغيير رمز المالك السري، استخدم تبويب «كلمات السر».');
        return;
      }
      if (!currentPasscode.trim()) {
        setError('أدخل كلمة السر الحالية أولاً لتغيير كلمة السر.');
        return;
      }
      if (newPasscode.trim().length < 4) {
        setError('يجب أن تتكون كلمة السر الجديدة من 4 أحرف أو أرقام على الأقل.');
        return;
      }
      if (newPasscode.trim() !== confirmPasscode.trim()) {
        setError('تأكيد كلمة السر الجديدة غير متطابق.');
        return;
      }
    }

    setSaving(true);
    try {
      const res = await updateOwnUserProfile({
        newName: cleanName,
        currentPasscode: wantsPasswordChange ? currentPasscode : undefined,
        newPasscode: wantsPasswordChange ? newPasscode : undefined,
        sessionMode,
        accessState,
      });
      setCurrentPasscode('');
      setNewPasscode('');
      setConfirmPasscode('');
      onSuccess(res);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ تعديلات الملف الشخصي.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-md rounded-2xl bg-[#111827] border border-slate-700/80 p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-cyan-500/15 border border-cyan-500/35 text-cyan-400">
              <UserCog className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-100">تعديل الملف الشخصي</h3>
              <p className="text-xs text-slate-400">
                تحديث الاسم وكلمة السر محلياً على هذا الجهاز (أوفلاين)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            aria-label="إغلاق"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-200 block">
              الاسم الشخصي (يظهر في شريط الترحيب)
            </label>
            <input
              type="text"
              maxLength={MAX_DEVICE_USER_NAME_LENGTH}
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="مثلاً: فلان الفلاني"
              className="w-full min-h-[44px] rounded-xl bg-[#0b0f19] border border-slate-700/80 px-3.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-emerald-400/70 outline-none"
            />
          </div>

          {!isOwnerSession ? (
            <div className="rounded-xl bg-[#0b0f19]/75 border border-slate-800 p-3.5 space-y-3">
              <div className="space-y-0.5">
                <div className="text-xs font-bold text-cyan-300 flex items-center gap-1.5">
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>تعديل كلمة السر على هذا الجهاز</span>
                </div>
                <p className="text-[11px] text-slate-400">
                  اترك الحقول التالية فارغة إذا أردت تعديل الاسم فقط.
                </p>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-300">كلمة السر الحالية</label>
                <div className="relative">
                  <input
                    type={showCurrent ? 'text' : 'password'}
                    value={currentPasscode}
                    onChange={(e) => setCurrentPasscode(e.target.value)}
                    placeholder="أدخل كلمة السر الحالية..."
                    dir="ltr"
                    className="font-num w-full min-h-[42px] rounded-xl bg-[#111827] border border-slate-700/80 pl-10 pr-3.5 text-sm text-slate-100 focus:border-cyan-400/70 outline-none text-left"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrent((v) => !v)}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                    aria-label="إظهار أو إخفاء كلمة السر الحالية"
                  >
                    {showCurrent ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-300">كلمة السر الجديدة</label>
                <div className="relative">
                  <input
                    type={showNew ? 'text' : 'password'}
                    value={newPasscode}
                    onChange={(e) => setNewPasscode(e.target.value)}
                    placeholder="4 أحرف أو أرقام على الأقل..."
                    dir="ltr"
                    className="font-num w-full min-h-[42px] rounded-xl bg-[#111827] border border-slate-700/80 pl-10 pr-3.5 text-sm text-emerald-300 focus:border-emerald-400/70 outline-none text-left"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNew((v) => !v)}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
                    aria-label="إظهار أو إخفاء كلمة السر الجديدة"
                  >
                    {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-300">
                  تأكيد كلمة السر الجديدة
                </label>
                <input
                  type={showNew ? 'text' : 'password'}
                  value={confirmPasscode}
                  onChange={(e) => setConfirmPasscode(e.target.value)}
                  placeholder="أعد كتابة كلمة السر الجديدة..."
                  dir="ltr"
                  className="font-num w-full min-h-[42px] rounded-xl bg-[#111827] border border-slate-700/80 px-3.5 text-sm text-emerald-300 focus:border-emerald-400/70 outline-none text-left"
                />
              </div>
            </div>
          ) : (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 px-3.5 py-2.5 text-xs text-amber-200 leading-relaxed">
              أنت مسجّل كمالك للبرنامج — يمكنك تحديث اسمك هنا، ولتعديل رمز المالك السري استخدم تبويب{' '}
              <strong>«كلمات السر»</strong>.
            </div>
          )}

          {error && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/35 px-3.5 py-2.5 text-xs text-rose-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="w-full min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-sm font-bold text-white transition-colors disabled:opacity-50"
          >
            {saving ? 'جارٍ الحفظ...' : 'حفظ التعديلات'}
          </button>
        </form>
      </div>
    </div>
  );
};
