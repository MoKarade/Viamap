import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {ErrorBoundary} from './components/ErrorBoundary.tsx';
import './index.css';

if (import.meta.env.DEV && typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker
    .getRegistrations()
    .then((regs) => {
      regs.forEach((reg) => {
        void reg.unregister();
      });
    })
    .catch(() => {});
  if ('caches' in window) {
    caches
      .keys()
      .then((keys) => {
        keys.forEach((key) => {
          void caches.delete(key);
        });
      })
      .catch(() => {});
  }
}

if (typeof window !== 'undefined') {
  (window as unknown as {__VIAMAP_MOUNTED__?: boolean}).__VIAMAP_MOUNTED__ = true;
  try {
    window.sessionStorage.removeItem('viamap_boot_retried');
  } catch {
    // Ignore restricted iframe storage
  }
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
