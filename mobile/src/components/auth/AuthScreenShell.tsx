import React, { useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  LuCircleAlert,
  LuCircleCheck,
  LuCircleX,
  LuClock,
  LuShield,
  LuX,
} from 'react-icons/lu';
import { ReactIcon } from '../ReactIcon';
import { ClerkPendingInfo } from '../../types';
import { useTheme } from '../../context/ThemeContext';
import { useTranslation } from '../../context/LanguageContext';
import LanguageSwitcher from '../LanguageSwitcher';
import { DailyBikriWordmark } from '../DailyBikriBrand';
import { KeyboardAwareScrollView } from '../UIPrimitives';
import {
  AuthButton,
  AuthToastPayload,
  subscribeAuthToast,
  useAuthResponsive,
} from './authShared';

export interface AuthScreenShellProps {
  subtitle?: string;
  clerkPendingInfo?: ClerkPendingInfo | null;
  localPendingInfo?: ClerkPendingInfo | null;
  onClearLocalPending?: () => void;
  onCheckClerkApproval?: () => Promise<void>;
  onClerkSignOut?: () => Promise<void>;
  onSwitchToLogin?: () => void;
  children: React.ReactNode;
}

export default function AuthScreenShell({
  subtitle = 'Retail register & counter login',
  clerkPendingInfo = null,
  localPendingInfo = null,
  onClearLocalPending,
  onCheckClerkApproval,
  onClerkSignOut,
  onSwitchToLogin,
  children,
}: AuthScreenShellProps) {
  const { tokens } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { bodyFontSize, isSmOrWider, shellWidthStyle } = useAuthResponsive();
  const [checkingApproval, setCheckingApproval] = useState(false);
  const [toastState, setToastState] = useState<AuthToastPayload | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const unsubscribe = subscribeAuthToast((payload) => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
      setToastState(payload);
      if (payload) {
        toastTimerRef.current = setTimeout(() => {
          setToastState(null);
          toastTimerRef.current = null;
        }, 5000);
      }
    });
    return () => {
      unsubscribe();
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const activePendingInfo = clerkPendingInfo || localPendingInfo;
  const isRejectedView = activePendingInfo?.status === 'rejected';
  const isApprovalPendingView = Boolean(activePendingInfo);

  const pageBg = tokens.isDark ? tokens.bg : '#f8fafc';
  const subtitleColor = tokens.isDark ? '#a1a1aa' : '#71717a';

  const handleCheckApprovalClick = async () => {
    if (!onCheckClerkApproval) return;
    setCheckingApproval(true);
    try {
      await onCheckClerkApproval();
    } finally {
      setCheckingApproval(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: pageBg }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'web' ? undefined : 'padding'}
        style={styles.flexOne}
      >
        <KeyboardAwareScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={shellWidthStyle}>
            {/* Logo, Language Switcher & Subtitle (always show DailyBikri branding when logged out) */}
            <View style={styles.brandHeader}>
              <View style={{ marginBottom: 4 }}>
                <LanguageSwitcher variant="segmented" />
              </View>
              <DailyBikriWordmark width={188} height={56} isDark={tokens.isDark} />
              <Text
                style={[
                  styles.subtitle,
                  { fontSize: bodyFontSize, color: subtitleColor },
                ]}
              >
                {t(subtitle)}
              </Text>
            </View>

            {/* Auth Box */}
            <View style={styles.authBox}>
              {isApprovalPendingView && activePendingInfo ? (
                <View style={styles.approvalContainer}>
                  <View
                    style={[
                      styles.approvalCard,
                      {
                        backgroundColor: isRejectedView
                          ? tokens.isDark
                            ? 'rgba(244, 63, 94, 0.14)'
                            : 'rgba(255, 241, 242, 0.8)'
                          : tokens.isDark
                          ? 'rgba(245, 158, 11, 0.14)'
                          : 'rgba(255, 251, 235, 0.8)',
                        borderColor: isRejectedView
                          ? tokens.isDark
                            ? 'rgba(244, 63, 94, 0.35)'
                            : '#fecdd3'
                          : tokens.isDark
                          ? 'rgba(245, 158, 11, 0.35)'
                          : '#fde68a',
                      },
                    ]}
                  >
                    <View style={styles.approvalTopRow}>
                      <View
                        style={[
                          styles.approvalIconBox,
                          {
                            backgroundColor: isRejectedView
                              ? tokens.isDark
                                ? 'rgba(244, 63, 94, 0.24)'
                                : '#ffe4e6'
                              : tokens.isDark
                              ? 'rgba(245, 158, 11, 0.24)'
                              : '#fef3c7',
                            borderColor: isRejectedView
                              ? tokens.isDark
                                ? 'rgba(244, 63, 94, 0.35)'
                                : '#fecdd3'
                              : tokens.isDark
                              ? 'rgba(245, 158, 11, 0.35)'
                              : '#fde68a',
                          },
                        ]}
                      >
                        <ReactIcon
                          icon={isRejectedView ? LuCircleX : LuClock}
                          size={16}
                          color={
                            isRejectedView
                              ? tokens.isDark
                                ? '#fda4af'
                                : '#be123c'
                              : tokens.isDark
                              ? '#fcd34d'
                              : '#b45309'
                          }
                        />
                      </View>
                      <View style={styles.approvalTextCol}>
                        <Text
                          style={[
                            styles.approvalTitle,
                            {
                              color: isRejectedView
                                ? tokens.isDark
                                  ? '#ffe4e6'
                                  : '#4c0519'
                                : tokens.isDark
                                ? '#fef3c7'
                                : '#451a03',
                            },
                          ]}
                        >
                          {t(
                            isRejectedView
                              ? 'Admin Registration Rejected'
                              : 'Super Admin Approval Pending'
                          )}
                        </Text>
                        <Text
                          style={[
                            styles.approvalMsg,
                            {
                              color: isRejectedView
                                ? tokens.isDark
                                  ? '#fda4af'
                                  : '#9f1239'
                                : tokens.isDark
                                ? '#fcd34d'
                                : '#92400e',
                            },
                          ]}
                        >
                          {activePendingInfo.message ? t(activePendingInfo.message) : ''}
                        </Text>
                      </View>
                    </View>

                    {(activePendingInfo.username || activePendingInfo.email) && (
                      <View
                        style={[
                          styles.approvalMetaRow,
                          {
                            borderTopColor: isRejectedView
                              ? tokens.isDark
                                ? 'rgba(244, 63, 94, 0.3)'
                                : 'rgba(254, 205, 211, 0.7)'
                              : tokens.isDark
                              ? 'rgba(245, 158, 11, 0.3)'
                              : 'rgba(253, 230, 138, 0.7)',
                          },
                        ]}
                      >
                        <View style={styles.approvalIdentityCol}>
                          {activePendingInfo.username ? (
                            <Text
                              style={[
                                styles.approvalMetaText,
                                {
                                  color: isRejectedView
                                    ? tokens.isDark
                                      ? '#fecdd3'
                                      : '#881337'
                                    : tokens.isDark
                                    ? '#fde68a'
                                    : '#78350f',
                                },
                              ]}
                            >
                              {t('Account:')}{' '}
                              <Text style={styles.approvalUsername}>
                                @{activePendingInfo.username}
                              </Text>
                            </Text>
                          ) : null}
                          {activePendingInfo.email ? (
                            <View style={styles.verifiedEmailRow}>
                              <ReactIcon
                                icon={LuCircleCheck}
                                size={12}
                                color={tokens.isDark ? '#6ee7b7' : '#047857'}
                              />
                              <Text
                                style={[
                                  styles.verifiedEmailText,
                                  { color: tokens.isDark ? '#6ee7b7' : '#047857' },
                                ]}
                              >
                                {t('{{email}} (Verified)', { email: activePendingInfo.email })}
                              </Text>
                            </View>
                          ) : null}
                        </View>

                        {!isRejectedView && (
                          <View
                            style={[
                              styles.awaitingBadge,
                              {
                                backgroundColor: tokens.isDark ? tokens.card : '#ffffff',
                                borderColor: tokens.isDark
                                  ? 'rgba(245, 158, 11, 0.35)'
                                  : '#fde68a',
                              },
                            ]}
                          >
                            <ReactIcon
                              icon={LuShield}
                              size={12}
                              color={tokens.isDark ? '#fcd34d' : '#92400e'}
                            />
                            <Text
                              style={[
                                styles.awaitingBadgeText,
                                { color: tokens.isDark ? '#fcd34d' : '#92400e' },
                              ]}
                            >
                              {t('Awaiting Super Admin')}
                            </Text>
                          </View>
                        )}
                      </View>
                    )}
                  </View>

                  <View style={styles.approvalActions}>
                    {clerkPendingInfo && !isRejectedView && onCheckClerkApproval ? (
                      <AuthButton
                        title={checkingApproval ? t('Checking approval...') : t('Check Approval Status')}
                        fullWidth
                        isLoading={checkingApproval}
                        startIcon="refresh-cw"
                        onPress={handleCheckApprovalClick}
                      />
                    ) : null}

                    <AuthButton
                      title={clerkPendingInfo ? t('Sign out & Switch Account') : t('Back to Sign In')}
                      variant="bordered"
                      fullWidth
                      startIcon="arrow-left"
                      onPress={async () => {
                        if (clerkPendingInfo && onClerkSignOut) {
                          await onClerkSignOut();
                        }
                        onClearLocalPending?.();
                        onSwitchToLogin?.();
                      }}
                    />
                  </View>
                </View>
              ) : (
                children
              )}
            </View>
          </View>
        </KeyboardAwareScrollView>
      </KeyboardAvoidingView>

      {toastState ? (
        <View
          pointerEvents="box-none"
          style={[
            styles.toastHost,
            {
              top: Math.max(insets.top, 8) + 8,
              alignItems: isSmOrWider ? 'flex-end' : 'center',
            },
          ]}
        >
          <View
            style={[
              styles.toastCard,
              {
                backgroundColor: tokens.isDark ? '#18181b' : '#ffffff',
                borderColor:
                  toastState.type === 'error'
                    ? tokens.isDark
                      ? 'rgba(244, 63, 94, 0.45)'
                      : '#fecaca'
                    : tokens.isDark
                    ? 'rgba(16, 185, 129, 0.45)'
                    : '#a7f3d0',
              },
            ]}
          >
            <ReactIcon
              icon={toastState.type === 'error' ? LuCircleAlert : LuCircleCheck}
              size={18}
              color={
                toastState.type === 'error'
                  ? tokens.isDark
                    ? '#fda4af'
                    : '#dc2626'
                  : tokens.isDark
                  ? '#6ee7b7'
                  : '#059669'
              }
              style={{ marginTop: 1 }}
            />
            <Text
              style={[
                styles.toastText,
                { color: tokens.isDark ? '#f4f4f5' : '#18181b' },
              ]}
            >
              {toastState.message ? t(toastState.message) : ''}
            </Text>
            <TouchableOpacity
              onPress={() => setToastState(null)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityLabel={t('Close notification')}
            >
              <ReactIcon
                icon={LuX}
                size={15}
                color={tokens.isDark ? '#a1a1aa' : '#71717a'}
              />
            </TouchableOpacity>
          </View>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  flexOne: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 16,
  },
  brandHeader: {
    alignItems: 'center',
    marginBottom: 12,
  },
  subtitle: {
    textAlign: 'center',
  },
  authBox: {
    borderRadius: 20,
  },
  approvalContainer: {
    gap: 16,
  },
  approvalCard: {
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    gap: 10,
  },
  approvalTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  approvalIconBox: {
    width: 32,
    height: 32,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  approvalTextCol: {
    flex: 1,
    minWidth: 0,
  },
  approvalTitle: {
    fontSize: 14,
    fontWeight: '600',
  },
  approvalMsg: {
    fontSize: 12,
    marginTop: 4,
    lineHeight: 19,
  },
  approvalMetaRow: {
    paddingTop: 8,
    borderTopWidth: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  approvalIdentityCol: {
    gap: 2,
    flexShrink: 1,
  },
  approvalMetaText: {
    fontSize: 11,
  },
  approvalUsername: {
    fontWeight: '700',
    fontFamily: Platform.OS === 'web' ? "'Roboto', sans-serif" : undefined,
  },
  verifiedEmailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  verifiedEmailText: {
    fontSize: 11,
    fontWeight: '500',
  },
  awaitingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: 1,
  },
  awaitingBadgeText: {
    fontSize: 11,
    fontWeight: '500',
  },
  approvalActions: {
    gap: 8,
  },
  toastHost: {
    position: 'absolute',
    left: 12,
    right: 12,
    zIndex: 999,
  },
  toastCard: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 6,
  },
  toastText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
  },
});
