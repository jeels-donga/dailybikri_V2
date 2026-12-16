import React, { useState, useEffect, useCallback } from 'react';
import {
  LuCheck,
  LuX,
  LuLock,
  LuClock,
  LuShieldCheck,
  LuTriangleAlert,
  LuSparkles,
  LuUsers,
  LuCircleCheck,
  LuCircleX,
  LuLoaderCircle,
  LuSearch,
  LuArrowUpRight,
  LuCalendar,
  LuBuilding2,
  LuHistory
} from 'react-icons/lu';
import {
  SUBSCRIPTION_PLANS,
  TRIAL_DAYS,
  MODULE_LABELS,
  formatInrAmount,
  getCycleShortLabel,
  getPlanDefinition
} from '../../shared/subscriptionPlans';
import { isSuperAdminRole } from '../utils/roles';
import { usePageHeader } from '../utils/pageHeader';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, isOptimisticRecord } from '../utils/liveSync';
import { VirtualizedList } from './common/VirtualizedList';
import { invalidateSharedFetch } from '../utils/sharedFetch';
import { fetchAllPages } from '../utils/fetchAllPages';
import MultiSelectFilter from './common/MultiSelectFilter';
import DateRangeFilterBar from './common/DateRangeFilterBar';
import { isDateInFilterRange, matchesMultiFilter } from '../../shared/filterUtils';
import { SubscriptionScreenSkeleton } from './common/ScreenSkeletons';
import { apiClient, getApiData } from '../utils/apiClient';

const COMPARISON_ROWS = [
  { label: 'Sales Options (POS, Add Sale, All Sales & Returns)', trial: true, base: true, standard: true, enterprise: true },
  { label: 'Inventory & Stock Catalog', trial: true, base: true, standard: true, enterprise: true },
  { label: 'Customer Khata (Udhaar) & WhatsApp UPI Reminders', trial: true, base: true, standard: true, enterprise: true },
  { label: 'Barcode Label Print Studio', trial: true, base: false, standard: true, enterprise: true },
  { label: 'Purchase All Options (Entry, Bills, Returns & Payments)', trial: true, base: false, standard: true, enterprise: true },
  { label: 'Supplier All Options (Directory, Ledger, Outstanding & Payments)', trial: true, base: false, standard: true, enterprise: true },
  { label: 'Rojgar & Payroll (Workers, Attendance, Upad & Salary Ledger)', trial: true, base: false, standard: true, enterprise: true },
  { label: 'Business Dashboard & GST / GSTR-1 Reports', trial: true, base: false, standard: false, enterprise: true },
  { label: 'Expenses, Categories & Recurring Expenses', trial: true, base: false, standard: false, enterprise: true },
  { label: 'Cash Book, Bank/UPI Accounts, Contra & Daily Closing', trial: true, base: false, standard: false, enterprise: true },
  { label: 'Chart of Accounts, Journal, GL, Trial Bal, P&L & Balance Sheet', trial: true, base: false, standard: false, enterprise: true },
  { label: 'Debit & Credit Notes (Customer & Supplier)', trial: true, base: false, standard: false, enterprise: true },
  { label: 'Sub-Users / Active Staff Limit', trial: 'Up to 5', base: '0 (Admin only)', standard: '1 sub-user', enterprise: 'Unlimited' }
];

function formatDateDisplay(val) {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function StatusBadge({ subscription }) {
  const { t } = useTranslation();
  if (!subscription) return null;
  if (subscription.isPlatformAdmin) {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-gray-900 text-white">
        <LuShieldCheck className="w-[18px] h-[18px]" />
        {t('Platform Operator')}
      </span>
    );
  }
  if (subscription.status === 'cancelled') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
        <LuCircleX className="w-[18px] h-[18px]" />
        {t('Cancelled')}
      </span>
    );
  }
  if (subscription.isExpired) {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
        <LuLock className="w-[18px] h-[18px]" />
        {t('Expired')}
      </span>
    );
  }
  if (subscription.isTrial) {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
        <LuClock className="w-[18px] h-[18px]" />
        {t('{{days}}-Day Free Trial', { days: TRIAL_DAYS })}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
      <LuCircleCheck className="w-[18px] h-[18px]" />
      {t('Active Paid Plan')}
    </span>
  );
}

export default function SubscriptionScreen({
  currentUser,
  token,
  subscription,
  onSubscriptionChanged,
  onNavigateTab
}) {
  const { t } = useTranslation();
  const { runOptimisticLocal } = useOptimistic();
  const isSuperAdmin = isSuperAdminRole(currentUser?.role);
  usePageHeader(
    isSuperAdmin ? t('Platform Plans & Store Subscriptions') : t('Subscription, 15-Day Trial & Plans'),
    isSuperAdmin
      ? t('Manage store trials, approve upgrade requests, and activate Base, Standard, or Enterprise plans.')
      : t('Every new store starts with a {{days}}-day free trial. Choose Base, Standard, or Enterprise to continue seamlessly.', { days: TRIAL_DAYS })
  );
  const [selectedPlanId, setSelectedPlanId] = useState('standard');
  const [planCycles, setPlanCycles] = useState({
    base: '3m',
    standard: '3m',
    enterprise: '3m'
  });
  const [loading, setLoading] = useState(true);
  const [subData, setSubData] = useState(null);
  const [adminStores, setAdminStores] = useState([]);
  const [adminRequests, setAdminRequests] = useState([]);
  const [storeSearch, setStoreSearch] = useState('');
  const [storeStatusFilter, setStoreStatusFilter] = useState([]);
  const [storePlanFilter, setStorePlanFilter] = useState([]);
  const [reqSearch, setReqSearch] = useState('');
  const [reqStatusFilter, setReqStatusFilter] = useState([]);
  const [historySearch, setHistorySearch] = useState('');
  const [historyRange, setHistoryRange] = useState('all');
  const [historyStart, setHistoryStart] = useState('');
  const [historyEnd, setHistoryEnd] = useState('');

  const [notice, setNotice] = useState(null); // { type: 'success'|'error', text: string }

  // Store Admin upgrade request modal
  const [requestTarget, setRequestTarget] = useState(null); // { plan, duration }
  const [paymentRef, setPaymentRef] = useState('');
  const [requestNote, setRequestNote] = useState('');
  const [submittingRequest, setSubmittingRequest] = useState(false);
  const [cancellingId, setCancellingId] = useState(null);

  // Super Admin activate plan modal
  const [activateTargetStore, setActivateTargetStore] = useState(null);
  const [activatePlanTier, setActivatePlanTier] = useState('standard');
  const [activateCycle, setActivateCycle] = useState('3m');
  const [activatePayRef, setActivatePayRef] = useState('');
  const [activateNote, setActivateNote] = useState('');
  const [activateExtendCurrent, setActivateExtendCurrent] = useState(false);
  const [busyAction, setBusyAction] = useState(false);

  // Super Admin reject request modal
  const [rejectTargetReq, setRejectTargetReq] = useState(null);
  const [rejectReason, setRejectReason] = useState('');

  const authHeaders = useCallback(() => {
    const authToken = token || localStorage.getItem('ezo_token');
    return {
      'Content-Type': 'application/json',
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {})
    };
  }, [token]);

  const showNotice = (type, text) => {
    setNotice({ type, text });
    setTimeout(() => setNotice(null), 5000);
  };

  const loadSubscriptionData = useCallback(async ({ silent = false, force = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const headers = authHeaders();
      if (force) invalidateSharedFetch('/api/subscription');
      const [subResult, historyResult, storesResult, requestsResult] = await Promise.all([
        fetchAllPages('/api/subscription', 'requests', { headers, silent }),
        fetchAllPages('/api/subscription?paginate=history', 'history', {
          headers,
          silent,
          cursorParam: 'historyCursor'
        }),
        isSuperAdmin
          ? fetchAllPages('/api/subscription/admin/stores', 'stores', { headers, silent })
          : Promise.resolve(null),
        isSuperAdmin
          ? fetchAllPages('/api/subscription/admin/stores?paginate=requests', 'requests', {
              headers,
              silent,
              cursorParam: 'requestsCursor'
            })
          : Promise.resolve(null)
      ]);
      const data = {
        ...(subResult.data || {}),
        history: Array.isArray(historyResult.data?.history) ? historyResult.data.history : []
      };
      if (subResult.ok && data.success) {
        setSubData(data);
        if (onSubscriptionChanged && data.subscription) {
          onSubscriptionChanged(data.subscription, data.pendingUpgradeRequestCount || 0);
        }
      }

      if (isSuperAdmin && storesResult && requestsResult) {
        const adminJson = {
          ...(storesResult.data || {}),
          requests: Array.isArray(requestsResult.data?.requests) ? requestsResult.data.requests : []
        };
        if (storesResult.ok && adminJson.success) {
          setAdminStores(Array.isArray(adminJson.stores) ? adminJson.stores : []);
          setAdminRequests(Array.isArray(adminJson.requests) ? adminJson.requests : []);
          if (onSubscriptionChanged) {
            onSubscriptionChanged(data?.subscription || subscription, adminJson.pendingRequestCount || 0);
          }
        }
      }
    } catch (err) {
      showNotice('error', err.message || 'Failed to load subscription details');
    } finally {
      setLoading(false);
    }
  }, [authHeaders, isSuperAdmin]);

  useEffect(() => {
    loadSubscriptionData();
  }, [loadSubscriptionData]);

  const effectiveSub = subData?.subscription || subscription;
  const storeRequests = subData?.requests || [];
  const pendingStoreReq = storeRequests.find((r) => r.status === 'pending') || null;
  const subHistory = subData?.history || [];
  const staffUsage = subData?.staffUsage || { currentCount: 0, maxStaff: effectiveSub?.maxStaff ?? null };

  const handleSubmitUpgradeRequest = async (e) => {
    e.preventDefault();
    if (!requestTarget) return;
    const targetSnap = requestTarget;
    const payRefVal = paymentRef;
    const noteVal = requestNote;
    const prevSubData = subData;
    const tempReq = {
      id: createOptimisticId('subreq'),
      planTier: targetSnap.plan.id,
      billingCycle: targetSnap.duration.cycle,
      amount: targetSnap.duration.priceInr,
      paymentReference: payRefVal,
      note: noteVal,
      status: 'pending',
      createdAt: new Date().toISOString()
    };

    setRequestTarget(null);
    setPaymentRef('');
    setRequestNote('');
    setSubmittingRequest(false);
    setSubData((prev) =>
      prev
        ? { ...prev, requests: [tempReq, ...(prev.requests || [])] }
        : { subscription: effectiveSub, requests: [tempReq], history: [], staffUsage }
    );
    showNotice('success', t('Upgrade request submitted!'));

    try {
      const res = await apiClient.post(
        '/api/subscription/requests',
        {
          planTier: targetSnap.plan.id,
          billingCycle: targetSnap.duration.cycle,
          paymentReference: payRefVal,
          note: noteVal
        },
        { headers: authHeaders(), silent: true }
      );
      const data = getApiData(res);
      if (!res.ok || !data.success) {
        throw new Error(data.message || t('Failed to submit upgrade request'));
      }
      await loadSubscriptionData({ silent: true, force: true });
    } catch (err) {
      setSubData(prevSubData);
      showNotice('error', err.message || t('Failed to submit upgrade request'));
    }
  };

  const handleCancelRequest = async (reqId) => {
    if (!reqId) return;
    const prevSubData = subData;
    setCancellingId(null);
    setSubData((prev) =>
      prev ? { ...prev, requests: (prev.requests || []).filter((r) => r.id !== reqId) } : prev
    );
    showNotice('success', 'Pending upgrade request cancelled.');

    try {
      const res = await apiClient.delete(`/api/subscription/requests/${reqId}`, {
        headers: authHeaders(),
        silent: true
      });
      const data = getApiData(res);
      if (!res.ok || !data.success) throw new Error(data.message || t('Could not cancel request'));
      await loadSubscriptionData({ silent: true, force: true });
    } catch (err) {
      setSubData(prevSubData);
      showNotice('error', err.message);
    }
  };

  // Super Admin actions
  const handleSuperActivateStore = async (e) => {
    e.preventDefault();
    if (!activateTargetStore) return;
    const storeTarget = activateTargetStore;
    const tier = activatePlanTier;
    const cycle = activateCycle;
    const payRefVal = activatePayRef;
    const noteVal = activateNote;
    const extendVal = activateExtendCurrent;

    setActivateTargetStore(null);
    setActivatePayRef('');
    setActivateNote('');
    setBusyAction(false);
    showNotice('success', `${storeTarget.storeName || storeTarget.name} (${tier})`);

    void runOptimisticLocal({
      currentList: adminStores,
      setList: setAdminStores,
      actions: [
        {
          type: 'update',
          targetId: storeTarget.userId,
          idFn: (x) => String(x?.userId || x?.id || ''),
          patch: { planTier: tier, billingCycle: cycle, status: 'active' }
        }
      ],
      request: async () => {
        const res = await apiClient.post(
          `/api/subscription/admin/stores/${storeTarget.userId}/activate`,
          {
            planTier: tier,
            billingCycle: cycle,
            paymentReference: payRefVal,
            note: noteVal,
            extendCurrent: extendVal
          },
          { headers: authHeaders(), silent: true }
        );
        return { res, data: getApiData(res) };
      },
      errorMessage: t('Failed to activate plan'),
      silentGlobalError: true,
      onCommit: async () => {
        await loadSubscriptionData({ silent: true, force: true });
      },
      onRollback: (msg) => {
        showNotice('error', msg || t('Failed to activate plan'));
      }
    });
  };

  const handleSuperExtendTrial = async (store) => {
    setBusyAction(false);
    showNotice('success', t('Trial'));

    void runOptimisticLocal({
      currentList: adminStores,
      setList: setAdminStores,
      actions: [
        {
          type: 'update',
          targetId: store.userId,
          idFn: (x) => String(x?.userId || x?.id || ''),
          patch: { status: 'trial' }
        }
      ],
      request: async () => {
        const res = await apiClient.post(
          `/api/subscription/admin/stores/${store.userId}/extend-trial`,
          { days: TRIAL_DAYS },
          { headers: authHeaders(), silent: true }
        );
        return { res, data: getApiData(res) };
      },
      errorMessage: t('Could not extend trial'),
      silentGlobalError: true,
      onCommit: async () => {
        await loadSubscriptionData({ silent: true, force: true });
      },
      onRollback: (msg) => {
        showNotice('error', msg || t('Could not extend trial'));
      }
    });
  };

  const handleSuperExpireStore = async (store) => {
    if (!window.confirm(t('Mark "{{storeName}}" (@{{username}}) subscription as expired? Editing will be locked immediately.', { storeName: store.storeName || store.name, username: store.username }))) {
      return;
    }
    setBusyAction(false);
    showNotice('success', t('Expired'));

    void runOptimisticLocal({
      currentList: adminStores,
      setList: setAdminStores,
      actions: [
        {
          type: 'update',
          targetId: store.userId,
          idFn: (x) => String(x?.userId || x?.id || ''),
          patch: { status: 'expired' }
        }
      ],
      request: async () => {
        const res = await apiClient.post(
          `/api/subscription/admin/stores/${store.userId}/status`,
          { status: 'expired' },
          { headers: authHeaders(), silent: true }
        );
        return { res, data: getApiData(res) };
      },
      errorMessage: t('Failed to update status'),
      silentGlobalError: true,
      onCommit: async () => {
        await loadSubscriptionData({ silent: true, force: true });
      },
      onRollback: (msg) => {
        showNotice('error', msg || t('Failed to update status'));
      }
    });
  };

  const handleSuperApproveRequest = async (reqItem) => {
    if (!reqItem || isOptimisticRecord(reqItem)) return;
    const prevStores = adminStores;
    setBusyAction(false);
    setAdminStores((prev) =>
      prev.map((st) =>
        st.userId === reqItem.userId
          ? { ...st, planTier: reqItem.planTier, billingCycle: reqItem.billingCycle, status: 'active' }
          : st
      )
    );
    showNotice('success', t('Approved'));

    void runOptimisticLocal({
      currentList: adminRequests,
      setList: setAdminRequests,
      actions: [
        {
          type: 'update',
          targetId: reqItem.id,
          idFn: (x) => String(x?.id || x?._id || ''),
          patch: { status: 'approved' }
        }
      ],
      request: async () => {
        const res = await apiClient.post(
          `/api/subscription/admin/requests/${reqItem.id}/approve`,
          {},
          { headers: authHeaders(), silent: true }
        );
        return { res, data: getApiData(res) };
      },
      errorMessage: t('Approval failed'),
      silentGlobalError: true,
      onCommit: async () => {
        await loadSubscriptionData({ silent: true, force: true });
      },
      onRollback: (msg) => {
        setAdminStores(prevStores);
        showNotice('error', msg || t('Approval failed'));
      }
    });
  };

  const handleSuperRejectRequest = async (e) => {
    e.preventDefault();
    if (!rejectTargetReq || isOptimisticRecord(rejectTargetReq)) return;
    const reqItem = rejectTargetReq;
    const reasonText = rejectReason;
    setRejectTargetReq(null);
    setRejectReason('');
    setBusyAction(false);
    showNotice('success', t('Rejected'));

    void runOptimisticLocal({
      currentList: adminRequests,
      setList: setAdminRequests,
      actions: [
        {
          type: 'update',
          targetId: reqItem.id,
          idFn: (x) => String(x?.id || x?._id || ''),
          patch: { status: 'rejected', rejectionReason: reasonText }
        }
      ],
      request: async () => {
        const res = await apiClient.post(
          `/api/subscription/admin/requests/${reqItem.id}/reject`,
          { reason: reasonText },
          { headers: authHeaders(), silent: true }
        );
        return { res, data: getApiData(res) };
      },
      errorMessage: t('Rejection failed'),
      silentGlobalError: true,
      onCommit: async () => {
        await loadSubscriptionData({ silent: true, force: true });
      },
      onRollback: (msg) => {
        showNotice('error', msg || t('Rejection failed'));
      }
    });
  };

  const filteredStores = adminStores.filter((st) => {
    const q = storeSearch.trim().toLowerCase();
    const matchesQuery =
      !q ||
      st.storeName.toLowerCase().includes(q) ||
      st.name.toLowerCase().includes(q) ||
      st.username.toLowerCase().includes(q) ||
      st.phone.toLowerCase().includes(q) ||
      st.email.toLowerCase().includes(q);
    if (!matchesQuery) return false;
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

  const filteredSubHistory = subHistory.filter((ev) => {
    if (!isDateInFilterRange(ev.createdAt, historyRange, historyStart, historyEnd)) return false;
    const q = historySearch.trim().toLowerCase();
    if (!q) return true;
    return (
      String(ev.action || '').toLowerCase().includes(q) ||
      String(ev.planTier || '').toLowerCase().includes(q) ||
      String(ev.note || '').toLowerCase().includes(q)
    );
  });

  const pendingAdminRequests = adminRequests.filter((r) => r.status === 'pending');

  if (loading && !subData) {
    return <SubscriptionScreenSkeleton />;
  }

  return (
    <div className="max-w-6xl mx-auto flex flex-col gap-5 pb-12">
      {notice && (
        <div
          className={`p-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
            notice.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-700'
              : 'bg-emerald-50 border-emerald-200 text-emerald-700'
          }`}
        >
          <div className="flex items-center gap-2">
            {notice.type === 'error' ? (
              <LuTriangleAlert className="w-[18px] h-[18px] shrink-0" />
            ) : (
              <LuCircleCheck className="w-[18px] h-[18px] shrink-0" />
            )}
            <span>{notice.text}</span>
          </div>
          <button type="button" onClick={() => setNotice(null)} className="p-0.5 opacity-70 hover:opacity-100 cursor-pointer">
            <LuX className="w-[18px] h-[18px]" />
          </button>
        </div>
      )}

      {/* ==================== SUPER ADMIN CONSOLE ==================== */}
      {isSuperAdmin && (
        <>
          {/* Super Admin KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {[
              { label: 'Total Stores', value: adminStores.length, tone: 'text-gray-900' },
              { label: 'Active Paid', value: adminStores.filter((s) => s.subscription?.isPaidActive).length, tone: 'text-emerald-700' },
              { label: 'Active Trial', value: adminStores.filter((s) => s.subscription?.isTrial && !s.subscription?.isExpired).length, tone: 'text-amber-700' },
              { label: 'Expired', value: adminStores.filter((s) => s.subscription?.isExpired).length, tone: 'text-rose-700' },
              { label: 'Upgrade Requests', value: pendingAdminRequests.length, tone: 'text-blue-700' }
            ].map((kpi) => (
              <div key={kpi.label} className="bg-white p-3.5 rounded-xl border border-gray-200/80 shadow-2xs">
                <p className="text-[11px] font-medium text-gray-500">{t(kpi.label)}</p>
                <p className={`text-xl font-bold mt-1 font-mono ${kpi.tone}`}>{kpi.value}</p>
              </div>
            ))}
          </div>

          {/* Pending Upgrade Requests Queue */}
          <div className="bg-white rounded-xl border border-gray-200/80 shadow-2xs overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-100 bg-gray-50/70 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <LuSparkles className="w-[18px] h-[18px] text-amber-600" />
                <h3 className="text-xs sm:text-sm font-semibold text-gray-900">
                  {t('Plan Upgrade Requests')}
                </h3>
                {pendingAdminRequests.length > 0 && (
                  <span className="px-2 py-0.5 text-[10px] font-mono font-semibold bg-amber-100 text-amber-900 border border-amber-200 rounded-full">
                    {t('{{count}} pending', { count: pendingAdminRequests.length })}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <LuSearch className="w-[16px] h-[16px] text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={reqSearch}
                    onChange={(e) => setReqSearch(e.target.value)}
                    placeholder={t('Search request or UTR...')}
                    className="pl-8 pr-3 py-1.5 bg-white border border-gray-200 rounded-lg text-xs text-gray-900 focus:outline-hidden"
                  />
                </div>
                <MultiSelectFilter
                  label="Status"
                  allLabel="All Status"
                  options={[
                    { value: 'pending', label: 'Pending' },
                    { value: 'approved', label: 'Approved' },
                    { value: 'rejected', label: 'Rejected' }
                  ]}
                  selected={reqStatusFilter}
                  onChange={setReqStatusFilter}
                />
              </div>
            </div>

            {filteredAdminRequests.length === 0 ? (
              <div className="p-6 text-center text-xs text-gray-500">
                {t('No upgrade requests submitted yet.')}
              </div>
            ) : (
              <VirtualizedList
                items={filteredAdminRequests}
                estimateSize={96}
                getItemKey={(reqItem) => reqItem.id}
                ariaLabel={t('Upgrade Requests')}
                renderItem={(reqItem) => {
                  const planDef = getPlanDefinition(reqItem.planTier);
                  const isPending = reqItem.status === 'pending';
                  return (
                    <div className="p-3.5 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-semibold text-gray-900">
                            {reqItem.storeName || reqItem.ownerName}
                          </span>
                          <span className="text-[11px] font-mono text-gray-500">@{reqItem.ownerUsername}</span>
                          <span className="px-2 py-0.5 text-[10px] font-semibold rounded-md bg-blue-50 text-blue-800 border border-blue-200">
                            {t(planDef.name)} • {t(getCycleShortLabel(reqItem.billingCycle))} • {formatInrAmount(reqItem.priceInr)}
                          </span>
                          <span
                            className={`px-2 py-0.5 text-[10px] font-medium rounded-md border ${
                              reqItem.status === 'approved'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : reqItem.status === 'rejected'
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            {t(reqItem.status.toUpperCase())}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-gray-500">
                          {reqItem.ownerPhone && <span>{t('Phone')}: {reqItem.ownerPhone}</span>}
                          {reqItem.paymentReference && <span className="font-mono">{t('Ref/UTR')}: {reqItem.paymentReference}</span>}
                          {reqItem.note && <span>{t('Note')}: {reqItem.note}</span>}
                          {reqItem.rejectionReason && <span className="text-rose-600">{t('Reason')}: {reqItem.rejectionReason}</span>}
                          <span>{t('Requested')}: {formatDateDisplay(reqItem.createdAt)}</span>
                        </div>
                      </div>

                      {isPending && (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => handleSuperApproveRequest(reqItem)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium cursor-pointer disabled:opacity-60"
                          >
                            <LuCheck className="w-[18px] h-[18px]" />
                            {t('Approve & Activate')}
                          </button>
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => {
                              setRejectTargetReq(reqItem);
                              setRejectReason('');
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-medium cursor-pointer disabled:opacity-60"
                          >
                            <LuX className="w-[18px] h-[18px]" />
                            {t('Reject')}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                }}
              />
            )}
          </div>

          {/* All Store Subscriptions Directory */}
          <div className="bg-white rounded-xl border border-gray-200/80 shadow-2xs overflow-hidden">
            <div className="p-3.5 sm:p-4 border-b border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-xs sm:text-sm font-semibold text-gray-900 flex items-center gap-2">
                  <LuBuilding2 className="w-[18px] h-[18px] text-gray-600" />
                  {t('Store Subscriptions ({{count}})', { count: filteredStores.length })}
                </h3>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  {t('Activate plans, extend 15-day trials, or suspend expired stores.')}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <LuSearch className="w-[18px] h-[18px] text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={storeSearch}
                    onChange={(e) => setStoreSearch(e.target.value)}
                    placeholder={t('Search store or owner...')}
                    className="pl-8 pr-3 py-1.5 bg-gray-50 border border-gray-200 rounded-lg text-xs text-gray-900 focus:outline-hidden"
                  />
                </div>
                <MultiSelectFilter
                  label="Status"
                  allLabel="All Status"
                  options={[
                    { value: 'trial', label: 'On Trial' },
                    { value: 'paid', label: 'Paid Active' },
                    { value: 'expired', label: 'Expired' }
                  ]}
                  selected={storeStatusFilter}
                  onChange={setStoreStatusFilter}
                />
                <MultiSelectFilter
                  label="Plan"
                  allLabel="All Plans"
                  options={[
                    { value: 'trial', label: 'Trial' },
                    { value: 'base', label: 'Base Plan' },
                    { value: 'standard', label: 'Standard Plan' },
                    { value: 'enterprise', label: 'Enterprise Plan' }
                  ]}
                  selected={storePlanFilter}
                  onChange={setStorePlanFilter}
                />
              </div>
            </div>

            {filteredStores.length === 0 ? (
              <div className="p-8 text-center text-xs text-gray-500">{t('No stores match the current filter.')}</div>
            ) : (
              <VirtualizedList
                items={filteredStores}
                estimateSize={112}
                getItemKey={(st) => st.userId}
                ariaLabel={t('Store Subscriptions')}
                renderItem={(st) => {
                  const sub = st.subscription;
                  return (
                    <div className="p-3.5 sm:px-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-gray-50/50 border-b border-gray-100">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-semibold text-gray-900">{st.storeName || st.name}</span>
                          <span className="text-[11px] font-mono text-gray-500">
                            {st.name} (@{st.username})
                          </span>
                          <StatusBadge subscription={sub} />
                          <span className="px-2 py-0.5 text-[10px] font-medium rounded bg-gray-100 text-gray-700 border border-gray-200">
                            {t(sub?.planName)} • {t(sub?.billingCycleLabel)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-gray-500">
                          <span className="inline-flex items-center gap-1">
                            <LuCalendar className="w-[18px] h-[18px]" />
                            {t('Ends')}: <b className="text-gray-700">{formatDateDisplay(sub?.endsAt)}</b>
                            {!sub?.isExpired && sub?.daysRemaining !== null && (
                              <span>({t('{{days}}d left', { days: sub.daysRemaining })})</span>
                            )}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <LuUsers className="w-[18px] h-[18px]" />
                            {t('Staff')}: <b className="text-gray-700">{st.staffCount}</b> / {sub?.maxStaff ?? '∞'}
                          </span>
                          {st.phone && <span className="font-mono">{st.phone}</span>}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setActivateTargetStore(st);
                            setActivatePlanTier(sub?.planTier && sub.planTier !== 'trial' ? sub.planTier : 'standard');
                            setActivateCycle(sub?.billingCycle && sub.billingCycle !== 'trial_15d' ? sub.billingCycle : '3m');
                            setActivatePayRef('');
                            setActivateNote('');
                            setActivateExtendCurrent(false);
                          }}
                          className="px-3 py-1.5 bg-gray-900 hover:bg-gray-800 text-white rounded-lg text-xs font-medium cursor-pointer"
                        >
                          {t('Activate / Change Plan')}
                        </button>
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => handleSuperExtendTrial(st)}
                          className="px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-lg text-xs font-medium cursor-pointer"
                        >
                          {t('+{{days}}d Trial', { days: TRIAL_DAYS })}
                        </button>
                        {!sub?.isExpired && (
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => handleSuperExpireStore(st)}
                            className="px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-xs font-medium cursor-pointer"
                          >
                            {t('Expire')}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                }}
              />
            )}
          </div>
        </>
      )}

      {/* ==================== STORE ADMIN CURRENT PLAN SUMMARY ==================== */}
      {!isSuperAdmin && effectiveSub && (
        <div
          className={`p-4 sm:p-5 rounded-xl border shadow-2xs ${
            effectiveSub.isExpired
              ? 'bg-rose-50/60 border-rose-200'
              : effectiveSub.isTrial
              ? 'bg-amber-50/40 border-amber-200'
              : 'bg-white border-gray-200/80'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm sm:text-base font-bold text-gray-900">
                  {effectiveSub.planName}
                </span>
                <StatusBadge subscription={effectiveSub} />
                {effectiveSub.billingCycleLabel && (
                  <span className="text-xs font-mono text-gray-600 bg-white/80 px-2 py-0.5 rounded border border-gray-200">
                    {effectiveSub.billingCycleLabel}
                  </span>
                )}
              </div>
              <p className="text-xs text-gray-600">
                {effectiveSub.isExpired
                  ? t('Your trial/plan period has ended. Billing, inventory edits, and record creation are locked until you activate a paid plan below.')
                  : effectiveSub.isTrial
                  ? t('You have {{remaining}} day(s) remaining in your {{trialDays}}-day free trial (valid until {{date}}).', {
                      remaining: effectiveSub.daysRemaining,
                      trialDays: TRIAL_DAYS,
                      date: formatDateDisplay(effectiveSub.endsAt)
                    })
                  : t('Active until {{date}} ({{remaining}} days remaining).', {
                      date: formatDateDisplay(effectiveSub.endsAt),
                      remaining: effectiveSub.daysRemaining
                    })}
              </p>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <div className="bg-white/90 px-3 py-2 rounded-lg border border-gray-200/90 text-right">
                <p className="text-[10px] font-medium text-gray-500">{t('Staff Seats')}</p>
                <p className="text-xs font-bold font-mono text-gray-900">
                  {staffUsage.currentCount} / {effectiveSub.maxStaff ?? t('Unlimited')}
                </p>
              </div>
              {onNavigateTab && effectiveSub.canWrite && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('staff')}
                  className="px-3 py-2 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-xs font-medium text-gray-700 cursor-pointer flex items-center gap-1"
                >
                  <LuUsers className="w-[18px] h-[18px]" />
                  {t('Staff')}
                </button>
              )}
            </div>
          </div>

          {/* Pending Upgrade Request Banner */}
          {pendingStoreReq && (
            <div className="mt-4 p-3 rounded-lg bg-white border border-blue-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="text-xs text-gray-700">
                <span className="font-semibold text-blue-800">{t('Pending Upgrade Request:')}</span>{' '}
                {t('{{plan}} ({{cycle}} • {{amount}}) — awaiting Super Admin activation.', {
                  plan: t(getPlanDefinition(pendingStoreReq.planTier).name),
                  cycle: t(getCycleShortLabel(pendingStoreReq.billingCycle)),
                  amount: formatInrAmount(pendingStoreReq.priceInr)
                })}
                {pendingStoreReq.paymentReference && (
                  <span className="ml-2 font-mono text-[11px] text-gray-500">
                    {t('Ref')}: {pendingStoreReq.paymentReference}
                  </span>
                )}
              </div>
              <button
                type="button"
                disabled={cancellingId === pendingStoreReq.id}
                onClick={() => handleCancelRequest(pendingStoreReq.id)}
                className="px-2.5 py-1 rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-medium cursor-pointer self-start sm:self-auto"
              >
                {cancellingId === pendingStoreReq.id ? t('Cancelling...') : t('Cancel Request')}
              </button>
            </div>
          )}
        </div>
      )}

      {/* ==================== PRICING PLANS GRID ==================== */}
      <div className="bg-white p-4 sm:p-6 rounded-xl border border-gray-200/80 shadow-2xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 pb-4">
          <div>
            <h3 className="text-sm sm:text-base font-semibold text-gray-900">
              {t('Choose Your Plan & Duration')}
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              {t('All new accounts start with a {{days}}-day free trial. Pick any one plan and duration below.', { days: TRIAL_DAYS })}
            </p>
          </div>

          {/* Active Single Selection Summary */}
          {(() => {
            const activePlan = SUBSCRIPTION_PLANS.find((p) => p.id === selectedPlanId) || SUBSCRIPTION_PLANS[1];
            const activeCycle = planCycles[activePlan.id] || '3m';
            const activeDur = activePlan.durations.find((d) => d.cycle === activeCycle) || activePlan.durations[0];
            return (
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-gray-50 border border-gray-200/80 text-xs self-start sm:self-auto">
                <span className="text-gray-500">{t('Selected:')}</span>
                <span className="font-semibold text-gray-900">{t(activePlan.name)}</span>
                <span className="text-gray-400">•</span>
                <span className="font-medium text-gray-700">{t(activeDur.label)}</span>
                <span className="font-bold font-mono text-gray-900">{formatInrAmount(activeDur.priceInr)}</span>
              </div>
            );
          })()}
        </div>

        {/* 3 Plan Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {SUBSCRIPTION_PLANS.map((plan) => {
            const cardCycle = planCycles[plan.id] || '3m';
            const selectedDuration =
              plan.durations.find((d) => d.cycle === cardCycle) || plan.durations[0];
            const monthlyEquivalent = Math.round(selectedDuration.priceInr / selectedDuration.months);
            const isCurrentTier =
              !isSuperAdmin &&
              effectiveSub?.isPaidActive &&
              effectiveSub?.planTier === plan.id;
            const isSelectedCard = selectedPlanId === plan.id;

            return (
              <div
                key={plan.id}
                onClick={() => setSelectedPlanId(plan.id)}
                className={`rounded-xl border p-4 sm:p-5 flex flex-col justify-between gap-4 transition-all cursor-pointer ${
                  isSelectedCard
                    ? 'theme-card-selected border-gray-900 ring-1 ring-gray-900/20'
                    : 'bg-gray-50/40 border-gray-200 hover:border-gray-300'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="text-sm sm:text-base font-bold text-gray-900">{t(plan.name)}</h4>
                      <p className="text-[11px] text-gray-500 mt-0.5 leading-snug">{t(plan.tagline)}</p>
                    </div>
                    <span
                      className={`px-2 py-0.5 text-[10px] font-semibold rounded-full shrink-0 ${
                        isSelectedCard
                          ? 'theme-accent bg-gray-900 text-white'
                          : 'bg-white text-gray-700 border border-gray-200'
                      }`}
                    >
                      {isSelectedCard ? t('Selected') : t(plan.badge)}
                    </span>
                  </div>

                  {/* Highlighted Price for this card's selected cycle */}
                  <div className="p-3 rounded-xl bg-white border border-gray-200/80">
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-2xl font-extrabold text-gray-900 font-mono">
                        {formatInrAmount(selectedDuration.priceInr)}
                      </span>
                      <span className="text-xs text-gray-500">
                        / {t(selectedDuration.label)}
                      </span>
                    </div>
                    <p className="text-[11px] text-gray-500 mt-0.5">
                      {t('Effective ~{{amount}}/month', { amount: formatInrAmount(monthlyEquivalent) })} •{' '}
                      {plan.maxStaff === null
                        ? t('Unlimited staff')
                        : plan.maxStaff === 0
                        ? t('0 sub-users (Admin only)')
                        : plan.maxStaff === 1
                        ? t('1 sub-user')
                        : t('Up to {{count}} staff', { count: plan.maxStaff })}
                    </p>

                    {/* Per-plan duration pills: changing a duration only updates this plan's price */}
                    <div className="grid grid-cols-3 gap-1.5 mt-3 pt-2.5 border-t border-gray-100">
                      {plan.durations.map((dur) => {
                        const activeDur = isSelectedCard && dur.cycle === cardCycle;
                        return (
                          <button
                            key={dur.cycle}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedPlanId(plan.id);
                              setPlanCycles((prev) => ({ ...prev, [plan.id]: dur.cycle }));
                            }}
                            className={`p-1.5 rounded-lg border text-center transition-colors cursor-pointer focus:outline-hidden ${
                              activeDur
                                ? 'bg-gray-900 text-white border-gray-900'
                                : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                            }`}
                          >
                            <div className="text-[10px] opacity-85">
                              {dur.months === 12 ? t('1 Year') : t('{{months}} Mo', { months: dur.months })}
                            </div>
                            <div className="text-[11px] font-bold font-mono">
                              {formatInrAmount(dur.priceInr)}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Features */}
                  <ul className="space-y-1.5">
                    {plan.highlights.map((item) => (
                      <li key={item} className="flex items-start gap-2 text-xs text-gray-700">
                        <LuCheck className="w-[18px] h-[18px] text-emerald-600 shrink-0 mt-0.5" />
                        <span>{t(item)}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {!isSuperAdmin && (
                  <button
                    type="button"
                    disabled={Boolean(pendingStoreReq)}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedPlanId(plan.id);
                      setRequestTarget({ plan, duration: selectedDuration });
                      setPaymentRef('');
                      setRequestNote('');
                    }}
                    className={`w-full py-2.5 px-4 rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 ${
                      isSelectedCard
                        ? 'bg-gray-900 hover:bg-gray-800 text-white shadow-xs'
                        : 'bg-white hover:bg-gray-100 text-gray-900 border border-gray-300'
                    }`}
                  >
                    <span>
                      {pendingStoreReq
                        ? t('Upgrade Request Pending')
                        : isCurrentTier
                        ? t('Renew / Switch ({{duration}})', { duration: t(selectedDuration.label) })
                        : t('Request {{plan}} ({{amount}})', { plan: t(plan.shortName), amount: formatInrAmount(selectedDuration.priceInr) })}
                    </span>
                    <LuArrowUpRight className="w-[18px] h-[18px]" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* ==================== COMPARISON MATRIX ==================== */}
      <div className="bg-white rounded-xl border border-gray-200/80 shadow-2xs overflow-hidden">
        <div className="px-4 py-3 border-b border-gray-100 bg-gray-50/70">
          <h3 className="text-xs sm:text-sm font-semibold text-gray-900">
            {t('Plan Feature & Module Matrix')}
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-gray-200 text-gray-600 bg-gray-50/40">
                <th className="py-2.5 px-4 font-semibold">{t('Module / Capability')}</th>
                <th className="py-2.5 px-3 font-semibold text-center">{t('{{days}}d Trial', { days: TRIAL_DAYS })}</th>
                <th className="py-2.5 px-3 font-semibold text-center">{t('Base')}</th>
                <th className="py-2.5 px-3 font-semibold text-center">{t('Standard')}</th>
                <th className="py-2.5 px-3 font-semibold text-center">{t('Enterprise')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {COMPARISON_ROWS.map((row) => (
                <tr key={row.label} className="hover:bg-gray-50/40">
                  <td className="py-2.5 px-4 font-medium text-gray-800">{t(row.label)}</td>
                  {['trial', 'base', 'standard', 'enterprise'].map((tier) => {
                    const val = row[tier];
                    return (
                      <td key={tier} className="py-2.5 px-3 text-center">
                        {typeof val === 'string' ? (
                          <span className="font-mono font-semibold text-gray-800">{t(val)}</span>
                        ) : val ? (
                          <LuCircleCheck className="w-[18px] h-[18px] text-emerald-600 mx-auto" />
                        ) : (
                          <LuX className="w-[18px] h-[18px] text-gray-300 mx-auto" />
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* ==================== STORE HISTORY (FOR ADMIN) ==================== */}
      {!isSuperAdmin && (storeRequests.length > 0 || subHistory.length > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-white rounded-xl border border-gray-200/80 shadow-2xs overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-100 bg-gray-50/70 flex items-center gap-2">
              <LuSparkles className="w-[18px] h-[18px] text-gray-600" />
              <h3 className="text-xs font-semibold text-gray-900">{t('Your Upgrade Requests')}</h3>
            </div>
            {storeRequests.length === 0 ? (
              <div className="p-4 text-xs text-gray-500">{t('No upgrade requests submitted yet.')}</div>
            ) : (
              <div className="divide-y divide-gray-100">
                {storeRequests.map((reqItem) => (
                  <div key={reqItem.id} className="p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-gray-900">
                        {t(getPlanDefinition(reqItem.planTier).name)} • {t(getCycleShortLabel(reqItem.billingCycle))}
                      </span>
                      <span className="font-mono font-semibold text-gray-800">
                        {formatInrAmount(reqItem.priceInr)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-gray-500">
                      <span>{t('Status')}: {t(reqItem.status.toUpperCase())}</span>
                      <span>{formatDateDisplay(reqItem.createdAt)}</span>
                    </div>
                    {reqItem.rejectionReason && (
                      <p className="text-[11px] text-rose-600">{t('Reason')}: {reqItem.rejectionReason}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white rounded-xl border border-gray-200/80 shadow-2xs overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-100 bg-gray-50/70 space-y-2">
              <div className="flex items-center gap-2">
                <LuHistory className="w-[18px] h-[18px] text-gray-600" />
                <h3 className="text-xs font-semibold text-gray-900">{t('Subscription Activity Log')}</h3>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder={t('Search event or note...')}
                  className="flex-1 min-w-[140px] px-2.5 py-1 bg-white border border-gray-200 rounded-lg text-xs"
                />
                <DateRangeFilterBar
                  range={historyRange}
                  onRangeChange={setHistoryRange}
                  customStartDate={historyStart}
                  customEndDate={historyEnd}
                  onCustomStartChange={setHistoryStart}
                  onCustomEndChange={setHistoryEnd}
                />
              </div>
            </div>
            <VirtualizedList
              items={filteredSubHistory}
              estimateSize={76}
              getItemKey={(ev, idx) => `${ev.createdAt}-${ev.id || idx}`}
              ariaLabel={t('Subscription History')}
              maxHeight="50vh"
              empty={<div className="p-4 text-xs text-gray-500">{t('No subscription events recorded yet.')}</div>}
              renderItem={(ev) => (
                <div className="p-3 text-xs space-y-0.5 border-b border-gray-100">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-gray-900 capitalize">
                      {t(String(ev.action || '').replace(/_/g, ' '))}
                    </span>
                    <span className="text-[11px] text-gray-500">{formatDateDisplay(ev.createdAt)}</span>
                  </div>
                  <p className="text-[11px] text-gray-600">
                    {t(getPlanDefinition(ev.planTier).name)} ({t(getCycleShortLabel(ev.billingCycle))})
                    {ev.priceInr > 0 ? ` • ${formatInrAmount(ev.priceInr)}` : ''}
                    {ev.endsAt ? ` • ${t('Valid till {{date}}', { date: formatDateDisplay(ev.endsAt) })}` : ''}
                  </p>
                  {ev.note && <p className="text-[11px] text-gray-500">{ev.note}</p>}
                </div>
              )}
            />
          </div>
        </div>
      )}

      {/* ==================== MODAL: STORE ADMIN REQUEST UPGRADE ==================== */}
      {requestTarget && (
        <div className="fixed inset-0 z-50 bg-gray-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 max-w-md w-full shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-gray-900">
                {t('Request {{plan}}', { plan: t(requestTarget.plan.name) })}
              </h3>
              <button
                type="button"
                onClick={() => setRequestTarget(null)}
                className="p-1 text-gray-400 hover:text-gray-700 cursor-pointer"
              >
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>
            <form onSubmit={handleSubmitUpgradeRequest} className="p-5 space-y-4">
              <div className="p-3 rounded-xl bg-gray-50 border border-gray-200 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-gray-500">{t('Selected Plan')}</span>
                  <span className="font-semibold text-gray-900">{t(requestTarget.plan.name)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-gray-500">{t('Billing Duration')}</span>
                  <span className="font-semibold text-gray-900">{t(requestTarget.duration.label)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-gray-500">{t('Total Amount')}</span>
                  <span className="font-bold font-mono text-gray-900">
                    {formatInrAmount(requestTarget.duration.priceInr)}
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  {t('Payment Reference / UTR (Optional)')}
                </label>
                <input
                  type="text"
                  value={paymentRef}
                  onChange={(e) => setPaymentRef(e.target.value)}
                  placeholder={t('e.g. UPI Ref / Transaction ID')}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg text-xs text-gray-900 focus:outline-hidden"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  {t('Note for Super Admin (Optional)')}
                </label>
                <textarea
                  rows={2}
                  value={requestNote}
                  onChange={(e) => setRequestNote(e.target.value)}
                  placeholder={t('Any billing or activation note...')}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg text-xs text-gray-900 focus:outline-hidden"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setRequestTarget(null)}
                  className="px-3.5 py-2 rounded-lg border border-gray-200 text-xs font-medium text-gray-700 hover:bg-gray-50 cursor-pointer"
                >
                  {t('Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={submittingRequest}
                  className="px-4 py-2 rounded-lg bg-gray-900 hover:bg-gray-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {submittingRequest && <LuLoaderCircle className="w-[18px] h-[18px] animate-spin" />}
                  {t('Submit Upgrade Request')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== MODAL: SUPER ADMIN ACTIVATE PLAN ==================== */}
      {activateTargetStore && (
        <div className="fixed inset-0 z-50 bg-gray-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 max-w-md w-full shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-gray-900">
                {t('Activate Plan: {{storeName}}', { storeName: activateTargetStore.storeName })}
              </h3>
              <button
                type="button"
                onClick={() => setActivateTargetStore(null)}
                className="p-1 text-gray-400 hover:text-gray-700 cursor-pointer"
              >
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>
            <form onSubmit={handleSuperActivateStore} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {SUBSCRIPTION_PLANS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setActivatePlanTier(p.id)}
                    className={`p-2 rounded-xl border text-xs font-semibold cursor-pointer ${
                      activatePlanTier === p.id
                        ? 'bg-gray-900 text-white border-gray-900'
                        : 'bg-gray-50 text-gray-700 border-gray-200'
                    }`}
                  >
                    {p.shortName}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {(getPlanDefinition(activatePlanTier).durations || []).map((dur) => (
                  <button
                    key={dur.cycle}
                    type="button"
                    onClick={() => setActivateCycle(dur.cycle)}
                    className={`p-2 rounded-xl border text-center cursor-pointer ${
                      activateCycle === dur.cycle
                        ? 'bg-gray-900 text-white border-gray-900'
                        : 'bg-gray-50 text-gray-700 border-gray-200'
                    }`}
                  >
                    <div className="text-[10px] opacity-85">{dur.label}</div>
                    <div className="text-xs font-bold font-mono">{formatInrAmount(dur.priceInr)}</div>
                  </button>
                ))}
              </div>

              <label className="flex items-center gap-2 text-xs text-gray-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={activateExtendCurrent}
                  onChange={(e) => setActivateExtendCurrent(e.target.checked)}
                />
                <span>{t('Extend from existing end date if same plan is still active')}</span>
              </label>

              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">{t('Payment Reference')}</label>
                <input
                  type="text"
                  value={activatePayRef}
                  onChange={(e) => setActivatePayRef(e.target.value)}
                  placeholder={t('Optional UTR / receipt #')}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg text-xs text-gray-900 focus:outline-hidden"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">{t('Admin Note')}</label>
                <input
                  type="text"
                  value={activateNote}
                  onChange={(e) => setActivateNote(e.target.value)}
                  placeholder={t('Optional note')}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg text-xs text-gray-900 focus:outline-hidden"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setActivateTargetStore(null)}
                  className="px-3.5 py-2 rounded-lg border border-gray-200 text-xs font-medium text-gray-700 hover:bg-gray-50 cursor-pointer"
                >
                  {t('Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={busyAction}
                  className="px-4 py-2 rounded-lg bg-gray-900 hover:bg-gray-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {busyAction && <LuLoaderCircle className="w-[18px] h-[18px] animate-spin" />}
                  {t('Activate Plan Now')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== MODAL: SUPER ADMIN REJECT REQUEST ==================== */}
      {rejectTargetReq && (
        <div className="fixed inset-0 z-50 bg-gray-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 max-w-md w-full shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-gray-900">
                {t('Reject Upgrade Request')}
              </h3>
              <button
                type="button"
                onClick={() => setRejectTargetReq(null)}
                className="p-1 text-gray-400 hover:text-gray-700 cursor-pointer"
              >
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>
            <form onSubmit={handleSuperRejectRequest} className="p-5 space-y-4">
              <p className="text-xs text-gray-600">
                {t('Reject request from {{store}} for {{plan}} ({{cycle}})?', {
                  store: rejectTargetReq.storeName || rejectTargetReq.ownerName,
                  plan: t(getPlanDefinition(rejectTargetReq.planTier).name),
                  cycle: t(getCycleShortLabel(rejectTargetReq.billingCycle))
                })}
              </p>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">{t('Reason (Optional)')}</label>
                <input
                  type="text"
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder={t('e.g. Payment UTR not verified yet')}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg text-xs text-gray-900 focus:outline-hidden"
                />
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRejectTargetReq(null)}
                  className="px-3.5 py-2 rounded-lg border border-gray-200 text-xs font-medium text-gray-700 hover:bg-gray-50 cursor-pointer"
                >
                  {t('Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={busyAction}
                  className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {t('Confirm Rejection')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
