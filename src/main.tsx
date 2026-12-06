import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

const OFFLINE_READY_STORAGE_KEY = 'boq_pwa_offline_ready_v1';

// Silently request persistent browser storage so mobile browsers do not evict offline IndexedDB/PWA data
if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.persist === 'function') {
  navigator.storage.persist().catch(() => {
    // Ignore unsupported or denied storage persistence requests
  });
}

// Register offline-first Service Worker across both standalone mobile/shared builds and preview
if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  const safeUpdate = (registration: ServiceWorkerRegistration) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    registration.update().catch(() => {
      // Silently ignore offline/transient SW update failures
    });
  };

  try {
    registerSW({
      immediate: true,
      onOfflineReady() {
        try {
          window.localStorage.setItem(OFFLINE_READY_STORAGE_KEY, '1');
          window.dispatchEvent(new CustomEvent('boq-offline-ready'));
        } catch {
          // ignore storage errors
        }
      },
      onRegisterError() {
        // Silently ignore registration errors in restricted iframes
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
        safeUpdate(registration);
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            safeUpdate(registration);
          }
        });
        window.addEventListener('online', () => {
          safeUpdate(registration);
        });
        window.setInterval(() => {
          safeUpdate(registration);
        }, 120_000);
      },
    });
  } catch {
    // Never fail app boot if SW registration throws in restricted contexts
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
