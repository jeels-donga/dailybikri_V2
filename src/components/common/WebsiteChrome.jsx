import React, { useEffect, useRef, useState } from 'react';
import { LuArrowRight, LuCalendarCheck, LuChevronDown, LuMenu, LuX } from 'react-icons/lu';
import { useTranslation } from '../../context/LanguageContext';
import LanguageSwitcher from './LanguageSwitcher';
import { FEATURE_SUBMENU_ITEMS } from '../../utils/websiteFeatureCatalog';
import { SHOW_PUBLIC_PRICING_PAGE } from '../../../shared/subscriptionPlans';
import { apiClient, getApiData } from '../../utils/apiClient';

export const DEFAULT_APK_FALLBACK = {
  available: false,
  hasDirectApk: false,
  source: 'pending',
  appName: 'DailyBikri',
  version: '1.0.2',
  versionCode: 3,
  packageName: 'com.dailybikri.app',
  fileName: 'dailybikri-v1.0.2.apk',
  sizeBytes: null,
  sizeLabel: null,
  updatedAt: null,
  downloadUrl: null,
};

export default function WebsiteChrome({
  activePage = 'home',
  currentUser = null,
  apkInfo: apkInfoProp = null,
  onSelectHomeSection,
  onOpenFeatures,
  onOpenPricing,
  onOpenSupport,
  onBookDemo,
  onOpenLogin,
  onOpenApp,
  children,
}) {
  const { t } = useTranslation();
  const [fetchedApkInfo, setFetchedApkInfo] = useState(DEFAULT_APK_FALLBACK);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [featuresMenuOpen, setFeaturesMenuOpen] = useState(false);
  const [mobileFeaturesOpen, setMobileFeaturesOpen] = useState(false);
  const featuresMenuRef = useRef(null);
  const hoverCloseTimerRef = useRef(null);

  useEffect(() => {
    const handleOutside = (e) => {
      if (featuresMenuRef.current && !featuresMenuRef.current.contains(e.target)) {
        setFeaturesMenuOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') setFeaturesMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
      if (hoverCloseTimerRef.current) clearTimeout(hoverCloseTimerRef.current);
    };
  }, []);

  const openFeaturesDropdown = () => {
    if (hoverCloseTimerRef.current) clearTimeout(hoverCloseTimerRef.current);
    setFeaturesMenuOpen(true);
  };

  const scheduleCloseFeaturesDropdown = () => {
    if (hoverCloseTimerRef.current) clearTimeout(hoverCloseTimerRef.current);
    hoverCloseTimerRef.current = setTimeout(() => setFeaturesMenuOpen(false), 160);
  };

  useEffect(() => {
    if (apkInfoProp) return undefined;
    let cancelled = false;
    apiClient
      .get('/api/apk/latest')
      .then((res) => (res.ok ? getApiData(res) : null))
      .then((data) => {
        if (!cancelled && data?.success && data?.apk) {
          setFetchedApkInfo({ ...DEFAULT_APK_FALLBACK, ...data.apk });
        }
      })
      .catch(() => {
        // Keep fallback metadata gracefully if offline
      });
    return () => {
      cancelled = true;
    };
  }, [apkInfoProp]);

  const apkInfo = apkInfoProp || fetchedApkInfo;
  const hasDirectApk = Boolean(apkInfo?.hasDirectApk && apkInfo?.downloadUrl);
  const primaryApkHref = hasDirectApk ? apkInfo.downloadUrl : '/download';

  const handleSectionNav = (sectionId) => {
    setMobileMenuOpen(false);
    if (onSelectHomeSection) {
      onSelectHomeSection(sectionId);
    }
  };

  const handleSupportNav = () => {
    setMobileMenuOpen(false);
    if (onOpenSupport) {
      onOpenSupport();
    }
  };

  const handleFeaturesNav = (sectionId = null) => {
    setMobileMenuOpen(false);
    setFeaturesMenuOpen(false);
    if (onOpenFeatures) {
      onOpenFeatures(sectionId);
      return;
    }
    if (onSelectHomeSection) {
      onSelectHomeSection('features');
    }
  };

  const handleBookDemoNav = () => {
    setMobileMenuOpen(false);
    if (onBookDemo) {
      onBookDemo();
      return;
    }
    if (onOpenSupport) {
      onOpenSupport();
    }
  };

  const handlePricingNav = () => {
    setMobileMenuOpen(false);
    if (onOpenPricing) {
      onOpenPricing();
      return;
    }
    if (onSelectHomeSection) {
      onSelectHomeSection('pricing');
    }
  };

  const handleLogoClick = (e) => {
    e.preventDefault();
    setMobileMenuOpen(false);
    if (activePage === 'home') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (onSelectHomeSection) {
      onSelectHomeSection(null);
    }
  };

  const handlePrimaryAuthAction = (mode = 'signin') => {
    setMobileMenuOpen(false);
    if (currentUser && onOpenApp) {
      onOpenApp();
      return;
    }
    if (onOpenLogin) {
      onOpenLogin(mode);
    }
  };

  const apkLinkProps = hasDirectApk
    ? { download: apkInfo.fileName, onClick: () => setMobileMenuOpen(false) }
    : {
        onClick: (e) => {
          e.preventDefault();
          handleSectionNav('download');
        },
      };

  return (
    <div className="min-h-screen bg-[#f7f4ee] text-[#171c26] selection:bg-[#022159] selection:text-white flex flex-col">
      {/* Top Navigation */}
      <header className="sticky top-0 z-40 border-b border-[#022159]/10 bg-[#f7f4ee]/92 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <a
            href="/"
            onClick={handleLogoClick}
            className="flex items-center gap-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#022159] rounded-md"
          >
            <img
              src="/dailybikri-logo.svg"
              alt="DailyBikri"
              width={107}
              height={32}
              className="h-8 w-auto object-contain"
              fetchpriority="high"
              decoding="async"
            />
          </a>

          <nav aria-label={t('Primary navigation')} className="hidden md:flex items-center gap-5 text-[15px] text-[#4b5565] lg:gap-7">
            <div
              ref={featuresMenuRef}
              className="relative"
              onMouseEnter={openFeaturesDropdown}
              onMouseLeave={scheduleCloseFeaturesDropdown}
            >
              <div className="inline-flex items-center gap-1">
                <a
                  href="/features"
                  onClick={(e) => {
                    e.preventDefault();
                    handleFeaturesNav(null);
                  }}
                  aria-current={activePage === 'features' ? 'page' : undefined}
                  className={`transition-colors cursor-pointer ${
                    activePage === 'features'
                      ? 'font-medium text-[#022159] underline decoration-[#b84400] decoration-2 underline-offset-8'
                      : 'hover:text-[#171c26]'
                  }`}
                >
                  {t('Features')}
                </a>
                <button
                  type="button"
                  onClick={() => setFeaturesMenuOpen((prev) => !prev)}
                  aria-expanded={featuresMenuOpen}
                  aria-label={t('Toggle features sub-menu')}
                  className="p-0.5 text-[#4b5565] hover:text-[#022159] transition-colors cursor-pointer rounded"
                >
                  <LuChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-150 ${featuresMenuOpen ? 'rotate-180 text-[#022159]' : ''}`}
                    strokeWidth={1.75}
                  />
                </button>
              </div>

              {featuresMenuOpen && (
                <div className="fixed left-1/2 -translate-x-1/2 top-[66px] z-50 w-[min(94vw,860px)] rounded-2xl border border-[#022159]/15 bg-[#fdfbf7] shadow-[0_22px_50px_rgba(2,33,89,0.12)] p-5">
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-4 gap-y-2">
                    {FEATURE_SUBMENU_ITEMS.map((item) => {
                      const ItemIcon = item.icon;
                      return (
                        <a
                          key={item.id}
                          href={`/features#${item.moduleId}`}
                          onClick={(e) => {
                            e.preventDefault();
                            handleFeaturesNav(item.moduleId);
                          }}
                          className="group flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-[#efe9df]/70 transition-colors"
                        >
                          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#f7f4ee] border border-[#022159]/10 text-[#022159] group-hover:bg-[#022159] group-hover:text-white transition-colors">
                            <ItemIcon className="w-[16px] h-[16px]" strokeWidth={1.6} />
                          </span>
                          <span className="text-[12.5px] font-medium text-[#171c26] group-hover:text-[#022159] leading-tight truncate">
                            {t(item.label)}
                          </span>
                        </a>
                      );
                    })}
                  </div>
                  <div className="mt-4 pt-3 border-t border-[#022159]/10 flex items-center justify-between text-xs text-[#4b5565]">
                    <span>{t('Every module included in one connected DailyBikri store workspace.')}</span>
                    <button
                      type="button"
                      onClick={() => handleFeaturesNav(null)}
                      className="inline-flex items-center gap-1 font-semibold text-[#022159] hover:text-[#063380] cursor-pointer"
                    >
                      <span>{t('Explore all features')}</span>
                      <LuArrowRight className="w-3.5 h-3.5" strokeWidth={1.75} />
                    </button>
                  </div>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => handleSectionNav('download')}
              className="hover:text-[#171c26] transition-colors cursor-pointer"
            >
              {t('Android APK')}
            </button>
            {SHOW_PUBLIC_PRICING_PAGE && (
              <a
                href="/pricing"
                onClick={(e) => {
                  e.preventDefault();
                  handlePricingNav();
                }}
                aria-current={activePage === 'pricing' ? 'page' : undefined}
                className={`transition-colors cursor-pointer ${
                  activePage === 'pricing'
                    ? 'font-medium text-[#022159] underline decoration-[#b84400] decoration-2 underline-offset-8'
                    : 'hover:text-[#171c26]'
                }`}
              >
                {t('Pricing')}
              </a>
            )}
            <button
              type="button"
              onClick={() => handleSectionNav('faq')}
              className="hover:text-[#171c26] transition-colors cursor-pointer"
            >
              {t('FAQ')}
            </button>
            <a
              href="/support"
              onClick={(e) => {
                e.preventDefault();
                handleSupportNav();
              }}
              aria-current={activePage === 'support' ? 'page' : undefined}
              className={`transition-colors cursor-pointer ${
                activePage === 'support'
                  ? 'font-medium text-[#022159] underline decoration-[#b84400] decoration-2 underline-offset-8'
                  : 'hover:text-[#171c26]'
              }`}
            >
              {t('Support')}
            </a>
          </nav>

          <div className="hidden md:flex items-center gap-2 lg:gap-3">
            <LanguageSwitcher variant="dropdown" tone="website" />
            <button
              type="button"
              onClick={() => handlePrimaryAuthAction('signin')}
              className="text-[15px] font-medium text-[#4b5565] hover:text-[#171c26] transition-colors cursor-pointer px-2 py-1.5"
            >
              {currentUser ? t('Open POS') : t('Sign in')}
            </button>
            <a
              href="/support"
              onClick={(e) => {
                e.preventDefault();
                handleBookDemoNav();
              }}
              aria-label={t('Book Demo')}
              title={t('Book Demo')}
              className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-[#022159]/15 bg-[#fdfbf7] px-2.5 text-sm font-medium text-[#171c26] hover:bg-[#efe9df] active:scale-[0.98] transition-[background-color,transform] duration-150"
            >
              <LuCalendarCheck className="w-[18px] h-[18px] text-[#022159]" strokeWidth={1.5} />
              <span className="hidden lg:inline">{t('Book Demo')}</span>
            </a>
          </div>

          <div className="md:hidden flex items-center gap-2">
            <LanguageSwitcher variant="dropdown" tone="website" />
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label={mobileMenuOpen ? t('Close menu') : t('Open menu')}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#022159]/12 bg-[#fdfbf7] text-[#171c26] cursor-pointer"
            >
              {mobileMenuOpen ? <LuX className="w-[18px] h-[18px]" strokeWidth={1.5} /> : <LuMenu className="w-[18px] h-[18px]" strokeWidth={1.5} />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-[#022159]/10 bg-[#fdfbf7] px-4 py-4 space-y-3">
            <div className="flex flex-col space-y-1 text-sm text-[#4b5565]">
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <a
                    href="/features"
                    onClick={(e) => {
                      e.preventDefault();
                      handleFeaturesNav(null);
                    }}
                    className={`py-2 text-left cursor-pointer flex-1 ${
                      activePage === 'features' ? 'font-medium text-[#022159]' : 'hover:text-[#171c26]'
                    }`}
                  >
                    {t('Features')}
                  </a>
                  <button
                    type="button"
                    onClick={() => setMobileFeaturesOpen((prev) => !prev)}
                    aria-label={t('Toggle features sub-menu')}
                    className="p-2 text-[#4b5565] cursor-pointer"
                  >
                    <LuChevronDown
                      className={`w-4 h-4 transition-transform ${mobileFeaturesOpen ? 'rotate-180 text-[#022159]' : ''}`}
                    />
                  </button>
                </div>
                {mobileFeaturesOpen && (
                  <div className="grid grid-cols-2 gap-1.5 pb-2 pl-1">
                    {FEATURE_SUBMENU_ITEMS.map((item) => {
                      const ItemIcon = item.icon;
                      return (
                        <a
                          key={item.id}
                          href={`/features#${item.moduleId}`}
                          onClick={(e) => {
                            e.preventDefault();
                            handleFeaturesNav(item.moduleId);
                          }}
                          className="flex items-center gap-2 rounded-lg border border-[#022159]/10 bg-[#f7f4ee] px-2 py-1.5 text-[11.5px] font-medium text-[#171c26]"
                        >
                          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#efe9df]/70 text-[#022159]">
                            <ItemIcon className="w-3.5 h-3.5" strokeWidth={1.6} />
                          </span>
                          <span className="truncate">{t(item.label)}</span>
                        </a>
                      );
                    })}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => handleSectionNav('download')}
                className="py-2 text-left hover:text-[#171c26] cursor-pointer"
              >
                {t('Android APK')}
              </button>
              {SHOW_PUBLIC_PRICING_PAGE && (
                <a
                  href="/pricing"
                  onClick={(e) => {
                    e.preventDefault();
                    handlePricingNav();
                  }}
                  className={`py-2 text-left cursor-pointer ${
                    activePage === 'pricing' ? 'font-medium text-[#022159]' : 'hover:text-[#171c26]'
                  }`}
                >
                  {t('Pricing')}
                </a>
              )}
              <button
                type="button"
                onClick={() => handleSectionNav('faq')}
                className="py-2 text-left hover:text-[#171c26] cursor-pointer"
              >
                {t('FAQ')}
              </button>
              <a
                href="/support"
                onClick={(e) => {
                  e.preventDefault();
                  handleSupportNav();
                }}
                className={`py-2 text-left cursor-pointer ${
                  activePage === 'support' ? 'font-medium text-[#022159]' : 'hover:text-[#171c26]'
                }`}
              >
                {t('Support')}
              </a>
            </div>
            <div className="pt-2 border-t border-[#022159]/10 flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#6b7487]">{t('Language')}</span>
                <LanguageSwitcher variant="segmented" tone="website" />
              </div>
              <button
                type="button"
                onClick={handleBookDemoNav}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-[#022159]/15 bg-[#fdfbf7] px-4 text-sm font-medium text-[#171c26] cursor-pointer"
              >
                <LuCalendarCheck className="w-[18px] h-[18px]" strokeWidth={1.5} />
                <span>{t('Book Demo')}</span>
              </button>
              <button
                type="button"
                onClick={() => handlePrimaryAuthAction('signin')}
                className="inline-flex h-10 items-center justify-center rounded-lg border border-[#022159]/15 bg-[#f7f4ee] px-4 text-sm font-medium text-[#171c26] cursor-pointer"
              >
                {currentUser ? t('Open Web POS') : t('Sign in to Web POS')}
              </button>
            </div>
          </div>
        )}
      </header>

      <div className="flex-1">{children}</div>

      {/* Footer */}
      <footer className="border-t border-[#022159]/10 bg-[#efe9df]/60 py-10">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
          <div className="space-y-2">
            <img
              src="/dailybikri-logo.svg"
              alt="DailyBikri"
              width={94}
              height={28}
              className="h-7 w-auto object-contain"
              loading="lazy"
              decoding="async"
            />
            <p className="text-xs text-[#6b7487]">
              {t('Retail POS, GST Billing, Inventory & Digital Khata for Web and Android.')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs font-medium text-[#4b5565]">
            <a
              href="/features"
              onClick={(e) => {
                e.preventDefault();
                handleFeaturesNav();
              }}
              className={`hover:text-[#171c26] cursor-pointer ${
                activePage === 'features' ? 'text-[#022159] font-semibold' : ''
              }`}
            >
              {t('Features')}
            </a>
            <a
              href={primaryApkHref}
              {...apkLinkProps}
              className="hover:text-[#171c26]"
            >
              {t('Download APK')}
            </a>
            {SHOW_PUBLIC_PRICING_PAGE && (
              <a
                href="/pricing"
                onClick={(e) => {
                  e.preventDefault();
                  handlePricingNav();
                }}
                className={`hover:text-[#171c26] cursor-pointer ${
                  activePage === 'pricing' ? 'text-[#022159] font-semibold' : ''
                }`}
              >
                {t('Pricing')}
              </a>
            )}
            <a
              href="/support"
              onClick={(e) => {
                e.preventDefault();
                handleSupportNav();
              }}
              className={`hover:text-[#171c26] cursor-pointer ${
                activePage === 'support' ? 'text-[#022159] font-semibold' : ''
              }`}
            >
              {t('Support')}
            </a>
            <button
              type="button"
              onClick={() => handlePrimaryAuthAction('signin')}
              className="hover:text-[#171c26] cursor-pointer"
            >
              {currentUser ? t('Open Web POS') : t('Sign in')}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
