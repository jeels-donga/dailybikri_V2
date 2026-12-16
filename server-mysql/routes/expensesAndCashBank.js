import express from 'express';
import { exec, withTransaction } from '../config/db.js';
import * as expensesRepo from '../repositories/expensesRepo.js';
import * as cashBankRepo from '../repositories/cashBankRepo.js';
import {
  createExpenseForUser,
  ensureDefaultExpenseCategoriesForUser,
  generateExpenseFromRecurring,
  resolveExpenseMediaUrls,
  runDueRecurringExpensesForUser,
  updateExpenseForUser
} from '../services/expenseService.js';
import {
  closeDailyRegisterForUser,
  createCashBankTransactionForUser,
  ensureDefaultAccountsForUser,
  loadUserCashBankSnapshot,
  syncStoredAccountBalances
} from '../services/cashBankService.js';
import { deleteAttachmentsForParent } from '../services/attachmentService.js';
import { parseDateOrNow } from '../services/dateHelper.js';
import { sendSafeError } from '../lib/security.js';
import {
  CASH_BANK_ROLES,
  EXPENSE_ROLES,
  authenticateToken,
  requireRole,
  validateIdParam
} from '../middleware/auth.js';
import { getStoreUserId } from '../../server/utils/authHelpers.js';
import { deleteS3Object, extractS3KeyFromRef, isS3Configured } from '../../server/utils/s3Storage.js';
import {
  computeDailyMonthlyExpenses,
  computeExpenseBreakdown,
  computeExpenseCategorySummary,
  computeExpenseReport
} from '../../shared/expenseAutomation.js';
import { computeDailyClosingSummary } from '../../shared/cashBankAutomation.js';

const router = express.Router();

// Expense Categories
router.get('/api/expense-categories', authenticateToken, requireRole(...EXPENSE_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const categories = await ensureDefaultExpenseCategoriesForUser(storeUserId);
    res.json({ success: true, categories });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/expense-categories', authenticateToken, requireRole(...EXPENSE_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const name = String(req.body.name || '').trim();
    if (!name) {
      return res.status(400).json({ success: false, message: 'Category name is required' });
    }
    const existing = await expensesRepo.findExpenseCategoryByName(storeUserId, name);
    if (existing) {
      return res.status(400).json({ success: false, message: `Category "${existing.name}" already exists` });
    }
    const category = await expensesRepo.createExpenseCategory({
      userId: storeUserId,
      name,
      color: String(req.body.color || '#4f46e5').trim(),
      icon: String(req.body.icon || 'Receipt').trim(),
      description: String(req.body.description || '').trim(),
      monthlyBudget: Math.max(0, Number(req.body.monthlyBudget) || 0),
      isTaxDeductible: req.body.isTaxDeductible !== false,
      status: req.body.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
      isDefault: false
    });
    res.status(201).json({ success: true, category });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.put('/api/expense-categories/:id', authenticateToken, requireRole(...EXPENSE_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const category = await expensesRepo.findExpenseCategoryById(req.params.id, storeUserId);
    if (!category) {
      return res.status(404).json({ success: false, message: 'Expense category not found' });
    }
    const prevName = category.name;
    const patch = {};
    if (req.body.name !== undefined && String(req.body.name).trim()) patch.name = String(req.body.name).trim();
    if (req.body.color !== undefined) patch.color = String(req.body.color || '#4f46e5').trim();
    if (req.body.icon !== undefined) patch.icon = String(req.body.icon || 'Receipt').trim();
    if (req.body.description !== undefined) patch.description = String(req.body.description).trim();
    if (req.body.monthlyBudget !== undefined) patch.monthlyBudget = Math.max(0, Number(req.body.monthlyBudget) || 0);
    if (req.body.isTaxDeductible !== undefined) patch.isTaxDeductible = Boolean(req.body.isTaxDeductible);
    if (req.body.status !== undefined) patch.status = req.body.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';

    const updated = await expensesRepo.updateExpenseCategory(category.id, storeUserId, patch);
    if (updated && updated.name !== prevName) {
      await Promise.all([
        exec('UPDATE expenses SET category_name = ? WHERE user_id = ? AND category_id = ?', [updated.name, String(storeUserId), String(updated.id)]),
        exec('UPDATE recurring_expenses SET category_name = ? WHERE user_id = ? AND category_id = ?', [updated.name, String(storeUserId), String(updated.id)])
      ]);
    }
    res.json({ success: true, category: updated });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.delete('/api/expense-categories/:id', authenticateToken, requireRole(...EXPENSE_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const category = await expensesRepo.findExpenseCategoryById(req.params.id, storeUserId);
    if (!category) {
      return res.status(404).json({ success: false, message: 'Expense category not found' });
    }
    await expensesRepo.deleteExpenseCategoryById(category.id, storeUserId);
    res.json({ success: true, message: `Category "${category.name}" removed` });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Expenses CRUD
router.get('/api/expenses', authenticateToken, requireRole(...EXPENSE_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const rawExpenses = await expensesRepo.listExpensesByUser(storeUserId);
    const expenses = rawExpenses.map(({ receiptUrl: _receiptUrl, ...rest }) => rest);
    res.json({ success: true, expenses });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/expenses', authenticateToken, requireRole(...EXPENSE_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const expense = await createExpenseForUser({
      targetUserId: storeUserId,
      data: req.body,
      createdByName: req.user?.name || req.user?.username || ''
    });
    res.status(201).json({
      success: true,
      expense: isS3Configured() ? await resolveExpenseMediaUrls(expense) : expense
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.put('/api/expenses/:id', authenticateToken, requireRole(...EXPENSE_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const expense = await expensesRepo.findExpenseById(req.params.id, storeUserId);
    if (!expense) {
      return res.status(404).json({ success: false, message: 'Expense not found' });
    }
    const updated = await updateExpenseForUser({
      expense,
      targetUserId: storeUserId,
      data: req.body
    });
    res.json({
      success: true,
      expense: isS3Configured() ? await resolveExpenseMediaUrls(updated) : updated
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.delete('/api/expenses/:id', authenticateToken, requireRole(...EXPENSE_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const deleted = await expensesRepo.findExpenseById(req.params.id, storeUserId);
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Expense not found' });
    }
    await expensesRepo.deleteExpenseById(deleted.id, storeUserId);
    await deleteAttachmentsForParent({
      userId: storeUserId,
      parentType: 'EXPENSE',
      parentId: String(deleted.id)
    });
    if (isS3Configured() && deleted.receiptUrl) {
      const receiptKey = extractS3KeyFromRef(deleted.receiptUrl);
      if (receiptKey) await deleteS3Object(receiptKey);
    }
    res.json({ success: true, message: `Expense ${deleted.expenseNumber} deleted` });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Recurring Expenses CRUD + Runner
router.get('/api/recurring-expenses', authenticateToken, requireRole(...EXPENSE_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const recurringExpenses = await expensesRepo.listRecurringExpensesByUser(storeUserId);
    res.json({ success: true, recurringExpenses });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/recurring-expenses', authenticateToken, requireRole(...EXPENSE_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const templateName = String(req.body.templateName || req.body.title || '').trim();
    const title = String(req.body.title || req.body.templateName || '').trim();
    if (!templateName || !title) {
      return res.status(400).json({ success: false, message: 'Template name and expense title are required' });
    }
    const breakdown = computeExpenseBreakdown({
      amount: req.body.amount,
      gstRate: req.body.gstRate,
      isTaxInclusive: req.body.isTaxInclusive
    });
    if (breakdown.totalAmount <= 0) {
      return res.status(400).json({ success: false, message: 'Recurring expense amount must be greater than 0' });
    }
    const schedule = await expensesRepo.createRecurringExpense({
      userId: storeUserId,
      templateName,
      title,
      categoryId: String(req.body.categoryId || '').trim(),
      categoryName: String(req.body.categoryName || 'General').trim(),
      vendorName: String(req.body.vendorName || '').trim(),
      supplierId: String(req.body.supplierId || '').trim(),
      amount: Number(req.body.amount) || breakdown.totalAmount,
      baseAmount: breakdown.baseAmount,
      gstRate: breakdown.gstRate,
      gstAmount: breakdown.gstAmount,
      isTaxInclusive: breakdown.isTaxInclusive,
      totalAmount: breakdown.totalAmount,
      paymentMode: req.body.paymentMode || 'Bank Transfer',
      autoMarkPaid: req.body.autoMarkPaid !== false,
      frequency: req.body.frequency || 'monthly',
      intervalCount: Math.max(1, Number(req.body.intervalCount) || 1),
      startDate: req.body.startDate ? new Date(`${String(req.body.startDate).slice(0, 10)}T09:00:00`) : new Date(),
      nextRunDate: req.body.nextRunDate
        ? new Date(`${String(req.body.nextRunDate).slice(0, 10)}T09:00:00`)
        : req.body.startDate
          ? new Date(`${String(req.body.startDate).slice(0, 10)}T09:00:00`)
          : new Date(),
      endDate: req.body.endDate ? new Date(`${String(req.body.endDate).slice(0, 10)}T23:59:59`) : null,
      maxOccurrences: req.body.maxOccurrences ? Number(req.body.maxOccurrences) : null,
      status: ['ACTIVE', 'PAUSED', 'COMPLETED'].includes(req.body.status) ? req.body.status : 'ACTIVE',
      notes: String(req.body.notes || '').trim()
    });
    res.status(201).json({ success: true, schedule });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.put('/api/recurring-expenses/:id', authenticateToken, requireRole(...EXPENSE_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const schedule = await expensesRepo.findRecurringExpenseById(req.params.id, storeUserId);
    if (!schedule) {
      return res.status(404).json({ success: false, message: 'Recurring expense schedule not found' });
    }
    const patch = {};
    if (req.body.templateName !== undefined && String(req.body.templateName).trim()) patch.templateName = String(req.body.templateName).trim();
    if (req.body.title !== undefined && String(req.body.title).trim()) patch.title = String(req.body.title).trim();
    if (req.body.categoryId !== undefined) patch.categoryId = String(req.body.categoryId || '').trim();
    if (req.body.categoryName !== undefined) patch.categoryName = String(req.body.categoryName || 'General').trim();
    if (req.body.vendorName !== undefined) patch.vendorName = String(req.body.vendorName || '').trim();
    if (req.body.supplierId !== undefined) patch.supplierId = String(req.body.supplierId || '').trim();
    if (req.body.paymentMode !== undefined) patch.paymentMode = req.body.paymentMode || 'Bank Transfer';
    if (req.body.autoMarkPaid !== undefined) patch.autoMarkPaid = Boolean(req.body.autoMarkPaid);
    if (req.body.frequency !== undefined) patch.frequency = req.body.frequency;
    if (req.body.intervalCount !== undefined) patch.intervalCount = Math.max(1, Number(req.body.intervalCount) || 1);
    if (req.body.nextRunDate) patch.nextRunDate = new Date(`${String(req.body.nextRunDate).slice(0, 10)}T09:00:00`);
    if (req.body.endDate !== undefined) patch.endDate = req.body.endDate ? new Date(`${String(req.body.endDate).slice(0, 10)}T23:59:59`) : null;
    if (req.body.maxOccurrences !== undefined) patch.maxOccurrences = req.body.maxOccurrences ? Number(req.body.maxOccurrences) : null;
    if (req.body.status && ['ACTIVE', 'PAUSED', 'COMPLETED'].includes(req.body.status)) patch.status = req.body.status;
    if (req.body.notes !== undefined) patch.notes = String(req.body.notes || '').trim();

    if (req.body.amount !== undefined || req.body.gstRate !== undefined || req.body.isTaxInclusive !== undefined) {
      const breakdown = computeExpenseBreakdown({
        amount: req.body.amount !== undefined ? req.body.amount : schedule.amount,
        gstRate: req.body.gstRate !== undefined ? req.body.gstRate : schedule.gstRate,
        isTaxInclusive: req.body.isTaxInclusive !== undefined ? req.body.isTaxInclusive : schedule.isTaxInclusive
      });
      if (breakdown.totalAmount <= 0) {
        return res.status(400).json({ success: false, message: 'Amount must be greater than 0' });
      }
      patch.amount = Number(req.body.amount !== undefined ? req.body.amount : schedule.amount) || breakdown.totalAmount;
      patch.baseAmount = breakdown.baseAmount;
      patch.gstRate = breakdown.gstRate;
      patch.gstAmount = breakdown.gstAmount;
      patch.isTaxInclusive = breakdown.isTaxInclusive;
      patch.totalAmount = breakdown.totalAmount;
    }

    const updated = await expensesRepo.updateRecurringExpense(schedule.id, storeUserId, patch);
    res.json({ success: true, schedule: updated });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.delete('/api/recurring-expenses/:id', authenticateToken, requireRole(...EXPENSE_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const deleted = await expensesRepo.deleteRecurringExpenseById(req.params.id, storeUserId);
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Recurring expense schedule not found' });
    }
    res.json({ success: true, message: 'Recurring expense schedule deleted' });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/recurring-expenses/run-due', authenticateToken, requireRole(...EXPENSE_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const result = await runDueRecurringExpensesForUser({ userId: storeUserId });
    res.json({ success: true, ...result });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/recurring-expenses/:id/generate', authenticateToken, requireRole(...EXPENSE_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const schedule = await expensesRepo.findRecurringExpenseById(req.params.id, storeUserId);
    if (!schedule) {
      return res.status(404).json({ success: false, message: 'Recurring expense schedule not found' });
    }
    const { expense, recurring } = await generateExpenseFromRecurring({
      recurring: schedule,
      targetUserId: storeUserId,
      advanceSchedule: req.body?.advanceSchedule !== false,
      createdByName: req.user?.name || req.user?.username || 'Manual Trigger'
    });
    res.status(201).json({
      success: true,
      expense,
      schedule: recurring,
      message: `Generated Expense ${expense.expenseNumber}`
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Expense Analytics & Reports
router.get('/api/reports/expenses', authenticateToken, requireRole(...EXPENSE_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const [rawExpenses, categories, recurringExpenses] = await Promise.all([
      expensesRepo.listExpensesByUser(storeUserId),
      expensesRepo.listExpenseCategoriesByUser(storeUserId),
      expensesRepo.listRecurringExpensesByUser(storeUserId)
    ]);
    const expenses = rawExpenses.map(({ receiptUrl: _receiptUrl, ...rest }) => rest);
    const report = computeExpenseReport({
      expenses,
      categories,
      recurringExpenses,
      range: req.query.range || 'this_month',
      customStartDate: req.query.startDate || '',
      customEndDate: req.query.endDate || '',
      categoryFilter: req.query.category || 'all',
      paymentMode: req.query.paymentMode || 'all',
      paymentStatus: req.query.paymentStatus || 'all',
      search: req.query.search || ''
    });
    const categorySummary = computeExpenseCategorySummary({ expenses, categories });
    const dailySummary = computeDailyMonthlyExpenses({
      expenses,
      mode: req.query.periodMode === 'monthly' ? 'monthly' : 'daily',
      monthKey: req.query.monthKey || '',
      year: req.query.year || ''
    });
    res.json({ success: true, ...report, categorySummary, dailySummary });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Financial Accounts (Cash Counter, Bank Accounts, UPI Accounts)
router.get('/api/financial-accounts', authenticateToken, requireRole(...CASH_BANK_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const snapshot = await syncStoredAccountBalances(storeUserId);
    res.json({
      success: true,
      accounts: snapshot.accounts,
      summary: snapshot.balances.summary
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/financial-accounts', authenticateToken, requireRole(...CASH_BANK_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const accountType = ['CASH', 'BANK', 'UPI'].includes(req.body.accountType)
      ? req.body.accountType
      : 'BANK';
    const name = String(req.body.name || req.body.bankName || req.body.upiId || '').trim();
    if (!name) {
      return res.status(400).json({ success: false, message: 'Account name is required' });
    }
    const status = req.body.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
    let isDefault = Boolean(req.body.isDefault);
    if (accountType === 'BANK' && status !== 'INACTIVE' && req.body.isDefault === undefined) {
      const existing = await cashBankRepo.listFinancialAccountsByUser(storeUserId);
      const hasDefaultBank = existing.some((a) => a.accountType === 'BANK' && a.isDefault && a.status !== 'INACTIVE');
      if (!hasDefaultBank) isDefault = true;
    }

    const openingBalance = Number(req.body.openingBalance) || 0;
    const account = await withTransaction(async (conn) => {
      if (isDefault) {
        await cashBankRepo.clearDefaultFinancialAccounts(storeUserId, accountType, conn);
      }
      return cashBankRepo.createFinancialAccount({
        userId: storeUserId,
        accountType,
        name,
        bankName: String(req.body.bankName || '').trim(),
        accountNumber: String(req.body.accountNumber || '').trim(),
        ifscCode: String(req.body.ifscCode || '').trim().toUpperCase(),
        branchName: String(req.body.branchName || '').trim(),
        bankAccountType: req.body.bankAccountType || (accountType === 'BANK' ? 'CURRENT' : ''),
        upiId: String(req.body.upiId || '').trim(),
        upiProvider: String(req.body.upiProvider || '').trim(),
        linkedBankAccountId: String(req.body.linkedBankAccountId || '').trim(),
        openingBalance,
        currentBalance: openingBalance,
        isDefault,
        status,
        notes: String(req.body.notes || '').trim()
      }, conn);
    });

    const snapshot = await syncStoredAccountBalances(storeUserId);
    const hydrated = snapshot.accounts.find((a) => String(a.id) === String(account.id)) || account;
    res.status(201).json({ success: true, account: hydrated });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.put('/api/financial-accounts/:id', authenticateToken, requireRole(...CASH_BANK_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const account = await cashBankRepo.findFinancialAccountById(req.params.id, storeUserId);
    if (!account) {
      return res.status(404).json({ success: false, message: 'Financial account not found' });
    }
    const patch = {};
    if (req.body.isDefault) {
      patch.isDefault = true;
    } else if (req.body.isDefault === false) {
      patch.isDefault = false;
    }
    if (req.body.name !== undefined && String(req.body.name).trim()) patch.name = String(req.body.name).trim();
    if (req.body.bankName !== undefined) patch.bankName = String(req.body.bankName).trim();
    if (req.body.accountNumber !== undefined) patch.accountNumber = String(req.body.accountNumber).trim();
    if (req.body.ifscCode !== undefined) patch.ifscCode = String(req.body.ifscCode).trim().toUpperCase();
    if (req.body.branchName !== undefined) patch.branchName = String(req.body.branchName).trim();
    if (req.body.bankAccountType !== undefined) patch.bankAccountType = req.body.bankAccountType;
    if (req.body.upiId !== undefined) patch.upiId = String(req.body.upiId).trim();
    if (req.body.upiProvider !== undefined) patch.upiProvider = String(req.body.upiProvider).trim();
    if (req.body.linkedBankAccountId !== undefined) patch.linkedBankAccountId = String(req.body.linkedBankAccountId).trim();
    if (req.body.openingBalance !== undefined && !Number.isNaN(Number(req.body.openingBalance))) {
      patch.openingBalance = Number(req.body.openingBalance) || 0;
    }
    if (req.body.status !== undefined) patch.status = req.body.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
    if (req.body.notes !== undefined) patch.notes = String(req.body.notes).trim();

    await withTransaction(async (conn) => {
      if (req.body.isDefault) {
        await cashBankRepo.clearDefaultFinancialAccounts(storeUserId, account.accountType, conn);
      }
      await cashBankRepo.updateFinancialAccount(account.id, storeUserId, patch, conn);
    });

    const snapshot = await syncStoredAccountBalances(storeUserId);
    const hydrated = snapshot.accounts.find((a) => String(a.id) === String(account.id)) || account;
    res.json({ success: true, account: hydrated });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.delete('/api/financial-accounts/:id', authenticateToken, requireRole(...CASH_BANK_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const deleted = await cashBankRepo.findFinancialAccountById(req.params.id, storeUserId);
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Account not found' });
    }
    await cashBankRepo.deleteFinancialAccountById(deleted.id, storeUserId);
    if (deleted.accountType === 'BANK' && deleted.isDefault) {
      const remaining = await cashBankRepo.listFinancialAccountsByUser(storeUserId);
      const nextBank = remaining
        .filter((a) => a.accountType === 'BANK' && a.status !== 'INACTIVE')
        .sort((a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0))[0];
      if (nextBank && !nextBank.isDefault) {
        await cashBankRepo.updateFinancialAccount(nextBank.id, storeUserId, { isDefault: true });
      }
    }
    await ensureDefaultAccountsForUser(storeUserId);
    res.json({ success: true, message: `Account "${deleted.name}" removed` });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Cash In/Out & Bank Deposits / Withdrawals / Contra Transfers
router.get('/api/cash-bank-transactions', authenticateToken, requireRole(...CASH_BANK_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const [, transactions] = await Promise.all([
      ensureDefaultAccountsForUser(storeUserId),
      cashBankRepo.listCashBankTransactionsByUser(storeUserId)
    ]);
    res.json({ success: true, transactions });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/cash-bank-transactions', authenticateToken, requireRole(...CASH_BANK_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const tx = await createCashBankTransactionForUser({
      targetUserId: storeUserId,
      data: req.body,
      createdByName: req.user?.name || req.user?.username || ''
    });
    res.status(201).json({ success: true, transaction: tx });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.put('/api/cash-bank-transactions/:id', authenticateToken, requireRole(...CASH_BANK_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const tx = await cashBankRepo.findCashBankTransactionById(req.params.id, storeUserId);
    if (!tx) {
      return res.status(404).json({ success: false, message: 'Transaction not found' });
    }
    const patch = {};
    if (req.body.amount !== undefined) {
      const amt = Math.round((Number(req.body.amount) || 0) * 100) / 100;
      if (amt <= 0) return res.status(400).json({ success: false, message: 'Amount must be > 0' });
      patch.amount = amt;
    }
    if (req.body.date !== undefined) patch.date = parseDateOrNow(req.body.date);
    if (req.body.paymentMode !== undefined) patch.paymentMode = req.body.paymentMode;
    if (req.body.partyName !== undefined) patch.partyName = String(req.body.partyName).trim();
    if (req.body.category !== undefined) patch.category = String(req.body.category).trim();
    if (req.body.referenceNumber !== undefined) patch.referenceNumber = String(req.body.referenceNumber).trim();
    if (req.body.notes !== undefined) patch.notes = String(req.body.notes).trim();

    const updated = await cashBankRepo.updateCashBankTransaction(tx.id, storeUserId, patch);
    await syncStoredAccountBalances(storeUserId);
    res.json({ success: true, transaction: updated });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.delete('/api/cash-bank-transactions/:id', authenticateToken, requireRole(...CASH_BANK_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const deleted = await cashBankRepo.findCashBankTransactionById(req.params.id, storeUserId);
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Transaction not found' });
    }
    await cashBankRepo.deleteCashBankTransactionById(deleted.id, storeUserId);
    await syncStoredAccountBalances(storeUserId);
    res.json({ success: true, message: `Entry ${deleted.entryNumber} removed` });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Unified Cash Book / Bank Book Ledger
router.get('/api/cash-bank-book', authenticateToken, requireRole(...CASH_BANK_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const snapshot = await loadUserCashBankSnapshot(storeUserId, {
      bookType: req.query.bookType || 'ALL',
      accountId: req.query.accountId || 'all',
      sourceFilter: req.query.sourceFilter || 'ALL',
      range: req.query.range || 'all',
      customStartDate: req.query.startDate || '',
      customEndDate: req.query.endDate || '',
      search: req.query.search || ''
    });
    res.json({
      success: true,
      rows: snapshot.ledger.rows,
      summary: snapshot.ledger.summary,
      balances: snapshot.balances.summary,
      accounts: snapshot.accounts
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Daily Closing Balance Register
router.get('/api/daily-closings', authenticateToken, requireRole(...CASH_BANK_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    if (req.query.summary === '0') {
      const dailyClosings = await cashBankRepo.listDailyClosingsByUser(storeUserId);
      return res.json({ success: true, dailyClosings });
    }
    const snapshot = await loadUserCashBankSnapshot(storeUserId);
    const daySummary = computeDailyClosingSummary({
      chronological: snapshot.ledger.allChronological,
      dailyClosings: snapshot.dailyClosings,
      targetDateKey: req.query.date || ''
    });
    res.json({
      success: true,
      dailyClosings: snapshot.dailyClosings,
      daySummary
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/daily-closings', authenticateToken, requireRole(...CASH_BANK_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const closing = await closeDailyRegisterForUser({
      userId: storeUserId,
      data: req.body,
      closedByName: req.user?.name || req.user?.username || ''
    });
    res.status(201).json({ success: true, closing });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.delete('/api/daily-closings/:id', authenticateToken, requireRole(...CASH_BANK_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const closings = await cashBankRepo.listDailyClosingsByUser(storeUserId);
    const target = closings.find((c) => String(c.id) === String(req.params.id));
    if (!target) {
      return res.status(404).json({ success: false, message: 'Daily closing record not found' });
    }
    await cashBankRepo.deleteDailyClosingById(target.id, storeUserId);
    res.json({ success: true, message: `Reopened closing record for ${target.dateKey}` });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

export default router;
