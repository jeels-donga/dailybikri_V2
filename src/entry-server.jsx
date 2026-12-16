import React from 'react';
import { renderToString } from 'react-dom/server';
import { LanguageProvider } from './context/LanguageContext.jsx';
import WebsiteLanding from './components/WebsiteLanding.jsx';
import PricingLanding from './components/PricingLanding.jsx';
import FeaturesLanding from './components/FeaturesLanding.jsx';
import SupportLanding from './components/SupportLanding.jsx';
import { AppShellSkeleton, AuthScreenSkeleton } from './components/common/ScreenSkeletons.jsx';
import { SHOW_PUBLIC_PRICING_PAGE } from '../shared/subscriptionPlans.js';

const noop = () => {};

const sharedHandlers = {
  currentUser: null,
  onOpenHome: noop,
  onOpenFeatures: noop,
  onOpenPricing: noop,
  onOpenSupport: noop,
  onBookDemo: noop,
  onOpenLogin: noop,
  onOpenApp: noop
};

function Page({ route }) {
  if (route === 'pricing' && SHOW_PUBLIC_PRICING_PAGE) {
    return <PricingLanding {...sharedHandlers} />;
  }
  if (route === 'features') {
    return <FeaturesLanding {...sharedHandlers} initialSection={null} />;
  }
  if (route === 'support') {
    return <SupportLanding {...sharedHandlers} settings={{}} demoIntent={false} />;
  }
  return <WebsiteLanding {...sharedHandlers} initialSection={route === 'download' ? 'download' : null} />;
}

export function renderPage(route) {
  return renderToString(
    <LanguageProvider>
      <Page route={route} />
    </LanguageProvider>
  );
}

// Static first paint for the client-only app routes.
export function renderAppShell() {
  return renderToString(
    <LanguageProvider>
      <AppShellSkeleton tab="pos" />
    </LanguageProvider>
  );
}

// Static first paint for the login, register and password reset routes.
export function renderAuthShell() {
  return renderToString(
    <LanguageProvider>
      <AuthScreenSkeleton />
    </LanguageProvider>
  );
}
