import React, { createContext, useCallback, useContext, useMemo, useRef } from 'react';
import {
  applyOptimisticBalanceDelta,
  applyOptimisticCreate,
  applyOptimisticRemove,
  applyOptimisticReplace,
  applyOptimisticStockDelta,
  applyOptimisticUpdate,
  getEntityId,
  ALL_MOBILE_SYNC_DOMAINS,
  reconcileOptimisticList,
  type EntityLike,
  type MobileSyncDomain,
  type PendingOptimisticOp,
} from '../utils/liveSync';

export type OptimisticScopeAlias =
  | 'all'
  | 'khata'
  | 'purchases'
  | 'suppliers'
  | 'expenses'
  | 'cashBank'
  | 'accounting'
  | 'rojgar'
  | 'staff';

export type OptimisticScope = MobileSyncDomain | MobileSyncDomain[] | OptimisticScopeAlias;

const OPTIMISTIC_SCOPE_MAP: Record<OptimisticScopeAlias, MobileSyncDomain[]> = {
  all: [...ALL_MOBILE_SYNC_DOMAINS],
  khata: ['customers', 'invoices', 'khataEntries', 'financialAccounts'],
  purchases: ['purchases', 'suppliers', 'purchasePayments', 'purchaseReturns', 'products', 'financialAccounts'],
  suppliers: ['suppliers', 'financialAccounts'],
  expenses: ['expenses', 'expenseCategories', 'recurringExpenses'],
  cashBank: ['financialAccounts', 'cashBankTxns', 'dailyClosings'],
  accounting: ['ledgerAccounts', 'journalEntries', 'accountNotes', 'customers', 'suppliers'],
  rojgar: ['rojgarWorkers', 'rojgarEntries', 'expenses'],
  staff: ['pendingAdmins'],
};

function resolveOptimisticScope(scope?: OptimisticScope): MobileSyncDomain[] {
  if (!scope) return [];
  if (Array.isArray(scope)) return scope;
  if (scope in OPTIMISTIC_SCOPE_MAP) {
    return [...OPTIMISTIC_SCOPE_MAP[scope as OptimisticScopeAlias]];
  }
  return [scope as MobileSyncDomain];
}
import type { Product } from '../types';

export type OptimisticAction<T = any, D = any> =
  | {
      type: 'create';
      domain?: MobileSyncDomain;
      tempItem: T;
      resolveServerItem?: (data: any) => T | null | undefined;
      idFn?: (item: T) => string;
    }
  | {
      type: 'update';
      domain?: MobileSyncDomain;
      targetId: string;
      patch: Partial<T> | ((item: T) => T);
      rollbackPatch?: Partial<T> | ((item: T) => T);
      resolveServerItem?: (data: any) => T | null | undefined;
      idFn?: (item: T) => string;
    }
  | {
      type: 'remove';
      domain?: MobileSyncDomain;
      targetId: string;
      idFn?: (item: T) => string;
    }
  | {
      type: 'stockDelta';
      domain?: MobileSyncDomain;
      items: Array<{ id?: string; variantId?: string; quantity?: number; returnQty?: number }>;
      direction?: 1 | -1;
    }
  | {
      type: 'balanceDelta';
      domain?: MobileSyncDomain;
      targetId: string;
      delta: number;
      idFn?: (item: T) => string;
    };

export interface OptimisticRequestResult<D = any> {
  res?: Response;
  data?: D & { success?: boolean; message?: string; error?: string };
}

export interface RunOptimisticDomainArgs<D = any> {
  actions: OptimisticAction<any, any> | OptimisticAction<any, any>[];
  request: () => Promise<OptimisticRequestResult<D>>;
  scope?: OptimisticScope;
  onCommit?: (data: D) => void | Promise<void>;
  onRollback?: (errMsg: string, data?: D | null) => void;
  errorMessage?: string;
  silentGlobalError?: boolean;
}

export interface RunOptimisticLocalArgs<T = any, D = any> {
  currentList: T[];
  setList: React.Dispatch<React.SetStateAction<T[]>>;
  actions: OptimisticAction<T, D> | OptimisticAction<T, D>[];
  request: () => Promise<OptimisticRequestResult<D>>;
  onCommit?: (data: D) => void | Promise<void>;
  onRollback?: (errMsg: string, data?: D | null) => void;
  errorMessage?: string;
  silentGlobalError?: boolean;
}

interface OptimisticContextValue {
  runOptimisticDomain: <D = any>(
    args: RunOptimisticDomainArgs<D>
  ) => Promise<{ ok: boolean; data?: D | null; error?: string }>;
  runOptimisticLocal: <T = any, D = any>(
    args: RunOptimisticLocalArgs<T, D>
  ) => Promise<{ ok: boolean; data?: D | null; error?: string }>;
  reconcileServerDomain: <T = any>(domain: MobileSyncDomain, serverList: T[]) => T[];
  showErrorToast: (msg: string) => void;
}

const OptimisticContext = createContext<OptimisticContextValue>({
  runOptimisticDomain: async () => ({ ok: false }),
  runOptimisticLocal: async () => ({ ok: false }),
  reconcileServerDomain: (_domain, serverList) => serverList,
  showErrorToast: () => {},
});

export const useOptimistic = () => useContext(OptimisticContext);

function applyActionToArray(list: any[], action: OptimisticAction<any, any>): any[] {
  const idFn = ('idFn' in action && action.idFn) ? action.idFn : getEntityId;
  if (action.type === 'create') {
    return applyOptimisticCreate(list, action.tempItem, idFn);
  }
  if (action.type === 'update') {
    return applyOptimisticUpdate(list, action.targetId, action.patch, idFn);
  }
  if (action.type === 'remove') {
    return applyOptimisticRemove(list, action.targetId, idFn);
  }
  if (action.type === 'stockDelta') {
    return applyOptimisticStockDelta(list as Product[], action.items, action.direction ?? -1);
  }
  if (action.type === 'balanceDelta') {
    return applyOptimisticBalanceDelta(list, action.targetId, action.delta ?? 0, idFn);
  }
  return list;
}

function buildRollbackUpdater(entry: { action: OptimisticAction<any, any>; prevRecord: any }) {
  const { action, prevRecord } = entry;
  const idFn = ('idFn' in action && action.idFn) ? action.idFn : getEntityId;

  if (action.type === 'create') {
    const tempId = getEntityId(action.tempItem);
    return (prev: any[]) => applyOptimisticRemove(prev, tempId, idFn);
  }

  if (action.type === 'update') {
    if (!prevRecord) return (prev: any[]) => prev;
    if (action.rollbackPatch !== undefined) {
      return (prev: any[]) =>
        applyOptimisticUpdate(prev, action.targetId, action.rollbackPatch as any, idFn);
    }
    if (action.patch && typeof action.patch === 'object' && !Array.isArray(action.patch)) {
      const revertFields: Record<string, any> = {};
      for (const key of Object.keys(action.patch)) {
        revertFields[key] = prevRecord[key];
      }
      return (prev: any[]) => applyOptimisticUpdate(prev, action.targetId, revertFields, idFn);
    }
    return (prev: any[]) => applyOptimisticUpdate(prev, action.targetId, () => prevRecord, idFn);
  }

  if (action.type === 'remove') {
    if (!prevRecord) return (prev: any[]) => prev;
    return (prev: any[]) => applyOptimisticCreate(prev, prevRecord, idFn);
  }

  if (action.type === 'stockDelta') {
    return (prev: any[]) =>
      applyOptimisticStockDelta(prev as Product[], action.items, (action.direction ?? -1) > 0 ? -1 : 1);
  }

  if (action.type === 'balanceDelta') {
    return (prev: any[]) =>
      applyOptimisticBalanceDelta(prev, action.targetId, -(action.delta ?? 0), idFn);
  }

  return (prev: any[]) => prev;
}

function extractErrorMessage(
  res: Response | undefined,
  data: Record<string, unknown> | undefined | null,
  err: unknown,
  fallback: string
): string {
  if (data && typeof data === 'object') {
    if (typeof data.message === 'string' && data.message) return data.message;
    if (typeof data.error === 'string' && data.error) return data.error;
  }
  if (err && typeof err === 'object' && 'message' in err && typeof (err as Error).message === 'string') {
    return (err as Error).message;
  }
  if (res && !res.ok && res.status) {
    return fallback || `Request failed (${res.status})`;
  }
  return fallback || 'Operation failed';
}

interface StoredPendingOp extends PendingOptimisticOp<any> {
  opId: string;
}

export function OptimisticProvider({
  children,
  domainsRef,
  settersRef,
  refreshDomains,
  notifyError,
  pendingOpsRef: externalPendingOpsRef,
}: {
  children: React.ReactNode;
  domainsRef: React.MutableRefObject<Partial<Record<MobileSyncDomain, any[]>>>;
  settersRef: React.MutableRefObject<Partial<Record<MobileSyncDomain, React.Dispatch<React.SetStateAction<any[]>>>>>;
  refreshDomains?: (domains: MobileSyncDomain[]) => void;
  notifyError?: (msg: string) => void;
  pendingOpsRef?: React.MutableRefObject<Map<MobileSyncDomain, StoredPendingOp[]>>;
}) {
  const internalPendingOpsRef = useRef<Map<MobileSyncDomain, StoredPendingOp[]>>(new Map());
  const pendingOpsRef = externalPendingOpsRef || internalPendingOpsRef;
  const seqRef = useRef(0);

  const showErrorToast = useCallback(
    (msg: string) => {
      if (msg) notifyError?.(msg);
    },
    [notifyError]
  );

  const pushPendingOps = useCallback((entries: Array<{ opId: string; action: OptimisticAction<any, any> }>) => {
    for (const entry of entries) {
      const domain = entry.action.domain;
      if (!domain) continue;
      const list = pendingOpsRef.current.get(domain) || [];
      pendingOpsRef.current.set(domain, [
        ...list,
        { ...(entry.action as unknown as PendingOptimisticOp<any>), opId: entry.opId },
      ]);
    }
  }, []);

  const clearPendingOp = useCallback((opId: string, entries: Array<{ action: OptimisticAction<any, any> }>) => {
    const touchedDomains = new Set<MobileSyncDomain>();
    for (const e of entries) {
      if (e.action.domain) touchedDomains.add(e.action.domain);
    }
    for (const domain of touchedDomains) {
      const list = pendingOpsRef.current.get(domain) || [];
      const next = list.filter((item) => item.opId !== opId);
      if (next.length > 0) {
        pendingOpsRef.current.set(domain, next);
      } else {
        pendingOpsRef.current.delete(domain);
      }
    }
  }, []);

  const reconcileServerDomain = useCallback(<T = any>(domain: MobileSyncDomain, serverList: T[]): T[] => {
    const ops = pendingOpsRef.current.get(domain);
    if (!ops || ops.length === 0) return serverList;
    return reconcileOptimisticList(serverList as any[], ops) as T[];
  }, []);

  const runOptimisticDomain = useCallback(
    async <D = any>({
      actions,
      request,
      scope,
      onCommit,
      onRollback,
      errorMessage = 'Operation failed',
      silentGlobalError = false,
    }: RunOptimisticDomainArgs<D>) => {
      const actionList = (Array.isArray(actions) ? actions : [actions]).filter(Boolean);
      const opId = `op_${++seqRef.current}`;

      const entries = actionList.map((action) => {
        const domain = action.domain;
        const curList = domain ? domainsRef.current[domain] || [] : [];
        const idFn = ('idFn' in action && action.idFn) ? action.idFn : getEntityId;
        const targetId =
          action.type === 'update' || action.type === 'remove' ? String(action.targetId || '') : '';
        const prevRecord = targetId
          ? (Array.isArray(curList) ? curList : []).find((x) => String(idFn(x) || '') === targetId) || null
          : null;
        return { opId, action, prevRecord };
      });

      if (entries.length > 0) {
        pushPendingOps(entries);
        for (const { action } of entries) {
          if (!action.domain) continue;
          const setter = settersRef.current[action.domain];
          if (!setter) continue;
          const prevList = domainsRef.current[action.domain] || [];
          domainsRef.current[action.domain] = applyActionToArray(prevList, action);
          setter((prev) => applyActionToArray(prev, action));
        }
      }

      try {
        const result = await request();
        const res = result?.res;
        const data = result?.data;
        const ok = res ? res.ok && data?.success !== false : data?.success !== false;

        if (!ok) {
          clearPendingOp(opId, entries);
          for (let i = entries.length - 1; i >= 0; i -= 1) {
            const entry = entries[i];
            const domain = entry.action.domain;
            if (!domain) continue;
            const setter = settersRef.current[domain];
            if (!setter) continue;
            const rollbackUpdater = buildRollbackUpdater(entry);
            domainsRef.current[domain] = rollbackUpdater(domainsRef.current[domain] || []);
            setter(rollbackUpdater);
          }
          const errMsg = extractErrorMessage(res, data as Record<string, unknown>, null, errorMessage);
          if (!silentGlobalError) notifyError?.(errMsg);
          onRollback?.(errMsg, data);
          return { ok: false, error: errMsg, data };
        }

        clearPendingOp(opId, entries);

        for (const { action } of entries) {
          const domain = action.domain;
          if (!domain) continue;
          const setter = settersRef.current[domain];
          if (!setter) continue;
          const idFn = (action as any).idFn || getEntityId;

          if (action.type === 'create') {
            const serverItem = action.resolveServerItem ? action.resolveServerItem(data as D) : null;
            const tempId = getEntityId(action.tempItem);
            const commitUpdater = serverItem
              ? (prev: any[]) => applyOptimisticReplace(prev, tempId, serverItem, idFn)
              : (prev: any[]) => applyOptimisticUpdate(prev, tempId, { _optimistic: false }, idFn);
            domainsRef.current[domain] = commitUpdater(domainsRef.current[domain] || []);
            setter(commitUpdater);
          } else if (action.type === 'update' && action.resolveServerItem) {
            const serverItem = action.resolveServerItem(data as D);
            if (serverItem) {
              const commitUpdater = (prev: any[]) =>
                applyOptimisticUpdate(prev, action.targetId, serverItem, idFn);
              domainsRef.current[domain] = commitUpdater(domainsRef.current[domain] || []);
              setter(commitUpdater);
            }
          }
        }

        await onCommit?.(data as D);
        const resolvedScope = resolveOptimisticScope(scope);
        if (resolvedScope.length > 0 && refreshDomains) {
          refreshDomains(resolvedScope);
        }
        return { ok: true, data };
      } catch (err) {
        clearPendingOp(opId, entries);
        for (let i = entries.length - 1; i >= 0; i -= 1) {
          const entry = entries[i];
          const domain = entry.action.domain;
          if (!domain) continue;
          const setter = settersRef.current[domain];
          if (!setter) continue;
          const rollbackUpdater = buildRollbackUpdater(entry);
          domainsRef.current[domain] = rollbackUpdater(domainsRef.current[domain] || []);
          setter(rollbackUpdater);
        }
        const errMsg = extractErrorMessage(undefined, null, err, errorMessage);
        if (!silentGlobalError) notifyError?.(errMsg);
        onRollback?.(errMsg, null);
        return { ok: false, error: errMsg, data: null };
      }
    },
    [clearPendingOp, domainsRef, notifyError, pushPendingOps, refreshDomains, settersRef]
  );

  const runOptimisticLocal = useCallback(
    async <T = any, D = any>({
      currentList,
      setList,
      actions,
      request,
      onCommit,
      onRollback,
      errorMessage = 'Operation failed',
      silentGlobalError = false,
    }: RunOptimisticLocalArgs<T, D>) => {
      const actionList = (Array.isArray(actions) ? actions : [actions]).filter(Boolean);
      const baseList = Array.isArray(currentList) ? currentList : [];
      const entries = actionList.map((action) => {
        const idFn = ('idFn' in action && action.idFn) ? action.idFn : getEntityId;
        const targetId =
          action.type === 'update' || action.type === 'remove' ? String(action.targetId || '') : '';
        const prevRecord = targetId
          ? baseList.find((x) => String(idFn(x as any) || '') === targetId) || null
          : null;
        return { action, prevRecord };
      });

      if (entries.length > 0) {
        setList((prev) => {
          let next = prev as any[];
          for (const { action } of entries) {
            next = applyActionToArray(next, action);
          }
          return next as T[];
        });
      }

      try {
        const result = await request();
        const res = result?.res;
        const data = result?.data;
        const ok = res ? res.ok && data?.success !== false : data?.success !== false;

        if (!ok) {
          if (entries.length > 0) {
            setList((prev) => {
              let next = prev as any[];
              for (let i = entries.length - 1; i >= 0; i -= 1) {
                next = buildRollbackUpdater(entries[i])(next);
              }
              return next as T[];
            });
          }
          const errMsg = extractErrorMessage(res, data as Record<string, unknown>, null, errorMessage);
          if (!silentGlobalError) notifyError?.(errMsg);
          onRollback?.(errMsg, data);
          return { ok: false, error: errMsg, data };
        }

        if (entries.length > 0) {
          setList((prev) => {
            let next = prev as any[];
            for (const { action } of entries) {
              const idFn = (action as any).idFn || getEntityId;
              if (action.type === 'create') {
                const serverItem = action.resolveServerItem ? action.resolveServerItem(data as D) : null;
                const tempId = getEntityId(action.tempItem as EntityLike);
                next = serverItem
                  ? applyOptimisticReplace(next, tempId, serverItem, idFn)
                  : applyOptimisticUpdate(next, tempId, { _optimistic: false }, idFn);
              } else if (action.type === 'update' && action.resolveServerItem) {
                const serverItem = action.resolveServerItem(data as D);
                if (serverItem) {
                  next = applyOptimisticUpdate(next, action.targetId, serverItem, idFn);
                }
              }
            }
            return next as T[];
          });
        }

        await onCommit?.(data as D);
        return { ok: true, data };
      } catch (err) {
        if (entries.length > 0) {
          setList((prev) => {
            let next = prev as any[];
            for (let i = entries.length - 1; i >= 0; i -= 1) {
              next = buildRollbackUpdater(entries[i])(next);
            }
            return next as T[];
          });
        }
        const errMsg = extractErrorMessage(undefined, null, err, errorMessage);
        if (!silentGlobalError) notifyError?.(errMsg);
        onRollback?.(errMsg, null);
        return { ok: false, error: errMsg, data: null };
      }
    },
    [notifyError]
  );

  const value = useMemo(
    () => ({
      runOptimisticDomain,
      runOptimisticLocal,
      reconcileServerDomain,
      showErrorToast,
    }),
    [runOptimisticDomain, runOptimisticLocal, reconcileServerDomain, showErrorToast]
  );

  return <OptimisticContext.Provider value={value}>{children}</OptimisticContext.Provider>;
}
