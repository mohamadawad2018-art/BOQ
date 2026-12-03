import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

// Register offline-first Service Worker in production builds only (prevents dev-server iframe SW errors)
if (import.meta.env.PROD && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  let swReloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (swReloading) return;
    swReloading = true;
    window.location.reload();
  });

  const safeUpdate = (registration: ServiceWorkerRegistration) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    registration.update().catch(() => {
      // Silently ignore offline/transient SW update failures
    });
  };

  registerSW({
    immediate: true,
    onRegisterError() {
      // Silently ignore registration errors in restricted iframes
    },
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      safeUpdate(registration);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          safeUpdate(registration);
        }
      });
      window.setInterval(() => {
        safeUpdate(registration);
      }, 120_000);
    },
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
