import React, { useState } from 'react';
import { getProductVariantStockEntries } from '../../../shared/unitTracking';
import { useTranslation } from '../../context/LanguageContext';

export default function VariantStockChips({
  product,
  limit = 4,
  onlyActive = false,
  stopPropagation = false,
  compact = false,
  className = ''
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);

  const allEntries = getProductVariantStockEntries(product);
  const entries = onlyActive ? allEntries.filter((e) => e.isActive) : allEntries;
  if (entries.length === 0) return null;

  const hasOverflow = entries.length > limit;
  const visible = expanded || !hasOverflow ? entries : entries.slice(0, limit);

  return (
    <div className={`flex flex-wrap items-center gap-1 ${className}`}>
      {visible.map((v) => {
        let toneClass = 'bg-emerald-50/70 text-emerald-800 border-emerald-200/80';
        if (!v.isActive) {
          toneClass = 'bg-slate-100 text-slate-500 border-slate-200 opacity-75';
        } else if (!v.trackQuantity) {
          toneClass = 'bg-gray-50 text-gray-500 border-gray-200';
        } else if (v.isOutOfStock) {
          toneClass = 'bg-rose-50 text-rose-700 border-rose-200';
        } else if (v.isLowStock) {
          toneClass = 'bg-amber-50 text-amber-800 border-amber-200';
        }

        return (
          <span
            key={v.id}
            className={`inline-flex items-center gap-1 rounded border font-medium leading-tight ${
              compact ? 'px-1.5 py-0.5 text-[9.5px]' : 'px-1.5 py-0.5 text-[10px]'
            } ${toneClass}`}
            title={`${v.title}: ${v.trackQuantity ? v.stock : t('Not Tracked')}${!v.isActive ? ` (${t('Disabled')})` : ''}`}
          >
            <span className="truncate max-w-[140px]">{v.title}:</span>
            <span className="font-mono font-bold tabular-nums">
              {v.trackQuantity ? v.stock : (compact ? '—' : t('Not Tracked'))}
            </span>
          </span>
        );
      })}
      {hasOverflow && (
        <button
          type="button"
          onClick={(e) => {
            if (stopPropagation) e.stopPropagation();
            setExpanded((prev) => !prev);
          }}
          className="px-1.5 py-0.5 rounded border border-purple-200 bg-purple-50 text-purple-700 hover:bg-purple-100 text-[10px] font-semibold cursor-pointer"
        >
          {expanded ? t('Show less') : t('+{{count}} more', { count: entries.length - limit })}
        </button>
      )}
    </div>
  );
}
