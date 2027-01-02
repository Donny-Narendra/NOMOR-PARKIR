import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Lock, Maximize2, Ticket, X } from 'lucide-react';
import { AppShell, type NavSection } from './components/layout/AppShell';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { offlineDb } from './db/offlineDb';
import { useOfflineSync } from './hooks/useOfflineSync';
import { api, ApiClientError, SESSION_REPLACED_CODE } from './lib/api';
import {
  disconnectBridge,
  ensureBridgeConnected,
  PARKED_LIST_CHANGED_EVENT,
  printAndOpenEntry,
  shouldAutoConnectBridge,
  subscribeEntryPressed,
} from './services/hardwareBridgeClient';
import { loadPrinterConfig, PRINTER_CONFIG_CHANGED_EVENT } from './lib/printer';
import { DispenserKioskPage } from './pages/DispenserKioskPage';
import { LoginPage } from './pages/LoginPage';
import { PosWorkspacePage, type AutoGateLastEntry } from './pages/PosWorkspacePage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage, type SettingsTab } from './pages/SettingsPage';
import { ShiftsPage } from './pages/ShiftsPage';
import type { DispenserDeviceConfig, ParkingTransaction, ShiftRecord } from './types/domain';
import {
  getOrCreateDevicePrefix,
  peekNextDailyTicketNumber,
  syncLocalDailySequence,
} from './utils/devicePrefix';
import {
  DISPENSER_CONFIG_CHANGED_EVENT,
  incrementPaperRollUsed,
  loadCachedLostTicketFine,
  loadDispenserConfig,
} from './utils/dispenserConfig';
import { playErrorBeep, playSuccessBeep } from './utils/kioskAudio';
import { formatEntryDateTimeWib2DigitYear } from './utils/qrCodeSvg';

interface AutoGateToast {
  id: number;
  severity: 'success' | 'warning' | 'error';
  message: string;
}

function getPageTitle(section: NavSection): string {
  switch (section) {
    case 'pos':
      return 'Pos Parkir Utama';
    case 'shifts':
      return 'Manajemen Shift & Rekonsiliasi';
    case 'reports':
      return 'Dashboard & Laporan Keuangan';
    case 'settings':
      return 'Pengaturan Sistem';
  }
}

interface ReauthAlertBannerProps {
  username: string;
  syncAuthWarning: string | null;
  reauthPassword: string;
  reauthError: string | null;
  isReauthenticating: boolean;
  onPasswordChange: (value: string) => void;
  onSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
  className?: string;
}

const ReauthAlertBanner: React.FC<ReauthAlertBannerProps> = ({
  username,
  syncAuthWarning,
  reauthPassword,
  reauthError,
  isReauthenticating,
  onPasswordChange,
  onSubmit,
  className = 'mb-5',
}) => (
  <div
    role="alert"
    data-kiosk-ignore-hotkey="true"
    className={`${className} p-4 rounded-lg border border-[#D97706]/50 bg-[#FEF3C7] text-[#78350F] space-y-3`}
  >
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex items-start gap-2.5 text-sm font-semibold">
        <Lock className="w-5 h-5 shrink-0 text-[#D97706] mt-0.5" />
        <div>
          <p>
            {syncAuthWarning
              ? 'Sesi login habis — Login ulang diperlukan untuk sinkronisasi'
              : 'Koneksi kembali online — Autentikasi ulang diperlukan untuk sinkronisasi'}
          </p>
          <p className="text-xs font-medium text-[#92400E] mt-0.5">
            {syncAuthWarning ??
              `Anda masuk menggunakan sesi offline (${username}). Masukkan password untuk memperbarui token JWT sebelum mengirim antrean ke server.`}{' '}
            Antrean transaksi tetap tersimpan aman di perangkat.
          </p>
        </div>
      </div>

      <form className="flex flex-wrap items-center gap-2 w-full sm:w-auto" onSubmit={onSubmit}>
        <input
          type="password"
          value={reauthPassword}
          onChange={(e) => onPasswordChange(e.target.value)}
          placeholder="Password akun..."
          aria-label="Password untuk autentikasi ulang"
          className="min-h-[40px] flex-1 sm:w-48 px-3 rounded-lg border border-[#D97706]/50 bg-[#FFFFFF] text-sm text-[#0F172A] focus:outline-none focus:border-[#2563EB]"
        />
        <button
          type="submit"
          disabled={isReauthenticating}
          className="min-h-[40px] px-4 rounded-lg bg-[#D97706] hover:bg-[#B45309] text-white text-xs font-bold transition-colors disabled:opacity-60"
        >
          {isReauthenticating ? 'Memverifikasi...' : 'Sinkronkan Sesi'}
        </button>
      </form>
    </div>

    {reauthError && (
      <p className="text-xs font-bold text-[#991B1B] bg-[#FEF2F2] border border-[#DC2626]/40 rounded px-3 py-2">
        {reauthError}
      </p>
    )}
  </div>
);

const AuthenticatedWorkspace: React.FC = () => {
  const { user, isLoading, isOfflineSession, needsReauth, reauthenticate, requireReauth, logout } =
    useAuth();
  const [dispenserConfig, setDispenserConfig] = useState<DispenserDeviceConfig>(() =>
    loadDispenserConfig()
  );
  const [bridgeActive, setBridgeActive] = useState<boolean>(() => shouldAutoConnectBridge());
  const [autoGateToasts, setAutoGateToasts] = useState<AutoGateToast[]>([]);
  const [lastAutoGateEntry, setLastAutoGateEntry] = useState<AutoGateLastEntry | null>(null);
  const [lastAutoGateError, setLastAutoGateError] = useState<string | null>(null);
  const [isKioskScreenActive, setIsKioskScreenActive] = useState<boolean>(() => {
    if (typeof window !== 'undefined' && window.location.pathname === '/dispenser') {
      return true;
    }
    return loadDispenserConfig().deviceMode === 'DISPENSER';
  });
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTab>('vehicles');
  const [activeNav, setActiveNav] = useState<NavSection>('pos');
  const [posParkedFilter, setPosParkedFilter] = useState<'all' | 'overnight'>(() => {
    if (typeof window === 'undefined') return 'all';
    const params = new URLSearchParams(window.location.search);
    return params.get('filter') === 'overnight' ? 'overnight' : 'all';
  });
  const [reportsTab, setReportsTab] = useState<'summary' | 'audit'>('summary');
  const [auditShiftId, setAuditShiftId] = useState<number | null>(null);
  const [activeShift, setActiveShift] = useState<ShiftRecord | null>(null);
  const [reauthPassword, setReauthPassword] = useState<string>('');
  const [reauthError, setReauthError] = useState<string | null>(null);
  const [syncAuthWarning, setSyncAuthWarning] = useState<string | null>(null);
  const [isReauthenticating, setIsReauthenticating] = useState<boolean>(false);
  const shiftUpdateSeqRef = useRef<number>(0);

  const handleActiveShiftChange = useCallback((nextShift: ShiftRecord | null): void => {
    shiftUpdateSeqRef.current += 1;
    setActiveShift(nextShift);
  }, []);

  const offlineSync = useOfflineSync({
    enabled: Boolean(user) && !needsReauth,
    onActiveShiftSynced: useCallback(
      (syncedShift: ShiftRecord | null) => {
        if (syncedShift) {
          handleActiveShiftChange(syncedShift);
          void offlineDb.local_active_shift.put({ key: 'current', shift: syncedShift });
        }
      },
      [handleActiveShiftChange]
    ),
    onAuthError: useCallback(
      (_status: 401 | 403, message: string, code?: string) => {
        if (code === SESSION_REPLACED_CODE) {
          return;
        }
        setSyncAuthWarning(message);
        requireReauth();
      },
      [requireReauth]
    ),
  });

  const userId = user?.id ?? null;

  const syncActiveShift = useCallback(async () => {
    if (userId === null) {
      handleActiveShiftChange(null);
      return;
    }

    const startSeq = shiftUpdateSeqRef.current;

    const loadCachedShift = async (): Promise<void> => {
      const cached = await offlineDb.local_active_shift.get('current');
      if (cached && cached.shift.user_id === userId) {
        handleActiveShiftChange(cached.shift);
      } else {
        handleActiveShiftChange(null);
      }
    };

    if (!navigator.onLine || needsReauth) {
      await loadCachedShift();
      return;
    }

    try {
      const data = await api.shifts.list({ active_only: true });
      if (shiftUpdateSeqRef.current !== startSeq && data.activeShift === null) {
        return;
      }
      handleActiveShiftChange(data.activeShift);
      if (data.activeShift) {
        await offlineDb.local_active_shift.put({ key: 'current', shift: data.activeShift });
      } else {
        const pendingShiftOpen = await offlineDb.sync_queue
          .where('operation')
          .equals('SHIFT_OPEN')
          .count();
        if (pendingShiftOpen === 0) {
          await offlineDb.local_active_shift.delete('current');
        } else {
          await loadCachedShift();
        }
      }
    } catch (err) {
      if (!(err instanceof ApiClientError)) {
        await loadCachedShift();
      }
    }
  }, [userId, needsReauth, handleActiveShiftChange]);

  useEffect(() => {
    void syncActiveShift();
  }, [syncActiveShift]);

  const activeShiftRef = useRef<ShiftRecord | null>(activeShift);
  const dispenserConfigRef = useRef<DispenserDeviceConfig>(dispenserConfig);
  const bgEntryProcessingRef = useRef<boolean>(false);
  const bgEntryCooldownUntilRef = useRef<number>(0);
  const toastSeqRef = useRef<number>(0);
  const toastTimersRef = useRef<Map<number, number>>(new Map());

  useEffect(() => {
    activeShiftRef.current = activeShift;
  }, [activeShift]);

  useEffect(() => {
    dispenserConfigRef.current = dispenserConfig;
  }, [dispenserConfig]);

  const dismissAutoGateToast = useCallback((id: number): void => {
    const existing = toastTimersRef.current.get(id);
    if (existing !== undefined) {
      window.clearTimeout(existing);
      toastTimersRef.current.delete(id);
    }
    setAutoGateToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushAutoGateToast = useCallback(
    (severity: AutoGateToast['severity'], message: string): void => {
      toastSeqRef.current += 1;
      const id = toastSeqRef.current;
      const durationMs = severity === 'error' ? 9000 : severity === 'warning' ? 7000 : 4500;

      setAutoGateToasts((prev) => {
        const next = [...prev, { id, severity, message }];
        return next.length > 3 ? next.slice(next.length - 3) : next;
      });

      const timerId = window.setTimeout(() => {
        toastTimersRef.current.delete(id);
        setAutoGateToasts((prev) => prev.filter((item) => item.id !== id));
      }, durationMs);
      toastTimersRef.current.set(id, timerId);
    },
    []
  );

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      timers.forEach((timerId) => {
        window.clearTimeout(timerId);
      });
      timers.clear();
    };
  }, []);

  // Sinkronkan konfigurasi perangkat & status auto-connect Hardware Bridge secara instan
  useEffect(() => {
    const handleConfigChange = (event: Event): void => {
      if (event.type === DISPENSER_CONFIG_CHANGED_EVENT) {
        const custom = event as CustomEvent<DispenserDeviceConfig>;
        const nextConfig =
          custom.detail && typeof custom.detail === 'object'
            ? custom.detail
            : loadDispenserConfig();
        dispenserConfigRef.current = nextConfig;
        setDispenserConfig(nextConfig);
      }

      const nextBridgeActive = shouldAutoConnectBridge();
      setBridgeActive(nextBridgeActive);
      if (nextBridgeActive) {
        ensureBridgeConnected();
      } else {
        disconnectBridge();
      }
    };

    window.addEventListener(DISPENSER_CONFIG_CHANGED_EVENT, handleConfigChange);
    window.addEventListener(PRINTER_CONFIG_CHANGED_EVENT, handleConfigChange);
    return () => {
      window.removeEventListener(DISPENSER_CONFIG_CHANGED_EVENT, handleConfigChange);
      window.removeEventListener(PRINTER_CONFIG_CHANGED_EVENT, handleConfigChange);
    };
  }, []);

  // Pengaman native browser sebelum tab ditutup / reload saat Mode 3 & Shift OPEN
  useEffect(() => {
    if (
      dispenserConfig.deviceMode !== 'AUTO_GATE_BRIDGE' ||
      activeShift?.status !== 'OPEN'
    ) {
      return;
    }

    const handleBeforeUnload = (event: BeforeUnloadEvent): void => {
      event.preventDefault();
      event.returnValue = '';
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [dispenserConfig.deviceMode, activeShift?.status]);

  // Pastikan Local Hardware Bridge tetap terhubung & tangani ENTRY_PRESSED fail-safe untuk Mode 3 (AUTO_GATE_BRIDGE)
  useEffect(() => {
    if (!user) {
      return;
    }

    if (!bridgeActive) {
      disconnectBridge();
      return;
    }

    ensureBridgeConnected();

    // Saat layar Kiosk Mode 2 aktif, DispenserKioskPage yang menangani ENTRY_PRESSED (hindari duplikasi)
    if (isKioskScreenActive || dispenserConfig.deviceMode !== 'AUTO_GATE_BRIDGE') {
      return;
    }

    const unsubscribe = subscribeEntryPressed(() => {
      const currentDispenserCfg = dispenserConfigRef.current;
      if (
        currentDispenserCfg.deviceMode !== 'AUTO_GATE_BRIDGE' ||
        !currentDispenserCfg.autoPrintAndOpenEntry
      ) {
        return;
      }

      if (bgEntryProcessingRef.current || Date.now() < bgEntryCooldownUntilRef.current) {
        return;
      }

      const shift = activeShiftRef.current;
      if (!shift || shift.status !== 'OPEN') {
        const msg = 'Buka Shift dulu agar tombol arcade dapat mencetak karcis!';
        bgEntryCooldownUntilRef.current = Date.now() + 1500;
        setLastAutoGateError(msg);
        playErrorBeep();
        pushAutoGateToast('warning', msg);
        return;
      }

      bgEntryProcessingRef.current = true;
      const cooldownMs = currentDispenserCfg.autoGateCooldownSeconds * 1000;

      void (async () => {
        try {
          const now = new Date();
          const ticketNumber = peekNextDailyTicketNumber(now);
          const txId = crypto.randomUUID();
          const entryTime = now.toISOString();
          const entryTimeFormatted = formatEntryDateTimeWib2DigitYear(entryTime);
          const billingMonth = entryTime.slice(0, 7);
          const printerCfg = loadPrinterConfig();
          const lostFine = loadCachedLostTicketFine();

          // Fail-Safe Pintu Masuk: cetak & buka CH1 DULU sebelum menyimpan PARKED
          const res = await printAndOpenEntry({
            ticketNumber,
            entryTime: entryTimeFormatted,
            siteName: printerCfg.venueName,
            footerMessage: printerCfg.footerMessage,
            barcodeMode: printerCfg.barcodeMode ?? 'qr',
            lostTicketFine: lostFine,
            vehicleName: 'Ditentukan di Keluar',
          });

          if (!res.ok && !res.printed) {
            const errMsg = 'Gagal cetak karcis di printer! Portal masuk tetap tertutup.';
            setLastAutoGateError(errMsg);
            playErrorBeep();
            pushAutoGateToast('error', errMsg);
            return;
          }

          // Cetak fisik sukses (HTTP 200 atau HTTP 503 printed=true) -> commit urutan & kertas lokal
          syncLocalDailySequence(ticketNumber, now);
          incrementPaperRollUsed(1);

          const buildOfflineTx = (): ParkingTransaction => ({
            id: txId,
            ticket_number: ticketNumber,
            plate_number: null,
            vehicle_type_id: null,
            vehicle_name: null,
            flat_rate: 0,
            shortcut_key: null,
            entry_source: 'DISPENSER',
            entry_time: entryTime,
            exit_time: null,
            entry_shift_id: shift.id,
            exit_shift_id: null,
            status: 'PARKED',
            payment_method: null,
            amount: 0,
            is_vip: 0,
            vip_reason: null,
            billing_month: billingMonth,
            created_at: entryTime,
          });

          const saveOfflineEntry = async (): Promise<ParkingTransaction> => {
            const offlineTx = buildOfflineTx();
            await offlineDb.local_parked.put(offlineTx);
            await offlineDb.sync_queue.add({
              idempotencyKey: `entry:${txId}`,
              operation: 'PARKING_ENTRY',
              payload: {
                id: txId,
                ticket_number: ticketNumber,
                entry_source: 'DISPENSER',
                plate_number: null,
                vehicle_type_id: null,
                entry_time: entryTime,
                entry_shift_id: shift.id,
                billing_month: billingMonth,
              },
              createdAt: entryTime,
            });
            await offlineSync.refreshQueueCount();
            return offlineTx;
          };

          let savedTx: ParkingTransaction;
          if (typeof navigator !== 'undefined' && !navigator.onLine) {
            savedTx = await saveOfflineEntry();
          } else {
            try {
              const { transaction } = await api.parking.entry({
                id: txId,
                ticket_number: ticketNumber,
                entry_time: entryTime,
                entry_source: 'DISPENSER',
                plate_number: null,
                vehicle_type_id: null,
                device_prefix: getOrCreateDevicePrefix(),
              });
              syncLocalDailySequence(transaction.ticket_number, now);
              await offlineDb.local_parked.put(transaction);
              savedTx = transaction;
            } catch (entryErr: unknown) {
              if (
                !(entryErr instanceof ApiClientError) ||
                entryErr.status === 401 ||
                entryErr.status >= 500
              ) {
                savedTx = await saveOfflineEntry();
              } else {
                const errMsg = `Karcis #${ticketNumber} tercetak, tetapi gagal disimpan ke server: ${entryErr.message}`;
                setLastAutoGateError(errMsg);
                playErrorBeep();
                pushAutoGateToast('error', errMsg);
                return;
              }
            }
          }

          if (typeof window !== 'undefined') {
            window.dispatchEvent(
              new CustomEvent<{
                transaction: ParkingTransaction;
                source: 'auto_gate_bridge';
              }>(PARKED_LIST_CHANGED_EVENT, {
                detail: {
                  transaction: savedTx,
                  source: 'auto_gate_bridge',
                },
              })
            );
          }

          setLastAutoGateEntry({
            ticketNumber: savedTx.ticket_number,
            entryTime: savedTx.entry_time,
            gateOpened: res.gateOpened,
            warning: res.ok ? null : res.message,
          });
          setLastAutoGateError(res.ok ? null : res.message);

          if (!res.ok) {
            playErrorBeep();
            pushAutoGateToast(
              'warning',
              `Karcis #${savedTx.ticket_number} tercetak, tetapi Arduino gagal membuka Portal Masuk (CH1). Gunakan tombol darurat.`
            );
          } else if (currentDispenserCfg.backgroundEntryNotify) {
            playSuccessBeep();
            pushAutoGateToast(
              'success',
              `Masuk #${savedTx.ticket_number} • Karcis tercetak & Portal Masuk dibuka`
            );
          }
        } catch {
          const errMsg = 'Terjadi kendala saat memproses pintu masuk otomatis.';
          setLastAutoGateError(errMsg);
          playErrorBeep();
          pushAutoGateToast('error', errMsg);
        } finally {
          bgEntryCooldownUntilRef.current = Date.now() + cooldownMs;
          bgEntryProcessingRef.current = false;
        }
      })();
    });

    return () => {
      unsubscribe();
    };
  }, [
    user,
    bridgeActive,
    isKioskScreenActive,
    dispenserConfig.deviceMode,
    offlineSync,
    pushAutoGateToast,
  ]);

  const handleExitKioskToSettings = useCallback((): void => {
    setDispenserConfig(loadDispenserConfig());
    setIsKioskScreenActive(false);
    setSettingsInitialTab('dispenser');
    setActiveNav('settings');
    if (typeof window !== 'undefined' && window.location.pathname.startsWith('/dispenser')) {
      window.history.replaceState(window.history.state, '', '/');
    }
  }, []);

  const handleOpenDispenserKiosk = useCallback((): void => {
    setDispenserConfig(loadDispenserConfig());
    setIsKioskScreenActive(true);
    if (typeof window !== 'undefined' && window.location.pathname !== '/dispenser') {
      window.history.replaceState(window.history.state, '', '/dispenser');
    }
  }, []);

  const handleSelectNav = useCallback(
    (nextNav: NavSection): void => {
      if (nextNav !== 'settings' || activeNav !== 'settings') {
        setSettingsInitialTab('vehicles');
      }
      setActiveNav(nextNav);
    },
    [activeNav]
  );

  const handleParkedFilterChange = useCallback((nextFilter: 'all' | 'overnight'): void => {
    setPosParkedFilter(nextFilter);
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (nextFilter === 'overnight') {
      url.searchParams.set('filter', 'overnight');
    } else {
      url.searchParams.delete('filter');
    }
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  }, []);

  const handleReauthSubmit = async (e: React.FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    if (!reauthPassword) {
      setReauthError('Masukkan password akun Anda.');
      return;
    }
    setReauthError(null);
    setIsReauthenticating(true);
    try {
      await reauthenticate(reauthPassword);
      setReauthPassword('');
      setSyncAuthWarning(null);
    } catch (err) {
      setReauthError(
        err instanceof Error && err.message ? err.message : 'Gagal memverifikasi ulang sesi.'
      );
    } finally {
      setIsReauthenticating(false);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center text-sm font-semibold text-[#475569]">
        Memuat sesi NOMOR-PARKIR...
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  if (isKioskScreenActive) {
    return (
      <div className="min-h-screen flex flex-col">
        {needsReauth && (
          <ReauthAlertBanner
            username={user.username}
            syncAuthWarning={syncAuthWarning}
            reauthPassword={reauthPassword}
            reauthError={reauthError}
            isReauthenticating={isReauthenticating}
            onPasswordChange={setReauthPassword}
            onSubmit={(e) => void handleReauthSubmit(e)}
            className="m-3 mb-0"
          />
        )}
        <DispenserKioskPage
          user={user}
          activeShift={activeShift}
          isOnline={offlineSync.isOnline}
          pendingSyncCount={offlineSync.pendingCount}
          onActiveShiftChange={handleActiveShiftChange}
          onQueueChanged={offlineSync.refreshQueueCount}
          onExitToSettings={handleExitKioskToSettings}
        />
      </div>
    );
  }

  return (
    <AppShell
      user={user}
      activeNav={activeNav}
      pageTitle={getPageTitle(activeNav)}
      activeShift={activeShift}
      isOfflineSession={isOfflineSession}
      networkStatus={offlineSync.status}
      pendingSyncCount={offlineSync.pendingCount}
      retryCount={offlineSync.retryCount}
      syncError={offlineSync.syncError}
      onManualSync={() => void offlineSync.syncNow()}
      onSelectNav={handleSelectNav}
      onOpenHardwareSettings={() => {
        setSettingsInitialTab('printer');
        setActiveNav('settings');
      }}
      onLogout={logout}
    >
      {autoGateToasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed top-16 right-4 z-50 flex flex-col gap-2 w-[calc(100%-2rem)] max-w-sm pointer-events-none"
        >
          {autoGateToasts.map((toast) => {
            const toastClass =
              toast.severity === 'success'
                ? 'border-[#16A34A]/50 bg-[#DCFCE7] text-[#14532D]'
                : toast.severity === 'warning'
                  ? 'border-[#D97706]/60 bg-[#FEF3C7] text-[#78350F]'
                  : 'border-[#DC2626]/60 bg-[#FEF2F2] text-[#991B1B]';
            return (
              <div
                key={toast.id}
                role={toast.severity === 'error' ? 'alert' : 'status'}
                className={`p-3 rounded-lg border shadow-lg text-xs font-semibold flex items-start gap-2.5 ${toastClass}`}
              >
                {toast.severity === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-[#16A34A] mt-0.5" />
                ) : toast.severity === 'warning' ? (
                  <AlertTriangle className="w-4 h-4 shrink-0 text-[#D97706] mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 text-[#DC2626] mt-0.5" />
                )}
                <span className="flex-1 min-w-0 leading-relaxed">{toast.message}</span>
                <button
                  type="button"
                  onClick={() => dismissAutoGateToast(toast.id)}
                  aria-label="Tutup notifikasi"
                  className="pointer-events-auto p-0.5 rounded hover:bg-black/5 shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
      {dispenserConfig.deviceMode === 'DISPENSER' && (
        <div className="mb-5 p-3.5 sm:p-4 rounded-lg border border-[#2563EB]/30 bg-[#EFF6FF] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-sm text-[#1E3A8A]">
            <Ticket className="w-4 h-4 text-[#2563EB] shrink-0" />
            <span>
              Perangkat ini dalam <strong>Mode Dispenser Mandiri</strong>. Kembali ke layar penuh
              Kiosk setelah selesai mengubah pengaturan.
            </span>
          </div>
          <button
            type="button"
            onClick={handleOpenDispenserKiosk}
            className="min-h-[40px] px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold inline-flex items-center gap-2 transition-colors shrink-0"
          >
            <Maximize2 className="w-4 h-4" />
            <span>Kembali ke Layar Kiosk Dispenser</span>
          </button>
        </div>
      )}

      {needsReauth && (
        <ReauthAlertBanner
          username={user.username}
          syncAuthWarning={syncAuthWarning}
          reauthPassword={reauthPassword}
          reauthError={reauthError}
          isReauthenticating={isReauthenticating}
          onPasswordChange={setReauthPassword}
          onSubmit={(e) => void handleReauthSubmit(e)}
        />
      )}

      {activeNav === 'pos' && (
        <PosWorkspacePage
          userRole={user.role}
          activeShift={activeShift}
          isOnline={offlineSync.isOnline}
          lastSyncAt={offlineSync.lastSyncAt}
          initialParkedFilter={posParkedFilter}
          lastAutoGateEntry={lastAutoGateEntry}
          lastAutoGateError={lastAutoGateError}
          onParkedFilterChange={handleParkedFilterChange}
          onQueueChanged={offlineSync.refreshQueueCount}
          onActiveShiftChange={handleActiveShiftChange}
          onGoToShifts={() => handleSelectNav('shifts')}
        />
      )}
      {activeNav === 'shifts' && (
        <ShiftsPage
          user={user}
          onActiveShiftChange={handleActiveShiftChange}
          onQueueChanged={offlineSync.refreshQueueCount}
          onOpenAuditLog={(shiftId) => {
            setAuditShiftId(shiftId ?? null);
            setReportsTab('audit');
            handleSelectNav('reports');
          }}
          onOpenPosOvernight={() => {
            handleParkedFilterChange('overnight');
            handleSelectNav('pos');
          }}
        />
      )}
      {activeNav === 'settings' && (
        <SettingsPage
          userRole={user.role}
          initialTab={settingsInitialTab}
          onDispenserConfigChanged={(cfg) => setDispenserConfig(cfg)}
          onOpenDispenserKiosk={handleOpenDispenserKiosk}
          onTransactionsReset={() => {
            handleActiveShiftChange(null);
            void offlineSync.refreshQueueCount();
          }}
        />
      )}
      {activeNav === 'reports' && (
        <ReportsPage
          userRole={user.role}
          initialTab={reportsTab}
          initialAuditShiftId={auditShiftId}
          onClearAuditShift={() => setAuditShiftId(null)}
        />
      )}
    </AppShell>
  );
};

export function App(): React.ReactElement {
  return (
    <AuthProvider>
      <AuthenticatedWorkspace />
    </AuthProvider>
  );
}

export default App;
