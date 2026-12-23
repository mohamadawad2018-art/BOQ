import { Capacitor } from '@capacitor/core';
import { SpeechRecognition } from '@capacitor-community/speech-recognition';

const OFFLINE_HINT_SEEN_KEY = 'boq_voice_offline_hint_seen_v1';
const MIC_INTRO_ACCEPTED_KEY = 'boq_voice_mic_intro_accepted_v1';

export type MicPermissionStatus = 'granted' | 'denied' | 'prompt' | 'unknown';

interface WebSpeechRecognitionEvent {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

interface WebSpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onresult: ((ev: WebSpeechRecognitionEvent) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type WebSpeechRecognitionCtor = new () => WebSpeechRecognitionInstance;

function getWebSpeechCtor(): WebSpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: WebSpeechRecognitionCtor;
    webkitSpeechRecognition?: WebSpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function isNativeSpeechPlatform(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function hasOfflineHintBeenSeen(): boolean {
  try {
    return window.localStorage.getItem(OFFLINE_HINT_SEEN_KEY) === '1';
  } catch {
    return true;
  }
}

export function markOfflineHintSeen(): void {
  try {
    window.localStorage.setItem(OFFLINE_HINT_SEEN_KEY, '1');
  } catch {
    // ignore
  }
}

export function hasMicIntroBeenAccepted(): boolean {
  try {
    return window.localStorage.getItem(MIC_INTRO_ACCEPTED_KEY) === '1';
  } catch {
    return false;
  }
}

export function markMicIntroAccepted(): void {
  try {
    window.localStorage.setItem(MIC_INTRO_ACCEPTED_KEY, '1');
  } catch {
    // ignore
  }
}

export async function isSpeechRecognitionAvailable(): Promise<boolean> {
  if (isNativeSpeechPlatform()) {
    try {
      const res = await SpeechRecognition.available();
      return Boolean(res?.available);
    } catch {
      return false;
    }
  }
  return Boolean(getWebSpeechCtor());
}

export async function checkMicPermissionState(): Promise<MicPermissionStatus> {
  if (isNativeSpeechPlatform()) {
    try {
      const res = await SpeechRecognition.checkPermissions();
      const state = res?.speechRecognition;
      if (state === 'granted') return 'granted';
      if (state === 'denied') return 'denied';
      return 'prompt';
    } catch {
      return 'unknown';
    }
  }

  try {
    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      const res = await navigator.permissions.query({
        name: 'microphone' as PermissionName,
      });
      if (res.state === 'granted') return 'granted';
      if (res.state === 'denied') return 'denied';
      return 'prompt';
    }
  } catch {
    // Permissions API not supported for microphone in some browsers
  }

  return hasMicIntroBeenAccepted() ? 'granted' : 'prompt';
}

export async function requestMicPermission(): Promise<MicPermissionStatus> {
  if (isNativeSpeechPlatform()) {
    try {
      const res = await SpeechRecognition.requestPermissions();
      if (res?.speechRecognition === 'granted') {
        markMicIntroAccepted();
        return 'granted';
      }
      return 'denied';
    } catch {
      return 'denied';
    }
  }

  if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
      markMicIntroAccepted();
      return 'granted';
    } catch {
      return 'denied';
    }
  }

  markMicIntroAccepted();
  return getWebSpeechCtor() ? 'granted' : 'denied';
}

export interface DictationCallbacks {
  onPartial?: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (arabicMessage: string) => void;
  onStateChange?: (listening: boolean) => void;
}

export interface DictationSession {
  stop: () => Promise<void>;
}

function mapSpeechErrorArabic(rawError?: string): string {
  const err = (rawError || '').toLowerCase();
  if (err.includes('permission') || err.includes('not-allowed') || err.includes('denied')) {
    return 'الإدخال الصوتي معطّل حالياً حتى يتم منح إذن الميكروفون من إعدادات التطبيق.';
  }
  if (err.includes('network') || err.includes('offline') || err.includes('language')) {
    return 'تأكد من تحميل حزمة اللغة العربية أوفلاين من إعدادات أندرويد (إعدادات الصوت ← اللغات دون اتصال).';
  }
  if (err.includes('no-speech') || err.includes('no match') || err.includes('didn\'t understand')) {
    return 'لم يتم التقاط كلام واضح، يرجى التحدث بوضوح والمحاولة مرة أخرى.';
  }
  if (err.includes('audio-capture') || err.includes('no microphone')) {
    return 'لم يتم العثور على ميكروفون متاح على هذا الجهاز.';
  }
  return 'تعذر بدء التعرف الصوتي أوفلاين على هذا الجهاز. تأكد من تفعيل التعرف الصوتي العربي.';
}

export async function startArabicDictation(
  callbacks: DictationCallbacks
): Promise<DictationSession> {
  const preferredLang = 'ar-SA';

  if (isNativeSpeechPlatform()) {
    let stopped = false;
    let latestPartial = '';
    let finalized = false;

    const finalizeOnce = (text: string) => {
      if (finalized) return;
      finalized = true;
      callbacks.onStateChange?.(false);
      if (text.trim()) {
        callbacks.onFinal(text.trim());
      }
    };

    try {
      await SpeechRecognition.removeAllListeners();
    } catch {
      // ignore
    }

    const partialListener = await SpeechRecognition.addListener('partialResults', (data) => {
      if (stopped) return;
      const top = data?.matches?.[0]?.trim() || '';
      if (top) {
        latestPartial = top;
        callbacks.onPartial?.(top);
      }
    }).catch(() => null);

    const stateListener = await SpeechRecognition.addListener('listeningState', (data) => {
      if (data?.status === 'stopped') {
        callbacks.onStateChange?.(false);
        if (latestPartial && !finalized) {
          finalizeOnce(latestPartial);
        }
      } else if (data?.status === 'started') {
        callbacks.onStateChange?.(true);
      }
    }).catch(() => null);

    const cleanupListeners = async () => {
      try {
        await partialListener?.remove();
      } catch {
        // ignore
      }
      try {
        await stateListener?.remove();
      } catch {
        // ignore
      }
    };

    const runNativeStart = async () => {
      callbacks.onStateChange?.(true);
      try {
        const result = await SpeechRecognition.start({
          language: preferredLang,
          maxResults: 2,
          prompt: 'تحدث الآن لإضافة الملاحظة...',
          popup: false,
          partialResults: true,
        });
        const match = result?.matches?.[0]?.trim() || latestPartial;
        if (!stopped && match) {
          finalizeOnce(match);
        } else if (!stopped) {
          callbacks.onStateChange?.(false);
        }
      } catch (err) {
        if (!stopped) {
          if (latestPartial) {
            finalizeOnce(latestPartial);
          } else {
            callbacks.onStateChange?.(false);
            const msg = err instanceof Error ? err.message : String(err || '');
            callbacks.onError(mapSpeechErrorArabic(msg));
          }
        }
      } finally {
        await cleanupListeners();
      }
    };

    void runNativeStart();

    return {
      stop: async () => {
        if (stopped) return;
        stopped = true;
        try {
          await SpeechRecognition.stop();
        } catch {
          // ignore
        }
        await cleanupListeners();
        if (latestPartial && !finalized) {
          finalizeOnce(latestPartial);
        } else {
          callbacks.onStateChange?.(false);
        }
      },
    };
  }

  // Browser / Electron Web Speech API fallback
  const Ctor = getWebSpeechCtor();
  if (!Ctor) {
    callbacks.onStateChange?.(false);
    callbacks.onError('الإملاء الصوتي غير مدعوم في هذا المتصفح، يرجى استخدام تطبيق الأندرويد أو متصفح حديث.');
    return {
      stop: async () => {
        callbacks.onStateChange?.(false);
      },
    };
  }

  const recognition = new Ctor();
  recognition.lang = preferredLang;
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;

  let collectedFinal = '';
  let latestInterim = '';
  let manualStopped = false;
  let errorReported = false;

  recognition.onstart = () => {
    callbacks.onStateChange?.(true);
  };

  recognition.onresult = (event) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const res = event.results[i];
      const transcript = res[0]?.transcript || '';
      if (res.isFinal) {
        collectedFinal = `${collectedFinal} ${transcript}`.trim();
      } else {
        interim = `${interim} ${transcript}`.trim();
      }
    }
    latestInterim = interim;
    const preview = `${collectedFinal} ${interim}`.trim();
    if (preview) {
      callbacks.onPartial?.(preview);
    }
  };

  recognition.onerror = (ev) => {
    const code = ev?.error || '';
    if (code === 'aborted' && manualStopped) return;
    errorReported = true;
    callbacks.onStateChange?.(false);
    callbacks.onError(mapSpeechErrorArabic(code));
  };

  recognition.onend = () => {
    callbacks.onStateChange?.(false);
    if (!errorReported) {
      const finalOut = `${collectedFinal} ${latestInterim}`.trim();
      if (finalOut) {
        callbacks.onFinal(finalOut);
      }
    }
  };

  try {
    recognition.start();
  } catch (err) {
    callbacks.onStateChange?.(false);
    callbacks.onError(mapSpeechErrorArabic(err instanceof Error ? err.message : ''));
  }

  return {
    stop: async () => {
      manualStopped = true;
      try {
        recognition.stop();
      } catch {
        // ignore
      }
    },
  };
}
