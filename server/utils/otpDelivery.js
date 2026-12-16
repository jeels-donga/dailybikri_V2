import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { escapeHtml } from './security.js';
import { EXTERNAL_TIMEOUTS, withTimeout } from './externalRequest.js';

export const SMS_REQUEST_TIMEOUT_MS = EXTERNAL_TIMEOUTS.sms;

// Every SMS provider call must finish or fail within the timeout.
async function fetchSmsProvider(url, options = {}) {
  try {
    return await fetch(url, {
      ...options,
      signal: AbortSignal.timeout(SMS_REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      throw new Error(
        `SMS provider did not respond within ${SMS_REQUEST_TIMEOUT_MS / 1000} seconds. Please try again.`
      );
    }
    throw err;
  }
}

export const OTP_LENGTH = 6;
export const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const RESEND_COOLDOWN_MS = 30 * 1000; // 30 seconds
export const MAX_OTP_ATTEMPTS = 5;

export function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

export function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(email));
}

export function normalizePhone(phone) {
  const cleaned = String(phone || '')
    .trim()
    .replace(/[\s\-().]/g, '');

  if (/^0\d{10}$/.test(cleaned)) {
    return cleaned.slice(1);
  }
  return cleaned;
}

export function isValidPhone(phone) {
  const normalized = normalizePhone(phone);
  return /^\+?\d{10,15}$/.test(normalized);
}

export function toE164Phone(phone) {
  const normalized = normalizePhone(phone);
  if (!normalized) return '';
  if (normalized.startsWith('+')) return normalized;
  if (normalized.length === 10) {
    const defaultCode = (process.env.SMS_DEFAULT_COUNTRY_CODE || '+91').trim();
    const prefix = defaultCode.startsWith('+') ? defaultCode : `+${defaultCode}`;
    return `${prefix}${normalized}`;
  }
  return `+${normalized}`;
}

export function getPhoneLookupVariants(phone) {
  const normalized = normalizePhone(phone);
  if (!normalized) return [];
  const variants = new Set([normalized]);
  const e164 = toE164Phone(normalized);
  if (e164) variants.add(e164);

  const defaultCode = (process.env.SMS_DEFAULT_COUNTRY_CODE || '+91').trim();
  const prefix = defaultCode.startsWith('+') ? defaultCode : `+${defaultCode}`;
  if (normalized.startsWith(prefix) && normalized.slice(prefix.length).length === 10) {
    variants.add(normalized.slice(prefix.length));
  }
  return [...variants];
}

export function maskEmail(email) {
  const clean = normalizeEmail(email);
  const atIdx = clean.indexOf('@');
  if (atIdx <= 1) return clean;
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx + 1);
  const visibleStart = local.slice(0, Math.min(2, local.length));
  const maskedLocal = `${visibleStart}${'*'.repeat(Math.max(2, local.length - visibleStart.length))}`;
  return `${maskedLocal}@${domain}`;
}

export function maskPhone(phone) {
  const clean = normalizePhone(phone);
  if (clean.length <= 4) return clean;
  const last4 = clean.slice(-4);
  return `${'•'.repeat(Math.max(4, clean.length - 4))}${last4}`;
}

export function generateOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

export function hashOtp(otp, secret) {
  if (!secret || !String(secret).trim()) {
    throw new Error('OTP secret is required');
  }
  return crypto
    .createHmac('sha256', String(secret))
    .update(String(otp || '').trim())
    .digest('hex');
}

export function verifyOtpHash(otp, expectedHash, secret) {
  const cleanOtp = String(otp || '').trim();
  if (!/^\d{6}$/.test(cleanOtp) || !expectedHash) return false;

  const actualBuf = Buffer.from(hashOtp(cleanOtp, secret), 'hex');
  const expectedBuf = Buffer.from(String(expectedHash), 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function isDevFallbackAllowed() {
  if (process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production') {
    return false;
  }
  if (process.env.OTP_DEV_FALLBACK === 'false') return false;
  if (process.env.OTP_DEV_FALLBACK === 'true') return true;
  return true;
}

function isGmailAddress(email) {
  return /@(gmail|googlemail)\.com$/i.test(String(email || '').trim());
}

export function resolveSmtpConfig() {
  if (process.env.SMTP_URL?.trim()) {
    return { url: process.env.SMTP_URL.trim() };
  }

  const user = process.env.SMTP_USER?.trim() || '';
  const rawPass = process.env.SMTP_PASS || '';
  const explicitHost = process.env.SMTP_HOST?.trim() || '';
  const host = explicitHost || (user && rawPass && isGmailAddress(user) ? 'smtp.gmail.com' : '');

  if (!host) {
    return null;
  }

  const isGmailHost = host.toLowerCase().includes('gmail');
  if (isGmailHost && (!user || !rawPass.trim())) {
    return null;
  }
  const port = Number(process.env.SMTP_PORT || (isGmailHost ? 465 : 587));
  const secure =
    process.env.SMTP_SECURE !== undefined && process.env.SMTP_SECURE !== ''
      ? process.env.SMTP_SECURE === 'true'
      : port === 465;

  const pass =
    isGmailHost && rawPass.replace(/\s+/g, '').length === 16
      ? rawPass.replace(/\s+/g, '')
      : rawPass;

  const config = {
    host,
    port,
    secure,
    connectionTimeout: EXTERNAL_TIMEOUTS.smtpConnection,
    greetingTimeout: EXTERNAL_TIMEOUTS.smtpGreeting,
    socketTimeout: EXTERNAL_TIMEOUTS.smtpSocket
  };
  if (user && pass) {
    config.auth = { user, pass };
  }
  return config;
}

export function hasSmtpConfig() {
  return Boolean(resolveSmtpConfig());
}

export function hasSmsConfig() {
  const hasTwilio = Boolean(
    process.env.TWILIO_ACCOUNT_SID &&
      process.env.TWILIO_AUTH_TOKEN &&
      (process.env.TWILIO_FROM_NUMBER || process.env.TWILIO_MESSAGING_SERVICE_SID)
  );
  const hasMsg91 = Boolean(process.env.MSG91_AUTH_KEY && process.env.MSG91_TEMPLATE_ID);
  const hasFast2Sms = Boolean(process.env.FAST2SMS_API_KEY);
  const hasWebhook = Boolean(process.env.SMS_WEBHOOK_URL);
  return hasTwilio || hasMsg91 || hasFast2Sms || hasWebhook;
}

function createSmtpTransporter() {
  const config = resolveSmtpConfig();
  if (!config) {
    throw new Error('SMTP configuration is missing');
  }
  if (config.url) {
    return nodemailer.createTransport(config.url);
  }
  return nodemailer.createTransport(config);
}

async function sendMailWithTimeout(transporter, mail) {
  return withTimeout(
    () => transporter.sendMail(mail),
    EXTERNAL_TIMEOUTS.smtp,
    'Email service'
  );
}

const EMAIL_COPY = {
  register: {
    subject: (otp) => `${otp} is your DailyBikri verification code`,
    heading: 'Verify your email address',
    intro: (name) => `Hello ${name}, use the verification code below to confirm your email for DailyBikri:`,
    textAction: 'email verification',
    ignoreNote: 'If you did not request this registration, please ignore this email.'
  },
  reset: {
    subject: (otp) => `${otp} is your DailyBikri password reset code`,
    heading: 'Reset your password',
    intro: (name) => `Hello ${name}, use the verification code below to reset your DailyBikri password:`,
    textAction: 'password reset',
    ignoreNote: 'If you did not request a password reset, you can safely ignore this email.'
  }
};

export async function sendEmailOtp({ to, name, otp, expiresMinutes = 10, purpose = 'register' }) {
  const recipient = normalizeEmail(to);
  if (!isValidEmail(recipient)) {
    throw new Error('Invalid email address for OTP delivery');
  }

  const copy = EMAIL_COPY[purpose] || EMAIL_COPY.register;

  if (hasSmtpConfig()) {
    const transporter = createSmtpTransporter();
    const smtpUser = process.env.SMTP_USER?.trim();
    const from =
      process.env.SMTP_FROM?.trim() ||
      (smtpUser ? `DailyBikri <${smtpUser}>` : 'DailyBikri <no-reply@dailybikri.local>');
    const displayName = String(name || 'User').trim();

    await sendMailWithTimeout(transporter, {
      from,
      to: recipient,
      subject: copy.subject(otp),
      text: `Hello ${displayName},\n\nYour DailyBikri ${copy.textAction} code is: ${otp}\nThis code expires in ${expiresMinutes} minutes.\n\n${copy.ignoreNote}`,
      html: `
        <div style="font-family: 'Roboto', sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; border: 1px solid #e4e4e7; border-radius: 12px; color: #18181b;">
          <h2 style="margin: 0 0 12px; font-size: 18px;">${escapeHtml(copy.heading)}</h2>
          <p style="margin: 0 0 16px; font-size: 14px; color: #52525b;">${escapeHtml(copy.intro(displayName))}</p>
          <div style="background: #f4f4f5; border: 1px solid #e4e4e7; border-radius: 8px; padding: 14px; text-align: center; font-family: 'Roboto', sans-serif; font-size: 28px; font-weight: 700; letter-spacing: 6px; color: #18181b;">
            ${escapeHtml(otp)}
          </div>
          <p style="margin: 16px 0 0; font-size: 12px; color: #71717a;">This code expires in ${Number(expiresMinutes) || 10} minutes. Do not share it with anyone.</p>
        </div>
      `,
    });

    return {
      sent: true,
      channel: 'email',
      provider: 'smtp',
      mode: 'live'
    };
  }

  if (isDevFallbackAllowed()) {
    console.info(
      `[DailyBikri OTP][DEV-EMAIL][${purpose.toUpperCase()}] To: ${recipient} | Code: ${otp} (valid ${expiresMinutes}m)`
    );
    return {
      sent: true,
      channel: 'email',
      provider: 'dev-fallback',
      mode: 'dev',
      devOtp: otp
    };
  }

  throw new Error(
    'Email OTP delivery is not configured. Configure SMTP_HOST/SMTP_USER/SMTP_PASS (or SMTP_URL) in environment variables.'
  );
}

export async function sendStoreEmail({ to, subject, text, html, storeName = '' }) {
  const recipient = normalizeEmail(to);
  if (!isValidEmail(recipient)) {
    throw new Error('Invalid recipient email address');
  }

  if (hasSmtpConfig()) {
    const transporter = createSmtpTransporter();
    const smtpUser = process.env.SMTP_USER?.trim();
    const cleanStore = String(storeName || '').trim();
    const from =
      process.env.SMTP_FROM?.trim() ||
      (cleanStore
        ? (smtpUser ? `${cleanStore} <${smtpUser}>` : `${cleanStore} <no-reply@dailybikri.local>`)
        : (smtpUser || 'no-reply@dailybikri.local'));

    await sendMailWithTimeout(transporter, {
      from,
      to: recipient,
      subject: String(subject || (cleanStore ? `Notification from ${cleanStore}` : 'Notification')),
      text: String(text || ''),
      html: html || `<pre style="font-family: 'Roboto', sans-serif; white-space: pre-wrap;">${escapeHtml(text || '')}</pre>`
    });

    return { sent: true, channel: 'email', provider: 'smtp', mode: 'live' };
  }

  if (isDevFallbackAllowed()) {
    console.info(`[DailyBikri EMAIL][DEV-FALLBACK] To: ${recipient} | Subject: ${subject}`);
    return { sent: true, channel: 'email', provider: 'dev-fallback', mode: 'dev' };
  }

  return {
    sent: false,
    channel: 'email',
    provider: 'unconfigured',
    mode: 'skipped',
    reason: 'SMTP not configured'
  };
}

export async function sendMobileOtp({ to, name, otp, expiresMinutes = 10, purpose = 'register' }) {
  const cleanPhone = normalizePhone(to);
  if (!isValidPhone(cleanPhone)) {
    throw new Error('Invalid mobile number for OTP delivery');
  }

  const e164Phone = toE164Phone(cleanPhone);
  const actionLabel = purpose === 'reset' ? 'password reset' : 'verification';
  const message = `Your DailyBikri ${actionLabel} code is ${otp}. Valid for ${expiresMinutes} minutes.`;

  // 1. Twilio REST API
  if (
    process.env.TWILIO_ACCOUNT_SID &&
    process.env.TWILIO_AUTH_TOKEN &&
    (process.env.TWILIO_FROM_NUMBER || process.env.TWILIO_MESSAGING_SERVICE_SID)
  ) {
    const sid = process.env.TWILIO_ACCOUNT_SID.trim();
    const token = process.env.TWILIO_AUTH_TOKEN.trim();
    const params = new URLSearchParams({
      To: e164Phone,
      Body: message,
    });

    if (process.env.TWILIO_MESSAGING_SERVICE_SID) {
      params.set(
        'MessagingServiceSid',
        process.env.TWILIO_MESSAGING_SERVICE_SID.trim()
      );
    } else {
      params.set('From', process.env.TWILIO_FROM_NUMBER.trim());
    }

    const authHeader = Buffer.from(`${sid}:${token}`).toString('base64');
    const res = await fetchSmsProvider(
      `https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${authHeader}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: params.toString(),
      }
    );

    if (!res.ok) {
      const errText = await res.text();
      let detail = errText;
      try {
        const parsed = JSON.parse(errText);
        detail = parsed.message || errText;
      } catch {
        // Keep raw text
      }
      throw new Error(`Twilio SMS failed (${res.status}): ${detail}`);
    }

    return {
      sent: true,
      channel: 'mobile',
      provider: 'twilio',
      mode: 'live',
    };
  }

  // 2. MSG91 v5 OTP API (India DLT)
  if (process.env.MSG91_AUTH_KEY && process.env.MSG91_TEMPLATE_ID) {
    const params = new URLSearchParams({
      template_id: process.env.MSG91_TEMPLATE_ID.trim(),
      mobile: e164Phone.replace(/^\+/, ''),
      otp: String(otp),
      otp_length: String(OTP_LENGTH),
      otp_expiry: String(expiresMinutes)
    });

    const res = await fetchSmsProvider(`https://control.msg91.com/api/v5/otp?${params.toString()}`, {
      method: 'POST',
      headers: {
        authkey: process.env.MSG91_AUTH_KEY.trim(),
        'Content-Type': 'application/json'
      }
    });

    const bodyText = await res.text();
    let parsed = null;
    try {
      parsed = JSON.parse(bodyText);
    } catch {
      // Ignore non-JSON body
    }

    if (!res.ok || parsed?.type === 'error') {
      const detail = parsed?.message || bodyText.slice(0, 200);
      throw new Error(`MSG91 SMS failed (${res.status}): ${detail}`);
    }

    return {
      sent: true,
      channel: 'mobile',
      provider: 'msg91',
      mode: 'live'
    };
  }

  // 3. Fast2SMS bulkV2 API (India DLT or Quick OTP route)
  if (process.env.FAST2SMS_API_KEY) {
    const indianNumber = e164Phone.replace(/^\+91/, '').replace(/^\+/, '');
    const senderId = process.env.FAST2SMS_SENDER_ID?.trim();
    const messageId = process.env.FAST2SMS_MESSAGE_ID?.trim();
    const hasDltTemplate = Boolean(senderId && messageId);
    const route = (process.env.FAST2SMS_ROUTE || (hasDltTemplate ? 'dlt' : 'otp')).trim();

    const payload = hasDltTemplate
      ? {
          route,
          sender_id: senderId,
          message: messageId,
          variables_values: String(otp),
          numbers: indianNumber
        }
      : {
          route,
          variables_values: String(otp),
          numbers: indianNumber
        };

    const res = await fetchSmsProvider('https://www.fast2sms.com/dev/bulkV2', {
      method: 'POST',
      headers: {
        authorization: process.env.FAST2SMS_API_KEY.trim(),
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });

    const bodyText = await res.text();
    let parsed = null;
    try {
      parsed = JSON.parse(bodyText);
    } catch {
      // Ignore non-JSON body
    }

    if (!res.ok || parsed?.return === false) {
      const detail = parsed?.message || bodyText.slice(0, 200);
      throw new Error(`Fast2SMS failed (${res.status}): ${detail}`);
    }

    return {
      sent: true,
      channel: 'mobile',
      provider: 'fast2sms',
      mode: 'live'
    };
  }

  // 4. Configurable HTTP SMS Webhook
  if (process.env.SMS_WEBHOOK_URL) {
    const headers = {
      'Content-Type': 'application/json',
    };

    if (process.env.SMS_WEBHOOK_AUTH_HEADER) {
      headers.Authorization = process.env.SMS_WEBHOOK_AUTH_HEADER.trim();
    } else if (process.env.SMS_WEBHOOK_BEARER_TOKEN) {
      headers.Authorization = `Bearer ${process.env.SMS_WEBHOOK_BEARER_TOKEN.trim()}`;
    }

    if (process.env.SMS_WEBHOOK_API_KEY) {
      headers['x-api-key'] = process.env.SMS_WEBHOOK_API_KEY.trim();
    }

    const res = await fetchSmsProvider(process.env.SMS_WEBHOOK_URL.trim(), {
      method: (process.env.SMS_WEBHOOK_METHOD || 'POST').toUpperCase(),
      headers,
      body: JSON.stringify({
        to: e164Phone,
        phone: cleanPhone,
        otp,
        message,
        name: String(name || '').trim(),
        expiresMinutes,
        app: 'DailyBikri',
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(
        `SMS webhook failed (${res.status}): ${errText.slice(0, 200)}`
      );
    }

    return {
      sent: true,
      channel: 'mobile',
      provider: 'webhook',
      mode: 'live',
    };
  }

  // 5. Development fallback when SMS provider keys are unset
  if (isDevFallbackAllowed()) {
    console.info(
      `[DailyBikri OTP][DEV-SMS][${purpose.toUpperCase()}] To: ${e164Phone} | Code: ${otp} (valid ${expiresMinutes}m)`
    );
    return {
      sent: true,
      channel: 'mobile',
      provider: 'dev-fallback',
      mode: 'dev',
      devOtp: otp,
    };
  }

  throw new Error(
    'Mobile SMS OTP delivery is not configured. Configure Twilio, MSG91, Fast2SMS, or SMS_WEBHOOK_URL in environment variables.'
  );
}
