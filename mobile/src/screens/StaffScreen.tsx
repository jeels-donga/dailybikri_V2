import React, { useEffect, useMemo, useState } from 'react';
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
import { AuthUser, PendingAdminRequest, UserRole } from '../types';
import type { StoreSubscription } from '../utils/subscriptionPlans';
import { useTheme } from '../context/ThemeContext';
import { useResponsive, centeredContentStyle } from '../utils/responsive';
import { apiFetch } from '../services/api';
import { cacheUsernameStatus, getCachedUsernameStatus } from '../utils/usernameAvailability';
import {
  ALL_ROLES,
  canManageStaff,
  getCreatableRoles,
  getRoleLabel,
  getVisiblePolicyRoles,
  isSuperAdminRole,
  ROLE_ALLOWED_TABS,
  ROLE_SHORT_DESCRIPTIONS,
  STAFF_MANAGER_ROLES,
  SUB_USER_ROLES,
} from '../utils/roles';
import {
  Badge,
  Card,
  ConfirmDialog,
  EmptyState,
  HorizontalChips,
  KeyboardAwareScrollView,
  KeyboardModalOverlay,
  LabeledInput,
  ModalHeader,
  MultiSelectFilterField,
  ThemedButton,
} from '../components/UIPrimitives';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, isOptimisticRecord } from '../utils/liveSync';
import { matchesMultiFilter } from '../utils/filterUtils';
import { MobileListScreenSkeleton } from '../components/ScreenSkeletons';

export interface StaffScreenProps {
  authUser: AuthUser;
  pendingAdmins: PendingAdminRequest[];
  subscription?: StoreSubscription | null;
  onOpenSubscription?: () => void;
  onRefreshPending: () => Promise<void>;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export default function StaffScreen({
  authUser,
  pendingAdmins,
  subscription = null,
  onOpenSubscription,
  onRefreshPending,
  onShowToast,
}: StaffScreenProps) {
  const { t } = useTranslation();
  const { runOptimisticDomain, runOptimisticLocal } = useOptimistic();
  const { tokens } = useTheme();
  const r = useResponsive();
  const cardCols = r.colsFor(1, 2, 2);
  const [staff, setStaff] = useState<AuthUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [nextStaffCursor, setNextStaffCursor] = useState<string | null>(null);
  const [hasMoreStaff, setHasMoreStaff] = useState(false);
  const [loadingMoreStaff, setLoadingMoreStaff] = useState(false);
  const [totalStaff, setTotalStaff] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilters, setRoleFilters] = useState<string[]>([]);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'suspended'>('all');
  const [ownerFilters, setOwnerFilters] = useState<string[]>([]);

  // Add/Edit staff modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<AuthUser | null>(null);
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<UserRole>('cashier');
  const [ownerId, setOwnerId] = useState('');
  const [password, setPassword] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [usernameStatus, setUsernameStatus] = useState<{
    checking: boolean;
    available: boolean | null;
    message: string;
  }>({ checking: false, available: null, message: '' });

  // Reject / Delete admin request modal
  const [rejectTarget, setRejectTarget] = useState<PendingAdminRequest | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [deletePendingTarget, setDeletePendingTarget] = useState<PendingAdminRequest | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  // Delete staff confirm
  const [deleteTarget, setDeleteTarget] = useState<AuthUser | null>(null);

  const isSuper = isSuperAdminRole(authUser.role);
  const canManage = canManageStaff(authUser.role);
  const creatableRoles = getCreatableRoles(authUser.role);
  const policyRoles = getVisiblePolicyRoles(authUser.role);

  const adminOwners = useMemo(
    () =>
      staff.filter(
        (u) => STAFF_MANAGER_ROLES.includes(u.role) && u.id !== authUser.id
      ),
    [staff, authUser.id]
  );

  const roleCounts = useMemo(
    () => ({
      total: staff.length,
      admins: staff.filter((u) => STAFF_MANAGER_ROLES.includes(u.role)).length,
      managers: staff.filter((u) => u.role === 'manager').length,
      cashiers: staff.filter((u) => u.role === 'cashier').length,
      accountants: staff.filter((u) => u.role === 'accountant').length,
    }),
    [staff]
  );

  const filteredStaff = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return staff.filter((u) => {
      if (!matchesMultiFilter(roleFilters, u.role)) return false;
      if (statusFilter === 'active' && u.isActive === false) return false;
      if (statusFilter === 'suspended' && u.isActive !== false) return false;
      if (isSuper && ownerFilters.length > 0) {
        const ownerKey = u.ownerId || '';
        const matchedOwner = ownerFilters.some((ownerOptId) =>
          ownerOptId === '__mine__'
            ? (!ownerKey || ownerKey === authUser.id || u.id === authUser.id)
            : (ownerKey === ownerOptId || u.id === ownerOptId)
        );
        if (!matchedOwner) return false;
      }
      if (!q) return true;
      return (
        u.name?.toLowerCase().includes(q) ||
        u.username?.toLowerCase().includes(q) ||
        u.email?.toLowerCase().includes(q) ||
        u.phone?.toLowerCase().includes(q)
      );
    });
  }, [staff, searchQuery, roleFilters, statusFilter, isSuper, ownerFilters, authUser.id]);

  useEffect(() => {
    if (!modalOpen || editingUser) {
      setUsernameStatus({ checking: false, available: null, message: '' });
      return;
    }
    const clean = username.toLowerCase().trim();
    if (!clean) {
      setUsernameStatus({ checking: false, available: null, message: '' });
      return;
    }
    if (clean.length < 3 || /\s/.test(clean)) {
      setUsernameStatus({
        checking: false,
        available: false,
        message: 'Min 3 characters, no spaces allowed.',
      });
      return;
    }
    const cached = getCachedUsernameStatus(clean);
    if (cached) {
      setUsernameStatus(cached);
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    setUsernameStatus({ checking: true, available: null, message: 'Checking availability...' });
    const timer = setTimeout(async () => {
      try {
        const { res, data } = await apiFetch<{ available?: boolean; message?: string }>(
          `/api/auth/check-username?username=${encodeURIComponent(clean)}`,
          { silent: true, signal: controller.signal }
        );
        if (!cancelled && !controller.signal.aborted && res.ok) {
          const nextStatus = {
            checking: false,
            available: Boolean(data.available),
            message: data.message || (data.available ? 'Username available' : 'Username taken'),
          };
          cacheUsernameStatus(clean, nextStatus);
          setUsernameStatus(nextStatus);
        }
      } catch {
        if (!cancelled && !controller.signal.aborted) {
          setUsernameStatus({ checking: false, available: null, message: '' });
        }
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [username, modalOpen, editingUser]);

  const loadStaff = async (opts?: { silent?: boolean }) => {
    try {
      const { res, data } = await apiFetch<{
        success?: boolean;
        users?: AuthUser[];
        total?: number;
        pagination?: { hasMore?: boolean; nextCursor?: string | null };
      }>('/api/users?limit=50', { silent: opts?.silent });
      if (res.ok && Array.isArray(data.users)) {
        setStaff(data.users);
        setTotalStaff(typeof data.total === 'number' ? data.total : data.users.length);
        setNextStaffCursor(data.pagination?.nextCursor || null);
        setHasMoreStaff(Boolean(data.pagination?.hasMore && data.pagination?.nextCursor));
      }
    } catch (err) {
      onShowToast('error', (err as Error)?.message || t('Failed to load staff.'));
    } finally {
      setLoading(false);
    }
  };

  const loadMoreStaff = async () => {
    if (!nextStaffCursor || loadingMoreStaff) return;
    setLoadingMoreStaff(true);
    try {
      const { res, data } = await apiFetch<{
        success?: boolean;
        users?: AuthUser[];
        total?: number;
        pagination?: { hasMore?: boolean; nextCursor?: string | null };
      }>(`/api/users?limit=50&cursor=${encodeURIComponent(nextStaffCursor)}`, { silent: true });
      if (res.ok && Array.isArray(data.users)) {
        setStaff((prev) => {
          const seen = new Set(prev.map((u) => u.id));
          return [...prev, ...data.users!.filter((u) => !seen.has(u.id))];
        });
        if (typeof data.total === 'number') setTotalStaff(data.total);
        setNextStaffCursor(data.pagination?.nextCursor || null);
        setHasMoreStaff(Boolean(data.pagination?.hasMore && data.pagination?.nextCursor));
      }
    } catch (err) {
      onShowToast('error', (err as Error)?.message || t('Failed to load more staff.'));
    } finally {
      setLoadingMoreStaff(false);
    }
  };

  useEffect(() => {
    loadStaff();
  }, []);

  const openAddStaff = () => {
    setEditingUser(null);
    setName('');
    setUsername('');
    setEmail('');
    setPhone('');
    setRole(creatableRoles[0] || 'cashier');
    setOwnerId('');
    setPassword('');
    setIsActive(true);
    setModalOpen(true);
  };

  const openEditStaff = (u: AuthUser) => {
    setEditingUser(u);
    setName(u.name || '');
    setUsername(u.username || '');
    setEmail(u.email || '');
    setPhone(u.phone || '');
    setRole(u.role);
    setOwnerId(u.ownerId ? String(u.ownerId) : '');
    setPassword('');
    setIsActive(u.isActive !== false);
    setModalOpen(true);
  };

  const handleSaveStaff = async () => {
    if (!name.trim() || !username.trim()) {
      onShowToast('error', t('Name and username are required.'));
      return;
    }
    if (!editingUser && password.length < 6) {
      onShowToast('error', t('Initial password must be at least 6 characters.'));
      return;
    }
    if (!editingUser && usernameStatus.available === false) {
      onShowToast('error', usernameStatus.message || t('Username is unavailable.'));
      return;
    }

    if (editingUser && isOptimisticRecord(editingUser)) {
      onShowToast('error', t('Could not save user.'));
      return;
    }

    const editingTarget = editingUser;
    const isEdit = Boolean(editingTarget);
    const endpoint = isEdit ? `/api/users/${editingTarget!.id}` : '/api/users';
    const payload: Record<string, unknown> = {
      name: name.trim(),
      username: username.trim().toLowerCase(),
      email: email.trim().toLowerCase(),
      phone: phone.trim(),
      role,
      isActive,
      ...(isSuper && SUB_USER_ROLES.includes(role) ? { ownerId: ownerId || null } : {}),
    };
    if (password.trim()) {
      payload.password = password.trim();
    }

    const tempUser: AuthUser = isEdit && editingTarget
      ? {
          ...editingTarget,
          name: String(payload.name),
          email: String(payload.email),
          phone: String(payload.phone),
          role,
          isActive,
          ...(payload.ownerId !== undefined ? { ownerId: (payload.ownerId as string) || undefined } : {}),
        }
      : {
          id: createOptimisticId('user'),
          name: String(payload.name),
          username: String(payload.username),
          email: String(payload.email),
          phone: String(payload.phone),
          role,
          ownerId: (payload.ownerId as string) || authUser.id,
          isActive,
        };

    setModalOpen(false);
    setSaving(false);
    onShowToast('success', isEdit ? t('Staff account updated!') : t('Staff user created!'));

    void runOptimisticLocal<AuthUser>({
      currentList: staff,
      setList: setStaff,
      actions: [
        isEdit
          ? {
              type: 'update',
              targetId: editingTarget!.id,
              idFn: (x) => String(x?.id || ''),
              patch: tempUser,
              resolveServerItem: (d: unknown) => (d as { user?: AuthUser } | undefined)?.user,
            }
          : {
              type: 'create',
              tempItem: tempUser,
              idFn: (x) => String(x?.id || ''),
              resolveServerItem: (d: unknown) => (d as { user?: AuthUser } | undefined)?.user,
            },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; user?: AuthUser; message?: string }>(endpoint, {
          method: isEdit ? 'PUT' : 'POST',
          silent: true,
          body: JSON.stringify(payload),
        }),
      errorMessage: t('Could not save user.'),
      silentGlobalError: true,
      onCommit: async () => {
        await loadStaff({ silent: true });
      },
      onRollback: (msg) => {
        onShowToast('error', msg || t('Could not save user.'));
      },
    });
  };

  const handleApproveAdmin = async (reqItem: PendingAdminRequest) => {
    if (isOptimisticRecord(reqItem)) return;
    const tempAdminId = createOptimisticId('user');
    const tempAdmin: AuthUser = {
      id: tempAdminId,
      name: reqItem.name,
      username: reqItem.username,
      email: reqItem.email || '',
      phone: reqItem.phone || '',
      role: 'admin',
      isActive: true,
    };

    setActionBusy(false);
    setStaff((prev) => [tempAdmin, ...prev]);
    onShowToast('success', t('Approved {{name}} as Store Admin!', { name: reqItem.name }));

    void runOptimisticDomain({
      actions: [
        {
          type: 'remove',
          domain: 'pendingAdmins',
          targetId: reqItem.id,
          idFn: (x) => String(x?.id || x?._id || ''),
        },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; message?: string }>(
          `/api/users/pending-admins/${reqItem.id}/approve`,
          { method: 'POST', silent: true, body: JSON.stringify({}) }
        ),
      scope: 'staff',
      errorMessage: t('Approval failed.'),
      silentGlobalError: true,
      onCommit: async () => {
        await Promise.all([onRefreshPending(), loadStaff({ silent: true })]);
      },
      onRollback: (msg) => {
        setStaff((prev) => prev.filter((u) => u.id !== tempAdminId));
        onShowToast('error', msg || t('Approval failed.'));
      },
    });
  };

  const handleRejectAdmin = async () => {
    if (!rejectTarget || isOptimisticRecord(rejectTarget)) return;
    const reqItem = rejectTarget;
    const reasonText = rejectReason.trim() || 'Rejected by Super Admin';
    setRejectTarget(null);
    setRejectReason('');
    setActionBusy(false);
    onShowToast('info', t('Admin request rejected.'));

    void runOptimisticDomain({
      actions: [
        {
          type: 'update',
          domain: 'pendingAdmins',
          targetId: reqItem.id,
          idFn: (x) => String(x?.id || x?._id || ''),
          patch: { approvalStatus: 'rejected', rejectionReason: reasonText },
        },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; message?: string }>(
          `/api/users/pending-admins/${reqItem.id}/reject`,
          {
            method: 'POST',
            silent: true,
            body: JSON.stringify({ reason: reasonText }),
          }
        ),
      scope: 'staff',
      errorMessage: t('Reject failed.'),
      silentGlobalError: true,
      onCommit: async () => {
        await onRefreshPending();
      },
      onRollback: (msg) => {
        onShowToast('error', msg || t('Reject failed.'));
      },
    });
  };

  const handleDeletePendingAdmin = async () => {
    if (!deletePendingTarget) return;
    setActionBusy(true);
    try {
      const { res, data } = await apiFetch<{ success?: boolean; message?: string }>(
        `/api/users/pending-admins/${deletePendingTarget.id}`,
        { method: 'DELETE' }
      );
      if (!res.ok || !data.success) {
        onShowToast('error', data?.message || t('Delete failed.'));
        return;
      }
      setDeletePendingTarget(null);
      await onRefreshPending();
      onShowToast('success', t('Removed registration request.'));
    } finally {
      setActionBusy(false);
    }
  };

  const handleDeleteStaff = async () => {
    if (!deleteTarget) return;
    setActionBusy(true);
    try {
      const { res, data } = await apiFetch<{ success?: boolean; message?: string }>(
        `/api/users/${deleteTarget.id}`,
        { method: 'DELETE' }
      );
      if (!res.ok || !data.success) {
        onShowToast('error', data.message || t('Delete failed.'));
        return;
      }
      setDeleteTarget(null);
      await loadStaff();
      onShowToast('success', t('Removed {{name}}', { name: deleteTarget.name }));
    } finally {
      setActionBusy(false);
    }
  };

  if (loading && staff.length === 0) {
    return (
      <ScrollView showsVerticalScrollIndicator={false}>
        <MobileListScreenSkeleton
          kpiCount={5}
          kpiCols={r.colsFor(2, 3, 5)}
          cardCols={cardCols}
          chips={4}
        />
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
            await Promise.all([loadStaff(), onRefreshPending()]);
            setRefreshing(false);
          }}
        />
      }
      showsVerticalScrollIndicator={false}
    >
      {/* Staff Stats Strip (5 Role KPIs matching Desktop) */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 8 }}
      >
        {[
          { label: 'Total Accounts', val: roleCounts.total, color: tokens.text },
          { label: 'Admins', val: roleCounts.admins, color: tokens.purpleText },
          { label: 'Managers', val: roleCounts.managers, color: tokens.blueText },
          { label: 'Cashiers', val: roleCounts.cashiers, color: tokens.emeraldText },
          { label: 'Accountants', val: roleCounts.accountants, color: tokens.amberText },
        ].map((kpi) => (
          <View
            key={kpi.label}
            style={[
              styles.kpiStatBox,
              { backgroundColor: tokens.card, borderColor: tokens.border },
            ]}
          >
            <Text style={{ fontSize: 10.5, fontWeight: '600', color: tokens.textMuted }}>
              {t(kpi.label)}
            </Text>
            <Text style={{ fontSize: 18, fontWeight: '900', color: kpi.color }}>
              {kpi.val}
            </Text>
          </View>
        ))}
      </ScrollView>

      {/* Super Admin Pending Approvals */}
      {isSuper && pendingAdmins.length > 0 && (
        <Card style={{ gap: 10 }}>
          <Text style={[styles.sectionTitle, { color: tokens.amberText }]}>
            {t('Pending Admin Approvals ({{count}})', { count: pendingAdmins.length })}
          </Text>
          <View style={{ flexDirection: cardCols > 1 ? 'row' : 'column', flexWrap: 'wrap', gap: 8 }}>
            {pendingAdmins.map((req) => (
              <View
                key={req.id}
                style={[
                  styles.subCard,
                  {
                    width: cardCols > 1 ? '49%' : '100%',
                    backgroundColor: tokens.cardSecondary,
                    borderColor: tokens.border,
                  },
                ]}
              >
                <Text style={{ fontWeight: '700', color: tokens.text }}>{req.name}</Text>
                <Text style={{ fontSize: 12, color: tokens.textMuted }}>
                  @{req.username} • {req.email}
                </Text>
                <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                  <Badge
                    label={req.approvalStatus}
                    tone={req.approvalStatus === 'rejected' ? 'rose' : 'amber'}
                  />
                  {req.emailVerified && <Badge label={t('Email Verified')} tone="emerald" />}
                  {req.mobileVerified && <Badge label={t('Phone Verified')} tone="emerald" />}
                </View>
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
                  {req.approvalStatus === 'pending' && (
                    <>
                      <ThemedButton
                        title={t('Approve')}
                        variant="emerald"
                        compact
                        loading={actionBusy}
                        onPress={() => handleApproveAdmin(req)}
                      />
                      <ThemedButton
                        title={t('Reject')}
                        variant="danger"
                        compact
                        onPress={() => setRejectTarget(req)}
                      />
                    </>
                  )}
                  <ThemedButton
                    title={t('Delete Request')}
                    variant="secondary"
                    icon="trash-outline"
                    compact
                    onPress={() => setDeletePendingTarget(req)}
                  />
                </View>
              </View>
            ))}
          </View>
        </Card>
      )}

      {/* Team Members */}
      <Card style={{ gap: 10 }}>
        <View style={[styles.rowBetween, { flexWrap: 'wrap', gap: 8 }]}>
          <View>
            <Text style={[styles.sectionTitle, { color: tokens.text }]}>
              {t('Staff & Accounts ({{count}})', { count: filteredStaff.length })}
            </Text>
            {!isSuper && subscription && !subscription.isPlatformAdmin && (
              <Text style={{ fontSize: 11, color: tokens.textMuted }}>
                {t('Active Seats: {{active}} / {{max}} ({{plan}})', {
                  active: staff.filter(
                    (u) => ['manager', 'cashier', 'accountant'].includes(u.role) && u.isActive !== false
                  ).length,
                  max: subscription.maxStaff ?? '∞',
                  plan: t(subscription.shortName),
                })}
              </Text>
            )}
          </View>
          {canManage && (
            <ThemedButton
              title={t('+ Add Staff')}
              compact
              disabled={Boolean(
                !isSuper && subscription && !subscription.isPlatformAdmin && subscription.maxStaff === 0
              )}
              onPress={openAddStaff}
            />
          )}
        </View>

        {!isSuper &&
          subscription &&
          !subscription.isPlatformAdmin &&
          subscription.maxStaff !== null &&
          staff.filter((u) => ['manager', 'cashier', 'accountant'].includes(u.role) && u.isActive !== false).length >=
            subscription.maxStaff && (
            <View
              style={[
                styles.subCard,
                { backgroundColor: tokens.amberBg, borderColor: tokens.amberBorder },
              ]}
            >
              <Text style={{ fontSize: 11.5, color: tokens.amberText, fontWeight: '600' }}>
                {subscription.maxStaff === 0
                  ? t(
                      'Sub-user creation is not allowed on the {{plan}} (0 sub-users). Upgrade to Standard (1 sub-user) or Enterprise to add staff.',
                      { plan: t(subscription.planName) }
                    )
                  : t(
                      'Staff limit reached ({{max}} {{unit}} on {{plan}}). Upgrade to Enterprise for unlimited staff.',
                      {
                        max: subscription.maxStaff,
                        unit: subscription.maxStaff === 1 ? t('sub-user') : t('sub-users'),
                        plan: t(subscription.planName),
                      }
                    )}
              </Text>
              {onOpenSubscription && (
                <ThemedButton
                  title={t('Upgrade Plan')}
                  compact
                  onPress={onOpenSubscription}
                  style={{ alignSelf: 'flex-start', marginTop: 4 }}
                />
              )}
            </View>
          )}

        <LabeledInput
          value={searchQuery}
          onChangeText={setSearchQuery}
          leftIcon="search-outline"
          placeholder={t('Search name, username, email, phone...')}
        />

        <HorizontalChips
          multiple
          allId="all"
          options={[
            { id: 'all', label: t('All ({{count}})', { count: staff.length }) },
            ...ALL_ROLES.filter((roleOpt) => isSuper || roleOpt !== 'superAdmin').map((roleOpt) => ({
              id: roleOpt,
              label: t(getRoleLabel(roleOpt)),
            })),
          ]}
          selectedValues={roleFilters}
          onSelectValues={setRoleFilters}
        />

        <HorizontalChips
          options={[
            { id: 'all', label: t('All Status') },
            { id: 'active', label: t('Active') },
            { id: 'suspended', label: t('Suspended') },
          ]}
          selected={statusFilter}
          onSelect={(id) => setStatusFilter(id as 'all' | 'active' | 'suspended')}
        />

        {isSuper && adminOwners.length > 0 && (
          <MultiSelectFilterField
            label={t('Store Owner')}
            allLabel={t('All Stores')}
            options={[
              {
                id: '__mine__',
                label: t('My Store ({{name}})', { name: authUser.name }),
                raw: true,
              },
              ...adminOwners.map((owner) => ({
                id: owner.id,
                label: `${owner.name} (@${owner.username})`,
                raw: true,
              })),
            ]}
            selected={ownerFilters}
            onChange={setOwnerFilters}
          />
        )}

        {filteredStaff.length === 0 ? (
          <EmptyState icon="people-outline" title={t('No matching staff users')} />
        ) : (
          <View style={{ flexDirection: cardCols > 1 ? 'row' : 'column', flexWrap: 'wrap', gap: 8 }}>
            {filteredStaff.map((u) => (
              <View
                key={u.id}
                style={[
                  styles.subCard,
                  {
                    width: cardCols > 1 ? '49%' : '100%',
                    backgroundColor: tokens.cardSecondary,
                    borderColor: tokens.border,
                  },
                ]}
              >
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <Text style={{ fontWeight: '700', color: tokens.text }}>{u.name}</Text>
                      {u.id === authUser.id && <Badge label={t('You')} tone="neutral" />}
                    </View>
                    <Text style={{ fontSize: 12, color: tokens.textMuted }}>
                      @{u.username}
                      {u.phone ? ` • ${u.phone}` : ''}
                      {u.email ? ` • ${u.email}` : ''}
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                      {u.phoneVerified && <Badge label={t('Mobile OTP ✓')} tone="emerald" />}
                      {u.emailVerified && <Badge label={t('Email Verified ✓')} tone="emerald" />}
                    </View>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 4 }}>
                    <Badge label={getRoleLabel(u.role)} tone="blue" />
                    <Badge
                      label={u.isActive !== false ? t('Active') : t('Inactive')}
                      tone={u.isActive !== false ? 'emerald' : 'rose'}
                    />
                  </View>
                </View>
                {canManage && u.id !== authUser.id && (
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
                    <ThemedButton
                      title={t('Edit')}
                      variant="secondary"
                      compact
                      onPress={() => openEditStaff(u)}
                    />
                    <ThemedButton
                      title={t('Delete')}
                      variant="danger"
                      compact
                      onPress={() => setDeleteTarget(u)}
                    />
                  </View>
                )}
              </View>
            ))}
          </View>
        )}
        {hasMoreStaff && (
          <View style={{ alignItems: 'center', marginTop: 10 }}>
            <ThemedButton
              title={
                loadingMoreStaff
                  ? t('Loading...')
                  : t('Load more staff ({{loaded}} of {{total}})', {
                      loaded: staff.length,
                      total: totalStaff,
                    })
              }
              compact
              disabled={loadingMoreStaff}
              onPress={loadMoreStaff}
            />
          </View>
        )}
      </Card>

      {/* Role Permissions */}
      <Card style={{ gap: 8 }}>
        <Text style={[styles.sectionTitle, { color: tokens.text }]}>{t('Role Access Matrix')}</Text>
        <View style={{ flexDirection: cardCols > 1 ? 'row' : 'column', flexWrap: 'wrap', gap: 8 }}>
          {policyRoles.map((roleOpt) => (
            <View
              key={roleOpt}
              style={[
                styles.subCard,
                {
                  width: cardCols > 1 ? '49%' : '100%',
                  backgroundColor: tokens.cardSecondary,
                  borderColor: tokens.border,
                },
              ]}
            >
              <Text style={{ fontWeight: '700', color: tokens.text }}>{t(getRoleLabel(roleOpt))}</Text>
              <Text style={{ fontSize: 11.5, color: tokens.textMuted }}>
                {t(ROLE_SHORT_DESCRIPTIONS[roleOpt])}
              </Text>
              <Text style={{ fontSize: 11, color: tokens.palette.accent, marginTop: 2 }}>
                {t('Modules: {{modules}}', { modules: ROLE_ALLOWED_TABS[roleOpt].join(', ') })}
              </Text>
            </View>
          ))}
        </View>
      </Card>

      {/* Add/Edit User Modal */}
      <Modal
        visible={modalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setModalOpen(false)}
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
              title={editingUser ? t('Edit {{name}}', { name: editingUser.name }) : t('Create Staff Account')}
              onClose={() => setModalOpen(false)}
            />
            <KeyboardAwareScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ padding: 14, gap: 10 }}>
              <LabeledInput label={t('Full Name')} required value={name} onChangeText={setName} />
              <LabeledInput
                label={t('Username')}
                required
                editable={!editingUser}
                autoCapitalize="none"
                value={username}
                onChangeText={setUsername}
                helper={
                  editingUser
                    ? t('Username cannot be changed after creation.')
                    : usernameStatus.message
                    ? t(usernameStatus.message)
                    : t('Min 3 characters, unique, no spaces')
                }
              />
              <LabeledInput
                label={t('Phone')}
                keyboardType="phone-pad"
                value={phone}
                onChangeText={setPhone}
              />
              <LabeledInput
                label={t('Email')}
                keyboardType="email-address"
                autoCapitalize="none"
                value={email}
                onChangeText={setEmail}
              />
              <Text style={{ fontSize: 12, fontWeight: '600', color: tokens.textSecondary }}>
                {t('Assign Role')}
              </Text>
              <HorizontalChips
                options={creatableRoles.map((roleOpt) => ({ id: roleOpt, label: t(getRoleLabel(roleOpt)) }))}
                selected={role}
                onSelect={(roleOpt) => {
                  if (editingUser?.id === authUser.id) return;
                  setRole(roleOpt as UserRole);
                }}
              />
              {isSuper && SUB_USER_ROLES.includes(role) && adminOwners.length > 0 && (
                <>
                  <Text style={{ fontSize: 12, fontWeight: '600', color: tokens.textSecondary }}>
                    {t('Assign to Store Owner (Optional)')}
                  </Text>
                  <HorizontalChips
                    options={[
                      { id: '', label: t('My Store ({{name}})', { name: authUser.name }) },
                      ...adminOwners.map((o) => ({
                        id: String(o.id),
                        label: `${o.name} (@${o.username})`,
                      })),
                    ]}
                    selected={ownerId}
                    onSelect={setOwnerId}
                  />
                </>
              )}
              <LabeledInput
                label={editingUser ? t('New Password (leave blank to keep)') : t('Password (min 6 chars)')}
                required={!editingUser}
                secureTextEntry
                value={password}
                onChangeText={setPassword}
              />
              <View style={styles.rowBetween}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: tokens.text }}>
                  {t('Account Active')}
                </Text>
                <Switch
                  value={isActive}
                  disabled={editingUser?.id === authUser.id}
                  onValueChange={setIsActive}
                />
              </View>
              <ThemedButton
                title={editingUser ? t('Update Account') : t('Create Staff User')}
                variant="emerald"
                loading={saving}
                onPress={handleSaveStaff}
              />
            </KeyboardAwareScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      {/* Reject Reason Modal */}
      <Modal
        visible={Boolean(rejectTarget)}
        transparent
        animationType="fade"
        onRequestClose={() => setRejectTarget(null)}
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
              title={t('Reject {{name}}', { name: rejectTarget?.name || '' })}
              onClose={() => setRejectTarget(null)}
            />
            <KeyboardAwareScrollView bounces={false} contentContainerStyle={{ padding: 14, gap: 10 }}>
              <LabeledInput
                label={t('Reason for rejection')}
                value={rejectReason}
                onChangeText={setRejectReason}
                placeholder={t('Optional feedback')}
              />
              <ThemedButton
                title={t('Confirm Rejection')}
                variant="danger"
                loading={actionBusy}
                onPress={handleRejectAdmin}
              />
            </KeyboardAwareScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      <ConfirmDialog
        visible={Boolean(deleteTarget)}
        title={t('Delete Staff User?')}
        message={t('Remove {{name}}?', { name: deleteTarget?.name || '' })}
        confirmLabel={t('Delete')}
        loading={actionBusy}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDeleteStaff}
      />

      <ConfirmDialog
        visible={Boolean(deletePendingTarget)}
        title={t('Delete Registration Request?')}
        message={t('Remove pending/rejected Admin request for {{name}}?', {
          name: deletePendingTarget?.name || '',
        })}
        confirmLabel={t('Delete Request')}
        loading={actionBusy}
        onCancel={() => setDeletePendingTarget(null)}
        onConfirm={handleDeletePendingAdmin}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: 12, gap: 12, paddingBottom: 32 },
  kpiStatBox: { minWidth: 108, borderRadius: 12, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10, gap: 2 },
  sectionTitle: { fontSize: 15, fontWeight: '800' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  subCard: { padding: 10, borderRadius: 10, borderWidth: 1, gap: 4 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.58)',
    justifyContent: 'center',
    padding: 16,
  },
  modalCard: { borderRadius: 16, borderWidth: 1, overflow: 'hidden', maxHeight: '100%', flexShrink: 1 },
});
