import type { Invoice, InvoiceItem, Product, TabId } from '../types';
import { isStockTrackedProduct } from './productTypes.js';

export const ALL_MOBILE_SYNC_DOMAINS = [
  'products',
  'invoices',
  'customers',
  'khataEntries',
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
  'settings',
  'subscription',
  'pendingAdmins',
] as const;

export type MobileSyncDomain = (typeof ALL_MOBILE_SYNC_DOMAINS)[number];

export const TAB_SYNC_DOMAINS: Record<TabId, MobileSyncDomain[]> = {
  pos: ['products', 'customers'],
  'all-sales': ['invoices', 'customers', 'products'],
  'add-sale': ['products', 'customers'],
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
  'expense-period': ['expenses', 'expenseCategories'],
  'recurring-expenses': ['recurringExpenses', 'expenseCategories', 'expenses'],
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
  dashboard: ['products', 'invoices', 'customers', 'suppliers', 'purchases', 'purchasePayments', 'rojgarWorkers', 'rojgarEntries'],
  reports: ['products', 'invoices', 'sellReturns', 'customers', 'purchases', 'purchaseReturns'],
  staff: ['pendingAdmins', 'subscription'],
  subscription: ['subscription'],
  settings: ['settings'],
};

export function resolveSyncDomainsForTab(tabId: TabId): MobileSyncDomain[] {
  return [...(TAB_SYNC_DOMAINS[tabId] || ALL_MOBILE_SYNC_DOMAINS)];
}

export type EntityLike = { id?: string; _id?: string; balance?: number; _optimistic?: boolean };
type StockLineLike = { id?: string; variantId?: string; quantity?: number; returnQty?: number };

export function getEntityId(item: EntityLike | null | undefined): string {
  if (!item || typeof item !== 'object') return '';
  return String(item.id || item._id || '');
}

export function createOptimisticId(prefix = 'item'): string {
  return `opt_${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function isOptimisticId(value: unknown): boolean {
  return typeof value === 'string' && value.startsWith('opt_');
}

export function isOptimisticRecord(item: EntityLike | null | undefined): boolean {
  return Boolean(item?._optimistic) || isOptimisticId(getEntityId(item));
}

export function applyOptimisticCreate<T extends EntityLike>(
  prevList: T[] = [],
  newItem?: T | null,
  idFn: (item: T) => string = getEntityId
): T[] {
  if (!newItem) return prevList;
  const targetId = String(idFn(newItem) || '');
  const list = Array.isArray(prevList) ? prevList : [];
  const filtered = targetId
    ? list.filter((item) => String(idFn(item) || '') !== targetId)
    : list;
  return [newItem, ...filtered];
}

export function applyOptimisticUpdate<T extends EntityLike>(
  prevList: T[] = [],
  targetId: string,
  patchOrFn: Partial<T> | ((item: T) => T),
  idFn: (item: T) => string = getEntityId
): T[] {
  const cleanId = String(targetId || '');
  if (!cleanId) return prevList;
  const list = Array.isArray(prevList) ? prevList : [];
  return list.map((item) => {
    if (String(idFn(item) || '') !== cleanId) return item;
    if (typeof patchOrFn === 'function') return patchOrFn(item);
    return { ...item, ...patchOrFn };
  });
}

export function applyOptimisticReplace<T extends EntityLike>(
  prevList: T[] = [],
  tempId: string,
  serverItem?: T | null,
  idFn: (item: T) => string = getEntityId
): T[] {
  if (!serverItem) return prevList;
  const cleanTempId = String(tempId || '');
  const canonicalId = String(idFn(serverItem) || '');
  const list = Array.isArray(prevList) ? prevList : [];
  let replaced = false;

  const mapped: T[] = [];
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

export function applyOptimisticRemove<T extends EntityLike>(
  prevList: T[] = [],
  targetId: string,
  idFn: (item: T) => string = getEntityId
): T[] {
  const cleanId = String(targetId || '');
  if (!cleanId) return prevList;
  const list = Array.isArray(prevList) ? prevList : [];
  return list.filter((item) => String(idFn(item) || '') !== cleanId);
}

export function applyOptimisticBalanceDelta<T extends EntityLike>(
  prevList: T[] = [],
  targetId: string,
  delta = 0,
  idFn: (item: T) => string = getEntityId
): T[] {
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

export function applyOptimisticInvoiceCreate(prevInvoices: Invoice[] = [], newInvoice?: Invoice | null): Invoice[] {
  if (!newInvoice) return prevInvoices;
  const targetId = String(newInvoice.id || newInvoice._id || newInvoice.invoiceNumber || '');
  const filtered = (prevInvoices || []).filter((inv) => {
    const invId = String(inv.id || inv._id || inv.invoiceNumber || '');
    return invId !== targetId;
  });
  return [newInvoice, ...filtered];
}

export function applyOptimisticInvoiceUpdate(prevInvoices: Invoice[] = [], updatedInvoice?: Invoice | null): Invoice[] {
  if (!updatedInvoice) return prevInvoices;
  const targetId = String(updatedInvoice.id || updatedInvoice._id || '');
  const targetNum = String(updatedInvoice.invoiceNumber || '');
  let replaced = false;

  const next = (prevInvoices || []).map((inv) => {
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

export function applyOptimisticStockDelta(
  prevProducts: Product[] = [],
  invoiceItems: StockLineLike[] = [],
  direction: 1 | -1 = -1
): Product[] {
  if (!Array.isArray(prevProducts) || !Array.isArray(invoiceItems) || invoiceItems.length === 0 || !direction) {
    return prevProducts;
  }

  const sign = direction > 0 ? 1 : -1;

  return prevProducts.map((prod) => {
    if (!isStockTrackedProduct(prod)) return prod;
    const prodId = String(prod.id || prod._id || '');
    const matchingLines = invoiceItems.filter((it) => it.id && String(it.id) === prodId);
    if (matchingLines.length === 0) return prod;

    if (prod.hasVariants && Array.isArray(prod.variants) && prod.variants.length > 0) {
      let totalDelta = 0;
      const nextVariants = prod.variants.map((v) => {
        if (v.trackQuantity === false) return v;
        const varQty = matchingLines
          .filter((it) => String(it.variantId || '') === String(v.id || ''))
          .reduce((sum, it) => sum + (Number(it.quantity ?? it.returnQty ?? 0) || 0), 0);
        if (varQty <= 0) return v;
        totalDelta += varQty;
        return {
          ...v,
          stock: (Number(v.stock) || 0) + sign * varQty,
        };
      });
      const fallbackQty = matchingLines
        .filter((it) => !it.variantId)
        .reduce((sum, it) => sum + (Number(it.quantity ?? it.returnQty ?? 0) || 0), 0);
      return {
        ...prod,
        variants: nextVariants,
        stock: (Number(prod.stock) || 0) + sign * (totalDelta + fallbackQty),
      };
    }

    const qtyDelta = matchingLines.reduce(
      (sum, it) => sum + (Number(it.quantity ?? it.returnQty ?? 0) || 0),
      0
    );
    return {
      ...prod,
      stock: (Number(prod.stock) || 0) + sign * qtyDelta,
    };
  });
}

export function applyOptimisticStockDeduction(
  prevProducts: Product[] = [],
  invoiceItems: InvoiceItem[] = []
): Product[] {
  return applyOptimisticStockDelta(prevProducts, invoiceItems, -1);
}

export interface PendingOptimisticOp<T = any> {
  type: 'create' | 'update' | 'remove' | 'stockDelta' | 'balanceDelta';
  targetId?: string;
  tempItem?: T;
  patch?: Partial<T> | ((item: T) => T);
  items?: StockLineLike[];
  direction?: 1 | -1;
  delta?: number;
}

export function reconcileOptimisticList<T extends EntityLike>(
  serverList: T[] = [],
  pendingOps: PendingOptimisticOp<T>[] = [],
  idFn: (item: T) => string = getEntityId
): T[] {
  if (!Array.isArray(pendingOps) || pendingOps.length === 0) {
    return serverList;
  }
  let next = Array.isArray(serverList) ? serverList : [];
  for (const op of pendingOps) {
    if (op.type === 'create' && op.tempItem) {
      next = applyOptimisticCreate(next, op.tempItem, idFn);
    } else if (op.type === 'update' && op.targetId && op.patch !== undefined) {
      next = applyOptimisticUpdate(next, op.targetId, op.patch, idFn);
    } else if (op.type === 'remove' && op.targetId) {
      next = applyOptimisticRemove(next, op.targetId, idFn);
    } else if (op.type === 'stockDelta' && Array.isArray(op.items)) {
      next = applyOptimisticStockDelta(
        next as unknown as Product[],
        op.items,
        op.direction || -1
      ) as unknown as T[];
    } else if (op.type === 'balanceDelta' && op.targetId) {
      next = applyOptimisticBalanceDelta(next, op.targetId, op.delta || 0, idFn);
    }
  }
  return next;
}
