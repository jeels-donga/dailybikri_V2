import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  LuShoppingBag,
  LuPackage,
  LuUsers,
  LuFileText,
  LuChartColumn,
  LuLayoutDashboard,
  LuSettings,
  LuUserCheck,
  LuLogOut,
  LuMenu,
  LuX,
  LuChevronRight,
  LuChevronDown,
  LuCirclePlus,
  LuRotateCcw,
  LuCircleArrowUp,
  LuCircleArrowDown,
  LuPackagePlus,
  LuWallet,
  LuHistory,
  LuBuilding2,
  LuBookOpen,
  LuClock,
  LuReceipt,
  LuTag,
  LuCalendar,
  LuRepeat,
  LuLandmark,
  LuArrowDownLeft,
  LuQrCode,
  LuArrowLeftRight,
  LuLock,
  LuScale,
  LuBookText,
  LuTrendingUp,
  LuFileSpreadsheet,
  LuFileDiff,
  LuCalculator,
  LuSun,
  LuMoon,
  LuPanelLeftClose,
  LuPin,
  LuCreditCard,
  LuTriangleAlert,
  LuUser,
  LuMail,
  LuPhone
} from 'react-icons/lu';
import { resolveEffectiveMode } from '../utils/theme';
import {
  getRoleLabel,
  isSuperAdminRole,
  isTabAllowedForRole,
  getDefaultTabForRole
} from '../utils/roles';
import {
  SHOW_STORE_PLAN_PAGE,
  isModuleUnlockedForSubscription,
  isSubscriptionUiVisibleForRole,
  isTabUnlockedForSubscription
} from '../../shared/subscriptionPlans';
import { PageHeaderContext } from '../utils/pageHeader';
import { useTranslation } from '../context/LanguageContext';
import LanguageSwitcher from './common/LanguageSwitcher';
import { ScreenSkeleton } from './common/ScreenSkeletons';

const SIDEBAR_STORAGE_KEY = 'ezo_sidebar_collapsed';

// Keeps the active page out of re-renders caused by sidebar hover, menus and
// the page header. The page element itself is unchanged in those cases.
const AppContent = React.memo(function AppContent({ headerContextValue, children }) {
  return (
    <PageHeaderContext.Provider value={headerContextValue}>
      {children}
    </PageHeaderContext.Provider>
  );
});

export default function AppLayout({
  currentUser,
  settings,
  subscription = null,
  currentTab,
  onTabChange,
  onLogout,
  onToggleThemeMode,
  onChangeLanguage,
  pendingAdminCount = 0,
  pendingUpgradeCount = 0,
  loading,
  children
}) {
  const { t } = useTranslation();
  const [bottomMenuOpen, setBottomMenuOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuRef = useRef(null);
  const [expandedMenuGroup, setExpandedMenuGroup] = useState(null);
  const toggleMenuGroup = (group) => {
    setExpandedMenuGroup(prev => (prev === group ? null : group));
  };
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      const saved = localStorage.getItem(SIDEBAR_STORAGE_KEY);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [sidebarHovered, setSidebarHovered] = useState(false);
  const ignoreHoverUntilLeaveRef = useRef(false);
  const hoverCloseTimerRef = useRef(null);
  const isMini = sidebarCollapsed && !sidebarHovered;
  const isDarkMode = resolveEffectiveMode(settings?.themeMode) === 'dark';
  const [pageHeader, setPageHeader] = useState(null);
  const pageHeaderContextValue = useMemo(
    () => ({
      setHeader: (next) => setPageHeader(next),
      clearHeader: (ownerId) => setPageHeader((prev) => (prev?.id === ownerId ? null : prev)),
    }),
    []
  );

  const clearHoverCloseTimer = () => {
    if (hoverCloseTimerRef.current) {
      clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
  };

  useEffect(() => () => clearHoverCloseTimer(), []);

  useEffect(() => {
    if (!userMenuOpen) return undefined;
    const handlePointerDown = (e) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target)) {
        setUserMenuOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setUserMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [userMenuOpen]);

  const handleMenuGroupClick = (group) => {
    const wasMini = isMini;
    if (wasMini) {
      clearHoverCloseTimer();
      setSidebarHovered(true);
    }

    if (!group.isChildActive) {
      setExpandedMenuGroup(group.key);
      if (group.tabs[0]) {
        onTabChange(group.tabs[0].id);
      }
      return;
    }

    if (wasMini) {
      setExpandedMenuGroup(group.key);
      return;
    }

    toggleMenuGroup(group.key);
  };

  const toggleSidebarPin = () => {
    clearHoverCloseTimer();
    setSidebarCollapsed((prev) => {
      const nextCollapsed = !prev;
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, String(nextCollapsed));
      } catch { }
      if (nextCollapsed) {
        ignoreHoverUntilLeaveRef.current = true;
        setSidebarHovered(false);
      } else {
        ignoreHoverUntilLeaveRef.current = false;
        setSidebarHovered(false);
      }
      return nextCollapsed;
    });
  };

  const userRole = currentUser?.role;
  const isSuperAdmin = isSuperAdminRole(userRole);

  const sellSubTabs = [
    { id: 'all-sales', path: '/all-sales', label: 'All Sales', shortLabel: 'Sales', icon: LuFileText, allowed: isTabAllowedForRole('all-sales', userRole) },
    { id: 'add-sale', path: '/add-sale', label: 'Add Sale', shortLabel: 'Add Sale', icon: LuCirclePlus, allowed: isTabAllowedForRole('add-sale', userRole) },
    { id: 'sell-return', path: '/sell-return', label: 'Sell Return', shortLabel: 'Returns', icon: LuRotateCcw, allowed: isTabAllowedForRole('sell-return', userRole) },
  ];

  const purchaseSubTabs = [
    { id: 'purchase-entry', path: '/purchase-entry', label: 'Purchase Entry', shortLabel: 'Buy', icon: LuPackagePlus, allowed: isTabAllowedForRole('purchase-entry', userRole) },
    { id: 'purchase-invoices', path: '/purchase-invoices', label: 'Purchase Invoice', shortLabel: 'Bills', icon: LuFileText, allowed: isTabAllowedForRole('purchase-invoices', userRole) },
    { id: 'purchase-return', path: '/purchase-return', label: 'Purchase Return', shortLabel: 'Return', icon: LuRotateCcw, allowed: isTabAllowedForRole('purchase-return', userRole) },
    { id: 'purchase-payment', path: '/purchase-payment', label: 'Purchase Payment', shortLabel: 'Pay', icon: LuWallet, allowed: isTabAllowedForRole('purchase-payment', userRole) },
    { id: 'purchase-history', path: '/purchase-history', label: 'Purchase History', shortLabel: 'History', icon: LuHistory, allowed: isTabAllowedForRole('purchase-history', userRole) },
  ];

  const supplierSubTabs = [
    { id: 'suppliers', path: '/suppliers', label: 'Add / Edit Supplier', shortLabel: 'Suppliers', icon: LuBuilding2, allowed: isTabAllowedForRole('suppliers', userRole) },
    { id: 'supplier-ledger', path: '/supplier-ledger', label: 'Supplier Ledger', shortLabel: 'Ledger', icon: LuBookOpen, allowed: isTabAllowedForRole('supplier-ledger', userRole) },
    { id: 'supplier-outstanding', path: '/supplier-outstanding', label: 'Supplier Outstanding', shortLabel: 'Due', icon: LuClock, allowed: isTabAllowedForRole('supplier-outstanding', userRole) },
    { id: 'supplier-payments', path: '/supplier-payments', label: 'Supplier Payment History', shortLabel: 'Payments', icon: LuWallet, allowed: isTabAllowedForRole('supplier-payments', userRole) },
    { id: 'supplier-purchases', path: '/supplier-purchases', label: 'Supplier Purchase History', shortLabel: 'Orders', icon: LuShoppingBag, allowed: isTabAllowedForRole('supplier-purchases', userRole) },
  ];

  const rojgarSubTabs = [
    { id: 'rojgar', path: '/rojgar', label: 'Workers & Attendance', shortLabel: 'Rojgar', icon: LuUserCheck, allowed: isTabAllowedForRole('rojgar', userRole) },
    { id: 'rojgar-ledger', path: '/rojgar-ledger', label: 'Worker Ledger & Upad', shortLabel: 'Ledger', icon: LuBookOpen, allowed: isTabAllowedForRole('rojgar-ledger', userRole) },
    { id: 'rojgar-payroll', path: '/rojgar-payroll', label: 'Payroll Summary', shortLabel: 'Payroll', icon: LuWallet, allowed: isTabAllowedForRole('rojgar-payroll', userRole) },
  ];

  const expenseSubTabs = [
    { id: 'expenses', path: '/expenses', label: 'Add / Edit Expenses', shortLabel: 'Expenses', icon: LuReceipt, allowed: isTabAllowedForRole('expenses', userRole) },
    { id: 'expense-categories', path: '/expense-categories', label: 'Expense Categories', shortLabel: 'Categories', icon: LuTag, allowed: isTabAllowedForRole('expense-categories', userRole) },
    { id: 'expense-period', path: '/expense-period', label: 'Daily / Monthly Expenses', shortLabel: 'Daily/Mo', icon: LuCalendar, allowed: isTabAllowedForRole('expense-period', userRole) },
    { id: 'recurring-expenses', path: '/recurring-expenses', label: 'Recurring Expenses', shortLabel: 'Recurring', icon: LuRepeat, allowed: isTabAllowedForRole('recurring-expenses', userRole) },
    { id: 'expense-reports', path: '/expense-reports', label: 'Expense Reports', shortLabel: 'Exp Rep', icon: LuChartColumn, allowed: isTabAllowedForRole('expense-reports', userRole) },
  ];

  const cashBankSubTabs = [
    { id: 'cash-transactions', path: '/cash-transactions', label: 'Cash In / Cash Out', shortLabel: 'Cash In/Out', icon: LuArrowDownLeft, allowed: isTabAllowedForRole('cash-transactions', userRole) },
    { id: 'bank-accounts', path: '/bank-accounts', label: 'Bank Accounts', shortLabel: 'Banks', icon: LuLandmark, allowed: isTabAllowedForRole('bank-accounts', userRole) },
    { id: 'upi-accounts', path: '/upi-accounts', label: 'UPI Accounts', shortLabel: 'UPI', icon: LuQrCode, allowed: isTabAllowedForRole('upi-accounts', userRole) },
    { id: 'bank-transfers', path: '/bank-transfers', label: 'Bank Deposit / Withdrawal', shortLabel: 'Contra', icon: LuArrowLeftRight, allowed: isTabAllowedForRole('bank-transfers', userRole) },
    { id: 'cash-bank-book', path: '/cash-bank-book', label: 'Cash Book / Bank Book', shortLabel: 'Passbook', icon: LuBookOpen, allowed: isTabAllowedForRole('cash-bank-book', userRole) },
    { id: 'daily-closing', path: '/daily-closing', label: 'Daily Closing Balance', shortLabel: 'Closing', icon: LuLock, allowed: isTabAllowedForRole('daily-closing', userRole) },
  ];

  const accountingSubTabs = [
    { id: 'chart-of-accounts', path: '/chart-of-accounts', label: 'Chart of Accounts', shortLabel: 'Accounts', icon: LuLandmark, allowed: isTabAllowedForRole('chart-of-accounts', userRole) },
    { id: 'journal-entries', path: '/journal-entries', label: 'Journal Entries', shortLabel: 'Journals', icon: LuBookText, allowed: isTabAllowedForRole('journal-entries', userRole) },
    { id: 'general-ledger', path: '/general-ledger', label: 'General Ledger', shortLabel: 'GL', icon: LuBookOpen, allowed: isTabAllowedForRole('general-ledger', userRole) },
    { id: 'trial-balance', path: '/trial-balance', label: 'Trial Balance', shortLabel: 'Trial Bal', icon: LuScale, allowed: isTabAllowedForRole('trial-balance', userRole) },
    { id: 'profit-and-loss', path: '/profit-and-loss', label: 'Profit & Loss', shortLabel: 'P&L', icon: LuTrendingUp, allowed: isTabAllowedForRole('profit-and-loss', userRole) },
    { id: 'balance-sheet', path: '/balance-sheet', label: 'Balance Sheet', shortLabel: 'Bal Sheet', icon: LuFileSpreadsheet, allowed: isTabAllowedForRole('balance-sheet', userRole) },
    { id: 'debit-credit-notes', path: '/debit-credit-notes', label: 'Debit / Credit Note', shortLabel: 'Dr/Cr Note', icon: LuFileDiff, allowed: isTabAllowedForRole('debit-credit-notes', userRole) },
  ];

  const mainTabs = [
    { id: 'pos', path: '/pos', label: 'Store', shortLabel: 'Store', icon: LuShoppingBag, allowed: isTabAllowedForRole('pos', userRole) },
    { id: 'inventory', path: '/inventory', label: 'Inventory', shortLabel: 'Inventory', icon: LuPackage, allowed: isTabAllowedForRole('inventory', userRole) },
    { id: 'khata', path: '/khata', label: 'Khata (Udhaar)', shortLabel: 'Khata', icon: LuUsers, allowed: isTabAllowedForRole('khata', userRole) },
    { id: 'reports', path: '/reports', label: 'Reports', shortLabel: 'Reports', icon: LuChartColumn, allowed: isTabAllowedForRole('reports', userRole) },
    { id: 'dashboard', path: '/dashboard', label: 'Dashboard', shortLabel: 'Dashboard', icon: LuLayoutDashboard, allowed: isTabAllowedForRole('dashboard', userRole) },
    { id: 'staff', path: '/staff', label: 'Staff & Roles', shortLabel: 'Staff', icon: LuUserCheck, allowed: isTabAllowedForRole('staff', userRole) },
    { id: 'subscription', path: '/subscription', label: isSuperAdmin ? 'Plans & Subscriptions' : 'Plan & Billing', shortLabel: 'Plans', icon: LuCreditCard, allowed: isTabAllowedForRole('subscription', userRole) && isSubscriptionUiVisibleForRole(userRole) },
    { id: 'settings', path: '/settings', label: 'Settings', shortLabel: 'Settings', icon: LuSettings, allowed: isTabAllowedForRole('settings', userRole) },
  ];

  const isPurchasesLocked = !isModuleUnlockedForSubscription('purchases', subscription);
  const isSuppliersLocked = !isModuleUnlockedForSubscription('suppliers', subscription);
  const isRojgarLocked = !isModuleUnlockedForSubscription('rojgar', subscription);
  const isExpensesLocked = !isModuleUnlockedForSubscription('expenses', subscription);
  const isCashBankLocked = !isModuleUnlockedForSubscription('cashBank', subscription);
  const isAccountingLocked = !isModuleUnlockedForSubscription('accounting', subscription);

  const allTabs = [...sellSubTabs, ...purchaseSubTabs, ...supplierSubTabs, ...rojgarSubTabs, ...expenseSubTabs, ...cashBankSubTabs, ...accountingSubTabs, ...mainTabs];
  const visibleSellSubTabs = sellSubTabs.filter(tab => tab.allowed);
  const visiblePurchaseSubTabs = purchaseSubTabs.filter(tab => tab.allowed);
  const visibleSupplierSubTabs = supplierSubTabs.filter(tab => tab.allowed);
  const visibleRojgarSubTabs = rojgarSubTabs.filter(tab => tab.allowed);
  const visibleExpenseSubTabs = expenseSubTabs.filter(tab => tab.allowed);
  const visibleCashBankSubTabs = cashBankSubTabs.filter(tab => tab.allowed);
  const visibleAccountingSubTabs = accountingSubTabs.filter(tab => tab.allowed);
  const visibleTabs = allTabs.filter(tab => tab.allowed);
  const visibleMainTabs = mainTabs.filter(tab => tab.allowed);
  const normalizedTab = currentTab === 'invoices' ? 'all-sales' : currentTab;
  const effectiveTab = visibleTabs.some(t => t.id === normalizedTab)
    ? normalizedTab
    : getDefaultTabForRole(userRole);
  const currentTabObj = allTabs.find(t => t.id === effectiveTab);
  const isSellChildActive = visibleSellSubTabs.some(t => t.id === effectiveTab);
  const isPurchaseChildActive = visiblePurchaseSubTabs.some(t => t.id === effectiveTab);
  const isSupplierChildActive = visibleSupplierSubTabs.some(t => t.id === effectiveTab);
  const isRojgarChildActive = visibleRojgarSubTabs.some(t => t.id === effectiveTab);
  const isExpenseChildActive = visibleExpenseSubTabs.some(t => t.id === effectiveTab);
  const isCashBankChildActive = visibleCashBankSubTabs.some(t => t.id === effectiveTab);
  const isAccountingChildActive = visibleAccountingSubTabs.some(t => t.id === effectiveTab);

  const activeMenuGroup = isSellChildActive
    ? 'sell'
    : isPurchaseChildActive
      ? 'purchase'
      : isSupplierChildActive
        ? 'suppliers'
        : isRojgarChildActive
          ? 'rojgar'
          : isExpenseChildActive
            ? 'expenses'
            : isCashBankChildActive
              ? 'cashBank'
              : isAccountingChildActive
                ? 'accounting'
                : null;

  const fallbackSubtitle = [
    settings?.storeName,
    settings?.upiVpa ? `${t('UPI')}: ${settings.upiVpa}` : ''
  ].filter(Boolean).join(' • ');
  const headerTitle = pageHeader?.title || (currentTabObj?.label ? t(currentTabObj.label) : t('POS Terminal'));
  const headerSubtitle = pageHeader ? pageHeader.subtitle : fallbackSubtitle;

  useEffect(() => {
    if (activeMenuGroup) {
      setExpandedMenuGroup(activeMenuGroup);
    }
  }, [activeMenuGroup]);

  const sellExpanded = expandedMenuGroup === 'sell';
  const purchaseExpanded = expandedMenuGroup === 'purchase';
  const supplierExpanded = expandedMenuGroup === 'suppliers';
  const rojgarExpanded = expandedMenuGroup === 'rojgar';
  const expenseExpanded = expandedMenuGroup === 'expenses';
  const cashBankExpanded = expandedMenuGroup === 'cashBank';
  const accountingExpanded = expandedMenuGroup === 'accounting';

  const menuGroups = [
    {
      key: 'sell',
      label: 'Sell',
      icon: LuCircleArrowUp,
      tabs: visibleSellSubTabs,
      isChildActive: isSellChildActive,
      isExpanded: sellExpanded,
      isLocked: false,
    },
    {
      key: 'purchase',
      label: 'Purchase',
      icon: LuCircleArrowDown,
      tabs: visiblePurchaseSubTabs,
      isChildActive: isPurchaseChildActive,
      isExpanded: purchaseExpanded,
      isLocked: isPurchasesLocked,
      lockTitle: 'Requires Standard or Enterprise Plan',
    },
    {
      key: 'suppliers',
      label: 'Suppliers',
      icon: LuBuilding2,
      tabs: visibleSupplierSubTabs,
      isChildActive: isSupplierChildActive,
      isExpanded: supplierExpanded,
      isLocked: isSuppliersLocked,
      lockTitle: 'Requires Standard or Enterprise Plan',
    },
    {
      key: 'rojgar',
      label: 'Rojgar & Payroll',
      icon: LuUserCheck,
      tabs: visibleRojgarSubTabs,
      isChildActive: isRojgarChildActive,
      isExpanded: rojgarExpanded,
      isLocked: isRojgarLocked,
      lockTitle: 'Requires Standard or Enterprise Plan',
    },
    {
      key: 'expenses',
      label: 'Expenses',
      icon: LuReceipt,
      tabs: visibleExpenseSubTabs,
      isChildActive: isExpenseChildActive,
      isExpanded: expenseExpanded,
      isLocked: isExpensesLocked,
      lockTitle: 'Requires Enterprise Plan',
    },
    {
      key: 'cashBank',
      label: 'Cash & Bank',
      icon: LuLandmark,
      tabs: visibleCashBankSubTabs,
      isChildActive: isCashBankChildActive,
      isExpanded: cashBankExpanded,
      isLocked: isCashBankLocked,
      lockTitle: 'Requires Enterprise Plan',
    },
    {
      key: 'accounting',
      label: 'Accounting',
      icon: LuCalculator,
      tabs: visibleAccountingSubTabs,
      isChildActive: isAccountingChildActive,
      isExpanded: accountingExpanded,
      isLocked: isAccountingLocked,
      lockTitle: 'Requires Enterprise Plan',
    },
  ];

  const mainTabById = Object.fromEntries(visibleMainTabs.map((tab) => [tab.id, tab]));
  const menuGroupByKey = Object.fromEntries(menuGroups.map((group) => [group.key, group]));
  const desktopNavOrder = [
    { kind: 'tab', id: 'dashboard' },
    { kind: 'tab', id: 'pos' },
    { kind: 'group', key: 'sell' },
    { kind: 'group', key: 'purchase' },
    { kind: 'tab', id: 'inventory' },
    { kind: 'group', key: 'suppliers' },
    { kind: 'tab', id: 'khata' },
    { kind: 'group', key: 'rojgar' },
    { kind: 'group', key: 'expenses' },
    { kind: 'group', key: 'cashBank' },
    { kind: 'group', key: 'accounting' },
    { kind: 'tab', id: 'reports' },
    { kind: 'tab', id: 'staff' },
    { kind: 'tab', id: 'subscription' },
  ];

  const preferredMobileIds = ['pos', 'add-sale', 'inventory', 'all-sales', 'khata', 'reports'];
  const mobileBottomTabs = preferredMobileIds
    .map(id => visibleTabs.find(t => t.id === id))
    .filter(Boolean)
    .slice(0, 3);
  const mobileBottomLeftTabs = mobileBottomTabs.slice(0, 2);
  const mobileBottomRightTabs = mobileBottomTabs.slice(2, 3);
  const centerHomeTab = visibleTabs.some(t => t.id === 'dashboard')
    ? 'dashboard'
    : getDefaultTabForRole(userRole);
  const isCenterLogoActive =
    effectiveTab === centerHomeTab && !mobileBottomTabs.some(t => t.id === effectiveTab);
  const isMoreTabActive =
    bottomMenuOpen || (!mobileBottomTabs.some(t => t.id === effectiveTab) && !isCenterLogoActive);

  const renderMobileBottomTab = (tab) => {
    const Icon = tab.icon;
    const isActive = effectiveTab === tab.id;
    return (
      <button
        key={tab.id}
        type="button"
        onClick={() => onTabChange(tab.id)}
        className={`flex-1 min-w-0 py-1 px-0.5 flex flex-col items-center justify-center gap-0.5 rounded-lg transition-colors cursor-pointer ${isActive ? 'text-gray-950 font-semibold' : 'text-gray-500 hover:text-gray-800'
          }`}
      >
        <div className={`p-1 rounded-md transition-colors ${isActive ? 'theme-accent bg-gray-900 text-white' : 'text-gray-500'}`}>
          <Icon className="w-[18px] h-[18px]" />
        </div>
        <span className="text-[12px] lg:text-[14px] 2xl:text-[16px] tracking-tight truncate max-w-full">{t(tab.shortLabel || tab.label.split(' ')[0])}</span>
      </button>
    );
  };

  const renderMobileSheetTab = (tab) => {
    const Icon = tab.icon;
    const isActive = effectiveTab === tab.id;
    const badgeCount =
      tab.id === 'staff' && isSuperAdmin
        ? pendingAdminCount
        : tab.id === 'subscription' && isSuperAdmin
          ? pendingUpgradeCount
          : 0;
    const showPendingBadge = badgeCount > 0;
    const isTabLocked = Boolean(
      subscription && !isSuperAdmin && !isTabUnlockedForSubscription(tab.id, subscription)
    );
    return (
      <button
        key={tab.id}
        type="button"
        onClick={() => {
          onTabChange(tab.id);
          setBottomMenuOpen(false);
        }}
        className={`w-full flex items-center justify-between px-3.5 py-3 rounded-xl text-[12px] lg:text-[14px] 2xl:text-[16px] transition-colors cursor-pointer ${isActive
          ? 'theme-soft-bg theme-text border font-semibold'
          : 'text-gray-700 theme-hover-item font-medium'
          }`}
      >
        <div className="flex items-center gap-3.5">
          <Icon className={`w-[18px] h-[18px] ${isActive ? 'theme-text' : 'text-gray-500'}`} />
          <span>{t(tab.label)}</span>
        </div>
        {(showPendingBadge || isTabLocked) && (
          <div className="flex items-center gap-1.5 shrink-0">
            {isTabLocked && (
              <LuLock className="w-[18px] h-[18px] text-amber-500 shrink-0" />
            )}
            {showPendingBadge && (
              <span className="px-2 py-0.5 text-[11px] tabular-nums font-semibold rounded-full bg-amber-100 text-amber-800 border border-amber-200">
                {badgeCount}
              </span>
            )}
          </div>
        )}
      </button>
    );
  };

  return (
    <div className="h-dvh w-full overflow-hidden bg-gray-100 flex font-sans dashboard-shell">

      {/* Left Side Panel (Sidebar) - Desktop only (>= lg). Collapsible icon rail that pushes content cleanly when expanded. */}
      <aside
        aria-label="Sidebar Navigation"
        onMouseEnter={() => {
          clearHoverCloseTimer();
          if (sidebarCollapsed && !ignoreHoverUntilLeaveRef.current) {
            setSidebarHovered(true);
          }
        }}
        onMouseLeave={() => {
          ignoreHoverUntilLeaveRef.current = false;
          clearHoverCloseTimer();
          hoverCloseTimerRef.current = setTimeout(() => {
            setSidebarHovered(false);
            hoverCloseTimerRef.current = null;
          }, 80);
        }}
        className={`hidden lg:flex h-dvh shrink-0 bg-white border-r border-gray-200 flex-col justify-between select-none transition-[width] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] will-change-[width] overflow-hidden ${isMini ? 'w-[63px]' : 'w-[250px] 2xl:w-[280px]'
          }`}
      >

        {/* Top: Brand Header & Pin / Collapse Control */}
        <div className="p-[14.5px] border-b border-gray-200 flex items-center shrink-0 overflow-hidden">
          <div className="flex items-center justify-between gap-2 w-full min-w-[222px] 2xl:min-w-[252px]">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              {settings?.logoUrl ? (
                <img
                  src={settings.logoUrl}
                  alt={settings?.storeName || 'Store Logo'}
                  width={32}
                  height={32}
                  className="w-8 h-8 object-contain shrink-0"
                />
              ) : !settings?.storeName || /dailybikri/i.test(settings.storeName) ? (
                <img
                  src="/logo.svg"
                  alt="DailyBikri"
                  width={32}
                  height={32}
                  className="w-8 h-8 rounded-lg object-contain bg-white shrink-0"
                />
              ) : (
                <div className="theme-accent w-8 h-8 rounded-lg bg-gray-900 flex items-center justify-center text-white font-semibold text-sm shrink-0 border border-gray-800">
                  {settings.storeName.charAt(0).toUpperCase()}
                </div>
              )}
              <div
                aria-hidden={isMini}
                className={`overflow-hidden min-w-0 transition-all ease-out ${isMini
                  ? 'opacity-0 -translate-x-1 duration-150 pointer-events-none'
                  : 'opacity-100 translate-x-0 duration-200 delay-75'
                  }`}
              >
                {settings?.storeName ? (
                  <h1 className="text-[12px] lg:text-[14px] 2xl:text-[16px] font-semibold text-gray-900 truncate whitespace-nowrap leading-tight">
                    {settings.storeName}
                  </h1>
                ) : null}
                {settings?.gstin ? (
                  <p className="text-[10px] lg:text-[12px] 2xl:text-[14px] text-gray-400 truncate whitespace-nowrap">
                    {`${t('GST')}: ${settings.gstin}`}
                  </p>
                ) : null}
              </div>
            </div>

            <button
              type="button"
              onClick={toggleSidebarPin}
              tabIndex={isMini ? -1 : 0}
              aria-hidden={isMini}
              title={sidebarCollapsed ? t('Pin sidebar open') : t('Collapse sidebar (hover to expand)')}
              aria-label={sidebarCollapsed ? t('Pin sidebar open') : t('Collapse sidebar')}
              className={`p-1.5 rounded-lg text-gray-400 hover:text-gray-800 theme-hover-item transition-all cursor-pointer shrink-0 ${isMini
                ? 'opacity-0 duration-150 pointer-events-none'
                : 'opacity-100 duration-200 delay-75'
                }`}
            >
              {sidebarCollapsed ? (
                <LuPin className="w-[18px] h-[18px]" />
              ) : (
                <LuPanelLeftClose className="w-[18px] h-[18px]" />
              )}
            </button>
          </div>
        </div>

        {/* Middle: Navigation Links in Side Panel */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden py-3 px-2.5 space-y-1">
          {desktopNavOrder.map((entry) => {
            if (entry.kind === 'group') {
              const group = menuGroupByKey[entry.key];
              if (!group || group.tabs.length === 0) return null;
              const GroupIcon = group.icon;
              const showSubmenu = !isMini && group.isExpanded;
              return (
                <div key={group.key}>
                  <button
                    type="button"
                    title={isMini ? t(group.label) : undefined}
                    aria-label={t(group.label)}
                    aria-expanded={showSubmenu}
                    onClick={() => handleMenuGroupClick(group)}
                    className={`relative w-full flex items-center rounded-lg text-[12px] lg:text-[14px] 2xl:text-[16px] font-semibold transition-colors duration-200 ease-out cursor-pointer whitespace-nowrap overflow-hidden ${group.isChildActive
                      ? 'theme-soft-bg theme-text border pl-[11px] pr-[9px] py-[7px]'
                      : 'text-gray-700 theme-hover-item pl-[12px] pr-2.5 py-2'
                      }`}
                  >
                    <div className="flex items-center justify-between gap-2 w-full min-w-[207px] 2xl:min-w-[237px]">
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <GroupIcon className={`w-[18px] h-[18px] shrink-0 transition-colors duration-200 ${group.isChildActive ? 'theme-text' : 'text-gray-500'}`} />
                        <span
                          className={`truncate transition-all ease-out ${isMini
                            ? 'opacity-0 -translate-x-1 duration-150'
                            : 'opacity-100 translate-x-0 duration-200 delay-75'
                            }`}
                        >
                          {t(group.label)}
                        </span>
                        {group.isLocked && (
                          <LuLock
                            className={`w-[18px] h-[18px] text-amber-500 shrink-0 transition-opacity ${isMini ? 'opacity-0 duration-150' : 'opacity-100 duration-200 delay-75'}`}
                            title={t(group.lockTitle)}
                          />
                        )}
                      </div>
                      <span
                        aria-hidden={isMini}
                        className={`shrink-0 transition-opacity ${isMini ? 'opacity-0 duration-150' : 'opacity-100 duration-200 delay-75'}`}
                      >
                        {group.isExpanded ? (
                          <LuChevronDown className="w-[18px] h-[18px] text-gray-500 shrink-0" />
                        ) : (
                          <LuChevronRight className="w-[18px] h-[18px] text-gray-400 shrink-0" />
                        )}
                      </span>
                    </div>
                  </button>

                  <div
                    aria-hidden={!showSubmenu}
                    className={`grid transition-[grid-template-rows,opacity] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] ${showSubmenu
                      ? 'grid-rows-[1fr] opacity-100'
                      : 'grid-rows-[0fr] opacity-0 pointer-events-none'
                      }`}
                  >
                    <div className="overflow-hidden min-h-0">
                      <div className="ml-3.5 pl-2.5 mt-0.5 border-l border-gray-200 space-y-0.5 py-0.5 min-w-[205px] 2xl:min-w-[235px]">
                        {group.tabs.map((tab) => {
                          const Icon = tab.icon;
                          const isActive = effectiveTab === tab.id;
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              tabIndex={showSubmenu ? 0 : -1}
                              onClick={() => onTabChange(tab.id)}
                              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[12px] lg:text-[14px] 2xl:text-[16px] font-medium transition-colors duration-200 ease-out cursor-pointer whitespace-nowrap ${isActive
                                ? 'bg-gray-900 text-white shadow-xs'
                                : 'text-gray-600 theme-hover-item'
                                }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <Icon className="w-[18px] h-[18px] shrink-0" />
                                <span className="truncate">{t(tab.label)}</span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              );
            }

            const tab = mainTabById[entry.id];
            if (!tab) return null;
            const Icon = tab.icon;
            const isActive = effectiveTab === tab.id;
            const badgeCount =
              tab.id === 'staff' && isSuperAdmin
                ? pendingAdminCount
                : tab.id === 'subscription' && isSuperAdmin
                  ? pendingUpgradeCount
                  : 0;
            const showPendingBadge = badgeCount > 0;
            const showSubAlertDot =
              tab.id === 'subscription' &&
              !isSuperAdmin &&
              subscription &&
              (subscription.isExpired || (subscription.isTrial && Number(subscription.daysRemaining) <= 3));
            const isTabLocked = Boolean(
              subscription && !isSuperAdmin && !isTabUnlockedForSubscription(tab.id, subscription)
            );
            return (
              <button
                key={tab.id}
                type="button"
                title={isMini ? `${t(tab.label)}${isTabLocked ? ` (${t('Upgrade required')})` : ''}` : undefined}
                aria-label={t(tab.label)}
                onClick={() => onTabChange(tab.id)}
                className={`relative w-full flex items-center pl-[12px] pr-2.5 py-2 rounded-lg text-[12px] lg:text-[14px] 2xl:text-[16px] font-medium transition-colors duration-200 ease-out cursor-pointer whitespace-nowrap overflow-hidden ${isActive
                  ? 'bg-gray-900 text-white shadow-xs'
                  : 'text-gray-600 theme-hover-item'
                  }`}
              >
                <div className="flex items-center justify-between gap-2 w-full min-w-[207px] 2xl:min-w-[237px]">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <Icon className="w-[18px] h-[18px] shrink-0" />
                    <span
                      className={`truncate transition-all ease-out ${isMini
                        ? 'opacity-0 -translate-x-1 duration-150'
                        : 'opacity-100 translate-x-0 duration-200 delay-75'
                        }`}
                    >
                      {t(tab.label)}
                    </span>
                  </div>
                  {(isTabLocked || showPendingBadge || showSubAlertDot) && (
                    <div
                      aria-hidden={isMini}
                      className={`flex items-center gap-1.5 shrink-0 transition-opacity ${isMini ? 'opacity-0 duration-150 pointer-events-none' : 'opacity-100 duration-200 delay-75'
                        }`}
                    >
                      {isTabLocked && (
                        <LuLock className="w-[18px] h-[18px] text-amber-500 shrink-0" />
                      )}
                      {showPendingBadge && (
                        <span className={`px-1.5 py-0.2 text-[10px] tabular-nums font-semibold rounded-full ${isActive ? 'bg-amber-400 text-gray-950' : 'bg-amber-100 text-amber-800 border border-amber-200'
                          }`}>
                          {badgeCount}
                        </span>
                      )}
                      {showSubAlertDot && (
                        <span className={`px-1.5 py-0.2 text-[10px] tabular-nums font-semibold rounded-full ${subscription?.isExpired ? 'bg-rose-100 text-rose-700 border border-rose-200' : 'bg-amber-100 text-amber-800 border border-amber-200'
                          }`}>
                          {subscription?.isExpired ? t('Expired') : t('{{days}}d', { days: subscription.daysRemaining })}
                        </span>
                      )}
                    </div>
                  )}
                </div>
                {(showPendingBadge || showSubAlertDot || isTabLocked) && (
                  <span
                    aria-hidden={!isMini}
                    className={`absolute top-1.5 right-2 w-2 h-2 rounded-full transition-all duration-200 ${subscription?.isExpired && tab.id === 'subscription' ? 'bg-rose-500' : 'bg-amber-500'
                      } ${isMini ? 'opacity-100 scale-100 delay-100' : 'opacity-0 scale-75 pointer-events-none'}`}
                  />
                )}
              </button>
            );
          })}
        </div>

      </aside>

      {/* Main App Container */}
      <div className="flex-1 flex flex-col h-dvh min-w-0 overflow-hidden">

        {/* Top Header Bar - Fixed & Non-Scrolling */}
        <header className="bg-white border-b border-gray-200/80  flex items-center justify-between  p-[12px] lg:px-[24px]   shrink-0 z-30 select-none">

          {/* Left: Store Brand on Mobile/Tablet & Page Title */}
          <div className="flex items-center gap-[12px] min-w-0 flex-1">
            <div className="lg:hidden shrink-0">
              {settings?.logoUrl ? (
                <img
                  src={settings.logoUrl}
                  alt={settings?.storeName || 'Store Logo'}
                  width={32}
                  height={32}
                  className="w-8 h-8 rounded-lg object-contain"
                />
              ) : !settings?.storeName || /dailybikri/i.test(settings.storeName) ? (
                <img
                  src="/logo.svg"
                  alt="DailyBikri"
                  width={32}
                  height={32}
                  className="w-8 h-8 rounded-lg object-contain bg-white"
                />
              ) : (
                <div className="theme-accent w-8 h-8 rounded-lg bg-gray-900 flex items-center justify-center text-white font-semibold text-sm border border-gray-800">
                  {settings.storeName.charAt(0).toUpperCase()}
                </div>
              )}
            </div>

            <div className="min-w-0">
              <h2 className="text-[12px] lg:text-[16px] 2xl:text-[16px] font-semibold text-gray-900 leading-tight truncate">
                {headerTitle}
              </h2>
              {headerSubtitle && (
                <p className="text-[10px] lg:text-[14px] 2xl:text-[14px] text-gray-500 truncate">
                  {headerSubtitle}
                </p>
              )}
            </div>
          </div>

          {/* Right: Language Switcher, Light/Dark Toggle & User Details */}
          <div className="flex items-center gap-[8px] sm:gap-[12px] shrink-0">
            <LanguageSwitcher variant="dropdown" onChange={onChangeLanguage} />

            {onToggleThemeMode && (
              <button
                type="button"
                onClick={onToggleThemeMode}
                title={isDarkMode ? t('Switch to light mode') : t('Switch to dark mode')}
                aria-label={isDarkMode ? t('Switch to light mode') : t('Switch to dark mode')}
                className=" p-[5px] text-gray-700 theme-hover-item rounded-[20px] transition-colors border border-gray-200 cursor-pointer flex items-center justify-center shadow-xs"
              >
                {isDarkMode ? (
                  <LuSun className="w-[18px] h-[18px] text-amber-400" />
                ) : (
                  <LuMoon className="w-[18px] h-[18px] text-gray-500" />
                )}
              </button>
            )}

            {currentUser && (
              <div ref={userMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setUserMenuOpen((prev) => !prev)}
                  aria-expanded={userMenuOpen}
                  aria-haspopup="menu"
                  aria-label={t('User details')}
                  title={currentUser.name || t('User details')}
                  className="w-[30px] h-[30px] leading-none shrink-0 aspect-square theme-accent rounded-[20px] bg-gray-900 flex items-center justify-center text-white text-[12px] lg:text-[16px] 2xl:text-[16px] font-semibold border border-gray-800 cursor-pointer transition-transform active:scale-95 shadow-xs"
                >
                  {currentUser.name?.charAt(0).toUpperCase() || <LuUser className="w-[18px] h-[18px]" />}
                </button>

                <div
                  role="menu"
                  aria-hidden={!userMenuOpen}
                  className={`absolute right-0 top-full mt-2 w-64 rounded-xl bg-white border border-gray-200 shadow-lg z-50 overflow-hidden origin-top-right transition-all duration-150 ease-out ${userMenuOpen
                    ? 'opacity-100 scale-100 translate-y-0'
                    : 'opacity-0 scale-95 -translate-y-1 pointer-events-none'
                    }`}
                >
                  <div className="p-[12px] border-b border-gray-200">
                    <div className="flex items-center gap-[12px]">
                      <div className="theme-accent w-[30px] h-[30px] rounded-[20px] bg-gray-900 flex items-center justify-center text-white text-[12px] lg:text-[16px] 2xl:text-[16px] font-semibold shrink-0 border border-gray-800">
                        {currentUser.name?.charAt(0).toUpperCase() || <LuUser className="w-[18px] h-[18px]" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-gray-900 text-[12px] lg:text-[16px] 2xl:text-[16px] truncate leading-tight">
                          {currentUser.name}
                        </p>
                        <span className="inline-block text-gray-600 text-[10px] lg:text-[12px] 2xl:text-[14px] leading-none">
                          {t(getRoleLabel(currentUser.role))}
                        </span>
                      </div>
                    </div>
                  </div>

                  {(currentUser.username || currentUser.email || currentUser.phone) && (
                    <div className="p-[12px] space-y-[12px] border-b border-gray-200 text-[12px] lg:text-[16px] 2xl:text-[16px] text-gray-900">
                      {currentUser.username && (
                        <div className="flex items-center gap-[10px] min-w-0">
                          <LuUser className="w-[18px] h-[18px] text-gray-900 shrink-0" />
                          <span className="truncate">@{currentUser.username}</span>
                        </div>
                      )}
                      {currentUser.email && (
                        <div className="flex items-center gap-[10px] min-w-0">
                          <LuMail className="w-[18px] h-[18px] text-gray-900 shrink-0" />
                          <span className="truncate">{currentUser.email}</span>
                        </div>
                      )}
                      {currentUser.phone && (
                        <div className="flex items-center gap-[10px] min-w-0">
                          <LuPhone className="w-[18px] h-[18px] text-gray-900 shrink-0" />
                          <span className="tabular-nums truncate">{currentUser.phone}</span>
                        </div>
                      )}
                    </div>
                  )}

                  {mainTabById.settings && (
                    <div className="p-[4px] border-b border-gray-200">
                      <button
                        type="button"
                        role="menuitem"
                        tabIndex={userMenuOpen ? 0 : -1}
                        onClick={() => {
                          setUserMenuOpen(false);
                          onTabChange('settings');
                        }}
                        className={`w-full flex items-center gap-[10px] px-[8px] py-[8px] rounded-[20px] text-[12px] lg:text-[14px] 2xl:text-[16px] font-medium transition-colors cursor-pointer ${effectiveTab === 'settings'
                          ? 'theme-soft-bg theme-text'
                          : 'text-gray-700 theme-hover-item'
                          }`}
                      >
                        <LuSettings className="w-[18px] h-[18px] shrink-0" />
                        <span>{t('Settings')}</span>
                      </button>
                    </div>
                  )}

                  <div className="p-[4px]">
                    <button
                      type="button"
                      role="menuitem"
                      tabIndex={userMenuOpen ? 0 : -1}
                      onClick={() => {
                        setUserMenuOpen(false);
                        onLogout();
                      }}
                      className="w-full flex items-center gap-[10px] px-[8px] py-[8px] rounded-[20px] text-[12px] lg:text-[14px] 2xl:text-[16px] font-medium text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                    >
                      <LuLogOut className="w-[18px] h-[18px] shrink-0" />
                      <span>{t('Sign Out')}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

        </header>

        {/* Subscription / 15-Day Trial Status Strip */}
        {SHOW_STORE_PLAN_PAGE && subscription && !subscription.isPlatformAdmin && (subscription.isExpired || subscription.isTrial || (subscription.isPaidActive && Number(subscription.daysRemaining) <= 7)) && (
          <div
            className={`px-3 sm:px-6 lg:px-8 py-2 border-b text-xs flex flex-wrap items-center justify-between gap-2 shrink-0 ${subscription.isExpired
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : subscription.isTrial
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-blue-50 border-blue-200 text-blue-900'
              }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {subscription.isExpired ? (
                <LuTriangleAlert className="w-[18px] h-[18px] shrink-0 text-rose-600" />
              ) : (
                <LuClock className="w-[18px] h-[18px] shrink-0" />
              )}
              <span className="font-medium truncate">
                {subscription.isExpired
                  ? (subscription.isTrial
                      ? t('15-Day Free Trial expired — Read-only mode active. Editing and billing are locked.')
                      : t('{{plan}} expired — Read-only mode active. Editing and billing are locked.', { plan: t(subscription.planName) }))
                  : subscription.isTrial
                    ? t('15-Day Free Trial: {{days}} day(s) remaining • All modules unlocked for trial', { days: subscription.daysRemaining })
                    : t('{{plan}} expires in {{days}} day(s)', { plan: t(subscription.planName), days: subscription.daysRemaining })}
              </span>
            </div>

            {isTabAllowedForRole('subscription', userRole) && isSubscriptionUiVisibleForRole(userRole) ? (
              <button
                type="button"
                onClick={() => onTabChange('subscription')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer shrink-0 ${subscription.isExpired
                  ? 'bg-rose-600 hover:bg-rose-700 text-white'
                  : 'bg-gray-900 hover:bg-gray-800 text-white'
                  }`}
              >
                {subscription.isExpired ? t('Upgrade Plan Now') : t('View Plans')}
              </button>
            ) : (
              <span className="text-[11px] font-medium opacity-80 shrink-0">
                {t('Contact Store Admin to upgrade')}
              </span>
            )}
          </div>
        )}

        {/* Main Content Area - Scrollable */}
        <main className={`flex-1 min-w-0 ${effectiveTab === 'pos' ? 'p-[12px] lg:p-[24px] md:overflow-hidden overflow-y-auto' : 'p-[12px] lg:p-[24px] overflow-y-auto'}`}>
          {loading ? (
            <ScreenSkeleton tab={effectiveTab} />
          ) : (
            <AppContent headerContextValue={pageHeaderContextValue}>
              {children}
            </AppContent>
          )}
        </main>

        {/* Mobile & Tablet Bottom Navigation Bar (< lg) */}
        <nav
          aria-label={t('Mobile and Tablet Navigation')}
          className="lg:hidden bg-white/95 backdrop-blur-md border-t border-gray-200/90 min-h-14 pb-[env(safe-area-inset-bottom)] px-1.5 sm:px-4 flex items-center justify-around shrink-0 z-30 select-none shadow-xs"
        >
          {mobileBottomLeftTabs.map(renderMobileBottomTab)}

          {/* Center Product Logo Button */}
          <button
            type="button"
            onClick={() => onTabChange(centerHomeTab)}
            title={centerHomeTab === 'dashboard' ? t('Dashboard') : t('Home')}
            aria-label={centerHomeTab === 'dashboard' ? t('Go to Dashboard') : t('Go to Home')}
            aria-current={isCenterLogoActive ? 'page' : undefined}
            className="flex-1 min-w-0 py-1 px-0.5 flex items-center justify-center rounded-lg transition-transform active:scale-95 cursor-pointer"
          >
            <img
              src="/logo.svg"
              alt="DailyBikri"
              width={36}
              height={36}
              className={`w-9 h-9 rounded-xl object-contain transition-all shadow-xs ${isCenterLogoActive
                ? 'ring-2 ring-offset-1 ring-gray-900 scale-105'
                : 'hover:scale-105'
                }`}
            />
          </button>

          {mobileBottomRightTabs.map(renderMobileBottomTab)}

          {/* More / Menu Button to open bottom sheet menu */}
          <button
            type="button"
            onClick={() => setBottomMenuOpen(true)}
            className={`relative flex-1 min-w-0 py-1 px-0.5 flex flex-col items-center justify-center gap-0.5 rounded-lg transition-colors cursor-pointer ${isMoreTabActive ? 'text-gray-950 font-semibold' : 'text-gray-500 hover:text-gray-800'
              }`}
          >
            <div className={`relative p-1 rounded-md transition-colors ${!mobileBottomTabs.some(t => t.id === effectiveTab) && !isCenterLogoActive ? 'theme-accent bg-gray-900 text-white' : 'text-gray-500'}`}>
              <LuMenu className="w-[18px] h-[18px]" />
              {isSuperAdmin && pendingAdminCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-amber-500" />
              )}
            </div>
            <span className="text-[12px] lg:text-[14px] 2xl:text-[16px] tracking-tight truncate max-w-full">{t('More')}</span>
          </button>
        </nav>

        {/* Mobile & Tablet Bottom Sheet Menu (like Image 2) */}
        {bottomMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex flex-col justify-end">
            <div
              onClick={() => setBottomMenuOpen(false)}
              className="flex-1 bg-gray-900/50 backdrop-blur-xs"
            />
            <div
              role="dialog"
              aria-modal="true"
              aria-label={t('Navigation menu')}
              className="w-full max-w-2xl mx-auto bg-white rounded-t-3xl border-t border-x border-gray-200/90 shadow-2xl max-h-[84dvh] flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]"
            >
              {/* Drag Handle & Close Header */}
              <div className="flex items-center justify-between px-4 py-2.5 border-b border-gray-100 shrink-0">
                <div className="w-8" />
                <div className="w-11 h-1.5 rounded-full bg-gray-300 dark:bg-gray-600" />
                <button
                  type="button"
                  onClick={() => setBottomMenuOpen(false)}
                  aria-label={t('Close menu')}
                  className="w-8 h-8 flex items-center justify-center text-gray-500 hover:text-gray-800 rounded-lg hover:bg-gray-100 transition-colors cursor-pointer"
                >
                  <LuX className="w-[18px] h-[18px]" />
                </button>
              </div>

              {/* Menu Links */}
              <div className="flex-1 overflow-y-auto px-3 py-2.5 space-y-1">
                {mainTabById.pos && renderMobileSheetTab(mainTabById.pos)}
                {visibleSellSubTabs.length > 0 && (
                  <div className="space-y-0.5">
                    <button
                      type="button"
                      onClick={() => toggleMenuGroup('sell')}
                      className={`w-full flex items-center justify-between px-3.5 py-3 rounded-xl text-[12px] lg:text-[14px] 2xl:text-[16px] font-medium transition-colors cursor-pointer ${isSellChildActive
                        ? 'theme-soft-bg theme-text border font-semibold'
                        : 'text-gray-700 theme-hover-item'
                        }`}
                    >
                      <div className="flex items-center gap-3.5">
                        <LuCircleArrowUp className={`w-[18px] h-[18px] ${isSellChildActive ? 'theme-text' : 'text-gray-500'}`} />
                        <span>{t('Sell & Billing')}</span>
                      </div>
                      {sellExpanded ? (
                        <LuChevronDown className="w-[18px] h-[18px] text-gray-400" />
                      ) : (
                        <LuChevronRight className="w-[18px] h-[18px] text-gray-400" />
                      )}
                    </button>

                    {sellExpanded && (
                      <div className="ml-5 pl-3 border-l border-gray-200 space-y-0.5 py-0.5">
                        {visibleSellSubTabs.map(tab => {
                          const Icon = tab.icon;
                          const isActive = effectiveTab === tab.id;
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => {
                                onTabChange(tab.id);
                                setBottomMenuOpen(false);
                              }}
                              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-[12px] lg:text-[14px] 2xl:text-[16px] transition-colors cursor-pointer ${isActive
                                ? 'theme-soft-bg theme-text border font-semibold'
                                : 'text-gray-600 theme-hover-item font-medium'
                                }`}
                            >
                              <div className="flex items-center gap-3">
                                <Icon className={`w-[18px] h-[18px] ${isActive ? 'theme-text' : 'text-gray-500'}`} />
                                <span>{t(tab.label)}</span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {visiblePurchaseSubTabs.length > 0 && (
                  <div className="space-y-0.5">
                    <button
                      type="button"
                      onClick={() => toggleMenuGroup('purchase')}
                      className={`w-full flex items-center justify-between px-3.5 py-3 rounded-xl text-[12px] lg:text-[14px] 2xl:text-[16px] font-medium transition-colors cursor-pointer ${isPurchaseChildActive
                        ? 'theme-soft-bg theme-text border font-semibold'
                        : 'text-gray-700 theme-hover-item'
                        }`}
                    >
                      <div className="flex items-center gap-3.5">
                        <LuCircleArrowDown className={`w-[18px] h-[18px] ${isPurchaseChildActive ? 'theme-text' : 'text-gray-500'}`} />
                        <span>{t('Purchase Management')}</span>
                      </div>
                      {purchaseExpanded ? (
                        <LuChevronDown className="w-[18px] h-[18px] text-gray-400" />
                      ) : (
                        <LuChevronRight className="w-[18px] h-[18px] text-gray-400" />
                      )}
                    </button>

                    {purchaseExpanded && (
                      <div className="ml-5 pl-3 border-l border-gray-200 space-y-0.5 py-0.5">
                        {visiblePurchaseSubTabs.map(tab => {
                          const Icon = tab.icon;
                          const isActive = effectiveTab === tab.id;
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => {
                                onTabChange(tab.id);
                                setBottomMenuOpen(false);
                              }}
                              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-[12px] lg:text-[14px] 2xl:text-[16px] transition-colors cursor-pointer ${isActive
                                ? 'theme-soft-bg theme-text border font-semibold'
                                : 'text-gray-600 theme-hover-item font-medium'
                                }`}
                            >
                              <div className="flex items-center gap-3">
                                <Icon className={`w-[18px] h-[18px] ${isActive ? 'theme-text' : 'text-gray-500'}`} />
                                <span>{t(tab.label)}</span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {visibleSupplierSubTabs.length > 0 && (
                  <div className="space-y-0.5">
                    <button
                      type="button"
                      onClick={() => toggleMenuGroup('suppliers')}
                      className={`w-full flex items-center justify-between px-3.5 py-3 rounded-xl text-[12px] lg:text-[14px] 2xl:text-[16px] font-medium transition-colors cursor-pointer ${isSupplierChildActive
                        ? 'theme-soft-bg theme-text border font-semibold'
                        : 'text-gray-700 theme-hover-item'
                        }`}
                    >
                      <div className="flex items-center gap-3.5">
                        <LuBuilding2 className={`w-[18px] h-[18px] ${isSupplierChildActive ? 'theme-text' : 'text-gray-500'}`} />
                        <span>{t('Supplier Management')}</span>
                      </div>
                      {supplierExpanded ? (
                        <LuChevronDown className="w-[18px] h-[18px] text-gray-400" />
                      ) : (
                        <LuChevronRight className="w-[18px] h-[18px] text-gray-400" />
                      )}
                    </button>

                    {supplierExpanded && (
                      <div className="ml-5 pl-3 border-l border-gray-200 space-y-0.5 py-0.5">
                        {visibleSupplierSubTabs.map(tab => {
                          const Icon = tab.icon;
                          const isActive = effectiveTab === tab.id;
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => {
                                onTabChange(tab.id);
                                setBottomMenuOpen(false);
                              }}
                              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-[12px] lg:text-[14px] 2xl:text-[16px] transition-colors cursor-pointer ${isActive
                                ? 'theme-soft-bg theme-text border font-semibold'
                                : 'text-gray-600 theme-hover-item font-medium'
                                }`}
                            >
                              <div className="flex items-center gap-3">
                                <Icon className={`w-[18px] h-[18px] ${isActive ? 'theme-text' : 'text-gray-500'}`} />
                                <span>{t(tab.label)}</span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {visibleRojgarSubTabs.length > 0 && (
                  <div className="space-y-0.5">
                    <button
                      type="button"
                      onClick={() => toggleMenuGroup('rojgar')}
                      className={`w-full flex items-center justify-between px-3.5 py-3 rounded-xl text-[12px] lg:text-[14px] 2xl:text-[16px] font-medium transition-colors cursor-pointer ${isRojgarChildActive
                        ? 'theme-soft-bg theme-text border font-semibold'
                        : 'text-gray-700 theme-hover-item'
                        }`}
                    >
                      <div className="flex items-center gap-3.5">
                        <LuUserCheck className={`w-[18px] h-[18px] ${isRojgarChildActive ? 'theme-text' : 'text-gray-500'}`} />
                        <span>{t('Rojgar & Payroll')}</span>
                      </div>
                      {rojgarExpanded ? (
                        <LuChevronDown className="w-[18px] h-[18px] text-gray-400" />
                      ) : (
                        <LuChevronRight className="w-[18px] h-[18px] text-gray-400" />
                      )}
                    </button>

                    {rojgarExpanded && (
                      <div className="ml-5 pl-3 border-l border-gray-200 space-y-0.5 py-0.5">
                        {visibleRojgarSubTabs.map(tab => {
                          const Icon = tab.icon;
                          const isActive = effectiveTab === tab.id;
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => {
                                onTabChange(tab.id);
                                setBottomMenuOpen(false);
                              }}
                              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-[12px] lg:text-[14px] 2xl:text-[16px] transition-colors cursor-pointer ${isActive
                                ? 'theme-soft-bg theme-text border font-semibold'
                                : 'text-gray-600 theme-hover-item font-medium'
                                }`}
                            >
                              <div className="flex items-center gap-3">
                                <Icon className={`w-[18px] h-[18px] ${isActive ? 'theme-text' : 'text-gray-500'}`} />
                                <span>{t(tab.label)}</span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {visibleExpenseSubTabs.length > 0 && (
                  <div className="space-y-0.5">
                    <button
                      type="button"
                      onClick={() => toggleMenuGroup('expenses')}
                      className={`w-full flex items-center justify-between px-3.5 py-3 rounded-xl text-[12px] lg:text-[14px] 2xl:text-[16px] font-medium transition-colors cursor-pointer ${isExpenseChildActive
                        ? 'theme-soft-bg theme-text border font-semibold'
                        : 'text-gray-700 theme-hover-item'
                        }`}
                    >
                      <div className="flex items-center gap-3.5">
                        <LuReceipt className={`w-[18px] h-[18px] ${isExpenseChildActive ? 'theme-text' : 'text-gray-500'}`} />
                        <span>{t('Expense Management')}</span>
                      </div>
                      {expenseExpanded ? (
                        <LuChevronDown className="w-[18px] h-[18px] text-gray-400" />
                      ) : (
                        <LuChevronRight className="w-[18px] h-[18px] text-gray-400" />
                      )}
                    </button>

                    {expenseExpanded && (
                      <div className="ml-5 pl-3 border-l border-gray-200 space-y-0.5 py-0.5">
                        {visibleExpenseSubTabs.map(tab => {
                          const Icon = tab.icon;
                          const isActive = effectiveTab === tab.id;
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => {
                                onTabChange(tab.id);
                                setBottomMenuOpen(false);
                              }}
                              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-[12px] lg:text-[14px] 2xl:text-[16px] transition-colors cursor-pointer ${isActive
                                ? 'theme-soft-bg theme-text border font-semibold'
                                : 'text-gray-600 theme-hover-item font-medium'
                                }`}
                            >
                              <div className="flex items-center gap-3">
                                <Icon className={`w-[18px] h-[18px] ${isActive ? 'theme-text' : 'text-gray-500'}`} />
                                <span>{t(tab.label)}</span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {visibleCashBankSubTabs.length > 0 && (
                  <div className="space-y-0.5">
                    <button
                      type="button"
                      onClick={() => toggleMenuGroup('cashBank')}
                      className={`w-full flex items-center justify-between px-3.5 py-3 rounded-xl text-[12px] lg:text-[14px] 2xl:text-[16px] font-medium transition-colors cursor-pointer ${isCashBankChildActive
                        ? 'theme-soft-bg theme-text border font-semibold'
                        : 'text-gray-700 theme-hover-item'
                        }`}
                    >
                      <div className="flex items-center gap-3.5">
                        <LuLandmark className={`w-[18px] h-[18px] ${isCashBankChildActive ? 'theme-text' : 'text-gray-500'}`} />
                        <span>{t('Cash & Bank')}</span>
                      </div>
                      {cashBankExpanded ? (
                        <LuChevronDown className="w-[18px] h-[18px] text-gray-400" />
                      ) : (
                        <LuChevronRight className="w-[18px] h-[18px] text-gray-400" />
                      )}
                    </button>

                    {cashBankExpanded && (
                      <div className="ml-5 pl-3 border-l border-gray-200 space-y-0.5 py-0.5">
                        {visibleCashBankSubTabs.map(tab => {
                          const Icon = tab.icon;
                          const isActive = effectiveTab === tab.id;
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => {
                                onTabChange(tab.id);
                                setBottomMenuOpen(false);
                              }}
                              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-[12px] lg:text-[14px] 2xl:text-[16px] transition-colors cursor-pointer ${isActive
                                ? 'theme-soft-bg theme-text border font-semibold'
                                : 'text-gray-600 theme-hover-item font-medium'
                                }`}
                            >
                              <div className="flex items-center gap-3">
                                <Icon className={`w-[18px] h-[18px] ${isActive ? 'theme-text' : 'text-gray-500'}`} />
                                <span>{t(tab.label)}</span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {visibleAccountingSubTabs.length > 0 && (
                  <div className="space-y-0.5">
                    <button
                      type="button"
                      onClick={() => toggleMenuGroup('accounting')}
                      className={`w-full flex items-center justify-between px-3.5 py-3 rounded-xl text-[12px] lg:text-[14px] 2xl:text-[16px] font-medium transition-colors cursor-pointer ${isAccountingChildActive
                        ? 'theme-soft-bg theme-text border font-semibold'
                        : 'text-gray-700 theme-hover-item'
                        }`}
                    >
                      <div className="flex items-center gap-3.5">
                        <LuCalculator className={`w-[18px] h-[18px] ${isAccountingChildActive ? 'theme-text' : 'text-gray-500'}`} />
                        <span>{t('Accounting')}</span>
                      </div>
                      {accountingExpanded ? (
                        <LuChevronDown className="w-[18px] h-[18px] text-gray-400" />
                      ) : (
                        <LuChevronRight className="w-[18px] h-[18px] text-gray-400" />
                      )}
                    </button>

                    {accountingExpanded && (
                      <div className="ml-5 pl-3 border-l border-gray-200 space-y-0.5 py-0.5">
                        {visibleAccountingSubTabs.map(tab => {
                          const Icon = tab.icon;
                          const isActive = effectiveTab === tab.id;
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => {
                                onTabChange(tab.id);
                                setBottomMenuOpen(false);
                              }}
                              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-[12px] lg:text-[14px] 2xl:text-[16px] transition-colors cursor-pointer ${isActive
                                ? 'theme-soft-bg theme-text border font-semibold'
                                : 'text-gray-600 theme-hover-item font-medium'
                                }`}
                            >
                              <div className="flex items-center gap-3">
                                <Icon className={`w-[18px] h-[18px] ${isActive ? 'theme-text' : 'text-gray-500'}`} />
                                <span>{t(tab.label)}</span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {visibleMainTabs.filter(tab => tab.id !== 'pos').map(renderMobileSheetTab)}
              </div>

              {/* Compact Account & Sign Out Footer */}
              {currentUser && (
                <div className="px-4 py-3 border-t border-gray-100 bg-gray-50/70 flex items-center justify-between gap-3 shrink-0">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="theme-accent w-8 h-8 rounded-full bg-gray-900 flex items-center justify-center text-white text-xs font-semibold shrink-0">
                      {currentUser.name?.charAt(0).toUpperCase() || 'U'}
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-gray-900 text-xs truncate leading-tight">{currentUser.name}</p>
                      <span className="text-[11px] text-gray-500 truncate block">
                        {t(getRoleLabel(currentUser.role))}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setBottomMenuOpen(false);
                      onLogout();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 transition-colors cursor-pointer shrink-0"
                  >
                    <LuLogOut className="w-[18px] h-[18px]" />
                    <span>{t('Sign Out')}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

      </div>

    </div>
  );
}
