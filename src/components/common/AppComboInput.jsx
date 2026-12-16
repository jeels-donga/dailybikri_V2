import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LuCheck, LuChevronDown, LuPlus, LuX } from 'react-icons/lu';
import AppInput from './AppInput';
import { useTranslation } from '../../context/LanguageContext';

/**
 * Editable combobox built on AppInput: lets users pick from preset options or type any custom value.
 */
export default function AppComboInput({
  label,
  value = '',
  onChange,
  options = [],
  placeholder = '',
  isRequired = false,
  classNames = {},
  ...props
}) {
  const { t } = useTranslation();
  const rootRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [filterActive, setFilterActive] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(-1);

  const normalizedOptions = useMemo(() => {
    return (options || []).map((opt) => {
      if (typeof opt === 'object' && opt !== null) {
        const val = String(opt.value ?? opt.key ?? '');
        const lbl = opt.label ?? opt.name ?? val;
        return { value: val, label: lbl, raw: Boolean(opt.raw) };
      }
      const val = String(opt);
      return { value: val, label: val, raw: false };
    });
  }, [options]);

  const filteredOptions = useMemo(() => {
    const q = filterActive ? String(value || '').trim().toLowerCase() : '';
    if (!q) return normalizedOptions;
    return normalizedOptions.filter((opt) => {
      const display = opt.raw ? String(opt.label) : String(t(opt.label));
      return display.toLowerCase().includes(q) || opt.value.toLowerCase().includes(q);
    });
  }, [normalizedOptions, filterActive, value, t]);

  const trimmedValue = String(value || '').trim();
  const hasExactMatch = useMemo(() => {
    if (!trimmedValue) return true;
    const lower = trimmedValue.toLowerCase();
    return normalizedOptions.some((opt) => {
      const display = opt.raw ? String(opt.label) : String(t(opt.label));
      return opt.value.toLowerCase() === lower || display.toLowerCase() === lower;
    });
  }, [trimmedValue, normalizedOptions, t]);

  useEffect(() => {
    if (!open) return undefined;
    const handleOutside = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setOpen(false);
        setFilterActive(false);
        setHighlightIdx(-1);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const selectValue = (nextVal) => {
    onChange?.(nextVal);
    setOpen(false);
    setFilterActive(false);
    setHighlightIdx(-1);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setHighlightIdx(filteredOptions.length > 0 ? 0 : -1);
      } else if (filteredOptions.length > 0) {
        setHighlightIdx((prev) => (prev + 1) % filteredOptions.length);
      }
      return;
    }
    if (e.key === 'ArrowUp' && open && filteredOptions.length > 0) {
      e.preventDefault();
      setHighlightIdx((prev) => (prev <= 0 ? filteredOptions.length - 1 : prev - 1));
      return;
    }
    if (e.key === 'Enter' && open) {
      e.preventDefault();
      if (highlightIdx >= 0 && filteredOptions[highlightIdx]) {
        selectValue(filteredOptions[highlightIdx].value);
      } else {
        setOpen(false);
        setFilterActive(false);
        setHighlightIdx(-1);
      }
      return;
    }
    if (e.key === 'Escape' && open) {
      e.preventDefault();
      setOpen(false);
      setFilterActive(false);
      setHighlightIdx(-1);
    } else if (e.key === 'Tab' && open) {
      setOpen(false);
      setFilterActive(false);
      setHighlightIdx(-1);
    }
  };

  const endContent = (
    <div className="flex items-center gap-0.5">
      {trimmedValue ? (
        <button
          type="button"
          tabIndex={-1}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            onChange?.('');
            setFilterActive(false);
            setOpen(true);
          }}
          aria-label={t('Clear')}
          className="text-gray-400 hover:text-gray-600 p-0.5 rounded-sm cursor-pointer"
        >
          <LuX className="w-3.5 h-3.5" />
        </button>
      ) : null}
      <button
        type="button"
        tabIndex={-1}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          setFilterActive(false);
          setHighlightIdx(-1);
          setOpen((prev) => !prev);
        }}
        aria-label={t('Show options')}
        className="text-gray-400 hover:text-gray-600 p-0.5 rounded-sm cursor-pointer"
      >
        <LuChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
    </div>
  );

  return (
    <div ref={rootRef} className="relative w-full">
      <AppInput
        type="text"
        label={label}
        placeholder={placeholder}
        isRequired={isRequired}
        value={value}
        onFocus={() => {
          setFilterActive(false);
          setHighlightIdx(-1);
          setOpen(true);
        }}
        onClick={() => {
          if (!open) {
            setFilterActive(false);
            setOpen(true);
          }
        }}
        onChange={(e) => {
          onChange?.(e.target.value);
          setFilterActive(true);
          setHighlightIdx(-1);
          if (!open) setOpen(true);
        }}
        onKeyDown={handleKeyDown}
        endContent={endContent}
        classNames={classNames}
        {...props}
      />

      {open && (
        <div
          role="listbox"
          className="absolute left-0 right-0 top-full mt-1 z-50 max-h-60 overflow-y-auto rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 shadow-lg p-1"
        >
          {trimmedValue && !hasExactMatch ? (
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                selectValue(trimmedValue);
              }}
              className="w-full text-left px-2.5 py-2 rounded-lg text-[12px] lg:text-[13px] flex items-center gap-2 bg-gray-100/80 dark:bg-gray-800 text-gray-900 dark:text-gray-100 font-medium cursor-pointer mb-1"
            >
              <LuPlus className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t('Use "{{value}}"', { value: trimmedValue })}</span>
            </button>
          ) : null}

          {filteredOptions.length === 0 ? (
            !trimmedValue ? (
              <div className="px-2.5 py-2 text-[12px] text-gray-400 text-center">
                {t('No matching options')}
              </div>
            ) : null
          ) : (
            filteredOptions.map((opt, idx) => {
              const display = opt.raw ? String(opt.label) : t(opt.label);
              const isSelected = opt.value === value;
              const isHighlighted = idx === highlightIdx;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    selectValue(opt.value);
                  }}
                  className={`w-full text-left px-2.5 py-1.5 rounded-lg text-[12px] lg:text-[14px] flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-gray-900 text-white font-semibold'
                      : isHighlighted
                        ? 'bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-gray-100'
                        : 'text-gray-800 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800'
                  }`}
                >
                  <span className="truncate">{display}</span>
                  {isSelected ? <LuCheck className="w-3.5 h-3.5 shrink-0" /> : null}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
