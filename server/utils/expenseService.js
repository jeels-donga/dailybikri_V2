import Expense from '../models/Expense.js';
import ExpenseCategory from '../models/ExpenseCategory.js';
import RecurringExpense from '../models/RecurringExpense.js';
import Settings from '../models/Settings.js';
import { parseDateOrNow } from './purchaseService.js';
import { validateImageLogoUrl } from './security.js';
import { deleteS3Object, extractS3KeyFromRef, isS3Configured, resolveMediaReadUrl } from './s3Storage.js';
import {
  DEFAULT_EXPENSE_CATEGORIES,
  advanceExpenseRecurringDate,
  computeExpenseBreakdown
} from '../../shared/expenseAutomation.js';

export async function ensureDefaultExpenseCategoriesForUser(userId) {
  if (!userId) return [];
  const existing = await ExpenseCategory.find({ userId }).sort({ name: 1 });
  if (existing.length > 0) return existing;

  const docs = DEFAULT_EXPENSE_CATEGORIES.map((c) => ({
    userId,
    name: c.name,
    color: c.color,
    icon: 'Receipt',
    description: c.description,
    monthlyBudget: c.monthlyBudget || 0,
    isTaxDeductible: c.isTaxDeductible !== false,
    status: 'ACTIVE',
    isDefault: true
  }));

  await ExpenseCategory.insertMany(docs);
  return ExpenseCategory.find({ userId }).sort({ name: 1 });
}

export async function getNextExpenseNumber(userId) {
  const updated = await Settings.findOneAndUpdate(
    { userId },
    { $inc: { expenseCounter: 1 }, $setOnInsert: { expensePrefix: 'EXP' } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );
  const prefix = (updated?.expensePrefix || 'EXP').trim() || 'EXP';
  const counter = Number(updated?.expenseCounter) || 1001;
  return `${prefix}-${counter}`;
}

export async function resolveCategoryMetadata(userId, categoryId, categoryName) {
  let cat = null;
  if (categoryId) {
    cat = await ExpenseCategory.findOne({ _id: categoryId, userId }).catch(() => null);
  }
  if (!cat && categoryName) {
    cat = await ExpenseCategory.findOne({
      userId,
      name: { $regex: `^${String(categoryName).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' }
    });
  }
  return {
    categoryId: cat ? String(cat._id) : String(categoryId || ''),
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
  const obj = expense?.toJSON ? expense.toJSON() : { ...expense };
  if (obj.receiptUrl && String(obj.receiptUrl).startsWith('s3://')) {
    obj.receiptUrl = await resolveMediaReadUrl(obj.receiptUrl, { allowPublicCdn: false });
  }
  return obj;
}

export async function createExpenseForUser({ targetUserId, data = {}, createdByName = '' }) {
  const title = String(data.title || '').trim();
  if (!title) {
    throw new Error('Expense title / description is required');
  }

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

  const expense = await Expense.create({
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

  return expense;
}

export async function updateExpenseForUser({ expense, targetUserId, data = {} }) {
  if (data.title !== undefined) {
    const clean = String(data.title).trim();
    if (!clean) throw new Error('Expense title cannot be empty');
    expense.title = clean;
  }
  if (data.categoryId !== undefined || data.categoryName !== undefined) {
    const resolved = await resolveCategoryMetadata(
      targetUserId,
      data.categoryId !== undefined ? data.categoryId : expense.categoryId,
      data.categoryName !== undefined ? data.categoryName : expense.categoryName
    );
    expense.categoryId = resolved.categoryId;
    expense.categoryName = resolved.categoryName;
  }
  if (data.vendorName !== undefined) expense.vendorName = String(data.vendorName).trim();
  if (data.supplierId !== undefined) expense.supplierId = String(data.supplierId).trim();
  if (data.date !== undefined) expense.date = parseDateOrNow(data.date);
  if (data.paymentMode !== undefined) expense.paymentMode = data.paymentMode || 'Cash';
  if (data.accountId !== undefined) expense.accountId = String(data.accountId || '').trim();
  if (data.accountName !== undefined) expense.accountName = String(data.accountName || '').trim();
  if (data.referenceNumber !== undefined) expense.referenceNumber = String(data.referenceNumber).trim();
  let prevReceiptS3Key = '';
  if (data.receiptUrl !== undefined) {
    const nextReceipt = sanitizeReceiptUrl(data.receiptUrl, targetUserId);
    if (isS3Configured() && expense.receiptUrl && nextReceipt !== expense.receiptUrl) {
      prevReceiptS3Key = extractS3KeyFromRef(expense.receiptUrl);
    }
    expense.receiptUrl = nextReceipt;
  }
  if (data.notes !== undefined) expense.notes = String(data.notes).trim();
  if (Array.isArray(data.tags)) {
    expense.tags = data.tags.map((t) => String(t).trim()).filter(Boolean);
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

  expense.amount = Number(nextRawAmount) || breakdown.totalAmount;
  expense.baseAmount = breakdown.baseAmount;
  expense.gstRate = breakdown.gstRate;
  expense.gstAmount = breakdown.gstAmount;
  expense.isTaxInclusive = breakdown.isTaxInclusive;
  expense.totalAmount = breakdown.totalAmount;
  expense.paymentStatus = breakdown.paymentStatus;
  expense.paidAmount = breakdown.paidAmount;
  expense.dueAmount = breakdown.dueAmount;

  await expense.save();
  if (prevReceiptS3Key) {
    await deleteS3Object(prevReceiptS3Key);
  }
  return expense;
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
      recurringExpenseId: String(recurring._id || recurring.id || ''),
      notes: recurring.notes || `Auto-generated from ${recurring.templateName}`
    }
  });

  recurring.generatedCount = (Number(recurring.generatedCount) || 0) + 1;
  recurring.lastRunAt = new Date();
  recurring.lastExpenseId = String(expense._id || expense.id || '');
  recurring.lastExpenseNumber = expense.expenseNumber;

  if (advanceSchedule) {
    const nextDate = advanceExpenseRecurringDate(
      recurring.nextRunDate || new Date(),
      recurring.frequency,
      recurring.intervalCount
    );
    recurring.nextRunDate = nextDate;
    const hitMax = recurring.maxOccurrences && recurring.generatedCount >= recurring.maxOccurrences;
    const hitEnd = recurring.endDate && nextDate > new Date(recurring.endDate);
    if (hitMax || hitEnd) {
      recurring.status = 'COMPLETED';
    }
  }

  await recurring.save();
  return { expense, recurring };
}

export async function runDueRecurringExpensesForUser({ userId, now = new Date() }) {
  const dueSchedules = await RecurringExpense.find({
    userId,
    status: 'ACTIVE',
    nextRunDate: { $lte: now }
  });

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
