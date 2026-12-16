import React, { forwardRef } from 'react';
import { Checkbox } from '@heroui/checkbox';

/**
 * Common HeroUI checkbox styled to match DailyBikri theme accents and typography.
 */
const AppCheckbox = forwardRef(function AppCheckbox(
  {
    radius = 'sm',
    size = 'md',
    isSelected,
    checked,
    isDisabled,
    disabled = false,
    classNames = {},
    children,
    ...props
  },
  ref
) {
  const resolvedSelected = isSelected !== undefined ? isSelected : checked;

  const mergedClassNames = {
    ...classNames,
    base: `${classNames.base || ''}`.trim(),
    wrapper: [
      'before:border-gray-300 dark:before:border-gray-600',
      'group-data-[selected=true]:before:border-(--ezo-accent)',
      'after:bg-(--ezo-accent) after:text-(--ezo-accent-fg) text-(--ezo-accent-fg)',
      'group-data-[focus-visible=true]:ring-(--ezo-accent-ring)',
      classNames.wrapper || ''
    ]
      .filter(Boolean)
      .join(' '),
    label: `text-[12px] lg:text-[14px] 2xl:text-[16px] text-gray-800 dark:text-gray-200 ${classNames.label || ''}`.trim()
  };

  return (
    <Checkbox
      ref={ref}
      radius={radius}
      size={size}
      isSelected={resolvedSelected}
      isDisabled={isDisabled ?? disabled}
      classNames={mergedClassNames}
      {...props}
    >
      {children}
    </Checkbox>
  );
});

export default AppCheckbox;
