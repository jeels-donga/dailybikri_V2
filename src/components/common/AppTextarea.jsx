import React, { forwardRef } from 'react';
import { Textarea } from '@heroui/input';
import { useTranslation } from '../../context/LanguageContext';

/**
 * Common HeroUI bordered textarea with outside-top label matching DailyBikri field styling.
 */
const AppTextarea = forwardRef(function AppTextarea(
  {
    label,
    variant = 'bordered',
    labelPlacement = 'outside-top',
    radius = 'md',
    size = 'md',
    minRows = 3,
    classNames = {},
    isRequired = false,
    required = false,
    placeholder,
    description,
    errorMessage,
    ...props
  },
  ref
) {
  const { t } = useTranslation();
  const translatedLabel = typeof label === 'string' ? t(label) : label;
  const translatedPlaceholder = typeof placeholder === 'string' ? t(placeholder) : placeholder;
  const translatedDescription = typeof description === 'string' ? t(description) : description;
  const translatedError = typeof errorMessage === 'string' ? t(errorMessage) : errorMessage;
  const mergedClassNames = {
    ...classNames,
    base: `${classNames.base || ''}`.trim(),
    label: `text-[12px] lg:text-[14px] 2xl:text-[16px] font-medium text-gray-700 dark:text-gray-300 ${classNames.label || ''}`.trim(),
    inputWrapper: [
      'shadow-none border py-2',
      'data-[hover=true]:border-gray-400 dark:data-[hover=true]:border-gray-600',
      classNames.inputWrapper || ''
    ]
      .filter(Boolean)
      .join(' '),
    input: `text-[12px] lg:text-[14px] 2xl:text-[16px] text-gray-900 dark:text-gray-100 placeholder:text-gray-400 ${classNames.input || ''}`.trim(),
    description: `text-[10px] ${classNames.description || ''}`.trim(),
    errorMessage: `text-[10px] ${classNames.errorMessage || ''}`.trim()
  };

  return (
    <Textarea
      ref={ref}
      label={translatedLabel}
      placeholder={translatedPlaceholder}
      description={translatedDescription}
      errorMessage={translatedError}
      variant={variant}
      labelPlacement={labelPlacement}
      radius={radius}
      size={size}
      minRows={minRows}
      isRequired={isRequired}
      required={required || isRequired}
      classNames={mergedClassNames}
      {...props}
    />
  );
});

export default AppTextarea;
