export const ALL_ROLES = ['superAdmin', 'admin', 'manager', 'cashier', 'accountant'];
export const SUB_USER_ROLES = ['manager', 'cashier', 'accountant'];
export const STAFF_MANAGER_ROLES = ['superAdmin', 'admin'];

export const ROLE_LABELS = {
  superAdmin: 'Super Admin',
  admin: 'Admin',
  manager: 'Manager',
  cashier: 'Cashier',
  accountant: 'Accountant'
};

export const ROLE_SHORT_DESCRIPTIONS = {
  superAdmin: 'Full platform control & Admin approval',
  admin: 'Store Admin & sub-user management',
  manager: 'Inventory, billing & reports',
  cashier: 'POS terminal & customer billing',
  accountant: 'Invoices, Khata & GST reports'
};

export const ROLE_ALLOWED_TABS = {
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

export function getRoleLabel(role) {
  return ROLE_LABELS[role] || role || 'User';
}

export function isSuperAdminRole(role) {
  return role === 'superAdmin';
}

export function canManageStaff(role) {
  return STAFF_MANAGER_ROLES.includes(role);
}

export function getCreatableRoles(actorRole) {
  if (actorRole === 'superAdmin') {
    return ['cashier', 'manager', 'accountant', 'admin'];
  }
  if (actorRole === 'admin') {
    return ['cashier', 'manager', 'accountant'];
  }
  return [];
}

export function getVisiblePolicyRoles(actorRole) {
  if (actorRole === 'superAdmin') {
    return ALL_ROLES;
  }
  if (actorRole === 'admin') {
    return ['admin', ...SUB_USER_ROLES];
  }
  if (SUB_USER_ROLES.includes(actorRole)) {
    return [actorRole];
  }
  return [];
}

export function isTabAllowedForRole(tabId, role) {
  const normalized = tabId === 'invoices' ? 'all-sales' : tabId;
  const allowed = ROLE_ALLOWED_TABS[role] || ROLE_ALLOWED_TABS.cashier;
  return allowed.includes(normalized);
}

export function getDefaultTabForRole(role) {
  if (isTabAllowedForRole('pos', role)) return 'pos';
  if (isTabAllowedForRole('dashboard', role)) return 'dashboard';
  if (isTabAllowedForRole('all-sales', role)) return 'all-sales';
  const allowed = ROLE_ALLOWED_TABS[role];
  return allowed?.[0] || 'pos';
}
