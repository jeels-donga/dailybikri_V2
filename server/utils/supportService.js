import crypto from 'crypto';
import nodemailer from 'nodemailer';
import {
  hasSmtpConfig,
  isValidEmail,
  isValidPhone,
  normalizeEmail,
  normalizePhone,
  resolveSmtpConfig
} from './otpDelivery.js';
import { escapeHtml } from './security.js';
import { EXTERNAL_TIMEOUTS, withTimeout } from './externalRequest.js';
import { sanitizeLanguage } from '../../shared/i18n/index.js';

export const SUPPORT_TOPICS = [
  'POS Billing & GST',
  'Android APK & Printers',
  'Customer Khata & UPI',
  'Account, Login & OTP',
  'Subscription & Plans',
  'Accounting & Reports',
  'Book a Demo',
  'General Support'
];

/**
 * Return public support contact metadata safe to expose without authentication.
 */
export function getPublicSupportConfig(env = process.env) {
  const configuredEmail = String(env.SUPPORT_EMAIL || env.SMTP_USER || '').trim();
  return {
    appName: 'DailyBikri',
    supportEmail: configuredEmail || 'support@dailybikri.com',
    supportPhone: String(env.SUPPORT_PHONE || '').trim(),
    supportHours: 'Mon–Sat, 9:30 AM – 7:30 PM IST',
    responseTarget: 'Within 1 business day',
    topics: SUPPORT_TOPICS,
    routes: {
      website: '/',
      download: '/download',
      support: '/support',
      api: '/api/support'
    }
  };
}

/**
 * Validate and normalize an incoming public support form payload.
 */
export function validateSupportSubmission(payload = {}) {
  const name = String(payload?.name || '').trim().slice(0, 120);
  if (name.length < 2) {
    return { error: 'Please enter your name (at least 2 characters).' };
  }

  const rawEmail = String(payload?.email || '').trim().slice(0, 160);
  const rawPhone = String(payload?.phone || '').trim().slice(0, 30);

  const email = rawEmail ? normalizeEmail(rawEmail) : '';
  const phone = rawPhone ? normalizePhone(rawPhone) : '';

  if (!email && !phone) {
    return { error: 'Please provide an email address or phone number so our team can reach you.' };
  }
  if (email && !isValidEmail(email)) {
    return { error: 'Please enter a valid email address.' };
  }
  if (phone && !isValidPhone(phone)) {
    return { error: 'Please enter a valid phone number.' };
  }

  const requestedTopic = String(payload?.topic || '').trim().slice(0, 80);
  const topic = SUPPORT_TOPICS.includes(requestedTopic) ? requestedTopic : 'General Support';

  const message = String(payload?.message || '').trim().slice(0, 2000);
  if (message.length < 10) {
    return { error: 'Please describe your question or issue (at least 10 characters).' };
  }

  const storeName = String(payload?.storeName || '').trim().slice(0, 160);
  const language = sanitizeLanguage(payload?.language);
  const source = payload?.source === 'mobile' ? 'mobile' : 'web';

  return {
    value: {
      name,
      email,
      phone,
      storeName,
      topic,
      message,
      language,
      source
    }
  };
}

/**
 * Generate a human-readable support reference ID (e.g. SUP-261203-A1B2).
 */
export function generateSupportTicketNumber(now = new Date()) {
  const yy = String(now.getUTCFullYear()).slice(-2);
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(now.getUTCDate()).padStart(2, '0');
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `SUP-${yy}${mm}${dd}-${suffix}`;
}

/**
 * Forward submitted support request to the configured support inbox when SMTP is available.
 */
export async function notifySupportDesk(ticket, env = process.env) {
  if (!hasSmtpConfig()) {
    return { sent: false, reason: 'smtp_unconfigured' };
  }
  const config = resolveSmtpConfig();
  if (!config) {
    return { sent: false, reason: 'smtp_unconfigured' };
  }
  const transporter = config.url
    ? nodemailer.createTransport(config.url)
    : nodemailer.createTransport(config);

  const supportMeta = getPublicSupportConfig(env);
  const smtpUser = String(env.SMTP_USER || '').trim();
  const from =
    String(env.SMTP_FROM || '').trim() ||
    (smtpUser ? `DailyBikri Support <${smtpUser}>` : 'DailyBikri Support <no-reply@dailybikri.local>');

  await withTimeout(
    () => transporter.sendMail({
    from,
    to: supportMeta.supportEmail,
    ...(ticket.email ? { replyTo: ticket.email } : {}),
    subject: `[${ticket.ticketNumber}] ${ticket.topic} — ${ticket.name}`,
    text: [
      `Ticket: ${ticket.ticketNumber}`,
      `Topic: ${ticket.topic}`,
      `Name: ${ticket.name}`,
      ticket.storeName ? `Store: ${ticket.storeName}` : '',
      ticket.phone ? `Phone: ${ticket.phone}` : '',
      ticket.email ? `Email: ${ticket.email}` : '',
      `Language: ${ticket.language}`,
      '',
      ticket.message
    ]
      .filter(Boolean)
      .join('\n'),
    html: `
      <div style="font-family: 'Roboto', sans-serif; max-width: 560px; margin: 0 auto; padding: 20px; border: 1px solid #e4e4e7; border-radius: 10px; color: #171c26;">
        <h2 style="margin: 0 0 12px; font-size: 18px;">New Support Request (${escapeHtml(ticket.ticketNumber)})</h2>
        <p style="margin: 4px 0; font-size: 14px;"><strong>Topic:</strong> ${escapeHtml(ticket.topic)}</p>
        <p style="margin: 4px 0; font-size: 14px;"><strong>Name:</strong> ${escapeHtml(ticket.name)}</p>
        ${ticket.storeName ? `<p style="margin: 4px 0; font-size: 14px;"><strong>Store:</strong> ${escapeHtml(ticket.storeName)}</p>` : ''}
        ${ticket.phone ? `<p style="margin: 4px 0; font-size: 14px;"><strong>Phone:</strong> ${escapeHtml(ticket.phone)}</p>` : ''}
        ${ticket.email ? `<p style="margin: 4px 0; font-size: 14px;"><strong>Email:</strong> ${escapeHtml(ticket.email)}</p>` : ''}
        <hr style="border: 0; border-top: 1px solid #e4e4e7; margin: 14px 0;" />
        <p style="white-space: pre-wrap; font-size: 14px; line-height: 1.5; margin: 0;">${escapeHtml(ticket.message)}</p>
      </div>
    `
    }),
    EXTERNAL_TIMEOUTS.smtp,
    'Support email service'
  );

  return { sent: true };
}
