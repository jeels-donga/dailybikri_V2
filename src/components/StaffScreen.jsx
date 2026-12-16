import React, { useState, useEffect } from 'react';
import {
  LuUsers,
  LuUserPlus,
  LuShieldCheck,
  LuShield,
  LuShieldAlert,
  LuCalculator,
  LuTrash2,
  LuPen,
  LuCircleCheck,
  LuCircleX,
  LuKey,
  LuPhone,
  LuUser,
  LuCircleAlert,
  LuSearch,
  LuLock,
  LuLoaderCircle,
  LuMail,
  LuClock,
  LuCheck,
  LuX
} from 'react-icons/lu';
import {
  ALL_ROLES,
  SUB_USER_ROLES,
  ROLE_LABELS,
  ROLE_SHORT_DESCRIPTIONS,
  canManageStaff,
  isSuperAdminRole,
  getRoleLabel,
  getCreatableRoles,
  getVisiblePolicyRoles
} from '../utils/roles';
import { broadcastDataChange, createOptimisticId, isOptimisticRecord, subscribeDataChanges } from '../utils/liveSync';
import { usePageHeader } from '../utils/pageHeader';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import MultiSelectFilter from './common/MultiSelectFilter';
import { matchesMultiFilter, toggleMultiFilterValue } from '../../shared/filterUtils';
import { Skeleton, SkeletonTableCard } from './common/Skeleton';
import { VirtualizedList, VirtualizedTable } from './common/VirtualizedList';
import { fetchSharedJson } from '../utils/sharedFetch';
import useUsernameAvailability from '../utils/useUsernameAvailability';
import { apiClient, getApiData, getResponseHeader } from '../utils/apiClient';

function RoleBadge({ role, detailed = false }) {
  const { t } = useTranslation();
  if (role === 'superAdmin') {
    return (
      <span className="inline-flex items-center gap-1 bg-gray-900 border border-gray-900 text-white text-[11px] font-medium px-2 py-0.5 rounded-md">
        <LuShieldAlert className="w-[18px] h-[18px] text-amber-300" />
        {detailed ? t('Super Admin (Full platform)') : t('Super Admin')}
      </span>
    );
  }
  if (role === 'admin') {
    return (
      <span className="inline-flex items-center gap-1 bg-gray-100 border border-gray-200 text-gray-900 text-[11px] font-medium px-2 py-0.5 rounded-md">
        <LuShield className="w-[18px] h-[18px] text-gray-700" />
        {detailed ? t('Admin (Store & sub-users)') : t('Admin')}
      </span>
    );
  }
  if (role === 'manager') {
    return (
      <span className="inline-flex items-center gap-1 bg-gray-100/70 border border-gray-200 text-gray-700 text-[11px] font-medium px-2 py-0.5 rounded-md">
        <LuShieldCheck className="w-[18px] h-[18px] text-gray-600" />
        {detailed ? t('Manager (Inventory & reports)') : t('Manager')}
      </span>
    );
  }
  if (role === 'accountant') {
    return (
      <span className="inline-flex items-center gap-1 bg-blue-50/70 border border-blue-200/80 text-blue-800 text-[11px] font-medium px-2 py-0.5 rounded-md">
        <LuCalculator className="w-[18px] h-[18px] text-blue-600" />
        {detailed ? t('Accountant (Khata & reports)') : t('Accountant')}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 bg-gray-50 border border-gray-200 text-gray-700 text-[11px] font-medium px-2 py-0.5 rounded-md">
      <LuUser className="w-[18px] h-[18px] text-gray-500" />
      {detailed ? t('Cashier (POS & billing)') : t('Cashier')}
    </span>
  );
}

export default function StaffScreen({ currentUser, token, onPendingChanged, subscription = null, onOpenSubscription }) {
  const { t } = useTranslation();
  const isSuperAdmin = isSuperAdminRole(currentUser?.role);
  const canManage = canManageStaff(currentUser?.role);
  usePageHeader(
    'Role & Staff Management',
    isSuperAdmin
      ? 'Approve registered Admin accounts and manage Super Admin, Admin, Manager, Cashier & Accountant roles.'
      : 'Create and manage Manager, Cashier, and Accountant sub-users for your store.'
  );

  if (!canManage) {
    return (
      <div className="bg-white p-8 rounded-xl shadow-2xs border border-gray-200/80 text-center py-16">
        <div className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center mx-auto mb-3 text-gray-500">
          <LuLock className="w-[18px] h-[18px]" />
        </div>
        <h3 className="text-base font-semibold text-gray-900">{t('Access restricted')}</h3>
        <p className="text-xs text-gray-500 mt-1">
          {t('Staff and role management is restricted to Super Admin and Admin accounts.')}
        </p>
      </div>
    );
  }
  const creatableRoles = getCreatableRoles(currentUser?.role);
  const { runOptimisticLocal } = useOptimistic();

  const [users, setUsers] = useState([]);
  const [pendingAdmins, setPendingAdmins] = useState([]);
  const [pendingLoading, setPendingLoading] = useState(false);
  const [processingRequestId, setProcessingRequestId] = useState(null);
  const [rejectingId, setRejectingId] = useState(null);
  const [rejectReason, setRejectReason] = useState('');

  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [nextUsersCursor, setNextUsersCursor] = useState(null);
  const [hasMoreUsers, setHasMoreUsers] = useState(false);
  const [totalUsers, setTotalUsers] = useState(0);
  const [deletingUserId, setDeletingUserId] = useState(null);
  const [search, setSearch] = useState('');
  const [roleFilters, setRoleFilters] = useState([]);
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'active' | 'suspended'
  const [ownerFilters, setOwnerFilters] = useState([]);

  // Modal states
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [formData, setFormData] = useState({
    name: '',
    username: '',
    email: '',
    password: '',
    role: 'cashier',
    phone: '',
    ownerId: '',
    isActive: true
  });
  const [modalError, setModalError] = useState('');
  const [modalLoading, setModalLoading] = useState(false);
  const [successNotice, setSuccessNotice] = useState('');
  const [actionError, setActionError] = useState('');

  const [usernameStatus, setUsernameStatus] = useUsernameAvailability({
    username: formData.username,
    enabled: isModalOpen && !editingUser,
    token,
    t,
    minLength: 3
  });

  const safeJson = async (res) => {
    const contentType = getResponseHeader(res?.headers, 'content-type');
    if (contentType.includes('application/json') && !res?._jsonParseFailed) {
      return getApiData(res);
    }
    throw new Error(t('Server returned error ({{status}}). Please make sure backend server is running.', { status: res?.status }));
  };

  const USERS_PAGE_SIZE = 100;

  const fetchUsers = async ({ silent = false } = {}) => {
    try {
      if (!silent) setLoading(true);
      const res = await apiClient.get(`/api/users?limit=${USERS_PAGE_SIZE}`, {
        headers: {
          Authorization: `Bearer ${token}`
        }
      });
      const data = await safeJson(res);
      if (data.success) {
        const pageUsers = data.users || [];
        setUsers(pageUsers);
        setTotalUsers(typeof data.total === 'number' ? data.total : pageUsers.length);
        setNextUsersCursor(data.pagination?.nextCursor || null);
        setHasMoreUsers(Boolean(data.pagination?.hasMore && data.pagination?.nextCursor));
      }
    } catch (err) {
      console.error('Error fetching staff list:', err);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const loadMoreUsers = async () => {
    if (loadingMore || !nextUsersCursor) return;
    try {
      setLoadingMore(true);
      const res = await apiClient.get(
        `/api/users?limit=${USERS_PAGE_SIZE}&cursor=${encodeURIComponent(nextUsersCursor)}`,
        {
          headers: {
            Authorization: `Bearer ${token}`
          }
        }
      );
      const data = await safeJson(res);
      if (data.success) {
        const pageUsers = data.users || [];
        setUsers((prev) => {
          const seen = new Set(prev.map((u) => u.id));
          return [...prev, ...pageUsers.filter((u) => !seen.has(u.id))];
        });
        if (typeof data.total === 'number') setTotalUsers(data.total);
        setNextUsersCursor(data.pagination?.nextCursor || null);
        setHasMoreUsers(Boolean(data.pagination?.hasMore && data.pagination?.nextCursor));
      }
    } catch (err) {
      console.error('Error loading more staff:', err);
    } finally {
      setLoadingMore(false);
    }
  };

  const fetchPendingAdmins = async ({ silent = false, force = false } = {}) => {
    if (!isSuperAdmin) return;
    try {
      if (!silent) setPendingLoading(true);
      const { ok, data } = await fetchSharedJson('/api/users/pending-admins', {
        headers: {
          'Authorization': `Bearer ${token}`
        },
        force,
        staleMs: 30000
      });
      if (ok && data.success) {
        const requests = data.requests || [];
        setPendingAdmins(requests);
        const nextPendingCount =
          typeof data.pendingCount === 'number'
            ? data.pendingCount
            : requests.filter((r) => r.approvalStatus === 'pending').length;
        onPendingChanged?.(nextPendingCount);
      }
    } catch (err) {
      console.error('Error fetching pending admin requests:', err);
    } finally {
      if (!silent) setPendingLoading(false);
    }
  };

  useEffect(() => {
    fetchUsers();
    if (isSuperAdmin) {
      fetchPendingAdmins();
    }

    let lastStaffSyncAt = Date.now();
    const STAFF_VISIBILITY_COOLDOWN_MS = 60000;

    const syncStaffSilently = ({ force = false } = {}) => {
      if (document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (!force && now - lastStaffSyncAt < STAFF_VISIBILITY_COOLDOWN_MS) return;
      lastStaffSyncAt = now;
      fetchUsers({ silent: true });
      if (isSuperAdmin) fetchPendingAdmins({ silent: true });
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncStaffSilently({ force: false });
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    const unsubscribe = subscribeDataChanges((payload) => {
      const scope = payload?.scope || 'all';
      if (scope === 'all' || scope === 'staff') {
        syncStaffSilently({ force: true });
      }
    });

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      unsubscribe();
    };
  }, [isSuperAdmin]);

  const showSuccess = (msg) => {
    setActionError('');
    setSuccessNotice(msg);
    setTimeout(() => setSuccessNotice(''), 4000);
  };

  const handleApproveAdmin = async (reqItem) => {
    if (!reqItem || isOptimisticRecord(reqItem)) return;
    setActionError('');
    setProcessingRequestId(null);
    const nextPendingCount = Math.max(
      0,
      pendingAdmins.filter((r) => r.id !== reqItem.id && r.approvalStatus === 'pending').length
    );
    const tempAdminId = createOptimisticId('user');
    const tempAdmin = {
      id: tempAdminId,
      name: reqItem.name,
      username: reqItem.username,
      email: reqItem.email || '',
      phone: reqItem.phone || '',
      role: 'admin',
      isActive: true,
      createdAt: new Date().toISOString()
    };

    onPendingChanged?.(nextPendingCount);
    setUsers((prev) => [tempAdmin, ...prev]);
    showSuccess(t('Admin @{{username}} approved and created!', { username: reqItem.username }));

    void runOptimisticLocal({
      currentList: pendingAdmins,
      setList: setPendingAdmins,
      actions: [
        {
          type: 'remove',
          targetId: reqItem.id,
          idFn: (x) => String(x?.id || x?._id || '')
        }
      ],
      request: async () => {
        const res = await apiClient.post(
          `/api/users/pending-admins/${reqItem.id}/approve`,
          undefined,
          {
            headers: { Authorization: `Bearer ${token}` },
            silent: true
          }
        );
        return { res, data: getApiData(res) };
      },
      errorMessage: t('Could not approve Admin request.'),
      silentGlobalError: true,
      onCommit: async () => {
        await Promise.all([fetchPendingAdmins({ silent: true, force: true }), fetchUsers({ silent: true })]);
        broadcastDataChange('staff');
      },
      onRollback: (msg) => {
        setSuccessNotice('');
        setUsers((prev) => prev.filter((u) => u.id !== tempAdminId));
        onPendingChanged?.(
          pendingAdmins.filter((r) => r.approvalStatus === 'pending').length
        );
        setActionError(msg || t('Could not approve Admin request.'));
      }
    });
  };

  const handleRejectAdmin = async (reqItem) => {
    if (!reqItem || isOptimisticRecord(reqItem)) return;
    setActionError('');
    setProcessingRequestId(null);
    const reasonText = rejectReason.trim();
    const prevCount = pendingAdmins.filter((r) => r.approvalStatus === 'pending').length;
    const nextCount = Math.max(
      0,
      pendingAdmins.filter((r) => r.id !== reqItem.id && r.approvalStatus === 'pending').length
    );

    setRejectingId(null);
    setRejectReason('');
    onPendingChanged?.(nextCount);
    showSuccess(t('Admin request @{{username}} rejected.', { username: reqItem.username }));

    void runOptimisticLocal({
      currentList: pendingAdmins,
      setList: setPendingAdmins,
      actions: [
        {
          type: 'update',
          targetId: reqItem.id,
          idFn: (x) => String(x?.id || x?._id || ''),
          patch: { approvalStatus: 'rejected', rejectionReason: reasonText }
        }
      ],
      request: async () => {
        const res = await apiClient.post(
          `/api/users/pending-admins/${reqItem.id}/reject`,
          { reason: reasonText },
          {
            headers: { Authorization: `Bearer ${token}` },
            silent: true
          }
        );
        return { res, data: getApiData(res) };
      },
      errorMessage: t('Could not reject Admin request.'),
      silentGlobalError: true,
      onCommit: async () => {
        await fetchPendingAdmins({ silent: true, force: true });
        broadcastDataChange('staff');
      },
      onRollback: (msg) => {
        setSuccessNotice('');
        onPendingChanged?.(prevCount);
        setActionError(msg || t('Could not reject Admin request.'));
      }
    });
  };

  const handleDeletePending = async (reqItem) => {
    setActionError('');
    setProcessingRequestId(reqItem.id);
    try {
      const res = await apiClient.delete(`/api/users/pending-admins/${reqItem.id}`, {
        headers: {
          Authorization: `Bearer ${token}`
        }
      });
      const data = await safeJson(res);
      if (!res.ok || !data.success) {
        throw new Error(data.message || t('Failed to remove request.'));
      }
      showSuccess(data.message || t('Admin registration request removed.'));
      await fetchPendingAdmins({ force: true });
      broadcastDataChange('staff');
    } catch (err) {
      setActionError(err.message ? t(err.message) : t('Could not remove request.'));
    } finally {
      setProcessingRequestId(null);
    }
  };

  const openAddModal = () => {
    setEditingUser(null);
    setFormData({
      name: '',
      username: '',
      email: '',
      password: '',
      role: 'cashier',
      phone: '',
      ownerId: '',
      isActive: true
    });
    setModalError('');
    setIsModalOpen(true);
  };

  const openEditModal = (user) => {
    setEditingUser(user);
    setFormData({
      name: user.name,
      username: user.username,
      email: user.email || '',
      password: '',
      role: user.role,
      phone: user.phone || '',
      ownerId: user.ownerId || '',
      isActive: user.isActive
    });
    setModalError('');
    setIsModalOpen(true);
  };

  const canModifyTargetUser = (targetUser) => {
    if (isSuperAdmin) return true;
    const isSelf = targetUser.id === currentUser?.id;
    if (isSelf) return true;
    return SUB_USER_ROLES.includes(targetUser.role);
  };

  const canDeleteTargetUser = (targetUser) => {
    const isSelf = targetUser.id === currentUser?.id;
    if (isSelf) return false;
    if (isSuperAdmin) return true;
    return SUB_USER_ROLES.includes(targetUser.role);
  };

  const handleModalSubmit = async (e) => {
    e.preventDefault();
    setModalError('');

    if (!formData.name.trim()) {
      setModalError(t('Name is required.'));
      return;
    }

    if (!editingUser) {
      const cleanUsername = formData.username.trim().toLowerCase();
      if (!cleanUsername) {
        setModalError(t('Username is required.'));
        return;
      }
      if (cleanUsername.length < 3 || /\s/.test(cleanUsername)) {
        setModalError(t('Username must be at least 3 characters with no spaces.'));
        return;
      }
      if (usernameStatus.available === false) {
        setModalError(usernameStatus.message || t('Username is already taken. Username must be unique.'));
        return;
      }
      if (!formData.password || formData.password.length < 6) {
        setModalError(t('Password must be at least 6 characters.'));
        return;
      }
    }

    if (editingUser && isOptimisticRecord(editingUser)) {
      setModalError(t('Failed to save user information'));
      return;
    }

    if (!editingUser) {
      const cleanUsername = formData.username.trim().toLowerCase();
      if (usernameStatus.available !== true) {
        try {
          const checkRes = await apiClient.get(
            `/api/auth/check-username?username=${encodeURIComponent(cleanUsername)}`,
            { silent: true }
          );
          const checkData = await safeJson(checkRes);
          if (checkRes.ok && checkData.success && !checkData.available) {
            setUsernameStatus({
              checking: false,
              available: false,
              message: checkData.message || t('Username is already taken. Username must be unique.')
            });
            setModalError(checkData.message || t('Username is already taken. Username must be unique.'));
            return;
          }
        } catch (err) {
          setModalError(err.message ? t(err.message) : t('Failed to save user information'));
          return;
        }
      }
    }

    const editingTarget = editingUser;
    const isEdit = Boolean(editingTarget);
    const url = isEdit ? `/api/users/${editingTarget.id}` : '/api/users';
    const method = isEdit ? 'PUT' : 'POST';
    const payload = { ...formData };
    if (!isSuperAdmin || !SUB_USER_ROLES.includes(formData.role)) {
      delete payload.ownerId;
    }
    const tempUser = isEdit
      ? {
          ...editingTarget,
          name: payload.name.trim(),
          email: (payload.email || '').trim(),
          phone: (payload.phone || '').trim(),
          role: payload.role,
          isActive: payload.isActive,
          ...(payload.ownerId !== undefined ? { ownerId: payload.ownerId } : {})
        }
      : {
          id: createOptimisticId('user'),
          name: payload.name.trim(),
          username: payload.username.trim().toLowerCase(),
          email: (payload.email || '').trim(),
          phone: (payload.phone || '').trim(),
          role: payload.role,
          ownerId: payload.ownerId || currentUser?.id || '',
          isActive: payload.isActive,
          createdAt: new Date().toISOString()
        };

    setIsModalOpen(false);
    setModalLoading(false);
    showSuccess(isEdit ? t('User updated successfully!') : t('New user added successfully!'));

    void runOptimisticLocal({
      currentList: users,
      setList: setUsers,
      actions: [
        isEdit
          ? {
              type: 'update',
              targetId: editingTarget.id,
              idFn: (x) => String(x?.id || x?._id || ''),
              patch: tempUser,
              resolveServerItem: (d) => d?.user
            }
          : {
              type: 'create',
              tempItem: tempUser,
              idFn: (x) => String(x?.id || x?._id || ''),
              resolveServerItem: (d) => d?.user
            }
      ],
      request: async () => {
        const res = await apiClient.request({
          url,
          method,
          headers: { Authorization: `Bearer ${token}` },
          data: payload,
          silent: true
        });
        return { res, data: getApiData(res) };
      },
      errorMessage: t('Failed to save user information'),
      silentGlobalError: true,
      onCommit: async () => {
        await fetchUsers({ silent: true });
        broadcastDataChange('staff');
      },
      onRollback: (msg) => {
        setSuccessNotice('');
        setActionError(msg || t('Failed to save user information'));
      }
    });
  };

  const handleDelete = async (user) => {
    if (user.id === currentUser.id) {
      setActionError(t('You cannot delete your own logged-in account.'));
      return;
    }

    if (!window.confirm(t('Are you sure you want to permanently delete "{{name}}" (@{{username}})?', { name: user.name, username: user.username }))) {
      return;
    }

    setDeletingUserId(user.id);
    setActionError('');
    try {
      const res = await apiClient.delete(`/api/users/${user.id}`, {
        headers: {
          Authorization: `Bearer ${token}`
        }
      });
      const data = await safeJson(res);
      if (!res.ok || !data.success) {
        throw new Error(data.message || t('Failed to delete user'));
      }

      showSuccess(data.message || 'User removed successfully!');
      await fetchUsers({ silent: true });
      broadcastDataChange('staff');
    } catch (err) {
      setActionError(err.message);
    } finally {
      setDeletingUserId(null);
    }
  };

  // Filtered list
  const filteredUsers = users.filter(u => {
    const matchesSearch =
      u.name.toLowerCase().includes(search.toLowerCase()) ||
      u.username.toLowerCase().includes(search.toLowerCase()) ||
      (u.email && u.email.toLowerCase().includes(search.toLowerCase())) ||
      (u.phone && u.phone.includes(search));
    const matchesRole = matchesMultiFilter(roleFilters, u.role);
    const matchesStatus =
      statusFilter === 'all' ||
      (statusFilter === 'active' ? u.isActive !== false : u.isActive === false);
    const matchesOwner =
      !isSuperAdmin ||
      ownerFilters.length === 0 ||
      ownerFilters.some((ownerOptId) => {
        const ownerKey = u.ownerId || '';
        return ownerOptId === '__mine__'
          ? (!ownerKey || ownerKey === currentUser?.id || u.id === currentUser?.id)
          : (ownerKey === ownerOptId || u.id === ownerOptId);
      });
    return matchesSearch && matchesRole && matchesStatus && matchesOwner;
  });

  const superAdminCount = users.filter(u => u.role === 'superAdmin').length;
  const adminCount = users.filter(u => u.role === 'admin').length;
  const managerCount = users.filter(u => u.role === 'manager').length;
  const cashierCount = users.filter(u => u.role === 'cashier').length;
  const accountantCount = users.filter(u => u.role === 'accountant').length;
  const activeCount = users.filter(u => u.isActive).length;
  const pendingApprovalCount = pendingAdmins.filter(
    (r) => r.otpVerified && r.approvalStatus === 'pending'
  ).length;

  const adminOwners = users.filter(u => u.role === 'admin' || u.role === 'superAdmin');
  const filterRoles = isSuperAdmin
    ? ['ALL', ...ALL_ROLES]
    : ['ALL', 'manager', 'cashier', 'accountant', 'admin'];

  const isEditingSelf = editingUser && editingUser.id === currentUser?.id;

  return (
    <div className="flex flex-col gap-6">

      {/* Top Action Bar */}
      {canManage && (() => {
        const isZeroStaffPlan = Boolean(
          !isSuperAdmin && subscription && !subscription.isPlatformAdmin && subscription.maxStaff === 0
        );
        return (
          <div className="bg-white p-3 sm:p-4 rounded-xl shadow-2xs border border-gray-200/80 flex flex-wrap items-center justify-between gap-2">
            {!isSuperAdmin && subscription && !subscription.isPlatformAdmin ? (
              <span className="px-2.5 py-1.5 rounded-lg bg-gray-100 border border-gray-200 text-[11px] font-mono text-gray-700">
                {t('Seats')}: <b>{users.filter(u => ['manager', 'cashier', 'accountant'].includes(u.role) && u.isActive !== false).length}</b> / {subscription.maxStaff ?? '∞'} ({t(subscription.shortName)})
              </span>
            ) : (
              <div />
            )}
            <button
              type="button"
              disabled={isZeroStaffPlan}
              onClick={openAddModal}
              title={isZeroStaffPlan ? t('Sub-user creation is not allowed on the Base Plan (0 sub-users)') : undefined}
              className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg shadow-xs transition-colors ${
                isZeroStaffPlan
                  ? 'bg-gray-200 text-gray-500 cursor-not-allowed'
                  : 'bg-gray-900 hover:bg-gray-800 text-white cursor-pointer'
              }`}
            >
              <LuUserPlus className="w-[18px] h-[18px]" />
              {isSuperAdmin ? t('Add user / sub-user') : t('Add sub-user')}
            </button>
          </div>
        );
      })()}

      {!isSuperAdmin && subscription && !subscription.isPlatformAdmin && subscription.maxStaff !== null && users.filter(u => ['manager', 'cashier', 'accountant'].includes(u.role) && u.isActive !== false).length >= subscription.maxStaff && (
        <div className="p-3 bg-amber-50 border border-amber-200 text-amber-900 text-xs rounded-xl flex flex-wrap items-center justify-between gap-2">
          <span>
            {subscription.maxStaff === 0 ? (
              <>Sub-user creation is not allowed on the <b>{subscription.planName}</b> (0 sub-users). Upgrade to Standard (1 sub-user) or Enterprise (Unlimited staff) to add staff.</>
            ) : (
              <>
                You have reached the active staff limit ({subscription.maxStaff}{' '}
                {subscription.maxStaff === 1 ? 'sub-user' : 'sub-users'}) on <b>{subscription.planName}</b>. Upgrade to{' '}
                Enterprise (Unlimited staff) to add more team members.
              </>
            )}
          </span>
          {onOpenSubscription && (
            <button
              type="button"
              onClick={onOpenSubscription}
              className="px-3 py-1.5 bg-gray-900 text-white rounded-lg text-[11px] font-semibold cursor-pointer"
            >
              {t('Upgrade Plan')}
            </button>
          )}
        </div>
      )}

      {successNotice && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-medium rounded-lg flex items-center gap-2">
          <LuCircleCheck className="w-[18px] h-[18px] text-emerald-600 shrink-0" />
          {successNotice}
        </div>
      )}

      {actionError && (
        <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium rounded-lg flex items-center gap-2">
          <LuCircleAlert className="w-[18px] h-[18px] text-rose-600 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Pending Admin Registration Approvals (Super Admin Only) */}
      {isSuperAdmin && (
        <div className="bg-white rounded-xl border border-gray-200/80 shadow-2xs overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2 bg-gray-50/70">
            <div className="flex items-center gap-2">
              <LuClock className="w-[18px] h-[18px] text-amber-600" />
              <h3 className="text-xs sm:text-sm font-semibold text-gray-900">
                {t('Pending Admin Registration Approvals')}
              </h3>
              {pendingApprovalCount > 0 && (
                <span className="px-2 py-0.5 text-[10px] font-mono font-semibold bg-amber-100 text-amber-900 border border-amber-200 rounded-full">
                  {t('{{count}} awaiting approval', { count: pendingApprovalCount })}
                </span>
              )}
            </div>
            <p className="text-[11px] text-gray-500">
              {t('Admin accounts are only created after Super Admin approval.')}
            </p>
          </div>

          {pendingLoading ? (
            <div aria-hidden="true" className="divide-y divide-gray-100">
              {Array.from({ length: 2 }).map((_, idx) => (
                <div key={idx} className="p-3.5 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-2 flex-1">
                    <div className="flex items-center gap-2">
                      <Skeleton className="h-4 w-32" />
                      <Skeleton className="h-3.5 w-20" />
                      <Skeleton className="h-5 w-24 rounded" />
                    </div>
                    <div className="flex items-center gap-3">
                      <Skeleton className="h-3 w-40" />
                      <Skeleton className="h-3 w-28" />
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Skeleton className="h-8 w-36 rounded-lg" />
                    <Skeleton className="h-8 w-20 rounded-lg" />
                  </div>
                </div>
              ))}
            </div>
          ) : pendingAdmins.length === 0 ? (
            <div className="p-6 text-center text-xs text-gray-500">
              {t('No pending Admin registration requests right now.')}
            </div>
          ) : (
            <div className="divide-y divide-gray-100">
              {pendingAdmins.map((reqItem) => {
                const isBusy = processingRequestId === reqItem.id;
                const isRejected = reqItem.approvalStatus === 'rejected';
                const canApprove = !isRejected;

                return (
                  <div key={reqItem.id} className="p-3.5 sm:px-4 flex flex-col gap-2.5 hover:bg-gray-50/60 transition-colors">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-semibold text-gray-900">{reqItem.name}</span>
                          <span className="text-[11px] font-mono text-gray-500">@{reqItem.username}</span>
                          <RoleBadge role={reqItem.requestedRole || 'admin'} />
                          {isRejected ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200">
                              <LuCircleX className="w-[18px] h-[18px]" />
                              {t('Rejected')}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                              <LuClock className="w-[18px] h-[18px]" />
                              {t('Awaiting Super Admin Approval')}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-gray-500">
                          <span className="inline-flex items-center gap-1">
                            <LuMail className="w-[18px] h-[18px]" />
                            {reqItem.email}
                            {reqItem.emailVerified && <LuCircleCheck className="w-[18px] h-[18px] text-emerald-600" title={t('Email OTP verified')} />}
                          </span>
                          {reqItem.authProvider === 'clerk' && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <LuShieldCheck className="w-[18px] h-[18px]" />
                              {t('Clerk Verified')}
                            </span>
                          )}
                          {reqItem.phone && (
                            <span className="inline-flex items-center gap-1 font-mono">
                              <LuPhone className="w-[18px] h-[18px]" />
                              {reqItem.phone}
                              {reqItem.mobileVerified && <LuCircleCheck className="w-[18px] h-[18px] text-emerald-600" title={t('Mobile OTP verified')} />}
                            </span>
                          )}
                          {reqItem.createdAt && (
                            <span className="text-gray-400">
                              {t('Requested {{date}}', { date: new Date(reqItem.createdAt).toLocaleDateString() })}
                            </span>
                          )}
                        </div>

                        {isRejected && reqItem.rejectionReason && (
                          <p className="text-[11px] text-rose-600">
                            {t('Reason')}: {reqItem.rejectionReason}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleApproveAdmin(reqItem)}
                          disabled={!canApprove || isBusy}
                          title={!canApprove ? t('Rejected requests cannot be approved') : t('Approve & create Admin account')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-200 disabled:text-gray-400 text-white text-xs font-medium rounded-lg transition-colors cursor-pointer disabled:cursor-not-allowed"
                        >
                          {isBusy ? <LuLoaderCircle className="w-[18px] h-[18px] animate-spin" /> : <LuCheck className="w-[18px] h-[18px]" />}
                          {t('Approve & Create Admin')}
                        </button>

                        {!isRejected && (
                          <button
                            type="button"
                            onClick={() => {
                              setRejectingId(rejectingId === reqItem.id ? null : reqItem.id);
                              setRejectReason('');
                            }}
                            disabled={isBusy}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-medium rounded-lg transition-colors cursor-pointer"
                          >
                            <LuX className="w-[18px] h-[18px]" />
                            {t('Reject')}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => handleDeletePending(reqItem)}
                          disabled={isBusy}
                          title={t('Delete request')}
                          className="p-1.5 text-gray-400 hover:text-rose-600 hover:bg-rose-50 border border-gray-200 rounded-lg transition-colors cursor-pointer"
                        >
                          <LuTrash2 className="w-[18px] h-[18px]" />
                        </button>
                      </div>
                    </div>

                    {rejectingId === reqItem.id && (
                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-2 border-t border-gray-100">
                        <input
                          type="text"
                          value={rejectReason}
                          onChange={(e) => setRejectReason(e.target.value)}
                          placeholder={t('Optional rejection reason...')}
                          className="flex-1 px-3 py-1.5 text-xs border border-gray-200 rounded-lg focus:outline-hidden focus:border-gray-900"
                        />
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleRejectAdmin(reqItem)}
                            disabled={isBusy}
                            className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium rounded-lg cursor-pointer"
                          >
                            {t('Confirm Reject')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRejectingId(null);
                              setRejectReason('');
                            }}
                            className="px-2.5 py-1.5 border border-gray-200 text-gray-600 hover:bg-gray-50 text-xs font-medium rounded-lg cursor-pointer"
                          >
                            {t('Cancel')}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Stats Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3">
        <div className="bg-white p-3 sm:p-4 rounded-xl border border-gray-200/80 shadow-2xs">
          <span className="text-[11px] sm:text-xs text-gray-500 font-medium block">
            {isSuperAdmin ? t('Total accounts') : t('Total team')}
          </span>
          {loading && users.length === 0 ? (
            <Skeleton className="h-7 w-20 mt-1.5" />
          ) : (
            <p className="text-xl sm:text-2xl font-mono font-semibold tabular-nums text-gray-900 mt-1">
              {users.length}
              <span className="text-[11px] font-normal text-gray-400 font-sans ml-1.5">
                ({t('{{count}} active', { count: activeCount })})
              </span>
            </p>
          )}
        </div>

        {isSuperAdmin ? (
          <div className="bg-white p-3 sm:p-4 rounded-xl border border-gray-200/80 shadow-2xs">
            <span className="text-[11px] sm:text-xs text-gray-500 font-medium block">{t('Admins')}</span>
            {loading && users.length === 0 ? (
              <Skeleton className="h-7 w-16 mt-1.5" />
            ) : (
              <p className="text-xl sm:text-2xl font-mono font-semibold tabular-nums text-gray-900 mt-1">
                {adminCount}
                <span className="text-[11px] font-normal text-gray-400 font-sans ml-1.5">
                  {t('+{{count}} Super', { count: superAdminCount })}
                </span>
              </p>
            )}
          </div>
        ) : (
          <div className="bg-white p-3 sm:p-4 rounded-xl border border-gray-200/80 shadow-2xs">
            <span className="text-[11px] sm:text-xs text-gray-500 font-medium block">{t('Active')}</span>
            {loading && users.length === 0 ? (
              <Skeleton className="h-7 w-12 mt-1.5" />
            ) : (
              <p className="text-xl sm:text-2xl font-mono font-semibold tabular-nums text-gray-900 mt-1">{activeCount}</p>
            )}
          </div>
        )}

        <div className="bg-white p-3 sm:p-4 rounded-xl border border-gray-200/80 shadow-2xs">
          <span className="text-[11px] sm:text-xs text-gray-500 font-medium block">{t('Managers')}</span>
          {loading && users.length === 0 ? (
            <Skeleton className="h-7 w-12 mt-1.5" />
          ) : (
            <p className="text-xl sm:text-2xl font-mono font-semibold tabular-nums text-gray-900 mt-1">{managerCount}</p>
          )}
        </div>

        <div className="bg-white p-3 sm:p-4 rounded-xl border border-gray-200/80 shadow-2xs">
          <span className="text-[11px] sm:text-xs text-gray-500 font-medium block">{t('Cashiers')}</span>
          {loading && users.length === 0 ? (
            <Skeleton className="h-7 w-12 mt-1.5" />
          ) : (
            <p className="text-xl sm:text-2xl font-mono font-semibold tabular-nums text-gray-900 mt-1">{cashierCount}</p>
          )}
        </div>

        <div className="bg-white p-3 sm:p-4 rounded-xl border border-gray-200/80 shadow-2xs col-span-2 lg:col-span-1">
          <span className="text-[11px] sm:text-xs text-gray-500 font-medium block">{t('Accountants')}</span>
          {loading && users.length === 0 ? (
            <Skeleton className="h-7 w-12 mt-1.5" />
          ) : (
            <p className="text-xl sm:text-2xl font-mono font-semibold tabular-nums text-gray-900 mt-1">{accountantCount}</p>
          )}
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white p-3 rounded-xl border border-gray-200/80 shadow-2xs flex flex-col gap-2.5">
        <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between">
          <div className="relative w-full sm:w-80">
            <LuSearch className="w-[18px] h-[18px] absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              placeholder={t('Search name, username, email, or phone...')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-gray-50/50 border border-gray-200 rounded-lg text-gray-900 focus:bg-white focus:outline-hidden focus:border-gray-900 focus:ring-1 focus:ring-gray-900"
            />
          </div>

          <div className="flex items-center gap-1 w-full sm:w-auto overflow-x-auto pb-0.5 scrollbar-none">
            {filterRoles.map((role) => {
              const isAll = role === 'ALL';
              const active = isAll
                ? roleFilters.length === 0
                : roleFilters.some((roleVal) => roleVal.toLowerCase() === role.toLowerCase());
              return (
                <button
                  key={role}
                  type="button"
                  onClick={() =>
                    setRoleFilters((prev) =>
                      isAll ? [] : toggleMultiFilterValue(prev, role)
                    )
                  }
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-gray-900 text-white'
                      : 'bg-gray-100 text-gray-600 hover:bg-gray-200/70 hover:text-gray-900'
                  }`}
                >
                  {isAll ? t('All roles') : getRoleLabel(role)}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 bg-gray-100 p-0.5 rounded-lg text-xs">
            {[
              { id: 'all', label: t('All Status') },
              { id: 'active', label: t('Active') },
              { id: 'suspended', label: t('Suspended') },
            ].map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setStatusFilter(st.id)}
                className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  statusFilter === st.id
                    ? 'bg-white text-gray-900 shadow-2xs'
                    : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>

          {isSuperAdmin && adminOwners.length > 0 && (
            <MultiSelectFilter
              label={t('Store Owner')}
              allLabel={t('All Stores')}
              searchable
              searchPlaceholder={t('Search store owner...')}
              options={[
                {
                  value: '__mine__',
                  label: t('My Store ({{name}})', { name: currentUser?.name || t('Admin') }),
                  raw: true,
                },
                ...adminOwners.map((owner) => ({
                  value: owner.id,
                  label: `${owner.name} (@${owner.username})`,
                  raw: true,
                })),
              ]}
              selected={ownerFilters}
              onChange={setOwnerFilters}
            />
          )}

          {(search || roleFilters.length > 0 || statusFilter !== 'all' || ownerFilters.length > 0) && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setRoleFilters([]);
                setStatusFilter('all');
                setOwnerFilters([]);
              }}
              className="px-2.5 py-1.5 text-xs font-medium text-gray-600 hover:text-gray-900 bg-gray-100 hover:bg-gray-200/70 rounded-lg transition-colors cursor-pointer"
            >
              {t('Clear Filters')}
            </button>
          )}
        </div>
      </div>

      {/* Staff Table / List */}
      <div className="bg-white rounded-xl border border-gray-200/80 shadow-2xs overflow-hidden">
        {loading ? (
          <SkeletonTableCard rows={5} cols={6} hasPagination={false} />
        ) : filteredUsers.length === 0 ? (
          <div className="p-12 text-center text-gray-400">
            <LuUsers className="w-8 h-8 mx-auto mb-2 text-gray-300" />
            <p className="text-sm font-medium text-gray-600">{t('No users found')}</p>
            <p className="text-xs text-gray-400 mt-0.5">{t('Try adjusting your search query or filters.')}</p>
          </div>
        ) : (
          <>
            {/* Mobile Responsive Staff Cards (< md) */}
            <div className="md:hidden">
              <VirtualizedList
                items={filteredUsers}
                estimateSize={136}
                getItemKey={(user) => user.id}
                ariaLabel={t('Staff Members')}
                renderItem={(user) => {
                  const isSelf = user.id === currentUser?.id;
                  const canEdit = canModifyTargetUser(user);
                  const canDelete = canDeleteTargetUser(user);

                  return (
                    <div className="p-3.5 space-y-2.5 hover:bg-gray-50/60 transition-colors border-b border-gray-100">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-full bg-gray-100 border border-gray-200 flex items-center justify-center font-medium text-gray-700 text-xs shrink-0">
                          {user.name.charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-semibold text-xs text-gray-900 truncate">{user.name}</span>
                            {isSelf && (
                              <span className="bg-gray-100 text-gray-700 text-[9px] px-1.5 py-0.2 rounded font-medium border border-gray-200">
                                {t('You')}
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] font-mono text-gray-500 block">
                            @{user.username}
                          </span>
                        </div>
                      </div>

                      {canEdit && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => openEditModal(user)}
                            title={t('Edit user credentials')}
                            className="p-1.5 text-gray-600 hover:text-gray-900 border border-gray-200 hover:bg-gray-100 rounded-md transition-colors cursor-pointer"
                          >
                            <LuPen className="w-[18px] h-[18px]" />
                          </button>
                          {canDelete && (
                            <button
                              onClick={() => handleDelete(user)}
                              disabled={deletingUserId === user.id}
                              title={t('Delete staff member')}
                              className="p-1.5 rounded-md border text-gray-400 border-gray-200 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                            >
                              {deletingUserId === user.id ? (
                                <LuLoaderCircle className="w-[18px] h-[18px] animate-spin text-rose-600" />
                              ) : (
                                <LuTrash2 className="w-[18px] h-[18px]" />
                              )}
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <RoleBadge role={user.role} />
                        {user.email && (
                          <span className="text-[11px] text-gray-500 flex items-center gap-1">
                            <LuMail className="w-2.5 h-2.5" />
                            {user.email}
                            {user.emailVerified && <LuCircleCheck className="w-2.5 h-2.5 text-emerald-600" title={t('Email verified')} />}
                          </span>
                        )}
                        {user.phone && (
                          <span className="text-[11px] text-gray-400 font-mono flex items-center gap-1">
                            <LuPhone className="w-2.5 h-2.5" />
                            {user.phone}
                            {user.phoneVerified && <LuCircleCheck className="w-2.5 h-2.5 text-emerald-600" title={t('Mobile verified')} />}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-col items-end gap-0.5">
                        {user.isActive ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 text-[11px] font-medium">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                            Active
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-gray-400 text-[11px] font-medium">
                            <span className="w-1.5 h-1.5 rounded-full bg-gray-300"></span>
                            Inactive
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  );
                }}
              />
            </div>

            {/* Desktop & Tablet Table (>= md) */}
            <div className="hidden md:block">
              <VirtualizedTable
                items={filteredUsers}
                estimateSize={72}
                getItemKey={(user) => user.id}
                colSpan={6}
                ariaLabel={t('Staff Members')}
                tableClassName="w-full text-left border-collapse text-xs"
                bodyClassName="divide-y divide-gray-100"
                rowClassName="hover:bg-gray-50/60 transition-colors"
                header={
                  <thead className="sticky top-0 z-10">
                    <tr className="bg-gray-50 border-b border-gray-200/80 text-gray-500 font-medium text-[11px]">
                      <th className="py-2.5 px-4 font-medium">{t('Member')}</th>
                      <th className="py-2.5 px-4 font-medium">{t('Username')}</th>
                      <th className="py-2.5 px-4 font-medium">{t('Role & access')}</th>
                      <th className="py-2.5 px-4 font-medium">{t('Contact')}</th>
                      <th className="py-2.5 px-4 font-medium">{t('Status')}</th>
                      <th className="py-2.5 px-4 text-right font-medium">{t('Actions')}</th>
                    </tr>
                  </thead>
                }
                renderCells={(user) => {
                  const isSelf = user.id === currentUser?.id;
                  const canEdit = canModifyTargetUser(user);
                  const canDelete = canDeleteTargetUser(user);

                  return (
                    <>
                        <td className="py-3 px-4 text-gray-900">
                          <div className="flex items-center gap-2.5">
                            <div className="w-7 h-7 rounded-full bg-gray-100 border border-gray-200 flex items-center justify-center font-medium text-gray-700 text-xs">
                              {user.name.charAt(0).toUpperCase()}
                            </div>
                            <div>
                              <div className="flex items-center gap-1.5 font-medium">
                                <span>{user.name}</span>
                                {isSelf && (
                                  <span className="bg-gray-100 text-gray-700 text-[10px] px-1.5 py-0.2 rounded font-medium border border-gray-200">
                                    {t('You')}
                                  </span>
                                )}
                              </div>
                              <span className="text-[11px] text-gray-400 block font-normal">
                                {user.createdAt ? t('Added {{date}}', { date: new Date(user.createdAt).toLocaleDateString() }) : t('Active account')}
                              </span>
                            </div>
                          </div>
                        </td>

                        <td className="py-3 px-4 font-mono text-gray-700">
                          @{user.username}
                        </td>

                        <td className="py-3 px-4">
                          <RoleBadge role={user.role} detailed />
                        </td>

                        <td className="py-3 px-4 text-gray-600">
                          <div className="space-y-0.5">
                            <div className="font-mono flex items-center gap-1">
                              <span>{user.phone || '—'}</span>
                              {user.phoneVerified && (
                                <LuCircleCheck className="w-[18px] h-[18px] text-emerald-600 shrink-0" title={t('Mobile OTP verified')} />
                              )}
                            </div>
                            {user.email && (
                              <div className="text-[11px] text-gray-500 flex items-center gap-1">
                                <span className="truncate max-w-[170px]">{user.email}</span>
                                {user.emailVerified && (
                                  <LuCircleCheck className="w-[18px] h-[18px] text-emerald-600 shrink-0" title={t('Email OTP verified')} />
                                )}
                              </div>
                            )}
                          </div>
                        </td>

                        <td className="py-3 px-4">
                          <div className="flex flex-col items-start gap-0.5">
                            {user.isActive ? (
                              <span className="inline-flex items-center gap-1.5 text-emerald-700 text-[11px] font-medium">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                                Active
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 text-gray-400 text-[11px] font-medium">
                                <span className="w-1.5 h-1.5 rounded-full bg-gray-300"></span>
                                Deactivated
                              </span>
                            )}
                            {user.emailVerified && user.phoneVerified && (
                              <span className="inline-flex items-center gap-1 text-[10px] text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.2 rounded">
                                <LuShieldCheck className="w-2.5 h-2.5" />
                                {t('Email & Mobile verified')}
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-3 px-4 text-right">
                          {canEdit ? (
                            <div className="flex items-center justify-end gap-1">
                              <button
                                onClick={() => openEditModal(user)}
                                title={t('Edit user credentials')}
                                className="p-1.5 text-gray-400 hover:text-gray-900 hover:bg-gray-100 rounded-md transition-colors cursor-pointer"
                              >
                                <LuPen className="w-[18px] h-[18px]" />
                              </button>
                              {canDelete && (
                                <button
                                  onClick={() => handleDelete(user)}
                                  disabled={deletingUserId === user.id}
                                  title={t('Delete staff member')}
                                  className="p-1.5 rounded-md text-gray-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                                >
                                  {deletingUserId === user.id ? (
                                    <LuLoaderCircle className="w-[18px] h-[18px] animate-spin text-rose-600" />
                                  ) : (
                                    <LuTrash2 className="w-[18px] h-[18px]" />
                                  )}
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="text-gray-400 text-[11px]">{t('Restricted')}</span>
                          )}
                        </td>
                    </>
                  );
                }}
              />
            </div>
          </>
        )}
        {!loading && hasMoreUsers && (
          <div className="p-3 border-t border-gray-100 flex items-center justify-center">
            <button
              type="button"
              onClick={loadMoreUsers}
              disabled={loadingMore}
              className="px-3.5 py-2 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-xs font-medium text-gray-700 disabled:opacity-60 cursor-pointer"
            >
              {loadingMore
                ? t('Loading...')
                : t('Load more users ({{loaded}} of {{total}})', { loaded: users.length, total: totalUsers })}
            </button>
          </div>
        )}
      </div>

      {/* Role Hierarchy Matrix */}
      {(() => {
        const policyRoles = getVisiblePolicyRoles(currentUser?.role);
        return (
          <div className="bg-white p-4 rounded-xl border border-gray-200/80 shadow-2xs">
            <h3 className="text-xs font-semibold text-gray-900 mb-2.5">{t('Role Management Policy')}</h3>
            <div
              className={`grid grid-cols-1 sm:grid-cols-2 gap-2.5 ${
                policyRoles.length >= 5 ? 'lg:grid-cols-5' : 'lg:grid-cols-4'
              }`}
            >
              {policyRoles.map((role) => (
                <div key={role} className="p-2.5 rounded-lg bg-gray-50/70 border border-gray-200/70 space-y-1">
                  <RoleBadge role={role} />
                  <p className="text-[11px] text-gray-600 leading-relaxed pt-0.5">
                    {ROLE_SHORT_DESCRIPTIONS[role]}
                  </p>
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      {/* Add / Edit Staff Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 z-50 overflow-y-auto">
          <div className="bg-white rounded-xl shadow-xl border border-gray-200/80 max-w-md w-full p-4 sm:p-6 animate-scaleIn my-auto max-h-[92dvh] overflow-y-auto">

            <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-4">
              <h3 className="font-semibold text-gray-900 text-sm flex items-center gap-2">
                {editingUser ? <LuPen className="w-[18px] h-[18px] text-gray-700" /> : <LuUserPlus className="w-[18px] h-[18px] text-gray-700" />}
                {editingUser ? t('Edit user account') : (isSuperAdmin ? 'Add user / sub-user' : 'Add sub-user')}
              </h3>
              <button
                onClick={() => setIsModalOpen(false)}
                className="text-gray-400 hover:text-gray-600 text-sm p-1 rounded-md cursor-pointer"
              >
                ✕
              </button>
            </div>

            {modalError && (
              <div className="mb-4 p-2.5 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-lg flex items-center gap-2">
                <LuCircleAlert className="w-[18px] h-[18px] shrink-0" />
                <span>{modalError}</span>
              </div>
            )}

            <form onSubmit={handleModalSubmit} className="space-y-3.5 text-xs">

              <div>
                <label className="font-medium text-gray-700 block mb-1">{t('Full name *')}</label>
                <input
                  type="text"
                  required
                  placeholder={t('e.g. Rahul Sharma')}
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm text-gray-900 focus:border-gray-900 focus:ring-1 focus:ring-gray-900 focus:outline-hidden"
                />
              </div>

              <div>
                <label className="font-medium text-gray-700 block mb-1">{t('Username *')}</label>
                <input
                  type="text"
                  required
                  disabled={!!editingUser}
                  placeholder={t('e.g. rahul')}
                  value={formData.username}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      username: e.target.value.toLowerCase().replace(/\s+/g, '')
                    })
                  }
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm font-mono text-gray-900 focus:border-gray-900 focus:ring-1 focus:ring-gray-900 focus:outline-hidden disabled:bg-gray-100 disabled:text-gray-500"
                />
                {editingUser ? (
                  <span className="text-[10px] text-gray-400 mt-0.5 block">{t('Username cannot be changed after creation.')}</span>
                ) : usernameStatus.message ? (
                  <span
                    className={`text-[10px] mt-0.5 block font-medium ${
                      usernameStatus.checking
                        ? 'text-gray-400'
                        : usernameStatus.available
                          ? 'text-emerald-600'
                          : 'text-rose-600'
                    }`}
                  >
                    {usernameStatus.message}
                  </span>
                ) : (
                  <span className="text-[10px] text-gray-400 mt-0.5 block">{t('Must be unique (min 3 characters, no spaces).')}</span>
                )}
              </div>

              <div>
                <label className="font-medium text-gray-700 block mb-1">{t('Email address')}</label>
                <div className="relative">
                  <LuMail className="w-[18px] h-[18px] absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="email"
                    placeholder={t('e.g. rahul@example.com')}
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    className="w-full pl-9 pr-3 py-2 border border-gray-200 rounded-lg text-sm text-gray-900 focus:border-gray-900 focus:ring-1 focus:ring-gray-900 focus:outline-hidden"
                  />
                </div>
              </div>

              <div>
                <label className="font-medium text-gray-700 block mb-1">
                  {editingUser ? t('Change password (leave blank to keep current)') : t('Password *')}
                </label>
                <div className="relative">
                  <LuKey className="w-[18px] h-[18px] absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="password"
                    placeholder={editingUser ? t('Enter new password only if changing') : t('Min 6 characters')}
                    value={formData.password}
                    onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                    className="w-full pl-9 pr-3 py-2 border border-gray-200 rounded-lg text-sm text-gray-900 focus:border-gray-900 focus:ring-1 focus:ring-gray-900 focus:outline-hidden"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-medium text-gray-700 block mb-1">{t('Role *')}</label>
                  <select
                    value={formData.role}
                    disabled={isEditingSelf}
                    onChange={(e) => setFormData({ ...formData, role: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white text-gray-900 focus:border-gray-900 focus:ring-1 focus:ring-gray-900 focus:outline-hidden disabled:bg-gray-100 disabled:text-gray-500"
                  >
                    {isEditingSelf ? (
                      <option value={formData.role}>{ROLE_LABELS[formData.role] || formData.role}</option>
                    ) : (
                      creatableRoles.map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABELS[r]}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div>
                  <label className="font-medium text-gray-700 block mb-1">{t('Phone number')}</label>
                  <input
                    type="text"
                    placeholder={t('10-digit mobile')}
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm text-gray-900 focus:border-gray-900 focus:ring-1 focus:ring-gray-900 focus:outline-hidden"
                  />
                </div>
              </div>

              {!isSuperAdmin && !isEditingSelf && (
                <p className="text-[11px] text-gray-500 bg-gray-50 border border-gray-200/70 rounded-lg px-2.5 py-2">
                  Admins can add <b>{t('Manager')}</b>, <b>{t('Cashier')}</b>, and <b>{t('Accountant')}</b> sub-users. New Admin accounts require Super Admin approval.
                </p>
              )}

              {isSuperAdmin && SUB_USER_ROLES.includes(formData.role) && adminOwners.length > 0 && (
                <div>
                  <label className="font-medium text-gray-700 block mb-1">{t('Assign to Store Owner (optional)')}</label>
                  <select
                    value={formData.ownerId}
                    onChange={(e) => setFormData({ ...formData, ownerId: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white text-gray-900 focus:border-gray-900 focus:ring-1 focus:ring-gray-900 focus:outline-hidden"
                  >
                    <option value="">{t('My Store ({{name}})', { name: currentUser.name })}</option>
                    {adminOwners.map((owner) => (
                      <option key={owner.id} value={owner.id}>
                        {owner.name} (@{owner.username} - {getRoleLabel(owner.role)})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="flex items-center gap-2 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    disabled={isEditingSelf}
                    checked={formData.isActive}
                    onChange={(e) => setFormData({ ...formData, isActive: e.target.checked })}
                    className="w-4 h-4 text-gray-900 rounded-sm focus:ring-gray-900 border-gray-300 disabled:opacity-50"
                  />
                  <span className="font-medium text-gray-700">{t('Account is active')}</span>
                </label>
                <p className="text-[11px] text-gray-400 pl-6">
                  {t('Deactivated accounts cannot log in to the billing terminal.')}
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-3.5 py-2 border border-gray-200 text-gray-700 rounded-lg hover:bg-gray-50 font-medium transition-colors cursor-pointer text-xs"
                >
                  {t('Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={modalLoading}
                  className="px-4 py-2 bg-gray-900 hover:bg-gray-800 text-white font-medium rounded-lg shadow-xs transition-colors cursor-pointer text-xs"
                >
                  {modalLoading ? t('Saving...') : editingUser ? t('Update user') : (isSuperAdmin ? 'Create user' : 'Add sub-user')}
                </button>
              </div>

            </form>
          </div>
        </div>
      )}

    </div>
  );
}
