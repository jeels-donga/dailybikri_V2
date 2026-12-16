import React, { useEffect, useState } from 'react';
import {
  LuArrowRight,
  LuBookOpen,
  LuCircleCheck,
  LuClock,
  LuFileSpreadsheet,
  LuHeadphones,
  LuMail,
  LuPhone,
  LuPrinter,
  LuSend,
  LuSmartphone,
} from 'react-icons/lu';
import { useLanguage } from '../context/LanguageContext';
import WebsiteChrome from './common/WebsiteChrome';
import { apiClient, getApiData } from '../utils/apiClient';

const DEMO_TOPIC = 'Book a Demo';

const FALLBACK_SUPPORT_CONFIG = {
  appName: 'DailyBikri',
  supportEmail: 'support@dailybikri.com',
  supportPhone: '',
  supportHours: 'Mon–Sat, 9:30 AM – 7:30 PM IST',
  responseTarget: 'Within 1 business day',
  topics: [
    'POS Billing & GST',
    'Android APK & Printers',
    'Customer Khata & UPI',
    'Account, Login & OTP',
    'Subscription & Plans',
    'Accounting & Reports',
    DEMO_TOPIC,
    'General Support',
  ],
};

const DEMO_REQUEST_MESSAGE =
  'Hi DailyBikri team, I would like to book a free demo for my store. Please contact me to schedule a convenient time.';

const SUPPORT_GUIDES = [
  {
    icon: LuPrinter,
    title: 'Thermal Printers & Scanners',
    description:
      'Switch between 58mm (2-inch) and 80mm (3-inch) ESC/POS paper rolls inside Store Settings. USB HID and Bluetooth scanners work directly in POS Search.',
  },
  {
    icon: LuBookOpen,
    title: 'Customer Khata & UPI Reminders',
    description:
      'Select any registered customer on checkout to record Udhaar or partial payments, track passbook entries, and share WhatsApp reminders with your UPI QR.',
  },
  {
    icon: LuFileSpreadsheet,
    title: 'GST Slabs, HSN & Bulk Upload',
    description:
      'Configure GST Inclusive or Exclusive pricing per product, download our ready Excel/CSV template in Inventory, and export GSTR-1 JSON reports anytime.',
  },
  {
    icon: LuSmartphone,
    title: 'Android APK & Store Sync',
    description:
      'Install the Android APK on your shop floor phone and sign in with the same store account. Products, invoices, and Khata entries stay synced in real time.',
  },
];

const SUPPORT_FAQ_ITEMS = [
  {
    q: 'How do I reset a forgotten password or login OTP?',
    a: 'Use Forgot Password on the Sign In screen to verify your registered email with a 6-digit OTP and set a new password. Staff sub-users can also ask their Store Admin to update credentials in Staff & Roles.',
  },
  {
    q: 'Why can Base Plan accounts not create Staff sub-users?',
    a: 'The Base Plan supports a single Store Admin login. Upgrade to Standard (1 staff sub-user) or Enterprise (unlimited staff sub-users) from Plans & Subscriptions.',
  },
  {
    q: 'How do Store Admin approval and plan upgrades work?',
    a: 'New Store Admin registrations await Super Admin approval. Store plan upgrade requests submitted from Subscription Settings are activated immediately once verified by the Super Admin.',
  },
  {
    q: 'Where do I configure GSTIN, invoice prefix, and UPI ID for bills?',
    a: 'Open Store Settings as a Store Admin or Manager to update your Business Name, GSTIN, Invoice/Purchase prefixes, Store Logo, Merchant UPI VPA, and application language.',
  },
];

export default function SupportLanding({
  currentUser = null,
  settings = null,
  demoIntent = false,
  onOpenHome,
  onOpenFeatures,
  onOpenPricing,
  onOpenLogin,
  onOpenApp,
}) {
  const { language, t } = useLanguage();
  const [supportConfig, setSupportConfig] = useState(FALLBACK_SUPPORT_CONFIG);
  const [formState, setFormState] = useState(() => ({
    name: currentUser?.name || '',
    phone: currentUser?.phone || '',
    email: currentUser?.email || '',
    storeName: settings?.storeName || '',
    topic: demoIntent ? DEMO_TOPIC : FALLBACK_SUPPORT_CONFIG.topics[0],
    message: demoIntent ? t(DEMO_REQUEST_MESSAGE) : '',
  }));
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [submittedTicket, setSubmittedTicket] = useState(null);

  useEffect(() => {
    let cancelled = false;
    apiClient
      .get('/api/support')
      .then((res) => (res.ok ? getApiData(res) : null))
      .then((data) => {
        if (!cancelled && data?.success && data?.support) {
          const remoteTopics = Array.isArray(data.support.topics) ? data.support.topics : [];
          const topics = remoteTopics.length
            ? remoteTopics.includes(DEMO_TOPIC)
              ? remoteTopics
              : [...remoteTopics, DEMO_TOPIC]
            : null;
          setSupportConfig((prev) => ({
            ...prev,
            ...data.support,
            topics: topics || prev.topics,
          }));
        }
      })
      .catch(() => {
        // Fallback config already covers offline rendering cleanly
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setFormState((prev) => ({
      ...prev,
      name: prev.name || currentUser?.name || '',
      phone: prev.phone || currentUser?.phone || '',
      email: prev.email || currentUser?.email || '',
      storeName: prev.storeName || settings?.storeName || '',
    }));
  }, [currentUser?.name, currentUser?.phone, currentUser?.email, settings?.storeName]);

  const handleFieldChange = (field, value) => {
    setFormState((prev) => ({ ...prev, [field]: value }));
    if (errorMessage) setErrorMessage('');
  };

  const handleBookDemo = () => {
    setSubmittedTicket(null);
    setErrorMessage('');
    setFormState((prev) => ({
      ...prev,
      topic: DEMO_TOPIC,
      message: t(DEMO_REQUEST_MESSAGE),
    }));
    window.setTimeout(() => {
      document.getElementById('support-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      document.getElementById('support-name')?.focus({ preventScroll: true });
    }, 0);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;

    const cleanName = formState.name.trim();
    const cleanPhone = formState.phone.trim();
    const cleanEmail = formState.email.trim();
    const cleanMessage = formState.message.trim();

    if (cleanName.length < 2) {
      setErrorMessage(t('Please enter your name (at least 2 characters).'));
      return;
    }
    if (!cleanEmail && !cleanPhone) {
      setErrorMessage(t('Please provide an email address or phone number so our team can reach you.'));
      return;
    }
    if (cleanMessage.length < 10) {
      setErrorMessage(t('Please describe your question or issue (at least 10 characters).'));
      return;
    }

    setSubmitting(true);
    setErrorMessage('');
    try {
      const headers = {};
      const token =
        typeof window !== 'undefined' ? window.localStorage.getItem('ezo_token') : null;
      if (token && token !== 'clerk-session') {
        headers.Authorization = `Bearer ${token}`;
      }

      const res = await apiClient.post(
        '/api/support',
        {
          name: cleanName,
          phone: cleanPhone,
          email: cleanEmail,
          storeName: formState.storeName.trim(),
          topic: formState.topic,
          message: cleanMessage,
          language,
          source: 'web',
        },
        { headers }
      );
      const data = getApiData(res);
      if (!res.ok || !data?.success) {
        setErrorMessage(data?.message ? t(data.message) : t('Unable to submit support request right now.'));
        return;
      }

      setSubmittedTicket(data.ticket || { ticketNumber: 'SUP-NEW', topic: formState.topic });
      setFormState((prev) => ({ ...prev, message: '' }));
    } catch {
      setErrorMessage(t('Network error. Please check your connection and try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <WebsiteChrome
      activePage="support"
      currentUser={currentUser}
      onSelectHomeSection={onOpenHome}
      onOpenFeatures={onOpenFeatures}
      onOpenPricing={onOpenPricing}
      onOpenSupport={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
      onBookDemo={handleBookDemo}
      onOpenLogin={onOpenLogin}
      onOpenApp={onOpenApp}
    >
      <main>
        {/* Support Hero + Direct Ticket Submission */}
        <section className="relative overflow-hidden">
          <div className="mx-auto max-w-6xl px-4 pt-12 pb-16 sm:px-6 sm:pt-16 sm:pb-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
              {/* Left Help Overview & Contact Channels */}
              <div className="lg:col-span-5 space-y-6">
                <div className="inline-flex items-center gap-2 rounded-full border border-[#022159]/12 bg-[#fdfbf7] px-3 py-1 text-xs font-medium text-[#b84400]">
                  <LuHeadphones className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>{t('DailyBikri Support & Help Desk')}</span>
                </div>

                <div className="space-y-3">
                  <h1
                    className="text-3xl sm:text-5xl font-medium text-[#171c26]"
                    style={{ letterSpacing: '-0.025em', lineHeight: 1.08 }}
                  >
                    {t('Help for your billing counter and books')}
                  </h1>
                  <p className="text-[15px] sm:text-base leading-relaxed text-[#4b5565]">
                    {t('Need assistance setting up 58mm thermal printing, Excel stock imports, Khata UPI reminders, or your subscription plan? Send us a message or browse the setup guides below.')}
                  </p>
                </div>

                {/* Direct Contact Details */}
                <div className="space-y-3">
                  <a
                    href={`mailto:${supportConfig.supportEmail}`}
                    className="flex items-start gap-3.5 rounded-xl border border-[#022159]/10 bg-[#fdfbf7] p-4 hover:border-[#022159]/25 transition-colors"
                  >
                    <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#efe9df] text-[#022159]">
                      <LuMail className="w-[18px] h-[18px]" strokeWidth={1.5} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[#6b7487]">{t('Email Support')}</p>
                      <p className="text-sm font-medium text-[#171c26] break-all">
                        {supportConfig.supportEmail}
                      </p>
                      <p className="text-xs text-[#6b7487] mt-0.5">
                        {t('Typical reply: Within 1 business day')}
                      </p>
                    </div>
                  </a>

                  {supportConfig.supportPhone ? (
                    <a
                      href={`tel:${supportConfig.supportPhone}`}
                      className="flex items-start gap-3.5 rounded-xl border border-[#022159]/10 bg-[#fdfbf7] p-4 hover:border-[#022159]/25 transition-colors"
                    >
                      <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#efe9df] text-[#022159]">
                        <LuPhone className="w-[18px] h-[18px]" strokeWidth={1.5} />
                      </div>
                      <div>
                        <p className="text-xs font-medium text-[#6b7487]">{t('Phone Support')}</p>
                        <p className="font-mono text-sm font-medium text-[#171c26]">
                          {supportConfig.supportPhone}
                        </p>
                        <p className="text-xs text-[#6b7487] mt-0.5">
                          {t(supportConfig.supportHours)}
                        </p>
                      </div>
                    </a>
                  ) : (
                    <div className="flex items-start gap-3.5 rounded-xl border border-[#022159]/10 bg-[#fdfbf7] p-4">
                      <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#efe9df] text-[#022159]">
                        <LuClock className="w-[18px] h-[18px]" strokeWidth={1.5} />
                      </div>
                      <div>
                        <p className="text-xs font-medium text-[#6b7487]">{t('Support Hours')}</p>
                        <p className="text-sm font-medium text-[#171c26]">
                          {t(supportConfig.supportHours)}
                        </p>
                        <p className="text-xs text-[#6b7487] mt-0.5">
                          {t('Available in English, Gujarati, and Hindi')}
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                {/* Quick Jump Links */}
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => (onOpenHome ? onOpenHome('download') : null)}
                    className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#022159]/15 bg-[#fdfbf7] px-4 text-sm font-medium text-[#171c26] hover:bg-[#efe9df] transition-colors cursor-pointer"
                  >
                    <LuSmartphone className="w-4 h-4 text-[#022159]" strokeWidth={1.6} />
                    <span>{t('Download Android APK')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (currentUser && onOpenApp) {
                        onOpenApp();
                      } else if (onOpenLogin) {
                        onOpenLogin('signin');
                      }
                    }}
                    className="inline-flex h-10 items-center gap-1.5 px-2 text-sm font-medium text-[#022159] hover:underline cursor-pointer"
                  >
                    <span>{currentUser ? t('Open Web POS') : t('Sign in to Web POS')}</span>
                    <LuArrowRight className="w-4 h-4" strokeWidth={1.6} />
                  </button>
                </div>
              </div>

              {/* Right Column: Support Ticket Form */}
              <div className="lg:col-span-7">
                <div
                  id="support-form"
                  className="scroll-mt-24 rounded-2xl border border-[#022159]/12 bg-[#fdfbf7] p-6 sm:p-8 shadow-[0_8px_24px_rgba(2,33,89,0.05)]"
                >
                  {submittedTicket ? (
                    <div className="py-6 space-y-5">
                      <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200">
                        <LuCircleCheck className="w-6 h-6" strokeWidth={1.75} />
                      </div>
                      <div className="space-y-2">
                        <h2 className="text-xl sm:text-2xl font-medium text-[#171c26]">
                          {t('Support request received')}
                        </h2>
                        <p className="text-sm text-[#4b5565] leading-relaxed">
                          {t('Your request has been logged for our support team. Keep your reference number handy if you write to us again.')}
                        </p>
                      </div>
                      <div className="rounded-xl border border-[#022159]/12 bg-[#f7f4ee] px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-xs text-[#6b7487]">{t('Ticket Reference')}</p>
                          <p className="font-mono text-base font-semibold text-[#022159]">
                            {submittedTicket.ticketNumber}
                          </p>
                        </div>
                        <span className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
                          {t(submittedTicket.topic || 'General Support')}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 pt-1">
                        <button
                          type="button"
                          onClick={() => setSubmittedTicket(null)}
                          className="no-theme-accent inline-flex h-10 items-center justify-center rounded-lg bg-[#022159] px-5 text-sm font-medium text-white hover:bg-[#063380] transition-colors cursor-pointer"
                        >
                          {t('Submit another request')}
                        </button>
                        <button
                          type="button"
                          onClick={() => (onOpenHome ? onOpenHome(null) : null)}
                          className="inline-flex h-10 items-center justify-center rounded-lg border border-[#022159]/15 bg-[#f7f4ee] px-4 text-sm font-medium text-[#171c26] hover:bg-[#efe9df] transition-colors cursor-pointer"
                        >
                          {t('Back to Website')}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <form onSubmit={handleSubmit} className="space-y-4">
                      <div className="space-y-1">
                        <h2 className="text-lg sm:text-xl font-medium text-[#171c26]">
                          {t('Send us a message')}
                        </h2>
                        <p className="text-xs sm:text-sm text-[#6b7487]">
                          {t('Share your store details and issue description below.')}
                        </p>
                      </div>

                      {errorMessage && (
                        <div
                          role="alert"
                          className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs sm:text-sm text-red-700"
                        >
                          {errorMessage}
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <label htmlFor="support-name" className="block text-xs font-medium text-[#4b5565]">
                            {t('Your Name *')}
                          </label>
                          <input
                            id="support-name"
                            type="text"
                            value={formState.name}
                            onChange={(e) => handleFieldChange('name', e.target.value)}
                            placeholder={t('e.g. Rahul Sharma')}
                            maxLength={120}
                            className="w-full h-10 rounded-lg border border-[#022159]/15 bg-white px-3 text-sm text-[#171c26] placeholder:text-[#6b7487]/65 focus:outline-none focus:ring-2 focus:ring-[#022159]/25 focus:border-[#022159]"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label htmlFor="support-store" className="block text-xs font-medium text-[#4b5565]">
                            {t('Store Name (Optional)')}
                          </label>
                          <input
                            id="support-store"
                            type="text"
                            value={formState.storeName}
                            onChange={(e) => handleFieldChange('storeName', e.target.value)}
                            placeholder={t('Store Name')}
                            maxLength={160}
                            className="w-full h-10 rounded-lg border border-[#022159]/15 bg-white px-3 text-sm text-[#171c26] placeholder:text-[#6b7487]/65 focus:outline-none focus:ring-2 focus:ring-[#022159]/25 focus:border-[#022159]"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label htmlFor="support-phone" className="block text-xs font-medium text-[#4b5565]">
                            {t('Phone / WhatsApp Number')}
                          </label>
                          <input
                            id="support-phone"
                            type="tel"
                            value={formState.phone}
                            onChange={(e) => handleFieldChange('phone', e.target.value)}
                            placeholder={t('e.g. 9876543210')}
                            maxLength={30}
                            className="w-full h-10 rounded-lg border border-[#022159]/15 bg-white px-3 text-sm text-[#171c26] placeholder:text-[#6b7487]/65 focus:outline-none focus:ring-2 focus:ring-[#022159]/25 focus:border-[#022159]"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label htmlFor="support-email" className="block text-xs font-medium text-[#4b5565]">
                            {t('Email Address')}
                          </label>
                          <input
                            id="support-email"
                            type="email"
                            value={formState.email}
                            onChange={(e) => handleFieldChange('email', e.target.value)}
                            placeholder={t('you@example.com')}
                            maxLength={160}
                            className="w-full h-10 rounded-lg border border-[#022159]/15 bg-white px-3 text-sm text-[#171c26] placeholder:text-[#6b7487]/65 focus:outline-none focus:ring-2 focus:ring-[#022159]/25 focus:border-[#022159]"
                          />
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label htmlFor="support-topic" className="block text-xs font-medium text-[#4b5565]">
                          {t('Help Topic')}
                        </label>
                        <select
                          id="support-topic"
                          value={formState.topic}
                          onChange={(e) => handleFieldChange('topic', e.target.value)}
                          className="w-full h-10 rounded-lg border border-[#022159]/15 bg-white px-3 text-sm text-[#171c26] focus:outline-none focus:ring-2 focus:ring-[#022159]/25 focus:border-[#022159]"
                        >
                          {supportConfig.topics.map((topicItem) => (
                            <option key={topicItem} value={topicItem}>
                              {t(topicItem)}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1.5">
                        <label htmlFor="support-message" className="block text-xs font-medium text-[#4b5565]">
                          {t('How can we help? *')}
                        </label>
                        <textarea
                          id="support-message"
                          rows={4}
                          value={formState.message}
                          onChange={(e) => handleFieldChange('message', e.target.value)}
                          placeholder={t('Describe what you were trying to do, any error message shown, and whether you are using Web POS or Android APK...')}
                          maxLength={2000}
                          className="w-full rounded-lg border border-[#022159]/15 bg-white px-3 py-2.5 text-sm text-[#171c26] placeholder:text-[#6b7487]/65 focus:outline-none focus:ring-2 focus:ring-[#022159]/25 focus:border-[#022159] resize-y"
                        />
                      </div>

                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                        <p className="text-xs text-[#6b7487]">
                          {t('Provide an email or phone number for a reply.')}
                        </p>
                        <button
                          type="submit"
                          disabled={submitting}
                          className="no-theme-accent inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-[#022159] px-5 text-sm font-medium text-white hover:bg-[#063380] disabled:opacity-60 transition-colors cursor-pointer"
                        >
                          <LuSend className="w-4 h-4" strokeWidth={1.75} />
                          <span>{submitting ? t('Submitting request...') : t('Submit Support Request')}</span>
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Self-Service Setup & Configuration Guides */}
        <section id="guides" className="border-y border-[#022159]/10 bg-[#efe9df]/55 py-14 sm:py-18">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 space-y-8">
            <div className="max-w-xl space-y-2">
              <h2
                className="text-2xl sm:text-3xl font-medium text-[#171c26]"
                style={{ letterSpacing: '-0.02em' }}
              >
                {t('Quick setup and troubleshooting guides')}
              </h2>
              <p className="text-sm sm:text-[15px] text-[#4b5565]">
                {t('Common configuration steps for hardware, GST invoicing, Khata, and mobile sync.')}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {SUPPORT_GUIDES.map((guide) => {
                const Icon = guide.icon;
                return (
                  <div
                    key={guide.title}
                    className="rounded-xl border border-[#022159]/10 bg-[#fdfbf7] p-5 sm:p-6 space-y-2.5"
                  >
                    <div className="flex items-center gap-2.5 text-[#171c26]">
                      <Icon className="w-[18px] h-[18px] text-[#022159]" strokeWidth={1.6} />
                      <h3 className="text-base font-medium">{t(guide.title)}</h3>
                    </div>
                    <p className="text-xs sm:text-sm leading-relaxed text-[#4b5565]">
                      {t(guide.description)}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Support FAQ Grid */}
        <section id="support-faq" className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-18 space-y-8">
          <div className="max-w-xl space-y-2">
            <h2
              className="text-2xl sm:text-3xl font-medium text-[#171c26]"
              style={{ letterSpacing: '-0.02em' }}
            >
              {t('Common support questions')}
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {SUPPORT_FAQ_ITEMS.map((item) => (
              <div
                key={item.q}
                className="rounded-xl border border-[#022159]/10 bg-[#fdfbf7] p-5 space-y-2"
              >
                <h3 className="text-[15px] font-medium text-[#171c26]">{t(item.q)}</h3>
                <p className="text-xs sm:text-[13px] leading-relaxed text-[#4b5565]">{t(item.a)}</p>
              </div>
            ))}
          </div>
        </section>
      </main>
    </WebsiteChrome>
  );
}
