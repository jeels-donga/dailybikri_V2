import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LuCheck, LuChevronDown, LuSearch, LuX } from 'react-icons/lu';
import { useTranslation } from '../../context/LanguageContext';
import { normalizeMultiFilter, toggleMultiFilterValue } from '../../../shared/filterUtils';

/**
 * Compact multi-select dropdown filter button + popover for filter toolbars.
 * Empty selection (`[]`) represents "All".
 */
export default function MultiSelectFilter({
  label,
  allLabel = 'All',
  options = [],
  selected = [],
  onChange,
  searchable = false,
  searchPlaceholder = 'Search...',
  align = 'left',
  className = '',
  buttonClassName = '',
  disabled = false
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef(null);

  const normalizedOptions = useMemo(() => {
    return (options || []).map((opt) => {
      if (typeof opt === 'object' && opt !== null) {
        const val = String(opt.value ?? opt.id ?? opt.key ?? '');
        const lbl = opt.label ?? opt.name ?? val;
        return { value: val, label: lbl, raw: opt.raw ?? false };
      }
      const val = String(opt);
      return { value: val, label: val, raw: false };
    });
  }, [options]);

  const activeValues = useMemo(() => normalizeMultiFilter(selected), [selected]);

  useEffect(() => {
    if (!open) return undefined;
    const handleDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const handleKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleDown);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleDown);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const visibleOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return normalizedOptions;
    return normalizedOptions.filter((opt) => {
      const display = opt.raw ? String(opt.label) : String(t(opt.label));
      return display.toLowerCase().includes(q) || opt.value.toLowerCase().includes(q);
    });
  }, [normalizedOptions, query, t]);

  const resolvedAllLabel = typeof allLabel === 'string' ? t(allLabel) : allLabel;
  const resolvedLabel = label ? (typeof label === 'string' ? t(label) : label) : '';

  let summaryText = resolvedAllLabel;
  if (activeValues.length === 1) {
    const match = normalizedOptions.find((opt) => opt.value === activeValues[0]);
    if (match) {
      summaryText = match.raw ? String(match.label) : t(match.label);
    } else {
      summaryText = activeValues[0];
    }
  } else if (activeValues.length > 1) {
    summaryText = resolvedLabel
      ? `${resolvedLabel} (${activeValues.length})`
      : t('{{count}} selected', { count: activeValues.length });
  }

  const handleToggle = (val) => {
    const next = toggleMultiFilterValue(activeValues, val);
    onChange?.(next);
  };

  return (
    <div ref={rootRef} className={`relative inline-block ${className}`.trim()}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="listbox"
        className={`inline-flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
          activeValues.length > 0
            ? 'bg-gray-900 text-white border-gray-900 shadow-2xs'
            : 'bg-gray-50 hover:bg-white text-gray-700 border-gray-200'
        } ${buttonClassName}`.trim()}
      >
        <span className="truncate max-w-[180px]">{summaryText}</span>
        {activeValues.length > 0 && (
          <span
            role="button"
            tabIndex={-1}
            onClick={(e) => {
              e.stopPropagation();
              onChange?.([]);
            }}
            title={t('Clear')}
            className="inline-flex items-center justify-center rounded-full p-0.5 hover:bg-white/20"
          >
            <LuX className="w-3 h-3" />
          </span>
        )}
        <LuChevronDown
          className={`w-3.5 h-3.5 shrink-0 opacity-75 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-multiselectable="true"
          className={`absolute ${align === 'right' ? 'right-0' : 'left-0'} top-full mt-1.5 min-w-[210px] max-w-[280px] rounded-xl border border-gray-200 bg-white shadow-xl z-50 p-1.5 space-y-1`}
        >
          {(searchable || normalizedOptions.length > 7) && (
            <div className="relative pb-1">
              <LuSearch className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-2.5" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t(searchPlaceholder)}
                className="w-full pl-7 pr-2.5 py-1.5 text-xs bg-gray-50 border border-gray-200 rounded-lg focus:outline-hidden focus:border-gray-900"
              />
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              onChange?.([]);
              setOpen(false);
            }}
            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs cursor-pointer transition-colors ${
              activeValues.length === 0
                ? 'bg-gray-100 font-semibold text-gray-900'
                : 'text-gray-600 hover:bg-gray-50'
            }`}
          >
            <span>{resolvedAllLabel}</span>
            {activeValues.length === 0 && <LuCheck className="w-3.5 h-3.5 shrink-0" />}
          </button>

          <div className="max-h-56 overflow-y-auto divide-y divide-gray-50 space-y-0.5">
            {visibleOptions.length === 0 ? (
              <div className="py-3 text-center text-[11px] text-gray-400">{t('No matching options')}</div>
            ) : (
              visibleOptions.map((opt) => {
                const checked = activeValues.includes(opt.value);
                const optLabel = opt.raw ? opt.label : t(opt.label);
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={checked}
                    onClick={() => handleToggle(opt.value)}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs text-left cursor-pointer transition-colors ${
                      checked
                        ? 'theme-soft-bg theme-text font-semibold'
                        : 'text-gray-700 hover:bg-gray-50'
                    }`}
                  >
                    <span className="truncate">{optLabel}</span>
                    <span
                      className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                        checked
                          ? 'bg-gray-900 border-gray-900 text-white'
                          : 'border-gray-300 bg-white'
                      }`}
                    >
                      {checked && <LuCheck className="w-3 h-3" />}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
