/**
 * Cross-tab live synchronization and optimistic client state helpers.
 */

import { isStockTrackedProduct } from '../../shared/productTypes.js';

const LIVE_SYNC_CHANNEL = 'ezo_live_sync';
const LIVE_SYNC_STORAGE_KEY = 'ezo_live_sync_ping';
const TAB_ID = `tab_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

export const ALL_SYNC_DOMAINS = [
  'products',
  'customers',
  'khataEntries',
  'invoices',
  'sellReturns',
  'suppliers',
  'purchases',
  'purchaseReturns',
  'purchasePayments',
  'rojgarWorkers',
  'rojgarEntries',
  'expenses',
  'expenseCategories',
  'recurringExpenses',
  'financialAccounts',
  'cashBankTxns',
  'dailyClosings',
  'ledgerAccounts',
  'journalEntries',
  'accountNotes',
  'stats',
  'settings',
  'subscription',
  'pendingAdmins'
];

export const SCOPE_SYNC_DOMAINS = {
  all: ALL_SYNC_DOMAINS,
  invoices: ['products', 'customers', 'invoices', 'stats'],
  sales: ['products', 'customers', 'invoices', 'stats'],
  pos: ['products', 'customers', 'invoices', 'stats'],
  returns: ['sellReturns', 'invoices', 'products', 'customers', 'stats'],
  purchases: ['purchases', 'products', 'suppliers', 'purchasePayments', 'financialAccounts', 'stats'],
  purchaseReturns: ['purchaseReturns', 'purchases', 'products', 'suppliers', 'stats'],
  purchasePayments: ['purchasePayments', 'purchases', 'suppliers', 'financialAccounts', 'stats'],
  suppliers: ['suppliers', 'purchases', 'purchasePayments', 'financialAccounts'],
  rojgar: ['rojgarWorkers', 'rojgarEntries', 'expenses', 'expenseCategories', 'stats'],
  expenses: ['expenses', 'expenseCategories', 'stats'],
  expenseCategories: ['expenseCategories', 'expenses'],
  recurringExpenses: ['recurringExpenses', 'expenses', 'expenseCategories'],
  cashBank: ['financialAccounts', 'cashBankTxns', 'dailyClosings'],
  dailyClosing: ['dailyClosings', 'financialAccounts', 'cashBankTxns'],
  accounting: ['ledgerAccounts', 'journalEntries', 'accountNotes'],
  journalEntries: ['journalEntries', 'ledgerAccounts'],
  accountNotes: ['accountNotes', 'customers', 'suppliers', 'ledgerAccounts'],
  products: ['products', 'stats'],
  customers: ['customers', 'invoices', 'stats'],
  khata: ['customers', 'invoices', 'khataEntries', 'financialAccounts', 'stats'],
  settings: ['settings'],
  subscription: ['subscription'],
  staff: ['pendingAdmins', 'subscription']
};

export const TAB_SYNC_DOMAINS = {
  pos: ['products', 'customers'],
  'all-sales': ['invoices', 'customers', 'products'],
  invoices: ['invoices', 'customers', 'products'],
  'add-sale': ['products', 'customers', 'financialAccounts'],
  'sell-return': ['sellReturns', 'invoices', 'products', 'customers'],
  'purchase-entry': ['products', 'suppliers', 'financialAccounts'],
  'purchase-invoices': ['purchases', 'suppliers', 'products', 'financialAccounts'],
  'purchase-return': ['purchaseReturns', 'purchases', 'products', 'suppliers'],
  'purchase-payment': ['suppliers', 'purchases', 'purchasePayments', 'financialAccounts'],
  'purchase-history': ['purchases', 'purchaseReturns', 'purchasePayments', 'suppliers', 'products'],
  suppliers: ['suppliers', 'purchases'],
  'supplier-ledger': ['suppliers', 'purchases', 'purchasePayments', 'financialAccounts'],
  'supplier-outstanding': ['suppliers', 'purchases', 'purchasePayments', 'financialAccounts'],
  'supplier-payments': ['suppliers', 'purchases', 'purchasePayments', 'financialAccounts'],
  'supplier-purchases': ['suppliers', 'purchases', 'purchaseReturns'],
  rojgar: ['rojgarWorkers', 'rojgarEntries'],
  'rojgar-ledger': ['rojgarWorkers', 'rojgarEntries'],
  'rojgar-payroll': ['rojgarWorkers', 'rojgarEntries'],
  expenses: ['expenses', 'expenseCategories', 'suppliers'],
  'expense-categories': ['expenseCategories', 'expenses'],
  'expense-period': ['expenses', 'expenseCategories', 'suppliers'],
  'recurring-expenses': ['recurringExpenses', 'expenseCategories', 'expenses', 'suppliers'],
  'expense-reports': ['expenses', 'expenseCategories', 'recurringExpenses'],
  'cash-transactions': ['financialAccounts', 'cashBankTxns', 'invoices', 'sellReturns', 'purchasePayments', 'purchaseReturns', 'expenses', 'khataEntries'],
  'bank-accounts': ['financialAccounts', 'cashBankTxns', 'invoices', 'sellReturns', 'purchasePayments', 'purchaseReturns', 'expenses', 'khataEntries'],
  'upi-accounts': ['financialAccounts', 'cashBankTxns', 'invoices', 'sellReturns', 'purchasePayments', 'purchaseReturns', 'expenses', 'khataEntries'],
  'bank-transfers': ['financialAccounts', 'cashBankTxns', 'invoices', 'sellReturns', 'purchasePayments', 'purchaseReturns', 'expenses', 'khataEntries'],
  'cash-bank-book': ['financialAccounts', 'cashBankTxns', 'invoices', 'sellReturns', 'purchasePayments', 'purchaseReturns', 'expenses', 'khataEntries'],
  'daily-closing': ['dailyClosings', 'financialAccounts', 'cashBankTxns', 'invoices', 'sellReturns', 'purchasePayments', 'purchaseReturns', 'expenses', 'khataEntries'],
  'chart-of-accounts': ['ledgerAccounts', 'journalEntries', 'accountNotes', 'financialAccounts', 'cashBankTxns', 'invoices', 'sellReturns', 'purchases', 'purchaseReturns', 'purchasePayments', 'expenses', 'khataEntries'],
  'journal-entries': ['journalEntries', 'ledgerAccounts'],
  'general-ledger': ['ledgerAccounts', 'journalEntries', 'accountNotes', 'financialAccounts', 'cashBankTxns', 'invoices', 'sellReturns', 'purchases', 'purchaseReturns', 'purchasePayments', 'expenses', 'khataEntries'],
  'trial-balance': ['ledgerAccounts', 'journalEntries', 'accountNotes', 'financialAccounts', 'cashBankTxns', 'invoices', 'sellReturns', 'purchases', 'purchaseReturns', 'purchasePayments', 'expenses', 'khataEntries'],
  'profit-and-loss': ['ledgerAccounts', 'journalEntries', 'accountNotes', 'financialAccounts', 'cashBankTxns', 'invoices', 'sellReturns', 'purchases', 'purchaseReturns', 'purchasePayments', 'expenses', 'khataEntries'],
  'balance-sheet': ['ledgerAccounts', 'journalEntries', 'accountNotes', 'financialAccounts', 'cashBankTxns', 'invoices', 'sellReturns', 'purchases', 'purchaseReturns', 'purchasePayments', 'expenses', 'khataEntries'],
  'debit-credit-notes': ['accountNotes', 'customers', 'suppliers', 'ledgerAccounts'],
  inventory: ['products'],
  khata: ['customers', 'invoices', 'financialAccounts'],
  reports: ['products', 'invoices', 'sellReturns', 'customers', 'purchases', 'purchaseReturns'],
  dashboard: ['stats', 'products', 'invoices', 'customers', 'suppliers', 'purchases', 'purchaseReturns', 'expenses', 'expenseCategories', 'rojgarWorkers', 'rojgarEntries', 'financialAccounts', 'cashBankTxns', 'sellReturns', 'purchasePayments', 'khataEntries'],
  staff: ['pendingAdmins', 'subscription'],
  subscription: ['subscription'],
  settings: ['settings']
};

/**
 * Resolve which data domains need refreshing for a given mutation/broadcast scope.
 */
export function resolveSyncDomainsForScope(scope = 'all') {
  const key = String(scope || 'all').trim();
  const mapped = SCOPE_SYNC_DOMAINS[key];
  return mapped ? [...mapped] : [...ALL_SYNC_DOMAINS];
}

/**
 * Resolve which data domains are used by a specific UI tab.
 */
export function resolveSyncDomainsForTab(tabId) {
  const key = String(tabId || '').trim().toLowerCase();
  const mapped = TAB_SYNC_DOMAINS[key];
  return mapped ? [...mapped] : [...ALL_SYNC_DOMAINS];
}

export function broadcastDataChange(scope = 'all') {
  if (typeof window === 'undefined') return;
  const payload = { tabId: TAB_ID, scope, ts: Date.now() };

  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(LIVE_SYNC_CHANNEL);
      ch.postMessage(payload);
      ch.close();
    }
  } catch {
    // Ignore BroadcastChannel errors in restricted contexts
  }

  try {
    window.localStorage.setItem(LIVE_SYNC_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function subscribeDataChanges(onChange) {
  if (typeof window === 'undefined' || typeof onChange !== 'function') {
    return () => {};
  }

  let channel = null;
  const handlePayload = (payload) => {
    if (!payload || payload.tabId === TAB_ID) return;
    onChange(payload);
  };

  try {
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(LIVE_SYNC_CHANNEL);
      channel.onmessage = (event) => handlePayload(event?.data);
    }
  } catch {
    channel = null;
  }

  const handleStorage = (event) => {
    if (event.key !== LIVE_SYNC_STORAGE_KEY || !event.newValue) return;
    try {
      handlePayload(JSON.parse(event.newValue));
    } catch {
      // Ignore malformed storage payload
    }
  };

  window.addEventListener('storage', handleStorage);

  return () => {
    window.removeEventListener('storage', handleStorage);
    if (channel) {
      try {
        channel.close();
      } catch {
        // Ignore close errors
      }
    }
  };
}

export function getEntityId(item) {
  if (!item || typeof item !== 'object') return '';
  return String(item.id || item._id || '');
}

export function createOptimisticId(prefix = 'item') {
  return `opt_${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function isOptimisticId(value) {
  return typeof value === 'string' && value.startsWith('opt_');
}

export function isOptimisticRecord(item) {
  return Boolean(item?._optimistic) || isOptimisticId(getEntityId(item));
}

export function applyOptimisticCreate(prevList = [], newItem, idFn = getEntityId) {
  if (!newItem) return prevList;
  const targetId = String(idFn(newItem) || '');
  const list = Array.isArray(prevList) ? prevList : [];
  const filtered = targetId
    ? list.filter((item) => String(idFn(item) || '') !== targetId)
    : list;
  return [newItem, ...filtered];
}

export function applyOptimisticUpdate(prevList = [], targetId, patchOrFn, idFn = getEntityId) {
  const cleanId = String(targetId || '');
  if (!cleanId) return prevList;
  const list = Array.isArray(prevList) ? prevList : [];
  return list.map((item) => {
    if (String(idFn(item) || '') !== cleanId) return item;
    if (typeof patchOrFn === 'function') return patchOrFn(item);
    return { ...item, ...patchOrFn };
  });
}

export function applyOptimisticReplace(prevList = [], tempId, serverItem, idFn = getEntityId) {
  if (!serverItem) return prevList;
  const cleanTempId = String(tempId || '');
  const canonicalId = String(idFn(serverItem) || '');
  const list = Array.isArray(prevList) ? prevList : [];
  let replaced = false;

  const mapped = [];
  for (const item of list) {
    const curId = String(idFn(item) || '');
    if (canonicalId && curId === canonicalId) {
      if (!replaced) {
        replaced = true;
        mapped.push(serverItem);
      }
      continue;
    }
    if (cleanTempId && curId === cleanTempId) {
      if (!replaced) {
        replaced = true;
        mapped.push(serverItem);
      }
      continue;
    }
    mapped.push(item);
  }

  return replaced ? mapped : [serverItem, ...mapped];
}

export function applyOptimisticRemove(prevList = [], targetId, idFn = getEntityId) {
  const cleanId = String(targetId || '');
  if (!cleanId) return prevList;
  const list = Array.isArray(prevList) ? prevList : [];
  return list.filter((item) => String(idFn(item) || '') !== cleanId);
}

export function applyOptimisticBalanceDelta(prevList = [], targetId, delta = 0, idFn = getEntityId) {
  const cleanId = String(targetId || '');
  const numDelta = Number(delta) || 0;
  if (!cleanId || numDelta === 0) return prevList;
  const list = Array.isArray(prevList) ? prevList : [];
  return list.map((item) => {
    if (String(idFn(item) || '') !== cleanId) return item;
    const nextBalance = Math.round(((Number(item.balance) || 0) + numDelta) * 100) / 100;
    return { ...item, balance: nextBalance };
  });
}

export function applyOptimisticInvoiceCreate(prevInvoices = [], newInvoice) {
  if (!newInvoice) return prevInvoices;
  const targetId = String(newInvoice.id || newInvoice._id || newInvoice.invoiceNumber || '');
  const filtered = (prevInvoices || []).filter(inv => {
    const invId = String(inv.id || inv._id || inv.invoiceNumber || '');
    return invId !== targetId;
  });
  return [newInvoice, ...filtered];
}

export function applyOptimisticInvoiceUpdate(prevInvoices = [], updatedInvoice) {
  if (!updatedInvoice) return prevInvoices;
  const targetId = String(updatedInvoice.id || updatedInvoice._id || '');
  const targetNum = String(updatedInvoice.invoiceNumber || '');
  let replaced = false;

  const next = (prevInvoices || []).map(inv => {
    const invId = String(inv.id || inv._id || '');
    const matches =
      (targetId && invId === targetId) ||
      (targetNum && String(inv.invoiceNumber || '') === targetNum);
    if (matches) {
      replaced = true;
      return updatedInvoice;
    }
    return inv;
  });

  return replaced ? next : [updatedInvoice, ...next];
}

export function applyOptimisticStockDelta(prevProducts = [], invoiceItems = [], direction = -1) {
  if (!Array.isArray(prevProducts) || !Array.isArray(invoiceItems) || invoiceItems.length === 0 || !direction) {
    return prevProducts;
  }

  const sign = direction > 0 ? 1 : -1;

  return prevProducts.map(prod => {
    if (!isStockTrackedProduct(prod)) return prod;
    const prodId = String(prod.id || prod._id || '');
    const matchingLines = invoiceItems.filter(it => it.id && String(it.id) === prodId);
    if (matchingLines.length === 0) return prod;

    if (prod.hasVariants && Array.isArray(prod.variants) && prod.variants.length > 0) {
      let totalDelta = 0;
      const nextVariants = prod.variants.map(v => {
        if (v.trackQuantity === false) return v;
        const varQty = matchingLines
          .filter(it => String(it.variantId || '') === String(v.id || ''))
          .reduce((sum, it) => sum + (Number(it.quantity ?? it.returnQty ?? 0) || 0), 0);
        if (varQty <= 0) return v;
        totalDelta += varQty;
        return {
          ...v,
          stock: (Number(v.stock) || 0) + sign * varQty
        };
      });
      const fallbackQty = matchingLines
        .filter(it => !it.variantId)
        .reduce((sum, it) => sum + (Number(it.quantity ?? it.returnQty ?? 0) || 0), 0);
      return {
        ...prod,
        variants: nextVariants,
        stock: (Number(prod.stock) || 0) + sign * (totalDelta + fallbackQty)
      };
    }

    const qtyDelta = matchingLines.reduce(
      (sum, it) => sum + (Number(it.quantity ?? it.returnQty ?? 0) || 0),
      0
    );
    return {
      ...prod,
      stock: (Number(prod.stock) || 0) + sign * qtyDelta
    };
  });
}

export function applyOptimisticStockDeduction(prevProducts = [], invoiceItems = []) {
  return applyOptimisticStockDelta(prevProducts, invoiceItems, -1);
}

export function reconcileOptimisticList(serverList = [], pendingOps = [], idFn = getEntityId) {
  if (!Array.isArray(pendingOps) || pendingOps.length === 0) {
    return serverList;
  }
  let next = Array.isArray(serverList) ? serverList : [];
  for (const op of pendingOps) {
    if (op.type === 'create' && op.tempItem) {
      next = applyOptimisticCreate(next, op.tempItem, idFn);
    } else if (op.type === 'update' && op.targetId) {
      next = applyOptimisticUpdate(next, op.targetId, op.patch, idFn);
    } else if (op.type === 'remove' && op.targetId) {
      next = applyOptimisticRemove(next, op.targetId, idFn);
    } else if (op.type === 'stockDelta' && Array.isArray(op.items)) {
      next = applyOptimisticStockDelta(next, op.items, op.direction);
    } else if (op.type === 'balanceDelta' && op.targetId) {
      next = applyOptimisticBalanceDelta(next, op.targetId, op.delta, idFn);
    }
  }
  return next;
}
