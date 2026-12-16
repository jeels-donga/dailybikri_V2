import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  AppStateStatus,
  Modal,
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as Updates from 'expo-updates';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ClerkProvider, useAuth, useClerk, useUser } from '@clerk/expo';
import { tokenCache } from '@clerk/expo/token-cache';
import {
  AccountNote,
  AddSaleContext,
  AuthUser,
  CashBankTransaction,
  ClerkPendingInfo,
  Customer,
  DailyClosing,
  Expense,
  ExpenseCategory,
  FinancialAccount,
  Invoice,
  InvoiceItem,
  JournalEntry,
  KhataEntry,
  LedgerAccount,
  PendingAdminRequest,
  Product,
  Purchase,
  PurchaseDocPreview,
  PurchasePayment,
  PurchaseReturn,
  RecurringExpense,
  RojgarEntry,
  RojgarWorker,
  SellReturn,
  AppLanguage,
  StoreSettings,
  Supplier,
  TabId,
} from './src/types';
import { ThemeProvider, useTheme } from './src/context/ThemeContext';
import { LanguageProvider, useTranslation } from './src/context/LanguageContext';
import { LoadingProvider } from './src/context/LoadingContext';
import { OptimisticProvider } from './src/context/OptimisticContext';
import { DEFAULT_LANGUAGE, resolveSessionLanguage, sanitizeLanguage } from './src/i18n';
import { apiFetch, initApiBaseUrl, subscribeSubscriptionGuard } from './src/services/api';

const MOBILE_PAGE_SIZE = 100;

// Reads every cursor-paginated page and merges the rows into one response.
async function fetchAllPages<T>(path: string, listKey: string, silent: boolean): Promise<{ res: Response; data: T }> {
  let cursor = '';
  let allRows: unknown[] = [];
  let baseData: Record<string, unknown> | null = null;
  let lastRes: Response | null = null;

  for (let page = 0; page < 200; page += 1) {
    const sep = path.includes('?') ? '&' : '?';
    const pagePath = `${path}${sep}limit=${MOBILE_PAGE_SIZE}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
    const { res, data } = await apiFetch<Record<string, unknown>>(pagePath, { silent });
    lastRes = res;
    if (!res.ok) return { res, data: data as T };
    if (!baseData) baseData = data;
    if (Array.isArray(data[listKey])) allRows = allRows.concat(data[listKey] as unknown[]);
    const pagination = data.pagination as { hasMore?: boolean; nextCursor?: string | null } | undefined;
    const nextCursor =
      pagination?.nextCursor || (typeof data.nextCursor === 'string' ? data.nextCursor : '') || '';
    const hasMore = pagination?.hasMore ?? Boolean(data.hasMore);
    if (!hasMore || !nextCursor) {
      return {
        res,
        data: { ...((baseData || {}) as Record<string, unknown>), [listKey]: allRows } as T,
      };
    }
    cursor = nextCursor;
  }

  return {
    res: lastRes as Response,
    data: { ...((baseData || {}) as Record<string, unknown>), [listKey]: allRows } as T,
  };
}
import {
  clearAuthToken,
  clearStoredTheme,
  getAuthToken,
  loadStoredLanguageMeta,
  setAuthToken,
} from './src/services/storage';
import {
  ALL_MOBILE_SYNC_DOMAINS,
  applyOptimisticInvoiceCreate,
  applyOptimisticInvoiceUpdate,
  applyOptimisticStockDeduction,
  MobileSyncDomain,
  reconcileOptimisticList,
  resolveSyncDomainsForTab,
} from './src/utils/liveSync';
import {
  canManageStaff,
  getDefaultTabForRole,
  isSuperAdminRole,
  isTabAllowedForRole,
} from './src/utils/roles';
import {
  getBrandDefaultTheme,
  resolveSessionTheme,
} from './src/utils/theme';
import {
  SHOW_STORE_PLAN_PAGE,
  formatInrAmount,
  getPlanDefinition,
  getRequiredPlanForTab,
  isModuleUnlockedForSubscription,
  isSubscriptionUiVisibleForRole,
  isTabUnlockedForSubscription,
  StoreSubscription,
  TRIAL_DAYS,
} from './src/utils/subscriptionPlans';
import { A4BankDetail, resolveDefaultBankAccount } from './src/utils/a4InvoiceTemplate';

import AppLayout from './src/components/AppLayout';
import { MobileAppShellSkeleton, MobileAuthScreenSkeleton } from './src/components/ScreenSkeletons';
import ThermalReceiptModal from './src/components/ThermalReceiptModal';
import PurchaseDocumentModal from './src/components/PurchaseDocumentModal';
import { Card, ResponsiveContainer, ThemedButton, ToastBanner } from './src/components/UIPrimitives';

import LoginScreen from './src/screens/LoginScreen';
import POSScreen from './src/screens/POSScreen';
import InvoicesScreen from './src/screens/InvoicesScreen';
import AddSaleScreen from './src/screens/AddSaleScreen';
import SellReturnScreen from './src/screens/SellReturnScreen';
import PurchaseEntryScreen from './src/screens/PurchaseEntryScreen';
import PurchaseInvoicesScreen from './src/screens/PurchaseInvoicesScreen';
import PurchaseReturnScreen from './src/screens/PurchaseReturnScreen';
import PurchasePaymentScreen from './src/screens/PurchasePaymentScreen';
import PurchaseHistoryScreen from './src/screens/PurchaseHistoryScreen';
import SupplierDirectoryScreen from './src/screens/SupplierDirectoryScreen';
import SupplierLedgerScreen from './src/screens/SupplierLedgerScreen';
import SupplierOutstandingScreen from './src/screens/SupplierOutstandingScreen';
import SupplierPaymentHistoryScreen from './src/screens/SupplierPaymentHistoryScreen';
import SupplierPurchaseHistoryScreen from './src/screens/SupplierPurchaseHistoryScreen';
import RojgarWorkersScreen from './src/screens/RojgarWorkersScreen';
import RojgarLedgerScreen from './src/screens/RojgarLedgerScreen';
import RojgarPayrollScreen from './src/screens/RojgarPayrollScreen';
import ExpenseEntryScreen from './src/screens/ExpenseEntryScreen';
import ExpenseCategoriesScreen from './src/screens/ExpenseCategoriesScreen';
import ExpenseDailyMonthlyScreen from './src/screens/ExpenseDailyMonthlyScreen';
import RecurringExpensesScreen from './src/screens/RecurringExpensesScreen';
import ExpenseReportsScreen from './src/screens/ExpenseReportsScreen';
import CashInOutScreen from './src/screens/CashInOutScreen';
import BankAccountsScreen from './src/screens/BankAccountsScreen';
import UpiAccountsScreen from './src/screens/UpiAccountsScreen';
import BankTransfersScreen from './src/screens/BankTransfersScreen';
import CashBankBookScreen from './src/screens/CashBankBookScreen';
import DailyClosingScreen from './src/screens/DailyClosingScreen';
import ChartOfAccountsScreen from './src/screens/ChartOfAccountsScreen';
import JournalEntriesScreen from './src/screens/JournalEntriesScreen';
import GeneralLedgerScreen from './src/screens/GeneralLedgerScreen';
import TrialBalanceScreen from './src/screens/TrialBalanceScreen';
import ProfitAndLossScreen from './src/screens/ProfitAndLossScreen';
import BalanceSheetScreen from './src/screens/BalanceSheetScreen';
import DebitCreditNotesScreen from './src/screens/DebitCreditNotesScreen';
import InventoryScreen from './src/screens/InventoryScreen';
import KhataScreen from './src/screens/KhataScreen';
import DashboardScreen from './src/screens/DashboardScreen';
import ReportsScreen from './src/screens/ReportsScreen';
import StaffScreen from './src/screens/StaffScreen';
import SubscriptionScreen from './src/screens/SubscriptionScreen';
import SettingsScreen from './src/screens/SettingsScreen';

interface ClerkBridgeState {
  isLoaded: boolean;
  isSignedIn: boolean;
  userLoaded: boolean;
  email: string;
  fullName: string;
  username: string;
  getToken: () => Promise<string | null>;
  signOut: () => Promise<void>;
}

const RESTRICTED_MOBILE_DOMAINS = new Set<MobileSyncDomain>([
  'khataEntries',
  'sellReturns',
  'suppliers',
  'purchases',
  'purchaseReturns',
  'purchasePayments',
  'rojgarWorkers',
  'rojgarEntries',
  'expenses',
  'expenseCategories',
  'recurringExpenses',
  'financialAccounts',
  'cashBankTxns',
  'dailyClosings',
  'ledgerAccounts',
  'journalEntries',
  'accountNotes',
]);

function isMobileDomainEligibleForSession(
  domain: MobileSyncDomain,
  role: AuthUser['role'],
  activeSub: StoreSubscription | null
): boolean {
  if (domain === 'pendingAdmins' && !isSuperAdminRole(role)) return false;
  if (
    RESTRICTED_MOBILE_DOMAINS.has(domain) &&
    !['superAdmin', 'admin', 'manager', 'accountant'].includes(role)
  ) {
    return false;
  }
  if (activeSub && !activeSub.isPlatformAdmin) {
    if (domain === 'suppliers' && !isModuleUnlockedForSubscription('suppliers', activeSub)) return false;
    if (['purchases', 'purchaseReturns', 'purchasePayments'].includes(domain) && !isModuleUnlockedForSubscription('purchases', activeSub)) return false;
    if (['rojgarWorkers', 'rojgarEntries'].includes(domain) && !isModuleUnlockedForSubscription('rojgar', activeSub)) return false;
    if (['expenses', 'expenseCategories', 'recurringExpenses'].includes(domain) && !isModuleUnlockedForSubscription('expenses', activeSub)) return false;
    if (['financialAccounts', 'cashBankTxns', 'dailyClosings'].includes(domain) && !isModuleUnlockedForSubscription('cashBank', activeSub)) return false;
    if (['ledgerAccounts', 'journalEntries', 'accountNotes'].includes(domain) && !isModuleUnlockedForSubscription('accounting', activeSub)) return false;
    if (
      domain === 'khataEntries' &&
      !isModuleUnlockedForSubscription('cashBank', activeSub) &&
      !isModuleUnlockedForSubscription('accounting', activeSub)
    ) return false;
  }
  return true;
}

const DEFAULT_SETTINGS: StoreSettings = {
  storeName: 'DailyBikri Store',
  tagline: 'Complete Billing, POS, Inventory & Khata Solution',
  businessType: '',
  businessCategory: '',
  phone: '',
  address: '',
  gstin: '',
  upiVpa: '',
  currency: '₹',
  language: DEFAULT_LANGUAGE,
  printerPaperWidth: '80mm',
  invoicePrefix: 'INV',
  invoiceCounter: 1,
  enableSerialTracking: false,
};

function ClerkAppBridge({
  clerkEnabled,
  onReloadAuthConfig,
}: {
  clerkEnabled: boolean;
  onReloadAuthConfig: () => Promise<void>;
}) {
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const { user, isLoaded: userLoaded } = useUser();
  const { signOut } = useClerk();

  const clerkState: ClerkBridgeState = {
    isLoaded: Boolean(isLoaded),
    isSignedIn: Boolean(isSignedIn),
    userLoaded: Boolean(userLoaded),
    email: user?.primaryEmailAddress?.emailAddress || '',
    fullName:
      user?.fullName ||
      [user?.firstName, user?.lastName].filter(Boolean).join(' ') ||
      '',
    username: user?.username || '',
    getToken: async () => (await getToken()) || null,
    signOut: async () => {
      await signOut();
    },
  };

  return (
    <AppContent
      clerkEnabled={clerkEnabled}
      clerkState={clerkState}
      onReloadAuthConfig={onReloadAuthConfig}
    />
  );
}

function AppContent({
  clerkEnabled,
  clerkState,
  onReloadAuthConfig,
}: {
  clerkEnabled: boolean;
  clerkState: ClerkBridgeState | null;
  onReloadAuthConfig: () => Promise<void>;
}) {
  const { tokens, isDark, setThemePrefs } = useTheme();
  const { setLanguage, t } = useTranslation();
  const [authChecking, setAuthChecking] = useState(true);
  const [hasSavedToken, setHasSavedToken] = useState<boolean | null>(null);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [clerkPendingInfo, setClerkPendingInfo] = useState<ClerkPendingInfo | null>(null);
  const [settledDomains, setSettledDomains] = useState<Set<MobileSyncDomain>>(() => new Set());
  const markDomainsSettled = useCallback((domainsToMark: MobileSyncDomain[]) => {
    if (!domainsToMark.length) return;
    setSettledDomains((prev) => {
      let changed = false;
      for (const d of domainsToMark) {
        if (!prev.has(d)) {
          changed = true;
          break;
        }
      }
      if (!changed) return prev;
      const next = new Set(prev);
      domainsToMark.forEach((d) => next.add(d));
      return next;
    });
  }, []);

  const [activeTab, setActiveTab] = useState<TabId>('pos');
  const [products, setProducts] = useState<Product[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [khataEntries, setKhataEntries] = useState<KhataEntry[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [purchaseReturns, setPurchaseReturns] = useState<PurchaseReturn[]>([]);
  const [purchasePayments, setPurchasePayments] = useState<PurchasePayment[]>([]);
  const [rojgarWorkers, setRojgarWorkers] = useState<RojgarWorker[]>([]);
  const [rojgarEntries, setRojgarEntries] = useState<RojgarEntry[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [expenseCategories, setExpenseCategories] = useState<ExpenseCategory[]>([]);
  const [recurringExpenses, setRecurringExpenses] = useState<RecurringExpense[]>([]);
  const [sellReturns, setSellReturns] = useState<SellReturn[]>([]);
  const [financialAccounts, setFinancialAccounts] = useState<FinancialAccount[]>([]);
  const [invoiceDefaultBank, setInvoiceDefaultBank] = useState<A4BankDetail | null>(null);
  const [cashBankTxns, setCashBankTxns] = useState<CashBankTransaction[]>([]);
  const [dailyClosings, setDailyClosings] = useState<DailyClosing[]>([]);
  const [ledgerAccounts, setLedgerAccounts] = useState<LedgerAccount[]>([]);
  const [journalEntries, setJournalEntries] = useState<JournalEntry[]>([]);
  const [accountNotes, setAccountNotes] = useState<AccountNote[]>([]);
  const [settings, setSettings] = useState<StoreSettings>(DEFAULT_SETTINGS);
  const [pendingAdmins, setPendingAdmins] = useState<PendingAdminRequest[]>([]);
  const [subscription, setSubscription] = useState<StoreSubscription | null>(null);
  const [pendingUpgradeCount, setPendingUpgradeCount] = useState(0);
  const [readOnlyDismissed, setReadOnlyDismissed] = useState(false);
  const [subscriptionAlert, setSubscriptionAlert] = useState<{
    title: string;
    message: string;
  } | null>(null);

  const [receiptInvoice, setReceiptInvoice] = useState<Invoice | null>(null);
  const [purchaseDocPreview, setPurchaseDocPreview] = useState<PurchaseDocPreview | null>(null);
  const [posEditingSale, setPosEditingSale] = useState<Invoice | null>(null);
  const [editingPurchase, setEditingPurchase] = useState<Purchase | null>(null);
  const [sellReturnInvoice, setSellReturnInvoice] = useState<Invoice | null>(null);
  const [purchaseReturnTarget, setPurchaseReturnTarget] = useState<Purchase | null>(null);
  const [supplierTarget, setSupplierTarget] = useState<Supplier | null>(null);
  const [rojgarWorkerTarget, setRojgarWorkerTarget] = useState<RojgarWorker | null>(null);
  const [expenseCategoryTarget, setExpenseCategoryTarget] = useState<ExpenseCategory | null>(null);
  const [cashBankBookTarget, setCashBankBookTarget] = useState<{ account: FinancialAccount | null; bookType: string }>({ account: null, bookType: '' });
  const [generalLedgerAccountCode, setGeneralLedgerAccountCode] = useState('');
  const [addSaleContext, setAddSaleContext] = useState<AddSaleContext>({
    editingSale: null,
  });

  const [toast, setToast] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const authUserRef = useRef<AuthUser | null>(null);
  const subscriptionRef = useRef<StoreSubscription | null>(null);
  const activeTabRef = useRef<TabId>(activeTab);
  const isSyncInFlightRef = useRef(false);
  const lastSyncAtRef = useRef(0);
  const lastSettingsSyncAtRef = useRef(0);
  const lastInvoiceBankSyncAtRef = useRef(0);
  const invoiceBankSeqRef = useRef(0);
  const lastServerLanguageRef = useRef<AppLanguage | null>(null);
  const lastDomainSyncAtRef = useRef<Record<string, number>>({});
  const inFlightDomainsRef = useRef<Set<string>>(new Set());
  const pendingOptimisticOpsRef = useRef<Map<MobileSyncDomain, any[]>>(new Map());
  const optimisticDomainsRef = useRef<Partial<Record<MobileSyncDomain, any[]>>>({});
  optimisticDomainsRef.current = {
    products,
    invoices,
    customers,
    khataEntries,
    sellReturns,
    suppliers,
    purchases,
    purchaseReturns,
    purchasePayments,
    rojgarWorkers,
    rojgarEntries,
    expenses,
    expenseCategories,
    recurringExpenses,
    financialAccounts,
    cashBankTxns,
    dailyClosings,
    ledgerAccounts,
    journalEntries,
    accountNotes,
    pendingAdmins,
  };
  const optimisticSettersRef = useRef<
    Partial<Record<MobileSyncDomain, React.Dispatch<React.SetStateAction<any[]>>>>
  >({});
  optimisticSettersRef.current = {
    products: setProducts as React.Dispatch<React.SetStateAction<any[]>>,
    invoices: setInvoices as React.Dispatch<React.SetStateAction<any[]>>,
    customers: setCustomers as React.Dispatch<React.SetStateAction<any[]>>,
    khataEntries: setKhataEntries as React.Dispatch<React.SetStateAction<any[]>>,
    sellReturns: setSellReturns as React.Dispatch<React.SetStateAction<any[]>>,
    suppliers: setSuppliers as React.Dispatch<React.SetStateAction<any[]>>,
    purchases: setPurchases as React.Dispatch<React.SetStateAction<any[]>>,
    purchaseReturns: setPurchaseReturns as React.Dispatch<React.SetStateAction<any[]>>,
    purchasePayments: setPurchasePayments as React.Dispatch<React.SetStateAction<any[]>>,
    rojgarWorkers: setRojgarWorkers as React.Dispatch<React.SetStateAction<any[]>>,
    rojgarEntries: setRojgarEntries as React.Dispatch<React.SetStateAction<any[]>>,
    expenses: setExpenses as React.Dispatch<React.SetStateAction<any[]>>,
    expenseCategories: setExpenseCategories as React.Dispatch<React.SetStateAction<any[]>>,
    recurringExpenses: setRecurringExpenses as React.Dispatch<React.SetStateAction<any[]>>,
    financialAccounts: setFinancialAccounts as React.Dispatch<React.SetStateAction<any[]>>,
    cashBankTxns: setCashBankTxns as React.Dispatch<React.SetStateAction<any[]>>,
    dailyClosings: setDailyClosings as React.Dispatch<React.SetStateAction<any[]>>,
    ledgerAccounts: setLedgerAccounts as React.Dispatch<React.SetStateAction<any[]>>,
    journalEntries: setJournalEntries as React.Dispatch<React.SetStateAction<any[]>>,
    accountNotes: setAccountNotes as React.Dispatch<React.SetStateAction<any[]>>,
    pendingAdmins: setPendingAdmins as React.Dispatch<React.SetStateAction<any[]>>,
  };
  const reconcileDomain = useCallback(
    <T,>(domain: MobileSyncDomain, serverList: T[]): T[] =>
      reconcileOptimisticList(
        serverList as any[],
        pendingOptimisticOpsRef.current.get(domain) || []
      ) as T[],
    []
  );

  useEffect(() => {
    authUserRef.current = authUser;
  }, [authUser]);

  useEffect(() => {
    subscriptionRef.current = subscription;
  }, [subscription]);

  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  useEffect(() => {
    return subscribeSubscriptionGuard((evt) => {
      if (evt.subscription) {
        setSubscription(evt.subscription);
        subscriptionRef.current = evt.subscription;
      }
      setSubscriptionAlert({
        title:
          evt.code === 'SUBSCRIPTION_EXPIRED'
            ? 'Subscription Expired'
            : evt.code === 'STAFF_LIMIT_REACHED'
            ? 'Staff Limit Reached'
            : 'Plan Upgrade Required',
        message: evt.message,
      });
    });
  }, []);

  const showToast = useCallback(
    (type: 'success' | 'error' | 'info', message: string) => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      setToast({ type, message });
      toastTimerRef.current = setTimeout(() => {
        setToast(null);
      }, 3600);
    },
    []
  );

  // Apply store settings theme when signed in; always show DailyBikri logo defaults when logged out
  useEffect(() => {
    if (!authUser) {
      if (!authChecking) {
        setThemePrefs(getBrandDefaultTheme(), false);
      }
      return;
    }
    if (settings.themeColor || settings.themeMode) {
      setThemePrefs(
        resolveSessionTheme({
          isAuthenticated: true,
          settings,
        }),
        true
      );
    }
  }, [authChecking, authUser, settings.themeColor, settings.themeVersion, settings.themeMode]);

  const syncClerkSession = useCallback(async () => {
    if (!clerkState?.isSignedIn) return;
    try {
      let clerkTokenTimeout: ReturnType<typeof setTimeout> | undefined;
      const clerkToken = await Promise.race([
        clerkState.getToken(),
        new Promise<null>((_, reject) => {
          clerkTokenTimeout = setTimeout(
            () => reject(new Error('Clerk sign-in timed out. Please try again.')),
            5000
          );
        }),
      ]).finally(() => {
        if (clerkTokenTimeout) clearTimeout(clerkTokenTimeout);
      });
      if (!clerkToken) {
        setAuthChecking(false);
        return;
      }

      const { res, data } = await apiFetch<{
        success?: boolean;
        authenticated?: boolean;
        token?: string;
        user?: AuthUser;
        subscription?: StoreSubscription;
        pendingApproval?: boolean;
        approvalStatus?: 'pending' | 'rejected';
        pending?: { name?: string; username?: string; email?: string };
        message?: string;
      }>('/api/auth/clerk/session', {
        method: 'POST',
        token: clerkToken,
        body: JSON.stringify({
          name: clerkState.fullName,
          email: clerkState.email,
          username: clerkState.username,
        }),
      });

      if (res.ok && data.authenticated && data.token && data.user) {
        await setAuthToken(data.token);
        setAuthUser(data.user);
        if (data.subscription) {
          setSubscription(data.subscription);
          subscriptionRef.current = data.subscription;
        }
        setClerkPendingInfo(null);
        setActiveTab(getDefaultTabForRole(data.user.role));
      } else if (data.pendingApproval || data.approvalStatus === 'rejected') {
        await clearAuthToken();
        setAuthUser(null);
        setClerkPendingInfo({
          status: data.approvalStatus || 'pending',
          name: data.pending?.name || clerkState.fullName,
          username: data.pending?.username || clerkState.username,
          email: data.pending?.email || clerkState.email,
          message:
            data.message ||
            'Your Admin registration is awaiting Super Admin approval.',
        });
      }
    } catch (err) {
      console.warn('Clerk session sync failed:', (err as Error)?.message || err);
    } finally {
      setAuthChecking(false);
    }
  }, [clerkState]);

  // Verify existing JWT or Clerk session on startup
  useEffect(() => {
    let cancelled = false;
    const bootstrapAuth = async () => {
      const savedToken = await getAuthToken();
      if (!cancelled) setHasSavedToken(Boolean(savedToken));
      if (savedToken) {
        try {
          const { res, data } = await apiFetch<{
            success?: boolean;
            user?: AuthUser;
            subscription?: StoreSubscription;
          }>('/api/auth/me', { silent: true });
          if (!cancelled && res.ok && data.success && data.user) {
            setAuthUser(data.user);
            if (data.subscription) {
              setSubscription(data.subscription);
              subscriptionRef.current = data.subscription;
            }
            setClerkPendingInfo(null);
            setActiveTab(getDefaultTabForRole(data.user.role));
            setAuthChecking(false);
            return;
          }
          await clearAuthToken();
          await clearStoredTheme();
        } catch {
          // Proceed to check Clerk or stay unauthenticated
        }
      }

      if (clerkEnabled && clerkState) {
        if (!clerkState.isLoaded) return;
        if (clerkState.isSignedIn) {
          if (clerkState.userLoaded) {
            await syncClerkSession();
          }
          return;
        }
      }

      if (!cancelled) setAuthChecking(false);
    };

    bootstrapAuth();
    return () => {
      cancelled = true;
    };
  }, [
    clerkEnabled,
    clerkState?.isLoaded,
    clerkState?.isSignedIn,
    clerkState?.userLoaded,
  ]);

  const fetchAllData = useCallback(
    async (
      silent = false,
      options?: {
        force?: boolean;
        includeSettings?: boolean;
        domains?: MobileSyncDomain[];
        allDomains?: boolean;
        maxAgeMs?: number;
      }
    ) => {
      const user = authUserRef.current;
      if (!user) return;

      const force = options?.force !== undefined ? options.force : true;
      const maxAgeMs = Number(options?.maxAgeMs) || 0;
      const now = Date.now();

      const requestedDomains: MobileSyncDomain[] = options?.allDomains
        ? [...ALL_MOBILE_SYNC_DOMAINS]
        : options?.domains && options.domains.length > 0
          ? [...options.domains]
          : resolveSyncDomainsForTab(activeTabRef.current);

      if (options?.includeSettings && !requestedDomains.includes('settings')) {
        requestedDomains.push('settings');
      }

      const activeSub = subscriptionRef.current;
      const immediatelySettled: MobileSyncDomain[] = [];
      const targetDomains = requestedDomains.filter((domain) => {
        if (!isMobileDomainEligibleForSession(domain, user.role, activeSub)) {
          immediatelySettled.push(domain);
          return false;
        }
        if (domain === 'settings' && options?.includeSettings === false) return false;
        if (!force && inFlightDomainsRef.current.has(domain)) return false;
        if (force || maxAgeMs <= 0) return true;
        const lastAt = lastDomainSyncAtRef.current[domain] || 0;
        const stale = now - lastAt >= maxAgeMs;
        if (!stale) {
          immediatelySettled.push(domain);
        }
        return stale;
      });

      if (immediatelySettled.length > 0) {
        markDomainsSettled(immediatelySettled);
      }

      if (targetDomains.length === 0) return;

      targetDomains.forEach((d) => inFlightDomainsRef.current.add(d));
      isSyncInFlightRef.current = true;
      const opts = { silent };

      const runDomain = async <T,>(
        domain: MobileSyncDomain,
        path: string,
        onOk: (data: T) => void,
        listKey?: string
      ) => {
        try {
          const { res, data } = listKey
            ? await fetchAllPages<T>(path, listKey, silent)
            : await apiFetch<T>(path, opts);
          if (res.ok) {
            lastDomainSyncAtRef.current[domain] = Date.now();
            onOk(data);
          }
        } finally {
          inFlightDomainsRef.current.delete(domain);
          markDomainsSettled([domain]);
        }
      };

      try {
        const calls: Array<Promise<void>> = [];

        if (targetDomains.includes('products')) {
          calls.push(
            runDomain<{ products?: Product[] }>('products', '/api/products', (data) => {
              if (Array.isArray(data.products)) setProducts(reconcileDomain('products', data.products));
            }, 'products')
          );
        }
        if (targetDomains.includes('invoices')) {
          calls.push(
            runDomain<{ invoices?: Invoice[] }>('invoices', '/api/invoices', (data) => {
              if (Array.isArray(data.invoices)) setInvoices(reconcileDomain('invoices', data.invoices));
            }, 'invoices')
          );
        }
        if (targetDomains.includes('customers')) {
          calls.push(
            runDomain<{ customers?: Customer[] }>('customers', '/api/customers', (data) => {
              if (Array.isArray(data.customers)) setCustomers(reconcileDomain('customers', data.customers));
            }, 'customers')
          );
        }
        if (targetDomains.includes('khataEntries')) {
          calls.push(
            runDomain<{ entries?: KhataEntry[] }>('khataEntries', '/api/khata-entries', (data) => {
              if (Array.isArray(data.entries)) setKhataEntries(reconcileDomain('khataEntries', data.entries));
            }, 'entries')
          );
        }
        if (targetDomains.includes('subscription')) {
          calls.push(
            runDomain<{ subscription?: StoreSubscription; pendingUpgradeRequestCount?: number }>(
              'subscription',
              '/api/subscription',
              (data) => {
                if (data.subscription) {
                  setSubscription(data.subscription);
                  subscriptionRef.current = data.subscription;
                }
                if (typeof data.pendingUpgradeRequestCount === 'number') {
                  setPendingUpgradeCount(data.pendingUpgradeRequestCount);
                }
              }
            )
          );
        }
        if (targetDomains.includes('settings')) {
          calls.push(
            runDomain<{ settings?: StoreSettings }>('settings', '/api/settings', (data) => {
              if (data.settings) {
                const serverLang = sanitizeLanguage(data.settings.language);
                const prevServerLang = lastServerLanguageRef.current;
                lastServerLanguageRef.current = serverLang;
                if (prevServerLang === null) {
                  loadStoredLanguageMeta().then((storedMeta) => {
                    const resolvedLang = resolveSessionLanguage({
                      isAuthenticated: true,
                      settingsLanguage: serverLang,
                      storedMeta,
                    });
                    setLanguage(resolvedLang, {
                      persistLocal: true,
                      source: storedMeta.explicit && storedMeta.source === 'user' ? 'user' : 'store',
                    });
                  });
                } else if (serverLang !== prevServerLang) {
                  setLanguage(serverLang, { persistLocal: true, source: 'store' });
                }
                setSettings(data.settings);
                lastSettingsSyncAtRef.current = Date.now();
              }
            })
          );
        }
        if (targetDomains.includes('sellReturns')) {
          calls.push(
            runDomain<{ returns?: SellReturn[] }>('sellReturns', '/api/sell-returns', (data) => {
              if (Array.isArray(data.returns)) setSellReturns(reconcileDomain('sellReturns', data.returns));
            }, 'returns')
          );
        }
        if (targetDomains.includes('suppliers')) {
          calls.push(
            runDomain<{ suppliers?: Supplier[] }>('suppliers', '/api/suppliers', (data) => {
              if (Array.isArray(data.suppliers)) setSuppliers(reconcileDomain('suppliers', data.suppliers));
            }, 'suppliers')
          );
        }
        if (targetDomains.includes('purchases')) {
          calls.push(
            runDomain<{ purchases?: Purchase[] }>('purchases', '/api/purchases', (data) => {
              if (Array.isArray(data.purchases)) setPurchases(reconcileDomain('purchases', data.purchases));
            }, 'purchases')
          );
        }
        if (targetDomains.includes('purchaseReturns')) {
          calls.push(
            runDomain<{ returns?: PurchaseReturn[] }>('purchaseReturns', '/api/purchase-returns', (data) => {
              if (Array.isArray(data.returns)) setPurchaseReturns(reconcileDomain('purchaseReturns', data.returns));
            }, 'returns')
          );
        }
        if (targetDomains.includes('purchasePayments')) {
          calls.push(
            runDomain<{ payments?: PurchasePayment[] }>('purchasePayments', '/api/purchase-payments', (data) => {
              if (Array.isArray(data.payments)) setPurchasePayments(reconcileDomain('purchasePayments', data.payments));
            }, 'payments')
          );
        }
        if (targetDomains.includes('rojgarWorkers')) {
          calls.push(
            runDomain<{ workers?: RojgarWorker[] }>('rojgarWorkers', '/api/rojgar/workers', (data) => {
              if (Array.isArray(data.workers)) setRojgarWorkers(reconcileDomain('rojgarWorkers', data.workers));
            }, 'workers')
          );
        }
        if (targetDomains.includes('rojgarEntries')) {
          calls.push(
            runDomain<{ entries?: RojgarEntry[] }>('rojgarEntries', '/api/rojgar/entries', (data) => {
              if (Array.isArray(data.entries)) setRojgarEntries(reconcileDomain('rojgarEntries', data.entries));
            }, 'entries')
          );
        }
        if (targetDomains.includes('expenses')) {
          calls.push(
            runDomain<{ expenses?: Expense[] }>('expenses', '/api/expenses', (data) => {
              if (Array.isArray(data.expenses)) setExpenses(reconcileDomain('expenses', data.expenses));
            }, 'expenses')
          );
        }
        if (targetDomains.includes('expenseCategories')) {
          calls.push(
            runDomain<{ categories?: ExpenseCategory[] }>('expenseCategories', '/api/expense-categories', (data) => {
              if (Array.isArray(data.categories)) setExpenseCategories(reconcileDomain('expenseCategories', data.categories));
            }, 'categories')
          );
        }
        if (targetDomains.includes('recurringExpenses')) {
          calls.push(
            runDomain<{ recurringExpenses?: RecurringExpense[] }>('recurringExpenses', '/api/recurring-expenses', (data) => {
              if (Array.isArray(data.recurringExpenses)) setRecurringExpenses(reconcileDomain('recurringExpenses', data.recurringExpenses));
            }, 'recurringExpenses')
          );
        }
        if (targetDomains.includes('financialAccounts')) {
          calls.push(
            runDomain<{ accounts?: FinancialAccount[] }>('financialAccounts', '/api/financial-accounts', (data) => {
              if (Array.isArray(data.accounts)) setFinancialAccounts(reconcileDomain('financialAccounts', data.accounts));
            }, 'accounts')
          );
        }
        if (targetDomains.includes('cashBankTxns')) {
          calls.push(
            runDomain<{ transactions?: CashBankTransaction[] }>('cashBankTxns', '/api/cash-bank-transactions', (data) => {
              if (Array.isArray(data.transactions)) setCashBankTxns(reconcileDomain('cashBankTxns', data.transactions));
            }, 'transactions')
          );
        }
        if (targetDomains.includes('dailyClosings')) {
          calls.push(
            runDomain<{ dailyClosings?: DailyClosing[] }>('dailyClosings', '/api/daily-closings?summary=0', (data) => {
              if (Array.isArray(data.dailyClosings)) setDailyClosings(reconcileDomain('dailyClosings', data.dailyClosings));
            }, 'dailyClosings')
          );
        }
        if (targetDomains.includes('ledgerAccounts')) {
          calls.push(
            runDomain<{ ledgerAccounts?: LedgerAccount[] }>('ledgerAccounts', '/api/chart-of-accounts?includeBalances=0', (data) => {
              if (Array.isArray(data.ledgerAccounts)) setLedgerAccounts(reconcileDomain('ledgerAccounts', data.ledgerAccounts));
            }, 'ledgerAccounts')
          );
        }
        if (targetDomains.includes('journalEntries')) {
          calls.push(
            runDomain<{ journalEntries?: JournalEntry[] }>('journalEntries', '/api/journal-entries', (data) => {
              if (Array.isArray(data.journalEntries)) setJournalEntries(reconcileDomain('journalEntries', data.journalEntries));
            }, 'journalEntries')
          );
        }
        if (targetDomains.includes('accountNotes')) {
          calls.push(
            runDomain<{ accountNotes?: AccountNote[] }>('accountNotes', '/api/debit-credit-notes', (data) => {
              if (Array.isArray(data.accountNotes)) setAccountNotes(reconcileDomain('accountNotes', data.accountNotes));
            }, 'accountNotes')
          );
        }
        if (targetDomains.includes('pendingAdmins')) {
          calls.push(
            runDomain<{ requests?: PendingAdminRequest[] }>('pendingAdmins', '/api/users/pending-admins', (data) => {
              if (Array.isArray(data.requests)) {
                setPendingAdmins(
                  reconcileDomain(
                    'pendingAdmins',
                    data.requests.filter((r) => r.approvalStatus === 'pending')
                  )
                );
              }
            })
          );
        }

        await Promise.allSettled(calls);
        lastSyncAtRef.current = Date.now();
      } catch {
        // Handled per-call
      } finally {
        isSyncInFlightRef.current = inFlightDomainsRef.current.size > 0;
      }
    },
    [markDomainsSettled]
  );

  const fetchInvoiceDefaultBank = useCallback(async ({ force = false, maxAgeMs = 0 } = {}) => {
    if (!authUserRef.current?.id) return;
    const now = Date.now();
    if (!force && maxAgeMs > 0 && now - lastInvoiceBankSyncAtRef.current < maxAgeMs) {
      return;
    }
    const seq = ++invoiceBankSeqRef.current;
    try {
      const { res, data } = await apiFetch<{ success?: boolean; bankDetail?: A4BankDetail | null }>(
        '/api/billing/default-bank',
        { silent: true }
      );
      if (invoiceBankSeqRef.current !== seq) return;
      if (res.ok && data?.success) {
        lastInvoiceBankSyncAtRef.current = Date.now();
        setInvoiceDefaultBank(data.bankDetail || null);
      }
    } catch {
      // Keep last cached invoice bank detail on transient network errors
    }
  }, []);

  useEffect(() => {
    if (!authUser?.id) return;
    const initialDomains: MobileSyncDomain[] = [
      ...resolveSyncDomainsForTab(activeTabRef.current),
      'settings',
      'subscription',
      ...(isSuperAdminRole(authUser.role) ? (['pendingAdmins'] as MobileSyncDomain[]) : []),
    ];
    fetchAllData(false, { domains: initialDomains, force: true, includeSettings: true });
    fetchInvoiceDefaultBank({ force: true });

    const sub = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active') {
        fetchAllData(true, {
          domains: resolveSyncDomainsForTab(activeTabRef.current),
          force: false,
          includeSettings: false,
          maxAgeMs: 60000,
        });
        fetchInvoiceDefaultBank({ force: false, maxAgeMs: 60000 });
      }
    });

    return () => {
      sub.remove();
    };
  }, [authUser?.id, authUser?.role, fetchAllData, fetchInvoiceDefaultBank]);

  // Ensure direct programmatic tab switches still fetch any unsettled domains for the target tab
  useEffect(() => {
    if (!authUser?.id) return;
    fetchAllData(true, {
      domains: resolveSyncDomainsForTab(activeTab),
      force: false,
      includeSettings: false,
      maxAgeMs: 30000,
    });
    if (
      !settledDomains.has('financialAccounts') ||
      !isMobileDomainEligibleForSession('financialAccounts', authUser.role, subscriptionRef.current)
    ) {
      fetchInvoiceDefaultBank({ force: false, maxAgeMs: 30000 });
    }
  }, [activeTab, authUser?.id, fetchAllData, fetchInvoiceDefaultBank]);

  // Role guard on activeTab
  useEffect(() => {
    if (authUser && !isTabAllowedForRole(activeTab, authUser.role)) {
      setActiveTab(getDefaultTabForRole(authUser.role));
    }
  }, [authUser, activeTab]);

  const handleLogout = async () => {
    await clearAuthToken();
    await clearStoredTheme();
    isSyncInFlightRef.current = false;
    lastSyncAtRef.current = 0;
    lastSettingsSyncAtRef.current = 0;
    lastInvoiceBankSyncAtRef.current = 0;
    invoiceBankSeqRef.current = 0;
    lastServerLanguageRef.current = null;
    lastDomainSyncAtRef.current = {};
    inFlightDomainsRef.current.clear();
    pendingOptimisticOpsRef.current.clear();
    setSettledDomains(new Set());
    setInvoiceDefaultBank(null);
    setHasSavedToken(false);
    setAuthUser(null);
    setSubscription(null);
    subscriptionRef.current = null;
    setPendingUpgradeCount(0);
    setReadOnlyDismissed(false);
    setSubscriptionAlert(null);
    setClerkPendingInfo(null);
    setProducts([]);
    setInvoices([]);
    setCustomers([]);
    setKhataEntries([]);
    setSuppliers([]);
    setPurchases([]);
    setPurchaseReturns([]);
    setPurchasePayments([]);
    setRojgarWorkers([]);
    setRojgarEntries([]);
    setExpenses([]);
    setExpenseCategories([]);
    setRecurringExpenses([]);
    setSellReturns([]);
    setFinancialAccounts([]);
    setCashBankTxns([]);
    setDailyClosings([]);
    setLedgerAccounts([]);
    setJournalEntries([]);
    setAccountNotes([]);
    setSettings(DEFAULT_SETTINGS);
    setThemePrefs(getBrandDefaultTheme(), false);
    setReceiptInvoice(null);
    setPurchaseDocPreview(null);
    setPosEditingSale(null);
    setEditingPurchase(null);
    setPurchaseReturnTarget(null);
    setSupplierTarget(null);
    setRojgarWorkerTarget(null);
    setExpenseCategoryTarget(null);
    setCashBankBookTarget({ account: null, bookType: '' });
    setGeneralLedgerAccountCode('');
    if (clerkState?.isSignedIn) {
      await clerkState.signOut().catch(() => {});
    }
  };

  const handleToggleThemeMode = async () => {
    const prevMode = settings?.themeMode || 'light';
    const nextMode = isDark ? 'light' : 'dark';
    setSettings((prev) => ({ ...prev, themeMode: nextMode }));
    setThemePrefs({ themeMode: nextMode }, true);

    if (!canManageStaff(authUser?.role)) return;

    const revertTheme = (errMsg: string) => {
      setSettings((prev) => ({ ...prev, themeMode: prevMode }));
      setThemePrefs({ themeMode: prevMode }, true);
      showToast('error', errMsg);
    };

    try {
      const { res, data } = await apiFetch<{ success?: boolean; settings?: StoreSettings; message?: string }>(
        '/api/settings',
        {
          method: 'PUT',
          silent: true,
          body: JSON.stringify({ themeMode: nextMode }),
        }
      );
      if (res.ok && data?.success && data.settings) {
        setSettings(data.settings);
        lastSettingsSyncAtRef.current = Date.now();
      } else {
        revertTheme(data?.message ? t(data.message) : t('Failed to save settings'));
      }
    } catch {
      revertTheme(t('Failed to save settings'));
    }
  };

  const handleChangeLanguage = async (nextLang: AppLanguage) => {
    const prevLang = sanitizeLanguage(settings?.language || DEFAULT_LANGUAGE);
    const cleanLang = setLanguage(nextLang, { persistLocal: true, source: 'user' });
    setSettings((prev) => ({ ...prev, language: cleanLang }));

    if (!canManageStaff(authUser?.role)) return;

    const revertLanguage = (errMsg: string) => {
      setLanguage(prevLang, { persistLocal: true, source: 'user' });
      setSettings((prev) => ({ ...prev, language: prevLang }));
      showToast('error', errMsg);
    };

    try {
      const { res, data } = await apiFetch<{ success?: boolean; settings?: StoreSettings; message?: string }>(
        '/api/settings',
        {
          method: 'PUT',
          silent: true,
          body: JSON.stringify({ language: cleanLang }),
        }
      );
      if (res.ok && data?.success && data.settings) {
        lastServerLanguageRef.current = sanitizeLanguage(data.settings.language);
        setSettings(data.settings);
        lastSettingsSyncAtRef.current = Date.now();
      } else {
        revertLanguage(data?.message ? t(data.message) : t('Failed to save settings'));
      }
    } catch {
      revertLanguage(t('Failed to save settings'));
    }
  };

  const refreshOptimisticDomains = useCallback(
    (domains: MobileSyncDomain[]) => {
      fetchAllData(true, { domains, force: true, includeSettings: false });
      if (domains.includes('financialAccounts')) {
        fetchInvoiceDefaultBank({ force: true });
      }
    },
    [fetchAllData, fetchInvoiceDefaultBank]
  );

  const notifyOptimisticError = useCallback(
    (msg: string) => {
      showToast('error', msg ? t(msg) : t('Operation failed'));
    },
    [showToast, t]
  );

  const handleSelectTab = (tab: TabId) => {
    if (!authUser || !isTabAllowedForRole(tab, authUser.role)) return;
    if (tab === 'subscription' && !isSubscriptionUiVisibleForRole(authUser.role)) {
      const fallbackTab = getDefaultTabForRole(authUser.role);
      setActiveTab(fallbackTab);
      activeTabRef.current = fallbackTab;
      return;
    }
    if (tab !== 'add-sale') {
      setAddSaleContext({ editingSale: null });
    }
    if (tab !== 'purchase-entry') {
      setEditingPurchase(null);
    }
    if (tab !== 'purchase-return') {
      setPurchaseReturnTarget(null);
    }
    if (!['supplier-ledger', 'supplier-outstanding', 'supplier-payments', 'supplier-purchases'].includes(tab)) {
      setSupplierTarget(null);
    }
    if (tab !== 'expenses') {
      setExpenseCategoryTarget(null);
    }
    if (tab !== 'cash-bank-book') {
      setCashBankBookTarget({ account: null, bookType: '' });
    }
    if (tab !== 'general-ledger') {
      setGeneralLedgerAccountCode('');
    }
    setActiveTab(tab);
    activeTabRef.current = tab;
    fetchAllData(true, {
      domains: resolveSyncDomainsForTab(tab),
      force: false,
      includeSettings: false,
      maxAgeMs: 30000,
    });
    if (
      !settledDomains.has('financialAccounts') ||
      !isMobileDomainEligibleForSession('financialAccounts', authUser.role, subscription)
    ) {
      fetchInvoiceDefaultBank({ force: false, maxAgeMs: 30000 });
    }
  };

  const handleOpenGeneralLedger = (accountCode: string) => {
    if (!authUser || !isTabAllowedForRole('general-ledger', authUser.role)) return;
    setGeneralLedgerAccountCode(String(accountCode || '1010'));
    handleSelectTab('general-ledger');
  };

  const handleOpenSupplierTab = (
    tab: 'supplier-ledger' | 'supplier-outstanding' | 'supplier-payments' | 'supplier-purchases',
    supplierObj?: Supplier | null
  ) => {
    if (!authUser || !isTabAllowedForRole(tab, authUser.role)) return;
    setSupplierTarget(supplierObj || null);
    handleSelectTab(tab);
  };

  const isModuleUnlocked =
    !subscription ||
    subscription.isPlatformAdmin ||
    isTabUnlockedForSubscription(activeTab, subscription);
  const activeRequiredDomains = useMemo(() => {
    if (!authUser || !isModuleUnlocked) return [];
    return resolveSyncDomainsForTab(activeTab).filter((domain) =>
      isMobileDomainEligibleForSession(domain, authUser.role, subscription)
    );
  }, [authUser, activeTab, subscription, isModuleUnlocked]);

  const canReadFullFinancialAccounts = authUser
    ? isMobileDomainEligibleForSession('financialAccounts', authUser.role, subscription)
    : false;

  const effectiveInvoiceFinancialAccounts = useMemo(() => {
    if (canReadFullFinancialAccounts && settledDomains.has('financialAccounts')) {
      return financialAccounts;
    }
    if (invoiceDefaultBank) {
      return [
        {
          id: 'default-bank',
          accountType: 'BANK' as const,
          status: 'ACTIVE' as const,
          isDefault: true,
          openingBalance: 0,
          currentBalance: 0,
          ...invoiceDefaultBank,
        },
      ];
    }
    return financialAccounts;
  }, [canReadFullFinancialAccounts, settledDomains, financialAccounts, invoiceDefaultBank]);

  const defaultBankDetail = useMemo(
    () => resolveDefaultBankAccount(effectiveInvoiceFinancialAccounts),
    [effectiveInvoiceFinancialAccounts]
  );

  if (authChecking) {
    if (hasSavedToken === false && !clerkState?.isSignedIn) {
      return <MobileAuthScreenSkeleton />;
    }
    return <MobileAppShellSkeleton tab={activeTab} />;
  }

  if (!authUser) {
    return (
      <>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <LoginScreen
          clerkEnabled={clerkEnabled}
          clerkPendingInfo={clerkPendingInfo}
          onLoginSuccess={(user, _token, initialSub) => {
            setSettledDomains(
              initialSub ? new Set<MobileSyncDomain>(['subscription']) : new Set()
            );
            setAuthUser(user);
            if (initialSub) {
              setSubscription(initialSub);
              subscriptionRef.current = initialSub;
            }
            setReadOnlyDismissed(false);
            setSubscriptionAlert(null);
            setClerkPendingInfo(null);
            setActiveTab(getDefaultTabForRole(user.role));
          }}
          onClerkSignOut={async () => {
            if (clerkState?.isSignedIn) {
              await clerkState.signOut().catch(() => {});
            }
            setClerkPendingInfo(null);
          }}
          onCheckClerkApproval={syncClerkSession}
        />
      </>
    );
  }

  useEffect(() => {
    if (authUser && activeTab === 'subscription' && !isSubscriptionUiVisibleForRole(authUser.role)) {
      const fallbackTab = getDefaultTabForRole(authUser.role);
      setActiveTab(fallbackTab);
      activeTabRef.current = fallbackTab;
    }
  }, [authUser, activeTab]);

  const isTabWaitingForData =
    Boolean(authUser) &&
    activeTab !== 'subscription' &&
    activeTab !== 'staff' &&
    isModuleUnlocked &&
    activeRequiredDomains.some((d) => !settledDomains.has(d));
  const lockedPlanTier = !isModuleUnlocked ? getRequiredPlanForTab(activeTab) : null;
  const lockedPlanDef = lockedPlanTier ? getPlanDefinition(lockedPlanTier) : null;
  const canOpenSubscriptionTab = Boolean(
    authUser &&
      isTabAllowedForRole('subscription', authUser.role) &&
      isSubscriptionUiVisibleForRole(authUser.role)
  );
  const showExpiredLockModal =
    Boolean(subscription?.isExpired) &&
    !subscription?.isPlatformAdmin &&
    !readOnlyDismissed &&
    activeTab !== 'subscription';

  return (
    <OptimisticProvider
      domainsRef={optimisticDomainsRef}
      settersRef={optimisticSettersRef}
      refreshDomains={refreshOptimisticDomains}
      notifyError={notifyOptimisticError}
      pendingOpsRef={pendingOptimisticOpsRef}
    >
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <AppLayout
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        authUser={authUser}
        settings={settings}
        subscription={subscription}
        pendingAdminCount={canManageStaff(authUser.role) ? pendingAdmins.length : 0}
        pendingUpgradeCount={isSuperAdminRole(authUser.role) ? pendingUpgradeCount : 0}
        onChangeLanguage={handleChangeLanguage}
        onToggleThemeMode={handleToggleThemeMode}
        onLogout={handleLogout}
        loading={isTabWaitingForData}
      >
        {toast ? (
          <ResponsiveContainer style={{ paddingHorizontal: 12, paddingTop: 8 }}>
            <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
          </ResponsiveContainer>
        ) : null}

        {activeTab === 'subscription' && canOpenSubscriptionTab && (
          <SubscriptionScreen
            authUser={authUser}
            subscription={subscription}
            onSubscriptionChanged={(nextSub, nextPending) => {
              if (nextSub) {
                setSubscription(nextSub);
                subscriptionRef.current = nextSub;
                if (!nextSub.isExpired) setReadOnlyDismissed(false);
              }
              if (typeof nextPending === 'number') {
                setPendingUpgradeCount(nextPending);
              }
            }}
            onNavigateTab={handleSelectTab}
            onShowToast={showToast}
          />
        )}

        {activeTab !== 'subscription' && !isModuleUnlocked && lockedPlanDef && (
          <ResponsiveContainer maxWidth={560} style={{ padding: 14 }}>
            <Card style={{ gap: 10 }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: tokens.text }}>
                {t('Unlock with {{name}}', { name: t(lockedPlanDef.name) })}
              </Text>
              <Text style={{ fontSize: 12.5, color: tokens.textMuted }}>
                {t('Your current plan is {{plan}}. Upgrade to {{target}} to access this module.', {
                  plan: t(subscription?.planName || 'Base Plan'),
                  target: t(lockedPlanDef.name),
                })}
              </Text>
              {SHOW_STORE_PLAN_PAGE && (
                <Text style={{ fontSize: 12, color: tokens.textSecondary, fontWeight: '600' }}>
                  {lockedPlanDef.durations
                    .map((d) =>
                      `${d.months === 12 ? t('1 Yr') : t('{{count}} Mo', { count: d.months })}: ${formatInrAmount(d.priceInr)}`
                    )
                    .join(' • ')}
                </Text>
              )}
              {canOpenSubscriptionTab ? (
                <ThemedButton
                  title="View Plans & Request Upgrade"
                  icon="card-outline"
                  onPress={() => handleSelectTab('subscription')}
                />
              ) : SHOW_STORE_PLAN_PAGE ? (
                <Text style={{ fontSize: 12, color: tokens.amberText, fontWeight: '600' }}>
                  {t('Ask your Store Admin to upgrade to {{name}}.', { name: t(lockedPlanDef.name) })}
                </Text>
              ) : null}
              <ThemedButton
                title="Back to Home"
                variant="secondary"
                onPress={() => handleSelectTab(getDefaultTabForRole(authUser.role))}
              />
            </Card>
          </ResponsiveContainer>
        )}

        {activeTab !== 'subscription' && isModuleUnlocked && (
          <>

        {activeTab === 'pos' && (
          <POSScreen
            products={products}
            customers={customers}
            userRole={authUser?.role}
            editingSale={posEditingSale}
            onClearEdit={() => setPosEditingSale(null)}
            onShowToast={showToast}
            onOpenReceipt={(invOrUpdater) => setReceiptInvoice(invOrUpdater)}
            onRefreshProducts={() => fetchAllData(true)}
            onRefreshCustomers={() => fetchAllData(true)}
            onInvoiceCreated={(savedInvoice, isEdit, soldItems, newCustomer) => {
              if (newCustomer) {
                setCustomers((prev) => [newCustomer, ...prev]);
                return;
              }
              if (savedInvoice) {
                setInvoices((prev) =>
                  isEdit
                    ? applyOptimisticInvoiceUpdate(prev, savedInvoice)
                    : applyOptimisticInvoiceCreate(prev, savedInvoice)
                );
                if (!isEdit) {
                  setProducts((prev) => applyOptimisticStockDeduction(prev, soldItems));
                }
                setReceiptInvoice(savedInvoice);
                fetchAllData(true);
              }
            }}
          />
        )}

        {activeTab === 'all-sales' && (
          <InvoicesScreen
            invoices={invoices}
            products={products}
            customers={customers}
            userRole={authUser?.role}
            onViewInvoice={(inv) => setReceiptInvoice(inv)}
            onEditInPOS={(inv) => {
              setPosEditingSale(inv);
              setActiveTab('pos');
            }}
            onEditSale={(inv) => {
              setAddSaleContext({
                editingSale: inv,
              });
              setActiveTab('add-sale');
            }}
            onReturnInvoice={(inv) => {
              setSellReturnInvoice(inv);
              setActiveTab('sell-return');
            }}
            onAddSale={() => {
              setAddSaleContext({
                editingSale: null,
              });
              setActiveTab('add-sale');
            }}
            onInvoiceUpdated={(updated) => {
              setInvoices((prev) => applyOptimisticInvoiceUpdate(prev, updated));
              fetchAllData(true);
            }}
            onInvoiceDeleted={(id) => {
              setInvoices((prev) => prev.filter((i) => i.id !== id));
              fetchAllData(true);
            }}
            onRefresh={() => fetchAllData(false)}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'add-sale' && (
          <AddSaleScreen
            products={products}
            customers={customers}
            userRole={authUser?.role}
            context={addSaleContext}
            onShowToast={showToast}
            onOpenReceipt={(invOrUpdater) => setReceiptInvoice(invOrUpdater)}
            onClearContext={() =>
              setAddSaleContext({ editingSale: null })
            }
            onNavigateTab={handleSelectTab}
            onCustomerCreated={(cust) => setCustomers((prev) => [cust, ...prev])}
            onCancel={() => handleSelectTab('all-sales')}
            onSuccess={({ invoice, isEdit, items }) => {
              if (invoice) {
                setInvoices((prev) =>
                  isEdit
                    ? applyOptimisticInvoiceUpdate(prev, invoice)
                    : applyOptimisticInvoiceCreate(prev, invoice)
                );
                if (!isEdit) {
                  setProducts((prev) => applyOptimisticStockDeduction(prev, items));
                }
                setReceiptInvoice(invoice);
                fetchAllData(true);
                handleSelectTab('all-sales');
              }
            }}
          />
        )}

        {activeTab === 'sell-return' && (
          <SellReturnScreen
            invoices={invoices}
            products={products}
            customers={customers}
            initialInvoice={sellReturnInvoice}
            onClearInitialInvoice={() => setSellReturnInvoice(null)}
            onShowToast={showToast}
            onPreviewReturn={(docOrUpdater) => setReceiptInvoice(docOrUpdater)}
            onRefreshData={() => fetchAllData(true)}
            onReturnCreated={(docOrUpdater) => setReceiptInvoice(docOrUpdater)}
          />
        )}

        {activeTab === 'purchase-entry' && (
          <PurchaseEntryScreen
            products={products}
            suppliers={suppliers}
            financialAccounts={effectiveInvoiceFinancialAccounts}
            settings={settings}
            editingPurchase={editingPurchase}
            onClearEdit={() => setEditingPurchase(null)}
            onOpenPurchaseDoc={setPurchaseDocPreview}
            onShowToast={showToast}
            onSuccess={(_pur, isEdit) => {
              if (isEdit) setActiveTab('purchase-invoices');
            }}
          />
        )}

        {activeTab === 'purchase-invoices' && (
          <PurchaseInvoicesScreen
            purchases={purchases}
            financialAccounts={effectiveInvoiceFinancialAccounts}
            onRefresh={() => fetchAllData(false)}
            onAddPurchase={
              isTabAllowedForRole('purchase-entry', authUser.role)
                ? () => {
                    setEditingPurchase(null);
                    setActiveTab('purchase-entry');
                  }
                : undefined
            }
            onEditPurchase={
              isTabAllowedForRole('purchase-entry', authUser.role)
                ? (pur) => {
                    setEditingPurchase(pur);
                    setActiveTab('purchase-entry');
                  }
                : undefined
            }
            onReturnPurchase={
              isTabAllowedForRole('purchase-return', authUser.role)
                ? (pur) => {
                    setPurchaseReturnTarget(pur);
                    setActiveTab('purchase-return');
                  }
                : undefined
            }
            onViewPurchaseDoc={(doc) => setPurchaseDocPreview(doc)}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'purchase-return' && (
          <PurchaseReturnScreen
            purchases={purchases}
            purchaseReturns={purchaseReturns}
            products={products}
            suppliers={suppliers}
            initialPurchase={purchaseReturnTarget}
            onClearInitialPurchase={() => setPurchaseReturnTarget(null)}
            onRefreshData={() => fetchAllData(true)}
            onPreviewDoc={setPurchaseDocPreview}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'purchase-payment' && (
          <PurchasePaymentScreen
            suppliers={suppliers}
            purchases={purchases}
            purchasePayments={purchasePayments}
            financialAccounts={effectiveInvoiceFinancialAccounts}
            onRefresh={() => fetchAllData(false)}
            onViewDoc={(doc) => setPurchaseDocPreview(doc)}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'purchase-history' && (
          <PurchaseHistoryScreen
            purchases={purchases}
            purchaseReturns={purchaseReturns}
            purchasePayments={purchasePayments}
            suppliers={suppliers}
            products={products}
            settings={settings}
            onRefresh={() => fetchAllData(false)}
            onViewDoc={(doc) => setPurchaseDocPreview(doc)}
          />
        )}

        {activeTab === 'suppliers' && (
          <SupplierDirectoryScreen
            suppliers={suppliers}
            purchases={purchases}
            onRefresh={() => fetchAllData(false)}
            onOpenLedger={(sup) => handleOpenSupplierTab('supplier-ledger', sup)}
            onOpenOutstanding={(sup) => handleOpenSupplierTab('supplier-outstanding', sup)}
            onOpenPayments={(sup) => handleOpenSupplierTab('supplier-payments', sup)}
            onOpenPurchases={(sup) => handleOpenSupplierTab('supplier-purchases', sup)}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'supplier-ledger' && (
          <SupplierLedgerScreen
            suppliers={suppliers}
            financialAccounts={effectiveInvoiceFinancialAccounts}
            initialSupplier={supplierTarget}
            onClearInitialSupplier={() => setSupplierTarget(null)}
            onRefresh={() => fetchAllData(false)}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'supplier-outstanding' && (
          <SupplierOutstandingScreen
            suppliers={suppliers}
            purchases={purchases}
            financialAccounts={effectiveInvoiceFinancialAccounts}
            initialSupplier={supplierTarget}
            onClearInitialSupplier={() => setSupplierTarget(null)}
            onOpenLedger={(sup) => handleOpenSupplierTab('supplier-ledger', sup)}
            onRefresh={() => fetchAllData(false)}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'supplier-payments' && (
          <SupplierPaymentHistoryScreen
            suppliers={suppliers}
            purchases={purchases}
            purchasePayments={purchasePayments}
            financialAccounts={effectiveInvoiceFinancialAccounts}
            initialSupplier={supplierTarget}
            onClearInitialSupplier={() => setSupplierTarget(null)}
            onPreviewDoc={setPurchaseDocPreview}
            onRefresh={() => fetchAllData(false)}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'supplier-purchases' && (
          <SupplierPurchaseHistoryScreen
            suppliers={suppliers}
            purchases={purchases}
            purchaseReturns={purchaseReturns}
            initialSupplier={supplierTarget}
            onClearInitialSupplier={() => setSupplierTarget(null)}
            onSelectPurchaseDoc={(doc) => setPurchaseDocPreview(doc)}
            onAddPurchase={
              isTabAllowedForRole('purchase-entry', authUser.role)
                ? () => {
                    setEditingPurchase(null);
                    setActiveTab('purchase-entry');
                  }
                : undefined
            }
            onEditPurchase={
              isTabAllowedForRole('purchase-entry', authUser.role)
                ? (pur) => {
                    setEditingPurchase(pur);
                    setActiveTab('purchase-entry');
                  }
                : undefined
            }
            onReturnPurchase={
              isTabAllowedForRole('purchase-return', authUser.role)
                ? (pur) => {
                    setPurchaseReturnTarget(pur);
                    setActiveTab('purchase-return');
                  }
                : undefined
            }
            onRefresh={() => fetchAllData(false)}
          />
        )}

        {activeTab === 'rojgar' && (
          <RojgarWorkersScreen
            workers={rojgarWorkers}
            entries={rojgarEntries}
            settings={settings}
            financialAccounts={effectiveInvoiceFinancialAccounts}
            onRefresh={() =>
              fetchAllData(false, {
                domains: ['rojgarWorkers', 'rojgarEntries', 'expenses', 'expenseCategories'],
              })
            }
            onOpenLedger={(w) => {
              setRojgarWorkerTarget(w);
              setActiveTab('rojgar-ledger');
            }}
            onOpenPayroll={() => setActiveTab('rojgar-payroll')}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'rojgar-ledger' && (
          <RojgarLedgerScreen
            workers={rojgarWorkers}
            entries={rojgarEntries}
            settings={settings}
            financialAccounts={effectiveInvoiceFinancialAccounts}
            initialWorker={rojgarWorkerTarget}
            onClearInitialWorker={() => setRojgarWorkerTarget(null)}
            onRefresh={() =>
              fetchAllData(false, {
                domains: ['rojgarWorkers', 'rojgarEntries', 'expenses', 'expenseCategories'],
              })
            }
            onShowToast={showToast}
          />
        )}

        {activeTab === 'rojgar-payroll' && (
          <RojgarPayrollScreen
            workers={rojgarWorkers}
            entries={rojgarEntries}
            financialAccounts={effectiveInvoiceFinancialAccounts}
            onRefresh={() =>
              fetchAllData(false, {
                domains: ['rojgarWorkers', 'rojgarEntries', 'expenses', 'expenseCategories'],
              })
            }
            onOpenLedger={(w) => {
              setRojgarWorkerTarget(w);
              setActiveTab('rojgar-ledger');
            }}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'expenses' && (
          <ExpenseEntryScreen
            expenses={expenses}
            categories={expenseCategories}
            suppliers={suppliers}
            financialAccounts={financialAccounts}
            initialCategory={expenseCategoryTarget}
            onClearInitialCategory={() => setExpenseCategoryTarget(null)}
            onRefresh={() => fetchAllData(false)}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'expense-categories' && (
          <ExpenseCategoriesScreen
            expenses={expenses}
            categories={expenseCategories}
            onRefresh={() => fetchAllData(false)}
            onOpenCategoryExpenses={(cat) => {
              setExpenseCategoryTarget(cat);
              setActiveTab('expenses');
            }}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'expense-period' && (
          <ExpenseDailyMonthlyScreen
            expenses={expenses}
            categories={expenseCategories}
            suppliers={suppliers}
            financialAccounts={financialAccounts}
            onRefresh={() => fetchAllData(false)}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'recurring-expenses' && (
          <RecurringExpensesScreen
            recurringExpenses={recurringExpenses}
            categories={expenseCategories}
            onRefresh={() => fetchAllData(false)}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'expense-reports' && (
          <ExpenseReportsScreen
            expenses={expenses}
            categories={expenseCategories}
            recurringExpenses={recurringExpenses}
            onRefresh={() => fetchAllData(false)}
          />
        )}

        {activeTab === 'cash-transactions' && (
          <CashInOutScreen
            accounts={financialAccounts}
            cashBankTxns={cashBankTxns}
            invoices={invoices}
            sellReturns={sellReturns}
            purchasePayments={purchasePayments}
            purchaseReturns={purchaseReturns}
            expenses={expenses}
            khataEntries={khataEntries}
            onRefresh={() => fetchAllData(false)}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'bank-accounts' && (
          <BankAccountsScreen
            accounts={financialAccounts}
            cashBankTxns={cashBankTxns}
            invoices={invoices}
            sellReturns={sellReturns}
            purchasePayments={purchasePayments}
            purchaseReturns={purchaseReturns}
            expenses={expenses}
            khataEntries={khataEntries}
            onRefresh={async () => {
              await Promise.all([
                fetchAllData(false),
                fetchInvoiceDefaultBank({ force: true }),
              ]);
            }}
            onOpenBankBook={(acc) => {
              setCashBankBookTarget({ account: acc, bookType: 'BANK' });
              setActiveTab('cash-bank-book');
            }}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'upi-accounts' && (
          <UpiAccountsScreen
            accounts={financialAccounts}
            cashBankTxns={cashBankTxns}
            invoices={invoices}
            sellReturns={sellReturns}
            purchasePayments={purchasePayments}
            purchaseReturns={purchaseReturns}
            expenses={expenses}
            khataEntries={khataEntries}
            onRefresh={() => fetchAllData(false)}
            onOpenUpiBook={(acc) => {
              setCashBankBookTarget({ account: acc, bookType: 'UPI' });
              setActiveTab('cash-bank-book');
            }}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'bank-transfers' && (
          <BankTransfersScreen
            accounts={financialAccounts}
            cashBankTxns={cashBankTxns}
            invoices={invoices}
            sellReturns={sellReturns}
            purchasePayments={purchasePayments}
            purchaseReturns={purchaseReturns}
            expenses={expenses}
            khataEntries={khataEntries}
            onRefresh={() => fetchAllData(false)}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'cash-bank-book' && (
          <CashBankBookScreen
            accounts={financialAccounts}
            cashBankTxns={cashBankTxns}
            invoices={invoices}
            sellReturns={sellReturns}
            purchasePayments={purchasePayments}
            purchaseReturns={purchaseReturns}
            expenses={expenses}
            khataEntries={khataEntries}
            initialAccount={cashBankBookTarget.account}
            initialBookType={cashBankBookTarget.bookType}
            onClearInitialTarget={() => setCashBankBookTarget({ account: null, bookType: '' })}
            onRefresh={() => fetchAllData(false)}
          />
        )}

        {activeTab === 'daily-closing' && (
          <DailyClosingScreen
            accounts={financialAccounts}
            cashBankTxns={cashBankTxns}
            dailyClosings={dailyClosings}
            invoices={invoices}
            sellReturns={sellReturns}
            purchasePayments={purchasePayments}
            purchaseReturns={purchaseReturns}
            expenses={expenses}
            khataEntries={khataEntries}
            onRefresh={() => fetchAllData(false)}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'chart-of-accounts' && (
          <ChartOfAccountsScreen
            ledgerAccounts={ledgerAccounts}
            journalEntries={journalEntries}
            accountNotes={accountNotes}
            financialAccounts={financialAccounts}
            cashBankTxns={cashBankTxns}
            invoices={invoices}
            sellReturns={sellReturns}
            purchases={purchases}
            purchaseReturns={purchaseReturns}
            purchasePayments={purchasePayments}
            expenses={expenses}
            khataEntries={khataEntries}
            onOpenGeneralLedger={handleOpenGeneralLedger}
            onRefresh={() => fetchAllData(false)}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'journal-entries' && (
          <JournalEntriesScreen
            ledgerAccounts={ledgerAccounts}
            journalEntries={journalEntries}
            onRefresh={() => fetchAllData(false)}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'general-ledger' && (
          <GeneralLedgerScreen
            ledgerAccounts={ledgerAccounts}
            journalEntries={journalEntries}
            accountNotes={accountNotes}
            financialAccounts={financialAccounts}
            cashBankTxns={cashBankTxns}
            invoices={invoices}
            sellReturns={sellReturns}
            purchases={purchases}
            purchaseReturns={purchaseReturns}
            purchasePayments={purchasePayments}
            expenses={expenses}
            khataEntries={khataEntries}
            initialAccountCode={generalLedgerAccountCode}
            onClearInitialAccountCode={() => setGeneralLedgerAccountCode('')}
            onRefresh={() => fetchAllData(false)}
          />
        )}

        {activeTab === 'trial-balance' && (
          <TrialBalanceScreen
            ledgerAccounts={ledgerAccounts}
            journalEntries={journalEntries}
            accountNotes={accountNotes}
            financialAccounts={financialAccounts}
            cashBankTxns={cashBankTxns}
            invoices={invoices}
            sellReturns={sellReturns}
            purchases={purchases}
            purchaseReturns={purchaseReturns}
            purchasePayments={purchasePayments}
            expenses={expenses}
            khataEntries={khataEntries}
            onOpenGeneralLedger={handleOpenGeneralLedger}
            onRefresh={() => fetchAllData(false)}
          />
        )}

        {activeTab === 'profit-and-loss' && (
          <ProfitAndLossScreen
            ledgerAccounts={ledgerAccounts}
            journalEntries={journalEntries}
            accountNotes={accountNotes}
            financialAccounts={financialAccounts}
            cashBankTxns={cashBankTxns}
            invoices={invoices}
            sellReturns={sellReturns}
            purchases={purchases}
            purchaseReturns={purchaseReturns}
            purchasePayments={purchasePayments}
            expenses={expenses}
            khataEntries={khataEntries}
            onOpenGeneralLedger={handleOpenGeneralLedger}
            onRefresh={() => fetchAllData(false)}
          />
        )}

        {activeTab === 'balance-sheet' && (
          <BalanceSheetScreen
            ledgerAccounts={ledgerAccounts}
            journalEntries={journalEntries}
            accountNotes={accountNotes}
            financialAccounts={financialAccounts}
            cashBankTxns={cashBankTxns}
            invoices={invoices}
            sellReturns={sellReturns}
            purchases={purchases}
            purchaseReturns={purchaseReturns}
            purchasePayments={purchasePayments}
            expenses={expenses}
            khataEntries={khataEntries}
            onOpenGeneralLedger={handleOpenGeneralLedger}
            onRefresh={() => fetchAllData(false)}
          />
        )}

        {activeTab === 'debit-credit-notes' && (
          <DebitCreditNotesScreen
            accountNotes={accountNotes}
            customers={customers}
            suppliers={suppliers}
            onRefresh={() => fetchAllData(false)}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'inventory' && (
          <InventoryScreen
            products={products}
            settings={settings}
            canPrintBarcode={isModuleUnlockedForSubscription('barcodePrint', subscription)}
            onRequestUpgrade={canOpenSubscriptionTab ? () => handleSelectTab('subscription') : undefined}
            onRefresh={() => fetchAllData(false)}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'khata' && (
          <KhataScreen
            customers={customers}
            invoices={invoices}
            financialAccounts={effectiveInvoiceFinancialAccounts}
            settings={settings}
            onRefresh={() => fetchAllData(false)}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'dashboard' && (
          <DashboardScreen
            products={products}
            invoices={invoices}
            customers={customers}
            suppliers={suppliers}
            purchases={purchases}
            purchaseReturns={purchaseReturns}
            purchasePayments={purchasePayments}
            expenses={expenses}
            rojgarWorkers={rojgarWorkers}
            rojgarEntries={rojgarEntries}
            financialAccounts={financialAccounts}
            cashBankTxns={cashBankTxns}
            sellReturns={sellReturns}
            khataEntries={khataEntries}
            onRefresh={() => fetchAllData(false)}
            onNavigateTab={handleSelectTab}
            onOpenSupplierLedger={(sup) => handleOpenSupplierTab('supplier-ledger', sup)}
            onViewInvoice={(inv) => setReceiptInvoice(inv)}
          />
        )}

        {activeTab === 'reports' && (
          <ReportsScreen
            products={products}
            invoices={invoices}
            sellReturns={sellReturns}
            purchases={purchases}
            purchaseReturns={purchaseReturns}
            customers={customers}
            settings={settings}
            onRefresh={() => fetchAllData(false)}
            onViewInvoice={(inv) => setReceiptInvoice(inv)}
            onViewPurchaseDoc={(doc) => setPurchaseDocPreview(doc)}
            onNavigateTab={handleSelectTab}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'staff' && (
          <StaffScreen
            authUser={authUser}
            pendingAdmins={pendingAdmins}
            subscription={subscription}
            onOpenSubscription={canOpenSubscriptionTab ? () => handleSelectTab('subscription') : undefined}
            onRefreshPending={() => fetchAllData(true)}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsScreen
            settings={settings}
            subscription={subscription}
            defaultBankDetail={defaultBankDetail}
            onOpenBankAccounts={
              isTabAllowedForRole('bank-accounts', authUser.role) &&
              isModuleUnlockedForSubscription('cashBank', subscription)
                ? () => handleSelectTab('bank-accounts')
                : undefined
            }
            onOpenSubscription={
              canOpenSubscriptionTab
                ? () => handleSelectTab('subscription')
                : undefined
            }
            onSettingsUpdated={(next) => {
              setSettings(next);
              if (next?.language) {
                lastServerLanguageRef.current = sanitizeLanguage(next.language);
              }
              lastSettingsSyncAtRef.current = Date.now();
            }}
            onServerUrlUpdated={async () => {
              await onReloadAuthConfig();
              await Promise.all([
                fetchAllData(false, { allDomains: true, force: true, includeSettings: true }),
                fetchInvoiceDefaultBank({ force: true }),
              ]);
            }}
            onShowToast={showToast}
          />
        )}
          </>
        )}
      </AppLayout>

      {/* Trial / Subscription Expired Lock Modal */}
      <Modal
        visible={showExpiredLockModal}
        transparent
        animationType="fade"
        onRequestClose={() => setReadOnlyDismissed(true)}
      >
        <View style={styles.lockOverlay}>
          <View style={[styles.lockCard, { backgroundColor: tokens.card, borderColor: tokens.border }]}>
            <Text style={{ fontSize: 17, fontWeight: '800', color: tokens.roseText }}>
              {subscription?.isTrial
                ? t('{{days}}-Day Free Trial Expired', { days: TRIAL_DAYS })
                : t('Subscription Expired')}
            </Text>
            <Text style={{ fontSize: 12.5, color: tokens.textSecondary, lineHeight: 18 }}>
              {canOpenSubscriptionTab
                ? t('Editing and new billing are locked. Upgrade to Base, Standard, or Enterprise to continue.')
                : t('Store subscription has expired. Ask your Store Admin to activate a paid plan.')}
            </Text>
            <View style={{ gap: 6, paddingTop: 2 }}>
              {canOpenSubscriptionTab ? (
                <ThemedButton
                  title="Choose Plan & Upgrade"
                  onPress={() => handleSelectTab('subscription')}
                />
              ) : (
                <ThemedButton title="Sign Out" variant="danger" onPress={handleLogout} />
              )}
              <ThemedButton
                title="View Historical Data (Read-Only)"
                variant="secondary"
                onPress={() => setReadOnlyDismissed(true)}
              />
            </View>
          </View>
        </View>
      </Modal>

      {/* API Subscription / Limit Guard Modal */}
      <Modal
        visible={Boolean(subscriptionAlert)}
        transparent
        animationType="fade"
        onRequestClose={() => setSubscriptionAlert(null)}
      >
        <View style={styles.lockOverlay}>
          <View style={[styles.lockCard, { backgroundColor: tokens.card, borderColor: tokens.border }]}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: tokens.roseText }}>
              {t(subscriptionAlert?.title || 'Subscription Required')}
            </Text>
            <Text style={{ fontSize: 12.5, color: tokens.textSecondary, lineHeight: 18 }}>
              {subscriptionAlert?.message ? t(subscriptionAlert.message) : ''}
            </Text>
            <View style={{ gap: 8 }}>
              {canOpenSubscriptionTab && (
                <ThemedButton
                  title="View Plans & Upgrade"
                  onPress={() => {
                    setSubscriptionAlert(null);
                    handleSelectTab('subscription');
                  }}
                />
              )}
              <ThemedButton
                title="Close"
                variant="secondary"
                onPress={() => setSubscriptionAlert(null)}
              />
            </View>
          </View>
        </View>
      </Modal>

      <ThermalReceiptModal
        visible={Boolean(receiptInvoice)}
        invoice={receiptInvoice}
        settings={settings}
        financialAccounts={effectiveInvoiceFinancialAccounts}
        products={products}
        onClose={() => setReceiptInvoice(null)}
      />

      <PurchaseDocumentModal
        visible={Boolean(purchaseDocPreview)}
        docData={purchaseDocPreview}
        settings={settings}
        onClose={() => setPurchaseDocPreview(null)}
      />
    </OptimisticProvider>
  );
}

function RootBootstrap() {
  const [configLoaded, setConfigLoaded] = useState(false);
  const [hasSavedToken, setHasSavedToken] = useState<boolean | null>(null);
  const [publishableKey, setPublishableKey] = useState(
    process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY || ''
  );

  useEffect(() => {
    let cancelled = false;
    getAuthToken().then((tok) => {
      if (!cancelled) setHasSavedToken(Boolean(tok));
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const loadAuthConfig = useCallback(async () => {
    await initApiBaseUrl();
    try {
      const { res, data } = await apiFetch<{
        clerkEnabled?: boolean;
        publishableKey?: string;
      }>('/api/auth/config', { silent: true, timeoutMs: 5000 });
      if (res.ok && data) {
        setPublishableKey(
          data.publishableKey || process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY || ''
        );
      }
    } catch {
      // Backend might not be reachable yet; user can configure API URL on Login screen
    } finally {
      setConfigLoaded(true);
    }
  }, []);

  useEffect(() => {
    loadAuthConfig();
  }, [loadAuthConfig]);

  // Automatically check & fetch OTA updates on native launch if enabled
  useEffect(() => {
    if (__DEV__ || Platform.OS === 'web') return;
    let cancelled = false;
    (async () => {
      try {
        if (!Updates.isEnabled) return;
        const update = await Updates.checkForUpdateAsync();
        if (!cancelled && update.isAvailable) {
          const res = await Updates.fetchUpdateAsync();
          if (!cancelled && res.isNew) {
            await Updates.reloadAsync();
          }
        }
      } catch {
        // Non-fatal: offline or update check skipped cleanly
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!configLoaded) {
    if (hasSavedToken === false) {
      return <MobileAuthScreenSkeleton />;
    }
    return <MobileAppShellSkeleton />;
  }

  if (publishableKey) {
    return (
      <ClerkProvider publishableKey={publishableKey} tokenCache={tokenCache}>
        <ClerkAppBridge clerkEnabled={true} onReloadAuthConfig={loadAuthConfig} />
      </ClerkProvider>
    );
  }

  return (
    <AppContent
      clerkEnabled={false}
      clerkState={null}
      onReloadAuthConfig={loadAuthConfig}
    />
  );
}

export default function App() {
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const styleId = 'dailybikri-hide-scrollbars';
    if (document.getElementById(styleId)) return;
    const style = document.createElement('style');
    style.id = styleId;
    style.textContent = `
      html, body, * {
        -ms-overflow-style: none;
        scrollbar-width: none;
      }
      *::-webkit-scrollbar,
      ::-webkit-scrollbar {
        width: 0 !important;
        height: 0 !important;
        display: none !important;
      }
    `;
    document.head.appendChild(style);
  }, []);

  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <LanguageProvider>
          <LoadingProvider>
            <RootBootstrap />
          </LoadingProvider>
        </LanguageProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  lockOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  lockCard: {
    width: '100%',
    maxWidth: 440,
    borderRadius: 16,
    borderWidth: 1,
    padding: 18,
    gap: 12,
  },
});
