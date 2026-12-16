import type { TabId, UserRole } from '../types';

export const ALL_ROLES: UserRole[] = ['superAdmin', 'admin', 'manager', 'cashier', 'accountant'];
export const SUB_USER_ROLES: UserRole[] = ['manager', 'cashier', 'accountant'];
export const STAFF_MANAGER_ROLES: UserRole[] = ['superAdmin', 'admin'];

export const ROLE_LABELS: Record<UserRole, string> = {
  superAdmin: 'Super Admin',
  admin: 'Admin',
  manager: 'Manager',
  cashier: 'Cashier',
  accountant: 'Accountant'
};

export const ROLE_SHORT_DESCRIPTIONS: Record<UserRole, string> = {
  superAdmin: 'Full platform control & Admin approval',
  admin: 'Store Admin & sub-user management',
  manager: 'Inventory, billing & reports',
  cashier: 'POS terminal & customer billing',
  accountant: 'Invoices, Khata & GST reports'
};

export const ROLE_ALLOWED_TABS: Record<UserRole, TabId[]> = {
  superAdmin: [
    'all-sales', 'add-sale', 'pos', 'sell-return',
    'purchase-entry', 'purchase-invoices', 'purchase-return', 'purchase-payment', 'purchase-history',
    'suppliers', 'supplier-ledger', 'supplier-outstanding', 'supplier-payments', 'supplier-purchases',
    'rojgar', 'rojgar-ledger', 'rojgar-payroll',
    'expenses', 'expense-categories', 'expense-period', 'recurring-expenses', 'expense-reports',
    'cash-transactions', 'bank-accounts', 'upi-accounts', 'bank-transfers', 'cash-bank-book', 'daily-closing',
    'chart-of-accounts', 'journal-entries', 'general-ledger', 'trial-balance', 'profit-and-loss', 'balance-sheet', 'debit-credit-notes',
    'inventory', 'khata', 'reports', 'dashboard', 'staff', 'subscription', 'settings'
  ],
  admin: [
    'all-sales', 'add-sale', 'pos', 'sell-return',
    'purchase-entry', 'purchase-invoices', 'purchase-return', 'purchase-payment', 'purchase-history',
    'suppliers', 'supplier-ledger', 'supplier-outstanding', 'supplier-payments', 'supplier-purchases',
    'rojgar', 'rojgar-ledger', 'rojgar-payroll',
    'expenses', 'expense-categories', 'expense-period', 'recurring-expenses', 'expense-reports',
    'cash-transactions', 'bank-accounts', 'upi-accounts', 'bank-transfers', 'cash-bank-book', 'daily-closing',
    'chart-of-accounts', 'journal-entries', 'general-ledger', 'trial-balance', 'profit-and-loss', 'balance-sheet', 'debit-credit-notes',
    'inventory', 'khata', 'reports', 'dashboard', 'staff', 'subscription', 'settings'
  ],
  manager: [
    'all-sales', 'add-sale', 'pos', 'sell-return',
    'purchase-entry', 'purchase-invoices', 'purchase-return', 'purchase-payment', 'purchase-history',
    'suppliers', 'supplier-ledger', 'supplier-outstanding', 'supplier-payments', 'supplier-purchases',
    'rojgar', 'rojgar-ledger', 'rojgar-payroll',
    'expenses', 'expense-categories', 'expense-period', 'recurring-expenses', 'expense-reports',
    'cash-transactions', 'bank-accounts', 'upi-accounts', 'bank-transfers', 'cash-bank-book', 'daily-closing',
    'chart-of-accounts', 'journal-entries', 'general-ledger', 'trial-balance', 'profit-and-loss', 'balance-sheet', 'debit-credit-notes',
    'inventory', 'khata', 'reports', 'dashboard'
  ],
  cashier: [
    'all-sales', 'add-sale', 'pos', 'sell-return', 'khata'
  ],
  accountant: [
    'all-sales', 'sell-return',
    'purchase-invoices', 'purchase-return', 'purchase-payment', 'purchase-history',
    'suppliers', 'supplier-ledger', 'supplier-outstanding', 'supplier-payments', 'supplier-purchases',
    'rojgar', 'rojgar-ledger', 'rojgar-payroll',
    'expenses', 'expense-categories', 'expense-period', 'recurring-expenses', 'expense-reports',
    'cash-transactions', 'bank-accounts', 'upi-accounts', 'bank-transfers', 'cash-bank-book', 'daily-closing',
    'chart-of-accounts', 'journal-entries', 'general-ledger', 'trial-balance', 'profit-and-loss', 'balance-sheet', 'debit-credit-notes',
    'khata', 'reports', 'dashboard'
  ]
};

export function getRoleLabel(role?: string): string {
  if (!role) return 'User';
  return ROLE_LABELS[role as UserRole] || role;
}

export function isSuperAdminRole(role?: string): boolean {
  return role === 'superAdmin';
}

export function canManageStaff(role?: string): boolean {
  return Boolean(role && STAFF_MANAGER_ROLES.includes(role as UserRole));
}

export function getCreatableRoles(actorRole?: string): UserRole[] {
  if (actorRole === 'superAdmin') {
    return ['cashier', 'manager', 'accountant', 'admin'];
  }
  if (actorRole === 'admin') {
    return ['cashier', 'manager', 'accountant'];
  }
  return [];
}

export function getVisiblePolicyRoles(actorRole?: string): UserRole[] {
  if (actorRole === 'superAdmin') {
    return ALL_ROLES;
  }
  if (actorRole === 'admin') {
    return ['admin', ...SUB_USER_ROLES];
  }
  if (actorRole && SUB_USER_ROLES.includes(actorRole as UserRole)) {
    return [actorRole as UserRole];
  }
  return [];
}

export function isTabAllowedForRole(tabId: string, role?: string): boolean {
  const normalized = (tabId === 'invoices' ? 'all-sales' : tabId) as TabId;
  const allowed = ROLE_ALLOWED_TABS[(role as UserRole)] || ROLE_ALLOWED_TABS.cashier;
  return allowed.includes(normalized);
}

export function getDefaultTabForRole(role?: string): TabId {
  if (isTabAllowedForRole('pos', role)) return 'pos';
  if (isTabAllowedForRole('dashboard', role)) return 'dashboard';
  if (isTabAllowedForRole('all-sales', role)) return 'all-sales';
  const allowed = ROLE_ALLOWED_TABS[(role as UserRole)];
  return allowed?.[0] || 'pos';
}
