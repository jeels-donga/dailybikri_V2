import React, { useEffect, useState } from 'react';
import { Modal, StyleSheet, Text, View } from 'react-native';
import { STAFF_MANAGER_ROLES } from '../utils/roles';
import { useTheme } from '../context/ThemeContext';
import { useResponsive } from '../utils/responsive';
import { useTranslation } from '../context/LanguageContext';
import { apiFetch } from '../services/api';
import { formatIndianCurrency } from '../utils/formatters';
import { CreditLimitEvaluation } from '../utils/invoiceAutomation';
import { UserRole } from '../types';
import {
  KeyboardAwareScrollView,
  KeyboardModalOverlay,
  LabeledInput,
  ModalHeader,
  ThemedButton,
} from './UIPrimitives';

export interface CreditLimitModalEvaluation extends Partial<CreditLimitEvaluation> {
  customerId?: string;
  customerName?: string;
  creditLimit: number;
  previousCredit: number;
  newDueAmount: number;
  projectedCredit: number;
  exceededBy: number;
}

export interface CreditOverrideApprovalPayload {
  adminCreditOverride?: boolean;
  adminOverrideToken?: string;
  approvedByName?: string;
}

interface Props {
  visible: boolean;
  evaluation: CreditLimitModalEvaluation | null;
  userRole?: UserRole | string;
  onClose: () => void;
  onApproved: (approval: CreditOverrideApprovalPayload) => Promise<void> | void;
}

export default function CreditLimitApprovalModal({
  visible,
  evaluation,
  userRole,
  onClose,
  onApproved,
}: Props) {
  const { tokens } = useTheme();
  const r = useResponsive();
  const { t } = useTranslation();

  const isAdminSession = Boolean(userRole && STAFF_MANAGER_ROLES.includes(userRole as UserRole));
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (visible) {
      setIdentifier('');
      setPassword('');
      setErrorMsg('');
      setSubmitting(false);
    }
  }, [visible]);

  const handleConfirmDirect = async () => {
    setErrorMsg('');
    setSubmitting(true);
    try {
      await onApproved({ adminCreditOverride: true });
    } catch (err) {
      setErrorMsg((err as Error)?.message || t('Could not complete override confirmation.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyAdmin = async () => {
    setErrorMsg('');
    if (!identifier.trim() || !password) {
      setErrorMsg(t('Enter Store Admin username/phone/email and password.'));
      return;
    }

    setSubmitting(true);
    try {
      const { res, data } = await apiFetch<{
        success?: boolean;
        overrideToken?: string;
        approvedBy?: { name?: string; username?: string };
        message?: string;
      }>('/api/auth/verify-admin-override', {
        method: 'POST',
        silent: true,
        body: JSON.stringify({
          identifier: identifier.trim(),
          password,
          customerId: evaluation?.customerId || '',
        }),
      });
      if (!res.ok || !data?.success || !data?.overrideToken) {
        setErrorMsg(data?.message || t('Invalid Admin credentials.'));
        setSubmitting(false);
        return;
      }

      await onApproved({
        adminOverrideToken: data.overrideToken,
        approvedByName: data.approvedBy?.name || data.approvedBy?.username || 'Admin',
      });
    } catch (err) {
      setErrorMsg((err as Error)?.message || t('Verification failed. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSafeClose = () => {
    if (!submitting) onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleSafeClose}>
      <KeyboardModalOverlay style={styles.overlay}>
        <View
          style={[
            styles.card,
            r.modalCardStyle(false),
            { backgroundColor: tokens.card, borderColor: tokens.amberBorder },
          ]}
        >
          <ModalHeader
            title={t('Khata Credit Limit Exceeded')}
            subtitle={t('Admin confirmation required to save this bill')}
            onClose={handleSafeClose}
          />
          <KeyboardAwareScrollView bounces={false} contentContainerStyle={{ padding: 14, gap: 12 }}>
            {evaluation && (
              <View
                style={[
                  styles.summaryBox,
                  { backgroundColor: tokens.amberBg, borderColor: tokens.amberBorder },
                ]}
              >
                <View style={styles.rowBetween}>
                  <Text style={{ fontSize: 12, color: tokens.textSecondary }}>{t('Customer')}</Text>
                  <Text style={{ fontSize: 12.5, fontWeight: '800', color: tokens.text }}>
                    {evaluation.customerName || t('Khata Customer')}
                  </Text>
                </View>
                <View style={styles.rowBetween}>
                  <Text style={{ fontSize: 12, color: tokens.textSecondary }}>{t('Previous Khata Credit')}</Text>
                  <Text style={{ fontSize: 12.5, fontWeight: '700', color: tokens.text }}>
                    ₹{formatIndianCurrency(evaluation.previousCredit)}
                  </Text>
                </View>
                <View style={styles.rowBetween}>
                  <Text style={{ fontSize: 12, color: tokens.textSecondary }}>{t('+ Current Bill Credit')}</Text>
                  <Text style={{ fontSize: 12.5, fontWeight: '700', color: tokens.amberText }}>
                    + ₹{formatIndianCurrency(evaluation.newDueAmount)}
                  </Text>
                </View>
                <View style={[styles.rowBetween, { borderTopWidth: 1, borderTopColor: tokens.amberBorder, paddingTop: 6 }]}>
                  <Text style={{ fontSize: 12.5, fontWeight: '700', color: tokens.text }}>
                    {t('Total Credit After Bill')}
                  </Text>
                  <Text style={{ fontSize: 13.5, fontWeight: '900', color: tokens.roseText }}>
                    ₹{formatIndianCurrency(evaluation.projectedCredit)}
                  </Text>
                </View>
                <View style={styles.rowBetween}>
                  <Text style={{ fontSize: 12, color: tokens.textSecondary }}>{t('Approved Credit Limit')}</Text>
                  <Text style={{ fontSize: 12.5, fontWeight: '700', color: tokens.text }}>
                    ₹{formatIndianCurrency(evaluation.creditLimit)}
                  </Text>
                </View>
                <View style={styles.rowBetween}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.roseText }}>{t('Exceeded By')}</Text>
                  <Text style={{ fontSize: 13, fontWeight: '900', color: tokens.roseText }}>
                    ₹{formatIndianCurrency(evaluation.exceededBy)}
                  </Text>
                </View>
              </View>
            )}

            {errorMsg ? (
              <View
                style={{
                  padding: 10,
                  borderRadius: 8,
                  backgroundColor: tokens.roseBg,
                  borderWidth: 1,
                  borderColor: tokens.roseBorder,
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: '600', color: tokens.roseText }}>{errorMsg}</Text>
              </View>
            ) : null}

            {isAdminSession ? (
              <View style={{ gap: 10 }}>
                <Text style={{ fontSize: 12, color: tokens.emeraldText, fontWeight: '600' }}>
                  {t('You are logged in as Admin. Confirm to override the credit limit and save this invoice.')}
                </Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <ThemedButton title={t('Cancel')} variant="secondary" disabled={submitting} onPress={onClose} />
                  </View>
                  <View style={{ flex: 1.5 }}>
                    <ThemedButton
                      title={t('Confirm & Save Bill (Admin)')}
                      variant="primary"
                      loading={submitting}
                      onPress={handleConfirmDirect}
                    />
                  </View>
                </View>
              </View>
            ) : (
              <View style={{ gap: 10 }}>
                <Text style={{ fontSize: 12.5, fontWeight: '700', color: tokens.text }}>
                  {t('Ask Store Admin to confirm & authorize')}
                </Text>
                <LabeledInput
                  label={t('Admin Username, Email, or Mobile')}
                  value={identifier}
                  onChangeText={setIdentifier}
                  autoCapitalize="none"
                  placeholder={t('Enter Store Admin ID')}
                />
                <LabeledInput
                  label={t('Admin Password')}
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry
                  placeholder="••••••••"
                />
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <ThemedButton title={t('Cancel')} variant="secondary" disabled={submitting} onPress={onClose} />
                  </View>
                  <View style={{ flex: 1.5 }}>
                    <ThemedButton
                      title={t('Verify Admin & Save Bill')}
                      variant="primary"
                      loading={submitting}
                      onPress={handleVerifyAdmin}
                    />
                  </View>
                </View>
              </View>
            )}
          </KeyboardAwareScrollView>
        </View>
      </KeyboardModalOverlay>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.62)',
    justifyContent: 'center',
    padding: 16,
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
    maxHeight: '100%',
    flexShrink: 1,
  },
  summaryBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    gap: 6,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
});
