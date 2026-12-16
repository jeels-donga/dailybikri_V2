import type { TabId } from '../types';

export const TRIAL_DAYS = 15;
export const TRIAL_MAX_STAFF = 5;
export const MS_PER_DAY = 24 * 60 * 60 * 1000;

// Visibility flags: keep pricing/plan code intact while hiding UI for public & store users.
export const SHOW_PUBLIC_PRICING_PAGE = false;
export const SHOW_STORE_PLAN_PAGE = false;

export function isSubscriptionUiVisibleForRole(role?: string | null): boolean {
  if (SHOW_STORE_PLAN_PAGE) return true;
  return role === 'superAdmin';
}

export type PlanTier = 'trial' | 'base' | 'standard' | 'enterprise';
export type PaidPlanTier = 'base' | 'standard' | 'enterprise';
export type BillingCycle = 'trial_15d' | '3m' | '6m' | '12m';
export type PaidBillingCycle = '3m' | '6m' | '12m';
export type SubscriptionStatus = 'trial' | 'active' | 'expired' | 'cancelled';
export type ModuleKey =
  | 'coreBilling'
  | 'barcodePrint'
  | 'analytics'
  | 'staff'
  | 'purchases'
  | 'suppliers'
  | 'rojgar'
  | 'expenses'
  | 'cashBank'
  | 'accounting';

export interface PlanDurationOption {
  cycle: PaidBillingCycle;
  label: string;
  months: number;
  days: number;
  priceInr: number;
}

export interface SubscriptionPlanDefinition {
  id: PaidPlanTier;
  name: string;
  shortName: string;
  badge: string;
  tagline: string;
  maxStaff: number | null;
  modules: ModuleKey[];
  durations: PlanDurationOption[];
  highlights: string[];
}

export interface StoreSubscription {
  id?: string;
  userId?: string;
  planTier: PlanTier;
  planName: string;
  shortName: string;
  badge: string;
  billingCycle: BillingCycle | 'unlimited';
  billingCycleLabel: string;
  priceInr: number;
  status: SubscriptionStatus;
  isPlatformAdmin: boolean;
  isTrial: boolean;
  isPaidActive: boolean;
  isExpired: boolean;
  canWrite: boolean;
  trialDays: number;
  trialStartsAt: string | Date | null;
  trialEndsAt: string | Date | null;
  startsAt: string | Date | null;
  endsAt: string | Date | null;
  daysRemaining: number | null;
  maxStaff: number | null;
  modules: ModuleKey[];
  activatedAt?: string | Date | null;
  notes?: string;
}

export const MODULE_KEYS: ModuleKey[] = [
  'coreBilling',
  'barcodePrint',
  'analytics',
  'staff',
  'purchases',
  'suppliers',
  'rojgar',
  'expenses',
  'cashBank',
  'accounting',
];

export const MODULE_LABELS: Record<ModuleKey, string> = {
  coreBilling: 'Sales, Inventory & Khata',
  barcodePrint: 'Barcode Label Print Studio',
  analytics: 'Dashboard & GST Reports',
  staff: 'Staff & Sub-User Accounts',
  purchases: 'Purchase Management',
  suppliers: 'Supplier Management',
  rojgar: 'Rojgar & Payroll Management',
  expenses: 'Expense Management',
  cashBank: 'Cash & Bank Management',
  accounting: 'Double-Entry Accounting & Financials',
};

export const TAB_TO_MODULE: Record<string, ModuleKey> = {
  pos: 'coreBilling',
  'all-sales': 'coreBilling',
  invoices: 'coreBilling',
  'add-sale': 'coreBilling',
  'sell-return': 'coreBilling',
  inventory: 'coreBilling',
  khata: 'coreBilling',
  settings: 'coreBilling',
  subscription: 'coreBilling',

  reports: 'analytics',
  dashboard: 'analytics',
  staff: 'staff',

  'purchase-entry': 'purchases',
  'purchase-invoices': 'purchases',
  'purchase-return': 'purchases',
  'purchase-payment': 'purchases',
  'purchase-history': 'purchases',

  suppliers: 'suppliers',
  'supplier-ledger': 'suppliers',
  'supplier-outstanding': 'suppliers',
  'supplier-payments': 'suppliers',
  'supplier-purchases': 'suppliers',

  rojgar: 'rojgar',
  'rojgar-ledger': 'rojgar',
  'rojgar-payroll': 'rojgar',

  expenses: 'expenses',
  'expense-categories': 'expenses',
  'expense-period': 'expenses',
  'recurring-expenses': 'expenses',
  'expense-reports': 'expenses',

  'cash-transactions': 'cashBank',
  'bank-accounts': 'cashBank',
  'upi-accounts': 'cashBank',
  'bank-transfers': 'cashBank',
  'cash-bank-book': 'cashBank',
  'daily-closing': 'cashBank',

  'chart-of-accounts': 'accounting',
  'journal-entries': 'accounting',
  'general-ledger': 'accounting',
  'trial-balance': 'accounting',
  'profit-and-loss': 'accounting',
  'balance-sheet': 'accounting',
  'debit-credit-notes': 'accounting',
};

export const SUBSCRIPTION_PLANS: SubscriptionPlanDefinition[] = [
  {
    id: 'base',
    name: 'Base Plan',
    shortName: 'Base',
    badge: 'Starter',
    tagline: 'Sales billing, Inventory catalog & Customer Khata for single-owner counters',
    maxStaff: 0,
    modules: ['coreBilling'],
    durations: [
      { cycle: '3m', label: '3 Months', months: 3, days: 90, priceInr: 999 },
      { cycle: '6m', label: '6 Months', months: 6, days: 180, priceInr: 1799 },
      { cycle: '12m', label: '1 Year (12 Months)', months: 12, days: 365, priceInr: 2699 },
    ],
    highlights: [
      'All Sales Options: POS, Add Sale, All Sales & Sell Returns',
      'Inventory & Stock Catalog (Barcode printing not included)',
      'Customer Khata (Udhaar) & WhatsApp UPI Reminders',
      'Single Store Admin account only (no sub-users)',
    ],
  },
  {
    id: 'standard',
    name: 'Standard Plan',
    shortName: 'Standard',
    badge: 'Most Popular',
    tagline: 'Sales, Purchases, Suppliers, Barcode Printing & 1 staff sub-user',
    maxStaff: 1,
    modules: ['coreBilling', 'barcodePrint', 'staff', 'purchases', 'suppliers', 'rojgar'],
    durations: [
      { cycle: '3m', label: '3 Months', months: 3, days: 90, priceInr: 1499 },
      { cycle: '6m', label: '6 Months', months: 6, days: 180, priceInr: 2599 },
      { cycle: '12m', label: '1 Year (12 Months)', months: 12, days: 365, priceInr: 4099 },
    ],
    highlights: [
      'Everything in Base Plan (Sales, Inventory & Khata)',
      'Barcode Label Print Studio access',
      'Purchase All Options (Entry, Invoices, Returns, Payments & History)',
      'Supplier All Options (Directory, Ledger, Outstanding, Payments & Purchases)',
      'Rojgar & Payroll (Workers, Attendance, Upad & Salary Ledger)',
      'Create 1 staff sub-user (Manager / Cashier / Accountant)',
    ],
  },
  {
    id: 'enterprise',
    name: 'Enterprise Plan',
    shortName: 'Enterprise',
    badge: 'Full ERP',
    tagline: 'Everything unlocked: Dashboard, Reports, Expenses, Cash/Bank, Accounting & unlimited staff',
    maxStaff: null,
    modules: ['coreBilling', 'barcodePrint', 'analytics', 'staff', 'purchases', 'suppliers', 'rojgar', 'expenses', 'cashBank', 'accounting'],
    durations: [
      { cycle: '3m', label: '3 Months', months: 3, days: 90, priceInr: 2499 },
      { cycle: '6m', label: '6 Months', months: 6, days: 180, priceInr: 4099 },
      { cycle: '12m', label: '12 Months (1 Year)', months: 12, days: 365, priceInr: 5999 },
    ],
    highlights: [
      'Everything unlocked across Web & Mobile',
      'Business Dashboard & GST / GSTR-1 Reports',
      'Expense Management, Cash Book, Bank/UPI Accounts & Daily Closing',
      'Double-Entry Accounting (COA, Journal, GL, Trial Bal, P&L, Balance Sheet & Notes)',
      'Unlimited staff sub-users across Web & Mobile',
    ],
  },
];

export const TRIAL_PLAN_DEFINITION = {
  id: 'trial' as const,
  name: '15-Day Free Trial',
  shortName: '15-Day Trial',
  badge: 'Free Trial',
  tagline: 'Full platform trial access for 15 days from account activation',
  maxStaff: TRIAL_MAX_STAFF,
  modules: [...MODULE_KEYS] as ModuleKey[],
  durations: [] as PlanDurationOption[],
};

const PLAN_BY_ID: Record<PaidPlanTier, SubscriptionPlanDefinition> = SUBSCRIPTION_PLANS.reduce(
  (acc, plan) => {
    acc[plan.id] = plan;
    return acc;
  },
  {} as Record<PaidPlanTier, SubscriptionPlanDefinition>
);

export function normalizePlanTier(rawTier?: string | null): PlanTier | null {
  const key = String(rawTier || '').trim().toLowerCase();
  if (key === 'enterprice' || key === 'enterprise') return 'enterprise';
  if (key === 'standard') return 'standard';
  if (key === 'base' || key === 'basic') return 'base';
  if (key === 'trial') return 'trial';
  return null;
}

export function normalizeBillingCycle(rawCycle?: string | null): BillingCycle | null {
  const key = String(rawCycle || '').trim().toLowerCase();
  if (['3m', '3', '3month', '3months', '3 month', '3 months'].includes(key)) return '3m';
  if (['6m', '6', '6month', '6months', '6 month', '6 months'].includes(key)) return '6m';
  if (
    ['12m', '12', '1y', '1yr', '1year', '1 year', '1 years', '12month', '12months', '12 month', '12 months'].includes(
      key
    )
  ) {
    return '12m';
  }
  if (key === 'trial_15d') return 'trial_15d';
  return null;
}

export function getPlanDefinition(planTier?: string | null) {
  const normalized = normalizePlanTier(planTier);
  if (normalized === 'trial') return TRIAL_PLAN_DEFINITION;
  return (normalized && PLAN_BY_ID[normalized]) || TRIAL_PLAN_DEFINITION;
}

export function getPlanDurationOption(
  planTier?: string | null,
  billingCycle?: string | null
): PlanDurationOption | null {
  const tier = normalizePlanTier(planTier);
  const cycle = normalizeBillingCycle(billingCycle);
  if (!tier || !cycle || tier === 'trial') return null;
  const plan = PLAN_BY_ID[tier];
  if (!plan) return null;
  return plan.durations.find((d) => d.cycle === cycle) || null;
}

export function getModuleForTab(tabId?: TabId | string): ModuleKey | null {
  const normalized = String(tabId || '').trim().toLowerCase();
  return TAB_TO_MODULE[normalized] || null;
}

export function getRequiredPlanForModule(moduleKey: ModuleKey): PaidPlanTier {
  if (['analytics', 'expenses', 'cashBank', 'accounting'].includes(moduleKey)) {
    return 'enterprise';
  }
  if (['barcodePrint', 'staff', 'purchases', 'suppliers', 'rojgar'].includes(moduleKey)) {
    return 'standard';
  }
  return 'base';
}

export function getRequiredPlanForTab(tabId?: TabId | string): PaidPlanTier {
  const mod = getModuleForTab(tabId);
  return mod ? getRequiredPlanForModule(mod) : 'base';
}

export function isModuleUnlockedForSubscription(
  moduleKey: ModuleKey | null,
  subscription?: StoreSubscription | null
): boolean {
  if (!moduleKey || moduleKey === 'coreBilling') return true;
  if (!subscription) return true;
  if (subscription.isPlatformAdmin) return true;
  const modules = Array.isArray(subscription.modules) ? subscription.modules : MODULE_KEYS;
  return modules.includes(moduleKey);
}

export const SETTINGS_FIELD_MODULES: Record<string, ModuleKey> = {
  logoUrl: 'coreBilling',
  storeName: 'coreBilling',
  tagline: 'coreBilling',
  businessType: 'coreBilling',
  businessCategory: 'coreBilling',
  gstin: 'coreBilling',
  pan: 'coreBilling',
  website: 'coreBilling',
  phone: 'coreBilling',
  email: 'coreBilling',
  upiVpa: 'coreBilling',
  address: 'coreBilling',
  invoiceTerms: 'coreBilling',
  currency: 'coreBilling',
  printerPaperWidth: 'coreBilling',
  invoicePrefix: 'coreBilling',
  autoReminderEnabled: 'coreBilling',
  autoReminderDaysAfterDue: 'coreBilling',
  autoReminderCooldownDays: 'coreBilling',
  enableSerialTracking: 'coreBilling',
  themeColor: 'coreBilling',
  themeMode: 'coreBilling',
  language: 'coreBilling',

  purchasePrefix: 'purchases',
  rojgarPrefix: 'rojgar',

  expensePrefix: 'expenses',
  cashBankPrefix: 'cashBank',
  journalPrefix: 'accounting',
  notePrefix: 'accounting',
  defaultBankDetails: 'cashBank',
};

export function getModuleForSetting(settingKey?: string | null): ModuleKey | null {
  const key = String(settingKey || '').trim();
  return SETTINGS_FIELD_MODULES[key] || null;
}

export function isSettingAllowedForSubscription(
  settingKey?: string | null,
  subscription?: StoreSubscription | null
): boolean {
  const mod = getModuleForSetting(settingKey);
  if (!mod || mod === 'coreBilling') return true;
  return isModuleUnlockedForSubscription(mod, subscription);
}

export function isTabUnlockedForSubscription(
  tabId: TabId | string,
  subscription?: StoreSubscription | null
): boolean {
  const normalized = String(tabId || '').trim().toLowerCase();
  if (normalized === 'subscription' || normalized === 'settings') return true;
  const mod = getModuleForTab(normalized);
  if (!mod) return true;
  return isModuleUnlockedForSubscription(mod, subscription);
}

export function formatInrAmount(amount?: number | null): string {
  const num = Number(amount) || 0;
  return `₹${num.toLocaleString('en-IN')}`;
}

export function getCycleShortLabel(cycle?: string | null): string {
  if (cycle === '3m') return '3 Months';
  if (cycle === '6m') return '6 Months';
  if (cycle === '12m') return '1 Year';
  if (cycle === 'trial_15d') return '15 Days Trial';
  return String(cycle || '');
}
