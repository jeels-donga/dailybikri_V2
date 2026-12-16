import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LuCheck, LuChevronDown, LuSearch } from 'react-icons/lu';
import { useTranslation } from '../../context/LanguageContext';
import {
  DEFAULT_PHONE_COUNTRY_ISO,
  PHONE_COUNTRIES,
  applyPhoneInputChange,
  formatPhoneValue,
  getPhoneCountryByIso,
  parsePhoneValue,
  validatePhoneNumber,
} from '../../../shared/phoneCountries.js';
import AppInput from './AppInput';

/**
 * International phone input with searchable country calling-code selector
 * and country-specific subscriber digit length validation.
 */
export default function AppPhoneInput({
  label,
  value = '',
  onChange,
  onBlur,
  defaultCountryIso = DEFAULT_PHONE_COUNTRY_ISO,
  isRequired = false,
  required = false,
  errorMessage,
  placeholder,
  isDisabled = false,
  disabled = false,
  classNames = {},
  ...props
}) {
  const { t } = useTranslation();
  const rootRef = useRef(null);
  const inputRef = useRef(null);
  const searchInputRef = useRef(null);
  const [countryIso, setCountryIso] = useState(
    () => parsePhoneValue(value, defaultCountryIso).country.iso
  );
  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(-1);
  const [touched, setTouched] = useState(false);

  const isFieldDisabled = Boolean(isDisabled || disabled);
  const isFieldRequired = Boolean(isRequired || required);

  // Keep selected country synchronized when external value includes an explicit +countryCode.
  useEffect(() => {
    const raw = String(value || '').trim();
    if (!raw.startsWith('+')) return;
    const parsed = parsePhoneValue(raw, countryIso);
    if (parsed.country.iso !== countryIso) {
      setCountryIso(parsed.country.iso);
    }
  }, [value, countryIso]);

  useEffect(() => {
    if (!open) {
      setSearchQuery('');
      setHighlightIdx(-1);
      return;
    }
    const timerId = requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });
    const handlePointerDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      cancelAnimationFrame(timerId);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [open]);

  const parsed = useMemo(() => parsePhoneValue(value, countryIso), [value, countryIso]);
  const selectedCountry = useMemo(() => getPhoneCountryByIso(countryIso), [countryIso]);
  const nationalNumber = parsed.nationalNumber;

  const validation = useMemo(
    () => validatePhoneNumber(value, { iso: selectedCountry.iso, required: isFieldRequired }),
    [value, selectedCountry.iso, isFieldRequired]
  );

  const validationMessage = useMemo(() => {
    if (errorMessage) return errorMessage;
    const shouldShow =
      !validation.valid && (nationalNumber.length > 0 || touched);
    if (!shouldShow) return '';
    if (validation.reason === 'required') {
      return t('Phone number is required.');
    }
    if (selectedCountry.minLength === selectedCountry.maxLength) {
      return t('Enter a {{digits}}-digit phone number for {{country}} (+{{code}}).', {
        digits: selectedCountry.minLength,
        country: selectedCountry.name,
        code: selectedCountry.dialCode,
      });
    }
    return t('Enter a {{min}}-{{max}} digit phone number for {{country}} (+{{code}}).', {
      min: selectedCountry.minLength,
      max: selectedCountry.maxLength,
      country: selectedCountry.name,
      code: selectedCountry.dialCode,
    });
  }, [
    errorMessage,
    validation.valid,
    validation.reason,
    nationalNumber.length,
    touched,
    selectedCountry,
    t,
  ]);

  const filteredCountries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return PHONE_COUNTRIES;
    const digitsOnly = q.replace(/^\+/, '');
    return PHONE_COUNTRIES.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.iso.toLowerCase().includes(q) ||
        c.dialCode.includes(digitsOnly) ||
        `+${c.dialCode}`.includes(q)
    );
  }, [searchQuery]);

  const selectCountry = (country) => {
    setCountryIso(country.iso);
    setTouched(true);
    setOpen(false);
    const nextValue = formatPhoneValue(country, nationalNumber);
    onChange?.(nextValue);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  };

  const handleNumberChange = (e) => {
    setTouched(true);
    const { nextCountry, nextValue } = applyPhoneInputChange(e.target.value, selectedCountry.iso);
    if (nextCountry.iso !== countryIso) {
      setCountryIso(nextCountry.iso);
    }
    onChange?.(nextValue);
  };

  const handleDropdownKeyDown = (e) => {
    if (!open) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      inputRef.current?.focus();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIdx((prev) =>
        filteredCountries.length === 0 ? -1 : (prev + 1) % filteredCountries.length
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIdx((prev) =>
        filteredCountries.length === 0
          ? -1
          : (prev - 1 + filteredCountries.length) % filteredCountries.length
      );
    } else if (e.key === 'Enter' && highlightIdx >= 0 && filteredCountries[highlightIdx]) {
      e.preventDefault();
      selectCountry(filteredCountries[highlightIdx]);
    }
  };

  const countryTrigger = (
    <button
      type="button"
      disabled={isFieldDisabled}
      onMouseDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onClick={(e) => {
        e.stopPropagation();
        if (!isFieldDisabled) {
          setOpen((prev) => !prev);
        }
      }}
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-label={t('Select country code')}
      className="flex items-center gap-1 pr-2 mr-1 border-r border-gray-200 dark:border-gray-700 text-[12px] lg:text-[13px] font-medium text-gray-800 dark:text-gray-200 hover:text-gray-950 dark:hover:text-white shrink-0 cursor-pointer select-none disabled:opacity-50 disabled:cursor-not-allowed"
    >
      <span className="text-[10px] font-bold px-1 py-0.5 rounded bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300">
        {selectedCountry.iso}
      </span>
      <span className="font-mono">+{selectedCountry.dialCode}</span>
      <LuChevronDown className={`w-3.5 h-3.5 text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`} />
    </button>
  );

  return (
    <div ref={rootRef} className="relative w-full">
      <AppInput
        ref={inputRef}
        type="tel"
        inputMode="numeric"
        label={label}
        isRequired={isRequired}
        required={required}
        isDisabled={isDisabled}
        disabled={disabled}
        value={nationalNumber}
        onChange={handleNumberChange}
        onBlur={(e) => {
          setTouched(true);
          onBlur?.(e);
        }}
        placeholder={placeholder ?? selectedCountry.example}
        isInvalid={Boolean(validationMessage)}
        errorMessage={validationMessage ? <span>{validationMessage}</span> : undefined}
        startContent={countryTrigger}
        classNames={{
          ...classNames,
          input: `font-mono ${classNames.input || ''}`.trim(),
        }}
        {...props}
      />

      {open && (
        <div
          role="listbox"
          onKeyDown={handleDropdownKeyDown}
          className="absolute left-0 top-full mt-1 z-50 w-full min-w-[260px] max-w-[360px] rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 shadow-lg overflow-hidden"
        >
          <div className="p-1.5 border-b border-gray-100 dark:border-gray-800 flex items-center gap-1.5">
            <LuSearch className="w-3.5 h-3.5 text-gray-400 ml-1 shrink-0" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setHighlightIdx(0);
              }}
              placeholder={t('Search country or code...')}
              className="w-full bg-transparent text-[12px] text-gray-900 dark:text-gray-100 placeholder:text-gray-400 py-1 pr-2 focus:outline-hidden"
            />
          </div>

          <div className="max-h-56 overflow-y-auto p-1">
            {filteredCountries.length === 0 ? (
              <div className="px-2.5 py-2 text-[12px] text-gray-400 text-center">
                {t('No matching options')}
              </div>
            ) : (
              filteredCountries.map((country, idx) => {
                const isSelected = country.iso === selectedCountry.iso;
                const isHighlighted = idx === highlightIdx;
                return (
                  <button
                    key={country.iso}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      selectCountry(country);
                    }}
                    className={`w-full text-left px-2.5 py-1.5 rounded-lg text-[12px] lg:text-[13px] flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-gray-900 text-white font-semibold'
                        : isHighlighted
                          ? 'bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-gray-100'
                          : 'text-gray-800 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className={`text-[10px] font-bold px-1 py-0.5 rounded shrink-0 ${
                          isSelected
                            ? 'bg-white/20 text-white'
                            : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300'
                        }`}
                      >
                        {country.iso}
                      </span>
                      <span className="truncate">{country.name}</span>
                    </span>
                    <span className="flex items-center gap-1.5 shrink-0 font-mono text-[11px]">
                      <span>+{country.dialCode}</span>
                      {isSelected ? <LuCheck className="w-3.5 h-3.5" /> : null}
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
