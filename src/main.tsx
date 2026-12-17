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

const isHttpProtocol =
  typeof window !== 'undefined' &&
  (window.location.protocol === 'http:' || window.location.protocol === 'https:');

// Register offline-only Service Worker in production over HTTP(S); skip for DEV preview and file:// builds
if (isHttpProtocol && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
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
      registerSW({
        immediate: true,
        onNeedRefresh() {
          // Intentionally never auto-reload while the user may be drawing; the update activates on next launch.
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
          if (registration.active) {
            try {
              window.localStorage.setItem(OFFLINE_READY_STORAGE_KEY, '1');
              window.dispatchEvent(new CustomEvent('boq-offline-ready'));
            } catch {
              // ignore
            }
          }
        },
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
