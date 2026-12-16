import React, { useCallback, useEffect, useState } from 'react';
import {
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { LuCircleCheck } from 'react-icons/lu';
import { ReactIcon } from '../components/ReactIcon';
import {
  AuthUser,
  SubscriptionHistoryItem,
  SubscriptionRequest,
  SuperAdminStoreSummary,
  TabId,
} from '../types';
import {
  formatInrAmount,
  getCycleShortLabel,
  getPlanDefinition,
  PaidBillingCycle,
  PaidPlanTier,
  PlanDurationOption,
  StoreSubscription,
  SUBSCRIPTION_PLANS,
  SubscriptionPlanDefinition,
  TRIAL_DAYS,
} from '../utils/subscriptionPlans';
import { isSuperAdminRole } from '../utils/roles';
import { useTheme } from '../context/ThemeContext';
import { useResponsive, centeredContentStyle } from '../utils/responsive';
import { apiFetch } from '../services/api';
import { fetchAllPages } from '../utils/fetchAllPages';
import {
  Badge,
  Card,
  DateRangeFilterBar,
  EmptyState,
  HorizontalChips,
  KeyboardAwareScrollView,
  KeyboardModalOverlay,
  LabeledInput,
  ModalHeader,
  ResponsiveGrid,
  ThemedButton,
} from '../components/UIPrimitives';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, isOptimisticRecord } from '../utils/liveSync';
import { isDateInFilterRange, matchesMultiFilter } from '../utils/filterUtils';
import { MobileSubscriptionSkeleton } from '../components/ScreenSkeletons';

export interface SubscriptionScreenProps {
  authUser: AuthUser;
  subscription: StoreSubscription | null;
  onSubscriptionChanged: (nextSub: StoreSubscription | null, pendingCount?: number) => void;
  onNavigateTab?: (tab: TabId) => void;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

function formatDate(val?: string | Date | null): string {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export default function SubscriptionScreen({
  authUser,
  subscription,
  onSubscriptionChanged,
  onNavigateTab,
  onShowToast,
}: SubscriptionScreenProps) {
  const { t } = useTranslation();
  const { runOptimisticLocal } = useOptimistic();
  const { tokens } = useTheme();
  const r = useResponsive();
  const planCols = r.colsFor(1, 1, 3);
  const isSuper = isSuperAdminRole(authUser.role);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedPlanId, setSelectedPlanId] = useState<PaidPlanTier>('standard');
  const [planCycles, setPlanCycles] = useState<Record<PaidPlanTier, PaidBillingCycle>>({
    base: '3m',
    standard: '3m',
    enterprise: '3m',
  });
  const [subState, setSubState] = useState<StoreSubscription | null>(subscription);
  const [requests, setRequests] = useState<SubscriptionRequest[]>([]);
  const [history, setHistory] = useState<SubscriptionHistoryItem[]>([]);
  const [staffUsage, setStaffUsage] = useState<{ currentCount: number; maxStaff: number | null }>({
    currentCount: 0,
    maxStaff: subscription?.maxStaff ?? null,
  });

  // Super Admin state
  const [stores, setStores] = useState<SuperAdminStoreSummary[]>([]);
  const [adminRequests, setAdminRequests] = useState<SubscriptionRequest[]>([]);
  const [storeSearch, setStoreSearch] = useState('');
  const [storeStatusFilter, setStoreStatusFilter] = useState<string[]>([]);
  const [storePlanFilter, setStorePlanFilter] = useState<string[]>([]);
  const [reqSearch, setReqSearch] = useState('');
  const [reqStatusFilter, setReqStatusFilter] = useState<string[]>([]);
  const [historySearch, setHistorySearch] = useState('');
  const [historyRange, setHistoryRange] = useState('all');
  const [historyStart, setHistoryStart] = useState('');
  const [historyEnd, setHistoryEnd] = useState('');

  // Store Admin upgrade modal
  const [requestTarget, setRequestTarget] = useState<{
    plan: SubscriptionPlanDefinition;
    duration: PlanDurationOption;
  } | null>(null);
  const [paymentRef, setPaymentRef] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Super Admin activate plan modal
  const [activateStore, setActivateStore] = useState<SuperAdminStoreSummary | null>(null);
  const [activateTier, setActivateTier] = useState<PaidPlanTier>('standard');
  const [activateCycle, setActivateCycle] = useState<PaidBillingCycle>('3m');
  const [activatePayRef, setActivatePayRef] = useState('');
  const [activateNote, setActivateNote] = useState('');
  const [extendCurrent, setExtendCurrent] = useState(false);
  const [busy, setBusy] = useState(false);

  // Super Admin reject request modal
  const [rejectReq, setRejectReq] = useState<SubscriptionRequest | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const loadAll = useCallback(
    async (silent = false) => {
      try {
        const [subResult, historyResult] = await Promise.all([
          fetchAllPages<{
            success?: boolean;
            subscription?: StoreSubscription;
            requests?: SubscriptionRequest[];
            staffUsage?: { currentCount: number; maxStaff: number | null };
            pendingUpgradeRequestCount?: number;
          }>('/api/subscription', 'requests', { silent }),
          fetchAllPages<{ success?: boolean; history?: SubscriptionHistoryItem[] }>(
            '/api/subscription?paginate=history',
            'history',
            { silent, cursorParam: 'historyCursor' }
          ),
        ]);
        const { res, data } = subResult;
        if (res.ok && data.success) {
          if (data.subscription) {
            setSubState(data.subscription);
            onSubscriptionChanged(data.subscription, data.pendingUpgradeRequestCount || 0);
          }
          if (Array.isArray(data.requests)) setRequests(data.requests);
          setHistory(Array.isArray(historyResult.data?.history) ? historyResult.data.history : []);
          if (data.staffUsage) setStaffUsage(data.staffUsage);
        }

        if (isSuper) {
          const [storesResult, requestsResult] = await Promise.all([
            fetchAllPages<{
              success?: boolean;
              stores?: SuperAdminStoreSummary[];
              pendingRequestCount?: number;
            }>('/api/subscription/admin/stores', 'stores', { silent }),
            fetchAllPages<{ success?: boolean; requests?: SubscriptionRequest[] }>(
              '/api/subscription/admin/stores?paginate=requests',
              'requests',
              { silent, cursorParam: 'requestsCursor' }
            ),
          ]);
          if (storesResult.res.ok && storesResult.data.success) {
            setStores(storesResult.data.stores || []);
            setAdminRequests(requestsResult.data.requests || []);
            onSubscriptionChanged(
              data?.subscription || subState,
              storesResult.data.pendingRequestCount || 0
            );
          }
        }
      } catch (err) {
        onShowToast('error', (err as Error)?.message || t('Failed to load subscription'));
      } finally {
        setLoading(false);
      }
    },
    [isSuper]
  );

  useEffect(() => {
    loadAll(false);
  }, [loadAll]);

  const effectiveSub = subState || subscription;
  const pendingStoreReq = requests.find((r) => r.status === 'pending') || null;
  const pendingAdminReqs = adminRequests.filter((r) => r.status === 'pending');

  const handleSubmitUpgrade = async () => {
    if (!requestTarget) return;
    const targetSnap = requestTarget;
    const payRefVal = paymentRef;
    const noteVal = note;
    const tempReq: SubscriptionRequest = {
      id: createOptimisticId('subreq'),
      userId: authUser.id,
      requestedBy: authUser.id,
      storeName: authUser.name || authUser.username || 'Store',
      ownerName: authUser.name || authUser.username || '',
      ownerUsername: authUser.username || '',
      ownerPhone: authUser.phone || '',
      planTier: targetSnap.plan.id,
      billingCycle: targetSnap.duration.cycle,
      priceInr: targetSnap.duration.priceInr,
      durationMonths: targetSnap.duration.months,
      durationDays: targetSnap.duration.days,
      paymentReference: payRefVal,
      note: noteVal,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };

    setRequestTarget(null);
    setPaymentRef('');
    setNote('');
    setSubmitting(false);
    onShowToast('success', t('Upgrade request submitted!'));

    void runOptimisticLocal<SubscriptionRequest>({
      currentList: requests,
      setList: setRequests,
      actions: [
        {
          type: 'create',
          tempItem: tempReq,
          idFn: (x) => String(x?.id || ''),
        },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; message?: string }>('/api/subscription/requests', {
          method: 'POST',
          silent: true,
          body: JSON.stringify({
            planTier: targetSnap.plan.id,
            billingCycle: targetSnap.duration.cycle,
            paymentReference: payRefVal,
            note: noteVal,
          }),
        }),
      errorMessage: t('Could not submit request.'),
      silentGlobalError: true,
      onCommit: async () => {
        await loadAll(true);
      },
      onRollback: (msg) => {
        onShowToast('error', msg || t('Could not submit request.'));
      },
    });
  };

  const handleCancelRequest = async (id: string) => {
    if (!id) return;
    setBusy(false);
    onShowToast('success', t('Upgrade request cancelled.'));

    void runOptimisticLocal<SubscriptionRequest>({
      currentList: requests,
      setList: setRequests,
      actions: [
        {
          type: 'remove',
          targetId: id,
          idFn: (x) => String(x?.id || ''),
        },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; message?: string }>(`/api/subscription/requests/${id}`, {
          method: 'DELETE',
          silent: true,
        }),
      errorMessage: t('Cancel failed.'),
      silentGlobalError: true,
      onCommit: async () => {
        await loadAll(true);
      },
      onRollback: (msg) => {
        onShowToast('error', msg || t('Cancel failed.'));
      },
    });
  };

  const handleSuperActivate = async () => {
    if (!activateStore) return;
    const targetStore = activateStore;
    const tier = activateTier;
    const cycle = activateCycle;
    const payRefVal = activatePayRef;
    const noteVal = activateNote;
    const extendVal = extendCurrent;

    setActivateStore(null);
    setBusy(false);
    onShowToast('success', t('Plan activated!'));

    void runOptimisticLocal<SuperAdminStoreSummary>({
      currentList: stores,
      setList: setStores,
      actions: [
        {
          type: 'update',
          targetId: targetStore.userId,
          idFn: (x) => String(x?.userId || ''),
          patch: (st: SuperAdminStoreSummary) => ({
            ...st,
            subscription: {
              ...st.subscription,
              planTier: tier,
              billingCycle: cycle,
              status: 'active',
            },
          }),
        },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; message?: string }>(
          `/api/subscription/admin/stores/${targetStore.userId}/activate`,
          {
            method: 'POST',
            silent: true,
            body: JSON.stringify({
              planTier: tier,
              billingCycle: cycle,
              paymentReference: payRefVal,
              note: noteVal,
              extendCurrent: extendVal,
            }),
          }
        ),
      errorMessage: t('Activation failed.'),
      silentGlobalError: true,
      onCommit: async () => {
        await loadAll(true);
      },
      onRollback: (msg) => {
        onShowToast('error', msg || t('Activation failed.'));
      },
    });
  };

  const handleSuperExtendTrial = async (st: SuperAdminStoreSummary) => {
    setBusy(false);
    onShowToast('success', t('Extended trial by {{days}} days', { days: TRIAL_DAYS }));

    void runOptimisticLocal<SuperAdminStoreSummary>({
      currentList: stores,
      setList: setStores,
      actions: [
        {
          type: 'update',
          targetId: st.userId,
          idFn: (x) => String(x?.userId || ''),
          patch: (st: SuperAdminStoreSummary) => ({
            ...st,
            subscription: {
              ...st.subscription,
              status: 'trial',
            },
          }),
        },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; message?: string }>(
          `/api/subscription/admin/stores/${st.userId}/extend-trial`,
          {
            method: 'POST',
            silent: true,
            body: JSON.stringify({ days: TRIAL_DAYS }),
          }
        ),
      errorMessage: t('Extend trial failed.'),
      silentGlobalError: true,
      onCommit: async () => {
        await loadAll(true);
      },
      onRollback: (msg) => {
        onShowToast('error', msg || t('Extend trial failed.'));
      },
    });
  };

  const handleSuperExpireStore = async (st: SuperAdminStoreSummary) => {
    setBusy(false);
    onShowToast('success', t('Store marked expired.'));

    void runOptimisticLocal<SuperAdminStoreSummary>({
      currentList: stores,
      setList: setStores,
      actions: [
        {
          type: 'update',
          targetId: st.userId,
          idFn: (x) => String(x?.userId || ''),
          patch: (st: SuperAdminStoreSummary) => ({
            ...st,
            subscription: {
              ...st.subscription,
              status: 'expired',
            },
          }),
        },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; message?: string }>(
          `/api/subscription/admin/stores/${st.userId}/status`,
          {
            method: 'POST',
            silent: true,
            body: JSON.stringify({ status: 'expired' }),
          }
        ),
      errorMessage: t('Update failed.'),
      silentGlobalError: true,
      onCommit: async () => {
        await loadAll(true);
      },
      onRollback: (msg) => {
        onShowToast('error', msg || t('Update failed.'));
      },
    });
  };

  const handleSuperApproveRequest = async (reqItem: SubscriptionRequest) => {
    if (isOptimisticRecord(reqItem)) return;
    const prevStores = stores;
    setBusy(false);
    setStores((prev) =>
      prev.map((st) =>
        st.userId === reqItem.userId
          ? {
              ...st,
              subscription: {
                ...st.subscription,
                planTier: reqItem.planTier,
                billingCycle: reqItem.billingCycle,
                status: 'active',
              },
            }
          : st
      )
    );
    onShowToast('success', t('Approved and activated!'));

    void runOptimisticLocal<SubscriptionRequest>({
      currentList: adminRequests,
      setList: setAdminRequests,
      actions: [
        {
          type: 'update',
          targetId: reqItem.id,
          idFn: (x) => String(x?.id || ''),
          patch: { status: 'approved' },
        },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; message?: string }>(
          `/api/subscription/admin/requests/${reqItem.id}/approve`,
          {
            method: 'POST',
            silent: true,
            body: JSON.stringify({}),
          }
        ),
      errorMessage: t('Approve failed.'),
      silentGlobalError: true,
      onCommit: async () => {
        await loadAll(true);
      },
      onRollback: (msg) => {
        setStores(prevStores);
        onShowToast('error', msg || t('Approve failed.'));
      },
    });
  };

  const handleSuperRejectRequest = async () => {
    if (!rejectReq || isOptimisticRecord(rejectReq)) return;
    const reqItem = rejectReq;
    const reasonText = rejectReason;
    setRejectReq(null);
    setRejectReason('');
    setBusy(false);
    onShowToast('success', t('Request rejected.'));

    void runOptimisticLocal<SubscriptionRequest>({
      currentList: adminRequests,
      setList: setAdminRequests,
      actions: [
        {
          type: 'update',
          targetId: reqItem.id,
          idFn: (x) => String(x?.id || ''),
          patch: { status: 'rejected', rejectionReason: reasonText },
        },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; message?: string }>(
          `/api/subscription/admin/requests/${reqItem.id}/reject`,
          {
            method: 'POST',
            silent: true,
            body: JSON.stringify({ reason: reasonText }),
          }
        ),
      errorMessage: t('Rejection failed.'),
      silentGlobalError: true,
      onCommit: async () => {
        await loadAll(true);
      },
      onRollback: (msg) => {
        onShowToast('error', msg || t('Rejection failed.'));
      },
    });
  };

  const filteredStores = stores.filter((st) => {
    const q = storeSearch.trim().toLowerCase();
    const matchesQ =
      !q ||
      st.storeName.toLowerCase().includes(q) ||
      st.name.toLowerCase().includes(q) ||
      st.username.toLowerCase().includes(q) ||
      (st.phone || '').toLowerCase().includes(q);
    if (!matchesQ) return false;
    const subStatus = st.subscription?.isExpired
      ? 'expired'
      : st.subscription?.isTrial
        ? 'trial'
        : st.subscription?.isPaidActive
          ? 'paid'
          : 'expired';
    if (!matchesMultiFilter(storeStatusFilter, subStatus)) return false;
    if (!matchesMultiFilter(storePlanFilter, st.subscription?.planTier || 'trial')) return false;
    return true;
  });

  const filteredAdminRequests = adminRequests.filter((reqItem) => {
    if (!matchesMultiFilter(reqStatusFilter, reqItem.status || 'pending')) return false;
    const q = reqSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      (reqItem.storeName || '').toLowerCase().includes(q) ||
      (reqItem.ownerName || '').toLowerCase().includes(q) ||
      (reqItem.ownerUsername || '').toLowerCase().includes(q) ||
      (reqItem.paymentReference || '').toLowerCase().includes(q)
    );
  });

  const filteredHistory = history.filter((ev) => {
    if (!isDateInFilterRange(ev.createdAt, historyRange, historyStart, historyEnd)) return false;
    const q = historySearch.trim().toLowerCase();
    if (!q) return true;
    return (
      String(ev.action || '').toLowerCase().includes(q) ||
      String(ev.planTier || '').toLowerCase().includes(q) ||
      String(ev.note || '').toLowerCase().includes(q)
    );
  });

  if (loading) {
    return (
      <ScrollView showsVerticalScrollIndicator={false}>
        <MobileSubscriptionSkeleton />
      </ScrollView>
    );
  }

  return (
    <ScrollView
      contentContainerStyle={[
        styles.scroll,
        centeredContentStyle(r),
        { paddingHorizontal: r.paddingX },
      ]}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={async () => {
            setRefreshing(true);
            await loadAll(true);
            setRefreshing(false);
          }}
        />
      }
      showsVerticalScrollIndicator={false}
    >
      {/* Super Admin Console */}
      {isSuper && (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {[
              { label: 'Total Stores', val: stores.length, color: tokens.text },
              {
                label: 'Active Paid',
                val: stores.filter((s) => s.subscription?.isPaidActive).length,
                color: tokens.emeraldText,
              },
              {
                label: 'On Trial',
                val: stores.filter((s) => s.subscription?.isTrial && !s.subscription?.isExpired).length,
                color: tokens.amberText,
              },
              {
                label: 'Expired',
                val: stores.filter((s) => s.subscription?.isExpired).length,
                color: tokens.roseText,
              },
              {
                label: 'Requests',
                val: pendingAdminReqs.length,
                color: tokens.blueText,
              },
            ].map((k) => (
              <View
                key={k.label}
                style={[styles.kpiCard, { backgroundColor: tokens.card, borderColor: tokens.border }]}
              >
                <Text style={{ fontSize: 10.5, fontWeight: '600', color: tokens.textMuted }}>{t(k.label)}</Text>
                <Text style={{ fontSize: 18, fontWeight: '900', color: k.color }}>{k.val}</Text>
              </View>
            ))}
          </ScrollView>

          <Card style={{ gap: 10 }}>
            <Text style={[styles.sectionTitle, { color: tokens.text }]}>
              {t('Plan Upgrade Requests ({{count}} pending)', { count: pendingAdminReqs.length })}
            </Text>
            <LabeledInput
              value={reqSearch}
              onChangeText={setReqSearch}
              leftIcon="search-outline"
              placeholder={t('Search request or UTR...')}
            />
            <HorizontalChips
              multiple
              allId="all"
              options={[
                { id: 'all', label: t('All Status') },
                { id: 'pending', label: t('Pending') },
                { id: 'approved', label: t('Approved') },
                { id: 'rejected', label: t('Rejected') },
              ]}
              selectedValues={reqStatusFilter}
              onSelectValues={setReqStatusFilter}
            />
            {filteredAdminRequests.length === 0 ? (
              <EmptyState icon="sparkles-outline" title={t('No upgrade requests yet')} />
            ) : (
              filteredAdminRequests.map((reqItem) => {
                const pDef = getPlanDefinition(reqItem.planTier);
                return (
                  <View
                    key={reqItem.id}
                    style={[
                      styles.subCard,
                      { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
                    ]}
                  >
                    <View style={styles.rowBetween}>
                      <Text style={{ fontWeight: '700', color: tokens.text, flex: 1 }}>
                        {reqItem.storeName || reqItem.ownerName}
                      </Text>
                      <Badge
                        label={t(reqItem.status.toUpperCase())}
                        tone={
                          reqItem.status === 'approved'
                            ? 'emerald'
                            : reqItem.status === 'rejected'
                            ? 'rose'
                            : 'amber'
                        }
                      />
                    </View>
                    <Text style={{ fontSize: 12, color: tokens.palette.accent, fontWeight: '700' }}>
                      {t(pDef.name)} • {t(getCycleShortLabel(reqItem.billingCycle))} • {formatInrAmount(reqItem.priceInr)}
                    </Text>
                    <Text style={{ fontSize: 11.5, color: tokens.textMuted }}>
                      @{reqItem.ownerUsername}
                      {reqItem.ownerPhone ? ` • ${reqItem.ownerPhone}` : ''}
                      {reqItem.paymentReference ? ` • ${t('Ref: {{ref}}', { ref: reqItem.paymentReference })}` : ''}
                    </Text>
                    {reqItem.note ? (
                      <Text style={{ fontSize: 11.5, color: tokens.textSecondary }}>{reqItem.note}</Text>
                    ) : null}
                    {reqItem.status === 'pending' && (
                      <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
                        <ThemedButton
                          title={t('Approve & Activate')}
                          variant="emerald"
                          compact
                          loading={busy}
                          onPress={() => handleSuperApproveRequest(reqItem)}
                        />
                        <ThemedButton
                          title={t('Reject')}
                          variant="danger"
                          compact
                          onPress={() => {
                            setRejectReq(reqItem);
                            setRejectReason('');
                          }}
                        />
                      </View>
                    )}
                  </View>
                );
              })
            )}
          </Card>

          <Card style={{ gap: 10 }}>
            <Text style={[styles.sectionTitle, { color: tokens.text }]}>
              {t('Store Subscriptions ({{count}})', { count: filteredStores.length })}
            </Text>
            <LabeledInput
              value={storeSearch}
              onChangeText={setStoreSearch}
              leftIcon="search-outline"
              placeholder={t('Search store, admin, username...')}
            />
            <HorizontalChips
              multiple
              allId="all"
              options={[
                { id: 'all', label: t('All Status') },
                { id: 'trial', label: t('Trial') },
                { id: 'paid', label: t('Paid') },
                { id: 'expired', label: t('Expired') },
              ]}
              selectedValues={storeStatusFilter}
              onSelectValues={setStoreStatusFilter}
            />
            <HorizontalChips
              multiple
              allId="all"
              options={[
                { id: 'all', label: t('All Plans') },
                { id: 'trial', label: t('Trial') },
                { id: 'base', label: t('Base') },
                { id: 'standard', label: t('Standard') },
                { id: 'enterprise', label: t('Enterprise') },
              ]}
              selectedValues={storePlanFilter}
              onSelectValues={setStorePlanFilter}
            />
            {filteredStores.length === 0 ? (
              <EmptyState icon="business-outline" title={t('No stores match filter')} />
            ) : (
              filteredStores.map((st) => {
                const sub = st.subscription;
                return (
                  <View
                    key={st.userId}
                    style={[
                      styles.subCard,
                      { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
                    ]}
                  >
                    <View style={styles.rowBetween}>
                      <View style={{ flex: 1, paddingRight: 8 }}>
                        <Text style={{ fontWeight: '700', color: tokens.text }}>{st.storeName || st.name}</Text>
                        <Text style={{ fontSize: 11.5, color: tokens.textMuted }}>
                          {st.name} (@{st.username})
                        </Text>
                      </View>
                      <Badge
                        label={sub?.isExpired ? t('Expired') : sub?.isTrial ? t('15d Trial') : t('Active')}
                        tone={sub?.isExpired ? 'rose' : sub?.isTrial ? 'amber' : 'emerald'}
                      />
                    </View>
                    <Text style={{ fontSize: 12, color: tokens.textSecondary }}>
                      {t(sub?.planName || '')} • {t(sub?.billingCycleLabel || '')} •{' '}
                      {t('Ends {{date}}', { date: formatDate(sub?.endsAt) })}
                      {!sub?.isExpired && sub?.daysRemaining !== null
                        ? ` (${t('{{days}}d left', { days: sub.daysRemaining })})`
                        : ''}
                    </Text>
                    <Text style={{ fontSize: 11.5, color: tokens.textMuted }}>
                      {t('Staff: {{count}} / {{max}}', {
                        count: st.staffCount,
                        max: sub?.maxStaff ?? t('Unlimited'),
                      })}
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                      <ThemedButton
                        title={t('Activate / Change')}
                        compact
                        onPress={() => {
                          setActivateStore(st);
                          setActivateTier(
                            sub?.planTier && sub.planTier !== 'trial' ? (sub.planTier as PaidPlanTier) : 'standard'
                          );
                          setActivateCycle(
                            sub?.billingCycle && sub.billingCycle !== 'trial_15d' && sub.billingCycle !== 'unlimited'
                              ? (sub.billingCycle as PaidBillingCycle)
                              : '3m'
                          );
                          setActivatePayRef('');
                          setActivateNote('');
                          setExtendCurrent(false);
                        }}
                      />
                      <ThemedButton
                        title={t('+{{days}}d Trial', { days: TRIAL_DAYS })}
                        variant="amber"
                        compact
                        onPress={() => handleSuperExtendTrial(st)}
                      />
                      {!sub?.isExpired && (
                        <ThemedButton
                          title={t('Expire')}
                          variant="danger"
                          compact
                          onPress={() => handleSuperExpireStore(st)}
                        />
                      )}
                    </View>
                  </View>
                );
              })
            )}
          </Card>
        </>
      )}

      {/* Store Admin Current Subscription Summary */}
      {!isSuper && effectiveSub && (
        <Card style={{ gap: 8 }}>
          <View style={styles.rowBetween}>
            <Text style={[styles.sectionTitle, { color: tokens.text }]}>{t(effectiveSub.planName)}</Text>
            <Badge
              label={
                effectiveSub.isExpired
                  ? t('Expired')
                  : effectiveSub.isTrial
                  ? t('{{days}}-Day Trial', { days: TRIAL_DAYS })
                  : t('Active Plan')
              }
              tone={effectiveSub.isExpired ? 'rose' : effectiveSub.isTrial ? 'amber' : 'emerald'}
            />
          </View>
          <Text style={{ fontSize: 12.5, color: tokens.textSecondary }}>
            {effectiveSub.isExpired
              ? t('Your trial/plan expired. Billing and editing are locked until you upgrade below.')
              : t('{{cycle}} • {{days}} day(s) remaining (ends {{date}})', {
                  cycle: t(effectiveSub.billingCycleLabel),
                  days: effectiveSub.daysRemaining,
                  date: formatDate(effectiveSub.endsAt),
                })}
          </Text>
          <View style={styles.rowBetween}>
            <Text style={{ fontSize: 12, color: tokens.textMuted }}>
              {t('Staff Seats: {{count}} / {{max}}', {
                count: staffUsage.currentCount,
                max: effectiveSub.maxStaff ?? t('Unlimited'),
              })}
            </Text>
            {onNavigateTab && effectiveSub.canWrite && (
              <ThemedButton
                title={t('Manage Staff')}
                variant="secondary"
                compact
                onPress={() => onNavigateTab('staff')}
              />
            )}
          </View>

          {pendingStoreReq && (
            <View
              style={[
                styles.subCard,
                { backgroundColor: tokens.blueBg, borderColor: tokens.blueBorder, marginTop: 4 },
              ]}
            >
              <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.blueText }}>
                {t('Pending Upgrade: {{plan}} ({{cycle}} • {{price}})', {
                  plan: t(getPlanDefinition(pendingStoreReq.planTier).name),
                  cycle: t(getCycleShortLabel(pendingStoreReq.billingCycle)),
                  price: formatInrAmount(pendingStoreReq.priceInr),
                })}
              </Text>
              <Text style={{ fontSize: 11, color: tokens.textSecondary }}>
                {t('Awaiting Super Admin approval & activation.')}
              </Text>
              <ThemedButton
                title={t('Cancel Request')}
                variant="danger"
                compact
                loading={busy}
                onPress={() => handleCancelRequest(pendingStoreReq.id)}
                style={{ alignSelf: 'flex-start', marginTop: 4 }}
              />
            </View>
          )}
        </Card>
      )}

      {/* Plans & Pricing Catalog */}
      <Card style={{ gap: 12 }}>
        <View style={{ gap: 4 }}>
          <Text style={[styles.sectionTitle, { color: tokens.text }]}>
            {t('DailyBikri Subscription Plans')}
          </Text>
          <Text style={{ fontSize: 12, color: tokens.textMuted }}>
            {t('{{days}}-day free trial on all new stores. Select any one plan & duration below.', {
              days: TRIAL_DAYS,
            })}
          </Text>
        </View>

        <ResponsiveGrid columns={planCols}>
          {SUBSCRIPTION_PLANS.map((plan) => {
            const cardCycle = planCycles[plan.id] || '3m';
            const dur = plan.durations.find((d) => d.cycle === cardCycle) || plan.durations[0];
            const monthly = Math.round(dur.priceInr / dur.months);
            const isSelectedCard = selectedPlanId === plan.id;
            return (
              <TouchableOpacity
                key={plan.id}
                activeOpacity={0.9}
                onPress={() => setSelectedPlanId(plan.id)}
                style={[
                  styles.planCard,
                  {
                    height: planCols > 1 ? '100%' : undefined,
                    backgroundColor: tokens.cardSecondary,
                    borderColor: isSelectedCard ? tokens.palette.accent : tokens.border,
                    borderWidth: isSelectedCard ? 1.5 : 1,
                  },
                ]}
              >
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={{ fontSize: 15, fontWeight: '800', color: tokens.text }}>{t(plan.name)}</Text>
                    <Text style={{ fontSize: 11.5, color: tokens.textMuted }}>{t(plan.tagline)}</Text>
                  </View>
                  <Badge
                    label={isSelectedCard ? t('Selected') : t(plan.badge)}
                    tone={isSelectedCard ? 'accent' : 'neutral'}
                  />
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
                  <Text style={{ fontSize: 22, fontWeight: '900', color: tokens.text }}>
                    {formatInrAmount(dur.priceInr)}
                  </Text>
                  <Text style={{ fontSize: 12, color: tokens.textMuted }}>
                    / {t(dur.label)} (~{t('{{amount}}/mo', { amount: formatInrAmount(monthly) })} •{' '}
                    {plan.maxStaff === null
                      ? t('Unlimited staff')
                      : plan.maxStaff === 0
                      ? t('0 sub-users')
                      : plan.maxStaff === 1
                      ? t('1 sub-user')
                      : t('{{count}} staff', { count: plan.maxStaff })}
                    )
                  </Text>
                </View>

                <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                  {plan.durations.map((d) => {
                    const active = isSelectedCard && d.cycle === cardCycle;
                    return (
                      <TouchableOpacity
                        key={d.cycle}
                        onPress={() => {
                          setSelectedPlanId(plan.id);
                          setPlanCycles((prev) => ({ ...prev, [plan.id]: d.cycle }));
                        }}
                        style={[
                          styles.durPill,
                          {
                            backgroundColor: active ? tokens.palette.accent : tokens.card,
                            borderColor: active ? tokens.palette.accent : tokens.border,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            fontSize: 10.5,
                            fontWeight: '700',
                            color: active ? tokens.palette.accentFg : tokens.textSecondary,
                          }}
                        >
                          {d.months === 12 ? t('1 Yr') : t('{{count}} Mo', { count: d.months })} •{' '}
                          {formatInrAmount(d.priceInr)}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <View style={{ gap: 4, marginTop: 2, flex: planCols > 1 ? 1 : undefined }}>
                  {plan.highlights.map((h) => (
                    <View key={h} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 6 }}>
                      <ReactIcon icon={LuCircleCheck} size={14} color={tokens.emeraldText} style={{ marginTop: 1 }} />
                      <Text style={{ fontSize: 12, color: tokens.textSecondary, flex: 1 }}>{t(h)}</Text>
                    </View>
                  ))}
                </View>

                {!isSuper && (
                  <ThemedButton
                    title={
                      pendingStoreReq
                        ? t('Request Pending')
                        : t('Request {{plan}} ({{price}})', {
                            plan: t(plan.shortName),
                            price: formatInrAmount(dur.priceInr),
                          })
                    }
                    disabled={Boolean(pendingStoreReq)}
                    variant={isSelectedCard ? 'primary' : 'secondary'}
                    onPress={() => {
                      setSelectedPlanId(plan.id);
                      setRequestTarget({ plan, duration: dur });
                      setPaymentRef('');
                      setNote('');
                    }}
                  />
                )}
              </TouchableOpacity>
            );
          })}
        </ResponsiveGrid>
      </Card>

      {/* Store Activity Log */}
      {!isSuper && history.length > 0 && (
        <Card style={{ gap: 8 }}>
          <Text style={[styles.sectionTitle, { color: tokens.text }]}>{t('Subscription History')}</Text>
          <LabeledInput
            value={historySearch}
            onChangeText={setHistorySearch}
            leftIcon="search-outline"
            placeholder={t('Search event or note...')}
          />
          <DateRangeFilterBar
            range={historyRange}
            onRangeChange={setHistoryRange}
            customStartDate={historyStart}
            customEndDate={historyEnd}
            onCustomStartChange={setHistoryStart}
            onCustomEndChange={setHistoryEnd}
          />
          {filteredHistory.length === 0 ? (
            <Text style={{ fontSize: 12, color: tokens.textMuted }}>{t('No subscription events recorded yet.')}</Text>
          ) : (
          filteredHistory.map((item, idx) => (
            <View
              key={`${item.createdAt || idx}-${idx}`}
              style={[styles.subCard, { backgroundColor: tokens.cardSecondary, borderColor: tokens.border }]}
            >
              <View style={styles.rowBetween}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.text }}>
                  {String(item.action || '').replace(/_/g, ' ').toUpperCase()}
                </Text>
                <Text style={{ fontSize: 11, color: tokens.textMuted }}>{formatDate(item.createdAt)}</Text>
              </View>
              <Text style={{ fontSize: 11.5, color: tokens.textSecondary }}>
                {t(getPlanDefinition(item.planTier).name)} ({t(getCycleShortLabel(item.billingCycle))})
                {item.priceInr > 0 ? ` • ${formatInrAmount(item.priceInr)}` : ''}
                {item.endsAt ? ` • ${t('Till {{date}}', { date: formatDate(item.endsAt) })}` : ''}
              </Text>
              {item.note ? <Text style={{ fontSize: 11, color: tokens.textMuted }}>{item.note}</Text> : null}
            </View>
          ))
          )}
        </Card>
      )}

      {/* Modal: Store Admin Request Upgrade */}
      <Modal
        visible={Boolean(requestTarget)}
        transparent
        animationType="slide"
        onRequestClose={() => setRequestTarget(null)}
      >
        <KeyboardModalOverlay style={styles.modalOverlay}>
          <View
            style={[
              styles.modalCard,
              r.modalCardStyle(false),
              { backgroundColor: tokens.card, borderColor: tokens.border },
            ]}
          >
            <ModalHeader
              title={
                requestTarget
                  ? t('Request {{plan}}', { plan: t(requestTarget.plan.name) })
                  : t('Request Plan')
              }
              subtitle={
                requestTarget
                  ? `${t(requestTarget.duration.label)} • ${formatInrAmount(requestTarget.duration.priceInr)}`
                  : undefined
              }
              onClose={() => setRequestTarget(null)}
            />
            <KeyboardAwareScrollView contentContainerStyle={{ padding: 14, gap: 10 }}>
              <LabeledInput
                label={t('Payment Reference / UTR (Optional)')}
                value={paymentRef}
                onChangeText={setPaymentRef}
                placeholder={t('UPI Ref / Transaction ID')}
              />
              <LabeledInput
                label={t('Note for Super Admin (Optional)')}
                value={note}
                onChangeText={setNote}
                placeholder={t('Any billing note')}
              />
              <ThemedButton
                title={t('Submit Upgrade Request')}
                variant="emerald"
                loading={submitting}
                onPress={handleSubmitUpgrade}
              />
            </KeyboardAwareScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      {/* Modal: Super Admin Activate Store Plan */}
      <Modal
        visible={Boolean(activateStore)}
        transparent
        animationType="slide"
        onRequestClose={() => setActivateStore(null)}
      >
        <KeyboardModalOverlay style={styles.modalOverlay}>
          <View
            style={[
              styles.modalCard,
              r.modalCardStyle(false),
              { backgroundColor: tokens.card, borderColor: tokens.border },
            ]}
          >
            <ModalHeader
              title={t('Activate Plan: {{store}}', { store: activateStore?.storeName || activateStore?.name || '' })}
              onClose={() => setActivateStore(null)}
            />
            <KeyboardAwareScrollView contentContainerStyle={{ padding: 14, gap: 10 }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.textSecondary }}>{t('Select Tier')}</Text>
              <HorizontalChips
                options={SUBSCRIPTION_PLANS.map((p) => ({ id: p.id, label: t(p.shortName) }))}
                selected={activateTier}
                onSelect={(v) => setActivateTier(v as PaidPlanTier)}
              />
              <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.textSecondary }}>{t('Select Duration')}</Text>
              <HorizontalChips
                options={(getPlanDefinition(activateTier).durations || []).map((d) => ({
                  id: d.cycle,
                  label: `${d.months === 12 ? t('1 Yr') : t('{{count}} Mo', { count: d.months })} (${formatInrAmount(d.priceInr)})`,
                }))}
                selected={activateCycle}
                onSelect={(v) => setActivateCycle(v as PaidBillingCycle)}
              />
              <View style={styles.rowBetween}>
                <Text style={{ fontSize: 12, fontWeight: '600', color: tokens.text, flex: 1 }}>
                  {t('Extend from existing end date (if same active plan)')}
                </Text>
                <Switch value={extendCurrent} onValueChange={setExtendCurrent} />
              </View>
              <LabeledInput
                label={t('Payment Reference')}
                value={activatePayRef}
                onChangeText={setActivatePayRef}
                placeholder={t('Optional UTR / receipt #')}
              />
              <LabeledInput
                label={t('Note')}
                value={activateNote}
                onChangeText={setActivateNote}
                placeholder={t('Optional admin note')}
              />
              <ThemedButton
                title={t('Activate Plan Now')}
                variant="emerald"
                loading={busy}
                onPress={handleSuperActivate}
              />
            </KeyboardAwareScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      {/* Modal: Super Admin Reject Request */}
      <Modal
        visible={Boolean(rejectReq)}
        transparent
        animationType="fade"
        onRequestClose={() => setRejectReq(null)}
      >
        <KeyboardModalOverlay style={styles.modalOverlay}>
          <View
            style={[
              styles.modalCard,
              r.modalCardStyle(false),
              { backgroundColor: tokens.card, borderColor: tokens.border },
            ]}
          >
            <ModalHeader title={t('Reject Upgrade Request')} onClose={() => setRejectReq(null)} />
            <KeyboardAwareScrollView contentContainerStyle={{ padding: 14, gap: 10 }}>
              <LabeledInput
                label={t('Reason (Optional)')}
                value={rejectReason}
                onChangeText={setRejectReason}
                placeholder={t('e.g. Payment UTR not verified')}
              />
              <ThemedButton
                title={t('Confirm Rejection')}
                variant="danger"
                loading={busy}
                onPress={handleSuperRejectRequest}
              />
            </KeyboardAwareScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: 12, gap: 12, paddingBottom: 40 },
  kpiCard: { minWidth: 102, borderRadius: 12, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10, gap: 2 },
  sectionTitle: { fontSize: 15, fontWeight: '800' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  subCard: { padding: 10, borderRadius: 10, borderWidth: 1, gap: 4 },
  planCard: { padding: 13, borderRadius: 14, gap: 8 },
  durPill: { flex: 1, paddingVertical: 7, paddingHorizontal: 6, borderRadius: 8, borderWidth: 1, alignItems: 'center' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.58)',
    justifyContent: 'center',
    padding: 16,
  },
  modalCard: { borderRadius: 16, borderWidth: 1, overflow: 'hidden', maxHeight: '100%', flexShrink: 1 },
});
