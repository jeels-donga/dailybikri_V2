import React, { createContext, useContext, useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { LuLoaderCircle } from 'react-icons/lu';
import { useTranslation } from './LanguageContext';
import { subscribeApiLoading } from '../utils/apiClient.js';

const LoadingContext = createContext({
  isLoading: false,
  activeRequests: 0,
  startLoading: () => {},
  stopLoading: () => {}
});

export const useLoading = () => useContext(LoadingContext);

export function LoadingProvider({ children }) {
  const { t } = useTranslation();
  const [activeRequests, setActiveRequests] = useState(0);
  const [progressVisible, setProgressVisible] = useState(false);
  const activeCountRef = useRef(0);
  const hideTimerRef = useRef(null);

  const startLoading = useCallback(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    activeCountRef.current += 1;
    setActiveRequests(activeCountRef.current);
    setProgressVisible(true);
  }, []);

  const stopLoading = useCallback(() => {
    activeCountRef.current = Math.max(0, activeCountRef.current - 1);
    setActiveRequests(activeCountRef.current);
    if (activeCountRef.current === 0) {
      hideTimerRef.current = setTimeout(() => {
        if (activeCountRef.current === 0) {
          setProgressVisible(false);
        }
      }, 400);
    }
  }, []);

  // Track all active Axios /api requests automatically
  useEffect(() => {
    const unsubscribe = subscribeApiLoading((delta) => {
      if (delta === 1) startLoading();
      else stopLoading();
    });

    return () => {
      unsubscribe();
      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current);
      }
    };
  }, [startLoading, stopLoading]);

  const contextValue = useMemo(() => ({
    isLoading: activeRequests > 0,
    activeRequests,
    startLoading,
    stopLoading
  }), [activeRequests, startLoading, stopLoading]);

  return (
    <LoadingContext.Provider value={contextValue}>
      {children}

      {/* Global Top Progress Bar */}
      {progressVisible && (
        <div 
          className="fixed top-0 left-0 right-0 z-[99999] h-[3px] overflow-hidden pointer-events-none"
          style={{ backgroundColor: 'var(--ezo-accent-soft)' }}
          role="progressbar"
          aria-label={t('Loading request')}
        >
          <div 
            className={`h-full w-full origin-left ${
              activeRequests > 0 ? 'animate-global-progress' : 'transition-transform duration-300 translate-x-0'
            }`}
            style={{
              backgroundColor: 'var(--ezo-accent)',
              boxShadow: '0 0 10px var(--ezo-accent-ring)'
            }}
          />
        </div>
      )}

      {/* Floating Status Indicator Pill */}
      {progressVisible && activeRequests > 0 && (
        <div className="fixed bottom-16 md:bottom-4 right-3 sm:right-4 z-[99999] pointer-events-none transition-all duration-300 animate-in fade-in slide-in-from-bottom-2">
          <div className="theme-accent px-3.5 py-1.5 text-xs font-medium rounded-full shadow-lg backdrop-blur-md border flex items-center gap-2">
            <LuLoaderCircle className="w-[18px] h-[18px] animate-spin" />
            <span>{t('Updating...')}</span>
            {activeRequests > 1 && (
              <span className="text-[10px] px-1.5 py-0.2 rounded-full font-mono bg-black/20">
                {activeRequests}
              </span>
            )}
          </div>
        </div>
      )}
    </LoadingContext.Provider>
  );
}
