import React from 'react';
import { useTranslation } from '../../context/LanguageContext';

/**
 * Reusable segmented mode-switch tab bar sized to its tab labels.
 */
export default function ModeSwitchTabs({
  tabs = [],
  activeId,
  onChange,
  className = '',
  buttonClassName = 'text-[12px] lg:text-[14px] 2xl:text-[16px]'
}) {
  const { t } = useTranslation();
  if (!tabs.length) return null;

  return (
    <div
      role="tablist"
      className={`flex w-fit max-w-full items-center gap-[6px] bg-gray-100 p-[2px] rounded-[20px] border border-gray-200 ${className}`.trim()}
    >
      {tabs.map((tab) => {
        const isActive = activeId === tab.id;
        const Icon = tab.icon;

        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => !isActive && onChange?.(tab.id)}
            className={`px-[12px] py-[6px] rounded-[20px] font-medium transition-colors cursor-pointer inline-flex items-center justify-center gap-[6px] shrink-0 ${isActive
              ? 'bg-white text-black shadow-xs border border-gray-300'
              : 'text-gray-500 hover:text-gray-900'
              } ${buttonClassName}`.trim()}
          >
            {Icon && <Icon className="w-[18px] h-[18px] shrink-0" />}
            <span className="whitespace-nowrap">{typeof tab.label === 'string' ? t(tab.label) : tab.label}</span>
          </button>
        );
      })}
    </div>
  );
}
