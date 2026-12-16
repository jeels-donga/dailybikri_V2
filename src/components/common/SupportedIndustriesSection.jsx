import React from 'react';
import { LuStore } from 'react-icons/lu';
import { SUPPORTED_INDUSTRIES } from '../../utils/websiteFeatureCatalog';
import { useTranslation } from '../../context/LanguageContext';

export default function SupportedIndustriesSection({ id = 'industries', className = '' }) {
  const { t } = useTranslation();

  return (
    <section
      id={id}
      className={`bg-[#f7f4ee] py-14 sm:py-18 ${className}`.trim()}
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 space-y-8">
        <div className="max-w-2xl space-y-2.5">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#022159]/12 bg-[#fdfbf7] px-3 py-1 text-xs font-medium text-[#b84400]">
            <LuStore className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>{t('Supported Industries & Businesses')}</span>
          </div>
          <h2
            className="text-2xl sm:text-4xl font-medium text-[#171c26]"
            style={{ letterSpacing: '-0.02em' }}
          >
            {t('Built for every retail shop, trader, and service business')}
          </h2>
          <p className="text-[15px] sm:text-base text-[#4b5565] leading-relaxed">
            {t(
              'From Kirana, Garments, and Electronics to B2B suppliers, agencies, and rental services — customize GST billing, A4 invoices, inventory, and Khata to fit your business.'
            )}
          </p>
        </div>

        <div className="grid grid-cols-1 xs:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {SUPPORTED_INDUSTRIES.map((industry) => {
            const Icon = industry.icon;
            return (
              <div
                key={industry.id}
                className="flex items-center gap-3 rounded-xl border border-[#022159]/10 bg-[#fdfbf7] px-3.5 py-3 hover:border-[#022159]/25 transition-colors"
              >
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#022159]/10 bg-[#f7f4ee] text-[#022159]">
                  <Icon className="w-[18px] h-[18px]" strokeWidth={1.6} />
                </span>
                <span className="text-sm font-medium text-[#171c26] leading-snug">
                  {t(industry.label)}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
