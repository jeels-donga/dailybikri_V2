import express from 'express';
import jwt from 'jsonwebtoken';
import { queryOne, withTransaction } from '../config/db.js';
import { getJwtSecret } from '../config/env.js';
import * as salesRepo from '../repositories/salesRepo.js';
import * as catalogRepo from '../repositories/catalogRepo.js';
import * as settingsRepo from '../repositories/settingsRepo.js';
import * as cashBankRepo from '../repositories/cashBankRepo.js';
import * as usersRepo from '../repositories/usersRepo.js';
import {
  allocateUnitsForSale,
  releaseUnitsFromSale,
  restockUnitsFromSellReturn,
  revertUnitsFromSellReturn,
  stampInvoiceRefOnSoldUnits
} from '../services/unitService.js';
import {
  applyInvoicePaymentRecord,
  importAndReconcileSettlements,
  reconcileSettlementToInvoice,
  rescorePendingSettlements,
  generateInvoiceFromRecurring
} from '../services/invoiceAutomationService.js';
import {
  resolveKhataPaymentAccountForUser,
  syncStoredAccountBalances
} from '../services/cashBankService.js';
import { parseDateOrNow, round2 } from '../services/dateHelper.js';
import { enqueueBackgroundJob } from '../lib/backgroundJobs.js';
import { cacheGet, cacheSet, storeCacheKey } from '../lib/cache.js';
import { isDuplicateKeyError } from '../lib/errors.js';
import { isValidId } from '../lib/ids.js';
import { sendSafeError } from '../lib/security.js';
import {
  BILLING_WRITE_ROLES,
  MANAGEMENT_ROLES,
  RECONCILIATION_ROLES,
  authenticateToken,
  requireRole,
  validateIdParam
} from '../middleware/auth.js';
import { ALL_ROLES, STAFF_MANAGER_ROLES, getStoreUserId } from '../../server/utils/authHelpers.js';
import { isValidEmail } from '../../server/utils/otpDelivery.js';
import {
  buildInvoiceReminderMessage,
  computeAgingSummary,
  computeDueDate,
  computeGstr1Report,
  evaluateCustomerCreditLimit,
  isRegisteredCustomerId,
  sanitizeCustomerName
} from '../../shared/invoiceAutomation.js';
import { mapModeToBookChannel } from '../../shared/cashBankAutomation.js';
import { normalizeTrackingType } from '../../shared/unitTracking.js';
import { isStockTrackedProduct } from '../../shared/productTypes.js';
import { BRAND_DEFAULT_THEME_COLOR, CURRENT_THEME_VERSION } from './settings.js';

const router = express.Router();
const DASHBOARD_CACHE_TTL_SECONDS = 120;
const INITIAL_PAID_METHOD_ALLOWLIST = ['Cash', 'UPI', 'Card', 'Bank Transfer'];

async function findInvoiceByIdOrNumber(storeUserId, rawId, conn = null) {
  if (isValidId(rawId)) {
    return salesRepo.findInvoiceById(rawId, storeUserId, conn);
  }
  return salesRepo.findInvoiceByNumber(storeUserId, rawId, conn);
}

async function computeSaleBreakdown({
  items,
  discount = 0,
  discountType = 'flat',
  discountValue = 0,
  isInterState = false,
  shippingCharges = 0
}) {
  let grossAmount = 0;
  let totalTax = 0;
  let totalTaxable = 0;
  const calculatedItems = [];

  for (const item of items) {
    const qty = item.quantity !== undefined ? Number(item.quantity) : 1;
    const price = Number(item.price);
    if (!Number.isFinite(qty) || qty <= 0) {
      throw Object.assign(new Error('Item quantity must be greater than zero.'), { status: 400 });
    }
    if (!Number.isFinite(price) || price < 0) {
      throw Object.assign(new Error('Item price must be a non-negative number.'), { status: 400 });
    }
    const rawLineTotal = round2(price * qty);
    const itemDisc = Math.min(rawLineTotal, Math.max(0, round2(Number(item.discount) || 0)));
    const lineTotal = Math.max(0, round2(rawLineTotal - itemDisc));
    grossAmount += lineTotal;

    const gstRate = Number(item.gstRate) || 0;
    if (!Number.isFinite(gstRate) || gstRate < 0 || gstRate > 100) {
      throw Object.assign(new Error('Item GST rate must be between 0 and 100.'), { status: 400 });
    }
    const isInclusive = item.isTaxInclusive !== undefined
      ? Boolean(item.isTaxInclusive)
      : (item.taxType !== undefined ? item.taxType === 'inclusive' : true);

    let taxAmt = 0;
    let taxableAmt = lineTotal;
    if (isInclusive && gstRate > 0) {
      taxAmt = (lineTotal * gstRate) / (100 + gstRate);
      taxableAmt = lineTotal - taxAmt;
    } else {
      taxAmt = lineTotal * (gstRate / 100);
      taxableAmt = lineTotal;
    }

    totalTax += taxAmt;
    totalTaxable += taxableAmt;

    calculatedItems.push({
      id: item.id || '',
      variantId: item.variantId || '',
      variantTitle: item.variantTitle || '',
      name: item.name,
      category: String(item.category || '').trim(),
      itemCode: String(item.itemCode || item.sku || '').trim(),
      hsnCode: item.hsnCode || item.hsn || '',
      unit: item.unit || '',
      description: String(item.description || '').trim(),
      quantity: qty,
      price,
      originalPrice: item.originalPrice ? Number(item.originalPrice) : price,
      costPrice: Number(item.costPrice) || 0,
      gstRate,
      isTaxInclusive: isInclusive,
      taxAmount: round2(taxAmt),
      discount: itemDisc,
      total: lineTotal,
      trackingType: normalizeTrackingType(item.trackingType),
      unitIds: Array.isArray(item.unitIds)
        ? item.unitIds.map((u) => String(u || '').trim()).filter(Boolean)
        : [],
      unitSnapshots: Array.isArray(item.unitSnapshots)
        ? item.unitSnapshots.map((s) => ({
            unitId: String(s?.unitId || '').trim(),
            serialNumber: String(s?.serialNumber || '').trim(),
            imei2: String(s?.imei2 || '').trim(),
            srNo: String(s?.srNo || '').trim(),
            condition: s?.condition === 'used' ? 'used' : 'new',
            grade: String(s?.grade || '').trim(),
            warrantyMonths: Math.max(0, Math.floor(Number(s?.warrantyMonths) || 0)),
            warrantyEndDate: s?.warrantyEndDate || null,
            costPrice: Number(s?.costPrice) || 0
          }))
        : []
    });
  }

  let discountAmount = Math.max(0, Number(discount) || 0);
  const rawDiscountVal = Number(discountValue) || 0;
  if (discountType === 'percentage' && rawDiscountVal > 0 && grossAmount > 0) {
    discountAmount = round2((grossAmount * Math.min(100, rawDiscountVal)) / 100);
  }

  const taxableRatio = grossAmount > 0 && discountAmount > 0
    ? Math.max(0, (grossAmount - discountAmount) / grossAmount)
    : 1;

  const effectiveTaxable = Math.max(0, totalTaxable * taxableRatio);
  const effectiveTax = totalTax * taxableRatio;
  const shippingFee = Math.max(0, Number(shippingCharges) || 0);

  const subTotal = round2(effectiveTaxable);
  const taxTotal = round2(effectiveTax);
  const grandTotal = Math.max(0, round2(effectiveTaxable + effectiveTax + shippingFee));

  let cgst = 0;
  let sgst = 0;
  let igst = 0;
  if (isInterState) {
    igst = taxTotal;
  } else {
    cgst = round2(taxTotal / 2);
    sgst = round2(taxTotal / 2);
  }

  return {
    calculatedItems,
    subTotal,
    taxTotal,
    cgst,
    sgst,
    igst,
    discountAmount,
    discountType: discountType || 'flat',
    discountValue: discountType === 'percentage' ? rawDiscountVal : discountAmount,
    shippingFee,
    grandTotal
  };
}

export async function adjustStockForItems(items, userId, direction = -1, skipStockProductIds = new Set(), conn = null) {
  if (!Array.isArray(items) || items.length === 0) return;
  for (const item of items) {
    if (skipStockProductIds.has(String(item.id || '')) || (Array.isArray(item.unitIds) && item.unitIds.length > 0)) {
      continue;
    }
    const qty = (Number(item.quantity) || 0) * direction;
    if (item.id && isValidId(item.id) && qty !== 0) {
      await catalogRepo.adjustProductStockDelta(userId, item.id, item.variantId || null, qty, conn);
    }
  }
}

function normalizeServerCustomer(customer) {
  const src = customer && typeof customer === 'object' ? customer : {};
  const id = isRegisteredCustomerId(src.id) ? String(src.id).trim() : '';
  return {
    ...src,
    id,
    name: sanitizeCustomerName(src.name),
    phone: String(src.phone || '').trim(),
    email: String(src.email || '').trim(),
    gstin: String(src.gstin || '').trim(),
    pan: String(src.pan || '').trim(),
    address: String(src.address || '').trim()
  };
}

function resolveInitialPaymentMethod(paymentMode, paidPaymentMode) {
  const modeLower = String(paymentMode || 'Cash').toLowerCase();
  const isCreditMode = modeLower === 'udhaar' || modeLower === 'credit';
  if (!isCreditMode) return paymentMode || 'Cash';
  const cleanPaidMode = String(paidPaymentMode || '').trim();
  return INITIAL_PAID_METHOD_ALLOWLIST.includes(cleanPaidMode) ? cleanPaidMode : 'Cash';
}

async function resolveAuthorizedPaymentAccount(targetUserId, paymentAccountId, paymentAccountName, method, conn = null) {
  const expectedType = mapModeToBookChannel(method);
  const cleanId = String(paymentAccountId || '').trim();
  const cleanName = String(paymentAccountName || '').trim();
  if (!expectedType || expectedType === 'CASH') {
    return { accountId: '', accountName: '' };
  }
  if (cleanId && isValidId(cleanId)) {
    const acc = await cashBankRepo.findFinancialAccountById(cleanId, targetUserId, conn);
    if (acc && acc.accountType === expectedType) {
      return { accountId: String(acc.id), accountName: acc.name || cleanName };
    }
  }
  return { accountId: '', accountName: cleanName };
}

async function verifyAdminCreditOverride({ actorUser, storeUserId, customerId, body }) {
  const rawToken = String(body?.adminOverrideToken || '').trim();
  if (rawToken) {
    try {
      const decoded = jwt.verify(rawToken, getJwtSecret());
      if (
        decoded &&
        decoded.purpose === 'credit_limit_override' &&
        String(decoded.storeUserId) === String(storeUserId) &&
        (!decoded.customerId || String(decoded.customerId) === String(customerId || ''))
      ) {
        const approver = await usersRepo.findUserById(decoded.approvedById);
        if (
          approver &&
          approver.isActive &&
          approver.isVerified !== false &&
          STAFF_MANAGER_ROLES.includes(approver.role) &&
          String(getStoreUserId(approver)) === String(storeUserId)
        ) {
          return {
            approved: true,
            approvedByName: approver.name || approver.username || decoded.approvedByName || 'Admin'
          };
        }
      }
    } catch {
      // Invalid or expired override token
    }
  }

  if (body?.adminCreditOverride === true && actorUser && STAFF_MANAGER_ROLES.includes(actorUser.role)) {
    return {
      approved: true,
      approvedByName: actorUser.name || actorUser.username || 'Admin'
    };
  }
  return { approved: false, approvedByName: '' };
}

async function assertCustomerCreditLimitOrOverride({
  customerDoc,
  newDueAmount,
  previousInvoiceDueAmount = 0,
  storeUserId,
  actorUser = null,
  body = {}
}) {
  if (!customerDoc) {
    return { creditLimitOverride: false, creditLimitApprovedBy: '' };
  }
  const evaluation = evaluateCustomerCreditLimit({
    customer: customerDoc,
    newDueAmount,
    previousInvoiceDueAmount
  });
  if (!evaluation.exceeded) {
    return { creditLimitOverride: false, creditLimitApprovedBy: '' };
  }
  const verification = await verifyAdminCreditOverride({
    actorUser,
    storeUserId,
    customerId: String(customerDoc.id || ''),
    body
  });
  if (verification.approved) {
    return {
      creditLimitOverride: true,
      creditLimitApprovedBy: verification.approvedByName
    };
  }
  const err = new Error(
    `Credit limit exceeded for ${customerDoc.name || 'Customer'}: Previous balance ₹${evaluation.previousCredit} + Bill credit ₹${evaluation.newDueAmount} = ₹${evaluation.projectedCredit} exceeds limit ₹${evaluation.creditLimit}. Admin confirmation required.`
  );
  err.status = 409;
  err.payload = {
    code: 'CREDIT_LIMIT_EXCEEDED',
    requiresAdminOverride: true,
    canSelfOverride: Boolean(actorUser && STAFF_MANAGER_ROLES.includes(actorUser.role)),
    customerId: String(customerDoc.id || ''),
    customerName: customerDoc.name || '',
    ...evaluation
  };
  throw err;
}

export async function createFinalInvoiceForUser({ targetUserId, body, actorUser = null, skipCreditLimitCheck = false }) {
  const {
    items,
    customer,
    paymentMode = 'Cash',
    paidPaymentMode = '',
    paymentAccountId = '',
    paymentAccountName = '',
    discount = 0,
    discountType = 'flat',
    discountValue = 0,
    shippingCharges = 0,
    shippingDetails = '',
    shippingAddress = '',
    shippingStatus = '',
    deliveredTo = '',
    paymentTerm = '',
    dueDate: inputDueDate = null,
    recurringId = '',
    isInterState = false,
    notes = '',
    paidAmount: inputPaidAmount,
    paymentNote = '',
    date: inputDate,
    source = 'pos',
    printFormat = ''
  } = body;

  if (!items || !items.length) {
    throw new Error('Invoice must contain at least one item');
  }

  const breakdown = await computeSaleBreakdown({
    items,
    discount,
    discountType,
    discountValue,
    isInterState,
    shippingCharges
  });

  const modeLower = String(paymentMode || 'Cash').toLowerCase();
  const isCreditMode = modeLower === 'udhaar' || modeLower === 'credit';

  let paidAmount = breakdown.grandTotal;
  if (inputPaidAmount !== undefined && inputPaidAmount !== '' && !Number.isNaN(Number(inputPaidAmount))) {
    paidAmount = Math.max(0, Math.min(breakdown.grandTotal, round2(Number(inputPaidAmount))));
  } else if (isCreditMode) {
    paidAmount = 0;
  }

  const dueAmount = Math.max(0, round2(breakdown.grandTotal - paidAmount));
  const status = dueAmount === 0
    ? 'COMPLETED'
    : (paidAmount > 0 ? 'PAID_PARTIAL' : 'UNPAID');

  let resolvedCustomer = normalizeServerCustomer(customer);
  const canLookupCustomer = isRegisteredCustomerId(resolvedCustomer?.id) && isValidId(resolvedCustomer.id);
  const dbCust = canLookupCustomer ? await salesRepo.findCustomerById(resolvedCustomer.id, targetUserId) : null;

  let creditLimitAudit = { creditLimitOverride: false, creditLimitApprovedBy: '' };
  if (!skipCreditLimitCheck && dueAmount > 0 && dbCust) {
    creditLimitAudit = await assertCustomerCreditLimitOrOverride({
      customerDoc: dbCust,
      newDueAmount: dueAmount,
      previousInvoiceDueAmount: 0,
      storeUserId: targetUserId,
      actorUser,
      body
    });
  }

  const saleDate = inputDate
    ? new Date(String(inputDate).includes('T') ? inputDate : `${inputDate}T12:00:00`)
    : new Date();
  const validSaleDate = Number.isNaN(saleDate.getTime()) ? new Date() : saleDate;
  const computedDueDate = computeDueDate(validSaleDate, paymentTerm, inputDueDate);

  if (dbCust) {
    resolvedCustomer = {
      ...resolvedCustomer,
      email: resolvedCustomer.email || dbCust.email || '',
      gstin: (resolvedCustomer.gstin || dbCust.gstin || '').toUpperCase(),
      pan: (resolvedCustomer.pan || dbCust.pan || '').toUpperCase(),
      phone: resolvedCustomer.phone || dbCust.phone || '',
      address: resolvedCustomer.address || dbCust.address || ''
    };
  }

  const normalizedPrintFormat = ['a4', 'thermal'].includes(String(printFormat || '').toLowerCase())
    ? String(printFormat).toLowerCase()
    : '';

  const initialMethod = resolveInitialPaymentMethod(paymentMode, paidPaymentMode);

  return withTransaction(async (conn) => {
    await settingsRepo.ensureSettingsRow(targetUserId, {
      invoiceCounter: 1000,
      themeColor: BRAND_DEFAULT_THEME_COLOR,
      themeVersion: CURRENT_THEME_VERSION
    }, conn);

    const resolvedPayAccount = paidAmount > 0
      ? await resolveAuthorizedPaymentAccount(targetUserId, paymentAccountId, paymentAccountName, initialMethod, conn)
      : { accountId: '', accountName: '' };

    const initialPayments = paidAmount > 0
      ? [{
          method: initialMethod,
          amount: paidAmount,
          accountId: resolvedPayAccount.accountId,
          accountName: resolvedPayAccount.accountName,
          date: validSaleDate,
          note: paymentNote || (source === 'add_sale' ? 'Initial Payment' : '')
        }]
      : [];

    await allocateUnitsForSale({
      userId: targetUserId,
      items: breakdown.calculatedItems,
      invoiceId: '',
      invoiceNumber: '',
      saleDate: validSaleDate,
      customer: resolvedCustomer
    }, conn);

    const skipStockProductIds = new Set(
      breakdown.calculatedItems
        .filter((it) => it.trackingType && it.trackingType !== 'none' && it.id)
        .map((it) => String(it.id))
    );
    await adjustStockForItems(breakdown.calculatedItems, targetUserId, -1, skipStockProductIds, conn);

    let seqInfo = await settingsRepo.nextCounter(targetUserId, 'invoiceCounter');
    const cleanPrefix = seqInfo.prefix.endsWith('-') ? seqInfo.prefix : `${seqInfo.prefix}-`;
    let invoiceNumber = `${cleanPrefix}${seqInfo.counter}`;
    while (await salesRepo.findInvoiceByNumber(targetUserId, invoiceNumber, conn)) {
      seqInfo = await settingsRepo.nextCounter(targetUserId, 'invoiceCounter');
      invoiceNumber = `${cleanPrefix}${seqInfo.counter}`;
    }

    let newInvoice = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        newInvoice = await salesRepo.createInvoice({
          userId: targetUserId,
          invoiceNumber,
          source,
          printFormat: normalizedPrintFormat,
          recurringId: recurringId || '',
          date: validSaleDate,
          dueDate: computedDueDate,
          customer: resolvedCustomer,
          items: breakdown.calculatedItems,
          subTotal: breakdown.subTotal,
          taxTotal: breakdown.taxTotal,
          cgst: breakdown.cgst,
          sgst: breakdown.sgst,
          igst: breakdown.igst,
          discountType: breakdown.discountType,
          discountValue: breakdown.discountValue,
          discount: breakdown.discountAmount,
          shippingCharges: breakdown.shippingFee,
          shippingDetails: shippingDetails || '',
          shippingAddress: shippingAddress || '',
          shippingStatus: shippingStatus || '',
          deliveredTo: deliveredTo || '',
          paymentTerm: paymentTerm || '',
          grandTotal: breakdown.grandTotal,
          paymentMode: paymentMode || 'Cash',
          paidAmount,
          dueAmount,
          creditLimitOverride: creditLimitAudit.creditLimitOverride,
          creditLimitApprovedBy: creditLimitAudit.creditLimitApprovedBy,
          payments: initialPayments,
          status,
          notes: notes || ''
        }, conn);
        break;
      } catch (createErr) {
        if (isDuplicateKeyError(createErr) && attempt < 4) {
          seqInfo = await settingsRepo.nextCounter(targetUserId, 'invoiceCounter');
          invoiceNumber = `${cleanPrefix}${seqInfo.counter}`;
        } else {
          throw createErr;
        }
      }
    }

    if (newInvoice && breakdown.calculatedItems.some((it) => Array.isArray(it.unitIds) && it.unitIds.length > 0)) {
      await stampInvoiceRefOnSoldUnits({
        userId: targetUserId,
        items: breakdown.calculatedItems,
        invoiceId: newInvoice.id,
        invoiceNumber: newInvoice.invoiceNumber
      }, conn);
    }

    if (dueAmount > 0 && canLookupCustomer) {
      const cust = await salesRepo.adjustCustomerBalance(resolvedCustomer.id, targetUserId, dueAmount, validSaleDate, conn);
      if (cust) {
        await salesRepo.createKhataEntry({
          userId: targetUserId,
          customerId: cust.id,
          customerName: cust.name || '',
          date: validSaleDate,
          type: 'DEBIT',
          amount: dueAmount,
          referenceInvoice: newInvoice.invoiceNumber,
          note: source === 'add_sale'
            ? (paidAmount > 0 ? `Sales Invoice Due (Paid ₹${paidAmount})` : 'Sales Invoice Credit')
            : (source === 'import' ? 'Imported Sale Credit' : 'POS Checkout Bill Credit')
        }, conn);
      }
    }

    return newInvoice;
  });
}

// --- Invoices ---

router.get('/api/invoices', authenticateToken, requireRole(...ALL_ROLES), async (req, res) => {
  try {
    const invoices = await salesRepo.listInvoicesByUser(getStoreUserId(req.user), { orderBy: 'created' });
    res.json({ success: true, count: invoices.length, invoices });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.get('/api/invoices/aging', authenticateToken, requireRole(...ALL_ROLES), async (req, res) => {
  try {
    const invoices = await salesRepo.listInvoicesByUser(getStoreUserId(req.user), { orderBy: 'date' });
    const summary = computeAgingSummary(invoices, new Date());
    res.json({ success: true, summary });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.get('/api/invoices/:id', authenticateToken, requireRole(...ALL_ROLES), async (req, res) => {
  try {
    const invoice = await findInvoiceByIdOrNumber(getStoreUserId(req.user), req.params.id);
    if (!invoice) {
      return res.status(404).json({ success: false, message: 'Invoice not found or access denied' });
    }
    res.json({ success: true, invoice });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/invoices', authenticateToken, requireRole(...BILLING_WRITE_ROLES), async (req, res) => {
  try {
    if (!req.body?.items || !req.body.items.length) {
      return res.status(400).json({ success: false, message: 'Invoice must contain at least one item' });
    }
    const targetUserId = getStoreUserId(req.user);
    const newInvoice = await createFinalInvoiceForUser({ targetUserId, body: req.body, actorUser: req.user });
    res.status(201).json({ success: true, invoice: newInvoice });
  } catch (err) {
    res.status(err.status || 500).json({ success: false, message: err.message, ...(err.payload || {}) });
  }
});

router.put('/api/invoices/:id', authenticateToken, requireRole(...BILLING_WRITE_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const existingInvoice = await findInvoiceByIdOrNumber(storeUserId, req.params.id);
    if (!existingInvoice) {
      return res.status(404).json({ success: false, message: 'Invoice not found or access denied' });
    }

    const ownerUserId = existingInvoice.userId;
    const {
      customer, items, paymentMode, paidPaymentMode, discount, discountType, discountValue,
      shippingCharges, shippingDetails, shippingAddress, shippingStatus, deliveredTo, paymentTerm,
      dueDate: inputDueDate, isInterState, notes, status, paidAmount: inputPaidAmount,
      paymentNote, paymentAccountId, paymentAccountName, date: inputDate, printFormat
    } = req.body;

    let calculatedItems = existingInvoice.items;
    let subTotal = existingInvoice.subTotal;
    let taxTotal = existingInvoice.taxTotal;
    let cgst = existingInvoice.cgst;
    let sgst = existingInvoice.sgst;
    let igst = existingInvoice.igst;
    let grandTotal = existingInvoice.grandTotal;
    let discountAmount = discount !== undefined ? Math.max(0, Number(discount) || 0) : (existingInvoice.discount || 0);
    let finalDiscountType = discountType || existingInvoice.discountType || 'flat';
    let finalDiscountValue = discountValue !== undefined ? Number(discountValue) : (existingInvoice.discountValue || discountAmount);
    let shippingFee = shippingCharges !== undefined ? Math.max(0, Number(shippingCharges) || 0) : (existingInvoice.shippingCharges || 0);

    let computedUpdateBreakdown = null;
    let previewGrandTotal = grandTotal;
    if (items && Array.isArray(items) && items.length > 0) {
      computedUpdateBreakdown = await computeSaleBreakdown({
        items,
        discount: discountAmount,
        discountType: finalDiscountType,
        discountValue: finalDiscountValue,
        isInterState: isInterState !== undefined ? Boolean(isInterState) : (existingInvoice.igst > 0),
        shippingCharges: shippingFee
      });
      previewGrandTotal = computedUpdateBreakdown.grandTotal;
    } else if (discount !== undefined || shippingCharges !== undefined) {
      const baseNet = Math.max(0, (existingInvoice.subTotal || 0) + (existingInvoice.taxTotal || 0));
      previewGrandTotal = Math.max(0, round2(baseNet + shippingFee));
      if (discount !== undefined && discount !== existingInvoice.discount) {
        const grossAmount = (existingInvoice.subTotal || 0) + (existingInvoice.discount || 0);
        const taxableRatio = grossAmount > 0 ? Math.max(0, (grossAmount - discountAmount) / grossAmount) : 1;
        const effectiveTax = existingInvoice.taxTotal * taxableRatio;
        previewGrandTotal = Math.max(0, round2((grossAmount - discountAmount) + effectiveTax + shippingFee));
      }
    }

    const oldPaymentMode = existingInvoice.paymentMode;
    const newPaymentMode = paymentMode || existingInvoice.paymentMode;
    const oldCustomerId = existingInvoice.customer?.id;
    const newCustomerObj = normalizeServerCustomer(customer || existingInvoice.customer);
    const newCustomerId = newCustomerObj?.id;
    const hadPreviousDue = (existingInvoice.dueAmount || 0) > 0 || oldPaymentMode === 'Udhaar' || oldPaymentMode === 'Credit';
    const oldRollback = hadPreviousDue
      ? (existingInvoice.dueAmount !== undefined && existingInvoice.dueAmount !== null
          ? Number(existingInvoice.dueAmount)
          : Number(existingInvoice.grandTotal))
      : 0;

    const previewIsCreditMode = newPaymentMode === 'Udhaar' || newPaymentMode === 'Credit';
    let previewPaidAmount = previewGrandTotal;
    if (inputPaidAmount !== undefined && inputPaidAmount !== '' && !Number.isNaN(Number(inputPaidAmount))) {
      previewPaidAmount = Math.max(0, Math.min(previewGrandTotal, round2(Number(inputPaidAmount))));
    } else if (previewIsCreditMode) {
      previewPaidAmount = 0;
    }
    const previewDueAmount = Math.max(0, round2(previewGrandTotal - previewPaidAmount));

    let creditLimitAudit = { creditLimitOverride: false, creditLimitApprovedBy: '' };
    if (previewDueAmount > 0 && isRegisteredCustomerId(newCustomerId) && isValidId(newCustomerId)) {
      const dbTargetCust = await salesRepo.findCustomerById(newCustomerId, ownerUserId);
      if (dbTargetCust) {
        const sameRegisteredCustomer =
          isRegisteredCustomerId(oldCustomerId) && String(oldCustomerId) === String(newCustomerId);
        creditLimitAudit = await assertCustomerCreditLimitOrOverride({
          customerDoc: dbTargetCust,
          newDueAmount: previewDueAmount,
          previousInvoiceDueAmount: sameRegisteredCustomer ? oldRollback : 0,
          storeUserId: ownerUserId,
          actorUser: req.user,
          body: req.body
        });
      }
    }

    const updatedInvoice = await withTransaction(async (conn) => {
      if (computedUpdateBreakdown) {
        const oldTrackedIds = new Set(
          (existingInvoice.items || [])
            .filter((it) => (it.trackingType && it.trackingType !== 'none') || (Array.isArray(it.unitIds) && it.unitIds.length > 0))
            .map((it) => String(it.id || ''))
            .filter(Boolean)
        );
        await releaseUnitsFromSale({
          userId: ownerUserId,
          items: existingInvoice.items,
          invoiceId: existingInvoice.id,
          invoiceNumber: existingInvoice.invoiceNumber,
          reason: 'INVOICE_EDITED'
        }, conn);
        await adjustStockForItems(existingInvoice.items, ownerUserId, 1, oldTrackedIds, conn);

        const breakdown = computedUpdateBreakdown;
        calculatedItems = breakdown.calculatedItems;
        await allocateUnitsForSale({
          userId: ownerUserId,
          items: calculatedItems,
          invoiceId: existingInvoice.id,
          invoiceNumber: existingInvoice.invoiceNumber,
          saleDate: inputDate ? new Date(String(inputDate).includes('T') ? inputDate : `${inputDate}T12:00:00`) : existingInvoice.date,
          customer: customer || existingInvoice.customer
        }, conn);
        const newTrackedIds = new Set(
          calculatedItems
            .filter((it) => it.trackingType && it.trackingType !== 'none' && it.id)
            .map((it) => String(it.id))
        );
        await adjustStockForItems(calculatedItems, ownerUserId, -1, newTrackedIds, conn);

        subTotal = breakdown.subTotal;
        taxTotal = breakdown.taxTotal;
        cgst = breakdown.cgst;
        sgst = breakdown.sgst;
        igst = breakdown.igst;
        discountAmount = breakdown.discountAmount;
        finalDiscountType = breakdown.discountType;
        finalDiscountValue = breakdown.discountValue;
        shippingFee = breakdown.shippingFee;
        grandTotal = breakdown.grandTotal;
      } else if (discount !== undefined || shippingCharges !== undefined) {
        const baseNet = Math.max(0, (existingInvoice.subTotal || 0) + (existingInvoice.taxTotal || 0));
        grandTotal = Math.max(0, round2(baseNet + shippingFee));
        if (discount !== undefined && discount !== existingInvoice.discount) {
          const grossAmount = (existingInvoice.subTotal || 0) + (existingInvoice.discount || 0);
          const taxableRatio = grossAmount > 0 ? Math.max(0, (grossAmount - discountAmount) / grossAmount) : 1;
          const effectiveTax = existingInvoice.taxTotal * taxableRatio;
          grandTotal = Math.max(0, round2((grossAmount - discountAmount) + effectiveTax + shippingFee));
          const isInter = isInterState !== undefined ? Boolean(isInterState) : (existingInvoice.igst > 0);
          if (isInter) {
            igst = round2(effectiveTax);
            cgst = 0;
            sgst = 0;
          } else {
            cgst = round2(effectiveTax / 2);
            sgst = round2(effectiveTax / 2);
            igst = 0;
          }
        }
      }

      if (hadPreviousDue && isRegisteredCustomerId(oldCustomerId) && isValidId(oldCustomerId)) {
        if (oldRollback > 0) {
          await salesRepo.adjustCustomerBalance(oldCustomerId, ownerUserId, -oldRollback, new Date(), conn);
        }
        await salesRepo.deleteKhataEntriesByReference(ownerUserId, existingInvoice.invoiceNumber, oldCustomerId, conn);
      }

      const isCreditMode = newPaymentMode === 'Udhaar' || newPaymentMode === 'Credit';
      let paidAmount = grandTotal;
      if (inputPaidAmount !== undefined && inputPaidAmount !== '' && !Number.isNaN(Number(inputPaidAmount))) {
        paidAmount = Math.max(0, Math.min(grandTotal, round2(Number(inputPaidAmount))));
      } else if (isCreditMode) {
        paidAmount = 0;
      }
      const dueAmount = Math.max(0, round2(grandTotal - paidAmount));
      const finalStatus = status || (dueAmount === 0 ? 'COMPLETED' : (paidAmount > 0 ? 'PAID_PARTIAL' : 'UNPAID'));

      if (dueAmount > 0 && isRegisteredCustomerId(newCustomerId) && isValidId(newCustomerId)) {
        const updatedCust = await salesRepo.adjustCustomerBalance(newCustomerId, ownerUserId, dueAmount, new Date(), conn);
        if (updatedCust) {
          await salesRepo.createKhataEntry({
            userId: ownerUserId,
            customerId: updatedCust.id,
            customerName: updatedCust.name || '',
            date: inputDate ? new Date(inputDate) : new Date(),
            type: 'DEBIT',
            amount: dueAmount,
            referenceInvoice: existingInvoice.invoiceNumber,
            note: 'Updated Invoice Bill Credit'
          }, conn);
        }
      }

      let finalCustomer = newCustomerObj;
      if (isRegisteredCustomerId(finalCustomer?.id) && isValidId(finalCustomer.id)) {
        const dbCust = await salesRepo.findCustomerById(finalCustomer.id, ownerUserId, conn);
        if (dbCust) {
          finalCustomer = {
            ...finalCustomer,
            email: finalCustomer.email || dbCust.email || '',
            gstin: (finalCustomer.gstin || dbCust.gstin || '').toUpperCase()
          };
        }
      }

      const patch = {
        customer: finalCustomer,
        items: calculatedItems,
        subTotal,
        taxTotal,
        cgst,
        sgst,
        igst,
        discountType: finalDiscountType,
        discountValue: finalDiscountValue,
        discount: discountAmount,
        shippingCharges: shippingFee,
        grandTotal,
        paymentMode: newPaymentMode,
        paidAmount,
        dueAmount,
        status: finalStatus
      };
      if (shippingDetails !== undefined) patch.shippingDetails = shippingDetails;
      if (shippingAddress !== undefined) patch.shippingAddress = shippingAddress;
      if (shippingStatus !== undefined) patch.shippingStatus = shippingStatus;
      if (deliveredTo !== undefined) patch.deliveredTo = deliveredTo;
      if (paymentTerm !== undefined) patch.paymentTerm = paymentTerm;
      if (creditLimitAudit.creditLimitOverride) {
        patch.creditLimitOverride = true;
        patch.creditLimitApprovedBy = creditLimitAudit.creditLimitApprovedBy;
      } else if (dueAmount === 0) {
        patch.creditLimitOverride = false;
        patch.creditLimitApprovedBy = '';
      }

      if (
        (!Array.isArray(existingInvoice.payments) || existingInvoice.payments.length <= 1) &&
        (inputPaidAmount !== undefined || paymentMode !== undefined || paidPaymentMode !== undefined || paymentNote !== undefined || paymentAccountId !== undefined || paymentAccountName !== undefined)
      ) {
        if (paidAmount > 0) {
          const prevFirst = existingInvoice.payments?.[0] || {};
          const fallbackPrevMethod =
            prevFirst.method && !['udhaar', 'credit'].includes(String(prevFirst.method).toLowerCase())
              ? prevFirst.method
              : resolveInitialPaymentMethod(newPaymentMode, paidPaymentMode);
          const nextMethod = (paidPaymentMode !== undefined || paymentMode !== undefined)
            ? resolveInitialPaymentMethod(newPaymentMode, paidPaymentMode)
            : fallbackPrevMethod;
          const nextAcc = (paymentAccountId !== undefined || paymentAccountName !== undefined)
            ? await resolveAuthorizedPaymentAccount(ownerUserId, paymentAccountId, paymentAccountName, nextMethod, conn)
            : (prevFirst.accountId || prevFirst.accountName
                ? await resolveAuthorizedPaymentAccount(ownerUserId, prevFirst.accountId, prevFirst.accountName, nextMethod, conn)
                : { accountId: '', accountName: '' });
          patch.payments = [{
            method: nextMethod,
            amount: paidAmount,
            accountId: nextAcc.accountId,
            accountName: nextAcc.accountName,
            date: prevFirst.date || existingInvoice.date || new Date(),
            note: paymentNote !== undefined ? paymentNote : (prevFirst.note || ''),
            utr: prevFirst.utr || ''
          }];
        } else {
          patch.payments = [];
        }
      }

      if (notes !== undefined) patch.notes = notes;
      if (printFormat !== undefined && ['a4', 'thermal', ''].includes(String(printFormat || '').toLowerCase())) {
        patch.printFormat = String(printFormat || '').toLowerCase();
      }
      const nextDate = inputDate
        ? new Date(String(inputDate).includes('T') ? inputDate : `${inputDate}T12:00:00`)
        : existingInvoice.date;
      if (inputDate) patch.date = nextDate;
      if (inputDueDate !== undefined || paymentTerm !== undefined || inputDate !== undefined) {
        patch.dueDate = computeDueDate(
          nextDate,
          paymentTerm !== undefined ? paymentTerm : existingInvoice.paymentTerm,
          inputDueDate !== undefined ? inputDueDate : existingInvoice.dueDate
        );
      }

      return salesRepo.updateInvoice(existingInvoice.id, ownerUserId, patch, conn);
    });

    res.json({ success: true, invoice: updatedInvoice, message: 'Invoice updated successfully' });
  } catch (err) {
    res.status(err.status || 500).json({ success: false, message: err.message, ...(err.payload || {}) });
  }
});

router.post('/api/invoices/:id/payment', authenticateToken, requireRole(...ALL_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const invoice = await findInvoiceByIdOrNumber(storeUserId, req.params.id);
    if (!invoice) {
      return res.status(404).json({ success: false, message: 'Invoice not found or access denied' });
    }
    const amount = Number(req.body.amount);
    const method = req.body.method || 'Cash';
    const note = req.body.note || 'Invoice Payment Collected';
    const payDate = req.body.date ? new Date(req.body.date) : new Date();
    const utr = req.body.utr || '';
    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ success: false, message: 'Valid positive payment amount is required' });
    }
    const resolvedAcc = await resolveAuthorizedPaymentAccount(
      storeUserId,
      req.body.paymentAccountId || req.body.accountId || '',
      req.body.paymentAccountName || req.body.accountName || '',
      method
    );
    const { invoice: updated, appliedAmount } = await applyInvoicePaymentRecord({
      invoice,
      amount,
      method,
      accountId: resolvedAcc.accountId,
      accountName: resolvedAcc.accountName,
      note,
      payDate,
      utr
    });
    res.json({ success: true, invoice: updated, message: `Payment of ₹${appliedAmount} recorded.` });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.delete('/api/invoices/:id', authenticateToken, requireRole(...MANAGEMENT_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const invoice = await findInvoiceByIdOrNumber(storeUserId, req.params.id);
    if (!invoice) {
      return res.status(404).json({ success: false, message: 'Invoice not found or access denied' });
    }
    const ownerUserId = invoice.userId;

    await withTransaction(async (conn) => {
      const delTrackedIds = new Set(
        (invoice.items || [])
          .filter((it) => (it.trackingType && it.trackingType !== 'none') || (Array.isArray(it.unitIds) && it.unitIds.length > 0))
          .map((it) => String(it.id || ''))
          .filter(Boolean)
      );
      await releaseUnitsFromSale({
        userId: ownerUserId,
        items: invoice.items,
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        reason: 'INVOICE_DELETED'
      }, conn);
      await adjustStockForItems(invoice.items, ownerUserId, 1, delTrackedIds, conn);

      const hadDue = (invoice.dueAmount || 0) > 0 || invoice.paymentMode === 'Udhaar' || invoice.paymentMode === 'Credit';
      if (hadDue && isRegisteredCustomerId(invoice.customer?.id) && isValidId(invoice.customer.id)) {
        const rollbackAmount = invoice.dueAmount !== undefined && invoice.dueAmount !== null ? invoice.dueAmount : invoice.grandTotal;
        if (rollbackAmount > 0) {
          await salesRepo.adjustCustomerBalance(invoice.customer.id, ownerUserId, -rollbackAmount, new Date(), conn);
        }
        await salesRepo.deleteKhataEntriesByReference(ownerUserId, invoice.invoiceNumber, invoice.customer.id, conn);
      }
      await salesRepo.deleteInvoiceById(invoice.id, ownerUserId, conn);
    });

    res.json({ success: true, message: `Invoice ${invoice.invoiceNumber} deleted successfully` });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// --- Sell Returns ---

router.get('/api/sell-returns', authenticateToken, requireRole(...ALL_ROLES), async (req, res) => {
  try {
    const returns = await salesRepo.listSellReturnsByUser(getStoreUserId(req.user), { orderBy: 'created' });
    res.json({ success: true, count: returns.length, returns });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/sell-returns', authenticateToken, requireRole(...ALL_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const {
      originalInvoiceId = '', originalInvoiceNumber = '', invoiceDate: inputInvoiceDate,
      customer, items, refundMode = 'Cash', adjustKhata = false, isInterState = false,
      reason = '', notes = '', date: inputDate
    } = req.body;

    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, message: 'Return must include at least one item' });
    }
    const validItems = items.filter((it) => Number(it.quantity) > 0);
    if (validItems.length === 0) {
      return res.status(400).json({ success: false, message: 'Return quantities must be greater than zero' });
    }

    let subtotalGross = 0;
    let totalItemDiscount = 0;
    let totalTaxable = 0;
    let totalTax = 0;
    const calculatedItems = [];

    for (const item of validItems) {
      const qty = Number(item.quantity) || 1;
      const rate = Math.max(0, Number(item.price) || 0);
      const rawLineGross = rate * qty;
      const itemDisc = Math.min(rawLineGross, Math.max(0, Number(item.discount) || 0));
      const netLine = Math.max(0, rawLineGross - itemDisc);
      const gstRate = Math.max(0, Number(item.gstRate) || 0);
      const isInc = Boolean(item.isTaxInclusive);

      let taxAmt = 0;
      let taxableAmt = netLine;
      let lineReturnTotal = netLine;
      if (gstRate > 0) {
        if (isInc) {
          taxAmt = (netLine * gstRate) / (100 + gstRate);
          taxableAmt = netLine - taxAmt;
          lineReturnTotal = netLine;
        } else {
          taxAmt = netLine * (gstRate / 100);
          taxableAmt = netLine;
          lineReturnTotal = netLine + taxAmt;
        }
      }
      subtotalGross += rawLineGross;
      totalItemDiscount += itemDisc;
      totalTaxable += taxableAmt;
      totalTax += taxAmt;

      calculatedItems.push({
        id: item.id || '',
        variantId: item.variantId || '',
        variantTitle: item.variantTitle || '',
        name: item.name,
        hsnCode: item.hsnCode || '',
        soldQty: Number(item.soldQty) || 0,
        previousReturn: Number(item.previousReturn) || 0,
        quantity: qty,
        price: rate,
        discount: round2(itemDisc),
        costPrice: Number(item.costPrice) || 0,
        gstRate,
        isTaxInclusive: isInc,
        taxAmount: round2(taxAmt),
        total: round2(lineReturnTotal),
        unitIds: Array.isArray(item.unitIds)
          ? item.unitIds.map((id) => String(id || '').trim()).filter(Boolean)
          : [],
        unitSnapshots: Array.isArray(item.unitSnapshots) ? item.unitSnapshots : []
      });
    }

    const taxTotal = round2(totalTax);
    const subTotal = round2(totalTaxable);
    const grandTotal = round2(totalTaxable + totalTax);
    const cgst = isInterState ? 0 : round2(taxTotal / 2);
    const sgst = isInterState ? 0 : round2(taxTotal / 2);
    const igst = isInterState ? taxTotal : 0;

    const retDate = inputDate
      ? new Date(String(inputDate).includes('T') ? inputDate : `${inputDate}T12:00:00`)
      : new Date();
    const validRetDate = Number.isNaN(retDate.getTime()) ? new Date() : retDate;

    let validInvoiceDate = null;
    if (inputInvoiceDate) {
      const parsedInvD = new Date(String(inputInvoiceDate).includes('T') ? inputInvoiceDate : `${inputInvoiceDate}T12:00:00`);
      if (!Number.isNaN(parsedInvD.getTime())) validInvoiceDate = parsedInvD;
    }

    const newReturn = await withTransaction(async (conn) => {
      const cntRow = await queryOne('SELECT COUNT(*) AS cnt FROM sell_returns WHERE user_id = ?', [String(storeUserId)], conn);
      let seq = (Number(cntRow?.cnt) || 0) + 1;
      let returnNumber = `SR-${String(seq).padStart(5, '0')}`;
      while (await queryOne('SELECT 1 AS hit FROM sell_returns WHERE user_id = ? AND return_number = ? LIMIT 1', [String(storeUserId), returnNumber], conn)) {
        seq++;
        returnNumber = `SR-${String(seq).padStart(5, '0')}`;
      }

      const sellRetTrackedIds = new Set(
        calculatedItems
          .filter((it) => Array.isArray(it.unitIds) && it.unitIds.length > 0 && it.id)
          .map((it) => String(it.id))
      );
      if (sellRetTrackedIds.size > 0) {
        await restockUnitsFromSellReturn({
          userId: storeUserId,
          items: calculatedItems,
          returnId: '',
          returnNumber,
          returnDate: validRetDate
        }, conn);
      }
      await adjustStockForItems(calculatedItems, storeUserId, 1, sellRetTrackedIds, conn);

      let targetCustomer = normalizeServerCustomer(customer);
      if (originalInvoiceId || originalInvoiceNumber) {
        const origInv = originalInvoiceId && isValidId(originalInvoiceId)
          ? await salesRepo.findInvoiceById(originalInvoiceId, storeUserId, conn)
          : await salesRepo.findInvoiceByNumber(storeUserId, originalInvoiceNumber, conn);
        if (origInv) {
          if (!customer && origInv.customer) targetCustomer = normalizeServerCustomer(origInv.customer);
          if (!validInvoiceDate && origInv.date) validInvoiceDate = origInv.date;
          const nextReturned = round2((Number(origInv.returnedAmount) || 0) + grandTotal);
          await salesRepo.updateInvoice(origInv.id, storeUserId, {
            returnedAmount: nextReturned,
            returnStatus: nextReturned >= origInv.grandTotal ? 'FULL_RETURN' : 'PARTIAL_RETURN'
          }, conn);
        }
      }

      const shouldAdjustKhata = Boolean(
        (refundMode === 'Adjust Khata' || (refundMode === 'Credit Note' && adjustKhata)) &&
        isRegisteredCustomerId(targetCustomer?.id) &&
        isValidId(targetCustomer.id)
      );

      const created = await salesRepo.createSellReturn({
        userId: storeUserId,
        returnNumber,
        date: validRetDate,
        invoiceDate: validInvoiceDate,
        originalInvoiceId: originalInvoiceId || '',
        originalInvoiceNumber: originalInvoiceNumber || '',
        customer: targetCustomer,
        items: calculatedItems,
        subtotalGross: round2(subtotalGross),
        discount: round2(totalItemDiscount),
        subTotal,
        taxTotal,
        cgst,
        sgst,
        igst,
        isInterState: Boolean(isInterState),
        grandTotal,
        refundMode,
        adjustKhata: shouldAdjustKhata,
        reason,
        notes
      }, conn);

      if (shouldAdjustKhata) {
        const updatedCust = await salesRepo.adjustCustomerBalance(targetCustomer.id, storeUserId, -grandTotal, validRetDate, conn);
        if (updatedCust) {
          await salesRepo.createKhataEntry({
            userId: storeUserId,
            customerId: updatedCust.id,
            customerName: updatedCust.name || '',
            date: validRetDate,
            type: 'CREDIT',
            amount: grandTotal,
            referenceInvoice: returnNumber,
            note: originalInvoiceNumber ? `Sales Return (${originalInvoiceNumber})` : 'Sales Return Credit Note'
          }, conn);
        }
      }
      return created;
    });

    res.status(201).json({ success: true, sellReturn: newReturn });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.delete('/api/sell-returns/:id', authenticateToken, requireRole(...MANAGEMENT_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const ret = await salesRepo.findSellReturnById(req.params.id, storeUserId);
    if (!ret) {
      return res.status(404).json({ success: false, message: 'Sell return record not found' });
    }

    await withTransaction(async (conn) => {
      const revTrackedIds = new Set(
        (ret.items || [])
          .filter((it) => Array.isArray(it.unitIds) && it.unitIds.length > 0 && it.id)
          .map((it) => String(it.id))
      );
      if (revTrackedIds.size > 0) {
        await revertUnitsFromSellReturn({
          userId: storeUserId,
          items: ret.items,
          returnId: String(ret.id),
          returnNumber: ret.returnNumber,
          originalInvoiceId: ret.originalInvoiceId || '',
          originalInvoiceNumber: ret.originalInvoiceNumber || ''
        }, conn);
      }
      await adjustStockForItems(ret.items, storeUserId, -1, revTrackedIds, conn);

      if (ret.originalInvoiceId || ret.originalInvoiceNumber) {
        const origInv = ret.originalInvoiceId && isValidId(ret.originalInvoiceId)
          ? await salesRepo.findInvoiceById(ret.originalInvoiceId, storeUserId, conn)
          : await salesRepo.findInvoiceByNumber(storeUserId, ret.originalInvoiceNumber, conn);
        if (origInv) {
          const nextReturned = Math.max(0, round2((Number(origInv.returnedAmount) || 0) - ret.grandTotal));
          await salesRepo.updateInvoice(origInv.id, storeUserId, {
            returnedAmount: nextReturned,
            returnStatus: nextReturned === 0 ? '' : (nextReturned >= origInv.grandTotal ? 'FULL_RETURN' : 'PARTIAL_RETURN')
          }, conn);
        }
      }

      if ((ret.adjustKhata || ret.refundMode === 'Adjust Khata') && isRegisteredCustomerId(ret.customer?.id) && isValidId(ret.customer.id)) {
        await salesRepo.adjustCustomerBalance(ret.customer.id, storeUserId, ret.grandTotal, new Date(), conn);
        await salesRepo.deleteKhataEntriesByReference(storeUserId, ret.returnNumber, ret.customer.id, conn);
      }

      await salesRepo.deleteSellReturnById(ret.id, storeUserId, conn);
    });

    res.json({ success: true, message: `Sell Return ${ret.returnNumber} deleted` });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// --- Customers & Khata ---

const validateCustomerPayload = (body) => {
  const cleanName = String(body?.name ?? '').trim();
  const cleanPhone = String(body?.phone ?? '').trim();
  const cleanEmail = String(body?.email ?? '').trim().toLowerCase();
  const cleanGstin = String(body?.gstin ?? '').trim().toUpperCase();
  const cleanAddress = String(body?.address ?? '').trim();

  if (!cleanName || !cleanPhone) {
    return { ok: false, message: 'Name and Phone number are required' };
  }
  if (cleanName.length > 120) {
    return { ok: false, message: 'Customer name cannot exceed 120 characters' };
  }
  if (cleanPhone.length > 25 || !/^[\d+\s\-().]{6,25}$/.test(cleanPhone)) {
    return { ok: false, message: 'Please provide a valid phone number' };
  }
  if (cleanEmail && (cleanEmail.length > 120 || !isValidEmail(cleanEmail))) {
    return { ok: false, message: 'Please provide a valid email address' };
  }
  if (cleanGstin.length > 20) {
    return { ok: false, message: 'GSTIN cannot exceed 20 characters' };
  }
  if (cleanAddress.length > 300) {
    return { ok: false, message: 'Address cannot exceed 300 characters' };
  }
  let cleanCreditLimit = 0;
  const rawLimit = body?.creditLimit;
  if (rawLimit !== undefined && rawLimit !== null && rawLimit !== '') {
    const parsedLimit = Number(rawLimit);
    if (!Number.isFinite(parsedLimit) || parsedLimit < 0) {
      return { ok: false, message: 'Credit limit must be a non-negative number' };
    }
    cleanCreditLimit = round2(parsedLimit);
  }
  return { ok: true, cleanName, cleanPhone, cleanEmail, cleanGstin, cleanAddress, creditLimit: cleanCreditLimit };
};

router.get('/api/customers', authenticateToken, requireRole(...ALL_ROLES), async (req, res) => {
  try {
    const customers = await salesRepo.listCustomersByUser(getStoreUserId(req.user));
    res.json({ success: true, count: customers.length, customers });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/customers', authenticateToken, requireRole(...ALL_ROLES), async (req, res) => {
  try {
    const validated = validateCustomerPayload(req.body);
    if (!validated.ok) return res.status(400).json({ success: false, message: validated.message });
    const { openingBalance, balance, date } = req.body;
    const rawBal = openingBalance ?? balance;
    if (rawBal !== undefined && rawBal !== '' && (!Number.isFinite(Number(rawBal)) || Number(rawBal) < 0)) {
      return res.status(400).json({ success: false, message: 'Opening balance must be a non-negative number' });
    }
    const targetUserId = getStoreUserId(req.user);
    const initialBalance = rawBal !== undefined && rawBal !== '' ? Number(rawBal) : 0;
    const entryDate = parseDateOrNow(date);

    const newCustomer = await withTransaction(async (conn) => {
      const created = await salesRepo.createCustomer({
        userId: targetUserId,
        name: validated.cleanName,
        phone: validated.cleanPhone,
        email: validated.cleanEmail,
        gstin: validated.cleanGstin,
        address: validated.cleanAddress,
        balance: initialBalance,
        creditLimit: validated.creditLimit,
        lastTransactionDate: entryDate
      }, conn);
      if (initialBalance > 0) {
        await salesRepo.createKhataEntry({
          userId: targetUserId,
          customerId: created.id,
          customerName: created.name || '',
          date: entryDate,
          type: 'DEBIT',
          amount: initialBalance,
          referenceInvoice: '',
          note: 'Opening Udhaar / Purana Baki'
        }, conn);
      }
      return created;
    });

    res.status(201).json({ success: true, customer: newCustomer });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.get('/api/customers/:id/khata', authenticateToken, requireRole(...ALL_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const [customer, history] = await Promise.all([
      salesRepo.findCustomerById(req.params.id, storeUserId),
      salesRepo.listKhataEntriesByCustomer(storeUserId, req.params.id)
    ]);
    if (!customer) {
      return res.status(404).json({ success: false, message: 'Customer not found or access denied' });
    }
    res.json({ success: true, customer, history, entries: history });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.get('/api/khata-entries', authenticateToken, requireRole(...RECONCILIATION_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const [rawEntries, customers] = await Promise.all([
      salesRepo.listKhataEntriesByUser(storeUserId, { type: 'CREDIT' }),
      salesRepo.listCustomersByUser(storeUserId)
    ]);
    const custNameById = new Map(customers.map((c) => [String(c.id), c.name || '']));
    const entries = rawEntries
      .filter((row) => !row.referenceInvoice && row.paymentMode)
      .map((row) => ({
        ...row,
        customerName: row.customerName || custNameById.get(String(row.customerId || '')) || ''
      }));
    res.json({ success: true, entries });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/customers/:id/payment', authenticateToken, requireRole(...ALL_ROLES), validateIdParam(), async (req, res) => {
  try {
    const { amount, note, paymentMode, date, accountId, accountName, paymentAccountId, paymentAccountName } = req.body;
    const payAmt = Number(amount);
    if (!Number.isFinite(payAmt) || payAmt <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid payment amount' });
    }
    const storeUserId = getStoreUserId(req.user);
    const customer = await salesRepo.findCustomerById(req.params.id, storeUserId);
    if (!customer) {
      return res.status(404).json({ success: false, message: 'Customer not found or access denied' });
    }
    const entryDate = parseDateOrNow(date);
    const resolvedAcc = await resolveKhataPaymentAccountForUser({
      userId: storeUserId,
      paymentMode: paymentMode || 'Cash',
      paymentAccountId: accountId || paymentAccountId || '',
      paymentAccountName: accountName || paymentAccountName || ''
    });
    const defaultNote = resolvedAcc.accountName
      ? `Payment received via ${resolvedAcc.paymentMode} (${resolvedAcc.accountName})`
      : `Payment received via ${resolvedAcc.paymentMode}`;

    const { updatedCustomer, entry } = await withTransaction(async (conn) => {
      const fresh = await salesRepo.findCustomerById(customer.id, storeUserId, conn) || customer;
      const nextBalance = Math.max(0, round2((Number(fresh.balance) || 0) - payAmt));
      const updated = await salesRepo.updateCustomer(customer.id, storeUserId, {
        balance: nextBalance,
        lastTransactionDate: entryDate
      }, conn);
      const createdEntry = await salesRepo.createKhataEntry({
        userId: storeUserId,
        customerId: customer.id,
        customerName: customer.name || '',
        date: entryDate,
        type: 'CREDIT',
        amount: payAmt,
        referenceInvoice: '',
        paymentMode: resolvedAcc.paymentMode,
        accountId: resolvedAcc.accountId,
        accountName: resolvedAcc.accountName,
        note: String(note || '').trim() || defaultNote
      }, conn);
      return { updatedCustomer: updated, entry: createdEntry };
    });

    await syncStoredAccountBalances(storeUserId);
    res.json({ success: true, customer: updatedCustomer, entry });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/customers/:id/debit', authenticateToken, requireRole(...ALL_ROLES), validateIdParam(), async (req, res) => {
  try {
    const { amount, note, date, paymentMode, accountId, accountName } = req.body;
    const debitAmt = Number(amount);
    if (!Number.isFinite(debitAmt) || debitAmt <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid udhaar amount' });
    }
    const storeUserId = getStoreUserId(req.user);
    const customer = await salesRepo.findCustomerById(req.params.id, storeUserId);
    if (!customer) {
      return res.status(404).json({ success: false, message: 'Customer not found or access denied' });
    }
    const entryDate = parseDateOrNow(date);
    const resolvedAcc = await resolveKhataPaymentAccountForUser({
      userId: storeUserId,
      paymentMode: paymentMode || 'Cash',
      paymentAccountId: accountId || '',
      paymentAccountName: accountName || ''
    });

    const { updatedCustomer, entry } = await withTransaction(async (conn) => {
      const updated = await salesRepo.adjustCustomerBalance(customer.id, storeUserId, debitAmt, entryDate, conn);
      const createdEntry = await salesRepo.createKhataEntry({
        userId: storeUserId,
        customerId: customer.id,
        customerName: customer.name || '',
        date: entryDate,
        type: 'DEBIT',
        amount: debitAmt,
        referenceInvoice: '',
        paymentMode: resolvedAcc.paymentMode,
        accountId: resolvedAcc.accountId,
        accountName: resolvedAcc.accountName,
        note: String(note || '').trim() || 'Udhaar Diya (Naame Entry)'
      }, conn);
      return { updatedCustomer: updated, entry: createdEntry };
    });

    res.json({ success: true, customer: updatedCustomer, entry });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.delete('/api/customers/:customerId/khata/:entryId', authenticateToken, requireRole(...RECONCILIATION_ROLES), validateIdParam('customerId', 'entryId'), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const { customerId, entryId } = req.params;
    const customer = await salesRepo.findCustomerById(customerId, storeUserId);
    if (!customer) {
      return res.status(404).json({ success: false, message: 'Customer not found or access denied' });
    }
    const entry = await salesRepo.findKhataEntryById(entryId, storeUserId, customerId);
    if (!entry) {
      return res.status(404).json({ success: false, message: 'Ledger entry not found' });
    }
    if (entry.referenceInvoice) {
      return res.status(400).json({
        success: false,
        message: `Yeh entry Invoices & sales register ke bill (${entry.referenceInvoice}) ki hai. Ise delete karne ke liye Invoices screen se bill ko edit ya delete karein.`
      });
    }

    const updatedCustomer = await withTransaction(async (conn) => {
      const fresh = await salesRepo.findCustomerById(customerId, storeUserId, conn) || customer;
      const entryAmount = Number(entry.amount) || 0;
      const nextBalance = entry.type === 'DEBIT'
        ? Math.max(0, round2((Number(fresh.balance) || 0) - entryAmount))
        : (entry.type === 'CREDIT' ? round2((Number(fresh.balance) || 0) + entryAmount) : fresh.balance);
      const updated = await salesRepo.updateCustomer(customerId, storeUserId, { balance: nextBalance }, conn);
      await salesRepo.deleteKhataEntryById(entry.id, storeUserId, conn);
      return updated;
    });

    if (entry.type === 'CREDIT' && !entry.referenceInvoice && entry.paymentMode) {
      await syncStoredAccountBalances(storeUserId);
    }
    const history = await salesRepo.listKhataEntriesByCustomer(storeUserId, customerId);
    res.json({ success: true, message: 'Passbook entry deleted successfully', customer: updatedCustomer, history });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.delete('/api/khata/:entryId', authenticateToken, requireRole(...RECONCILIATION_ROLES), validateIdParam('entryId'), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const entry = await salesRepo.findKhataEntryById(req.params.entryId, storeUserId);
    if (!entry) {
      return res.status(404).json({ success: false, message: 'Ledger entry not found' });
    }
    if (!isValidId(entry.customerId)) {
      return res.status(404).json({ success: false, message: 'Ledger entry not found or access denied' });
    }
    const customer = await salesRepo.findCustomerById(entry.customerId, storeUserId);
    if (!customer) {
      return res.status(404).json({ success: false, message: 'Ledger entry not found or access denied' });
    }
    if (entry.referenceInvoice) {
      return res.status(400).json({
        success: false,
        message: `Yeh entry Invoices & sales register ke bill (${entry.referenceInvoice}) ki hai. Ise delete karne ke liye Invoices screen se bill ko edit ya delete karein.`
      });
    }

    const updatedCustomer = await withTransaction(async (conn) => {
      const fresh = await salesRepo.findCustomerById(customer.id, storeUserId, conn) || customer;
      const entryAmount = Number(entry.amount) || 0;
      const nextBalance = entry.type === 'DEBIT'
        ? Math.max(0, round2((Number(fresh.balance) || 0) - entryAmount))
        : (entry.type === 'CREDIT' ? round2((Number(fresh.balance) || 0) + entryAmount) : fresh.balance);
      const updated = await salesRepo.updateCustomer(customer.id, storeUserId, { balance: nextBalance }, conn);
      await salesRepo.deleteKhataEntryById(entry.id, storeUserId, conn);
      return updated;
    });

    if (entry.type === 'CREDIT' && !entry.referenceInvoice && entry.paymentMode) {
      await syncStoredAccountBalances(storeUserId);
    }
    const history = await salesRepo.listKhataEntriesByCustomer(storeUserId, customer.id);
    res.json({ success: true, message: 'Passbook entry deleted successfully', customer: updatedCustomer, history });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.put('/api/customers/:id', authenticateToken, requireRole(...ALL_ROLES), validateIdParam(), async (req, res) => {
  try {
    const validated = validateCustomerPayload(req.body);
    if (!validated.ok) return res.status(400).json({ success: false, message: validated.message });
    const storeUserId = getStoreUserId(req.user);
    const customer = await salesRepo.findCustomerById(req.params.id, storeUserId);
    if (!customer) {
      return res.status(404).json({ success: false, message: 'Customer not found or access denied' });
    }
    const patch = {
      name: validated.cleanName,
      phone: validated.cleanPhone,
      gstin: validated.cleanGstin,
      address: validated.cleanAddress
    };
    if (req.body?.email !== undefined) patch.email = validated.cleanEmail;
    if (req.body?.creditLimit !== undefined) patch.creditLimit = validated.creditLimit;
    const updated = await salesRepo.updateCustomer(customer.id, storeUserId, patch);
    res.json({ success: true, message: 'Customer details updated successfully', customer: updated });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.delete('/api/customers/:id', authenticateToken, requireRole(...MANAGEMENT_ROLES), validateIdParam(), async (req, res) => {
  try {
    const ownerUserId = getStoreUserId(req.user);
    const customer = await salesRepo.findCustomerById(req.params.id, ownerUserId);
    if (!customer) {
      return res.status(404).json({ success: false, message: 'Customer not found or access denied' });
    }
    const udhaarInv = await queryOne(
      `SELECT invoice_number FROM invoices
       WHERE user_id = ? AND payment_mode IN ('Udhaar', 'Credit')
         AND (customer_id = ? OR (customer_name = ? AND customer_phone = ?))
       LIMIT 1`,
      [String(ownerUserId), String(customer.id), customer.name, customer.phone]
    );
    if (udhaarInv) {
      return res.status(400).json({
        success: false,
        message: `Invoices & sales register me is customer ka Udhaar bill (${udhaarInv.invoice_number}) maujood hai. Pura passbook ledger delete nahi kiya ja sakta.`
      });
    }
    if (customer.balance > 0) {
      return res.status(400).json({
        success: false,
        message: `Customer ka ₹${customer.balance} pending udhaar baki hai. Pura passbook ledger delete nahi kiya ja sakta. Pehle balance clear karein.`
      });
    }

    const deletedEntries = await withTransaction(async (conn) => {
      await salesRepo.deleteCustomerById(customer.id, ownerUserId, conn);
      return salesRepo.deleteKhataEntriesByCustomer(ownerUserId, customer.id, conn);
    });
    if (deletedEntries > 0) {
      await syncStoredAccountBalances(ownerUserId);
    }
    res.json({ success: true, message: 'Customer and passbook ledger deleted successfully' });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// --- Dashboard Stats ---

router.get('/api/dashboard/stats', authenticateToken, requireRole(...RECONCILIATION_ROLES), async (req, res) => {
  try {
    const userId = getStoreUserId(req.user);
    const statsCacheKey = storeCacheKey(userId, 'dashboard');
    const cachedStats = await cacheGet(statsCacheKey);
    if (cachedStats && typeof cachedStats === 'object') {
      return res.json({ success: true, stats: cachedStats });
    }

    const [totalSales, totalInvoices, pendingUdhaar, products, totalCustomers, allInvoices] = await Promise.all([
      salesRepo.sumInvoiceGrandTotal(userId),
      salesRepo.countInvoices(userId),
      salesRepo.sumCustomerBalance(userId),
      catalogRepo.listProductsByUser(userId),
      salesRepo.countCustomers(userId),
      salesRepo.listInvoicesByUser(userId)
    ]);

    const lowStockProducts = products.filter(
      (p) => isStockTrackedProduct(p) && Math.max(0, Number(p.stock) || 0) <= (p.minStockAlert ?? 10)
    );

    const productCostMap = new Map();
    products.forEach((p) => {
      const pId = String(p.id || '');
      const pCost = Number(p.wholesalePrice) > 0 ? Number(p.wholesalePrice) : (Number(p.costPrice) || 0);
      productCostMap.set(pId, pCost);
      if (Array.isArray(p.variants) && p.variants.length) {
        p.variants.forEach((v) => {
          const vCost = Number(v.costPrice) > 0 ? Number(v.costPrice) : pCost;
          productCostMap.set(`${pId}_${v.id}`, vCost);
        });
      }
    });

    let totalCost = 0;
    allInvoices.forEach((inv) => {
      (inv.items || []).forEach((itm) => {
        let cp = Number(itm.costPrice);
        if (!cp) {
          const vKey = itm.variantId ? `${itm.id}_${itm.variantId}` : null;
          if (vKey && productCostMap.has(vKey)) cp = productCostMap.get(vKey);
          else if (itm.id && productCostMap.has(String(itm.id))) cp = productCostMap.get(String(itm.id));
          else cp = 0;
        }
        totalCost += (Number(cp) || 0) * (Number(itm.quantity) || 1);
      });
    });

    const stats = {
      totalSales: round2(totalSales),
      totalProfit: Math.max(0, round2(totalSales - totalCost)),
      totalInvoices,
      pendingUdhaar: round2(pendingUdhaar),
      lowStockCount: lowStockProducts.length,
      totalProducts: products.length,
      totalCustomers
    };
    await cacheSet(statsCacheKey, stats, DASHBOARD_CACHE_TTL_SECONDS);
    res.json({ success: true, stats });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// --- Invoice Reminders ---

router.post('/api/invoices/:id/remind', authenticateToken, requireRole(...ALL_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const invoice = await findInvoiceByIdOrNumber(storeUserId, req.params.id);
    if (!invoice) {
      return res.status(404).json({ success: false, message: 'Invoice not found or access denied' });
    }
    const [settings, cust] = await Promise.all([
      settingsRepo.findSettingsByUserId(storeUserId),
      invoice.customer?.id && isValidId(invoice.customer.id)
        ? salesRepo.findCustomerById(invoice.customer.id, storeUserId)
        : null
    ]);

    const channel = req.body?.channel || 'auto';
    const now = new Date();
    const msg = buildInvoiceReminderMessage(invoice, settings || {}, now);
    const cleanPhone = String(invoice.customer?.phone || cust?.phone || '').replace(/[^0-9]/g, '');
    const waPhone = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
    const whatsappUrl = waPhone
      ? `https://wa.me/${waPhone}?text=${encodeURIComponent(msg.text)}`
      : `https://wa.me/?text=${encodeURIComponent(msg.text)}`;
    const targetEmail = String(invoice.customer?.email || cust?.email || '').trim();
    const willTryEmail = (channel === 'email' || channel === 'auto') && isValidEmail(targetEmail);

    const queued = await enqueueBackgroundJob({
      type: 'invoice.reminder',
      userId: storeUserId,
      payload: {
        invoiceId: String(invoice.id),
        channel,
        note: req.body?.note || '',
        now: now.toISOString()
      },
      maxAttempts: 3
    });

    res.json({
      success: true,
      status: queued.job.status || 'queued',
      jobId: String(queued.job.id || ''),
      delivery: queued.delivery,
      invoice,
      whatsappUrl,
      emailResult: { sent: willTryEmail, queued: true, mode: 'queued' },
      message: `Reminder queued for ${invoice.invoiceNumber}`
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/reminders/run', authenticateToken, requireRole(...ALL_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const queued = await enqueueBackgroundJob({
      type: 'invoice.reminders.run',
      userId: storeUserId,
      payload: {
        force: Boolean(req.body?.force),
        now: new Date().toISOString()
      },
      maxAttempts: 3
    });
    res.json({
      success: true,
      queued: true,
      status: queued.job.status || 'queued',
      jobId: String(queued.job.id || ''),
      delivery: queued.delivery,
      processed: 0,
      emailsSent: 0,
      whatsappQueued: 0,
      items: [],
      reason: 'Auto-reminder run started in the background.'
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// --- Bank / UPI Reconciliation ---

router.get('/api/reconciliation/settlements', authenticateToken, requireRole(...RECONCILIATION_ROLES), async (req, res) => {
  try {
    const settlements = await salesRepo.listBankSettlementsByUser(getStoreUserId(req.user));
    const stats = {
      total: settlements.length,
      reconciledCount: 0,
      suggestedCount: 0,
      unmatchedCount: 0,
      ignoredCount: 0,
      reconciledAmount: 0,
      unmatchedAmount: 0
    };
    settlements.forEach((s) => {
      const amt = Number(s.amount) || 0;
      if (s.status === 'RECONCILED') {
        stats.reconciledCount += 1;
        stats.reconciledAmount += amt;
      } else if (s.status === 'SUGGESTED') {
        stats.suggestedCount += 1;
        stats.unmatchedAmount += amt;
      } else if (s.status === 'IGNORED') {
        stats.ignoredCount += 1;
      } else {
        stats.unmatchedCount += 1;
        stats.unmatchedAmount += amt;
      }
    });
    stats.reconciledAmount = round2(stats.reconciledAmount);
    stats.unmatchedAmount = round2(stats.unmatchedAmount);
    res.json({ success: true, settlements, stats });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/reconciliation/import', authenticateToken, requireRole(...RECONCILIATION_ROLES), async (req, res) => {
  try {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    if (!rows.length) return res.status(400).json({ success: false, message: 'Provide at least one statement row to import.' });
    if (rows.length > 2000) return res.status(400).json({ success: false, message: 'Cannot import more than 2000 rows per upload.' });
    const result = await importAndReconcileSettlements({
      userId: getStoreUserId(req.user),
      rawRows: rows,
      autoApply: req.body?.autoApply !== false,
      source: req.body?.source || 'csv'
    });
    res.status(201).json({ success: true, ...result });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/reconciliation/auto-match', authenticateToken, requireRole(...RECONCILIATION_ROLES), async (req, res) => {
  try {
    const result = await rescorePendingSettlements({
      userId: getStoreUserId(req.user),
      autoApply: req.body?.autoApply !== false
    });
    res.json({ success: true, ...result });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/reconciliation/settlements/:id/match', authenticateToken, requireRole(...RECONCILIATION_ROLES), validateIdParam(), async (req, res) => {
  try {
    const { invoiceId, note } = req.body || {};
    if (!invoiceId) return res.status(400).json({ success: false, message: 'invoiceId is required' });
    const result = await reconcileSettlementToInvoice({
      userId: getStoreUserId(req.user),
      settlementId: req.params.id,
      invoiceId,
      note
    });
    res.json({
      success: true,
      settlement: result.settlement,
      invoice: result.invoice,
      appliedAmount: result.appliedAmount,
      message: `Settlement matched to ${result.invoice.invoiceNumber} (₹${result.appliedAmount})`
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

router.post('/api/reconciliation/settlements/:id/ignore', authenticateToken, requireRole(...RECONCILIATION_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const settlement = await salesRepo.findBankSettlementById(req.params.id, storeUserId);
    if (!settlement) return res.status(404).json({ success: false, message: 'Settlement record not found' });
    if (settlement.status === 'RECONCILED') {
      return res.status(400).json({ success: false, message: 'Cannot ignore an already reconciled settlement' });
    }
    const updated = await salesRepo.updateBankSettlement(settlement.id, storeUserId, {
      status: req.body?.reopen ? 'UNMATCHED' : 'IGNORED'
    });
    res.json({ success: true, settlement: updated });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.delete('/api/reconciliation/settlements/:id', authenticateToken, requireRole(...RECONCILIATION_ROLES), validateIdParam(), async (req, res) => {
  try {
    const deleted = await salesRepo.deleteBankSettlementById(req.params.id, getStoreUserId(req.user));
    if (!deleted) return res.status(404).json({ success: false, message: 'Settlement record not found' });
    res.json({ success: true, message: 'Settlement entry removed' });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// --- GSTR-1 Report ---

router.get('/api/reports/gstr1', authenticateToken, requireRole(...RECONCILIATION_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const { startDate, endDate } = req.query;
    let parsedStart = null;
    let parsedEnd = null;
    if (startDate) {
      const s = new Date(`${startDate}T00:00:00`);
      if (!Number.isNaN(s.getTime())) parsedStart = s;
    }
    if (endDate) {
      const e = new Date(`${endDate}T23:59:59.999`);
      if (!Number.isNaN(e.getTime())) parsedEnd = e;
    }
    const [invoices, sellReturns, customers, settings] = await Promise.all([
      salesRepo.listInvoicesByUser(storeUserId, { startDate: parsedStart, endDate: parsedEnd, orderBy: 'date' }),
      salesRepo.listSellReturnsByUser(storeUserId, { startDate: parsedStart, endDate: parsedEnd, orderBy: 'date' }),
      salesRepo.listCustomersByUser(storeUserId),
      settingsRepo.findSettingsByUserId(storeUserId)
    ]);
    const report = computeGstr1Report({ invoices, sellReturns, customers, settings: settings || {} });
    res.json({ success: true, ...report });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// --- Recurring Invoices ---

router.get('/api/recurring-invoices', authenticateToken, requireRole(...RECONCILIATION_ROLES), async (req, res) => {
  try {
    const schedules = await salesRepo.listRecurringInvoicesByUser(getStoreUserId(req.user));
    res.json({ success: true, schedules });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/recurring-invoices', authenticateToken, requireRole(...RECONCILIATION_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const {
      templateName, customer, items, discount = 0, discountType = 'flat', discountValue = 0,
      shippingCharges = 0, isInterState = false, paymentTerm = 'Net 15 Days',
      defaultPaymentMode = 'Udhaar', autoMarkPaid = false, frequency = 'monthly',
      intervalCount = 1, startDate, nextRunDate, endDate, maxOccurrences,
      autoSendReminder = true, notes = ''
    } = req.body || {};

    if (!templateName || !String(templateName).trim()) {
      return res.status(400).json({ success: false, message: 'Template name is required' });
    }
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, message: 'At least one item is required for recurring schedule' });
    }

    const breakdown = await computeSaleBreakdown({
      items, discount, discountType, discountValue, isInterState, shippingCharges
    });

    let resolvedCustomer = normalizeServerCustomer(customer);
    if (isRegisteredCustomerId(resolvedCustomer?.id) && isValidId(resolvedCustomer.id)) {
      const dbCust = await salesRepo.findCustomerById(resolvedCustomer.id, storeUserId);
      if (dbCust) {
        resolvedCustomer = {
          ...resolvedCustomer,
          email: resolvedCustomer.email || dbCust.email || '',
          gstin: (resolvedCustomer.gstin || dbCust.gstin || '').toUpperCase(),
          phone: resolvedCustomer.phone || dbCust.phone || '',
          address: resolvedCustomer.address || dbCust.address || ''
        };
      }
    }

    const start = startDate ? new Date(`${String(startDate).slice(0, 10)}T09:00:00`) : new Date();
    const nextRun = nextRunDate ? new Date(`${String(nextRunDate).slice(0, 10)}T09:00:00`) : start;

    const schedule = await salesRepo.createRecurringInvoice({
      userId: storeUserId,
      templateName: String(templateName).trim(),
      customer: resolvedCustomer,
      items: breakdown.calculatedItems,
      subTotal: breakdown.subTotal,
      taxTotal: breakdown.taxTotal,
      cgst: breakdown.cgst,
      sgst: breakdown.sgst,
      igst: breakdown.igst,
      isInterState: Boolean(isInterState),
      discountType: breakdown.discountType,
      discountValue: breakdown.discountValue,
      discount: breakdown.discountAmount,
      shippingCharges: breakdown.shippingFee,
      grandTotal: breakdown.grandTotal,
      paymentTerm,
      defaultPaymentMode,
      autoMarkPaid: Boolean(autoMarkPaid),
      frequency,
      intervalCount: Math.max(1, Number(intervalCount) || 1),
      startDate: Number.isNaN(start.getTime()) ? new Date() : start,
      nextRunDate: Number.isNaN(nextRun.getTime()) ? new Date() : nextRun,
      endDate: endDate ? new Date(`${String(endDate).slice(0, 10)}T23:59:59`) : null,
      maxOccurrences: maxOccurrences ? Math.max(1, Number(maxOccurrences)) : null,
      autoSendReminder: Boolean(autoSendReminder),
      notes: String(notes || '').trim(),
      status: 'ACTIVE'
    });

    res.status(201).json({ success: true, schedule });
  } catch (err) {
    res.status(err.status || 500).json({ success: false, message: err.message });
  }
});

router.put('/api/recurring-invoices/:id', authenticateToken, requireRole(...RECONCILIATION_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const schedule = await salesRepo.findRecurringInvoiceById(req.params.id, storeUserId);
    if (!schedule) {
      return res.status(404).json({ success: false, message: 'Recurring schedule not found' });
    }
    const {
      templateName, customer, items, discount, discountType, discountValue, shippingCharges,
      isInterState, paymentTerm, defaultPaymentMode, autoMarkPaid, frequency, intervalCount,
      nextRunDate, endDate, maxOccurrences, status, autoSendReminder, notes
    } = req.body || {};

    const patch = {};
    if (Array.isArray(items) && items.length > 0) {
      const breakdown = await computeSaleBreakdown({
        items,
        discount: discount !== undefined ? discount : schedule.discount,
        discountType: discountType || schedule.discountType,
        discountValue: discountValue !== undefined ? discountValue : schedule.discountValue,
        isInterState: isInterState !== undefined ? isInterState : schedule.isInterState,
        shippingCharges: shippingCharges !== undefined ? shippingCharges : schedule.shippingCharges
      });
      patch.items = breakdown.calculatedItems;
      patch.subTotal = breakdown.subTotal;
      patch.taxTotal = breakdown.taxTotal;
      patch.cgst = breakdown.cgst;
      patch.sgst = breakdown.sgst;
      patch.igst = breakdown.igst;
      patch.discountType = breakdown.discountType;
      patch.discountValue = breakdown.discountValue;
      patch.discount = breakdown.discountAmount;
      patch.shippingCharges = breakdown.shippingFee;
      patch.grandTotal = breakdown.grandTotal;
    }
    if (templateName !== undefined) patch.templateName = String(templateName).trim();
    if (customer !== undefined) patch.customer = customer;
    if (isInterState !== undefined) patch.isInterState = Boolean(isInterState);
    if (paymentTerm !== undefined) patch.paymentTerm = paymentTerm;
    if (defaultPaymentMode !== undefined) patch.defaultPaymentMode = defaultPaymentMode;
    if (autoMarkPaid !== undefined) patch.autoMarkPaid = Boolean(autoMarkPaid);
    if (frequency !== undefined) patch.frequency = frequency;
    if (intervalCount !== undefined) patch.intervalCount = Math.max(1, Number(intervalCount) || 1);
    if (nextRunDate) patch.nextRunDate = new Date(`${String(nextRunDate).slice(0, 10)}T09:00:00`);
    if (endDate !== undefined) patch.endDate = endDate ? new Date(`${String(endDate).slice(0, 10)}T23:59:59`) : null;
    if (maxOccurrences !== undefined) patch.maxOccurrences = maxOccurrences ? Number(maxOccurrences) : null;
    if (status && ['ACTIVE', 'PAUSED', 'COMPLETED'].includes(status)) patch.status = status;
    if (autoSendReminder !== undefined) patch.autoSendReminder = Boolean(autoSendReminder);
    if (notes !== undefined) patch.notes = String(notes).trim();

    const updated = await salesRepo.updateRecurringInvoice(schedule.id, storeUserId, patch);
    res.json({ success: true, schedule: updated });
  } catch (err) {
    res.status(err.status || 500).json({ success: false, message: err.message });
  }
});

router.delete('/api/recurring-invoices/:id', authenticateToken, requireRole(...RECONCILIATION_ROLES), validateIdParam(), async (req, res) => {
  try {
    const deleted = await salesRepo.deleteRecurringInvoiceById(req.params.id, getStoreUserId(req.user));
    if (!deleted) return res.status(404).json({ success: false, message: 'Recurring schedule not found' });
    res.json({ success: true, message: 'Recurring schedule deleted' });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/recurring-invoices/run-due', authenticateToken, requireRole(...RECONCILIATION_ROLES), async (req, res) => {
  try {
    const queued = await enqueueBackgroundJob({
      type: 'recurring.invoices.runDue',
      userId: getStoreUserId(req.user),
      payload: { now: new Date().toISOString() },
      maxAttempts: 3
    });
    res.json({
      success: true,
      queued: true,
      status: queued.job.status || 'queued',
      jobId: String(queued.job.id || ''),
      delivery: queued.delivery,
      processed: 0,
      generated: [],
      message: 'Recurring invoice run started in the background.'
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/recurring-invoices/:id/generate', authenticateToken, requireRole(...RECONCILIATION_ROLES), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const schedule = await salesRepo.findRecurringInvoiceById(req.params.id, storeUserId);
    if (!schedule) return res.status(404).json({ success: false, message: 'Recurring schedule not found' });
    const { invoice, recurring } = await generateInvoiceFromRecurring({
      recurring: schedule,
      targetUserId: storeUserId,
      createFinalInvoiceForUser,
      advanceSchedule: req.body?.advanceSchedule !== false
    });
    res.status(201).json({
      success: true,
      invoice,
      schedule: recurring,
      message: `Generated Invoice ${invoice.invoiceNumber}`
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

export default router;
