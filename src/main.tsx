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

// Register offline-only Service Worker when opened over HTTP(S); skip cleanly for standalone file:// HTML builds
if (isHttpProtocol && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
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
