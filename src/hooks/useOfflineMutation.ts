import { useCallback } from 'react';
import useOffline from '../stores/offlineStore';
import useOnlineStatus from './useOnlineStatus';
import { useToast } from './useToast';
import { CLIENT_ID_META, CLIENT_ID_TYPES } from '../utils/offlineCreates';
import { captureBase } from '../utils/offlineConflicts';
import { interceptBatch, mutatePlaceholder } from '../utils/offlinePlaceholders';
import type { PendingOperationType } from '../types';
import { tx } from '../utils/i18n';

interface MutationOptions<T> {
  /** Operation type for offline queue */
  operationType: PendingOperationType;
  /** Data to persist in the queue if offline */
  queueData: Record<string, unknown>;
  /** Store ID for queue tracking */
  storeId: string;
  /** The actual API call to execute when online. Receives the data actually sent (placeholder ids removed from batches). */
  execute: (queueData: Record<string, unknown>) => Promise<T>;
  /** The item(s) as the UI shows them now: conflict-detection snapshot for resources without a cache */
  current?: Record<string, unknown> | Record<string, unknown>[];
  /** Called on successful execution */
  onSuccess?: (result: T) => void | Promise<void>;
  /** Called on failed execution (still online) */
  onError?: (error: string) => void;
}

interface MutationResult {
  queued: boolean;
  success: boolean;
  error?: string;
}

/**
 * Hook for mutations that should be queued when offline and replayed on reconnect.
 *
 * When online: executes immediately, calls onSuccess/onError.
 * When offline: queues the operation and shows a toast — OfflineIndicator replays it.
 */
export function useOfflineMutation() {
  const { isOnline } = useOnlineStatus();
  const addPendingOperation = useOffline((state) => state.addPendingOperation);
  const { showToast } = useToast();

  const mutate = useCallback(
    async <T>(options: MutationOptions<T>): Promise<MutationResult> => {
      const { operationType, queueData, storeId, execute, onSuccess, onError, current } = options;

      // Edits/deletes of an offline-created placeholder act on the queued create, online or not.
      const local = mutatePlaceholder(operationType, queueData, storeId);
      if (local) {
        if (!local.queued) onError?.(local.error);
        return local;
      }

      // Bulk ops: placeholder ids are handled locally, only real ids continue.
      let payload = queueData;
      const batch = interceptBatch(operationType, queueData, storeId);
      if (batch) {
        if ('error' in batch) {
          onError?.(batch.error);
          return { queued: false, success: false, error: batch.error };
        }
        if (!batch.data) return { queued: true, success: false };
        payload = batch.data;
      }

      if (!isOnline) {
        const data = CLIENT_ID_TYPES.includes(operationType)
          ? {
              ...payload,
              meta_data: [
                ...((payload.meta_data as unknown[]) ?? []),
                { key: CLIENT_ID_META, value: crypto.randomUUID() },
              ],
            }
          : payload;
        const base = captureBase(operationType, data, storeId, current);
        if (base) addPendingOperation(operationType, data, storeId, base);
        else addPendingOperation(operationType, data, storeId);
        showToast(tx('manage.youAreOfflineThisChange'), 'warning');
        return { queued: true, success: false };
      }

      try {
        const result = await execute(payload);
        await onSuccess?.(result);
        return { queued: false, success: true };
      } catch (err) {
        const message = err instanceof Error ? err.message : tx('rest.operationFailed');
        onError?.(message);
        return { queued: false, success: false, error: message };
      }
    },
    [isOnline, addPendingOperation, showToast]
  );

  /** Queue-or-run an ApiResponse-returning call (the service layer returns, never throws). */
  const mutateApi = useCallback(
    (
      operationType: PendingOperationType,
      queueData: Record<string, unknown>,
      storeId: string,
      call: () => Promise<{ success: boolean; error?: string }>,
      onError?: (error: string) => void,
      fallback = tx('rest.operationFailed'),
      current?: Record<string, unknown> | Record<string, unknown>[]
    ) =>
      mutate({
        operationType,
        queueData,
        storeId,
        current,
        execute: async () => {
          const r = await call();
          if (!r.success) throw new Error(r.error || fallback);
        },
        onError,
      }),
    [mutate]
  );

  return { mutate, mutateApi, isOnline };
}
