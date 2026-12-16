import express from 'express';
import { withTransaction } from '../config/db.js';
import * as purchasesRepo from '../repositories/purchasesRepo.js';
import * as catalogRepo from '../repositories/catalogRepo.js';
import * as settingsRepo from '../repositories/settingsRepo.js';
import { recalculateSupplierBalance } from '../services/accountingService.js';
import { resolveKhataPaymentAccountForUser } from '../services/cashBankService.js';
import { parseDateOrNow } from '../services/dateHelper.js';
import {
  createPurchaseForUser,
  createPurchaseReturnForUser,
  deletePurchaseForUser,
  deletePurchasePaymentForUser,
  deletePurchaseReturnForUser,
  recordPurchasePaymentForUser,
  updatePurchaseForUser,
  updatePurchasePaymentForUser
} from '../services/purchaseService.js';
import {
  addAttachmentForUser,
  assertAttachmentParent,
  deleteAttachmentForUser,
  deleteAttachmentsForParent,
  getAttachmentForUser,
  listAttachmentsForParent,
  resolveAttachmentAccessPayload,
  sanitizeParentId,
  sanitizeParentType
} from '../services/attachmentService.js';
import { isValidId } from '../lib/ids.js';
import { sendSafeError } from '../lib/security.js';
import {
  ATTACHMENT_ROLES,
  PURCHASE_ENTRY_ROLES,
  PURCHASE_READ_ROLES,
  authenticateToken,
  requireRole,
  validateIdParam
} from '../middleware/auth.js';
import { getStoreUserId } from '../../server/utils/authHelpers.js';
import { isValidEmail } from '../../server/utils/otpDelivery.js';
import {
  computePurchaseAgingSummary,
  computePurchaseHistoryReport
} from '../../shared/purchaseAutomation.js';
import {
  computeSupplierLedgerStatement,
  computeSupplierOutstandingSummary,
  computeSupplierPaymentHistory,
  computeSupplierPurchaseHistory
} from '../../shared/supplierAutomation.js';

const router = express.Router();

function sendPurchaseError(res, err, fallbackMessage = 'Invalid purchase request.') {
  if (
    !err ||
    String(err.code || '').startsWith('ER_') ||
    err instanceof TypeError ||
    err instanceof ReferenceError ||
    err instanceof SyntaxError
  ) {
    return sendSafeError(res, err, 400, fallbackMessage);
  }
  return res.status(400).json({ success: false, message: err.message || fallbackMessage });
}

const validateSupplierPayload = (body, { requireName = false } = {}) => {
  const cleanName = body?.name !== undefined ? String(body.name ?? '').trim() : undefined;
  if (requireName && !cleanName) {
    return { ok: false, message: 'Supplier name is required' };
  }
  if (cleanName !== undefined && (!cleanName || cleanName.length > 160)) {
    return { ok: false, message: 'Supplier name must be between 1 and 160 characters' };
  }
  const cleanEmail = body?.email !== undefined ? String(body.email ?? '').trim().toLowerCase() : undefined;
  if (cleanEmail && (cleanEmail.length > 120 || !isValidEmail(cleanEmail))) {
    return { ok: false, message: 'Please provide a valid supplier email address' };
  }
  for (const [phoneField, label] of [['phone', 'phone'], ['altPhone', 'alternate phone']]) {
    if (body?.[phoneField] !== undefined) {
      const val = String(body[phoneField] ?? '').trim();
      if (val && (val.length > 25 || !/^[\d+\s\-().]{6,25}$/.test(val))) {
        return { ok: false, message: `Please provide a valid supplier ${label} number` };
      }
    }
  }
  if (body?.gstin !== undefined) {
    const val = String(body.gstin ?? '').trim().toUpperCase();
    if (val && !/^[A-Z0-9]{1,20}$/.test(val)) {
      return { ok: false, message: 'Supplier GSTIN must be alphanumeric and at most 20 characters' };
    }
  }
  if (body?.pan !== undefined) {
    const val = String(body.pan ?? '').trim().toUpperCase();
    if (val && !/^[A-Z0-9]{1,16}$/.test(val)) {
      return { ok: false, message: 'Supplier PAN must be alphanumeric and at most 16 characters' };
    }
  }
  if (body?.pincode !== undefined) {
    const val = String(body.pincode ?? '').trim();
    if (val && !/^[A-Za-z0-9\-\s]{1,12}$/.test(val)) {
      return { ok: false, message: 'Supplier pincode cannot exceed 12 characters' };
    }
  }
  if (body?.ifscCode !== undefined) {
    const val = String(body.ifscCode ?? '').trim().toUpperCase();
    if (val && !/^[A-Z0-9]{1,16}$/.test(val)) {
      return { ok: false, message: 'Supplier IFSC code must be alphanumeric and at most 16 characters' };
    }
  }
  for (const [numKey, label] of [['openingBalance', 'Opening balance'], ['creditLimit', 'Credit limit']]) {
    const raw = body?.[numKey];
    if (raw !== undefined && raw !== null && raw !== '') {
      const parsed = Number(raw);
      if (!Number.isFinite(parsed) || parsed < 0) {
        return { ok: false, message: `${label} must be a non-negative number` };
      }
    }
  }
  for (const [textKey, maxLen] of [['companyName', 160], ['contactPerson', 160], ['address', 500], ['notes', 500], ['city', 100], ['state', 100]]) {
    if (body?.[textKey] !== undefined && String(body[textKey] ?? '').trim().length > maxLen) {
      return { ok: false, message: `Supplier ${textKey} cannot exceed ${maxLen} characters` };
    }
  }
  return { ok: true };
};

async function findPurchaseByIdOrNumber(storeUserId, rawId) {
  if (isValidId(rawId)) {
    return purchasesRepo.findPurchaseById(rawId, storeUserId);
  }
  return purchasesRepo.findPurchaseByNumber(storeUserId, rawId);
}

// Suppliers CRUD & Payable Ledger
router.get('/api/suppliers', authenticateToken, requireRole(...PURCHASE_READ_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const suppliers = await purchasesRepo.listSuppliersByUser(storeUserId);
    suppliers.sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));
    res.json({ success: true, count: suppliers.length, suppliers });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.get('/api/suppliers/outstanding', authenticateToken, requireRole(...PURCHASE_READ_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const [suppliers, purchases] = await Promise.all([
      purchasesRepo.listSuppliersByUser(storeUserId),
      purchasesRepo.listPurchasesByUser(storeUserId)
    ]);
    const report = computeSupplierOutstandingSummary({ suppliers, purchases });
    res.json({ success: true, ...report });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/suppliers', authenticateToken, requireRole(...PURCHASE_READ_ROLES), async (req, res) => {
  try {
    const validation = validateSupplierPayload(req.body, { requireName: true });
    if (!validation.ok) {
      return res.status(400).json({ success: false, message: validation.message });
    }
    const storeUserId = getStoreUserId(req.user);
    const {
      name, companyName = '', contactPerson = '', phone = '', altPhone = '', email = '',
      gstin = '', pan = '', address = '', city = '', state = '', pincode = '',
      paymentTerms = 'Due on Receipt', creditLimit = 0, bankName = '', accountNumber = '',
      ifscCode = '', upiId = '', status = 'ACTIVE', notes = '', openingBalance = 0, date
    } = req.body;
    const initBal = Math.max(0, Number(openingBalance) || 0);
    const entryDate = parseDateOrNow(date);

    const supplier = await withTransaction(async (conn) => {
      const created = await purchasesRepo.createSupplier({
        userId: storeUserId,
        name: String(name).trim(),
        companyName: String(companyName || '').trim(),
        contactPerson: String(contactPerson || '').trim(),
        phone: String(phone || '').trim(),
        altPhone: String(altPhone || '').trim(),
        email: String(email || '').trim().toLowerCase(),
        gstin: String(gstin || '').trim().toUpperCase(),
        pan: String(pan || '').trim().toUpperCase(),
        address: String(address || '').trim(),
        city: String(city || '').trim(),
        state: String(state || '').trim(),
        pincode: String(pincode || '').trim(),
        paymentTerms: String(paymentTerms || 'Due on Receipt').trim(),
        creditLimit: Math.max(0, Number(creditLimit) || 0),
        bankName: String(bankName || '').trim(),
        accountNumber: String(accountNumber || '').trim(),
        ifscCode: String(ifscCode || '').trim().toUpperCase(),
        upiId: String(upiId || '').trim(),
        status: status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
        notes: String(notes || '').trim(),
        openingBalance: initBal,
        balance: initBal,
        lastTransactionDate: entryDate
      }, conn);

      if (initBal > 0) {
        await purchasesRepo.createSupplierLedgerEntry({
          userId: storeUserId,
          supplierId: created.id,
          date: entryDate,
          type: 'CREDIT',
          entryKind: 'OPENING',
          amount: initBal,
          referenceNumber: '',
          note: 'Opening Payable Balance'
        }, conn);
      }
      return created;
    });

    res.status(201).json({ success: true, supplier });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.put('/api/suppliers/:id', authenticateToken, requireRole(...PURCHASE_READ_ROLES), validateIdParam(), async (req, res) => {
  try {
    const validation = validateSupplierPayload(req.body, { requireName: false });
    if (!validation.ok) {
      return res.status(400).json({ success: false, message: validation.message });
    }
    const storeUserId = getStoreUserId(req.user);
    const supplier = await purchasesRepo.findSupplierById(req.params.id, storeUserId);
    if (!supplier) {
      return res.status(404).json({ success: false, message: 'Supplier not found' });
    }

    const patch = {};
    const {
      name, companyName, contactPerson, phone, altPhone, email, gstin, pan,
      address, city, state, pincode, paymentTerms, creditLimit, bankName,
      accountNumber, ifscCode, upiId, status, notes, openingBalance
    } = req.body;
    if (name !== undefined && String(name).trim()) patch.name = String(name).trim();
    if (companyName !== undefined) patch.companyName = String(companyName).trim();
    if (contactPerson !== undefined) patch.contactPerson = String(contactPerson).trim();
    if (phone !== undefined) patch.phone = String(phone).trim();
    if (altPhone !== undefined) patch.altPhone = String(altPhone).trim();
    if (email !== undefined) patch.email = String(email).trim().toLowerCase();
    if (gstin !== undefined) patch.gstin = String(gstin).trim().toUpperCase();
    if (pan !== undefined) patch.pan = String(pan).trim().toUpperCase();
    if (address !== undefined) patch.address = String(address).trim();
    if (city !== undefined) patch.city = String(city).trim();
    if (state !== undefined) patch.state = String(state).trim();
    if (pincode !== undefined) patch.pincode = String(pincode).trim();
    if (paymentTerms !== undefined) patch.paymentTerms = String(paymentTerms).trim();
    if (creditLimit !== undefined) patch.creditLimit = Math.max(0, Number(creditLimit) || 0);
    if (bankName !== undefined) patch.bankName = String(bankName).trim();
    if (accountNumber !== undefined) patch.accountNumber = String(accountNumber).trim();
    if (ifscCode !== undefined) patch.ifscCode = String(ifscCode).trim().toUpperCase();
    if (upiId !== undefined) patch.upiId = String(upiId).trim();
    if (status !== undefined) patch.status = status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
    if (notes !== undefined) patch.notes = String(notes).trim();

    if (openingBalance !== undefined && openingBalance !== '' && !Number.isNaN(Number(openingBalance))) {
      const nextOpening = Math.max(0, Number(openingBalance) || 0);
      patch.openingBalance = nextOpening;
      const updated = await withTransaction(async (conn) => {
        const entries = await purchasesRepo.listSupplierLedgerEntries(storeUserId, supplier.id, conn);
        const existingOpening = entries.find((e) => e.entryKind === 'OPENING');
        if (existingOpening) {
          if (nextOpening > 0) {
            await purchasesRepo.updateSupplierLedgerEntry(existingOpening.id, storeUserId, { amount: nextOpening }, conn);
          } else {
            await purchasesRepo.deleteSupplierLedgerEntryById(existingOpening.id, storeUserId, conn);
          }
        } else if (nextOpening > 0) {
          await purchasesRepo.createSupplierLedgerEntry({
            userId: storeUserId,
            supplierId: supplier.id,
            date: supplier.createdAt || new Date(),
            type: 'CREDIT',
            entryKind: 'OPENING',
            amount: nextOpening,
            referenceNumber: '',
            note: 'Opening Payable Balance'
          }, conn);
        }
        await purchasesRepo.updateSupplier(supplier.id, storeUserId, patch, conn);
        return recalculateSupplierBalance(supplier.id, storeUserId, conn);
      });
      return res.json({ success: true, supplier: updated || supplier });
    }

    const updated = await purchasesRepo.updateSupplier(supplier.id, storeUserId, patch);
    res.json({ success: true, supplier: updated });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.delete('/api/suppliers/:id', authenticateToken, requireRole(...PURCHASE_ENTRY_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const supplier = await purchasesRepo.findSupplierById(req.params.id, storeUserId);
    if (!supplier) {
      return res.status(404).json({ success: false, message: 'Supplier not found' });
    }
    await withTransaction(async (conn) => {
      await purchasesRepo.deleteSupplierLedgerBySupplier(storeUserId, supplier.id, conn);
      await purchasesRepo.deleteSupplierById(supplier.id, storeUserId, conn);
    });
    res.json({ success: true, message: 'Supplier and ledger entries deleted' });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.get('/api/suppliers/:id/ledger', authenticateToken, requireRole(...PURCHASE_READ_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const [supplier, rawEntries, openPurchases] = await Promise.all([
      purchasesRepo.findSupplierById(req.params.id, storeUserId),
      purchasesRepo.listSupplierLedgerEntries(storeUserId, req.params.id),
      purchasesRepo.listPurchasesByUser(storeUserId, { supplierId: req.params.id, openOnly: true })
    ]);
    if (!supplier) {
      return res.status(404).json({ success: false, message: 'Supplier not found' });
    }
    const statement = computeSupplierLedgerStatement({
      entries: rawEntries,
      range: req.query.range || 'all',
      customStartDate: req.query.startDate || '',
      customEndDate: req.query.endDate || '',
      entryKindFilter: req.query.entryKind || 'ALL'
    });
    res.json({
      success: true,
      supplier,
      entries: statement.rows,
      history: statement.rows,
      summary: statement.summary,
      openPurchases: openPurchases.sort((a, b) => new Date(a.date || 0) - new Date(b.date || 0))
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.get('/api/suppliers/:id/purchases', authenticateToken, requireRole(...PURCHASE_READ_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const [supplier, purchases, purchaseReturns] = await Promise.all([
      purchasesRepo.findSupplierById(req.params.id, storeUserId),
      purchasesRepo.listPurchasesByUser(storeUserId),
      purchasesRepo.listPurchaseReturnsByUser(storeUserId)
    ]);
    if (!supplier) {
      return res.status(404).json({ success: false, message: 'Supplier not found' });
    }
    const result = computeSupplierPurchaseHistory({
      purchases,
      purchaseReturns,
      suppliers: [supplier],
      supplierId: supplier.id,
      status: req.query.status || 'all',
      range: req.query.range || 'all',
      customStartDate: req.query.startDate || '',
      customEndDate: req.query.endDate || '',
      search: req.query.search || ''
    });
    res.json({ success: true, supplier, ...result });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.get('/api/suppliers/:id/payments', authenticateToken, requireRole(...PURCHASE_READ_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const [supplier, payments] = await Promise.all([
      purchasesRepo.findSupplierById(req.params.id, storeUserId),
      purchasesRepo.listPurchasePaymentsByUser(storeUserId)
    ]);
    if (!supplier) {
      return res.status(404).json({ success: false, message: 'Supplier not found' });
    }
    const result = computeSupplierPaymentHistory({
      payments,
      suppliers: [supplier],
      supplierId: supplier.id,
      method: req.query.method || 'all',
      range: req.query.range || 'all',
      customStartDate: req.query.startDate || '',
      customEndDate: req.query.endDate || '',
      search: req.query.search || ''
    });
    res.json({ success: true, supplier, ...result });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/suppliers/:id/debit', authenticateToken, requireRole(...PURCHASE_READ_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const amount = Number(req.body.amount);
    if (!amount || amount <= 0) {
      return res.status(400).json({ success: false, message: 'Valid positive adjustment amount is required' });
    }
    const supplier = await purchasesRepo.findSupplierById(req.params.id, storeUserId);
    if (!supplier) {
      return res.status(404).json({ success: false, message: 'Supplier not found' });
    }
    const entryDate = parseDateOrNow(req.body.date);
    const { entry, updatedSupplier } = await withTransaction(async (conn) => {
      const created = await purchasesRepo.createSupplierLedgerEntry({
        userId: storeUserId,
        supplierId: supplier.id,
        date: entryDate,
        type: 'DEBIT',
        entryKind: 'ADJUSTMENT',
        amount,
        referenceNumber: req.body.referenceNumber || '',
        note: req.body.note || 'Payable Rebate / Discount Adjustment'
      }, conn);
      const recalculated = await recalculateSupplierBalance(supplier.id, storeUserId, conn);
      return { entry: created, updatedSupplier: recalculated };
    });
    res.status(201).json({ success: true, supplier: updatedSupplier, entry });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/suppliers/:id/payment', authenticateToken, requireRole(...PURCHASE_READ_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const supplier = await purchasesRepo.findSupplierById(req.params.id, storeUserId);
    if (!supplier) {
      return res.status(404).json({ success: false, message: 'Supplier not found' });
    }
    const result = await recordPurchasePaymentForUser({
      targetUserId: storeUserId,
      supplierId: supplier.id,
      purchaseId: req.body.purchaseId || '',
      amount: req.body.amount,
      method: req.body.method || req.body.paymentMode || 'Cash',
      paymentAccountId: req.body.paymentAccountId || req.body.accountId || '',
      paymentAccountName: req.body.paymentAccountName || req.body.accountName || '',
      date: req.body.date,
      utr: req.body.utr || '',
      reference: req.body.reference || '',
      note: req.body.note || '',
      allocationMode: req.body.allocationMode || 'fifo'
    });
    res.status(201).json({
      success: true,
      ...result,
      message: `Payment ${result.payment.paymentNumber} of ₹${result.payment.amount} recorded.`
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.post('/api/suppliers/:id/credit', authenticateToken, requireRole(...PURCHASE_READ_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const amount = Number(req.body.amount);
    if (!amount || amount <= 0) {
      return res.status(400).json({ success: false, message: 'Valid positive payable amount is required' });
    }
    const supplier = await purchasesRepo.findSupplierById(req.params.id, storeUserId);
    if (!supplier) {
      return res.status(404).json({ success: false, message: 'Supplier not found' });
    }
    const entryDate = parseDateOrNow(req.body.date);
    const resolvedAcc = await resolveKhataPaymentAccountForUser({
      userId: storeUserId,
      paymentMode: req.body.method || req.body.paymentMethod || req.body.paymentMode || 'Cash',
      paymentAccountId: req.body.paymentAccountId || req.body.accountId || '',
      paymentAccountName: req.body.paymentAccountName || req.body.accountName || ''
    });
    const { entry, updatedSupplier } = await withTransaction(async (conn) => {
      const created = await purchasesRepo.createSupplierLedgerEntry({
        userId: storeUserId,
        supplierId: supplier.id,
        date: entryDate,
        type: 'CREDIT',
        entryKind: 'ADJUSTMENT',
        amount,
        referenceNumber: req.body.referenceNumber || '',
        paymentMethod: resolvedAcc.paymentMode,
        accountId: resolvedAcc.accountId,
        accountName: resolvedAcc.accountName,
        note: req.body.note || 'Payable Added (Supplier Credit)'
      }, conn);
      const recalculated = await recalculateSupplierBalance(supplier.id, storeUserId, conn);
      return { entry: created, updatedSupplier: recalculated };
    });
    res.status(201).json({ success: true, supplier: updatedSupplier, entry });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.put('/api/suppliers/:supplierId/ledger/:entryId', authenticateToken, requireRole(...PURCHASE_READ_ROLES), validateIdParam('supplierId', 'entryId'), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const { supplierId, entryId } = req.params;
    const entry = await purchasesRepo.findSupplierLedgerEntryById(entryId, storeUserId, supplierId);
    if (!entry) {
      return res.status(404).json({ success: false, message: 'Ledger entry not found' });
    }
    if (entry.entryKind === 'PURCHASE' || entry.entryKind === 'RETURN') {
      return res.status(400).json({
        success: false,
        message: `Cannot edit ${entry.entryKind.toLowerCase()} entry (${entry.referenceNumber || ''}) directly from ledger. Edit it from Purchase Invoices or Purchase Return.`
      });
    }
    if (entry.entryKind === 'PAYMENT' && entry.referenceNumber) {
      const payment = await purchasesRepo.findPurchasePaymentByNumber(storeUserId, entry.referenceNumber);
      if (payment) {
        const result = await updatePurchasePaymentForUser({ payment, body: req.body });
        const syncedEntry = await purchasesRepo.findSupplierLedgerByRefKind(storeUserId, result.payment.paymentNumber, 'PAYMENT');
        return res.json({
          success: true,
          ...result,
          entry: syncedEntry || entry,
          message: `Payment ${result.payment.paymentNumber} updated.`
        });
      }
    }

    const amt = req.body.amount !== undefined ? Number(req.body.amount) : Number(entry.amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      return res.status(400).json({ success: false, message: 'Valid positive adjustment amount is required' });
    }
    const patch = { amount: Math.round(amt * 100) / 100 };
    if (req.body.date !== undefined) patch.date = parseDateOrNow(req.body.date);
    if (req.body.note !== undefined) patch.note = String(req.body.note || '').trim();
    if (req.body.paymentMethod !== undefined || req.body.method !== undefined) {
      patch.paymentMethod = String(req.body.paymentMethod ?? req.body.method ?? '').trim();
    }
    if (
      req.body.paymentAccountId !== undefined ||
      req.body.accountId !== undefined ||
      req.body.paymentAccountName !== undefined ||
      req.body.accountName !== undefined
    ) {
      const resolvedAcc = await resolveKhataPaymentAccountForUser({
        userId: storeUserId,
        paymentMode: patch.paymentMethod || entry.paymentMethod || 'Cash',
        paymentAccountId: req.body.paymentAccountId || req.body.accountId || '',
        paymentAccountName: req.body.paymentAccountName || req.body.accountName || ''
      });
      patch.paymentMethod = resolvedAcc.paymentMode;
      patch.accountId = resolvedAcc.accountId;
      patch.accountName = resolvedAcc.accountName;
    }
    if (req.body.utr !== undefined) patch.utr = String(req.body.utr || '').trim();
    if (req.body.type === 'CREDIT' || req.body.type === 'DEBIT') {
      patch.type = req.body.type;
    }

    const { updatedEntry, supplier } = await withTransaction(async (conn) => {
      const saved = await purchasesRepo.updateSupplierLedgerEntry(entry.id, storeUserId, patch, conn);
      const recalculated = await recalculateSupplierBalance(supplierId, storeUserId, conn);
      return { updatedEntry: saved, supplier: recalculated };
    });
    res.json({ success: true, supplier, entry: updatedEntry, message: 'Ledger entry updated' });
  } catch (err) {
    return sendPurchaseError(res, err, 'Unable to update ledger entry.');
  }
});

router.delete('/api/suppliers/:supplierId/ledger/:entryId', authenticateToken, requireRole(...PURCHASE_READ_ROLES), validateIdParam('supplierId', 'entryId'), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const { supplierId, entryId } = req.params;
    const entry = await purchasesRepo.findSupplierLedgerEntryById(entryId, storeUserId, supplierId);
    if (!entry) {
      return res.status(404).json({ success: false, message: 'Ledger entry not found' });
    }
    if (entry.entryKind === 'PURCHASE' || entry.entryKind === 'RETURN') {
      return res.status(400).json({
        success: false,
        message: `Cannot delete ${entry.entryKind.toLowerCase()} entry (${entry.referenceNumber || ''}) directly from ledger. Delete it from Purchase Invoices or Purchase Return.`
      });
    }
    if (entry.entryKind === 'PAYMENT' && entry.referenceNumber) {
      const payment = await purchasesRepo.findPurchasePaymentByNumber(storeUserId, entry.referenceNumber);
      if (payment) {
        const { supplier } = await deletePurchasePaymentForUser({ payment });
        return res.json({
          success: true,
          supplier,
          reversedPaymentNumber: payment.paymentNumber,
          message: `Purchase Payment ${payment.paymentNumber} reversed and removed`
        });
      }
    }
    const supplier = await withTransaction(async (conn) => {
      await purchasesRepo.deleteSupplierLedgerEntryById(entry.id, storeUserId, conn);
      return recalculateSupplierBalance(supplierId, storeUserId, conn);
    });
    res.json({ success: true, supplier, message: 'Ledger entry removed' });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Purchase Entries & Purchase Invoices
router.get('/api/purchases', authenticateToken, requireRole(...PURCHASE_READ_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const purchases = await purchasesRepo.listPurchasesByUser(storeUserId, {
      status: req.query.status ? String(req.query.status) : '',
      supplierId: req.query.supplierId ? String(req.query.supplierId) : ''
    });
    res.json({ success: true, count: purchases.length, purchases });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.get('/api/purchases/aging', authenticateToken, requireRole(...PURCHASE_READ_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const purchases = await purchasesRepo.listPurchasesByUser(storeUserId);
    const summary = computePurchaseAgingSummary(purchases);
    res.json({ success: true, summary });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.get('/api/purchases/:id', authenticateToken, requireRole(...PURCHASE_READ_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const purchase = await findPurchaseByIdOrNumber(storeUserId, req.params.id);
    if (!purchase) {
      return res.status(404).json({ success: false, message: 'Purchase invoice not found' });
    }
    res.json({ success: true, purchase });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/purchases', authenticateToken, requireRole(...PURCHASE_ENTRY_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const purchase = await createPurchaseForUser({ targetUserId: storeUserId, body: req.body });
    res.status(201).json({ success: true, purchase });
  } catch (err) {
    return sendPurchaseError(res, err, 'Unable to create purchase entry.');
  }
});

router.put('/api/purchases/:id', authenticateToken, requireRole(...PURCHASE_ENTRY_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const existingPurchase = await findPurchaseByIdOrNumber(storeUserId, req.params.id);
    if (!existingPurchase) {
      return res.status(404).json({ success: false, message: 'Purchase invoice not found' });
    }
    const purchase = await updatePurchaseForUser({ existingPurchase, body: req.body });
    res.json({ success: true, purchase, message: 'Purchase updated successfully' });
  } catch (err) {
    return sendPurchaseError(res, err, 'Unable to update purchase entry.');
  }
});

router.post('/api/purchases/:id/convert', authenticateToken, requireRole(...PURCHASE_ENTRY_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const existingPurchase = await purchasesRepo.findPurchaseById(req.params.id, storeUserId);
    if (!existingPurchase) {
      return res.status(404).json({ success: false, message: 'Purchase draft not found' });
    }
    const purchase = await updatePurchaseForUser({
      existingPurchase,
      body: { ...req.body, status: 'COMPLETED' }
    });
    res.json({ success: true, purchase, message: `Draft converted to Purchase Invoice ${purchase.purchaseNumber}` });
  } catch (err) {
    return sendPurchaseError(res, err, 'Unable to convert purchase draft.');
  }
});

router.post('/api/purchases/:id/payment', authenticateToken, requireRole(...PURCHASE_READ_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const result = await recordPurchasePaymentForUser({
      targetUserId: storeUserId,
      purchaseId: req.params.id,
      amount: req.body.amount,
      method: req.body.method || 'Cash',
      paymentAccountId: req.body.paymentAccountId || req.body.accountId || '',
      paymentAccountName: req.body.paymentAccountName || req.body.accountName || '',
      date: req.body.date,
      utr: req.body.utr || '',
      reference: req.body.reference || '',
      note: req.body.note || '',
      allocationMode: 'specific'
    });
    res.status(201).json({
      success: true,
      ...result,
      message: `Payment ${result.payment.paymentNumber} of ₹${result.payment.amount} recorded.`
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.delete('/api/purchases/:id', authenticateToken, requireRole(...PURCHASE_ENTRY_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const purchase = await findPurchaseByIdOrNumber(storeUserId, req.params.id);
    if (!purchase) {
      return res.status(404).json({ success: false, message: 'Purchase invoice not found' });
    }
    await deletePurchaseForUser({ purchase });
    await deleteAttachmentsForParent({
      userId: storeUserId,
      parentType: 'PURCHASE',
      parentId: String(purchase.id)
    });
    res.json({ success: true, message: `Purchase ${purchase.purchaseNumber} deleted` });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Purchase Returns (Debit Notes)
router.get('/api/purchase-returns', authenticateToken, requireRole(...PURCHASE_READ_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const returns = await purchasesRepo.listPurchaseReturnsByUser(storeUserId);
    res.json({ success: true, count: returns.length, returns });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/purchase-returns', authenticateToken, requireRole(...PURCHASE_READ_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const purchaseReturn = await createPurchaseReturnForUser({ targetUserId: storeUserId, body: req.body });
    res.status(201).json({ success: true, purchaseReturn });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.delete('/api/purchase-returns/:id', authenticateToken, requireRole(...PURCHASE_READ_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const ret = await purchasesRepo.findPurchaseReturnById(req.params.id, storeUserId);
    if (!ret) {
      return res.status(404).json({ success: false, message: 'Purchase return not found' });
    }
    await deletePurchaseReturnForUser({ purchaseReturn: ret });
    res.json({ success: true, message: `Purchase Return ${ret.returnNumber} deleted` });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Purchase Payments Register
router.get('/api/purchase-payments', authenticateToken, requireRole(...PURCHASE_READ_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const payments = await purchasesRepo.listPurchasePaymentsByUser(storeUserId);
    res.json({ success: true, count: payments.length, payments });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/purchase-payments', authenticateToken, requireRole(...PURCHASE_READ_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const result = await recordPurchasePaymentForUser({
      targetUserId: storeUserId,
      supplierId: req.body.supplierId || 'walk-in',
      purchaseId: req.body.purchaseId || '',
      amount: req.body.amount,
      method: req.body.method || 'Cash',
      paymentAccountId: req.body.paymentAccountId || req.body.accountId || '',
      paymentAccountName: req.body.paymentAccountName || req.body.accountName || '',
      date: req.body.date,
      utr: req.body.utr || '',
      reference: req.body.reference || '',
      note: req.body.note || '',
      allocationMode: req.body.allocationMode || (req.body.purchaseId ? 'specific' : 'fifo')
    });
    res.status(201).json({
      success: true,
      ...result,
      message: `Payment ${result.payment.paymentNumber} of ₹${result.payment.amount} recorded.`
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.put('/api/purchase-payments/:id', authenticateToken, requireRole(...PURCHASE_READ_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const payment = await purchasesRepo.findPurchasePaymentById(req.params.id, storeUserId);
    if (!payment) {
      return res.status(404).json({ success: false, message: 'Purchase payment not found' });
    }
    const result = await updatePurchasePaymentForUser({ payment, body: req.body });
    res.json({
      success: true,
      ...result,
      message: `Payment ${result.payment.paymentNumber} of ₹${result.payment.amount} updated.`
    });
  } catch (err) {
    return sendPurchaseError(res, err, 'Unable to update purchase payment.');
  }
});

router.delete('/api/purchase-payments/:id', authenticateToken, requireRole(...PURCHASE_READ_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const payment = await purchasesRepo.findPurchasePaymentById(req.params.id, storeUserId);
    if (!payment) {
      return res.status(404).json({ success: false, message: 'Purchase payment not found' });
    }
    const { supplier } = await deletePurchasePaymentForUser({ payment });
    res.json({ success: true, supplier, message: `Purchase Payment ${payment.paymentNumber} deleted` });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Purchase History & ITC Report
router.get('/api/reports/purchases', authenticateToken, requireRole(...PURCHASE_READ_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const [purchases, purchaseReturns, purchasePayments, suppliers, products, settings] = await Promise.all([
      purchasesRepo.listPurchasesByUser(storeUserId),
      purchasesRepo.listPurchaseReturnsByUser(storeUserId),
      purchasesRepo.listPurchasePaymentsByUser(storeUserId),
      purchasesRepo.listSuppliersByUser(storeUserId),
      catalogRepo.listProductsByUser(storeUserId),
      settingsRepo.findSettingsByUserId(storeUserId)
    ]);

    const report = computePurchaseHistoryReport({
      purchases,
      purchaseReturns,
      purchasePayments,
      suppliers,
      products,
      settings: settings || {},
      range: req.query.range || 'all',
      customStartDate: req.query.startDate || '',
      customEndDate: req.query.endDate || ''
    });

    res.json({ success: true, ...report });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Bill Attachments (purchases & expenses)
function stripAttachmentPayload(attachment) {
  const obj = { ...attachment };
  delete obj.dataUrl;
  delete obj.s3Key;
  return obj;
}

router.get('/api/attachments', authenticateToken, requireRole(...ATTACHMENT_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const parentType = sanitizeParentType(req.query.parentType);
    const parentId = sanitizeParentId(req.query.parentId);
    await assertAttachmentParent({ userId: storeUserId, parentType, parentId });
    const attachments = await listAttachmentsForParent({ userId: storeUserId, parentType, parentId });
    res.json({
      success: true,
      count: attachments.length,
      attachments: attachments.map(stripAttachmentPayload)
    });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
});

router.get('/api/attachments/:id', authenticateToken, requireRole(...ATTACHMENT_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const attachment = await getAttachmentForUser({ id: req.params.id, userId: storeUserId });
    if (!attachment) {
      return res.status(404).json({ success: false, message: 'Attachment not found' });
    }
    res.json({ success: true, attachment: await resolveAttachmentAccessPayload(attachment) });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/attachments', authenticateToken, requireRole(...ATTACHMENT_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const attachment = await addAttachmentForUser({ userId: storeUserId, data: req.body });
    res.status(201).json({ success: true, attachment: stripAttachmentPayload(attachment) });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
});

router.delete('/api/attachments/:id', authenticateToken, requireRole(...ATTACHMENT_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const attachment = await getAttachmentForUser({ id: req.params.id, userId: storeUserId });
    if (!attachment) {
      return res.status(404).json({ success: false, message: 'Attachment not found' });
    }
    const result = await deleteAttachmentForUser({ attachment, userId: storeUserId });
    res.json({ success: true, ...result, message: 'Attachment deleted' });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

export default router;
