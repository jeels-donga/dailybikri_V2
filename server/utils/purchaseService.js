import mongoose from 'mongoose';
import Product from '../models/Product.js';
import Supplier from '../models/Supplier.js';
import SupplierLedgerEntry from '../models/SupplierLedgerEntry.js';
import Purchase from '../models/Purchase.js';
import PurchaseReturn from '../models/PurchaseReturn.js';
import PurchasePayment from '../models/PurchasePayment.js';
import Settings from '../models/Settings.js';
import {
  resolvePaymentAccountForUser,
  syncStoredAccountBalances
} from './cashBankService.js';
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
import { NON_STOCK_PRODUCT_TYPES } from '../../shared/productTypes.js';

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

async function loadProductsMapForItems(items = [], userId) {
  const validIds = Array.from(
    new Set((items || []).map((it) => String(it?.id || '')).filter((id) => mongoose.Types.ObjectId.isValid(id)))
  );
  if (validIds.length === 0) return new Map();
  const hasExplicitTracked = (items || []).some((it) => it?.trackingType && it.trackingType !== 'none');
  if (!hasExplicitTracked && mongoose.connection.readyState !== 1 && !Product.find?.mock) {
    return new Map();
  }
  const docs = await Product.find(
    { _id: { $in: validIds }, userId },
    'trackingType hasVariants name defaultWarrantyMonths warrantyStartsOn costPrice wholesalePrice variants.id variants.title variants.warrantyMonths'
  ).lean();
  return new Map((docs || []).map((p) => [String(p._id), p]));
}

export function parseDateOrNow(inputDate) {
  if (!inputDate) return new Date();
  const str = String(inputDate).trim();
  const d = new Date(str.includes('T') ? str : `${str}T12:00:00`);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

/**
 * Adjust inventory stock (and optionally update product/variant costPrice & sellingPrice) for purchase items.
 * direction = 1 adds stock (purchase received / return deleted)
 * direction = -1 removes stock (purchase deleted / purchase returned)
 */
export async function adjustPurchaseStockAndCost({
  items = [],
  userId,
  direction = 1,
  updateCost = false,
  skipStockProductIds = new Set()
}) {
  if (!Array.isArray(items) || !userId) return;

  for (const item of items) {
    const isStockManagedByUnits = skipStockProductIds.has(String(item.id || ''));
    const qty = isStockManagedByUnits ? 0 : (Number(item.quantity) || 0) * direction;
    if (!item.id || !mongoose.Types.ObjectId.isValid(item.id)) continue;

    if (item.variantId) {
      if (qty !== 0) {
        await Product.findOneAndUpdate(
          {
            _id: item.id,
            userId,
            trackQuantity: { $ne: false },
            productType: { $nin: NON_STOCK_PRODUCT_TYPES },
            variants: {
              $elemMatch: {
                id: item.variantId,
                trackQuantity: { $ne: false }
              }
            }
          },
          {
            $inc: {
              'variants.$.stock': qty,
              stock: qty
            }
          }
        );
      }

      if (direction > 0 && updateCost && item.updateCostPrice !== false && Number(item.price) >= 0) {
        const setFields = {
          'variants.$.costPrice': round2(item.price)
        };
        if (item.updateSellingPrice && Number(item.sellingPrice) > 0) {
          setFields['variants.$.sellingPrice'] = round2(item.sellingPrice);
        }
        await Product.findOneAndUpdate(
          { _id: item.id, userId, 'variants.id': item.variantId },
          { $set: setFields }
        );
      }
    } else {
      if (qty !== 0) {
        await Product.findOneAndUpdate(
          {
            _id: item.id,
            userId,
            trackQuantity: { $ne: false },
            productType: { $nin: NON_STOCK_PRODUCT_TYPES }
          },
          { $inc: { stock: qty } }
        );
      }
      if (direction > 0 && updateCost && item.updateCostPrice !== false && Number(item.price) >= 0) {
        const setFields = {
          costPrice: round2(item.price)
        };
        if (item.updateSellingPrice && Number(item.sellingPrice) > 0) {
          setFields.sellingPrice = round2(item.sellingPrice);
        }
        if (item.expiryDate) {
          setFields.expiryDate = String(item.expiryDate).trim();
        }
        await Product.findOneAndUpdate({ _id: item.id, userId }, { $set: setFields });
      }
    }
  }
}

export async function generateNextPurchaseNumber(userId) {
  let userSettings = await Settings.findOne({ userId });
  if (!userSettings) {
    userSettings = await Settings.create({
      userId,
      invoiceCounter: 1000,
      purchasePrefix: 'PUR',
      purchaseCounter: 1000
    });
  }

  const prefix = userSettings.purchasePrefix || 'PUR';
  const cleanPrefix = prefix.endsWith('-') ? prefix : `${prefix}-`;
  let nextCounter = (userSettings.purchaseCounter || 1000) + 1;
  let purchaseNumber = `${cleanPrefix}${nextCounter}`;

  while (await Purchase.findOne({ userId, purchaseNumber })) {
    nextCounter++;
    purchaseNumber = `${cleanPrefix}${nextCounter}`;
  }

  await Settings.findOneAndUpdate(
    { userId },
    { purchaseCounter: nextCounter }
  );

  return { purchaseNumber, nextCounter, cleanPrefix };
}

export async function generateNextPaddedSequence(Model, fieldName, prefix, userId) {
  const existingCount = await Model.countDocuments({ userId });
  let seq = existingCount + 1;
  let code = `${prefix}${String(seq).padStart(5, '0')}`;
  while (await Model.findOne({ userId, [fieldName]: code })) {
    seq++;
    code = `${prefix}${String(seq).padStart(5, '0')}`;
  }
  return code;
}

export async function resolveSupplierDetails(supplierInput, userId) {
  let resolved = {
    id: supplierInput?.id || 'walk-in',
    name: String(supplierInput?.name || '').trim() || 'Walk-in Supplier',
    phone: String(supplierInput?.phone || '').trim(),
    email: String(supplierInput?.email || '').trim(),
    gstin: String(supplierInput?.gstin || '').trim().toUpperCase(),
    address: String(supplierInput?.address || '').trim()
  };

  if (resolved.id && resolved.id !== 'walk-in' && mongoose.Types.ObjectId.isValid(resolved.id)) {
    const dbSup = await Supplier.findOne({ _id: resolved.id, userId }).lean();
    if (dbSup) {
      resolved = {
        id: dbSup._id.toString(),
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

export async function recalculateSupplierBalance(supplierId, userId) {
  if (!supplierId || supplierId === 'walk-in' || !mongoose.Types.ObjectId.isValid(supplierId)) {
    return null;
  }
  const entries = await SupplierLedgerEntry.find({ userId, supplierId }, 'type amount date').sort({ date: -1 });
  const balance = round2(
    entries.reduce((acc, e) => acc + (e.type === 'CREDIT' ? Number(e.amount) || 0 : -(Number(e.amount) || 0)), 0)
  );
  const lastTx = entries[0]?.date || new Date();
  return Supplier.findOneAndUpdate(
    { _id: supplierId, userId },
    { balance, lastTransactionDate: lastTx },
    { new: true }
  );
}

export async function createPurchaseForUser({ targetUserId, body }) {
  const {
    items,
    supplier,
    supplierInvoiceNumber = '',
    paymentMode = 'Cash',
    paymentAccountId = '',
    paymentAccountName = '',
    accountId = '',
    accountName = '',
    discount = 0,
    discountType = 'flat',
    discountValue = 0,
    shippingCharges = 0,
    shippingDetails = '',
    paymentTerm = 'Due on Receipt',
    dueDate: inputDueDate = null,
    isInterState = false,
    updateProductCost = true,
    notes = '',
    paidAmount: inputPaidAmount,
    paymentNote = '',
    utr = '',
    status: requestedStatus,
    date: inputDate
  } = body;

  if (!items || !Array.isArray(items) || items.length === 0) {
    throw new Error('Purchase must contain at least one item');
  }

  const breakdown = computePurchaseBreakdown({
    items,
    discount,
    discountType,
    discountValue,
    isInterState,
    shippingCharges
  });

  if (breakdown.calculatedItems.length === 0) {
    throw new Error('Purchase item quantities must be greater than zero');
  }

  const isDraft = String(requestedStatus || '').toUpperCase() === 'DRAFT';
  const purchaseDate = parseDateOrNow(inputDate);
  const computedDueDate = computeDueDate(purchaseDate, paymentTerm, inputDueDate);
  const resolvedSupplier = await resolveSupplierDetails(supplier, targetUserId);
  const { purchaseNumber } = await generateNextPurchaseNumber(targetUserId);

  const modeLower = String(paymentMode || 'Cash').toLowerCase();
  const isCreditMode = modeLower === 'credit' || modeLower === 'udhaar';

  let paidAmount = 0;
  let dueAmount = 0;
  let finalStatus = 'DRAFT';
  let unitPlans = [];
  let trackedProductIds = new Set();

  if (!isDraft) {
    const productsById = await loadProductsMapForItems(breakdown.calculatedItems, targetUserId);
    unitPlans = await validatePurchaseUnitsBeforeSave({
      userId: targetUserId,
      items: breakdown.calculatedItems,
      productsById
    });
    trackedProductIds = new Set(unitPlans.map((pl) => String(pl.product._id)));

    paidAmount = breakdown.grandTotal;
    if (inputPaidAmount !== undefined && inputPaidAmount !== '' && !Number.isNaN(Number(inputPaidAmount))) {
      paidAmount = Math.max(0, Math.min(breakdown.grandTotal, round2(inputPaidAmount)));
    } else if (isCreditMode) {
      paidAmount = 0;
    }
    dueAmount = Math.max(0, round2(breakdown.grandTotal - paidAmount));
    finalStatus = dueAmount === 0 ? 'COMPLETED' : (paidAmount > 0 ? 'PAID_PARTIAL' : 'UNPAID');
  }

  const newPurchase = await Purchase.create({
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
  });

  if (!isDraft) {
    if (unitPlans.length > 0) {
      try {
        await createUnitsFromPurchasePlans({
          userId: targetUserId,
          purchase: newPurchase,
          plans: unitPlans,
          supplier: resolvedSupplier,
          purchaseDate
        });
        newPurchase.items = breakdown.calculatedItems;
        newPurchase.markModified('items');
        await newPurchase.save();
      } catch (unitErr) {
        await Purchase.deleteOne({ _id: newPurchase._id }).catch(() => {});
        throw unitErr;
      }
    }

    await adjustPurchaseStockAndCost({
      items: breakdown.calculatedItems,
      userId: targetUserId,
      direction: 1,
      updateCost: updateProductCost !== false,
      skipStockProductIds: trackedProductIds
    });
  }

  if (!isDraft) {
    const hasRegisteredSupplier =
      resolvedSupplier.id &&
      resolvedSupplier.id !== 'walk-in' &&
      mongoose.Types.ObjectId.isValid(resolvedSupplier.id);

    if (hasRegisteredSupplier && breakdown.grandTotal > 0) {
      await SupplierLedgerEntry.create({
        userId: targetUserId,
        supplierId: resolvedSupplier.id,
        date: purchaseDate,
        type: 'CREDIT',
        entryKind: 'PURCHASE',
        amount: breakdown.grandTotal,
        referenceNumber: newPurchase.purchaseNumber,
        purchaseId: newPurchase.id,
        note: supplierInvoiceNumber
          ? `Purchase Bill #${supplierInvoiceNumber}`
          : `Purchase Invoice ${newPurchase.purchaseNumber}`
      });
    }

    if (paidAmount > 0) {
      const paymentNumber = await generateNextPaddedSequence(
        PurchasePayment,
        'paymentNumber',
        'PPAY-',
        targetUserId
      );
      const entryMethod = isCreditMode ? 'Cash' : (paymentMode || 'Cash');
      const resolvedPayAcc = await resolvePaymentAccountForUser({
        userId: targetUserId,
        paymentMode: entryMethod,
        paymentAccountId: paymentAccountId || accountId || '',
        paymentAccountName: paymentAccountName || accountName || ''
      });
      const payNoteText = String(paymentNote || '').trim() || `Paid on Purchase ${newPurchase.purchaseNumber}`;
      const payDoc = await PurchasePayment.create({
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
        allocations: [{
          purchaseId: newPurchase.id,
          purchaseNumber: newPurchase.purchaseNumber,
          amount: paidAmount
        }]
      });

      newPurchase.paymentAccountId = resolvedPayAcc.accountId;
      newPurchase.paymentAccountName = resolvedPayAcc.accountName;
      newPurchase.payments = [{
        paymentId: payDoc.id,
        paymentNumber,
        method: payDoc.method,
        accountId: resolvedPayAcc.accountId,
        accountName: resolvedPayAcc.accountName,
        amount: paidAmount,
        date: purchaseDate,
        note: payNoteText,
        utr: payDoc.utr
      }];
      await newPurchase.save();

      if (hasRegisteredSupplier) {
        await SupplierLedgerEntry.create({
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
        });
      }
      await syncStoredAccountBalances(targetUserId);
    }

    if (hasRegisteredSupplier) {
      await recalculateSupplierBalance(resolvedSupplier.id, targetUserId);
    }
  }

  return newPurchase;
}

export async function updatePurchaseForUser({ existingPurchase, body }) {
  const ownerUserId = existingPurchase.userId;
  const oldWasDraft = existingPurchase.status === 'DRAFT';

  // Compute breakdown & validate tracked units BEFORE rolling back existing ledger/units
  const items = body.items && Array.isArray(body.items) && body.items.length > 0
    ? body.items
    : existingPurchase.items;

  const isInterState = body.isInterState !== undefined
    ? Boolean(body.isInterState)
    : Boolean(existingPurchase.isInterState || existingPurchase.igst > 0);

  const breakdown = computePurchaseBreakdown({
    items,
    discount: body.discount !== undefined ? body.discount : existingPurchase.discount,
    discountType: body.discountType || existingPurchase.discountType || 'flat',
    discountValue: body.discountValue !== undefined ? body.discountValue : existingPurchase.discountValue,
    isInterState,
    shippingCharges: body.shippingCharges !== undefined ? body.shippingCharges : existingPurchase.shippingCharges
  });

  const isDraft = body.status !== undefined
    ? String(body.status).toUpperCase() === 'DRAFT'
    : oldWasDraft;

  const existingOwnedUnitIds = [];
  for (const oldIt of existingPurchase.items || []) {
    for (const u of oldIt.units || []) {
      if (u.unitId) existingOwnedUnitIds.push(String(u.unitId));
    }
  }

  let unitPlans = [];
  let trackedProductIds = new Set();
  if (!isDraft) {
    const productsById = await loadProductsMapForItems(breakdown.calculatedItems, ownerUserId);
    unitPlans = await validatePurchaseUnitsBeforeSave({
      userId: ownerUserId,
      items: breakdown.calculatedItems,
      productsById,
      excludeUnitIds: existingOwnedUnitIds
    });
    trackedProductIds = new Set(unitPlans.map((pl) => String(pl.product._id)));
  }

  // A sold/repaired tracked unit cannot be rewritten. In that case keep the
  // existing unit rows untouched and allow bill-level edits (date, supplier,
  // payment, etc.) as long as the IMEI/serial list is unchanged.
  let keepExistingUnits = false;
  if (!oldWasDraft && !isDraft) {
    const lockedEdit = await prepareLockedPurchaseUnitEdit({
      userId: ownerUserId,
      purchase: existingPurchase,
      items: breakdown.calculatedItems
    });
    keepExistingUnits = Boolean(lockedEdit);
  }

  // 1. Revert previous units & stock if it wasn't a draft (blocks if any unit is sold/repaired)
  if (!oldWasDraft) {
    if (!keepExistingUnits) {
      await rollbackUnitsForPurchase({ userId: ownerUserId, purchase: existingPurchase });
    }
    const oldProductsById = await loadProductsMapForItems(existingPurchase.items, ownerUserId);
    const oldTrackedIds = new Set();
    for (const oldIt of existingPurchase.items || []) {
      const p = oldIt.id ? oldProductsById.get(String(oldIt.id)) : null;
      if ((p && p.trackingType && p.trackingType !== 'none') || (oldIt.trackingType && oldIt.trackingType !== 'none')) {
        oldTrackedIds.add(String(oldIt.id));
      }
    }
    await adjustPurchaseStockAndCost({
      items: existingPurchase.items,
      userId: ownerUserId,
      direction: -1,
      updateCost: false,
      skipStockProductIds: oldTrackedIds
    });
  }

  // 2. Roll back old supplier PURCHASE ledger entry & entry-sourced initial payments
  const oldSupplierId = existingPurchase.supplier?.id;
  await SupplierLedgerEntry.deleteMany({
    userId: ownerUserId,
    purchaseId: existingPurchase.id,
    entryKind: 'PURCHASE'
  });

  const entryPayments = await PurchasePayment.find({
    userId: ownerUserId,
    purchaseId: existingPurchase.id,
    source: 'entry'
  });
  for (const ep of entryPayments) {
    await SupplierLedgerEntry.deleteMany({
      userId: ownerUserId,
      referenceNumber: ep.paymentNumber
    });
    await PurchasePayment.deleteOne({ _id: ep._id });
  }

  // Keep subsequent non-entry payments intact
  const subsequentPayments = (existingPurchase.payments || []).filter(
    (p) => !entryPayments.some((ep) => ep.paymentNumber === p.paymentNumber)
  );
  const subsequentPaidSum = round2(
    subsequentPayments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
  );

  const purchaseDate = body.date ? parseDateOrNow(body.date) : existingPurchase.date;
  const paymentTerm = body.paymentTerm !== undefined ? body.paymentTerm : existingPurchase.paymentTerm;
  const { dueDate: computedDueDate } = resolvePurchaseDueDateUpdate({
    currentDate: existingPurchase.date,
    currentPaymentTerm: existingPurchase.paymentTerm,
    currentDueDate: existingPurchase.dueDate,
    nextDate: purchaseDate,
    nextPaymentTerm: paymentTerm,
    submittedDueDate: body.dueDate
  });

  const resolvedSupplier = body.supplier
    ? await resolveSupplierDetails(body.supplier, ownerUserId)
    : existingPurchase.supplier;

  const paymentMode = body.paymentMode || existingPurchase.paymentMode || 'Cash';
  const modeLower = String(paymentMode).toLowerCase();
  const isCreditMode = modeLower === 'credit' || modeLower === 'udhaar';
  const updateProductCost = body.updateProductCost !== undefined
    ? Boolean(body.updateProductCost)
    : existingPurchase.updateProductCost !== false;

  let totalPaid = 0;
  let dueAmount = 0;
  let finalStatus = 'DRAFT';
  let finalPayments = [...subsequentPayments];
  const returnedCreditApplied = Math.min(breakdown.grandTotal, Number(existingPurchase.returnedCreditApplied) || 0);

  if (!isDraft) {
    if (!keepExistingUnits && unitPlans.length > 0) {
      await createUnitsFromPurchasePlans({
        userId: ownerUserId,
        purchase: existingPurchase,
        plans: unitPlans,
        supplier: resolvedSupplier,
        purchaseDate
      });
    }

    await adjustPurchaseStockAndCost({
      items: breakdown.calculatedItems,
      userId: ownerUserId,
      direction: 1,
      updateCost: updateProductCost,
      skipStockProductIds: trackedProductIds
    });

    const maxPayableAfterReturns = Math.max(0, round2(breakdown.grandTotal - returnedCreditApplied));
    let desiredTotalPaid = maxPayableAfterReturns;
    if (body.paidAmount !== undefined && body.paidAmount !== '' && !Number.isNaN(Number(body.paidAmount))) {
      desiredTotalPaid = Math.max(subsequentPaidSum, Math.min(maxPayableAfterReturns, round2(body.paidAmount)));
    } else if (isCreditMode) {
      desiredTotalPaid = Math.min(subsequentPaidSum, maxPayableAfterReturns);
    }

    const entryPayAmt = Math.max(0, round2(desiredTotalPaid - subsequentPaidSum));
    totalPaid = round2(subsequentPaidSum + entryPayAmt);
    dueAmount = Math.max(0, round2(breakdown.grandTotal - totalPaid - returnedCreditApplied));
    finalStatus = dueAmount === 0 ? 'COMPLETED' : (totalPaid > 0 ? 'PAID_PARTIAL' : 'UNPAID');

    const hasRegisteredSupplier =
      resolvedSupplier.id &&
      resolvedSupplier.id !== 'walk-in' &&
      mongoose.Types.ObjectId.isValid(resolvedSupplier.id);

    if (hasRegisteredSupplier && breakdown.grandTotal > 0) {
      await SupplierLedgerEntry.create({
        userId: ownerUserId,
        supplierId: resolvedSupplier.id,
        date: purchaseDate,
        type: 'CREDIT',
        entryKind: 'PURCHASE',
        amount: breakdown.grandTotal,
        referenceNumber: existingPurchase.purchaseNumber,
        purchaseId: existingPurchase.id,
        note: (body.supplierInvoiceNumber ?? existingPurchase.supplierInvoiceNumber)
          ? `Purchase Bill #${body.supplierInvoiceNumber ?? existingPurchase.supplierInvoiceNumber}`
          : `Purchase Invoice ${existingPurchase.purchaseNumber}`
      });
    }

    if (entryPayAmt > 0) {
      const paymentNumber = await generateNextPaddedSequence(
        PurchasePayment,
        'paymentNumber',
        'PPAY-',
        ownerUserId
      );
      const entryMethod = isCreditMode ? 'Cash' : paymentMode;
      const hasExplicitAcc = body.paymentAccountId !== undefined || body.accountId !== undefined;
      const reqAccId = hasExplicitAcc
        ? String(body.paymentAccountId ?? body.accountId ?? '').trim()
        : (String(entryMethod) === String(existingPurchase.paymentMode || 'Cash')
          ? String(existingPurchase.paymentAccountId || '').trim()
          : '');
      const reqAccName = hasExplicitAcc || body.paymentAccountName !== undefined || body.accountName !== undefined
        ? String(body.paymentAccountName ?? body.accountName ?? '').trim()
        : String(existingPurchase.paymentAccountName || '').trim();
      const resolvedPayAcc = await resolvePaymentAccountForUser({
        userId: ownerUserId,
        paymentMode: entryMethod,
        paymentAccountId: reqAccId,
        paymentAccountName: reqAccName
      });
      const payNoteText = String(body.paymentNote || '').trim() || `Paid on Purchase ${existingPurchase.purchaseNumber}`;
      const payDoc = await PurchasePayment.create({
        userId: ownerUserId,
        paymentNumber,
        date: purchaseDate,
        supplierId: resolvedSupplier.id,
        supplierName: resolvedSupplier.name,
        supplierPhone: resolvedSupplier.phone,
        purchaseId: existingPurchase.id,
        purchaseNumber: existingPurchase.purchaseNumber,
        amount: entryPayAmt,
        method: resolvedPayAcc.paymentMode,
        accountId: resolvedPayAcc.accountId,
        accountName: resolvedPayAcc.accountName,
        utr: String(body.utr || '').trim(),
        reference: existingPurchase.purchaseNumber,
        note: payNoteText,
        source: 'entry',
        allocations: [{
          purchaseId: existingPurchase.id,
          purchaseNumber: existingPurchase.purchaseNumber,
          amount: entryPayAmt
        }]
      });

      existingPurchase.paymentAccountId = resolvedPayAcc.accountId;
      existingPurchase.paymentAccountName = resolvedPayAcc.accountName;
      finalPayments = [
        {
          paymentId: payDoc.id,
          paymentNumber,
          method: payDoc.method,
          accountId: resolvedPayAcc.accountId,
          accountName: resolvedPayAcc.accountName,
          amount: entryPayAmt,
          date: purchaseDate,
          note: payNoteText,
          utr: payDoc.utr
        },
        ...subsequentPayments
      ];

      if (hasRegisteredSupplier) {
        await SupplierLedgerEntry.create({
          userId: ownerUserId,
          supplierId: resolvedSupplier.id,
          date: purchaseDate,
          type: 'DEBIT',
          entryKind: 'PAYMENT',
          amount: entryPayAmt,
          referenceNumber: paymentNumber,
          purchaseId: existingPurchase.id,
          paymentMethod: payDoc.method,
          accountId: resolvedPayAcc.accountId,
          accountName: resolvedPayAcc.accountName,
          utr: payDoc.utr,
          note: payNoteText
        });
      }
      await syncStoredAccountBalances(ownerUserId);
    } else {
      existingPurchase.paymentAccountId = '';
      existingPurchase.paymentAccountName = '';
      if (entryPayments.length > 0) {
        await syncStoredAccountBalances(ownerUserId);
      }
    }
  } else if (entryPayments.length > 0) {
    await syncStoredAccountBalances(ownerUserId);
  }

  existingPurchase.supplierInvoiceNumber = body.supplierInvoiceNumber !== undefined
    ? String(body.supplierInvoiceNumber).trim()
    : existingPurchase.supplierInvoiceNumber;
  existingPurchase.date = purchaseDate;
  existingPurchase.dueDate = computedDueDate;
  existingPurchase.supplier = resolvedSupplier;
  existingPurchase.items = breakdown.calculatedItems;
  existingPurchase.subTotal = breakdown.subTotal;
  existingPurchase.taxTotal = breakdown.taxTotal;
  existingPurchase.cgst = breakdown.cgst;
  existingPurchase.sgst = breakdown.sgst;
  existingPurchase.igst = breakdown.igst;
  existingPurchase.isInterState = isInterState;
  existingPurchase.discountType = breakdown.discountType;
  existingPurchase.discountValue = breakdown.discountValue;
  existingPurchase.discount = breakdown.discountAmount;
  existingPurchase.shippingCharges = breakdown.shippingFee;
  if (body.shippingDetails !== undefined) existingPurchase.shippingDetails = String(body.shippingDetails).trim();
  existingPurchase.paymentTerm = paymentTerm || 'Due on Receipt';
  existingPurchase.grandTotal = breakdown.grandTotal;
  existingPurchase.paymentMode = paymentMode;
  existingPurchase.paidAmount = totalPaid;
  existingPurchase.dueAmount = dueAmount;
  existingPurchase.returnedCreditApplied = returnedCreditApplied;
  existingPurchase.payments = finalPayments;
  existingPurchase.updateProductCost = updateProductCost;
  existingPurchase.status = finalStatus;
  if (body.notes !== undefined) existingPurchase.notes = String(body.notes).trim();

  await existingPurchase.save();

  if (oldSupplierId && oldSupplierId !== 'walk-in') {
    await recalculateSupplierBalance(oldSupplierId, ownerUserId);
  }
  if (resolvedSupplier?.id && resolvedSupplier.id !== 'walk-in' && resolvedSupplier.id !== oldSupplierId) {
    await recalculateSupplierBalance(resolvedSupplier.id, ownerUserId);
  }

  return existingPurchase;
}

export async function deletePurchaseForUser({ purchase }) {
  const ownerUserId = purchase.userId;
  const wasDraft = purchase.status === 'DRAFT';

  if (!wasDraft) {
    await rollbackUnitsForPurchase({ userId: ownerUserId, purchase });
    const oldProductsById = await loadProductsMapForItems(purchase.items, ownerUserId);
    const oldTrackedIds = new Set();
    for (const oldIt of purchase.items || []) {
      const p = oldIt.id ? oldProductsById.get(String(oldIt.id)) : null;
      if ((p && p.trackingType && p.trackingType !== 'none') || (oldIt.trackingType && oldIt.trackingType !== 'none')) {
        oldTrackedIds.add(String(oldIt.id));
      }
    }
    await adjustPurchaseStockAndCost({
      items: purchase.items,
      userId: ownerUserId,
      direction: -1,
      updateCost: false,
      skipStockProductIds: oldTrackedIds
    });
  }

  // Delete bill's PURCHASE credit ledger entry
  await SupplierLedgerEntry.deleteMany({
    userId: ownerUserId,
    purchaseId: purchase.id,
    entryKind: 'PURCHASE'
  });

  // Delete entry-sourced upfront payment & its ledger entry
  const entryPayments = await PurchasePayment.find({
    userId: ownerUserId,
    purchaseId: purchase.id,
    source: 'entry'
  });
  for (const ep of entryPayments) {
    await SupplierLedgerEntry.deleteMany({
      userId: ownerUserId,
      referenceNumber: ep.paymentNumber
    });
    await PurchasePayment.deleteOne({ _id: ep._id });
  }

  // Unlink subsequent allocations from this deleted purchase so supplier advance remains accurate
  const linkedPayments = await PurchasePayment.find({
    userId: ownerUserId,
    'allocations.purchaseId': purchase.id
  });
  for (const lp of linkedPayments) {
    lp.allocations = (lp.allocations || []).filter((a) => String(a.purchaseId) !== String(purchase.id));
    if (String(lp.purchaseId) === String(purchase.id)) {
      lp.purchaseId = lp.allocations[0]?.purchaseId || '';
      lp.purchaseNumber = lp.allocations[0]?.purchaseNumber || '';
    }
    await lp.save();
  }

  await Purchase.deleteOne({ _id: purchase._id });

  if (entryPayments.length > 0) {
    await syncStoredAccountBalances(ownerUserId);
  }

  if (purchase.supplier?.id && purchase.supplier.id !== 'walk-in') {
    await recalculateSupplierBalance(purchase.supplier.id, ownerUserId);
  }
}

async function revertPurchasePaymentAllocations({ payment }) {
  const ownerUserId = payment.userId;
  const allocMap = new Map();
  for (const alloc of payment.allocations || []) {
    const pid = String(alloc?.purchaseId || '');
    if (pid && mongoose.Types.ObjectId.isValid(pid)) {
      allocMap.set(pid, round2((allocMap.get(pid) || 0) + (Number(alloc.amount) || 0)));
    }
  }
  const fallbackPid = String(payment.purchaseId || '');
  if (fallbackPid && mongoose.Types.ObjectId.isValid(fallbackPid) && !allocMap.has(fallbackPid)) {
    allocMap.set(fallbackPid, 0);
  }

  for (const [pid, allocAmt] of allocMap.entries()) {
    const pDoc = await Purchase.findOne({ _id: pid, userId: ownerUserId });
    if (!pDoc) continue;

    const matchingEmbedded = (pDoc.payments || []).filter((p) => p.paymentNumber === payment.paymentNumber);
    const embeddedSum = round2(matchingEmbedded.reduce((s, p) => s + (Number(p.amount) || 0), 0));
    const subtractAmt = allocAmt > 0 ? allocAmt : embeddedSum;

    pDoc.paidAmount = Math.max(0, round2((Number(pDoc.paidAmount) || 0) - subtractAmt));
    pDoc.dueAmount = Math.max(
      0,
      round2(pDoc.grandTotal - pDoc.paidAmount - (Number(pDoc.returnedCreditApplied) || 0))
    );
    pDoc.status = pDoc.status === 'DRAFT'
      ? 'DRAFT'
      : (pDoc.dueAmount === 0 ? 'COMPLETED' : (pDoc.paidAmount > 0 ? 'PAID_PARTIAL' : 'UNPAID'));
    pDoc.payments = (pDoc.payments || []).filter((p) => p.paymentNumber !== payment.paymentNumber);
    await pDoc.save();
  }
}

async function allocatePurchasePaymentAcrossBills({
  targetUserId,
  paymentNumber,
  paymentId = '',
  payDate,
  method,
  accountId = '',
  accountName = '',
  note = '',
  cleanUtr = '',
  numericAmount,
  resolvedSupplierId = 'walk-in',
  targetPurchase = null,
  allocationMode = 'fifo'
}) {
  const allocations = [];
  let remainingToAllocate = numericAmount;

  const applyToPurchaseDoc = async (doc, amt) => {
    const currentDue = Math.max(
      0,
      round2(doc.grandTotal - (Number(doc.paidAmount) || 0) - (Number(doc.returnedCreditApplied) || 0))
    );
    const applyAmt = round2(Math.min(amt, currentDue));
    if (applyAmt <= 0) return 0;

    doc.paidAmount = round2((Number(doc.paidAmount) || 0) + applyAmt);
    doc.dueAmount = Math.max(0, round2(doc.grandTotal - doc.paidAmount - (Number(doc.returnedCreditApplied) || 0)));
    doc.status = doc.dueAmount === 0 ? 'COMPLETED' : 'PAID_PARTIAL';
    doc.payments = [
      ...(doc.payments || []),
      {
        paymentId,
        paymentNumber,
        method,
        accountId,
        accountName,
        amount: applyAmt,
        date: payDate,
        note: note || `Payment ${paymentNumber}`,
        utr: cleanUtr
      }
    ];
    await doc.save();
    allocations.push({
      purchaseId: doc.id,
      purchaseNumber: doc.purchaseNumber,
      amount: applyAmt
    });
    return applyAmt;
  };

  if (targetPurchase) {
    const applied = await applyToPurchaseDoc(targetPurchase, remainingToAllocate);
    remainingToAllocate = round2(remainingToAllocate - applied);
    if (applied <= 0 && (!resolvedSupplierId || resolvedSupplierId === 'walk-in')) {
      throw new Error(`Purchase ${targetPurchase.purchaseNumber} already has zero balance due.`);
    }
  } else if (
    allocationMode !== 'on_account' &&
    resolvedSupplierId &&
    resolvedSupplierId !== 'walk-in'
  ) {
    const openBills = await Purchase.find({
      userId: targetUserId,
      'supplier.id': resolvedSupplierId,
      status: { $in: ['UNPAID', 'PAID_PARTIAL'] },
      dueAmount: { $gt: 0 }
    }).sort({ date: 1, createdAt: 1 });

    for (const bill of openBills) {
      if (remainingToAllocate <= 0) break;
      const applied = await applyToPurchaseDoc(bill, remainingToAllocate);
      remainingToAllocate = round2(remainingToAllocate - applied);
    }
  }

  const effectiveAmount = targetPurchase && (!resolvedSupplierId || resolvedSupplierId === 'walk-in')
    ? round2(allocations.reduce((s, a) => s + a.amount, 0))
    : numericAmount;

  return { allocations, effectiveAmount };
}

function buildDefaultPaymentNote(allocations = [], method = 'Cash') {
  if (allocations.length === 1) {
    return `Payment for ${allocations[0].purchaseNumber} (${method})`;
  }
  if (allocations.length > 1) {
    return `Allocated across ${allocations.length} purchase bills (${method})`;
  }
  return `Supplier Payment (${method})`;
}

/**
 * Record a purchase payment: against a specific purchase bill, FIFO across supplier's open bills, or on-account.
 */
export async function recordPurchasePaymentForUser({
  targetUserId,
  supplierId = 'walk-in',
  purchaseId = '',
  amount,
  method = 'Cash',
  paymentAccountId = '',
  paymentAccountName = '',
  accountId = '',
  accountName = '',
  date,
  utr = '',
  reference = '',
  note = '',
  allocationMode = 'fifo' // 'specific' | 'fifo' | 'on_account'
}) {
  const numericAmount = round2(amount);
  if (!numericAmount || numericAmount <= 0) {
    throw new Error('Valid positive payment amount is required');
  }

  const payDate = parseDateOrNow(date);
  const cleanUtr = String(utr || '').trim();
  const cleanRef = String(reference || '').trim();
  const paymentNumber = await generateNextPaddedSequence(
    PurchasePayment,
    'paymentNumber',
    'PPAY-',
    targetUserId
  );

  let resolvedSupplierId = supplierId || 'walk-in';
  let resolvedSupplierName = 'Walk-in Supplier';
  let resolvedSupplierPhone = '';

  let targetPurchase = null;
  if (purchaseId) {
    const pQuery = mongoose.Types.ObjectId.isValid(purchaseId)
      ? { _id: purchaseId, userId: targetUserId }
      : { purchaseNumber: purchaseId, userId: targetUserId };
    targetPurchase = await Purchase.findOne(pQuery);
    if (!targetPurchase) {
      throw new Error('Purchase invoice not found');
    }
    if (targetPurchase.status === 'DRAFT') {
      throw new Error('Cannot record payment for a draft purchase order. Convert it to a Purchase Invoice first.');
    }
    if (cleanUtr && (targetPurchase.payments || []).some((p) => p.utr && p.utr === cleanUtr)) {
      throw new Error(`Duplicate UTR/Reference ${cleanUtr} already recorded on ${targetPurchase.purchaseNumber}`);
    }
    resolvedSupplierId = targetPurchase.supplier?.id || resolvedSupplierId;
    resolvedSupplierName = targetPurchase.supplier?.name || resolvedSupplierName;
    resolvedSupplierPhone = targetPurchase.supplier?.phone || resolvedSupplierPhone;
  }

  if (resolvedSupplierId && resolvedSupplierId !== 'walk-in' && mongoose.Types.ObjectId.isValid(resolvedSupplierId)) {
    const sup = await Supplier.findOne({ _id: resolvedSupplierId, userId: targetUserId }).lean();
    if (sup) {
      resolvedSupplierName = sup.name;
      resolvedSupplierPhone = sup.phone || '';
    }
  }

  const resolvedAcc = await resolvePaymentAccountForUser({
    userId: targetUserId,
    paymentMode: method,
    paymentAccountId: paymentAccountId || accountId || '',
    paymentAccountName: paymentAccountName || accountName || ''
  });

  const { allocations, effectiveAmount } = await allocatePurchasePaymentAcrossBills({
    targetUserId,
    paymentNumber,
    payDate,
    method: resolvedAcc.paymentMode,
    accountId: resolvedAcc.accountId,
    accountName: resolvedAcc.accountName,
    note,
    cleanUtr,
    numericAmount,
    resolvedSupplierId,
    targetPurchase,
    allocationMode
  });

  const finalNote = String(note || '').trim() || buildDefaultPaymentNote(allocations, resolvedAcc.paymentMode);

  const paymentDoc = await PurchasePayment.create({
    userId: targetUserId,
    paymentNumber,
    date: payDate,
    supplierId: resolvedSupplierId,
    supplierName: resolvedSupplierName,
    supplierPhone: resolvedSupplierPhone,
    purchaseId: allocations[0]?.purchaseId || (targetPurchase?.id || ''),
    purchaseNumber: allocations[0]?.purchaseNumber || (targetPurchase?.purchaseNumber || ''),
    amount: effectiveAmount,
    method: resolvedAcc.paymentMode,
    accountId: resolvedAcc.accountId,
    accountName: resolvedAcc.accountName,
    utr: cleanUtr,
    reference: cleanRef || allocations.map((a) => a.purchaseNumber).join(', '),
    note: finalNote,
    source: 'payment',
    allocations
  });

  // Stamp paymentId back onto embedded Purchase.payments
  for (const alloc of allocations) {
    await Purchase.updateOne(
      { _id: alloc.purchaseId, 'payments.paymentNumber': paymentNumber },
      { $set: { 'payments.$.paymentId': paymentDoc.id } }
    );
  }

  let updatedSupplier = null;
  if (resolvedSupplierId && resolvedSupplierId !== 'walk-in' && mongoose.Types.ObjectId.isValid(resolvedSupplierId)) {
    await SupplierLedgerEntry.create({
      userId: targetUserId,
      supplierId: resolvedSupplierId,
      date: payDate,
      type: 'DEBIT',
      entryKind: 'PAYMENT',
      amount: effectiveAmount,
      referenceNumber: paymentNumber,
      purchaseId: allocations[0]?.purchaseId || '',
      paymentMethod: resolvedAcc.paymentMode,
      accountId: resolvedAcc.accountId,
      accountName: resolvedAcc.accountName,
      utr: cleanUtr,
      note: cleanUtr ? `${finalNote} • Ref: ${cleanUtr}` : finalNote
    });
    updatedSupplier = await recalculateSupplierBalance(resolvedSupplierId, targetUserId);
  }

  await syncStoredAccountBalances(targetUserId);

  const updatedPurchase = targetPurchase
    ? await Purchase.findById(targetPurchase._id)
    : null;

  return {
    payment: paymentDoc,
    purchase: updatedPurchase,
    supplier: updatedSupplier,
    allocations
  };
}

/**
 * Edit/update an existing purchase payment: validates first, reverses old bill allocations,
 * re-allocates against target/open bills, and synchronizes SupplierLedgerEntry + Supplier balance.
 */
export async function updatePurchasePaymentForUser({ payment, body = {} }) {
  const ownerUserId = payment.userId;
  const numericAmount = round2(body.amount !== undefined ? body.amount : payment.amount);
  if (!numericAmount || numericAmount <= 0) {
    throw new Error('Valid positive payment amount is required');
  }

  const oldSupplierId = String(payment.supplierId || 'walk-in');
  let resolvedSupplierId = body.supplierId !== undefined
    ? (String(body.supplierId || '').trim() || 'walk-in')
    : oldSupplierId;
  let resolvedSupplierName = resolvedSupplierId === oldSupplierId
    ? (payment.supplierName || 'Walk-in Supplier')
    : 'Walk-in Supplier';
  let resolvedSupplierPhone = resolvedSupplierId === oldSupplierId
    ? (payment.supplierPhone || '')
    : '';

  const method = body.method !== undefined
    ? (String(body.method || 'Cash').trim() || 'Cash')
    : (payment.method || 'Cash');
  const payDate = body.date !== undefined
    ? parseDateOrNow(body.date)
    : (payment.date || new Date());
  const cleanUtr = body.utr !== undefined
    ? String(body.utr || '').trim()
    : String(payment.utr || '').trim();
  const cleanRef = body.reference !== undefined
    ? String(body.reference || '').trim()
    : '';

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
    nextPurchaseId = resolvedAllocMode === 'specific'
      ? String(payment.purchaseId || payment.allocations?.[0]?.purchaseId || '')
      : '';
  } else if (resolvedSupplierId === oldSupplierId && (payment.allocations || []).length === 1) {
    nextPurchaseId = String(payment.allocations[0].purchaseId || payment.purchaseId || '');
    resolvedAllocMode = nextPurchaseId ? 'specific' : 'fifo';
  } else if (resolvedSupplierId === oldSupplierId && payment.purchaseId && (payment.allocations || []).length === 0) {
    nextPurchaseId = String(payment.purchaseId);
    resolvedAllocMode = 'specific';
  } else {
    resolvedAllocMode = resolvedSupplierId !== 'walk-in' ? 'fifo' : 'on_account';
  }

  let targetPurchase = null;
  if (nextPurchaseId) {
    const pQuery = mongoose.Types.ObjectId.isValid(nextPurchaseId)
      ? { _id: nextPurchaseId, userId: ownerUserId }
      : { purchaseNumber: nextPurchaseId, userId: ownerUserId };
    targetPurchase = await Purchase.findOne(pQuery);
    if (!targetPurchase) {
      throw new Error('Purchase invoice not found');
    }
    if (targetPurchase.status === 'DRAFT') {
      throw new Error('Cannot record payment for a draft purchase order. Convert it to a Purchase Invoice first.');
    }
    if (
      cleanUtr &&
      (targetPurchase.payments || []).some(
        (p) => p.paymentNumber !== payment.paymentNumber && p.utr && p.utr === cleanUtr
      )
    ) {
      throw new Error(`Duplicate UTR/Reference ${cleanUtr} already recorded on ${targetPurchase.purchaseNumber}`);
    }
    if (body.supplierId === undefined && targetPurchase.supplier?.id) {
      resolvedSupplierId = targetPurchase.supplier.id;
      resolvedSupplierName = targetPurchase.supplier.name || resolvedSupplierName;
      resolvedSupplierPhone = targetPurchase.supplier.phone || resolvedSupplierPhone;
    }
    if (!resolvedSupplierId || resolvedSupplierId === 'walk-in') {
      const priorOnTarget = (payment.allocations || [])
        .filter((a) => String(a.purchaseId) === String(targetPurchase.id))
        .reduce((s, a) => s + (Number(a.amount) || 0), 0);
      const dueAfterRevert = round2(
        targetPurchase.grandTotal -
        Math.max(0, (Number(targetPurchase.paidAmount) || 0) - priorOnTarget) -
        (Number(targetPurchase.returnedCreditApplied) || 0)
      );
      if (dueAfterRevert <= 0) {
        throw new Error(`Purchase ${targetPurchase.purchaseNumber} already has zero balance due.`);
      }
    }
  }

  if (resolvedSupplierId && resolvedSupplierId !== 'walk-in') {
    if (!mongoose.Types.ObjectId.isValid(resolvedSupplierId)) {
      throw new Error('Supplier not found');
    }
    const sup = await Supplier.findOne({ _id: resolvedSupplierId, userId: ownerUserId }).lean();
    if (!sup) {
      throw new Error('Supplier not found');
    }
    resolvedSupplierName = sup.name;
    resolvedSupplierPhone = sup.phone || '';
  }

  await revertPurchasePaymentAllocations({ payment });

  const reloadedTargetPurchase = targetPurchase
    ? await Purchase.findById(targetPurchase._id)
    : null;

  const rawNote = body.note !== undefined ? String(body.note || '').trim() : String(payment.note || '').trim();
  const hasExplicitAcc = body.paymentAccountId !== undefined || body.accountId !== undefined;
  const requestedAccId = hasExplicitAcc
    ? String(body.paymentAccountId ?? body.accountId ?? '').trim()
    : (body.method !== undefined && String(body.method || '').trim() !== String(payment.method || '').trim()
      ? ''
      : String(payment.accountId || '').trim());
  const requestedAccName = hasExplicitAcc || body.paymentAccountName !== undefined || body.accountName !== undefined
    ? String(body.paymentAccountName ?? body.accountName ?? '').trim()
    : String(payment.accountName || '').trim();
  const resolvedAcc = await resolvePaymentAccountForUser({
    userId: ownerUserId,
    paymentMode: method,
    paymentAccountId: requestedAccId,
    paymentAccountName: requestedAccName
  });

  const { allocations, effectiveAmount } = await allocatePurchasePaymentAcrossBills({
    targetUserId: ownerUserId,
    paymentNumber: payment.paymentNumber,
    paymentId: payment.id,
    payDate,
    method: resolvedAcc.paymentMode,
    accountId: resolvedAcc.accountId,
    accountName: resolvedAcc.accountName,
    note: rawNote,
    cleanUtr,
    numericAmount,
    resolvedSupplierId,
    targetPurchase: reloadedTargetPurchase,
    allocationMode: resolvedAllocMode
  });

  const finalNote = rawNote || buildDefaultPaymentNote(allocations, resolvedAcc.paymentMode);

  payment.date = payDate;
  payment.supplierId = resolvedSupplierId;
  payment.supplierName = resolvedSupplierName;
  payment.supplierPhone = resolvedSupplierPhone;
  payment.purchaseId = allocations[0]?.purchaseId || (reloadedTargetPurchase?.id || '');
  payment.purchaseNumber = allocations[0]?.purchaseNumber || (reloadedTargetPurchase?.purchaseNumber || '');
  payment.amount = effectiveAmount;
  payment.method = resolvedAcc.paymentMode;
  payment.accountId = resolvedAcc.accountId;
  payment.accountName = resolvedAcc.accountName;
  payment.utr = cleanUtr;
  payment.reference = cleanRef || allocations.map((a) => a.purchaseNumber).join(', ');
  payment.note = finalNote;
  payment.allocations = allocations;
  await payment.save();

  await SupplierLedgerEntry.deleteMany({
    userId: ownerUserId,
    referenceNumber: payment.paymentNumber
  });

  let updatedSupplier = null;
  if (oldSupplierId && oldSupplierId !== 'walk-in' && oldSupplierId !== resolvedSupplierId) {
    await recalculateSupplierBalance(oldSupplierId, ownerUserId);
  }
  if (resolvedSupplierId && resolvedSupplierId !== 'walk-in' && mongoose.Types.ObjectId.isValid(resolvedSupplierId)) {
    await SupplierLedgerEntry.create({
      userId: ownerUserId,
      supplierId: resolvedSupplierId,
      date: payDate,
      type: 'DEBIT',
      entryKind: 'PAYMENT',
      amount: effectiveAmount,
      referenceNumber: payment.paymentNumber,
      purchaseId: allocations[0]?.purchaseId || '',
      paymentMethod: resolvedAcc.paymentMode,
      accountId: resolvedAcc.accountId,
      accountName: resolvedAcc.accountName,
      utr: cleanUtr,
      note: cleanUtr ? `${finalNote} • Ref: ${cleanUtr}` : finalNote
    });
    updatedSupplier = await recalculateSupplierBalance(resolvedSupplierId, ownerUserId);
  }

  await syncStoredAccountBalances(ownerUserId);

  const updatedPurchase = reloadedTargetPurchase
    ? await Purchase.findById(reloadedTargetPurchase._id)
    : null;

  return {
    payment,
    purchase: updatedPurchase,
    supplier: updatedSupplier,
    allocations
  };
}

export async function deletePurchasePaymentForUser({ payment }) {
  const ownerUserId = payment.userId;

  await revertPurchasePaymentAllocations({ payment });

  await SupplierLedgerEntry.deleteMany({
    userId: ownerUserId,
    referenceNumber: payment.paymentNumber
  });

  await PurchasePayment.deleteOne({ _id: payment._id });

  let supplier = null;
  if (payment.supplierId && payment.supplierId !== 'walk-in') {
    supplier = await recalculateSupplierBalance(payment.supplierId, ownerUserId);
  }
  await syncStoredAccountBalances(ownerUserId);
  return { supplier };
}

export async function createPurchaseReturnForUser({ targetUserId, body }) {
  const {
    originalPurchaseId = '',
    originalPurchaseNumber = '',
    purchaseDate: inputPurchaseDate,
    supplier,
    items,
    refundMode = 'Adjust Payable',
    adjustLedger = true,
    isInterState = false,
    reason = '',
    notes = '',
    date: inputDate
  } = body;

  if (!items || !Array.isArray(items) || items.length === 0) {
    throw new Error('Purchase return must include at least one item');
  }

  const breakdown = computePurchaseReturnBreakdown({ items, isInterState });
  if (breakdown.calculatedItems.length === 0) {
    throw new Error('Return quantities must be greater than zero');
  }

  const returnNumber = await generateNextPaddedSequence(
    PurchaseReturn,
    'returnNumber',
    'PR-',
    targetUserId
  );

  const retDate = parseDateOrNow(inputDate);
  let validPurchaseDate = inputPurchaseDate ? parseDateOrNow(inputPurchaseDate) : undefined;
  let targetSupplier = await resolveSupplierDetails(supplier, targetUserId);
  let supplierInvoiceNumber = '';
  let appliedToPurchaseDue = 0;

  // 1. Transition returned IMEI/Serial units (if any) & deduct untracked quantities from inventory
  const unitTrackedIds = new Set(
    breakdown.calculatedItems
      .filter((it) => Array.isArray(it.unitIds) && it.unitIds.length > 0 && it.id)
      .map((it) => String(it.id))
  );
  if (unitTrackedIds.size > 0) {
    await returnUnitsToSupplier({
      userId: targetUserId,
      items: breakdown.calculatedItems,
      purchaseReturnId: '',
      returnNumber,
      returnDate: retDate
    });
  }
  await adjustPurchaseStockAndCost({
    items: breakdown.calculatedItems,
    userId: targetUserId,
    direction: -1,
    updateCost: false,
    skipStockProductIds: unitTrackedIds
  });

  const shouldAdjustPayable = Boolean(
    adjustLedger || refundMode === 'Adjust Payable' || refundMode === 'Debit Note'
  );

  // 2. Link & adjust original Purchase bill if present
  if (originalPurchaseId || originalPurchaseNumber) {
    const pQuery = { userId: targetUserId };
    if (originalPurchaseId && mongoose.Types.ObjectId.isValid(originalPurchaseId)) {
      pQuery._id = originalPurchaseId;
    } else {
      pQuery.purchaseNumber = originalPurchaseNumber;
    }
    const origPur = await Purchase.findOne(pQuery);
    if (origPur) {
      if ((!supplier || !supplier.name) && origPur.supplier) {
        targetSupplier = origPur.supplier;
      }
      if (!validPurchaseDate && origPur.date) validPurchaseDate = origPur.date;
      supplierInvoiceNumber = origPur.supplierInvoiceNumber || '';

      origPur.returnedAmount = round2((Number(origPur.returnedAmount) || 0) + breakdown.grandTotal);
      origPur.returnStatus = origPur.returnedAmount >= origPur.grandTotal ? 'FULL_RETURN' : 'PARTIAL_RETURN';

      if (shouldAdjustPayable && origPur.dueAmount > 0) {
        appliedToPurchaseDue = round2(Math.min(origPur.dueAmount, breakdown.grandTotal));
        origPur.returnedCreditApplied = round2((Number(origPur.returnedCreditApplied) || 0) + appliedToPurchaseDue);
        origPur.dueAmount = Math.max(
          0,
          round2(origPur.grandTotal - (Number(origPur.paidAmount) || 0) - origPur.returnedCreditApplied)
        );
        if (origPur.status !== 'DRAFT') {
          origPur.status = origPur.dueAmount === 0
            ? 'COMPLETED'
            : ((Number(origPur.paidAmount) || 0) > 0 ? 'PAID_PARTIAL' : 'UNPAID');
        }
      }
      await origPur.save();
    }
  }

  const hasRegisteredSupplier =
    targetSupplier?.id &&
    targetSupplier.id !== 'walk-in' &&
    mongoose.Types.ObjectId.isValid(targetSupplier.id);

  const ledgerAdjusted = Boolean(shouldAdjustPayable && hasRegisteredSupplier);

  const newReturn = await PurchaseReturn.create({
    userId: targetUserId,
    returnNumber,
    date: retDate,
    purchaseDate: validPurchaseDate,
    originalPurchaseId: originalPurchaseId || '',
    originalPurchaseNumber: originalPurchaseNumber || '',
    supplierInvoiceNumber,
    supplier: targetSupplier,
    items: breakdown.calculatedItems,
    subtotalGross: breakdown.subtotalGross,
    discount: breakdown.discount,
    subTotal: breakdown.subTotal,
    taxTotal: breakdown.taxTotal,
    cgst: breakdown.cgst,
    sgst: breakdown.sgst,
    igst: breakdown.igst,
    isInterState: Boolean(isInterState),
    grandTotal: breakdown.grandTotal,
    refundMode,
    adjustLedger: ledgerAdjusted,
    appliedToPurchaseDue,
    reason: String(reason || '').trim(),
    notes: String(notes || '').trim()
  });

  if (ledgerAdjusted) {
    await SupplierLedgerEntry.create({
      userId: targetUserId,
      supplierId: targetSupplier.id,
      date: retDate,
      type: 'DEBIT',
      entryKind: 'RETURN',
      amount: breakdown.grandTotal,
      referenceNumber: returnNumber,
      purchaseId: originalPurchaseId || '',
      paymentMethod: refundMode,
      note: originalPurchaseNumber
        ? `Purchase Return (${originalPurchaseNumber})`
        : 'Purchase Return Debit Note'
    });
    await recalculateSupplierBalance(targetSupplier.id, targetUserId);
  }

  return newReturn;
}

export async function deletePurchaseReturnForUser({ purchaseReturn }) {
  const ownerUserId = purchaseReturn.userId;

  // 1. Restore returned items & units back into stock
  const unitTrackedIds = new Set(
    (purchaseReturn.items || [])
      .filter((it) => Array.isArray(it.unitIds) && it.unitIds.length > 0 && it.id)
      .map((it) => String(it.id))
  );
  if (unitTrackedIds.size > 0) {
    await revertUnitsFromPurchaseReturn({
      userId: ownerUserId,
      items: purchaseReturn.items,
      purchaseReturnId: String(purchaseReturn._id || purchaseReturn.id || ''),
      returnNumber: purchaseReturn.returnNumber
    });
  }
  await adjustPurchaseStockAndCost({
    items: purchaseReturn.items,
    userId: ownerUserId,
    direction: 1,
    updateCost: false,
    skipStockProductIds: unitTrackedIds
  });

  // 2. Revert original purchase bill adjustments
  if (purchaseReturn.originalPurchaseId || purchaseReturn.originalPurchaseNumber) {
    const pQuery = { userId: ownerUserId };
    if (purchaseReturn.originalPurchaseId && mongoose.Types.ObjectId.isValid(purchaseReturn.originalPurchaseId)) {
      pQuery._id = purchaseReturn.originalPurchaseId;
    } else {
      pQuery.purchaseNumber = purchaseReturn.originalPurchaseNumber;
    }
    const origPur = await Purchase.findOne(pQuery);
    if (origPur) {
      origPur.returnedAmount = Math.max(
        0,
        round2((Number(origPur.returnedAmount) || 0) - (Number(purchaseReturn.grandTotal) || 0))
      );
      origPur.returnStatus = origPur.returnedAmount === 0
        ? ''
        : (origPur.returnedAmount >= origPur.grandTotal ? 'FULL_RETURN' : 'PARTIAL_RETURN');

      const appliedDue = Number(purchaseReturn.appliedToPurchaseDue) || 0;
      if (appliedDue > 0) {
        origPur.returnedCreditApplied = Math.max(
          0,
          round2((Number(origPur.returnedCreditApplied) || 0) - appliedDue)
        );
        origPur.dueAmount = Math.max(
          0,
          round2(origPur.grandTotal - (Number(origPur.paidAmount) || 0) - origPur.returnedCreditApplied)
        );
        if (origPur.status !== 'DRAFT') {
          origPur.status = origPur.dueAmount === 0
            ? 'COMPLETED'
            : ((Number(origPur.paidAmount) || 0) > 0 ? 'PAID_PARTIAL' : 'UNPAID');
        }
      }
      await origPur.save();
    }
  }

  // 3. Revert supplier ledger entry if adjusted
  await SupplierLedgerEntry.deleteMany({
    userId: ownerUserId,
    referenceNumber: purchaseReturn.returnNumber
  });
  if (purchaseReturn.supplier?.id && purchaseReturn.supplier.id !== 'walk-in') {
    await recalculateSupplierBalance(purchaseReturn.supplier.id, ownerUserId);
  }

  await PurchaseReturn.deleteOne({ _id: purchaseReturn._id });
}
