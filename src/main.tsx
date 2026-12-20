import React, { Suspense, lazy } from 'react';
import ReactDOM from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import { I18nProvider } from './i18n/I18nContext';
import './index.css';

const App = lazy(() => import('./App').then((m) => ({ default: m.App })));
const LandingApp = lazy(() =>
  import('./landing/LandingApp').then((m) => ({ default: m.LandingApp }))
);

function shouldLaunchMobileApp(): boolean {
  if (Capacitor.isNativePlatform()) return true;
  if (typeof window === 'undefined') return true;

  const path = window.location.pathname.toLowerCase();
  if (path.startsWith('/web') || path.startsWith('/app')) return true;

  // Installed Standalone PWA opens directly into the Mobile App (never bounces to homepage)
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (isStandalone) return true;

  return false;
}

const isAppMode = shouldLaunchMobileApp();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Suspense fallback={<div className="min-h-screen bg-obsidian" />}>
      {isAppMode ? (
        <I18nProvider>
          <App />
        </I18nProvider>
      ) : (
        <LandingApp />
      )}
    </Suspense>
  </React.StrictMode>
);
