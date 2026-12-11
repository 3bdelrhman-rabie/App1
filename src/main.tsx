import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

const isNativeOrDesktopRuntime =
  typeof window !== 'undefined' &&
  (Boolean(window.repairShopDesktop) ||
    Boolean(window.__TAURI_INTERNALS__ || window.__TAURI__) ||
    (typeof navigator !== 'undefined' && /Electron/i.test(navigator.userAgent)) ||
    Boolean(window.Capacitor?.isNativePlatform?.()));

if (typeof window !== 'undefined' && (import.meta.env.DEV || isNativeOrDesktopRuntime)) {
  if ('serviceWorker' in navigator) {
    void navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .catch(() => {});
  }
  if ('caches' in window) {
    void caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('workbox-') || k.startsWith('vite-'))
            .map((k) => caches.delete(k))
        )
      )
      .catch(() => {});
  }
} else if (
  typeof window !== 'undefined' &&
  import.meta.env.PROD &&
  !isNativeOrDesktopRuntime &&
  'serviceWorker' in navigator
) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

createRoot(document.getElementById('root')!).render(<App />);
