import express from 'express';
import { queryOne } from '../config/db.js';
import * as accountingRepo from '../repositories/accountingRepo.js';
import {
  createAccountNoteForUser,
  createJournalEntryForUser,
  deleteAccountNoteForUser,
  ensureDefaultChartOfAccountsForUser,
  loadUserAccountingSnapshot,
  updateJournalEntryForUser
} from '../services/accountingService.js';
import { sendSafeError } from '../lib/security.js';
import { ACCOUNTING_ROLES, authenticateToken, requireRole, validateIdParam } from '../middleware/auth.js';
import { getStoreUserId } from '../../server/utils/authHelpers.js';
import {
  ACCOUNT_TYPES,
  computeBalanceSheet,
  computeGeneralLedger,
  computeProfitAndLoss,
  computeTrialBalance
} from '../../shared/accountingAutomation.js';

const router = express.Router();

// Chart of Accounts
router.get('/api/chart-of-accounts', authenticateToken, requireRole(...ACCOUNTING_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    if (req.query.includeBalances === '0') {
      const accounts = await ensureDefaultChartOfAccountsForUser(storeUserId);
      return res.json({ success: true, ledgerAccounts: accounts, accounts });
    }
    const snapshot = await loadUserAccountingSnapshot(storeUserId);
    res.json({ success: true, ledgerAccounts: snapshot.accounts, accounts: snapshot.accounts });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/chart-of-accounts', authenticateToken, requireRole(...ACCOUNTING_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    await ensureDefaultChartOfAccountsForUser(storeUserId);

    const code = String(req.body.code || '').trim().toUpperCase();
    const name = String(req.body.name || '').trim();
    const accountType = String(req.body.accountType || '').toUpperCase();
    const subGroup = String(req.body.subGroup || 'General').trim() || 'General';
    const normalBalance = ['DEBIT', 'CREDIT'].includes(String(req.body.normalBalance || '').toUpperCase())
      ? String(req.body.normalBalance).toUpperCase()
      : (['ASSET', 'EXPENSE'].includes(accountType) ? 'DEBIT' : 'CREDIT');
    const openingBalance = parseFloat(Number(req.body.openingBalance || 0).toFixed(2)) || 0;
    const description = String(req.body.description || '').trim();

    if (!code) return res.status(400).json({ success: false, message: 'Account code is required' });
    if (!name) return res.status(400).json({ success: false, message: 'Account name is required' });
    if (!ACCOUNT_TYPES.includes(accountType)) {
      return res.status(400).json({ success: false, message: `Invalid accountType. Allowed: ${ACCOUNT_TYPES.join(', ')}` });
    }

    const exists = await accountingRepo.findLedgerAccountByCode(storeUserId, code);
    if (exists) {
      return res.status(400).json({ success: false, message: `Account code ${code} already exists` });
    }

    const created = await accountingRepo.createLedgerAccount({
      userId: storeUserId,
      code,
      name,
      accountType,
      subGroup,
      normalBalance,
      openingBalance,
      description,
      isSystem: false,
      status: 'ACTIVE'
    });

    res.status(201).json({ success: true, account: created, ledgerAccount: created });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.put('/api/chart-of-accounts/:id', authenticateToken, requireRole(...ACCOUNTING_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const acc = await accountingRepo.findLedgerAccountById(req.params.id, storeUserId);
    if (!acc) {
      return res.status(404).json({ success: false, message: 'Ledger account not found' });
    }

    const { name, subGroup, normalBalance, openingBalance, description, status } = req.body || {};
    const patch = {};
    if (name !== undefined && String(name).trim()) patch.name = String(name).trim();
    if (subGroup !== undefined) patch.subGroup = String(subGroup || 'General').trim() || 'General';
    if (!acc.isSystem && ['DEBIT', 'CREDIT'].includes(String(normalBalance || '').toUpperCase())) {
      patch.normalBalance = String(normalBalance).toUpperCase();
    }
    if (openingBalance !== undefined && !Number.isNaN(Number(openingBalance))) {
      patch.openingBalance = parseFloat(Number(openingBalance).toFixed(2));
    }
    if (description !== undefined) patch.description = String(description || '').trim();
    if (['ACTIVE', 'INACTIVE'].includes(status)) patch.status = status;

    const updated = await accountingRepo.updateLedgerAccount(acc.id, storeUserId, patch);
    res.json({ success: true, account: updated, ledgerAccount: updated });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.delete('/api/chart-of-accounts/:id', authenticateToken, requireRole(...ACCOUNTING_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const acc = await accountingRepo.findLedgerAccountById(req.params.id, storeUserId);
    if (!acc) {
      return res.status(404).json({ success: false, message: 'Ledger account not found' });
    }
    if (acc.isSystem) {
      return res.status(400).json({ success: false, message: 'System default accounts cannot be deleted' });
    }
    const referenced = await queryOne(
      `SELECT 1 AS hit
       FROM journal_entry_lines jel
       INNER JOIN journal_entries je ON je.id = jel.journal_entry_id
       WHERE je.user_id = ? AND jel.account_code = ?
       LIMIT 1`,
      [String(storeUserId), String(acc.code)]
    );
    if (referenced) {
      return res.status(400).json({
        success: false,
        message: 'Account has posted Journal Entries and cannot be deleted (mark INACTIVE instead)'
      });
    }

    await accountingRepo.deleteLedgerAccountById(acc.id, storeUserId);
    res.json({ success: true, message: `Account ${acc.code} (${acc.name}) deleted` });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Journal Entries (Double-Entry Journal Vouchers)
router.get('/api/journal-entries', authenticateToken, requireRole(...ACCOUNTING_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const [accounts, journalEntries] = await Promise.all([
      ensureDefaultChartOfAccountsForUser(storeUserId),
      accountingRepo.listJournalEntriesByUser(storeUserId)
    ]);
    res.json({ success: true, journalEntries, accounts });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/journal-entries', authenticateToken, requireRole(...ACCOUNTING_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const journalEntry = await createJournalEntryForUser({
      targetUserId: storeUserId,
      body: req.body,
      createdByName: req.user?.name || req.user?.username || ''
    });
    res.status(201).json({ success: true, journalEntry });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.put('/api/journal-entries/:id', authenticateToken, requireRole(...ACCOUNTING_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const journalEntry = await updateJournalEntryForUser({
      targetUserId: storeUserId,
      entryId: req.params.id,
      body: req.body
    });
    res.json({ success: true, journalEntry });
  } catch (err) {
    const status = /not found/i.test(err.message) ? 404 : 400;
    res.status(status).json({ success: false, message: err.message });
  }
});

router.post('/api/journal-entries/:id/void', authenticateToken, requireRole(...ACCOUNTING_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const entry = await accountingRepo.findJournalEntryById(req.params.id, storeUserId);
    if (!entry) {
      return res.status(404).json({ success: false, message: 'Journal entry not found' });
    }
    const nextStatus = entry.status === 'VOID' ? 'POSTED' : 'VOID';
    const updated = await accountingRepo.updateJournalEntry(entry.id, storeUserId, { status: nextStatus });
    res.json({ success: true, journalEntry: updated });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.delete('/api/journal-entries/:id', authenticateToken, requireRole(...ACCOUNTING_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const entry = await accountingRepo.findJournalEntryById(req.params.id, storeUserId);
    if (!entry) {
      return res.status(404).json({ success: false, message: 'Journal entry not found' });
    }
    await accountingRepo.deleteJournalEntryById(entry.id, storeUserId);
    res.json({ success: true, message: `Journal Entry ${entry.entryNumber} deleted` });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Debit Notes & Credit Notes
router.get('/api/debit-credit-notes', authenticateToken, requireRole(...ACCOUNTING_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const accountNotes = await accountingRepo.listAccountNotesByUser(storeUserId);
    res.json({ success: true, accountNotes });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/debit-credit-notes', authenticateToken, requireRole(...ACCOUNTING_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const accountNote = await createAccountNoteForUser({
      targetUserId: storeUserId,
      body: req.body,
      createdByName: req.user?.name || req.user?.username || ''
    });
    res.status(201).json({ success: true, accountNote });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.delete('/api/debit-credit-notes/:id', authenticateToken, requireRole(...ACCOUNTING_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const deleted = await deleteAccountNoteForUser({
      targetUserId: storeUserId,
      noteId: req.params.id
    });
    res.json({ success: true, message: `Note ${deleted.noteNumber} deleted and party ledger reversed` });
  } catch (err) {
    const status = /not found/i.test(err.message) ? 404 : 500;
    res.status(status).json({ success: false, message: err.message });
  }
});

// Financial Statements
router.get('/api/accounting/general-ledger', authenticateToken, requireRole(...ACCOUNTING_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const snapshot = await loadUserAccountingSnapshot(storeUserId);
    const report = computeGeneralLedger({
      accounts: snapshot.accounts,
      vouchers: snapshot.vouchers,
      accountCode: String(req.query.accountCode || '1010'),
      range: String(req.query.range || 'all'),
      customStartDate: String(req.query.startDate || ''),
      customEndDate: String(req.query.endDate || ''),
      search: String(req.query.search || '')
    });
    res.json({ success: true, accounts: snapshot.accounts, ...report });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.get('/api/accounting/trial-balance', authenticateToken, requireRole(...ACCOUNTING_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const snapshot = await loadUserAccountingSnapshot(storeUserId);
    const report = computeTrialBalance({
      accounts: snapshot.accounts,
      vouchers: snapshot.vouchers,
      range: String(req.query.range || 'all'),
      customStartDate: String(req.query.startDate || ''),
      customEndDate: String(req.query.endDate || '')
    });
    res.json({ success: true, ...report });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.get('/api/accounting/profit-and-loss', authenticateToken, requireRole(...ACCOUNTING_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const snapshot = await loadUserAccountingSnapshot(storeUserId);
    const report = computeProfitAndLoss({
      accounts: snapshot.accounts,
      vouchers: snapshot.vouchers,
      range: String(req.query.range || 'this_month'),
      customStartDate: String(req.query.startDate || ''),
      customEndDate: String(req.query.endDate || '')
    });
    res.json({ success: true, ...report });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.get('/api/accounting/balance-sheet', authenticateToken, requireRole(...ACCOUNTING_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const snapshot = await loadUserAccountingSnapshot(storeUserId);
    const report = computeBalanceSheet({
      accounts: snapshot.accounts,
      vouchers: snapshot.vouchers,
      asOfDate: String(req.query.asOfDate || '')
    });
    res.json({ success: true, ...report });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

export default router;
