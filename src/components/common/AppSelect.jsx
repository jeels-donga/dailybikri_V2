import React, { forwardRef } from 'react';
import { Select, SelectItem } from '@heroui/select';
import { useTranslation } from '../../context/LanguageContext';

/**
 * Common HeroUI bordered dropdown (Select) supporting single and multi-select modes.
 */
const AppSelect = forwardRef(function AppSelect(
  {
    label,
    options = null,
    children,
    variant = 'bordered',
    labelPlacement = 'outside-top',
    radius = 'md',
    size = 'md',
    selectionMode,
    multiple = false,
    disallowEmptySelection,
    value,
    selectedKeys,
    defaultSelectedKeys,
    onChange,
    onSelectionChange,
    onValuesChange,
    classNames = {},
    listboxProps = {},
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
  const isMultiple = selectionMode === 'multiple' || Boolean(multiple);
  const resolvedSelectionMode = selectionMode || (isMultiple ? 'multiple' : 'single');
  const resolvedDisallowEmpty =
    disallowEmptySelection !== undefined ? disallowEmptySelection : !isMultiple;
  const translatedLabel = typeof label === 'string' ? t(label) : label;
  const translatedPlaceholder = typeof placeholder === 'string' ? t(placeholder) : placeholder;
  const translatedDescription = typeof description === 'string' ? t(description) : description;
  const translatedError = typeof errorMessage === 'string' ? t(errorMessage) : errorMessage;

  let resolvedSelectedKeys;
  if (selectedKeys !== undefined) {
    resolvedSelectedKeys = selectedKeys;
  } else if (value !== undefined) {
    if (isMultiple) {
      const list = Array.isArray(value)
        ? value
        : value instanceof Set
          ? Array.from(value)
          : value !== '' && value != null
            ? String(value).split(',').filter(Boolean)
            : [];
      resolvedSelectedKeys = list.map((item) => String(item));
    } else {
      resolvedSelectedKeys = value !== '' && value != null ? [String(value)] : [];
    }
  }

  const handleSelectionChange = (keys) => {
    onSelectionChange?.(keys);
    if (onValuesChange) {
      if (keys === 'all') {
        const allKeys = (options || []).map((opt) => String(opt.value ?? opt.key ?? opt));
        onValuesChange(allKeys);
      } else {
        onValuesChange(Array.from(keys).map(String));
      }
    }
  };

  const mergedClassNames = {
    ...classNames,
    base: `${classNames.base || ''}`.trim(),
    label: `text-[12px] lg:text-[14px] 2xl:text-[16px] font-medium text-gray-700 dark:text-gray-300 ${classNames.label || ''}`.trim(),
    trigger: [
      'shadow-none border',
      'data-[hover=true]:border-gray-400 dark:data-[hover=true]:border-gray-600',
      'data-[open=true]:border-(--ezo-accent) data-[focus=true]:border-(--ezo-accent) data-[focus=true]:data-[hover=true]:border-(--ezo-accent)',
      classNames.trigger || ''
    ]
      .filter(Boolean)
      .join(' '),
    value: `text-[12px] lg:text-[14px] 2xl:text-[16px] text-gray-900 dark:text-gray-100 group-data-[has-value=true]:text-gray-900 dark:group-data-[has-value=true]:text-gray-100 ${classNames.value || ''}`.trim(),
    popoverContent: `bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 shadow-lg rounded-xl font-sans ${classNames.popoverContent || ''}`.trim(),
    description: `text-[10px] ${classNames.description || ''}`.trim(),
    errorMessage: `text-[10px] ${classNames.errorMessage || ''}`.trim()
  };

  const mergedListboxProps = {
    ...listboxProps,
    itemClasses: {
      ...listboxProps.itemClasses,
      base: `text-[12px] lg:text-[14px] 2xl:text-[16px] font-sans text-gray-800 dark:text-gray-200 ${listboxProps.itemClasses?.base || ''}`.trim()
    }
  };

  return (
    <Select
      ref={ref}
      label={translatedLabel}
      placeholder={translatedPlaceholder}
      description={translatedDescription}
      errorMessage={translatedError}
      variant={variant}
      labelPlacement={labelPlacement}
      radius={radius}
      size={size}
      selectionMode={resolvedSelectionMode}
      disallowEmptySelection={resolvedDisallowEmpty}
      selectedKeys={resolvedSelectedKeys}
      defaultSelectedKeys={defaultSelectedKeys}
      onChange={onChange}
      onSelectionChange={onSelectionChange || onValuesChange ? handleSelectionChange : undefined}
      isRequired={isRequired}
      required={required || isRequired}
      classNames={mergedClassNames}
      listboxProps={mergedListboxProps}
      {...props}
    >
      {children ??
        (options || []).map((opt) => {
          const itemKey = String(opt.value ?? opt.key ?? opt);
          const rawLabel = opt.label ?? opt.name ?? String(opt);
          const itemLabel = typeof rawLabel === 'string' ? t(rawLabel) : rawLabel;
          return (
            <SelectItem key={itemKey} textValue={typeof itemLabel === 'string' ? itemLabel : itemKey}>
              {itemLabel}
            </SelectItem>
          );
        })}
    </Select>
  );
});

export default AppSelect;
