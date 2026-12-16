import mongoose from 'mongoose';
import Invoice from '../models/Invoice.js';
import Customer from '../models/Customer.js';
import KhataEntry from '../models/KhataEntry.js';
import Settings from '../models/Settings.js';
import BankSettlement from '../models/BankSettlement.js';
import RecurringInvoice from '../models/RecurringInvoice.js';
import { sendStoreEmail, isValidEmail } from './otpDelivery.js';
import { enqueueBackgroundJob } from './backgroundJobs.js';
import { escapeHtml } from './security.js';
import {
  advanceRecurringDate,
  buildInvoiceReminderMessage,
  findBestInvoiceMatches,
  isInvoiceEligibleForAutoReminder,
  parseBankStatementRows
} from '../../shared/invoiceAutomation.js';

function round2(val) {
  return Math.round((Number(val) || 0) * 100) / 100;
}

/**
 * Shared invoice payment + Khata synchronization helper.
 * Used by direct invoice payment recording AND bank/UPI settlement reconciliation.
 */
export async function applyInvoicePaymentRecord({
  invoice,
  amount,
  method = 'Cash',
  note = 'Invoice Payment Collected',
  payDate = new Date(),
  utr = ''
}) {
  const numericAmount = Number(amount);
  if (!numericAmount || numericAmount <= 0) {
    throw new Error('Valid positive payment amount is required');
  }

  const cleanUtr = String(utr || '').trim();
  if (
    cleanUtr &&
    Array.isArray(invoice.payments) &&
    invoice.payments.some((p) => p?.utr && String(p.utr).trim() === cleanUtr)
  ) {
    return { invoice, appliedAmount: 0, duplicateUtr: true };
  }

  const currentDue = Number(invoice.dueAmount) || Math.max(0, invoice.grandTotal - (invoice.paidAmount || 0));
  const appliedAmount = round2(Math.min(numericAmount, currentDue > 0 ? currentDue : numericAmount));

  invoice.paidAmount = round2((Number(invoice.paidAmount) || 0) + appliedAmount);
  invoice.dueAmount = Math.max(0, round2(invoice.grandTotal - invoice.paidAmount));
  invoice.status = invoice.dueAmount === 0 ? 'COMPLETED' : 'PAID_PARTIAL';
  invoice.payments = [
    ...(invoice.payments || []),
    { method, amount: appliedAmount, date: payDate, note, utr: cleanUtr }
  ];
  await invoice.save();

  if (
    invoice.customer?.id &&
    String(invoice.customer.id).toLowerCase() !== 'walk-in' &&
    mongoose.Types.ObjectId.isValid(invoice.customer.id)
  ) {
    await Customer.findOneAndUpdate(
      { _id: invoice.customer.id, userId: invoice.userId },
      { $inc: { balance: -appliedAmount }, lastTransactionDate: payDate }
    );
    await KhataEntry.create({
      userId: invoice.userId,
      customerId: invoice.customer.id,
      date: payDate,
      type: 'CREDIT',
      amount: appliedAmount,
      referenceInvoice: invoice.invoiceNumber,
      note: cleanUtr ? `${note} (${method} • Ref: ${cleanUtr})` : `${note} (${method})`
    });
  }

  return { invoice, appliedAmount, duplicateUtr: false };
}

/**
 * Send or log a payment reminder for an invoice (Email via SMTP + WhatsApp link payload).
 */
export async function dispatchInvoiceReminder({
  invoice,
  settings = {},
  customerRecord = null,
  channel = 'auto',
  note = '',
  now = new Date()
}) {
  const msg = buildInvoiceReminderMessage(invoice, settings, now);
  const targetEmail = String(invoice?.customer?.email || customerRecord?.email || '').trim();
  const cleanPhone = String(invoice?.customer?.phone || customerRecord?.phone || '').replace(/[^0-9]/g, '');
  const waPhone = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
  const whatsappUrl = waPhone
    ? `https://wa.me/${waPhone}?text=${encodeURIComponent(msg.text)}`
    : `https://wa.me/?text=${encodeURIComponent(msg.text)}`;

  let emailResult = null;
  const shouldTryEmail = (channel === 'email' || channel === 'auto') && isValidEmail(targetEmail);

  if (shouldTryEmail) {
    try {
      const safeUpiLink = /^upi:\/\/pay\?/i.test(String(msg.upiLink || '')) ? escapeHtml(msg.upiLink) : '';
      const htmlBody = `
        <div style="font-family: 'Roboto', sans-serif; max-width: 540px; margin: 0 auto; padding: 20px; border: 1px solid #e4e4e7; border-radius: 12px; color: #18181b;">
          <h2 style="margin: 0 0 8px; font-size: 18px;">Payment Reminder: ${escapeHtml(invoice.invoiceNumber)}</h2>
          <p style="margin: 0 0 12px; font-size: 14px; color: #52525b;">Hello ${escapeHtml(invoice.customer?.name || 'Customer')},</p>
          <div style="background: #f4f4f5; border-radius: 8px; padding: 14px; margin-bottom: 14px;">
            <div style="font-size: 12px; color: #71717a;">Pending Balance</div>
            <div style="font-size: 24px; font-weight: 700; color: #18181b;">₹${msg.dueAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</div>
            <div style="font-size: 12px; color: ${msg.daysOverdue > 0 ? '#be123c' : '#52525b'}; margin-top: 4px;">
              Due Date: ${escapeHtml(msg.dueDateIso || '-')}${msg.daysOverdue > 0 ? ` (${Number(msg.daysOverdue)} days overdue)` : ''}
            </div>
          </div>
          ${msg.upiVpa ? `<p style="font-size: 13px; margin: 0 0 8px;"><strong>Pay via UPI ID:</strong> ${escapeHtml(msg.upiVpa)}</p>` : ''}
          ${safeUpiLink ? `<p style="margin: 12px 0;"><a href="${safeUpiLink}" style="display: inline-block; background: #022159; color: #ffffff; text-decoration: none; padding: 10px 16px; border-radius: 8px; font-size: 13px; font-weight: 600;">Pay Now via UPI</a></p>` : ''}
          <p style="font-size: 12px; color: #71717a; margin: 14px 0 0;">Please include <strong>${escapeHtml(invoice.invoiceNumber)}</strong> in your payment remarks for instant settlement matching.${settings?.storeName ? `<br/>— ${escapeHtml(settings.storeName)}` : ''}</p>
        </div>
      `;
      emailResult = await sendStoreEmail({
        to: targetEmail,
        subject: msg.subject,
        text: msg.text,
        html: htmlBody,
        storeName: settings?.storeName || ''
      });
    } catch (err) {
      emailResult = { sent: false, channel: 'email', reason: err.message };
    }
  }

  const logChannel = shouldTryEmail && emailResult?.sent ? 'email' : 'whatsapp';
  const logStatus =
    logChannel === 'email'
      ? (emailResult?.sent ? 'sent' : 'failed')
      : (channel === 'whatsapp' || !shouldTryEmail ? 'logged' : 'failed');

  invoice.lastReminderAt = now;
  invoice.reminderCount = (Number(invoice.reminderCount) || 0) + 1;
  invoice.reminderStatus = logStatus === 'failed' ? 'FAILED' : 'SENT';
  invoice.reminderLogs = [
    ...(invoice.reminderLogs || []).slice(-19),
    {
      channel: logChannel,
      status: logStatus,
      sentAt: now,
      note: note || (logChannel === 'email' ? `Email (${emailResult?.mode || 'sent'}) to ${targetEmail}` : `WhatsApp reminder prepared (${msg.daysOverdue}d overdue)`)
    }
  ];
  await invoice.save();

  return {
    invoice,
    message: msg,
    whatsappUrl,
    emailResult
  };
}

/**
 * Evaluate all due/overdue invoices for a store and dispatch eligible auto-reminders.
 */
export async function runAutoRemindersForUser({ userId, now = new Date(), force = false }) {
  const [settings, dueInvoices, customers] = await Promise.all([
    Settings.findOne({ userId }),
    Invoice.find({ userId, dueAmount: { $gt: 0.01 } }).sort({ date: 1 }),
    Customer.find({ userId })
  ]);

  const effectiveSettings = settings || {};
  if (!force && effectiveSettings.autoReminderEnabled === false) {
    return {
      ran: false,
      reason: 'Auto-reminders are disabled in Store Settings',
      processed: 0,
      emailsSent: 0,
      whatsappQueued: 0,
      items: []
    };
  }

  const customerMap = new Map(customers.map((c) => [String(c._id), c]));
  let emailsSent = 0;
  let whatsappQueued = 0;
  const items = [];

  for (const inv of dueInvoices) {
    const eligible = force
      ? (Number(inv.dueAmount) || 0) > 0.01
      : isInvoiceEligibleForAutoReminder(inv, effectiveSettings, now);
    if (!eligible) continue;

    const cust = inv.customer?.id && customerMap.get(String(inv.customer.id));
    const result = await dispatchInvoiceReminder({
      invoice: inv,
      settings: effectiveSettings,
      customerRecord: cust || null,
      channel: 'auto',
      note: 'Automated Overdue Reminder',
      now
    });

    const emailOk = Boolean(result.emailResult?.sent);
    if (emailOk) emailsSent += 1;
    else whatsappQueued += 1;

    items.push({
      invoiceId: inv.id,
      invoiceNumber: inv.invoiceNumber,
      customerName: inv.customer?.name || 'Customer',
      customerPhone: inv.customer?.phone || cust?.phone || '',
      customerEmail: inv.customer?.email || cust?.email || '',
      dueAmount: result.message.dueAmount,
      daysOverdue: result.message.daysOverdue,
      channelUsed: emailOk ? 'email' : 'whatsapp',
      emailMode: result.emailResult?.mode || null,
      whatsappUrl: result.whatsappUrl
    });
  }

  return {
    ran: true,
    processed: items.length,
    emailsSent,
    whatsappQueued,
    items
  };
}

/**
 * Import raw CSV/XLSX/manual bank or UPI settlement rows, deduplicate by UTR,
 * score against open invoices, and optionally auto-reconcile high-confidence matches.
 */
export async function importAndReconcileSettlements({
  userId,
  rawRows = [],
  autoApply = true,
  source = 'csv'
}) {
  const { validRows, skippedRows } = parseBankStatementRows(rawRows, source);
  const batchId = `BATCH-${Date.now()}`;

  const [existingSettlements, openInvoices, customers] = await Promise.all([
    BankSettlement.find({ userId }),
    Invoice.find({ userId, dueAmount: { $gt: 0.01 } }).sort({ date: 1 }),
    Customer.find({ userId })
  ]);

  const seenUtrs = new Set(existingSettlements.map((s) => String(s.utr || '').trim()).filter(Boolean));
  const customersById = new Map(customers.map((c) => [String(c._id), c]));

  let importedCount = 0;
  let duplicateCount = 0;
  let autoReconciledCount = 0;
  let suggestedCount = 0;
  let unmatchedCount = 0;
  let reconciledAmount = 0;
  const createdSettlements = [];

  for (const row of validRows) {
    const cleanUtr = String(row.utr || '').trim();
    if (row.hasExplicitRef && cleanUtr && seenUtrs.has(cleanUtr)) {
      duplicateCount += 1;
      continue;
    }

    const matchResult = findBestInvoiceMatches(row, openInvoices, customersById);
    let status = 'UNMATCHED';
    let matchedInvoiceId = '';
    let matchedInvoiceNumber = '';
    let matchConfidence = matchResult.best?.score || 0;
    let matchReasons = matchResult.best?.reasons || [];
    let reconciledAt = undefined;

    if (autoApply && matchResult.decision === 'AUTO_RECONCILE' && matchResult.best) {
      const targetInvoice = openInvoices.find(
        (inv) => String(inv._id) === String(matchResult.best.invoiceId)
      );
      if (targetInvoice && Number(targetInvoice.dueAmount) > 0.01) {
        const payRes = await applyInvoicePaymentRecord({
          invoice: targetInvoice,
          amount: row.amount,
          method: row.upiId || /upi/i.test(row.description) ? 'UPI' : 'Bank Transfer',
          note: `Auto-Reconciled (${row.description.slice(0, 60)})`,
          payDate: new Date(row.txnDate),
          utr: cleanUtr
        });
        if (!payRes.duplicateUtr && payRes.appliedAmount > 0) {
          status = 'RECONCILED';
          matchedInvoiceId = targetInvoice.id;
          matchedInvoiceNumber = targetInvoice.invoiceNumber;
          reconciledAt = new Date();
          autoReconciledCount += 1;
          reconciledAmount = round2(reconciledAmount + payRes.appliedAmount);
        }
      }
    }

    if (status === 'UNMATCHED') {
      if (matchResult.decision === 'SUGGESTED' || (!autoApply && matchResult.decision === 'AUTO_RECONCILE')) {
        status = 'SUGGESTED';
        matchedInvoiceId = matchResult.best?.invoiceId || '';
        matchedInvoiceNumber = matchResult.best?.invoiceNumber || '';
        suggestedCount += 1;
      } else {
        unmatchedCount += 1;
      }
    }

    if (cleanUtr) seenUtrs.add(cleanUtr);

    const saved = await BankSettlement.create({
      userId,
      batchId,
      source: row.source || source,
      txnDate: new Date(row.txnDate),
      utr: cleanUtr,
      description: row.description,
      payerName: row.payerName,
      payerPhone: row.payerPhone,
      upiId: row.upiId,
      amount: row.amount,
      status,
      matchedInvoiceId,
      matchedInvoiceNumber,
      matchConfidence,
      matchReasons,
      candidates: matchResult.candidates,
      reconciledAt
    });

    createdSettlements.push(saved);
    importedCount += 1;
  }

  return {
    batchId,
    importedCount,
    duplicateCount,
    skippedCount: skippedRows.length,
    autoReconciledCount,
    suggestedCount,
    unmatchedCount,
    reconciledAmount,
    settlements: createdSettlements,
    skippedRows
  };
}

/**
 * Manually link/approve a bank settlement against a specific invoice.
 */
export async function reconcileSettlementToInvoice({ userId, settlementId, invoiceId, note = '' }) {
  const settlement = await BankSettlement.findOne({ _id: settlementId, userId });
  if (!settlement) {
    throw new Error('Bank settlement record not found');
  }
  if (settlement.status === 'RECONCILED') {
    throw new Error(`Settlement already reconciled to ${settlement.matchedInvoiceNumber}`);
  }

  const invoice = await Invoice.findOne({ _id: invoiceId, userId });
  if (!invoice) {
    throw new Error('Target invoice not found');
  }
  if (Number(invoice.dueAmount) <= 0.01) {
    throw new Error(`Invoice ${invoice.invoiceNumber} is already fully paid`);
  }

  const method = settlement.upiId || /upi/i.test(settlement.description) ? 'UPI' : 'Bank Transfer';
  const payRes = await applyInvoicePaymentRecord({
    invoice,
    amount: settlement.amount,
    method,
    note: note || `Matched Settlement (${settlement.description.slice(0, 60)})`,
    payDate: settlement.txnDate || new Date(),
    utr: settlement.utr
  });

  settlement.status = 'RECONCILED';
  settlement.matchedInvoiceId = invoice.id;
  settlement.matchedInvoiceNumber = invoice.invoiceNumber;
  settlement.matchConfidence = 100;
  settlement.matchReasons = ['Manually verified & matched'];
  settlement.reconciledAt = new Date();
  await settlement.save();

  return { settlement, invoice: payRes.invoice, appliedAmount: payRes.appliedAmount };
}

/**
 * Re-score all pending UNMATCHED / SUGGESTED settlements against current open invoices.
 */
export async function rescorePendingSettlements({ userId, autoApply = false }) {
  const [pending, openInvoices, customers] = await Promise.all([
    BankSettlement.find({ userId, status: { $in: ['UNMATCHED', 'SUGGESTED'] } }).sort({ txnDate: -1 }),
    Invoice.find({ userId, dueAmount: { $gt: 0.01 } }).sort({ date: 1 }),
    Customer.find({ userId })
  ]);

  const customersById = new Map(customers.map((c) => [String(c._id), c]));
  let reconciledCount = 0;
  let updatedSuggestions = 0;

  for (const s of pending) {
    const matchResult = findBestInvoiceMatches(s, openInvoices, customersById);

    if (autoApply && matchResult.decision === 'AUTO_RECONCILE' && matchResult.best) {
      const targetInvoice = openInvoices.find(
        (inv) => String(inv._id) === String(matchResult.best.invoiceId)
      );
      if (targetInvoice && Number(targetInvoice.dueAmount) > 0.01) {
        const payRes = await applyInvoicePaymentRecord({
          invoice: targetInvoice,
          amount: s.amount,
          method: s.upiId || /upi/i.test(s.description) ? 'UPI' : 'Bank Transfer',
          note: `Auto-Reconciled (${s.description.slice(0, 60)})`,
          payDate: s.txnDate || new Date(),
          utr: s.utr
        });
        if (!payRes.duplicateUtr && payRes.appliedAmount > 0) {
          s.status = 'RECONCILED';
          s.matchedInvoiceId = targetInvoice.id;
          s.matchedInvoiceNumber = targetInvoice.invoiceNumber;
          s.matchConfidence = matchResult.best.score;
          s.matchReasons = matchResult.best.reasons;
          s.candidates = matchResult.candidates;
          s.reconciledAt = new Date();
          await s.save();
          reconciledCount += 1;
          continue;
        }
      }
    }

    s.status = matchResult.decision === 'UNMATCHED' ? 'UNMATCHED' : 'SUGGESTED';
    s.matchedInvoiceId = matchResult.best?.invoiceId || '';
    s.matchedInvoiceNumber = matchResult.best?.invoiceNumber || '';
    s.matchConfidence = matchResult.best?.score || 0;
    s.matchReasons = matchResult.best?.reasons || [];
    s.candidates = matchResult.candidates;
    await s.save();
    if (s.status === 'SUGGESTED') updatedSuggestions += 1;
  }

  return {
    checked: pending.length,
    reconciledCount,
    updatedSuggestions
  };
}

/**
 * Generate a finalized invoice from a RecurringInvoice schedule and advance schedule state.
 */
export async function generateInvoiceFromRecurring({
  recurring,
  targetUserId,
  createFinalInvoiceForUser,
  now = new Date(),
  advanceSchedule = true
}) {
  const paidAmount = recurring.autoMarkPaid ? recurring.grandTotal : 0;
  const paymentMode = recurring.autoMarkPaid
    ? (recurring.defaultPaymentMode === 'Udhaar' ? 'Bank Transfer' : recurring.defaultPaymentMode || 'UPI')
    : (recurring.defaultPaymentMode || 'Udhaar');

  const invoice = await createFinalInvoiceForUser({
    targetUserId,
    skipCreditLimitCheck: true,
    body: {
      items: recurring.items,
      customer: recurring.customer,
      paymentMode,
      paidAmount,
      paymentNote: recurring.autoMarkPaid ? `Auto-paid recurring (${recurring.templateName})` : '',
      discount: recurring.discount,
      discountType: recurring.discountType,
      discountValue: recurring.discountValue,
      shippingCharges: recurring.shippingCharges,
      paymentTerm: recurring.paymentTerm || 'Net 15 Days',
      isInterState: recurring.isInterState,
      notes: recurring.notes || `Recurring billing: ${recurring.templateName}`,
      date: now.toISOString(),
      source: 'recurring',
      recurringId: recurring.id
    }
  });

  recurring.generatedCount = (Number(recurring.generatedCount) || 0) + 1;
  recurring.lastRunAt = now;
  recurring.lastInvoiceId = invoice.id;
  recurring.lastInvoiceNumber = invoice.invoiceNumber;

  if (advanceSchedule) {
    let nextDate = advanceRecurringDate(recurring.nextRunDate || now, recurring.frequency, recurring.intervalCount);
    // If severely overdue in past, advance forward until strictly after now
    let guard = 0;
    while (nextDate <= now && guard < 24) {
      nextDate = advanceRecurringDate(nextDate, recurring.frequency, recurring.intervalCount);
      guard += 1;
    }
    recurring.nextRunDate = nextDate;
  }

  const reachedMax =
    recurring.maxOccurrences && Number(recurring.maxOccurrences) > 0 && recurring.generatedCount >= Number(recurring.maxOccurrences);
  const passedEnd = recurring.endDate && recurring.nextRunDate > new Date(recurring.endDate);

  if (reachedMax || passedEnd) {
    recurring.status = 'COMPLETED';
  }

  await recurring.save();

  // Optional email dispatch is queued so invoice generation returns without waiting on SMTP.
  if (recurring.autoSendReminder && invoice.customer?.email && isValidEmail(invoice.customer.email)) {
    try {
      await enqueueBackgroundJob({
        type: 'invoice.reminder',
        userId: targetUserId,
        payload: {
          invoiceId: String(invoice._id || invoice.id),
          channel: 'email',
          note: `Recurring invoice generated (${recurring.templateName})`
        },
        maxAttempts: 3
      });
    } catch {
      // Non-fatal: invoice already created
    }
  }

  return { invoice, recurring };
}

/**
 * Process all ACTIVE recurring invoice schedules whose nextRunDate <= now for a store.
 */
export async function runDueRecurringForUser({ userId, createFinalInvoiceForUser, now = new Date() }) {
  const dueSchedules = await RecurringInvoice.find({
    userId,
    status: 'ACTIVE',
    nextRunDate: { $lte: now }
  }).sort({ nextRunDate: 1 });

  const generated = [];
  for (const sched of dueSchedules) {
    const res = await generateInvoiceFromRecurring({
      recurring: sched,
      targetUserId: userId,
      createFinalInvoiceForUser,
      now,
      advanceSchedule: true
    });
    generated.push({
      recurringId: sched.id,
      templateName: sched.templateName,
      invoiceId: res.invoice.id,
      invoiceNumber: res.invoice.invoiceNumber,
      grandTotal: res.invoice.grandTotal
    });
  }

  return {
    processed: generated.length,
    generated
  };
}
