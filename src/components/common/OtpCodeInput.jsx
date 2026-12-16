import React, { useRef } from 'react';
import { useTranslation } from '../../context/LanguageContext';

/**
 * 6-cell segmented numeric OTP input supporting typing, backspace navigation, arrow keys, and paste.
 */
export default function OtpCodeInput({
  value = '',
  onChange,
  length = 6,
  autoFocus = false,
  disabled = false,
  label = '',
  ariaLabel = '6-digit verification code'
}) {
  const { t } = useTranslation();
  const translatedLabel = typeof label === 'string' && label ? t(label) : label;
  const translatedAriaLabel = typeof ariaLabel === 'string' ? t(ariaLabel) : ariaLabel;
  const inputRefs = useRef([]);
  const cleanValue = String(value || '').replace(/\D/g, '').slice(0, length);
  const digits = Array.from({ length }, (_, idx) => cleanValue[idx] || '');

  const focusIndex = (idx) => {
    const clamped = Math.max(0, Math.min(length - 1, idx));
    inputRefs.current[clamped]?.focus();
  };

  const commitDigits = (nextDigits, focusTargetIdx) => {
    const joined = nextDigits.join('').replace(/\D/g, '').slice(0, length);
    onChange?.(joined);
    if (typeof focusTargetIdx === 'number') {
      requestAnimationFrame(() => focusIndex(focusTargetIdx));
    }
  };

  const handleCellChange = (idx, rawInput) => {
    const incoming = String(rawInput || '').replace(/\D/g, '');
    if (!incoming) {
      const next = [...digits];
      next[idx] = '';
      commitDigits(next);
      return;
    }

    // Handle multi-digit autofill or paste typed into a single cell
    if (incoming.length > 1) {
      const chars = incoming.slice(0, length).split('');
      const startIdx = incoming.length >= length ? 0 : idx;
      const next = [...digits];
      for (let i = 0; i < chars.length && startIdx + i < length; i++) {
        next[startIdx + i] = chars[i];
      }
      commitDigits(next, Math.min(length - 1, startIdx + chars.length));
      return;
    }

    const next = [...digits];
    next[idx] = incoming;
    commitDigits(next, idx < length - 1 ? idx + 1 : idx);
  };

  const handleKeyDown = (idx, e) => {
    if (e.key === 'Backspace') {
      e.preventDefault();
      const next = [...digits];
      if (next[idx]) {
        next[idx] = '';
        commitDigits(next, idx);
      } else if (idx > 0) {
        next[idx - 1] = '';
        commitDigits(next, idx - 1);
      }
      return;
    }

    if (e.key === 'ArrowLeft' && idx > 0) {
      e.preventDefault();
      focusIndex(idx - 1);
      return;
    }

    if (e.key === 'ArrowRight' && idx < length - 1) {
      e.preventDefault();
      focusIndex(idx + 1);
    }
  };

  const handlePaste = (idx, e) => {
    const pasted = (e.clipboardData?.getData('text') || '').replace(/\D/g, '');
    if (!pasted) return;
    e.preventDefault();
    const startIdx = pasted.length >= length ? 0 : idx;
    const next = [...digits];
    for (let i = 0; i < pasted.length && startIdx + i < length; i++) {
      next[startIdx + i] = pasted[i];
    }
    commitDigits(next, Math.min(length - 1, startIdx + pasted.length - 1));
  };

  return (
    <div className="w-full space-y-2">
      {translatedLabel && (
        <span className="block text-[12px] lg:text-[14px] 2xl:text-[16px] font-medium text-gray-700 dark:text-gray-300">
          {translatedLabel}
        </span>
      )}
      <div
        role="group"
        aria-label={translatedAriaLabel}
        className="grid grid-cols-6 gap-2"
      >
        {digits.map((digit, idx) => (
          <input
            key={idx}
            ref={(el) => {
              inputRefs.current[idx] = el;
            }}
            type="text"
            inputMode="numeric"
            autoComplete={idx === 0 ? 'one-time-code' : 'off'}
            aria-label={t('{{label}} digit {{num}}', { label: translatedAriaLabel, num: idx + 1 })}
            autoFocus={autoFocus && idx === 0}
            disabled={disabled}
            maxLength={length}
            value={digit}
            onChange={(e) => handleCellChange(idx, e.target.value)}
            onKeyDown={(e) => handleKeyDown(idx, e)}
            onPaste={(e) => handlePaste(idx, e)}
            onFocus={(e) => e.target.select()}
            className={`h-12 w-full rounded-xl border bg-white text-center font-mono text-lg font-semibold tabular-nums text-gray-900 transition-colors focus:outline-none focus:ring-2 focus:ring-(--ezo-accent-ring) disabled:opacity-50 ${
              digit ? 'border-gray-300' : 'border-gray-200 hover:border-gray-300'
            }`}
          />
        ))}
      </div>
    </div>
  );
}
