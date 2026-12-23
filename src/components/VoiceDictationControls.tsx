import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square, Wand2, X } from 'lucide-react';
import {
  appendDictatedText,
  applyEngineeringDictionary,
} from '../services/autoReplaceService';
import {
  checkMicPermissionState,
  type DictationSession,
  hasOfflineHintBeenSeen,
  markOfflineHintSeen,
  requestMicPermission,
  startArabicDictation,
} from '../services/voiceDictationService';

interface VoiceDictationControlsProps {
  value: string;
  onChange: (nextValue: string) => void;
  fieldLabel: string;
  onNotify?: (message: string) => void;
  size?: 'sm' | 'md';
}

export const VoiceDictationControls: React.FC<VoiceDictationControlsProps> = ({
  value,
  onChange,
  fieldLabel,
  onNotify,
  size = 'sm',
}) => {
  const [listening, setListening] = useState(false);
  const [requestingPermission, setRequestingPermission] = useState(false);
  const [partialText, setPartialText] = useState('');
  const [showOfflineTip, setShowOfflineTip] = useState(false);
  const [inlineToast, setInlineToast] = useState<string | null>(null);

  const sessionRef = useRef<DictationSession | null>(null);
  const valueRef = useRef(value);
  valueRef.current = value;

  const toastTimerRef = useRef<number | null>(null);

  const notify = (msg: string) => {
    if (onNotify) {
      onNotify(msg);
      return;
    }
    setInlineToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setInlineToast(null), 4500);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (sessionRef.current) {
        void sessionRef.current.stop();
        sessionRef.current = null;
      }
    };
  }, []);

  const beginListening = async () => {
    if (!hasOfflineHintBeenSeen()) {
      markOfflineHintSeen();
      setShowOfflineTip(true);
    }

    setPartialText('');
    const session = await startArabicDictation({
      onStateChange: (isListening) => {
        setListening(isListening);
        if (!isListening) setPartialText('');
      },
      onPartial: (text) => {
        setPartialText(text);
      },
      onFinal: (rawText) => {
        const { text: corrected, replacementsCount } = applyEngineeringDictionary(rawText);
        const nextVal = appendDictatedText(valueRef.current, corrected);
        onChange(nextVal);
        setPartialText('');
        if (replacementsCount > 0) {
          notify(`تم إضافة النص وتطبيق ${replacementsCount} تصحيح تلقائي`);
        } else {
          notify('تم تحويل الملاحظة الصوتية إلى نص');
        }
      },
      onError: (arabicMsg) => {
        setListening(false);
        setPartialText('');
        notify(arabicMsg);
      },
    });
    sessionRef.current = session;
  };

  const handleStop = async () => {
    const active = sessionRef.current;
    sessionRef.current = null;
    if (active) {
      await active.stop();
    }
    setListening(false);
    setPartialText('');
  };

  const handleMicClick = async () => {
    if (listening) {
      await handleStop();
      return;
    }
    if (requestingPermission) return;

    const perm = await checkMicPermissionState();
    if (perm === 'granted') {
      await beginListening();
      return;
    }

    // Automatically request microphone permission directly from the OS/browser on click
    setRequestingPermission(true);
    try {
      const result = await requestMicPermission();
      if (result === 'granted') {
        await beginListening();
      } else {
        notify(
          'تم رفض إذن الميكروفون. الإدخال الصوتي معطّل حتى يتم منح الإذن من إعدادات التطبيق.'
        );
      }
    } finally {
      setRequestingPermission(false);
    }
  };

  const handleManualAutoReplace = () => {
    if (!value.trim()) {
      notify('لا يوجد نص لتصحيحه حالياً');
      return;
    }
    const { text: corrected, replacementsCount } = applyEngineeringDictionary(value, {
      force: true,
    });
    if (replacementsCount > 0 && corrected !== value) {
      onChange(corrected);
      notify(`تم تطبيق ${replacementsCount} تصحيح إملائي وهندسي تلقائياً`);
    } else {
      notify('النص مضبوط ولا توجد أخطاء إملائية أو مصطلحات تحتاج تصحيحاً');
    }
  };

  const btnDim = size === 'md' ? 'h-10 w-10' : 'h-9 w-9';

  return (
    <div className="inline-flex flex-col items-end gap-1 shrink-0">
      <div className="inline-flex items-center gap-1.5">
        {listening && (
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/45 bg-rose-500/15 px-2 py-1 text-[11px] font-bold text-rose-300 animate-pulse whitespace-nowrap">
            <span className="h-2 w-2 rounded-full bg-rose-500" />
            <span>جاري الاستماع...</span>
          </span>
        )}

        <button
          type="button"
          onClick={handleManualAutoReplace}
          title="تصحيح تلقائي للإملاء والكلام العادي والمصطلحات الهندسية"
          aria-label={`تصحيح تلقائي للنص في ${fieldLabel}`}
          className={`flex ${btnDim} shrink-0 items-center justify-center rounded-xl border border-cyan-500/35 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20 hover:border-cyan-400 transition-colors`}
        >
          <Wand2 className="h-4 w-4" />
        </button>

        <button
          type="button"
          disabled={requestingPermission}
          onClick={() => void handleMicClick()}
          title={listening ? 'إيقاف الإملاء الصوتي' : 'إملاء صوتي بالعربية بدون إنترنت'}
          aria-label={
            listening
              ? `إيقاف الاستماع في ${fieldLabel}`
              : `إملاء صوتي في ${fieldLabel}`
          }
          className={`flex ${btnDim} shrink-0 items-center justify-center rounded-xl border transition-all disabled:opacity-60 ${
            listening
              ? 'border-rose-400 bg-rose-600 text-white shadow-[0_0_16px_-2px_rgba(244,63,94,0.85)] animate-pulse'
              : 'border-emerald-500/40 bg-emerald-500/12 text-emerald-300 hover:bg-emerald-500/22 hover:border-emerald-400'
          }`}
        >
          {listening ? (
            <Square className="h-3.5 w-3.5 fill-current" />
          ) : (
            <Mic className="h-4 w-4" />
          )}
        </button>
      </div>

      {listening && partialText && (
        <div
          dir="rtl"
          className="max-w-[260px] truncate rounded-lg border border-rose-500/30 bg-[#0b0f19]/95 px-2 py-0.5 text-[11px] text-rose-200"
        >
          {partialText}
        </div>
      )}

      {showOfflineTip && (
        <div
          dir="rtl"
          className="flex items-start gap-2 max-w-[300px] rounded-xl border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200"
        >
          <span className="leading-relaxed">
            لأفضل عمل أوفلاين: تأكد من تحميل حزمة اللغة العربية من إعدادات أندرويد ← اللغات دون اتصال.
          </span>
          <button
            type="button"
            onClick={() => setShowOfflineTip(false)}
            aria-label="إخفاء التنبيه"
            className="text-amber-300/80 hover:text-amber-100 shrink-0 mt-0.5"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {inlineToast && (
        <div
          dir="rtl"
          className="max-w-[280px] rounded-lg border border-slate-700 bg-[#0b0f19]/95 px-2.5 py-1 text-[11px] text-slate-200 shadow-lg"
        >
          {inlineToast}
        </div>
      )}
    </div>
  );
};
