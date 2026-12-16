import React, { useEffect, useState } from 'react';
import {
  LuArrowRight,
  LuCheck,
  LuCreditCard,
  LuHeadphones,
  LuMinus,
  LuShieldCheck,
} from 'react-icons/lu';
import {
  MODULE_KEYS,
  MODULE_LABELS,
  SUBSCRIPTION_PLANS,
  TRIAL_DAYS,
  TRIAL_PLAN_DEFINITION,
} from '../../shared/subscriptionPlans';
import { useTranslation } from '../context/LanguageContext';
import WebsiteChrome from './common/WebsiteChrome';
import PricingPlansGrid from './common/PricingPlansGrid';
import { apiClient, getApiData } from '../utils/apiClient';

const PRICING_FAQ_ITEMS = [
  {
    q: 'What is included in the 15-day free trial?',
    a: 'New stores receive 15 days of full platform access including POS billing, thermal receipts, barcode printing, purchases, accounting, and up to 5 staff accounts before choosing a paid plan.',
  },
  {
    q: 'What happens after my 15-day trial ends?',
    a: 'Your existing invoices, customer Khata ledger, and reports remain available in read-only mode. Once you activate Base, Standard, or Enterprise, billing and edits unlock immediately.',
  },
  {
    q: 'Can I upgrade my store plan later?',
    a: 'Yes. Store Admins can request an upgrade or renewal anytime from Plans & Subscriptions, moving from Base to Standard or Enterprise without losing store records.',
  },
  {
    q: 'Does every plan work on both Web POS and Android APK?',
    a: 'Yes. All plans support both the desktop browser POS and the DailyBikri Android APK with live catalog, invoice, and Khata synchronization.',
  },
];

export default function PricingLanding({
  currentUser = null,
  onOpenHome,
  onOpenFeatures,
  onOpenSupport,
  onBookDemo,
  onOpenLogin,
  onOpenApp,
}) {
  const { t } = useTranslation();
  const [catalog, setCatalog] = useState({
    trialDays: TRIAL_DAYS,
    trialPlan: TRIAL_PLAN_DEFINITION,
    plans: SUBSCRIPTION_PLANS,
    moduleLabels: MODULE_LABELS,
  });

  useEffect(() => {
    let cancelled = false;
    apiClient
      .get('/api/pricing')
      .then((res) => (res.ok ? getApiData(res) : null))
      .then((data) => {
        if (!cancelled && data?.success && Array.isArray(data?.plans) && data.plans.length > 0) {
          setCatalog({
            trialDays: Number(data.trialDays) || TRIAL_DAYS,
            trialPlan: data.trialPlan || TRIAL_PLAN_DEFINITION,
            plans: data.plans,
            moduleLabels: data.moduleLabels || MODULE_LABELS,
          });
        }
      })
      .catch(() => {
        // Fallback constants keep page instant offline
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handlePlanSelect = () => {
    if (currentUser && onOpenApp) {
      onOpenApp('subscription');
      return;
    }
    if (onOpenLogin) {
      onOpenLogin('register');
    }
  };

  const formatStaffLimitLabel = (plan) => {
    if (plan.maxStaff === null || plan.maxStaff === undefined) {
      return t('Unlimited staff');
    }
    if (plan.maxStaff === 0) {
      return t('Single Store Admin account only (no sub-users)');
    }
    return t('Up to {{count}} staff', { count: plan.maxStaff });
  };

  return (
    <WebsiteChrome
      activePage="pricing"
      currentUser={currentUser}
      onSelectHomeSection={onOpenHome}
      onOpenFeatures={onOpenFeatures}
      onOpenPricing={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
      onOpenSupport={onOpenSupport}
      onBookDemo={onBookDemo}
      onOpenLogin={onOpenLogin}
      onOpenApp={() => onOpenApp?.()}
    >
      <main>
        {/* Pricing Hero + Plan Cards */}
        <section className="mx-auto max-w-6xl px-4 pt-12 pb-16 sm:px-6 sm:pt-16 sm:pb-20 space-y-10">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div className="max-w-2xl space-y-4">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#022159]/12 bg-[#fdfbf7] px-3 py-1 text-xs font-medium text-[#b84400]">
                <LuCreditCard className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>{t('Transparent Store Pricing')}</span>
              </div>

              <h1
                className="text-3xl sm:text-5xl font-medium text-[#171c26]"
                style={{ letterSpacing: '-0.025em', lineHeight: 1.08 }}
              >
                {t('Simple plans with a {{days}}-day free trial', { days: catalog.trialDays })}
              </h1>

              <p className="text-[15px] sm:text-base leading-relaxed text-[#4b5565]">
                {t('Every new store starts with {{days}} days of full access and up to 5 staff accounts on Web and Android.', {
                  days: catalog.trialDays,
                })}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handlePlanSelect}
                className="no-theme-accent inline-flex h-11 items-center gap-2 rounded-lg bg-[#022159] px-5 text-sm font-medium text-white hover:bg-[#063380] transition-colors cursor-pointer"
              >
                <span>
                  {currentUser
                    ? t('Open Subscription Settings')
                    : t('Start {{days}}-Day Free Trial', { days: catalog.trialDays })}
                </span>
                <LuArrowRight className="w-4 h-4" strokeWidth={1.6} />
              </button>
              <a
                href="/support"
                onClick={(e) => {
                  e.preventDefault();
                  onOpenSupport?.();
                }}
                className="inline-flex h-11 items-center gap-2 rounded-lg border border-[#022159]/15 bg-[#fdfbf7] px-4 text-sm font-medium text-[#171c26] hover:bg-[#efe9df] transition-colors cursor-pointer"
              >
                <LuHeadphones className="w-4 h-4 text-[#022159]" strokeWidth={1.6} />
                <span>{t('Talk to Support')}</span>
              </a>
            </div>
          </div>

          <PricingPlansGrid
            plans={catalog.plans}
            trialDays={catalog.trialDays}
            currentUser={currentUser}
            showMonthlyEquivalent={true}
            onSelectPlan={handlePlanSelect}
          />

          {/* Trial Assurance Strip */}
          <div className="rounded-xl border border-[#022159]/10 bg-[#fdfbf7] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start sm:items-center gap-3">
              <LuShieldCheck className="w-5 h-5 text-[#16a34a] shrink-0 mt-0.5 sm:mt-0" strokeWidth={1.75} />
              <p className="text-xs sm:text-sm text-[#4b5565]">
                {t('No credit card required to start your trial. Upgrade anytime inside Store Subscription Settings.')}
              </p>
            </div>
            <span className="font-mono text-xs text-[#022159] font-medium shrink-0">
              {t('15-Day Free Trial')}
            </span>
          </div>
        </section>

        {/* Full Feature & Module Comparison Table */}
        <section id="comparison" className="border-y border-[#022159]/10 bg-[#efe9df]/55 py-14 sm:py-18">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 space-y-6">
            <div className="max-w-xl space-y-2">
              <h2
                className="text-2xl sm:text-3xl font-medium text-[#171c26]"
                style={{ letterSpacing: '-0.02em' }}
              >
                {t('Plan Feature & Module Matrix')}
              </h2>
              <p className="text-sm sm:text-[15px] text-[#4b5565]">
                {t('Compare billing, inventory, barcode studio, purchases, and double-entry accounting across tiers.')}
              </p>
            </div>

            <div className="overflow-x-auto rounded-2xl border border-[#022159]/12 bg-[#fdfbf7]">
              <table className="w-full min-w-[640px] text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#022159]/10 bg-[#efe9df]/65 text-xs font-medium text-[#4b5565]">
                    <th className="py-3.5 px-4 sm:px-5 text-[#171c26]">{t('Module / Capability')}</th>
                    <th className="py-3.5 px-4 text-center">{t('Free Trial')}</th>
                    {catalog.plans.map((plan) => (
                      <th key={plan.id} className="py-3.5 px-4 text-center text-[#171c26]">
                        {t(plan.shortName)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#022159]/8 text-xs sm:text-sm">
                  {MODULE_KEYS.map((moduleKey) => {
                    const label = catalog.moduleLabels?.[moduleKey] || MODULE_LABELS[moduleKey] || moduleKey;
                    const trialHasModule = catalog.trialPlan?.modules?.includes(moduleKey);
                    return (
                      <tr key={moduleKey} className="hover:bg-[#f7f4ee]/70">
                        <td className="py-3 px-4 sm:px-5 font-medium text-[#171c26]">{t(label)}</td>
                        <td className="py-3 px-4 text-center">
                          {trialHasModule ? (
                            <LuCheck className="w-4 h-4 text-[#16a34a] inline-block" strokeWidth={2} />
                          ) : (
                            <LuMinus className="w-4 h-4 text-[#6b7487]/50 inline-block" strokeWidth={1.75} />
                          )}
                        </td>
                        {catalog.plans.map((plan) => {
                          const unlocked = plan.modules?.includes(moduleKey);
                          return (
                            <td key={plan.id} className="py-3 px-4 text-center">
                              {unlocked ? (
                                <LuCheck className="w-4 h-4 text-[#16a34a] inline-block" strokeWidth={2} />
                              ) : (
                                <LuMinus className="w-4 h-4 text-[#6b7487]/50 inline-block" strokeWidth={1.75} />
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                  <tr className="bg-[#f7f4ee]/60">
                    <td className="py-3.5 px-4 sm:px-5 font-medium text-[#171c26]">{t('Staff Seats')}</td>
                    <td className="py-3.5 px-4 text-center text-xs font-medium text-[#4b5565]">
                      {t('Up to {{count}} staff', { count: catalog.trialPlan?.maxStaff || 5 })}
                    </td>
                    {catalog.plans.map((plan) => (
                      <td key={plan.id} className="py-3.5 px-4 text-center text-xs font-medium text-[#171c26]">
                        {formatStaffLimitLabel(plan)}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Pricing FAQ + Support Callout */}
        <section id="pricing-faq" className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-18 space-y-10">
          <div className="max-w-xl space-y-2">
            <h2
              className="text-2xl sm:text-3xl font-medium text-[#171c26]"
              style={{ letterSpacing: '-0.02em' }}
            >
              {t('Frequently asked questions')}
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {PRICING_FAQ_ITEMS.map((item) => (
              <div
                key={item.q}
                className="rounded-xl border border-[#022159]/10 bg-[#fdfbf7] p-5 space-y-2"
              >
                <h3 className="text-[15px] font-medium text-[#171c26]">{t(item.q)}</h3>
                <p className="text-xs sm:text-[13px] leading-relaxed text-[#4b5565]">{t(item.a)}</p>
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-[#022159]/12 bg-[#fdfbf7] p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
            <div className="space-y-1.5">
              <h3 className="text-lg font-medium text-[#171c26]">
                {t('Need help choosing the right plan?')}
              </h3>
              <p className="text-xs sm:text-sm text-[#4b5565]">
                {t('Reach our support team for onboarding help, custom setup questions, or GST configuration.')}
              </p>
            </div>
            <a
              href="/support"
              onClick={(e) => {
                e.preventDefault();
                onOpenSupport?.();
              }}
              className="no-theme-accent inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-[#022159] px-5 text-sm font-medium text-white hover:bg-[#063380] transition-colors cursor-pointer"
            >
              <LuHeadphones className="w-4 h-4" strokeWidth={1.6} />
              <span>{t('Visit Support Center')}</span>
            </a>
          </div>
        </section>
      </main>
    </WebsiteChrome>
  );
}
