import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

const OFFLINE_READY_STORAGE_KEY = 'boq_pwa_offline_ready_v1';

// Silently request persistent browser storage so mobile browsers do not evict offline IndexedDB/PWA data
if (
  typeof navigator !== 'undefined' &&
  navigator.storage &&
  typeof navigator.storage.persist === 'function'
) {
  navigator.storage.persist().catch(() => {
    // Ignore unsupported or denied storage persistence requests
  });
}

// Configure native Capacitor StatusBar defensively if present (prevents overlap with top header)
if (typeof window !== 'undefined') {
  try {
    const cap = (
      window as unknown as {
        Capacitor?: {
          isNativePlatform?: () => boolean;
          Plugins?: {
            StatusBar?: {
              setOverlaysWebView?: (opts: { overlay: boolean }) => Promise<void> | void;
              setStyle?: (opts: { style: string }) => Promise<void> | void;
              setBackgroundColor?: (opts: { color: string }) => Promise<void> | void;
            };
          };
        };
      }
    ).Capacitor;
    const statusBar = cap?.Plugins?.StatusBar;
    if (cap?.isNativePlatform?.() && statusBar) {
      Promise.resolve(statusBar.setOverlaysWebView?.({ overlay: false })).catch(() => {});
      Promise.resolve(statusBar.setStyle?.({ style: 'DARK' })).catch(() => {});
      Promise.resolve(statusBar.setBackgroundColor?.({ color: '#0B1622' })).catch(() => {});
    }
  } catch {
    // Native insets in MainActivity.java act as fallback when plugin is absent
  }
}

const isHttpProtocol =
  typeof window !== 'undefined' &&
  (window.location.protocol === 'http:' || window.location.protocol === 'https:');

// Register offline-only Service Worker in production over HTTP(S); skip for DEV preview and file:// builds
// Native APK: files ship inside the app, so remove any old Service Worker and its cached files
const isNativeApp =
  typeof window !== 'undefined' &&
  (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.() === true;

if (isNativeApp && 'serviceWorker' in navigator) {
  navigator.serviceWorker
    .getRegistrations()
    .then((regs) => Promise.all(regs.map((r) => r.unregister())))
    .catch(() => {});
  if ('caches' in window) {
    caches
      .keys()
      .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
      .catch(() => {});
  }
} else if (isHttpProtocol && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  if (import.meta.env.DEV) {
    // Silently remove any leftover dev-sw.js from earlier sessions so it never intercepts or reloads mid-draw
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => {
        for (const reg of regs) {
          const url = reg.active?.scriptURL || reg.waiting?.scriptURL || reg.installing?.scriptURL || '';
          if (url.includes('dev-sw')) {
            void reg.unregister();
          }
        }
      })
      .catch(() => {
        // Ignore in restricted contexts
      });
  } else {
    try {
      const updateSW = registerSW({
        immediate: true,
        onNeedRefresh() {
          try {
            window.dispatchEvent(new CustomEvent('boq-sw-update-available'));
          } catch {
            // ignore
          }
        },
        onOfflineReady() {
          try {
            window.localStorage.setItem(OFFLINE_READY_STORAGE_KEY, '1');
            window.dispatchEvent(new CustomEvent('boq-offline-ready'));
          } catch {
            // ignore storage errors
          }
        },
        onRegisterError() {
          // Silently ignore registration errors in restricted or standalone contexts
        },
        onRegisteredSW(_swUrl, registration) {
          if (!registration) return;
          if (registration.waiting) {
            try {
              window.dispatchEvent(new CustomEvent('boq-sw-update-available'));
            } catch {
              // ignore
            }
          }
          if (registration.active) {
            try {
              window.localStorage.setItem(OFFLINE_READY_STORAGE_KEY, '1');
              window.dispatchEvent(new CustomEvent('boq-offline-ready'));
            } catch {
              // ignore
            }
          }
          const checkUpdate = () => {
            registration.update().catch(() => {
              // Ignore offline check failures
            });
          };
          checkUpdate();
          document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') {
              checkUpdate();
            }
          });
        },
      });
      window.addEventListener('boq-apply-sw-update', () => {
        void updateSW(true);
      });
    } catch {
      // Never fail app boot if SW registration throws in restricted contexts
    }
  }
} else if (typeof window !== 'undefined') {
  try {
    window.localStorage.setItem(OFFLINE_READY_STORAGE_KEY, '1');
  } catch {
    // ignore storage errors
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
