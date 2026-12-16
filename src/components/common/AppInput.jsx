import React, { forwardRef, useId } from 'react';
import { Input } from '@heroui/input';
import { LuEye, LuEyeOff } from 'react-icons/lu';
import { useTranslation } from '../../context/LanguageContext';

/**
 * Common HeroUI bordered input with outside-top label, optional label action, and password visibility toggle.
 */
const AppInput = forwardRef(function AppInput(
  {
    label,
    labelAction = null,
    variant = 'bordered',
    labelPlacement = 'outside-top',
    radius = 'md',
    size = 'md',
    classNames = {},
    id,
    type = 'text',
    showPassword = false,
    onTogglePassword,
    endContent,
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
  const generatedId = useId();
  const inputId = id || generatedId;
  const translatedLabel = typeof label === 'string' ? t(label) : label;
  const translatedPlaceholder = typeof placeholder === 'string' ? t(placeholder) : placeholder;
  const translatedDescription = typeof description === 'string' ? t(description) : description;
  const translatedError = typeof errorMessage === 'string' ? t(errorMessage) : errorMessage;
  const hasLabelAction = Boolean(translatedLabel && labelAction);

  const resolvedType =
    onTogglePassword && type === 'password' && showPassword ? 'text' : type;

  const resolvedEndContent =
    endContent ??
    (onTogglePassword ? (
      <button
        type="button"
        onClick={onTogglePassword}
        className="text-gray-400 hover:text-gray-600 p-0.5 rounded-sm cursor-pointer focus:outline-hidden"
        aria-label={showPassword ? t('Hide password') : t('Show password')}
      >
        {showPassword ? <LuEyeOff className="w-[18px] h-[18px]" /> : <LuEye className="w-[18px] h-[18px]" />}
      </button>
    ) : undefined);

  const mergedClassNames = {
    ...classNames,
    base: `${classNames.base || ''}`.trim(),
    label: `text-[12px] lg:text-[14px] 2xl:text-[16px] font-medium text-gray-700 dark:text-gray-300  ${classNames.label || ''}`.trim(),
    inputWrapper: [
      'shadow-none border',
      'data-[hover=true]:border-gray-400 dark:data-[hover=true]:border-gray-600',
      classNames.inputWrapper || ''
    ]
      .filter(Boolean)
      .join(' '),
    input: `text-[12px] lg:text-[14px] 2xl:text-[16px] text-gray-900 dark:text-gray-100 placeholder:text-gray-400 ${classNames.input || ''}`.trim(),
    description: `text-[10px] ${classNames.description || ''}`.trim(),
    errorMessage: `text-[10px] ${classNames.errorMessage || ''}`.trim()
  };

  if (hasLabelAction) {
    return (
      <div className="w-full">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={inputId}
            className={`block text-[12px] lg:text-[14px] 2xl:text-[16px] font-medium text-gray-700 dark:text-gray-300 ${isRequired ? "after:content-['*'] after:text-danger after:ms-0.5" : ''
              }`.trim()}
          >
            {translatedLabel}
          </label>
          {labelAction}
        </div>
        <Input
          ref={ref}
          id={inputId}
          type={resolvedType}
          aria-label={props['aria-label'] ? t(props['aria-label']) : (typeof translatedLabel === 'string' ? translatedLabel : undefined)}
          variant={variant}
          labelPlacement={labelPlacement}
          radius={radius}
          size={size}
          placeholder={translatedPlaceholder}
          description={translatedDescription}
          errorMessage={translatedError}
          isRequired={isRequired}
          required={required || isRequired}
          endContent={resolvedEndContent}
          classNames={mergedClassNames}
          {...props}
        />
      </div>
    );
  }

  return (
    <Input
      ref={ref}
      id={inputId}
      type={resolvedType}
      label={translatedLabel}
      variant={variant}
      labelPlacement={labelPlacement}
      radius={radius}
      size={size}
      placeholder={translatedPlaceholder}
      description={translatedDescription}
      errorMessage={translatedError}
      isRequired={isRequired}
      required={required || isRequired}
      endContent={resolvedEndContent}
      classNames={mergedClassNames}
      {...props}
    />
  );
});

export default AppInput;
