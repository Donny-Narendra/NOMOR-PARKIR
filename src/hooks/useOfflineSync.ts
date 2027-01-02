import { useCallback, useEffect, useRef, useState } from 'react';
import type { NetworkStatus } from '../components/NetworkStatusBadge';
import { offlineDb } from '../db/offlineDb';
import { api, ApiClientError, SESSION_REPLACED_CODE } from '../lib/api';
import type { ShiftRecord, SyncOperationType } from '../types/domain';

export const SYNC_RETRY_DELAYS_MS: readonly number[] = [
  5_000,
  15_000,
  30_000,
  60_000,
  120_000,
];

export const MAX_RETRIES = SYNC_RETRY_DELAYS_MS.length;

const JITTER_RATIO = 0.1; // ±10% jitter

export type SyncFailureReason = 'auth' | 'bad_request' | 'max_retries' | null;

type SyncPhase = 'idle' | 'syncing' | 'retrying' | 'paused';

export function calculateBackoffDelayMs(attemptIndex: number): number {
  const safeIndex = Math.max(0, Math.min(attemptIndex, SYNC_RETRY_DELAYS_MS.length - 1));
  const baseDelayMs = SYNC_RETRY_DELAYS_MS[safeIndex] ?? 120_000;
  const jitterMultiplier = 1 - JITTER_RATIO + Math.random() * (JITTER_RATIO * 2);
  return Math.round(baseDelayMs * jitterMultiplier);
}

interface UseOfflineSyncOptions {
  enabled: boolean;
  onActiveShiftSynced?: (shift: ShiftRecord | null) => void;
  onAuthError?: (status: 401 | 403, message: string, code?: string) => void;
}

export interface UseOfflineSyncResult {
  status: NetworkStatus;
  pendingCount: number;
  isOnline: boolean;
  lastSyncAt: number;
  retryCount: number;
  syncError: string | null;
  failureReason: SyncFailureReason;
  syncNow: () => Promise<void>;
  refreshQueueCount: () => Promise<void>;
}

const OP_PRIORITY: Record<SyncOperationType, number> = {
  SHIFT_OPEN: 0,
  PARKING_ENTRY: 1,
  PARKING_EXIT: 2,
  OFFLINE_CLAIM: 2,
  CANCEL: 3,
  GATE_OVERRIDE: 4,
};

export function useOfflineSync({
  enabled,
  onActiveShiftSynced,
  onAuthError,
}: UseOfflineSyncOptions): UseOfflineSyncResult {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [pendingCount, setPendingCount] = useState<number>(0);
  const [syncPhase, setSyncPhase] = useState<SyncPhase>('idle');
  const [retryCount, setRetryCount] = useState<number>(0);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [failureReason, setFailureReason] = useState<SyncFailureReason>(null);
  const [lastSyncAt, setLastSyncAt] = useState<number>(0);

  const syncingRef = useRef<boolean>(false);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryCountRef = useRef<number>(0);
  const isPausedRef = useRef<boolean>(false);
  const failureReasonRef = useRef<SyncFailureReason>(null);
  const isMountedRef = useRef<boolean>(true);
  const enabledRef = useRef<boolean>(enabled);
  const onActiveShiftSyncedRef = useRef<UseOfflineSyncOptions['onActiveShiftSynced']>(
    onActiveShiftSynced
  );
  const onAuthErrorRef = useRef<UseOfflineSyncOptions['onAuthError']>(onAuthError);
  const executeSyncRef = useRef<() => Promise<void>>(async () => {});

  useEffect(() => {
    onActiveShiftSyncedRef.current = onActiveShiftSynced;
  }, [onActiveShiftSynced]);

  useEffect(() => {
    onAuthErrorRef.current = onAuthError;
  }, [onAuthError]);

  const clearRetryTimer = useCallback((): void => {
    if (retryTimerRef.current !== null) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const refreshQueueCount = useCallback(async (): Promise<void> => {
    const count = await offlineDb.sync_queue.count();
    if (!isMountedRef.current) {
      return;
    }
    setPendingCount(count);
    if (count === 0) {
      clearRetryTimer();
      retryCountRef.current = 0;
      isPausedRef.current = false;
      failureReasonRef.current = null;
      setRetryCount(0);
      setSyncError(null);
      setFailureReason(null);
      if (!syncingRef.current) {
        setSyncPhase('idle');
      }
    }
  }, [clearRetryTimer]);

  const executeSync = useCallback(async (): Promise<void> => {
    if (!enabledRef.current || !navigator.onLine || syncingRef.current) {
      return;
    }

    syncingRef.current = true;
    try {
      const rawQueuedItems = await offlineDb.sync_queue.orderBy('localId').toArray();
      if (rawQueuedItems.length === 0) {
        clearRetryTimer();
        retryCountRef.current = 0;
        isPausedRef.current = false;
        failureReasonRef.current = null;
        if (isMountedRef.current) {
          setPendingCount(0);
          setRetryCount(0);
          setSyncError(null);
          setFailureReason(null);
          setSyncPhase('idle');
        }
        return;
      }

      const queuedItems = [...rawQueuedItems].sort((a, b) => {
        const diff = OP_PRIORITY[a.operation] - OP_PRIORITY[b.operation];
        if (diff !== 0) return diff;
        return (a.localId ?? 0) - (b.localId ?? 0);
      });

      if (isMountedRef.current) {
        setSyncPhase('syncing');
        setSyncError(null);
      }

      const response = await api.sync.batch({ items: queuedItems });
      if (response.syncedKeys.length > 0) {
        await offlineDb.sync_queue
          .where('idempotencyKey')
          .anyOf(response.syncedKeys)
          .delete();
      }
      if (response.activeShift && onActiveShiftSyncedRef.current) {
        onActiveShiftSyncedRef.current(response.activeShift);
      }

      clearRetryTimer();
      retryCountRef.current = 0;
      isPausedRef.current = false;
      failureReasonRef.current = null;
      if (isMountedRef.current) {
        setRetryCount(0);
        setSyncError(null);
        setFailureReason(null);
        setSyncPhase('idle');
        setLastSyncAt(Date.now());
      }
    } catch (err: unknown) {
      // Keep items safely in IndexedDB sync_queue whenever sync fails
      if (err instanceof ApiClientError && (err.status === 401 || err.status === 403)) {
        clearRetryTimer();
        retryCountRef.current = 0;
        isPausedRef.current = true;
        failureReasonRef.current = 'auth';

        const isSessionReplaced = err.status === 401 && err.code === SESSION_REPLACED_CODE;
        const authMessage = isSessionReplaced
          ? 'Sesi berakhir karena akun ini digunakan di perangkat lain. Login ulang untuk melanjutkan.'
          : 'Sesi login Anda telah habis. Silakan login ulang untuk melanjutkan sinkronisasi antrean.';
        if (isMountedRef.current) {
          setRetryCount(0);
          setSyncPhase('paused');
          setFailureReason('auth');
          setSyncError(authMessage);
        }
        onAuthErrorRef.current?.(err.status, authMessage, err.code);
      } else if (err instanceof ApiClientError && err.status === 400) {
        clearRetryTimer();
        isPausedRef.current = true;
        failureReasonRef.current = 'bad_request';

        const badRequestMessage =
          err.message || 'Data antrean ditolak server (400 Bad Request).';
        console.error(
          '[useOfflineSync] Sync batch ditolak (400 Bad Request). Auto-retry dihentikan:',
          {
            status: err.status,
            message: badRequestMessage,
          }
        );
        if (isMountedRef.current) {
          setSyncPhase('paused');
          setFailureReason('bad_request');
          setSyncError(badRequestMessage);
        }
      } else if (
        err instanceof ApiClientError &&
        err.status >= 400 &&
        err.status < 500 &&
        err.status !== 429
      ) {
        clearRetryTimer();
        isPausedRef.current = true;
        failureReasonRef.current = 'bad_request';

        const clientErrorMessage =
          err.message || `Sinkronisasi ditolak server (HTTP ${err.status}).`;
        console.error(
          `[useOfflineSync] Sync batch gagal dengan error klien (HTTP ${err.status}). Auto-retry dihentikan:`,
          {
            status: err.status,
            message: clientErrorMessage,
          }
        );
        if (isMountedRef.current) {
          setSyncPhase('paused');
          setFailureReason('bad_request');
          setSyncError(clientErrorMessage);
        }
      } else if (!navigator.onLine) {
        // Offline detected mid-request; wait for browser 'online' event without consuming retry budget
        clearRetryTimer();
        if (isMountedRef.current) {
          setSyncPhase('idle');
        }
      } else {
        // Retryable failure: network error, HTTP 5xx, or HTTP 429
        const currentRetry = retryCountRef.current;
        if (currentRetry >= MAX_RETRIES) {
          clearRetryTimer();
          isPausedRef.current = true;
          failureReasonRef.current = 'max_retries';

          const maxRetryMessage = `Gagal sinkronisasi setelah ${MAX_RETRIES} kali percobaan. Klik badge status untuk mencoba ulang.`;
          if (isMountedRef.current) {
            setSyncPhase('paused');
            setFailureReason('max_retries');
            setSyncError(maxRetryMessage);
          }
        } else {
          const delayMs = calculateBackoffDelayMs(currentRetry);
          const nextRetry = currentRetry + 1;
          retryCountRef.current = nextRetry;
          isPausedRef.current = false;
          failureReasonRef.current = null;

          if (isMountedRef.current) {
            setRetryCount(nextRetry);
            setSyncPhase('retrying');
            setFailureReason(null);
            setSyncError(null);

            clearRetryTimer();
            retryTimerRef.current = setTimeout(() => {
              retryTimerRef.current = null;
              if (!isMountedRef.current || !enabledRef.current || !navigator.onLine) {
                return;
              }
              void executeSyncRef.current();
            }, delayMs);
          }
        }
      }
    } finally {
      syncingRef.current = false;
      await refreshQueueCount();
    }
  }, [clearRetryTimer, refreshQueueCount]);

  useEffect(() => {
    executeSyncRef.current = executeSync;
  }, [executeSync]);

  const syncNow = useCallback(async (): Promise<void> => {
    clearRetryTimer();
    retryCountRef.current = 0;
    isPausedRef.current = false;
    failureReasonRef.current = null;
    if (isMountedRef.current) {
      setRetryCount(0);
      setSyncError(null);
      setFailureReason(null);
      if (!syncingRef.current) {
        setSyncPhase('idle');
      }
    }
    await executeSync();
  }, [clearRetryTimer, executeSync]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      clearRetryTimer();
    };
  }, [clearRetryTimer]);

  useEffect(() => {
    enabledRef.current = enabled;
    if (!enabled) {
      clearRetryTimer();
      return;
    }
    if (isPausedRef.current && failureReasonRef.current === 'auth') {
      isPausedRef.current = false;
      retryCountRef.current = 0;
      failureReasonRef.current = null;
      setRetryCount(0);
      setSyncError(null);
      setFailureReason(null);
      setSyncPhase('idle');
    }
  }, [enabled, clearRetryTimer]);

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
      clearRetryTimer();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [syncNow, clearRetryTimer]);

  useEffect(() => {
    if (
      enabled &&
      isOnline &&
      pendingCount > 0 &&
      !isPausedRef.current &&
      retryTimerRef.current === null &&
      retryCountRef.current === 0
    ) {
      void executeSync();
    }
  }, [enabled, isOnline, pendingCount, executeSync]);

  const status: NetworkStatus = !isOnline
    ? 'offline'
    : syncPhase === 'syncing'
      ? 'syncing'
      : syncPhase === 'retrying'
        ? 'retrying'
        : syncPhase === 'paused'
          ? 'error'
          : 'online';

  return {
    status,
    pendingCount,
    isOnline,
    lastSyncAt,
    retryCount,
    syncError,
    failureReason,
    syncNow,
    refreshQueueCount,
  };
}
