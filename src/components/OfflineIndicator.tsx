import { getAppLocale } from '../utils/dateTime';
import React, { useState, useEffect, useCallback, useSyncExternalStore } from 'react';
import { WifiOff, RefreshCw, AlertCircle, Check, Clock } from 'lucide-react';
import useOffline from '../stores/offlineStore';
import useOnlineStatus from '../hooks/useOnlineStatus';
import { useStoreConfig } from '../stores';
import WooCommerceService from '../services/woocommerce';
import { resolvePendingSale } from '../utils/posOfflineSale';
import { replayOperation } from '../utils/offlineReplay';
import {
  editedFields,
  freshStockDeltaData,
  invalidateCached,
  itemFields,
  singleItemOp,
  stockDeltaData,
  withoutHeldItem,
} from '../utils/offlineConflicts';
import type { PendingOperation } from '../types';
import { tx } from '../utils/i18n';

function ConflictPanel({
  op,
  disabled,
  onKeepMine,
  onUseServer,
  onApplyDelta,
  onKeepMineItem,
  onUseServerItem,
}: {
  op: PendingOperation;
  disabled: boolean;
  onKeepMine: () => void;
  onUseServer: () => void;
  onApplyDelta: () => void;
  onKeepMineItem: (id: number) => void;
  onUseServerItem: (id: number) => void;
}): React.ReactElement | null {
  const c = op.conflict;
  if (!c) return null;
  const show = (v: unknown): string => (typeof v === 'string' ? v : JSON.stringify(v ?? null));
  const btn = 'btn btn-secondary btn-sm px-2 py-1 text-xs';
  const diff = (
    fields: string[],
    mine: Record<string, unknown>,
    server: Record<string, unknown>
  ) => (
    <table className="w-full text-xs text-gray-700 dark:text-gray-200">
      <thead>
        <tr className="text-left text-gray-500 dark:text-gray-400">
          <th className="font-normal">{tx('common.field')}</th>
          <th className="font-normal">{tx('common.mine')}</th>
          <th className="font-normal">{tx('common.server')}</th>
        </tr>
      </thead>
      <tbody>
        {fields.map((f) => (
          <tr key={f}>
            <td>{f}</td>
            <td>{show(mine[f])}</td>
            <td>{show(server[f])}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
  const heldUpdates = (op.data.update as Array<Record<string, unknown>> | undefined) ?? [];
  const heldDeletes = (op.data.delete as number[] | undefined) ?? [];
  return (
    <div className="mt-1 space-y-1" data-testid="conflict-panel">
      <p className="text-xs font-medium text-amber-700 dark:text-amber-400">
        {tx('common.changedOnTheServerWhile')}
      </p>
      {c.items ? (
        c.items.map((it) => (
          <div key={it.id} className="space-y-1" data-testid="conflict-item">
            <p className="text-xs font-medium text-gray-800 dark:text-gray-100">
              {tx('common.item', it.id)}
            </p>
            {diff(
              it.fields,
              heldDeletes.includes(it.id)
                ? { deleted: true }
                : itemFields(heldUpdates.find((u) => u.id === it.id) ?? {}, false),
              it.server
            )}
            <div className="flex flex-wrap gap-1">
              <button className={btn} disabled={disabled} onClick={() => onKeepMineItem(it.id)}>
                {tx('common.keepMine')}
              </button>
              <button className={btn} onClick={() => onUseServerItem(it.id)}>
                {tx('common.useServer')}
              </button>
            </div>
          </div>
        ))
      ) : (
        <>
          {diff(c.fields, editedFields(op), c.server)}
          <div className="flex flex-wrap gap-1">
            <button className={btn} disabled={disabled} onClick={onKeepMine}>
              {tx('common.keepMine')}
            </button>
            <button className={btn} onClick={onUseServer}>
              {tx('common.useServer')}
            </button>
            {stockDeltaData(op) && (
              <button className={btn} disabled={disabled} onClick={onApplyDelta}>
                {tx('common.applyAsDelta')}
                {c.stockDelta! > 0 ? '+' : ''}
                {c.stockDelta})
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

// Rendered outside the Router, so read the HashRouter path from the URL hash.
const subscribeHash = (cb: () => void): (() => void) => {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
};
const isPosRoute = (): boolean => window.location.hash.startsWith('#/pos');

/**
 * OfflineIndicator
 *
 * Displays offline status and pending operations count.
 * Allows manual sync when back online.
 */
function OfflineIndicator(): React.ReactElement | null {
  const { isOnline, checkStatus } = useOnlineStatus();
  const pendingOperations = useOffline((state) => state.pendingOperations);
  const removePendingOperation = useOffline((state) => state.removePendingOperation);
  const incrementRetryCount = useOffline((state) => state.incrementRetryCount);
  const updatePendingOperation = useOffline((state) => state.updatePendingOperation);
  const setLastSyncAttempt = useOffline((state) => state.setLastSyncAttempt);
  const stores = useStoreConfig((state) => state.stores);
  // The POS checkout buttons sit in the bottom-right corner, so the badge moves left there.
  const onPos = useSyncExternalStore(subscribeHash, isPosRoute);

  const discardOperation = (op: PendingOperation): void => {
    if (typeof op.data.clientId === 'string') resolvePendingSale(op.data.clientId, null);
    removePendingOperation(op.id);
  };

  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [syncProgress, setSyncProgress] = useState<number>(0);
  const [showDetails, setShowDetails] = useState<boolean>(false);

  // Conflicted ops wait for the user's choice; they are never auto-synced.
  const syncable = pendingOperations.filter((op) => !op.conflict);
  const hasPendingOps = pendingOperations.length > 0;
  const hasSyncableOps = syncable.length > 0;

  // Process a single pending operation
  const processOperation = useCallback(
    async (operation: PendingOperation): Promise<boolean | 'conflict'> => {
      // Replay against the operation's own store (may differ from the current one).
      const store = stores.find((s) => s.id === operation.storeId);
      if (!store) return false;

      try {
        const result = await replayOperation(new WooCommerceService(store), operation);

        if (result.held) {
          // Batch sent without its conflicting items; those stay as a conflicted op.
          updatePendingOperation(operation.id, {
            ...result.held,
            lastError: tx('settings.changedOnTheServer'),
          });
          return 'conflict';
        }
        if (result.conflict) {
          updatePendingOperation(operation.id, {
            conflict: result.conflict,
            lastError: tx('settings.changedOnTheServer'),
          });
          return 'conflict';
        }
        if (!result.success) {
          updatePendingOperation(operation.id, {
            lastError: result.error ?? tx('rest.syncFailed'),
          });
        }
        return result.success;
      } catch (error) {
        updatePendingOperation(operation.id, {
          lastError: error instanceof Error ? error.message : tx('orders.unknownError'),
        });
        return false;
      }
    },
    [stores, updatePendingOperation]
  );

  // Resolve a held conflict: send the op (optionally rewritten) with no snapshot, so no re-check.
  const sendResolved = async (
    op: PendingOperation,
    data?: Record<string, unknown>
  ): Promise<void> => {
    const next: PendingOperation = {
      ...op,
      data: data ?? op.data,
      conflict: undefined,
      base: undefined,
    };
    updatePendingOperation(op.id, {
      data: next.data,
      conflict: undefined,
      base: undefined,
      lastError: undefined,
    });
    if ((await processOperation(next)) === true) {
      removePendingOperation(op.id);
      invalidateCached(op);
    }
  };

  const serviceFor = (op: PendingOperation): WooCommerceService | null => {
    const store = stores.find((s) => s.id === op.storeId);
    return store ? new WooCommerceService(store) : null;
  };

  // Re-read the server quantity now (it may have moved since detection) before adding my change.
  const applyDelta = async (op: PendingOperation): Promise<void> => {
    const service = serviceFor(op);
    const data = service ? await freshStockDeltaData(service, op) : null;
    if (data) await sendResolved(op, data);
    else updatePendingOperation(op.id, { lastError: tx('rest.couldNotReadTheCurrent') });
  };

  const takeServer = (op: PendingOperation): void => {
    removePendingOperation(op.id);
    invalidateCached(op);
  };

  // Resolve one held item of a batch: send just that item (Keep mine) or drop it (Use server).
  const resolveItem = async (
    op: PendingOperation,
    id: number,
    keepMine: boolean
  ): Promise<void> => {
    if (keepMine && (await processOperation(singleItemOp(op, id))) !== true) return;
    invalidateCached(op);
    const next = withoutHeldItem(op, id);
    if (next) updatePendingOperation(op.id, { ...next, lastError: undefined });
    else removePendingOperation(op.id);
  };

  // Sync all pending operations
  const syncPendingOperations = useCallback(async (): Promise<void> => {
    if (!isOnline || !hasSyncableOps || isSyncing) {
      return;
    }

    setIsSyncing(true);
    setSyncProgress(0);
    setLastSyncAttempt(Date.now());

    const total = syncable.length;
    let processed = 0;

    for (const operation of syncable) {
      const success = await processOperation(operation);

      if (success === true) {
        removePendingOperation(operation.id);
      } else if (success === false) {
        incrementRetryCount(operation.id);
      }

      processed++;
      setSyncProgress(Math.round((processed / total) * 100));

      // Small delay between operations
      await new Promise((resolve) => setTimeout(resolve, 500));
    }

    setIsSyncing(false);
    setSyncProgress(0);
  }, [
    isOnline,
    syncable,
    hasSyncableOps,
    isSyncing,
    processOperation,
    removePendingOperation,
    incrementRetryCount,
    setLastSyncAttempt,
  ]);

  // Auto-sync when coming back online
  useEffect(() => {
    if (isOnline && hasSyncableOps && !isSyncing) {
      // Delay a bit to ensure connectivity is stable
      const timeoutId = setTimeout(() => {
        syncPendingOperations();
      }, 2000);

      return () => clearTimeout(timeoutId);
    }
    return undefined;
  }, [isOnline, hasSyncableOps, isSyncing, syncPendingOperations]);

  // Don't show anything if online and no pending operations
  if (isOnline && !hasPendingOps) {
    return null;
  }

  return (
    <div className={`fixed bottom-4 z-40 ${onPos ? 'left-4' : 'right-4'}`}>
      {/* Main indicator button */}
      <button
        onClick={() => setShowDetails(!showDetails)}
        className={`flex items-center gap-2 px-4 py-2 rounded-lg shadow-lg transition-all ${
          !isOnline
            ? 'bg-red-600 text-white hover:bg-red-700'
            : hasPendingOps
              ? 'bg-yellow-500 text-white hover:bg-yellow-600'
              : 'bg-green-600 text-white hover:bg-green-700'
        }`}
      >
        {!isOnline ? (
          <>
            <WifiOff className="w-5 h-5" />
            <span className="font-medium">
              {tx('common.offline')}
              {hasPendingOps && tx('common.pending', pendingOperations.length)}
            </span>
          </>
        ) : isSyncing ? (
          <>
            <RefreshCw className="w-5 h-5 animate-spin" />
            <span className="font-medium">{tx('common.syncing2', syncProgress)}</span>
          </>
        ) : hasPendingOps ? (
          <>
            <Clock className="w-5 h-5" />
            <span className="font-medium">{tx('common.pending2', pendingOperations.length)}</span>
          </>
        ) : (
          <>
            <Check className="w-5 h-5" />
            <span className="font-medium">{tx('common.synced')}</span>
          </>
        )}
      </button>

      {/* Details panel */}
      {showDetails && (
        <div
          className={`absolute bottom-full mb-2 w-80 ${onPos ? 'left-0' : 'right-0'} bg-white dark:bg-gray-800 rounded-lg shadow-xl border border-gray-200 dark:border-gray-700 overflow-hidden`}
        >
          <div className="p-4 border-b border-gray-200 dark:border-gray-700">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-gray-900 dark:text-white">
                {tx('common.syncStatus')}
              </h3>
              <div
                className={`flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium ${
                  isOnline
                    ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400'
                    : 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400'
                }`}
              >
                <div
                  className={`w-2 h-2 rounded-full ${isOnline ? 'bg-green-500' : 'bg-red-500'}`}
                />
                {isOnline ? tx('common.online') : tx('common.offline')}
              </div>
            </div>
          </div>

          <div className="p-4 max-h-60 overflow-y-auto">
            {pendingOperations.length === 0 ? (
              <p className="text-sm text-gray-500 dark:text-gray-400 text-center py-4">
                {tx('common.noPendingOperations')}
              </p>
            ) : (
              <div className="space-y-2">
                {pendingOperations.map((op) => (
                  <div
                    key={op.id}
                    className="flex items-start gap-2 p-2 bg-gray-50 dark:bg-gray-700 rounded-lg"
                  >
                    <div className="flex-shrink-0 mt-0.5">
                      {op.retryCount >= 3 ? (
                        <AlertCircle className="w-4 h-4 text-red-500" />
                      ) : (
                        <Clock className="w-4 h-4 text-yellow-500" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-900 dark:text-white truncate">
                        {op.type.replace(/_/g, ' ')}
                      </p>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        {new Date(op.timestamp).toLocaleTimeString(getAppLocale())}
                        {op.retryCount > 0 && tx('common.retries', op.retryCount)}
                      </p>
                      {op.conflict ? (
                        <ConflictPanel
                          op={op}
                          disabled={!isOnline}
                          onKeepMine={() => void sendResolved(op)}
                          onUseServer={() => takeServer(op)}
                          onApplyDelta={() => void applyDelta(op)}
                          onKeepMineItem={(id) => void resolveItem(op, id, true)}
                          onUseServerItem={(id) => void resolveItem(op, id, false)}
                        />
                      ) : (
                        op.lastError && (
                          <p className="text-xs text-red-500 mt-1 truncate">{op.lastError}</p>
                        )
                      )}
                    </div>
                    {op.retryCount > 0 && !op.conflict && (
                      <button
                        onClick={() => discardOperation(op)}
                        className="text-xs text-red-600 dark:text-red-400 hover:underline"
                      >
                        {tx('common.discard')}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {hasPendingOps && isOnline && (
            <div className="p-4 border-t border-gray-200 dark:border-gray-700">
              <button
                onClick={syncPendingOperations}
                disabled={isSyncing}
                className="btn btn-primary w-full justify-center"
              >
                <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
                {isSyncing ? tx('common.syncing') : tx('common.syncNow')}
              </button>
            </div>
          )}

          {!isOnline && (
            <div className="p-4 border-t border-gray-200 dark:border-gray-700">
              <button onClick={checkStatus} className="btn btn-secondary w-full">
                <RefreshCw className="w-4 h-4" />
                {tx('common.checkConnection')}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default OfflineIndicator;
