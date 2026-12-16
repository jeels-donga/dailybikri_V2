import React from 'react';
import { LuCalendar, LuRotateCcw } from 'react-icons/lu';
import { useTranslation } from '../../context/LanguageContext';
import { SHORT_DATE_RANGE_PRESETS } from '../../../shared/filterUtils';

/**
 * Reusable compact Date Range Filter bar (select or pill presets + optional From/To inputs).
 */
export default function DateRangeFilterBar({
  range = 'all',
  onRangeChange,
  customStartDate = '',
  customEndDate = '',
  onCustomStartChange,
  onCustomEndChange,
  presets = SHORT_DATE_RANGE_PRESETS,
  variant = 'select', // 'select' | 'pills'
  className = ''
}) {
  const { t } = useTranslation();

  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`.trim()}>
      {variant === 'pills' ? (
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-[11px] font-semibold text-gray-500 inline-flex items-center gap-1 mr-1">
            <LuCalendar className="w-3.5 h-3.5" />
            {t('Period:')}
          </span>
          {presets.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => onRangeChange?.(p.id)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                range === p.id
                  ? 'bg-gray-900 text-white border-gray-900'
                  : 'bg-gray-50 text-gray-600 border-gray-200 theme-hover-item'
              }`}
            >
              {t(p.label)}
            </button>
          ))}
        </div>
      ) : (
        <select
          aria-label={t('Date Range')}
          value={range}
          onChange={(e) => onRangeChange?.(e.target.value)}
          className="px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs font-medium bg-gray-50 text-gray-700 focus:outline-hidden focus:border-gray-900 cursor-pointer"
        >
          {presets.map((p) => (
            <option key={p.id} value={p.id}>
              {t(p.label)}
            </option>
          ))}
        </select>
      )}

      {range === 'custom' && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <input
            type="date"
            aria-label={t('From Date')}
            value={customStartDate}
            onChange={(e) => onCustomStartChange?.(e.target.value)}
            className="px-2 py-1 rounded-lg border border-gray-200 bg-white font-mono text-xs text-gray-900 focus:outline-hidden focus:border-gray-900"
          />
          <span className="text-gray-400 text-[11px]">{t('to')}</span>
          <input
            type="date"
            aria-label={t('To Date')}
            value={customEndDate}
            onChange={(e) => onCustomEndChange?.(e.target.value)}
            className="px-2 py-1 rounded-lg border border-gray-200 bg-white font-mono text-xs text-gray-900 focus:outline-hidden focus:border-gray-900"
          />
          {(customStartDate || customEndDate) && (
            <button
              type="button"
              onClick={() => {
                onCustomStartChange?.('');
                onCustomEndChange?.('');
              }}
              className="px-1.5 py-1 text-[11px] text-gray-500 hover:text-rose-600 inline-flex items-center gap-1 cursor-pointer"
            >
              <LuRotateCcw className="w-3 h-3" />
              <span>{t('Clear')}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
