import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DOWNLOAD_ROUTE,
  FORGOT_PASSWORD_ROUTE,
  LOGIN_ROUTE,
  REGISTER_ROUTE,
  SUPPORT_ROUTE,
  PRICING_ROUTE,
  FEATURES_ROUTE,
  WEBSITE_ROUTE,
  getRequestedRouteFromLocation,
  isAuthPath,
  isDownloadPath,
  isForgotPasswordPath,
  isLoginPath,
  isPublicWebsitePath,
  isRegisterPath,
  isSupportPath,
  isPricingPath,
  isFeaturesPath,
  normalizeRoute,
  resolveAllowedTab,
  resolvePostLoginRoute,
  resolvePublicViewFromLocation
} from '../src/utils/authRouting.js';
import {
  SHOW_PUBLIC_PRICING_PAGE,
  SHOW_STORE_PLAN_PAGE
} from '../shared/subscriptionPlans.js';
import {
  getClerkErrorCode,
  getClerkErrorMessage,
  getClerkErrorParam,
  splitFullName
} from '../src/utils/authClient.js';

test('login path detection and requested route parsing work across root, /login, and app routes', () => {
  assert.equal(LOGIN_ROUTE, '/login');
  assert.equal(isLoginPath('/login'), true);
  assert.equal(isLoginPath('/login/'), true);
  assert.equal(isLoginPath('/pos'), false);
  assert.equal(isLoginPath('/'), false);

  assert.equal(getRequestedRouteFromLocation('/', ''), null);
  assert.equal(getRequestedRouteFromLocation('/login', ''), null);
  assert.equal(getRequestedRouteFromLocation('/unknown', ''), null);
  assert.equal(getRequestedRouteFromLocation('/invoices', ''), 'all-sales');
  assert.equal(getRequestedRouteFromLocation('/khata', ''), 'khata');
  assert.equal(getRequestedRouteFromLocation('/', '#/inventory'), 'inventory');
});

test('normalizeRoute and resolvePostLoginRoute respect role permissions', () => {
  assert.equal(normalizeRoute('/invoices/'), 'all-sales');
  assert.equal(normalizeRoute('bad-route'), 'pos');

  assert.equal(resolveAllowedTab('settings', 'cashier'), 'pos');
  assert.equal(resolveAllowedTab('settings', 'admin'), 'settings');

  // Unauthenticated /login or / defaults to role landing page after login
  assert.equal(resolvePostLoginRoute(null, 'admin'), 'pos');
  assert.equal(resolvePostLoginRoute(null, 'accountant'), 'dashboard');

  // Deep-linked protected route is preserved if permitted for role, else role default
  assert.equal(resolvePostLoginRoute('inventory', 'admin'), 'inventory');
  assert.equal(resolvePostLoginRoute('inventory', 'cashier'), 'pos');
  assert.equal(resolvePostLoginRoute('subscription', 'superAdmin'), 'subscription');
  assert.equal(
    resolvePostLoginRoute('subscription', 'admin'),
    SHOW_STORE_PLAN_PAGE ? 'subscription' : 'pos'
  );
});

test('public website, download, and register route detection resolve cleanly', () => {
  assert.equal(WEBSITE_ROUTE, '/');
  assert.equal(DOWNLOAD_ROUTE, '/download');

  assert.equal(isPublicWebsitePath('/'), true);
  assert.equal(isPublicWebsitePath('/download'), true);
  assert.equal(isPublicWebsitePath('/apk/'), true);
  assert.equal(isPublicWebsitePath('/website'), true);
  assert.equal(isPublicWebsitePath('/pos'), false);

  assert.equal(isDownloadPath('/download'), true);
  assert.equal(isDownloadPath('/apk'), true);
  assert.equal(isDownloadPath('/'), false);

  assert.equal(SUPPORT_ROUTE, '/support');
  assert.equal(isSupportPath('/support'), true);
  assert.equal(isSupportPath('/help/'), true);
  assert.equal(isSupportPath('/'), false);
  assert.equal(isPublicWebsitePath('/support'), true);
  assert.equal(isPublicWebsitePath('/help'), true);
  assert.deepEqual(resolvePublicViewFromLocation('/support', '', ''), {
    view: 'support',
    initialMode: 'signin',
    section: null
  });
  assert.deepEqual(resolvePublicViewFromLocation('/help/', '', ''), {
    view: 'support',
    initialMode: 'signin',
    section: null
  });

  assert.equal(PRICING_ROUTE, '/pricing');
  assert.equal(isPricingPath('/pricing'), true);
  assert.equal(isPricingPath('/plans/'), true);
  assert.equal(isPricingPath('/'), false);
  assert.equal(isPublicWebsitePath('/pricing'), true);
  assert.equal(isPublicWebsitePath('/plans'), true);
  assert.deepEqual(resolvePublicViewFromLocation('/pricing', '', ''), {
    view: SHOW_PUBLIC_PRICING_PAGE ? 'pricing' : 'website',
    initialMode: 'signin',
    section: null
  });
  assert.deepEqual(resolvePublicViewFromLocation('/plans/', '', ''), {
    view: SHOW_PUBLIC_PRICING_PAGE ? 'pricing' : 'website',
    initialMode: 'signin',
    section: null
  });

  assert.equal(FEATURES_ROUTE, '/features');
  assert.equal(isFeaturesPath('/features'), true);
  assert.equal(isFeaturesPath('/features/'), true);
  assert.equal(isFeaturesPath('/'), false);
  assert.equal(isPublicWebsitePath('/features'), true);
  assert.deepEqual(resolvePublicViewFromLocation('/features', '', ''), {
    view: 'features',
    initialMode: 'signin',
    section: null
  });
  assert.deepEqual(resolvePublicViewFromLocation('/features/', '', ''), {
    view: 'features',
    initialMode: 'signin',
    section: null
  });

  assert.equal(isRegisterPath('/register'), true);
  assert.equal(isRegisterPath('/signup'), true);
  assert.equal(isRegisterPath('/login'), false);

  assert.equal(REGISTER_ROUTE, '/register');
  assert.equal(FORGOT_PASSWORD_ROUTE, '/forgot-password');
  assert.equal(isForgotPasswordPath('/forgot-password'), true);
  assert.equal(isForgotPasswordPath('/reset-password'), true);
  assert.equal(isForgotPasswordPath('/login'), false);

  assert.equal(isAuthPath('/login'), true);
  assert.equal(isAuthPath('/register'), true);
  assert.equal(isAuthPath('/forgot-password'), true);
  assert.equal(isAuthPath('/pos'), false);

  assert.deepEqual(resolvePublicViewFromLocation('/', '', ''), {
    view: 'website',
    initialMode: 'signin',
    section: null
  });
  assert.deepEqual(resolvePublicViewFromLocation('/download', '', ''), {
    view: 'website',
    initialMode: 'signin',
    section: 'download'
  });
  assert.deepEqual(resolvePublicViewFromLocation('/login', '?mode=register', ''), {
    view: 'login',
    initialMode: 'register',
    section: null
  });
  assert.deepEqual(resolvePublicViewFromLocation('/register', '', ''), {
    view: 'login',
    initialMode: 'register',
    section: null
  });
  assert.deepEqual(resolvePublicViewFromLocation('/forgot-password', '', ''), {
    view: 'login',
    initialMode: 'forgot-password',
    section: null
  });
  assert.deepEqual(resolvePublicViewFromLocation('/login', '?mode=forgot-password', ''), {
    view: 'login',
    initialMode: 'forgot-password',
    section: null
  });
  assert.deepEqual(resolvePublicViewFromLocation('/khata', '', ''), {
    view: 'redirect-login',
    initialMode: 'signin',
    section: null
  });
});

test('authClient helpers parse Clerk errors and split names cleanly', () => {
  assert.deepEqual(splitFullName('Rahul Sharma'), { firstName: 'Rahul', lastName: 'Sharma' });
  assert.deepEqual(splitFullName('Rahul'), { firstName: 'Rahul', lastName: '' });
  assert.deepEqual(splitFullName(''), { firstName: '', lastName: '' });

  const wrappedErr = {
    error: {
      errors: [{ code: 'form_param_unknown', longMessage: 'Detailed error', meta: { paramName: 'username' } }]
    }
  };
  assert.equal(getClerkErrorMessage(wrappedErr, 'Fallback'), 'Detailed error');
  assert.equal(getClerkErrorCode(wrappedErr), 'form_param_unknown');
  assert.equal(getClerkErrorParam(wrappedErr), 'username');
  assert.equal(getClerkErrorMessage(null, 'Fallback'), 'Fallback');
});
