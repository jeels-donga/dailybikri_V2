import { getDefaultTabForRole, isTabAllowedForRole } from './roles.js';
import { SHOW_PUBLIC_PRICING_PAGE, isSubscriptionUiVisibleForRole } from '../../shared/subscriptionPlans.js';

export const VALID_ROUTES = [
  'pos', 'all-sales', 'add-sale', 'sell-return',
  'purchase-entry', 'purchase-invoices', 'purchase-return', 'purchase-payment', 'purchase-history',
  'suppliers', 'supplier-ledger', 'supplier-outstanding', 'supplier-payments', 'supplier-purchases',
  'rojgar', 'rojgar-ledger', 'rojgar-payroll',
  'expenses', 'expense-categories', 'expense-period', 'recurring-expenses', 'expense-reports',
  'cash-transactions', 'bank-accounts', 'upi-accounts', 'bank-transfers', 'cash-bank-book', 'daily-closing',
  'chart-of-accounts', 'journal-entries', 'general-ledger', 'trial-balance', 'profit-and-loss', 'balance-sheet', 'debit-credit-notes',
  'invoices', 'inventory', 'khata', 'reports', 'dashboard', 'staff', 'subscription', 'settings'
];

export const LOGIN_ROUTE = '/login';
export const REGISTER_ROUTE = '/register';
export const FORGOT_PASSWORD_ROUTE = '/forgot-password';
export const WEBSITE_ROUTE = '/';
export const DOWNLOAD_ROUTE = '/download';
export const SUPPORT_ROUTE = '/support';
export const PRICING_ROUTE = '/pricing';
export const FEATURES_ROUTE = '/features';
export const PUBLIC_WEBSITE_ROUTES = [
  '',
  'website',
  'download',
  'apk',
  'support',
  'help',
  'pricing',
  'plans',
  'features'
];

/**
 * Normalize a raw route/tab slug to a canonical app tab id.
 */
export function normalizeRoute(raw) {
  const clean = String(raw || '').trim().replace(/^\/+|\/+$/g, '').toLowerCase();
  if (clean === 'invoices') return 'all-sales';
  return VALID_ROUTES.includes(clean) ? clean : 'pos';
}

/**
 * Check whether the current pathname points to the login route.
 */
export function isLoginPath(pathname = '') {
  const clean = String(pathname || '').trim().replace(/^\/+|\/+$/g, '').toLowerCase();
  return clean === 'login';
}

/**
 * Check whether the current pathname points to a standalone registration path.
 */
export function isRegisterPath(pathname = '') {
  const clean = String(pathname || '').trim().replace(/^\/+|\/+$/g, '').toLowerCase();
  return clean === 'register' || clean === 'signup';
}

/**
 * Check whether the current pathname points to the forgot-password route.
 */
export function isForgotPasswordPath(pathname = '') {
  const clean = String(pathname || '').trim().replace(/^\/+|\/+$/g, '').toLowerCase();
  return clean === 'forgot-password' || clean === 'reset-password';
}

/**
 * Check whether the current pathname points to any public auth screen (/login, /register, /forgot-password).
 */
export function isAuthPath(pathname = '') {
  return isLoginPath(pathname) || isRegisterPath(pathname) || isForgotPasswordPath(pathname);
}

/**
 * Check whether the current pathname points to the public APK download path.
 */
export function isDownloadPath(pathname = '') {
  const clean = String(pathname || '').trim().replace(/^\/+|\/+$/g, '').toLowerCase();
  return clean === 'download' || clean === 'apk';
}

/**
 * Check whether the current pathname points to the public support center route.
 */
export function isSupportPath(pathname = '') {
  const clean = String(pathname || '').trim().replace(/^\/+|\/+$/g, '').toLowerCase();
  return clean === 'support' || clean === 'help';
}

/**
 * Check whether the current pathname points to the public pricing landing route.
 */
export function isPricingPath(pathname = '') {
  const clean = String(pathname || '').trim().replace(/^\/+|\/+$/g, '').toLowerCase();
  return clean === 'pricing' || clean === 'plans';
}

/**
 * Check whether the current pathname points to the public features landing route.
 */
export function isFeaturesPath(pathname = '') {
  const clean = String(pathname || '').trim().replace(/^\/+|\/+$/g, '').toLowerCase();
  return clean === 'features';
}

/**
 * Check whether the current pathname belongs to the public marketing/download website.
 */
export function isPublicWebsitePath(pathname = '') {
  const clean = String(pathname || '').trim().replace(/^\/+|\/+$/g, '').toLowerCase();
  return PUBLIC_WEBSITE_ROUTES.includes(clean);
}

/**
 * Determine which public view should render for a given pathname and query string.
 */
export function resolvePublicViewFromLocation(pathname = '', search = '', hash = '') {
  if (isRegisterPath(pathname)) {
    return { view: 'login', initialMode: 'register', section: null };
  }
  if (isForgotPasswordPath(pathname)) {
    return { view: 'login', initialMode: 'forgot-password', section: null };
  }
  if (isSupportPath(pathname)) {
    return { view: 'support', initialMode: 'signin', section: null };
  }
  if (SHOW_PUBLIC_PRICING_PAGE && isPricingPath(pathname)) {
    return { view: 'pricing', initialMode: 'signin', section: null };
  }
  if (isFeaturesPath(pathname)) {
    return { view: 'features', initialMode: 'signin', section: null };
  }
  if (isLoginPath(pathname)) {
    const params = new URLSearchParams(String(search || '').replace(/^\?/, ''));
    const modeParam = String(params.get('mode') || '').trim().toLowerCase();
    const initialMode =
      modeParam === 'register' || modeParam === 'signup'
        ? 'register'
        : modeParam === 'forgot-password' || modeParam === 'forgot' || modeParam === 'reset-password'
          ? 'forgot-password'
          : 'signin';
    return {
      view: 'login',
      initialMode,
      section: null
    };
  }
  if (getRequestedRouteFromLocation(pathname, hash)) {
    return { view: 'redirect-login', initialMode: 'signin', section: null };
  }
  return {
    view: 'website',
    initialMode: 'signin',
    section: isDownloadPath(pathname) ? 'download' : null
  };
}

/**
 * Extract a valid app tab route from pathname or hash, or null if not an app tab route.
 */
export function getRequestedRouteFromLocation(pathname = '', hash = '') {
  const cleanPath = String(pathname || '').trim().replace(/^\/+|\/+$/g, '').toLowerCase();
  if (VALID_ROUTES.includes(cleanPath)) return normalizeRoute(cleanPath);
  const cleanHash = String(hash || '').trim().replace(/^#\/?/, '').toLowerCase();
  if (VALID_ROUTES.includes(cleanHash)) return normalizeRoute(cleanHash);
  return null;
}

/**
 * Read the current browser URL and return a valid tab id (defaulting to 'pos').
 */
export function getRouteFromUrl() {
  if (typeof window === 'undefined') return 'pos';
  return getRequestedRouteFromLocation(window.location.pathname, window.location.hash) || 'pos';
}

/**
 * Resolve a tab id against the user's role permissions.
 */
export function resolveAllowedTab(tabId, role) {
  const validTab = normalizeRoute(tabId);
  if (!role) return validTab;
  if (validTab === 'subscription' && !isSubscriptionUiVisibleForRole(role)) {
    return getDefaultTabForRole(role);
  }
  return isTabAllowedForRole(validTab, role) ? validTab : getDefaultTabForRole(role);
}

/**
 * Resolve the target route after successful login, preserving allowed intended routes.
 */
export function resolvePostLoginRoute(intendedRoute, role) {
  if (intendedRoute && VALID_ROUTES.includes(intendedRoute)) {
    return resolveAllowedTab(intendedRoute, role);
  }
  return getDefaultTabForRole(role);
}
