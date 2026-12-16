import React, { useEffect, useMemo } from 'react';
import { LuChevronDown } from 'react-icons/lu';
import {
  formatFinancialAccountOptionLabel,
  mapModeToBookChannel,
  resolveFinancialAccountSelection
} from '../../../shared/cashBankAutomation';
import { useTranslation } from '../../context/LanguageContext';

/**
 * Reusable Cash / Bank / UPI account selector for Supplier & Purchase payment forms.
 * Auto-preselects the default active BANK/UPI account whenever a non-cash mode is active.
 */
export default function PaymentAccountSelector({
  financialAccounts = [],
  paymentMode = 'Cash',
  accountId = '',
  onChangeAccountId,
  directionSign = '-',
  showCashSummary = true,
  className = ''
}) {
  const { t } = useTranslation();
  const mappedChannel = mapModeToBookChannel(paymentMode);

  const selection = useMemo(
    () => resolveFinancialAccountSelection(financialAccounts, paymentMode),
    [financialAccounts, paymentMode]
  );

  useEffect(() => {
    if (!mappedChannel || typeof onChangeAccountId !== 'function') return;
    if (selection.accounts.length === 0) {
      if (accountId) onChangeAccountId('');
      return;
    }
    const stillValid = selection.accounts.some(
      (acc) => String(acc?.id || acc?._id || '') === String(accountId || '')
    );
    if (!stillValid && selection.defaultAccountId) {
      onChangeAccountId(selection.defaultAccountId);
    }
  }, [mappedChannel, selection, accountId, onChangeAccountId]);

  if (!mappedChannel) return null;

  if (selection.channel === 'CASH') {
    if (!showCashSummary) return null;
    return (
      <div
        className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200/80 text-xs ${className}`}
      >
        <span className="font-semibold text-emerald-800">
          {t('Cash in Hand')} ({directionSign})
        </span>
        <span className="text-emerald-700 font-medium truncate">
          {selection.defaultAccount?.name || t('Cash Drawer')}
        </span>
      </div>
    );
  }

  const fallbackLabel =
    selection.channel === 'UPI' ? t('Primary UPI') : t('Primary Bank');
  const label =
    selection.channel === 'UPI'
      ? t('UPI Account')
      : String(paymentMode).toLowerCase() === 'card'
        ? t('Card Settlement Bank')
        : t('Bank Account');

  return (
    <div className={className}>
      <label className="block font-semibold text-gray-700 mb-1 text-xs">{label}</label>
      <div className="relative">
        <select
          value={accountId || selection.defaultAccountId || ''}
          onChange={(e) => onChangeAccountId?.(e.target.value)}
          className="w-full appearance-none pl-3 pr-8 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold text-gray-800 focus:outline-hidden"
        >
          {selection.accounts.length === 0 ? (
            <option value="">{fallbackLabel}</option>
          ) : (
            selection.accounts.map((acc) => {
              const aid = String(acc._id || acc.id || '');
              const baseLabel = formatFinancialAccountOptionLabel(
                acc,
                selection.channel,
                fallbackLabel
              );
              return (
                <option key={aid} value={aid}>
                  {acc.isDefault ? `${baseLabel} (${t('Default')})` : baseLabel}
                </option>
              );
            })
          )}
        </select>
        <LuChevronDown className="w-3.5 h-3.5 text-gray-400 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
      </div>
    </div>
  );
}
