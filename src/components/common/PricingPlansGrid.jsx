import React, { useState } from 'react';
import { LuCheck } from 'react-icons/lu';
import {
  SUBSCRIPTION_PLANS,
  TRIAL_DAYS,
  formatInrAmount,
} from '../../../shared/subscriptionPlans';
import { useTranslation } from '../../context/LanguageContext';

export const BILLING_DURATION_OPTIONS = [
  { id: '3m', label: '3 Months' },
  { id: '6m', label: '6 Months' },
  { id: '12m', label: '1 Year' },
];

export default function PricingPlansGrid({
  plans = SUBSCRIPTION_PLANS,
  trialDays = TRIAL_DAYS,
  selectedCycle,
  defaultCycle = '12m',
  onChangeCycle,
  currentUser = null,
  showMonthlyEquivalent = false,
  onSelectPlan,
}) {
  const { t } = useTranslation();
  // Billing-cycle state lives here so toggling it does not re-render the
  // pricing page or the full feature comparison table around this grid.
  const [internalCycle, setInternalCycle] = useState(defaultCycle);
  const activeCycle = selectedCycle ?? internalCycle;
  const changeCycle = (nextCycle) => {
    if (selectedCycle === undefined) setInternalCycle(nextCycle);
    onChangeCycle?.(nextCycle);
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div
          role="group"
          aria-label={t('Billing duration')}
          className="inline-flex rounded-xl border border-[#022159]/12 bg-[#fdfbf7] p-1"
        >
          {BILLING_DURATION_OPTIONS.map((opt) => {
            const active = activeCycle === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => changeCycle(opt.id)}
                className={`h-8 rounded-lg px-3.5 text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#022159] text-white'
                    : 'text-[#4b5565] hover:text-[#171c26]'
                }`}
              >
                {t(opt.label)}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {plans.map((plan) => {
          const duration =
            plan.durations?.find((d) => d.cycle === activeCycle) || plan.durations?.[0];
          const isFeatured = plan.id === 'standard';
          const months = Number(duration?.months || 12);
          const monthlyApprox = months > 0 ? Math.round(Number(duration?.priceInr || 0) / months) : 0;

          return (
            <div
              key={plan.id}
              className={`rounded-2xl border p-6 flex flex-col justify-between gap-6 ${
                isFeatured
                  ? 'border-[#022159] bg-[#fdfbf7] shadow-[0_10px_28px_rgba(2,33,89,0.08)]'
                  : 'border-[#022159]/12 bg-[#fdfbf7]'
              }`}
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-lg font-medium text-[#171c26]">{t(plan.name)}</h3>
                  <span
                    className={`text-xs font-medium px-2 py-0.5 rounded-md ${
                      isFeatured
                        ? 'bg-[#022159] text-white'
                        : 'bg-[#efe9df] text-[#4b5565]'
                    }`}
                  >
                    {t(plan.badge)}
                  </span>
                </div>

                <div>
                  <div className="flex items-baseline gap-2">
                    <span className="font-mono text-3xl font-medium text-[#171c26] tabular-nums">
                      {formatInrAmount(duration?.priceInr)}
                    </span>
                    <span className="text-xs text-[#6b7487]">
                      / {t(duration?.label)}
                    </span>
                  </div>
                  {showMonthlyEquivalent && monthlyApprox > 0 && (
                    <p className="mt-1 text-xs font-mono text-[#6b7487]">
                      {t('Effective ~{{amount}}/month', { amount: formatInrAmount(monthlyApprox) })}
                    </p>
                  )}
                </div>

                <p className="text-xs leading-relaxed text-[#4b5565]">
                  {t(plan.tagline)}
                </p>

                <ul className="space-y-2 pt-2 border-t border-[#022159]/10 text-xs text-[#4b5565]">
                  {plan.highlights?.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <LuCheck className="w-[18px] h-[18px] text-[#16a34a] shrink-0 mt-0.5" strokeWidth={1.5} />
                      <span>{t(item)}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <button
                type="button"
                onClick={() => onSelectPlan?.(plan, activeCycle)}
                className={`no-theme-accent h-10 w-full rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  isFeatured
                    ? 'bg-[#022159] text-white hover:bg-[#063380]'
                    : 'border border-[#022159]/15 bg-[#f7f4ee] text-[#171c26] hover:bg-[#efe9df]'
                }`}
              >
                {currentUser
                  ? t('Open Subscription Settings')
                  : t('Start {{days}}-Day Trial', { days: trialDays })}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
