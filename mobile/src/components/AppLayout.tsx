import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  LuChevronDown,
  LuChevronRight,
  LuClock,
  LuLock,
  LuLogOut,
  LuMail,
  LuMenu,
  LuMoon,
  LuPanelLeftClose,
  LuPhone,
  LuPin,
  LuSettings,
  LuSun,
  LuTriangleAlert,
  LuUser,
  LuX,
} from 'react-icons/lu';
import { AppIconName, ReactIcon } from './ReactIcon';
import { AppLanguage, AuthUser, StoreSettings, TabId } from '../types';
import { useTheme } from '../context/ThemeContext';
import { useTranslation } from '../context/LanguageContext';
import LanguageSwitcher from './LanguageSwitcher';
import {
  getDefaultTabForRole,
  getRoleLabel,
  isSuperAdminRole,
  isTabAllowedForRole,
} from '../utils/roles';
import {
  SHOW_STORE_PLAN_PAGE,
  isModuleUnlockedForSubscription,
  isSubscriptionUiVisibleForRole,
  isTabUnlockedForSubscription,
  StoreSubscription,
} from '../utils/subscriptionPlans';
import { DailyBikriIcon } from './DailyBikriBrand';
import { useResponsive } from '../utils/responsive';
import { MobileScreenSkeleton } from './ScreenSkeletons';

interface MenuEntry {
  id: TabId;
  label: string;
  shortLabel: string;
  icon: AppIconName;
}

const SELL_CHILDREN: MenuEntry[] = [
  { id: 'all-sales', label: 'All Sales', shortLabel: 'Sales', icon: 'document-text-outline' },
  { id: 'add-sale', label: 'Add Sale', shortLabel: 'Add Sale', icon: 'add-circle-outline' },
  { id: 'sell-return', label: 'Sell Return', shortLabel: 'Returns', icon: 'return-down-back-outline' },
];

const PURCHASE_CHILDREN: MenuEntry[] = [
  { id: 'purchase-entry', label: 'Purchase Entry', shortLabel: 'Buy', icon: 'bag-add-outline' },
  { id: 'purchase-invoices', label: 'Purchase Invoice', shortLabel: 'Bills', icon: 'document-text-outline' },
  { id: 'purchase-return', label: 'Purchase Return', shortLabel: 'Return', icon: 'return-down-back-outline' },
  { id: 'purchase-payment', label: 'Purchase Payment', shortLabel: 'Pay', icon: 'wallet-outline' },
  { id: 'purchase-history', label: 'Purchase History', shortLabel: 'History', icon: 'time-outline' },
];

const SUPPLIER_CHILDREN: MenuEntry[] = [
  { id: 'suppliers', label: 'Add / Edit Supplier', shortLabel: 'Suppliers', icon: 'business-outline' },
  { id: 'supplier-ledger', label: 'Supplier Ledger', shortLabel: 'Ledger', icon: 'book-outline' },
  { id: 'supplier-outstanding', label: 'Supplier Outstanding', shortLabel: 'Due', icon: 'time-outline' },
  { id: 'supplier-payments', label: 'Supplier Payment History', shortLabel: 'Payments', icon: 'wallet-outline' },
  { id: 'supplier-purchases', label: 'Supplier Purchase History', shortLabel: 'Orders', icon: 'bag-handle-outline' },
];

const ROJGAR_CHILDREN: MenuEntry[] = [
  { id: 'rojgar', label: 'Workers & Attendance', shortLabel: 'Rojgar', icon: 'shield-checkmark-outline' },
  { id: 'rojgar-ledger', label: 'Worker Ledger & Upad', shortLabel: 'Ledger', icon: 'book-outline' },
  { id: 'rojgar-payroll', label: 'Payroll Summary', shortLabel: 'Payroll', icon: 'wallet-outline' },
];

const EXPENSE_CHILDREN: MenuEntry[] = [
  { id: 'expenses', label: 'Add / Edit Expenses', shortLabel: 'Expenses', icon: 'receipt-outline' },
  { id: 'expense-categories', label: 'Expense Categories', shortLabel: 'Categories', icon: 'pricetag-outline' },
  { id: 'expense-period', label: 'Daily / Monthly Expenses', shortLabel: 'Daily/Mo', icon: 'calendar-outline' },
  { id: 'recurring-expenses', label: 'Recurring Expenses', shortLabel: 'Recurring', icon: 'repeat-outline' },
  { id: 'expense-reports', label: 'Expense Reports', shortLabel: 'Exp Rep', icon: 'bar-chart-outline' },
];

const CASH_BANK_CHILDREN: MenuEntry[] = [
  { id: 'cash-transactions', label: 'Cash In / Cash Out', shortLabel: 'Cash In/Out', icon: 'swap-vertical-outline' },
  { id: 'bank-accounts', label: 'Bank Accounts', shortLabel: 'Banks', icon: 'business-outline' },
  { id: 'upi-accounts', label: 'UPI Accounts', shortLabel: 'UPI', icon: 'qr-code-outline' },
  { id: 'bank-transfers', label: 'Bank Deposit / Withdrawal', shortLabel: 'Contra', icon: 'swap-horizontal-outline' },
  { id: 'cash-bank-book', label: 'Cash Book / Bank Book', shortLabel: 'Passbook', icon: 'book-outline' },
  { id: 'daily-closing', label: 'Daily Closing Balance', shortLabel: 'Closing', icon: 'lock-closed-outline' },
];

const ACCOUNTING_CHILDREN: MenuEntry[] = [
  { id: 'chart-of-accounts', label: 'Chart of Accounts', shortLabel: 'Accounts', icon: 'business-outline' },
  { id: 'journal-entries', label: 'Journal Entries', shortLabel: 'Journals', icon: 'document-text-outline' },
  { id: 'general-ledger', label: 'General Ledger', shortLabel: 'GL', icon: 'book-outline' },
  { id: 'trial-balance', label: 'Trial Balance', shortLabel: 'Trial Bal', icon: 'scale-outline' },
  { id: 'profit-and-loss', label: 'Profit & Loss', shortLabel: 'P&L', icon: 'trending-up-outline' },
  { id: 'balance-sheet', label: 'Balance Sheet', shortLabel: 'Bal Sheet', icon: 'document-attach-outline' },
  { id: 'debit-credit-notes', label: 'Debit / Credit Note', shortLabel: 'Dr/Cr Note', icon: 'swap-horizontal-outline' },
];

const STANDALONE_TABS: MenuEntry[] = [
  { id: 'pos', label: 'Store', shortLabel: 'Store', icon: 'bag-handle-outline' },
  { id: 'inventory', label: 'Inventory', shortLabel: 'Inventory', icon: 'cube-outline' },
  { id: 'khata', label: 'Khata (Udhaar)', shortLabel: 'Khata', icon: 'people-outline' },
  { id: 'reports', label: 'Reports', shortLabel: 'Reports', icon: 'bar-chart-outline' },
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Dashboard', icon: 'grid-outline' },
  { id: 'staff', label: 'Staff & Roles', shortLabel: 'Staff', icon: 'shield-checkmark-outline' },
  { id: 'subscription', label: 'Plan & Billing', shortLabel: 'Plans', icon: 'card-outline' },
  { id: 'settings', label: 'Settings', shortLabel: 'Settings', icon: 'settings-outline' },
];

const ALL_MENU_MAP: Record<TabId, MenuEntry> = [
  ...STANDALONE_TABS,
  ...SELL_CHILDREN,
  ...PURCHASE_CHILDREN,
  ...SUPPLIER_CHILDREN,
  ...ROJGAR_CHILDREN,
  ...EXPENSE_CHILDREN,
  ...CASH_BANK_CHILDREN,
  ...ACCOUNTING_CHILDREN,
].reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<TabId, MenuEntry>
);

const BOTTOM_PRIORITY: TabId[] = [
  'pos',
  'add-sale',
  'inventory',
  'all-sales',
  'khata',
  'reports',
];

type GroupKey = 'sell' | 'purchase' | 'suppliers' | 'rojgar' | 'expenses' | 'cashBank' | 'accounting';

type DesktopNavEntry =
  | { kind: 'tab'; id: TabId }
  | { kind: 'group'; key: GroupKey };

const DESKTOP_NAV_ORDER: DesktopNavEntry[] = [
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

const MOBILE_SHEET_NAV_ORDER: DesktopNavEntry[] = [
  ...DESKTOP_NAV_ORDER,
  { kind: 'tab', id: 'settings' },
];

export interface AppLayoutProps {
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
  authUser: AuthUser;
  settings: StoreSettings;
  subscription?: StoreSubscription | null;
  pendingAdminCount?: number;
  pendingUpgradeCount?: number;
  onChangeLanguage?: (lang: AppLanguage) => void;
  onToggleThemeMode?: () => void;
  onLogout: () => void;
  loading?: boolean;
  children: React.ReactNode;
}

export default function AppLayout({
  activeTab,
  onSelectTab,
  authUser,
  settings,
  subscription = null,
  pendingAdminCount = 0,
  pendingUpgradeCount = 0,
  onChangeLanguage,
  onToggleThemeMode,
  onLogout,
  loading = false,
  children,
}: AppLayoutProps) {
  const { tokens, isDark, setThemePrefs } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { width, isSmallPhone, isTablet, isDesktop, isTabletOrDesktop } = useResponsive();
  const is2xl = width >= 1536;
  const menuFontSize = is2xl ? 16 : isDesktop ? 14 : 12;
  const headerTitleFontSize = isDesktop ? 16 : 12;
  const headerSubFontSize = isDesktop ? 14 : 10;
  const userHeadingFontSize = isDesktop ? 16 : 12;
  const userRoleFontSize = is2xl ? 14 : isDesktop ? 12 : 10;
  const webRobotoStyle = Platform.OS === 'web' ? { fontFamily: "'Roboto', sans-serif" } : undefined;

  const [menuSheetOpen, setMenuSheetOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [headerHeight, setHeaderHeight] = useState(55);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() =>
    Platform.OS === 'web' ? true : isTablet && !isDesktop
  );
  const [sidebarHovered, setSidebarHovered] = useState(false);
  const ignoreHoverUntilLeaveRef = useRef(false);
  const [expandedMenuGroup, setExpandedMenuGroup] = useState<string | null>(null);
  const toggleMenuGroup = (group: string) => {
    setExpandedMenuGroup((prev) => (prev === group ? null : group));
  };

  const isMini = sidebarCollapsed && !sidebarHovered;
  const isSuperAdmin = isSuperAdminRole(authUser.role);

  const toggleSidebarPin = () => {
    setSidebarCollapsed((prev) => {
      const nextCollapsed = !prev;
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

  const allowedSell = useMemo(
    () => SELL_CHILDREN.filter((item) => isTabAllowedForRole(item.id, authUser.role)),
    [authUser.role]
  );

  const allowedPurchase = useMemo(
    () => PURCHASE_CHILDREN.filter((item) => isTabAllowedForRole(item.id, authUser.role)),
    [authUser.role]
  );

  const allowedSupplier = useMemo(
    () => SUPPLIER_CHILDREN.filter((item) => isTabAllowedForRole(item.id, authUser.role)),
    [authUser.role]
  );

  const allowedRojgar = useMemo(
    () => ROJGAR_CHILDREN.filter((item) => isTabAllowedForRole(item.id, authUser.role)),
    [authUser.role]
  );

  const allowedExpense = useMemo(
    () => EXPENSE_CHILDREN.filter((item) => isTabAllowedForRole(item.id, authUser.role)),
    [authUser.role]
  );

  const allowedCashBank = useMemo(
    () => CASH_BANK_CHILDREN.filter((item) => isTabAllowedForRole(item.id, authUser.role)),
    [authUser.role]
  );

  const allowedAccounting = useMemo(
    () => ACCOUNTING_CHILDREN.filter((item) => isTabAllowedForRole(item.id, authUser.role)),
    [authUser.role]
  );

  const visibleMainTabs = useMemo(
    () =>
      STANDALONE_TABS.filter(
        (item) =>
          isTabAllowedForRole(item.id, authUser.role) &&
          (item.id !== 'subscription' || isSubscriptionUiVisibleForRole(authUser.role))
      ).map((item) =>
        item.id === 'subscription' && isSuperAdmin
          ? { ...item, label: 'Plans & Subscriptions' }
          : item
      ),
    [authUser.role, isSuperAdmin]
  );

  const mainTabById = useMemo(
    () =>
      visibleMainTabs.reduce(
        (acc, item) => {
          acc[item.id] = item;
          return acc;
        },
        {} as Partial<Record<TabId, MenuEntry>>
      ),
    [visibleMainTabs]
  );

  const allowedBottomTabs = useMemo(() => {
    return BOTTOM_PRIORITY.filter((id) => isTabAllowedForRole(id, authUser.role))
      .slice(0, 3)
      .map((id) => ALL_MENU_MAP[id]);
  }, [authUser.role]);

  const mobileBottomLeftTabs = allowedBottomTabs.slice(0, 2);
  const mobileBottomRightTabs = allowedBottomTabs.slice(2, 3);
  const centerHomeTab: TabId = isTabAllowedForRole('dashboard', authUser.role)
    ? 'dashboard'
    : getDefaultTabForRole(authUser.role);
  const isCenterLogoActive =
    activeTab === centerHomeTab && !allowedBottomTabs.some((t) => t.id === activeTab);

  const activeEntry =
    activeTab === 'subscription' && isSuperAdmin
      ? { ...ALL_MENU_MAP.subscription, label: 'Plans & Subscriptions' }
      : ALL_MENU_MAP[activeTab] || ALL_MENU_MAP.pos;
  const storeName = settings?.storeName || '';
  const headerSubtitle = [
    storeName,
    settings?.upiVpa ? `${t('UPI')}: ${settings.upiVpa}` : '',
  ]
    .filter(Boolean)
    .join(' • ');
  const moreActive =
    menuSheetOpen || (!allowedBottomTabs.some((t) => t.id === activeTab) && !isCenterLogoActive);

  const isSellChildActive = allowedSell.some((c) => c.id === activeTab);
  const isPurchaseChildActive = allowedPurchase.some((c) => c.id === activeTab);
  const isSupplierChildActive = allowedSupplier.some((c) => c.id === activeTab);
  const isRojgarChildActive = allowedRojgar.some((c) => c.id === activeTab);
  const isExpenseChildActive = allowedExpense.some((c) => c.id === activeTab);
  const isCashBankChildActive = allowedCashBank.some((c) => c.id === activeTab);
  const isAccountingChildActive = allowedAccounting.some((c) => c.id === activeTab);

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

  useEffect(() => {
    if (activeMenuGroup) {
      setExpandedMenuGroup(activeMenuGroup);
    }
  }, [activeMenuGroup]);

  const menuGroups: Array<{
    key: GroupKey;
    label: string;
    sheetLabel: string;
    icon: AppIconName;
    items: MenuEntry[];
    active: boolean;
    expanded: boolean;
    locked: boolean;
  }> = [
    {
      key: 'sell',
      label: 'Sell',
      sheetLabel: 'Sell & Billing',
      icon: 'arrow-up-circle-outline',
      items: allowedSell,
      active: isSellChildActive,
      expanded: expandedMenuGroup === 'sell',
      locked: false,
    },
    {
      key: 'purchase',
      label: 'Purchase',
      sheetLabel: 'Purchase Management',
      icon: 'arrow-down-circle-outline',
      items: allowedPurchase,
      active: isPurchaseChildActive,
      expanded: expandedMenuGroup === 'purchase',
      locked: !isModuleUnlockedForSubscription('purchases', subscription),
    },
    {
      key: 'suppliers',
      label: 'Suppliers',
      sheetLabel: 'Supplier Management',
      icon: 'business-outline',
      items: allowedSupplier,
      active: isSupplierChildActive,
      expanded: expandedMenuGroup === 'suppliers',
      locked: !isModuleUnlockedForSubscription('suppliers', subscription),
    },
    {
      key: 'rojgar',
      label: 'Rojgar & Payroll',
      sheetLabel: 'Rojgar & Payroll',
      icon: 'shield-checkmark-outline',
      items: allowedRojgar,
      active: isRojgarChildActive,
      expanded: expandedMenuGroup === 'rojgar',
      locked: !isModuleUnlockedForSubscription('rojgar', subscription),
    },
    {
      key: 'expenses',
      label: 'Expenses',
      sheetLabel: 'Expense Management',
      icon: 'receipt-outline',
      items: allowedExpense,
      active: isExpenseChildActive,
      expanded: expandedMenuGroup === 'expenses',
      locked: !isModuleUnlockedForSubscription('expenses', subscription),
    },
    {
      key: 'cashBank',
      label: 'Cash & Bank',
      sheetLabel: 'Cash & Bank',
      icon: 'business-outline',
      items: allowedCashBank,
      active: isCashBankChildActive,
      expanded: expandedMenuGroup === 'cashBank',
      locked: !isModuleUnlockedForSubscription('cashBank', subscription),
    },
    {
      key: 'accounting',
      label: 'Accounting',
      sheetLabel: 'Accounting',
      icon: 'calculator-outline',
      items: allowedAccounting,
      active: isAccountingChildActive,
      expanded: expandedMenuGroup === 'accounting',
      locked: !isModuleUnlockedForSubscription('accounting', subscription),
    },
  ];

  const menuGroupByKey = menuGroups.reduce(
    (acc, group) => {
      acc[group.key] = group;
      return acc;
    },
    {} as Record<GroupKey, (typeof menuGroups)[number]>
  );

  const handleNavigate = (tab: TabId) => {
    setMenuSheetOpen(false);
    setUserMenuOpen(false);
    onSelectTab(tab);
  };

  const handleDesktopGroupPress = (group: (typeof menuGroups)[number]) => {
    const wasMini = isMini;
    if (wasMini && Platform.OS === 'web') {
      setSidebarHovered(true);
    } else if (wasMini) {
      setSidebarCollapsed(false);
    }

    if (!group.active) {
      setExpandedMenuGroup(group.key);
      if (group.items[0]) {
        onSelectTab(group.items[0].id);
      }
      return;
    }

    if (wasMini) {
      setExpandedMenuGroup(group.key);
      return;
    }

    toggleMenuGroup(group.key);
  };

  const renderBrandAvatar = (size = 32) => {
    if (settings?.logoUrl) {
      return (
        <Image
          source={{ uri: settings.logoUrl }}
          style={{ width: size, height: size, borderRadius: 8 }}
          resizeMode="contain"
        />
      );
    }
    if (!settings?.storeName || /dailybikri/i.test(settings.storeName)) {
      return <DailyBikriIcon size={size} />;
    }
    return (
      <View
        style={[
          styles.headerBadge,
          {
            width: size,
            height: size,
            backgroundColor: tokens.palette.accent,
            borderColor: tokens.isDark ? '#1f2937' : '#1f2937',
          },
        ]}
      >
        <Text style={[styles.headerBadgeText, { color: tokens.palette.accentFg }]}>
          {storeName.slice(0, 1).toUpperCase()}
        </Text>
      </View>
    );
  };

  const activeDesktopLeafBg = tokens.palette.accent;
  const activeDesktopLeafFg = tokens.palette.accentFg;

  const renderDesktopSidebarItems = () =>
    DESKTOP_NAV_ORDER.map((entry) => {
      if (entry.kind === 'group') {
        const group = menuGroupByKey[entry.key];
        if (!group || group.items.length === 0) return null;
        const showSubmenu = !isMini && group.expanded;

        if (isMini) {
          return (
            <TouchableOpacity
              key={group.key}
              onPress={() => handleDesktopGroupPress(group)}
              style={[
                styles.railBtn,
                group.active && {
                  backgroundColor: tokens.palette.accentSoft,
                  borderWidth: 1,
                  borderColor: tokens.palette.accentBorder,
                },
              ]}
              accessibilityLabel={t(group.label)}
            >
              <ReactIcon
                icon={group.icon}
                size={18}
                color={group.active ? tokens.palette.accent : tokens.textSecondary}
              />
            </TouchableOpacity>
          );
        }

        return (
          <View key={group.key} style={{ marginVertical: 1 }}>
            <TouchableOpacity
              onPress={() => handleDesktopGroupPress(group)}
              style={[
                styles.sidebarRow,
                group.active && {
                  backgroundColor: tokens.palette.accentSoft,
                  borderWidth: 1,
                  borderColor: tokens.palette.accentBorder,
                  paddingHorizontal: 10,
                  paddingVertical: 7,
                },
              ]}
              accessibilityLabel={t(group.label)}
              accessibilityState={{ expanded: showSubmenu }}
            >
              <View style={styles.sidebarRowLeft}>
                <ReactIcon
                  icon={group.icon}
                  size={18}
                  color={group.active ? tokens.palette.accent : tokens.textSecondary}
                />
                <Text
                  numberOfLines={1}
                  style={[
                    webRobotoStyle,
                    {
                      fontSize: menuFontSize,
                      fontWeight: group.active ? '600' : '500',
                      color: group.active ? tokens.palette.accent : tokens.textSecondary,
                      flexShrink: 1,
                    },
                  ]}
                >
                  {t(group.label)}
                </Text>
                {group.locked && <ReactIcon icon={LuLock} size={18} color={tokens.amberText} />}
              </View>
              <ReactIcon
                icon={group.expanded ? LuChevronDown : LuChevronRight}
                size={18}
                color={group.active ? tokens.palette.accent : tokens.textSecondary}
              />
            </TouchableOpacity>

            {showSubmenu && (
              <View style={[styles.desktopSubGroup, { borderLeftColor: tokens.border }]}>
                {group.items.map((child) => {
                  const isActive = activeTab === child.id;
                  return (
                    <TouchableOpacity
                      key={child.id}
                      activeOpacity={0.75}
                      onPress={() => handleNavigate(child.id)}
                      style={[
                        styles.desktopSubRow,
                        isActive && { backgroundColor: activeDesktopLeafBg },
                      ]}
                    >
                      <ReactIcon
                        icon={child.icon}
                        size={18}
                        color={isActive ? activeDesktopLeafFg : tokens.textSecondary}
                      />
                      <Text
                        numberOfLines={1}
                        style={[
                          webRobotoStyle,
                          {
                            fontSize: menuFontSize,
                            fontWeight: '500',
                            color: isActive ? activeDesktopLeafFg : tokens.textSecondary,
                            flexShrink: 1,
                          },
                        ]}
                      >
                        {t(child.label)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
          </View>
        );
      }

      const tab = mainTabById[entry.id];
      if (!tab) return null;
      const isActive = activeTab === tab.id;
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
        (subscription.isExpired ||
          (subscription.isTrial && Number(subscription.daysRemaining) <= 3));
      const isTabLocked = Boolean(
        subscription && !isSuperAdmin && !isTabUnlockedForSubscription(tab.id, subscription)
      );

      if (isMini) {
        return (
          <TouchableOpacity
            key={tab.id}
            onPress={() => handleNavigate(tab.id)}
            style={[
              styles.railBtn,
              isActive && { backgroundColor: activeDesktopLeafBg },
            ]}
            accessibilityLabel={t(tab.label)}
          >
            <ReactIcon
              icon={tab.icon}
              size={18}
              color={isActive ? activeDesktopLeafFg : tokens.textSecondary}
            />
            {(showPendingBadge || showSubAlertDot || isTabLocked) && (
              <View
                style={[
                  styles.railDot,
                  {
                    backgroundColor:
                      subscription?.isExpired && tab.id === 'subscription' ? '#f43f5e' : '#f59e0b',
                  },
                ]}
              />
            )}
          </TouchableOpacity>
        );
      }

      return (
        <TouchableOpacity
          key={tab.id}
          activeOpacity={0.75}
          onPress={() => handleNavigate(tab.id)}
          style={[
            styles.sidebarRow,
            isActive && { backgroundColor: activeDesktopLeafBg },
          ]}
          accessibilityLabel={t(tab.label)}
        >
          <View style={styles.sidebarRowLeft}>
            <ReactIcon
              icon={tab.icon}
              size={18}
              color={isActive ? activeDesktopLeafFg : tokens.textSecondary}
            />
            <Text
              numberOfLines={1}
              style={[
                webRobotoStyle,
                {
                  fontSize: menuFontSize,
                  fontWeight: '500',
                  color: isActive ? activeDesktopLeafFg : tokens.textSecondary,
                  flexShrink: 1,
                },
              ]}
            >
              {t(tab.label)}
            </Text>
          </View>
          {(isTabLocked || showPendingBadge || showSubAlertDot) && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              {isTabLocked && <ReactIcon icon={LuLock} size={18} color="#f59e0b" />}
              {showPendingBadge && (
                <View
                  style={[
                    styles.countBadge,
                    {
                      backgroundColor: isActive ? '#fbbf24' : tokens.amberBg,
                      borderWidth: isActive ? 0 : 1,
                      borderColor: tokens.amberBorder,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 10,
                      fontWeight: '600',
                      color: isActive ? '#030712' : tokens.amberText,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {badgeCount}
                  </Text>
                </View>
              )}
              {showSubAlertDot && (
                <View
                  style={[
                    styles.countBadge,
                    {
                      backgroundColor: subscription?.isExpired ? tokens.roseBg : tokens.amberBg,
                      borderWidth: 1,
                      borderColor: subscription?.isExpired
                        ? tokens.roseBorder
                        : tokens.amberBorder,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 10,
                      fontWeight: '600',
                      color: subscription?.isExpired ? tokens.roseText : tokens.amberText,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {subscription?.isExpired ? t('Expired') : t('{{count}}d', { count: subscription?.daysRemaining })}
                  </Text>
                </View>
              )}
            </View>
          )}
        </TouchableOpacity>
      );
    });

  const renderMobileSheetNavigation = () =>
    MOBILE_SHEET_NAV_ORDER.map((navEntry) => {
      if (navEntry.kind === 'group') {
        const grp = menuGroupByKey[navEntry.key];
        if (!grp || grp.items.length === 0) return null;
        return (
          <View key={grp.key} style={{ marginVertical: 2 }}>
            <TouchableOpacity
              onPress={() => toggleMenuGroup(grp.key)}
              style={[
                styles.sheetRow,
                grp.active && {
                  backgroundColor: tokens.palette.accentSoft,
                  borderWidth: 1,
                  borderColor: tokens.palette.accentBorder,
                },
              ]}
            >
              <View style={styles.sheetRowLeft}>
                <ReactIcon
                  icon={grp.icon}
                  size={18}
                  color={grp.active ? tokens.palette.accent : tokens.textSecondary}
                />
                <Text
                  numberOfLines={1}
                  style={[
                    webRobotoStyle,
                    {
                      fontSize: menuFontSize,
                      color: grp.active ? tokens.palette.accent : tokens.textSecondary,
                      fontWeight: grp.active ? '600' : '500',
                      flexShrink: 1,
                    },
                  ]}
                >
                  {t(grp.sheetLabel)}
                </Text>
                {grp.locked && <ReactIcon icon={LuLock} size={18} color={tokens.amberText} />}
              </View>
              <ReactIcon
                icon={grp.expanded ? LuChevronDown : LuChevronRight}
                size={18}
                color={grp.active ? tokens.palette.accent : tokens.textSecondary}
              />
            </TouchableOpacity>

            {grp.expanded && (
              <View style={[styles.sellGroup, { borderLeftColor: tokens.border }]}>
                {grp.items.map((item) => (
                  <SheetRow
                    key={item.id}
                    entry={item}
                    active={activeTab === item.id}
                    compact
                    fontSize={menuFontSize}
                    onPress={() => handleNavigate(item.id)}
                  />
                ))}
              </View>
            )}
          </View>
        );
      }

      const tab = mainTabById[navEntry.id];
      if (!tab) return null;
      const active = activeTab === tab.id;
      const locked = Boolean(
        subscription &&
          !isSuperAdmin &&
          !isTabUnlockedForSubscription(tab.id, subscription)
      );
      const badgeCount =
        tab.id === 'staff' && isSuperAdmin
          ? pendingAdminCount
          : tab.id === 'subscription' && isSuperAdmin
          ? pendingUpgradeCount
          : 0;

      return (
        <SheetRow
          key={tab.id}
          entry={tab}
          active={active}
          locked={locked}
          badgeCount={badgeCount}
          fontSize={menuFontSize}
          onPress={() => handleNavigate(tab.id)}
        />
      );
    });

  const renderMobileBottomTab = (item: MenuEntry) => {
    const isActive = activeTab === item.id;
    return (
      <TouchableOpacity
        key={item.id}
        activeOpacity={0.75}
        onPress={() => handleNavigate(item.id)}
        style={styles.bottomTab}
      >
        <View
          style={[
            styles.bottomIconWrap,
            isActive && { backgroundColor: tokens.palette.accent },
          ]}
        >
          <ReactIcon
            icon={item.icon}
            size={18}
            color={isActive ? tokens.palette.accentFg : tokens.textMuted}
          />
        </View>
        <Text
          numberOfLines={1}
          style={[
            webRobotoStyle,
            styles.bottomLabel,
            {
              fontSize: menuFontSize,
              color: isActive ? tokens.text : tokens.textMuted,
              fontWeight: isActive ? '600' : '400',
            },
          ]}
        >
          {item.shortLabel ? t(item.shortLabel) : t(item.label.split(' ')[0])}
        </Text>
      </TouchableOpacity>
    );
  };

  const webHoverProps =
    Platform.OS === 'web'
      ? ({
          onMouseEnter: () => {
            if (sidebarCollapsed && !ignoreHoverUntilLeaveRef.current) {
              setSidebarHovered(true);
            }
          },
          onMouseLeave: () => {
            ignoreHoverUntilLeaveRef.current = false;
            setSidebarHovered(false);
          },
        } as Record<string, unknown>)
      : {};

  const hasContactDetails = Boolean(authUser.username || authUser.email || authUser.phone);
  const canOpenSettings = isTabAllowedForRole('settings', authUser.role);
  const isSettingsActive = activeTab === 'settings';
  const userInitial = (authUser.name || authUser.username || 'U').slice(0, 1).toUpperCase();

  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={[styles.root, { backgroundColor: tokens.bg }]}
    >
      <View style={styles.shellRow}>
        {/* Left Side Panel (Sidebar) - Tablet & Desktop (>= 768px) */}
        {isTabletOrDesktop && (
          <View
            {...(webHoverProps as object)}
            style={[
              styles.sidebar,
              {
                width: isMini ? 63 : is2xl ? 280 : 250,
                backgroundColor: tokens.card,
                borderRightColor: tokens.border,
              },
            ]}
          >
            {/* Top: Brand Header & Pin / Collapse Control */}
            <View
              style={[
                styles.sidebarTop,
                { borderBottomColor: tokens.border },
                isMini && { justifyContent: 'center', paddingLeft: 14.5, paddingRight: 14.5 },
              ]}
            >
              {isMini ? (
                <TouchableOpacity
                  onPress={toggleSidebarPin}
                  accessibilityLabel={t('Pin sidebar open')}
                  style={styles.miniBrandBtn}
                >
                  {renderBrandAvatar(32)}
                </TouchableOpacity>
              ) : (
                <>
                  <View style={styles.sidebarBrandRow}>
                    {renderBrandAvatar(32)}
                    <View style={{ flex: 1, minWidth: 0 }}>
                      {storeName ? (
                        <Text
                          style={[webRobotoStyle, styles.sidebarBrandTitle, { color: tokens.text }]}
                          numberOfLines={1}
                        >
                          {storeName}
                        </Text>
                      ) : null}
                      {settings?.gstin ? (
                        <Text
                          style={[webRobotoStyle, styles.sidebarBrandSub, { color: tokens.textMuted }]}
                          numberOfLines={1}
                        >
                          {`${t('GST')}: ${settings.gstin}`}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                  <TouchableOpacity
                    onPress={toggleSidebarPin}
                    style={styles.sidebarCollapseBtn}
                    accessibilityLabel={t(sidebarCollapsed ? 'Pin sidebar open' : 'Collapse sidebar')}
                  >
                    <ReactIcon
                      icon={sidebarCollapsed ? LuPin : LuPanelLeftClose}
                      size={18}
                      color={tokens.textMuted}
                    />
                  </TouchableOpacity>
                </>
              )}
            </View>

            {/* Middle: Navigation Links in Side Panel (No Bottom Footer / No Settings Row) */}
            <ScrollView
              style={styles.sidebarScroll}
              contentContainerStyle={{
                paddingVertical: 12,
                paddingHorizontal: 10,
                gap: 4,
              }}
              showsVerticalScrollIndicator={false}
            >
              {renderDesktopSidebarItems()}
            </ScrollView>
          </View>
        )}

        {/* Right Main Column */}
        <View style={styles.mainColumn}>
          {/* Top Header Bar */}
          <View
            onLayout={(e) => setHeaderHeight(e.nativeEvent.layout.height)}
            style={[
              styles.header,
              {
                backgroundColor: tokens.card,
                borderBottomColor: tokens.border,
                height: isTabletOrDesktop ? 62 : undefined,
                paddingVertical: isTabletOrDesktop ? 0 : 12,
                paddingHorizontal: isDesktop ? 24 : 12,
              },
            ]}
          >
            {/* Left: Store Brand on Mobile & Page Title */}
            <View style={styles.headerLeft}>
              {!isTabletOrDesktop && renderBrandAvatar(32)}
              <View style={{ flex: 1, minWidth: 0, justifyContent: 'center' }}>
                <Text
                  style={[
                    webRobotoStyle,
                    {
                      fontSize: headerTitleFontSize,
                      fontWeight: '600',
                      color: tokens.text,
                      lineHeight: headerTitleFontSize * 1.25,
                    },
                  ]}
                  numberOfLines={1}
                >
                  {t(activeEntry.label)}
                </Text>
                {!!headerSubtitle && (
                  <Text
                    style={[
                      webRobotoStyle,
                      {
                        fontSize: headerSubFontSize,
                        color: tokens.textMuted,
                        lineHeight: headerSubFontSize * 1.3,
                      },
                    ]}
                    numberOfLines={1}
                  >
                    {headerSubtitle}
                  </Text>
                )}
              </View>
            </View>

            {/* Right: Language Switcher, Light/Dark Icon Toggle & User Avatar Dropdown Trigger */}
            <View style={styles.headerRight}>
              <LanguageSwitcher
                variant="dropdown"
                onChange={onChangeLanguage}
                dropdownTop={insets.top + headerHeight + 8}
                dropdownRight={isDesktop ? 24 : 12}
              />
              <TouchableOpacity
                onPress={() =>
                  onToggleThemeMode
                    ? onToggleThemeMode()
                    : setThemePrefs({ themeMode: isDark ? 'light' : 'dark' })
                }
                style={[
                  styles.headerCircleBtn,
                  {
                    backgroundColor: isDark ? 'transparent' : tokens.card,
                    borderColor: tokens.border,
                  },
                ]}
                accessibilityLabel={t(isDark ? 'Switch to light mode' : 'Switch to dark mode')}
              >
                <ReactIcon
                  icon={isDark ? LuSun : LuMoon}
                  size={18}
                  color={isDark ? '#facc15' : tokens.textMuted}
                />
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setUserMenuOpen((prev) => !prev)}
                style={[
                  styles.headerAvatarBtn,
                  {
                    backgroundColor: tokens.palette.accent,
                    borderColor: tokens.isDark ? '#1f2937' : '#1f2937',
                  },
                ]}
                accessibilityLabel={t('User details')}
                accessibilityState={{ expanded: userMenuOpen }}
              >
                {authUser.name ? (
                  <Text
                    style={[
                      webRobotoStyle,
                      {
                        fontSize: menuFontSize,
                        fontWeight: '600',
                        color: tokens.palette.accentFg,
                        lineHeight: menuFontSize,
                      },
                    ]}
                  >
                    {userInitial}
                  </Text>
                ) : (
                  <ReactIcon icon={LuUser} size={18} color={tokens.palette.accentFg} />
                )}
              </TouchableOpacity>
            </View>
          </View>

          {/* Subscription / 15-Day Trial Status Strip */}
          {SHOW_STORE_PLAN_PAGE &&
            subscription &&
            !subscription.isPlatformAdmin &&
            (subscription.isExpired ||
              subscription.isTrial ||
              (subscription.isPaidActive && Number(subscription.daysRemaining) <= 7)) && (
              <View
                style={{
                  backgroundColor: subscription.isExpired
                    ? tokens.roseBg
                    : subscription.isTrial
                    ? tokens.amberBg
                    : tokens.blueBg,
                  borderBottomColor: subscription.isExpired
                    ? tokens.roseBorder
                    : subscription.isTrial
                    ? tokens.amberBorder
                    : tokens.blueBorder,
                  borderBottomWidth: 1,
                  paddingHorizontal: isDesktop ? 24 : isTablet ? 20 : 12,
                  paddingVertical: 7,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 0 }}>
                  <ReactIcon
                    icon={subscription.isExpired ? LuTriangleAlert : LuClock}
                    size={18}
                    color={
                      subscription.isExpired
                        ? tokens.roseText
                        : subscription.isTrial
                        ? tokens.amberText
                        : tokens.blueText
                    }
                  />
                  <Text
                    numberOfLines={2}
                    style={[
                      webRobotoStyle,
                      {
                        flex: 1,
                        fontSize: 12,
                        fontWeight: '500',
                        color: subscription.isExpired
                          ? tokens.roseText
                          : subscription.isTrial
                          ? tokens.amberText
                          : tokens.blueText,
                      },
                    ]}
                  >
                    {subscription.isExpired
                      ? subscription.isTrial
                        ? t('15-Day Trial expired — Read-only mode')
                        : t('{{name}} expired — Read-only mode', { name: t(subscription.planName) })
                      : subscription.isTrial
                      ? t('15-Day Free Trial: {{days}}d left', { days: subscription.daysRemaining })
                      : t('{{name}}: {{days}}d left', {
                          name: t(subscription.planName),
                          days: subscription.daysRemaining,
                        })}
                  </Text>
                </View>
                {isTabAllowedForRole('subscription', authUser.role) &&
                isSubscriptionUiVisibleForRole(authUser.role) ? (
                  <TouchableOpacity
                    onPress={() => onSelectTab('subscription')}
                    style={{
                      backgroundColor: subscription.isExpired ? '#dc2626' : tokens.palette.accent,
                      paddingHorizontal: 10,
                      paddingVertical: 5,
                      borderRadius: 6,
                    }}
                  >
                    <Text style={[webRobotoStyle, { fontSize: 11, fontWeight: '600', color: '#ffffff' }]}>
                      {t(subscription.isExpired ? 'Upgrade' : 'View Plans')}
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            )}

          {/* Main Content */}
          <KeyboardAvoidingView
            behavior={Platform.OS === 'web' ? undefined : 'padding'}
            style={styles.content}
          >
            {loading ? <MobileScreenSkeleton tab={activeTab} /> : children}
          </KeyboardAvoidingView>

          {/* Mobile Bottom Navigation Bar (< 768px) with Center DailyBikri Logo */}
          {!isTabletOrDesktop && (
            <View
              style={[
                styles.bottomBar,
                {
                  backgroundColor: tokens.card,
                  borderTopColor: tokens.border,
                  paddingBottom: Math.max(insets.bottom, 6),
                },
              ]}
            >
              {mobileBottomLeftTabs.map(renderMobileBottomTab)}

              {/* Center Product Logo Button */}
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => handleNavigate(centerHomeTab)}
                accessibilityLabel={t(centerHomeTab === 'dashboard' ? 'Go to Dashboard' : 'Go to Home')}
                style={styles.bottomTab}
              >
                <View
                  style={[
                    styles.centerLogoWrap,
                    {
                      borderColor: isCenterLogoActive ? tokens.palette.accent : 'transparent',
                    },
                  ]}
                >
                  <DailyBikriIcon size={34} />
                </View>
              </TouchableOpacity>

              {mobileBottomRightTabs.map(renderMobileBottomTab)}

              {/* More / Menu Button */}
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => setMenuSheetOpen(true)}
                style={styles.bottomTab}
              >
                <View
                  style={[
                    styles.bottomIconWrap,
                    moreActive && {
                      backgroundColor: tokens.palette.accent,
                    },
                  ]}
                >
                  <ReactIcon
                    icon={LuMenu}
                    size={18}
                    color={moreActive ? tokens.palette.accentFg : tokens.textMuted}
                  />
                  {isSuperAdmin && pendingAdminCount > 0 && <View style={styles.miniAlertDot} />}
                </View>
                <Text
                  numberOfLines={1}
                  style={[
                    webRobotoStyle,
                    styles.bottomLabel,
                    {
                      fontSize: menuFontSize,
                      color: moreActive ? tokens.text : tokens.textMuted,
                      fontWeight: moreActive ? '600' : '400',
                    },
                  ]}
                >
                  {t('More')}
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </View>

      {/* Header User Details Dropdown */}
      <Modal
        visible={userMenuOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setUserMenuOpen(false)}
      >
        <View style={styles.dropdownOverlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setUserMenuOpen(false)} />
          <View
            style={[
              styles.userDropdownCard,
              {
                top: insets.top + headerHeight + 8,
                right: isDesktop ? 24 : 12,
                backgroundColor: tokens.card,
                borderColor: tokens.border,
              },
            ]}
          >
            {/* Section 1: User Details Header */}
            <View
              style={[
                styles.dropdownSection,
                { borderBottomColor: tokens.border, borderBottomWidth: 1 },
              ]}
            >
              <View style={styles.dropdownUserHeader}>
                <View
                  style={[
                    styles.headerAvatarBtn,
                    {
                      backgroundColor: tokens.palette.accent,
                      borderColor: tokens.isDark ? '#1f2937' : '#1f2937',
                    },
                  ]}
                >
                  {authUser.name ? (
                    <Text
                      style={[
                        webRobotoStyle,
                        {
                          fontSize: userHeadingFontSize,
                          fontWeight: '600',
                          color: tokens.palette.accentFg,
                        },
                      ]}
                    >
                      {userInitial}
                    </Text>
                  ) : (
                    <ReactIcon icon={LuUser} size={18} color={tokens.palette.accentFg} />
                  )}
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text
                    numberOfLines={1}
                    style={[
                      webRobotoStyle,
                      {
                        fontSize: userHeadingFontSize,
                        fontWeight: '600',
                        color: tokens.text,
                      },
                    ]}
                  >
                    {authUser.name || authUser.username}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[
                      webRobotoStyle,
                      {
                        fontSize: userRoleFontSize,
                        color: tokens.textSecondary,
                        marginTop: 2,
                      },
                    ]}
                  >
                    {t(getRoleLabel(authUser.role))}
                  </Text>
                </View>
              </View>
            </View>

            {/* Section 2: Username, Email, Number */}
            {hasContactDetails && (
              <View
                style={[
                  styles.dropdownSection,
                  {
                    gap: 12,
                    borderBottomColor: tokens.border,
                    borderBottomWidth: 1,
                  },
                ]}
              >
                {authUser.username ? (
                  <View style={styles.dropdownMetaRow}>
                    <ReactIcon icon={LuUser} size={18} color={tokens.text} />
                    <Text
                      numberOfLines={1}
                      style={[
                        webRobotoStyle,
                        {
                          fontSize: userHeadingFontSize,
                          color: tokens.text,
                          flexShrink: 1,
                        },
                      ]}
                    >
                      @{authUser.username}
                    </Text>
                  </View>
                ) : null}
                {authUser.email ? (
                  <View style={styles.dropdownMetaRow}>
                    <ReactIcon icon={LuMail} size={18} color={tokens.text} />
                    <Text
                      numberOfLines={1}
                      style={[
                        webRobotoStyle,
                        {
                          fontSize: userHeadingFontSize,
                          color: tokens.text,
                          flexShrink: 1,
                        },
                      ]}
                    >
                      {authUser.email}
                    </Text>
                  </View>
                ) : null}
                {authUser.phone ? (
                  <View style={styles.dropdownMetaRow}>
                    <ReactIcon icon={LuPhone} size={18} color={tokens.text} />
                    <Text
                      numberOfLines={1}
                      style={[
                        webRobotoStyle,
                        {
                          fontSize: userHeadingFontSize,
                          color: tokens.text,
                          fontVariant: ['tabular-nums'],
                          flexShrink: 1,
                        },
                      ]}
                    >
                      {authUser.phone}
                    </Text>
                  </View>
                ) : null}
              </View>
            )}

            {/* Section 3: Settings */}
            {canOpenSettings && (
              <View
                style={[
                  styles.dropdownActionWrap,
                  { borderBottomColor: tokens.border, borderBottomWidth: 1 },
                ]}
              >
                <TouchableOpacity
                  activeOpacity={0.75}
                  onPress={() => handleNavigate('settings')}
                  style={[
                    styles.dropdownActionBtn,
                    isSettingsActive && { backgroundColor: tokens.palette.accentSoft },
                  ]}
                >
                  <ReactIcon
                    icon={LuSettings}
                    size={18}
                    color={isSettingsActive ? tokens.palette.accent : tokens.textSecondary}
                  />
                  <Text
                    style={[
                      webRobotoStyle,
                      {
                        fontSize: menuFontSize,
                        fontWeight: '500',
                        color: isSettingsActive ? tokens.palette.accent : tokens.textSecondary,
                      },
                    ]}
                  >
                    {t('Settings')}
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            {/* Section 4: Sign Out */}
            <View style={styles.dropdownActionWrap}>
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => {
                  setUserMenuOpen(false);
                  onLogout();
                }}
                style={styles.dropdownActionBtn}
              >
                <ReactIcon icon={LuLogOut} size={18} color="#dc2626" />
                <Text
                  style={[
                    webRobotoStyle,
                    {
                      fontSize: menuFontSize,
                      fontWeight: '500',
                      color: '#dc2626',
                    },
                  ]}
                >
                  {t('Sign Out')}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Mobile Bottom Sheet Navigation Menu */}
      <Modal
        visible={menuSheetOpen && !isTabletOrDesktop}
        transparent
        animationType="slide"
        onRequestClose={() => setMenuSheetOpen(false)}
      >
        <View style={styles.sheetOverlay}>
          <Pressable style={styles.sheetBackdrop} onPress={() => setMenuSheetOpen(false)} />
          <View
            style={[
              styles.sheetPanel,
              {
                backgroundColor: tokens.card,
                borderColor: tokens.border,
                paddingBottom: Math.max(insets.bottom, 14),
              },
            ]}
          >
            {/* Drag Handle & Close Header */}
            <View style={[styles.sheetHandleHeader, { borderBottomColor: tokens.border }]}>
              <View style={styles.sheetHandleSpacer} />
              <View style={[styles.sheetHandle, { backgroundColor: tokens.borderStrong }]} />
              <TouchableOpacity
                onPress={() => setMenuSheetOpen(false)}
                style={styles.sheetCloseBtn}
                accessibilityLabel={t('Close menu')}
              >
                <ReactIcon icon={LuX} size={18} color={tokens.textMuted} />
              </TouchableOpacity>
            </View>

            {/* Menu Links */}
            <ScrollView style={styles.sheetScroll} showsVerticalScrollIndicator={false}>
              {renderMobileSheetNavigation()}
            </ScrollView>

            {/* Compact Account & Sign Out Footer */}
            <View
              style={[
                styles.sheetFooter,
                {
                  borderTopColor: tokens.border,
                  backgroundColor: tokens.cardSecondary,
                },
              ]}
            >
              <View style={styles.userRow}>
                <View style={[styles.avatar, { backgroundColor: tokens.palette.accent }]}>
                  <Text style={[webRobotoStyle, styles.avatarText, { color: tokens.palette.accentFg }]}>
                    {userInitial}
                  </Text>
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[webRobotoStyle, styles.userName, { color: tokens.text }]} numberOfLines={1}>
                    {authUser.name || authUser.username}
                  </Text>
                  <Text style={[webRobotoStyle, styles.userRole, { color: tokens.textMuted }]} numberOfLines={1}>
                    {t(getRoleLabel(authUser.role))}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => {
                    setMenuSheetOpen(false);
                    onLogout();
                  }}
                  style={[
                    styles.logoutBtn,
                    {
                      backgroundColor: tokens.roseBg,
                      borderColor: tokens.roseBorder,
                    },
                  ]}
                >
                  <ReactIcon icon={LuLogOut} size={18} color={tokens.roseText} />
                  <Text style={[webRobotoStyle, styles.logoutText, { color: tokens.roseText }]}>
                    {t('Sign Out')}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function SheetRow({
  entry,
  active,
  compact = false,
  badgeCount = 0,
  locked = false,
  fontSize = 12,
  onPress,
}: {
  entry: MenuEntry;
  active: boolean;
  compact?: boolean;
  badgeCount?: number;
  locked?: boolean;
  fontSize?: number;
  onPress: () => void;
}) {
  const { tokens } = useTheme();
  const { t } = useTranslation();
  return (
    <TouchableOpacity
      activeOpacity={0.75}
      onPress={onPress}
      style={[
        styles.sheetRow,
        compact && styles.sheetRowCompact,
        active && {
          backgroundColor: tokens.palette.accentSoft,
          borderWidth: 1,
          borderColor: tokens.palette.accentBorder,
        },
      ]}
    >
      <View style={styles.sheetRowLeft}>
        <ReactIcon
          icon={entry.icon}
          size={18}
          color={active ? tokens.palette.accent : tokens.textSecondary}
        />
        <Text
          style={[
            Platform.OS === 'web' ? { fontFamily: "'Roboto', sans-serif" } : undefined,
            {
              fontSize,
              color: active ? tokens.palette.accent : tokens.textSecondary,
              fontWeight: active ? '600' : '500',
              flexShrink: 1,
            },
          ]}
        >
          {t(entry.label)}
        </Text>
      </View>
      {(locked || badgeCount > 0) && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {locked && <ReactIcon icon={LuLock} size={18} color="#f59e0b" />}
          {badgeCount > 0 && (
            <View style={[styles.countBadge, { backgroundColor: '#fef3c7', borderWidth: 1, borderColor: '#fde68a' }]}>
              <Text style={[styles.countBadgeText, { color: '#92400e' }]}>{badgeCount}</Text>
            </View>
          )}
        </View>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  shellRow: {
    flex: 1,
    flexDirection: 'row',
    minWidth: 0,
  },
  sidebar: {
    borderRightWidth: 1,
  },
  sidebarTop: {
    height: 62,
    paddingVertical: 14.5,
    paddingLeft: 14.5,
    paddingRight: 14.5,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  miniBrandBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sidebarBrandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  sidebarBrandTitle: {
    fontSize: 12,
    fontWeight: '600',
  },
  sidebarBrandSub: {
    fontSize: 10,
  },
  sidebarCollapseBtn: {
    padding: 6,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sidebarScroll: {
    flex: 1,
  },
  sidebarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 12,
    paddingRight: 10,
    paddingVertical: 8,
    borderRadius: 8,
  },
  sidebarRowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  desktopSubGroup: {
    marginLeft: 14,
    paddingLeft: 10,
    marginTop: 2,
    borderLeftWidth: 1,
    gap: 2,
    paddingVertical: 2,
  },
  desktopSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  railBtn: {
    width: 42,
    height: 38,
    borderRadius: 8,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  railDot: {
    position: 'absolute',
    top: 6,
    right: 8,
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  mainColumn: {
    flex: 1,
    minWidth: 0,
  },
  header: {
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
    minWidth: 0,
    paddingRight: 8,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flexShrink: 0,
  },
  headerCircleBtn: {
    width: 30,
    height: 30,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerAvatarBtn: {
    width: 30,
    height: 30,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerBadge: {
    width: 32,
    height: 32,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerBadgeText: {
    fontSize: 14,
    fontWeight: '600',
  },
  content: {
    flex: 1,
  },
  bottomBar: {
    borderTopWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingTop: 4,
    paddingHorizontal: 6,
    minHeight: 56,
    ...Platform.select({
      ios: { shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 4, shadowOffset: { height: -2, width: 0 } },
      android: { elevation: 8 },
    }),
  },
  bottomTab: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  bottomIconWrap: {
    width: 26,
    height: 26,
    padding: 4,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  centerLogoWrap: {
    padding: 1,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniAlertDot: {
    position: 'absolute',
    top: -1,
    right: -1,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#f59e0b',
  },
  bottomLabel: {
    letterSpacing: -0.2,
  },
  dropdownOverlay: {
    flex: 1,
  },
  userDropdownCard: {
    position: 'absolute',
    width: 256,
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
    ...Platform.select({
      ios: { shadowColor: '#000', shadowOpacity: 0.14, shadowRadius: 16, shadowOffset: { height: 6, width: 0 } },
      android: { elevation: 12 },
      web: { boxShadow: '0 10px 25px rgba(0, 0, 0, 0.12)' } as unknown as Record<string, unknown>,
    }),
  },
  dropdownSection: {
    padding: 12,
  },
  dropdownUserHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  dropdownMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minWidth: 0,
  },
  dropdownActionWrap: {
    padding: 4,
  },
  dropdownActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: 20,
  },
  sheetOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(17, 24, 39, 0.5)',
  },
  sheetBackdrop: {
    flex: 1,
  },
  sheetPanel: {
    width: '100%',
    maxWidth: 672,
    alignSelf: 'center',
    maxHeight: '84%',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderBottomWidth: 0,
    overflow: 'hidden',
  },
  sheetHandleHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  sheetHandleSpacer: {
    width: 32,
  },
  sheetHandle: {
    width: 44,
    height: 6,
    borderRadius: 99,
  },
  sheetCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetScroll: {
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    marginBottom: 2,
  },
  sheetRowCompact: {
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  sheetRowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    flex: 1,
    minWidth: 0,
  },
  sellGroup: {
    marginLeft: 20,
    paddingLeft: 12,
    borderLeftWidth: 1,
    marginTop: 2,
    marginBottom: 4,
  },
  countBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countBadgeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  sheetFooter: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: 1,
  },
  userRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  avatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 12,
    fontWeight: '600',
  },
  userName: {
    fontSize: 12,
    fontWeight: '600',
  },
  userRole: {
    fontSize: 11,
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  logoutText: {
    fontSize: 12,
    fontWeight: '600',
  },
});
