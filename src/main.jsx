import React, { useState, useEffect } from 'react';
import ReactDOM from 'react-dom/client';
import { HeroUIProvider } from '@heroui/system';
import { ToastContainer } from 'react-toastify';
import App from './App.jsx';
import { LoadingProvider } from './context/LoadingContext.jsx';
import { LanguageProvider, useTranslation } from './context/LanguageContext.jsx';
import { loadLanguage, loadStoredLanguage } from '../shared/i18n/index.js';
import { applyTheme, getBrandDefaultTheme, loadStoredTheme } from './utils/theme.js';
import { isPublicWebsitePath } from './utils/authRouting.js';
import { apiClient } from './utils/apiClient.js';
import 'react-toastify/dist/ReactToastify.css';
import './index.css';

// Synchronously initialize saved theme for active sessions; always use logo brand theme when logged out
const hasActiveSession =
  typeof window !== 'undefined' && Boolean(window.localStorage.getItem('ezo_token'));
applyTheme(
  hasActiveSession ? loadStoredTheme() : getBrandDefaultTheme(),
  { persistLocal: false }
);

const LazyClerkProvider = React.lazy(() => import('./ClerkProviderWrapper.jsx'));
const ENV_CLERK_KEY = (import.meta.env.VITE_CLERK_PUBLISHABLE_KEY || '').trim();
const CLERK_CONFIG_CACHE_KEY = 'ezo_clerk_config_cache';

function readCachedClerkConfig() {
  if (ENV_CLERK_KEY) return { resolved: true, publishableKey: ENV_CLERK_KEY };
  try {
    const raw = window.sessionStorage.getItem(CLERK_CONFIG_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        resolved: true,
        publishableKey: parsed?.clerkEnabled && parsed?.publishableKey ? String(parsed.publishableKey).trim() : '',
      };
    }
  } catch {
    // Ignore storage access errors
  }
  return { resolved: false, publishableKey: '' };
}

function RootApp() {
  const { t } = useTranslation();
  const initialConfig = readCachedClerkConfig();
  const [publishableKey, setPublishableKey] = useState(initialConfig.publishableKey);
  // Public pages do not need Clerk until the visitor opens login or has a saved session.
  const hasStoredToken = Boolean(window.localStorage.getItem('ezo_token'));
  const deferClerkOnPublicPage = isPublicWebsitePath(window.location.pathname) && !hasStoredToken;
  const [resolvingConfig, setResolvingConfig] = useState(
    !initialConfig.resolved && !deferClerkOnPublicPage
  );

  useEffect(() => {
    if (ENV_CLERK_KEY || deferClerkOnPublicPage) return undefined;

    let cancelled = false;
    apiClient
      .get('/api/auth/config')
      .then((res) => (res.ok ? res.data : null))
      .then((data) => {
        if (cancelled) return;
        const nextKey = data?.clerkEnabled && data?.publishableKey ? String(data.publishableKey).trim() : '';
        try {
          window.sessionStorage.setItem(
            CLERK_CONFIG_CACHE_KEY,
            JSON.stringify({ clerkEnabled: Boolean(nextKey), publishableKey: nextKey })
          );
        } catch {
          // Ignore storage quota errors
        }
        setPublishableKey(nextKey);
      })
      .catch(() => {
        // Fallback cleanly to Staff/Local mode if config endpoint is unreachable
      })
      .finally(() => {
        if (!cancelled) setResolvingConfig(false);
      });

    return () => {
      cancelled = true;
    };
  }, [deferClerkOnPublicPage]);

  if (resolvingConfig) {
    return (
      <div className="min-h-screen bg-gray-100/70 flex flex-col items-center justify-center text-gray-500 gap-3">
        <div className="w-8 h-8 border-4 border-gray-900 border-t-transparent rounded-full animate-spin"></div>
        <p className="text-xs font-semibold">{t('Initializing DailyBikri...')}</p>
      </div>
    );
  }

  if (publishableKey && !deferClerkOnPublicPage) {
    return (
      <React.Suspense
        fallback={
          <div className="min-h-screen bg-gray-100/70 flex flex-col items-center justify-center text-gray-500 gap-3">
            <div className="w-8 h-8 border-4 border-gray-900 border-t-transparent rounded-full animate-spin"></div>
            <p className="text-xs font-semibold">{t('Initializing DailyBikri...')}</p>
          </div>
        }
      >
        <LazyClerkProvider
          publishableKey={publishableKey}
          afterSignOutUrl="/login"
          appearance={{
            variables: {
              fontFamily: "'Roboto', sans-serif",
              fontFamilyButtons: "'Roboto', sans-serif",
              fontFamilyMono: "'Roboto', sans-serif"
            },
            layout: {
              unsafe_disableDevelopmentModeWarnings: true
            }
          }}
        >
          <LoadingProvider>
            <App clerkEnabled={true} />
          </LoadingProvider>
        </LazyClerkProvider>
      </React.Suspense>
    );
  }

  return (
    <LoadingProvider>
      <App clerkEnabled={false} clerkDeferred={deferClerkOnPublicPage} />
    </LoadingProvider>
  );
}

function renderApp() {
  ReactDOM.createRoot(document.getElementById('root')).render(
    <React.StrictMode>
      <HeroUIProvider>
        <LanguageProvider>
          <RootApp />
          <ToastContainer position="bottom-right" newestOnTop />
        </LanguageProvider>
      </HeroUIProvider>
    </React.StrictMode>
  );
}

// Wait for the saved language dictionary before the first render so a Hindi or
// Gujarati user does not see English text flash. English needs no extra file.
const initialLanguage = loadStoredLanguage();
if (initialLanguage === 'en') {
  renderApp();
} else {
  loadLanguage(initialLanguage)
    .catch(() => {})
    .finally(renderApp);
}
