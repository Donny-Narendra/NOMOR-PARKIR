import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Printer,
  Settings,
  Ticket,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { offlineDb } from '../db/offlineDb';
import { api, ApiClientError } from '../lib/api';
import { loadPrinterConfig } from '../lib/printer';
import { getCachedActiveVehicles, refreshVehiclesCacheFromApi } from '../lib/vehicleCache';
import type {
  DispenserDeviceConfig,
  ShiftRecord,
  UserPublic,
  VehicleType,
} from '../types/domain';
import {
  clampPaperRollCapacity,
  DISPENSER_CONFIG_CHANGED_EVENT,
  getPaperRollRemaining,
  isPaperRollLow,
  loadCachedLostTicketFine,
  loadDispenserConfig,
  saveCachedLostTicketFine,
} from '../utils/dispenserConfig';

export interface DispenserKioskPageProps {
  user: UserPublic;
  activeShift: ShiftRecord | null;
  isOnline: boolean;
  pendingSyncCount: number;
  onActiveShiftChange: (shift: ShiftRecord | null) => void;
  onQueueChanged: () => Promise<void>;
  onExitToSettings: () => void;
}

type PaperSeverity = 'ok' | 'amber' | 'red';

function formatRupiah(amount: number): string {
  return `Rp ${amount.toLocaleString('id-ID')}`;
}

function getPaperSeverity(
  config: Pick<DispenserDeviceConfig, 'paperRollCapacity' | 'paperRollUsed'>
): PaperSeverity {
  if (!isPaperRollLow(config)) {
    return 'ok';
  }
  const capacity = clampPaperRollCapacity(config.paperRollCapacity);
  const remaining = getPaperRollRemaining(config);
  if (remaining === 0 || remaining * 20 < capacity) {
    return 'red';
  }
  return 'amber';
}

export const DispenserKioskPage: React.FC<DispenserKioskPageProps> = ({
  user,
  activeShift,
  isOnline,
  pendingSyncCount,
  onActiveShiftChange,
  onQueueChanged,
  onExitToSettings,
}) => {
  const [config, setConfig] = useState<DispenserDeviceConfig>(() => loadDispenserConfig());
  const [venueName, setVenueName] = useState<string>(
    () => loadPrinterConfig().venueName.trim() || 'WISATA ALAM TELAGA BIRU'
  );
  const [vehicles, setVehicles] = useState<VehicleType[]>([]);
  const [lostTicketFine, setLostTicketFine] = useState<number>(() => loadCachedLostTicketFine());
  const [lastTicketNumber] = useState<string | null>(null);
  const [isProcessing] = useState<boolean>(false);
  const [printingTicketNumber] = useState<string | null>(null);
  const [cooldownSecondsLeft] = useState<number>(0);
  const [cooldownProgressPercent] = useState<number>(0);
  const [printError, setPrintError] = useState<string | null>(null);
  const [shiftInitError, setShiftInitError] = useState<string | null>(null);
  const [isOpeningShift, setIsOpeningShift] = useState<boolean>(false);

  const isMountedRef = useRef<boolean>(true);
  const activeShiftRef = useRef<ShiftRecord | null>(activeShift);
  const openingShiftPromiseRef = useRef<Promise<ShiftRecord> | null>(null);
  const exitTapTimestampsRef = useRef<number[]>([]);

  useEffect(() => {
    activeShiftRef.current = activeShift;
  }, [activeShift]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  /**
   * Auto-Open Shift Dispenser (Unattended, Kas Awal Rp 0):
   * - Jika shift OPEN sudah ada, langsung pakai.
   * - Jika online: POST /api/shifts/open { opening_cash: 0 }, tangani 409 Conflict via err.activeShift.
   * - Jika offline / network error: buka shift lokal UUID + enqueue SHIFT_OPEN ke sync_queue.
   */
  const ensureActiveShift = useCallback(async (): Promise<ShiftRecord> => {
    if (activeShiftRef.current && activeShiftRef.current.status === 'OPEN') {
      return activeShiftRef.current;
    }

    if (openingShiftPromiseRef.current) {
      return openingShiftPromiseRef.current;
    }

    const createOrLoadOfflineShift = async (): Promise<ShiftRecord> => {
      const cached = await offlineDb.local_active_shift.get('current');
      if (cached && cached.shift.user_id === user.id && cached.shift.status === 'OPEN') {
        activeShiftRef.current = cached.shift;
        onActiveShiftChange(cached.shift);
        return cached.shift;
      }

      const offlineShiftId = crypto.randomUUID();
      const openedAt = new Date().toISOString();
      const offlineShift: ShiftRecord = {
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

      await offlineDb.local_active_shift.put({ key: 'current', shift: offlineShift });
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
      await onQueueChanged();

      activeShiftRef.current = offlineShift;
      onActiveShiftChange(offlineShift);
      return offlineShift;
    };

    if (isMountedRef.current) {
      setIsOpeningShift(true);
      setShiftInitError(null);
    }

    const promise = (async (): Promise<ShiftRecord> => {
      try {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          return await createOrLoadOfflineShift();
        }

        const { shift } = await api.shifts.open({ opening_cash: 0 });
        await offlineDb.local_active_shift.put({ key: 'current', shift });
        activeShiftRef.current = shift;
        onActiveShiftChange(shift);
        return shift;
      } catch (err: unknown) {
        if (err instanceof ApiClientError && err.status === 409 && err.activeShift) {
          const existingShift = err.activeShift;
          await offlineDb.local_active_shift.put({ key: 'current', shift: existingShift });
          activeShiftRef.current = existingShift;
          onActiveShiftChange(existingShift);
          return existingShift;
        }
        if (!(err instanceof ApiClientError)) {
          return await createOrLoadOfflineShift();
        }
        throw err;
      } finally {
        openingShiftPromiseRef.current = null;
        if (isMountedRef.current) {
          setIsOpeningShift(false);
        }
      }
    })();

    openingShiftPromiseRef.current = promise;
    return promise;
  }, [user.id, user.full_name, onActiveShiftChange, onQueueChanged]);

  // 1x inisialisasi data saat mount (ZERO setInterval API polling)
  useEffect(() => {
    let isActive = true;

    const handleConfigEvent = (event: Event): void => {
      const custom = event as CustomEvent<DispenserDeviceConfig>;
      if (custom.detail && typeof custom.detail === 'object') {
        setConfig(custom.detail);
      } else {
        setConfig(loadDispenserConfig());
      }
      setVenueName(loadPrinterConfig().venueName.trim() || 'WISATA ALAM TELAGA BIRU');
    };

    window.addEventListener(DISPENSER_CONFIG_CHANGED_EVENT, handleConfigEvent);

    const initializeKioskOnce = async (): Promise<void> => {
      if (!activeShiftRef.current || activeShiftRef.current.status !== 'OPEN') {
        try {
          await ensureActiveShift();
        } catch (err: unknown) {
          if (isActive) {
            setShiftInitError(
              err instanceof Error && err.message
                ? err.message
                : 'Gagal membuka shift otomatis dispenser.'
            );
          }
        }
      }

      try {
        const cachedVehicles = await getCachedActiveVehicles();
        if (isActive && cachedVehicles.length > 0) {
          setVehicles(cachedVehicles);
        }
        if (typeof navigator === 'undefined' || navigator.onLine) {
          const fresh = await refreshVehiclesCacheFromApi();
          if (isActive) {
            setVehicles(
              fresh
                .filter((v) => v.is_active === 1)
                .sort((a, b) => a.shortcut_key.localeCompare(b.shortcut_key))
            );
          }
        }
      } catch {
        // Pertahankan daftar kendaraan dari cache lokal saat offline
      }

      if (typeof navigator === 'undefined' || navigator.onLine) {
        try {
          const settings = await api.settings.get();
          saveCachedLostTicketFine(settings.lost_ticket_fine);
          if (isActive) {
            setLostTicketFine(settings.lost_ticket_fine);
          }
        } catch {
          // Pertahankan nilai cache lokal saat gagal muat
        }
      }
    };

    void initializeKioskOnce();

    return () => {
      isActive = false;
      window.removeEventListener(DISPENSER_CONFIG_CHANGED_EVENT, handleConfigEvent);
    };
  }, [ensureActiveShift]);

  const lockedVehicle = useMemo(() => {
    if (config.lockedVehicleTypeId === null) {
      return null;
    }
    return vehicles.find((v) => v.id === config.lockedVehicleTypeId) ?? null;
  }, [vehicles, config.lockedVehicleTypeId]);

  const isOptionB = config.laneMode === 'OPTION_B_LOCKED' && lockedVehicle !== null;
  const paperCapacity = clampPaperRollCapacity(config.paperRollCapacity);
  const paperRemaining = getPaperRollRemaining(config);
  const paperSeverity = getPaperSeverity(config);

  const handleCornerSecretTap = (): void => {
    const now = Date.now();
    const recent = exitTapTimestampsRef.current.filter((ts) => now - ts <= 2000);
    recent.push(now);
    exitTapTimestampsRef.current = recent;
    if (recent.length >= 3) {
      exitTapTimestampsRef.current = [];
      onExitToSettings();
    }
  };

  const handleMainButtonClick = (): void => {
    setPrintError(null);
    void ensureActiveShift().catch((err: unknown) => {
      setShiftInitError(
        err instanceof Error && err.message ? err.message : 'Gagal membuka shift dispenser.'
      );
    });
  };

  const isDark = config.darkIdleMode;
  const isCooldownActive = cooldownSecondsLeft > 0;
  const isButtonDisabled = isProcessing || isCooldownActive;

  const rootThemeClass = isDark ? 'bg-[#020617] text-[#F8FAFC]' : 'bg-[#F8FAFC] text-[#0F172A]';
  const topBarBorderClass = isDark ? 'border-slate-800/80' : 'border-slate-200';
  const mutedTextClass = isDark ? 'text-slate-400' : 'text-slate-600';
  const subtlePillClass = isDark
    ? 'bg-slate-900/90 border-slate-700/80 text-slate-200'
    : 'bg-white border-slate-300 text-slate-800';

  const networkBadgeClass = isOnline
    ? isDark
      ? 'bg-emerald-950/80 border-emerald-500/40 text-emerald-300'
      : 'bg-[#DCFCE7] border-[#16A34A]/50 text-[#14532D]'
    : isDark
      ? 'bg-amber-950/80 border-amber-500/40 text-amber-300'
      : 'bg-[#FEF3C7] border-[#D97706]/60 text-[#78350F]';

  const paperWarningClass =
    paperSeverity === 'red'
      ? isDark
        ? 'bg-red-950/90 border-red-500/60 text-red-200'
        : 'bg-[#FEF2F2] border-[#DC2626] text-[#991B1B]'
      : isDark
        ? 'bg-amber-950/90 border-amber-500/60 text-amber-200'
        : 'bg-[#FEF3C7] border-[#D97706] text-[#78350F]';

  const buttonSurfaceClass = isProcessing
    ? isDark
      ? 'bg-blue-900/80 border-blue-400 text-white shadow-[0_0_40px_rgba(37,99,235,0.35)]'
      : 'bg-[#1D4ED8] border-[#1E40AF] text-white shadow-xl'
    : isCooldownActive
      ? isDark
        ? 'bg-slate-900 border-slate-700 text-slate-300 cursor-not-allowed'
        : 'bg-slate-200 border-slate-300 text-slate-700 cursor-not-allowed'
      : isDark
        ? 'bg-gradient-to-b from-[#2563EB] to-[#1D4ED8] hover:from-[#3B82F6] hover:to-[#2563EB] active:scale-[0.99] border-[#60A5FA]/60 text-white shadow-[0_20px_60px_rgba(37,99,235,0.35)]'
        : 'bg-gradient-to-b from-[#2563EB] to-[#1E40AF] hover:from-[#1D4ED8] hover:to-[#1E3A8A] active:scale-[0.99] border-[#1D4ED8] text-white shadow-[0_20px_50px_rgba(37,99,235,0.28)]';

  return (
    <div
      className={`min-h-screen flex-1 w-full flex flex-col justify-between select-none transition-colors duration-200 ${rootThemeClass}`}
    >
      {/* Top Bar Ringan & Indikator Minimalis */}
      <header
        className={`w-full px-4 sm:px-8 py-3.5 border-b flex flex-wrap items-center justify-between gap-3 ${topBarBorderClass}`}
      >
        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                isDark ? 'bg-blue-600/20 text-blue-400 border border-blue-500/30' : 'bg-[#EFF6FF] text-[#2563EB] border border-[#2563EB]/20'
              }`}
            >
              <Ticket className="w-4 h-4" />
            </span>
            <span className="font-bold text-sm sm:text-base tracking-wide uppercase truncate max-w-[260px] sm:max-w-md">
              {venueName}
            </span>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-semibold ${networkBadgeClass}`}
          >
            {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
            <span>{isOnline ? 'Online' : 'Offline'}</span>
            {pendingSyncCount > 0 && (
              <span className="font-mono-tabular font-bold">• {pendingSyncCount} Antrean</span>
            )}
          </span>

          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-semibold ${subtlePillClass}`}
          >
            <span className={mutedTextClass}>Terakhir:</span>
            <span className="font-mono-tabular font-bold tracking-wider">
              {lastTicketNumber ?? '------'}
            </span>
          </span>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 ml-auto">
          {paperSeverity !== 'ok' && (
            <div
              role="status"
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-bold ${paperWarningClass}`}
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span className="font-mono-tabular">
                Sisa Kertas: {paperRemaining}/{paperCapacity}
              </span>
            </div>
          )}

          {/* Hotspot keluar tersembunyi pojok kanan atas: 3x tap/klik dalam 2 detik */}
          <button
            type="button"
            data-kiosk-ignore-hotkey="true"
            title=""
            aria-label="Akses Pengaturan Tersembunyi"
            onClick={handleCornerSecretTap}
            className={`w-12 h-12 rounded-xl flex items-center justify-center transition-opacity focus:outline-none ${
              isDark
                ? 'text-slate-400 opacity-20 hover:opacity-50 active:opacity-80'
                : 'text-slate-500 opacity-20 hover:opacity-50 active:opacity-80'
            }`}
          >
            <Settings className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Area Utama: Tombol Sentuh Super Besar */}
      <main className="flex-1 flex flex-col items-center justify-center px-4 sm:px-8 py-6 gap-5">
        {shiftInitError && (
          <div
            role="alert"
            className="w-full max-w-2xl p-4 sm:p-5 rounded-2xl border-2 border-[#DC2626] bg-[#FEF2F2] text-[#991B1B] flex items-start gap-3 shadow-lg"
          >
            <AlertTriangle className="w-6 h-6 text-[#DC2626] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="text-sm sm:text-base font-extrabold uppercase tracking-wide">
                Shift Dispenser Belum Siap
              </p>
              <p className="text-sm font-medium">{shiftInitError}</p>
            </div>
          </div>
        )}

        {printError && (
          <div
            role="alert"
            className="w-full max-w-2xl p-4 sm:p-5 rounded-2xl border-2 border-[#DC2626] bg-[#991B1B] text-white flex items-start gap-3 shadow-2xl"
          >
            <AlertTriangle className="w-7 h-7 text-amber-300 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="text-base sm:text-lg font-extrabold uppercase tracking-wide">
                Gagal Mencetak Karcis — Panggil Petugas
              </p>
              <p className="text-sm text-red-100 font-medium leading-relaxed">{printError}</p>
            </div>
          </div>
        )}

        <button
          type="button"
          disabled={isButtonDisabled}
          onClick={handleMainButtonClick}
          className={`w-full max-w-2xl min-h-[260px] sm:min-h-[320px] rounded-3xl border-2 px-6 sm:px-10 py-8 flex flex-col items-center justify-center gap-5 text-center transition-all duration-150 focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-400 ${buttonSurfaceClass}`}
        >
          {/* Pil Jalur Kontras Tinggi */}
          <div
            className={`px-5 py-2 rounded-full border text-sm sm:text-base font-extrabold tracking-widest uppercase ${
              isCooldownActive
                ? isDark
                  ? 'bg-slate-800 border-slate-600 text-slate-300'
                  : 'bg-slate-300 border-slate-400 text-slate-800'
                : 'bg-white/15 border-white/30 text-white backdrop-blur-sm'
            }`}
          >
            {isOptionB && lockedVehicle
              ? `KHUSUS ${lockedVehicle.name.toUpperCase()}`
              : 'JALUR UMUM'}
          </div>

          {isProcessing ? (
            <div className="space-y-3 flex flex-col items-center">
              <Loader2 className="w-14 h-14 sm:w-16 sm:h-16 animate-spin text-white" />
              <p className="text-2xl sm:text-4xl font-black tracking-tight uppercase">
                MENCETAK KARCIS...
              </p>
              {printingTicketNumber && (
                <p className="font-mono-tabular text-3xl sm:text-5xl font-black tracking-[0.2em] text-blue-100">
                  {printingTicketNumber}
                </p>
              )}
            </div>
          ) : isCooldownActive ? (
            <div className="w-full max-w-md space-y-4 flex flex-col items-center">
              <CheckCircle2 className="w-12 h-12 sm:w-14 sm:h-14 text-emerald-400" />
              <p className="font-mono-tabular text-2xl sm:text-4xl font-black tracking-tight uppercase">
                SIAP DALAM {cooldownSecondsLeft} DETIK...
              </p>
              <div
                className={`w-full h-3.5 rounded-full overflow-hidden ${
                  isDark ? 'bg-slate-800' : 'bg-slate-300'
                }`}
              >
                <div
                  className="h-full bg-[#2563EB] transition-all duration-100"
                  style={{ width: `${Math.max(0, Math.min(100, cooldownProgressPercent))}%` }}
                />
              </div>
              <p className="text-xs sm:text-sm font-semibold opacity-80">
                Silakan ambil karcis Anda terlebih dahulu
              </p>
            </div>
          ) : (
            <div className="space-y-3 flex flex-col items-center">
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center">
                <Printer className="w-9 h-9 sm:w-11 sm:h-11 text-white" />
              </div>
              <span className="text-3xl sm:text-5xl font-black tracking-tight leading-tight uppercase">
                TEKAN UNTUK AMBIL KARCIS
              </span>
              <p className="text-sm sm:text-base font-semibold text-blue-100 max-w-lg">
                {isOptionB && lockedVehicle
                  ? `Tarif flat ${formatRupiah(lockedVehicle.flat_rate)} • Tekan tombol atau sentuh layar`
                  : 'Jalur Umum • Tarif ditentukan di pintu keluar'}
              </p>
            </div>
          )}
        </button>
      </main>

      {/* Footer Minimalis Status Shift & Info Denda */}
      <footer
        className={`w-full px-4 sm:px-8 py-3 border-t flex flex-wrap items-center justify-between gap-2 text-xs ${topBarBorderClass} ${mutedTextClass}`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <span>
            {isOpeningShift
              ? 'Menyiapkan shift dispenser...'
              : activeShift
                ? `Shift Aktif (${user.full_name})`
                : 'Shift menunggu aktivasi'}
          </span>
          {config.audioEnabled && <span>• Panduan Suara Aktif</span>}
        </div>
        <div>
          {lostTicketFine > 0
            ? `Simpan karcis Anda • Denda karcis hilang: ${formatRupiah(lostTicketFine)}`
            : 'Simpan karcis Anda • Karcis hilang wajib tunjukkan STNK'}
        </div>
      </footer>
    </div>
  );
};
