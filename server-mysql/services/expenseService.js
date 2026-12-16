import * as expensesRepo from '../repositories/expensesRepo.js';
import * as settingsRepo from '../repositories/settingsRepo.js';
import { parseDateOrNow } from './dateHelper.js';
import { validateImageLogoUrl } from '../lib/security.js';
import { deleteS3Object, extractS3KeyFromRef, isS3Configured, resolveMediaReadUrl } from '../../server/utils/s3Storage.js';
import {
  DEFAULT_EXPENSE_CATEGORIES,
  advanceExpenseRecurringDate,
  computeExpenseBreakdown
} from '../../shared/expenseAutomation.js';

export async function ensureDefaultExpenseCategoriesForUser(userId) {
  if (!userId) return [];
  const existing = await expensesRepo.listExpenseCategoriesByUser(userId);
  if (existing.length > 0) return existing;

  for (const c of DEFAULT_EXPENSE_CATEGORIES) {
    await expensesRepo.createExpenseCategory({
      userId,
      name: c.name,
      color: c.color,
      icon: 'Receipt',
      description: c.description,
      monthlyBudget: c.monthlyBudget || 0,
      isTaxDeductible: c.isTaxDeductible !== false,
      status: 'ACTIVE',
      isDefault: true
    });
  }
  return expensesRepo.listExpenseCategoriesByUser(userId);
}

export async function getNextExpenseNumber(userId) {
  const { prefix, counter } = await settingsRepo.nextCounter(userId, 'expenseCounter');
  return `${prefix}-${counter}`;
}

export async function resolveCategoryMetadata(userId, categoryId, categoryName) {
  let cat = null;
  if (categoryId) {
    cat = await expensesRepo.findExpenseCategoryById(categoryId, userId);
  }
  if (!cat && categoryName) {
    cat = await expensesRepo.findExpenseCategoryByName(userId, categoryName);
  }
  return {
    categoryId: cat ? String(cat.id) : String(categoryId || ''),
    categoryName: cat ? cat.name : String(categoryName || '').trim() || 'General'
  };
}

function sanitizeReceiptUrl(rawUrl, storeUserId = '') {
  const check = validateImageLogoUrl(rawUrl, { storeUserId, expectedFolder: 'receipts' });
  if (!check.ok) {
    throw new Error('Invalid receipt attachment. Use a valid HTTPS URL or PNG/JPG/WebP/GIF image under 750 KB.');
  }
  return check.value;
}

export async function resolveExpenseMediaUrls(expense) {
  const obj = { ...expense };
  if (obj.receiptUrl && String(obj.receiptUrl).startsWith('s3://')) {
    obj.receiptUrl = await resolveMediaReadUrl(obj.receiptUrl, { allowPublicCdn: false });
  }
  return obj;
}

export async function createExpenseForUser({ targetUserId, data = {}, createdByName = '' }) {
  const title = String(data.title || '').trim();
  if (!title) throw new Error('Expense title / description is required');

  const resolvedCat = await resolveCategoryMetadata(targetUserId, data.categoryId, data.categoryName);
  const breakdown = computeExpenseBreakdown({
    amount: data.amount,
    gstRate: data.gstRate,
    isTaxInclusive: data.isTaxInclusive,
    paidAmount: data.paidAmount,
    paymentStatus: data.paymentStatus || 'PAID'
  });
  if (breakdown.totalAmount <= 0) {
    throw new Error('Expense amount must be greater than 0');
  }

  const safeReceiptUrl = sanitizeReceiptUrl(data.receiptUrl || '', targetUserId);
  const expenseNumber = String(data.expenseNumber || '').trim() || await getNextExpenseNumber(targetUserId);
  const entryDate = parseDateOrNow(data.date);

  return expensesRepo.createExpense({
    userId: targetUserId,
    expenseNumber,
    title,
    categoryId: resolvedCat.categoryId,
    categoryName: resolvedCat.categoryName,
    vendorName: String(data.vendorName || '').trim(),
    supplierId: String(data.supplierId || '').trim(),
    date: entryDate,
    amount: Number(data.amount) || breakdown.totalAmount,
    baseAmount: breakdown.baseAmount,
    gstRate: breakdown.gstRate,
    gstAmount: breakdown.gstAmount,
    isTaxInclusive: breakdown.isTaxInclusive,
    totalAmount: breakdown.totalAmount,
    paymentMode: data.paymentMode || 'Cash',
    accountId: String(data.accountId || '').trim(),
    accountName: String(data.accountName || '').trim(),
    paymentStatus: breakdown.paymentStatus,
    paidAmount: breakdown.paidAmount,
    dueAmount: breakdown.dueAmount,
    referenceNumber: String(data.referenceNumber || '').trim(),
    receiptUrl: safeReceiptUrl,
    isRecurringGenerated: Boolean(data.isRecurringGenerated),
    recurringExpenseId: String(data.recurringExpenseId || '').trim(),
    tags: Array.isArray(data.tags) ? data.tags.map((t) => String(t).trim()).filter(Boolean) : [],
    notes: String(data.notes || '').trim(),
    createdByName: String(createdByName || '').trim()
  });
}

export async function updateExpenseForUser({ expense, targetUserId, data = {} }) {
  const patch = {};
  if (data.title !== undefined) {
    const clean = String(data.title).trim();
    if (!clean) throw new Error('Expense title cannot be empty');
    patch.title = clean;
  }
  if (data.categoryId !== undefined || data.categoryName !== undefined) {
    const resolved = await resolveCategoryMetadata(
      targetUserId,
      data.categoryId !== undefined ? data.categoryId : expense.categoryId,
      data.categoryName !== undefined ? data.categoryName : expense.categoryName
    );
    patch.categoryId = resolved.categoryId;
    patch.categoryName = resolved.categoryName;
  }
  if (data.vendorName !== undefined) patch.vendorName = String(data.vendorName).trim();
  if (data.supplierId !== undefined) patch.supplierId = String(data.supplierId).trim();
  if (data.date !== undefined) patch.date = parseDateOrNow(data.date);
  if (data.paymentMode !== undefined) patch.paymentMode = data.paymentMode || 'Cash';
  if (data.accountId !== undefined) patch.accountId = String(data.accountId || '').trim();
  if (data.accountName !== undefined) patch.accountName = String(data.accountName || '').trim();
  if (data.referenceNumber !== undefined) patch.referenceNumber = String(data.referenceNumber).trim();

  let prevReceiptS3Key = '';
  if (data.receiptUrl !== undefined) {
    const nextReceipt = sanitizeReceiptUrl(data.receiptUrl, targetUserId);
    if (isS3Configured() && expense.receiptUrl && nextReceipt !== expense.receiptUrl) {
      prevReceiptS3Key = extractS3KeyFromRef(expense.receiptUrl);
    }
    patch.receiptUrl = nextReceipt;
  }
  if (data.notes !== undefined) patch.notes = String(data.notes).trim();
  if (Array.isArray(data.tags)) {
    patch.tags = data.tags.map((t) => String(t).trim()).filter(Boolean);
  }

  const nextRawAmount = data.amount !== undefined ? data.amount : expense.amount;
  const nextGstRate = data.gstRate !== undefined ? data.gstRate : expense.gstRate;
  const nextInclusive = data.isTaxInclusive !== undefined ? data.isTaxInclusive : expense.isTaxInclusive;
  const nextStatus = data.paymentStatus !== undefined ? data.paymentStatus : expense.paymentStatus;
  const nextPaid = data.paidAmount !== undefined ? data.paidAmount : data.paymentStatus === 'PAID' ? undefined : expense.paidAmount;

  const breakdown = computeExpenseBreakdown({
    amount: nextRawAmount,
    gstRate: nextGstRate,
    isTaxInclusive: nextInclusive,
    paidAmount: nextPaid,
    paymentStatus: nextStatus
  });
  if (breakdown.totalAmount <= 0) {
    throw new Error('Expense amount must be greater than 0');
  }

  patch.amount = Number(nextRawAmount) || breakdown.totalAmount;
  patch.baseAmount = breakdown.baseAmount;
  patch.gstRate = breakdown.gstRate;
  patch.gstAmount = breakdown.gstAmount;
  patch.isTaxInclusive = breakdown.isTaxInclusive;
  patch.totalAmount = breakdown.totalAmount;
  patch.paymentStatus = breakdown.paymentStatus;
  patch.paidAmount = breakdown.paidAmount;
  patch.dueAmount = breakdown.dueAmount;

  const updated = await expensesRepo.updateExpense(expense.id, targetUserId, patch);
  if (prevReceiptS3Key) {
    await deleteS3Object(prevReceiptS3Key);
  }
  return updated;
}

export async function generateExpenseFromRecurring({
  recurring,
  targetUserId,
  advanceSchedule = true,
  createdByName = 'Recurring Auto-Post'
}) {
  const expense = await createExpenseForUser({
    targetUserId,
    createdByName,
    data: {
      title: recurring.title || recurring.templateName,
      categoryId: recurring.categoryId,
      categoryName: recurring.categoryName,
      vendorName: recurring.vendorName,
      supplierId: recurring.supplierId,
      date: new Date(),
      amount: recurring.amount,
      gstRate: recurring.gstRate,
      isTaxInclusive: recurring.isTaxInclusive,
      paymentMode: recurring.paymentMode || 'Bank Transfer',
      paymentStatus: recurring.autoMarkPaid !== false ? 'PAID' : 'PENDING',
      isRecurringGenerated: true,
      recurringExpenseId: String(recurring.id || ''),
      notes: recurring.notes || `Auto-generated from ${recurring.templateName}`
    }
  });

  const generatedCount = (Number(recurring.generatedCount) || 0) + 1;
  const patch = {
    generatedCount,
    lastRunAt: new Date(),
    lastExpenseId: String(expense.id || ''),
    lastExpenseNumber: expense.expenseNumber
  };

  if (advanceSchedule) {
    const nextDate = advanceExpenseRecurringDate(
      recurring.nextRunDate || new Date(),
      recurring.frequency,
      recurring.intervalCount
    );
    patch.nextRunDate = nextDate;
    const hitMax = recurring.maxOccurrences && generatedCount >= recurring.maxOccurrences;
    const hitEnd = recurring.endDate && nextDate > new Date(recurring.endDate);
    if (hitMax || hitEnd) patch.status = 'COMPLETED';
  }

  const updatedRecurring = await expensesRepo.updateRecurringExpense(recurring.id, targetUserId, patch);
  return { expense, recurring: updatedRecurring };
}

export async function runDueRecurringExpensesForUser({ userId, now = new Date() }) {
  const dueSchedules = await expensesRepo.listRecurringExpensesByUser(userId, { dueBefore: now });
  const generated = [];
  for (const schedule of dueSchedules) {
    const result = await generateExpenseFromRecurring({
      recurring: schedule,
      targetUserId: userId,
      advanceSchedule: true
    });
    generated.push(result.expense);
  }
  return { count: generated.length, expenses: generated };
}
