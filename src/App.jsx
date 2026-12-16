import React, { useState, useEffect, useRef, useMemo, useCallback, lazy, Suspense } from 'react';
import { toast } from 'react-toastify';
const AppWithClerk = lazy(() => import('./AppWithClerk.jsx'));
const AppLayout = lazy(() => import('./components/AppLayout'));
const POSScreen = lazy(() => import('./components/POSScreen'));
const AddSaleScreen = lazy(() => import('./components/AddSaleScreen'));
const SellReturnScreen = lazy(() => import('./components/SellReturnScreen'));
const PurchaseEntryScreen = lazy(() => import('./components/PurchaseEntryScreen'));
const PurchaseInvoicesScreen = lazy(() => import('./components/PurchaseInvoicesScreen'));
const PurchaseReturnScreen = lazy(() => import('./components/PurchaseReturnScreen'));
const PurchasePaymentScreen = lazy(() => import('./components/PurchasePaymentScreen'));
const PurchaseHistoryScreen = lazy(() => import('./components/PurchaseHistoryScreen'));
const PurchaseDocumentModal = lazy(() => import('./components/PurchaseDocumentModal'));
const SupplierDirectoryScreen = lazy(() => import('./components/SupplierDirectoryScreen'));
const SupplierLedgerScreen = lazy(() => import('./components/SupplierLedgerScreen'));
const SupplierOutstandingScreen = lazy(() => import('./components/SupplierOutstandingScreen'));
const SupplierPaymentHistoryScreen = lazy(() => import('./components/SupplierPaymentHistoryScreen'));
const SupplierPurchaseHistoryScreen = lazy(() => import('./components/SupplierPurchaseHistoryScreen'));
const RojgarWorkersScreen = lazy(() => import('./components/RojgarWorkersScreen'));
const RojgarLedgerScreen = lazy(() => import('./components/RojgarLedgerScreen'));
const RojgarPayrollScreen = lazy(() => import('./components/RojgarPayrollScreen'));
const ExpenseEntryScreen = lazy(() => import('./components/ExpenseEntryScreen'));
const ExpenseCategoriesScreen = lazy(() => import('./components/ExpenseCategoriesScreen'));
const ExpenseDailyMonthlyScreen = lazy(() => import('./components/ExpenseDailyMonthlyScreen'));
const RecurringExpensesScreen = lazy(() => import('./components/RecurringExpensesScreen'));
const ExpenseReportsScreen = lazy(() => import('./components/ExpenseReportsScreen'));
const CashInOutScreen = lazy(() => import('./components/CashInOutScreen'));
const BankAccountsScreen = lazy(() => import('./components/BankAccountsScreen'));
const UpiAccountsScreen = lazy(() => import('./components/UpiAccountsScreen'));
const BankTransfersScreen = lazy(() => import('./components/BankTransfersScreen'));
const CashBankBookScreen = lazy(() => import('./components/CashBankBookScreen'));
const DailyClosingScreen = lazy(() => import('./components/DailyClosingScreen'));
const ChartOfAccountsScreen = lazy(() => import('./components/ChartOfAccountsScreen'));
const JournalEntriesScreen = lazy(() => import('./components/JournalEntriesScreen'));
const GeneralLedgerScreen = lazy(() => import('./components/GeneralLedgerScreen'));
const TrialBalanceScreen = lazy(() => import('./components/TrialBalanceScreen'));
const ProfitAndLossScreen = lazy(() => import('./components/ProfitAndLossScreen'));
const BalanceSheetScreen = lazy(() => import('./components/BalanceSheetScreen'));
const DebitCreditNotesScreen = lazy(() => import('./components/DebitCreditNotesScreen'));
const InventoryScreen = lazy(() => import('./components/InventoryScreen'));
const KhataScreen = lazy(() => import('./components/KhataScreen'));
const InvoicesScreen = lazy(() => import('./components/InvoicesScreen'));
const ReportsScreen = lazy(() => import('./components/ReportsScreen'));
const DashboardScreen = lazy(() => import('./components/DashboardScreen'));
const SettingsScreen = lazy(() => import('./components/SettingsScreen'));
const StaffScreen = lazy(() => import('./components/StaffScreen'));
const SubscriptionScreen = lazy(() => import('./components/SubscriptionScreen'));
const LoginScreen = lazy(() => import('./components/LoginScreen'));
const RegisterScreen = lazy(() => import('./components/RegisterScreen'));
const ForgotPasswordScreen = lazy(() => import('./components/ForgotPasswordScreen'));
const WebsiteLanding = lazy(() => import('./components/WebsiteLanding'));
const SupportLanding = lazy(() => import('./components/SupportLanding'));
const PricingLanding = lazy(() => import('./components/PricingLanding'));
const FeaturesLanding = lazy(() => import('./components/FeaturesLanding'));
const ThermalReceipt = lazy(() => import('./components/ThermalReceipt'));
import { LuLock, LuTriangleAlert, LuArrowUpRight, LuX } from 'react-icons/lu';
import { useTranslation } from './context/LanguageContext';
import {
  DEFAULT_LANGUAGE,
  loadStoredLanguageMeta,
  resolveSessionLanguage,
  sanitizeLanguage,
} from '../shared/i18n/index.js';
import { resolveDefaultBankAccount } from '../shared/a4InvoiceTemplate';

import {
  AppShellSkeleton,
  AuthScreenSkeleton,
  PublicLandingSkeleton,
  ScreenSkeleton,
} from './components/common/ScreenSkeletons';

function FullPageFallback({ variant = 'app', tab = 'pos' }) {
  if (variant === 'public') return <PublicLandingSkeleton />;
  if (variant === 'auth') return <AuthScreenSkeleton />;
  return <AppShellSkeleton tab={tab} />;
}

function TabFallback({ tab = 'pos' }) {
  return <ScreenSkeleton tab={tab} />;
}
import {
  SHOW_PUBLIC_PRICING_PAGE,
  SHOW_STORE_PLAN_PAGE,
  SUBSCRIPTION_PLANS,
  TRIAL_DAYS,
  formatInrAmount,
  getPlanDefinition,
  getRequiredPlanForTab,
  isModuleUnlockedForSubscription,
  isSubscriptionUiVisibleForRole,
  isTabUnlockedForSubscription
} from '../shared/subscriptionPlans';
import {
  applyTheme,
  clearStoredTheme,
  getBrandDefaultTheme,
  loadStoredTheme,
  resolveEffectiveMode,
  resolveMigratedThemeColor,
  resolveSessionTheme,
  DEFAULT_THEME_COLOR,
  DEFAULT_THEME_MODE
} from './utils/theme';
import {
  canManageStaff,
  isSuperAdminRole,
  isTabAllowedForRole,
  getDefaultTabForRole
} from './utils/roles';
import {
  ALL_SYNC_DOMAINS,
  broadcastDataChange,
  subscribeDataChanges,
  resolveSyncDomainsForScope,
  resolveSyncDomainsForTab,
  applyOptimisticInvoiceCreate,
  applyOptimisticInvoiceUpdate,
  applyOptimisticStockDeduction,
  reconcileOptimisticList
} from './utils/liveSync';
import { OptimisticProvider } from './context/OptimisticContext';
import { clearSharedFetchCache, fetchSharedJson } from './utils/sharedFetch';
import { apiClient, getApiData, subscribeSubscriptionGuard } from './utils/apiClient';

const APP_PAGE_SIZE = 100;

// Reads every page of a cursor-paginated list and returns one merged response.
async function fetchAllPagesJson(url, listKey, fetchOpts) {
  let cursor = '';
  let allRows = [];
  let baseData = null;
  for (let page = 0; page < 200; page += 1) {
    const sep = url.includes('?') ? '&' : '?';
    const pageUrl = `${url}${sep}limit=${APP_PAGE_SIZE}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
    const res = await apiClient.get(pageUrl, fetchOpts);
    const data = getApiData(res);
    if (!res.ok) return { ok: false, data };
    if (!baseData) baseData = data;
    if (Array.isArray(data[listKey])) allRows = allRows.concat(data[listKey]);
    const nextCursor = data.pagination?.nextCursor || data.nextCursor || '';
    const hasMore = data.pagination?.hasMore ?? data.hasMore;
    if (!hasMore || !nextCursor) return { ok: true, data: { ...baseData, [listKey]: allRows } };
    cursor = nextCursor;
  }
  return { ok: true, data: { ...(baseData || {}), [listKey]: allRows } };
}

import {
  LOGIN_ROUTE,
  REGISTER_ROUTE,
  FORGOT_PASSWORD_ROUTE,
  DOWNLOAD_ROUTE,
  SUPPORT_ROUTE,
  PRICING_ROUTE,
  FEATURES_ROUTE,
  WEBSITE_ROUTE,
  getRequestedRouteFromLocation,
  getRouteFromUrl,
  isAuthPath,
  isDownloadPath,
  isSupportPath,
  isPricingPath,
  isFeaturesPath,
  normalizeRoute,
  resolveAllowedTab,
  resolvePostLoginRoute,
  resolvePublicViewFromLocation
} from './utils/authRouting';

export default function App({ clerkEnabled = false, clerkDeferred = false }) {
  if (clerkEnabled) {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen flex items-center justify-center text-gray-500 text-xs font-semibold">
            Loading...
          </div>
        }
      >
        <AppWithClerk />
      </Suspense>
    );
  }
  return <AppShell clerkEnabled={false} clerkSession={null} clerkDeferred={clerkDeferred} />;
}

const RESTRICTED_BUSINESS_DOMAINS = new Set([
  'stats',
  'khataEntries',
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

function isDomainEligibleForSession(domain, role, activeSubscription) {
  if (domain === 'pendingAdmins' && !isSuperAdminRole(role)) return false;
  if (
    RESTRICTED_BUSINESS_DOMAINS.has(domain) &&
    !['superAdmin', 'admin', 'manager', 'accountant'].includes(role)
  ) {
    return false;
  }
  if (activeSubscription && !activeSubscription.isPlatformAdmin) {
    if (domain === 'stats' && !isModuleUnlockedForSubscription('analytics', activeSubscription)) return false;
    if (domain === 'suppliers' && !isModuleUnlockedForSubscription('suppliers', activeSubscription)) return false;
    if (['purchases', 'purchaseReturns', 'purchasePayments'].includes(domain) && !isModuleUnlockedForSubscription('purchases', activeSubscription)) return false;
    if (['rojgarWorkers', 'rojgarEntries'].includes(domain) && !isModuleUnlockedForSubscription('rojgar', activeSubscription)) return false;
    if (['expenses', 'expenseCategories', 'recurringExpenses'].includes(domain) && !isModuleUnlockedForSubscription('expenses', activeSubscription)) return false;
    if (['financialAccounts', 'cashBankTxns', 'dailyClosings'].includes(domain) && !isModuleUnlockedForSubscription('cashBank', activeSubscription)) return false;
    if (['ledgerAccounts', 'journalEntries', 'accountNotes'].includes(domain) && !isModuleUnlockedForSubscription('accounting', activeSubscription)) return false;
    if (
      domain === 'khataEntries' &&
      !isModuleUnlockedForSubscription('cashBank', activeSubscription) &&
      !isModuleUnlockedForSubscription('accounting', activeSubscription)
    ) return false;
  }
  return true;
}

function buildDefaultSettings({ useStoredTheme = false } = {}) {
  const storedTheme = useStoredTheme ? loadStoredTheme() : getBrandDefaultTheme();
  return {
    storeName: '',
    tagline: '',
    businessType: '',
    businessCategory: '',
    logoUrl: '',
    gstin: '',
    phone: '',
    address: '',
    upiVpa: '',
    printerPaperWidth: '58mm',
    invoicePrefix: 'INV',
    purchasePrefix: 'PUR',
    enableSerialTracking: false,
    themeColor: storedTheme.themeColor || DEFAULT_THEME_COLOR,
    themeMode: storedTheme.themeMode || DEFAULT_THEME_MODE,
    language: DEFAULT_LANGUAGE
  };
}

export function AppShell({ clerkEnabled = false, clerkSession = null, clerkDeferred = false }) {
  const { language, setLanguage, t } = useTranslation();
  const [currentUser, setCurrentUser] = useState(null);
  const [token, setToken] = useState(localStorage.getItem('ezo_token') || '');
  const [authChecking, setAuthChecking] = useState(true);
  const [clerkSyncing, setClerkSyncing] = useState(false);
  const [clerkPendingInfo, setClerkPendingInfo] = useState(null);
  const [clerkSyncError, setClerkSyncError] = useState('');
  const signingOutRef = useRef(false);
  const lastSyncedClerkUserRef = useRef('');
  const intendedRouteRef = useRef(
    typeof window !== 'undefined'
      ? getRequestedRouteFromLocation(window.location.pathname, window.location.hash)
      : null
  );
  const currentUserRef = useRef(currentUser);
  const tokenRef = useRef(token);
  const syncSeqRef = useRef(0);
  const lastSyncAtRef = useRef(0);
  const isSyncInFlightRef = useRef(false);
  const domainSeqRef = useRef({});
  const lastDomainSyncAtRef = useRef({});
  const inFlightDomainsRef = useRef(new Set());
  const lastServerLanguageRef = useRef(null);

  currentUserRef.current = currentUser;
  tokenRef.current = token;

  const [currentTab, setCurrentTab] = useState(getRouteFromUrl);
  const currentTabRef = useRef(currentTab);
  currentTabRef.current = currentTab;
  const [publicViewState, setPublicViewState] = useState(() =>
    typeof window !== 'undefined'
      ? resolvePublicViewFromLocation(window.location.pathname, window.location.search, window.location.hash)
      : { view: 'website', initialMode: 'signin', section: null }
  );
  const [authNotice, setAuthNotice] = useState(null);

  const [products, setProducts] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [khataEntries, setKhataEntries] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [sellReturns, setSellReturns] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [purchaseReturns, setPurchaseReturns] = useState([]);
  const [purchasePayments, setPurchasePayments] = useState([]);
  const [rojgarWorkers, setRojgarWorkers] = useState([]);
  const [rojgarEntries, setRojgarEntries] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [expenseCategories, setExpenseCategories] = useState([]);
  const [recurringExpenses, setRecurringExpenses] = useState([]);
  const [financialAccounts, setFinancialAccounts] = useState([]);
  const [invoiceDefaultBank, setInvoiceDefaultBank] = useState(null);
  const lastInvoiceBankSyncAtRef = useRef(0);
  const invoiceBankSeqRef = useRef(0);
  const [cashBankTxns, setCashBankTxns] = useState([]);
  const [dailyClosings, setDailyClosings] = useState([]);
  const [ledgerAccounts, setLedgerAccounts] = useState([]);
  const [journalEntries, setJournalEntries] = useState([]);
  const [accountNotes, setAccountNotes] = useState([]);
  const [stats, setStats] = useState({});
  const pendingOptimisticOpsRef = useRef(new Map());
  const optimisticDomainsRef = useRef({});
  optimisticDomainsRef.current = {
    products,
    customers,
    khataEntries,
    invoices,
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
  };
  const optimisticSettersRef = useRef({});
  optimisticSettersRef.current = {
    products: setProducts,
    customers: setCustomers,
    khataEntries: setKhataEntries,
    invoices: setInvoices,
    sellReturns: setSellReturns,
    suppliers: setSuppliers,
    purchases: setPurchases,
    purchaseReturns: setPurchaseReturns,
    purchasePayments: setPurchasePayments,
    rojgarWorkers: setRojgarWorkers,
    rojgarEntries: setRojgarEntries,
    expenses: setExpenses,
    expenseCategories: setExpenseCategories,
    recurringExpenses: setRecurringExpenses,
    financialAccounts: setFinancialAccounts,
    cashBankTxns: setCashBankTxns,
    dailyClosings: setDailyClosings,
    ledgerAccounts: setLedgerAccounts,
    journalEntries: setJournalEntries,
    accountNotes: setAccountNotes,
  };
  const reconcileServerDomain = useCallback(
    (domain, list) => reconcileOptimisticList(list, pendingOptimisticOpsRef.current.get(domain)),
    []
  );
  const [settings, setSettings] = useState(() =>
    buildDefaultSettings({
      useStoredTheme:
        typeof window !== 'undefined' && Boolean(window.localStorage.getItem('ezo_token'))
    })
  );
  
  const [activeReceiptInvoice, setActiveReceiptInvoice] = useState(null);
  const [activePurchaseDoc, setActivePurchaseDoc] = useState(null);
  const [editingInvoice, setEditingInvoice] = useState(null);
  const [editingPurchase, setEditingPurchase] = useState(null);
  const [editingAddSale, setEditingAddSale] = useState(null);
  const [returnTargetInvoice, setReturnTargetInvoice] = useState(null);
  const [purchaseReturnTarget, setPurchaseReturnTarget] = useState(null);
  const [purchasePayTarget, setPurchasePayTarget] = useState(null);
  const [supplierTarget, setSupplierTarget] = useState(null);
  const [rojgarWorkerTarget, setRojgarWorkerTarget] = useState(null);
  const [expenseCategoryTarget, setExpenseCategoryTarget] = useState(null);
  const [cashBankBookTarget, setCashBankBookTarget] = useState({ account: null, bookType: '' });
  const [generalLedgerAccountCode, setGeneralLedgerAccountCode] = useState('');
  const [loading, setLoading] = useState(true);
  const [settledDomains, setSettledDomains] = useState(() => new Set());
  const markDomainsSettled = useCallback((domainsToMark) => {
    if (!Array.isArray(domainsToMark) || domainsToMark.length === 0) return;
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
  const [pendingAdminCount, setPendingAdminCount] = useState(0);
  const [subscription, setSubscription] = useState(null);
  const [pendingUpgradeCount, setPendingUpgradeCount] = useState(0);
  const [readOnlyDismissed, setReadOnlyDismissed] = useState(false);
  const [subscriptionModal, setSubscriptionModal] = useState(null);
  const subscriptionRef = useRef(subscription);
  subscriptionRef.current = subscription;

  const isExplicitWebsiteRoute = (pathname = '') => {
    const clean = String(pathname || '').trim().replace(/^\/+|\/+$/g, '').toLowerCase();
    return (
      clean === 'download' ||
      clean === 'apk' ||
      clean === 'website' ||
      clean === 'support' ||
      clean === 'help' ||
      clean === 'pricing' ||
      clean === 'plans' ||
      clean === 'features'
    );
  };

  const openWebsitePage = (section = null, replace = false) => {
    if (typeof window === 'undefined') return;
    const nextPath = section === 'download' ? DOWNLOAD_ROUTE : WEBSITE_ROUTE;
    setAuthNotice(null);
    setPublicViewState({
      view: 'website',
      initialMode: 'signin',
      section: section || null
    });
    if (window.location.pathname !== nextPath || window.location.search) {
      if (replace) {
        window.history.replaceState({ route: 'website', section }, '', nextPath);
      } else {
        window.history.pushState({ route: 'website', section }, '', nextPath);
      }
    }
    if (!section) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const openSupportPage = ({ replace = false, demo = false } = {}) => {
    if (typeof window === 'undefined') return;
    setAuthNotice(null);
    setPublicViewState({
      view: 'support',
      initialMode: 'signin',
      section: null,
      demoIntent: demo
    });
    if (window.location.pathname !== SUPPORT_ROUTE || window.location.search) {
      if (replace) {
        window.history.replaceState({ route: 'support' }, '', SUPPORT_ROUTE);
      } else {
        window.history.pushState({ route: 'support' }, '', SUPPORT_ROUTE);
      }
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openPricingPage = (replace = false) => {
    if (typeof window === 'undefined') return;
    if (!SHOW_PUBLIC_PRICING_PAGE) {
      openWebsitePage(null, replace);
      return;
    }
    setAuthNotice(null);
    setPublicViewState({
      view: 'pricing',
      initialMode: 'signin',
      section: null
    });
    if (window.location.pathname !== PRICING_ROUTE || window.location.search) {
      if (replace) {
        window.history.replaceState({ route: 'pricing' }, '', PRICING_ROUTE);
      } else {
        window.history.pushState({ route: 'pricing' }, '', PRICING_ROUTE);
      }
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openFeaturesPage = (replace = false, section = null) => {
    if (typeof window === 'undefined') return;
    setAuthNotice(null);
    setPublicViewState({
      view: 'features',
      initialMode: 'signin',
      section: section || null
    });
    if (window.location.pathname !== FEATURES_ROUTE || window.location.search) {
      if (replace) {
        window.history.replaceState({ route: 'features' }, '', FEATURES_ROUTE);
      } else {
        window.history.pushState({ route: 'features' }, '', FEATURES_ROUTE);
      }
    }
    if (!section) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const openLoginPage = (mode = 'signin', replace = false) => {
    if (typeof window === 'undefined') return;
    const normalizedMode =
      mode === 'register'
        ? 'register'
        : mode === 'forgot-password'
          ? 'forgot-password'
          : 'signin';
    const targetUrl =
      normalizedMode === 'register'
        ? REGISTER_ROUTE
        : normalizedMode === 'forgot-password'
          ? FORGOT_PASSWORD_ROUTE
          : LOGIN_ROUTE;
    if (clerkDeferred) {
      window.location.assign(targetUrl);
      return;
    }
    if (normalizedMode !== 'signin') {
      setAuthNotice(null);
    }
    setPublicViewState({
      view: 'login',
      initialMode: normalizedMode,
      section: null
    });
    if (`${window.location.pathname}${window.location.search}` !== targetUrl) {
      if (replace) {
        window.history.replaceState({ route: 'login', mode: normalizedMode }, '', targetUrl);
      } else {
        window.history.pushState({ route: 'login', mode: normalizedMode }, '', targetUrl);
      }
    }
  };

  const redirectToLogin = (replace = true) => {
    if (typeof window === 'undefined') return;
    const search = window.location.search || '';
    const targetUrl = search ? `${LOGIN_ROUTE}${search}` : LOGIN_ROUTE;
    if (clerkDeferred) {
      window.location.assign(targetUrl);
      return;
    }
    setAuthNotice(null);
    setPublicViewState({
      view: 'login',
      initialMode: 'signin',
      section: null
    });
    if (window.location.pathname !== LOGIN_ROUTE) {
      if (replace) {
        window.history.replaceState({ route: 'login' }, '', targetUrl);
      } else {
        window.history.pushState({ route: 'login' }, '', targetUrl);
      }
    }
  };

  const navigateToTab = (tabId, replace = false, roleOverride = null) => {
    const activeRole = roleOverride || currentUser?.role;
    const validTab = resolveAllowedTab(tabId, activeRole);
    if (validTab === 'add-sale') {
      // Fresh click onto Add Sale resets any prior sale editing context
      setEditingAddSale(null);
    }
    if (validTab !== 'purchase-entry') {
      setEditingPurchase(null);
    }
    if (validTab !== 'sell-return') {
      setReturnTargetInvoice(null);
    }
    if (validTab !== 'purchase-return') {
      setPurchaseReturnTarget(null);
    }
    if (validTab !== 'purchase-payment') {
      setPurchasePayTarget(null);
    }
    if (!['supplier-ledger', 'supplier-outstanding', 'supplier-payments', 'supplier-purchases'].includes(validTab)) {
      setSupplierTarget(null);
    }
    if (validTab !== 'expenses') {
      setExpenseCategoryTarget(null);
    }
    if (validTab !== 'cash-bank-book') {
      setCashBankBookTarget({ account: null, bookType: '' });
    }
    if (validTab !== 'general-ledger') {
      setGeneralLedgerAccountCode('');
    }
    setCurrentTab(validTab);
    const targetPath = validTab === 'pos' ? '/pos' : `/${validTab}`;
    if (window.location.pathname !== targetPath) {
      if (replace) {
        window.history.replaceState({ tab: validTab }, '', targetPath);
      } else {
        window.history.pushState({ tab: validTab }, '', targetPath);
      }
    }
  };

  // Sync browser back/forward buttons (popstate) & keep public website vs protected app routing clean
  useEffect(() => {
    const handlePopState = () => {
      if (!currentUserRef.current) {
        if (!SHOW_PUBLIC_PRICING_PAGE && isPricingPath(window.location.pathname)) {
          openWebsitePage(null, true);
          return;
        }
        const resolved = resolvePublicViewFromLocation(
          window.location.pathname,
          window.location.search,
          window.location.hash
        );
        if (resolved.view === 'redirect-login') {
          redirectToLogin(true);
          return;
        }
        setPublicViewState(resolved);
        return;
      }
      if (isExplicitWebsiteRoute(window.location.pathname)) {
        if (!SHOW_PUBLIC_PRICING_PAGE && isPricingPath(window.location.pathname)) {
          openWebsitePage(null, true);
          return;
        }
        setPublicViewState(
          resolvePublicViewFromLocation(
            window.location.pathname,
            window.location.search,
            window.location.hash
          )
        );
        return;
      }
      const requested = getRequestedRouteFromLocation(window.location.pathname, window.location.hash);
      const route = resolveAllowedTab(
        requested || getDefaultTabForRole(currentUserRef.current.role),
        currentUserRef.current.role
      );
      setCurrentTab(route);
      const targetPath = route === 'pos' ? '/pos' : `/${route}`;
      if (window.location.pathname !== targetPath) {
        window.history.replaceState({ tab: route }, '', targetPath);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Auth route guard: serve public website at "/" & "/download", redirect protected routes when logged out
  useEffect(() => {
    if (authChecking || (clerkEnabled && !clerkSession?.isLoaded) || clerkSyncing) {
      return;
    }

    if (!currentUser) {
      if (!SHOW_PUBLIC_PRICING_PAGE && isPricingPath(window.location.pathname)) {
        openWebsitePage(null, true);
        return;
      }
      const resolved = resolvePublicViewFromLocation(
        window.location.pathname,
        window.location.search,
        window.location.hash
      );
      if (resolved.view === 'redirect-login') {
        redirectToLogin(true);
      } else {
        setPublicViewState(resolved);
      }
      return;
    }

    if (isExplicitWebsiteRoute(window.location.pathname)) {
      if (!SHOW_PUBLIC_PRICING_PAGE && isPricingPath(window.location.pathname)) {
        openWebsitePage(null, true);
      }
      return;
    }

    const requested = getRequestedRouteFromLocation(window.location.pathname, window.location.hash);
    if (!requested || isAuthPath(window.location.pathname)) {
      const nextTab = resolvePostLoginRoute(intendedRouteRef.current, currentUser.role);
      intendedRouteRef.current = null;
      navigateToTab(nextTab, true, currentUser.role);
      return;
    }

    const allowed = resolveAllowedTab(requested, currentUser.role);
    const expectedPath = allowed === 'pos' ? '/pos' : `/${allowed}`;
    if (window.location.pathname !== expectedPath || currentTab !== allowed) {
      navigateToTab(allowed, true, currentUser.role);
    }
  }, [
    authChecking,
    clerkEnabled,
    clerkSession?.isLoaded,
    clerkSyncing,
    currentUser,
    currentTab
  ]);

  const getInitialSyncDomains = (tabId, role, hasSubscription = false) => {
    const tabDomains = resolveSyncDomainsForTab(tabId || getDefaultTabForRole(role));
    const base = new Set([...tabDomains, 'settings']);
    if (!hasSubscription || isSuperAdminRole(role)) {
      base.add('subscription');
    }
    if (isSuperAdminRole(role)) {
      base.add('pendingAdmins');
    }
    return Array.from(base);
  };

  // 1. Verify Authentication on Mount
  useEffect(() => {
    const verifyAuth = async () => {
      const storedToken = localStorage.getItem('ezo_token');
      if (!storedToken) {
        setAuthChecking(false);
        setLoading(false);
        return;
      }

      try {
        const res = await apiClient.get('/api/auth/me', {
          headers: {
            Authorization: `Bearer ${storedToken}`
          }
        });
        const data = getApiData(res);

        if (res.ok && data.success && data.user) {
          setCurrentUser(data.user);
          setToken(storedToken);
          if (data.subscription) {
            setSubscription(data.subscription);
            subscriptionRef.current = data.subscription;
            lastDomainSyncAtRef.current.subscription = Date.now();
          }
          let activeTabForBoot = currentTabRef.current;
          if (!isExplicitWebsiteRoute(window.location.pathname)) {
            const requested = getRequestedRouteFromLocation(window.location.pathname, window.location.hash);
            const nextTab = (!requested || isAuthPath(window.location.pathname))
              ? resolvePostLoginRoute(intendedRouteRef.current, data.user.role)
              : resolveAllowedTab(requested, data.user.role);
            intendedRouteRef.current = null;
            activeTabForBoot = nextTab;
            navigateToTab(nextTab, true, data.user.role);
          }
          fetchAllData({
            activeToken: storedToken,
            roleOverride: data.user.role,
            subscriptionOverride: data.subscription || null,
            domains: getInitialSyncDomains(activeTabForBoot, data.user.role, Boolean(data.subscription)),
            force: true
          });
          fetchInvoiceDefaultBank(storedToken, { force: true });
        } else {
          localStorage.removeItem('ezo_token');
          clearStoredTheme();
          setCurrentUser(null);
          setToken('');
          setSettings(buildDefaultSettings({ useStoredTheme: false }));
          setLoading(false);
        }
      } catch (err) {
        console.warn('Authentication verification failed:', err);
        localStorage.removeItem('ezo_token');
        clearStoredTheme();
        setCurrentUser(null);
        setToken('');
        setSettings(buildDefaultSettings({ useStoredTheme: false }));
        setLoading(false);
      } finally {
        setAuthChecking(false);
      }
    };

    verifyAuth();
  }, []);

  const fetchPendingAdminCount = async (activeToken, roleOverride, { silent = true, force = false } = {}) => {
    const activeRole = roleOverride || currentUserRef.current?.role;
    const currentToken = activeToken || tokenRef.current || localStorage.getItem('ezo_token');
    if (!isSuperAdminRole(activeRole) || !currentToken) {
      setPendingAdminCount(0);
      return;
    }
    const seq = (domainSeqRef.current.pendingAdmins || 0) + 1;
    domainSeqRef.current.pendingAdmins = seq;
    inFlightDomainsRef.current.add('pendingAdmins');
    try {
      const { ok, data } = await fetchSharedJson('/api/users/pending-admins', {
        headers: { 'Authorization': `Bearer ${currentToken}` },
        force,
        staleMs: 30000
      });
      if (domainSeqRef.current.pendingAdmins === seq && ok && data.success) {
        lastDomainSyncAtRef.current.pendingAdmins = Date.now();
        setPendingAdminCount(data.pendingCount || 0);
      }
    } catch {
      // Ignore badge fetch errors
    } finally {
      if (domainSeqRef.current.pendingAdmins === seq) {
        inFlightDomainsRef.current.delete('pendingAdmins');
      }
      markDomainsSettled(['pendingAdmins']);
    }
  };

  // 2. Fetch core system state (domain-scoped, race-safe, & cooldown-aware)
  const fetchAllData = async (tokenOrOptions = null, roleOverride = null) => {
    const opts =
      tokenOrOptions && typeof tokenOrOptions === 'object' && !Array.isArray(tokenOrOptions)
        ? tokenOrOptions
        : { activeToken: tokenOrOptions, roleOverride, silent: false, force: true };

    const currentToken = opts.activeToken || tokenRef.current || localStorage.getItem('ezo_token');
    const activeRole = opts.roleOverride || currentUserRef.current?.role;
    const activeSubscription = opts.subscriptionOverride || subscriptionRef.current;

    if (!currentToken) {
      setLoading(false);
      return;
    }

    const requestedDomains =
      Array.isArray(opts.domains) && opts.domains.length > 0
        ? opts.domains
        : ALL_SYNC_DOMAINS;
    const maxAgeMs = Number(opts.maxAgeMs) || 0;
    const force = opts.force !== undefined ? Boolean(opts.force) : maxAgeMs <= 0;
    const silent = Boolean(opts.silent);
    const now = Date.now();

    const immediatelySettled = [];
    const targetDomains = requestedDomains.filter((domain) => {
      if (!isDomainEligibleForSession(domain, activeRole, activeSubscription)) {
        immediatelySettled.push(domain);
        return false;
      }
      if (!force && inFlightDomainsRef.current.has(domain)) {
        return false;
      }
      if (force || maxAgeMs <= 0) {
        return true;
      }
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

    if (!isSuperAdminRole(activeRole) && requestedDomains.includes('pendingAdmins')) {
      setPendingAdminCount(0);
    }

    if (targetDomains.length === 0) {
      if (inFlightDomainsRef.current.size === 0) {
        setLoading(false);
      }
      return;
    }

    const authHeaders = { Authorization: `Bearer ${currentToken}` };
    const requestOpts = { headers: authHeaders, ...(silent ? { silent: true } : {}) };
    const reqSeq = ++syncSeqRef.current;

    const domainSeqSnapshot = {};
    targetDomains.forEach((domain) => {
      const nextSeq = (domainSeqRef.current[domain] || 0) + 1;
      domainSeqRef.current[domain] = nextSeq;
      domainSeqSnapshot[domain] = nextSeq;
      inFlightDomainsRef.current.add(domain);
    });

    isSyncInFlightRef.current = true;

    const runDomainFetch = async (domain, url, onSuccess, { shared = false, listKey = '' } = {}) => {
      try {
        let ok = false;
        let data = {};
        if (shared) {
          const result = await fetchSharedJson(url, {
            headers: authHeaders,
            force,
            staleMs: 30000
          });
          ok = result.ok;
          data = result.data;
        } else if (listKey) {
          const result = await fetchAllPagesJson(url, listKey, requestOpts);
          ok = result.ok;
          data = result.data;
        } else {
          const res = await apiClient.get(url, requestOpts);
          data = getApiData(res);
          ok = res.ok;
        }
        if (domainSeqRef.current[domain] !== domainSeqSnapshot[domain]) return;
        if (ok) {
          lastDomainSyncAtRef.current[domain] = Date.now();
          onSuccess(data);
        }
      } catch {
        // Handled per-domain
      } finally {
        if (domainSeqRef.current[domain] === domainSeqSnapshot[domain]) {
          inFlightDomainsRef.current.delete(domain);
        }
        markDomainsSettled([domain]);
      }
    };

    try {
      const tasks = [];
      if (targetDomains.includes('products')) {
        tasks.push(
          runDomainFetch('products', '/api/products', (data) => {
            if (Array.isArray(data.products)) setProducts(reconcileServerDomain('products', data.products));
          }, { listKey: 'products' })
        );
      }
      if (targetDomains.includes('customers')) {
        tasks.push(
          runDomainFetch('customers', '/api/customers', (data) => {
            if (Array.isArray(data.customers)) setCustomers(reconcileServerDomain('customers', data.customers));
          }, { listKey: 'customers' })
        );
      }
      if (targetDomains.includes('khataEntries')) {
        tasks.push(
          runDomainFetch('khataEntries', '/api/khata-entries', (data) => {
            if (Array.isArray(data.entries)) setKhataEntries(reconcileServerDomain('khataEntries', data.entries));
          }, { listKey: 'entries' })
        );
      }
      if (targetDomains.includes('invoices')) {
        tasks.push(
          runDomainFetch('invoices', '/api/invoices', (data) => {
            if (Array.isArray(data.invoices)) setInvoices(reconcileServerDomain('invoices', data.invoices));
          }, { listKey: 'invoices' })
        );
      }
      if (targetDomains.includes('sellReturns')) {
        tasks.push(
          runDomainFetch('sellReturns', '/api/sell-returns', (data) => {
            if (Array.isArray(data.returns)) setSellReturns(reconcileServerDomain('sellReturns', data.returns));
          }, { listKey: 'returns' })
        );
      }
      if (targetDomains.includes('suppliers')) {
        tasks.push(
          runDomainFetch('suppliers', '/api/suppliers', (data) => {
            if (Array.isArray(data.suppliers)) setSuppliers(reconcileServerDomain('suppliers', data.suppliers));
          }, { listKey: 'suppliers' })
        );
      }
      if (targetDomains.includes('purchases')) {
        tasks.push(
          runDomainFetch('purchases', '/api/purchases', (data) => {
            if (Array.isArray(data.purchases)) setPurchases(reconcileServerDomain('purchases', data.purchases));
          }, { listKey: 'purchases' })
        );
      }
      if (targetDomains.includes('purchaseReturns')) {
        tasks.push(
          runDomainFetch('purchaseReturns', '/api/purchase-returns', (data) => {
            if (Array.isArray(data.returns)) setPurchaseReturns(reconcileServerDomain('purchaseReturns', data.returns));
          }, { listKey: 'returns' })
        );
      }
      if (targetDomains.includes('purchasePayments')) {
        tasks.push(
          runDomainFetch('purchasePayments', '/api/purchase-payments', (data) => {
            if (Array.isArray(data.payments)) setPurchasePayments(reconcileServerDomain('purchasePayments', data.payments));
          }, { listKey: 'payments' })
        );
      }
      if (targetDomains.includes('rojgarWorkers')) {
        tasks.push(
          runDomainFetch('rojgarWorkers', '/api/rojgar/workers', (data) => {
            if (Array.isArray(data.workers)) setRojgarWorkers(reconcileServerDomain('rojgarWorkers', data.workers));
          }, { listKey: 'workers' })
        );
      }
      if (targetDomains.includes('rojgarEntries')) {
        tasks.push(
          runDomainFetch('rojgarEntries', '/api/rojgar/entries', (data) => {
            if (Array.isArray(data.entries)) setRojgarEntries(reconcileServerDomain('rojgarEntries', data.entries));
          }, { listKey: 'entries' })
        );
      }
      if (targetDomains.includes('expenses')) {
        tasks.push(
          runDomainFetch('expenses', '/api/expenses', (data) => {
            if (Array.isArray(data.expenses)) setExpenses(reconcileServerDomain('expenses', data.expenses));
          }, { listKey: 'expenses' })
        );
      }
      if (targetDomains.includes('expenseCategories')) {
        tasks.push(
          runDomainFetch('expenseCategories', '/api/expense-categories', (data) => {
            if (Array.isArray(data.categories)) setExpenseCategories(reconcileServerDomain('expenseCategories', data.categories));
          }, { listKey: 'categories' })
        );
      }
      if (targetDomains.includes('recurringExpenses')) {
        tasks.push(
          runDomainFetch('recurringExpenses', '/api/recurring-expenses', (data) => {
            if (Array.isArray(data.recurringExpenses)) setRecurringExpenses(reconcileServerDomain('recurringExpenses', data.recurringExpenses));
          }, { listKey: 'recurringExpenses' })
        );
      }
      if (targetDomains.includes('financialAccounts')) {
        tasks.push(
          runDomainFetch('financialAccounts', '/api/financial-accounts', (data) => {
            if (Array.isArray(data.accounts)) setFinancialAccounts(reconcileServerDomain('financialAccounts', data.accounts));
          }, { listKey: 'accounts' })
        );
      }
      if (targetDomains.includes('cashBankTxns')) {
        tasks.push(
          runDomainFetch('cashBankTxns', '/api/cash-bank-transactions', (data) => {
            if (Array.isArray(data.transactions)) setCashBankTxns(reconcileServerDomain('cashBankTxns', data.transactions));
          }, { listKey: 'transactions' })
        );
      }
      if (targetDomains.includes('dailyClosings')) {
        tasks.push(
          runDomainFetch('dailyClosings', '/api/daily-closings?summary=0', (data) => {
            if (Array.isArray(data.dailyClosings)) setDailyClosings(reconcileServerDomain('dailyClosings', data.dailyClosings));
          }, { listKey: 'dailyClosings' })
        );
      }
      if (targetDomains.includes('ledgerAccounts')) {
        tasks.push(
          runDomainFetch('ledgerAccounts', '/api/chart-of-accounts?includeBalances=0', (data) => {
            if (Array.isArray(data.ledgerAccounts)) setLedgerAccounts(reconcileServerDomain('ledgerAccounts', data.ledgerAccounts));
          }, { listKey: 'ledgerAccounts' })
        );
      }
      if (targetDomains.includes('journalEntries')) {
        tasks.push(
          runDomainFetch('journalEntries', '/api/journal-entries', (data) => {
            if (Array.isArray(data.journalEntries)) setJournalEntries(reconcileServerDomain('journalEntries', data.journalEntries));
          }, { listKey: 'journalEntries' })
        );
      }
      if (targetDomains.includes('accountNotes')) {
        tasks.push(
          runDomainFetch('accountNotes', '/api/debit-credit-notes', (data) => {
            if (Array.isArray(data.accountNotes)) setAccountNotes(reconcileServerDomain('accountNotes', data.accountNotes));
          }, { listKey: 'accountNotes' })
        );
      }
      if (targetDomains.includes('stats')) {
        tasks.push(
          runDomainFetch('stats', '/api/dashboard/stats', (data) => {
            if (data.stats) setStats(data.stats);
          })
        );
      }
      if (targetDomains.includes('settings')) {
        tasks.push(
          runDomainFetch('settings', '/api/settings', (data) => {
            if (data.settings) {
              const storedTheme = loadStoredTheme();
              const serverLang = sanitizeLanguage(data.settings.language);
              const prevServerLang = lastServerLanguageRef.current;
              lastServerLanguageRef.current = serverLang;
              if (prevServerLang === null) {
                const resolvedLang = resolveSessionLanguage({
                  isAuthenticated: true,
                  settingsLanguage: serverLang,
                });
                const localMeta = loadStoredLanguageMeta();
                setLanguage(resolvedLang, {
                  persistLocal: true,
                  source: localMeta.explicit && localMeta.source === 'user' ? 'user' : 'store',
                });
              } else if (serverLang !== prevServerLang) {
                setLanguage(serverLang, { persistLocal: true, source: 'store' });
              }
              setSettings({
                ...data.settings,
                themeColor: data.settings.themeColor
                  ? resolveMigratedThemeColor(data.settings.themeColor, data.settings.themeVersion)
                  : (storedTheme.themeColor || DEFAULT_THEME_COLOR),
                themeMode: data.settings.themeMode || storedTheme.themeMode || DEFAULT_THEME_MODE,
                language: serverLang
              });
            }
          })
        );
      }
      if (targetDomains.includes('subscription')) {
        tasks.push(
          runDomainFetch('subscription', '/api/subscription', (data) => {
            if (data.subscription) {
              setSubscription(data.subscription);
              subscriptionRef.current = data.subscription;
            }
            if (typeof data.pendingUpgradeRequestCount === 'number') {
              setPendingUpgradeCount(data.pendingUpgradeRequestCount);
            }
          }, { shared: true })
        );
      }
      if (targetDomains.includes('pendingAdmins')) {
        tasks.push(fetchPendingAdminCount(currentToken, activeRole, { silent, force }));
      }

      await Promise.all(tasks);
      lastSyncAtRef.current = Date.now();
    } catch (err) {
      console.error("Error fetching data:", err);
    } finally {
      if (reqSeq === syncSeqRef.current) {
        isSyncInFlightRef.current = inFlightDomainsRef.current.size > 0;
        setLoading(false);
      }
    }
  };

  const fetchInvoiceDefaultBank = async (activeToken = null, { force = false, maxAgeMs = 0 } = {}) => {
    const currentToken = activeToken || tokenRef.current || localStorage.getItem('ezo_token');
    if (!currentToken) return;
    const now = Date.now();
    if (!force && maxAgeMs > 0 && now - lastInvoiceBankSyncAtRef.current < maxAgeMs) {
      return;
    }
    const seq = ++invoiceBankSeqRef.current;
    try {
      const { ok, data } = await fetchSharedJson('/api/billing/default-bank', {
        headers: { 'Authorization': `Bearer ${currentToken}` },
        force,
        staleMs: maxAgeMs || 30000
      });
      if (invoiceBankSeqRef.current !== seq) return;
      if (ok && data?.success) {
        lastInvoiceBankSyncAtRef.current = Date.now();
        setInvoiceDefaultBank(data.bankDetail || null);
      }
    } catch {
      // Keep last cached invoice bank detail on transient network errors
    }
  };

  const refreshAndBroadcast = async (scope = 'all') => {
    broadcastDataChange(scope);
    const domains = resolveSyncDomainsForScope(scope);
    const bankPromise =
      scope === 'all' || scope === 'cashBank' || scope === 'settings' || domains.includes('financialAccounts')
        ? fetchInvoiceDefaultBank(null, { force: true })
        : Promise.resolve();
    await Promise.all([
      fetchAllData({
        domains,
        silent: true,
        force: true
      }),
      bankPromise
    ]);
  };

  const handleLoginSuccess = (user, authToken, initialSubscription = null) => {
    setAuthNotice(null);
    setClerkPendingInfo(null);
    setClerkSyncError('');
    setReadOnlyDismissed(false);
    setSubscriptionModal(null);
    setSettledDomains(initialSubscription ? new Set(['subscription']) : new Set());
    setLoading(true);
    setCurrentUser(user);
    setToken(authToken);
    if (initialSubscription) {
      setSubscription(initialSubscription);
      subscriptionRef.current = initialSubscription;
      lastDomainSyncAtRef.current.subscription = Date.now();
    }
    const requested = getRequestedRouteFromLocation(window.location.pathname, window.location.hash);
    const targetRoute = resolvePostLoginRoute(intendedRouteRef.current || requested, user.role);
    intendedRouteRef.current = null;
    navigateToTab(targetRoute, true, user.role);
    fetchAllData({
      activeToken: authToken,
      roleOverride: user.role,
      subscriptionOverride: initialSubscription,
      domains: getInitialSyncDomains(targetRoute, user.role, Boolean(initialSubscription)),
      force: true
    });
    fetchInvoiceDefaultBank(authToken, { force: true });
  };

  const syncClerkSession = async ({ force = false } = {}) => {
    if (!clerkEnabled || !clerkSession?.isLoaded || !clerkSession?.isSignedIn) return;
    if (signingOutRef.current) return;
    if (!force && lastSyncedClerkUserRef.current === clerkSession.userId) return;

    setClerkSyncing(true);
    setClerkSyncError('');
    try {
      let clerkTokenTimeout;
      const clerkToken = await Promise.race([
        clerkSession.getToken(),
        new Promise((_, reject) => {
          clerkTokenTimeout = setTimeout(
            () => reject(new Error('Clerk sign-in timed out. Please try again.')),
            5000
          );
        })
      ]).finally(() => clearTimeout(clerkTokenTimeout));
      if (!clerkToken) {
        return;
      }

      const res = await apiClient.post('/api/auth/clerk/session', undefined, {
        headers: {
          Authorization: `Bearer ${clerkToken}`
        }
      });
      const data = getApiData(res);

      lastSyncedClerkUserRef.current = clerkSession.userId || 'signed-in';

      if (res.ok && data.success && data.authenticated && data.token && data.user) {
        localStorage.setItem('ezo_token', data.token);
        handleLoginSuccess(data.user, data.token, data.subscription || null);
        return;
      }

      if (data.pendingApproval || data.approvalStatus === 'rejected') {
        setClerkPendingInfo({
          status: data.approvalStatus || 'pending',
          name: data.pending?.name || clerkSession.fullName || '',
          username: data.pending?.username || data.username || '',
          email: data.pending?.email || data.email || clerkSession.primaryEmail || '',
          message:
            data.message ||
            'Your Admin registration is awaiting Super Admin approval.'
        });
        return;
      }

      if (data.emailVerificationRequired) {
        setClerkSyncError(
          data.message || 'Please complete Email OTP verification in Clerk before continuing.'
        );
        return;
      }

      setClerkSyncError(data.message || 'Unable to verify your Clerk session.');
    } catch (err) {
      setClerkSyncError(err.message || 'Failed to verify Clerk session with server.');
    } finally {
      setClerkSyncing(false);
    }
  };

  // Sync Clerk sign-in / sign-up session with DailyBikri backend
  useEffect(() => {
    if (!clerkEnabled || !clerkSession?.isLoaded) return;
    if (authChecking) return;

    if (!clerkSession.isSignedIn) {
      lastSyncedClerkUserRef.current = '';
      setClerkPendingInfo(null);
      setClerkSyncError('');
      return;
    }

    if (currentUser || token) return;
    syncClerkSession();
  }, [
    clerkEnabled,
    clerkSession?.isLoaded,
    clerkSession?.isSignedIn,
    clerkSession?.userId,
    authChecking,
    currentUser,
    token
  ]);

  const clearClientSessionState = () => {
    clearSharedFetchCache();
    domainSeqRef.current = {};
    lastDomainSyncAtRef.current = {};
    invoiceBankSeqRef.current = 0;
    lastInvoiceBankSyncAtRef.current = 0;
    inFlightDomainsRef.current.clear();
    pendingOptimisticOpsRef.current.clear();
    isSyncInFlightRef.current = false;
    lastSyncAtRef.current = 0;
    setSettledDomains(new Set());
    setInvoiceDefaultBank(null);
    setLoading(true);
    localStorage.removeItem('ezo_token');
    clearStoredTheme();
    lastServerLanguageRef.current = null;
    setCurrentUser(null);
    setToken('');
    setPendingAdminCount(0);
    setPendingUpgradeCount(0);
    setSubscription(null);
    subscriptionRef.current = null;
    setReadOnlyDismissed(false);
    setSubscriptionModal(null);
    setClerkPendingInfo(null);
    setClerkSyncError('');
    setAuthNotice(null);
    setProducts([]);
    setCustomers([]);
    setInvoices([]);
    setKhataEntries([]);
    setSellReturns([]);
    setSuppliers([]);
    setPurchases([]);
    setPurchaseReturns([]);
    setPurchasePayments([]);
    setRojgarWorkers([]);
    setRojgarEntries([]);
    setExpenses([]);
    setExpenseCategories([]);
    setRecurringExpenses([]);
    setFinancialAccounts([]);
    setCashBankTxns([]);
    setDailyClosings([]);
    setLedgerAccounts([]);
    setJournalEntries([]);
    setAccountNotes([]);
    setStats({});
    setSettings(buildDefaultSettings({ useStoredTheme: false }));
    setActiveReceiptInvoice(null);
    setActivePurchaseDoc(null);
    setEditingInvoice(null);
    setEditingPurchase(null);
    setReturnTargetInvoice(null);
    setPurchaseReturnTarget(null);
    setPurchasePayTarget(null);
    setSupplierTarget(null);
    setRojgarWorkerTarget(null);
    setExpenseCategoryTarget(null);
    setCashBankBookTarget({ account: null, bookType: '' });
    setGeneralLedgerAccountCode('');
  };

  const handleOpenGeneralLedger = (accountCode) => {
    const validTab = resolveAllowedTab('general-ledger', currentUser?.role);
    setGeneralLedgerAccountCode(validTab === 'general-ledger' ? String(accountCode || '1010') : '');
    navigateToTab(validTab);
  };

  const handleOpenSupplierTab = (tab, supplierObj) => {
    const validTab = resolveAllowedTab(tab, currentUser?.role);
    const isSupplierSubTab = [
      'supplier-ledger',
      'supplier-outstanding',
      'supplier-payments',
      'supplier-purchases'
    ].includes(validTab);
    setSupplierTarget(isSupplierSubTab ? (supplierObj || null) : null);
    navigateToTab(validTab);
  };

  const handleOpenRojgarLedger = (workerObj) => {
    const validTab = resolveAllowedTab('rojgar-ledger', currentUser?.role);
    setRojgarWorkerTarget(validTab === 'rojgar-ledger' ? (workerObj || null) : null);
    navigateToTab(validTab);
  };

  const performSignOut = async () => {
    signingOutRef.current = true;
    lastSyncedClerkUserRef.current = '';
    intendedRouteRef.current = null;
    clearClientSessionState();
    redirectToLogin(true);
    try {
      if (clerkSession?.isSignedIn && clerkSession?.signOut) {
        await clerkSession.signOut();
      }
    } finally {
      signingOutRef.current = false;
    }
  };

  const handleClerkSignOut = performSignOut;
  const handleLogout = performSignOut;

  const clerkSyncSignOutRef = useRef(performSignOut);
  clerkSyncSignOutRef.current = performSignOut;

  useEffect(() => {
    const CLERK_SYNC_TOAST_ID = 'clerk-sync-error';
    if (!clerkSyncError) {
      toast.dismiss(CLERK_SYNC_TOAST_ID);
      return;
    }

    const toastContent = (
      <div className="flex flex-col gap-1.5 text-xs">
        <span className="leading-relaxed">{t(clerkSyncError)}</span>
        <button
          type="button"
          onClick={() => {
            toast.dismiss(CLERK_SYNC_TOAST_ID);
            clerkSyncSignOutRef.current?.();
          }}
          className="self-start text-[11px] font-medium underline hover:opacity-80 cursor-pointer"
        >
          {t('Sign out Clerk session')}
        </button>
      </div>
    );

    if (toast.isActive(CLERK_SYNC_TOAST_ID)) {
      toast.update(CLERK_SYNC_TOAST_ID, { render: toastContent });
    } else {
      toast.error(toastContent, {
        toastId: CLERK_SYNC_TOAST_ID,
        autoClose: 7000,
        closeOnClick: false
      });
    }
  }, [clerkSyncError]);

  const handleInvoiceCreated = (newInvoice, scope = 'invoices') => {
    setEditingInvoice(null);
    setEditingAddSale(null);
    if (newInvoice) {
      setInvoices(prev => applyOptimisticInvoiceCreate(prev, newInvoice));
      setProducts(prev => applyOptimisticStockDeduction(prev, newInvoice.items));
    }
    setActiveReceiptInvoice(newInvoice);
    refreshAndBroadcast(scope);
  };

  const handleInvoiceUpdated = (updatedInvoice, scope = 'invoices') => {
    setEditingInvoice(null);
    setEditingAddSale(null);
    if (updatedInvoice) {
      setInvoices(prev => applyOptimisticInvoiceUpdate(prev, updatedInvoice));
    }
    setActiveReceiptInvoice(updatedInvoice);
    refreshAndBroadcast(scope);
  };

  // Sync only the active tab's stale domains on tab navigation (skips duplicates & recent data)
  useEffect(() => {
    if (!currentUser) return;
    fetchAllData({
      domains: resolveSyncDomainsForTab(currentTab),
      silent: true,
      force: false,
      maxAgeMs: 30000
    });
    if (!settledDomains.has('financialAccounts') || !isDomainEligibleForSession('financialAccounts', currentUser.role, subscriptionRef.current)) {
      fetchInvoiceDefaultBank(null, { force: false, maxAgeMs: 30000 });
    }
  }, [currentTab, currentUser?.id]);

  // Live cross-tab sync + visibility resume sync (no background polling loop)
  useEffect(() => {
    if (!currentUser) return;

    const handleVisibility = () => {
      if (document.visibilityState !== 'visible' || !currentUserRef.current) return;
      fetchAllData({
        domains: resolveSyncDomainsForTab(currentTabRef.current),
        silent: true,
        force: false,
        maxAgeMs: 60000
      });
      fetchInvoiceDefaultBank(null, { force: false, maxAgeMs: 60000 });
    };

    document.addEventListener('visibilitychange', handleVisibility);

    const unsubscribe = subscribeDataChanges((payload) => {
      if (!currentUserRef.current) return;
      const scope = payload?.scope;
      fetchAllData({
        domains: resolveSyncDomainsForScope(scope),
        silent: true,
        force: true
      });
      if (scope === 'cashBank' || scope === 'all') {
        fetchInvoiceDefaultBank(null, { force: true });
      }
    });

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      unsubscribe();
    };
  }, [currentUser?.id]);

  const handleEditInvoice = (inv) => {
    if (inv?.source === 'add_sale' || inv?.source === 'converted_draft' || inv?.source === 'converted_quotation' || inv?.source === 'import') {
      if (!isTabAllowedForRole('add-sale', currentUser?.role)) return;
      setEditingAddSale(inv);
      setCurrentTab('add-sale');
      window.history.pushState({ tab: 'add-sale' }, '', '/add-sale');
    } else if (isTabAllowedForRole('pos', currentUser?.role)) {
      setEditingInvoice(inv);
      navigateToTab('pos');
    }
  };

  const handleOpenAddSale = ({ sale = null } = {}) => {
    if (!isTabAllowedForRole('add-sale', currentUser?.role)) return;
    setEditingAddSale(sale);
    setCurrentTab('add-sale');
    window.history.pushState({ tab: 'add-sale' }, '', '/add-sale');
  };

  const handleStartReturnFromInvoice = (inv) => {
    if (!isTabAllowedForRole('sell-return', currentUser?.role)) return;
    setReturnTargetInvoice(inv);
    setCurrentTab('sell-return');
    window.history.pushState({ tab: 'sell-return' }, '', '/sell-return');
  };

  const handleCancelEdit = () => {
    setEditingInvoice(null);
  };

  // Sync project-wide theme accent & light/dark mode (always brand defaults when logged out)
  useEffect(() => {
    const sessionTheme = resolveSessionTheme({
      isAuthenticated: Boolean(currentUser),
      settings,
    });
    applyTheme(sessionTheme, { persistLocal: Boolean(currentUser) });
  }, [currentUser, settings?.themeColor, settings?.themeVersion, settings?.themeMode]);

  // React to OS theme changes when set to 'system'
  useEffect(() => {
    if (!currentUser || (settings?.themeMode || DEFAULT_THEME_MODE) !== 'system' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = () => {
      applyTheme(
        {
          themeColor: settings?.themeColor || DEFAULT_THEME_COLOR,
          themeMode: 'system'
        },
        { persistLocal: false }
      );
    };
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, [currentUser, settings?.themeMode, settings?.themeColor]);

  // Quick header Light/Dark toggle (syncs UI immediately & persists to DB for admins + localStorage, rolling back on error)
  const handleToggleThemeMode = async () => {
    const prevMode = settings?.themeMode || DEFAULT_THEME_MODE;
    const prevColor = settings?.themeColor || DEFAULT_THEME_COLOR;
    const currentEffective = resolveEffectiveMode(prevMode);
    const nextMode = currentEffective === 'dark' ? 'light' : 'dark';
    setSettings(prev => ({ ...prev, themeMode: nextMode }));
    applyTheme({ themeColor: prevColor, themeMode: nextMode }, { persistLocal: true });

    if (!canManageStaff(currentUser?.role)) return;

    const revertTheme = (errMsg) => {
      setSettings(prev => ({ ...prev, themeMode: prevMode }));
      applyTheme({ themeColor: prevColor, themeMode: prevMode }, { persistLocal: true });
      toast.error(errMsg || t('Failed to save settings'));
    };

    try {
      const authToken = token || localStorage.getItem('ezo_token');
      const res = await apiClient.put(
        '/api/settings',
        { themeMode: nextMode },
        {
          silent: true,
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : {}
        }
      );
      const data = getApiData(res);
      if (res.ok && data.success && data.settings) {
        setSettings(data.settings);
        broadcastDataChange('settings');
      } else {
        revertTheme(data?.message ? t(data.message) : t('Failed to save settings'));
      }
    } catch {
      revertTheme(t('Failed to save settings'));
    }
  };

  // Quick header / settings language switch (persists locally immediately & syncs to DB for admins, rolling back on error)
  const handleChangeLanguage = async (nextLang) => {
    const prevLang = sanitizeLanguage(settings?.language || language || DEFAULT_LANGUAGE);
    const cleanLang = setLanguage(nextLang, { persistLocal: true, source: 'user' });
    setSettings((prev) => ({ ...prev, language: cleanLang }));

    if (!canManageStaff(currentUser?.role)) return;

    const revertLanguage = (errMsg) => {
      setLanguage(prevLang, { persistLocal: true, source: 'user' });
      setSettings((prev) => ({ ...prev, language: prevLang }));
      toast.error(errMsg || t('Failed to save settings'));
    };

    try {
      const authToken = token || localStorage.getItem('ezo_token');
      const res = await apiClient.put(
        '/api/settings',
        { language: cleanLang },
        {
          silent: true,
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : {}
        }
      );
      const data = getApiData(res);
      if (res.ok && data.success && data.settings) {
        lastServerLanguageRef.current = sanitizeLanguage(data.settings.language);
        setSettings(data.settings);
        broadcastDataChange('settings');
      } else {
        revertLanguage(data?.message ? t(data.message) : t('Failed to save settings'));
      }
    } catch {
      revertLanguage(t('Failed to save settings'));
    }
  };

  // Watch /api/* responses for subscription expiry / plan tier / staff limit guards
  useEffect(() => {
    if (!currentUser) return undefined;
    return subscribeSubscriptionGuard((payload) => {
      if (payload.subscription) {
        setSubscription(payload.subscription);
        subscriptionRef.current = payload.subscription;
      }
      setSubscriptionModal({
        code: payload.code,
        requiredPlan: payload.requiredPlan || null,
        title:
          payload.code === 'SUBSCRIPTION_EXPIRED'
            ? 'Subscription Expired — Read-Only Mode'
            : payload.code === 'STAFF_LIMIT_REACHED'
            ? 'Staff Seat Limit Reached'
            : 'Plan Upgrade Required',
        message: payload.message || 'Please upgrade your subscription plan to continue.'
      });
    });
  }, [currentUser?.id]);

  // Update document title dynamically
  useEffect(() => {
    if (!currentUser) {
      if (publicViewState.view === 'support' && !clerkPendingInfo && !clerkSyncError) {
        document.title = t('Support & Help Center | DailyBikri');
      } else if (SHOW_PUBLIC_PRICING_PAGE && publicViewState.view === 'pricing' && !clerkPendingInfo && !clerkSyncError) {
        document.title = t('Pricing & Subscription Plans | DailyBikri');
      } else if (publicViewState.view === 'features' && !clerkPendingInfo && !clerkSyncError) {
        document.title = t('Features & Modules | DailyBikri');
      } else if (publicViewState.view === 'website' && !clerkPendingInfo && !clerkSyncError) {
        document.title =
          publicViewState.section === 'download'
            ? t('Download Android APK | DailyBikri POS & GST Billing')
            : t('DailyBikri — Retail POS, GST Billing, Inventory & Digital Khata');
      } else {
        document.title =
          publicViewState.initialMode === 'register'
            ? t('Register Store | DailyBikri')
            : publicViewState.initialMode === 'forgot-password'
              ? t('Reset Password | DailyBikri')
              : t('Sign In | DailyBikri');
      }
      return;
    }
    if (isExplicitWebsiteRoute(window.location.pathname)) {
      document.title = isSupportPath(window.location.pathname)
        ? t('Support & Help Center | DailyBikri')
        : SHOW_PUBLIC_PRICING_PAGE && isPricingPath(window.location.pathname)
          ? t('Pricing & Subscription Plans | DailyBikri')
          : isFeaturesPath(window.location.pathname)
            ? t('Features & Modules | DailyBikri')
            : isDownloadPath(window.location.pathname)
              ? t('Download Android APK | DailyBikri POS & GST Billing')
              : t('DailyBikri — Retail POS, GST Billing, Inventory & Digital Khata');
      return;
    }
    const store = settings?.storeName || '';
    const titles = {
      'all-sales': 'All Sales',
      'add-sale': 'Add Sale',
      pos: 'POS Billing',
      'sell-return': 'Sell Return',
      'purchase-entry': 'Purchase Entry',
      'purchase-invoices': 'Purchase Invoice',
      'purchase-return': 'Purchase Return',
      'purchase-payment': 'Purchase Payment',
      'purchase-history': 'Purchase History',
      suppliers: 'Add / Edit Supplier',
      'supplier-ledger': 'Supplier Ledger',
      'supplier-outstanding': 'Supplier Outstanding',
      'supplier-payments': 'Supplier Payment History',
      'supplier-purchases': 'Supplier Purchase History',
      rojgar: 'Workers & Daily Attendance',
      'rojgar-ledger': 'Worker Ledger & Upad',
      'rojgar-payroll': 'Payroll Summary',
      expenses: 'Add / Edit Expenses',
      'expense-categories': 'Expense Categories',
      'expense-period': 'Daily / Monthly Expenses',
      'recurring-expenses': 'Recurring Expenses',
      'expense-reports': 'Expense Reports',
      'cash-transactions': 'Cash In / Cash Out',
      'bank-accounts': 'Bank Accounts',
      'upi-accounts': 'UPI Accounts',
      'bank-transfers': 'Bank Deposit / Withdrawal',
      'cash-bank-book': 'Cash Book / Bank Book',
      'daily-closing': 'Daily Closing Balance',
      'chart-of-accounts': 'Chart of Accounts',
      'journal-entries': 'Journal Entries',
      'general-ledger': 'General Ledger',
      'trial-balance': 'Trial Balance',
      'profit-and-loss': 'Profit & Loss',
      'balance-sheet': 'Balance Sheet',
      'debit-credit-notes': 'Debit / Credit Note',
      inventory: 'Inventory',
      khata: 'Khata (Udhaar)',
      invoices: 'All Sales',
      reports: 'Reports & Analytics',
      dashboard: 'Dashboard',
      staff: 'Staff & Roles',
      subscription: 'Plans & Subscriptions',
      settings: 'Settings'
    };
    document.title = store
      ? `${t(titles[currentTab] || 'POS Billing')} | ${store}`
      : t(titles[currentTab] || 'POS Billing');
  }, [
    currentUser,
    currentTab,
    settings?.storeName,
    publicViewState.view,
    publicViewState.initialMode,
    publicViewState.section,
    clerkPendingInfo,
    clerkSyncError,
    language,
    t
  ]);

  const canReadFullFinancialAccounts = isDomainEligibleForSession(
    'financialAccounts',
    currentUser?.role,
    subscription
  );

  const effectiveInvoiceFinancialAccounts = useMemo(() => {
    if (canReadFullFinancialAccounts && settledDomains.has('financialAccounts')) {
      return financialAccounts;
    }
    if (invoiceDefaultBank) {
      return [
        {
          accountType: 'BANK',
          status: 'ACTIVE',
          isDefault: true,
          ...invoiceDefaultBank
        }
      ];
    }
    return financialAccounts;
  }, [canReadFullFinancialAccounts, settledDomains, financialAccounts, invoiceDefaultBank]);

  const defaultBankDetail = useMemo(
    () => resolveDefaultBankAccount(effectiveInvoiceFinancialAccounts),
    [effectiveInvoiceFinancialAccounts]
  );

  const isViewingSupportPage =
    (!currentUser && publicViewState.view === 'support' && !clerkPendingInfo && !clerkSyncError) ||
    (Boolean(currentUser) && typeof window !== 'undefined' && isSupportPath(window.location.pathname));

  const isViewingPricingPage =
    SHOW_PUBLIC_PRICING_PAGE &&
    ((!currentUser && publicViewState.view === 'pricing' && !clerkPendingInfo && !clerkSyncError) ||
      (Boolean(currentUser) && typeof window !== 'undefined' && isPricingPath(window.location.pathname)));

  const isViewingFeaturesPage =
    (!currentUser && publicViewState.view === 'features' && !clerkPendingInfo && !clerkSyncError) ||
    (Boolean(currentUser) && typeof window !== 'undefined' && isFeaturesPath(window.location.pathname));

  const isViewingPublicWebsite =
    (!currentUser && publicViewState.view === 'website' && !clerkPendingInfo && !clerkSyncError) ||
    (Boolean(currentUser) &&
      typeof window !== 'undefined' &&
      isExplicitWebsiteRoute(window.location.pathname) &&
      !isSupportPath(window.location.pathname) &&
      (!SHOW_PUBLIC_PRICING_PAGE || !isPricingPath(window.location.pathname)) &&
      !isFeaturesPath(window.location.pathname));

  const isModuleUnlocked =
    !subscription ||
    subscription.isPlatformAdmin ||
    isTabUnlockedForSubscription(currentTab, subscription);
  const activeRequiredDomains = useMemo(() => {
    if (!currentUser || !isModuleUnlocked) return [];
    return resolveSyncDomainsForTab(currentTab).filter((domain) =>
      isDomainEligibleForSession(domain, currentUser.role, subscription)
    );
  }, [currentUser, currentTab, subscription, isModuleUnlocked]);
  const notifyOptimisticError = useCallback(
    (msg) => {
      toast.error(msg || t('Operation failed'));
    },
    [t]
  );
  const isTabWaitingForData =
    Boolean(currentUser) &&
    currentTab !== 'subscription' &&
    isModuleUnlocked &&
    activeRequiredDomains.some((domain) => !settledDomains.has(domain));

  // If still checking existing token or loading Clerk session on load (don't block public website if no token)
  if (
    authChecking ||
    clerkSyncing ||
    (clerkEnabled &&
      !clerkSession?.isLoaded &&
      !isViewingPublicWebsite &&
      !isViewingSupportPage &&
      !isViewingPricingPage &&
      !isViewingFeaturesPage)
  ) {
    const pathname = typeof window !== 'undefined' ? window.location.pathname : '';
    const hasStoredToken =
      typeof window !== 'undefined' && Boolean(window.localStorage.getItem('ezo_token'));
    if (!isAuthPath(pathname) && (hasStoredToken || clerkSyncing || clerkSession?.isSignedIn)) {
      return <AppShellSkeleton tab={currentTab} />;
    }
    return <AuthScreenSkeleton />;
  }

  // Dedicated Public Features Landing Page ("/features")
  if (isViewingFeaturesPage) {
    return (
      <Suspense fallback={<FullPageFallback variant="public" />}>
        <FeaturesLanding
          currentUser={currentUser}
          initialSection={publicViewState.section}
          onOpenHome={(section = null) => openWebsitePage(section)}
          onOpenFeatures={(section = null) => openFeaturesPage(false, section)}
          onOpenPricing={() => openPricingPage()}
          onOpenSupport={() => openSupportPage()}
          onBookDemo={() => openSupportPage({ demo: true })}
          onOpenLogin={(mode = 'signin') => openLoginPage(mode)}
          onOpenApp={(targetTabOverride = null) => {
            const targetTab = resolveAllowedTab(
              targetTabOverride || intendedRouteRef.current || getDefaultTabForRole(currentUser?.role),
              currentUser?.role
            );
            intendedRouteRef.current = null;
            navigateToTab(targetTab, false, currentUser?.role);
          }}
        />
      </Suspense>
    );
  }

  // Dedicated Public Pricing Landing Page ("/pricing" or "/plans")
  if (isViewingPricingPage) {
    return (
      <Suspense fallback={<FullPageFallback variant="public" />}>
        <PricingLanding
          currentUser={currentUser}
          onOpenHome={(section = null) => openWebsitePage(section)}
          onOpenFeatures={(section = null) => openFeaturesPage(false, section)}
          onOpenSupport={() => openSupportPage()}
          onBookDemo={() => openSupportPage({ demo: true })}
          onOpenLogin={(mode = 'signin') => openLoginPage(mode)}
          onOpenApp={(targetTabOverride = null) => {
            const targetTab = resolveAllowedTab(
              targetTabOverride || intendedRouteRef.current || getDefaultTabForRole(currentUser?.role),
              currentUser?.role
            );
            intendedRouteRef.current = null;
            navigateToTab(targetTab, false, currentUser?.role);
          }}
        />
      </Suspense>
    );
  }

  // Dedicated Public Support Landing Page ("/support" or "/help")
  if (isViewingSupportPage) {
    return (
      <Suspense fallback={<FullPageFallback variant="public" />}>
        <SupportLanding
          currentUser={currentUser}
          settings={settings}
          demoIntent={publicViewState.demoIntent === true}
          onOpenHome={(section = null) => openWebsitePage(section)}
          onOpenFeatures={(section = null) => openFeaturesPage(false, section)}
          onOpenPricing={() => openPricingPage()}
          onOpenLogin={(mode = 'signin') => openLoginPage(mode)}
          onOpenApp={() => {
            const targetTab = resolvePostLoginRoute(intendedRouteRef.current, currentUser?.role);
            intendedRouteRef.current = null;
            navigateToTab(targetTab, false, currentUser?.role);
          }}
        />
      </Suspense>
    );
  }

  // Public Website ("/" when logged out, or "/download" / "/website")
  if (isViewingPublicWebsite) {
    return (
      <Suspense fallback={<FullPageFallback variant="public" />}>
        <WebsiteLanding
          currentUser={currentUser}
          initialSection={
            typeof window !== 'undefined' && isDownloadPath(window.location.pathname)
              ? 'download'
              : publicViewState.section
          }
          onOpenFeatures={(section = null) => openFeaturesPage(false, section)}
          onOpenPricing={() => openPricingPage()}
          onOpenSupport={() => openSupportPage()}
          onBookDemo={() => openSupportPage({ demo: true })}
          onOpenLogin={(mode = 'signin') => openLoginPage(mode)}
          onOpenApp={() => {
            const targetTab = resolvePostLoginRoute(intendedRouteRef.current, currentUser?.role);
            intendedRouteRef.current = null;
            navigateToTab(targetTab, false, currentUser?.role);
          }}
        />
      </Suspense>
    );
  }

  // If not logged in, show Login / Register / Forgot Password Screen
  if (!currentUser) {
    if (publicViewState.initialMode === 'register') {
      return (
        <Suspense fallback={<FullPageFallback variant="auth" />}>
          <RegisterScreen
            clerkEnabled={clerkEnabled}
            clerkPendingInfo={clerkPendingInfo}
            onCheckClerkApproval={() => syncClerkSession({ force: true })}
            onClerkSignOut={handleClerkSignOut}
            onSwitchToLogin={() => openLoginPage('signin')}
          />
        </Suspense>
      );
    }

    if (publicViewState.initialMode === 'forgot-password') {
      return (
        <Suspense fallback={<FullPageFallback variant="auth" />}>
          <ForgotPasswordScreen
            clerkEnabled={clerkEnabled}
            clerkPendingInfo={clerkPendingInfo}
            onCheckClerkApproval={() => syncClerkSession({ force: true })}
            onClerkSignOut={handleClerkSignOut}
            onSwitchToLogin={() => openLoginPage('signin')}
            onResetSuccess={({ identifier, message }) => {
              setAuthNotice({ identifier: identifier || '', message: message || '' });
              openLoginPage('signin');
            }}
          />
        </Suspense>
      );
    }

    return (
      <Suspense fallback={<FullPageFallback variant="auth" />}>
        <LoginScreen
          onLoginSuccess={handleLoginSuccess}
          clerkEnabled={clerkEnabled}
          clerkPendingInfo={clerkPendingInfo}
          onCheckClerkApproval={() => syncClerkSession({ force: true })}
          onClerkSignOut={handleClerkSignOut}
          onSwitchToRegister={() => openLoginPage('register')}
          onSwitchToForgotPassword={() => openLoginPage('forgot-password')}
          initialIdentifier={authNotice?.identifier || ''}
          initialSuccessMsg={authNotice?.message || ''}
        />
      </Suspense>
    );
  }

  const canOpenSubscriptionTab = Boolean(
    isTabAllowedForRole('subscription', currentUser?.role) &&
      isSubscriptionUiVisibleForRole(currentUser?.role)
  );
  const requiredTierForLockedTab = !isModuleUnlocked ? getRequiredPlanForTab(currentTab) : null;
  const requiredPlanForLockedTab = requiredTierForLockedTab ? getPlanDefinition(requiredTierForLockedTab) : null;
  const isSubscriptionLockedOverlay =
    Boolean(subscription?.isExpired) &&
    !subscription?.isPlatformAdmin &&
    !readOnlyDismissed &&
    currentTab !== 'subscription';

  return (
    <OptimisticProvider
      domainsRef={optimisticDomainsRef}
      settersRef={optimisticSettersRef}
      refreshScope={refreshAndBroadcast}
      notifyError={notifyOptimisticError}
      pendingOpsRef={pendingOptimisticOpsRef}
    >
      <Suspense fallback={<FullPageFallback variant="app" tab={currentTab} />}>
        <AppLayout
          currentUser={currentUser}
          settings={settings}
          subscription={subscription}
          currentTab={currentTab}
          onTabChange={navigateToTab}
          onLogout={handleLogout}
          onToggleThemeMode={handleToggleThemeMode}
          onChangeLanguage={handleChangeLanguage}
          pendingAdminCount={pendingAdminCount}
          pendingUpgradeCount={pendingUpgradeCount}
          loading={loading || isTabWaitingForData}
        >
          <Suspense fallback={<TabFallback tab={currentTab} />}>
        {currentTab === 'subscription' && canOpenSubscriptionTab && (
          <SubscriptionScreen
            currentUser={currentUser}
            token={token}
            subscription={subscription}
            onSubscriptionChanged={(nextSub, nextPendingCount) => {
              if (nextSub) {
                setSubscription(nextSub);
                subscriptionRef.current = nextSub;
                if (!nextSub.isExpired) setReadOnlyDismissed(false);
              }
              if (typeof nextPendingCount === 'number') {
                setPendingUpgradeCount(nextPendingCount);
              }
            }}
            onNavigateTab={navigateToTab}
          />
        )}

        {currentTab !== 'subscription' && !isModuleUnlocked && requiredPlanForLockedTab && (
          <div className="max-w-2xl mx-auto my-8 bg-white rounded-2xl border border-gray-200/90 shadow-xs p-6 sm:p-8 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center mx-auto">
              <LuLock className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-gray-100 text-gray-700 border border-gray-200">
                {t('Current Plan')}: {t(subscription?.planName || 'Base Plan')}
              </span>
              <h3 className="text-lg font-bold text-gray-900">
                {t('Unlock this module with {{plan}}', { plan: t(requiredPlanForLockedTab.name) })}
              </h3>
              <p className="text-xs sm:text-sm text-gray-500 max-w-md mx-auto">
                {t(requiredPlanForLockedTab.tagline)}
                {SHOW_STORE_PLAN_PAGE && (
                  <>
                    . {t('Available in')}{' '}
                    {(requiredPlanForLockedTab.durations || [])
                      .map((d) => `${d.months === 12 ? t('1 Year') : t('{{months}} Mo', { months: d.months })}: ${formatInrAmount(d.priceInr)}`)
                      .join(' • ')}
                  </>
                )}
                .
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
              {canOpenSubscriptionTab ? (
                <button
                  type="button"
                  onClick={() => navigateToTab('subscription')}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-gray-900 hover:bg-gray-800 text-white text-xs font-semibold cursor-pointer shadow-xs"
                >
                  <span>{t('View Plans & Request Upgrade')}</span>
                  <LuArrowUpRight className="w-[18px] h-[18px]" />
                </button>
              ) : SHOW_STORE_PLAN_PAGE ? (
                <span className="text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 px-3 py-2 rounded-lg">
                  {t('Please ask your Store Admin to upgrade to {{plan}}.', { plan: t(requiredPlanForLockedTab.name) })}
                </span>
              ) : null}
              <button
                type="button"
                onClick={() => navigateToTab(getDefaultTabForRole(currentUser?.role))}
                className="px-4 py-2.5 rounded-xl border border-gray-200 text-xs font-medium text-gray-700 hover:bg-gray-50 cursor-pointer"
              >
                {t('Back to POS')}
              </button>
            </div>
          </div>
        )}

        {currentTab !== 'subscription' && isModuleUnlocked && (
          <>
        {(currentTab === 'all-sales' || currentTab === 'invoices') && isTabAllowedForRole('all-sales', currentUser?.role) && (
          <InvoicesScreen
            invoices={invoices}
            products={products}
            customers={customers}
            financialAccounts={financialAccounts}
            settings={settings}
            token={token}
            userRole={currentUser?.role}
            onRefresh={() => refreshAndBroadcast('invoices')}
            onSelectInvoice={(inv) => setActiveReceiptInvoice(inv)}
            onEditInvoice={isTabAllowedForRole('add-sale', currentUser?.role) || isTabAllowedForRole('pos', currentUser?.role) ? handleEditInvoice : undefined}
            onAddSale={isTabAllowedForRole('add-sale', currentUser?.role) ? () => handleOpenAddSale() : undefined}
            onReturnSale={isTabAllowedForRole('sell-return', currentUser?.role) ? handleStartReturnFromInvoice : undefined}
          />
        )}

        {currentTab === 'add-sale' && isTabAllowedForRole('add-sale', currentUser?.role) && (
          <AddSaleScreen
            products={products}
            customers={customers}
            financialAccounts={financialAccounts}
            settings={settings}
            token={token}
            userRole={currentUser?.role}
            editingSale={editingAddSale}
            onRefresh={() => refreshAndBroadcast('sales')}
            onOpenReceipt={setActiveReceiptInvoice}
            onClearContext={() => setEditingAddSale(null)}
            onInvoiceCreated={(inv) => {
              handleInvoiceCreated(inv, 'sales');
              navigateToTab('all-sales');
            }}
            onInvoiceUpdated={(inv) => {
              handleInvoiceUpdated(inv, 'sales');
              navigateToTab('all-sales');
            }}
            onNavigateTab={navigateToTab}
          />
        )}

        {currentTab === 'sell-return' && isTabAllowedForRole('sell-return', currentUser?.role) && (
          <SellReturnScreen
            sellReturns={sellReturns}
            invoices={invoices}
            products={products}
            customers={customers}
            financialAccounts={financialAccounts}
            settings={settings}
            token={token}
            initialInvoice={returnTargetInvoice}
            onClearInitialInvoice={() => setReturnTargetInvoice(null)}
            onPreviewDoc={(docObj) => setActiveReceiptInvoice(docObj)}
            onRefresh={() => refreshAndBroadcast('returns')}
          />
        )}

        {currentTab === 'purchase-entry' && isTabAllowedForRole('purchase-entry', currentUser?.role) && (
          <PurchaseEntryScreen
            products={products}
            suppliers={suppliers}
            financialAccounts={effectiveInvoiceFinancialAccounts}
            settings={settings}
            token={token}
            editingPurchase={editingPurchase}
            onClearEdit={() => setEditingPurchase(null)}
            onRefresh={() => refreshAndBroadcast('purchases')}
            onOpenPurchaseDoc={setActivePurchaseDoc}
            onSupplierCreated={() => {}}
            onPurchaseCreated={() => {}}
            onPurchaseUpdated={() => {
              navigateToTab('purchase-invoices');
            }}
          />
        )}

        {currentTab === 'purchase-invoices' && isTabAllowedForRole('purchase-invoices', currentUser?.role) && (
          <PurchaseInvoicesScreen
            purchases={purchases}
            financialAccounts={effectiveInvoiceFinancialAccounts}
            token={token}
            onRefresh={() => refreshAndBroadcast('purchases')}
            onSelectPurchaseDoc={(docObj) => setActivePurchaseDoc(docObj)}
            onAddPurchase={isTabAllowedForRole('purchase-entry', currentUser?.role) ? () => {
              setEditingPurchase(null);
              navigateToTab('purchase-entry');
            } : undefined}
            onEditPurchase={isTabAllowedForRole('purchase-entry', currentUser?.role) ? (pur) => {
              setEditingPurchase(pur);
              setCurrentTab('purchase-entry');
              window.history.pushState({ tab: 'purchase-entry' }, '', '/purchase-entry');
            } : undefined}
            onReturnPurchase={isTabAllowedForRole('purchase-return', currentUser?.role) ? (pur) => {
              setPurchaseReturnTarget(pur);
              setCurrentTab('purchase-return');
              window.history.pushState({ tab: 'purchase-return' }, '', '/purchase-return');
            } : undefined}
            onPayPurchase={isTabAllowedForRole('purchase-payment', currentUser?.role) ? (pur) => {
              setPurchasePayTarget(pur);
              setCurrentTab('purchase-payment');
              window.history.pushState({ tab: 'purchase-payment' }, '', '/purchase-payment');
            } : undefined}
          />
        )}

        {currentTab === 'purchase-return' && isTabAllowedForRole('purchase-return', currentUser?.role) && (
          <PurchaseReturnScreen
            purchaseReturns={purchaseReturns}
            purchases={purchases}
            products={products}
            suppliers={suppliers}
            token={token}
            initialPurchase={purchaseReturnTarget}
            onClearInitialPurchase={() => setPurchaseReturnTarget(null)}
            onPreviewDoc={setActivePurchaseDoc}
            onRefresh={() => refreshAndBroadcast('purchaseReturns')}
          />
        )}

        {currentTab === 'purchase-payment' && isTabAllowedForRole('purchase-payment', currentUser?.role) && (
          <PurchasePaymentScreen
            suppliers={suppliers}
            purchases={purchases}
            purchasePayments={purchasePayments}
            financialAccounts={effectiveInvoiceFinancialAccounts}
            token={token}
            initialPurchaseTarget={purchasePayTarget}
            onClearInitialTarget={() => setPurchasePayTarget(null)}
            onPreviewDoc={setActivePurchaseDoc}
            onRefresh={() => refreshAndBroadcast('purchasePayments')}
          />
        )}

        {currentTab === 'purchase-history' && isTabAllowedForRole('purchase-history', currentUser?.role) && (
          <PurchaseHistoryScreen
            purchases={purchases}
            purchaseReturns={purchaseReturns}
            purchasePayments={purchasePayments}
            suppliers={suppliers}
            products={products}
            settings={settings}
            onSelectPurchaseDoc={(docObj) => setActivePurchaseDoc(docObj)}
          />
        )}

        {currentTab === 'suppliers' && isTabAllowedForRole('suppliers', currentUser?.role) && (
          <SupplierDirectoryScreen
            suppliers={suppliers}
            purchases={purchases}
            token={token}
            onRefresh={() => refreshAndBroadcast('suppliers')}
            onOpenLedger={(sup) => handleOpenSupplierTab('supplier-ledger', sup)}
            onOpenOutstanding={(sup) => handleOpenSupplierTab('supplier-outstanding', sup)}
            onOpenPayments={(sup) => handleOpenSupplierTab('supplier-payments', sup)}
            onOpenPurchases={(sup) => handleOpenSupplierTab('supplier-purchases', sup)}
          />
        )}

        {currentTab === 'supplier-ledger' && isTabAllowedForRole('supplier-ledger', currentUser?.role) && (
          <SupplierLedgerScreen
            suppliers={suppliers}
            financialAccounts={effectiveInvoiceFinancialAccounts}
            settings={settings}
            token={token}
            initialSupplier={supplierTarget}
            onClearInitialSupplier={() => setSupplierTarget(null)}
            onRefresh={() => refreshAndBroadcast('suppliers')}
          />
        )}

        {currentTab === 'supplier-outstanding' && isTabAllowedForRole('supplier-outstanding', currentUser?.role) && (
          <SupplierOutstandingScreen
            suppliers={suppliers}
            purchases={purchases}
            financialAccounts={effectiveInvoiceFinancialAccounts}
            token={token}
            initialSupplier={supplierTarget}
            onClearInitialSupplier={() => setSupplierTarget(null)}
            onRefresh={() => refreshAndBroadcast('suppliers')}
            onOpenLedger={(sup) => handleOpenSupplierTab('supplier-ledger', sup)}
          />
        )}

        {currentTab === 'supplier-payments' && isTabAllowedForRole('supplier-payments', currentUser?.role) && (
          <SupplierPaymentHistoryScreen
            suppliers={suppliers}
            purchases={purchases}
            purchasePayments={purchasePayments}
            financialAccounts={effectiveInvoiceFinancialAccounts}
            token={token}
            initialSupplier={supplierTarget}
            onClearInitialSupplier={() => setSupplierTarget(null)}
            onPreviewDoc={setActivePurchaseDoc}
            onRefresh={() => refreshAndBroadcast('purchasePayments')}
          />
        )}

        {currentTab === 'supplier-purchases' && isTabAllowedForRole('supplier-purchases', currentUser?.role) && (
          <SupplierPurchaseHistoryScreen
            suppliers={suppliers}
            purchases={purchases}
            purchaseReturns={purchaseReturns}
            initialSupplier={supplierTarget}
            onClearInitialSupplier={() => setSupplierTarget(null)}
            onSelectPurchaseDoc={(docObj) => setActivePurchaseDoc(docObj)}
            onAddPurchase={isTabAllowedForRole('purchase-entry', currentUser?.role) ? () => {
              setEditingPurchase(null);
              navigateToTab('purchase-entry');
            } : undefined}
            onEditPurchase={isTabAllowedForRole('purchase-entry', currentUser?.role) ? (pur) => {
              setEditingPurchase(pur);
              setCurrentTab('purchase-entry');
              window.history.pushState({ tab: 'purchase-entry' }, '', '/purchase-entry');
            } : undefined}
            onReturnPurchase={isTabAllowedForRole('purchase-return', currentUser?.role) ? (pur) => {
              setPurchaseReturnTarget(pur);
              setCurrentTab('purchase-return');
              window.history.pushState({ tab: 'purchase-return' }, '', '/purchase-return');
            } : undefined}
          />
        )}

        {currentTab === 'rojgar' && isTabAllowedForRole('rojgar', currentUser?.role) && (
          <RojgarWorkersScreen
            workers={rojgarWorkers}
            entries={rojgarEntries}
            token={token}
            settings={settings}
            financialAccounts={effectiveInvoiceFinancialAccounts}
            onRefresh={() => refreshAndBroadcast('rojgar')}
            onOpenLedger={(w) => handleOpenRojgarLedger(w)}
            onOpenPayroll={() => navigateToTab('rojgar-payroll')}
          />
        )}

        {currentTab === 'rojgar-ledger' && isTabAllowedForRole('rojgar-ledger', currentUser?.role) && (
          <RojgarLedgerScreen
            workers={rojgarWorkers}
            entries={rojgarEntries}
            settings={settings}
            token={token}
            financialAccounts={effectiveInvoiceFinancialAccounts}
            initialWorker={rojgarWorkerTarget}
            onClearInitialWorker={() => setRojgarWorkerTarget(null)}
            onRefresh={() => refreshAndBroadcast('rojgar')}
          />
        )}

        {currentTab === 'rojgar-payroll' && isTabAllowedForRole('rojgar-payroll', currentUser?.role) && (
          <RojgarPayrollScreen
            workers={rojgarWorkers}
            entries={rojgarEntries}
            token={token}
            financialAccounts={effectiveInvoiceFinancialAccounts}
            onRefresh={() => refreshAndBroadcast('rojgar')}
            onOpenLedger={(w) => handleOpenRojgarLedger(w)}
          />
        )}

        {currentTab === 'expenses' && isTabAllowedForRole('expenses', currentUser?.role) && (
          <ExpenseEntryScreen
            expenses={expenses}
            categories={expenseCategories}
            suppliers={suppliers}
            financialAccounts={financialAccounts}
            initialCategory={expenseCategoryTarget}
            onClearInitialCategory={() => setExpenseCategoryTarget(null)}
            token={token}
            onRefresh={() => refreshAndBroadcast('expenses')}
            onOpenCategories={() => navigateToTab('expense-categories')}
            onOpenReports={() => navigateToTab('expense-reports')}
          />
        )}

        {currentTab === 'expense-categories' && isTabAllowedForRole('expense-categories', currentUser?.role) && (
          <ExpenseCategoriesScreen
            expenses={expenses}
            categories={expenseCategories}
            token={token}
            onRefresh={() => refreshAndBroadcast('expenseCategories')}
            onOpenCategoryExpenses={(catObj) => {
              const validTab = resolveAllowedTab('expenses', currentUser?.role);
              setExpenseCategoryTarget(validTab === 'expenses' ? (catObj || null) : null);
              navigateToTab(validTab);
            }}
          />
        )}

        {currentTab === 'expense-period' && isTabAllowedForRole('expense-period', currentUser?.role) && (
          <ExpenseDailyMonthlyScreen
            expenses={expenses}
            categories={expenseCategories}
            suppliers={suppliers}
            financialAccounts={financialAccounts}
            token={token}
            onRefresh={() => refreshAndBroadcast('expenses')}
          />
        )}

        {currentTab === 'recurring-expenses' && isTabAllowedForRole('recurring-expenses', currentUser?.role) && (
          <RecurringExpensesScreen
            recurringExpenses={recurringExpenses}
            categories={expenseCategories}
            suppliers={suppliers}
            token={token}
            onRefresh={() => refreshAndBroadcast('recurringExpenses')}
          />
        )}

        {currentTab === 'expense-reports' && isTabAllowedForRole('expense-reports', currentUser?.role) && (
          <ExpenseReportsScreen
            expenses={expenses}
            categories={expenseCategories}
            recurringExpenses={recurringExpenses}
            onOpenExpenses={() => navigateToTab('expenses')}
          />
        )}

        {currentTab === 'cash-transactions' && isTabAllowedForRole('cash-transactions', currentUser?.role) && (
          <CashInOutScreen
            accounts={financialAccounts}
            cashBankTxns={cashBankTxns}
            invoices={invoices}
            sellReturns={sellReturns}
            purchasePayments={purchasePayments}
            purchaseReturns={purchaseReturns}
            expenses={expenses}
            khataEntries={khataEntries}
            token={token}
            onRefresh={() => refreshAndBroadcast('cashBank')}
          />
        )}

        {currentTab === 'bank-accounts' && isTabAllowedForRole('bank-accounts', currentUser?.role) && (
          <BankAccountsScreen
            accounts={financialAccounts}
            cashBankTxns={cashBankTxns}
            invoices={invoices}
            sellReturns={sellReturns}
            purchasePayments={purchasePayments}
            purchaseReturns={purchaseReturns}
            expenses={expenses}
            khataEntries={khataEntries}
            token={token}
            onRefresh={() => refreshAndBroadcast('cashBank')}
            onOpenBankBook={(acc) => {
              const validTab = resolveAllowedTab('cash-bank-book', currentUser?.role);
              setCashBankBookTarget(
                validTab === 'cash-bank-book' ? { account: acc, bookType: 'BANK' } : { account: null, bookType: '' }
              );
              navigateToTab(validTab);
            }}
            onOpenTransfers={() => navigateToTab('bank-transfers')}
          />
        )}

        {currentTab === 'upi-accounts' && isTabAllowedForRole('upi-accounts', currentUser?.role) && (
          <UpiAccountsScreen
            accounts={financialAccounts}
            cashBankTxns={cashBankTxns}
            invoices={invoices}
            sellReturns={sellReturns}
            purchasePayments={purchasePayments}
            purchaseReturns={purchaseReturns}
            expenses={expenses}
            khataEntries={khataEntries}
            token={token}
            onRefresh={() => refreshAndBroadcast('cashBank')}
            onOpenUpiBook={(acc) => {
              const validTab = resolveAllowedTab('cash-bank-book', currentUser?.role);
              setCashBankBookTarget(
                validTab === 'cash-bank-book' ? { account: acc, bookType: 'UPI' } : { account: null, bookType: '' }
              );
              navigateToTab(validTab);
            }}
          />
        )}

        {currentTab === 'bank-transfers' && isTabAllowedForRole('bank-transfers', currentUser?.role) && (
          <BankTransfersScreen
            accounts={financialAccounts}
            cashBankTxns={cashBankTxns}
            invoices={invoices}
            sellReturns={sellReturns}
            purchasePayments={purchasePayments}
            purchaseReturns={purchaseReturns}
            expenses={expenses}
            khataEntries={khataEntries}
            token={token}
            onRefresh={() => refreshAndBroadcast('cashBank')}
          />
        )}

        {currentTab === 'cash-bank-book' && isTabAllowedForRole('cash-bank-book', currentUser?.role) && (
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
          />
        )}

        {currentTab === 'daily-closing' && isTabAllowedForRole('daily-closing', currentUser?.role) && (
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
            token={token}
            onRefresh={() => refreshAndBroadcast('dailyClosing')}
          />
        )}

        {currentTab === 'chart-of-accounts' && isTabAllowedForRole('chart-of-accounts', currentUser?.role) && (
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
            token={token}
            onOpenGeneralLedger={handleOpenGeneralLedger}
            onRefresh={() => refreshAndBroadcast('accounting')}
          />
        )}

        {currentTab === 'journal-entries' && isTabAllowedForRole('journal-entries', currentUser?.role) && (
          <JournalEntriesScreen
            ledgerAccounts={ledgerAccounts}
            journalEntries={journalEntries}
            token={token}
            onRefresh={() => refreshAndBroadcast('journalEntries')}
          />
        )}

        {currentTab === 'general-ledger' && isTabAllowedForRole('general-ledger', currentUser?.role) && (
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
          />
        )}

        {currentTab === 'trial-balance' && isTabAllowedForRole('trial-balance', currentUser?.role) && (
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
          />
        )}

        {currentTab === 'profit-and-loss' && isTabAllowedForRole('profit-and-loss', currentUser?.role) && (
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
          />
        )}

        {currentTab === 'balance-sheet' && isTabAllowedForRole('balance-sheet', currentUser?.role) && (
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
          />
        )}

        {currentTab === 'debit-credit-notes' && isTabAllowedForRole('debit-credit-notes', currentUser?.role) && (
          <DebitCreditNotesScreen
            accountNotes={accountNotes}
            customers={customers}
            suppliers={suppliers}
            token={token}
            onRefresh={() => refreshAndBroadcast('accountNotes')}
          />
        )}

        {currentTab === 'pos' && isTabAllowedForRole('pos', currentUser?.role) && (
          <POSScreen
            products={products}
            customers={customers}
            financialAccounts={financialAccounts}
            settings={settings}
            userRole={currentUser?.role}
            onInvoiceCreated={handleInvoiceCreated}
            onInvoiceUpdated={handleInvoiceUpdated}
            onOpenReceipt={setActiveReceiptInvoice}
            editingInvoice={editingInvoice}
            onCancelEdit={handleCancelEdit}
            token={token}
            onNavigateTab={navigateToTab}
            onRefresh={() => refreshAndBroadcast('pos')}
          />
        )}

        {currentTab === 'inventory' && isTabAllowedForRole('inventory', currentUser?.role) && (
          <InventoryScreen
            products={products}
            settings={settings}
            canPrintBarcode={isModuleUnlockedForSubscription('barcodePrint', subscription)}
            onRequestUpgrade={canOpenSubscriptionTab ? () => navigateToTab('subscription') : undefined}
            onRefresh={() => refreshAndBroadcast('products')}
            token={token}
          />
        )}

        {currentTab === 'khata' && isTabAllowedForRole('khata', currentUser?.role) && (
          <KhataScreen
            customers={customers}
            invoices={invoices}
            financialAccounts={effectiveInvoiceFinancialAccounts}
            settings={settings}
            onRefresh={() => refreshAndBroadcast('khata')}
            token={token}
          />
        )}

        {currentTab === 'reports' && isTabAllowedForRole('reports', currentUser?.role) && (
          <ReportsScreen
            products={products}
            invoices={invoices}
            sellReturns={sellReturns}
            purchases={purchases}
            purchaseReturns={purchaseReturns}
            customers={customers}
            settings={settings}
            onNavigate={(tab) => navigateToTab(tab)}
            onSelectInvoice={(inv) => setActiveReceiptInvoice(inv)}
            onSelectPurchaseDoc={(docObj) => setActivePurchaseDoc(docObj)}
          />
        )}

        {currentTab === 'dashboard' && isTabAllowedForRole('dashboard', currentUser?.role) && (
          <DashboardScreen
            stats={stats}
            products={products}
            invoices={invoices}
            customers={customers}
            suppliers={suppliers}
            purchases={purchases}
            purchaseReturns={purchaseReturns}
            expenses={expenses}
            rojgarWorkers={rojgarWorkers}
            rojgarEntries={rojgarEntries}
            financialAccounts={financialAccounts}
            cashBankTxns={cashBankTxns}
            sellReturns={sellReturns}
            purchasePayments={purchasePayments}
            khataEntries={khataEntries}
            onNavigate={(tab) => navigateToTab(tab)}
            onSelectInvoice={(inv) => setActiveReceiptInvoice(inv)}
            onOpenSupplierLedger={(sup) => handleOpenSupplierTab('supplier-ledger', sup)}
          />
        )}

        {currentTab === 'staff' && canManageStaff(currentUser?.role) && (
          <StaffScreen
            currentUser={currentUser}
            token={token}
            subscription={subscription}
            onOpenSubscription={canOpenSubscriptionTab ? () => navigateToTab('subscription') : undefined}
            onPendingChanged={(nextCount) =>
              typeof nextCount === 'number'
                ? setPendingAdminCount(nextCount)
                : fetchPendingAdminCount(token, null, { silent: true })
            }
          />
        )}

        {currentTab === 'settings' && isTabAllowedForRole('settings', currentUser?.role) && (
          <SettingsScreen
            settings={settings}
            subscription={subscription}
            defaultBankDetail={defaultBankDetail}
            onOpenBankAccounts={
              isTabAllowedForRole('bank-accounts', currentUser?.role) &&
              isModuleUnlockedForSubscription('cashBank', subscription)
                ? () => navigateToTab('bank-accounts')
                : undefined
            }
            onOpenSubscription={canOpenSubscriptionTab ? () => navigateToTab('subscription') : undefined}
            onUpdateSettings={(newSettings) => {
              if (newSettings?.language) {
                const cleanLang = sanitizeLanguage(newSettings.language);
                lastServerLanguageRef.current = cleanLang;
                setLanguage(cleanLang, { persistLocal: true, source: 'user' });
              }
              setSettings(newSettings);
              lastDomainSyncAtRef.current.settings = Date.now();
              broadcastDataChange('settings');
            }}
            token={token}
          />
        )}
          </>
        )}
          </Suspense>
        </AppLayout>
      </Suspense>

      {/* Trial / Subscription Expired Lock Modal */}
      {isSubscriptionLockedOverlay && (
        <div className="fixed inset-0 z-50 bg-gray-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center shrink-0">
                <LuTriangleAlert className="w-[18px] h-[18px]" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-bold text-gray-900">
                  {subscription?.isTrial ? t('{{days}}-Day Free Trial Expired', { days: TRIAL_DAYS }) : t('Subscription Expired')}
                </h3>
                <p className="text-xs text-gray-600 leading-relaxed">
                  {canOpenSubscriptionTab
                    ? t('Your store is now in read-only mode. Billing, inventory updates, and record edits are locked until you activate a Base, Standard, or Enterprise plan.')
                    : t('Your store subscription has expired. Billing and editing are locked until your Store Admin activates a paid plan.')}
                </p>
              </div>
            </div>

            {SHOW_STORE_PLAN_PAGE && (
              <div className="p-3 rounded-xl bg-gray-50 border border-gray-200 text-xs space-y-1 text-gray-700">
                {SUBSCRIPTION_PLANS.map((plan) => (
                  <div key={plan.id} className="flex justify-between">
                    <span>{t(plan.name)}</span>
                    <span className="font-mono font-semibold">
                      {plan.durations
                        .map((d) => `${formatInrAmount(d.priceInr)} (${d.months === 12 ? t('1y') : t(d.cycle)})`)
                        .join(' • ')}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2 pt-1">
              {canOpenSubscriptionTab ? (
                <button
                  type="button"
                  onClick={() => navigateToTab('subscription')}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-gray-900 hover:bg-gray-800 text-white text-xs font-semibold cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <span>{t('Choose Plan & Upgrade')}</span>
                  <LuArrowUpRight className="w-[18px] h-[18px]" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
                >
                  {t('Sign Out')}
                </button>
              )}
              <button
                type="button"
                onClick={() => setReadOnlyDismissed(true)}
                className="py-2.5 px-4 rounded-xl border border-gray-200 text-xs font-medium text-gray-700 hover:bg-gray-50 cursor-pointer"
              >
                {t('View Read-Only')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Global Subscription / Limit Error Modal */}
      {subscriptionModal && (
        <div className="fixed inset-0 z-50 bg-gray-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 max-w-md w-full p-5 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center shrink-0">
                  <LuLock className="w-[18px] h-[18px]" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-gray-900">{t(subscriptionModal.title)}</h3>
                  <p className="text-xs text-gray-600 mt-1">{t(subscriptionModal.message)}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSubscriptionModal(null)}
                className="p-1 text-gray-400 hover:text-gray-700 cursor-pointer"
              >
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setSubscriptionModal(null)}
                className="px-3.5 py-2 rounded-lg border border-gray-200 text-xs font-medium text-gray-700 hover:bg-gray-50 cursor-pointer"
              >
                {t('Close')}
              </button>
              {canOpenSubscriptionTab && (
                <button
                  type="button"
                  onClick={() => {
                    setSubscriptionModal(null);
                    navigateToTab('subscription');
                  }}
                  className="px-4 py-2 rounded-lg bg-gray-900 hover:bg-gray-800 text-white text-xs font-semibold cursor-pointer flex items-center gap-1"
                >
                  <span>{t('Upgrade Plan')}</span>
                  <LuArrowUpRight className="w-[18px] h-[18px]" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Printable Thermal Receipt Modal */}
      {activeReceiptInvoice && (
        <Suspense fallback={null}>
          <ThermalReceipt
            invoice={activeReceiptInvoice}
            settings={settings}
            financialAccounts={effectiveInvoiceFinancialAccounts}
            products={products}
            onClose={() => setActiveReceiptInvoice(null)}
          />
        </Suspense>
      )}

      {/* Printable Purchase Invoice / Debit Note / Payment Voucher Modal */}
      {activePurchaseDoc && (
        <Suspense fallback={null}>
          <PurchaseDocumentModal
            docData={activePurchaseDoc}
            settings={settings}
            onClose={() => setActivePurchaseDoc(null)}
          />
        </Suspense>
      )}
    </OptimisticProvider>
  );
}
