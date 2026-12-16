import React, { useEffect, useRef, useState } from 'react';
import { LuCheck, LuChevronDown, LuGlobe } from 'react-icons/lu';
import { useLanguage } from '../../context/LanguageContext';

export default function LanguageSwitcher({
  variant = 'dropdown',
  tone = 'app',
  onChange,
  className = '',
}) {
  const { language, languageOption, languages, setLanguage, t } = useLanguage();
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const handlePointerDown = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const handleSelect = (code) => {
    setOpen(false);
    if (onChange) {
      onChange(code);
    } else {
      setLanguage(code, { persistLocal: true, source: 'user' });
    }
  };

  if (variant === 'segmented') {
    const isWebsite = tone === 'website';
    return (
      <div
        role="group"
        aria-label={t('Select language')}
        className={`inline-flex items-center rounded-xl p-1 border ${
          isWebsite
            ? 'border-[#022159]/12 bg-[#efe9df]/80'
            : 'border-gray-200 bg-gray-100/80'
        } ${className}`.trim()}
      >
        {languages.map((opt) => {
          const active = opt.code === language;
          return (
            <button
              key={opt.code}
              type="button"
              onClick={() => handleSelect(opt.code)}
              aria-pressed={active}
              className={`px-2.5 py-1 rounded-lg text-[11px] sm:text-xs font-medium transition-all cursor-pointer ${
                active
                  ? isWebsite
                    ? 'no-theme-accent bg-[#022159] text-white shadow-xs'
                    : 'theme-accent bg-gray-900 text-white shadow-xs'
                  : isWebsite
                    ? 'text-[#4b5565] hover:text-[#171c26]'
                    : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              {opt.nativeName}
            </button>
          );
        })}
      </div>
    );
  }

  const isWebsite = tone === 'website';

  return (
    <div ref={containerRef} className={`relative ${className}`.trim()}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={t('Select language')}
        title={t('Language: {{name}}', { name: languageOption.nativeName })}
        className={
          isWebsite
            ? 'inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#022159]/15 bg-[#fdfbf7] px-2.5 text-xs sm:text-[13px] font-medium text-[#171c26] hover:bg-[#efe9df] transition-colors cursor-pointer'
            : 'inline-flex h-[30px] items-center gap-1.5 px-2.5 rounded-[20px] border border-gray-200 text-[11px] lg:text-xs font-semibold text-gray-700 theme-hover-item transition-colors cursor-pointer shadow-xs'
        }
      >
        <LuGlobe className="w-[15px] h-[15px] shrink-0 opacity-80" />
        <span>{isWebsite ? languageOption.nativeName : languageOption.shortLabel}</span>
        <LuChevronDown className={`w-3.5 h-3.5 shrink-0 opacity-70 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          role="menu"
          className={`absolute right-0 top-full mt-2 w-44 rounded-xl border shadow-lg z-50 p-1 ${
            isWebsite
              ? 'bg-[#fdfbf7] border-[#022159]/15'
              : 'bg-white border-gray-200'
          }`}
        >
          {languages.map((opt) => {
            const active = opt.code === language;
            return (
              <button
                key={opt.code}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                onClick={() => handleSelect(opt.code)}
                className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? isWebsite
                      ? 'bg-[#022159]/8 text-[#022159] font-semibold'
                      : 'theme-soft-bg theme-text font-semibold'
                    : isWebsite
                      ? 'text-[#4b5565] hover:bg-[#efe9df]/80 hover:text-[#171c26]'
                      : 'text-gray-700 theme-hover-item'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-mono text-[10px] opacity-70 w-5 text-left">{opt.shortLabel}</span>
                  <span className="truncate">{opt.nativeName}</span>
                </div>
                {active && <LuCheck className="w-3.5 h-3.5 shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
