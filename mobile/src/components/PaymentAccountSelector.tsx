import React, { useEffect, useMemo } from 'react';
import { Text, View } from 'react-native';
import type { FinancialAccount } from '../types';
import { useTheme } from '../context/ThemeContext';
import { useTranslation } from '../context/LanguageContext';
import {
  formatFinancialAccountOptionLabel,
  mapModeToBookChannel,
  resolveFinancialAccountSelection,
} from '../utils/cashBankAutomation';
import { HorizontalChips } from './UIPrimitives';

export interface PaymentAccountSelectorProps {
  financialAccounts?: FinancialAccount[];
  paymentMode: string;
  accountId: string;
  onChangeAccountId: (id: string) => void;
  directionSign?: '+' | '-';
  showCashSummary?: boolean;
}

/**
 * Reusable Mobile Cash / Bank / UPI account selector for Supplier & Purchase payments.
 * Auto-selects the active default BANK/UPI account whenever a bank/UPI method is active.
 */
export default function PaymentAccountSelector({
  financialAccounts = [],
  paymentMode,
  accountId,
  onChangeAccountId,
  directionSign = '-',
  showCashSummary = true,
}: PaymentAccountSelectorProps) {
  const { t } = useTranslation();
  const { tokens } = useTheme();
  const mappedChannel = mapModeToBookChannel(paymentMode);

  const selection = useMemo(
    () => resolveFinancialAccountSelection(financialAccounts, paymentMode),
    [financialAccounts, paymentMode]
  );

  useEffect(() => {
    if (!mappedChannel) return;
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
      <View
        style={{
          paddingHorizontal: 10,
          paddingVertical: 8,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: tokens.emeraldText + '40',
          backgroundColor: tokens.emeraldText + '12',
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}
      >
        <Text style={{ fontSize: 11.5, fontWeight: '700', color: tokens.emeraldText }}>
          {t('Cash in Hand')} ({directionSign})
        </Text>
        <Text style={{ fontSize: 11.5, fontWeight: '600', color: tokens.text }}>
          {selection.defaultAccount?.name || t('Cash Drawer')}
        </Text>
      </View>
    );
  }

  const fallbackLabel = selection.channel === 'UPI' ? t('Primary UPI') : t('Primary Bank');
  const label =
    selection.channel === 'UPI'
      ? t('UPI Account')
      : String(paymentMode).toLowerCase() === 'card'
        ? t('Card Settlement Bank')
        : t('Bank Account');

  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontSize: 11.5, fontWeight: '600', color: tokens.textSecondary }}>{label}</Text>
      {selection.accounts.length > 0 ? (
        <HorizontalChips
          options={selection.accounts.map((acc) => {
            const aid = String(acc.id || acc._id || '');
            const baseLabel = formatFinancialAccountOptionLabel(
              acc,
              selection.channel,
              fallbackLabel
            );
            return {
              id: aid,
              label: acc.isDefault ? `${baseLabel} (${t('Default')})` : baseLabel,
            };
          })}
          selected={accountId || selection.defaultAccountId}
          onSelect={onChangeAccountId}
        />
      ) : (
        <View
          style={{
            paddingHorizontal: 10,
            paddingVertical: 8,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: tokens.border,
            backgroundColor: tokens.cardSecondary,
          }}
        >
          <Text style={{ fontSize: 11.5, fontWeight: '600', color: tokens.textSecondary }}>
            {fallbackLabel}
          </Text>
        </View>
      )}
    </View>
  );
}
