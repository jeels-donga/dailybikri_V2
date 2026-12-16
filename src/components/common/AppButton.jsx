import React, { forwardRef } from 'react';
import { Button } from '@heroui/button';

/**
 * Common HeroUI button styled to match DailyBikri theme accents and variants.
 */
const AppButton = forwardRef(function AppButton(
  {
    variant = 'solid',
    radius = 'md',
    size = 'md',
    fullWidth = false,
    isLoading = false,
    isDisabled = false,
    disabled = false,
    startContent,
    className = '',
    children,
    ...props
  },
  ref
) {
  const variantClasses =
    variant === 'bordered'
      ? 'bg-white hover:bg-gray-50 text-gray-800 border border-gray-200 font-medium shadow-none'
      : variant === 'solid'
        ? 'bg-(--ezo-accent) data-[hover=true]:bg-(--ezo-accent-hover) data-[hover=true]:!opacity-100 text-(--ezo-accent-fg) font-medium shadow-xs'
        : '';

  const sizeTextClasses =
    size === 'sm'
      ? 'text-[11px] px-2.5 h-7 min-h-7'
      : 'text-[12px] lg:text-[14px] 2xl:text-[16px]';

  return (
    <Button
      ref={ref}
      variant={variant}
      radius={radius}
      size={size}
      fullWidth={fullWidth}
      isLoading={isLoading}
      isDisabled={isDisabled || disabled}
      startContent={!isLoading ? startContent : undefined}
      className={`${variantClasses} ${sizeTextClasses} ${className}`.trim()}
      {...props}
    >
      {children}
    </Button>
  );
});

export default AppButton;
