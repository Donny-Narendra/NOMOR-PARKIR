import { useCallback, useEffect, useRef, useState } from 'react';
import type { NetworkStatus } from '../components/NetworkStatusBadge';
import { offlineDb } from '../db/offlineDb';
import { api } from '../lib/api';
import type { ShiftRecord } from '../types/domain';

interface UseOfflineSyncOptions {
  enabled: boolean;
  onActiveShiftSynced?: (shift: ShiftRecord | null) => void;
}

export interface UseOfflineSyncResult {
  status: NetworkStatus;
  pendingCount: number;
  isOnline: boolean;
  lastSyncAt: number;
  syncNow: () => Promise<void>;
  refreshQueueCount: () => Promise<void>;
}

export function useOfflineSync({
  enabled,
  onActiveShiftSynced,
}: UseOfflineSyncOptions): UseOfflineSyncResult {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [pendingCount, setPendingCount] = useState<number>(0);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [lastSyncAt, setLastSyncAt] = useState<number>(0);

  const syncingRef = useRef<boolean>(false);

  const refreshQueueCount = useCallback(async (): Promise<void> => {
    const count = await offlineDb.sync_queue.count();
    setPendingCount(count);
  }, []);

  const syncNow = useCallback(async (): Promise<void> => {
    if (!enabled || !navigator.onLine || syncingRef.current) {
      return;
    }

    const rawQueuedItems = await offlineDb.sync_queue.orderBy('localId').toArray();
    if (rawQueuedItems.length === 0) {
      setPendingCount(0);
      return;
    }

    const opPriority: Record<'SHIFT_OPEN' | 'PARKING_ENTRY' | 'PARKING_EXIT', number> = {
      SHIFT_OPEN: 0,
      PARKING_ENTRY: 1,
      PARKING_EXIT: 2,
    };
    const queuedItems = [...rawQueuedItems].sort((a, b) => {
      const diff = opPriority[a.operation] - opPriority[b.operation];
      if (diff !== 0) return diff;
      return (a.localId ?? 0) - (b.localId ?? 0);
    });

    syncingRef.current = true;
    setIsSyncing(true);
    try {
      const response = await api.sync.batch({ items: queuedItems });
      if (response.syncedKeys.length > 0) {
        await offlineDb.sync_queue
          .where('idempotencyKey')
          .anyOf(response.syncedKeys)
          .delete();
      }
      if (response.activeShift && onActiveShiftSynced) {
        onActiveShiftSynced(response.activeShift);
      }
      setLastSyncAt(Date.now());
    } catch {
      // Keep items safely in IndexedDB sync_queue when offline/network error occurs
    } finally {
      syncingRef.current = false;
      setIsSyncing(false);
      await refreshQueueCount();
    }
  }, [enabled, onActiveShiftSynced, refreshQueueCount]);

  useEffect(() => {
    void refreshQueueCount();
  }, [refreshQueueCount]);

  useEffect(() => {
    const handleOnline = (): void => {
      setIsOnline(true);
      void syncNow();
    };
    const handleOffline = (): void => {
      setIsOnline(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [syncNow]);

  useEffect(() => {
    if (enabled && isOnline && pendingCount > 0) {
      void syncNow();
    }
  }, [enabled, isOnline, pendingCount, syncNow]);

  const status: NetworkStatus = !isOnline ? 'offline' : isSyncing ? 'syncing' : 'online';

  return {
    status,
    pendingCount,
    isOnline,
    lastSyncAt,
    syncNow,
    refreshQueueCount,
  };
}
