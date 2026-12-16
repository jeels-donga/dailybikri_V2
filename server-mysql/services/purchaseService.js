import { queryOne, withTransaction } from '../config/db.js';
import { isValidId } from '../lib/ids.js';
import * as catalogRepo from '../repositories/catalogRepo.js';
import * as purchasesRepo from '../repositories/purchasesRepo.js';
import * as settingsRepo from '../repositories/settingsRepo.js';
import { resolvePaymentAccountForUser, syncStoredAccountBalances } from './cashBankService.js';
import { recalculateSupplierBalance } from './accountingService.js';
import { parseDateOrNow, round2 } from './dateHelper.js';
import { computeDueDate } from '../../shared/invoiceAutomation.js';
import {
  computePurchaseBreakdown,
  computePurchaseReturnBreakdown,
  resolvePurchaseDueDateUpdate
} from '../../shared/purchaseAutomation.js';
import {
  createUnitsFromPurchasePlans,
  prepareLockedPurchaseUnitEdit,
  returnUnitsToSupplier,
  revertUnitsFromPurchaseReturn,
  rollbackUnitsForPurchase,
  validatePurchaseUnitsBeforeSave
} from './unitService.js';

export { parseDateOrNow, recalculateSupplierBalance };

async function loadProductsMapForItems(items = [], userId, conn = null) {
  const validIds = Array.from(new Set((items || []).map((it) => String(it?.id || '')).filter(isValidId)));
  if (validIds.length === 0) return new Map();
  const docs = await catalogRepo.findProductsByIds(validIds, userId, conn);
  return new Map(docs.map((p) => [String(p.id), p]));
}

export async function adjustPurchaseStockAndCost({
  items = [], userId, direction = 1, updateCost = false, skipStockProductIds = new Set()
}, conn = null) {
  if (!Array.isArray(items) || !userId) return;
  for (const item of items) {
    if (!item.id || !isValidId(item.id)) continue;
    const isManagedByUnits = skipStockProductIds.has(String(item.id));
    const qty = isManagedByUnits ? 0 : (Number(item.quantity) || 0) * direction;
    if (qty !== 0) {
      await catalogRepo.adjustProductStockDelta(userId, item.id, item.variantId || '', qty, conn);
    }
    if (direction > 0 && updateCost && item.updateCostPrice !== false && Number(item.price) >= 0) {
      const prod = await catalogRepo.findProductById(item.id, userId, conn);
      if (!prod) continue;
      if (item.variantId && Array.isArray(prod.variants)) {
        const nextVariants = prod.variants.map((v) =>
          String(v.id) === String(item.variantId)
            ? {
                ...v,
                costPrice: round2(item.price),
                ...(item.updateSellingPrice && Number(item.sellingPrice) > 0 ? { sellingPrice: round2(item.sellingPrice) } : {})
              }
            : v
        );
        await catalogRepo.updateProduct(prod.id, userId, { variants: nextVariants }, conn);
      } else {
        await catalogRepo.updateProduct(prod.id, userId, {
          costPrice: round2(item.price),
          ...(item.updateSellingPrice && Number(item.sellingPrice) > 0 ? { sellingPrice: round2(item.sellingPrice) } : {}),
          ...(item.expiryDate ? { expiryDate: String(item.expiryDate).trim() } : {})
        }, conn);
      }
    }
  }
}

export async function generateNextPurchaseNumber(userId) {
  const { prefix, counter } = await settingsRepo.nextCounter(userId, 'purchaseCounter');
  const cleanPrefix = prefix.endsWith('-') ? prefix : `${prefix}-`;
  let nextCounter = counter;
  let purchaseNumber = `${cleanPrefix}${nextCounter}`;
  while (await purchasesRepo.findPurchaseByNumber(userId, purchaseNumber)) {
    nextCounter += 1;
    purchaseNumber = `${cleanPrefix}${nextCounter}`;
  }
  if (nextCounter !== counter) {
    await settingsRepo.upsertSettings(userId, { purchaseCounter: nextCounter });
  }
  return { purchaseNumber, nextCounter, cleanPrefix };
}

export async function generateNextPaddedSequence(tableName, columnName, prefix, userId, conn = null) {
  const countRow = await queryOne(`SELECT COUNT(*) AS cnt FROM ${tableName} WHERE user_id = ?`, [String(userId)], conn);
  let seq = (Number(countRow?.cnt) || 0) + 1;
  let code = `${prefix}${String(seq).padStart(5, '0')}`;
  while (await queryOne(`SELECT id FROM ${tableName} WHERE user_id = ? AND ${columnName} = ? LIMIT 1`, [String(userId), code], conn)) {
    seq += 1;
    code = `${prefix}${String(seq).padStart(5, '0')}`;
  }
  return code;
}

export async function resolveSupplierDetails(supplierInput, userId, conn = null) {
  let resolved = {
    id: supplierInput?.id || 'walk-in',
    name: String(supplierInput?.name || '').trim() || 'Walk-in Supplier',
    phone: String(supplierInput?.phone || '').trim(),
    email: String(supplierInput?.email || '').trim(),
    gstin: String(supplierInput?.gstin || '').trim().toUpperCase(),
    address: String(supplierInput?.address || '').trim()
  };
  if (resolved.id && resolved.id !== 'walk-in' && isValidId(resolved.id)) {
    const dbSup = await purchasesRepo.findSupplierById(resolved.id, userId, conn);
    if (dbSup) {
      resolved = {
        id: dbSup.id,
        name: resolved.name && resolved.name !== 'Walk-in Supplier' ? resolved.name : dbSup.name,
        phone: resolved.phone || dbSup.phone || '',
        email: resolved.email || dbSup.email || '',
        gstin: (resolved.gstin || dbSup.gstin || '').toUpperCase(),
        address: resolved.address || dbSup.address || ''
      };
    }
  }
  return resolved;
}

export async function createPurchaseForUser({ targetUserId, body }) {
  const {
    items, supplier, supplierInvoiceNumber = '', paymentMode = 'Cash',
    paymentAccountId = '', paymentAccountName = '', accountId = '', accountName = '',
    discount = 0, discountType = 'flat', discountValue = 0, shippingCharges = 0,
    shippingDetails = '', paymentTerm = 'Due on Receipt', dueDate: inputDueDate = null,
    isInterState = false, updateProductCost = true, notes = '',
    paidAmount: inputPaidAmount, paymentNote = '', utr = '',
    status: requestedStatus, date: inputDate
  } = body;

  if (!items || !Array.isArray(items) || items.length === 0) {
    throw new Error('Purchase must contain at least one item');
  }
  const breakdown = computePurchaseBreakdown({ items, discount, discountType, discountValue, isInterState, shippingCharges });
  if (breakdown.calculatedItems.length === 0) {
    throw new Error('Purchase item quantities must be greater than zero');
  }

  const isDraft = String(requestedStatus || '').toUpperCase() === 'DRAFT';
  const purchaseDate = parseDateOrNow(inputDate);
  const computedDueDate = computeDueDate(purchaseDate, paymentTerm, inputDueDate);
  const { purchaseNumber } = await generateNextPurchaseNumber(targetUserId);
  const modeLower = String(paymentMode || 'Cash').toLowerCase();
  const isCreditMode = modeLower === 'credit' || modeLower === 'udhaar';

  let needsBalanceSync = false;
  const createdPurchase = await withTransaction(async (conn) => {
    const resolvedSupplier = await resolveSupplierDetails(supplier, targetUserId, conn);
    let paidAmount = 0;
    let dueAmount = 0;
    let finalStatus = 'DRAFT';
    let unitPlans = [];
    let trackedProductIds = new Set();

    if (!isDraft) {
      const productsById = await loadProductsMapForItems(breakdown.calculatedItems, targetUserId, conn);
      unitPlans = await validatePurchaseUnitsBeforeSave({
        userId: targetUserId, items: breakdown.calculatedItems, productsById
      }, conn);
      trackedProductIds = new Set(unitPlans.map((pl) => String(pl.product.id)));
      paidAmount = breakdown.grandTotal;
      if (inputPaidAmount !== undefined && inputPaidAmount !== '' && !Number.isNaN(Number(inputPaidAmount))) {
        paidAmount = Math.max(0, Math.min(breakdown.grandTotal, round2(inputPaidAmount)));
      } else if (isCreditMode) {
        paidAmount = 0;
      }
      dueAmount = Math.max(0, round2(breakdown.grandTotal - paidAmount));
      finalStatus = dueAmount === 0 ? 'COMPLETED' : (paidAmount > 0 ? 'PAID_PARTIAL' : 'UNPAID');
    }

    let newPurchase = await purchasesRepo.createPurchase({
      userId: targetUserId,
      purchaseNumber,
      supplierInvoiceNumber: String(supplierInvoiceNumber || '').trim(),
      date: purchaseDate,
      dueDate: computedDueDate,
      supplier: resolvedSupplier,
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
      shippingDetails: String(shippingDetails || '').trim(),
      paymentTerm: paymentTerm || 'Due on Receipt',
      grandTotal: breakdown.grandTotal,
      paymentMode: paymentMode || 'Cash',
      paidAmount,
      dueAmount,
      returnedCreditApplied: 0,
      payments: [],
      updateProductCost: updateProductCost !== false,
      status: finalStatus,
      notes: String(notes || '').trim()
    }, conn);

    if (!isDraft) {
      if (unitPlans.length > 0) {
        await createUnitsFromPurchasePlans({
          userId: targetUserId, purchase: newPurchase, plans: unitPlans, supplier: resolvedSupplier, purchaseDate
        }, conn);
        newPurchase = await purchasesRepo.updatePurchase(newPurchase.id, targetUserId, { items: breakdown.calculatedItems }, conn);
      }
      await adjustPurchaseStockAndCost({
        items: breakdown.calculatedItems, userId: targetUserId, direction: 1, updateCost: updateProductCost !== false, skipStockProductIds: trackedProductIds
      }, conn);

      const hasRegisteredSupplier = resolvedSupplier.id && resolvedSupplier.id !== 'walk-in' && isValidId(resolvedSupplier.id);
      if (hasRegisteredSupplier && breakdown.grandTotal > 0) {
        await purchasesRepo.createSupplierLedgerEntry({
          userId: targetUserId,
          supplierId: resolvedSupplier.id,
          date: purchaseDate,
          type: 'CREDIT',
          entryKind: 'PURCHASE',
          amount: breakdown.grandTotal,
          referenceNumber: newPurchase.purchaseNumber,
          purchaseId: newPurchase.id,
          note: supplierInvoiceNumber ? `Purchase Bill #${supplierInvoiceNumber}` : `Purchase Invoice ${newPurchase.purchaseNumber}`
        }, conn);
      }

      if (paidAmount > 0) {
        const paymentNumber = await generateNextPaddedSequence('purchase_payments', 'payment_number', 'PPAY-', targetUserId, conn);
        const entryMethod = isCreditMode ? 'Cash' : (paymentMode || 'Cash');
        const resolvedPayAcc = await resolvePaymentAccountForUser({
          userId: targetUserId,
          paymentMode: entryMethod,
          paymentAccountId: paymentAccountId || accountId || '',
          paymentAccountName: paymentAccountName || accountName || ''
        });
        const payNoteText = String(paymentNote || '').trim() || `Paid on Purchase ${newPurchase.purchaseNumber}`;
        const payDoc = await purchasesRepo.createPurchasePayment({
          userId: targetUserId,
          paymentNumber,
          date: purchaseDate,
          supplierId: resolvedSupplier.id,
          supplierName: resolvedSupplier.name,
          supplierPhone: resolvedSupplier.phone,
          purchaseId: newPurchase.id,
          purchaseNumber: newPurchase.purchaseNumber,
          amount: paidAmount,
          method: resolvedPayAcc.paymentMode,
          accountId: resolvedPayAcc.accountId,
          accountName: resolvedPayAcc.accountName,
          utr: String(utr || '').trim(),
          reference: newPurchase.purchaseNumber,
          note: payNoteText,
          source: 'entry',
          allocations: [{ purchaseId: newPurchase.id, purchaseNumber: newPurchase.purchaseNumber, amount: paidAmount }]
        }, conn);

        newPurchase = await purchasesRepo.updatePurchase(newPurchase.id, targetUserId, {
          paymentAccountId: resolvedPayAcc.accountId,
          paymentAccountName: resolvedPayAcc.accountName,
          payments: [{
            paymentId: payDoc.id,
            paymentNumber,
            method: payDoc.method,
            accountId: resolvedPayAcc.accountId,
            accountName: resolvedPayAcc.accountName,
            amount: paidAmount,
            date: purchaseDate,
            note: payNoteText,
            utr: payDoc.utr
          }]
        }, conn);

        if (hasRegisteredSupplier) {
          await purchasesRepo.createSupplierLedgerEntry({
            userId: targetUserId,
            supplierId: resolvedSupplier.id,
            date: purchaseDate,
            type: 'DEBIT',
            entryKind: 'PAYMENT',
            amount: paidAmount,
            referenceNumber: paymentNumber,
            purchaseId: newPurchase.id,
            paymentMethod: payDoc.method,
            accountId: resolvedPayAcc.accountId,
            accountName: resolvedPayAcc.accountName,
            utr: payDoc.utr,
            note: payNoteText
          }, conn);
        }
        needsBalanceSync = true;
      }

      if (hasRegisteredSupplier) {
        await recalculateSupplierBalance(resolvedSupplier.id, targetUserId, conn);
      }
    }
    return newPurchase;
  });

  if (needsBalanceSync) await syncStoredAccountBalances(targetUserId);
  return createdPurchase;
}

export async function updatePurchaseForUser({ existingPurchase, body }) {
  const ownerUserId = existingPurchase.userId;
  const oldWasDraft = existingPurchase.status === 'DRAFT';
  const items = body.items && Array.isArray(body.items) && body.items.length > 0 ? body.items : existingPurchase.items;
  const isInterState = body.isInterState !== undefined ? Boolean(body.isInterState) : Boolean(existingPurchase.isInterState || existingPurchase.igst > 0);
  const breakdown = computePurchaseBreakdown({
    items,
    discount: body.discount !== undefined ? body.discount : existingPurchase.discount,
    discountType: body.discountType || existingPurchase.discountType || 'flat',
    discountValue: body.discountValue !== undefined ? body.discountValue : existingPurchase.discountValue,
    isInterState,
    shippingCharges: body.shippingCharges !== undefined ? body.shippingCharges : existingPurchase.shippingCharges
  });
  const isDraft = body.status !== undefined ? String(body.status).toUpperCase() === 'DRAFT' : oldWasDraft;
  const existingOwnedUnitIds = [];
  for (const oldIt of existingPurchase.items || []) {
    for (const u of oldIt.units || []) {
      if (u.unitId) existingOwnedUnitIds.push(String(u.unitId));
    }
  }

  let needsBalanceSync = false;
  const updated = await withTransaction(async (conn) => {
    let unitPlans = [];
    let trackedProductIds = new Set();
    if (!isDraft) {
      const productsById = await loadProductsMapForItems(breakdown.calculatedItems, ownerUserId, conn);
      unitPlans = await validatePurchaseUnitsBeforeSave({
        userId: ownerUserId, items: breakdown.calculatedItems, productsById, excludeUnitIds: existingOwnedUnitIds
      }, conn);
      trackedProductIds = new Set(unitPlans.map((pl) => String(pl.product.id)));
    }

    let keepExistingUnits = false;
    if (!oldWasDraft && !isDraft) {
      keepExistingUnits = Boolean(await prepareLockedPurchaseUnitEdit({ userId: ownerUserId, purchase: existingPurchase, items: breakdown.calculatedItems }, conn));
    }

    if (!oldWasDraft) {
      if (!keepExistingUnits) await rollbackUnitsForPurchase({ userId: ownerUserId, purchase: existingPurchase }, conn);
      const oldProductsById = await loadProductsMapForItems(existingPurchase.items, ownerUserId, conn);
      const oldTrackedIds = new Set();
      for (const oldIt of existingPurchase.items || []) {
        const p = oldIt.id ? oldProductsById.get(String(oldIt.id)) : null;
        if ((p && p.trackingType && p.trackingType !== 'none') || (oldIt.trackingType && oldIt.trackingType !== 'none')) {
          oldTrackedIds.add(String(oldIt.id));
        }
      }
      await adjustPurchaseStockAndCost({ items: existingPurchase.items, userId: ownerUserId, direction: -1, updateCost: false, skipStockProductIds: oldTrackedIds }, conn);
    }

    const oldSupplierId = existingPurchase.supplier?.id;
    await purchasesRepo.deleteSupplierLedgerByPurchase(ownerUserId, existingPurchase.id, 'PURCHASE', conn);
    const entryPayments = await purchasesRepo.listPurchasePaymentsByUser(ownerUserId, { purchaseId: existingPurchase.id, source: 'entry' }, conn);
    for (const ep of entryPayments) {
      await purchasesRepo.deleteSupplierLedgerByReference(ownerUserId, ep.paymentNumber, null, conn);
      await purchasesRepo.deletePurchasePaymentById(ep.id, ownerUserId, conn);
    }
    if (entryPayments.length > 0) needsBalanceSync = true;

    const subsequentPayments = (existingPurchase.payments || []).filter((p) => !entryPayments.some((ep) => ep.paymentNumber === p.paymentNumber));
    const subsequentPaidSum = round2(subsequentPayments.reduce((s, p) => s + (Number(p.amount) || 0), 0));

    const purchaseDate = body.date ? parseDateOrNow(body.date) : existingPurchase.date;
    const paymentTerm = body.paymentTerm !== undefined ? body.paymentTerm : existingPurchase.paymentTerm;
    const { dueDate: computedDueDate } = resolvePurchaseDueDateUpdate({
      currentDate: existingPurchase.date, currentPaymentTerm: existingPurchase.paymentTerm,
      currentDueDate: existingPurchase.dueDate, nextDate: purchaseDate, nextPaymentTerm: paymentTerm, submittedDueDate: body.dueDate
    });
    const resolvedSupplier = body.supplier ? await resolveSupplierDetails(body.supplier, ownerUserId, conn) : existingPurchase.supplier;
    const paymentMode = body.paymentMode || existingPurchase.paymentMode || 'Cash';
    const isCreditMode = ['credit', 'udhaar'].includes(String(paymentMode).toLowerCase());
    const updateProductCost = body.updateProductCost !== undefined ? Boolean(body.updateProductCost) : existingPurchase.updateProductCost !== false;

    let totalPaid = 0;
    let dueAmount = 0;
    let finalStatus = 'DRAFT';
    let finalPayments = [...subsequentPayments];
    let nextPayAccId = '';
    let nextPayAccName = '';
    const returnedCreditApplied = Math.min(breakdown.grandTotal, Number(existingPurchase.returnedCreditApplied) || 0);

    if (!isDraft) {
      if (!keepExistingUnits && unitPlans.length > 0) {
        await createUnitsFromPurchasePlans({ userId: ownerUserId, purchase: existingPurchase, plans: unitPlans, supplier: resolvedSupplier, purchaseDate }, conn);
      }
      await adjustPurchaseStockAndCost({ items: breakdown.calculatedItems, userId: ownerUserId, direction: 1, updateCost: updateProductCost, skipStockProductIds: trackedProductIds }, conn);

      const maxPayable = Math.max(0, round2(breakdown.grandTotal - returnedCreditApplied));
      let desiredTotalPaid = maxPayable;
      if (body.paidAmount !== undefined && body.paidAmount !== '' && !Number.isNaN(Number(body.paidAmount))) {
        desiredTotalPaid = Math.max(subsequentPaidSum, Math.min(maxPayable, round2(body.paidAmount)));
      } else if (isCreditMode) {
        desiredTotalPaid = Math.min(subsequentPaidSum, maxPayable);
      }
      const entryPayAmt = Math.max(0, round2(desiredTotalPaid - subsequentPaidSum));
      totalPaid = round2(subsequentPaidSum + entryPayAmt);
      dueAmount = Math.max(0, round2(breakdown.grandTotal - totalPaid - returnedCreditApplied));
      finalStatus = dueAmount === 0 ? 'COMPLETED' : (totalPaid > 0 ? 'PAID_PARTIAL' : 'UNPAID');

      const hasRegisteredSupplier = resolvedSupplier.id && resolvedSupplier.id !== 'walk-in' && isValidId(resolvedSupplier.id);
      if (hasRegisteredSupplier && breakdown.grandTotal > 0) {
        await purchasesRepo.createSupplierLedgerEntry({
          userId: ownerUserId, supplierId: resolvedSupplier.id, date: purchaseDate, type: 'CREDIT',
          entryKind: 'PURCHASE', amount: breakdown.grandTotal, referenceNumber: existingPurchase.purchaseNumber, purchaseId: existingPurchase.id,
          note: (body.supplierInvoiceNumber ?? existingPurchase.supplierInvoiceNumber)
            ? `Purchase Bill #${body.supplierInvoiceNumber ?? existingPurchase.supplierInvoiceNumber}`
            : `Purchase Invoice ${existingPurchase.purchaseNumber}`
        }, conn);
      }
      if (entryPayAmt > 0) {
        const paymentNumber = await generateNextPaddedSequence('purchase_payments', 'payment_number', 'PPAY-', ownerUserId, conn);
        const entryMethod = isCreditMode ? 'Cash' : paymentMode;
        const hasExplicitAcc = body.paymentAccountId !== undefined || body.accountId !== undefined;
        const reqAccId = hasExplicitAcc
          ? String(body.paymentAccountId ?? body.accountId ?? '').trim()
          : (String(entryMethod) === String(existingPurchase.paymentMode || 'Cash') ? String(existingPurchase.paymentAccountId || '').trim() : '');
        const reqAccName = hasExplicitAcc || body.paymentAccountName !== undefined || body.accountName !== undefined
          ? String(body.paymentAccountName ?? body.accountName ?? '').trim()
          : String(existingPurchase.paymentAccountName || '').trim();
        const resolvedPayAcc = await resolvePaymentAccountForUser({ userId: ownerUserId, paymentMode: entryMethod, paymentAccountId: reqAccId, paymentAccountName: reqAccName });
        const payNoteText = String(body.paymentNote || '').trim() || `Paid on Purchase ${existingPurchase.purchaseNumber}`;
        const payDoc = await purchasesRepo.createPurchasePayment({
          userId: ownerUserId, paymentNumber, date: purchaseDate,
          supplierId: resolvedSupplier.id, supplierName: resolvedSupplier.name, supplierPhone: resolvedSupplier.phone,
          purchaseId: existingPurchase.id, purchaseNumber: existingPurchase.purchaseNumber, amount: entryPayAmt,
          method: resolvedPayAcc.paymentMode, accountId: resolvedPayAcc.accountId, accountName: resolvedPayAcc.accountName,
          utr: String(body.utr || '').trim(), reference: existingPurchase.purchaseNumber, note: payNoteText,
          source: 'entry', allocations: [{ purchaseId: existingPurchase.id, purchaseNumber: existingPurchase.purchaseNumber, amount: entryPayAmt }]
        }, conn);
        nextPayAccId = resolvedPayAcc.accountId;
        nextPayAccName = resolvedPayAcc.accountName;
        finalPayments = [{
          paymentId: payDoc.id, paymentNumber, method: payDoc.method,
          accountId: resolvedPayAcc.accountId, accountName: resolvedPayAcc.accountName,
          amount: entryPayAmt, date: purchaseDate, note: payNoteText, utr: payDoc.utr
        }, ...subsequentPayments];
        if (hasRegisteredSupplier) {
          await purchasesRepo.createSupplierLedgerEntry({
            userId: ownerUserId, supplierId: resolvedSupplier.id, date: purchaseDate, type: 'DEBIT', entryKind: 'PAYMENT',
            amount: entryPayAmt, referenceNumber: paymentNumber, purchaseId: existingPurchase.id,
            paymentMethod: payDoc.method, accountId: resolvedPayAcc.accountId, accountName: resolvedPayAcc.accountName,
            utr: payDoc.utr, note: payNoteText
          }, conn);
        }
        needsBalanceSync = true;
      }
    }

    const saved = await purchasesRepo.updatePurchase(existingPurchase.id, ownerUserId, {
      supplierInvoiceNumber: body.supplierInvoiceNumber !== undefined ? String(body.supplierInvoiceNumber).trim() : existingPurchase.supplierInvoiceNumber,
      date: purchaseDate, dueDate: computedDueDate, supplier: resolvedSupplier, items: breakdown.calculatedItems,
      subTotal: breakdown.subTotal, taxTotal: breakdown.taxTotal, cgst: breakdown.cgst, sgst: breakdown.sgst, igst: breakdown.igst,
      isInterState, discountType: breakdown.discountType, discountValue: breakdown.discountValue, discount: breakdown.discountAmount,
      shippingCharges: breakdown.shippingFee,
      ...(body.shippingDetails !== undefined ? { shippingDetails: String(body.shippingDetails).trim() } : {}),
      paymentTerm: paymentTerm || 'Due on Receipt', grandTotal: breakdown.grandTotal, paymentMode,
      paymentAccountId: nextPayAccId, paymentAccountName: nextPayAccName, paidAmount: totalPaid, dueAmount,
      returnedCreditApplied, payments: finalPayments, updateProductCost, status: finalStatus,
      ...(body.notes !== undefined ? { notes: String(body.notes).trim() } : {})
    }, conn);

    if (oldSupplierId && oldSupplierId !== 'walk-in') await recalculateSupplierBalance(oldSupplierId, ownerUserId, conn);
    if (resolvedSupplier?.id && resolvedSupplier.id !== 'walk-in' && resolvedSupplier.id !== oldSupplierId) {
      await recalculateSupplierBalance(resolvedSupplier.id, ownerUserId, conn);
    }
    return saved;
  });

  if (needsBalanceSync) await syncStoredAccountBalances(ownerUserId);
  return updated;
}

export async function deletePurchaseForUser({ purchase }) {
  const ownerUserId = purchase.userId;
  const wasDraft = purchase.status === 'DRAFT';
  let needsBalanceSync = false;

  await withTransaction(async (conn) => {
    if (!wasDraft) {
      await rollbackUnitsForPurchase({ userId: ownerUserId, purchase }, conn);
      const oldProductsById = await loadProductsMapForItems(purchase.items, ownerUserId, conn);
      const oldTrackedIds = new Set();
      for (const oldIt of purchase.items || []) {
        const p = oldIt.id ? oldProductsById.get(String(oldIt.id)) : null;
        if ((p && p.trackingType && p.trackingType !== 'none') || (oldIt.trackingType && oldIt.trackingType !== 'none')) {
          oldTrackedIds.add(String(oldIt.id));
        }
      }
      await adjustPurchaseStockAndCost({ items: purchase.items, userId: ownerUserId, direction: -1, updateCost: false, skipStockProductIds: oldTrackedIds }, conn);
    }

    await purchasesRepo.deleteSupplierLedgerByPurchase(ownerUserId, purchase.id, 'PURCHASE', conn);
    const entryPayments = await purchasesRepo.listPurchasePaymentsByUser(ownerUserId, { purchaseId: purchase.id, source: 'entry' }, conn);
    for (const ep of entryPayments) {
      await purchasesRepo.deleteSupplierLedgerByReference(ownerUserId, ep.paymentNumber, null, conn);
      await purchasesRepo.deletePurchasePaymentById(ep.id, ownerUserId, conn);
    }
    if (entryPayments.length > 0) needsBalanceSync = true;

    const allPayments = await purchasesRepo.listPurchasePaymentsByUser(ownerUserId, {}, conn);
    for (const lp of allPayments) {
      const hasMatch = (lp.allocations || []).some((a) => String(a.purchaseId) === String(purchase.id));
      if (!hasMatch) continue;
      const nextAllocs = (lp.allocations || []).filter((a) => String(a.purchaseId) !== String(purchase.id));
      await purchasesRepo.updatePurchasePayment(lp.id, ownerUserId, {
        allocations: nextAllocs,
        ...(String(lp.purchaseId) === String(purchase.id)
          ? { purchaseId: nextAllocs[0]?.purchaseId || '', purchaseNumber: nextAllocs[0]?.purchaseNumber || '' }
          : {})
      }, conn);
    }

    await purchasesRepo.deletePurchaseById(purchase.id, ownerUserId, conn);
    if (purchase.supplier?.id && purchase.supplier.id !== 'walk-in') {
      await recalculateSupplierBalance(purchase.supplier.id, ownerUserId, conn);
    }
  });

  if (needsBalanceSync) await syncStoredAccountBalances(ownerUserId);
}

async function revertPurchasePaymentAllocations({ payment }, conn = null) {
  const ownerUserId = payment.userId;
  const allocMap = new Map();
  for (const alloc of payment.allocations || []) {
    const pid = String(alloc?.purchaseId || '');
    if (pid && isValidId(pid)) {
      allocMap.set(pid, round2((allocMap.get(pid) || 0) + (Number(alloc.amount) || 0)));
    }
  }
  const fallbackPid = String(payment.purchaseId || '');
  if (fallbackPid && isValidId(fallbackPid) && !allocMap.has(fallbackPid)) allocMap.set(fallbackPid, 0);

  for (const [pid, allocAmt] of allocMap.entries()) {
    const pDoc = await purchasesRepo.findPurchaseById(pid, ownerUserId, conn);
    if (!pDoc) continue;
    const embeddedSum = round2((pDoc.payments || []).filter((p) => p.paymentNumber === payment.paymentNumber).reduce((s, p) => s + (Number(p.amount) || 0), 0));
    const subtractAmt = allocAmt > 0 ? allocAmt : embeddedSum;
    const nextPaid = Math.max(0, round2((Number(pDoc.paidAmount) || 0) - subtractAmt));
    const nextDue = Math.max(0, round2(pDoc.grandTotal - nextPaid - (Number(pDoc.returnedCreditApplied) || 0)));
    await purchasesRepo.updatePurchase(pDoc.id, ownerUserId, {
      paidAmount: nextPaid,
      dueAmount: nextDue,
      status: pDoc.status === 'DRAFT' ? 'DRAFT' : (nextDue === 0 ? 'COMPLETED' : (nextPaid > 0 ? 'PAID_PARTIAL' : 'UNPAID')),
      payments: (pDoc.payments || []).filter((p) => p.paymentNumber !== payment.paymentNumber)
    }, conn);
  }
}

async function allocatePurchasePaymentAcrossBills({
  targetUserId, paymentNumber, paymentId = '', payDate, method, accountId = '', accountName = '',
  note = '', cleanUtr = '', numericAmount, resolvedSupplierId = 'walk-in', targetPurchase = null, allocationMode = 'fifo'
}, conn = null) {
  const allocations = [];
  let remaining = numericAmount;

  const applyToBill = async (doc, amt) => {
    const currentDue = Math.max(0, round2(doc.grandTotal - (Number(doc.paidAmount) || 0) - (Number(doc.returnedCreditApplied) || 0)));
    const applyAmt = round2(Math.min(amt, currentDue));
    if (applyAmt <= 0) return 0;
    const nextPaid = round2((Number(doc.paidAmount) || 0) + applyAmt);
    const nextDue = Math.max(0, round2(doc.grandTotal - nextPaid - (Number(doc.returnedCreditApplied) || 0)));
    await purchasesRepo.updatePurchase(doc.id, targetUserId, {
      paidAmount: nextPaid,
      dueAmount: nextDue,
      status: nextDue === 0 ? 'COMPLETED' : 'PAID_PARTIAL',
      payments: [...(doc.payments || []), {
        paymentId, paymentNumber, method, accountId, accountName, amount: applyAmt, date: payDate, note: note || `Payment ${paymentNumber}`, utr: cleanUtr
      }]
    }, conn);
    allocations.push({ purchaseId: doc.id, purchaseNumber: doc.purchaseNumber, amount: applyAmt });
    return applyAmt;
  };

  if (targetPurchase) {
    const applied = await applyToBill(targetPurchase, remaining);
    remaining = round2(remaining - applied);
    if (applied <= 0 && (!resolvedSupplierId || resolvedSupplierId === 'walk-in')) {
      throw new Error(`Purchase ${targetPurchase.purchaseNumber} already has zero balance due.`);
    }
  } else if (allocationMode !== 'on_account' && resolvedSupplierId && resolvedSupplierId !== 'walk-in') {
    const openBills = (await purchasesRepo.listPurchasesByUser(targetUserId, { supplierId: resolvedSupplierId, openOnly: true }, conn))
      .sort((a, b) => new Date(a.date) - new Date(b.date));
    for (const bill of openBills) {
      if (remaining <= 0) break;
      remaining = round2(remaining - await applyToBill(bill, remaining));
    }
  }

  const effectiveAmount = targetPurchase && (!resolvedSupplierId || resolvedSupplierId === 'walk-in')
    ? round2(allocations.reduce((s, a) => s + a.amount, 0))
    : numericAmount;
  return { allocations, effectiveAmount };
}

function buildDefaultPaymentNote(allocations = [], method = 'Cash') {
  if (allocations.length === 1) return `Payment for ${allocations[0].purchaseNumber} (${method})`;
  if (allocations.length > 1) return `Allocated across ${allocations.length} purchase bills (${method})`;
  return `Supplier Payment (${method})`;
}

export async function recordPurchasePaymentForUser({
  targetUserId, supplierId = 'walk-in', purchaseId = '', amount, method = 'Cash',
  paymentAccountId = '', paymentAccountName = '', accountId = '', accountName = '',
  date, utr = '', reference = '', note = '', allocationMode = 'fifo'
}) {
  const numericAmount = round2(amount);
  if (!numericAmount || numericAmount <= 0) throw new Error('Valid positive payment amount is required');
  const payDate = parseDateOrNow(date);
  const cleanUtr = String(utr || '').trim();
  const cleanRef = String(reference || '').trim();

  const resolvedAcc = await resolvePaymentAccountForUser({
    userId: targetUserId, paymentMode: method, paymentAccountId: paymentAccountId || accountId || '', paymentAccountName: paymentAccountName || accountName || ''
  });

  const result = await withTransaction(async (conn) => {
    const paymentNumber = await generateNextPaddedSequence('purchase_payments', 'payment_number', 'PPAY-', targetUserId, conn);
    let resolvedSupplierId = supplierId || 'walk-in';
    let resolvedSupplierName = 'Walk-in Supplier';
    let resolvedSupplierPhone = '';

    let targetPurchase = null;
    if (purchaseId) {
      targetPurchase = isValidId(purchaseId)
        ? await purchasesRepo.findPurchaseById(purchaseId, targetUserId, conn)
        : await purchasesRepo.findPurchaseByNumber(targetUserId, purchaseId, conn);
      if (!targetPurchase) throw new Error('Purchase invoice not found');
      if (targetPurchase.status === 'DRAFT') throw new Error('Cannot record payment for a draft purchase order. Convert it to a Purchase Invoice first.');
      if (cleanUtr && (targetPurchase.payments || []).some((p) => p.utr && p.utr === cleanUtr)) {
        throw new Error(`Duplicate UTR/Reference ${cleanUtr} already recorded on ${targetPurchase.purchaseNumber}`);
      }
      resolvedSupplierId = targetPurchase.supplier?.id || resolvedSupplierId;
      resolvedSupplierName = targetPurchase.supplier?.name || resolvedSupplierName;
      resolvedSupplierPhone = targetPurchase.supplier?.phone || resolvedSupplierPhone;
    }

    if (resolvedSupplierId && resolvedSupplierId !== 'walk-in' && isValidId(resolvedSupplierId)) {
      const sup = await purchasesRepo.findSupplierById(resolvedSupplierId, targetUserId, conn);
      if (sup) { resolvedSupplierName = sup.name; resolvedSupplierPhone = sup.phone || ''; }
    }

    const { allocations, effectiveAmount } = await allocatePurchasePaymentAcrossBills({
      targetUserId, paymentNumber, payDate, method: resolvedAcc.paymentMode,
      accountId: resolvedAcc.accountId, accountName: resolvedAcc.accountName,
      note, cleanUtr, numericAmount, resolvedSupplierId, targetPurchase, allocationMode
    }, conn);

    const finalNote = String(note || '').trim() || buildDefaultPaymentNote(allocations, resolvedAcc.paymentMode);
    const paymentDoc = await purchasesRepo.createPurchasePayment({
      userId: targetUserId, paymentNumber, date: payDate,
      supplierId: resolvedSupplierId, supplierName: resolvedSupplierName, supplierPhone: resolvedSupplierPhone,
      purchaseId: allocations[0]?.purchaseId || (targetPurchase?.id || ''),
      purchaseNumber: allocations[0]?.purchaseNumber || (targetPurchase?.purchaseNumber || ''),
      amount: effectiveAmount, method: resolvedAcc.paymentMode,
      accountId: resolvedAcc.accountId, accountName: resolvedAcc.accountName,
      utr: cleanUtr, reference: cleanRef || allocations.map((a) => a.purchaseNumber).join(', '),
      note: finalNote, source: 'payment', allocations
    }, conn);

    for (const alloc of allocations) {
      const bill = await purchasesRepo.findPurchaseById(alloc.purchaseId, targetUserId, conn);
      if (!bill) continue;
      const nextPayments = (bill.payments || []).map((p) =>
        p.paymentNumber === paymentNumber ? { ...p, paymentId: paymentDoc.id } : p
      );
      await purchasesRepo.updatePurchase(bill.id, targetUserId, { payments: nextPayments }, conn);
    }

    let updatedSupplier = null;
    if (resolvedSupplierId && resolvedSupplierId !== 'walk-in' && isValidId(resolvedSupplierId)) {
      await purchasesRepo.createSupplierLedgerEntry({
        userId: targetUserId, supplierId: resolvedSupplierId, date: payDate, type: 'DEBIT', entryKind: 'PAYMENT',
        amount: effectiveAmount, referenceNumber: paymentNumber, purchaseId: allocations[0]?.purchaseId || '',
        paymentMethod: resolvedAcc.paymentMode, accountId: resolvedAcc.accountId, accountName: resolvedAcc.accountName,
        utr: cleanUtr, note: cleanUtr ? `${finalNote} • Ref: ${cleanUtr}` : finalNote
      }, conn);
      updatedSupplier = await recalculateSupplierBalance(resolvedSupplierId, targetUserId, conn);
    }
    const updatedPurchase = targetPurchase ? await purchasesRepo.findPurchaseById(targetPurchase.id, targetUserId, conn) : null;
    return { payment: paymentDoc, purchase: updatedPurchase, supplier: updatedSupplier, allocations };
  });

  await syncStoredAccountBalances(targetUserId);
  return result;
}

export async function updatePurchasePaymentForUser({ payment, body = {} }) {
  const ownerUserId = payment.userId;
  const numericAmount = round2(body.amount !== undefined ? body.amount : payment.amount);
  if (!numericAmount || numericAmount <= 0) throw new Error('Valid positive payment amount is required');

  const oldSupplierId = String(payment.supplierId || 'walk-in');
  let resolvedSupplierId = body.supplierId !== undefined ? (String(body.supplierId || '').trim() || 'walk-in') : oldSupplierId;
  let resolvedSupplierName = resolvedSupplierId === oldSupplierId ? (payment.supplierName || 'Walk-in Supplier') : 'Walk-in Supplier';
  let resolvedSupplierPhone = resolvedSupplierId === oldSupplierId ? (payment.supplierPhone || '') : '';
  const method = body.method !== undefined ? (String(body.method || 'Cash').trim() || 'Cash') : (payment.method || 'Cash');
  const payDate = body.date !== undefined ? parseDateOrNow(body.date) : (payment.date || new Date());
  const cleanUtr = body.utr !== undefined ? String(body.utr || '').trim() : String(payment.utr || '').trim();
  const cleanRef = body.reference !== undefined ? String(body.reference || '').trim() : '';

  let nextPurchaseId = '';
  let resolvedAllocMode = 'fifo';
  if (payment.source === 'entry' && payment.purchaseId && body.purchaseId === undefined) {
    nextPurchaseId = String(payment.purchaseId);
    resolvedAllocMode = 'specific';
  } else if (body.purchaseId !== undefined) {
    nextPurchaseId = String(body.purchaseId || '').trim();
    resolvedAllocMode = body.allocationMode || (nextPurchaseId ? 'specific' : 'fifo');
  } else if (body.allocationMode !== undefined) {
    resolvedAllocMode = body.allocationMode;
    nextPurchaseId = resolvedAllocMode === 'specific' ? String(payment.purchaseId || payment.allocations?.[0]?.purchaseId || '') : '';
  } else if (resolvedSupplierId === oldSupplierId && (payment.allocations || []).length === 1) {
    nextPurchaseId = String(payment.allocations[0].purchaseId || payment.purchaseId || '');
    resolvedAllocMode = nextPurchaseId ? 'specific' : 'fifo';
  } else if (resolvedSupplierId === oldSupplierId && payment.purchaseId && (payment.allocations || []).length === 0) {
    nextPurchaseId = String(payment.purchaseId);
    resolvedAllocMode = 'specific';
  } else {
    resolvedAllocMode = resolvedSupplierId !== 'walk-in' ? 'fifo' : 'on_account';
  }

  const rawNote = body.note !== undefined ? String(body.note || '').trim() : String(payment.note || '').trim();
  const hasExplicitAcc = body.paymentAccountId !== undefined || body.accountId !== undefined;
  const requestedAccId = hasExplicitAcc
    ? String(body.paymentAccountId ?? body.accountId ?? '').trim()
    : (body.method !== undefined && String(body.method || '').trim() !== String(payment.method || '').trim() ? '' : String(payment.accountId || '').trim());
  const requestedAccName = hasExplicitAcc || body.paymentAccountName !== undefined || body.accountName !== undefined
    ? String(body.paymentAccountName ?? body.accountName ?? '').trim()
    : String(payment.accountName || '').trim();
  const resolvedAcc = await resolvePaymentAccountForUser({ userId: ownerUserId, paymentMode: method, paymentAccountId: requestedAccId, paymentAccountName: requestedAccName });

  const result = await withTransaction(async (conn) => {
    let targetPurchase = null;
    if (nextPurchaseId) {
      targetPurchase = isValidId(nextPurchaseId)
        ? await purchasesRepo.findPurchaseById(nextPurchaseId, ownerUserId, conn)
        : await purchasesRepo.findPurchaseByNumber(ownerUserId, nextPurchaseId, conn);
      if (!targetPurchase) throw new Error('Purchase invoice not found');
      if (targetPurchase.status === 'DRAFT') throw new Error('Cannot record payment for a draft purchase order. Convert it to a Purchase Invoice first.');
      if (cleanUtr && (targetPurchase.payments || []).some((p) => p.paymentNumber !== payment.paymentNumber && p.utr && p.utr === cleanUtr)) {
        throw new Error(`Duplicate UTR/Reference ${cleanUtr} already recorded on ${targetPurchase.purchaseNumber}`);
      }
      if (body.supplierId === undefined && targetPurchase.supplier?.id) {
        resolvedSupplierId = targetPurchase.supplier.id;
        resolvedSupplierName = targetPurchase.supplier.name || resolvedSupplierName;
        resolvedSupplierPhone = targetPurchase.supplier.phone || resolvedSupplierPhone;
      }
    }
    if (resolvedSupplierId && resolvedSupplierId !== 'walk-in') {
      if (!isValidId(resolvedSupplierId)) throw new Error('Supplier not found');
      const sup = await purchasesRepo.findSupplierById(resolvedSupplierId, ownerUserId, conn);
      if (!sup) throw new Error('Supplier not found');
      resolvedSupplierName = sup.name;
      resolvedSupplierPhone = sup.phone || '';
    }

    await revertPurchasePaymentAllocations({ payment }, conn);
    const reloadedTarget = targetPurchase ? await purchasesRepo.findPurchaseById(targetPurchase.id, ownerUserId, conn) : null;
    const { allocations, effectiveAmount } = await allocatePurchasePaymentAcrossBills({
      targetUserId: ownerUserId, paymentNumber: payment.paymentNumber, paymentId: payment.id, payDate,
      method: resolvedAcc.paymentMode, accountId: resolvedAcc.accountId, accountName: resolvedAcc.accountName,
      note: rawNote, cleanUtr, numericAmount, resolvedSupplierId, targetPurchase: reloadedTarget, allocationMode: resolvedAllocMode
    }, conn);

    const finalNote = rawNote || buildDefaultPaymentNote(allocations, resolvedAcc.paymentMode);
    const updatedPayment = await purchasesRepo.updatePurchasePayment(payment.id, ownerUserId, {
      date: payDate, supplierId: resolvedSupplierId, supplierName: resolvedSupplierName, supplierPhone: resolvedSupplierPhone,
      purchaseId: allocations[0]?.purchaseId || (reloadedTarget?.id || ''),
      purchaseNumber: allocations[0]?.purchaseNumber || (reloadedTarget?.purchaseNumber || ''),
      amount: effectiveAmount, method: resolvedAcc.paymentMode,
      accountId: resolvedAcc.accountId, accountName: resolvedAcc.accountName,
      utr: cleanUtr, reference: cleanRef || allocations.map((a) => a.purchaseNumber).join(', '),
      note: finalNote, allocations
    }, conn);

    await purchasesRepo.deleteSupplierLedgerByReference(ownerUserId, payment.paymentNumber, null, conn);
    let updatedSupplier = null;
    if (oldSupplierId && oldSupplierId !== 'walk-in' && oldSupplierId !== resolvedSupplierId) {
      await recalculateSupplierBalance(oldSupplierId, ownerUserId, conn);
    }
    if (resolvedSupplierId && resolvedSupplierId !== 'walk-in' && isValidId(resolvedSupplierId)) {
      await purchasesRepo.createSupplierLedgerEntry({
        userId: ownerUserId, supplierId: resolvedSupplierId, date: payDate, type: 'DEBIT', entryKind: 'PAYMENT',
        amount: effectiveAmount, referenceNumber: payment.paymentNumber, purchaseId: allocations[0]?.purchaseId || '',
        paymentMethod: resolvedAcc.paymentMode, accountId: resolvedAcc.accountId, accountName: resolvedAcc.accountName,
        utr: cleanUtr, note: cleanUtr ? `${finalNote} • Ref: ${cleanUtr}` : finalNote
      }, conn);
      updatedSupplier = await recalculateSupplierBalance(resolvedSupplierId, ownerUserId, conn);
    }
    const updatedPurchase = reloadedTarget ? await purchasesRepo.findPurchaseById(reloadedTarget.id, ownerUserId, conn) : null;
    return { payment: updatedPayment, purchase: updatedPurchase, supplier: updatedSupplier, allocations };
  });

  await syncStoredAccountBalances(ownerUserId);
  return result;
}

export async function deletePurchasePaymentForUser({ payment }) {
  const ownerUserId = payment.userId;
  const supplier = await withTransaction(async (conn) => {
    await revertPurchasePaymentAllocations({ payment }, conn);
    await purchasesRepo.deleteSupplierLedgerByReference(ownerUserId, payment.paymentNumber, null, conn);
    await purchasesRepo.deletePurchasePaymentById(payment.id, ownerUserId, conn);
    if (payment.supplierId && payment.supplierId !== 'walk-in') {
      return recalculateSupplierBalance(payment.supplierId, ownerUserId, conn);
    }
    return null;
  });
  await syncStoredAccountBalances(ownerUserId);
  return { supplier };
}

export async function createPurchaseReturnForUser({ targetUserId, body }) {
  const {
    originalPurchaseId = '', originalPurchaseNumber = '', purchaseDate: inputPurchaseDate,
    supplier, items, refundMode = 'Adjust Payable', adjustLedger = true,
    isInterState = false, reason = '', notes = '', date: inputDate
  } = body;

  if (!items || !Array.isArray(items) || items.length === 0) {
    throw new Error('Purchase return must include at least one item');
  }
  const breakdown = computePurchaseReturnBreakdown({ items, isInterState });
  if (breakdown.calculatedItems.length === 0) {
    throw new Error('Return quantities must be greater than zero');
  }

  return withTransaction(async (conn) => {
    const returnNumber = await generateNextPaddedSequence('purchase_returns', 'return_number', 'PR-', targetUserId, conn);
    const retDate = parseDateOrNow(inputDate);
    let validPurchaseDate = inputPurchaseDate ? parseDateOrNow(inputPurchaseDate) : null;
    let targetSupplier = await resolveSupplierDetails(supplier, targetUserId, conn);
    let supplierInvoiceNumber = '';
    let appliedToPurchaseDue = 0;

    const unitTrackedIds = new Set(
      breakdown.calculatedItems.filter((it) => Array.isArray(it.unitIds) && it.unitIds.length > 0 && it.id).map((it) => String(it.id))
    );
    if (unitTrackedIds.size > 0) {
      await returnUnitsToSupplier({ userId: targetUserId, items: breakdown.calculatedItems, purchaseReturnId: '', returnNumber, returnDate: retDate }, conn);
    }
    await adjustPurchaseStockAndCost({ items: breakdown.calculatedItems, userId: targetUserId, direction: -1, updateCost: false, skipStockProductIds: unitTrackedIds }, conn);

    const shouldAdjustPayable = Boolean(adjustLedger || refundMode === 'Adjust Payable' || refundMode === 'Debit Note');
    if (originalPurchaseId || originalPurchaseNumber) {
      const origPur = (originalPurchaseId && isValidId(originalPurchaseId))
        ? await purchasesRepo.findPurchaseById(originalPurchaseId, targetUserId, conn)
        : await purchasesRepo.findPurchaseByNumber(targetUserId, originalPurchaseNumber, conn);
      if (origPur) {
        if ((!supplier || !supplier.name) && origPur.supplier) targetSupplier = origPur.supplier;
        if (!validPurchaseDate && origPur.date) validPurchaseDate = origPur.date;
        supplierInvoiceNumber = origPur.supplierInvoiceNumber || '';

        const nextRet = round2((Number(origPur.returnedAmount) || 0) + breakdown.grandTotal);
        const patch = {
          returnedAmount: nextRet,
          returnStatus: nextRet >= origPur.grandTotal ? 'FULL_RETURN' : 'PARTIAL_RETURN'
        };
        if (shouldAdjustPayable && origPur.dueAmount > 0) {
          appliedToPurchaseDue = round2(Math.min(origPur.dueAmount, breakdown.grandTotal));
          const nextCredit = round2((Number(origPur.returnedCreditApplied) || 0) + appliedToPurchaseDue);
          const nextDue = Math.max(0, round2(origPur.grandTotal - (Number(origPur.paidAmount) || 0) - nextCredit));
          patch.returnedCreditApplied = nextCredit;
          patch.dueAmount = nextDue;
          if (origPur.status !== 'DRAFT') {
            patch.status = nextDue === 0 ? 'COMPLETED' : ((Number(origPur.paidAmount) || 0) > 0 ? 'PAID_PARTIAL' : 'UNPAID');
          }
        }
        await purchasesRepo.updatePurchase(origPur.id, targetUserId, patch, conn);
      }
    }

    const hasRegisteredSupplier = targetSupplier?.id && targetSupplier.id !== 'walk-in' && isValidId(targetSupplier.id);
    const ledgerAdjusted = Boolean(shouldAdjustPayable && hasRegisteredSupplier);

    const newReturn = await purchasesRepo.createPurchaseReturn({
      userId: targetUserId, returnNumber, date: retDate, purchaseDate: validPurchaseDate,
      originalPurchaseId: originalPurchaseId || '', originalPurchaseNumber: originalPurchaseNumber || '',
      supplierInvoiceNumber, supplier: targetSupplier, items: breakdown.calculatedItems,
      subtotalGross: breakdown.subtotalGross, discount: breakdown.discount, subTotal: breakdown.subTotal,
      taxTotal: breakdown.taxTotal, cgst: breakdown.cgst, sgst: breakdown.sgst, igst: breakdown.igst,
      isInterState: Boolean(isInterState), grandTotal: breakdown.grandTotal,
      refundMode, adjustLedger: ledgerAdjusted, appliedToPurchaseDue,
      reason: String(reason || '').trim(), notes: String(notes || '').trim()
    }, conn);

    if (ledgerAdjusted) {
      await purchasesRepo.createSupplierLedgerEntry({
        userId: targetUserId, supplierId: targetSupplier.id, date: retDate, type: 'DEBIT', entryKind: 'RETURN',
        amount: breakdown.grandTotal, referenceNumber: returnNumber, purchaseId: originalPurchaseId || '',
        paymentMethod: refundMode, note: originalPurchaseNumber ? `Purchase Return (${originalPurchaseNumber})` : 'Purchase Return Debit Note'
      }, conn);
      await recalculateSupplierBalance(targetSupplier.id, targetUserId, conn);
    }
    return newReturn;
  });
}

export async function deletePurchaseReturnForUser({ purchaseReturn }) {
  const ownerUserId = purchaseReturn.userId;
  await withTransaction(async (conn) => {
    const unitTrackedIds = new Set(
      (purchaseReturn.items || []).filter((it) => Array.isArray(it.unitIds) && it.unitIds.length > 0 && it.id).map((it) => String(it.id))
    );
    if (unitTrackedIds.size > 0) {
      await revertUnitsFromPurchaseReturn({
        userId: ownerUserId, items: purchaseReturn.items,
        purchaseReturnId: String(purchaseReturn.id || ''), returnNumber: purchaseReturn.returnNumber
      }, conn);
    }
    await adjustPurchaseStockAndCost({ items: purchaseReturn.items, userId: ownerUserId, direction: 1, updateCost: false, skipStockProductIds: unitTrackedIds }, conn);

    if (purchaseReturn.originalPurchaseId || purchaseReturn.originalPurchaseNumber) {
      const origPur = (purchaseReturn.originalPurchaseId && isValidId(purchaseReturn.originalPurchaseId))
        ? await purchasesRepo.findPurchaseById(purchaseReturn.originalPurchaseId, ownerUserId, conn)
        : await purchasesRepo.findPurchaseByNumber(ownerUserId, purchaseReturn.originalPurchaseNumber, conn);
      if (origPur) {
        const nextRet = Math.max(0, round2((Number(origPur.returnedAmount) || 0) - (Number(purchaseReturn.grandTotal) || 0)));
        const patch = {
          returnedAmount: nextRet,
          returnStatus: nextRet === 0 ? '' : (nextRet >= origPur.grandTotal ? 'FULL_RETURN' : 'PARTIAL_RETURN')
        };
        const appliedDue = Number(purchaseReturn.appliedToPurchaseDue) || 0;
        if (appliedDue > 0) {
          const nextCredit = Math.max(0, round2((Number(origPur.returnedCreditApplied) || 0) - appliedDue));
          const nextDue = Math.max(0, round2(origPur.grandTotal - (Number(origPur.paidAmount) || 0) - nextCredit));
          patch.returnedCreditApplied = nextCredit;
          patch.dueAmount = nextDue;
          if (origPur.status !== 'DRAFT') {
            patch.status = nextDue === 0 ? 'COMPLETED' : ((Number(origPur.paidAmount) || 0) > 0 ? 'PAID_PARTIAL' : 'UNPAID');
          }
        }
        await purchasesRepo.updatePurchase(origPur.id, ownerUserId, patch, conn);
      }
    }
    await purchasesRepo.deleteSupplierLedgerByReference(ownerUserId, purchaseReturn.returnNumber, null, conn);
    if (purchaseReturn.supplier?.id && purchaseReturn.supplier.id !== 'walk-in') {
      await recalculateSupplierBalance(purchaseReturn.supplier.id, ownerUserId, conn);
    }
    await purchasesRepo.deletePurchaseReturnById(purchaseReturn.id, ownerUserId, conn);
  });
}
