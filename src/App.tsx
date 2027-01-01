import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Lock, Maximize2, Ticket } from 'lucide-react';
import { AppShell, type NavSection } from './components/layout/AppShell';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { offlineDb } from './db/offlineDb';
import { useOfflineSync } from './hooks/useOfflineSync';
import { api, ApiClientError, SESSION_REPLACED_CODE } from './lib/api';
import {
  ensureBridgeConnected,
  PARKED_LIST_CHANGED_EVENT,
  printAndOpenEntryViaBridge,
  shouldAutoConnectBridge,
  subscribeEntryPressed,
} from './lib/hardwareBridge';
import { loadPrinterConfig } from './lib/printer';
import { buildEscPosTicketBytes } from './lib/thermalEscPos';
import { DispenserKioskPage } from './pages/DispenserKioskPage';
import { LoginPage } from './pages/LoginPage';
import { PosWorkspacePage } from './pages/PosWorkspacePage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage, type SettingsTab } from './pages/SettingsPage';
import { ShiftsPage } from './pages/ShiftsPage';
import type { DispenserDeviceConfig, ParkingTransaction, ShiftRecord } from './types/domain';
import {
  getNextDailyTicketNumber,
  getOrCreateDevicePrefix,
  syncLocalDailySequence,
} from './utils/devicePrefix';
import {
  incrementPaperRollUsed,
  loadCachedLostTicketFine,
  loadDispenserConfig,
} from './utils/dispenserConfig';
import { playErrorBeep, speakTicketPrintedPrompt } from './utils/kioskAudio';
import { formatEntryDateTimeWib2DigitYear } from './utils/qrCodeSvg';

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
  const bgEntryProcessingRef = useRef<boolean>(false);

  useEffect(() => {
    activeShiftRef.current = activeShift;
  }, [activeShift]);

  // Pastikan Local Hardware Bridge tetap terhubung & menangani tombol arcade saat tidak berada di layar Kiosk (termasuk saat minimize to tray)
  useEffect(() => {
    if (!user || !shouldAutoConnectBridge()) {
      return;
    }

    ensureBridgeConnected();

    // Saat layar Kiosk aktif, DispenserKioskPage yang menangani ENTRY_PRESSED (hindari duplikasi)
    if (isKioskScreenActive) {
      return;
    }

    const unsubscribe = subscribeEntryPressed(() => {
      if (bgEntryProcessingRef.current) {
        return;
      }
      bgEntryProcessingRef.current = true;

      void (async () => {
        try {
          let shift = activeShiftRef.current;
          if (!shift || shift.status !== 'OPEN') {
            const cached = await offlineDb.local_active_shift.get('current');
            if (cached && cached.shift.user_id === user.id && cached.shift.status === 'OPEN') {
              shift = cached.shift;
              handleActiveShiftChange(shift);
            } else if (typeof navigator === 'undefined' || navigator.onLine) {
              try {
                const opened = await api.shifts.open({ opening_cash: 0 });
                shift = opened.shift;
                await offlineDb.local_active_shift.put({ key: 'current', shift });
                handleActiveShiftChange(shift);
              } catch (err: unknown) {
                if (err instanceof ApiClientError && err.status === 409 && err.activeShift) {
                  shift = err.activeShift;
                  await offlineDb.local_active_shift.put({ key: 'current', shift });
                  handleActiveShiftChange(shift);
                } else {
                  return;
                }
              }
            } else {
              const offlineShiftId = crypto.randomUUID();
              const openedAt = new Date().toISOString();
              shift = {
                id: offlineShiftId,
                user_id: user.id,
                user_full_name: user.full_name,
                opened_at: openedAt,
                closed_at: null,
                opening_cash: 0,
                expected_cash: 0,
                actual_cash: null,
                expected_qris: 0,
                vip_count: 0,
                status: 'OPEN',
                verified_by: null,
                verified_by_name: null,
                notes: null,
              };
              await offlineDb.local_active_shift.put({ key: 'current', shift });
              await offlineDb.sync_queue.add({
                idempotencyKey: `shift-open:${offlineShiftId}`,
                operation: 'SHIFT_OPEN',
                payload: {
                  client_shift_id: offlineShiftId,
                  opening_cash: 0,
                  opened_at: openedAt,
                },
                createdAt: openedAt,
              });
              await offlineSync.refreshQueueCount();
              handleActiveShiftChange(shift);
            }
          }

          const saveOfflineEntry = async (): Promise<ParkingTransaction> => {
            const txId = crypto.randomUUID();
            const now = new Date();
            const entryTime = now.toISOString();
            const ticketNumber = getNextDailyTicketNumber(now);
            const billingMonth = entryTime.slice(0, 7);
            const offlineTx: ParkingTransaction = {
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
            };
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

          let tx: ParkingTransaction;
          if (typeof navigator !== 'undefined' && !navigator.onLine) {
            tx = await saveOfflineEntry();
          } else {
            try {
              const { transaction } = await api.parking.entry({
                id: crypto.randomUUID(),
                entry_source: 'DISPENSER',
                plate_number: null,
                vehicle_type_id: null,
                device_prefix: getOrCreateDevicePrefix(),
              });
              syncLocalDailySequence(transaction.ticket_number);
              await offlineDb.local_parked.put(transaction);
              tx = transaction;
            } catch (entryErr: unknown) {
              if (!(entryErr instanceof ApiClientError)) {
                tx = await saveOfflineEntry();
              } else {
                playErrorBeep();
                return;
              }
            }
          }

          const printerCfg = loadPrinterConfig();
          const currentDispenserCfg = loadDispenserConfig();
          const lostFine = loadCachedLostTicketFine();
          const entryTimeFormatted = formatEntryDateTimeWib2DigitYear(tx.entry_time);
          const ticketBytes = buildEscPosTicketBytes(
            {
              ticketNumber: tx.ticket_number,
              plateNumber: null,
              vehicleName: null,
              entryTimeFormatted,
              amount: 0,
              receiptType: 'ENTRY',
              entrySource: 'DISPENSER',
              isGeneralDispenser: true,
              lostTicketFine: lostFine,
            },
            printerCfg
          );

          const res = await printAndOpenEntryViaBridge(ticketBytes, {
            ticket_number: tx.ticket_number,
            site_name: printerCfg.venueName,
            entry_time: entryTimeFormatted,
            vehicle_name: 'Ditentukan di Keluar',
            lost_ticket_fine: lostFine,
          });

          if (res.ok) {
            incrementPaperRollUsed(1);
            speakTicketPrintedPrompt(currentDispenserCfg.audioEnabled);
          } else {
            playErrorBeep();
          }

          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent(PARKED_LIST_CHANGED_EVENT));
          }
        } catch {
          playErrorBeep();
        } finally {
          bgEntryProcessingRef.current = false;
        }
      })();
    });

    return () => {
      unsubscribe();
    };
  }, [user, isKioskScreenActive, handleActiveShiftChange, offlineSync]);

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
      onLogout={logout}
    >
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
