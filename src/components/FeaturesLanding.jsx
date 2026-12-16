import React, { useEffect, useMemo, useState } from 'react';
import {
  LuArrowRight,
  LuBadgeCheck,
  LuBookOpen,
  LuCalculator,
  LuChartNoAxesColumn,
  LuCheck,
  LuDownload,
  LuLandmark,
  LuLayoutDashboard,
  LuPackage,
  LuPrinter,
  LuQrCode,
  LuShieldCheck,
  LuSmartphone,
  LuSparkles,
  LuStore,
  LuTruck,
  LuUsers,
  LuWallet,
} from 'react-icons/lu';
import {
  SHOW_PUBLIC_PRICING_PAGE,
  TRIAL_DAYS,
  isSubscriptionUiVisibleForRole,
} from '../../shared/subscriptionPlans';
import { useTranslation } from '../context/LanguageContext';
import WebsiteChrome from './common/WebsiteChrome';
import SupportedIndustriesSection from './common/SupportedIndustriesSection';
import { FEATURE_SUBMENU_CATEGORIES, FEATURE_SUBMENU_ITEMS } from '../utils/websiteFeatureCatalog';

const FEATURE_GROUPS = [
  {
    id: 'module-billing',
    icon: LuPrinter,
    title: 'Billing & Counter Checkout',
    description: 'Barcode checkout, A4 GST Tax Invoices, discounts, split payments, and receipts from one workspace.',
    items: ['POS Terminal & Thermal Receipts', 'A4 Tax Invoice', 'Sell Return'],
  },
  {
    id: 'module-stock',
    icon: LuPackage,
    title: 'Stock & Catalog',
    description: 'Track stock, HSN codes, cost margins, low-stock alerts, and printable barcode labels.',
    items: ['Inventory & Barcode Studio', 'Bulk Upload Products', 'Low Stock Alerts', 'HSN / SAC'],
  },
  {
    id: 'module-khata',
    icon: LuBookOpen,
    title: 'Customer Credit',
    description: 'Run a digital udhaar passbook with Jama repayments and WhatsApp reminders.',
    items: [
      'Customer Khata & Udhaar',
      'Credit ledger, partial payments and WhatsApp reminders',
      'UPI QR',
      'Send reminder',
    ],
  },
  {
    id: 'module-purchases',
    icon: LuTruck,
    title: 'Purchases & Payables',
    description: 'Record purchase bills, supplier ledgers, returns, and outstanding payables.',
    items: ['Purchases & Suppliers', 'Purchase Invoices', 'Supplier Ledger', 'Purchase Return'],
  },
  {
    id: 'module-banking',
    icon: LuLandmark,
    title: 'Money & Banking',
    description: 'Log cash in/out, bank and UPI settlements, expenses, and daily closing.',
    items: ['Cash, Bank & UPI Books', 'Cash In / Cash Out', 'Expenses', 'Daily Closing Balance'],
  },
  {
    id: 'module-accounting',
    icon: LuCalculator,
    title: 'Accounting & Tax',
    description:
      'Auto-post journal entries and review ledger, trial balance, P&L, balance sheet, and GSTR-1.',
    items: ['Double-Entry Accounting & GSTR-1', 'Journal Entries', 'Trial Balance', 'GSTR-1 JSON'],
  },
  {
    id: 'module-reports',
    icon: LuChartNoAxesColumn,
    title: 'Reports & Insights',
    description: 'Monitor sales, receivables, stock alerts, and Web + Android sync in real time.',
    items: ['Reports & Analytics', 'Dashboard', 'Mobile Application', 'Real-Time Sync'],
  },
  {
    id: 'module-team',
    icon: LuUsers,
    title: 'Team & Access',
    description: 'Manage Store Admins, staff roles, worker Rojgar & payroll, and multi-language access from one place.',
    items: ['Staff & Roles', 'Rojgar & Payroll', 'Multiple Languages', 'Plans & Subscriptions'],
  },
];

const WORKFLOW_STEPS = [
  'Add products once',
  'Bill at the counter',
  'Collect Cash, UPI, or Udhaar',
  'Close the day with books in sync',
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

const HERO_SAMPLE_ITEMS = [
  { name: 'India Gate Basmati 5kg', hsn: '1006', qty: 1, rate: 580, gst: 5 },
  { name: 'Fortune Sunlite Oil 1L', hsn: '1512', qty: 2, rate: 165, gst: 5 },
  { name: 'Tata Salt 1kg', hsn: '2501', qty: 2, rate: 28, gst: 0 },
];

function formatInrDecimal(value) {
  return `₹${Number(value || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function FeaturesLanding({
  currentUser = null,
  initialSection = null,
  onOpenHome,
  onOpenFeatures,
  onOpenPricing,
  onOpenSupport,
  onBookDemo,
  onOpenLogin,
  onOpenApp,
}) {
  const { t } = useTranslation();
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [highlightedModuleId, setHighlightedModuleId] = useState(initialSection || '');
  const [selectedSubFeature, setSelectedSubFeature] = useState(null);

  const visibleSubMenuItems = useMemo(() => {
    if (selectedCategory === 'all') return FEATURE_SUBMENU_ITEMS;
    return FEATURE_SUBMENU_ITEMS.filter((item) => item.category === selectedCategory);
  }, [selectedCategory]);

  const scrollToModuleSection = (moduleId) => {
    if (!moduleId || typeof document === 'undefined') return;
    setHighlightedModuleId(moduleId);
    const el = document.getElementById(moduleId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  useEffect(() => {
    if (!initialSection) return;
    const timer = setTimeout(() => {
      scrollToModuleSection(initialSection);
    }, 90);
    return () => clearTimeout(timer);
  }, [initialSection]);

  const showSubscriptionSettings = Boolean(
    currentUser && isSubscriptionUiVisibleForRole(currentUser.role)
  );

  const handlePrimaryAuthAction = () => {
    if (currentUser && onOpenApp) {
      onOpenApp(showSubscriptionSettings ? 'subscription' : undefined);
      return;
    }
    if (onOpenLogin) {
      onOpenLogin('register');
    }
  };

  const heroSubtotal = HERO_SAMPLE_ITEMS.reduce((sum, item) => sum + item.qty * item.rate, 0);

  return (
    <WebsiteChrome
      activePage="features"
      currentUser={currentUser}
      onSelectHomeSection={onOpenHome}
      onOpenPricing={onOpenPricing}
      onOpenSupport={onOpenSupport}
      onBookDemo={onBookDemo}
      onOpenLogin={onOpenLogin}
      onOpenApp={onOpenApp}
      onOpenFeatures={(sectionId) => {
        if (sectionId) {
          scrollToModuleSection(sectionId);
          return;
        }
        onOpenFeatures?.(null);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }}
    >
      <main id="top">
        {/* Hero */}
        <section className="mx-auto max-w-6xl px-4 pt-12 pb-14 sm:px-6 sm:pt-16 sm:pb-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-6 space-y-6">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#022159]/12 bg-[#fdfbf7] px-3 py-1 text-xs font-medium text-[#b84400]">
                <LuSparkles className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>{t('Web POS & Android App')}</span>
              </div>

              <h1
                className="text-[38px] sm:text-[52px] leading-[1.06] font-medium text-[#171c26]"
                style={{ letterSpacing: '-0.025em' }}
              >
                {t('One system for billing, stock, credit, and books')}
              </h1>

              <p className="text-base sm:text-[18px] leading-[1.6] text-[#4b5565] max-w-xl">
                {t(
                  'Every module is included in one connected store workspace. Start with counter billing and add purchases, banking, and accounting as you grow.'
                )}
              </p>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={handlePrimaryAuthAction}
                  className="no-theme-accent inline-flex h-12 items-center justify-center gap-2.5 rounded-lg bg-[#022159] px-5 text-[15px] font-medium text-white hover:bg-[#063380] active:scale-[0.98] transition-[background-color,transform] duration-150 shadow-xs cursor-pointer"
                >
                  <span>
                    {currentUser
                      ? (showSubscriptionSettings ? t('Open Subscription Settings') : t('Open Web POS'))
                      : t('Start {{days}}-Day Free Trial', { days: TRIAL_DAYS })}
                  </span>
                  <LuArrowRight className="w-[18px] h-[18px]" strokeWidth={1.5} />
                </button>
                {SHOW_PUBLIC_PRICING_PAGE && (
                  <a
                    href="/pricing"
                    onClick={(e) => {
                      e.preventDefault();
                      onOpenPricing?.();
                    }}
                    className="inline-flex h-12 items-center justify-center gap-2 rounded-lg border border-[#022159]/15 bg-[#fdfbf7] px-5 text-[15px] font-medium text-[#171c26] hover:bg-[#efe9df] active:scale-[0.98] transition-[background-color,transform] duration-150"
                  >
                    <LuBadgeCheck className="w-[18px] h-[18px] text-[#4b5565]" strokeWidth={1.5} />
                    <span>{t('Compare all features')}</span>
                  </a>
                )}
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

            {/* Hero visual: compact counter receipt */}
            <div className="lg:col-span-6 relative">
              <div className="rounded-2xl border border-[#022159]/12 bg-[#fdfbf7] shadow-[0_12px_32px_rgba(2,33,89,0.06)] overflow-hidden">
                <div className="flex items-center justify-between border-b border-[#022159]/10 bg-[#efe9df]/70 px-4 py-3">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#022159]/20" />
                    <span className="h-2.5 w-2.5 rounded-full bg-[#022159]/20" />
                    <span className="h-2.5 w-2.5 rounded-full bg-[#fe6202]" />
                    <span className="ml-2 text-xs font-medium text-[#171c26]">
                      {t('Counter POS · Shree Ganesh Kirana')}
                    </span>
                  </div>
                  <span className="font-mono text-xs text-[#6b7487] tabular-nums">INV-0142</span>
                </div>

                <div className="p-4 sm:p-5 space-y-4">
                  <div className="flex items-center justify-between border-b border-[#022159]/8 pb-2 text-xs text-[#6b7487]">
                    <span>{t('Item')}</span>
                    <div className="flex items-center gap-6">
                      <span>{t('Qty')}</span>
                      <span className="w-16 text-right">{t('Amount')}</span>
                    </div>
                  </div>

                  <div className="divide-y divide-[#022159]/6">
                    {HERO_SAMPLE_ITEMS.map((item) => (
                      <div key={item.name} className="flex items-center justify-between py-2.5 text-sm">
                        <div className="min-w-0 pr-3">
                          <p className="truncate font-medium text-[#171c26]">{t(item.name)}</p>
                          <p className="font-mono text-[11px] text-[#6b7487]">
                            {t('HSN')} {item.hsn} · {t('GST')} {item.gst}%
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-6 font-mono tabular-nums text-[13px]">
                          <span className="text-[#4b5565]">×{item.qty}</span>
                          <span className="w-16 text-right font-medium text-[#171c26]">
                            {formatInrDecimal(item.qty * item.rate)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-1">
                    {['POS Terminal & Thermal Receipts', 'Customer Khata & Udhaar', 'Cash, Bank & UPI Books'].map(
                      (moduleKey) => (
                        <div
                          key={moduleKey}
                          className="flex items-center gap-1.5 rounded-lg border border-[#022159]/10 bg-[#f7f4ee] px-2.5 py-2 text-[11px] font-medium text-[#4b5565]"
                        >
                          <LuCheck className="h-3.5 w-3.5 shrink-0 text-[#16a34a]" strokeWidth={2} />
                          <span className="leading-tight">{t(moduleKey)}</span>
                        </div>
                      )
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 border-t border-dashed border-[#022159]/20 bg-[#f7f4ee] p-4 sm:p-5">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs text-[#4b5565]">
                      <span className="h-2 w-2 rounded-full bg-[#16a34a]" />
                      <span>{t('Web POS & Android App')}</span>
                    </div>
                    <div className="flex items-baseline gap-2.5">
                      <span className="text-xs text-[#6b7487]">{t('Total (incl. GST)')}</span>
                      <span className="font-mono text-2xl font-medium tabular-nums text-[#171c26]">
                        {formatInrDecimal(heroSubtotal)}
                      </span>
                    </div>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#022159]/12 bg-[#fdfbf7] px-2.5 py-1.5 font-mono text-[11px] font-medium text-[#4b5565]">
                    <LuCheck className="h-3.5 w-3.5 text-[#16a34a]" strokeWidth={2} />
                    GST
                  </span>
                </div>
              </div>

              {SHOW_PUBLIC_PRICING_PAGE && (
                <div className="mt-3 flex items-center justify-between rounded-xl border border-[#022159]/10 bg-[#f7f4ee]/80 px-4 py-3 text-xs text-[#6b7487]">
                  <span className="inline-flex items-center gap-2">
                    <LuShieldCheck className="h-4 w-4 text-[#16a34a]" strokeWidth={1.75} />
                    {t(
                      'No credit card required to start your trial. Upgrade anytime inside Store Subscription Settings.'
                    )}
                  </span>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Sub-Menu Directory Grid (All Project Capabilities) */}
        <section id="submenu" className="bg-[#f7f4ee] pb-12 sm:pb-16 pt-2">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 space-y-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="space-y-2">
                <div className="inline-flex items-center gap-2 rounded-full border border-[#022159]/12 bg-[#fdfbf7] px-3 py-1 text-xs font-medium text-[#b84400]">
                  <LuLayoutDashboard className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>{t('Features Directory')}</span>
                </div>
                <h2
                  className="text-2xl sm:text-3xl font-medium text-[#171c26]"
                  style={{ letterSpacing: '-0.02em' }}
                >
                  {t('Everything inside your DailyBikri workspace')}
                </h2>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {FEATURE_SUBMENU_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategory(cat.id)}
                    className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                      selectedCategory === cat.id
                        ? 'bg-[#022159] text-white border-[#022159]'
                        : 'bg-[#fdfbf7] text-[#4b5565] border-[#022159]/12 hover:bg-[#efe9df] hover:text-[#171c26]'
                    }`}
                  >
                    {t(cat.label)}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-[#022159]/12 bg-[#fdfbf7] p-4 sm:p-6 shadow-[0_8px_24px_rgba(2,33,89,0.04)]">
              <div className="grid grid-cols-1 xs:grid-cols-2 lg:grid-cols-4 gap-x-5 gap-y-3">
                {visibleSubMenuItems.map((item) => {
                  const ItemIcon = item.icon;
                  const isActive = selectedSubFeature?.id === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setSelectedSubFeature(item);
                        scrollToModuleSection(item.moduleId);
                      }}
                      className={`group flex items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-all cursor-pointer ${
                        isActive
                          ? 'bg-[#efe9df]/70 ring-1 ring-[#022159]/25'
                          : 'hover:bg-[#f7f4ee]'
                      }`}
                    >
                      <span
                        className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                          isActive
                            ? 'bg-[#022159] text-white border-[#022159]'
                            : 'bg-[#f7f4ee] border-[#022159]/10 text-[#022159] group-hover:bg-[#022159] group-hover:text-white'
                        }`}
                      >
                        <ItemIcon className="w-[17px] h-[17px]" strokeWidth={1.6} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13.5px] font-medium text-[#171c26] group-hover:text-[#022159] truncate">
                          {t(item.label)}
                        </span>
                        <span className="block text-[11px] text-[#6b7487] truncate">
                          {t(item.shortDesc)}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Feature modules */}
        <section id="modules" className="border-y border-[#022159]/10 bg-[#efe9df]/55 py-16 sm:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 space-y-10">
            <div className="max-w-2xl space-y-2.5">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#022159]/12 bg-[#fdfbf7] px-3 py-1 text-xs font-medium text-[#b84400]">
                <LuLayoutDashboard className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>{t('Browse features by module')}</span>
              </div>
              <h2
                className="text-2xl sm:text-4xl font-medium text-[#171c26]"
                style={{ letterSpacing: '-0.02em' }}
              >
                {t('Built for daily counter billing and full back-office books')}
              </h2>
              <p className="text-[15px] sm:text-base leading-relaxed text-[#4b5565]">
                {t(
                  'Start with fast counter billing and Khata, then grow into purchases, cash registers, and double-entry accounting when your store needs it.'
                )}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
              {FEATURE_GROUPS.map((group) => {
                const Icon = group.icon;
                const isHighlighted = highlightedModuleId === group.id;
                return (
                  <div
                    key={group.title}
                    id={group.id}
                    className={`flex flex-col gap-4 rounded-xl border bg-[#fdfbf7] p-5 transition-all ${
                      isHighlighted
                        ? 'border-[#022159] ring-2 ring-[#022159]/20 shadow-md'
                        : 'border-[#022159]/10'
                    }`}
                  >
                    <div className="space-y-2.5">
                      <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#022159]/10 bg-[#f7f4ee] text-[#171c26]">
                        <Icon className="w-[18px] h-[18px]" strokeWidth={1.5} />
                      </span>
                      <h3 className="text-[15px] font-medium text-[#171c26]">{t(group.title)}</h3>
                      <p className="text-xs leading-relaxed text-[#4b5565]">{t(group.description)}</p>
                    </div>
                    <ul className="mt-auto space-y-1.5 border-t border-[#022159]/10 pt-3">
                      {group.items.map((item) => (
                        <li key={item} className="flex items-start gap-1.5 text-[11px] leading-snug text-[#4b5565]">
                          <LuCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#16a34a]" strokeWidth={2} />
                          <span>{t(item)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Core workflows */}
        <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24 space-y-14">
          <div className="max-w-xl space-y-2">
            <h2
              className="text-2xl sm:text-4xl font-medium text-[#171c26]"
              style={{ letterSpacing: '-0.02em' }}
            >
              {t('Core workflows')}
            </h2>
            <p className="text-[15px] sm:text-base text-[#4b5565]">
              {t(
                'Start with fast counter billing and Khata, then grow into purchases, cash registers, and double-entry accounting when your store needs it.'
              )}
            </p>
          </div>

          {/* POS workflow */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
            <div className="lg:col-span-7 space-y-4">
              <div className="inline-flex items-center gap-2.5 text-[#171c26]">
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#022159]/10 bg-[#fdfbf7]">
                  <LuPrinter className="w-[18px] h-[18px] text-[#4b5565]" strokeWidth={1.5} />
                </span>
                <h3 className="text-lg font-medium">{t('POS Terminal & Thermal Receipts')}</h3>
              </div>
              <p className="text-sm leading-relaxed text-[#4b5565] max-w-xl">
                {t(
                  'Scan EAN-13 or Code-128 barcodes, apply item or bill discounts, split Cash, UPI, Card, and Udhaar payments, and print 58mm or 80mm ESC/POS GST receipts or share directly on WhatsApp.'
                )}
              </p>
              <div className="grid grid-cols-3 gap-3 border-t border-[#022159]/10 pt-4 text-xs">
                <div>
                  <p className="font-mono text-base font-medium tabular-nums text-[#171c26]">{t('58 / 80mm')}</p>
                  <p className="mt-0.5 text-[#6b7487]">{t('Thermal paper formats')}</p>
                </div>
                <div>
                  <p className="font-mono text-base font-medium tabular-nums text-[#171c26]">0–28%</p>
                  <p className="mt-0.5 text-[#6b7487]">{t('CGST / SGST / IGST slabs')}</p>
                </div>
                <div>
                  <p className="font-mono text-base font-medium tabular-nums text-[#171c26]">{t('1-click')}</p>
                  <p className="mt-0.5 text-[#6b7487]">{t('WhatsApp bill share')}</p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="rounded-xl border border-[#022159]/12 bg-[#f7f4ee] p-5 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#171c26]">{t('Counter POS · Shree Ganesh Kirana')}</span>
                  <span className="font-mono text-[#6b7487]">INV-0142</span>
                </div>
                <div className="space-y-2 rounded-lg border border-dashed border-[#022159]/20 bg-white p-3">
                  {HERO_SAMPLE_ITEMS.map((item) => (
                    <div key={item.name} className="flex items-center justify-between text-[11px]">
                      <span className="truncate pr-2 text-[#4b5565]">{t(item.name)}</span>
                      <span className="shrink-0 font-mono tabular-nums text-[#171c26]">
                        {formatInrDecimal(item.qty * item.rate)}
                      </span>
                    </div>
                  ))}
                  <div className="flex items-center justify-between border-t border-[#022159]/10 pt-2 text-xs font-medium">
                    <span className="text-[#171c26]">{t('Total (incl. GST)')}</span>
                    <span className="font-mono tabular-nums text-[#171c26]">{formatInrDecimal(heroSubtotal)}</span>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {['UPI', 'Cash', 'Udhaar'].map((mode) => (
                    <span
                      key={mode}
                      className="rounded-md border border-[#022159]/12 bg-[#fdfbf7] px-2 py-1.5 text-center text-[11px] font-medium text-[#4b5565]"
                    >
                      {t(mode)}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Khata workflow */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
            <div className="lg:col-span-5 lg:order-2 space-y-4">
              <div className="inline-flex items-center gap-2.5 text-[#171c26]">
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#022159]/10 bg-[#fdfbf7]">
                  <LuWallet className="w-[18px] h-[18px] text-[#4b5565]" strokeWidth={1.5} />
                </span>
                <h3 className="text-lg font-medium">{t('Customer Khata & Udhaar')}</h3>
              </div>
              <p className="text-sm leading-relaxed text-[#4b5565]">
                {t(
                  'Every credit checkout posts straight to the customer passbook. Record Jama repayments and send WhatsApp reminders pre-filled with your UPI ID.'
                )}
              </p>
            </div>

            <div className="lg:col-span-7 lg:order-1">
              <div className="rounded-xl border border-[#022159]/12 bg-[#fdfbf7] p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#efe9df] text-xs font-medium text-[#171c26]">
                      RT
                    </span>
                    <div>
                      <p className="text-sm font-medium text-[#171c26]">{t('Ramesh Traders')}</p>
                      <p className="text-[11px] text-[#6b7487]">{t('Khata (Udhaar)')}</p>
                    </div>
                  </div>
                  <span className="font-mono text-sm font-medium tabular-nums text-[#b84400]">
                    {t('Due ₹{{amount}}', { amount: '2,450.00' })}
                  </span>
                </div>
                <div className="space-y-2 rounded-lg border border-[#022159]/10 bg-[#f7f4ee] p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[#4b5565]">{t('Last Jama: ₹{{amount}} via UPI', { amount: '1,000.00' })}</span>
                    <span className="font-medium text-[#022159]">{t('Send reminder')}</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-[#022159]/10">
                    <div className="h-full w-2/5 rounded-full bg-[#16a34a]" />
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-[#6b7487]">
                    <span>{t('Paid')}</span>
                    <span>{t('Balance')}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Accounting workflow */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
            <div className="lg:col-span-7 space-y-4">
              <div className="inline-flex items-center gap-2.5 text-[#171c26]">
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#022159]/10 bg-[#fdfbf7]">
                  <LuCalculator className="w-[18px] h-[18px] text-[#4b5565]" strokeWidth={1.5} />
                </span>
                <h3 className="text-lg font-medium">{t('Double-Entry Accounting & GSTR-1')}</h3>
              </div>
              <p className="text-sm leading-relaxed text-[#4b5565] max-w-xl">
                {t(
                  'Auto-posted journal entries, general ledger, trial balance, Profit & Loss, balance sheet, and GSTR-1 tax summary exports.'
                )}
              </p>
            </div>

            <div className="lg:col-span-5">
              <div className="rounded-xl border border-[#022159]/12 bg-[#f7f4ee] p-5 space-y-2.5">
                {[
                  'Journal Entries',
                  'Trial Balance',
                  'Profit & Loss',
                  'Balance Sheet',
                  'GSTR-1 JSON',
                ].map((entry) => (
                  <div
                    key={entry}
                    className="flex items-center justify-between rounded-lg border border-[#022159]/10 bg-[#fdfbf7] px-3 py-2 text-xs"
                  >
                    <span className="font-medium text-[#171c26]">{t(entry)}</span>
                    <LuCheck className="h-4 w-4 text-[#16a34a]" strokeWidth={2} />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Daily workflow */}
        <section className="border-y border-[#022159]/10 bg-[#efe9df]/55 py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 space-y-8">
            <div className="max-w-xl space-y-2">
              <h2
                className="text-2xl sm:text-3xl font-medium text-[#171c26]"
                style={{ letterSpacing: '-0.02em' }}
              >
                {t('Daily store workflow')}
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {WORKFLOW_STEPS.map((step, index) => (
                <div key={step} className="rounded-xl border border-[#022159]/10 bg-[#fdfbf7] p-5 space-y-3">
                  <span className="font-mono text-xs font-medium text-[#b84400]">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <h3 className="text-sm font-medium leading-snug text-[#171c26]">{t(step)}</h3>
                  <div className="h-1 overflow-hidden rounded-full bg-[#022159]/10">
                    <div
                      className="h-full rounded-full bg-[#022159]"
                      style={{ width: `${((index + 1) / WORKFLOW_STEPS.length) * 100}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Supported Industries & Businesses */}
        <SupportedIndustriesSection id="industries" />

        {/* FAQ */}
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
              <div key={item.q} className="rounded-xl border border-[#022159]/10 bg-[#fdfbf7] p-5 space-y-2">
                <h3 className="text-[15px] font-medium text-[#171c26]">{t(item.q)}</h3>
                <p className="text-xs sm:text-[13px] leading-relaxed text-[#4b5565]">{t(item.a)}</p>
              </div>
            ))}
          </div>
        </section>

        {/* CTA */}
        <section className="mx-auto max-w-6xl px-4 pb-16 sm:px-6 sm:pb-20">
          {SHOW_PUBLIC_PRICING_PAGE && (
            <div className="rounded-2xl border border-[#022159]/12 bg-[#fdfbf7] p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
              <div className="space-y-1.5">
                <h2 className="text-lg font-medium text-[#171c26]">{t('Need help choosing the right plan?')}</h2>
                <p className="text-xs sm:text-sm text-[#4b5565]">
                  {t('Reach our support team for onboarding help, custom setup questions, or GST configuration.')}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handlePrimaryAuthAction}
                  className="no-theme-accent inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-[#022159] px-5 text-sm font-medium text-white hover:bg-[#063380] transition-colors cursor-pointer"
                >
                  <span>
                    {currentUser
                      ? (showSubscriptionSettings ? t('Open Subscription Settings') : t('Open Web POS'))
                      : t('Start {{days}}-Day Free Trial', { days: TRIAL_DAYS })}
                  </span>
                  <LuArrowRight className="w-4 h-4" strokeWidth={1.6} />
                </button>
                <a
                  href="/support"
                  onClick={(e) => {
                    e.preventDefault();
                    onOpenSupport?.();
                  }}
                  className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-[#022159]/15 bg-[#f7f4ee] px-5 text-sm font-medium text-[#171c26] hover:bg-[#efe9df] transition-colors cursor-pointer"
                >
                  <LuStore className="w-4 h-4 text-[#022159]" strokeWidth={1.6} />
                  <span>{t('Visit Support Center')}</span>
                </a>
              </div>
            </div>
          )}

          <div className={`mt-5 grid grid-cols-1 ${SHOW_PUBLIC_PRICING_PAGE ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-3 text-xs text-[#4b5565]`}>
            <div className="flex items-center gap-2 rounded-xl border border-[#022159]/10 bg-[#f7f4ee]/70 px-4 py-3">
              <LuSmartphone className="h-4 w-4 text-[#022159]" strokeWidth={1.6} />
              <span>{t('Android app with the same catalog, invoices, and Khata synced live.')}</span>
            </div>
            {SHOW_PUBLIC_PRICING_PAGE && (
              <div className="flex items-center gap-2 rounded-xl border border-[#022159]/10 bg-[#f7f4ee]/70 px-4 py-3">
                <LuShieldCheck className="h-4 w-4 text-[#16a34a]" strokeWidth={1.6} />
                <span>{t('No credit card required to start your trial. Upgrade anytime inside Store Subscription Settings.')}</span>
              </div>
            )}
            <a
              href="/download"
              onClick={(e) => {
                e.preventDefault();
                onOpenHome?.('download');
              }}
              className="flex items-center gap-2 rounded-xl border border-[#022159]/10 bg-[#f7f4ee]/70 px-4 py-3 hover:text-[#171c26] transition-colors"
            >
              <LuDownload className="h-4 w-4 text-[#022159]" strokeWidth={1.6} />
              <span>{t('Download Android APK')}</span>
            </a>
          </div>
        </section>
      </main>
    </WebsiteChrome>
  );
}
