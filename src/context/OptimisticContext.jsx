import React, { createContext, useCallback, useContext, useMemo, useRef } from 'react';
import {
  applyOptimisticBalanceDelta,
  applyOptimisticCreate,
  applyOptimisticRemove,
  applyOptimisticReplace,
  applyOptimisticStockDelta,
  applyOptimisticUpdate,
  getEntityId,
  reconcileOptimisticList,
} from '../utils/liveSync';

const OptimisticContext = createContext({
  runOptimisticDomain: async () => ({ ok: false }),
  runOptimisticLocal: async () => ({ ok: false }),
  reconcileServerDomain: (_domain, serverList) => serverList,
  showErrorToast: () => {},
});

export const useOptimistic = () => useContext(OptimisticContext);

function applyDomainAction(list, action) {
  const idFn = action.idFn || getEntityId;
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
    return applyOptimisticStockDelta(list, action.items, action.direction ?? -1);
  }
  if (action.type === 'balanceDelta') {
    return applyOptimisticBalanceDelta(list, action.targetId, action.delta ?? 0, idFn);
  }
  return list;
}

function buildRollbackUpdater(entry) {
  const { action, prevRecord } = entry;
  const idFn = action.idFn || getEntityId;

  if (action.type === 'create') {
    const tempId = getEntityId(action.tempItem);
    return (prev) => applyOptimisticRemove(prev, tempId, idFn);
  }

  if (action.type === 'update') {
    if (!prevRecord) return (prev) => prev;
    if (action.rollbackPatch !== undefined) {
      return (prev) => applyOptimisticUpdate(prev, action.targetId, action.rollbackPatch, idFn);
    }
    if (action.patch && typeof action.patch === 'object' && !Array.isArray(action.patch)) {
      const revertFields = {};
      for (const key of Object.keys(action.patch)) {
        revertFields[key] = prevRecord[key];
      }
      return (prev) => applyOptimisticUpdate(prev, action.targetId, revertFields, idFn);
    }
    return (prev) => applyOptimisticUpdate(prev, action.targetId, () => prevRecord, idFn);
  }

  if (action.type === 'remove') {
    if (!prevRecord) return (prev) => prev;
    return (prev) => applyOptimisticCreate(prev, prevRecord, idFn);
  }

  if (action.type === 'stockDelta') {
    return (prev) => applyOptimisticStockDelta(prev, action.items, -(action.direction ?? -1));
  }

  if (action.type === 'balanceDelta') {
    return (prev) => applyOptimisticBalanceDelta(prev, action.targetId, -(action.delta ?? 0), idFn);
  }

  return (prev) => prev;
}

function extractErrorMessage(res, data, err, fallback) {
  if (data && typeof data === 'object') {
    if (data.message) return String(data.message);
    if (data.error) return String(data.error);
  }
  if (err && typeof err === 'object' && err.message) {
    return String(err.message);
  }
  if (res && !res.ok && res.status) {
    return fallback || `Request failed (${res.status})`;
  }
  return fallback || 'Operation failed';
}

export function OptimisticProvider({
  children,
  domainsRef,
  settersRef,
  refreshScope,
  notifyError,
  pendingOpsRef: externalPendingOpsRef,
}) {
  const internalPendingOpsRef = useRef(new Map());
  const pendingOpsRef = externalPendingOpsRef || internalPendingOpsRef;
  const seqRef = useRef(0);

  // Keep the latest callbacks in refs so the context value stays stable when
  // the app root re-renders. Consumers only update when data really changes.
  const notifyErrorRef = useRef(notifyError);
  notifyErrorRef.current = notifyError;
  const refreshScopeRef = useRef(refreshScope);
  refreshScopeRef.current = refreshScope;

  const showErrorToast = useCallback((msg) => {
    if (msg) notifyErrorRef.current?.(msg);
  }, []);

  const pushPendingOps = useCallback((entries) => {
    for (const entry of entries) {
      const { domain } = entry.action;
      const list = pendingOpsRef.current.get(domain) || [];
      pendingOpsRef.current.set(domain, [...list, { ...entry.action, opId: entry.opId }]);
    }
  }, []);

  const clearPendingOp = useCallback((opId, entries) => {
    const touchedDomains = new Set(entries.map((e) => e.action.domain));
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

  const reconcileServerDomain = useCallback((domain, serverList) => {
    const ops = pendingOpsRef.current.get(domain);
    if (!ops || ops.length === 0) return serverList;
    return reconcileOptimisticList(serverList, ops);
  }, []);

  const runOptimisticDomain = useCallback(
    async ({
      actions = [],
      request,
      scope = '',
      onCommit,
      onRollback,
      errorMessage = 'Operation failed',
      silentGlobalError = false,
    }) => {
      const actionList = Array.isArray(actions) ? actions.filter(Boolean) : [actions].filter(Boolean);
      const opId = `op_${++seqRef.current}`;

      const entries = actionList.map((action) => {
        const curList = domainsRef.current?.[action.domain] || [];
        const idFn = action.idFn || getEntityId;
        const targetId =
          action.type === 'update' || action.type === 'remove'
            ? String(action.targetId || '')
            : '';
        const prevRecord = targetId
          ? (Array.isArray(curList) ? curList : []).find((x) => String(idFn(x) || '') === targetId) || null
          : null;
        return { opId, action, prevRecord };
      });

      if (entries.length > 0) {
        pushPendingOps(entries);
        for (const { action } of entries) {
          const setter = settersRef.current?.[action.domain];
          if (!setter) continue;
          const prevList = domainsRef.current?.[action.domain] || [];
          if (domainsRef.current) {
            domainsRef.current[action.domain] = applyDomainAction(prevList, action);
          }
          setter((prev) => applyDomainAction(prev, action));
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
            const setter = settersRef.current?.[entry.action.domain];
            if (!setter) continue;
            const rollbackUpdater = buildRollbackUpdater(entry);
            if (domainsRef.current) {
              domainsRef.current[entry.action.domain] = rollbackUpdater(
                domainsRef.current[entry.action.domain] || []
              );
            }
            setter(rollbackUpdater);
          }
          const errMsg = extractErrorMessage(res, data, null, errorMessage);
          if (!silentGlobalError) notifyErrorRef.current?.(errMsg);
          onRollback?.(errMsg, data);
          return { ok: false, error: errMsg, data };
        }

        clearPendingOp(opId, entries);

        for (const { action } of entries) {
          const setter = settersRef.current?.[action.domain];
          if (!setter) continue;
          const idFn = action.idFn || getEntityId;

          if (action.type === 'create') {
            const serverItem = action.resolveServerItem ? action.resolveServerItem(data) : null;
            const tempId = getEntityId(action.tempItem);
            const commitUpdater = serverItem
              ? (prev) => applyOptimisticReplace(prev, tempId, serverItem, idFn)
              : (prev) => applyOptimisticUpdate(prev, tempId, { _optimistic: false }, idFn);
            if (domainsRef.current) {
              domainsRef.current[action.domain] = commitUpdater(domainsRef.current[action.domain] || []);
            }
            setter(commitUpdater);
          } else if (action.type === 'update') {
            const serverItem = action.resolveServerItem ? action.resolveServerItem(data) : null;
            if (serverItem) {
              const commitUpdater = (prev) =>
                applyOptimisticUpdate(prev, action.targetId, serverItem, idFn);
              if (domainsRef.current) {
                domainsRef.current[action.domain] = commitUpdater(domainsRef.current[action.domain] || []);
              }
              setter(commitUpdater);
            }
          }
        }

        await onCommit?.(data);
        if (scope && refreshScopeRef.current) {
          refreshScopeRef.current(scope);
        }
        return { ok: true, data };
      } catch (err) {
        clearPendingOp(opId, entries);
        for (let i = entries.length - 1; i >= 0; i -= 1) {
          const entry = entries[i];
          const setter = settersRef.current?.[entry.action.domain];
          if (!setter) continue;
          const rollbackUpdater = buildRollbackUpdater(entry);
          if (domainsRef.current) {
            domainsRef.current[entry.action.domain] = rollbackUpdater(
              domainsRef.current[entry.action.domain] || []
            );
          }
          setter(rollbackUpdater);
        }
        const errMsg = extractErrorMessage(null, null, err, errorMessage);
        if (!silentGlobalError) notifyErrorRef.current?.(errMsg);
        onRollback?.(errMsg, null);
        return { ok: false, error: errMsg, data: null };
      }
    },
    [clearPendingOp, domainsRef, pushPendingOps, settersRef]
  );

  const runOptimisticLocal = useCallback(
    async ({
      currentList = [],
      setList,
      actions = [],
      request,
      onCommit,
      onRollback,
      errorMessage = 'Operation failed',
      silentGlobalError = false,
    }) => {
      const actionList = Array.isArray(actions) ? actions.filter(Boolean) : [actions].filter(Boolean);
      const baseList = Array.isArray(currentList) ? currentList : [];
      const entries = actionList.map((action) => {
        const idFn = action.idFn || getEntityId;
        const targetId =
          action.type === 'update' || action.type === 'remove'
            ? String(action.targetId || '')
            : '';
        const prevRecord = targetId
          ? baseList.find((x) => String(idFn(x) || '') === targetId) || null
          : null;
        return { action, prevRecord };
      });

      if (entries.length > 0 && setList) {
        setList((prev) => {
          let next = prev;
          for (const { action } of entries) {
            next = applyDomainAction(next, action);
          }
          return next;
        });
      }

      try {
        const result = await request();
        const res = result?.res;
        const data = result?.data;
        const ok = res ? res.ok && data?.success !== false : data?.success !== false;

        if (!ok) {
          if (entries.length > 0 && setList) {
            setList((prev) => {
              let next = prev;
              for (let i = entries.length - 1; i >= 0; i -= 1) {
                next = buildRollbackUpdater(entries[i])(next);
              }
              return next;
            });
          }
          const errMsg = extractErrorMessage(res, data, null, errorMessage);
          if (!silentGlobalError) notifyErrorRef.current?.(errMsg);
          onRollback?.(errMsg, data);
          return { ok: false, error: errMsg, data };
        }

        if (entries.length > 0 && setList) {
          setList((prev) => {
            let next = prev;
            for (const { action } of entries) {
              const idFn = action.idFn || getEntityId;
              if (action.type === 'create') {
                const serverItem = action.resolveServerItem ? action.resolveServerItem(data) : null;
                const tempId = getEntityId(action.tempItem);
                next = serverItem
                  ? applyOptimisticReplace(next, tempId, serverItem, idFn)
                  : applyOptimisticUpdate(next, tempId, { _optimistic: false }, idFn);
              } else if (action.type === 'update' && action.resolveServerItem) {
                const serverItem = action.resolveServerItem(data);
                if (serverItem) {
                  next = applyOptimisticUpdate(next, action.targetId, serverItem, idFn);
                }
              }
            }
            return next;
          });
        }

        await onCommit?.(data);
        return { ok: true, data };
      } catch (err) {
        if (entries.length > 0 && setList) {
          setList((prev) => {
            let next = prev;
            for (let i = entries.length - 1; i >= 0; i -= 1) {
              next = buildRollbackUpdater(entries[i])(next);
            }
            return next;
          });
        }
        const errMsg = extractErrorMessage(null, null, err, errorMessage);
        if (!silentGlobalError) notifyErrorRef.current?.(errMsg);
        onRollback?.(errMsg, null);
        return { ok: false, error: errMsg, data: null };
      }
    },
    []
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
