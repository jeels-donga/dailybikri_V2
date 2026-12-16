import React, { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  LuArrowRight,
  LuBarcode,
  LuBookOpen,
  LuCalculator,
  LuDownload,
  LuLandmark,
  LuPrinter,
  LuQrCode,
  LuShieldCheck,
  LuSmartphone,
  LuTruck
} from 'react-icons/lu';
import {
  SHOW_PUBLIC_PRICING_PAGE,
  TRIAL_DAYS
} from '../../shared/subscriptionPlans';
import { useTranslation } from '../context/LanguageContext';
import WebsiteChrome, { DEFAULT_APK_FALLBACK } from './common/WebsiteChrome';
import PricingPlansGrid from './common/PricingPlansGrid';
import SupportedIndustriesSection from './common/SupportedIndustriesSection';
import { Skeleton } from './common/Skeleton';
import { apiClient, getApiData } from '../utils/apiClient';

const HERO_SAMPLE_ITEMS = [
  { name: 'India Gate Basmati 5kg', hsn: '1006', qty: 1, rate: 580, gst: 5 },
  { name: 'Fortune Sunlite Oil 1L', hsn: '1512', qty: 2, rate: 165, gst: 5 },
  { name: 'Amul Butter 500g', hsn: '0405', qty: 1, rate: 285, gst: 12 },
  { name: 'Tata Salt 1kg', hsn: '2501', qty: 2, rate: 28, gst: 0 },
];

const HERO_PAYMENT_MODES = [
  { id: 'upi', label: 'UPI QR', status: 'Paid via NPCI UPI' },
  { id: 'cash', label: 'Cash', status: 'Cash received at counter' },
  { id: 'udhaar', label: 'Udhaar', status: 'Posted to customer Khata' },
];

const SECONDARY_MODULES = [
  {
    icon: LuBarcode,
    title: 'Inventory & Barcode Studio',
    description: 'Track stock levels in real time, set low-stock refill thresholds, import products via Excel, and print custom barcode labels.',
  },
  {
    icon: LuTruck,
    title: 'Purchases & Suppliers',
    description: 'Record purchase bills, manage supplier ledgers and outstanding payables, track purchase returns, and settle vendor payments.',
  },
  {
    icon: LuLandmark,
    title: 'Cash, Bank & UPI Books',
    description: 'Log Cash In/Out entries, reconcile bank settlements, record contra transfers, and lock your daily closing register.',
  },
  {
    icon: LuCalculator,
    title: 'Double-Entry Accounting & GSTR-1',
    description: 'Auto-posted journal entries, general ledger, trial balance, Profit & Loss, balance sheet, and GSTR-1 tax summary exports.',
  },
];

const FAQ_ITEMS = [
  {
    q: 'How do I install the DailyBikri Android APK?',
    a: 'Tap Download APK on your Android phone, open the downloaded .apk file from your browser or Downloads app, allow Install unknown apps if Android prompts once, and sign in with your store credentials.',
  },
  {
    q: 'Do the Android app and web POS share the same store data?',
    a: 'Yes. Both apps connect to the same store database. Products, stock changes, sales bills, and customer Khata balances sync across desktop and mobile.',
  },
  {
    q: 'Which thermal printers and scanners work with DailyBikri?',
    a: 'DailyBikri formats receipts for both 58mm (2-inch) and 80mm (3-inch) ESC/POS thermal printers and supports USB HID, wireless barcode scanners, and mobile camera scanning.',
  },
  {
    q: 'What is included in the 15-day free trial?',
    a: 'New stores receive 15 days of full platform access including POS billing, thermal receipts, barcode printing, purchases, accounting, and up to 5 staff accounts before choosing a paid plan.',
  },
];

function formatInrDecimal(value) {
  return `₹${Number(value || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

// Keeps the interactive payment toggle local to the preview card so changing
// payment mode does not re-render the full landing page.
function HeroPosPreview() {
  const { t } = useTranslation();
  const [heroPaymentMode, setHeroPaymentMode] = useState('upi');
  const heroSubtotal = HERO_SAMPLE_ITEMS.reduce((sum, item) => sum + item.qty * item.rate, 0);
  const heroTaxTotal = HERO_SAMPLE_ITEMS.reduce((sum, item) => {
    const lineTotal = item.qty * item.rate;
    const taxPortion = lineTotal - lineTotal / (1 + item.gst / 100);
    return sum + taxPortion;
  }, 0);
  const activePayment =
    HERO_PAYMENT_MODES.find((m) => m.id === heroPaymentMode) || HERO_PAYMENT_MODES[0];

  return (
    <div className="lg:col-span-6 relative">
      <div className="rounded-2xl border border-[#022159]/12 bg-[#fdfbf7] shadow-[0_12px_32px_rgba(2,33,89,0.06)] overflow-hidden">
        {/* Window Chrome */}
        <div className="flex items-center justify-between border-b border-[#022159]/10 bg-[#efe9df]/70 px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-[#022159]/20" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#022159]/20" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#fe6202]" />
            <span className="ml-2 text-xs font-medium text-[#171c26]">
              {t('Counter POS · Shree Ganesh Kirana')}
            </span>
          </div>
          <span className="font-mono text-xs text-[#6b7487] tabular-nums">
            INV-0142
          </span>
        </div>

        {/* POS Cart & Live Payment Selector */}
        <div className="p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between text-xs text-[#6b7487] border-b border-[#022159]/8 pb-2">
            <span>{t('Item')}</span>
            <div className="flex items-center gap-6">
              <span>{t('Qty')}</span>
              <span className="w-16 text-right">{t('Amount')}</span>
            </div>
          </div>

          <div className="divide-y divide-[#022159]/6">
            {HERO_SAMPLE_ITEMS.map((item) => (
              <div key={item.name} className="py-2.5 flex items-center justify-between text-sm">
                <div className="min-w-0 pr-3">
                  <p className="font-medium text-[#171c26] truncate">{t(item.name)}</p>
                  <p className="font-mono text-[11px] text-[#6b7487]">
                    {t('HSN')} {item.hsn} · {t('GST')} {item.gst}%
                  </p>
                </div>
                <div className="flex items-center gap-6 shrink-0 font-mono tabular-nums text-[13px]">
                  <span className="text-[#4b5565]">×{item.qty}</span>
                  <span className="w-16 text-right font-medium text-[#171c26]">
                    {formatInrDecimal(item.qty * item.rate)}
                  </span>
                </div>
              </div>
            ))}
          </div>

          {/* Interactive Payment Mode Toggle */}
          <div className="pt-2">
            <p className="text-xs text-[#6b7487] mb-2">{t('Payment mode')}</p>
            <div className="grid grid-cols-3 gap-2">
              {HERO_PAYMENT_MODES.map((mode) => {
                const active = mode.id === heroPaymentMode;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setHeroPaymentMode(mode.id)}
                    className={`h-9 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#022159] border-[#022159] text-white'
                        : 'bg-[#f7f4ee] border-[#022159]/12 text-[#4b5565] hover:text-[#171c26]'
                    }`}
                  >
                    {t(mode.label)}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Thermal Receipt Footer Strip */}
        <div className="border-t border-dashed border-[#022159]/20 bg-[#f7f4ee] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs text-[#4b5565]">
              <span className="h-2 w-2 rounded-full bg-[#16a34a]" />
              <span>{t(activePayment.status)}</span>
            </div>
            <div className="flex items-baseline gap-2.5">
              <span className="text-xs text-[#6b7487]">{t('Total (incl. GST)')}</span>
              <span className="font-mono text-2xl font-medium text-[#171c26] tabular-nums">
                {formatInrDecimal(heroSubtotal)}
              </span>
            </div>
            <p className="font-mono text-[11px] text-[#6b7487] tabular-nums">
              {t('CGST')} {formatInrDecimal(heroTaxTotal / 2)} · {t('SGST')} {formatInrDecimal(heroTaxTotal / 2)}
            </p>
          </div>

          <div className="flex items-center gap-3 self-start sm:self-auto rounded-xl border border-[#022159]/10 bg-white p-2.5">
            <QRCodeSVG
              value={`upi://pay?pa=dailybikri@upi&pn=DailyBikri&am=${heroSubtotal.toFixed(2)}&cu=INR`}
              size={56}
              bgColor="#ffffff"
              fgColor="#022159"
              level="M"
            />
            <div className="text-[11px] leading-tight text-[#4b5565]">
              <p className="font-medium text-[#171c26]">{t('58mm Receipt')}</p>
              <p className="text-[#6b7487] mt-0.5">{t('Scan & Pay UPI')}</p>
              <p className="font-mono text-[#b84400] mt-0.5">{t('WhatsApp Ready')}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function WebsiteLanding({
  currentUser = null,
  initialSection = null,
  onOpenFeatures,
  onOpenPricing,
  onOpenSupport,
  onBookDemo,
  onOpenLogin,
  onOpenApp,
}) {
  const { t } = useTranslation();
  const [apkInfo, setApkInfo] = useState(DEFAULT_APK_FALLBACK);
  const [apkLoading, setApkLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    apiClient
      .get('/api/apk/latest')
      .then((res) => (res.ok ? getApiData(res) : null))
      .then((data) => {
        if (!cancelled && data?.success && data?.apk) {
          setApkInfo({ ...DEFAULT_APK_FALLBACK, ...data.apk });
        }
      })
      .catch(() => {
        // Keep fallback metadata gracefully if offline
      })
      .finally(() => {
        if (!cancelled) setApkLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (initialSection) {
      const el = document.getElementById(initialSection);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  }, [initialSection]);

  const scrollToSection = (sectionId) => {
    if (!sectionId) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const hasDirectApk = Boolean(apkInfo?.hasDirectApk && apkInfo?.downloadUrl);
  const primaryApkHref = hasDirectApk ? apkInfo.downloadUrl : '#download';
  const apkLinkProps = hasDirectApk
    ? { download: apkInfo.fileName }
    : {
        onClick: (e) => {
          e.preventDefault();
          scrollToSection('download');
        },
      };

  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://dailybikri.com';

  const qrUrl = hasDirectApk ? `${origin}/api/apk/download` : `${origin}/download`;

  const handlePrimaryAuthAction = (mode = 'signin') => {
    if (currentUser && onOpenApp) {
      onOpenApp();
      return;
    }
    if (onOpenLogin) {
      onOpenLogin(mode);
    }
  };

  return (
    <WebsiteChrome
      activePage="home"
      currentUser={currentUser}
      apkInfo={apkInfo}
      onSelectHomeSection={scrollToSection}
      onOpenFeatures={onOpenFeatures}
      onOpenPricing={onOpenPricing}
      onOpenSupport={onOpenSupport}
      onBookDemo={onBookDemo}
      onOpenLogin={onOpenLogin}
      onOpenApp={onOpenApp}
    >
      {/* Hero Section */}
      <main id="top">
        <section className="mx-auto max-w-6xl px-4 pt-12 pb-16 sm:px-6 sm:pt-16 sm:pb-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            {/* Left Copy Column */}
            <div className="lg:col-span-6 space-y-6">
              <div className="inline-flex items-center gap-2 text-sm text-[#4b5565]">
                <span className="h-2 w-2 rounded-full bg-[#fe6202]" aria-hidden="true" />
                <span>{t('Web POS & Android App')}</span>
                <span className="text-[#6b7487] font-mono text-xs">
                  v{apkInfo.version}
                </span>
              </div>

              <h1
                className="text-[38px] sm:text-[52px] leading-[1.06] font-medium text-[#171c26]"
                style={{ letterSpacing: '-0.025em' }}
              >
                {t('Billing, inventory, and udhaar for your shop counter')}
              </h1>

              <p className="text-base sm:text-[18px] leading-[1.6] text-[#4b5565] max-w-xl">
                {t('Run barcode checkout, 58mm thermal receipts, GST reports, and customer Khata from your desktop browser or Android phone, synced in real time.')}
              </p>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
                <a
                  href={primaryApkHref}
                  {...apkLinkProps}
                  className="no-theme-accent inline-flex h-12 items-center justify-center gap-2.5 rounded-lg bg-[#022159] px-5 text-[15px] font-medium text-white hover:bg-[#063380] active:scale-[0.98] transition-[background-color,transform] duration-150 shadow-xs"
                >
                  <LuDownload className="w-[18px] h-[18px]" strokeWidth={1.5} />
                  <span>
                    {hasDirectApk
                      ? (apkInfo.sizeLabel
                          ? t('Download Android APK ({{size}})', { size: apkInfo.sizeLabel })
                          : t('Download Android APK'))
                      : t('Get Android APK')}
                  </span>
                </a>

                <button
                  type="button"
                  onClick={() => handlePrimaryAuthAction(currentUser ? 'signin' : 'register')}
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-lg border border-[#022159]/15 bg-[#fdfbf7] px-5 text-[15px] font-medium text-[#171c26] hover:bg-[#efe9df] active:scale-[0.98] transition-[background-color,transform] duration-150 cursor-pointer"
                >
                  <span>
                    {currentUser
                      ? t('Open Web POS')
                      : t('Start {{days}}-Day Free Trial', { days: TRIAL_DAYS })}
                  </span>
                  <LuArrowRight className="w-[18px] h-[18px] text-[#4b5565]" strokeWidth={1.5} />
                </button>
              </div>

              <div className="pt-2 flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] text-[#6b7487]">
                <span className="inline-flex items-center gap-1.5">
                  <LuPrinter className="w-[18px] h-[18px] text-[#4b5565]" strokeWidth={1.5} />
                  {t('58mm & 80mm thermal receipts')}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <LuQrCode className="w-[18px] h-[18px] text-[#4b5565]" strokeWidth={1.5} />
                  {t('Dynamic NPCI UPI QR')}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <LuBookOpen className="w-[18px] h-[18px] text-[#4b5565]" strokeWidth={1.5} />
                  {t('WhatsApp Khata reminders')}
                </span>
              </div>
            </div>

            {/* Right Visual Column: Interactive Counter Checkout + 58mm Thermal Receipt */}
            <HeroPosPreview />
          </div>
        </section>

        {/* Dedicated Android APK Download Band */}
        <section id="download" className="border-y border-[#022159]/10 bg-[#efe9df]/65 py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="rounded-2xl border border-[#022159]/12 bg-[#fdfbf7] p-6 sm:p-8 lg:p-10 shadow-[0_8px_24px_rgba(2,33,89,0.05)]">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
                <div className="lg:col-span-7 space-y-6">
                  <div className="space-y-2.5">
                    <div className="inline-flex items-center gap-2 text-sm font-medium text-[#b84400]">
                      <LuSmartphone className="w-[18px] h-[18px]" strokeWidth={1.5} />
                      <span>{t('Android Mobile App')}</span>
                    </div>
                    <h2
                      className="text-2xl sm:text-4xl font-medium text-[#171c26]"
                      style={{ letterSpacing: '-0.02em' }}
                    >
                      {t('Download DailyBikri APK for Android')}
                    </h2>
                    <p className="text-[15px] sm:text-base leading-relaxed text-[#4b5565] max-w-xl">
                      {t('Carry your entire billing counter in your pocket. Scan barcodes with your phone camera, record Udhaar payments on the shop floor, and share PDF or WhatsApp bills directly.')}
                    </p>
                  </div>

                  {/* Live APK Metadata Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="rounded-xl border border-[#022159]/10 bg-[#f7f4ee] p-3">
                      <p className="text-xs text-[#6b7487]">{t('Version')}</p>
                      {apkLoading ? (
                        <Skeleton tone="warm" className="mt-1.5 h-4 w-16" />
                      ) : (
                        <p className="mt-1 font-mono text-sm font-medium text-[#171c26] tabular-nums">
                          {`v${apkInfo.version}`}
                        </p>
                      )}
                    </div>
                    <div className="rounded-xl border border-[#022159]/10 bg-[#f7f4ee] p-3">
                      <p className="text-xs text-[#6b7487]">{t('APK Size')}</p>
                      {apkLoading ? (
                        <Skeleton tone="warm" className="mt-1.5 h-4 w-14" />
                      ) : (
                        <p className="mt-1 font-mono text-sm font-medium text-[#171c26] tabular-nums">
                          {apkInfo.sizeLabel || t('Pending')}
                        </p>
                      )}
                    </div>
                    <div className="rounded-xl border border-[#022159]/10 bg-[#f7f4ee] p-3">
                      <p className="text-xs text-[#6b7487]">{t('Package')}</p>
                      <p className="mt-1 font-mono text-xs font-medium text-[#171c26] truncate" title={apkInfo.packageName}>
                        {apkInfo.packageName}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[#022159]/10 bg-[#f7f4ee] p-3">
                      <p className="text-xs text-[#6b7487]">{t('Requirement')}</p>
                      <p className="mt-1 font-mono text-sm font-medium text-[#171c26]">
                        {t('Android 8.0+')}
                      </p>
                    </div>
                  </div>

                  {/* Download Actions */}
                  <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                    {apkLoading ? (
                      <Skeleton tone="warm" className="h-12 w-56 rounded-lg" />
                    ) : hasDirectApk ? (
                      <a
                        href={apkInfo.downloadUrl}
                        download={apkInfo.fileName}
                        className="no-theme-accent inline-flex h-12 items-center justify-center gap-2.5 rounded-lg bg-[#022159] px-6 text-[15px] font-medium text-white hover:bg-[#063380] active:scale-[0.98] transition-[background-color,transform] duration-150"
                      >
                        <LuDownload className="w-[18px] h-[18px]" strokeWidth={1.5} />
                        <span>{t('Download {{fileName}}', { fileName: apkInfo.fileName })}</span>
                      </a>
                    ) : (
                      <button
                        type="button"
                        disabled
                        className="no-theme-accent inline-flex h-12 items-center justify-center gap-2.5 rounded-lg bg-[#022159]/55 px-6 text-[15px] font-medium text-white cursor-not-allowed"
                      >
                        <LuDownload className="w-[18px] h-[18px]" strokeWidth={1.5} />
                        <span>{t('APK Not Uploaded Yet')}</span>
                      </button>
                    )}
                  </div>

                  {!apkLoading && !hasDirectApk && (
                    <p className="text-xs text-[#6b7487] leading-relaxed">
                      {t('No APK binary is currently hosted on this server. Place the .apk inside mobile/releases/ or set APK_DOWNLOAD_URL to enable direct downloads.')}
                    </p>
                  )}

                  {/* 3 Quick Install Steps */}
                  <div className="pt-2 border-t border-[#022159]/10 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs leading-relaxed text-[#4b5565]">
                    <div className="flex items-start gap-2.5">
                      <span className="font-mono text-[#b84400] font-medium shrink-0">01</span>
                      <span>{t('Tap Download APK on your Android device to save the installer.')}</span>
                    </div>
                    <div className="flex items-start gap-2.5">
                      <span className="font-mono text-[#b84400] font-medium shrink-0">02</span>
                      <span>{t('Open the file and allow Install unknown apps if prompted.')}</span>
                    </div>
                    <div className="flex items-start gap-2.5">
                      <span className="font-mono text-[#b84400] font-medium shrink-0">03</span>
                      <span>{t('Sign in with your store login to sync inventory and Khata.')}</span>
                    </div>
                  </div>
                </div>

                {/* Right QR Scan Card */}
                <div className="lg:col-span-5">
                  <div className="rounded-xl border border-[#022159]/12 bg-[#f7f4ee] p-6 flex flex-col items-center text-center space-y-4">
                    <div className="rounded-xl border border-[#022159]/10 bg-white p-4 shadow-xs">
                      <QRCodeSVG
                        value={qrUrl}
                        size={168}
                        bgColor="#ffffff"
                        fgColor="#022159"
                        level="M"
                      />
                    </div>
                    <div className="space-y-1 max-w-xs">
                      <p className="text-sm font-medium text-[#171c26]">
                        {t('Scan on your Android phone')}
                      </p>
                      <p className="text-xs text-[#6b7487] leading-relaxed">
                        {t('Opening this website on your shop PC? Scan this QR code with your phone camera to download the APK directly.')}
                      </p>
                    </div>
                    <div className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[#4b5565]">
                      <LuShieldCheck className="w-[18px] h-[18px] text-[#16a34a]" strokeWidth={1.5} />
                      <span>{t('Default server: dailybikri.com')}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Core Modules Section */}
        <section id="features" className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24 space-y-10">
          <div className="max-w-2xl space-y-2.5">
            <h2
              className="text-2xl sm:text-4xl font-medium text-[#171c26]"
              style={{ letterSpacing: '-0.02em' }}
            >
              {t('Built for daily counter billing and full back-office books')}
            </h2>
            <p className="text-[15px] sm:text-base text-[#4b5565] leading-relaxed">
              {t('Start with fast counter billing and Khata, then grow into purchases, cash registers, and double-entry accounting when your store needs it.')}
            </p>
            {onOpenFeatures && (
              <a
                href="/features"
                onClick={(e) => {
                  e.preventDefault();
                  onOpenFeatures();
                }}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-[#022159] hover:underline"
              >
                <span>{t('Explore all features')}</span>
                <LuArrowRight className="w-4 h-4" strokeWidth={1.6} />
              </a>
            )}
          </div>

          {/* Primary Featured Pair (Varied Rhythm) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 rounded-2xl border border-[#022159]/12 bg-[#fdfbf7] p-6 sm:p-7 flex flex-col justify-between gap-6">
              <div className="space-y-2.5">
                <div className="flex items-center gap-2.5 text-[#171c26]">
                  <LuPrinter className="w-[18px] h-[18px] text-[#4b5565]" strokeWidth={1.5} />
                  <h3 className="text-lg font-medium">{t('POS Terminal & Thermal Receipts')}</h3>
                </div>
                <p className="text-sm leading-relaxed text-[#4b5565] max-w-xl">
                  {t('Scan EAN-13 or Code-128 barcodes, apply item or bill discounts, split Cash, UPI, Card, and Udhaar payments, and print 58mm or 80mm ESC/POS GST receipts or share directly on WhatsApp.')}
                </p>
              </div>
              <div className="grid grid-cols-3 gap-3 border-t border-[#022159]/10 pt-4 text-xs">
                <div>
                  <p className="font-mono text-base font-medium text-[#171c26] tabular-nums">{t('58 / 80mm')}</p>
                  <p className="text-[#6b7487] mt-0.5">{t('Thermal paper formats')}</p>
                </div>
                <div>
                  <p className="font-mono text-base font-medium text-[#171c26] tabular-nums">0–28%</p>
                  <p className="text-[#6b7487] mt-0.5">{t('CGST / SGST / IGST slabs')}</p>
                </div>
                <div>
                  <p className="font-mono text-base font-medium text-[#171c26] tabular-nums">{t('1-click')}</p>
                  <p className="text-[#6b7487] mt-0.5">{t('WhatsApp bill share')}</p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 rounded-2xl border border-[#022159]/12 bg-[#fdfbf7] p-6 sm:p-7 flex flex-col justify-between gap-5">
              <div className="space-y-2.5">
                <div className="flex items-center gap-2.5 text-[#171c26]">
                  <LuBookOpen className="w-[18px] h-[18px] text-[#4b5565]" strokeWidth={1.5} />
                  <h3 className="text-lg font-medium">{t('Customer Khata & Udhaar')}</h3>
                </div>
                <p className="text-sm leading-relaxed text-[#4b5565]">
                  {t('Every credit checkout posts straight to the customer passbook. Record Jama repayments and send WhatsApp reminders pre-filled with your UPI ID.')}
                </p>
              </div>
              <div className="rounded-xl border border-[#022159]/10 bg-[#f7f4ee] p-3.5 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-[#171c26]">{t('Ramesh Traders')}</span>
                  <span className="font-mono text-[#b84400] font-medium tabular-nums">
                    {t('Due ₹{{amount}}', { amount: '2,450.00' })}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[#6b7487]">
                  <span>{t('Last Jama: ₹{{amount}} via UPI', { amount: '1,000.00' })}</span>
                  <span className="text-[#022159] font-medium">{t('Send reminder')}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Compact 4-Module Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {SECONDARY_MODULES.map((mod) => {
              const Icon = mod.icon;
              return (
                <div
                  key={mod.title}
                  className="rounded-xl border border-[#022159]/10 bg-[#fdfbf7] p-5 space-y-2.5"
                >
                  <Icon className="w-[18px] h-[18px] text-[#4b5565]" strokeWidth={1.5} />
                  <h3 className="text-[15px] font-medium text-[#171c26]">{t(mod.title)}</h3>
                  <p className="text-xs leading-relaxed text-[#4b5565]">{t(mod.description)}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Supported Industries & Businesses Section */}
        <SupportedIndustriesSection id="industries" />

        {/* Pricing Section (Driven directly by shared/subscriptionPlans.js) */}
        {SHOW_PUBLIC_PRICING_PAGE && (
          <section id="pricing" className="border-t border-[#022159]/10 bg-[#efe9df]/55 py-16 sm:py-24">
            <div className="mx-auto max-w-6xl px-4 sm:px-6 space-y-10">
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
                <div className="space-y-2 max-w-xl">
                  <h2
                    className="text-2xl sm:text-4xl font-medium text-[#171c26]"
                    style={{ letterSpacing: '-0.02em' }}
                  >
                    {t('Simple plans with a {{days}}-day free trial', { days: TRIAL_DAYS })}
                  </h2>
                  <p className="text-[15px] sm:text-base text-[#4b5565]">
                    {t('Every new store starts with {{days}} days of full access and up to 5 staff accounts on Web and Android.', { days: TRIAL_DAYS })}
                  </p>
                </div>
                {onOpenPricing && (
                  <a
                    href="/pricing"
                    onClick={(e) => {
                      e.preventDefault();
                      onOpenPricing();
                    }}
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-[#022159] hover:underline self-start md:self-auto"
                  >
                    <span>{t('Compare all features')}</span>
                    <LuArrowRight className="w-4 h-4" strokeWidth={1.6} />
                  </a>
                )}
              </div>

              <PricingPlansGrid
                currentUser={currentUser}
                onSelectPlan={() => handlePrimaryAuthAction('register')}
              />
            </div>
          </section>
        )}

        {/* FAQ Section */}
        <section id="faq" className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20 space-y-8">
          <div className="max-w-xl space-y-2">
            <h2
              className="text-2xl sm:text-3xl font-medium text-[#171c26]"
              style={{ letterSpacing: '-0.02em' }}
            >
              {t('Frequently asked questions')}
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {FAQ_ITEMS.map((item) => (
              <div
                key={item.q}
                className="rounded-xl border border-[#022159]/10 bg-[#fdfbf7] p-5 space-y-2"
              >
                <h3 className="text-[15px] font-medium text-[#171c26]">{t(item.q)}</h3>
                <p className="text-xs sm:text-[13px] leading-relaxed text-[#4b5565]">{t(item.a)}</p>
              </div>
            ))}
          </div>
        </section>
      </main>
    </WebsiteChrome>
  );
}
